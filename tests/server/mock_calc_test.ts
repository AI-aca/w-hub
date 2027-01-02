// 4-B 계산 대조: 원본 wmock 계산 함수(그대로 떼어 온 wmock/calc_original.js)와 W-HUB 계산 파일(lib/mock_calc.ts)을
// 무작위 자료로 비교해 차이 0 인지 본다. DB 가 필요 없다.
//   자료: 영역 수 1~10 · 문항 수 0~45 · 영역 밖 문항 · 배점 0·0.5·소수 · 미응시(빈칸) · 0점 · 소수 점수 · 동점 · 한 과목만 응시 ·
//         이름 없는 줄 · 학년 섞임(한 학년 10명 넘김 포함) · 환산 비율 1.2·2/3 외 임의 소수·분수·잘못된 글자 · 커트라인 빈칸/한쪽만.
//   씨앗(seed)은 아래 SEEDS 에 적어 둔다(같은 씨앗 = 같은 자료). 건수는 MOCK_CALC_CASES 로 바꿀 수 있다(기본 씨앗당 1,200건).
import { deepStrictEqual, strictEqual } from "node:assert";
import * as O0 from "./wmock/calc_original.js";
// deno-lint-ignore no-explicit-any
const O: any = O0; // 원본은 타입 없는 JS 라 그대로 받는다
import * as W from "../../supabase/functions/api/lib/mock_calc.ts";
import { gradeOnDay } from "../../supabase/functions/api/lib/mock_grade.ts";
import { mockSchoolYear, pickYear } from "../../supabase/functions/api/lib/year_pick.ts";

const SEEDS = [20261130, 4242, 77];
const CASES = Number(Deno.env.get("MOCK_CALC_CASES") ?? 1200);

function rng(seed: number) { // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const RATIOS = ["1.2", "2/3", "0.5", "3/4", "1", "1.25", "2 / 5", "0.8", "abc", "", "7/3", "-1", "0.333", "5/0.5"];
const MATH_AREAS = ["기하", "조합", "대수", "정수", "확률", "함수", "도형", "논리", "수열", "기타"];
const SCI_AREAS = ["물리", "화학", "생명과학", "지구과학", "융합", "실험", "탐구", "천문", "환경", "기타"];

function makeExam(r: () => number) {
  const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)];
  const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
  const subj = (pool: string[]) => {
    const areas = pool.slice(0, int(1, 10));
    const n = r() < 0.08 ? 0 : int(1, 45);
    const items = Array.from({ length: n }, (_, i) => ({
      no: String(i + 1), area: r() < 0.03 ? "목록밖" : pick(areas),
      max: pick([0, 0.5, 1, 2, 2.5, 3, 4, 5, 7.5, 10, 1.3]),
    }));
    return { areas, items };
  };
  const math = subj(MATH_AREAS), sci = subj(SCI_AREAS);
  const tieSet = [0, 1, 2, 2.5, 3, 4.5, 5];
  const allZero = r() < 0.04; // 모든 점수 0(환산 평균 경계 C-10)
  const score = (max: number) => {
    const x = r();
    if (x < 0.12) return null;
    if (allZero) return 0;
    if (x < 0.2) return 0;
    if (x < 0.45) return pick(tieSet.filter((v) => v <= max)) ?? 0;
    if (x < 0.6) return Math.round(r() * max * 10) / 10;
    return Math.round(r() * max * 2) / 2;
  };
  const nStu = r() < 0.05 ? 0 : int(1, 60);
  const bigGrade = pick(O.GRADES);
  const students = Array.from({ length: nStu }, (_, i) => {
    const only = r();
    const m = math.items.map((it) => (only < 0.1 ? null : score(it.max)));
    const s = sci.items.map((it) => (only > 0.9 ? null : score(it.max)));
    const g = r() < 0.4 ? bigGrade : pick(["", "초6", "중1", "중2", "중3"]);
    return { name: r() < 0.04 ? "" : `학생${i}`, center: pick(["송도", "청라", "달빛", "세종", "대치"]), grade: g, m, s };
  });
  const cut = () => (r() < 0.3 ? null : Math.round(r() * 1200) / 10);
  const cutoffs = Array.from({ length: int(0, 5) }, (_, i) => ({ name: `줄${i}`, math: cut(), sci: cut() }));
  const conv = { math: pick(RATIOS), sci: pick(RATIOS) };
  if (r() < 0.25) { conv.math = "1.2"; conv.sci = "2/3"; }
  if (r() < 0.1) conv.math = String(Math.round(r() * 3000) / 1000);
  return { config: { math, sci, conv, cutoffs }, students };
}

