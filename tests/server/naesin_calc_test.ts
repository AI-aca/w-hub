// 5-A 계산 대조: 원본 wnaesin 계산 함수(그대로 떼어 온 wnaesin/calc_original.js)와 W-HUB 계산 파일(lib/naesin_calc.ts)을
// 무작위 자료로 비교해 차이 0 인지 본다. DB 가 필요 없다.
//   자료: 점수 빈칸·0·100·경계(70·80·90·100 과 그 바로 아래 소수)·소수 한 자리·상태 다섯 가지와 빈칸·묶음 0~250줄 ·
//         이름(한글 1~5자·영문·숫자 꼬리·(번호) 꼬리·공백·3자리 번호·빈 이름) · 점수 글자(공백·음수·지수·소수 두 자리·100.1 등) ·
//         학년도 2018~2032 × 학년 1~3 · 단원 글자 · 난이도 글자와 선택 목록 · 우수자(학기·시험·기준 90/100·묶음 켜기/끄기·같은 점수·같은 학교).
//   씨앗(seed)은 SEEDS(같은 씨앗 = 같은 자료). 건수는 NAESIN_CALC_CASES 로 바꿀 수 있다(기본 씨앗당 1,200건).
import { deepStrictEqual, strictEqual } from "node:assert";
import * as O0 from "./wnaesin/calc_original.js";
// deno-lint-ignore no-explicit-any
const O: any = O0; // 원본은 타입 없는 JS 라 그대로 받는다
import * as W from "../../supabase/functions/api/lib/naesin_calc.ts";

const SEEDS = [20261201, 5151, 93];
const CASES = Number(Deno.env.get("NAESIN_CALC_CASES") ?? 1200);

function rng(seed: number) { // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const HAN = "김이박최정강조윤장임한오서신권황안송류홍가나다라마바사아자차카타파하현준서연민지";
const SCHOOLS = ["청라중", "청라고", "송도중", "해송중", "가람중", "푸른고", "A중", "청라중"];
const STATUSES = ["", "정상", "정상", "정상", "미응시", "특강신청", "휴회", "기타"];
const SCORE_TEXT = ["", " ", "  ", "\t", "0", "100", "100.0", "99.9", "100.1", "87", " 87", "87 ", "-1", "1e2", "abc", "99.95", "0.5", "05", "007", "1000", "90.", ".5", "89.9", "70", "69.9", "100.00", "12.3", "١٢"];
const DIFF = ["특상", "상", "중상", "중", "하", "특별", "유", "무", "상(예외/변형)", "중(기본 응용)", "하(단순 암기)", "어려움", "보통", "", " 상", "기타"];
const ORDER = [[], ["어려움", "보통", "쉬움"], ["특상", "상", "중", "하"], ["A", "B", "C", "D", "E", "F", "G"], ["한개"]];

function make(r: () => number) {
  const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)];
  const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
  const score = (): number | string | null => {
    const x = r();
    if (x < 0.1) return null;
    if (x < 0.13) return ""; // 입력 중 화면 글자(빈 글자) — 원본 rValid 는 빈칸으로 봄(검수 L-3)
    if (x < 0.2) return pick([0, 100, 90, 80, 70, 89.9, 79.9, 69.9, 99.9]);
    if (x < 0.5) return int(0, 100);
    return Math.round(r() * 1000) / 10;
  };
  const name = (): string => {
    const x = r();
    if (x < 0.03) return "";
    if (x < 0.08) return pick(["Kim", "lee jun", "A", "김A", "O"]);
    let n = Array.from({ length: int(1, 5) }, () => pick([...HAN])).join("");
    const t = r();
    if (t < 0.1) n += String(int(0, 99));
    else if (t < 0.15) n += `(${int(1, 99)})`;
    else if (t < 0.18) n += `(${int(100, 999)})`;
    else if (t < 0.2) n = n.slice(0, 1) + " " + n.slice(1);
    else if (t < 0.22) n += String(int(100, 999));
    return n;
  };
  const rows = Array.from({ length: r() < 0.05 ? 0 : int(1, 250) }, () => {
    const level = r() < 0.7 ? "중" : "고";
    return { semester: int(1, 2), period: pick(["중간", "기말"]), score: score(), status: pick(STATUSES), level, grade: int(1, 3), school_name: pick(SCHOOLS), name: name() };
  });
  return { rows, pick, int };
}
// 원본 칸 이름으로(term·student_name)
const orig = (x: { semester: number; period: string; score: number | string | null; status: string; level: string; grade: number; school_name: string; name: string }) =>
  ({ semester: x.semester, term: x.period, score: x.score, status: x.status, level: x.level, grade: x.grade, school_name: x.school_name, student_name: x.name });

