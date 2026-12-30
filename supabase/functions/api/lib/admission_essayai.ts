// 영재학교·과학고 입시 — 자소서 AI 도움받기·항목별 체크리스트(6-9). 원본(옛 과학고 저장소 eb11e38): generateAIFeedback·generateAIChecklist(backend_logic.js),
//   runAIFeedbackAction·generateChecklist(script.js). 대조표 52번 3-3, 일부러 다른 곳은 4-9.
//   - AI 는 서버에서만 부른다(키·모델 = core.settings, 5-D 와 같이 씀). 지시문은 ai.prompts 의 essay_help·essay_check 에서만 읽는다(코드에 지시문 글 없음).
//     없으면 쉬운 말로 멈춘다. 원본이 코드에 박아 둔 결과 서식·어투 규칙도 지시문에 넣는다(옛 지시문 옮기기 6-12).
//   - 요금이 두 번 들지 않게: ① 같은 요청 번호(화면이 누를 때마다 하나 만듦)가 다시 오면 앞 작업을 돌려준다(응답만 끊겨 다시 보낸 경우)
//     ② 같은 문항 작업이 돌고 있으면 새로 만들지 않고 그 작업을 돌려준다 ③ 같은 글로 이미 받은 결과가 있으면 확인(redo) 없이는 막는다.
//     ①② 는 등록 줄마다 잠그고(advisory lock) 확인하므로 두 요청이 같이 와도 작업은 하나만 생긴다.
//   - 오래 걸리면 기존 작업 진행 장치(core.jobs)를 쓴다: 시작은 바로 돌려주고 AI 는 뒤에서 돈다(창을 닫아도 계속). 화면은 진행 보기로 확인한다.
//     STEP_LIMIT_MIN 동안 소식이 없으면 끊긴 것으로 보고 실패로(다시 누르면 새로).
//   - AI 에는 학생 이름을 보내지 않는다(원본은 이름을 넣었음). 학교 이름·문항·학생 글만.
//   - 결과는 admission.ai_results 에 한 줄씩 쌓고 화면은 가장 최근 것을 본다. 오류 기록은 errlog(값 없이), 기록(감사)에는 글을 넣지 않는다.
import { db, type Tx } from "./db.ts";
import { errLog } from "./errlog.ts";
import { Fail, fail, sha256 } from "./util.ts";
import { log } from "./audit.ts";
import { type AiBlock, aiBlock, aiKey, type AiKey, geminiText, HELP_AI, promptsOf, stepDeadline } from "./admission_ai.ts";
import { AREA } from "./admission_scope.ts";
import { STEP_LIMIT_MIN } from "./admission_job.ts";
import { aiTextEnough, SPLIT_MARK } from "./admission_essay.ts";
import { type EssayCtx, mustBeOpen, type Question } from "./admission_essaysave.ts";

export type AiKind = "help" | "checklist";
/** core.jobs 의 kind 이면서 ai.prompts 의 키 */
export const AI_JOB = { help: "essay_help", checklist: "essay_check" } as const;
/** 자소서 AI(도움·점검)를 지금 시작할 수 없는 까닭(없으면 null) — 시작할 때 멈추는 판정이자 화면 응답(essay.ts ready)에 싣는 값 */
export const essayBlock = (tx: Tx, ws: string, kind: AiKind): Promise<AiBlock | null> =>
  aiBlock(tx, ws, [AI_JOB[kind]], "원장님이 입시 › 설정 › AI 지시문에서 넣은 뒤 다시 해 주세요.");
export const AI_KO: Record<AiKind, string> = { help: "AI 의견 받기", checklist: "AI 점검" };
/** 변경 기록에 저장하는 이름 — 이미 쌓인 기록과 갈라지지 않게 옛 글 그대로. 보일 때만 새 말로 바꾼다(lib/action_names.ts) */
const LOG_NAME: Record<AiKind, string> = { help: "자소서 AI 도움받기", checklist: "자소서 항목별 체크리스트" };
export interface AiStart { id: string; again?: boolean; running?: boolean; go?: { run: string; key: AiKey; prompt: string; input: string } }