/** 일부러 다름(총괄 결정 12-25): 성적표 평균의 인원과 '10명 미만' 규칙은 점수가 하나라도 있는 학생만 센다. 원본은 응시 줄을 센다
 *  → 원본에는 점수가 있는 학생이 10명 미만인 학년을 뺀 명단을 주고, 나온 줄의 N 만 점수가 있는 학생 수로 바꿔 대조한다(평균 값은 손대지 않음) */
// deno-lint-ignore no-explicit-any
function avgWant(ex: any, k: any) {
  const n = (g: string) => k.rows.filter((r: W.Row) => r.tot !== null && (g === "all" || r.grade === g)).length;
  const min = { ...ex, students: ex.students.filter((s: W.MockStu) => n(s.grade) >= O.GRADE_MIN) };
  return (i: number) => O.avgList(min, k, i).map((a: W.AvgLine) => ({ ...a, N: n(a.key) }));
}

/** 일부러 다름(총괄 결정 12-30): 환산 비율이 잘못된 시험은 환산 값을 비운다(원본은 0 이나 음수를 곱한 점수). 원점수 쪽 값은 원본과 같아야 한다 */
function blankSame(got: W.Calc, want: W.Calc, at: string): void {
  const raw = (k: W.Calc) => [k.rows.map((x) => [x.name, x.m, x.s, x.mt, x.st, x.tot]), Object.entries(k.cols).filter(([c]) => c !== "conv"), [k.max.m, k.max.s, k.max.mt, k.max.st, k.max.tot], [k.A.m, k.A.s, k.A.mt, k.A.st, k.A.tot], k.itemAvg, k.N, k.km, k.ks];
  deepStrictEqual(raw(got), raw(want), `${at} 원점수 쪽 다름`);
  deepStrictEqual([got.rows.every((x) => x.conv === null && x.cm === null && x.cs === null), got.cols.conv.n, W.f1(got.A.ct), W.fmax(got.max.ct)], [true, 0, "-", "-"], `${at} 환산이 비지 않음`);
}