let compared = 0;
for (const seed of SEEDS) {
  Deno.test(`원본 rBand·rValid·rStat·f1·pc·rSplit·maskName·점수 검사·curOf·cleanUnit·diffRank·normValue·회차·우수자와 차이 0 (씨앗 ${seed}, ${CASES}건)`, () => {
    const r = rng(seed);
    for (let n = 0; n < CASES; n++) {
      const { rows, pick, int } = make(r);
      const o = rows.map(orig);
      // 요약·평균 표시·비율 (C-02·C-03·C-04)
      deepStrictEqual(W.stat(rows), O.rStat(o), `씨앗 ${seed} ${n} rStat`);
      const s = W.stat(rows);
      strictEqual(W.f1(s.avg), O.f1(s.avg)); strictEqual(W.f1(s.max), O.f1(s.max));
      strictEqual(W.pc(s.p90, s.n), O.pc(s.p90, s.n)); strictEqual(W.pc(s.full, s.n), O.pc(s.full, s.n));
      for (let i = 0; i < rows.length; i++) {
        strictEqual(W.band(rows[i].score), O.rBand(o[i].score));
        strictEqual(W.isValid(rows[i]), O.rValid(o[i]));
        strictEqual(W.maskName(rows[i].name), O.maskName(o[i].student_name), `가림 ${n}/${i}`);
        deepStrictEqual(W.splitName(rows[i].name), O.rSplit(o[i].student_name), `번호 ${n}/${i}`);
      }
      // 점수 검사(C-01): 정해 둔 글자 + 무작위 글자
      for (const t of [...SCORE_TEXT, String(Math.round(r() * 1500) / 10), String(Math.round(r() * 100000) / 1000), String(int(-5, 120))]) {
        strictEqual(W.scoreBad(t), O.scoreBad(t), `점수 글자 '${t}'`);
      }
      // 교육과정·단원·난이도·보정 (C-14·C-15·C-16)
      const y = int(2018, 2032), g = int(1, 3);
      strictEqual(W.curOf(y, g), O.curOf(y, g));
      const unit = pick([`[중${g}] 수와 연산 (22개정)`, `[고${g}] 함수 (15개정)`, "도형", "", `[중1]  일차방정식`, "(22개정)", "[중2] 확률 (21개정)"]);
      strictEqual(W.cleanUnit(unit), O.cleanUnit(unit));
      const ord = pick(ORDER), dv = r() < 0.3 && ord.length ? pick(ord) : pick(DIFF);
      strictEqual(W.diffRank(dv, ord), O.diffRank(dv, ord), `난이도 '${dv}'`);
      const layout = pick(["basic", "english"]), field = pick(["difficulty", "unit", "form"]);
      O.LAYOUT["과목"] = layout;
      strictEqual(W.normValue(layout, field, dv), O.normValue("과목", field, dv));
      // 회차 (C-18)
      const sem = int(1, 2), per = pick(["중간", "기말"]);
      strictEqual(W.examOrder(y, sem, per), O.rOrd({ year: y, semester: sem, term: per }));
      strictEqual(W.examName(y, sem, per), O.rExamName(y, sem, per));
      strictEqual(W.examShort(y, sem, per), O.rShort(y, sem, per));
      const tt = pick(["1학기 중간고사", "기말", "중간/기말", "", "기말고사(2)"]);
      strictEqual(W.normPeriod(tt), O.normTerm(tt));
      strictEqual(W.nameDisp("가", n % 3), O.rDisp({ student_name: "가", name_no: n % 3 }));
      // 우수자 (C-21): 같은 시험·기준·묶음
      const cut = pick([90, 100]);
      const on = { 중1: r() < 0.8, 중2: r() < 0.8, 중3: r() < 0.8, 고등: r() < 0.8 };
      O.R.yearRows = o; O.R.sem = sem; O.R.term = per; O.HO.cut = cut; O.HO.groups = on;
      const want = O.rHonorData(), got = W.honorGroups(rows, sem, per, cut, on);
      deepStrictEqual(got.map(([k, v]) => [k, v.map(orig)]), want, `씨앗 ${seed} ${n} 우수자`);
      deepStrictEqual(W.honorCols(got).map((c) => c.map(([k, v]) => [k, v.length])), O.honorCols(want).map((c: [string, unknown[]][]) => c.map(([k, v]) => [k, v.length])));
      compared++;
    }
  });
}

Deno.test("대조 건수 기록", () => {
  console.log(`[내신 계산 대조] 씨앗 ${SEEDS.join(",")} · 자료 ${compared}건 · 차이 0`);
  strictEqual(compared, SEEDS.length * CASES);
});

Deno.test("빈 글자 점수는 빈칸(원본 rValid 와 같음, 검수 L-3)", () => {
  strictEqual(W.isValid({ score: "", status: "정상" }), false);
  strictEqual(O.rValid({ score: "", status: "정상" }), false);
  deepStrictEqual(W.stat([{ score: "", status: "" }, { score: 90, status: "" }]), O.rStat([{ score: "", status: "" }, { score: 90, status: "" }]));
  strictEqual(W.stat([{ score: "", status: "" }]).n, 0);
});

Deno.test("학년 글자·지금 학년도", () => {
  deepStrictEqual(W.gradeParts("중2"), { level: "중", grade: 2 });
  deepStrictEqual(W.gradeParts("고3"), { level: "고", grade: 3 });
  strictEqual(W.gradeParts("초6"), null);
  strictEqual(W.gradeParts("중4"), null);
  strictEqual(W.thisSchoolYear(new Date("2026-12-31T15:30:00Z")), 2027, "한국 시간 1월 1일이면 새 학년도");
  strictEqual(W.thisSchoolYear(new Date("2026-12-31T14:30:00Z")), 2026);
});
