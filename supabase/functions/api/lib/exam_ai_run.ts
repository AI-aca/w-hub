// 시험지 AI 분석(항목 150) — 분석 한 번(exam_analysis.ai_runs) 읽기·범위 확인·작업 만들기. 동작(areas/analysis/ai*.ts)과 작업(lib/exam_ai_job.ts)이 같이 쓴다.
//   범위: 분석의 학교가 이 작업공간·지금 운영 센터·계정 범위 안이어야 한다(문항 분석과 같은 paperSchool — 타 센터 403).
//   작업: core.jobs(area analysis, kind exam_orient·exam_read·exam_analyze, target {run_id}). 사람을 기다리는 상태(회전·미스매칭·검수)는 ai_runs.status 가 맡는다.
import type { Tx } from "./db.ts";
import type { AreaAccess } from "./perm.ts";
import { fail, numIn } from "./util.ts";
import { paperSchool } from "./paper_scope.ts";
import { type CodeKind, foldNote, type Question, unitOptions } from "./paper_calc.ts";
import { pdfGaps } from "./exam_ai_pdf.ts";
import { cleanNo } from "./hwpx/tidy.ts";
import { type CurKey, META_KO, type MetaField } from "./exam_ai_meta.ts";
import { plainEnds } from "./exam_ai_text.ts";
import { type Look, lookChecks } from "./exam_ai_look.ts";
import { NOT_EXAM, pointsSummary, readChecks, transcriptItems, transcriptLoose } from "./exam_ai_qs.ts";
import { josa } from "./josa.ts";

export const AREA = "analysis";
export type ExamJobKind = "exam_orient" | "exam_read" | "exam_analyze";
export const OPEN_RUN = ["uploading", "orienting", "rotate", "reading", "meta", "analyzing", "review"] as const;
/** ids: 줄마다 AI 문항 id(analysis.info[].id — AI 메모를 줄 차례가 아니라 id 로 찾는다. 사람이 더한 줄은 "") */
/** cats: 줄마다 범주(일반/교과·신경향·융합, 빈 값 = 모름 — 확정 때 paper_questions.category, 0037) */
export interface Draft { questions: Question[]; comment: string; author: string; ids?: string[]; cats?: string[] }
export interface RunRow {
  id: number; workspace_id: string; school_id: number; school: string; level: "중" | "고"; center_id: number;
  school_year: number; subject: string; grade: number; semester: number; period: "중간" | "기말";
  status: string; job_id: string | null; meta_check: unknown; meta_choice: string; draft: Draft | null; draft_ver: number;
  base_paper_ver: number; /** 시작(또는 시험 정보 바꿈) 때의 시험 번호(0 = 없었음, null = 0037 전에 만든 분석 — 모름) */ base_paper_id: number | null; paper_id: number | null; error: string; created_by: string; created_at: string; updated_at: string;
  confirmed_by: string; confirmed_at: string | null; summary: string; model: string;
  /** full = 분석·총평까지 · hwpx = 한글 변환 전용(1·2·5단계, 0037) */ mode: "full" | "hwpx";
}

/** 분석 한 줄(학교 이름·학교급·센터 포함). lock = 분석 줄 잠금(for update) — 상태를 바꾸는 동작은 모두 이 잠금을 먼저 잡는다 */
export async function runById(tx: Tx, ws: string, id: number, lock = false): Promise<RunRow | null> {
  // 잠금은 분석 줄 하나만 먼저 잡고, 학교와 잇는 읽기는 잠금을 얻은 뒤 따로 한다(기다리는 동안 다른 쪽이 열쇠 학교를 바꾸면
  // 잇기와 같이 잠그는 읽기는 다시 확인에서 줄을 놓쳐 '없는 분석'이 된다 — 미스매칭 바꾸기 동시 시험에서 확인)
  if (lock && !(await tx`select 1 from exam_analysis.ai_runs where id = ${id} and workspace_id = ${ws} for update`).length) return null;
  const [r] = await tx`select r.id::int as id, r.workspace_id, r.school_id::int as school_id, s.name as school, s.level, s.center_id::int as center_id,
      r.school_year, r.subject, r.grade, r.semester, r.period, r.status, r.job_id::text as job_id, r.meta_check, r.meta_choice, r.draft, r.draft_ver,
      r.base_paper_ver, r.base_paper_id::int as base_paper_id, r.paper_id::int as paper_id, r.error, r.created_by, r.created_at, r.updated_at, r.confirmed_by, r.confirmed_at, r.summary, r.model, r.mode
    from exam_analysis.ai_runs r join org.schools s on s.id = r.school_id where r.id = ${id} and r.workspace_id = ${ws}`;
  if (r?.draft?.questions) r.draft = { ...r.draft, questions: (r.draft.questions as Question[]).map(foldNote) }; // 비고 칸이 있을 때 만든 초안(12-29 전): 비고를 세부 내용에 보이게
  return (r as unknown as RunRow) ?? null;
}

