// 일일보고서(영역 daily) 서버 동작이 같이 쓰는 것: 입력 검사 · 오늘(한국 시각) · 달 마감 잠금 · 바뀐 내역 · 줄 읽기 · 계산기 만들기.
// 표: 0024 daily.*  계산: lib/daily_calc.ts(숫자는 저장하지 않고 볼 때마다 셈 — 여기서 다시 짜지 않는다). 대조표 docs/인수인계/65.
// 규칙(총괄 결정 2026-12-14):
//   · 날짜는 한국 시각 'YYYY-MM-DD' 글자로만. 오늘보다 뒤 날짜에는 줄·비용·기준값을 넣지 않는다.
//   · 마감한 달은 입력자·관리자 모두 줄·비용·기준값을 넣거나 고치거나 지울 수 없다(관리자가 먼저 '마감 풀기').
//     뒤에 마감한 달이 있으면 그 앞 날짜도 막는다(학생수는 이어 세므로 앞 달을 고치면 마감한 달 숫자가 바뀜 — 총괄 결정 12-15).
//     마감·마감 풀기와 그 달 쓰기가 엇갈리지 않게 (작업공간, 달) 잠금을 건다: 쓰기 = 나눠 잡기, 마감·풀기 = 혼자 잡기.
//   · 오류 글은 보통 사람이 알아볼 한국어로. DB 제약 이름·SQL 을 내보내지 않도록 DB 제약에 기대기 전에 여기서 먼저 거절한다.
import type { Tx } from "./db.ts";
import { type Baseline, type Course, COURSES, DailyCalc, type Entry, type Expense, isDay, type Kind } from "./daily_calc.ts";
import { chars, fail, str } from "./util.ts";
import { keyLock } from "./resend.ts";
import { josa } from "./josa.ts";
export { clientKeyIn } from "./resend.ts"; // 화면 열쇠 검사는 모든 영역이 같은 것(lib/resend.ts)

export const AREA = "daily";
/** 화면에서 고르는 구분 6개 */
export type Type = "new" | "re" | "quit" | "pause" | "diag" | "pre";
export const TYPES: readonly Type[] = ["new", "re", "quit", "pause", "diag", "pre"];
export const TYPE_KO: Record<Type | "in" | "out", string> = { new: "신규", re: "재등록", quit: "퇴원", pause: "휴원", diag: "진단", pre: "가등록", in: "신규·재등록", out: "퇴원·휴원" };
export const COURSE_KO: Record<Course, string> = { regular: "정규", special: "특강", separate: "별도" };
const KIND_OF: Record<Type, Kind> = { new: "in", re: "in", quit: "out", pause: "out", diag: "diag", pre: "pre" };
export const FIELD_KO: Record<string, string> = {
  day: "날짜", type: "구분", course: "유형", student_name: "학생", student_id: "명부 학생", school_name: "학교", grade: "학년", class_name: "학급",
  amount: "금액", memo: "기록", method: "구분", note: "내용", pre_closed: "오지 않음", regular: "정규", special: "특강", separate: "별도",
  diag_fee: "진단비 기본 금액", expense_methods: "비용 구분 목록", type_help: "유형 안내 글",
};
export const MAX_PASTE = 200;
export const MAX_AMOUNT = 10_000_000;
export const MAX_EXPENSE = 100_000_000;
export const DEF_SETTINGS = { diag_fee: 20000, expense_methods: ["법인카드"], type_help: "", ver: 0 };

