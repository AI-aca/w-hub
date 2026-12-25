// 일일보고서 옛 자료(운영실 구글 시트를 받은 엑셀 12개) → 옮길 줄. 대조표 docs/인수인계/65_일일보고서_원본대조표.md 6-1~6-5.
// 순수 함수만 둔다(DB·파일 접근 없음). 엑셀 읽기는 web/src/shared/core/xlsx_read.ts 의 readXlsx 결과(ReadSheet[])를 받는다.
//   parseMonth(시트들) → 그 달의 입력 줄·비용 줄·탭 숫자(대조용)·알림 개수. 자리는 고정 좌표가 아니라 탭 이름·칸 이름으로 찾는다(6-2).
//   parseAll(달마다) → 12개 달을 합치고 시작 기준값(가장 이른 탭의 전일 학생수 → 그 전날 끝)을 만든다.
//   compareTabs(결과) → 탭에 적힌 숫자와 lib/daily_calc.ts 로 다시 센 숫자를 견준 차이 목록(날짜·무엇만, 이름·금액 없음).
//   총계 탭(월) → MonthTotal: 칸 이름(전월 말일 학생수·신규 및 재등록·퇴원 및 휴원·당월 학생수·당월 진단수·진단비·월별 수강료 가감액)으로 자리를 찾는다.
//     실제 파일 12개의 짜임을 2026-12-25 에 보고 맞췄다. 못 찾은 칸은 null 이고 대조 결과의 '대조 안 함'에 달·칸 이름으로 나온다.
// 멈추는 경우(throw)는 원본이 설계와 다를 때뿐이고, 메시지에는 탭 이름·줄 번호·개수만 넣는다(학생 이름·학교·금액을 넣지 않음).
import type { ReadSheet } from "../../web/src/shared/core/xlsx_read.ts";
import { type Course, DailyCalc, type Kind } from "../../supabase/functions/api/lib/daily_calc.ts";

export type Cell = string | number | boolean;
export interface C3 { regular: number; special: number; separate: number }
/** 시트 칸의 세 유형 + 계(계 칸을 못 찾으면 total 없음) */
export type C3T = C3 & { total?: number };
/** 총계 탭(달)에 적힌 숫자(대조용). 못 찾은 칸은 null */
export interface MonthTotal { month: string; prev: C3T | null; cur: C3T | null; inc: C3T | null; dec: C3T | null; diag: number | null; diagFee: number | null; feeIn: C3T | null; feeOut: C3T | null }
export interface LegacyEntry {
  legacy_key: string; day: string; kind: Kind; course: Course | null; student_name: string; school_name: string;
  grade: number | null; class_name: string; amount: number | null; memo: string; sort: number;
}
export interface LegacyExpense { legacy_key: string; day: string; method: string; amount: number; note: string; sort: number }
/** 탭에 적힌 숫자(대조용). 못 찾은 칸은 null */
export interface TabCheck { day: string; tab: string; prev: C3T | null; cur: C3T | null; diag: number | null; pre: number | null }
export interface MonthResult { month: string; entries: LegacyEntry[]; expenses: LegacyExpense[]; tabs: TabCheck[]; notes: Record<string, number>; total: MonthTotal | null }
export interface AllResult extends Omit<MonthResult, "month" | "total"> { months: string[]; totals: MonthTotal[]; baseline: (C3 & { day: string; legacy_key: string; memo: string }) | null }

const KIND: Record<string, Kind> = { "신규/재등록": "in", "퇴원/휴원": "out", "진단": "diag", "가등록(등록예약)": "pre" };
const COURSE: Record<string, Course> = { "정규": "regular", "특강": "special", "별도": "separate" };
const HEAD = ["월", "일", "구분", "유형", "학생명", "학교명", "학년", "학급명", "수강료IN", "수강료OUT", "기타 기록"] as const;
const WD = "일월화수목금토";
/** 옛 진단비(시트 수식 진단수 × 20000 — 시트 값 그대로 옮김, 총괄 결정 12-14) */
export const LEGACY_DIAG_FEE = 20000;
/** 옮긴 줄의 created_by·updated_by(사람 메일이 아님) */
export const LEGACY_BY = "옛 자료";