/** 화면이 보낸 분석 번호 → 분석(없으면 404, 범위 밖 403) */
export async function runOf(tx: Tx, ws: string, access: AreaAccess, v: unknown, lock = false): Promise<RunRow> {
  const r = await runById(tx, ws, numIn(v, "분석 번호"), lock);
  if (!r) fail("없는 시험지 AI 분석입니다.", 404, "not_found");
  await paperSchool(tx, ws, access, r!.school_id);
  return r!;
}

/** 분석의 지금 열쇠(문항 분석 동작 body 모양 — paperKey 로 다시 검사할 때) */
export const keyBody = (r: RunRow) => ({ school_id: r.school_id, school_year: r.school_year, subject: r.subject, grade: r.grade, semester: r.semester, period: r.period });
export const curKey = (r: RunRow): CurKey => ({ school_id: r.school_id, school: r.school, year: r.school_year, grade: r.grade, semester: r.semester, period: r.period, subject: r.subject, center_id: r.center_id });

/** 상태 확인(아니면 409 bad_state, 쉬운 말) */
export function needState(r: RunRow, ok: readonly string[], what: string): void {
  if (r.status === "confirmed") fail("이미 확정한 분석입니다.", 409, "bad_state");
  if (r.status === "cancelled") fail("취소한 분석입니다.", 409, "bad_state");
  if (!ok.includes(r.status)) fail(`지금은 ${josa(what, "을")} 할 수 없습니다(분석 상태: ${r.status}).`, 409, "bad_state");
}

/** 이 분석의 작업이 진행 중(대기·진행)인지 */
export async function jobOpen(tx: Tx, r: RunRow): Promise<boolean> {
  if (!r.job_id) return false;
  const [j] = await tx`select status from core.jobs where id = ${r.job_id}`;
  return j?.status === "queued" || j?.status === "running";
}

/** 새 작업(대기)을 만들고 분석의 지금 작업으로 건다. 잡기·돌리기는 부르는 쪽(동작이면 claimStep → after 에서 startStep, 작업 끝이면 다음 진행 확인이) */
export async function newJob(tx: Tx, ws: string, by: string, runId: number, kind: ExamJobKind, plan: string[], extra: Record<string, unknown> = {}): Promise<string> {
  const result = { plan, run_id: runId, ...extra };
  const [j] = await tx`insert into core.jobs (workspace_id, area, kind, target, status, steps, message, result, created_by)
    values (${ws}, ${AREA}, ${kind}, ${tx.json({ run_id: runId } as never)}, 'queued', ${Math.max(1, plan.length)}, '시작 대기', ${tx.json(result as never)}, ${by})
    returning id::text as id`;
  await tx`update exam_analysis.ai_runs set job_id = ${j.id}, error = '', updated_at = now() where id = ${runId}`;
  return j.id as string;
}

