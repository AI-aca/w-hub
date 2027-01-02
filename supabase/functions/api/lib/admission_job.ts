// 영재학교·과학고 입시 — 오래 걸리는 일(생기부 PDF 읽기 → 근거 뽑기·채점 → 조언)을 core.jobs 로 돌린다.
//   원본(생기부분석 v33): 업로드 → parse → extract → advise 를 화면이 차례로 부르고 작업마다 jobs 에 기록, 5초마다 확인, 8분 넘으면 실패.
//   W-HUB(검수 뒤, 52번 4-4 D-8): 원본처럼 **한 번 실행에 한 단계만** 돈다(서버 함수 실행 한도 안에서 끝나게).
//     - 작업 한 줄(core.jobs)에 단계 목록(result.plan)·지금 단계(step)를 두고, 한 단계가 끝나면 '다음 단계 대기'(queued)로 저장한다.
//     - 다음 단계는 화면의 진행 확인(admJobGet, 3초마다)이 잡아서 새 실행으로 돌린다(claimStep). 창을 닫으면 지금 단계까지만 하고 기다리며,
//       누가 이 학생 화면을 다시 열면 그 단계부터 이어진다. 합격 사례 뽑기만 저장까지 한 실행에서 잇는다(runStep 의 EX_CHAIN_MS).
//     - 잡기는 작업 줄을 잠그고(for update) 판단하므로 창 두 개가 같이 불러도 한 단계는 한 번만 돈다. 끝낼 때도 잡을 때 받은 표(run)가 같아야 저장한다.
//     - 한 단계가 STEP_LIMIT_MIN 동안 소식이 없으면 끊긴 것으로 보고 그 단계부터 한 번 더 한다. 또 끊기면 쉬운 말로 실패(화면 [다시 시작]).
//       조언 단계만 두 번 끊기면 진단은 남기고 '조언 못 만듦'으로 끝낸다.
//   결과(글자·진단·조언)는 단계가 끝날 때마다 저장한다. 다시 시작하면 글자가 있으면 바꾸기를 건너뛴다.
//   AI·저장소를 기다리는 동안 DB 연결을 잡지 않는다(단계마다 짧은 트랜잭션만, 5-D 검수 M-3).
//   조언 단계가 실패해도 진단은 남는다(원본과 같음). 조언 지시문만 없으면 진단을 저장하고 '조언 건너뜀'으로 끝낸다(총괄 결정 12-07, 52번 4-4 D-5).
//   오류 기록은 lib/errlog.ts 방식(값 없이). 작업 결과·오류 글에는 생기부 내용·학생 이름을 넣지 않는다.
import { db, type Tx } from "./db.ts";
import { errLog } from "./errlog.ts";
import { Fail, fail } from "./util.ts";
import { log } from "./audit.ts";
import { download, sha256Bytes } from "./storage.ts";
import { type AiBlock, aiBlock, aiKey, FO_AI, geminiJson, geminiPdf, missingPrompts, type PromptKey, promptsOf, softBlock, stepDeadline } from "./admission_ai.ts";
import { gateByStage, missingTermsOf, scoreByStage, type Stage, STAGES, withinStage } from "./admission_score.ts";
import { mergeExtract, stageNote } from "./admission_termtag.ts";
import { makeSciReport } from "./admission_scireport.ts";
import { adviceOf, advicePrep, advicePrompt, type Scores } from "./admission_advice.ts";
import { AREA, isForeign, RECORD_BUCKET, RECORD_MAX, scoringOf } from "./admission_scope.ts";
import { EX_KEYS, exExtract, exParse, exSave } from "./admission_exjob.ts";
import { EXEMPLAR_BUCKET } from "./admission_exemplar.ts";
import { FO_KEYS, FO_PROMPT_WHERE, foScore } from "./admission_foai.ts";
import { exAutoForStudent, inPool } from "./admission_exauto.ts"; import { adviceSum } from "./admission_aiseen.ts";
import { holdMsg, markOwner, mustOwn } from "./admission_owner.ts";

/** ex_parse·ex_extract = 합격 사례 파일(6-6, 대상 = exemplar_file_id, 학생 없음 — 관리만 보는 admExJobGet 으로 진행 확인)
 *  record_fo = 외고·국제고(작업공간 B) 생기부 AI 자동 채점(7-D, 단계 fo_score — lib/admission_foai.ts) */
export type JobKind = "record_parse" | "record_diag" | "record_advice" | "record_fo" | "ex_parse" | "ex_extract";
export interface ExTarget { exemplar_file_id: number }
/** diagnosis_id = 조언만 다시 만들 진단(6-4 '조언 다시 만들기', 작업 종류 record_advice) */
export interface JobTarget { student_id: string; record_file_id: number; stage: Stage; diagnose: boolean; diagnosis_id?: number }
/** 한 단계가 이만큼(분) 소식이 없으면 끊긴 것으로 본다. 한 단계의 AI 기다림 한도(STEP_BUDGET_MS, 5분 30초)보다 길게 */
export const STEP_LIMIT_MIN = 7;
const EXTRACT_KEYS: PromptKey[] = ["common", "area1", "area2", "area3", "gate"];

