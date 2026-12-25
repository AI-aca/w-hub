// 일일보고서 계산 대조(D-1): 옛 운영실 시트가 숫자를 내던 방식을 그대로 옮긴 비교 함수(sheet)와 W-HUB 계산 파일(lib/daily_calc.ts)을
// 무작위 가상 자료로 비교해 차이 0 인지 본다. DB 가 필요 없다. 자료는 모두 지어낸 것(이름·학교 없음 — 계산에 쓰지 않는 칸).
//   시트 방식(대조표 65번 2절, 8월·12월 파일 수식으로 확인):
//     하루 탭  전일 = 앞 탭의 당일을 손으로 옮겨 적음(학생수 보정이 있으면 그 숫자를 적음) · 변화 = COUNTIFS(구분, 유형) · 당일 = 전일 + 신규 − 퇴원
//              진단수 = COUNTIF(진단) · 진단비 = 진단수 × 20000 · 가등록생수 = COUNTIF(가등록)
//     월 총계  전월 말일 = 그 달 첫 탭의 전일 · 변화 = 그 달 줄을 COUNTIFS · 당월 = 전월 말일 + 변화 · 수강료 = SUMIF(유형, IN/OUT)
//     주간 변화 요일 칸 = 그 날 탭의 변화 · 주 끝 학생수 = 그 주 마지막 탭의 당일
//   탭은 기록이 있는 날과 무작위 영업일(월~토)에 만든다(쉬는 날은 탭 없음). 일요일에 줄이 있으면 그 날도 탭.
//   지운 줄은 시트에 없는 줄로 본다. 시작 기준값보다 앞 날짜 줄은 시트에 없다(W-HUB 는 학생수 칸을 비우고 변화만 셈).
//   씨앗은 SEEDS(같은 씨앗 = 같은 자료). 건수는 DAILY_CALC_CASES(기본 씨앗당 340건, 세 씨앗 합 1,020건).
import { deepStrictEqual, ok, strictEqual, throws } from "node:assert";
import { addDays, type Baseline, COURSES, type Counts, type Course, DailyCalc, daysBetween, type Entry, type Expense, type Kind, monthOf, type Report, weekday, weekOf }
  from "../../supabase/functions/api/lib/daily_calc.ts";

const SEEDS = [20261214, 106, 4096];
const CASES = Number(Deno.env.get("DAILY_CALC_CASES") ?? 340);