/** 글자 읽기 작업의 단계: 쪽 4장씩(쪽이 많으면 단계가 늘어남 — 한 단계가 서버 함수 실행 한도 안에서 끝나게) */
export const READ_CHUNK = 4;
export const readPlan = (n: number): string[] => Array.from({ length: Math.max(1, Math.ceil(n / READ_CHUNK)) }, (_, i) => `read:${i}`);
/** 스캔 PDF 바로 분석인 분석인지: 쪽 그림 쪽 줄이 하나도 없다(시작 때 쪽 그림 없이 PDF 만 — 쪽 줄은 ② 가 PDF 위치로 만든다, exam_ai_store directPage) */
export async function directRun(tx: Tx, runId: number): Promise<boolean> {
  const [x] = await tx`select count(*)::int as n from exam_analysis.ai_pages where run_id = ${runId} and image_path !~ '/src/[0-9]+\\.pdf$'`;
  return x.n === 0;
}
/** 스캔 PDF 바로 분석의 글자 읽기 단계: 아직 쪽이 없거나 못 읽은 쪽이 남은 PDF 파일마다 하나(readpdf:<파일 순서>, 파일 하나를 AI 한 번에) */
async function pdfReadPlan(tx: Tx, runId: number): Promise<string[]> {
  const fs = await tx`select f.seq from exam_analysis.ai_files f where f.run_id = ${runId} and f.kind = 'pdf'
      and (not exists (select 1 from exam_analysis.ai_pages p where p.file_id = f.id) or exists (select 1 from exam_analysis.ai_pages p where p.file_id = f.id and p.status <> 'read'))
    order by f.seq`;
  return fs.map((f) => `readpdf:${f.seq}`);
}
export async function newReadJob(tx: Tx, ws: string, by: string, runId: number): Promise<string> {
  if (await directRun(tx, runId)) {
    const plan = await pdfReadPlan(tx, runId);
    if (plan.length) return await newJob(tx, ws, by, runId, "exam_read", plan, { pages: [] });
  }
  const ids = (await tx`select id::int as id from exam_analysis.ai_pages where run_id = ${runId} and status <> 'read' order by seq`).map((x) => x.id as number);
  return await newJob(tx, ws, by, runId, "exam_read", readPlan(ids.length), { pages: ids });
}

/** 과목 형식(basic·english) */
export async function layoutOf(tx: Tx, centerId: number, subject: string): Promise<string> {
  const [s] = await tx`select layout from exam_analysis.subjects where center_id = ${centerId} and name = ${subject}`;
  return String(s?.layout ?? "basic");
}

/** 이 시험의 선택 목록: 칸 → 허용 이름들(단원은 이 시험 학년·개정 목록 — 문항 입력의 단원 고르기와 같은 unitOptions) */
export async function codeLists(tx: Tx, ws: string, subject: string, level: string, grade: number, year: number): Promise<Record<CodeKind, string[]>> {
  const rows = await tx`select kind, name from exam_analysis.codes where workspace_id = ${ws} and subject = ${subject} and level = ${level} order by sort, id`;
  const of = (k: CodeKind) => rows.filter((x) => x.kind === k).map((x) => x.name as string);
  return { form: of("form"), source: of("source"), qtype: of("qtype"), difficulty: of("difficulty"), variant: of("variant"), unit: unitOptions(of("unit"), level, grade, year, "") };
}

/** 쪽 목록(화면용, 원문은 with 일 때만) */
export async function pagesOf(tx: Tx, runId: number, withText = false) {
  // ea = 고친 때 글자(원문 고치기의 base — 다른 분이 그사이 고쳤는지, anaAiPageEdit)
  const text = withText ? tx`, transcript, transcript_edit, edited_by, edited_at, coalesce(edited_at::text, '') as ea` : tx``;
  return await tx`select page_key, seq, status, rotate_cw, orient_note, page_kind, width, height, fixed_path <> '' as fixed, error ${text}
    from exam_analysis.ai_pages where run_id = ${runId} order by seq`;
}

/** 스캔 PDF 바로 분석: 파일마다 AI 가 읽지 않은 쪽 · 쪽 번호를 믿지 못한 파일(검수 화면 경고 — 문항이 통째로 빠질 수 있음). 쪽 그림으로 올린 분석은 [] */
export async function pdfGapsOf(tx: Tx, runId: number) {
  const rows = await tx`select f.seq::int as file, p.transcript->'pdf_page' as page, p.transcript->'pdf_pages' as pages from exam_analysis.ai_pages p
    join exam_analysis.ai_files f on f.id = p.file_id where p.run_id = ${runId} and f.kind = 'pdf' and p.image_path = f.storage_path and p.status = 'read'`;
  return pdfGaps(rows as unknown as { file: number; page: unknown; pages: unknown }[]);
}