const s = (v: Cell | undefined): string => (v == null || v === false ? "" : String(v)).trim();
const norm = (v: Cell | undefined) => s(v).replace(/\s+/g, " ");
const bump = (o: Record<string, number>, k: string, n = 1) => { o[k] = (o[k] ?? 0) + n; };
function weekday(day: string): number { const [y, m, d] = day.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); }
function addDays(day: string, n: number): string { const [y, m, d] = day.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); }
function realDay(day: string): boolean { return /^\d{4}-\d{2}-\d{2}$/.test(day) && addDays(day, 0) === day; }

/** 금액 칸: 숫자 또는 '210,000' 같은 글자 → 원 단위 정수. 빈칸 → null. 그 밖은 멈춤 */
function money(v: Cell | undefined, where: string): number | null {
  if (typeof v === "number") { if (!Number.isInteger(v) || v < 0) throw new Error(`${where}: 금액이 0 이상 정수가 아닙니다.`); return v; }
  const t = s(v).replace(/[,\s원]/g, "");
  if (t === "") return null;
  if (!/^\d+$/.test(t)) throw new Error(`${where}: 금액 칸을 숫자로 읽지 못했습니다.`);
  return Number(t);
}
/** 학년: 1~6 그대로 · '중3' 처럼 학교급+숫자면 숫자 · 빈칸 null · 그 밖은 null 과 원래 글자(기록 칸에 남김) */
export function gradeOf(v: Cell | undefined): { grade: number | null; odd: string } {
  const t = s(v);
  if (t === "") return { grade: null, odd: "" };
  const m = t.match(/^(?:[초중고])?\s*([1-6])(?:학년)?$/);
  if (m) return { grade: Number(m[1]), odd: "" };
  return { grade: null, odd: t };
}

/** 탭 이름 'MMDD(요일)' → 'YYYY-MM-DD'(요일까지 맞아야). 날짜 탭이 아니면 null */
export function tabDay(name: string, year: number): string | null {
  const m = name.trim().match(/^(\d{2})(\d{2})\s*\(([일월화수목금토])\)$/);
  if (!m) return null;
  const day = `${year}-${m[1]}-${m[2]}`;
  if (!realDay(day)) throw new Error(`탭 '${name}': 없는 날짜입니다.`);
  if (WD[weekday(day)] !== m[3]) throw new Error(`탭 '${name}': 요일이 날짜와 맞지 않습니다.`);
  return day;
}
const SKIP_TAB = (name: string) => name === "양식" || /총계$/.test(name.trim()) || name.trim() === "주간 변화";

function findCell(rows: Cell[][], text: string, maxRow = rows.length): [number, number] | null {
  for (let r = 0; r < Math.min(maxRow, rows.length); r++) for (let c = 0; c < rows[r].length; c++) if (norm(rows[r][c]) === text) return [r, c];
  return null;
}
const isNum = (v: Cell | undefined): v is number => typeof v === "number";
/** 글자 칸 오른쪽의 숫자. 실제 시트는 글자가 두 칸을 합친 자리라 숫자가 한 칸 건너 있다(12-25 확인: 글자 L · 빈칸 M · 숫자 N) — 두 칸까지 보고 처음 나오는 값(글자면 못 읽음 null).
 *  둘 다 비었으면 0. 빈칸을 0 으로 보는 것은 시트가 그 칸을 0 으로 셈한 것과 같다(4절 ②: 4월 1일 진단수 빈칸 → 대조에서 0 ↔ 1 로 드러남) */
function numNear(rows: Cell[][], at: [number, number] | null, notes: Record<string, number>): number | null {
  if (!at) return null;
  const v = [1, 2].map((k) => rows[at[0]]?.[at[1] + k]).find((x) => s(x) !== "");
  if (v === undefined) { bump(notes, "탭 숫자 칸 빈칸(0 으로 봄)"); return 0; }
  return isNum(v) ? v : null;
}
/** 글자를 찾을 자리: [r0, r1) 줄 × [c0, c1) 칸 */
interface Area { r0?: number; r1: number; c0?: number; c1?: number }
/** '전일 학생수'·'신규 및 재등록' 같은 글자 아래에서, 정규·특강·별도(·계) 이름이 있는 줄의 숫자.
 *  실제 시트의 표 제목('전일 학생수')은 이름 칸과 숫자 칸을 합친 자리라 글자가 이름 칸에 있다(12-25 확인) — 바로 아래 줄에 '학생수' 머리가 있으면 그 칸이 숫자 칸이다 */
