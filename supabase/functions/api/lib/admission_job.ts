// 영재학교·과학고 입시 — 오래 걸리는 일(생기부 글자로 바꾸기 → 근거 뽑기·채점 → 조언)을 core.jobs 로 돌린다. 창을 닫아도 서버에서 계속된다.
//   원본(생기부분석 v33): 업로드 → parse → extract → advise 를 화면이 차례로 부르고 작업마다 jobs 에 기록, 5초마다 확인, 8분 넘으면 실패.
//   W-HUB: 한 작업(core.jobs 한 줄)이 단계를 차례로 돈다. 단계마다 step·message·heartbeat 를 남기고, 결과(글자·진단·조언)는 단계가 끝날 때마다 저장해
//   중간에 멈춰도 다음 작업이 이어서 한다(글자가 있으면 바꾸기를 건너뜀). 12분 넘게 소식이 없으면 '멈춤'(실패)으로 본다(jobGet).
//   AI·저장소를 기다리는 동안 DB 연결을 잡지 않는다(단계마다 짧은 트랜잭션만, 5-D 검수 M-3).
//   조언 단계가 실패해도 진단은 남는다(원본과 같음). 조언 지시문만 없으면 진단을 저장하고 '조언 건너뜀'으로 끝낸다(총괄 결정 12-07).
//   오류 기록은 lib/errlog.ts 방식(값 없이). 작업 결과·오류 글에는 생기부 내용·학생 이름을 넣지 않는다.
import { db, type Tx } from "./db.ts";
import { errLog } from "./errlog.ts";
import { Fail, fail } from "./util.ts";
import { log } from "./audit.ts";
import { download, sha256Bytes } from "./storage.ts";
import { aiKey, geminiJson, geminiPdf, missingPrompts, type PromptKey, promptsOf } from "./admission_ai.ts";
import { gateByStage, scoreByStage, type Stage, STAGES } from "./admission_score.ts";
import { adviceOf, advicePrep, advicePrompt, type Scores } from "./admission_advice.ts";
import { AREA, RECORD_BUCKET, scoringOf } from "./admission_scope.ts";

export type JobKind = "record_parse" | "record_diag";
export interface JobTarget { student_id: string; record_file_id: number; stage: Stage; diagnose: boolean }
export const STALE_MIN = 12;
const EXTRACT_KEYS: PromptKey[] = ["common", "area1", "area2", "area3", "gate"];

/** 단계 이름(화면 진행 표시) */
export const STEP_KO = { parse: "① PDF를 글자로 바꾸는 중", extract: "② 영역별 근거를 뽑고 채점하는 중", advice: "③ 학기별 조언을 만드는 중" } as const;
type Step = keyof typeof STEP_KO;
const stepsOf = (t: JobTarget, hasText: boolean): Step[] => [...(hasText ? [] : ["parse" as Step]), ...(t.diagnose ? ["extract", "advice"] as Step[] : [])];

/** 이 학생에게 진행 중인 작업(멈춤으로 볼 만큼 오래되지 않은 것) */
export async function runningJob(tx: Tx, ws: string, studentId: string) {
  const [j] = await tx`select id::text as id from core.jobs where workspace_id = ${ws} and area = ${AREA} and target->>'student_id' = ${studentId}
    and status in ('queued', 'running') and coalesce(heartbeat_at, started_at, created_at) > now() - make_interval(mins => ${STALE_MIN}) limit 1`;
  return j?.id as string | undefined;
}

/** 작업을 시작할 수 있는지(AI 키·필요한 지시문) — 파일을 올리기 전에도 불러 미리 알린다. 돌려줌 = 돌 단계 */
export async function jobReady(tx: Tx, ws: string, diagnose: boolean, hasText: boolean): Promise<Step[]> {
  if (!(await aiKey(tx))) fail("AI 키가 아직 없습니다. 원장님이 관리 › 설정에서 넣은 뒤 다시 해 주세요.", 409, "ai_off");
  const steps = stepsOf({ diagnose } as JobTarget, hasText);
  const need: PromptKey[] = [...(steps.includes("parse") ? ["pdf" as PromptKey] : []), ...(diagnose ? EXTRACT_KEYS : [])];
  const miss = missingPrompts(await promptsOf(tx, ws, need), need);
  if (miss.length) fail(`AI 지시문이 아직 없습니다(${miss.join(", ")}). 원장님이 지시문을 넣은 뒤 다시 해 주세요.`, 409, "prompt_missing");
  return steps;
}