/** 단계 이름(화면 진행 표시) */
export const STEP_KO = {
  parse: "① PDF 읽는 중", extract: "② 영역별 근거를 뽑고 채점하는 중", advice: "③ 학기별 조언을 만드는 중",
  ex_parse: "PDF 읽는 중", ex_extract: "① 예시 문장·이름을 찾는 중", ex_save: "② 걸러서 저장하는 중",
  fo_score: "AI가 성적·출결을 뽑고 160점을 계산하는 중",
} as const;
const STEP_SHORT = { parse: "① PDF 읽기", extract: "② 근거 뽑기·채점", advice: "③ 조언", ex_parse: "PDF 읽기", ex_extract: "① 문장 찾기", ex_save: "② 저장", fo_score: "근거 뽑기·채점" } as const;
export type Step = keyof typeof STEP_KO;
/** 작업공간 B(외고·국제고)의 진단 = AI 자동 채점 한 단계(fo_score) */
const stepsOf = (t: Pick<JobTarget, "diagnose">, hasText: boolean, fo = false): Step[] =>
  [...(hasText ? [] : ["parse" as Step]), ...(t.diagnose ? (fo ? ["fo_score"] : ["extract", "advice"]) as Step[] : [])];
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});

/** 작업을 실패로 끝낸다(모든 실패 길이 이것을 쓴다, PR #54 검수 중간·낮음 1).
 *  - 뽑힌 후보 문장(cand, 실제 합격자 생기부 글)은 작업 줄에 남기지 않는다.
 *  - 합격 사례 PDF 읽기(ex_parse)면 파일도 '실패'로 — 서버 함수가 통째로 끊겨 두 번 실패한 경우에도 파일이 '변환 중'에 묶이지 않게(화면에 [PDF 다시 읽기]). */
async function failJob(tx: Tx, id: string, msg: string): Promise<void> {
  const [j] = await tx`update core.jobs set status = 'failed', error = ${msg}, message = ${msg}, result = (coalesce(result, '{}'::jsonb) - 'cand') || ${tx.json({ run: null } as never)},
      finished_at = now(), heartbeat_at = now() where id = ${id} returning kind, target->>'exemplar_file_id' as fid`;
  if (j?.kind === "ex_parse" && /^[0-9]+$/.test(String(j.fid ?? ""))) {
    await tx`update admission.exemplar_files set parse_status = 'failed' where id = ${Number(j.fid)} and parse_status = 'parsing'`;
  }
}

/** 이 학생의 끝나지 않은 작업(진행 중이거나 다음 단계 대기). 화면을 열면 이 작업을 이어서 보여 주고, 진행 확인이 이어서 돌린다 */
/** 학생마다 작업 잠금(트랜잭션 끝까지). 작업 만들기·생기부 등록·조언 다시 만들기·숨기기·생기부 기반 예상질문 만들기가 같이 쓴다(품질 2차) */
export async function lockStudentJobs(tx: Tx, studentId: string): Promise<void> {
  await tx`select pg_advisory_xact_lock(hashtext(${`adm-job|${studentId}`}))`;
}

export async function runningJob(tx: Tx, ws: string, studentId: string) {
  const [j] = await tx`select id::text as id from core.jobs where workspace_id = ${ws} and area = ${AREA} and target->>'student_id' = ${studentId}
    and status in ('queued', 'running') order by created_at desc limit 1`;
  return j?.id as string | undefined;
}

const stop = (b: AiBlock | null) => { if (b) fail(b.msg, 409, b.code); };
/** 생기부 작업(PDF 읽기·진단·B 자동 채점)을 시작할 수 없는 까닭 */
export function jobBlock(tx: Tx, ws: string, diagnose: boolean, hasText: boolean): Promise<AiBlock | null> {
  const fo = isForeign(ws), steps = stepsOf({ diagnose }, hasText, fo);
  const need: PromptKey[] = [...(steps.includes("parse") ? ["pdf" as PromptKey] : []), ...(diagnose ? (fo ? FO_KEYS : EXTRACT_KEYS) : [])];
  return aiBlock(tx, ws, need, FO_PROMPT_WHERE);
}
/** 화면 응답에 싣는 생기부 작업 판정: parse = PDF 읽기(올리기 포함) · diag = 글자가 있는 파일의 진단(B: 자동 채점) */
export async function recordReady(tx: Tx, ws: string): Promise<{ parse: AiBlock | null; diag: AiBlock | null }> {
  return { parse: await softBlock(jobBlock(tx, ws, false, false)), diag: await softBlock(jobBlock(tx, ws, true, true)) };
}
/** 작업을 시작할 수 있는지(AI 키·필요한 지시문) — 파일을 올리기 전에도 불러 미리 알린다. 돌려줌 = 돌 단계 */
export async function jobReady(tx: Tx, ws: string, diagnose: boolean, hasText: boolean): Promise<Step[]> {
  stop(await jobBlock(tx, ws, diagnose, hasText));
  return stepsOf({ diagnose }, hasText, isForeign(ws));
}

/** 잡은 단계: 작업 번호 · 단계 번호 · 이 실행의 표 */
export interface Claim { id: string; step: number; run: string }

