// 일일보고 › 화면 상태: 하루 보기(dailyDay) 응답 · 그날 줄·비용 줄(화면이 고치는 사본) · 입력 도움 후보.
// 줄 하나 = 서버 값(srv) + 아직 서버가 받지 않은 내 고침(un). 화면은 둘을 겹쳐(cur) 그린다.
//   새 줄(+ 1줄)은 꼭 있어야 할 칸(학생 이름 · 유형)이 차기 전까지 이 화면에만 있다(서버가 받을 수 없는 줄을 보내지 않음).
//   다시 받기(load)는 서버 줄로 바꾸되 같은 줄(id)의 객체를 그대로 써서 내 고침(un)·화면 칸 자리를 잃지 않는다.
// 숫자(학생수·합계)는 화면에서 셈하지 않는다 — 서버가 준 report 를 그대로 보인다(lib/daily_calc.ts 하나만 셈).
import { api } from "../../shared/core/api";
import { shownIn } from "../../shared/core/same_name";
import { syncGuard } from "../../shared/ui/cell_queue";
import { errMsg } from "../../shared/ui/ui";
import type { App } from "../../shell/app";

export type Type = "new" | "re" | "quit" | "pause" | "diag" | "pre" | "in" | "out";
export type Course = "regular" | "special" | "separate";
export const TYPE_OPTS: [Type, string][] = [["new", "신규"], ["re", "재등록"], ["quit", "퇴원"], ["pause", "휴원"], ["diag", "진단"], ["pre", "가등록"]];
/** 옛 자료의 묶인 구분(신규/재등록 · 퇴원/휴원)은 고를 수는 없고 보이기만 */
export const TYPE_KO: Record<Type, string> = { new: "신규", re: "재등록", quit: "퇴원", pause: "휴원", diag: "진단", pre: "가등록", in: "신규·재등록", out: "퇴원·휴원" };
export const COURSE_OPTS: [Course, string][] = [["regular", "정규"], ["special", "특강"], ["separate", "별도"]];
export const COURSE_KO: Record<Course, string> = { regular: "정규", special: "특강", separate: "별도" };

export interface Counts { regular: number; special: number; separate: number; total: number }
export interface Report {
  prev: Counts | null; inc: Counts; dec: Counts; change: Counts; cur: Counts | null; adjust: Counts | null; baselineDays: string[];
  diag: number; diagFee: number; pre: number; expense: number;
}
export interface EntryVals {
  type: Type; course: Course | null; student_name: string; student_id: string | null; school_name: string;
  grade: number | null; class_name: string; amount: number | null; memo: string;
}
export interface EntryOut extends EntryVals {
  id: number; day: string; ver: number; deleted: boolean; pre_id: number | null; pre_day: string | null; pre_closed: boolean;
  linked_id: number | null; linked_day: string | null; legacy: boolean; updated_by_name: string;
}
export interface ExpVals { method: string; amount: number | null; note: string }
export interface ExpOut { id: number; day: string; method: string; amount: number; note: string; ver: number; deleted: boolean }
export interface DayResp {
  day: string; today: string; weekday_ko: string; report: Report; start: string | null; needs_start: boolean; before_start: boolean; closed: boolean;
  /** 이 날보다 뒤에 마감한 달(있으면 학생수를 바꾸는 쓰기만 막힘 — 서버 chainOpen) · 마감을 풀어 둔 달인지 */
  later_closed: string[]; reopened: boolean;
  /** 작업공간에서 마감을 풀어 둔 달 모두(YYYY-MM-01) — 머리 아래 한 줄 */
  reopened_months: string[];
  /** edit = 이 날 줄을 고칠 수 있음 · pre = 가등록 '오지 않음'(마감과 상관없음) */
  can: { edit: boolean; admin: boolean; future: boolean; pre: boolean };
  rows: EntryOut[]; expenses: ExpOut[]; deleted_rows: EntryOut[]; deleted_expenses: ExpOut[];
  /** closed = 오지 않음으로 둔 가등록(나중에 둔 것부터. 옛 서버에는 없음) */
  pending: { rows: EntryOut[]; more: boolean; closed?: EntryOut[] };
  settings: { diag_fee: number; expense_methods: string[]; type_help: string };
}