// ── 날짜 ────────────────────────────────────────────────────────────────
/** 오늘(한국 시각). 서버 시계는 UTC 라 9시간을 더해 날짜를 자른다(UTC 로 하루 밀리지 않게) */
export const todayKst = (now = Date.now()): string => new Date(now + 9 * 3600_000).toISOString().slice(0, 10);
/** 날짜 인자: 'YYYY-MM-DD' 이고 실제 있는 날짜(2/30 거절), 2000~2100 */
export function dayIn(v: unknown, what = "날짜"): string {
  const s = typeof v === "string" ? v.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) fail(`${what}: 2026-03-02 모양으로 넣으세요.`);
  if (!isDay(s)) fail(`${what}: ${s} 는 없는 날짜입니다.`);
  if (s < "2000-01-01" || s > "2100-12-31") fail(`${what}: 2000년부터 2100년 사이만 넣을 수 있습니다.`);
  return s;
}
/** 앞날 막기: 오늘(한국 시각)보다 뒤면 거절 */
export function notFuture(day: string, what = "날짜"): void {
  const t = todayKst();
  if (day > t) fail(`${what}: ${day} 는 오늘(${t})보다 뒤입니다. 앞날에는 넣을 수 없습니다.`);
}
/** 달 인자: 'YYYY-MM' 또는 그 달 아무 날 → 그 달 1일 */
export function monthIn(v: unknown): string {
  const s = typeof v === "string" ? v.trim() : "";
  if (/^\d{4}-\d{2}$/.test(s)) return dayIn(`${s}-01`, "달").slice(0, 8) + "01";
  return dayIn(s, "달").slice(0, 8) + "01";
}
export const monthKo = (m: string) => `${Number(m.slice(0, 4))}년 ${Number(m.slice(5, 7))}월`;

// ── 달 마감 ──────────────────────────────────────────────────────────────
/** (작업공간, 달) 잠금. 쓰기는 share, 마감·풀기는 exclusive. 거래가 끝나면 풀린다.
 *  마감·풀기는 작업공간 전체 마감 잠금도 혼자 잡는다(쓰기는 openFor 에서 나눠 잡음 — 시험: daily_race_test 작업공간 마감 잠금) — 앞 달에 쓰는 중에 뒤 달이 마감되면 뒤 달 숫자가 마감 뒤에 바뀌므로(PR #147 검수 중간 1).
 *  잡는 차례는 늘 작업공간 → 달(서로 기다리다 막히지 않게) */
export async function lockMonth(tx: Tx, ws: string, day: string, mode: "share" | "excl"): Promise<void> {
  const k = `daily:${ws}:${day.slice(0, 7)}`;
  if (mode === "share") await tx`select pg_advisory_xact_lock_shared(hashtext(${k}))`;
  else {
    await tx`select pg_advisory_xact_lock(hashtext(${`daily:${ws}:close`}))`;
    await tx`select pg_advisory_xact_lock(hashtext(${k}))`;
  }
}
export async function isClosed(tx: Tx, ws: string, day: string): Promise<boolean> {
  return (await tx`select 1 from daily.month_close where workspace_id = ${ws} and month = ${day.slice(0, 8) + "01"}::date`).length > 0;
}
/** 그 날이 든 달보다 뒤에 마감한 달(오래된 달부터). 학생수는 앞 날부터 이어 세므로 앞 달을 고치면 이 달들의 숫자가 바뀐다 */
export async function laterClosed(tx: Tx, ws: string, day: string): Promise<string[]> {
  const rows = await tx`select month::text as month from daily.month_close where workspace_id = ${ws} and month > ${day.slice(0, 8) + "01"}::date order by month`;
  return rows.map((r) => r.month as string);
}
/** 뒤에 마감한 달이 있어 학생수를 바꾸는 쓰기를 막을 때의 글(화면 period.ts laterMsg 와 같은 글) */
export function laterMsg(months: string[]): string {
  const ko = months.map(monthKo).join("·");
  return `${ko}이 마감돼 있어 그 앞 날짜의 학생수는 바꿀 수 없습니다(신규·재등록·퇴원·휴원 줄과 기준값). [월별 보고]나 [일일보고 설정]에서 ${ko} 마감을 먼저 푸세요(일일보고 관리 권한).`;
}
/** 쓰기 전에: 그 날들의 달을 잠그고(나눠 잡기, 날짜 순 — 서로 기다리다 막히지 않게) 그 달이 마감이면 거절(마감한 달은 표가 그대로).
 *  학생수를 바꾸는 쓰기는 이어서 chainOpen·chainMoveOpen 으로 뒤에 마감한 달도 본다(같은 잠금 안에서) */