/** 새 작업 만들기(학생마다 하나씩만)와 첫 단계 잡기. 돌려줌 = 작업 번호·잡은 단계(트랜잭션이 끝난 뒤 startStep 으로 돌린다)
 *  같은 생기부 파일을 두 번 진단하지 않게(AI 요금이 한 번 더 나감, PR #53 검수 중간 — 원본 서버에는 이 확인이 없었다, 52번 4-6 B-14):
 *   - 이 파일의 진단 작업이 이미 돌고 있으면 새로 만들지 않고 그 작업 번호를 돌려준다(running = true, 화면은 그 작업을 이어서 본다).
 *     학생마다 잠그고(advisory lock) 확인하므로 두 요청이 같이 와도 작업은 하나만 생긴다.
 *   - 이 파일로 만든 진단이 이미 있으면 막는다(already_diagnosed). 일부러 다시 진단하기(redo)는 한 명 화면에서 확인 창을 거친 뒤에만 보낸다. */
export async function newJob(tx: Tx, ws: string, by: string, t: JobTarget, hasText: boolean, redo = false): Promise<{ id: string; claim: Claim | null; running?: boolean }> {
  await lockStudentJobs(tx, t.student_id);
  // 품질 2차(검수 중간 1): 잠금을 잡은 뒤 파일이 아직 보이는지 다시 본다 — 숨기기(admRecordHide)도 같은 잠금을 먼저 잡으므로 둘이 같이 와도 숨긴 파일로 작업이 돌지 않는다
  if (!(await tx`select 1 from admission.record_files where id = ${t.record_file_id} and status = 'active'`).length) fail("숨긴 생기부 파일입니다. [숨긴 생기부·진단]에서 다시 보이게 한 뒤 진단해 주세요.", 404, "not_found");
  const [open] = await tx`select id::text as id, kind, target->>'record_file_id' as rf from core.jobs where workspace_id = ${ws} and area = ${AREA}
    and target->>'student_id' = ${t.student_id} and status in ('queued', 'running') order by created_at desc limit 1`;
  const diagKind: JobKind = isForeign(ws) ? "record_fo" : "record_diag";
  if (open && t.diagnose && open.kind === diagKind && Number(open.rf) === t.record_file_id) return { id: open.id as string, claim: null, running: true };
  if (open) fail("이 학생은 이미 진행 중인 작업이 있습니다. 끝난 뒤 다시 해 주세요.", 409, "job_running");
  if (t.diagnose && !redo && (await tx`select 1 from admission.diagnoses where record_file_id = ${t.record_file_id} and status = 'active' limit 1`).length) {
    fail("이 생기부 파일은 이미 진단했습니다. 같은 파일을 다시 진단하면 AI 요금이 한 번 더 듭니다. 꼭 다시 하려면 학생 화면의 [다시 진단하기]에서 확인한 뒤 진행해 주세요.", 409, "already_diagnosed");
  }
  if (t.diagnose && hasText) await mustOwn(tx, t.record_file_id); // 다른 학생의 생기부일 수 있는 파일은 [맞음, 그대로 사용] 전에는 진단하지 않는다
  const plan = await jobReady(tx, ws, t.diagnose, hasText);
  const kind: JobKind = t.diagnose ? diagKind : "record_parse";
  const result = { plan, record_file_id: t.record_file_id, student_id: t.student_id };
  const [j] = await tx`insert into core.jobs (workspace_id, area, kind, target, status, steps, message, result, created_by)
    values (${ws}, ${AREA}, ${kind}, ${tx.json(t as never)}, 'queued', ${Math.max(1, plan.length)}, '시작 대기', ${tx.json(result as never)}, ${by}) returning id::text as id`;
  const id = j.id as string;
  return { id, claim: await claimStep(tx, id) };
}

/** 다음 단계 잡기(작업 시작·진행 확인이 부름). 작업 줄을 잠근 뒤 판단하므로 창 두 개가 같이 불러도 한쪽만 잡는다.
 *  - 대기(queued): 다음 단계를 잡는다.
 *  - 진행 중인데 STEP_LIMIT_MIN 넘게 소식 없음: 그 단계를 한 번 더 잡는다. 이미 두 번째였으면 실패로(조언 단계면 진단은 남기고 끝). */
