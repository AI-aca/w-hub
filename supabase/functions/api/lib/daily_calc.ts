// 일일보고서 계산 — 일별·주별·월별 보고와 엑셀 내보내기가 모두 이 한 파일만 쓴다(같은 계산을 두 곳에 만들지 않음).
// 원본: 운영실 구글 시트(달마다 한 파일, 하루 한 탭). 대조표 docs/인수인계/65_일일보고서_원본대조표.md.
//   시트 하루 탭: 전일 학생수(손으로 옮겨 적음) + 당일 변화(입력 줄을 '구분 × 유형'으로 COUNTIFS) = 당일 학생수.
//   시트 월 총계: 전월 말일(손으로) + 그 달 줄을 다시 셈 = 당월. 주간 변화 탭: 요일별 숫자를 손으로 옮김.
// 여기서는 손으로 옮기는 숫자를 없앤다: 학생수 = 그 날 이전(같은 날 포함) 가장 최근 기준값 + 그 다음 날부터의 (신규·재등록 − 퇴원·휴원).
//   기준값(baseline) = 그 날 '끝'의 학생수. 가장 이른 것이 시작 기준값, 뒤의 것은 학생수 보정(그 날부터 새 기준).
//   진단·가등록은 학생수에 넣지 않는다(시트와 같음). 지운 줄(deleted)은 어디에도 넣지 않는다.
// 시트 방식과 차이 0 은 tests/server/daily_calc_test.ts 가 무작위 가상 자료로 확인한다.
// 이 파일은 아무것도 가져오지 않는다(Deno·브라우저 어디서나 그대로). 날짜는 'YYYY-MM-DD' 글자, 금액은 원 단위 정수.

export type Kind = "in" | "out" | "diag" | "pre";
export type Course = "regular" | "special" | "separate";
export const COURSES: readonly Course[] = ["regular", "special", "separate"];
/** 화면 이름(보고 표의 줄 이름) */
export const COURSE_NAME: Record<Course, string> = { regular: "정규", special: "특강", separate: "별도" };

/** 유형별 수 + 계 */
export interface Counts { regular: number; special: number; separate: number; total: number }
export interface Baseline { day: string; regular: number; special: number; separate: number }
export interface Entry { day: string; kind: Kind; course: Course | null; amount: number | null; deleted?: boolean }
export interface Expense { day: string; amount: number; deleted?: boolean }

/** 하루 또는 기간 하나의 보고(시트 하루 탭 위쪽 · 월 총계 위쪽과 같은 내용) */
export interface Report {
  from: string;
  to: string;
  /** 첫날의 전일 학생수(= from 전날 끝). 그보다 앞선 기준값이 없으면 null */
  prev: Counts | null;
  /** 신규 및 재등록 */
  inc: Counts;
  /** 퇴원 및 휴원 */
  dec: Counts;
  /** 변화 계 = inc − dec */
  change: Counts;
  /** 끝날 학생수(= to 끝). 그 날까지 기준값이 없으면 null */
  cur: Counts | null;
  /** 기간 안 학생수 보정으로 생긴 차이 = cur − prev − change (보정이 없으면 모두 0, prev·cur 가 둘 다 있을 때만) */
  adjust: Counts | null;
  /** 기간 안에 보정(또는 시작 기준값)이 있는 날 */
  baselineDays: string[];
  diag: number;
  diagFee: number;
  pre: number;
  expense: number;
  /** 월별 수강료 가감액: 신규 및 재등록 줄 수강료 합(feeIn) · 퇴원 및 휴원 줄 수강료 합(feeOut) · 계(feeNet) */
  feeIn: Counts;
  feeOut: Counts;
  feeNet: Counts;
  /** 기간 안에 넣은 줄(지운 것 빼고) 또는 비용이 있는가 */
  hasRecords: boolean;
}

// ── 날짜 ────────────────────────────────────────────────────────────────
const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
function toUtc(day: string): Date {
  const m = DAY_RE.exec(day);
  if (!m) throw new Error(`날짜 형식이 아닙니다: ${day}`);
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) throw new Error(`없는 날짜입니다: ${day}`);
  return d;
}
const fromUtc = (d: Date): string => d.toISOString().slice(0, 10);
/** 날짜 검사: 틀리면 무엇의 날짜인지 붙여 던짐(형식 틀림 / 없는 날짜) */
function need(day: unknown, what: string): void {
  try { toUtc(String(day)); } catch (x) { throw new Error(`${what} ${(x as Error).message}`); }
}
/** 날짜 글자가 맞는지(없는 날짜도 거름) */
export function isDay(v: unknown): v is string {
  if (typeof v !== "string") return false;
  try { toUtc(v); return true; } catch { return false; }
}
export function addDays(day: string, n: number): string {
  const d = toUtc(day);
  d.setUTCDate(d.getUTCDate() + n);
  return fromUtc(d);
}
/** 요일 0=일 … 6=토 */
export const weekday = (day: string): number => toUtc(day).getUTCDay();
/** 그 날이 든 주: 월요일 ~ 일요일(원본 주간 변화가 월~토, 일요일 기록이 있으면 그 주에 넣음) */
export function weekOf(day: string): { from: string; to: string } {
  const from = addDays(day, -((weekday(day) + 6) % 7));
  return { from, to: addDays(from, 6) };
}
/** 그 날이 든 달: 1일 ~ 말일 */
export function monthOf(day: string): { from: string; to: string } {
  const d = toUtc(day);
  const from = fromUtc(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)));
  return { from, to: fromUtc(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0))) };
}
/** from ~ to 모든 날(포함). to 가 앞이면 빈 목록 */
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