function rng(seed: number) { // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const C3 = (r: number, s: number, p: number): Counts => ({ regular: r, special: s, separate: p, total: r + s + p });

// ── 시트 방식 ────────────────────────────────────────────────────────────
interface Tab { day: string; prev: Counts; inc: Counts; dec: Counts; cur: Counts; diag: number; diagFee: number; pre: number }
function countifs(rows: Entry[], kind: Kind): Counts {
  const c = C3(0, 0, 0);
  for (const e of rows) if (e.kind === kind) { c[e.course!]++; c.total++; }
  return c;
}
/** 시트 한 권: 탭 목록과 "그 날 끝에 다음 탭이 옮겨 적을 숫자"(sheetEnd) */
function sheet(bases: Baseline[], rows: Entry[], tabDays: string[], end: string) {
  const byDay = new Map<string, Entry[]>();
  for (const e of rows) if (!e.deleted) (byDay.get(e.day) ?? byDay.set(e.day, []).get(e.day)!).push(e);
  const sorted = [...bases].sort((a, b) => a.day.localeCompare(b.day));
  const start = sorted[0].day;
  const tabs: Tab[] = [];
  let lastTab: Tab | null = null;
  // 다음 탭이 '전일' 칸에 손으로 적을 숫자: 앞 탭 이후(앞 탭 날 포함)에 보정이 있으면 가장 늦은 보정, 없으면 앞 탭의 당일
  const typedPrev = (before: string): Counts => {
    const lo = lastTab ? lastTab.day : "0000-00-00";
    const fix = sorted.filter((b) => b.day >= lo && b.day < before).at(-1);
    if (fix) return C3(fix.regular, fix.special, fix.separate);
    return { ...lastTab!.cur };
  };
  const ends = new Map<string, Counts>(); // 탭이 없는 날 포함, 날마다 '그 날 끝'(= 다음 날 탭이 적을 숫자)
  const last = [end, ...tabDays, ...bases.map((b) => b.day)].sort().at(-1)!;
  const tabSet = new Set(tabDays.filter((d) => d > start));
  for (const d of daysBetween(start, addDays(last, 1))) {
    if (tabSet.has(d)) {
      const mine = byDay.get(d) ?? [];
      const prev = typedPrev(d);
      const inc = countifs(mine, "in"), dec = countifs(mine, "out");
      const cur = C3(prev.regular + inc.regular - dec.regular, prev.special + inc.special - dec.special, prev.separate + inc.separate - dec.separate);
      const diag = mine.filter((e) => e.kind === "diag").length;
      const t: Tab = { day: d, prev, inc, dec, cur, diag, diagFee: diag * 20000, pre: mine.filter((e) => e.kind === "pre").length };
      tabs.push(t);
      lastTab = t;
    }
    ends.set(d, typedPrev(addDays(d, 1)));
  }
  return { tabs, sheetEnd: (d: string) => ends.get(d) ?? null, start };
}
/** 월 총계·주간 변화(시트 수식 그대로): 기간 첫 탭의 전일 + 그 기간 줄 COUNTIFS */
function sheetRange(tabs: Tab[], rows: Entry[], from: string, to: string) {
  const inside = tabs.filter((t) => t.day >= from && t.day <= to);
  const mine = rows.filter((e) => !e.deleted && e.day >= from && e.day <= to);
  const inc = countifs(mine, "in"), dec = countifs(mine, "out");
  const sumif = (kind: Kind) => {
    const c = C3(0, 0, 0);
    for (const e of mine) if (e.kind === kind) { c[e.course!] += e.amount ?? 0; c.total += e.amount ?? 0; }
    return c;
  };
  const head = inside[0]?.prev ?? null;
  const cur = head && C3(head.regular + inc.regular - dec.regular, head.special + inc.special - dec.special, head.separate + inc.separate - dec.separate);
  const diag = mine.filter((e) => e.kind === "diag").length;
  return { head, inc, dec, cur, feeIn: sumif("in"), feeOut: sumif("out"), diag, diagFee: diag * 20000, pre: mine.filter((e) => e.kind === "pre").length, inside };
}

// ── 가상 자료 ────────────────────────────────────────────────────────────
const KINDS: [Kind, number][] = [["in", 0.33], ["out", 0.32], ["diag", 0.21], ["pre", 0.14]]; // 옛 시트 1년 구분 비율과 비슷하게
const FEES = [210000, 300000, 330000, 360000, 400000, 500000, 700000];
function makeCase(r: () => number) {
  const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
  const pick = <T>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const start = addDays("2025-01-01", int(0, 1000)); // 시작 기준값 날(그 날 끝)
  const span = int(1, 150);
  const end = addDays(start, span);
  const bases: Baseline[] = [{ day: start, regular: int(0, 400), special: int(0, 80), separate: int(0, 60) }];
  for (let i = int(0, 2); i > 0; i--) { // 학생수 보정 0~2번
    const d = addDays(start, int(1, span));
    if (!bases.some((b) => b.day === d)) bases.push({ day: d, regular: int(0, 400), special: int(0, 80), separate: int(0, 60) });
  }
  const rows: Entry[] = [];
  const tabDays: string[] = [];
  const kindOf = () => { let x = r(); for (const [k, p] of KINDS) { if ((x -= p) < 0) return k; } return "pre" as Kind; };
  const from = r() < 0.15 ? addDays(start, -int(1, 10)) : addDays(start, 1); // 가끔 기준값보다 앞 날짜 줄
  for (const d of daysBetween(from, end)) {
    const sunday = weekday(d) === 0;
    const open = sunday ? r() < 0.05 : r() < 0.88;
    if (!open) continue;
    const n = r() < 0.03 ? int(40, 101) : r() < 0.12 ? 0 : int(0, 16);
    for (let i = 0; i < n; i++) {
      const kind = kindOf();
      const course: Course | null = kind === "diag" ? null : pick(COURSES);
      const amount = kind === "pre" ? null : kind === "diag" ? 20000 : r() < 0.02 ? null : pick(FEES);
      rows.push({ day: d, kind, course, amount, deleted: r() < 0.05 });
    }
    if (d > start) tabDays.push(d);
  }
  const expenses: Expense[] = [];
  for (const d of tabDays) for (let i = r() < 0.7 ? int(1, 4) : 0; i > 0; i--) expenses.push({ day: d, amount: int(1, 3000) * 100, deleted: r() < 0.05 });
  return { bases, rows, tabDays, expenses, start, end };
}

const sumExp = (xs: Expense[], from: string, to: string) => xs.filter((x) => !x.deleted && x.day >= from && x.day <= to).reduce((s, x) => s + x.amount, 0);

// ── 대조 ────────────────────────────────────────────────────────────────
for (const seed of SEEDS) {
  Deno.test(`시트 방식과 차이 0 — 씨앗 ${seed}, ${CASES}건(하루·주·달, 보정·달/주 걸침·일요일·지운 줄·빈 날·기준값 앞 날짜)`, () => {
    const r = rng(seed);
    let checkedDays = 0, checkedRanges = 0;
    for (let k = 0; k < CASES; k++) {
      const c = makeCase(r);
      const calc = new DailyCalc(c.bases, c.rows, c.expenses);
      const s = sheet(c.bases, c.rows, c.tabDays, c.end);
      const fixes = new Set(c.bases.map((b) => b.day));
      const where = `씨앗 ${seed} 건 ${k}`;
      // 하루 탭
      for (const t of s.tabs) {
        const w = calc.day(t.day);
        deepStrictEqual(w.prev, t.prev, `${where} ${t.day} 전일`);
        deepStrictEqual(w.inc, t.inc, `${where} ${t.day} 신규`);
        deepStrictEqual(w.dec, t.dec, `${where} ${t.day} 퇴원`);
        strictEqual(w.diag, t.diag, `${where} ${t.day} 진단수`);
        strictEqual(w.diagFee, t.diagFee, `${where} ${t.day} 진단비`);
        strictEqual(w.pre, t.pre, `${where} ${t.day} 가등록`);
        if (fixes.has(t.day)) { // 보정한 날: 시트는 다음 탭 전일에 적고, W-HUB 는 그 날 끝을 보정값으로 보이고 차이를 adjust 로 드러냄
          deepStrictEqual(w.cur, calc.countsAt(t.day));
          const b = c.bases.find((x) => x.day === t.day)!;
          deepStrictEqual(w.cur, C3(b.regular, b.special, b.separate), `${where} ${t.day} 보정값`);
          for (const f of COURSES) strictEqual(w.adjust![f], w.cur![f] - t.cur[f], `${where} ${t.day} 보정 차이`);
        } else {
          deepStrictEqual(w.cur, t.cur, `${where} ${t.day} 당일`);
          deepStrictEqual(w.adjust, C3(0, 0, 0), `${where} ${t.day} 보정 없음`);
        }
        checkedDays++;
      }
      // 날마다 끝 학생수 = 다음 탭이 옮겨 적을 숫자(탭 없는 쉬는 날 포함)
      for (const d of daysBetween(s.start, c.end)) deepStrictEqual(calc.countsAt(d), s.sheetEnd(d), `${where} ${d} 끝 학생수`);
      // 기준값보다 앞 날짜: 학생수는 비우고 변화는 센다
      const before = c.rows.filter((e) => e.day < s.start && !e.deleted);
      if (before.length) {
        const w = calc.day(before[0].day);
        strictEqual(w.prev, null); strictEqual(w.cur, null); strictEqual(w.adjust, null);
        deepStrictEqual(w.inc, countifs(before.filter((e) => e.day === before[0].day), "in"));
      }
      // 주(월~일)·달
      const anchors = new Set<string>();
      for (const d of daysBetween(s.start, c.end)) { anchors.add(weekOf(d).from); anchors.add(monthOf(d).from); }
      for (const a of anchors) {
        for (const [kind, rg] of [["주", weekOf(a)], ["달", monthOf(a)]] as const) {
          if (kind === "주" && rg.from !== a) continue;
          if (kind === "달" && rg.from !== a) continue;
          const sr = sheetRange(s.tabs, c.rows, rg.from, rg.to);
          const wr = kind === "주" ? calc.week(a) : calc.month(a);
          const R = wr.report, tag = `${where} ${kind} ${rg.from}`;
          deepStrictEqual([R.from, R.to], [rg.from, rg.to], tag);
          deepStrictEqual(R.inc, sr.inc, `${tag} 신규`); deepStrictEqual(R.dec, sr.dec, `${tag} 퇴원`);
          deepStrictEqual(R.feeIn, sr.feeIn, `${tag} 수강료 IN`); deepStrictEqual(R.feeOut, sr.feeOut, `${tag} 수강료 OUT`);
          strictEqual(R.diag, sr.diag, `${tag} 진단`); strictEqual(R.diagFee, sr.diagFee, `${tag} 진단비`); strictEqual(R.pre, sr.pre, `${tag} 가등록`);
          strictEqual(R.expense, sumExp(c.expenses, rg.from, rg.to), `${tag} 비용`);
          if (rg.from > s.start) deepStrictEqual(R.prev, s.sheetEnd(addDays(rg.from, -1)), `${tag} 기간 첫날 전일`);
          if (rg.to >= s.start && rg.to <= c.end) deepStrictEqual(R.cur, s.sheetEnd(rg.to), `${tag} 기간 끝 학생수`);
          const fixIn = c.bases.some((b) => b.day >= rg.from && b.day <= rg.to);
          if (rg.from > s.start && rg.to <= c.end && sr.head) {
            if (!fixIn && !c.bases.some((b) => b.day >= addDays(rg.from, -1) && b.day < sr.inside[0].day)) {
              // 보정 없는 기간: 시트 수식(첫 탭 전일 + 변화)과 같다
              deepStrictEqual(R.prev, sr.head, `${tag} 첫 탭 전일`);
              deepStrictEqual(R.cur, sr.cur, `${tag} 시트 당월`);
              deepStrictEqual(R.adjust, C3(0, 0, 0), `${tag} 보정 없음`);
            }
          }
          if (R.prev && R.cur) for (const f of [...COURSES, "total"] as const) strictEqual(R.prev[f] + R.change[f] + R.adjust![f], R.cur[f], `${tag} 전일+변화+보정=당일`);
          // 날마다 표(주별 요일·월별 날짜별) = 하루 보고와 같고, 합이 기간 보고와 같다
          const sumDays = (f: "inc" | "dec" | "feeIn" | "feeOut") => wr.days.reduce((acc, d) => C3(acc.regular + d[f].regular, acc.special + d[f].special, acc.separate + d[f].separate), C3(0, 0, 0));
          deepStrictEqual(sumDays("inc"), R.inc, `${tag} 날마다 합 신규`); deepStrictEqual(sumDays("dec"), R.dec, `${tag} 날마다 합 퇴원`);
          deepStrictEqual(sumDays("feeIn"), R.feeIn); deepStrictEqual(sumDays("feeOut"), R.feeOut);
          strictEqual(wr.days.length, daysBetween(rg.from, rg.to).length);
          for (const d of wr.days) deepStrictEqual(d, calc.day(d.from), `${tag} ${d.from} 날마다 = 하루`);
          checkedRanges++;
        }
      }
    }
    ok(checkedDays > CASES * 10, `하루 탭 대조가 너무 적음: ${checkedDays}`);
    ok(checkedRanges > CASES, `기간 대조가 너무 적음: ${checkedRanges}`);
    console.log(`  씨앗 ${seed}: 하루 탭 ${checkedDays}개 · 주/달 ${checkedRanges}개 차이 0`);
  });
}

// ── 경계 ────────────────────────────────────────────────────────────────
const B0: Baseline = { day: "2026-11-28", regular: 250, special: 50, separate: 30 };
const E = (day: string, kind: Kind, course: Course | null, amount: number | null = null, deleted = false): Entry => ({ day, kind, course, amount, deleted });

Deno.test("주 = 월요일 시작·일요일 끝, 달을 걸친 주는 자르지 않음, 달은 1일~말일(윤년 2월)", () => {
  deepStrictEqual(weekOf("2026-12-10"), { from: "2026-12-07", to: "2026-12-13" });
  deepStrictEqual(weekOf("2026-12-13"), { from: "2026-12-07", to: "2026-12-13" }); // 일요일은 그 앞 월요일의 주
  deepStrictEqual(weekOf("2026-12-07"), { from: "2026-12-07", to: "2026-12-13" });
  deepStrictEqual(weekOf("2026-12-02"), { from: "2026-11-30", to: "2026-12-06" });
  deepStrictEqual(monthOf("2028-02-10"), { from: "2028-02-01", to: "2028-02-29" });
  deepStrictEqual(monthOf("2026-12-31"), { from: "2026-12-01", to: "2026-12-31" });
  strictEqual(addDays("2026-12-31", 1), "2027-01-01");
  deepStrictEqual(daysBetween("2026-12-30", "2027-01-02"), ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  deepStrictEqual(daysBetween("2026-12-02", "2026-12-01"), []);
});

Deno.test("달을 걸친 주·일요일 줄: 11/30(월)~12/6(일) 주에 11월 줄·12월 줄·일요일 줄이 모두 들어감", () => {
  const calc = new DailyCalc([B0], [
    E("2026-11-30", "in", "regular", 330000), E("2026-12-01", "out", "regular", 330000), E("2026-12-01", "out", "special", 300000),
    E("2026-12-06", "in", "separate", 500000), E("2026-12-07", "in", "regular", 330000),
  ]);
  const w = calc.week("2026-12-03");
  deepStrictEqual([w.report.from, w.report.to], ["2026-11-30", "2026-12-06"]);
  deepStrictEqual(w.report.prev, C3(250, 50, 30)); // 11/29(일) 끝 = 11/28 기준값 그대로
  deepStrictEqual(w.report.inc, C3(1, 0, 1)); deepStrictEqual(w.report.dec, C3(1, 1, 0));
  deepStrictEqual(w.report.cur, C3(250, 49, 31));
  deepStrictEqual(w.report.feeNet, C3(0, -300000, 500000));
  deepStrictEqual(w.days.map((d) => d.from), daysBetween("2026-11-30", "2026-12-06"));
  deepStrictEqual(w.days[6].inc, C3(0, 0, 1)); // 일요일 열
  const nov = calc.month("2026-11-15"), dec = calc.month("2026-12-15");
  deepStrictEqual(nov.report.cur, C3(251, 50, 30)); deepStrictEqual(dec.report.prev, nov.report.cur); // 전월 말일 = 앞 달 끝
  deepStrictEqual(dec.report.cur, C3(251, 49, 31));
});

Deno.test("줄 0개인 날·쉬는 날: 변화 0, 전일 = 당일, 기록 없음 표시", () => {
  const calc = new DailyCalc([B0], [E("2026-12-01", "in", "regular")]);
  const d = calc.day("2026-12-05");
  deepStrictEqual(d.prev, C3(251, 50, 30)); deepStrictEqual(d.cur, d.prev);
  deepStrictEqual(d.change, C3(0, 0, 0)); strictEqual(d.hasRecords, false);
  strictEqual(calc.day("2026-12-01").hasRecords, true);
  strictEqual(new DailyCalc([B0], [], [{ day: "2026-12-05", amount: 105000 }]).day("2026-12-05").hasRecords, true); // 비용만 있는 날
});

Deno.test("지운 줄·지운 비용은 어디에도 안 들어감", () => {
  const calc = new DailyCalc([B0], [E("2026-12-01", "in", "regular", 330000, true), E("2026-12-01", "diag", null, 20000, true), E("2026-12-01", "pre", "special", null, true)],
    [{ day: "2026-12-01", amount: 9000, deleted: true }]);
  const d = calc.day("2026-12-01");
  deepStrictEqual(d.inc, C3(0, 0, 0)); strictEqual(d.diag, 0); strictEqual(d.pre, 0); strictEqual(d.expense, 0); strictEqual(d.hasRecords, false);
  deepStrictEqual(d.cur, C3(250, 50, 30));
});

Deno.test("보정(기준값 여러 개): 그 날 끝이 보정값, 차이는 adjust, 뒤 날짜는 보정값에서 이어 셈, 앞 날짜는 그대로", () => {
  const fix: Baseline = { day: "2026-12-03", regular: 240, special: 50, separate: 30 };
  const calc = new DailyCalc([fix, B0], [E("2026-12-01", "in", "regular"), E("2026-12-03", "out", "regular"), E("2026-12-04", "in", "regular")]); // 순서 섞어 넣어도 됨
  deepStrictEqual(calc.countsAt("2026-12-02"), C3(251, 50, 30));
  const d3 = calc.day("2026-12-03");
  deepStrictEqual(d3.prev, C3(251, 50, 30)); deepStrictEqual(d3.change, C3(-1, 0, 0)); deepStrictEqual(d3.cur, C3(240, 50, 30));
  deepStrictEqual(d3.adjust, C3(-10, 0, 0)); deepStrictEqual(d3.baselineDays, ["2026-12-03"]);
  deepStrictEqual(calc.day("2026-12-04").cur, C3(241, 50, 30));
  const m = calc.month("2026-12-20");
  deepStrictEqual(m.report.prev, C3(250, 50, 30)); deepStrictEqual(m.report.change, C3(1, 0, 0));
  deepStrictEqual(m.report.cur, C3(241, 50, 30)); deepStrictEqual(m.report.adjust, C3(-10, 0, 0)); deepStrictEqual(m.report.baselineDays, ["2026-12-03"]);
});

Deno.test("시작 기준값보다 앞 날짜: 학생수는 비우고(null) 변화·진단·가등록은 셈, 기준값 날은 전일 없이 당일만", () => {
  const calc = new DailyCalc([B0], [E("2026-11-20", "in", "regular"), E("2026-11-20", "diag", null, 0), E("2026-11-20", "pre", "regular")]);
  const d = calc.day("2026-11-20");
  strictEqual(d.prev, null); strictEqual(d.cur, null); strictEqual(d.adjust, null);
  deepStrictEqual(d.inc, C3(1, 0, 0)); strictEqual(d.diag, 1); strictEqual(d.pre, 1);
  const b = calc.day("2026-11-28");
  strictEqual(b.prev, null); deepStrictEqual(b.cur, C3(250, 50, 30)); strictEqual(b.adjust, null);
  const m = calc.month("2026-11-01");
  strictEqual(m.report.prev, null); deepStrictEqual(m.report.cur, C3(250, 50, 30));
  strictEqual(new DailyCalc([], [E("2026-12-01", "in", "regular")]).day("2026-12-01").cur, null); // 기준값이 하나도 없음
});

Deno.test("진단비 = 줄마다 넣은 금액의 합(무료 0원·할인 금액 반영 — 시트의 '건수 × 2만'과 일부러 다름), 가등록·진단은 학생수에 안 들어감", () => {
  const calc = new DailyCalc([B0], [E("2026-12-01", "diag", null, 20000), E("2026-12-01", "diag", null, 0), E("2026-12-01", "diag", null, 10000),
    E("2026-12-01", "diag", null, null), E("2026-12-01", "pre", "regular"), E("2026-12-01", "pre", "special")]);
  const d = calc.day("2026-12-01");
  strictEqual(d.diag, 4); strictEqual(d.diagFee, 30000); strictEqual(d.pre, 2);
  deepStrictEqual(d.change, C3(0, 0, 0)); deepStrictEqual(d.cur, C3(250, 50, 30));
});

Deno.test("수강료 가감액: 신규 및 재등록 = IN, 퇴원 및 휴원 = OUT, 계 = IN − OUT(유형별), 금액 빈칸은 0", () => {
  const calc = new DailyCalc([B0], [E("2026-12-01", "in", "regular", 330000), E("2026-12-02", "in", "regular", null), E("2026-12-02", "out", "special", 300000),
    E("2026-12-03", "out", "regular", 360000)]);
  const m = calc.month("2026-12-01").report;
  deepStrictEqual(m.feeIn, C3(330000, 0, 0)); deepStrictEqual(m.feeOut, C3(360000, 300000, 0)); deepStrictEqual(m.feeNet, C3(-30000, -300000, 0));
});

Deno.test("잘못된 자료는 던짐: 없는 날짜·거꾸로 기간·같은 날 기준값 둘·음수 기준값·진단에 유형·유형 없는 신규", () => {
  throws(() => new DailyCalc([B0], [E("2026-02-30", "in", "regular")]), /없는 날짜/);
  throws(() => new DailyCalc([B0], [E("2026/12/01", "in", "regular")]), /날짜/);
  throws(() => new DailyCalc([B0, { ...B0 }], []), /같은 날 기준값/);
  throws(() => new DailyCalc([{ ...B0, regular: -1 }], []), /기준값 숫자/);
  throws(() => new DailyCalc([B0], [E("2026-12-01", "diag", "regular")]), /진단 줄/);
  throws(() => new DailyCalc([B0], [E("2026-12-01", "in", null)]), /유형이 없는/);
  throws(() => new DailyCalc([B0], [E("2026-12-01", "zz" as Kind, "regular")]), /모르는 구분/);
  const calc = new DailyCalc([B0], []);
  throws(() => calc.report("2026-12-05", "2026-12-01"), /거꾸로/);
  throws(() => calc.countsAt("12-01"), /날짜/);
});

Deno.test("금액도 검사(검수 #5): 0 이상 안전한 정수가 아니면 던짐 — 글자·소수·음수·NaN·넘침, 비용 금액 없음", () => {
  for (const bad of ["330000", 0.5, -1, NaN, Infinity, 2 ** 53]) {
    throws(() => new DailyCalc([B0], [E("2026-12-01", "in", "regular", bad as number)]), /금액이 잘못됨/, String(bad));
    throws(() => new DailyCalc([B0], [], [{ day: "2026-12-01", amount: bad as number }]), /금액이 잘못됨/, `비용 ${bad}`);
  }
  throws(() => new DailyCalc([B0], [], [{ day: "2026-12-01" } as Expense]), /금액이 잘못됨/, "비용 금액 없음");
  deepStrictEqual(new DailyCalc([B0], [E("2026-12-01", "in", "regular", null), E("2026-12-01", "diag", null, 0)]).day("2026-12-01").feeIn.regular, 0, "빈칸·0 은 됨");
});

Deno.test("결과를 고쳐도 계산기 속 숫자는 그대로(검수 #3): daily·day·report·week·month 결과의 속 객체를 고친 뒤 다시 계산해도 같은 값", () => {
  const calc = new DailyCalc([B0, { day: "2026-12-03", regular: 260, special: 50, separate: 30 }],
    [E("2026-12-01", "in", "regular", 300000), E("2026-12-02", "out", "special", 100000), E("2026-12-04", "in", "separate", 1000)], [{ day: "2026-12-02", amount: 5000 }]);
  const snap = () => JSON.stringify([calc.daily("2026-11-30", "2026-12-06"), calc.day("2026-12-02"), calc.report("2026-12-01", "2026-12-31"), calc.week("2026-12-02"), calc.month("2026-12-02"), calc.countsAt("2026-12-05")]);
  const before = snap();
  const spoil = (r: Report) => { for (const k of ["prev", "cur", "inc", "dec", "change", "adjust", "feeIn", "feeOut", "feeNet"] as const) { const c = r[k]; if (c) { c.regular = 999; c.total = -1; } } r.baselineDays.push("x"); };
  calc.daily("2026-11-30", "2026-12-06").forEach(spoil);
  spoil(calc.day("2026-12-02")); spoil(calc.report("2026-12-01", "2026-12-31"));
  const w = calc.week("2026-12-02"); spoil(w.report); w.days.forEach(spoil);
  const m = calc.month("2026-12-02"); spoil(m.report); m.days.forEach(spoil);
  const c = calc.countsAt("2026-12-05")!; c.regular = 999;
  strictEqual(snap(), before);
});

Deno.test("규모: 1년 2,000줄 + 날마다 비용, 일·주·달 보고 1년치를 모두 내도 빠름(참고 시간 출력)", () => {
  const r = rng(7);
  const rows: Entry[] = [];
  for (const d of daysBetween("2026-01-01", "2026-12-31")) if (weekday(d) !== 0) for (let i = Math.floor(r() * 13); i > 0; i--) {
    const kind = KINDS[Math.floor(r() * 4)][0];
    rows.push({ day: d, kind, course: kind === "diag" ? null : COURSES[Math.floor(r() * 3)], amount: kind === "pre" ? null : 330000 });
  }
  const t0 = performance.now();
  const calc = new DailyCalc([{ day: "2025-12-31", regular: 300, special: 10, separate: 20 }], rows,
    daysBetween("2026-01-01", "2026-12-31").map((day) => ({ day, amount: 50000 })));
  for (const d of daysBetween("2026-01-01", "2026-12-31")) calc.day(d);
  for (let m = 1; m <= 12; m++) calc.month(`2026-${String(m).padStart(2, "0")}-01`);
  for (let d = "2026-01-05"; d <= "2026-12-31"; d = addDays(d, 7)) calc.week(d);
  const ms = performance.now() - t0;
  console.log(`  줄 ${rows.length}개: 1년치 하루 365 + 달 12 + 주 52 보고 ${ms.toFixed(0)}ms`);
  ok(rows.length > 1500);
  ok(ms < 3000, `너무 느림 ${ms}ms`);
});

Deno.test("손셈: 학생수가 0명까지 내려간 날 · 달을 걸친 주에 보정이 낀 때 — 주 합 = 요일 합, 이 달 끝 = 다음 달 시작 전", () => {
  // 11/28 끝 2·1·0 → 11/30(월) 정규 퇴원 2 → 0·1·0 → 12/1 특강 퇴원 1 → 0·0·0(0명) → 12/2 보정 5·0·1 → 12/4 정규 신규 1 → 6·0·1
  const calc = new DailyCalc([{ day: "2026-11-28", regular: 2, special: 1, separate: 0 }, { day: "2026-12-02", regular: 5, special: 0, separate: 1 }], [
    E("2026-11-30", "out", "regular"), E("2026-11-30", "out", "regular"), E("2026-12-01", "out", "special"), E("2026-12-04", "in", "regular"),
  ]);
  const w = calc.week("2026-12-01"), sum = (f: (r: Report) => number) => w.days.reduce((a, d) => a + f(d), 0);
  deepStrictEqual(w.days.map((d) => d.cur?.total), [1, 0, 6, 6, 7, 7, 7]);
  deepStrictEqual([w.report.prev, w.report.inc, w.report.dec, w.report.change, w.report.cur, w.report.adjust], [C3(2, 1, 0), C3(1, 0, 0), C3(2, 1, 0), C3(-1, -1, 0), C3(6, 0, 1), C3(5, 0, 1)]);
  deepStrictEqual([sum((d) => d.inc.total), sum((d) => d.dec.total), sum((d) => d.change.total)], [w.report.inc.total, w.report.dec.total, w.report.change.total]);
  const nov = calc.month("2026-11-30").report, dec = calc.month("2026-12-01").report;
  deepStrictEqual([nov.cur, dec.prev, dec.cur, dec.dec.total], [C3(0, 1, 0), C3(0, 1, 0), C3(6, 0, 1), 1]);
});