export async function openFor(tx: Tx, ws: string, ...days: string[]): Promise<void> {
  const months = [...new Set(days.map((d) => d.slice(0, 8) + "01"))].sort();
  await tx`select pg_advisory_xact_lock_shared(hashtext(${`daily:${ws}:close`}))`;
  for (const m of months) await lockMonth(tx, ws, m, "share");
  for (const m of months) {
    if (await isClosed(tx, ws, m)) fail(`${monthKo(m)}은 마감한 달입니다. 관리자가 '마감 풀기'를 한 뒤에 고칠 수 있습니다.`, 409, "month_closed");
  }
}
/** 학생수에 드는 줄이면 'in:정규' 꼴, 아니면 ""(진단·가등록은 학생수에 넣지 않음 — daily_calc) */
export function chainKey(v: { type: EntryVals["type"]; course: EntryVals["course"] }): string {
  const k = kindSub(v.type).kind;
  return k === "in" || k === "out" ? `${k}:${v.course ?? ""}` : "";
}
/** 학생수를 바꾸는 쓰기(openFor 다음에): 그 날보다 뒤에 마감한 달이 있으면 거절.
 *  학생수는 앞 날부터 이어 세므로 앞 날짜를 고치면 뒤에 마감한 달 숫자가 바뀐다(총괄 결정 12-15). 비용·진단·가등록·기록 칸처럼 학생수를 바꾸지 않는 쓰기는 부르지 않는다(12-15 확인 검수) */
export async function chainOpen(tx: Tx, ws: string, day: string): Promise<void> {
  const later = await laterClosed(tx, ws, day);
  if (later.length) fail(laterMsg(later), 409, "later_closed");
}
/** 학생수에 드는 줄을 날짜만 옮김(openFor 다음에): 마감한 달의 숫자가 하나라도 바뀌면 거절.
 *  - 앞 날 ~ 뒤 날 앞날([lo, hi)) 사이에 기준값이 있으면: 학생수는 가장 가까운 기준값부터 다시 세므로(daily_calc countsAt) 줄이 기준값을 건너
 *    앞 날 이후 모든 날이 바뀐다 → 앞 날보다 뒤에 마감한 달이 있으면 거절(chainOpen). 기준값이 뒤 날에 있으면 옮긴 줄이 그 기준값에 묻혀 뒤 날 이후는 그대로.
 *  - 사이에 기준값이 없으면: [lo, hi) 의 학생수만 바뀐다 → 두 날의 달 사이(두 달은 빼고 — openFor 가 봄)에 마감한 달이 있으면 거절.
 *  (#147 두 번째 확인 검수 중간 1 — 2/10 → 2/25, 2/20 기준값 고침이면 마감한 3월이 바뀌었다) */
export async function chainMoveOpen(tx: Tx, ws: string, a: string, b: string): Promise<void> {
  const [lo, hi] = a < b ? [a, b] : [b, a];
  if ((await tx`select 1 from daily.baselines where workspace_id = ${ws} and day >= ${lo}::date and day < ${hi}::date limit 1`).length) {
    await chainOpen(tx, ws, lo);
    return;
  }
  const rows = await tx`select month::text as month from daily.month_close where workspace_id = ${ws}
                        and month > ${lo.slice(0, 8) + "01"}::date and month < ${hi.slice(0, 8) + "01"}::date order by month`;
  if (rows.length) fail(laterMsg(rows.map((r) => r.month as string)), 409, "later_closed");
}

// ── 다시 보내기 막기(항목 128, 0028) ─────────────────────────────────────
// 화면은 새 줄마다 무작위 열쇠(client_key)를 하나 정해 보낸다. 응답을 못 받아 같은 줄을 다시 보내도(칸 저장 줄의 5초 다시 보내기 등)
// 같은 열쇠면 새 줄을 넣지 않고 처음 넣은 줄을 돌려준다. DB 도 작업공간 안 같은 열쇠 한 줄만 받는다(entries_client_key_uq · expenses_client_key_uq).
// 열쇠 검사(clientKeyIn)·잠금(keyLock)은 모든 영역이 같은 것(lib/resend.ts).
/** 같은 열쇠(붙여넣기는 열쇠.0 · 열쇠.1 …)로 이미 넣은 줄 번호(번호 차례). 같은 열쇠 두 요청이 같은 순간에 와도 차례로 보게 열쇠마다 잠근다.
 *  잠금 차례: 열쇠 잠금 → 달 잠금(openFor). 열쇠 잠금은 열쇠를 보낸 요청만 잡으므로 차례가 엇갈리지 않는다 */
