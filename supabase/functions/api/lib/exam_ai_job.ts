// 시험지 AI 분석(항목 150) — 오래 걸리는 일(① 쪽 방향 → ② 글자 읽기 → ③ 문항 분석 → ④ 총평)을 core.jobs 로 돌린다.
//   입시 작업(lib/admission_job.ts)과 같은 방식: **한 번 실행에 한 단계만** 돈다. 작업 한 줄에 단계 목록(result.plan)·지금 단계(step).
//     - 다음 단계는 화면의 진행 확인(anaAiGet, 몇 초마다)이 잡아 새 실행으로 돌린다(claimStep → startStep). 창을 닫으면 지금 단계까지만 하고 기다린다.
//     - 잡기는 작업 줄을 잠그고 판단하므로 창 두 개가 같이 불러도 한 단계는 한 번만 돈다. 결과 저장도 잡을 때 받은 표(run)가 같을 때만 한다.
//     - 한 단계가 STEP_LIMIT_MIN 동안 소식이 없으면 끊긴 것으로 보고 그 단계를 한 번 더. 또 끊기면 쉬운 말로 실패(화면 [다시 하기] = anaAiRedo).
//   작업 셋은 사람을 기다리는 곳마다 끝난다: exam_orient(끝 → 돌릴 쪽이 있으면 'rotate' 에서 브라우저가 보정 그림을 올림, 없으면 바로 exam_read)
//     · exam_read(쪽 4장씩 단계, 끝 → 시험 정보 대조: 다르면 'meta' 에서 멈춤, 같으면 exam_analyze) · exam_analyze(analyze, 끝 → 'review' · 확정 뒤 summary 만 — 총평은 확정한 문항으로, lib/exam_ai_sum.ts).
//   스캔 PDF 바로 분석(쪽 그림 없음): exam_orient 없이 exam_read 의 단계가 PDF 파일마다 하나(readpdf:<파일 순서> — PDF 를 application/pdf 로 AI 에 보내 쪽 배열을 받음).
//   쪽 하나가 실패해도 다른 쪽은 저장한다. 실패한 쪽이 남으면 그 단계 끝에서 멈추고 [다시 하기]가 실패한 쪽만 다시 한다.
//   결과 저장은 모두 단계 끝의 짧은 트랜잭션 하나(save). AI·저장소를 기다리는 동안 DB 연결을 잡지 않는다.
//   작업 글·오류 글에 시험지 글을 넣지 않는다(오류 기록은 lib/errlog.ts 방식).
import { db, type Tx } from "./db.ts";
import { errLog } from "./errlog.ts";
import { log } from "./audit.ts";
import { Fail, fail } from "./util.ts";
import { stepDeadline } from "./admission_ai.ts";
import { aiWhy } from "./ai_err.ts";
import { analyzeKey, analyzeOf, CUT_CODE, CUT_MSG, imageJson, orientOf, pdfJson, readOf, readPdfOf, stepPrompts, textJson, EXAM_ADDON } from "./exam_ai.ts";
import { unitNotes } from "./exam_ai_cfg.ts";
import { examInfo, runMeta, summaryDone, summaryStep } from "./exam_ai_sum.ts";
import { directPage, MAX_PAGES, pageImage, pdfFile } from "./exam_ai_store.ts";
import { encodeBase64 } from "./b64.ts";
import type { Part } from "./admission_ai.ts";
import { PDF_PAGE, PDF_PAGES, pdfNumbers, pdfPageCount } from "./exam_ai_pdf.ts";
import { judgeMeta, mergeMeta, type MetaCheck } from "./exam_ai_meta.ts";
import { AREA, codeLists, curKey, type Draft, type ExamJobKind, layoutOf, newJob, newReadJob, READ_CHUNK, runById, type RunRow } from "./exam_ai_run.ts";
import { analysisIssues, analyzeInput, type TItem, transcriptItems } from "./exam_ai_qs.ts";

export const STEP_LIMIT_MIN = 7;
const PARALLEL = 4;
/** ③ 한 번에 함께 보내는 그림 쪽 수(쪽 그림 하나 약 0.3~0.5MB) */
const FIG_PAGES = 8;
const STEP_KO: Record<string, string> = { orient: "① 쪽 방향 확인 중", read: "② 시험지 글자 읽는 중", readpdf: "② 시험지 글자 읽는 중", analyze: "③ 문항 분석 중", summary: "④ 총평 쓰는 중" };
const stepName = (s: string) => s.split(":")[0];
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const errText = (e: unknown): string => { if (!(e instanceof Fail)) errLog("examAi", e); return (e instanceof Fail ? e.message : "서버 오류로 멈췄습니다.").slice(0, 300); };
/** 쪽 하나의 실패 글: 잘린 응답은 읽기 실패와 구별해 적는다(총괄 결정 5 — 실패한 쪽만 [다시 하기]) */
const pageErr = (e: unknown): string => (e instanceof Fail && e.code === CUT_CODE ? `${CUT_MSG} 이 쪽 글이 너무 많아 한 번에 받지 못했습니다.` : errText(e));