/** 그날 줄 하나(화면 사본). key = 화면에서의 이름(새 줄은 n1·n2…, 저장되면 id 가 생겨도 key 는 그대로) */
/** ck = 새 줄의 보낸 화면 열쇠(서버에 처음 넣을 때 같이 보냄 — 응답을 못 받아 다시 보내도 서버가 한 줄만 둠, 항목 128) */
/** old = 고치기 시작할 때 보던 값(내 고침 칸만). 서버에 '보던 값'(from)으로 보내 그 칸을 다른 분이 바꿨는지 견준다 — 다시 받은 값(srv)으로 바뀌지 않는다
 *  typing = 지금 쓰고 있는 칸에 쓰기 시작할 때 보이던 값(칸을 나가면 지움)
 *  look = 쓰기 시작할 때의 줄 전체 · saw = 아직 보내지 않은 고침을 시작할 때의 줄 전체(함께 정해지는 칸을 견주는 데)
 *  gone = 삭제하는 중("ask" 답을 기다림 · "yes" 지웠음 — 줄 서 있던 저장을 보내지 않는다) · clash = 다른 분과 겹친 값을 고르는 창이 떠 있음
 *  auto = 학생을 고를 때 화면이 채워 준 학교 · 학년 · 학급(다른 학생으로 바꿔 고르면 앞 학생 것을 남기지 않는다)
 *  whole = 다시 보낸 새 줄이 이미 들어가 있었음: 무엇을 보고 고쳤는지 몰라 처음 넣은 판(ver)으로 줄 전체를 견준다 */
export type Gone = "ask" | "yes";
export interface ERow { key: string; id: number | null; day: string; ver: number; srv: EntryVals; un: Partial<EntryVals>; old?: Partial<EntryVals>; typing?: Record<string, unknown>; whole?: boolean; look?: Record<string, unknown>; saw?: Record<string, unknown>; meta: EntryOut | null; ck?: string; gone?: Gone; clash?: boolean; auto?: Partial<EntryVals> }
export interface XRow { key: string; id: number | null; day: string; ver: number; srv: ExpVals; un: Partial<ExpVals>; old?: Partial<ExpVals>; typing?: Record<string, unknown>; look?: Record<string, unknown>; saw?: Record<string, unknown>; whole?: boolean; ck?: string; gone?: Gone; clash?: boolean }
export const curE = (r: ERow): EntryVals => ({ ...r.srv, ...r.un });
export const curX = (r: XRow): ExpVals => ({ ...r.srv, ...r.un });
export const EMPTY: EntryVals = { type: "new", course: null, student_name: "", student_id: null, school_name: "", grade: null, class_name: "", amount: null, memo: "" };