let compared = 0, dropped = 0, blanked = 0;
for (const seed of SEEDS) {
  Deno.test(`원본 calc·cutPct·학년 석차·avgList·표시와 차이 0 (씨앗 ${seed}, ${CASES}건)`, () => {
    const r = rng(seed);
    for (let n = 0; n < CASES; n++) {
      const ex = makeExam(r);
      if (W.badRatios(ex.config.conv).length) { // 비운 것을 본 뒤, 비율만 맞는 값으로 바꿔 나머지 대조를 그대로 이어 간다
        blankSame(W.calc(structuredClone(ex) as W.MockExam), O.calc(structuredClone(ex)), `씨앗 ${seed} ${n}번째 자료`);
        ex.config.conv = { math: "1.2", sci: "2/3" }; blanked++;
      }
      const want = O.calc(structuredClone(ex)), got = W.calc(structuredClone(ex) as W.MockExam);
      deepStrictEqual(got, want, `씨앗 ${seed} ${n}번째 자료 calc 다름`);
      for (const key of Object.keys(want.cols)) {
        deepStrictEqual(W.gradeRank(got, got.cols[key]), O.gradeRankOrig(want, want.cols[key]), `씨앗 ${seed} ${n} 학년 석차 ${key}`);
        for (const v of [...want.cols[key].v, ...want.cols[key].pct, want.cols[key].avg]) {
          strictEqual(W.f1(v), O.f1(v)); strictEqual(W.fp(v), O.fp(v)); strictEqual(W.fp(v, "미응시"), O.fp(v, "미응시")); strictEqual(W.fmax(v), O.fmax(v));
        }
        const vs = want.cols[key].v.filter(O.isNum);
        const c = vs.length && r() < 0.5 ? vs[Math.floor(r() * vs.length)] : Math.round(r() * 2000) / 10; // 경계(같은 점수) 포함
        strictEqual(W.cutPct(got.cols[key].v, c), O.cutPct(want.cols[key].v, c));
      }
      for (const v of Object.values(want.max).flat()) strictEqual(W.fmax(v), O.fmax(v));
      const wantAvg = avgWant(ex, want);
      for (const g of O.GRADES) { const all = want.rows.filter((x: W.Row) => x.grade === g); if (all.length >= 10 && all.filter((x: W.Row) => x.tot !== null).length < 10) dropped++; }
      for (let i = 0; i < want.rows.length; i++) {
        O.S.avgMode = "default"; O.S.avgSel = [];
        deepStrictEqual(W.avgList(ex as W.MockExam, got, i, "default", []), wantAvg(i), `씨앗 ${seed} ${n} avgList 기본 ${i}`);
        const sel = ["all", ...O.GRADES].filter(() => r() < 0.4);
        O.S.avgMode = "pick"; O.S.avgSel = sel;
        deepStrictEqual(W.avgList(ex as W.MockExam, got, i, "pick", sel), wantAvg(i), `씨앗 ${seed} ${n} avgList 고름 ${i}`);
      }
      for (const s of RATIOS) strictEqual(W.parseRatio(s), O.parseRatio(s));
      compared++;
    }
  });
}

Deno.test("대조 건수 기록", () => {
  console.log(`[계산 대조] 씨앗 ${SEEDS.join(",")} · 자료 ${compared}건 · 차이 0 · 점수 없는 줄 때문에 원본과 달리 빠진 학년 ${dropped}개 · 비율이 잘못돼 환산을 비운 자료 ${blanked}건`);
  strictEqual(compared, SEEDS.length * CASES);
  strictEqual(blanked > 0, true, "잘못된 비율 자료도 섞여 있어야 함");
});

Deno.test("점수 칸 검사: 빈칸·0·소수·음수·숫자 아님·만점 초과(만점 그대로는 통과)", () => {
  deepStrictEqual(W.checkScore("", 5), { ok: true, v: null });
  deepStrictEqual(W.checkScore("0", 5), { ok: true, v: 0 });
  deepStrictEqual(W.checkScore(" 2.5 ", 5), { ok: true, v: 2.5 });
  deepStrictEqual(W.checkScore("5", 5), { ok: true, v: 5 });
  deepStrictEqual(W.checkScore("5.1", 5), { ok: false, err: "만점(5) 초과" });
  deepStrictEqual(W.checkScore("-1", 5), { ok: false, err: "음수입니다" });
  deepStrictEqual(W.checkScore("가", 5), { ok: false, err: "숫자가 아닙니다" });
  for (const x of ["1e1", "0x10", "0b11", "2E0", "Infinity"]) deepStrictEqual(W.checkScore(x, 50), { ok: false, err: "숫자가 아닙니다" }, `글자가 섞인 ${x} 는 점수가 아님`);
  deepStrictEqual(W.checkScore(1e-7, 5), { ok: true, v: 0 }, "엑셀에서 온 숫자는 그대로");
  deepStrictEqual(W.checkScore("0.1", 0), { ok: false, err: "만점(0) 초과" });
});