function countsUnder(rows: Cell[][], label: string, a: Area): C3T | null {
  const end = Math.min(a.r1, rows.length), c0 = a.c0 ?? 0, c1 = a.c1 ?? Infinity;
  let at: [number, number] | null = null;
  for (let r = a.r0 ?? 0; r < end && !at; r++) for (let c = c0; c < Math.min(c1, rows[r].length); c++) if (norm(rows[r][c]) === label) { at = [r, c]; break; }
  if (!at) return null;
  const r0 = at[0], sub = [at[1], at[1] + 1].find((c) => r0 + 1 < end && norm(rows[r0 + 1]?.[c]) === "학생수"), col = sub ?? at[1];
  const out: Partial<C3T> = {};
  for (let r = r0 + 1; r < Math.min(end, r0 + 9); r++) {
    for (let c = c0; c < col; c++) {
      const n = norm(rows[r]?.[c]), k = n === "계" ? "total" : COURSE[n];
      if (k && out[k] == null && isNum(rows[r]?.[col])) out[k] = rows[r][col] as number;
    }
  }
  return out.regular != null && out.special != null && out.separate != null ? out as C3T : null;
}

/** 총계 탭 → 달 숫자(대조용). 칸 이름으로 찾고 못 찾으면 null(대조 안 함으로 알림). '월별 수강료 가감액' 표는 다른 표들의 오른쪽에 있다(12-25 확인) —
 *  같은 머리(신규 및 재등록 · 퇴원 및 휴원)를 쓰므로 그 글자의 칸에서 왼쪽·오른쪽을 나눠 찾는다. 줄 목록(붙여 넣은 입력 줄)의 머리부터는 보지 않는다 */
export function parseTotal(month: string, sh: ReadSheet, notes: Record<string, number>): MonthTotal {
  const rows = sh.rows, list = rows.findIndex((r) => r.some((v) => norm(v) === "학생명")), r1 = list < 0 ? rows.length : list;
  const fee = findCell(rows, "월별 수강료 가감액", r1);
  const left: Area = { r1, c1: fee?.[1] }, right: Area | null = fee && { r0: fee[0], r1, c0: fee[1] };
  const t: MonthTotal = {
    month, prev: countsUnder(rows, "전월 말일 학생수", left), cur: countsUnder(rows, "당월 학생수", left),
    inc: countsUnder(rows, "신규 및 재등록", left), dec: countsUnder(rows, "퇴원 및 휴원", left),
    diag: numNear(rows, findCell(rows, "당월 진단수", r1), notes), diagFee: numNear(rows, findCell(rows, "당월 진단비", r1), notes),
    feeIn: right && countsUnder(rows, "신규 및 재등록", right), feeOut: right && countsUnder(rows, "퇴원 및 휴원", right),
  };
  for (const k of ["prev", "cur", "inc", "dec", "diag", "diagFee", "feeIn", "feeOut"] as const) if (t[k] == null) bump(notes, `총계 탭 칸 못 찾음: ${k}`);
  return t;
}