/** 검수 화면 확인 거리(lib/exam_ai_qs.ts): 원문 검사(쪽·문항마다 까닭) · 배점 합계와 배점 미확인 문항 · 분석 대조(빠짐·겹침·목록에 없음) ·
 *  원문이 분석한 뒤 바뀌었는지(stale — 사람이 원문을 고친 때 > 분석한 때 → [분석 다시]) · 원문 문항 수 */
export async function checksOf(tx: Tx, runId: number) {
  const ps = await tx`select page_key, coalesce(transcript_edit, transcript) as t, edited_at, coalesce(edited_at::text, '') as ea from exam_analysis.ai_pages
    where run_id = ${runId} and status = 'read' order by seq`;
  const items = transcriptItems(ps as unknown as { page_key: string; t: unknown }[]);
  const pl = ps as unknown as { page_key: string; t: unknown }[];
  // 확인 거리는 자르기 전 전체로 센다(검수 Rv286 꼭 2 — 60개에서 자른 뒤 세면 뒤쪽 '잇지 못한 원문'·'번호로 이은 곳'이 빠져 확정 관문을 건너뜀). 화면에는 종류마다 나눠 60개까지
  const all = [...ps.flatMap((p) => readChecks(p.t).map((x) => ({ page: p.page_key as string, ...x }))), ...transcriptLoose(pl), ...linkChecks(pl)];
  const read = trimRead(all, 60);
  const [a] = await tx`select analysis->'issues' as issues, analysis->>'at' as at, analysis->'seen' as seen, analysis->'info' as info, analysis->>'subject_check' as subject_check,
      analysis->'checks' as an_checks, analysis->'scope_units' as scope_units, analysis->>'cover_scope_text' as cover_scope_text,
      meta_check->'unknown' as unknown, draft, mode from exam_analysis.ai_runs where id = ${runId}`;
  // 분석 뒤 원문 고침: 분석이 원문을 읽을 때 적은 쪽마다 고친 때(seen)와 지금 값이 다른 쪽이 있으면(쪽이 생기거나 없어져도). seen 이 없는 옛 분석은 시각 비교
  const seen = a?.seen && typeof a.seen === "object" ? a.seen as Record<string, string> : null;
  const stale = !!a?.at && (seen
    ? ps.some((p) => (seen[p.page_key as string] ?? null) !== p.ea) || Object.keys(seen).some((k) => !ps.some((p) => p.page_key === k))
    : Math.max(0, ...ps.map((p) => (p.edited_at ? new Date(p.edited_at as string).getTime() : 0))) > new Date(a.at as string).getTime());
  const orient = (await tx`select page_key, orient_note from exam_analysis.ai_pages where run_id = ${runId} and rotate_cw is null and status <> 'pending' and image_path !~ '/src/[0-9]+\\.pdf$' order by seq`)
    .map((p) => ({ page: p.page_key as string, note: String(p.orient_note ?? "") }));
  const issues = (a?.issues ?? null) as { missing: string[]; dup: string[]; extra: string[] } | null;
  const tone = ((a?.draft as { questions?: Question[] } | null)?.questions ?? []).flatMap((q, i) => (plainEnds(q.content).length ? [q.no || `${i + 1}번째 줄`] : []));
  const anChecks = (Array.isArray(a?.an_checks) ? a.an_checks : []) as { id: string; number: string; reason: string }[];
  const base = { read, read_total: all.length, points: pointsSummary(items), issues, stale, items: items.length, orient, an_checks: anChecks.slice(0, 30), tone,
    scope_units: (Array.isArray(a?.scope_units) ? a.scope_units : []) as string[], cover_scope_text: String(a?.cover_scope_text ?? ""), mode: String(a?.mode ?? "full") };
  return { ...base, todo: todoOf({ ...base, all, look: lookChecks(items), anChecks, edits: ps.map((p) => `${p.page_key}${p.ea}`).join("|") }, a ?? {}, await pdfGapsOf(tx, runId)) };
}