// 시험 둘 합계(pairCalc — 모의고사 종합성적 '시험 둘 합계' 보기, 총괄 결정 msg_401469450000): 손으로 셈한 값과 같은가
Deno.test("pairCalc: 명부 학생으로 잇기 · 합계 석차(같은 점수 같은 석차) · 변화 · 두 시험 커트라인 평균과의 차이 · 한쪽만 본 학생 · 보존용 기록 뺌", () => {
  const cfg = (cut: W.MockCut[]): W.MockConfig => ({ math: { areas: ["가"], items: [{ no: "1", area: "가", max: 100 }] }, sci: { areas: ["나"], items: [{ no: "1", area: "나", max: 100 }] }, conv: { math: "1", sci: "1" }, cutoffs: cut });
  const st = (name: string, m: number | null, s: number | null): W.MockStu => ({ name, center: "센터 1", grade: "중2", m: [m], s: [s] });
  const a = W.calc({ config: cfg([{ name: "가컷", math: 50, sci: 50 }, { name: "앞만", math: 10, sci: 10 }]), students: [st("#1", 60, 40), st("#2", 80, 80), st("#3", 50, 50), st("#4", 90, 90), st("#5", 10, 10)] });
  const b = W.calc({ config: cfg([{ name: "가컷", math: 60, sci: 60 }, { name: "뒤만", math: 20, sci: 20 }, { name: "빈컷", math: null, sci: null }]), students: [st("#6", 70, 50), st("#7", 70, 70), st("#8", 40, 40), st("#9", 100, 100)] });
  // 앞: 가(100) 나(160) 다(100) 라(180, 뒤에 없음) 보존용(20) / 뒤: 가(120) 나(140) 다(80) 마(200, 앞에 없음)
  const k = W.pairCalc(a, b, ["가", "나", "다", "라", null], ["가", "나", "다", "마"]);
  deepStrictEqual(k.rows.map((r) => [r.key, r.sum, r.diff, r.rk]), [["나", 300, -20, 1], ["가", 220, 20, 2], ["다", 180, -20, 3]]);
  strictEqual(k.N, 3); strictEqual(k.onlyA, 1); strictEqual(k.onlyB, 1); strictEqual(k.max, 400);
  strictEqual(k.up, 1); strictEqual(k.down, 2); strictEqual(k.same, 0);
  deepStrictEqual(k.cuts, [{ name: "가컷", tot: 110, over: 2 }]); // 커트라인 평균 (100 + 120) ÷ 2 = 110. 두 시험 평균 150 · 110 · 90 중 110 이상 2명(뒤 시험 컷 120 이면 1명). 빈 컷 줄은 뺌
  deepStrictEqual(k.onlyIn, { a: ["앞만"], b: ["뒤만"] });
  strictEqual(k.avgA, (100 + 160 + 100) / 3); strictEqual(k.avgB, (120 + 140 + 80) / 3);
  const tie = W.pairCalc(a, a, ["가", null, "다", null, null], ["가", null, "다", null, null]); // 같은 점수(둘 다 100 + 100)는 같은 석차
  deepStrictEqual(tie.rows.map((r) => r.rk), [1, 1]);
});