/** 하루 탭 하나 → 입력 줄·비용 줄·탭 숫자 */
function parseTab(sh: ReadSheet, day: string, notes: Record<string, number>): { entries: LegacyEntry[]; expenses: LegacyExpense[]; tab: TabCheck } {
  const rows = sh.rows, tab = sh.name.trim();
  const headRow = rows.findIndex((r) => HEAD.every((h) => r.some((v) => norm(v) === h)));
  if (headRow < 0) throw new Error(`탭 '${tab}': 입력 줄 머리(${HEAD.join("·")})를 찾지 못했습니다.`);
  const col = Object.fromEntries(HEAD.map((h) => [h, rows[headRow].findIndex((v) => norm(v) === h)])) as Record<(typeof HEAD)[number], number>;
  const [, mm, dd] = day.split("-").map(Number);
  const entries: LegacyEntry[] = [];
  for (let r = headRow + 1; r < rows.length; r++) {
    const row = rows[r], at = (h: (typeof HEAD)[number]) => row[col[h]];
    const where = `탭 '${tab}' ${r + 1}행`;
    const name = s(at("학생명"));
    if (name === "") { if (row.some((v) => s(v) !== "")) bump(notes, "학생명 빈 줄(건너뜀)"); continue; }
    const kind = KIND[norm(at("구분"))];
    if (!kind) throw new Error(`${where}: 구분 값이 정해진 네 가지가 아닙니다.`);
    const ct = norm(at("유형")), course = ct === "" ? null : COURSE[ct];
    if (course === undefined) throw new Error(`${where}: 유형 값이 정규·특강·별도가 아닙니다.`);
    if ((kind === "diag") !== (course === null)) throw new Error(`${where}: ${kind === "diag" ? "진단인데 유형이 있습니다" : "진단이 아닌데 유형이 비었습니다"}.`);
    if (name.length > 40) throw new Error(`${where}: 학생명이 40자를 넘습니다.`);
    const school = s(at("학교명"));
    if (school.length > 40) throw new Error(`${where}: 학교명이 40자를 넘습니다.`);
    const rawClass = s(at("학급명"));
    const cls = rawClass.replace(/\s*[\r\n]+\s*/g, " ");
    if (cls !== rawClass) bump(notes, "학급명 줄바꿈 → 공백");
    if (cls.length > 60) throw new Error(`${where}: 학급명이 60자를 넘습니다.`);
    const g = gradeOf(at("학년"));
    if (s(at("학년")) === "") bump(notes, "학년 빈칸");
    else if (g.odd) bump(notes, "학년 읽지 못함(기록 칸에 남김)");
    else if (!/^\d+$/.test(s(at("학년")))) bump(notes, "학년 학교급 글자 뗌");
    const mon = money(at("수강료IN"), `${where} 수강료IN`), mout = money(at("수강료OUT"), `${where} 수강료OUT`);
    let memo = s(at("기타 기록"));
    const tail: string[] = [];
    if (g.odd) tail.push(`(옛 학년: ${g.odd})`);
    let amount: number | null;
    if (kind === "in") { amount = mon; if (mout != null) { tail.push(`(옛 수강료OUT ${mout.toLocaleString()}원)`); bump(notes, "신규에 수강료OUT(기록 칸에 남김)"); } if (mon == null) bump(notes, "신규·재등록 금액 빈칸"); }
    else if (kind === "out") { amount = mout; if (mon != null) { tail.push(`(옛 수강료IN ${mon.toLocaleString()}원)`); bump(notes, "퇴원에 수강료IN(기록 칸에 남김)"); } if (mout == null) bump(notes, "퇴원·휴원 금액 빈칸"); }
    else if (kind === "diag") { amount = LEGACY_DIAG_FEE; if (mon != null || mout != null) bump(notes, "진단에 수강료(무시 — 진단비는 시트 값 20,000)"); }
    else {
      amount = null;
      for (const [k, v] of [["IN", mon], ["OUT", mout]] as const) if (v != null) { tail.push(`(옛 수강료${k} ${v.toLocaleString()}원)`); bump(notes, `가등록에 수강료${k}(기록 칸에 남김)`); }
    }
    if (tail.length) memo = [memo, ...tail].filter(Boolean).join(" ");
    if (memo.length > 300) throw new Error(`${where}: 기타 기록이 300자를 넘습니다.`);
    const m = at("월"), d = at("일");
    if ((s(m) !== "" && Number(s(m)) !== mm) || (s(d) !== "" && Number(s(d)) !== dd)) bump(notes, "줄의 월·일이 탭 날짜와 다름(탭 날짜를 씀)");
    entries.push({ legacy_key: `daily:${day}:${r + 1}`, day, kind, course, student_name: name, school_name: school, grade: g.grade, class_name: cls, amount, memo, sort: r + 1 });
  }
  // 비용 지출: '비용 지출' 글자 아래 구분·금액·내용 머리, 그 아래 빈 줄 전까지(입력 줄 머리보다 위에서만)
  const expenses: LegacyExpense[] = [];
  const ex = findCell(rows, "비용 지출", headRow);
  if (ex) {
    let hr = -1, cm = -1, ca = -1, cn = -1;
    for (let r = ex[0]; r < Math.min(headRow, ex[0] + 3) && hr < 0; r++) {
      const at = (t: string) => rows[r].findIndex((v, c) => c >= ex[1] && norm(v) === t);
      if (at("구분") >= 0 && at("금액") >= 0) { hr = r; cm = at("구분"); ca = at("금액"); cn = at("내용") >= 0 ? at("내용") : at("내용(간략히)"); }
    }
    if (hr < 0) bump(notes, "비용 지출 머리를 못 찾은 탭");
    for (let r = hr < 0 ? headRow : hr + 1; r < headRow; r++) {
      const method = s(rows[r][cm]), amt = money(rows[r][ca], `탭 '${tab}' ${r + 1}행 비용 금액`), note = cn >= 0 ? s(rows[r][cn]) : "";
      if (method === "" && amt == null && note === "") continue;
      if (method === "" || amt == null || amt < 1) { bump(notes, "비용 줄 구분·금액 빈칸 또는 0(넣지 않음)"); continue; }
      if (method.length > 20 || note.length > 200) throw new Error(`탭 '${tab}' ${r + 1}행: 비용 구분 20자·내용 200자를 넘습니다.`);
      expenses.push({ legacy_key: `daily-x:${day}:${r + 1}`, day, method, amount: amt, note, sort: r + 1 });
    }
  } else bump(notes, "비용 지출 칸이 없는 탭");
  const tabCheck: TabCheck = {
    day, tab, prev: countsUnder(rows, "전일 학생수", { r1: headRow }), cur: countsUnder(rows, "당일 학생수", { r1: headRow }),
    diag: numNear(rows, findCell(rows, "당일 진단수", headRow), notes), pre: numNear(rows, findCell(rows, "당일 가등록생수", headRow), notes),
  };
  for (const k of ["prev", "cur", "diag", "pre"] as const) if (tabCheck[k] == null) bump(notes, `탭 숫자 못 찾음: ${k}`);
  return { entries, expenses, tab: tabCheck };
}

