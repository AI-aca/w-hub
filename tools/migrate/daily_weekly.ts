// 일일보고서 '주간 변화' 탭 읽기 · 대조(대조표 65 2-4 · 6-1). 순수 함수만(DB·파일 접근 없음). daily_compare.ts 가 쓴다.
//   실제 파일 12개의 주 덩어리 짜임은 2026-12-25 에 보았다(시험의 'real' 꼴: 아래로 놓이고, 주 끝 학생수는 오른쪽 작은 표). 그래도 좌표를 정해 두지 않고 글자로 찾고, 한 가지로 정해지지 않으면 짐작하지 않고
//   '대조 안 함'(까닭 · 주 · 글자 칸 자리)으로 드러낸다. 넣기(daily.ts)는 이 파일을 쓰지 않는다 — 못 읽어도 옮기기는 멈추지 않는다.
//   읽는 법:
//     ① 주 이름 '11/30(월)~12/5(토)' 칸마다 덩어리 하나. 덩어리는 다음 주 이름 앞까지(옆으로 · 아래로 어느 쪽으로 놓여도 됨). 해는 그 달 파일에서 가까운 쪽.
//     ② 덩어리 안에서 요일(월~토, 있으면 일) · 구분(신규/재등록 · 퇴원/휴원) · 유형(정규 · 특강 · 별도 · 계) 글자가 각각 한 줄 또는 한 칸(열)에 모여 있어야 한다.
//        숫자 칸의 뜻 = 그 줄·칸에서 가장 가까운 앞 글자(합친 칸은 첫 칸에만 글자가 있으므로 뒤로 이어 봄). 같은 뜻의 칸이 둘이면 못 읽음.
//     ③ 주 끝 학생수 = '…학생수' 글자(전·지난·시작이 붙은 것은 뺌)의 줄 또는 칸에서 유형마다 숫자 하나. 그 글자 바로 아래에 유형 이름이 따로 있는 작은 표면 이름 오른쪽 숫자. 못 찾으면 그것만 '대조 안 함'.
//     ④ 요일 칸이 모두 빈 덩어리는 '채우지 않은 주'. 채운 주의 빈칸은 0 으로 본다(날짜 탭 대조와 같음).
//   견줌: 요일마다 그 날의 신규·퇴원(유형·계), 주 끝 학생수 = 그 주 이름의 마지막 날 끝. 날짜 탭이 있는 주인데 채운 덩어리가 없으면 '대조 안 함'에 적는다.
import type { ReadSheet } from "../../web/src/shared/core/xlsx_read.ts";
import { addDays, type DailyCalc, weekday, weekOf } from "../../supabase/functions/api/lib/daily_calc.ts";
import { type C3T, type Cell, cmpTotal, type Diff, type TabCheck } from "./daily_sheet.ts";

type Part = Partial<C3T>;
export interface WeekBlock {
  /** 어느 달 파일 · 주 이름 칸 자리(예: B3) */
  month: string; at: string;
  /** 주 이름의 첫날 · 마지막 날(읽지 못하면 빈 글자) */
  from: string; to: string;
  days: { day: string; inc: Part; dec: Part }[];
  cur: Part | null; filled: boolean;
  /** 못 읽은 까닭(있으면 견주지 않음) */
  problem?: string;
}

const WD = "일월화수목금토";
const TITLE = /(\d{1,2})\s*\/\s*(\d{1,2})\s*(?:\(([일월화수목금토])\))?\s*[~∼～〜–-]\s*(?:(\d{1,2})\s*\/\s*)?(\d{1,2})\s*(?:\(([일월화수목금토])\))?/;
const text = (v: Cell | undefined) => (v == null || v === false ? "" : String(v)).replace(/\s+/g, "");
const ref = (r: number, c: number) => { let s = ""; for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return `${s}${r + 1}`; };

type Attr = "day" | "kind" | "course";
const COURSE: Record<string, keyof C3T> = { "정규": "regular", "특강": "special", "별도": "separate", "계": "total", "합계": "total" };
/** 글자 칸 → 뜻. day 는 요일 번호(0=일) */
function mean(t: string): { attr: Attr; v: string } | null {
  if (COURSE[t]) return { attr: "course", v: COURSE[t] };
  if (/^신규([\/·,및]*재등록)?$/.test(t)) return { attr: "kind", v: "inc" };
  if (/^퇴원([\/·,및]*휴원)?$/.test(t)) return { attr: "kind", v: "dec" };
  if (/학생수/.test(t) && !/^(전|지난|시작)/.test(t)) return { attr: "kind", v: "cur" };
  const d = t.match(/^([일월화수목금토])(요일)?$/) ?? t.match(/^(?:\d{1,2}\/)?\d{1,2}일?\(([일월화수목금토])\)$/);
  return d ? { attr: "day", v: String(WD.indexOf(d[1])) } : null;
}