export async function keyedRows(tx: Tx, table: "entries" | "expenses", ws: string, ck: string, keys: string[]): Promise<number[]> {
  await keyLock(tx, "daily-ck", ws, ck); // 잠금 이름 daily-ck|작업공간|열쇠(lib/resend.ts)
  const rows = table === "entries"
    ? await tx`select id::int as id from daily.entries where workspace_id = ${ws} and client_key = any(${keys}::text[]) order by id`
    : await tx`select id::int as id from daily.expenses where workspace_id = ${ws} and client_key = any(${keys}::text[]) order by id`;
  return rows.map((r) => r.id as number);
}

// ── 바뀐 내역 ────────────────────────────────────────────────────────────
export type Target = "entry" | "expense" | "baseline" | "close" | "settings";
export type LogKind = "add" | "edit" | "delete" | "restore" | "undo" | "close" | "open";
export async function changeLog(tx: Tx, ws: string, email: string, target: Target, refId: number | null, day: string | null, field: string, kind: LogKind, before: unknown, after: unknown): Promise<void> {
  await tx`insert into daily.change_log (workspace_id, target, ref_id, day, field, kind, before, after, email)
           values (${ws}, ${target}, ${refId}, ${day}, ${field}, ${kind}, ${before == null ? null : tx.json(before as never)}, ${after == null ? null : tx.json(after as never)}, ${email})`;
}

// ── 설정 ────────────────────────────────────────────────────────────────
export interface Settings { diag_fee: number; expense_methods: string[]; type_help: string; ver: number }
export async function settingsOf(tx: Tx, ws: string, lock = false): Promise<Settings> {
  const [s] = lock
    ? await tx`select diag_fee, expense_methods, type_help, ver from daily.settings where workspace_id = ${ws} for update`
    : await tx`select diag_fee, expense_methods, type_help, ver from daily.settings where workspace_id = ${ws}`;
  return s ? { diag_fee: s.diag_fee, expense_methods: s.expense_methods, type_help: s.type_help, ver: s.ver } : { ...DEF_SETTINGS, expense_methods: [...DEF_SETTINGS.expense_methods] };
}

// ── 입력 검사 ────────────────────────────────────────────────────────────
/** 글자 칸: 한도를 넘으면 자르지 않고 거절. 앞뒤 공백·탭·줄바꿈은 다듬는다.
 *  oneLine(학생 이름·학교·학급·비용 구분처럼 한 줄인 칸): 가운데의 탭·줄바꿈(앞뒤 빈칸 포함)을 빈칸 하나로 바꾼다
 *  — 같은 이름 찾기·내보내기에서 다른 사람처럼 보이지 않게(PR #133 검수 낮음 3). 여러 줄 칸(기록 등)은 그대로.
 *  공용 str(lib/util.ts)은 다른 영역도 쓰므로 여기서만 처리한다. */