export async function claimStep(tx: Tx, id: string): Promise<Claim | null> {
  const [j] = await tx`select id::text as id, status, step, result,
      coalesce(heartbeat_at, started_at, created_at) < now() - make_interval(mins => ${STEP_LIMIT_MIN}) as stale
    from core.jobs where id = ${id} for update`;
  if (!j || !["queued", "running"].includes(j.status)) return null;
  const r = obj(j.result), plan = (Array.isArray(r.plan) ? r.plan : []) as Step[], step = plan[j.step];
  if (!step || !(step in STEP_KO)) {
    await failJob(tx, id, "작업 정보가 올바르지 않아 멈췄습니다. [다시 시작]을 눌러 주세요.");
    return null;
  }
  let tries = 1;
  if (j.status === "running") {
    if (!j.stale) return null; // 다른 실행이 이 단계를 돌리는 중
    if (Number(r.tries ?? 1) >= 2) {
      if (step === "advice" && r.only_advice) {
        const msg = "조언 만들기가 두 번 끊겨 멈췄습니다. 이전 조언은 그대로입니다. 잠시 뒤 [조언 다시 만들기]를 눌러 주세요.";
        await tx`update core.jobs set status = 'failed', error = ${msg}, message = ${msg}, result = result || ${tx.json({ run: null } as never)},
                  finished_at = now(), heartbeat_at = now() where id = ${id}`;
      } else if (step === "advice") {
        const note = "조언 단계가 두 번 끊겨 조언은 만들지 못했습니다. 진단은 저장했습니다.";
        await tx`update core.jobs set status = 'done', step = steps, message = ${"진단을 마쳤습니다. " + note},
                  result = result || ${tx.json({ advice: "failed", advice_note: note, run: null } as never)}, finished_at = now(), heartbeat_at = now() where id = ${id}`;
      } else {
        await failJob(tx, id, `${STEP_SHORT[step]} 단계가 두 번 끊겨 멈췄습니다. [다시 시작]을 눌러 주세요(이미 끝난 단계는 다시 하지 않습니다).`);
      }
      return null;
    }
    tries = 2;
  }
  const run = crypto.randomUUID();
  await tx`update core.jobs set status = 'running', message = ${STEP_KO[step] + (tries > 1 ? "… (끊겨서 다시 하는 중)" : "…")}, heartbeat_at = now(),
            started_at = coalesce(started_at, now()), result = result || ${tx.json({ run, tries } as never)} where id = ${id}`;
  return { id, step: j.step as number, run };
}

