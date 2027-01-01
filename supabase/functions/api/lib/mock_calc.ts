// 모의고사 계산 — 서버와 화면이 같이 쓰는 한 파일(화면은 web/src/shared/core/mock_calc.ts 가 이 파일을 다시 내보낸다).
// 원본 wmock index.html L401~L470(calc·cutPct·표시)·L1553~L1570(avgList)·L1318~L1320(학년 석차)을 연산 순서까지 그대로 옮겼다.
// 원본과 차이 0 은 tests/server/mock_calc_test.ts 가 원본 함수(tests/server/wmock/calc_original.js)와 무작위 자료로 확인한다.
// 이 파일은 아무것도 가져오지 않는다(Deno·브라우저 어디서나 그대로 돌아가게). 숫자 하나 바꾸면 대조 시험이 깨진다.

import { R9, round1, sign1 } from "./round1.ts";

export type Num = number | null;
export interface MockItem { no: string; area: string; max: number }
export interface MockSubj { areas: string[]; items: MockItem[] }
export interface MockCut { name: string; math: Num; sci: Num }
export interface MockConfig { math: MockSubj; sci: MockSubj; conv?: { math?: string; sci?: string }; cutoffs?: MockCut[] }
/** 응시 줄 하나. m·s = 문항 순서대로의 점수(빈칸 null). name 이 빈 줄은 계산에서 빠진다(원본과 같음). */
export interface MockStu { name: string; center: string; grade: string; m: Num[]; s: Num[] }
export interface MockExam { config: MockConfig; students: MockStu[] }

export const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
export const GRADES = ["초6", "중1", "중2", "중3"]; // 학년 (빈칸 = 미입력)
/** 성적표 학년 평균은 점수가 있는 학생이 10명 이상인 학년만(C-15). 원본은 점수가 없는 응시 줄도 셌다 — 일부러 다름(51번 16-4) */
export const GRADE_MIN = 10;