/** 한 달 파일(시트 목록) → 그 달 결과. 달은 'YYMM 총계' 탭 이름에서 읽는다 */
export function parseMonth(sheets: ReadSheet[]): MonthResult {
  const totSheet = sheets.find((x) => /^(\d{2})(\d{2})\s*총계$/.test(x.name.trim()));
  const tot = totSheet?.name.trim().match(/^(\d{2})(\d{2})\s*총계$/);
  if (!tot) throw new Error("'YYMM 총계' 탭이 없어 어느 달 파일인지 모릅니다.");
  const year = 2000 + Number(tot[1]), month = `${year}-${tot[2]}`;
  const notes: Record<string, number> = {}, entries: LegacyEntry[] = [], expenses: LegacyExpense[] = [], tabs: TabCheck[] = [];
  const odd: string[] = [];
  for (const sh of sheets) {
    if (SKIP_TAB(sh.name)) continue;
    const day = tabDay(sh.name, year);
    if (!day) { odd.push(sh.name.trim()); continue; }
    if (day.slice(0, 7) !== month) throw new Error(`탭 '${sh.name.trim()}': ${month} 파일 안의 다른 달 탭입니다.`);
    if (tabs.some((t) => t.day === day)) throw new Error(`탭 '${sh.name.trim()}': 같은 날 탭이 둘입니다.`);
    const r = parseTab(sh, day, notes);
    entries.push(...r.entries); expenses.push(...r.expenses); tabs.push(r.tab);
  }
  if (odd.length) throw new Error(`${month} 파일: 이름 모양을 모르는 탭 ${odd.length}개 — ${odd.join(", ")}`);
  tabs.sort((a, b) => a.day.localeCompare(b.day));
  return { month, entries, expenses, tabs, notes, total: parseTotal(month, totSheet!, notes) };
}

/** 여러 달을 합치고 시작 기준값을 만든다(가장 이른 탭의 전일 학생수 = 그 전날 끝) */
export function parseAll(months: MonthResult[]): AllResult {
  const ms = [...months].sort((a, b) => a.month.localeCompare(b.month));
  const dup = ms.find((m, i) => i && ms[i - 1].month === m.month);
  if (dup) throw new Error(`${dup.month} 파일이 두 개입니다.`);
  const notes: Record<string, number> = {};
  for (const m of ms) for (const [k, n] of Object.entries(m.notes)) bump(notes, k, n);
  const tabs = ms.flatMap((m) => m.tabs), first = tabs[0];
  const keys = new Set<string>();
  for (const k of [...ms.flatMap((m) => m.entries), ...ms.flatMap((m) => m.expenses)].map((x) => x.legacy_key)) {
    if (keys.has(k)) throw new Error(`옛 줄 표시가 겹칩니다: ${k}`);
    keys.add(k);
  }
  let baseline: AllResult["baseline"] = null;
  if (first) {
    if (!first.prev) throw new Error(`첫 탭 '${first.tab}' 의 전일 학생수를 찾지 못해 시작 기준값을 만들 수 없습니다.`);
    const day = addDays(first.day, -1);
    baseline = { day, regular: first.prev.regular, special: first.prev.special, separate: first.prev.separate, legacy_key: `daily-b:${day}`, memo: "옛 시트 첫 탭의 전일 값" };
  }
  return { months: ms.map((m) => m.month), entries: ms.flatMap((m) => m.entries), expenses: ms.flatMap((m) => m.expenses), tabs, notes, baseline,
    totals: ms.map((m) => m.total).filter((x): x is MonthTotal => !!x) };
}