// ── 수 묶음 ──────────────────────────────────────────────────────────────
export const zero = (): Counts => ({ regular: 0, special: 0, separate: 0, total: 0 });
const add = (a: Counts, b: Counts): Counts => withTotal({ regular: a.regular + b.regular, special: a.special + b.special, separate: a.separate + b.separate });
const sub = (a: Counts, b: Counts): Counts => withTotal({ regular: a.regular - b.regular, special: a.special - b.special, separate: a.separate - b.separate });
function withTotal(c: { regular: number; special: number; separate: number }): Counts {
  return { regular: c.regular, special: c.special, separate: c.separate, total: c.regular + c.special + c.separate };
}
const fromBaseline = (b: Baseline): Counts => withTotal(b);
/** 결과로 내줄 때는 늘 새 객체(받은 쪽이 고쳐도 계산기 속 숫자·다른 날 결과가 바뀌지 않게 — PR #131 검수 #3) */
const cp = (c: Counts): Counts => ({ regular: c.regular, special: c.special, separate: c.separate, total: c.total });
const cpn = (c: Counts | null): Counts | null => (c ? cp(c) : null);
/** 금액: 0 이상 안전한 정수(DB 제약과 같은 규칙 — 글자·소수·음수·NaN 이 섞여 합이 틀어지지 않게, 검수 #5) */
function money(v: unknown, what: string): void {
  if (!Number.isSafeInteger(v) || (v as number) < 0) throw new Error(`${what} 금액이 잘못됨: ${String(v)}`);
}

/** 하루 모음(학생수 변화·진단·가등록·비용·수강료) */
interface DayAgg { inc: Counts; dec: Counts; diag: number; diagFee: number; pre: number; expense: number; feeIn: Counts; feeOut: Counts; rows: number }
const emptyAgg = (): DayAgg => ({ inc: zero(), dec: zero(), diag: 0, diagFee: 0, pre: 0, expense: 0, feeIn: zero(), feeOut: zero(), rows: 0 });
function bump(c: Counts, course: Course, n: number): void { c[course] += n; c.total += n; }

/**
 * 계산기: 기준값·줄·비용을 한 번 정리해 두고 날짜·기간마다 묻는다(1년 2,000줄 규모에서 기간마다 다시 훑지 않게).
 * 줄의 날짜·구분·유형이 맞지 않으면(예: 진단에 유형, 신규에 유형 없음) 던진다 — DB 제약과 같은 규칙.
 */
export class DailyCalc {
  private readonly bases: Baseline[];
  private readonly byDay = new Map<string, DayAgg>();
  /** 기준값마다 그 다음 날부터의 누적을 빠르게 구하려고, 날짜 순으로 정렬한 변화 있는 날 목록 */
  private readonly changeDays: string[];

  constructor(baselines: readonly Baseline[], entries: readonly Entry[], expenses: readonly Expense[] = []) {
    const seen = new Set<string>();
    for (const b of baselines) {
      need(b.day, "기준값");
      if (seen.has(b.day)) throw new Error(`같은 날 기준값이 둘: ${b.day}`);
      seen.add(b.day);
      for (const c of COURSES) if (!Number.isInteger(b[c]) || b[c] < 0) throw new Error(`기준값 숫자가 잘못됨: ${b.day} ${c}`);
    }
    this.bases = [...baselines].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
    for (const e of entries) {
      if (e.deleted) continue;
      need(e.day, "줄");
      const a = this.agg(e.day);
      a.rows++;
      if (e.amount != null) money(e.amount, `줄 ${e.day}`);
      const amt = e.amount ?? 0;
      if (e.kind === "diag") {
        if (e.course != null) throw new Error("진단 줄에는 유형이 없어야 합니다");
        a.diag++; a.diagFee += amt; continue;
      }
      if (e.course == null || !COURSES.includes(e.course)) throw new Error(`유형이 없는 줄: ${e.kind}`);
      if (e.kind === "pre") a.pre++;
      else if (e.kind === "in") { bump(a.inc, e.course, 1); bump(a.feeIn, e.course, amt); }
      else if (e.kind === "out") { bump(a.dec, e.course, 1); bump(a.feeOut, e.course, amt); }
      else throw new Error(`모르는 구분: ${String(e.kind)}`);
    }
    for (const x of expenses) {
      if (x.deleted) continue;
      need(x.day, "비용");
      money(x.amount, `비용 ${x.day}`);
      this.agg(x.day).expense += x.amount;
    }
    this.changeDays = [...this.byDay.entries()].filter(([, a]) => a.inc.total || a.dec.total).map(([d]) => d).sort();
  }