/** 새 작업 만들기(학생마다 하나씩만). 시작 전에 키·지시문이 있는지 확인해 바로 알린다 */
export async function newJob(tx: Tx, ws: string, by: string, t: JobTarget, hasText: boolean): Promise<string> {
  await tx`select pg_advisory_xact_lock(hashtext(${`adm-job|${t.student_id}`}))`;
  if (await runningJob(tx, ws, t.student_id)) fail("이 학생은 이미 진행 중인 작업이 있습니다. 끝난 뒤 다시 해 주세요.", 409, "job_running");
  const steps = await jobReady(tx, ws, t.diagnose, hasText);
  const kind: JobKind = t.diagnose ? "record_diag" : "record_parse";
  const [j] = await tx`insert into core.jobs (workspace_id, area, kind, target, status, steps, message, created_by)
    values (${ws}, ${AREA}, ${kind}, ${tx.json(t as never)}, 'queued', ${Math.max(1, steps.length)}, '시작 대기', ${by}) returning id::text as id`;
  return j.id as string;
}

/** 작업을 뒤에서 돌린다(응답은 바로 돌려줌). Supabase 서버 함수에서는 EdgeRuntime.waitUntil 로 응답 뒤에도 끝까지 돈다 */
export function startJob(id: string): Promise<void> {
  const p = runJob(id).catch((e) => errLog("admJob", e));
  (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime?.waitUntil?.(p);
  return p;
}

const beat = (id: string, step: number, message: string) =>
  db((tx) => tx`update core.jobs set status = 'running', step = ${step}, message = ${message}, heartbeat_at = now(), started_at = coalesce(started_at, now()) where id = ${id}`);

async function runJob(id: string): Promise<void> {
  const job = await db(async (tx) => {
    const [j] = await tx`select id::text as id, workspace_id, target, created_by, status from core.jobs where id = ${id}`;
    return j as { id: string; workspace_id: string; target: JobTarget; created_by: string; status: string } | undefined;
  });
  if (!job || job.status !== "queued") return;
  const ws = job.workspace_id, t = job.target;
  const result: Record<string, unknown> = { record_file_id: t.record_file_id, student_id: t.student_id };
  try {
    const hasText = await db(async (tx) => (await tx`select parsed_text is not null as ok from admission.record_files where id = ${t.record_file_id}`)[0]?.ok === true);
    const steps = stepsOf(t, hasText);
    await db((tx) => tx`update core.jobs set steps = ${Math.max(1, steps.length)} where id = ${id}`);
    for (const [i, step] of steps.entries()) {
      await beat(id, i, STEP_KO[step] + "…");
      if (step === "parse") Object.assign(result, await parse(ws, t, job.created_by));
      if (step === "extract") Object.assign(result, await extract(ws, t, id, job.created_by));
      if (step === "advice") Object.assign(result, await advise(ws, Number(result.diagnosis_id), job.created_by));
    }
    const msg = !t.diagnose ? "글자로 바꾸기를 마쳤습니다." : result.advice === "done" ? "진단을 마쳤습니다." : `진단을 마쳤습니다. ${String(result.advice_note ?? "")}`.trim();
    await db((tx) => tx`update core.jobs set status = 'done', step = steps, message = ${msg}, result = ${tx.json(result as never)}, finished_at = now(), heartbeat_at = now() where id = ${id}`);
  } catch (e) {
    const msg = e instanceof Fail ? e.message : "서버 오류로 멈췄습니다. 잠시 뒤 다시 해 주세요.";
    if (!(e instanceof Fail)) errLog("admJob", e);
    await db((tx) => tx`update core.jobs set status = 'failed', error = ${msg.slice(0, 300)}, message = ${msg.slice(0, 300)}, result = ${tx.json(result as never)},
                        finished_at = now(), heartbeat_at = now() where id = ${id}`);
  }
}

/** ① PDF → 글자(원본 parse). 파일은 서버가 비공개 저장소에서 직접 읽는다(카드 59). */
async function parse(ws: string, t: JobTarget, by: string) {
  const prep = await db(async (tx) => {
    const [r] = await tx`select storage_bucket, storage_path from admission.record_files where id = ${t.record_file_id}`;
    if (!r?.storage_path) fail("원본 PDF가 없어 글자로 바꿀 수 없습니다.");
    const key = await aiKey(tx), p = await promptsOf(tx, ws, ["pdf"]);
    if (!key) fail("AI 키가 없습니다.");
    if (!p.pdf) fail("AI 지시문이 아직 없습니다(PDF 글자 바꾸기).");
    return { bucket: String(r.storage_bucket), path: String(r.storage_path), key: key!, prompt: p.pdf! };
  });
  const buf = await download(prep.bucket, prep.path, RECORD_BUCKET.maxBytes);
  const hash = await sha256Bytes(buf);
  const { text } = await geminiPdf(prep.key, buf, prep.prompt);
  await db(async (tx) => {
    await tx`update admission.record_files set parsed_text = ${text}, parsed_at = now(), file_size = ${buf.length}, sha256 = ${hash} where id = ${t.record_file_id}`;
    await log(tx, by, "생기부 글자로 바꾸기", { student_id: t.student_id, record_file_id: t.record_file_id, chars: text.length }, ws, AREA);
  });
  return { chars: text.length };
}

/** ② 근거 뽑기(AI 4번 동시) → 채점·관문(6-2 순수 계산) → 진단 저장(원본 extract) */
async function extract(ws: string, t: JobTarget, jobId: string, by: string) {
  const prep = await db(async (tx) => {
    const [r] = await tx`select parsed_text from admission.record_files where id = ${t.record_file_id}`;
    if (!r?.parsed_text) fail("글자로 바꾼 생기부가 없습니다. 먼저 올려 주세요.");
    const key = await aiKey(tx), p = await promptsOf(tx, ws, EXTRACT_KEYS);
    if (!key) fail("AI 키가 없습니다.");
    const miss = missingPrompts(p, EXTRACT_KEYS);
    if (miss.length) fail(`AI 지시문이 아직 없습니다(${miss.join(", ")}).`);
    return { text: String(r.parsed_text), key: key!, p, scoring: await scoringOf(tx) };
  });
  const st = STAGES[t.stage];
  // 진단 시점 안내(W-HUB 글): 원본도 지시문 뒤에 반영 학기를 붙였다. 문장은 W-HUB 가 새로 썼다(52번 6-3 절 '일부러 다름')
  const note = `\n\n[진단 시점] 이 생기부는 "${st.label}" 시점까지 쓰였습니다(쓰인 학기: ${st.terms.join(", ")}). 아직 쓰이지 않은 학기는 비워 두십시오.`;
  const doc = `\n\n[생활기록부 글자]\n${prep.text}`;
  const results = await Promise.all((["area1", "area2", "area3", "gate"] as const).map((k) => geminiJson(prep.key, `${prep.p.common}\n\n${prep.p[k]}${note}${doc}`)));
  const extracted: Record<string, unknown> = {};
  for (const r of results) if (r.data && typeof r.data === "object" && !Array.isArray(r.data)) Object.assign(extracted, r.data);
  delete extracted._think_scratchpad;
  const scores = { ...scoreByStage(extracted, t.stage, prep.scoring), gate: gateByStage(extracted, t.stage) };
  const id = await db(async (tx) => {
    const [d] = await tx`insert into admission.diagnoses (student_id, record_file_id, engine, stage, total, gate_status, extracted_json, scores_json, model, job_id, created_by, created_by_role)
      values (${t.student_id}, ${t.record_file_id}, 'record', ${t.stage}, ${scores.currentTotal}, ${scores.gate.status}, ${tx.json(extracted as never)}, ${tx.json(scores as never)},
              ${results[0].model}, ${jobId}, ${by}, 'admin') returning id::int as id`;
    await log(tx, by, "생기부 진단", { student_id: t.student_id, diagnosis_id: d.id, stage: t.stage }, ws, AREA);
    return d.id as number;
  });
  return { diagnosis_id: id, total: scores.currentTotal, gate: scores.gate.status };
}

/** ③ 조언(원본 advise). 실패하거나 지시문이 없어도 진단은 남는다 */
async function advise(ws: string, diagId: number, by: string): Promise<Record<string, unknown>> {
  try {
    const prep = await db(async (tx) => {
      const [d] = await tx`select stage, scores_json, extracted_json from admission.diagnoses where id = ${diagId}`;
      const key = await aiKey(tx), p = await promptsOf(tx, ws, ["advice"]);
      const rows = await tx`select category, content from admission.exemplars where workspace_id = ${ws} order by created_at desc, id desc limit 20000`;
      const pool: Record<string, unknown[]> = {};
      for (const r of rows) (pool[r.category] ??= []).push(r.content);
      return { d, key, tpl: p.advice ?? "", pool };
    });
    if (!prep.key) return { advice: "failed", advice_note: "AI 키가 없어 조언을 만들지 못했습니다. 진단은 저장했습니다." };
    if (!prep.tpl) return { advice: "skipped", advice_note: "조언 지시문이 아직 없어 조언은 건너뛰었습니다." };
    const a = advicePrep(prep.d.scores_json as Scores, prep.d.stage as Stage, prep.d.extracted_json, prep.pool);
    const prompt = advicePrompt(prep.tpl, a.payload);
    if (!prompt) return { advice: "skipped", advice_note: "조언 지시문이 새 형식({{PLAN}} 표지)이 아니어서 조언은 건너뛰었습니다." };
    const { data } = await geminiJson(prep.key, prompt);
    const advice = adviceOf(a, data);
    await db(async (tx) => {
      await tx`update admission.diagnoses set advice_json = ${tx.json(advice as never)} where id = ${diagId}`;
      await log(tx, by, "생기부 조언 만들기", { diagnosis_id: diagId }, ws, AREA);
    });
    return { advice: "done" };
  } catch (e) {
    if (!(e instanceof Fail)) errLog("admAdvice", e);
    return { advice: "failed", advice_note: `조언을 만들지 못했습니다${e instanceof Fail ? `(${e.message})` : ""}. 진단은 저장했습니다.` };
  }
}

/** 올린 파일을 생기부 목록에 넣고 작업을 만든다(브라우저가 저장소에 올린 뒤, 파일 확인을 마친 다음 — 트랜잭션 하나). 돌려줌 = 파일 번호·작업 번호 */
export async function registerRecord(ws: string, by: string, t: Omit<JobTarget, "record_file_id">, path: string, size: number, fileName: string) {
  const out = await db(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext(${`adm-job|${t.student_id}`}))`;
    if (await runningJob(tx, ws, t.student_id)) fail("이 학생은 이미 진행 중인 작업이 있습니다. 끝난 뒤 다시 해 주세요.", 409, "job_running");
    const [f] = await tx`insert into admission.record_files (student_id, stage, storage_bucket, storage_path, file_name, file_size, uploaded_by)
      values (${t.student_id}, ${t.stage}, ${RECORD_BUCKET.id}, ${path}, ${fileName}, ${size}, ${by}) returning id::int as id`;
    await log(tx, by, "생기부 올리기", { student_id: t.student_id, record_file_id: f.id, stage: t.stage, size }, ws, AREA);
    const job = await newJob(tx, ws, by, { ...t, record_file_id: f.id }, false);
    return { record_file_id: f.id as number, job_id: job };
  });
  void startJob(out.job_id);
  return out;
}