export function textIn(v: unknown, max: number, what: string, oneLine = false): string {
  let s = str(v, Infinity).normalize("NFC");
  if (oneLine) s = s.replace(/[ \t\r\n]*[\t\r\n][ \t\r\n]*/g, " ");
  const n = chars(s);
  if (n > max) fail(`${josa(what, "은")} ${max}자까지입니다(지금 ${n}자).`);
  return s;
}
/** 금액: 원 단위 정수(쉼표·'원' 허용). 비었으면 null */
export function amountIn(v: unknown, max: number, what = "금액"): number | null {
  if (v == null || v === "") return null;
  const s = typeof v === "number" ? String(v) : typeof v === "string" ? v.replace(/[,\s원]/g, "") : "x";
  if (!/^\d+$/.test(s)) fail(`${josa(what, "은")} 숫자(원 단위)로 넣으세요.`);
  const n = Number(s);
  if (!Number.isSafeInteger(n) || n > max) fail(`${josa(what, "은")} 0원부터 ${max.toLocaleString()}원까지입니다.`);
  return n;
}
export function gradeIn(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : typeof v === "string" && /^\s*\d+\s*$/.test(v) ? Number(v) : NaN;
  if (!Number.isInteger(n) || n < 1 || n > 6) fail("학년은 1~6 가운데 하나입니다.");
  return n;
}

/** 줄 하나의 칸(화면 이름 그대로) */
export interface EntryVals {
  day: string; type: Type | "in" | "out"; course: Course | null; student_name: string; student_id: string | null;
  school_name: string; grade: number | null; class_name: string; amount: number | null; memo: string;
}
export const ENTRY_FIELDS = ["day", "type", "course", "student_name", "student_id", "school_name", "grade", "class_name", "amount", "memo"] as const;
export type EntryField = typeof ENTRY_FIELDS[number];

/** 보낸 칸 하나를 읽는다(모양·범위만). 줄 전체가 맞는지는 entryCheck */
export function fieldIn(f: EntryField, v: unknown): EntryVals[EntryField] {
  switch (f) {
    case "day": return dayIn(v);
    case "type": {
      const t = typeof v === "string" ? v.trim() : "";
      if (!TYPES.includes(t as Type)) fail("구분을 고르세요(신규·재등록·퇴원·휴원·진단·가등록).");
      return t as Type;
    }
    case "course": {
      if (v == null || v === "") return null;
      if (!COURSES.includes(v as Course)) fail("유형은 정규·특강·별도 가운데 하나입니다.");
      return v as Course;
    }
    case "student_name": {
      const s = textIn(v, 40, "학생 이름", true);
      if (!s) fail("학생 이름을 넣으세요.");
      return s;
    }
    case "student_id": {
      if (v == null || v === "") return null;
      const s = typeof v === "string" ? v.trim().toLowerCase() : "";
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s)) fail("명부의 학생 번호가 올바르지 않습니다.");
      return s;
    }
    case "school_name": return textIn(v, 40, "학교 이름", true);
    case "grade": return gradeIn(v);
    case "class_name": return textIn(v, 60, "학급 이름", true);
    case "amount": return amountIn(v, MAX_AMOUNT);
    case "memo": return textIn(v, 300, "기록");
  }
}

/** 화면이 보던 값(from = 줄의 모든 칸)과 지금 값을 칸마다 견준다. from 이 없거나 칸이 빠졌으면 null(옛 화면 — 줄의 판(ver)으로 견줌).
 *  mine = 보낸 칸 가운데 지금 값과 다른 칸 · theirs = 화면이 본 뒤 다른 분이 바꾼 칸 */
export function cellDiff<V extends object>(fields: readonly (keyof V & string)[], cur: V, from: unknown, patch: Partial<Record<keyof V, unknown>>): { mine: Set<string>; theirs: Set<string> } | null {
  if (!from || typeof from !== "object" || Array.isArray(from) || fields.some((f) => !(f in from))) return null;
  const seen = from as Record<string, unknown>;
  return { mine: new Set(fields.filter((f) => f in patch && patch[f] !== cur[f])), theirs: new Set(fields.filter((f) => seen[f] !== cur[f])) };
}
/** 진단 · 가등록 · 그 밖: 이 셋 사이를 옮기면 유형 · 금액 · 명부 잇기 규칙이 달라진다(entryProblem) */
const typeClass = (t: unknown) => (t === "diag" || t === "pre" ? t : "etc");
/** 다른 칸이어도 함께 정해지는 칸이 엇갈렸는가: 진단·가등록으로(에서) 바꾼 구분 ↔ 유형·금액·명부 잇기, 명부 잇기 ↔ 이름·학교·학년·학급(다른 학생의 값이 섞이지 않게).
 *  이름을 다른 분이 바꿨으면 어느 칸이든 묻는다: 명부에 잇지 않은 줄은 이름이 곧 그 학생이라, 앞 이름을 보고 쓴 기록·금액이 다른 학생 줄에 들어간다(오타만 고친 것과는 가리지 못함 — 목록 106번) */