export const valsOf = (o: EntryOut): EntryVals => ({
  type: o.type, course: o.course, student_name: o.student_name, student_id: o.student_id, school_name: o.school_name,
  grade: o.grade, class_name: o.class_name, amount: o.amount, memo: o.memo,
});
/** 이 줄을 서버에 보낼 수 있는가(서버 규칙과 같게: 학생 이름, 진단 말고는 유형). 안 되면 무엇이 비었는지 */
export function entryMissing(v: EntryVals): "student_name" | "course" | null {
  if (!v.student_name.trim()) return "student_name";
  if (v.type !== "diag" && !v.course) return "course";
  return null;
}
/** 이 비용 줄을 서버에 보낼 수 있는가(서버 규칙과 같게: 구분 · 1원 이상). zero = 0원을 넣음 */
export function expMissing(v: ExpVals): "method" | "amount" | "zero" | null {
  return !v.method ? "method" : v.amount == null ? "amount" : v.amount < 1 ? "zero" : null;
}
// ---- 한도를 넘은 칸(틀85) ----
// 전에는 그대로 보내 서버가 줄 전체를 거절했고, 같이 보낸 다른 칸의 고침까지 옛 값으로 돌아갔다. 이제 넘은 칸은 보내지 않고 쓴 글을 칸에 남긴다(나머지 칸은 저장).
/** 글 칸의 한도: 서버와 같은 수(lib/daily_data.ts fieldIn · areas/daily/expenses.ts valIn) */
const LONG: Record<string, [string, number]> = { student_name: ["학생 이름은", 40], school_name: ["학교는", 40], class_name: ["학급은", 60], memo: ["기록은", 300], note: ["내용은", 200] };
const MAX_AMOUNT = 10_000_000, MAX_EXPENSE = 100_000_000;
/** 줄 전체가 기다리는 칸: 이름은 명부 잇기와, 금액은 구분과 함께 정해져 그 칸만 빼고 보낼 수 없다 */
const WHOLE = ["student_name", "amount"];
export interface Over { f: string; why: string }
/** 내 고침 가운데 한도를 넘은 칸과 까닭. exp = 비용 줄 */
export function overOf(un: object, exp = false): Over[] {
  const max = exp ? MAX_EXPENSE : MAX_AMOUNT;
  return Object.entries(un).flatMap(([f, v]): Over[] => {
    if (f === "amount") return typeof v === "number" && v > max ? [{ f, why: `금액은 ${max.toLocaleString()}원까지입니다` }] : [];
    const n = LONG[f] && typeof v === "string" ? [...v.normalize("NFC").trim()].length : 0;
    return n && n > LONG[f][1] ? [{ f, why: `${LONG[f][0]} ${LONG[f][1]}자까지입니다(지금 ${n}자)` }] : [];
  });
}
/** 지금 서버에 보낼 칸: 한도를 넘은 칸은 뺀다. 줄 전체가 기다려야 하면(꼭 있어야 할 칸이 빔 · 이름이나 금액이 한도를 넘음) 빈 것 */
export function sendable(r: ERow | XRow, exp: boolean): Record<string, unknown> {
  const over = overOf(r.un, exp).map((x) => x.f), miss = exp ? expMissing(curX(r as XRow)) : entryMissing(curE(r as ERow));
  if (miss || over.some((f) => WHOLE.includes(f))) return {};
  return Object.fromEntries(Object.entries(r.un).filter(([f]) => !over.includes(f)));
}
/** 한도를 넘은 칸만(보내지 않은 글). 다른 칸이 거절되거나 충돌 창에서 다른 분 값을 골라도 남긴다 */
export function overPart(r: ERow | XRow, exp: boolean): Record<string, unknown> {
  const over = overOf(r.un, exp).map((x) => x.f);
  return Object.fromEntries(Object.entries(r.un).filter(([f]) => over.includes(f)));
}
/** 한도를 넘은 칸의 안내(그 줄 아래) */
const overWhy = (at: string, o: Over[]): string => o.map((x) => WHOLE.includes(x.f) ? `${at} ${x.why}. 고치면 이 줄이 저장됩니다.` : `${at} ${x.why}. 이 칸만 저장하지 않고 쓴 글을 남겨 두었습니다. 줄이면 저장됩니다.`).join(" ");
/** 내 고침(un)이 있는데 꼭 있어야 할 칸이 비어 아직 서버에 보내지 못한 줄(진단 → 신규 뒤 유형을 안 고름 · 새 줄의 이름·유형).
 *  이런 줄은 '저장됨'으로 보이지 않고(머리 '저장 안 됨' + 그 줄 아래 까닭), 날짜를 옮겨도 버리지 않는다. 연결이 끊겨 보관 중인 줄(save.ts)과 다름 */
export const waitingE = (r: ERow): boolean => Object.keys(r.un).length > 0 && (entryMissing(curE(r)) != null || overOf(r.un).length > 0);
export const waitingX = (r: XRow): boolean => Object.keys(r.un).length > 0 && (expMissing(curX(r)) != null || overOf(r.un, true).length > 0);
/** 이미 저장된 줄을 고쳤는데 칸이 비어 못 보낸 것(머리 '저장 안 됨' 빨강). 새 줄을 넣는 중(번호 없음)은 오류가 아니라 넣는 차례라 빼고, 그 줄 아래 회색 안내만 */
export const stuckE = (r: ERow): boolean => r.id != null && waitingE(r);
export const stuckX = (r: XRow): boolean => r.id != null && waitingX(r);
/** 그 줄이 왜 아직 저장되지 않았는지(쉬운 말 한 줄). 새 줄은 무엇을 넣으면 저장되는지만 */
export function waitWhy(r: ERow, n: number): string {
  const m = entryMissing(curE(r)), o = overWhy(`${n}번째 줄의`, overOf(r.un));
  if (o) return m ? `${o} ${missWhy(r, n, m)}` : o;
  return missWhy(r, n, m);
}
function missWhy(r: ERow, n: number, m: ReturnType<typeof entryMissing>): string {
  if (r.id == null) return `${n}번째 줄은 ${m === "course" ? "유형(정규·특강·별도)을 고르면" : "학생 이름을 넣으면"} 저장됩니다.`;
  return `${n}번째 줄은 아직 저장되지 않았습니다. ${m === "course" ? "진단이 아닌 줄은 유형(정규·특강·별도)을 골라야 저장됩니다." : "학생 이름을 넣어야 저장됩니다."}`;
}
/** 비용 줄이 왜 아직 저장되지 않았는지(쉬운 말 한 줄) */
export function waitWhyX(r: XRow, n: number): string {
  const m = expMissing(curX(r)), at = `비용 ${n}번째 줄은`, o = overWhy(`비용 ${n}번째 줄의`, overOf(r.un, true));
  if (o && !m) return o;
  if (m === "zero") return `${o ? `${o} ` : ""}${at} 0원이라 저장하지 않았습니다. 금액을 1원 이상 넣으세요(쓰지 않은 비용이면 이 줄을 삭제하세요).`;
  const need = m === "method" ? "구분을 고르" : "금액을 넣으";
  return (o ? `${o} ` : "") + (r.id == null ? `${at} ${need}면 저장됩니다.` : `${at} 아직 저장되지 않았습니다. ${m === "method" ? "구분을 골라야" : "금액을 넣어야"} 저장됩니다.`);
}
/** 날짜를 옮겨도 남겨 둘 줄: 아직 서버가 받지 않은 내 고침이 있는 줄(기다림 · 끊겨 보관 모두) */
const keepE = (r: ERow): boolean => Object.keys(r.un).length > 0;
const keepX = (r: XRow): boolean => Object.keys(r.un).length > 0;