/** AI 에 보낼 자료(원본 userPrompt 모양: 문항·질문·세부 주제·학생 글). 세부 항목 글은 제목을 붙여 나눈다(원본 getCurrentPsText(true)) */
export function aiInput(kind: AiKind, school: string, label: string, q: Question | undefined, text: string): string {
  const parts = text.split(SPLIT_MARK);
  const body = parts.length > 1 && q?.details.length
    ? parts.map((v, i) => (q.details[i]?.title ? `[${q.details[i].title}]:\n${v.trim() || "(내용 없음)"}` : v.trim())).join("\n\n")
    : parts.join("\n\n");
  const out = [`[지원 학교]: ${school || "미정"}`, `[문항 ${label} 정보]`];
  if (q?.content) out.push(`질문: ${q.content}`);
  if (kind === "checklist" && q?.details.length) out.push(`[관리자 요구조건]:\n${q.details.map((d, i) => `${i + 1}. ${d.title}`).join("\n")}`);
  out.push(`[학생 작성 내용]:\n${body}`);
  return out.join("\n\n");
}

/** 시작(트랜잭션 안). 돌려줌: 이미 있는 작업(again·running) 또는 새 작업 + 뒤에서 돌릴 것(go) */
export async function startEssayAi(tx: Tx, ctx: EssayCtx, by: string, p: { kind: AiKind; school: string; label: string; text: string; req: string; redo: boolean }): Promise<AiStart> {
  mustBeOpen(ctx);
  const kind = AI_JOB[p.kind];
  await tx`select pg_advisory_xact_lock(hashtext(${`adm-essay-ai|${ctx.track_id}`}))`;
  const mine = tx`workspace_id = ${ctx.workspace_id} and area = ${AREA} and kind = ${kind} and target->>'track_id' = ${String(ctx.track_id)}`;
  if (p.req) {
    const [same] = await tx`select id::text as id from core.jobs where ${mine} and target->>'req' = ${p.req} limit 1`;
    if (same) return { id: same.id as string, again: true };
  }
  const [open] = await tx`select id::text as id, coalesce(heartbeat_at, started_at, created_at) < now() - make_interval(mins => ${STEP_LIMIT_MIN}) as stale
    from core.jobs where ${mine} and target->>'school' = ${p.school} and target->>'label' = ${p.label} and status in ('queued', 'running') order by created_at desc limit 1`;
  if (open && !open.stale) return { id: open.id as string, running: true };
  if (open) await stopStale(tx, open.id as string);
  const sc = ctx.schools.find((x) => x.name === p.school)?.conf, q = sc?.questions.find((x) => x.label === p.label); // 그 문항의 학교(영재학교·과학고 둘 다면 각각)
  if (!aiTextEnough(p.text, q, (sc ?? ctx.conf)?.includeSpaces !== false, p.kind)) {
    fail(`자소서 내용이 너무 짧거나 비어있습니다.${q && (q.limit || q.details.length) ? " 문항 제한 글자 수의 60% 이상 쓴 뒤 받을 수 있습니다." : ""}`, 409, "too_short");
  }
  const stop = await essayBlock(tx, ctx.workspace_id, p.kind);
  if (stop) fail(stop.msg, 409, stop.code);
  const key = await aiKey(tx, p.kind === "help" ? "essay_help" : "essay_check"), prompt = (await promptsOf(tx, ctx.workspace_id, [kind]))[kind];
  const hash = await sha256(`${p.kind}|${p.school}|${p.label}|${p.text}`);
  if (!p.redo) {
    const [done] = await tx`select 1 from core.jobs j where ${mine} and j.status = 'done' and j.result->>'hash' = ${hash}
      and exists (select 1 from admission.ai_results a where a.id::text = j.result->>'ai_result_id')`;
    if (done) fail(`같은 글로 이미 받은 ${AI_KO[p.kind]} 결과가 있습니다. 다시 받으면 AI 요금이 한 번 더 듭니다.`, 409, "same_text");
  }
  const run = crypto.randomUUID();
  const [j] = await tx`insert into core.jobs (workspace_id, area, kind, target, status, steps, message, result, created_by, started_at, heartbeat_at)
    values (${ctx.workspace_id}, ${AREA}, ${kind}, ${tx.json({ track_id: String(ctx.track_id), school: p.school, label: p.label, req: p.req } as never)}, 'running', 1,
            ${`${AI_KO[p.kind]} 만드는 중…`}, ${tx.json({ hash, run } as never)}, ${by}, now(), now()) returning id::text as id`;
  return { id: j.id as string, go: { run, key: key!, prompt: prompt!, input: aiInput(p.kind, p.school, p.label, q, p.text) } };
}