// 만점이 다른 두 시험: 둘 다 90% 인 학생이 180.0 → 168.0 이라 '내린 학생'으로 세이던 것
Deno.test("pairCalc: 두 시험의 환산 만점이 다르면 변화 · 오른/내린 학생을 셈하지 않고, 합계 · 석차는 그대로. 소수 끝자리만 다른 만점은 같은 만점", () => {
  const ex = (sci: number, conv: { math: string; sci: string }, st: [number, number][]) => W.calc({
    config: { math: { areas: ["가"], items: [{ no: "1", area: "가", max: 100 }] }, sci: { areas: ["나"], items: [{ no: "1", area: "나", max: sci }] }, conv, cutoffs: [] },
    students: st.map(([m, s], i) => ({ name: `#${i}`, center: "센터 1", grade: "중2", m: [m], s: [s] })) });
  const std = { math: "1.2", sci: "2/3" }, ids = ["가", "나"];
  const a = ex(120, std, [[90, 108], [50, 60]]), b = ex(100, std, [[90, 90], [80, 80]]);
  const k = W.pairCalc(a, b, ids, ids);
  deepStrictEqual([W.fmax(a.max.ct), W.fmax(b.max.ct), k.even], ["200", "186.7", false]);
  deepStrictEqual(k.rows.map((r) => [r.key, W.f1(r.sum), r.diff, r.rk]), [["가", "348.0", null, 1], ["나", "249.3", null, 2]]);
  deepStrictEqual([k.up, k.down, k.same], [0, 0, 0]);
  const c = ex(100, { math: "1.2", sci: "0.8" }, [[90, 90], [80, 80]]), e = W.pairCalc(a, c, ids, ids); // 만점 200(120 × 2/3 = 80 의 소수 끝자리와 상관없이)
  deepStrictEqual([e.even, e.rows.map((r) => W.f1(r.diff)), e.up, e.down, e.same], [true, ["0.0", "60.0"], 1, 0, 1]);
});

// 총괄 결정 12-25: 성적표 평균의 인원과 '10명 미만' 규칙 = 점수가 하나라도 있는 학생 수
Deno.test("성적표 평균: 응시 줄 10 · 점수 9명인 학년은 빠지고, 한 명이 한 과목이라도 보면 들어감. 0점은 본 것", () => {
  const ex = (last: [number | null, number | null]): W.MockExam => ({
    config: { math: { areas: ["대수"], items: [{ no: "1", area: "대수", max: 50 }] }, sci: { areas: ["물리"], items: [{ no: "1", area: "물리", max: 60 }] }, conv: { math: "1", sci: "1" }, cutoffs: [] },
    students: [...Array.from({ length: 9 }, () => [10, 20] as [number, number]), last].map(([m, s], i) => ({ name: `가상${i}`, center: "센터 1", grade: "중1", m: [m], s: [s] })),
  });
  const see = (e: W.MockExam) => W.avgList(e, W.calc(e), 0, "default", []).map((a) => [a.key, a.N]);
  deepStrictEqual(see(ex([null, null])), [["all", 9]]);
  deepStrictEqual(see(ex([0, null])), [["중1", 10]]);
  const k = W.calc(ex([null, null]));
  deepStrictEqual([k.N, W.scoredN(k), W.gradeScoredN(k, "중1"), W.gradeScoredN(k, "중2")], [10, 9, 9, 0]);
});