export function entryLinked(d: { mine: Set<string>; theirs: Set<string> }, cur: EntryVals, seenType: unknown, next: unknown): boolean {
  const any = (s: Set<string>, ks: string[]) => ks.some((k) => s.has(k));
  const rule = ["course", "amount", "student_id"], who = ["student_name", "school_name", "grade", "class_name"];
  return (d.theirs.has("type") && typeClass(seenType) !== typeClass(cur.type) && any(d.mine, rule))
    || (d.mine.has("type") && typeClass(next) !== typeClass(cur.type) && any(d.theirs, rule))
    || (d.theirs.has("student_name") && d.mine.size > 0)
    || (d.theirs.has("student_id") && any(d.mine, who)) || (d.mine.has("student_id") && any(d.theirs, who));
}

/** 줄 전체 규칙(DB 제약과 같은 규칙을 쉬운 말로 먼저). 잘못이면 [칸, 까닭] */
export function entryProblem(v: EntryVals): [EntryField, string] | null {
  if (v.type === "diag") {
    if (v.course != null) return ["course", "진단은 유형을 고르지 않습니다."];
    if (v.student_id) return ["student_id", "진단 줄은 학생 명부와 잇지 않습니다(아직 등록 전인 학생)."];
    return null;
  }
  if (v.course == null) return ["course", `${josa(TYPE_KO[v.type], "은")} 유형(정규·특강·별도)을 골라야 합니다.`];
  if (v.type === "pre") {
    if (v.amount != null) return ["amount", "가등록에는 금액을 넣지 않습니다."];
    if (v.student_id) return ["student_id", "가등록 줄은 학생 명부와 잇지 않습니다(등록으로 바꾼 뒤 이으세요)."];
  }
  return null;
}

/** 칸 이름 → DB 값(kind·sub) */
export function kindSub(t: EntryVals["type"]): { kind: Kind; sub: string | null } {
  if (t === "in" || t === "out") return { kind: t, sub: null };
  return { kind: KIND_OF[t], sub: t === "diag" || t === "pre" ? null : t };
}
/** DB 값 → 칸 이름(옛 줄의 묶인 구분은 in·out 그대로) */
export function typeOf(kind: string, sub: string | null): EntryVals["type"] {
  if (kind === "diag" || kind === "pre") return kind;
  return (sub ?? kind) as EntryVals["type"];
}

/** 명부 학생이 이 작업공간 학생인지(재학 중) */
export async function studentOk(tx: Tx, ws: string, id: string | null): Promise<void> {
  if (!id) return;
  if (!(await tx`select 1 from people.students where id = ${id} and workspace_id = ${ws} and status = 'active' for share`).length) // 잠금: 보관과 차례(lib/student_live.ts)
    fail("이 작업공간 학생 명부에 없는 학생입니다. 명부에서 다시 고르세요.");
}

// ── 줄 읽기 ──────────────────────────────────────────────────────────────
export const ENTRY_COLS = (tx: Tx) => tx`e.id::int as id, e.day::text as day, e.kind, e.sub, e.course, e.student_name, e.student_id::text as student_id,
  e.school_name, e.grade, e.class_name, e.amount, e.memo, e.pre_id::int as pre_id, e.pre_closed, e.sort, e.ver, e.deleted_at is not null as deleted,
  e.legacy_key is not null as legacy, e.updated_at, coalesce(u.name, '') as updated_by_name,
  (select l.id::int from daily.entries l where l.pre_id = e.id and l.deleted_at is null limit 1) as linked_id,
  (select l.day::text from daily.entries l where l.pre_id = e.id and l.deleted_at is null limit 1) as linked_day,
  (select p.day::text from daily.entries p where p.id = e.pre_id) as pre_day`;