async function stopStale(tx: Tx, id: string): Promise<void> {
  const msg = "AI 응답이 끊겼습니다. 다시 눌러 주세요.";
  await tx`update core.jobs set status = 'failed', error = ${msg}, message = ${msg}, result = coalesce(result, '{}'::jsonb) || ${tx.json({ run: null } as never)},
    finished_at = now() where id = ${id} and status in ('queued', 'running')`;
}

/** 뒤에서 AI 부르기(트랜잭션 밖 — 기다리는 동안 DB 연결을 잡지 않음). 시작 때 받은 표(run)가 그대로일 때만 저장한다 */
export function runEssayAi(s: AiStart): Promise<void> {
  if (!s.go) return Promise.resolve();
  const g = s.go;
  const p = (async () => {
    try {
      const r = await geminiText(g.key, [{ text: `[시스템 지시사항]\n${g.prompt}\n\n[사용자 요청 데이터]\n${g.input}` }], false, stepDeadline(), 0.2, HELP_AI);
      await db(async (tx) => {
        const [j] = await tx`select workspace_id, kind, status, target, created_by, result->>'run' as run from core.jobs where id = ${s.id} for update`;
        if (j?.status !== "running" || j.run !== g.run) return;
        const t = j.target as { track_id: string; school: string; label: string }, kind: AiKind = j.kind === AI_JOB.help ? "help" : "checklist";
        const [a] = await tx`insert into admission.ai_results (track_id, kind, school_name, question_label, body, model, created_by)
          values (${Number(t.track_id)}, ${kind}, ${t.school}, ${t.label}, ${r.text}, ${r.model.slice(0, 80)}, ${j.created_by}) returning id::int as id`;
        await tx`update core.jobs set status = 'done', step = 1, message = '마쳤습니다', result = result || ${tx.json({ ai_result_id: String(a.id), run: null } as never)},
          finished_at = now(), heartbeat_at = now() where id = ${s.id}`;
        await log(tx, j.created_by, LOG_NAME[kind], { track_id: Number(t.track_id), question: t.label, chars: r.text.length }, j.workspace_id, AREA);
      });
    } catch (e) {
      errLog("admEssayAi", e);
      const msg = e instanceof Fail ? e.message : "AI 결과를 받지 못했습니다. 잠시 뒤 다시 눌러 주세요.";
      await db(async (tx) => {
        await tx`update core.jobs set status = 'failed', error = ${msg}, message = ${msg}, result = result || ${tx.json({ run: null } as never)}, finished_at = now()
          where id = ${s.id} and status = 'running' and result->>'run' = ${g.run}`;
      }).catch((e2) => errLog("admEssayAi.fail", e2));
    }
  })();
  (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime?.waitUntil?.(p);
  return p;
}

/** 진행 보기: 이 등록 줄의 작업만. 끊긴 작업은 실패로 바꿔 알린다. 끝났으면 결과 글까지 */
export async function essayAiJob(tx: Tx, ws: string, trackId: number, id: string) {
  const [j0] = await tx`select id::text as id, coalesce(heartbeat_at, started_at, created_at) < now() - make_interval(mins => ${STEP_LIMIT_MIN}) as stale, status
    from core.jobs where id = ${id} and workspace_id = ${ws} and area = ${AREA} and kind in ('essay_help', 'essay_check') and target->>'track_id' = ${String(trackId)}`;
  if (!j0) fail("작업을 찾지 못했습니다.", 404, "not_found");
  if (j0.stale && ["queued", "running"].includes(j0.status)) await stopStale(tx, id);
  const [j] = await tx`select j.id::text as id, j.status, j.message, j.error, j.target->>'school' as school, j.target->>'label' as label,
      a.id::int as result_id, a.body, a.created_at as result_at, a.kind
    from core.jobs j left join admission.ai_results a on a.id::text = j.result->>'ai_result_id' where j.id = ${id}`;
  return j;
}