/** 주 이름 → 첫날·마지막 날. 해는 그 달 파일(YYYY-MM)에서 가까운 쪽. 요일이 적혀 있으면 맞아야 하고, 두 날은 같은 주(월~일)여야 한다 */
export function weekTitle(t: string, month: string): { from: string; to: string } | null {
  const m = t.match(TITLE);
  if (!m) return null;
  const [y, mm] = month.split("-").map(Number), fm = Number(m[1]), tm = Number(m[4] ?? m[1]);
  const make = (mo: number, d: string, w: string | undefined): string | null => {
    const year = mo - mm > 6 ? y - 1 : mm - mo > 6 ? y + 1 : y, day = `${year}-${String(mo).padStart(2, "0")}-${d.padStart(2, "0")}`;
    try { if (weekOf(day) && w && WD[weekday(day)] !== w) return null; } catch { return null; }
    return day;
  };
  const from = make(fm, m[2], m[3]), to = make(tm, m[5], m[6]);
  return from && to && from <= to && weekOf(from).from === weekOf(to).from ? { from, to } : null;
}

interface Label { r: number; c: number; v: string }
interface Axis { dir: "row" | "col"; at: number }
/** 글자들이 한 줄에 모였으면 col(글자가 칸마다 뜻을 줌), 한 칸(열)에 모였으면 row */
function axisOf(ls: Label[]): Axis | null {
  if (ls.length < 2) return null;
  if (ls.every((l) => l.r === ls[0].r)) return { dir: "col", at: ls[0].r };
  if (ls.every((l) => l.c === ls[0].c)) return { dir: "row", at: ls[0].c };
  return null;
}