// deno-lint-ignore no-explicit-any
export type Row = Record<string, any>;
export function entryOut(r: Row) {
  return {
    id: r.id, day: r.day, type: typeOf(r.kind, r.sub), type_ko: TYPE_KO[typeOf(r.kind, r.sub)], kind: r.kind, course: r.course,
    course_ko: r.course ? COURSE_KO[r.course as Course] : "", student_name: r.student_name, student_id: r.student_id, school_name: r.school_name,
    grade: r.grade, class_name: r.class_name, amount: r.amount, memo: r.memo, pre_id: r.pre_id, pre_day: r.pre_day ?? null,
    pre_closed: r.pre_closed, linked_id: r.linked_id ?? null, linked_day: r.linked_day ?? null, sort: r.sort, ver: r.ver, deleted: r.deleted,
    legacy: r.legacy, updated_at: r.updated_at, updated_by_name: r.updated_by_name,
  };
}
export async function entryOne(tx: Tx, ws: string, id: number) {
  const [r] = await tx`select ${ENTRY_COLS(tx)} from daily.entries e left join core.users u on u.email = e.updated_by where e.id = ${id} and e.workspace_id = ${ws}`;
  return r ? entryOut(r) : null;
}
/** 고칠 줄을 잠그고 읽는다(작업공간 확인). 없으면 404 */
export async function entryLock(tx: Tx, ws: string, id: number): Promise<Row> {
  const [r] = await tx`select id::int as id, day::text as day, kind, sub, course, student_name, student_id::text as student_id, school_name, grade,
                              class_name, amount, memo, pre_id::int as pre_id, pre_closed, ver, deleted_at is not null as deleted, legacy_key is not null as legacy
                       from daily.entries where id = ${id} and workspace_id = ${ws} for update`;
  if (!r) fail("없는 줄입니다. 다시 불러온 뒤 해 주세요.", 404, "not_found");
  return r;
}
export const EXP_COLS = (tx: Tx) => tx`x.id::int as id, x.day::text as day, x.method, x.amount, x.note, x.sort, x.ver, x.deleted_at is not null as deleted,
  x.updated_at, coalesce(u.name, '') as updated_by_name`;
export async function expenseOne(tx: Tx, ws: string, id: number) {
  const [r] = await tx`select ${EXP_COLS(tx)} from daily.expenses x left join core.users u on u.email = x.updated_by where x.id = ${id} and x.workspace_id = ${ws}`;
  return r ?? null;
}

// ── 계산기 ───────────────────────────────────────────────────────────────
/** from ~ to 보고에 필요한 것만 읽어 계산기를 만든다: from 전날 이전 가장 가까운 기준값 하나 + 기간 안 기준값,
 *  줄은 그 기준값 다음 날(없으면 from)부터 to 까지(그 해 전체를 읽지 않음), 비용은 기간 안만. */
export async function calcFor(tx: Tx, ws: string, from: string, to: string): Promise<{ calc: DailyCalc; first: string | null }> {
  const [b0] = await tx`select day::text as day from daily.baselines where workspace_id = ${ws} and day < ${from}::date order by day desc limit 1`;
  const bases = await tx`select day::text as day, regular, special, separate from daily.baselines
                         where workspace_id = ${ws} and day >= ${b0?.day ?? from}::date and day <= ${to}::date`;
  const start = b0?.day ?? from;
  const rows = await tx`select day::text as day, kind, course, amount from daily.entries
                        where workspace_id = ${ws} and deleted_at is null and day >= ${start}::date and day <= ${to}::date`;
  const exps = await tx`select day::text as day, amount from daily.expenses
                        where workspace_id = ${ws} and deleted_at is null and day >= ${from}::date and day <= ${to}::date`;
  const [f] = await tx`select min(day)::text as day from daily.baselines where workspace_id = ${ws}`;
  const calc = new DailyCalc(bases as unknown as Baseline[], rows as unknown as Entry[], exps as unknown as Expense[]);
  return { calc, first: f?.day ?? null };
}