// 손셈: 만점 수학 50 · 과학 60. 동점 · 안 본 과목 · 0점 · 둘 다 빈칸 · 환산 비율을 바꾼 뒤(화면 값은 tests/e2e/calc_hand.spec.ts 가 같은 자료로 봄)
Deno.test("종합성적 손셈: 환산 · 합계 · 석차 · 백분위 · 평균, 환산 비율을 바꾸면 환산 석차만 바뀜, 0명 · 1명", () => {
  const ex = (rows: [string, number | null, number | null][], math: string, sci: string): W.MockExam => ({
    config: { math: { areas: ["대수"], items: [{ no: "1", area: "대수", max: 50 }] }, sci: { areas: ["물리"], items: [{ no: "1", area: "물리", max: 60 }] }, conv: { math, sci }, cutoffs: [] },
    students: rows.map(([name, m, s]) => ({ name, center: "센터 1", grade: "중2", m: [m], s: [s] })),
  });
  const rows: [string, number | null, number | null][] = [["가", 40, 30], ["나", 35, 39], ["다", null, 45], ["라", 45, null], ["마", 0, 0], ["바", null, null]];
  const see = (k: W.Calc, key: string) => k.cols[key].v.map((v, i) => [W.f1(v), k.cols[key].rk[i], W.fp(k.cols[key].pct[i])]);
  const a = W.calc(ex(rows, "1.2", "2/3"));
  // 가 48 + 20 = 68 · 나 42 + 26 = 68(동점) · 다 과학만 30 · 라 수학만 54 · 마 0점(본 것) · 바 미응시(석차 없음, 응시자 수에서 빠짐)
  deepStrictEqual(see(a, "conv"), [["68.0", 1, "20.0%"], ["68.0", 1, "20.0%"], ["30.0", 4, "80.0%"], ["54.0", 3, "60.0%"], ["0.0", 5, "100.0%"], ["-", null, "-"]]);
  deepStrictEqual(see(a, "tot"), [["70.0", 2, "40.0%"], ["74.0", 1, "20.0%"], ["45.0", 3, "60.0%"], ["45.0", 3, "60.0%"], ["0.0", 5, "100.0%"], ["-", null, "-"]]);
  deepStrictEqual(see(a, "mt").map((x) => x[1]), [2, 3, null, 1, 4, null]);
  deepStrictEqual(see(a, "st").map((x) => x[1]), [3, 2, 1, null, 4, null]);
  deepStrictEqual([W.f1(a.A.mt), W.f1(a.A.st), W.f1(a.A.ct), W.fmax(a.max.ct)], ["30.0", "28.5", "55.0", "100"]); // 120 ÷ 4 · 114 ÷ 4 · 30 × 1.2 + 28.5 × 2/3 · 60 + 40
  // 비율 1 · 1/3: 가 40 + 10 = 50 · 나 35 + 13 = 48 · 다 15 · 라 45 · 마 0
  const b = W.calc(ex(rows, "1", "1/3"));
  deepStrictEqual(see(b, "conv").slice(0, 5).map((x) => [x[0], x[1]]), [["50.0", 1], ["48.0", 2], ["15.0", 4], ["45.0", 3], ["0.0", 5]]);
  deepStrictEqual(see(b, "tot"), see(a, "tot"), "총점 · 총점 석차는 비율과 상관없음");
  deepStrictEqual([W.f1(b.A.ct), W.fmax(b.max.ct)], ["39.5", "70"]);
  const none = W.calc(ex([], "1.2", "2/3")), one = W.calc(ex([["가", 40, 30]], "1.2", "2/3"));
  deepStrictEqual([none.N, W.f1(none.A.ct)], [0, "-"]);
  deepStrictEqual(see(one, "conv"), [["68.0", 1, "100.0%"]]);
});