/** 줄 내용 지문의 바탕 글자(칸 순서 고정). DB 에서 다시 읽은 줄도 같은 함수로 만들어 sha256 을 견준다 */
export function entryText(e: LegacyEntry): string {
  return [e.legacy_key, e.day, e.kind, e.course ?? "", e.student_name, e.school_name, e.grade ?? "", e.class_name, e.amount ?? "", e.memo, e.sort].join("\u001f");
}
export function expenseText(x: LegacyExpense): string { return [x.legacy_key, x.day, x.method, x.amount, x.note, x.sort].join("\u001f"); }

/** 차이 한 줄. why = 설명된 차이(대조표 4절 번호)면 그 까닭 — 결과를 '다름'으로 치지 않는다 */
export interface Diff { day: string; what: string; sheet: number | null; calc: number | null; why?: string }
/** 탭에 적힌 숫자 ↔ 옮길 줄로 다시 센 숫자. 계 칸은 보지 않는다(늘 세 유형 합 — 4절 ①). 못 찾은 칸(null)은 건너뛴다(notes 에 개수) */
export function compareTabs(all: AllResult): Diff[] {
  const c = calcOf(all);
  return c ? compareTabsWith(all.tabs, c) : [];
}
/** 엑셀 줄(시작 기준값 + 옮길 줄·비용)로 만든 계산기 — 기준값이 없으면 null */
export function calcOf(all: AllResult): DailyCalc | null {
  if (!all.baseline) return null;
  return new DailyCalc([all.baseline], all.entries.map((e) => ({ day: e.day, kind: e.kind, course: e.course, amount: e.amount })), all.expenses);
}
/** 계 칸: 시트의 계가 시트의 세 유형 합과 다르면 시트 자체의 어긋남(4절 ①)으로 설명된 차이, 아니면 다시 센 계와 견준다 */
export function cmpTotal(out: Diff[], day: string, what: string, sheet: C3T | null | undefined, v: { total: number } | null | undefined) {
  if (sheet?.total == null) return;
  const sum = sheet.regular + sheet.special + sheet.separate;
  if (sheet.total !== sum) out.push({ day, what, sheet: sheet.total, calc: v?.total ?? null, why: `4절 ①: 시트 계 칸이 세 유형 합(${sum})과 다름` });
  else if (sheet.total !== (v?.total ?? null)) out.push({ day, what, sheet: sheet.total, calc: v?.total ?? null });
}
const C3K = ["regular", "special", "separate"] as const;
/** 탭 숫자 ↔ 주어진 계산기(엑셀 줄로 만든 것 · 넣은 뒤 DB 에서 다시 읽어 만든 것 — daily_compare.ts). 계 칸도 본다(4절 ① 은 설명된 차이) */
export function compareTabsWith(tabs: TabCheck[], calc: DailyCalc): Diff[] {
  const out: Diff[] = [];
  const cmp = (day: string, what: string, sheet: number | null | undefined, v: number | null | undefined) => {
    if (sheet == null) return;
    if (sheet !== (v ?? null)) out.push({ day, what, sheet, calc: v ?? null });
  };
  for (const t of tabs) {
    const r = calc.day(t.day);
    for (const c of C3K) {
      cmp(t.day, `전일 ${c}`, t.prev?.[c], r.prev?.[c]);
      cmp(t.day, `당일 ${c}`, t.cur?.[c], r.cur?.[c]);
    }
    cmpTotal(out, t.day, "전일 계", t.prev, r.prev);
    cmpTotal(out, t.day, "당일 계", t.cur, r.cur);
    cmp(t.day, "진단수", t.diag, r.diag);
    cmp(t.day, "가등록생수", t.pre, r.pre);
  }
  return out;
}
/** 총계 탭 숫자 ↔ 계산기 달 보고(DailyCalc.month). 못 찾은 칸(null)은 건너뛴다(대조 안 함 목록은 notCheckedTotals). day = 'YYYY-MM'.
 *  start = 시작 기준값 날: 그 날이 든 달은 전월 말일을 셀 수 없으므로(기준값 앞) 시작 기준값(첫 탭 전일 = 그 앞 날짜 탭 없음)과 견준다 */
