// 온라인 진단 고정 PC 응시(`?diag=1`)의 문지기(8-B, 설계 Dg8 3-3·4-3). 로그인 없이 부르는 응시 동작은 모두 이 파일의 defineDiagExamAction 으로만 만든다.
//   - 허용 목록 = EXAM_ACTIONS(6개). 목록 밖 이름이면 서버가 켜지지 않는다(defineStudentAction 과 같은 모양).
//   - 요청 본문의 시간 칸(started_at·remaining_sec 등)은 지우고 받는다 — 시간은 서버 시각만 쓴다(diag_exam_rules CLIENT_TIME_KEYS).
//   - 응답은 늘 비밀 칸(정답·모범답안·배점·점수·코멘트)을 깊이 지운 뒤 보낸다(stripSecrets). 동작이 실수로 넣어도 나가지 않는다.
//   - 입장 코드·세션 토큰 글자는 기록(감사·오류)에 넣지 않는다. DB 에는 지문(sha256)만.
//   - 영역(scores_diag)이 꺼진 작업공간의 코드·세션은 없는 값과 같은 말로 닫는다(값이 있는지 알리지 않음).
import type { Tx } from "./db.ts";
import { type Action, type Body, type Ctx, defineAction } from "./registry.ts";
import { fail, sha256 } from "./util.ts";
import { CLIENT_TIME_KEYS, type Deny, denyMessage, examClock, type SessionRow, sessionTokenHash, sessionVerdict, stripSecrets } from "./diag_exam_rules.ts";

/** 로그인 없이 부를 수 있는 응시 동작(허용 목록) */
export const EXAM_ACTIONS = ["diagEnter", "diagStart", "diagLoad", "diagSave", "diagAudioPlay", "diagSubmit"] as const;
export type ExamActionName = typeof EXAM_ACTIONS[number];
/** 감사 기록·저장 줄의 사람 칸(응시자는 계정이 없음) */
export const BY = "응시 화면";
export const DIAG_AREA = "scores_diag";

export interface ExamRun { tx: Tx; body: Body; ctx: Ctx; now: Date }

/** 세션 한 줄(응시 동작이 쓰는 칸) */
export interface ExamSession extends SessionRow {
  id: number; workspace_id: string; paper_id: number; attempt_id: number; taker_name: string; grade: string; class_name: string;
  time_limit_min: number | null; started_at: Date; assessment_id: number;
}

/** 시험 시간이 끝난 뒤에도 저장·듣기를 받아 주는 여유(초) — 화면 시계와 서버 시계의 차이·보내는 시간 */
export const GRACE_SEC = 60;
/** 시작 + 제한 시간 + 여유가 지났나 — 지나면 답을 더 받지 않는다. 풀고 있는 응시를 세는 곳(lib/diag_taking.ts)도 이 식을 쓴다 */
export const overGrace = (s: { started_at: Date; time_limit_min: number | null }, now: Date): boolean => examClock(s.started_at, s.time_limit_min, now).overtime_sec > GRACE_SEC;

/** 그 작업공간의 진단 영역이 켜져 있는지 */
export async function diagOpen(tx: Tx, ws: string): Promise<boolean> {
  const [r] = await tx`select exists (select 1 from core.workspace_areas where workspace_id = ${ws} and area = ${DIAG_AREA} and ready) as ok`;
  return r.ok === true;
}

const closed = (why: Deny): never =>
  fail(denyMessage(why), why === "submitted" ? 409 : 404, why === "submitted" ? "submitted" : "session_closed");

/** [그만두기]로 닫은 세션인지: 상태 'open' + 코드 기한이 시작 시각(그만두기가 적는 값 — areas/diag/exam.ts). 이어하기 코드를 준 줄은 기한이 뒤로 가고 세션 지문도 비어 아니다 */
const quitted = (r: SessionRow & { started_at?: Date | null }) => r.status === "open" && !!r.started_at && !!r.code_expires_at && r.code_expires_at.getTime() <= r.started_at.getTime();