// 환산 비율이 잘못 저장된 시험("0" · 글 · "1/0"): 0 을 곱한 틀린 환산 점수 · 석차를 내지 않고 비운다(화면 · 엑셀은 '비율 오류', 총괄 결정 12-30). 원점수 쪽은 그대로
Deno.test("잘못된 환산 비율: 한쪽만 잘못돼도 환산 점수 · 석차 · 만점 · 평균이 비고 총점 석차는 그대로", () => {
  const ex = (math: string, sci: string): W.MockExam => ({
    config: { math: { areas: ["대수"], items: [{ no: "1", area: "대수", max: 50 }] }, sci: { areas: ["물리"], items: [{ no: "1", area: "물리", max: 60 }] }, conv: { math, sci }, cutoffs: [{ name: "가상", math: 30, sci: 20 }] },
    students: ([["가", 40, 30], ["나", null, 45], ["다", 45, null]] as [string, number | null, number | null][]).map(([name, m, s]) => ({ name, center: "센터 1", grade: "중2", m: [m], s: [s] })),
  });
  const good = W.calc(ex("1.2", "2/3"));
  for (const [m, s, why] of [["0", "2/3", ['수학 "0"']], ["1.2", "가상글", ['과학 "가상글"']], ["1/0", "2/3", ['수학 "1/0"']], ["-1", "", ['수학 "-1"', '과학 ""']]] as [string, string, string[]][]) {
    const k = W.calc(ex(m, s));
    deepStrictEqual([k.cols.conv.v, k.cols.conv.rk, k.cols.conv.pct, k.cols.conv.n], [[null, null, null], [null, null, null], [null, null, null], 0], `${m} · ${s}`);
    deepStrictEqual([W.fmax(k.max.ct), W.f1(k.A.ct), k.cuts[0].pt], ["-", "-", null], `${m} · ${s} 만점 · 평균 · 커트라인`);
    deepStrictEqual([k.cols.tot.rk, k.cols.mt.rk], [good.cols.tot.rk, good.cols.mt.rk], "원점수 석차는 그대로");
    deepStrictEqual(W.badRatios({ math: m, sci: s }), why);
  }
  deepStrictEqual(W.badRatios({}), [], "적지 않은 비율은 처음 값(1.2 · 2/3)");
});
Deno.test("두 시험 차이 글: 0.0 으로 보이지만 같지 않은 차이는 말로 — '커트라인 이상' · '오른 학생' 수와 어긋나 보이지 않음", () => {
  deepStrictEqual([0, 0.03, -0.03, 0.05, -0.05, 40, -20, -10.03, 110.1 - 100.1 - 10].map(W.cutGap), ["0.0", "0.1 미만 넘음", "0.1 미만 모자람", "+0.1", "−0.1", "+40.0", "−20.0", "−10.0", "0.0"]);
  deepStrictEqual([0, 0.03, -0.03, 6.7, -6.7].map(W.upDown), ["0.0", "0.1 미만 오름", "0.1 미만 내림", "▲6.7", "▼6.7"]);
  deepStrictEqual([0, 0.03, -0.004, 40, -0.05].map(W.gapFmt), ["0.0", "0.00", "0.000", "0.0", "0.0"]);
  // −1점에서 +1점까지 0.001점 간격: '0.0' · 더하기 · '넘음'은 커트라인 이상일 때만, 빼기 · '모자람'은 아닐 때만
  for (let i = -1000; i <= 1000; i++) { const t = W.cutGap(i / 1000); strictEqual(/^0\.0$|^\+|넘음/.test(t), i >= 0, `${i / 1000} → ${t}`); strictEqual(t === "0.0", i === 0); }
});
Deno.test("성적표 '합격 안전선 n곳': 보이는 한 자리가 아니라 원래 값으로 견줌 — 149.96 은 150.0 으로 보여도 넘은 것이 아님", () => {
  const at = (m: number, s: number, cutM: number | null): { all: number; over: number; near: number } => W.cutsPassed(W.calc({
    config: { math: { areas: ["대수"], items: [{ no: "1", area: "대수", max: 100 }] }, sci: { areas: ["물리"], items: [{ no: "1", area: "물리", max: 100 }] }, conv: { math: "1", sci: "1" },
      cutoffs: [{ name: "가상 갑", math: cutM, sci: cutM == null ? 150 : 150 - cutM }, { name: "가상 빈 줄", math: null, sci: null }] },
    students: [{ name: "가", center: "센터 1", grade: "중2", m: [m], s: [s] }] }), 0);
  // 환산 총점 = 100 + 과학, 안전선 총점 150.0
  for (const [total, over, near] of [[149.94, 0, 0], [149.95, 0, 1], [149.96, 0, 1], [150, 1, 0], [150.04, 1, 0]]) deepStrictEqual(at(100, Number((total - 100).toFixed(2)), 90), { all: 1, over, near }, String(total));
  // 총점은 넘어도 수학 환산이 모자라면 넘은 것이 아님. 수학이 0.1점 미만 모자라 같은 값으로 보이면 near
  deepStrictEqual([at(80, 90, 90), at(89.96, 90, 90), at(90, 90, 90), at(80, 90, null)], [{ all: 1, over: 0, near: 0 }, { all: 1, over: 0, near: 1 }, { all: 1, over: 1, near: 0 }, { all: 1, over: 1, near: 0 }]);
});