/** 수강료가 들어가야 하는 구분인데 비어 있음(저장은 되지만 눈에 띄게) */
export const feeMissing = (v: EntryVals): boolean => ["new", "re", "quit", "pause", "in", "out"].includes(v.type) && v.amount == null;

export interface Help { students: { id: string; name: string; name_no: number; same_tag?: string; school_name: string; entry_year: number | null }[];
  past: { student_name: string; school_name: string; grade: number | null; class_name: string; last_day: string }[]; classes: { class_name: string }[]; amounts: number[] }

export const D = {
  ws: "", day: "", data: null as DayResp | null, err: "", loading: false,
  rows: [] as ERow[], exps: [] as XRow[],
  help: null as Help | null, helpQ: "",
  /** 방금 한 일을 되돌리는 한 줄(등록으로 바꾸기·오지 않음) */
  undo: null as null | { pre: number; msg: string; run: () => Promise<void> },
  showDeleted: false,
  /** 오지 않음으로 둔 학생 목록을 펼쳤는지 */
  showClosed: false,
};
let seq = 0;
/** 일일보고 설정 주소(관리만, 아니면 빈 글) — 안내 글에서 바로 가게. 화면을 그릴 때마다 view.ts 가 채운다 */
export const NAV = { setup: "" };
export const newKey = (p: string) => `${p}${++seq}`;
/** 새 줄의 보낸 화면 열쇠(무작위 — 다른 창·다른 분과 겹치지 않게). 모든 영역이 같은 것(shared/core/resend) */
export { clientKey } from "../../shared/core/resend";
export const guard = syncGuard();
/** 날마다 내가 보낸 저장: 보내는 중인 수(on)와 시작 · 끝마다 오르는 번호(n) — 옮겨 간 날의 표를 먼저 보여도 되는지 가린다(loadDay) */
const sends = new Map<string, { on: number; n: number }>();
const sentOf = (day: string): { on: number; n: number } => { const s = sends.get(day) ?? { on: 0, n: 0 }; sends.set(day, s); return s; };
/** 그날의 줄을 바꾸는 저장을 감싼다(guard.saving 안에서) */
export async function sendingFor<T>(day: string, fn: () => Promise<T>): Promise<T> {
  const s = sentOf(day);
  s.on++; s.n++;
  try { return await fn(); } finally { s.on--; s.n++; }
}
let loads = 0;

