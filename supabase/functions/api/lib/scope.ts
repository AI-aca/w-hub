// 작업공간 범위 확인과 입력값 검사(여러 영역이 같이 씀). 다른 작업공간의 id 를 넣어도 막힌다.
import type { Tx } from "./db.ts";
import { fail, str, uuidIn } from "./util.ts";

/** 번호 인자(1 이상 정수 — 숫자 또는 숫자만 있는 글자). 참·거짓·배열·객체·소수·1e20 같은 큰 수는 msg 로 400(PR #90 검수 중간-1 — 전에는
 *  Number(true) = 1 로 통과하거나 bigint 넘침으로 500). util.ts numIn 과 같은 규칙, 오류 글만 그 함수의 옛 글 그대로. */
function idIn(v: unknown, msg: string): number {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\s*\d+\s*$/.test(v) ? Number(v) : NaN;
  if (!Number.isSafeInteger(n) || n < 1) fail(msg);
  return n;
}

export async function courseOf(tx: Tx, ws: string, id: unknown): Promise<number> {
  const n = idIn(id, "과정을 고르세요.");
  const [c] = await tx`select id from class.courses where id = ${n} and workspace_id = ${ws}`;
  if (!c) fail("없는 과정입니다.", 404, "not_found");
  return n;
}

/** 학기 → 과정 id (작업공간 확인 포함) */
export async function termOf(tx: Tx, ws: string, id: unknown): Promise<{ id: number; course_id: number }> {
  const n = idIn(id, "학기를 고르세요.");
  const [t] = await tx`select t.id::int as id, t.course_id::int as course_id from class.terms t join class.courses c on c.id = t.course_id
                       where t.id = ${n} and c.workspace_id = ${ws}`;
  if (!t) fail("없는 학기입니다.", 404, "not_found");
  return t as { id: number; course_id: number };
}

/** 반·과목·강사가 이 과정(작업공간) 것인지 확인. 빈 값은 null. */
export async function refsOf(tx: Tx, ws: string, courseId: number, v: { class_id?: unknown; subject_id?: unknown; staff_id?: unknown }) {
  const cls = v.class_id == null || v.class_id === "" ? null : idIn(v.class_id, "이 과정의 반이 아닙니다.");
  const sub = v.subject_id == null || v.subject_id === "" ? null : idIn(v.subject_id, "이 과정의 과목이 아닙니다.");
  const stf = v.staff_id == null || v.staff_id === "" ? null : uuidIn(v.staff_id, "선생님");
  if (cls != null && !(await tx`select 1 from class.classes where id = ${cls} and course_id = ${courseId}`).length) fail("이 과정의 반이 아닙니다.");
  if (sub != null && !(await tx`select 1 from class.subjects where id = ${sub} and course_id = ${courseId}`).length) fail("이 과정의 과목이 아닙니다.");
  if (stf != null && !(await tx`select 1 from org.staff where id = ${stf} and workspace_id = ${ws}`).length) fail("이 작업공간의 선생님이 아닙니다.");
  return { class_id: cls, subject_id: sub, staff_id: stf };
}

export function hhmm(v: unknown): string {
  const s = str(v, 5);
  if (s && !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(s)) fail("시간은 00:00 형식으로 입력하세요.");
  return s;
}

/** 시작 · 끝 시각: 둘 다 있으면 끝이 시작보다 늦어야 한다(같아도 안 됨). 하나라도 비면 보지 않음 — 화면 state.ts badTimes 와 같은 규칙 */
export function timesIn(start: string, end: string, where = ""): void {
  if (start && end && end <= start) fail(`${where}끝 시각(${end})은 시작 시각(${start})보다 늦어야 합니다.`, 400, "bad_order");
}
/** 시작 · 끝 날짜: 둘 다 있으면 끝이 시작보다 이르면 안 된다(하루짜리는 됨) — 화면 state.ts badDates 와 같은 규칙 */
export function datesIn(start: string | null, end: string | null): void {
  if (start && end && end < start) fail(`끝나는 날(${end})이 시작일(${start})보다 이릅니다.`, 400, "bad_order");
}

/** 읽기만 하는 날짜(명단 기준일 등): 꼴만 본다 — 전에 0027년으로 저장된 줄이 있어도 화면이 열리게 */
export function ymdRead(v: unknown): string {
  const s = str(v, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s + "T00:00:00Z"))) fail("날짜가 올바르지 않습니다.");
  return s;
}
/** 저장할 날짜는 2000 ~ 2100년만(일일보고 daily_data.ts dayIn 과 같은 규칙). 연도를 두 자리로 친 0027년을 받으면 '옮긴 날'이 모든 기록보다 앞이 되어 앞 반 기록이 통째로 새 반으로 옮겨갔다.
 *  was = 이미 저장된 날짜: 고치지 않고 그대로 다시 온 것이면 받는다(전에 잘못 들어간 줄의 다른 칸을 고칠 수 있게) */
export function yearOk(s: string, was?: string | null): string {
  if ((s < "2000-01-01" || s > "2100-12-31") && s !== was) fail(`날짜(${s})는 2000년부터 2100년 사이만 넣을 수 있습니다. 연도를 네 자리로 넣으세요.`);
  return s;
}
export const ymdDate = (v: unknown, was?: string | null): string => yearOk(ymdRead(v), was);

/** 동시 수정 검사: 화면이 가진 ver 와 DB ver 가 다르면 거절 */
export function sameVer(dbVer: number, sent: unknown): void {
  if (Number(sent) !== Number(dbVer)) fail("다른 분이 먼저 고쳤습니다. 다시 불러온 뒤 해 주세요.", 409, "conflict");
}

/** 회차 칸(회차 × 반) → 학기·과정 (작업공간 확인 포함) */
export async function cellOf(tx: Tx, ws: string, sessionId: unknown, classId: unknown) {
  const sid = idIn(sessionId, "회차와 반을 고르세요."), cid = idIn(classId, "회차와 반을 고르세요.");
  const [c] = await tx`select s.id::int as session_id, c.class_id::int as class_id, s.term_id::int as term_id, t.course_id::int as course_id
                       from class.session_cells c join class.sessions s on s.id = c.session_id join class.terms t on t.id = s.term_id
                       join class.courses co on co.id = t.course_id
                       where c.session_id = ${sid} and c.class_id = ${cid} and co.workspace_id = ${ws}`;
  if (!c) fail("없는 회차 칸입니다.", 404, "not_found");
  return c as { session_id: number; class_id: number; term_id: number; course_id: number };
}