export interface Claim { id: string; step: number; run: string }

async function failJob(tx: Tx, id: string, msg: string): Promise<void> {
  await tx`update core.jobs set status = 'failed', error = ${msg}, message = ${msg}, result = coalesce(result, '{}'::jsonb) || ${tx.json({ run: null } as never)},
      finished_at = now(), heartbeat_at = now() where id = ${id}`;
  await tx`update exam_analysis.ai_runs set error = ${msg}, updated_at = now() where job_id = ${id}`;
}

/** 잠금 차례(교착 막기): 분석 줄(exam_analysis.ai_runs) → 작업 줄(core.jobs). 두 표를 함께 고치는 길은 모두 이 차례로 잡는다.
 *  동작(취소·다시·확정·시험 정보·원문 고치기·올림 확인)은 runOf/runById(lock)로 분석 줄을 먼저 잡고, 작업 쪽(단계 잡기·단계 저장)도 작업 줄보다 분석 줄을 먼저 잡는다.
 *  예전에는 단계 저장이 작업 줄 → 분석 줄이라 취소(분석 줄 → 작업 줄)와 서로 기다려 교착(40P01)이 났다(dialog159 DB 기록 · 서버 시험 ⑭) */
async function lockRunOfJob(tx: Tx, jobId: string): Promise<void> {
  const [t] = await tx`select (target->>'run_id')::bigint as run_id, status from core.jobs where id = ${jobId}`;
  // 끝난 작업이면 잡을 것이 없어 분석 줄을 잠그지 않는다(열람·입력 화면이 몇 초마다 부름 — 초안 저장을 붙잡지 않게)
  if (t?.run_id && ["queued", "running"].includes(t.status)) await tx`select id from exam_analysis.ai_runs where id = ${t.run_id} for update`;
}

/** 다음 단계 잡기(작업 시작·진행 확인이 부름) — 입시 claimStep 과 같은 규칙. 분석 줄을 먼저 잡는다(lockRunOfJob) */
export async function claimStep(tx: Tx, id: string | null): Promise<Claim | null> {
  if (!id) return null;
  await lockRunOfJob(tx, id);
  const [j] = await tx`select id::text as id, status, step, result,
      coalesce(heartbeat_at, started_at, created_at) < now() - make_interval(mins => ${STEP_LIMIT_MIN}) as stale from core.jobs where id = ${id} for update`;
  if (!j || !["queued", "running"].includes(j.status)) return null;
  const r = obj(j.result), plan = (Array.isArray(r.plan) ? r.plan : []) as string[], step = plan[j.step];
  if (!step || !(stepName(step) in STEP_KO)) { await failJob(tx, id, "작업 정보가 올바르지 않아 멈췄습니다. [다시 하기]를 눌러 주세요."); return null; }
  let tries = 1;
  if (j.status === "running") {
    if (!j.stale) return null;
    if (Number(r.tries ?? 1) >= 2) { await failJob(tx, id, `${STEP_KO[stepName(step)].replace(/ 중$/, "")} 단계가 두 번 끊겨 멈췄습니다. [다시 하기]를 눌러 주세요.`); return null; }
    tries = 2;
  }
  const run = crypto.randomUUID();
  await tx`update core.jobs set status = 'running', message = ${STEP_KO[stepName(step)] + (tries > 1 ? "… (끊겨서 다시 하는 중)" : "…")}, heartbeat_at = now(),
            started_at = coalesce(started_at, now()), result = result || ${tx.json({ run, tries } as never)} where id = ${id}`;
  return { id, step: j.step as number, run };
}