export function compareTotalsWith(totals: MonthTotal[], calc: DailyCalc, start?: string): Diff[] {
  const out: Diff[] = [];
  const cmp = (m: string, what: string, sheet: number | null | undefined, v: number | null | undefined) => {
    if (sheet == null) return;
    if (sheet !== (v ?? null)) out.push({ day: m, what, sheet, calc: v ?? null });
  };
  for (const t of totals) {
    const r = calc.month(`${t.month}-01`).report;
    if (!r.prev && start?.slice(0, 7) === t.month) r.prev = calc.countsAt(start);
    for (const [k, ko] of [["prev", "전월 말일"], ["cur", "당월 학생수"], ["inc", "당월 신규 및 재등록"], ["dec", "당월 퇴원 및 휴원"], ["feeIn", "수강료 신규 및 재등록"], ["feeOut", "수강료 퇴원 및 휴원"]] as const) {
      const sh = t[k], v = r[k];
      for (const c of C3K) cmp(t.month, `${ko} ${c}`, sh?.[c], v?.[c]);
      cmpTotal(out, t.month, `${ko} 계`, sh, v);
    }
    cmp(t.month, "당월 진단수", t.diag, r.diag);
    cmp(t.month, "진단비", t.diagFee, r.diagFee);
  }
  return out;
}
/** 총계 탭에서 못 찾은 칸 → '대조 안 함' 글(달 · 칸 이름) */
export function notCheckedTotals(months: string[], totals: MonthTotal[]): string[] {
  const KO: Record<string, string> = { prev: "전월 말일 학생수", cur: "당월 학생수", inc: "당월 변화 신규 및 재등록", dec: "당월 변화 퇴원 및 휴원", diag: "당월 진단수", diagFee: "진단비", feeIn: "월별 수강료 가감액 신규 및 재등록", feeOut: "월별 수강료 가감액 퇴원 및 휴원" };
  const out: string[] = [];
  for (const m of months) {
    const t = totals.find((x) => x.month === m);
    if (!t) { out.push(`${m} 총계 탭: 탭 없음`); continue; }
    const miss = Object.keys(KO).filter((k) => t[k as keyof MonthTotal] == null).map((k) => KO[k]);
    if (miss.length) out.push(`${m} 총계 탭: ${miss.join("·")} 칸을 찾지 못함(대조표 6-1)`);
  }
  return out;
}

// ---- 옮기기 범위·가등록 잇기·넣을 자료(총괄 기본값 12-15: 범위 --from·--to, 잇기·마감은 기본 켬, 끄는 옵션) ----
export interface PlanOpts { from?: string; to?: string; linkPre?: boolean; closeMonths?: boolean; today: string }
export interface Plan {
  from: string; to: string; entries: LegacyEntry[]; expenses: LegacyExpense[]; baseline: AllResult["baseline"];
  /** 등록 줄 legacy_key → 이을 가등록 줄 legacy_key */
  links: Map<string, string>; ambiguous: number; unlinked: number;
  /** 마감할 달(그 달 1일). 옮긴 탭이 있고 오늘이 든 달보다 앞 달 */
  close: string[];
  /** 범위 안 월~토 가운데 탭이 없는 날(건너뜀 — 미리 보기에 날짜를 적음) */
  missing: string[];
}
const after = (a: LegacyEntry, b: LegacyEntry) => a.day > b.day || (a.day === b.day && a.sort > b.sort);