Deno.test("응시자 학년 = 시험 본 날의 학교 학년: 2월 28일 · 3월 1일 · 시행일 없음 · 입학 연도 모름 · 모의고사 학년 밖", () => {
  strictEqual(gradeOnDay(2025, "2026-02-28"), "중1");
  strictEqual(gradeOnDay(2025, "2026-03-01"), "중2");
  strictEqual(gradeOnDay(2025, "2025-11-15"), "중1");
  strictEqual(gradeOnDay(2025, "2025-02-28"), "초6");
  strictEqual(gradeOnDay(2025, "2028-02-29"), "중3");
  for (const d of ["2028-03-01", "2024-02-28"]) strictEqual(gradeOnDay(2025, d), null, "고1 · 초5 는 모의고사 학년이 아님");
  for (const d of [null, undefined, "", "2026"]) strictEqual(gradeOnDay(2025, d), null, "시행일 없음");
  for (const e of [null, undefined]) strictEqual(gradeOnDay(e, "2026-03-01"), null, "입학 연도 모름");
});

// 모의고사 학년도(원장님 2026-12-30): N학년도 = N−2년 9월 ~ N−1년 7월. 8월은 새 학년도 쪽(총괄). 날짜마다 값을 박아 둔다
Deno.test("지금 모의고사 학년도: 8~12월 = 그 해 + 2 · 1~7월 = 그 해 + 1(한국 시간)", () => {
  const at = (day: string, t = "12:00:00") => mockSchoolYear(new Date(`${day}T${t}+09:00`));
  for (const d of ["2026-09-15", "2026-12-30", "2027-01-02", "2027-03-02", "2027-07-31"]) strictEqual(at(d), 2028, d);
  for (const d of ["2027-08-15", "2027-09-01"]) strictEqual(at(d), 2029, d);
  for (const [d, y] of [["2026-07-31", 2027], ["2026-08-01", 2028], ["2026-08-31", 2028], ["2026-09-01", 2028], ["2027-07-31", 2028], ["2027-08-01", 2029], ["2027-08-31", 2029], ["2027-09-01", 2029]] as const) for (const t of ["00:00:00", "23:59:59"]) strictEqual(at(d, t), y, `${d} ${t}`);
  // 넘어가는 순간은 한국 시간 0시 · 해가 바뀌어도 그대로
  strictEqual(at("2027-07-31", "23:59:59"), 2028);
  strictEqual(at("2027-08-01", "00:00:00"), 2029);
  strictEqual(at("2026-12-31", "23:59:59"), 2028);
  strictEqual(at("2027-01-01", "00:00:00"), 2028);
});

Deno.test("모의고사가 처음 여는 학년도: 지금 학년도 시험이 있으면 그것, 없으면 그보다 앞의 가장 가까운 학년도", () => {
  const open = (day: string, years: number[]) => pickYear(mockSchoolYear(new Date(`${day}T12:00:00+09:00`)), years);
  for (const d of ["2026-09-15", "2026-12-30", "2027-01-02", "2027-03-02", "2027-07-31"]) {
    strictEqual(open(d, [2027, 2027, 2028]), 2028, `${d} · 2027 · 2028 다 있음`);
    strictEqual(open(d, [2028]), 2028, `${d} · 2028 만`);
    strictEqual(open(d, [2026, 2027]), 2027, `${d} · 2028 이 아직 없음 → 바로 앞`);
    strictEqual(open(d, []), 2028, `${d} · 시험 없음`);
  }
  for (const d of ["2027-08-15", "2027-09-01"]) {
    strictEqual(open(d, [2027, 2028]), 2028, `${d} · 2029 가 아직 없음 → 바로 앞`);
    strictEqual(open(d, [2028]), 2028, `${d} · 2028 만`);
    strictEqual(open(d, [2027, 2028, 2029]), 2029, `${d} · 2029 가 생기면 그것`);
  }
});