/** 잡은 한 단계를 뒤에서 돌린다(응답은 바로). Supabase 서버 함수에서는 EdgeRuntime.waitUntil 로 응답 뒤에도 끝까지 돈다 */
export function startStep(c: Claim | null): Promise<void> {
  if (!c) return Promise.resolve();
  const p = runStep(c).catch((e) => errLog("examAiJob", e));
  (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime?.waitUntil?.(p);
  return p;
}

type Write = (tx: Tx) => Promise<void>;
interface StepOut { write: Write; note?: string }

async function runStep(c: Claim): Promise<void> {
  const job = await db(async (tx) => {
    const [j] = await tx`select workspace_id, kind, target, created_by, result from core.jobs where id = ${c.id}`;
    return j as { workspace_id: string; kind: ExamJobKind; target: { run_id: number }; created_by: string; result: Record<string, unknown> } | undefined;
  });
  if (!job) return;
  const ws = job.workspace_id, runId = Number(job.target.run_id), r0 = obj(job.result), plan = r0.plan as string[], step = plan[c.step], until = stepDeadline();
  const save = (fn: Write) => db(async (tx) => {
    await tx`select id from exam_analysis.ai_runs where id = ${runId} for update`; // 분석 줄 먼저(잠금 차례 — lockRunOfJob)
    const [j] = await tx`select status, step, result->>'run' as run from core.jobs where id = ${c.id} for update`;
    if (j?.status === "running" && j.step === c.step && j.run === c.run) await fn(tx);
  });
  try {
    const name = stepName(step);
    const out: StepOut = name === "orient" ? await orientStep(ws, runId, until)
      : name === "read" ? await readStep(ws, runId, ((r0.pages as number[]) ?? []).slice(Number(step.split(":")[1]) * READ_CHUNK, (Number(step.split(":")[1]) + 1) * READ_CHUNK), until)
      : name === "readpdf" ? await readPdfStep(ws, runId, Number(step.split(":")[1]), until)
      : name === "analyze" ? await analyzeStep(ws, runId, until)
      : await summaryStep(ws, runId, until, job.created_by);
    const next = plan[c.step + 1], result = { ...r0, run: null, tries: 0 };
    await save(async (tx) => {
      await out.write(tx);
      if (next) {
        await tx`update core.jobs set status = 'queued', step = ${c.step + 1}, message = ${`${STEP_KO[stepName(next)].replace(/ 중$/, "")} 대기`},
                  result = ${tx.json(result as never)}, heartbeat_at = now() where id = ${c.id}`;
        return;
      }
      const msg = await finishPhase(tx, ws, job.kind, runId, job.created_by);
      await tx`update core.jobs set status = 'done', step = steps, message = ${msg}, result = ${tx.json(result as never)}, finished_at = now(), heartbeat_at = now() where id = ${c.id}`;
    });
  } catch (e) {
    const msg = errText(e);
    await save((tx) => failJob(tx, c.id, msg));
  }
}

/** 쪽마다 동시에 PARALLEL 개씩 */
async function pool<T, R>(list: T[], fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(list.length);
  let k = 0;
  await Promise.all(Array.from({ length: Math.min(PARALLEL, list.length) }, async () => { while (k < list.length) { const i = k++; out[i] = await fn(list[i]); } }));
  return out;
}
interface PageRow { id: number; page_key: string; thumb_path: string; image_path: string; fixed_path: string }
/** 쪽 줄: ids 가 있으면 그 쪽 가운데 아직 읽지 않은 것, 없으면 방향을 아직 확인 못 한 것 */
const pageRows = async (tx: Tx, runId: number, ids: number[] | null): Promise<PageRow[]> =>
  (ids
    ? await tx`select id::int as id, page_key, thumb_path, image_path, fixed_path from exam_analysis.ai_pages where run_id = ${runId} and id = any(${ids}) and status <> 'read' order by seq`
    : await tx`select id::int as id, page_key, thumb_path, image_path, fixed_path from exam_analysis.ai_pages where run_id = ${runId} and status in ('pending', 'failed') order by seq`) as unknown as PageRow[];

/** ① 쪽 방향: 아직 확인 못 한 쪽마다 작은 그림 + 지시문 */
async function orientStep(ws: string, runId: number, until: number): Promise<StepOut> {
  const prep = await db(async (tx) => ({ p: await stepPrompts(tx, ws, ["common", "orient"]), pages: await pageRows(tx, runId, null) }));
  const res = await pool(prep.pages, async (pg) => {
    try {
      const { data } = await imageJson(prep.p.key, await pageImage(pg.thumb_path), `${prep.p.text.common}\n\n${prep.p.text.orient}\n\n[page_id] ${pg.page_key}`, until);
      return { id: pg.id, ok: true as const, ...orientOf(data, pg.page_key) };
    } catch (e) { return { id: pg.id, ok: false as const, error: pageErr(e) }; }
  });
  return {
    write: async (tx) => {
      for (const x of res) {
        if (x.ok) await tx`update exam_analysis.ai_pages set rotate_cw = ${x.rotate_cw}, orient_note = ${x.note}, status = 'oriented', error = '' where id = ${x.id}`;
        else await tx`update exam_analysis.ai_pages set status = 'failed', error = ${x.error} where id = ${x.id}`;
      }
      await runMeta(tx, runId, prep.p.key.model, prep.p.vers);
    },
  };
}

/** ② 글자 읽기: 이 단계의 쪽(4장)마다 보정 그림(없으면 본 그림) + 지시문 + 과목 목록 */
async function readStep(ws: string, runId: number, ids: number[], until: number): Promise<StepOut> {
  const prep = await db(async (tx) => {
    const r = await runById(tx, ws, runId);
    if (!r) fail("분석을 찾지 못했습니다.");
    const subjects = (await tx`select name from exam_analysis.subjects where center_id = ${r!.center_id} order by sort, id`).map((x) => x.name as string);
    return { p: await stepPrompts(tx, ws, ["common", "read"]), subjects, pages: await pageRows(tx, runId, ids) };
  });
  const res = await pool(prep.pages, async (pg) => {
    try {
      const input = JSON.stringify({ page_id: pg.page_key, subjects: prep.subjects });
      const { data } = await imageJson(prep.p.key, await pageImage(pg.fixed_path || pg.image_path), `${prep.p.text.common}\n\n${prep.p.text.read}\n\n${EXAM_ADDON.read}\n\n[입력]\n${input}`, until);
      return { id: pg.id, ok: true as const, ...readOf(data, pg.page_key) };
    } catch (e) { return { id: pg.id, ok: false as const, error: pageErr(e) }; }
  });
  return {
    write: async (tx) => {
      for (const x of res) {
        if (x.ok) await tx`update exam_analysis.ai_pages set transcript = ${tx.json(x.transcript as never)}, page_kind = ${x.page_kind}, status = 'read', error = '' where id = ${x.id}`;
        else await tx`update exam_analysis.ai_pages set status = 'failed', error = ${x.error} where id = ${x.id}`;
      }
      await runMeta(tx, runId, prep.p.key.model, prep.p.vers);
    },
  };
}

/** ② 스캔 PDF 바로 읽기: PDF 파일 하나(application/pdf 그대로) + 지시문 + 과목 목록 → 쪽 배열 → 쪽 줄(f<파일>p<쪽>).
 *  이미 있는 쪽 줄은 원문만 새로(사람이 고친 원문 transcript_edit 은 그대로), 새 쪽은 줄을 더하고(그림 위치 = PDF 위치), 이번에 안 나온 쪽 줄은 지운다(사람이 고친 쪽은 남김).
 *  실패하면 이 단계(작업)가 멈추고 [다시 하기]가 이 파일부터 다시 읽는다 */
async function readPdfStep(ws: string, runId: number, fileSeq: number, until: number): Promise<StepOut> {
  const prep = await db(async (tx) => {
    const r = await runById(tx, ws, runId);
    if (!r) fail("분석을 찾지 못했습니다.");
    const [f] = await tx`select id::int as id, storage_path as path from exam_analysis.ai_files where run_id = ${runId} and seq = ${fileSeq} and kind = 'pdf'`;
    if (!f) fail("읽을 PDF 파일을 찾지 못했습니다.");
    const [{ others }] = await tx`select count(*)::int as others from exam_analysis.ai_pages where run_id = ${runId} and file_id <> ${f.id}`;
    const subjects = (await tx`select name from exam_analysis.subjects where center_id = ${r!.center_id} order by sort, id`).map((x) => x.name as string);
    return { p: await stepPrompts(tx, ws, ["common", "read"]), subjects, file: f as { id: number; path: string }, room: MAX_PAGES - (others as number) };
  });
  const pdf = await pdfFile(prep.file.path), count = await pdfPageCount(pdf);
  // 쪽마다 PDF 의 실제 쪽 번호를 적게 한다(검수 Rv273 높음 1 — 그림을 자를 쪽). 쪽 수를 알면 함께 준다
  const input = JSON.stringify({
    pdf: true, file: `f${fileSeq}`, pdf_pages: count,
    page_id_rule: `f${fileSeq}p<PDF 의 실제 쪽 번호(1부터). 표지·빈 쪽도 세고, 읽지 않은 쪽이 있어도 뒤 쪽 번호를 당기지 않는다>`, subjects: prep.subjects,
  });
  const { data } = await pdfJson(prep.p.key, pdf, `${prep.p.text.common}\n\n${prep.p.text.read}\n\n${EXAM_ADDON.read}\n\n${EXAM_ADDON.readpdf}\n\n[입력]\n${input}`, until);
  // 쪽 번호를 믿으면 실제 쪽 번호 차례·열쇠, 못 믿으면 받은 차례 열쇠 + pdf_page null(그림만 빠짐 — 분석은 그대로)
  const rd = pdfNumbers(readPdfOf(data, Math.max(0, prep.room)), count);
  const pages = rd.pages.map((x, i) => ({ ...x, transcript: { ...x.transcript, [PDF_PAGE]: rd.nums?.[i] ?? null, [PDF_PAGES]: count } }));
  return {
    write: async (tx) => {
      const keys = pages.map((_, i) => `f${fileSeq}p${rd.nums?.[i] ?? i + 1}`);
      // 이번에 안 나온 쪽 줄은 지우되, 사람이 고친 원문이 있는 쪽은 남긴다(검수 Rv268 — 다시 읽기로 고친 것이 사라지지 않게)
      await tx`delete from exam_analysis.ai_pages where file_id = ${prep.file.id} and page_key <> all(${keys}) and transcript_edit is null`;
      for (const [i, x] of pages.entries()) {
        const u = await tx`update exam_analysis.ai_pages set transcript = ${tx.json(x.transcript as never)}, page_kind = ${x.page_kind}, status = 'read', error = ''
          where file_id = ${prep.file.id} and page_key = ${keys[i]} returning id`;
        if (u.length) continue;
        const [{ seq }] = await tx`select coalesce(max(seq), 0)::int + 1 as seq from exam_analysis.ai_pages where run_id = ${runId}`;
        if (seq > MAX_PAGES) fail(`시험지 쪽은 ${MAX_PAGES}장까지입니다.`);
        await tx`insert into exam_analysis.ai_pages (run_id, file_id, seq, page_key, thumb_path, image_path, transcript, page_kind, status)
          values (${runId}, ${prep.file.id}, ${seq}, ${keys[i]}, ${prep.file.path}, ${prep.file.path}, ${tx.json(x.transcript as never)}, ${x.page_kind}, 'read')`;
      }
      await runMeta(tx, runId, prep.p.key.model, prep.p.vers);
    },
  };
}

/** ③ 결과 여럿(문항을 나눠 부른 것) 합치기: 문항은 차례대로 · 과목 확인은 하나라도 mismatch 면 mismatch, 모두 같으면 그 값, 그 밖은 unknown · 출제 단원은 합침 */
function mergeParts(parts: unknown[]): unknown {
  if (parts.length === 1) return parts[0];
  const os = parts.map((p) => obj(p)), scs = os.map((o) => String(o.subject_check ?? ""));
  return {
    subject_check: scs.includes("mismatch") ? "mismatch" : scs.every((x) => x === scs[0]) ? scs[0] : "unknown",
    cover_scope_text: os.map((o) => o.cover_scope_text).find((v) => typeof v === "string" && v.trim()) ?? "",
    scope_units: [...new Set(os.flatMap((o) => (Array.isArray(o.scope_units) ? o.scope_units : [])))],
    questions: os.flatMap((o) => (Array.isArray(o.questions) ? o.questions : [])),
  };
}

/** ③ 문항 분석: 쪽 원문(사람이 고친 것이 있으면 그것)에서 앱이 만든 문항 목록(id · 이어진 문항 합침 · 공통 자료 — lib/exam_ai_qs.ts, 정답 뺌) + 시험 정보 + 선택 목록
 *  (단원은 이 학년·개정 목록, 이름마다 설명 — 없으면 빈 글).
 *  잘린 응답(출력 한도)이면 문항을 반씩 나눠 다시 부른다(원장님 프롬프트 94줄 · 총괄 결정 5). 한 문항까지 나눠도 잘리면 그 문항 번호와 함께 멈춘다.
 *  결과는 입력 문항마다 하나인지 앱이 대조해 빠짐·겹침·목록에 없는 문항을 analysis.issues 에, 응답 점검(키·자료형·허용값)을 analysis.checks 에 남긴다.
 *  '분석 뒤 원문 고침'(stale) 판정: 원문을 읽은 그 거래에서 쪽마다 고친 때(edited_at)를 analysis.seen 에 적어 두고, 지금 값과 견준다(검수 Rv286 꼭 1 —
 *  AI 를 기다리는 동안 고친 원문도 잡고, 서버 함수와 DB 의 시계 차이도 없다) */
async function analyzeStep(ws: string, runId: number, until: number): Promise<StepOut> {
  const prep = await db(async (tx) => {
    const r = await runById(tx, ws, runId);
    if (!r) fail("분석을 찾지 못했습니다.");
    const layout = await layoutOf(tx, r!.center_id, r!.subject), lists = await codeLists(tx, ws, r!.subject, r!.level, r!.grade, r!.school_year);
    const pages = await tx`select page_key, coalesce(transcript_edit, transcript) as t, coalesce(edited_at::text, '') as ea, coalesce(nullif(fixed_path, ''), image_path) as img
      from exam_analysis.ai_pages where run_id = ${runId} and status = 'read' order by seq`;
    const notes = await unitNotes(tx, ws, r!.subject, r!.level);
    return { r: r!, layout, lists, pages, notes, p: await stepPrompts(tx, ws, ["common", analyzeKey(layout)]) };
  });
  const { lists } = prep;
  const seen = Object.fromEntries(prep.pages.map((x) => [x.page_key as string, x.ea as string]));
  const items = transcriptItems(prep.pages as unknown as { page_key: string; t: unknown }[]);
  const scope = prep.pages.map((x) => (x.t as { cover_scope_text?: unknown } | null)?.cover_scope_text).find((v) => typeof v === "string" && v.trim()) ?? "";
  const base = { exam: examInfo(prep.r), units: lists.unit.map((name) => ({ name, description: prep.notes.get(name) ?? "" })), forms: lists.form, difficulties: lists.difficulty,
    qtypes: lists.qtype, sources: lists.source, variants: lists.variant, cover_scope_text: scope };
  const head = `${prep.p.text.common}\n\n${prep.p.text[analyzeKey(prep.layout)]}\n\n[입력]\n`;
  const parts: unknown[] = [];
  let calls = 0;
  // 그림이 있는 문항은 그 그림을 함께 보낸다(원장님 프롬프트 ③ '함께 제공된 그림을 활용' — 총괄 결정): 그림이 있는 쪽의 그림 전체 + 그 쪽 id.
  //   문항 blocks 의 figure box(0~1000, 쪽 기준)가 그 쪽 그림에서의 자리다. 쪽 그림이 없는 옛 스캔 PDF 분석은 글만. 한 번에 FIG_PAGES 쪽까지
  const img = new Map(prep.pages.map((x) => [x.page_key as string, String(x.img ?? "")])), got = new Map<string, Promise<Uint8Array>>();
  const figs = async (its: TItem[]): Promise<Part[]> => {
    const keys = [...new Set(its.flatMap((q) => [...q.blocks, ...q.shared.flatMap((x) => x.blocks)]).filter((b) => b.type === "figure").map((b) => b.page))]
      .filter((k) => img.get(k) && !directPage(img.get(k)!)).slice(0, FIG_PAGES);
    const out: Part[] = [];
    for (const k of keys) {
      if (!got.has(k)) got.set(k, pageImage(img.get(k)!));
      out.push({ text: `[그림 쪽 ${k}] 아래 그림은 쪽 ${k} 전체다. 문항 blocks 의 figure box([위,왼쪽,아래,오른쪽], 0~1000)가 이 쪽에서 그 그림의 자리다.` },
        { inline_data: { mime_type: "image/jpeg", data: encodeBase64(await got.get(k)!) } });
    }
    return out;
  };
  const run = async (its: TItem[]): Promise<void> => {
    calls++;
    try { parts.push((await textJson(prep.p.key, head + JSON.stringify({ ...base, ...analyzeInput(its) }), until, await figs(its))).data); } catch (e) {
      if (!(e instanceof Fail && e.code === CUT_CODE)) throw calls > 1 && e instanceof Fail ? new Fail(`출력 한도 때문에 문항을 나눠 다시 부르다가 멈췄습니다: ${e.message}`, e.status, e.code) : e;
      if (its.length < 2) fail(`${CUT_MSG} 문항을 하나씩 나눠 불러도 잘렸습니다(${its[0]?.number || its[0]?.id || "?"}번). [분석 다시]를 눌러 주세요.`, 502, CUT_CODE);
      const h = Math.ceil(its.length / 2);
      await run(its.slice(0, h));
      await run(its.slice(h));
    }
  };
  await run(items);
  const data = mergeParts(parts);
  const a = analyzeOf(data, prep.layout, { ids: items.map((q) => q.id), lists: { form: lists.form, unit: lists.unit, difficulty: lists.difficulty, qtype: lists.qtype } });
  const raw = JSON.stringify(data).length > 400_000 ? { questions: a.info, subject_check: a.subject_check, trimmed: true } : data;
  const issues = analysisIssues(items, a.questions.map((q, i) => ({ id: a.info[i]?.id ?? "", no: q.no })));
  const at = new Date().toISOString();
  const draft: Draft = { questions: a.questions, comment: "", author: "", ids: a.questions.map((_, i) => a.info[i]?.id ?? ""), cats: a.cats };
  const analysis = { raw, info: a.info, subject_check: a.subject_check, issues, at, seen, checks: a.checks, scope_units: a.scope_units, cover_scope_text: a.cover_scope_text || scope, calls };
  return {
    write: async (tx) => {
      await keepNotes(tx, runId, draft);
      await tx`update exam_analysis.ai_runs set analysis = ${tx.json(analysis as never)}, draft = ${tx.json(draft as never)},
                draft_ver = draft_ver + 1, status = 'review', updated_at = now() where id = ${runId} and status in ('analyzing', 'review')`;
      await runMeta(tx, runId, prep.p.key.model, prep.p.vers);
    },
  };
}

/** [분석 다시] 때 앞 초안에서 사람이 쓴 비고는 그대로 둔다(총괄 결정 12-22): 같은 문항 id 의 앞 비고가 비어 있지 않고 앞 AI note 와 다르면 사람이 쓴 것 */
async function keepNotes(tx: Tx, runId: number, draft: Draft): Promise<void> {
  const [p] = await tx`select draft, analysis from exam_analysis.ai_runs where id = ${runId}`;
  const prev = p?.draft as Draft | null, info = ((p?.analysis as { info?: { id: string; note?: string }[] } | null)?.info ?? []);
  if (!prev?.ids?.length) return;
  draft.ids?.forEach((id, i) => {
    const j = id ? prev.ids!.indexOf(id) : -1;
    const was = j >= 0 ? String(prev.questions[j]?.note ?? "") : "";
    if (was.trim() && was !== (info.find((x) => x.id === id)?.note ?? "")) draft.questions[i].note = was;
  });
}

/** 시험 정보 대조: 쪽마다 시험 정보(사람이 고친 원문에 detected_meta 가 있으면 그것, 없으면 AI 원본)를 합쳐 지금 열쇠와 판정하고 기록한다.
 *  다르면 상태 'meta'(멈춤), 같으면 'analyzing'. ② 끝(finishPhase)과 [고친 원문으로 다시 판정](anaAiMeta recheck)이 같이 쓴다 */
export async function judgeRun(tx: Tx, ws: string, r: RunRow): Promise<MetaCheck> {
  const pages = await tx`select page_key, coalesce(transcript_edit->'detected_meta', transcript->'detected_meta') as meta
    from exam_analysis.ai_pages where run_id = ${r.id} order by seq`;
  const merged = mergeMeta(pages.map((p) => ({ page_key: p.page_key as string, meta: p.meta })));
  const roster = await tx`select s.id::int as id, s.name, s.center_id::int as center_id from org.schools s join org.centers c on c.id = s.center_id
    where s.workspace_id = ${ws} and s.level = ${r.level} and c.kind = 'current' and c.active`;
  const subjects = (await tx`select name from exam_analysis.subjects where center_id = ${r.center_id}`).map((x) => x.name as string);
  // 선생님이 '같은 학교'라고 확인한 시험지 학교 글자(anaAiMeta school_ok)는 다시 판정해도 이어 간다
  const schoolOk = String((r.meta_check as MetaCheck | null)?.school_ok ?? "");
  const check = judgeMeta(merged, curKey(r), roster as unknown as { id: number; name: string; center_id: number }[], subjects, schoolOk);
  // 같으면 한글 변환 전용(mode hwpx)은 바로 검수(원문)로, 아니면 ③ 분석으로
  await tx`update exam_analysis.ai_runs set detected_meta = ${tx.json(merged as never)}, meta_check = ${tx.json(check as never)},
            status = ${check.mismatch ? "meta" : r.mode === "hwpx" ? "review" : "analyzing"}, updated_at = now() where id = ${r.id}`;
  return check;
}

/** 작업 끝(마지막 단계 저장과 같은 트랜잭션): 다음 상태 정하기·다음 작업 만들기. 돌려줌 = 작업 끝 글 */
async function finishPhase(tx: Tx, ws: string, kind: ExamJobKind, runId: number, by: string): Promise<string> {
  const r = await runById(tx, ws, runId, true);
  if (r?.status === "confirmed" && kind === "exam_analyze") return await summaryDone(tx, runId); // ④ 총평(확정 뒤)
  if (!r || ["confirmed", "cancelled"].includes(r.status)) return "분석이 이미 끝나 결과를 버렸습니다.";
  const [{ failed }] = await tx`select count(*) filter (where status = 'failed')::int as failed from exam_analysis.ai_pages where run_id = ${runId}`;
  const stopAt = async (msg: string) => { await tx`update exam_analysis.ai_runs set error = ${msg}, updated_at = now() where id = ${runId}`; return msg; };
  // AI 쪽 까닭(키 · 모델 이름 · 한도 · 시간 · 붐빔)이면 무엇을 고치면 되는지 같이 적는다(총괄 결정 12-25)
  const why = failed ? aiWhy((await tx`select distinct error from exam_analysis.ai_pages where run_id = ${runId} and status = 'failed'`).map((x) => String(x.error ?? ""))) : "";
  if (kind === "exam_orient") {
    if (failed) return await stopAt(`${failed}쪽의 방향을 확인하지 못했습니다. ${why || "[다시 하기]를 눌러 주세요."}`);
    // 돌릴 쪽이나 AI 가 방향을 정하지 못한 쪽(null)이 있으면 'rotate' 에서 선생님이 각도를 확인·고친 뒤 올린다(자동으로 돌리지 않음 — 독립 점검 Rvk98 꼭 고칠 것 8 · 총괄 ㉳)
    const [{ n }] = await tx`select count(*)::int as n from exam_analysis.ai_pages where run_id = ${runId} and (rotate_cw in (90, 180, 270) or rotate_cw is null)`;
    if (n) { await tx`update exam_analysis.ai_runs set status = 'rotate', updated_at = now() where id = ${runId}`; return `쪽 방향을 확인했습니다. 방향을 확인할 쪽 ${n}장`; }
    await tx`update exam_analysis.ai_runs set status = 'reading', updated_at = now() where id = ${runId}`;
    await newReadJob(tx, ws, by, runId);
    return "쪽 방향을 확인했습니다.";
  }
  if (kind === "exam_read") {
    if (failed) {
      // 잘린 응답(출력 한도)은 읽기 실패와 나누어 알린다(총괄 결정 5)
      const [{ cut }] = await tx`select count(*)::int as cut from exam_analysis.ai_pages where run_id = ${runId} and status = 'failed' and error like ${CUT_MSG.slice(0, 20) + "%"}`;
      return await stopAt(`${failed}쪽을 읽지 못했습니다${cut ? `(그중 ${cut}쪽은 결과가 출력 한도에서 잘림)` : ""}. ${why ? `${why} ` : ""}[다시 하기]를 누르면 그 쪽만 다시 읽습니다.`);
    }
    const [{ read }] = await tx`select count(*)::int as read from exam_analysis.ai_pages where run_id = ${runId} and status = 'read'`;
    if (!read) return await stopAt("시험지에서 읽은 쪽이 없습니다. [다시 하기]를 눌러 주세요.");
    const { mismatch } = await judgeRun(tx, ws, r);
    if (mismatch) return "시험지 정보가 고른 값과 다릅니다. 확인해 주세요.";
    if (r.mode === "hwpx") return "시험지 글자를 모두 읽었습니다. 원문을 확인한 뒤 한글 파일로 받으세요."; // 한글 변환 전용: ③④ 없이 검수(원문)
    await newJob(tx, ws, by, runId, "exam_analyze", ["analyze"]); // ④ 총평은 확정 뒤(lib/exam_ai_sum.ts)
    return "시험지 글자를 모두 읽었습니다.";
  }
  return "분석을 마쳤습니다. 검수한 뒤 확정해 주세요.";
}

/** 올림 확인 뒤(파일 확인은 트랜잭션 밖에서 마침): 상태가 아직 올리는 중이면 파일 크기 기록 → ① 쪽 방향 작업을 만들고 잡는다(다시 보내도 작업 하나).
 *  pages = 0(스캔 PDF 바로 분석 — 쪽 그림 없음)이면 ① 을 건너뛰고 바로 ② 글자 읽기(PDF 파일마다 한 단계) */
export function beginOrient(ws: string, by: string, runId: number, sizes: Map<string, number>, pages: number) {
  return db(async (tx) => {
    const r = await runById(tx, ws, runId, true);
    if (!r || r.status !== "uploading") return { again: true, job_id: r?.job_id ?? null, claim: null };
    for (const [path, n] of sizes) await tx`update exam_analysis.ai_files set file_size = ${n} where run_id = ${r.id} and storage_path = ${path}`;
    const direct = pages === 0;
    await tx`update exam_analysis.ai_runs set status = ${direct ? "reading" : "orienting"}, updated_at = now() where id = ${r.id}`;
    const id = direct ? await newReadJob(tx, ws, by, r.id) : await newJob(tx, ws, by, r.id, "exam_orient", ["orient"]);
    await log(tx, by, "문항 분석 AI 올림", { run_id: r.id, files: sizes.size, pages, ...(direct ? { pdf_direct: true } : {}) }, ws, AREA);
    return { again: false, job_id: id as string | null, claim: await claimStep(tx, id) };
  });
}

/** 보정 그림 올림 확인 뒤: 상태가 아직 rotate 면 보정 그림 위치 기록 → ② 글자 읽기 작업을 만들고 잡는다 */
export function beginRead(ws: string, by: string, runId: number, pages: { page_key: string; path: string }[]) {
  return db(async (tx) => {
    const r = await runById(tx, ws, runId, true);
    if (!r || r.status !== "rotate") return { again: true, job_id: r?.job_id ?? null, claim: null };
    for (const x of pages) await tx`update exam_analysis.ai_pages set fixed_path = ${x.path} where run_id = ${r.id} and page_key = ${x.page_key}`;
    await tx`update exam_analysis.ai_runs set status = 'reading', updated_at = now() where id = ${r.id}`;
    const id = await newReadJob(tx, ws, by, r.id);
    await log(tx, by, "문항 분석 AI 쪽 돌림", { run_id: r.id, pages: pages.length }, ws, AREA);
    return { again: false, job_id: id as string | null, claim: await claimStep(tx, id) };
  });
}