/** 가등록 잇기: 가등록 뒤 같은 이름(글자 그대로)의 첫 신규·재등록 줄. 그 등록 줄을 가리키는 가등록이 하나일 때만 잇는다(둘 이상이면 어느 줄인지 못 정함 → 잇지 않고 개수) */
export function preLinks(entries: LegacyEntry[]): { links: Map<string, string>; ambiguous: number; unlinked: number } {
  const ins = new Map<string, LegacyEntry[]>();
  for (const e of entries) if (e.kind === "in") (ins.get(e.student_name) ?? ins.set(e.student_name, []).get(e.student_name)!).push(e);
  for (const a of ins.values()) a.sort((x, y) => (after(x, y) ? 1 : -1));
  const want = new Map<string, string[]>();
  let unlinked = 0;
  for (const p of entries) {
    if (p.kind !== "pre") continue;
    const i = ins.get(p.student_name)?.find((e) => after(e, p));
    if (!i) { unlinked++; continue; }
    (want.get(i.legacy_key) ?? want.set(i.legacy_key, []).get(i.legacy_key)!).push(p.legacy_key);
  }
  const links = new Map<string, string>();
  let ambiguous = 0;
  for (const [i, ps] of want) { if (ps.length === 1) links.set(i, ps[0]); else ambiguous += ps.length; }
  return { links, ambiguous, unlinked };
}

/** 범위 고르기 + 잇기 + 마감할 달 + 탭 없는 날 */
export function planOf(all: AllResult, o: PlanOpts): Plan {
  if (!all.tabs.length) throw new Error("옮길 날짜 탭이 없습니다.");
  const first = all.tabs[0].day, last = all.tabs[all.tabs.length - 1].day;
  const from = o.from ?? first, to = o.to ?? last;
  for (const [k, v] of [["from", from], ["to", to]]) if (!realDay(v)) throw new Error(`--${k} 는 YYYY-MM-DD 날짜여야 합니다.`);
  if (from > to) throw new Error("--from 이 --to 보다 뒤입니다.");
  if (to >= o.today) throw new Error(`--to(${to})는 오늘(${o.today})보다 앞이어야 합니다(오늘 줄은 W-HUB 에서 넣음).`);
  const inR = (d: string) => d >= from && d <= to;
  const entries = all.entries.filter((e) => inR(e.day)), expenses = all.expenses.filter((x) => inR(x.day));
  // 시작 기준값은 범위가 첫 탭부터일 때만(뒤 범위만 옮기면 앞서 옮긴 기준값을 그대로 씀)
  const baseline = all.baseline && from <= first ? all.baseline : null;
  const l = o.linkPre === false ? { links: new Map<string, string>(), ambiguous: 0, unlinked: 0 } : preLinks(entries);
  const tabDays = new Set(all.tabs.map((t) => t.day));
  const missing: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (weekday(d) !== 0 && !tabDays.has(d)) missing.push(d);
  const thisMonth = o.today.slice(0, 7);
  const close = o.closeMonths === false ? [] : [...new Set(all.tabs.filter((t) => inR(t.day) && t.day.slice(0, 7) < thisMonth).map((t) => t.day.slice(0, 7) + "-01"))].sort();
  return { from, to, entries, expenses, baseline, links: l.links, ambiguous: l.ambiguous, unlinked: l.unlinked, close, missing };
}

/** run.ts 의 load·preview 에 넘길 { rows, check }. 줄 종류 t: entry · expense · base · close. 대조값은 jobs/daily.ts checkTarget 과 같은 키 */
export function extractOf(p: Plan): { rows: Record<string, unknown>[]; check: Record<string, number> } {
  const rows: Record<string, unknown>[] = [
    ...p.entries.map((e) => ({ t: "entry", k: e.legacy_key, day: e.day, kind: e.kind, course: e.course, name: e.student_name, school: e.school_name, grade: e.grade, cls: e.class_name, amount: e.amount, memo: e.memo, sort: e.sort, pre_k: p.links.get(e.legacy_key) ?? null })),
    ...p.expenses.map((x) => ({ t: "expense", k: x.legacy_key, day: x.day, method: x.method, amount: x.amount, note: x.note, sort: x.sort })),
    ...(p.baseline ? [{ t: "base", k: p.baseline.legacy_key, day: p.baseline.day, regular: p.baseline.regular, special: p.baseline.special, separate: p.baseline.separate, memo: p.baseline.memo }] : []),
    ...p.close.map((m) => ({ t: "close", month: m })),
  ];
  const check = {
    rows: rows.length, entries: p.entries.length, expenses: p.expenses.length, bases: p.baseline ? 1 : 0, closes: p.close.length, links: p.links.size,
    amount: p.entries.reduce((a, e) => a + (e.amount ?? 0), 0), exp_amount: p.expenses.reduce((a, x) => a + x.amount, 0),
  };
  return { rows, check };
}