/** 덩어리 하나 읽기. rows 의 [r0, r1) × [c0, c1) */
function readBlock(rows: Cell[][], [r0, r1, c0, c1]: number[], b: WeekBlock): void {
  const labels: Record<Attr, Label[]> = { day: [], kind: [], course: [] };
  for (let r = r0; r < r1; r++) for (let c = c0; c < Math.min(c1, rows[r].length); c++) {
    const m = typeof rows[r][c] === "string" ? mean(text(rows[r][c])) : null;
    if (m) labels[m.attr].push({ r, c, v: m.v });
  }
  // 주 끝 학생수가 오른쪽에 따로 놓인 작은 표(글자 아래로 정규·특강·별도·계, 그 오른쪽에 숫자): 먼저 읽고, 남은 왼쪽만 요일 표로 본다
  const side = labels.kind.filter((l) => l.v === "cur"), box = side.length === 1 ? labels.course.filter((l) => l.c === side[0].c && l.r > side[0].r) : [];
  if (["regular", "special", "separate"].every((v) => box.filter((l) => l.v === v).length === 1) && labels.day.every((l) => l.c < side[0].c)) {
    readBlock(rows, [r0, r1, c0, side[0].c], b);
    if (b.problem) return;
    const cur: Part = {};
    for (const l of box) { const v = rows[l.r][l.c + 1]; if (typeof v === "number") cur[l.v as keyof C3T] = v; }
    b.cur = cur.regular != null && cur.special != null && cur.separate != null ? cur : null;
    return;
  }
  const three = labels.course.filter((l) => l.v !== "total"), io = labels.kind.filter((l) => l.v !== "cur"), curs = labels.kind.filter((l) => l.v === "cur");
  const has = (ls: Label[], vs: string[]) => vs.every((v) => ls.some((l) => l.v === v));
  const miss = [
    has(labels.day, ["1", "2", "3", "4", "5", "6"]) ? "" : "요일(월~토)", has(io, ["inc", "dec"]) ? "" : "구분(신규/재등록 · 퇴원/휴원)", has(three, ["regular", "special", "separate"]) ? "" : "유형(정규 · 특강 · 별도)",
  ].filter(Boolean);
  if (miss.length) { b.problem = `${miss.join(" · ")} 글자를 찾지 못함`; return; }
  const ax = { day: axisOf(labels.day), kind: axisOf(io), course: axisOf(three) };
  const bent = (["day", "kind", "course"] as const).filter((k) => !ax[k]).map((k) => ({ day: "요일", kind: "구분", course: "유형" })[k]);
  if (bent.length) { b.problem = `${bent.join(" · ")} 글자가 한 줄이나 한 칸에 모여 있지 않음`; return; }
  const sameLine = (a: Axis, x: Axis) => a.dir === x.dir && a.at === x.at;
  const kindWithCourse = sameLine(ax.kind!, ax.course!);
  /** 숫자 칸 → 그 뜻. 글자 줄을 거슬러 올라가 처음 만나는 글자가 그 뜻의 글자여야 한다(다른 글자가 막으면 없음) */
  const near = (attr: Attr, r: number, c: number): string | null => {
    const a = ax[attr]!, col = a.dir === "col";
    if (col ? r <= a.at : c <= a.at) return null;
    for (let i = col ? c : r; i >= (col ? c0 : r0); i--) {
      const t = text(col ? rows[a.at]?.[i] : rows[i]?.[a.at]);
      if (t === "") continue;
      const m = mean(t);
      if (m?.attr === attr) return m.v;
      if (attr === "kind" && m?.attr === "course" && kindWithCourse) continue; // 한 칸에 '신규/재등록 · 정규 · 특강 · 별도 · 계 · 퇴원/휴원 · …' 로 이어진 꼴
      return null;
    }
    return null;
  };
  const got = new Map<string, number>(), curCells: { c: keyof C3T; n: number }[] = [];
  const curLine = curs.length === 1 && (ax.kind!.dir === "col" ? curs[0].r : curs[0].c) === ax.kind!.at;
  for (let r = r0; r < r1; r++) for (let c = c0; c < Math.min(c1, rows[r].length); c++) {
    const v = rows[r][c], t = text(v);
    if (t === "" || (typeof v === "string" && mean(t))) continue;
    const course = near("course", r, c) as keyof C3T | null;
    if (!course) continue;
    const kind = near("kind", r, c), day = near("day", r, c), num = typeof v === "number" ? v : /^\d+$/.test(t) ? Number(t) : null;
    if (kind === "cur" && curLine) { if (num != null) curCells.push({ c: course, n: num }); continue; }
    if ((kind !== "inc" && kind !== "dec") || day == null || t === "-") continue;
    if (num == null || !Number.isInteger(num) || num < 0) { b.problem = `요일 칸 ${ref(r, c)} 이(가) 0 이상 정수가 아님`; return; }
    const key = `${day}:${kind}:${course}`;
    if (got.has(key)) { b.problem = `같은 요일·구분·유형 칸이 둘(${ref(r, c)})`; return; }
    got.set(key, num);
  }
  b.filled = got.size > 0;
  const mon = weekOf(b.from).from;
  for (const v of [...new Set(labels.day.map((l) => l.v))].sort((x, y) => (Number(x) + 6) % 7 - (Number(y) + 6) % 7)) {
    const day = addDays(mon, (Number(v) + 6) % 7), of = (k: string) => {
      const o: Part = {};
      for (const c of ["regular", "special", "separate"] as const) o[c] = got.get(`${v}:${k}:${c}`) ?? 0;
      const tot = got.get(`${v}:${k}:total`);
      return tot == null ? o : { ...o, total: tot };
    };
    const inc = of("inc"), dec = of("dec");
    if (day < b.from || day > b.to) {
      // 주 이름 밖 요일(예: 이름은 토요일까지인데 일 열이 있음)에 숫자가 있으면 어느 쪽이 맞는지 모름
      if ([inc, dec].some((o) => Object.values(o).some((n) => n))) { b.problem = `주 이름 밖 요일(${WD[Number(v)]})에 숫자가 있음`; return; }
      continue;
    }
    b.days.push({ day, inc, dec });
  }
  // 주 끝 학생수: 구분 글자와 같은 줄이면 위에서 모은 칸, 아니면 그 글자의 줄 또는 칸
  if (curs.length === 1 && !curLine) {
    const { r: lr, c: lc } = curs[0];
    for (let r = r0; r < r1; r++) for (let c = c0; c < Math.min(c1, rows[r].length); c++) {
      if (ax.course!.dir === "row" ? !(c === lc && r > lr) : !(r === lr && c > lc)) continue;
      const v = rows[r][c], course = near("course", r, c) as keyof C3T | null;
      if (typeof v === "number" && course) curCells.push({ c: course, n: v });
    }
  }
  const cur: Part = {};
  let twice = false;
  for (const x of curCells) { if (cur[x.c] != null) twice = true; cur[x.c] = x.n; }
  b.cur = !twice && cur.regular != null && cur.special != null && cur.separate != null ? cur : null;
}