/** 잡은 한 단계를 뒤에서 돌린다(응답은 바로 돌려줌). Supabase 서버 함수에서는 EdgeRuntime.waitUntil 로 응답 뒤에도 그 단계 끝까지 돈다 */
export function startStep(c: Claim | null): Promise<void> {
  if (!c) return Promise.resolve();
  const p = runStep(c).catch((e) => errLog("admJob", e));
  (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime?.waitUntil?.(p);
  return p;
}

/** 뽑기 뒤 저장까지 잇는 데 남아 있어야 하는 시간(거르기 AI 한 번) */
const EX_CHAIN_MS = 60_000;
/** 끊긴 채 남은 합격 사례 작업 잇기: 진단이 새 합격 사례를 쓰므로 진단을 시작할 때 부른다(기다리지 않음). 잡기는 claimStep 이 잠그고 판단해 겹쳐 돌지 않는다 */
async function resumeEx(ws: string): Promise<void> {
  const claims = await db(async (tx) => {
    const rows = await tx`select id::text as id from core.jobs where workspace_id = ${ws} and area = ${AREA} and kind = 'ex_extract'
      and (status = 'queued' or (status = 'running' and heartbeat_at < now() - make_interval(mins => ${STEP_LIMIT_MIN}))) order by created_at limit 3`;
    const out: (Claim | null)[] = [];
    for (const r of rows) out.push(await claimStep(tx, r.id as string));
    return out;
  });
  for (const c of claims) void startStep(c);
}

async function runStep(c: Claim | null, end?: number): Promise<void> {
  if (!c) return;
  const job = await db(async (tx) => {
    const [j] = await tx`select workspace_id, kind, target, created_by, result from core.jobs where id = ${c.id}`;
    return j as { workspace_id: string; kind: JobKind; target: JobTarget; created_by: string; result: Record<string, unknown> } | undefined;
  });
  if (!job) return;
  const ws = job.workspace_id, t = job.target, r0 = obj(job.result), plan = r0.plan as Step[], step = plan[c.step];
  const until = end ?? stepDeadline();
  if (step === "extract") await resumeEx(ws).catch((e) => errLog("admExResume", e));
  // 잡을 때 받은 표(run)가 그대로일 때만 저장한다(끊긴 것으로 보고 다른 실행이 다시 잡았으면, 늦게 끝난 쪽은 버린다)
  const save = (fn: (tx: Tx) => Promise<unknown>) => db(async (tx) => {
    const [j] = await tx`select status, step, result->>'run' as run from core.jobs where id = ${c.id} for update`;
    if (j?.status === "running" && j.step === c.step && j.run === c.run) await fn(tx);
  });
  try {
    let out: Record<string, unknown> = step === "parse" ? await parse(ws, t, job.created_by, until) : {};
    if (step === "extract" || step === "fo_score") out = await db((tx) => mustOwn(tx, t.record_file_id, true)).then(() => (step === "extract" ? extract : foScore)(ws, t, c.id, job.created_by, until));
    if (step === "advice") { const [a, b] = await Promise.all([advise(ws, Number(r0.diagnosis_id), job.created_by, until, !!r0.only_advice), makeSciReport(ws, Number(r0.diagnosis_id), until, !!r0.only_advice)]); out = { ...a, ...b }; }
    const exId = Number((job.target as unknown as ExTarget).exemplar_file_id);
    if (step === "ex_parse") out = await exParse(ws, exId, job.created_by, until);
    if (step === "ex_extract") out = await exExtract(ws, exId, until);
    if (step === "ex_save") out = await exSave(ws, exId, job.created_by, until, r0);
    const result: Record<string, unknown> = { ...r0, ...out, run: null, tries: 0 }, next = plan[c.step + 1];
    // 학생 이름이나 학교가 글에 없으면 여기서 끝냄(실패 아님, 글자는 저장됨) — 진단은 [맞음, 그대로 사용] 뒤에
    if (out.owner_ask) await save((tx) => tx`update core.jobs set status = 'done', step = steps, message = ${holdMsg(!!next, String(out.owner_why ?? ""))}, result = ${tx.json(result as never)}, finished_at = now(), heartbeat_at = now() where id = ${c.id}`);
    else if (next) {
      // 합격 사례 뽑기는 저장까지 이 실행에서 잇는다: 합격을 넣은 선생님(입력)은 합격 사례 화면을 열 수 없어 다음 단계를 부를 사람이 없다(입시 걷기 12-25).
      //   남은 시간이 모자라면 대기로 두고, 다음 진단 때(resumeEx)나 합격 사례 화면이 이어 돌린다
      await save((tx) => tx`update core.jobs set status = 'queued', step = ${c.step + 1}, message = ${`${STEP_SHORT[next]} 단계 대기`},
                              result = ${tx.json(result as never)}, heartbeat_at = now() where id = ${c.id}`);
      if (next === "ex_save" && until - Date.now() > EX_CHAIN_MS) await runStep(await db((tx) => claimStep(tx, c.id)), until);
    } else if (r0.only_advice) {
      // 조언만 다시 만들기: 만들지 못했으면 실패로 알린다(이전 조언은 그대로 — 바꾸기는 만들었을 때만)
      const ok = result.advice === "done", msg = ok ? `조언을 새로 만들었습니다. ${String(result.report_note ?? "")}`.trim() : String(result.advice_note ?? "조언을 만들지 못했습니다.");
      await save((tx) => ok
        ? tx`update core.jobs set status = 'done', step = steps, message = ${msg}, result = ${tx.json(result as never)}, finished_at = now(), heartbeat_at = now() where id = ${c.id}`
        : tx`update core.jobs set status = 'failed', error = ${msg}, message = ${msg}, result = ${tx.json(result as never)}, finished_at = now(), heartbeat_at = now() where id = ${c.id}`);
    } else {
      const msg = job.kind === "ex_parse" ? "PDF 읽기를 마쳤습니다."
        : job.kind === "ex_extract" ? `문장 모으기를 마쳤습니다: ${Number(result.added ?? 0)}개 저장${Number(result.skipped ?? 0) ? ` · ${Number(result.skipped)}개는 이미 있는 문장과 겹쳐 건너뜀` : ""}`
        : !t.diagnose ? "PDF 읽기를 마쳤습니다."
        : job.kind === "record_fo" ? `진단을 마쳤습니다: ${String(result.text ?? "")}${result.report_note ? ` (${String(result.report_note)})` : ""}`
        : ["진단을 마쳤습니다.", result.advice === "done" ? "" : result.advice_note, result.report_note].filter(Boolean).join(" ");
      await save((tx) => tx`update core.jobs set status = 'done', step = steps, message = ${msg}, result = ${tx.json(result as never)}, finished_at = now(), heartbeat_at = now() where id = ${c.id}`);
    }
  } catch (e) {
    const msg = e instanceof Fail ? e.message : "서버 오류로 멈췄습니다. 잠시 뒤 다시 해 주세요.";
    if (!(e instanceof Fail)) errLog("admJob", e);
    await save((tx) => failJob(tx, c.id, msg.slice(0, 300)));
  }
}

/** ① PDF → 글자(원본 parse). 파일은 서버가 비공개 저장소에서 직접 읽는다(카드 59). */
async function parse(ws: string, t: JobTarget, by: string, until: number) {
  const prep = await db(async (tx) => {
    const [r] = await tx`select storage_bucket, storage_path from admission.record_files where id = ${t.record_file_id}`;
    if (!r?.storage_path) fail("원본 PDF가 없어 읽을 수 없습니다.");
    const key = await aiKey(tx, isForeign(ws) ? "pdf_f" : "pdf"), p = await promptsOf(tx, ws, ["pdf"]);
    if (!key) fail("AI 키가 없습니다.");
    if (!p.pdf) fail("AI 지시문이 아직 없습니다(PDF 읽기).");
    return { bucket: String(r.storage_bucket), path: String(r.storage_path), key: key!, prompt: p.pdf! };
  });
  const buf = await download(prep.bucket, prep.path, RECORD_MAX);
  // 내용이 정말 PDF 인지(파일 첫 글자 '%PDF-') — 저장소 형식 제한은 브라우저가 보낸 표시만 보므로, AI 를 부르기 전에 서버가 확인한다(검수 낮음 5)
  if (new TextDecoder().decode(buf.subarray(0, 1024)).indexOf("%PDF-") < 0) fail("올린 파일이 PDF가 아닙니다. 생기부 PDF 파일을 다시 올려 주세요.");
  const hash = await sha256Bytes(buf);
  const { text } = await geminiPdf(prep.key, buf, prep.prompt, until);
  const { ask, claims } = await db(async (tx) => {
    await tx`update admission.record_files set parsed_text = ${text}, parsed_at = now(), file_size = ${buf.length}, sha256 = ${hash} where id = ${t.record_file_id}`;
    const ask = await markOwner(tx, t.record_file_id, text);
    await log(tx, by, "생기부 글자로 바꾸기", { student_id: t.student_id, record_file_id: t.record_file_id, chars: text.length, ...(ask ? { owner_check: "ask" } : {}) }, ws, AREA);
    // 이미 최종 합격으로 적힌 학생이면 이 생기부로 합격 사례를 자동 등록(항목 169 — 합격을 먼저 넣고 생기부를 나중에 올린 경우)
    return { ask, claims: ask ? [] : await exAutoForStudent(tx, ws, t.student_id, by) };
  });
  for (const c of claims) void startStep(c);
  return { chars: text.length, ...(ask ? { owner_ask: true, owner_why: ask } : {}) };
}

/** ② 근거 뽑기(AI 4번 동시) → 채점·관문(6-2 순수 계산) → 진단 저장(원본 extract). 같은 작업의 진단이 이미 있으면(끊겨서 다시 할 때) 새로 만들지 않는다 */
async function extract(ws: string, t: JobTarget, jobId: string, by: string, until: number) {
  const prep = await db(async (tx) => {
    const [done] = await tx`select id::int as id, total::float8 as total, gate_status from admission.diagnoses where job_id = ${jobId} limit 1`;
    if (done) return { done };
    const [r] = await tx`select parsed_text from admission.record_files where id = ${t.record_file_id}`;
    if (!r?.parsed_text) fail("읽어 둔 생기부가 없습니다. 먼저 올려 주세요.");
    const key = await aiKey(tx, "score"), p = await promptsOf(tx, ws, [...EXTRACT_KEYS, "guard"]);
    if (!key) fail("AI 키가 없습니다.");
    const miss = missingPrompts(p, EXTRACT_KEYS);
    if (miss.length) fail(`AI 지시문이 아직 없습니다(${miss.join(", ")}).`);
    return { done: null, text: String(r.parsed_text), key: key!, p, scoring: await scoringOf(tx) };
  });
  if (prep.done) return { diagnosis_id: prep.done.id, total: prep.done.total, gate: prep.done.gate_status };
  const st = STAGES[t.stage];
  // 진단 시점 안내 + 기록 학기 표시(W-HUB 글, lib/admission_termtag.ts) · 영역 1·2·3 은 공통 지시문 뒤에 성적 위조·환각 금지 규칙을 붙인다(옛 과학고 원본 backend_logic.js 461~463줄)
  const doc = `\n\n[생활기록부 글자]\n${prep.text}`;
  const results = await Promise.all((["area1", "area2", "area3", "gate"] as const).map((k) => geminiJson(prep.key!, `${prep.p!.common}\n\n${k !== "gate" && prep.p!.guard ? `${prep.p!.guard}\n\n` : ""}${prep.p![k]}${stageNote(st, k, t.stage === "ALL")}${doc}`, until, FO_AI)));
  const extracted = mergeExtract(results.map((r) => r.data));
  const scores = { ...scoreByStage(extracted, t.stage, prep.scoring), gate: gateByStage(extracted, t.stage) };
  const id = await db(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext(${`adm-diag|${jobId}`}))`;
    const [had] = await tx`select id::int as id from admission.diagnoses where job_id = ${jobId} limit 1`;
    if (had) return had.id as number;
    const [d] = await tx`insert into admission.diagnoses (student_id, record_file_id, engine, stage, total, gate_status, missing_terms, extracted_json, scores_json, model, job_id, created_by, created_by_role)
      values (${t.student_id}, ${t.record_file_id}, 'record', ${t.stage}, ${scores.currentTotal}, ${scores.gate.status}, ${missingTermsOf(extracted, t.stage).length > 0}, ${tx.json(extracted as never)}, ${tx.json(scores as never)},
              ${results[0].model}, ${jobId}, ${by}, 'admin') returning id::int as id`;
    await log(tx, by, "생기부 진단", { student_id: t.student_id, diagnosis_id: d.id, stage: t.stage }, ws, AREA);
    return d.id as number;
  });
  return { diagnosis_id: id, total: scores.currentTotal, gate: scores.gate.status };
}

/** ③ 조언(원본 advise). 실패하거나 지시문이 없어도 진단은 남는다. only = 조언만 다시 만들기(실패하면 이전 조언이 그대로 남음) */
async function advise(ws: string, diagId: number, by: string, until: number, only = false): Promise<Record<string, unknown>> {
  const kept = only ? "이전 조언은 그대로입니다." : "진단은 저장했습니다.";
  try {
    const prep = await db(async (tx) => {
      const [d] = await tx`select stage, scores_json, extracted_json from admission.diagnoses where id = ${diagId}`;
      if (!d) fail("진단을 찾지 못했습니다.");
      const key = await aiKey(tx, "advice"), p = await promptsOf(tx, ws, ["advice"]);
      const rows = await tx`select e.category, e.content from admission.exemplars e where e.workspace_id = ${ws} and ${inPool(tx)} order by e.created_at desc, e.id desc limit 20000`; // 보관된 자동 사례 문장은 빼고(항목 169)
      const pool: Record<string, unknown[]> = {};
      for (const r of rows) (pool[r.category] ??= []).push(r.content);
      return { d, key, tpl: p.advice ?? "", pool };
    });
    if (!prep.key) return { advice: "failed", advice_note: `AI 키가 없어 조언을 만들지 못했습니다. ${kept}` };
    if (!prep.tpl) return { advice: "skipped", advice_note: only ? "조언 지시문이 아직 없어 조언을 만들지 못했습니다. 이전 조언은 그대로입니다." : "조언 지시문이 아직 없어 조언은 건너뛰었습니다." };
    const a = advicePrep(prep.d.scores_json as Scores, prep.d.stage as Stage, withinStage(prep.d.extracted_json, prep.d.stage as Stage), prep.pool);
    const prompt = advicePrompt(prep.tpl, a.payload);
    if (!prompt) return { advice: "skipped", advice_note: `조언 지시문이 새 형식({{PLAN}} 표지)이 아니어서 조언은 ${only ? "만들지 못했습니다. 이전 조언은 그대로입니다." : "건너뛰었습니다."}` };
    const { data } = await geminiJson(prep.key, prompt, until);
    const advice = adviceOf(a, data);
    await db(async (tx) => {
      await tx`update admission.diagnoses set advice_json = ${tx.json(advice as never)} where id = ${diagId}`;
      await log(tx, by, only ? "생기부 조언 다시 만들기" : "생기부 조언 만들기", { diagnosis_id: diagId }, ws, AREA);
    });
    return { advice: "done" };
  } catch (e) {
    if (!(e instanceof Fail)) errLog("admAdvice", e);
    return { advice: "failed", advice_note: `조언을 만들지 못했습니다${e instanceof Fail ? `(${e.message})` : ""}. ${kept}` };
  }
}

/** 조언만 다시 만들기 작업(6-4, 원본 viewResult [조언 다시 만들기] → advise). 점수·항목·권장 학기·사례는 코드가 정하고 문장만 AI 가 새로 쓴다.
 *  학생마다 작업 하나(진행 중이면 막음). 시작 전에 AI 키·조언 지시문(새 형식)을 확인한다. 돌려줌 = 작업 번호·잡은 단계 */
export async function newAdviceJob(tx: Tx, ws: string, by: string, d: { id: number; student_id: string; record_file_id: number | null; stage: Stage }, seen?: unknown) {
  await lockStudentJobs(tx, d.student_id);
  // 품질 2차: 잠금 뒤 진단이 아직 보이는지 다시 본다(진단 숨기기와 동시에 와도 숨긴 진단에 조언을 만들지 않게)
  const [now] = await tx`select ${adviceSum(tx)} as sum from admission.diagnoses d where d.id = ${d.id} and d.status = 'active'`;
  if (!now) fail("없는 진단입니다.", 404, "not_found");
  if (await runningJob(tx, ws, d.student_id)) fail("이 학생은 이미 진행 중인 작업이 있습니다. 끝난 뒤 다시 해 주세요.", 409, "job_running");
  if (typeof seen === "string" && seen !== now.sum) fail("그사이 다른 분이 이 조언을 새로 만들었습니다. 다시 만들지 않았습니다.", 409, "advice_changed");
  if (!(await aiKey(tx))) fail("AI 키가 아직 없습니다. 원장님이 서버 설정에 직접 넣은 뒤 다시 해 주세요.", 409, "ai_off");
  const tpl = (await promptsOf(tx, ws, ["advice"])).advice ?? "";
  if (!tpl) fail("조언 AI 지시문이 아직 없습니다. 원장님이 지시문을 넣은 뒤 다시 해 주세요.", 409, "prompt_missing");
  if (!tpl.includes("{{PLAN}}")) fail("조언 AI 지시문이 새 형식({{PLAN}} 표지)이 아닙니다. 지시문을 고친 뒤 다시 해 주세요.", 409, "prompt_missing");
  const t: JobTarget = { student_id: d.student_id, record_file_id: d.record_file_id ?? 0, stage: d.stage, diagnose: true, diagnosis_id: d.id };
  const result = { plan: ["advice"], record_file_id: d.record_file_id, student_id: d.student_id, diagnosis_id: d.id, only_advice: true, advice_sum: now.sum };
  const [j] = await tx`insert into core.jobs (workspace_id, area, kind, target, status, steps, message, result, created_by)
    values (${ws}, ${AREA}, ${"record_advice" satisfies JobKind}, ${tx.json(t as never)}, 'queued', 1, '시작 대기', ${tx.json(result as never)}, ${by}) returning id::text as id`;
  const id = j.id as string;
  return { id, claim: await claimStep(tx, id) };
}

/** 올린 파일을 생기부 목록에 넣고 작업을 만든다(브라우저가 저장소에 올린 뒤, 파일 확인을 마친 다음 — 트랜잭션 하나). 돌려줌 = 파일 번호·작업 번호.
 *  bulk = 일괄 올리기로 올린 파일(원본 via_bulk, 6-5) · srcName = 올릴 때의 원래 파일 이름(목록에 같이 보임) */
export async function registerRecord(ws: string, by: string, t: Omit<JobTarget, "record_file_id">, path: string, size: number, fileName: string, bulk = false, srcName = "") {
  const out = await db(async (tx) => {
    await lockStudentJobs(tx, t.student_id);
    if (await runningJob(tx, ws, t.student_id)) fail("이 학생은 이미 진행 중인 작업이 있습니다. 끝난 뒤 다시 해 주세요.", 409, "job_running");
    const [f] = await tx`insert into admission.record_files (student_id, stage, storage_bucket, storage_path, file_name, file_size, uploaded_by, via_bulk, src_name)
      values (${t.student_id}, ${t.stage}, ${RECORD_BUCKET.id}, ${path}, ${fileName}, ${size}, ${by}, ${bulk}, ${srcName}) returning id::int as id`;
    await log(tx, by, bulk ? "생기부 일괄 올리기" : "생기부 올리기", { student_id: t.student_id, record_file_id: f.id, stage: t.stage, size }, ws, AREA);
    const job = await newJob(tx, ws, by, { ...t, record_file_id: f.id }, false);
    return { record_file_id: f.id as number, job_id: job.id, claim: job.claim };
  });
  void startStep(out.claim);
  return { record_file_id: out.record_file_id, job_id: out.job_id };
}

/** 합격 사례 파일 작업(6-6): ex_parse = PDF 읽기, ex_extract = 뽑기 → 저장. 파일마다 작업 하나(잠그고 확인 — 동시에 두 요청이 와도 하나).
 *  같은 종류 작업이 이미 돌고 있으면 새로 만들지 않고 그 작업을 돌려준다(running). 돌려줌 = 작업 번호·잡은 단계 */
export async function newExJob(tx: Tx, ws: string, by: string, fileId: number, kind: "ex_parse" | "ex_extract"): Promise<{ id: string; claim: Claim | null; running?: boolean }> {
  await tx`select pg_advisory_xact_lock(hashtext(${`adm-exjob|${fileId}`}))`;
  const [open] = await tx`select id::text as id, kind from core.jobs where workspace_id = ${ws} and area = ${AREA} and kind in ('ex_parse', 'ex_extract')
    and target->>'exemplar_file_id' = ${String(fileId)} and status in ('queued', 'running') order by created_at desc limit 1`;
  if (open?.kind === kind) return { id: open.id as string, claim: null, running: true };
  if (open) fail("이 파일은 이미 진행 중인 작업이 있습니다. 끝난 뒤 다시 해 주세요.", 409, "job_running");
  await exReady(tx, ws, kind);
  const plan: Step[] = kind === "ex_parse" ? ["ex_parse"] : ["ex_extract", "ex_save"];
  const t: ExTarget = { exemplar_file_id: fileId };
  const [j] = await tx`insert into core.jobs (workspace_id, area, kind, target, status, steps, message, result, created_by)
    values (${ws}, ${AREA}, ${kind}, ${tx.json(t as never)}, 'queued', ${plan.length}, '시작 대기', ${tx.json({ plan, exemplar_file_id: fileId } as never)}, ${by}) returning id::text as id`;
  const id = j.id as string;
  return { id, claim: await claimStep(tx, id) };
}

/** 합격 사례 작업을 시작할 수 있는지(AI 키·필요한 지시문 — 올리기 전에도 불러 미리 알린다). 거르기 지시문(ex_keep)은 없어도 됨 */
export const exBlock = (tx: Tx, ws: string, kind: "ex_parse" | "ex_extract"): Promise<AiBlock | null> =>
  aiBlock(tx, ws, kind === "ex_parse" ? ["pdf"] : EX_KEYS, "원장님이 지시문을 넣은 뒤 다시 해 주세요.");
export async function exReady(tx: Tx, ws: string, kind: "ex_parse" | "ex_extract"): Promise<void> {
  stop(await exBlock(tx, ws, kind));
}

/** 올린 합격 사례 파일 등록 + PDF 읽기 작업(브라우저가 저장소에 올리고 서버가 크기를 확인한 뒤, 트랜잭션 하나). 합격자 이름은 display_name 칸에만 */
export async function registerExemplar(ws: string, by: string, p: { path: string; outcome: string; person: string; school: string; size: number }) {
  const out = await db(async (tx) => {
    const [f] = await tx`insert into admission.exemplar_files (workspace_id, outcome, display_name, school_name, storage_bucket, storage_path, file_size, parse_status, created_by)
      values (${ws}, ${p.outcome}, ${p.person}, ${p.school}, ${EXEMPLAR_BUCKET.id}, ${p.path}, ${p.size}, 'parsing', ${by}) returning id::int as id`;
    await log(tx, by, "합격 사례 올리기", { file_id: f.id, outcome: p.outcome, size: p.size }, ws, AREA);
    const job = await newExJob(tx, ws, by, f.id, "ex_parse");
    return { file_id: f.id as number, job_id: job.id, claim: job.claim };
  });
  void startStep(out.claim);
  return { file_id: out.file_id, job_id: out.job_id };
}
