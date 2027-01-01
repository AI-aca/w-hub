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
import { gradeYear } from "../../web/src/shared/core/grade.ts";
import { isTie } from "./wnaesin/tie.ts";

const SEEDS = [20261201, 5151, 93];
const CASES = Number(Deno.env.get("NAESIN_CALC_CASES") ?? 1200);

function rng(seed: number) { // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const HAN = "김이박최정강조윤장임한오서신권황안송류홍가나다라마바사아자차카타파하현준서연민지";
const SCHOOLS = ["다래중", "다래고", "소라중", "해송중", "가람중", "푸른고", "A중", "다래중"];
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

let compared = 0, ties = 0, up = 0;
for (const seed of SEEDS) {
  Deno.test(`원본 rBand·rValid·rStat·f1·pc·rSplit·maskName·점수 검사·curOf·cleanUnit·diffRank·normValue·회차·우수자와 차이 0 (씨앗 ${seed}, ${CASES}건)`, () => {
    const r = rng(seed);
    for (let n = 0; n < CASES; n++) {
      const { rows, pick, int } = make(r);
      const o = rows.map(orig);
      // 요약·평균 표시·비율 (C-02·C-03·C-04)
      deepStrictEqual(W.stat(rows), O.rStat(o), `씨앗 ${seed} ${n} rStat`);
      const s = W.stat(rows);
      // 평균: 소수 둘째 자리가 정확히 5 일 때만 원본보다 0.1 높을 수 있다(일부러 다름, 총괄 결정 12-24 — 원본은 소수 오차로 낮게 보임). 그 밖은 원본과 같음
      if (s.avg !== null && isTie(s.avg)) { ties++; strictEqual(W.f1(s.avg), String((Math.floor(s.avg * 10) + 1) / 10)); if (W.f1(s.avg) !== O.f1(s.avg)) up++; }
      else strictEqual(W.f1(s.avg), O.f1(s.avg));
      strictEqual(W.f1(s.max), O.f1(s.max));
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
      compared++;
    }
  });
}

Deno.test("대조 건수 기록", () => {
  console.log(`[내신 계산 대조] 씨앗 ${SEEDS.join(",")} · 자료 ${compared}건 · 차이 0(평균 .x5 ${ties}건 가운데 원본보다 0.1 높음 ${up}건)`);
  strictEqual(up > 0, true, "원본이 0.1 낮던 경우가 자료에 들어 있음");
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
  // 학교 학년도는 3월에 넘어간다: 1 · 2월은 전 해
  const at = (day: string, t = "12:00:00") => W.thisSchoolYear(new Date(`${day}T${t}+09:00`));
  for (const d of ["2026-03-01", "2026-12-31", "2027-01-01", "2027-01-02", "2027-02-28"]) strictEqual(at(d), 2026, d);
  for (const d of ["2027-03-02", "2027-12-31", "2028-02-29"]) strictEqual(at(d), 2027, d);
  strictEqual(at("2027-02-28", "23:59:59"), 2026, "넘어가는 순간은 한국 시간 3월 1일 0시");
  strictEqual(at("2027-03-01", "00:00:00"), 2027);
});

// 손셈: 평균 · 인원 · 거르기(화면 값은 tests/e2e/calc_hand.spec.ts 가 같은 자료로 봄)
Deno.test("내신 손셈: 평균 .x5 는 올림(정수 셈과 견줌) · 빈 점수 · 미응시 · 0명 · 1명 · 학교별 · 추이 · 우수자 경계", () => {
  // 점수(0.1 단위) 1~40개의 평균을 정수 셈으로 반올림한 값과 같음
  const r = rng(1224);
  for (let i = 0; i < 20000; i++) {
    const t = Array.from({ length: 1 + Math.floor(r() * 40) }, () => Math.floor(r() * 1001)), sum = t.reduce((a, b) => a + b, 0);
    strictEqual(W.f1(W.stat(t.map((x) => ({ score: x / 10, status: "정상" }))).avg), String(Math.floor((2 * sum + t.length) / (2 * t.length)) / 10), t.join(","));
  }
  const q = (school_id: number, score: number | null, status = "정상"): W.QRow => ({ school_year: 2026, semester: 1, period: "중간", school_id, school_name: school_id === 1 ? "가상중" : "가상고", level: school_id === 1 ? "중" : "고",
    grade: school_id === 1 ? 2 : 1, student_id: null, name: `가상${score}`, name_no: 0, score, status, teacher_name: "", achievement: "", rank_grade: "", memo: "" });
  const rows = [q(1, 73.3), q(1, 68.6), q(2, 100), q(2, 89.9), q(2, null), q(2, 95, "특강신청")];
  const f = { sem: 1, period: "중간" as const, school: 0, grade: 0, level: "" };
  const v = W.statsView(rows, f);
  // 331.8 ÷ 4 = 82.95 → 83 · 가상중 141.9 ÷ 2 = 70.95 → 71 · 가상고 189.9 ÷ 2 = 94.95 → 95(빈 점수 · 특강신청은 뺌)
  deepStrictEqual(v.kpi.map((x) => x[0]), ["4", "83", "1", "1", "100 / 68.6"]);
  deepStrictEqual(v.bySchool, [["가상고", "1", "2", "95", "1", "1", "50%"], ["가상중", "2", "2", "71", "0", "0", "0%"]]);
  const none = W.stat(W.qFilter(rows, { ...f, grade: 3 })), one = W.stat([q(1, 68.6)]);
  deepStrictEqual([none.n, W.f1(none.avg), W.pc(none.p90, none.n)], [0, "-", "-"], "0명");
  deepStrictEqual([one.n, W.f1(one.avg)], [1, "68.6"], "1명");
  deepStrictEqual(W.schoolTrend(rows, { school: 1, schoolName: "가상중", grade: 0, level: "" }).avg.map((s) => s.data), [[71]], "추이 선도 같은 값");
  const on = { 중1: true, 중2: true, 중3: true, 고등: true };
  const cnt = (cut: number) => W.honorGroups(rows, 1, "중간", cut, on).reduce((a, [, x]) => a + x.length, 0);
  deepStrictEqual([cnt(90), cnt(89.9), cnt(100), cnt(0)], [1, 2, 1, 4], "우수자: 기준과 같은 점수는 들어감 · 특강신청 · 빈 점수는 빠짐");
});

Deno.test("학생별 점수 표: 한 시험에 상세 과목이 둘이면 과목마다 한 줄 · 하나뿐이거나 없는 학생은 한 줄 그대로 · 한쪽만 결시", () => {
  const q = (name: string, semester: number, period: string, score: number | null, detail_subject = "", status = "정상"): W.QRow => ({ school_year: 2026, semester, period, school_id: 1, school_name: "가상고", level: "고", grade: 1,
    student_id: name, name, name_no: 0, score, status, teacher_name: "", achievement: "", rank_grade: "", memo: "", detail_subject });
  const rows = [
    q("둘", 1, "중간", 80, "물리학"), q("둘", 1, "중간", 60, "화학"), q("둘", 1, "기말", 85, "물리학"), q("둘", 1, "기말", 50, "화학"),
    q("하나", 1, "중간", 70, "물리학"), q("하나", 1, "기말", 90, "물리학"),
    q("바뀜", 1, "중간", 70, "물리학"), q("바뀜", 1, "기말", 75, "화학"),
    q("없음", 1, "중간", 88), q("없음", 1, "기말", 88),
    q("결시", 1, "중간", 77, "물리학"), q("결시", 1, "중간", 66, "화학"), q("결시", 1, "기말", null, "물리학", "미응시"), q("결시", 1, "기말", 99, "화학"),
  ];
  const t = W.schoolTable(rows, W.peopleOf(rows, 2026), 1);
  deepStrictEqual(t.labels.length, 2);
  deepStrictEqual(t.lines.map((l) => [l.name, l.sub, ...l.cells.map((c) => c.text), l.diff.text, l.spark !== ""]), [
    ["둘", "물리학", "80", "85", "↑5", true], ["둘", "화학", "60", "50", "↓10", true],
    ["하나", "", "70", "90", "↑20", true],
    ["바뀜", "", "70", "75", "↑5", true],
    ["없음", "", "88", "88", "→", true],
    ["결시", "물리학", "77", "", "-", false], ["결시", "화학", "66", "99", "↑33", true],
  ]);
  // 한 학생: 과목마다 선 하나, 회차 이름은 한 번씩. 표에는 모든 줄이 상세 과목과 함께
  const two = W.personView(rows, "둘"), one = W.personView(rows, "하나"), off = W.personView(rows, "결시");
  deepStrictEqual(two.subs, [{ label: "물리학", data: [80, 85] }, { label: "화학", data: [60, 50] }]);
  deepStrictEqual([two.labels.length, two.avg.length, two.cells.length], [2, 2, 4]);
  strictEqual(two.cells[1][0].endsWith(" · 화학"), true);
  deepStrictEqual([one.subs, one.score, one.cells[0][0].includes("물리학")], [[], [70, 90], false]);
  deepStrictEqual(off.subs, [{ label: "물리학", data: [77, null] }, { label: "화학", data: [66, 99] }]);
  // 상세 과목을 적은 줄과 안 적은 줄이 한 시험에 같이 있으면 둘 다 보인다
  const mix = [q("섞임", 1, "중간", 40), q("섞임", 1, "중간", 95, "화학")];
  deepStrictEqual(W.schoolTable(mix, W.peopleOf(mix, 2026), 1).lines.map((l) => [l.sub, l.cells[0].text]), [["상세 과목 없음", "40"], ["화학", "95"]]);
  // 한 시험에 학년만 다른 두 줄(학년을 잘못 고른 채 하나 더 넣음): 둘째 줄이 표에서 사라지지 않고 넣은 학년을 붙인 한 줄로 더 보인다. 그 밖의 학생은 전과 같다
  const g = (name: string, period: string, score: number, grade: number, detail = ""): W.QRow => ({ ...q(name, 1, period, score, detail), grade });
  const two2 = [g("두줄", "중간", 90, 1), g("두줄", "중간", 70, 2), g("두줄", "기말", 95, 1), g("한줄", "중간", 60, 1), g("한줄", "기말", 65, 1),
    g("과목", "중간", 50, 1, "물리학"), g("과목", "중간", 51, 1, "화학"), g("과목", "중간", 52, 2, "화학")];
  deepStrictEqual(W.schoolTable(two2, W.peopleOf(two2, 2026), 1).lines.map((l) => [l.name, l.sub, ...l.cells.map((c) => c.text), l.diff.text]), [
    ["두줄", "", "90", "95", "↑5"], ["두줄", "고2로 넣은 줄", "70", "", "-"], ["한줄", "", "60", "65", "↑5"],
    ["과목", "물리학", "50", "", "-"], ["과목", "화학", "51", "", "-"], ["과목", "화학 · 고2로 넣은 줄", "52", "", "-"]]);
});

// 내신의 올해(서버 thisSchoolYear)와 학년이 걸린 해(화면 gradeYear)는 따로 적은 셈이라, 넘어가는 날 앞뒤에서 같은지 본다(한국 시간)
Deno.test("내신의 올해 = 학년이 걸린 해: 1월 1일 · 2월 28일 · 3월 1일 · 12월 31일", () => {
  for (const [day, want] of [["2027-01-01", 2026], ["2027-02-28", 2026], ["2027-03-01", 2027], ["2027-12-31", 2027]] as const) {
    for (const t of ["00:00:00", "23:59:59"]) {
      const at = new Date(`${day}T${t}+09:00`);
      deepStrictEqual([W.thisSchoolYear(at), gradeYear(at)], [want, want], `${day} ${t}`);
    }
  }
});