/** 세션 토큰으로 계속하기(diagLoad·diagSave·diagAudioPlay·diagSubmit)의 첫 줄. 줄을 거래 끝까지 잠근다(같은 세션의 저장·제출이 차례대로).
 *  again = 답을 잃고 같은 일을 다시 보낸 것까지 돌려줄 때(done 표시): 'submit' 이미 제출한 세션(diagSubmit) · 'quit' 이미 그만둔 세션(diagSave quit) */
export async function sessionOf(tx: Tx, body: Body, again?: "submit" | "quit"): Promise<ExamSession & { done?: boolean }> {
  const h = await sessionTokenHash(body.session);
  if (!h) closed("none");
  const [r] = await tx`select s.id::int as id, s.workspace_id, s.paper_id::int as paper_id, s.attempt_id::int as attempt_id, s.status, s.fails,
      s.code_expires_at, s.taker_name, s.grade, s.class_name, s.time_limit_min, s.started_at, s.submitted_at,
      a.status as attempt_status, a.assessment_id::int as assessment_id
    from assess.diag_sessions s left join assess.attempts a on a.id = s.attempt_id
    where s.session_hash = ${h} for update of s`;
  const v = sessionVerdict(r ? (r as unknown as SessionRow) : null);
  const same = again === "submit" ? !v.ok && v.why === "submitted" && !!r!.submitted_at : again === "quit" && !v.ok && v.why === "none" && !!r && quitted(r as unknown as ExamSession);
  if (same && r!.attempt_id && (await diagOpen(tx, r!.workspace_id as string))) return { ...(r as unknown as ExamSession), done: true };
  if (!v.ok) closed(v.why);
  if (!r!.attempt_id || !(await diagOpen(tx, r!.workspace_id as string))) closed("none");
  return r as unknown as ExamSession;
}

/** 같은 곳(접속 주소) 지문 — 주소 글자는 DB 에 두지 않는다 */
export const placeHash = (ctx: Ctx): Promise<string> => sha256(`diag-place:${ctx.ip || "unknown"}`);

/** 입장 코드를 받고 아직 시작하지 않은 응시(기한 안 · 못 쓰게 하지 않음) — assess.diag_sessions 의 조건 */
export const notStarted = (tx: Tx) => tx`status = 'open' and attempt_id is null and cleared_at is null and code_expires_at > now()`;

/** 학생이 친 이름과 발급 때 이름이 같은지(전각·띄어쓰기·대소문자 차이는 같은 것으로) */
export const sameName = (a: unknown, b: string): boolean => {
  const n = (s: string) => s.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
  return typeof a === "string" && a.length <= 60 && n(a) !== "" && n(a) === n(b);
};

/** 요청 본문에서 시간 칸을 지운 복사본 */
export function withoutClientTime(body: Body): Body {
  const b: Body = { ...body };
  for (const k of CLIENT_TIME_KEYS) delete b[k];
  return b;
}

/** 교착·직렬화 실패 때 학생 응시 동작을 다시 하는 횟수 */
export const EXAM_RETRY = 3;
/** 응시 동작 만들기: who = public, 시간 칸 지운 본문, 응답은 비밀 칸을 지움. 허용 목록 밖 이름이면 서버가 켜지지 않는다 */
export function defineDiagExamAction(a: { name: ExamActionName; run: (r: ExamRun) => Promise<unknown>; after?: (prep: unknown, r: ExamRun) => Promise<unknown> }): Action {
  if (!(EXAM_ACTIONS as readonly string[]).includes(a.name)) throw new Error(`응시 허용 목록 밖 동작: ${a.name}`);
  const after = a.after;
  return defineAction({
    name: a.name, who: "public", retry: EXAM_RETRY, // 선생님 쪽 동작과 교착이 나도 답 저장·제출이 실패로 끝나지 않게(lib/diag_locks.ts)
    run: async ({ tx, body, ctx }) => {
      const out = await a.run({ tx, body: withoutClientTime(body), ctx, now: new Date() });
      return after ? out : stripSecrets({ ok: true, ...(out as object) });
    },
    after: after
      ? async (prep, r) => stripSecrets({ ok: true, ...(await after(prep, { tx: r.tx, body: withoutClientTime(r.body), ctx: r.ctx, now: new Date() }) as object) })
      : undefined,
  });
}