  private agg(day: string): DayAgg {
    let a = this.byDay.get(day);
    if (!a) { a = emptyAgg(); this.byDay.set(day, a); }
    return a;
  }

  /** 그 날 이전(같은 날 포함) 가장 최근 기준값 */
  private baseAt(day: string): Baseline | null {
    let lo = 0, hi = this.bases.length - 1, got: Baseline | null = null;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (this.bases[mid].day <= day) { got = this.bases[mid]; lo = mid + 1; } else hi = mid - 1;
    }
    return got;
  }

  /** (after, upto] 사이 날들의 학생수 변화 합 */
  private netBetween(after: string, upto: string): Counts {
    let c = zero();
    for (const d of this.changeDays) {
      if (d <= after) continue;
      if (d > upto) break;
      const a = this.byDay.get(d)!;
      c = add(c, sub(a.inc, a.dec));
    }
    return c;
  }

  /** 그 날 끝 학생수. 그 날까지 기준값이 없으면 null */
  countsAt(day: string): Counts | null {
    if (!isDay(day)) throw new Error(`날짜 형식이 아닙니다: ${day}`);
    const b = this.baseAt(day);
    return b ? add(fromBaseline(b), this.netBetween(b.day, day)) : null;
  }

  /** 기간 보고(from ~ to, 둘 다 포함). 하루 보고는 from = to */
  report(from: string, to: string): Report {
    if (!isDay(from) || !isDay(to)) throw new Error(`날짜 형식이 아닙니다: ${from} ~ ${to}`);
    if (from > to) throw new Error(`기간이 거꾸로입니다: ${from} ~ ${to}`);
    const r: Report = {
      from, to, prev: this.countsAt(addDays(from, -1)), inc: zero(), dec: zero(), change: zero(), cur: this.countsAt(to), adjust: null,
      baselineDays: this.bases.filter((b) => b.day >= from && b.day <= to).map((b) => b.day),
      diag: 0, diagFee: 0, pre: 0, expense: 0, feeIn: zero(), feeOut: zero(), feeNet: zero(), hasRecords: false,
    };
    for (const [d, a] of this.byDay) {
      if (d < from || d > to) continue;
      r.inc = add(r.inc, a.inc); r.dec = add(r.dec, a.dec);
      r.diag += a.diag; r.diagFee += a.diagFee; r.pre += a.pre; r.expense += a.expense;
      r.feeIn = add(r.feeIn, a.feeIn); r.feeOut = add(r.feeOut, a.feeOut);
      if (a.rows || a.expense) r.hasRecords = true;
    }
    r.change = sub(r.inc, r.dec);
    r.feeNet = sub(r.feeIn, r.feeOut);
    if (r.prev && r.cur) r.adjust = sub(sub(r.cur, r.prev), r.change);
    return r;
  }

  /** 하루 보고 */
  day(day: string): Report { return this.report(day, day); }

  /** 기간 안 날마다의 하루 보고(주별 요일 표·월별 날짜별 표). 기록 없는 날도 넣는다(화면이 고름) */
  daily(from: string, to: string): Report[] {
    if (!isDay(from) || !isDay(to)) throw new Error(`날짜 형식이 아닙니다: ${from} ~ ${to}`);
    if (from > to) throw new Error(`기간이 거꾸로입니다: ${from} ~ ${to}`);
    // 날마다 countsAt 을 다시 훑지 않고 앞 날 끝에서 이어 센다(기준값 날에는 기준값으로 바꿔 끼움)
    const out: Report[] = [];
    let prev = this.countsAt(addDays(from, -1));
    const baseDay = new Map(this.bases.map((b) => [b.day, b]));
    for (const d of daysBetween(from, to)) {
      const a = this.byDay.get(d) ?? emptyAgg();
      const change = sub(a.inc, a.dec);
      const b = baseDay.get(d);
      const cur = b ? fromBaseline(b) : prev ? add(prev, change) : null;
      out.push({
        from: d, to: d, prev: cpn(prev), inc: cp(a.inc), dec: cp(a.dec), change, cur: cpn(cur), adjust: prev && cur ? sub(sub(cur, prev), change) : null,
        baselineDays: b ? [d] : [], diag: a.diag, diagFee: a.diagFee, pre: a.pre, expense: a.expense,
        feeIn: cp(a.feeIn), feeOut: cp(a.feeOut), feeNet: sub(a.feeIn, a.feeOut), hasRecords: a.rows > 0 || a.expense > 0,
      });
      prev = cur;
    }
    return out;
  }

  /** 주별 보고(그 날이 든 월~일) */
  week(day: string): { report: Report; days: Report[] } {
    const w = weekOf(day);
    return { report: this.report(w.from, w.to), days: this.daily(w.from, w.to) };
  }

  /** 월별 보고(그 날이 든 달) */
  month(day: string): { report: Report; days: Report[] } {
    const m = monthOf(day);
    return { report: this.report(m.from, m.to), days: this.daily(m.from, m.to) };
  }
}