/** 화면에 보낼 원문 점검: 잇지 못한 원문(loose) · AI 확인 요청·번호로 이은 곳(review) · 그 밖에서 종류마다 max/3 개까지 먼저, 남은 자리는 차례대로 */
function trimRead<T extends { review?: boolean; loose?: boolean }>(all: T[], max: number): T[] {
  if (all.length <= max) return all;
  const kinds = [(x: T) => !!x.loose, (x: T) => !!x.review && !x.loose, (x: T) => !x.review && !x.loose], per = Math.floor(max / 3), pick = new Set<number>();
  for (const k of kinds) { let n = 0; all.forEach((x, i) => { if (n < per && k(x)) { pick.add(i); n++; } }); }
  for (let i = 0; i < all.length && pick.size < max; i++) pick.add(i);
  return all.filter((_, i) => pick.has(i));
}
/** 짧은 지문(확인 열쇠에 붙임 — 내용이 바뀌면 다시 확인받는다) */
const fp = (v: unknown): string => { const s = JSON.stringify(v) ?? ""; let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };

/** 앱이 continued 표시 없이 앞 문항과 번호가 같아 한 문항으로 이은 곳(쪽을 넘어 다시 적은 번호일 수도, 다른 문항일 수도 — 선생님이 확인. 한글 파일 검수 Hx7 꼭 6 · 독립 점검 Rvk98 꼭 9).
 *  번호 없는 문항·어느 문항 것인지 모르는 공통 자료는 transcriptLoose(exam_ai_qs.ts)가 따로 알린다. [원문 보기·고치기]에서 번호·이어짐·적용 문항을 고친다 */
function linkChecks(pages: { page_key: string; t: unknown }[]): { page: string; number: string; reason: string; review: boolean }[] {
  const out: { page: string; number: string; reason: string; review: boolean }[] = [];
  let last = "";
  for (const p of pages) {
    const t = (p.t && typeof p.t === "object" ? p.t : {}) as Record<string, unknown>;
    if (NOT_EXAM.includes(String(t.kind ?? "").trim())) continue;
    for (const q0 of Array.isArray(t.questions) ? t.questions : []) {
      const q = (q0 ?? {}) as Record<string, unknown>, n = cleanNo(q.number); // 끝 마침표는 같은 번호(exam_ai_qs.ts numKey 와 같게)
      if (n && q.continued !== true && n.replace(/\s+/g, "") === last.replace(/\s+/g, "")) out.push({ page: p.page_key, number: n, reason: "앞 문항과 번호가 같아 한 문항으로 이었음 — 맞는지 확인", review: true });
      if (n) last = n;
    }
  }
  return out;
}

/** 총평이 쓴 문항 표의 지문(번호·형태·단원·난이도·내용) — 총평과 함께 ai_runs.stats.sig 에 남긴다 */
export function qsSig(qs: Question[]): string {
  const s = JSON.stringify(qs.map((q) => [q.no, q.form, q.unit, q.difficulty, q.content]));
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return `${qs.length}:${h.toString(36)}`;
}

/** 확정 전에 선생님이 하나씩 확인했다고 눌러야 하는 것(독립 점검 Rvk98 꼭 고칠 것 5 · 총괄 ㉰). key 가 같으면 같은 확인 거리 — anaAiConfirm 의 acks 에 모두 있어야 확정한다.
 *  AI 가 확인 필요라 한 줄(uncertain) · 읽지 않은 PDF 쪽 · 분석 빠짐/겹침/목록에 없음 · 문항 수 다름 · 과목 불일치 · 분석 뒤 원문 고침 · 확인 못 한 시험 정보 · AI 확인 요청(review·〔판독 확인〕) · 방향을 못 정한 쪽 · 시험지와 견주어 볼 곳(밑줄·선지·그림 자리 — lib/exam_ai_look.ts) */