/** 한 달 파일의 '주간 변화' 탭 → 주 덩어리들. 탭이 없거나 주 이름이 하나도 없으면 빈 목록 */
export function parseWeekly(month: string, sheets: ReadSheet[]): WeekBlock[] {
  const sh = sheets.find((x) => x.name.trim() === "주간 변화");
  if (!sh) return [];
  const rows = sh.rows, at: { r: number; c: number; t: string }[] = [];
  rows.forEach((row, r) => { for (let c = 0; c < row.length; c++) if (typeof row[c] === "string" && TITLE.test(String(row[c]))) at.push({ r, c, t: String(row[c]) }); });
  const out: WeekBlock[] = [];
  // 아직 안 쓴 주는 주 이름 없이 요일 머리와 빈 표만 아래에 이어진다(12-25 확인) — 요일 머리가 다시 나오면 거기서 덩어리를 끊는다. 이름 없는 표에 숫자가 있어도 어느 주인지
  // 모르므로 읽지 않고, 날짜 탭이 있는 주면 compareWeeks 가 '채운 주 덩어리를 찾지 못함'으로 드러낸다
  const heads = rows.flatMap((row, r) => ["월", "화", "수", "목", "금", "토"].every((d) => row.some((v) => text(v) === d)) ? [r] : []);
  for (const { r, c, t } of at) {
    const line = at.filter((x) => x.r === r).map((x) => x.c), next = at.map((x) => x.r).filter((x) => x > r);
    const c0 = c === Math.min(...line) ? 0 : c, c1 = Math.min(...line.filter((x) => x > c), Infinity), r1 = Math.min(...next, heads.filter((x) => x >= r)[1] ?? Infinity, rows.length);
    const w = weekTitle(t, month), b: WeekBlock = { month, at: ref(r, c), from: w?.from ?? "", to: w?.to ?? "", days: [], cur: null, filled: false };
    if (!w) b.problem = "주 이름의 날짜·요일이 맞지 않음";
    else readBlock(rows, [r, r1, c0, c1], b);
    out.push(b);
  }
  return out;
}

export interface WeekCompare { weeks: number; diffs: Diff[]; not_checked: string[] }
/** 주 덩어리 ↔ 계산기(DB 로 다시 셈). tabs = 엑셀의 날짜 탭 전부(어느 날이 원본에 있는지), from~to = 견주는 범위 */
export function compareWeeks(blocks: WeekBlock[], calc: DailyCalc, tabs: TabCheck[], from: string, to: string): WeekCompare {
  const diffs: Diff[] = [], no = new Map<string, string[]>(), done = new Set<string>();
  const skip = (why: string, what: string) => { no.set(why, [...(no.get(why) ?? []), what]); };
  const tabDays = new Set(tabs.map((t) => t.day)), inR = (d: string) => d >= from && d <= to;
  const need = [...new Set(tabs.filter((t) => inR(t.day)).map((t) => weekOf(t.day).from))].sort();
  for (const b of blocks) {
    const where = `${b.month} 파일 ${b.at}`;
    if (b.problem) { skip(b.problem, b.from ? `${b.from} 주(${where})` : where); continue; }
    if (!b.filled || b.to < from || b.from > to) continue;
    const mon = weekOf(b.from).from;
    done.add(mon);
    for (const d of b.days) {
      const any = [d.inc, d.dec].some((o) => Object.values(o).some((n) => n));
      // 범위 밖이거나, 범위 안이지만 받은 엑셀에 그 달 파일이 없는 날: DB 에 없는 것이 당연하므로 견주지 않음
      if (!inR(d.day)) { if (any || tabDays.has(d.day)) skip("범위 밖이라 견주지 않은 날", d.day); continue; }
      const v = calc.day(d.day);
      for (const [k, ko] of [["inc", "신규/재등록"], ["dec", "퇴원/휴원"]] as const) {
        for (const c of ["regular", "special", "separate"] as const) if (d[k][c] !== v[k][c]) diffs.push({ day: d.day, what: `주간 변화 ${ko} ${c}`, sheet: d[k][c]!, calc: v[k][c] });
        cmpTotal(diffs, d.day, `주간 변화 ${ko} 계`, d[k] as C3T, v[k]);
      }
    }
    const late = tabs.some((t) => t.day > to && t.day <= b.to), end = b.to < to ? b.to : to;
    if (!b.cur) { skip("주 끝 학생수 칸을 하나로 정하지 못함", `${mon} 주(${where})`); continue; }
    if (late) { skip("범위 밖이라 견주지 않은 주 끝 학생수", `${mon} 주`); continue; }
    const v = calc.countsAt(end);
    for (const c of ["regular", "special", "separate"] as const) if (b.cur[c] !== (v?.[c] ?? null)) diffs.push({ day: b.to, what: `주 끝 학생수 ${c}`, sheet: b.cur[c]!, calc: v?.[c] ?? null });
    cmpTotal(diffs, b.to, "주 끝 학생수 계", b.cur as C3T, v);
  }
  const none = need.filter((m) => !done.has(m));
  if (none.length) skip("채운 주 덩어리를 찾지 못함", none.map((m) => `${m} 주`).join(" · "));
  return { weeks: need.filter((m) => done.has(m)).length, diffs, not_checked: [...no].map(([why, xs]) => `주간 변화 탭: ${why} — ${[...new Set(xs)].slice(0, 20).join(" · ")}${xs.length > 20 ? ` 밖 ${xs.length - 20}` : ""}`) };
}