/** 환산 비율 읽기(C-05): '1.2' 같은 소수, '2/3' 같은 분수. 잘못된 글자면 0 */
export function parseRatio(s: unknown): number {
  const t = String(s ?? "").trim();
  const m = t.match(/^(-?\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  if (m) return Number(m[1]) / Number(m[2]);
  const n = Number(t); return Number.isFinite(n) ? n : 0;
}
/** 환산 비율 글이 쓸 수 있는 값인지(저장 · 화면 검사 · 잘못 저장된 값 알림이 같이 씀): "1.2" · "2/3" 꼴이고 0 보다 큰 유한한 수.
 *  "1/0"(무한) · "0/3"(0) · 음수 · 숫자 아닌 글은 아님. calc 는 바꾸지 않는다(원본 대조) */
export function ratioOk(s: unknown): boolean {
  const t = String(s ?? "").trim();
  if (!/^\d+(\.\d+)?(\s*\/\s*\d+(\.\d+)?)?$/.test(t)) return false;
  const n = parseRatio(t);
  return Number.isFinite(n) && n > 0;
}
export { R9 };
/** RANK.EQ(내림차순), 숫자만(C-07). 숫자가 아니면 null */
export function rankOf(vals: unknown[]): Num[] {
  const nums = vals.filter(isNum).map(R9);
  return vals.map((v) => (isNum(v) ? 1 + nums.filter((x) => x > R9(v)).length : null));
}
export const avg = (a: unknown[]): Num => { const n = a.filter(isNum); return n.length ? n.reduce((x, y) => x + y, 0) / n.length : null; };
export function sumOrDash(arr: unknown[]): Num { const n = arr.filter(isNum); return n.length ? n.reduce((x, y) => x + y, 0) : null; }

export interface Row { name: string; center: string; grade: string; m: Num[]; s: Num[]; mt: Num; st: Num; tot: Num; conv: Num; cm: Num; cs: Num }
export interface Col { v: Num[]; rk: Num[]; n: number; pct: Num[]; avg: Num }
export interface Avgs { m: Num[]; s: Num[]; mt: Num; st: Num; tot: Num; cm: Num; cs: Num; ct: Num }
export interface Max { m: number[]; s: number[]; mt: number; st: number; tot: number; cm: number; cs: number; ct: number }
export interface Band { lo: number; hi: number; m: Num; s: Num }
export interface CutRes { name: string; math: Num; sci: Num; tot: Num; pm: Num; ps: Num; pt: Num }
export interface Calc {
  rows: Row[]; cols: Record<string, Col>; A: Avgs; max: Max; bands: Band[]; cuts: CutRes[]; km: number; ks: number;
  mA: string[]; sA: string[]; N: number; itemAvg: { m: Num[]; s: Num[] }; stu: MockStu[];
}

/** 잘못 저장된 환산 비율 글(예: '수학 "1/0"'). 없으면 빈 목록 */
export const badRatios = (conv: { math?: unknown; sci?: unknown } | null | undefined): string[] =>
  ([["수학", conv?.math ?? "1.2"], ["과학", conv?.sci ?? "2/3"]] as [string, unknown][]).filter(([, v]) => !ratioOk(v)).map(([n, v]) => `${n} "${String(v)}"`);

/** 종합 계산(C-01~C-12, C-14). 원본 calc 와 같은 결과(차이 0). 일부러 다름: 환산 비율이 하나라도 잘못되면(0 · 글 · 1/0) 환산 값을 내지 않고 비운다(원본은 0 을 곱한 점수 — 총괄 결정 12-30) */
export function calc(ex: MockExam): Calc {
  const c = ex.config, st = ex.students.filter((s) => s.name);
  const raw = { km: parseRatio(c.conv?.math ?? "1.2"), ks: parseRatio(c.conv?.sci ?? "2/3") }, bad = badRatios(c.conv).length > 0;
  const km = bad ? NaN : raw.km, ks = bad ? NaN : raw.ks; // NaN = 빈 값(표시 · 석차 · 평균이 모두 뺌)
  const mA = c.math.areas, sA = c.sci.areas;
  const areaIdx = (items: MockItem[], area: string) => items.map((it, i) => (it.area === area ? i : -1)).filter((i) => i >= 0);
  const mIdx = mA.map((a) => areaIdx(c.math.items, a)), sIdx = sA.map((a) => areaIdx(c.sci.items, a));
  const areaScore = (vals: Num[], idx: number[]): Num => { const v = idx.map((i) => vals[i]).filter(isNum); return v.length ? v.reduce((x, y) => x + y, 0) : null; };
  const mm = mIdx.map((ix) => ix.reduce((x, i) => x + (Number(c.math.items[i].max) || 0), 0));
  const ms = sIdx.map((ix) => ix.reduce((x, i) => x + (Number(c.sci.items[i].max) || 0), 0));
  const mt0 = mm.reduce((x, y) => x + y, 0), st0 = ms.reduce((x, y) => x + y, 0);
  const max: Max = { m: mm, s: ms, mt: mt0, st: st0, tot: mt0 + st0, cm: mt0 * km, cs: st0 * ks, ct: 0 };
  max.ct = max.cm + max.cs;
  const rows: Row[] = st.map((s) => {
    const m = mIdx.map((ix) => areaScore(s.m, ix)), sc = sIdx.map((ix) => areaScore(s.s, ix));
    const mt = sumOrDash(m), stt = sumOrDash(sc), tot = sumOrDash([mt, stt]);
    const conv = tot === null || bad ? null : (isNum(mt) ? mt * km : 0) + (isNum(stt) ? stt * ks : 0);
    return { name: s.name, center: s.center, grade: s.grade || "", m, s: sc, mt, st: stt, tot, conv, cm: isNum(mt) && !bad ? mt * km : null, cs: isNum(stt) && !bad ? stt * ks : null };
  });
  // 순위·백분위 (백분위 = 석차 / 응시자 수)
  const cols: Record<string, Col> = {};
  const addCol = (key: string, get: (r: Row) => Num) => {
    const v = rows.map(get), rk = rankOf(v), n = v.filter(isNum).length;
    cols[key] = { v, rk, n, pct: rk.map((r) => (r == null ? null : r / n)), avg: avg(v) };
  };
  mA.forEach((_, i) => addCol("m" + i, (r) => r.m[i]));
  sA.forEach((_, i) => addCol("s" + i, (r) => r.s[i]));
  addCol("mt", (r) => r.mt); addCol("st", (r) => r.st); addCol("tot", (r) => r.tot); addCol("conv", (r) => r.conv);
  // 평균 (과목 평균 = 영역 평균의 합, C-10)
  const Am = mA.map((_, i) => cols["m" + i].avg), As = sA.map((_, i) => cols["s" + i].avg);
  const amt = sumOrDash(Am), ast = sumOrDash(As), atot = sumOrDash([amt, ast]);
  const A: Avgs = {
    m: Am, s: As, mt: amt, st: ast, tot: atot,
    cm: isNum(amt) ? amt * km : null, cs: isNum(ast) ? ast * ks : null,
    ct: atot !== null && atot > 0 ? (amt || 0) * km + (ast || 0) * ks : null,
  };
  // 백분위 구간별 환산 평균 (5~10% … 25~30%, C-11)
  const bands: Band[] = [[.05, .10], [.10, .15], [.15, .20], [.20, .25], [.25, .30]].map(([lo, hi]) => {
    const pick = (k: "mt" | "st") => avg(rows.map((r, i) => { const p = cols[k].pct[i]; return p != null && p >= lo - 1e-12 && p < hi - 1e-12 ? r[k] : null; }));
    const am = pick("mt"), as = pick("st");
    return { lo, hi, m: am == null ? null : am * km, s: as == null ? null : as * ks };
  });
  // 커트라인 백분위 (C-12)
  const cuts: CutRes[] = (c.cutoffs || []).map((x) => {
    const pm = isNum(x.math) && !bad ? cutPct(cols.mt.v, x.math / km) : null;
    const ps = isNum(x.sci) && !bad ? cutPct(cols.st.v, x.sci / ks) : null;
    const t = (isNum(x.math) || isNum(x.sci)) ? (x.math || 0) + (x.sci || 0) : null;
    const pt = t != null ? cutPct(cols.conv.v, t) : null;
    return { name: x.name, math: x.math, sci: x.sci, tot: t, pm, ps, pt };
  });
  const itemAvg = { m: c.math.items.map((_, i) => avg(st.map((s) => s.m[i]))), s: c.sci.items.map((_, i) => avg(st.map((s) => s.s[i]))) };
  return { rows, cols, A, max, bands, cuts, ...raw, mA, sA, N: rows.length, itemAvg, stu: st };
}

/** 화면에 적는 '인원' = 점수가 하나라도 있는 학생 수(총괄 결정 12-25 — 백분위의 분모 · 학생 화면과 같은 수). 원본은 응시 줄 수(N)를 적는다 — 일부러 다름(51번 16-4) */
export const scoredN = (k: Calc): number => k.cols.tot.n;
/** 그 학년에서 점수가 하나라도 있는 학생 수(성적표 평균 칩 · 2쪽 안내 줄 — avgList 의 10명 규칙과 같은 수) */
export const gradeScoredN = (k: Calc, g: string): number => k.rows.filter((r) => r.grade === g && isNum(r.tot)).length;

/** 커트라인 백분위: min(1, (커트라인보다 큰 점수 수 + 1) ÷ 응시자 수) */
export function cutPct(vals: Num[], cut: number): Num { const n = vals.filter(isNum); if (!n.length) return null; return Math.min(1, (n.filter((v) => R9(v) > R9(cut)).length + 1) / n.length); }
/** 표시(C-19): 소수 1자리 · ×100 소수 1자리 % · 정수면 정수 */
export const f1 = (v: unknown): string => (isNum(v) ? round1(v).toFixed(1) : "-");
export const fp = (v: unknown, dash = "-"): string => (isNum(v) ? (Math.round(v * 1000 + 1e-9) / 10).toFixed(1) + "%" : dash);
export const fmax = (v: unknown): string => (isNum(v) ? (Number.isInteger(R9(v)) ? String(R9(v)) : f1(v)) : "-");

/** 학년 석차(C-13): 기준 열 점수로 같은 학년(전 센터)끼리 RANK.EQ. 학년 미입력은 null */
export function gradeRank(k: Calc, col: Col): Num[] {
  const out: Num[] = k.rows.map(() => null);
  [...new Set(k.rows.map((r) => r.grade).filter(Boolean))].forEach((g) => {
    const rk = rankOf(k.rows.map((r, i) => (r.grade === g ? col.v[i] : null))); rk.forEach((x, i) => { if (x != null) out[i] = x; });
  });
  return out;
}

/** 성적표 평균 줄 하나. N = 그 평균에 든, 점수가 하나라도 있는 학생 수(scoredN) */
export interface AvgLine { key: string; label: string; A: Avgs; itemAvg: { m: Num[]; s: Num[] }; N: number }
const gradeCache = new WeakMap<Calc, Record<string, Calc>>();
/** 성적표 평균 줄(C-15). mode 'default' = 자기 학년 + 바로 윗학년(10명 미만 학년 뺌, 없으면 전체), 'pick' = sel 에 고른 것(all·학년) */
export function avgList(ex: MockExam, k: Calc, i: number, mode: "default" | "pick", sel: string[]): AvgLine[] {
  const g0 = gradeCache.get(k) ?? {}; gradeCache.set(k, g0);
  const all: AvgLine = { key: "all", label: "전체 평균", A: k.A, itemAvg: k.itemAvg, N: scoredN(k) };
  const gAvg = (g: string): AvgLine | null => {
    if (!g0[g]) g0[g] = calc({ ...ex, students: ex.students.filter((s) => s.name && s.grade === g) });
    const kg = g0[g], n = scoredN(kg); return n >= GRADE_MIN ? { key: g, label: `${g} 평균`, A: kg.A, itemAvg: kg.itemAvg, N: n } : null;
  };
  if (mode === "default") {
    const g = k.rows[i]?.grade, gi = GRADES.indexOf(g);
    if (gi < 0) return [all];
    const out = [gAvg(g), gi + 1 < GRADES.length ? gAvg(GRADES[gi + 1]) : null].filter((x): x is AvgLine => !!x);
    return out.length ? out : [all];
  }
  const out: AvgLine[] = [];
  if (sel.includes("all")) out.push(all);
  GRADES.forEach((g) => { if (sel.includes(g)) { const a = gAvg(g); if (a) out.push(a); } });
  return out.length ? out : [all];
}

/** 문항번호 형식(B-64): '1' 또는 '1-1' */
export const ITEM_NO = /^\d+(-\d+)?$/;
/** 점수 칸 검사(C-21, D-04): 빈칸 → null, 숫자 아님·음수·만점 초과 → 오류 글자. 0.1 단위로 맞춤(numeric(6,1)) */
export function checkScore(raw: unknown, max: number): { ok: true; v: Num } | { ok: false; err: string } {
  if (raw == null || String(raw).trim() === "") return { ok: true, v: null };
  const n = Number(String(raw).trim());
  if (!Number.isFinite(n) || (typeof raw === "string" && /[a-z]/i.test(raw))) return { ok: false, err: "숫자가 아닙니다" }; // "1e1" · "0x10" 은 Number 가 10 · 16 으로 읽는다 — 잘못 친 글자가 점수가 되지 않게
  if (n < 0) return { ok: false, err: "음수입니다" };
  if (R9(n) > R9(max)) return { ok: false, err: `만점(${fmax(max)}) 초과` };
  return { ok: true, v: Math.round(n * 10) / 10 };
}

/** 시험 둘 합계(모의고사 종합성적의 '시험 둘 합계' 보기 — 옛 11월 모의고사 1·2차 합계, 총괄 결정 msg_401469450000).
 *  a = 앞 시험, b = 뒤 시험(차수 차례). ka · kb = 각 시험의 key(응시 줄마다 명부 학생 번호, 보존용 기록 = null → 합계에서 뺌).
 *  두 시험 모두 환산 총점(conv)이 있는 학생만 합계 · 석차(RANK.EQ, 같은 점수 같은 석차)에 든다. 합계 만점 = 두 시험 환산 만점 합(/400 을 박지 않음).
 *  컷 대비 = 학생의 두 시험 평균 − 같은 이름 커트라인의 두 시험 평균(컷 = 수학 + 과학 환산 컷, 원장님 사이트의 셈 — 총괄 결정 12-28). 한 시험에만 있는 커트라인은 빼고 onlyIn 으로 돌려준다. */
export interface PairRow { key: string; ia: number; ib: number; a: Num; b: Num; am: Num; as: Num; bm: Num; bs: Num; sum: number; /** 변화(뒤 − 앞). 두 시험의 환산 만점이 다르면 null */ diff: Num; avg: number; rk: number }
export interface PairCalc { rows: PairRow[]; N: number; onlyA: number; onlyB: number; max: number; /** 두 시험의 환산 만점이 같은가(다르면 변화 · 오른/내린 학생을 셀 수 없음) */ even: boolean; avgA: Num; avgB: Num; avgSum: Num; up: number; down: number; same: number;
  cuts: { name: string; tot: number; over: number }[]; onlyIn: { a: string[]; b: string[] } }
/** 그 줄들만의 평균 · 오른/내린 학생 · 커트라인 이상 수(전체 또는 고른 반). 석차는 바뀌지 않는다 */
export type PairStat = Pick<PairCalc, "N" | "avgA" | "avgB" | "avgSum" | "up" | "down" | "same" | "cuts">;
export function pairStat(rows: PairRow[], cuts: { name: string; tot: number }[]): PairStat {
  const n = (f: (r: PairRow) => boolean) => rows.filter(f).length;
  return { N: rows.length, avgA: avg(rows.map((r) => r.a)), avgB: avg(rows.map((r) => r.b)), avgSum: avg(rows.map((r) => r.sum)),
    up: n((r) => isNum(r.diff) && R9(r.diff) > 0), down: n((r) => isNum(r.diff) && R9(r.diff) < 0), same: n((r) => isNum(r.diff) && R9(r.diff) === 0),
    cuts: cuts.map((c) => ({ name: c.name, tot: c.tot, over: n((r) => R9(r.avg) >= R9(c.tot)) })) };
}
export function pairCalc(a: Calc, b: Calc, ka: (string | null)[], kb: (string | null)[]): PairCalc {
  const ib = new Map<string, number>();
  kb.forEach((k, i) => { if (k && isNum(b.rows[i]?.conv)) ib.set(k, i); });
  // 만점이 다른 두 시험은 점수를 그대로 뺄 수 없다: 둘 다 90% 인 학생이 180.0 → 168.0 '내린 학생'이 된다
  const even = R9(a.max.ct) === R9(b.max.ct);
  const seenA = new Set<string>(), base: Omit<PairRow, "rk">[] = [];
  ka.forEach((k, i) => {
    const ra = a.rows[i];
    if (!k || !ra || !isNum(ra.conv)) return;
    seenA.add(k);
    const j = ib.get(k);
    if (j === undefined) return;
    const rb = b.rows[j], x = ra.conv, y = rb.conv as number;
    base.push({ key: k, ia: i, ib: j, a: x, b: y, am: ra.cm, as: ra.cs, bm: rb.cm, bs: rb.cs, sum: x + y, diff: even ? y - x : null, avg: (x + y) / 2 });
  });
  const rk = rankOf(base.map((r) => r.sum));
  const rows = base.map((r, i) => ({ ...r, rk: rk[i] as number })).sort((x, y) => x.rk - y.rk);
  const cutsA = a.cuts.filter((c) => isNum(c.tot)), cutsB = b.cuts.filter((c) => isNum(c.tot));
  const cuts = cutsB.flatMap((c) => { const x = cutsA.find((y) => y.name === c.name); return x ? [{ name: c.name, tot: ((x.tot as number) + (c.tot as number)) / 2 }] : []; });
  const lone = (from: Calc["cuts"], other: Calc["cuts"]) => from.filter((c) => !other.some((x) => x.name === c.name)).map((c) => c.name);
  return {
    rows, ...pairStat(rows, cuts), onlyA: [...seenA].filter((k) => !ib.has(k)).length, onlyB: [...ib.keys()].filter((k) => !seenA.has(k)).length, max: a.max.ct + b.max.ct, even,
    onlyIn: { a: lone(cutsA, cutsB), b: lone(cutsB, cutsA) },
  };
}
/** 0 은 아닌데 소수 한 자리로 적으면 0.0 이 되는 차이 */
const tiny = (v: number): boolean => R9(v) !== 0 && round1(Math.abs(v)) === 0;
/** 커트라인과의 차이 글: 딱 같으면 '0.0', 0.0 으로 보이지만 같지 않으면 말로(실전특강 안전선 차이와 같은 글) — '커트라인 이상' 학생 수와 어긋나 보이지 않게 */
export const cutGap = (v: number): string => (R9(v) === 0 ? "0.0" : tiny(v) ? (v > 0 ? "0.1 미만 넘음" : "0.1 미만 모자람") : sign1(v));
/** 앞 시험보다 오르내린 점수: ▲ 오름 · ▼ 내림(빼기 표가 안 봄의 - 와 헷갈리지 않게). 0.0 으로 보이지만 같지 않으면 말로 — '오른 · 내린 학생' 수와 어긋나 보이지 않게 */
export const upDown = (v: number): string => (R9(v) === 0 ? "0.0" : tiny(v) ? (v > 0 ? "0.1 미만 오름" : "0.1 미만 내림") : `${v > 0 ? "▲" : "▼"}${f1(Math.abs(v))}`);
/** 위 두 차이의 엑셀 칸 꼴: 보통 0.0, 0.0 으로 보이는 차이는 0 이 아닌 것이 보일 때까지 자리를 늘린다(숫자 칸 그대로) */
export function gapFmt(v: number): string {
  let d = 1;
  if (tiny(v)) while (d < 9 && Number(Math.abs(v).toFixed(d)) === 0) d++;
  return `0.${"0".repeat(d)}`;
}
/** 성적표 한 줄 판정: 값이 있는 합격 안전선 가운데 넘은 곳(환산 총점과 수학 환산을 둘 다 — 커트라인 표 안내 글과 같은 뜻). 다른 판정처럼 원래 값(R9)으로 견준다.
 *  near = 종이의 한 자리 값으로는 넘은 것으로 보이지만 실제로는 0.1점 미만 모자란 곳(149.96 이 150.0 으로 보임) — 글로 알린다(총괄 결정 12-30) */
export function cutsPassed(k: Calc, i: number): { all: number; over: number; near: number } {
  const { conv, cm } = k.rows[i], cuts = k.cuts.filter((c) => isNum(c.tot));
  const pass = (v: (x: number) => number) => (c: CutRes): boolean => isNum(conv) && v(conv) >= v(c.tot as number) && (!isNum(c.math) || (isNum(cm) && v(cm) >= v(c.math)));
  const over = cuts.filter(pass(R9)).length;
  return { all: cuts.length, over, near: cuts.filter(pass(round1)).length - over };
}