export interface Todo { key: string; text: string }
type ReadCheck = { page: string; number: string; reason: string; review?: boolean; loose?: boolean };
/** 열쇠 = 종류 + 개수·지문(검수 Rv286 좋은 4): 선생님이 확인한 뒤 개수나 내용이 바뀌면 열쇠가 달라져 다시 확인해야 확정된다 */
function todoOf(c: { all: ReadCheck[]; look: Look[]; issues: { missing: string[]; dup: string[]; extra: string[] } | null; stale: boolean; items: number; orient: { page: string; note: string }[];
  anChecks: { id: string; number: string; reason: string }[]; edits: string },
  a: Record<string, unknown>, gaps: { file: number; missing: number[]; untrusted: boolean }[]): Todo[] {
  const out: Todo[] = [];
  const d = (a.draft ?? null) as Draft | null, info = (Array.isArray(a.info) ? a.info : []) as { id: string; uncertain?: string[] }[];
  const qs = d?.questions ?? [], ids = d?.ids && d.ids.length === qs.length ? d.ids : null;
  qs.forEach((q, i) => {
    const n = ids ? info.find((x) => !!ids[i] && x.id === ids[i]) : info[i];
    if (n?.uncertain?.length) out.push({ key: `unc:${ids?.[i] || `#${i}`}`, text: `${q.no || `${i + 1}번째 줄`}: AI 가 확인 필요라고 함${n.uncertain.includes("*") ? "" : `(${n.uncertain.join(", ")})`}` });
  });
  for (const g of gaps) out.push({ key: `gap:${g.file}:${g.untrusted ? "u" : g.missing.join(".")}`, text: g.untrusted ? `PDF ${g.file}번 파일: 쪽 번호를 확인하지 못함(문항이 빠졌는지 확인)` : `PDF ${g.file}번 파일: AI 가 ${g.missing.join(", ")}쪽을 읽지 않음` });
  const is = c.issues;
  if (is && (is.missing.length || is.dup.length || is.extra.length)) out.push({ key: `issues:${is.missing.length}/${is.dup.length}/${is.extra.length}:${fp(is)}`, text: "AI 분석과 원문 문항이 맞지 않음(빠짐·겹침·목록에 없음 — 위 빨간 줄)" });
  if (qs.length && c.items && qs.length !== c.items) out.push({ key: `count:${qs.length}/${c.items}`, text: `초안 문항 ${qs.length}개 ≠ 원문 문항 ${c.items}개` });
  if (a.subject_check === "mismatch") out.push({ key: "subject", text: "AI 가 시험지 과목이 고른 과목과 다르다고 함" });
  if (c.anChecks.length) out.push({ key: `an:${c.anChecks.length}:${fp(c.anChecks)}`, text: `AI 분석 응답 점검 ${c.anChecks.length}건(키·자료형·허용값 — 위 '분석 응답 점검')` });
  if (c.stale) out.push({ key: `stale:${fp(c.edits)}`, text: "분석한 뒤에 원문을 고쳤는데 분석을 다시 하지 않음" });
  const unknown = Array.isArray(a.unknown) ? (a.unknown as string[]) : [];
  if (unknown.length) out.push({ key: `meta:${unknown.join(".")}`, text: `시험지에서 확인 못 한 시험 정보(${unknown.map((f) => META_KO[f as MetaField] ?? f).join(", ")}) — 고른 정보가 맞는지` });
  const rv = c.all.filter((x) => x.review);
  if (rv.length) out.push({ key: `review:${rv.length}:${fp(rv)}`, text: `AI 의 확인 요청·앱이 번호로 이은 곳 ${rv.length}건(위 '시험지 원문 점검')` });
  const lo = c.all.filter((x) => x.loose);
  if (lo.length) out.push({ key: `loose:${lo.length}:${fp(lo)}`, text: `앱이 문항에 잇지 못한 원문 ${lo.length}곳(번호 없는 문항·어느 문항의 것인지 모르는 공통 자료) — [원문 보기·고치기]에서 고쳐 주세요(위 '시험지 원문 점검')` });
  for (const l of c.look) out.push({ key: `look:${l.kind}:${fp(l.numbers)}`, text: l.text });
  if (c.orient.length) out.push({ key: `orient:${c.orient.map((o) => o.page).join(".")}`, text: `방향을 정하지 못한 쪽: ${c.orient.map((o) => o.page).join(", ")}` });
  return out;
}