/** 오늘(한국 시각) — 주소에 날짜가 없을 때만. 서버가 준 today 가 있으면 그것을 쓴다 */
export const todayKst = (): string => kstDay(); // 한국 날짜 한 곳(shared/core/kst)
/** 지금의 오늘: 화면을 켜 둔 채 자정을 넘기면 서버가 준 today 는 어제다 — 이 PC 의 오늘이 더 뒤면 그것 */
export const nowDay = (): string => { const s = D.data?.today ?? "", k = todayKst(); return s > k ? s : k; };
import { addDays } from "./period";
import { kstDay } from "../../shared/core/kst";
export { addDays };
export const isDay = (s: string | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && addDays(s, 0) === s;

/** 서버 줄 목록을 화면 사본에 넣는다(같은 id 는 같은 객체, 새 줄·내 고침은 그대로) */
function mergeRows(day: string, rows: EntryOut[]): void {
  const old = new Map(D.rows.filter((r) => r.id != null && r.day === day).map((r) => [r.id, r]));
  const out: ERow[] = rows.map((o) => {
    const r = old.get(o.id) ?? { key: newKey("e"), id: o.id, day, ver: o.ver, srv: valsOf(o), un: {}, meta: o };
    r.ver = o.ver; r.srv = valsOf(o); r.meta = o; r.day = o.day;
    return r;
  });
  D.rows = [...out, ...D.rows.filter((r) => r.id == null && r.day === day), ...D.rows.filter((r) => r.day !== day)];
}
function mergeExps(day: string, rows: ExpOut[]): void {
  const old = new Map(D.exps.filter((r) => r.id != null && r.day === day).map((r) => [r.id, r]));
  const out: XRow[] = rows.map((o) => {
    const r = old.get(o.id) ?? { key: newKey("x"), id: o.id, day, ver: o.ver, srv: { method: o.method, amount: o.amount, note: o.note }, un: {} };
    r.ver = o.ver; r.srv = { method: o.method, amount: o.amount, note: o.note };
    return r;
  });
  D.exps = [...out, ...D.exps.filter((r) => r.id == null && r.day === day), ...D.exps.filter((r) => r.day !== day)];
}

/** 하루 보기 받기. 내 저장이 오가는 사이에 받은 응답은 옛 값일 수 있어 버리고 저장이 끝난 뒤 다시 받는다(syncGuard).
 *  다른 날로 막 옮겨 아직 보이는 표가 없고 받는 사이 그날에 보낸 내 저장이 없으면 먼저 보인다(앞날의 답이 늦으면 그동안 '불러오는 중'에 머물던 것) — 저장이 끝나면 전처럼 다시 받는다 */
export async function loadDay(app: App, day = D.day): Promise<void> {
  if (D.day !== day || D.ws !== app.ws) {
    // 다른 날로 옮겨도 아직 서버가 받지 않은 내 고침이 있는 줄은 남긴다(돌아오면 그대로 보이고 이어서 고침 · 끊겨 보관 중이면 연결되면 들어감)
    D.rows = D.ws !== app.ws ? [] : D.rows.filter((r) => keepE(r) || (r.id == null && r.day === day));
    D.exps = D.ws !== app.ws ? [] : D.exps.filter((r) => keepX(r) || (r.id == null && r.day === day));
    D.data = null; D.undo = null; D.showDeleted = D.showClosed = false;
  }
  D.day = day; D.ws = app.ws; D.err = ""; D.loading = true;
  const g = guard.begin(), my = ++loads, mine = sentOf(day), n0 = mine.n;
  try {
    const r = await api<DayResp>("dailyDay", { day });
    const f = g.fresh(true);
    if (D.day !== day) return;
    if (f !== "use" && (my !== loads || D.data || mine.on || mine.n !== n0)) { if (f === "later") void loadDay(app, day); return; }
    mergeRows(day, r.rows); mergeExps(day, r.expenses);
    D.data = r;
    if (r.can.edit && !D.help) void loadHelp("");
    if (f === "later") void loadDay(app, day);
  } catch (e) {
    if (D.day === day) D.err = errMsg(e);
  } finally {
    if (D.day === day) D.loading = false;
    app.redraw();
  }
}

/** 입력 도움(입력 권한만): 학생 이름 앞글자 → 명부·전에 적은 이름 후보, 학급 후보, 자주 쓴 수강료. 늦게 온 응답은 버림 */
let helpSeq = 0;
export async function loadHelp(q: string, redraw?: () => void): Promise<void> {
  const my = ++helpSeq;
  try {
    const r = await api<Help>("dailyHelp", { q: q.trim().slice(0, 20) });
    if (my !== helpSeq) return;
    D.help = r; D.helpQ = q;
    redraw?.();
  } catch { /* 후보가 없어도 입력은 된다 */ }
}
/** 후보를 고른 순간 부름: 고르기 전에 물어본 답이 뒤늦게 와 목록이 갈리면 고른 글이 어느 후보인지 못 찾아 그 글 전체가 이름으로 저장된다 — 그 답은 버림 */
export const holdHelp = (): void => { helpSeq++; };
/** 명부 후보를 고른 글자: '이름 · 명부 · 학교' — 고르는 목록에만 새 이름 글(센터 · 번호. 학교는 뒤에 보임). 저장되는 글은 rows.ts studentPatch 의 옛 꼴 그대로 */
export const rosterLabel = (s: Help["students"][number]): string => `${shownIn(s, { school: s.school_name })} · 명부 · ${s.school_name || "학교 없음"}`;
