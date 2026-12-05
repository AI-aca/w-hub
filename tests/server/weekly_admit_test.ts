// 커트라인·1지망 판단·리포트 계산 단위 시험(DB 없음). 숫자는 손으로 계산한 값(문서 50 규칙).
// 참고사이트 admission·recommend·mockStats·fuSummary 와의 대조는 무작위 자료 10묶음(약 12만 건)으로 따로 함.
import { deepStrictEqual } from "node:assert";
import { admission, grpOf, GROUPS, isSchool, pvOf, recommend, SCHOOLS } from "../../supabase/functions/api/lib/weekly_admit.ts";
import { fuSummary, mockStats, pctOf, roundSubjects, sg, sumPct } from "../../supabase/functions/api/lib/weekly_report.ts";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

Deno.test("학교·그룹: 8개 학교가 4개 그룹에, 부산은 이름에만 붙음", () => {
  eq(SCHOOLS.length, 8); eq(GROUPS.length, 4);
  eq([grpOf("서울과학고"), grpOf("한국과학영재학교"), grpOf("대구과학고"), grpOf("세종과학예술영재학교"), grpOf("광주과학고"), grpOf("없는학교"), grpOf("")], [0, 0, 1, 2, 3, null, null]);
  eq([isSchool("경기과학고"), isSchool("경기"), isSchool("")], [true, false, false]);
});

Deno.test("판단 구간: 0 이상 안전, −10 이상 근접, −20 이상 소신, 그 아래 도전(경계 포함)", () => {
  eq([0, 12, -0.1, -10, -10.1, -20, -20.1, -300].map(pvOf), ["안전", "안전", "근접", "근접", "소신", "소신", "도전", "도전"]);
  eq(pvOf(null), null);
});

Deno.test("커트라인 판단: 커트라인이 있는 최근 3회만, 그룹마다 값이 있는 회차만 평균", () => {
  const trend = [1, 2, 3, 4, 5].map((round, i) => ({ round, math: 0, sci: 0, comp: 100 + 10 * i })); // 100,110,120,130,140
  // 회차 1은 커트라인 줄 없음, 2~5 있음 → 최근 3회 = 3·4·5. 그룹0 = 3:100, 4:빈 칸, 5:120 → 값 있는 3·5 만
  const cut = { 2: { 0: 90 }, 3: { 0: 100 }, 4: { 0: null, 1: 150 }, 5: { 0: 120 } };
  const a = admission(trend, cut);
  eq(a[0].rounds, [3, 5]); eq([a[0].cut, a[0].stu, a[0].m, a[0].pv], [110, 130, 20, "안전"]);
  eq(a[1].rounds, [4]); eq([a[1].cut, a[1].stu, a[1].m, a[1].pv], [150, 130, -20, "소신"]);
  eq([a[2].cut, a[2].stu, a[2].m, a[2].pv], [null, null, null, null]);
  eq(admission(trend, {}).every((x) => x.cut == null), true, "커트라인이 하나도 없으면 전부 빈 판단");
  eq(admission([], cut).every((x) => x.cut == null), true, "모의 종합이 없으면 빈 판단");
});

Deno.test("우리 판단: 안전인 첫 그룹, 없으면 차이가 가장 큰 그룹, 값이 없으면 null", () => {
  const g = (gi: number, m: number | null) => ({ gi, gname: GROUPS[gi], cut: m == null ? null : 100, stu: m == null ? null : 100 + m, m, pv: pvOf(m) });
  eq(recommend([g(0, -5), g(1, 3), g(2, 8), g(3, null)])!.gi, 1, "안전인 첫 그룹");
  eq(recommend([g(0, -30), g(1, -5), g(2, -12), g(3, null)])!.gi, 1, "차이가 가장 큰(가장 가까운) 그룹");
  eq(recommend([g(0, null), g(1, null), g(2, null), g(3, null)]), null);
});

Deno.test("상위 %: 석차(같은 점수는 같은 석차) ÷ 인원, 소수 첫째 자리(문서 61 1-5). 부호 문구", () => {
  eq([pctOf([10, 20, 30], 30), pctOf([10, 20, 30], 20), pctOf([10, 20, 30], 10), pctOf([20, 20], 20), pctOf([], 5)], [33.3, 66.7, 100, 50, null], "상위 % = 석차 ÷ 인원(같은 점수는 같은 석차), 작을수록 잘함 — 문서 61 1-5");
  eq([sg(3), sg(-3.04), sg(0), sg(null)], ["+3.0", "−3.0", "+0.0", ""]);
});

Deno.test("모의 성적표: 수학·과학 과목이 모두 있어야 합계, 만점이 모두 있어야 환산(60:40 → 120+80)", () => {
  const subjects = [{ id: 1, name: "대수", category: "수학", sort: 1 }, { id: 2, name: "기하", category: "수학", sort: 2 }, { id: 3, name: "물리", category: "과학", sort: 3 }];
  const recs = [
    { student_id: "a", subject_id: 1, value: 30 }, { student_id: "a", subject_id: 2, value: 30 }, { student_id: "a", subject_id: 3, value: 24 },
    { student_id: "b", subject_id: 1, value: 20 }, { student_id: "b", subject_id: 3, value: 15 }, // b 는 기하 없음 → 수학 합계 없음
    { student_id: "z", subject_id: 1, value: 40 }, // 수강생 아님 → 무시
  ];
  const S = mockStats({ students: ["a", "b"], subjects, recs, max: { 1: 40, 2: 30, 3: 30 }, cw: { m: 60, s: 40 } });
  eq([S.mx, S.sx, S.cnt], [70, 30, 1]);
  eq([S.by.a.ms, S.by.a.ss, S.by.a.tot], [60, 24, 84]);
  // 환산: 수학 60/70×100×1.2 = 102.857…, 과학 24/30×100×0.8 = 64 → 166.857…
  const cm = 60 / 70 * 100 * 1.2;
  eq(Math.abs(S.by.a.cm! - cm) < 1e-9 && Math.abs(S.by.a.cs! - 64) < 1e-9 && Math.abs(S.by.a.conv! - (cm + 64)) < 1e-9, true);
  eq([S.by.b.ms, S.by.b.conv], [undefined, undefined], "기하가 없는 학생은 수학 합계도 환산도 없음");
  eq(S.sub[1].vals, [30, 20], "과목 평균·상위 %는 그 과목 점수가 있는 학생 전체");
  eq(S.rank(S.by.a.conv!), 1);
  // 만점이 하나라도 없으면 환산 없음(합계는 있음)
  const N = mockStats({ students: ["a"], subjects, recs, max: { 1: 40, 2: null, 3: 30 }, cw: { m: 60, s: 40 } });
  eq([N.mx, N.by.a.ms, N.by.a.conv], [null, 60, undefined]);
  // 비율을 바꾸면 환산 비율도 같이: 50:50 → 100 + 100
  const H = mockStats({ students: ["a"], subjects, recs, max: { 1: 40, 2: 30, 3: 30 }, cw: { m: 50, s: 50 } });
  eq(Math.abs(H.by.a.cs! - 24 / 30 * 100) < 1e-9, true);
});

Deno.test("사후관리 한 줄: 1차는 없음, 지난 기간 안의 기록만 종류별 횟수(정해진 순서)", () => {
  const wins = [{ k: 1, upto: 3, from: "2027-01-16", to: "2027-02-06", label: "1/16 ~ 2/6" }, { k: 2, upto: 6, from: "2027-02-06", to: "2027-07-01", label: "2/6 ~ 6/30" }];
  const f = (d: string, kind: string, s = "a") => ({ student_id: s, on_date: d, kind });
  const L = [f("2027-01-20", "학부모 상담"), f("2027-01-21", "보충수업"), f("2027-01-22", "보충수업"), f("2027-02-06", "기타"), f("2027-01-15", "기타"), f("2027-01-30", "학생 상담", "b")];
  eq(fuSummary("a", 1, wins, L), null);
  eq(fuSummary("a", 2, wins, L), "지난 리포트 이후(1/16 ~ 2/6) 학원에서 보충수업 2회, 학부모 상담 1회를 진행했습니다.", "끝 날짜는 포함하지 않고, 시작 날짜는 포함");
  eq(fuSummary("c", 2, wins, L), null, "기록이 없으면 한 줄도 없음");
  eq(fuSummary("a", 3, wins, L), "지난 리포트 이후(2/6 ~ 6/30) 학원에서 기타 1회를 진행했습니다.", "3차는 2차 기간");
  eq(fuSummary("a", 4, wins, L), null, "없는 기간");
});

Deno.test("문서 61 1-3 반마다 과목(원장님 2026-12-06): 학생마다 자기 반이 본 과목으로 합계·만점·환산, 석차는 모두 함께 환산 점수로", () => {
  const subjects = [{ id: 1, name: "대수", category: "수학", sort: 1 }, { id: 2, name: "정수", category: "수학", sort: 2 }, { id: 3, name: "물리", category: "과학", sort: 3 }];
  // A반(a1·a2)만 정수를 봄, B반(b1)은 대수·물리만
  const recs = [["a1", 30, 15, 24], ["a2", 20, 10, 18], ["b1", 35, null, 27]].flatMap(([sid, x, y, z]) =>
    [[1, x], [2, y], [3, z]].filter(([, v]) => v != null).map(([subject_id, value]) => ({ student_id: sid as string, subject_id: subject_id as number, value: value as number })));
  const cls = { a1: 1, a2: 1, b1: 2 };
  const R = roundSubjects(subjects, { a1: { 1: 1, 2: 1, 3: 1 }, b1: { 1: 1, 3: 1 } }, cls);
  eq([R.used.map((s) => s.name), R.of("a2").map((s) => s.name), R.of("b1").map((s) => s.name), R.mixed], [["대수", "정수", "물리"], ["대수", "정수", "물리"], ["대수", "물리"], { m: true, s: false }]);
  const S = mockStats({ students: ["a1", "a2", "b1"], subjects, recs, max: { 1: 40, 2: 20, 3: 30 }, cw: { m: 60, s: 40 }, cls });
  const r1 = (v: number | undefined) => v == null ? v : Math.round(v * 10) / 10;
  eq([S.by.a1.ms, S.by.a1.mx, S.by.b1.ms, S.by.b1.mx, S.by.b1.sx], [45, 60, 35, 40, 30], "B반 학생은 대수만으로 수학 합계 35/40 — 빈칸 없음");
  eq(["a1", "a2", "b1"].map((k) => r1(S.by[k].conv)), [154, 108, 177], "환산 = 수학 백분율 × 1.2 + 과학 백분율 × 0.8");
  eq([S.cnt, S.rank(S.by.b1.conv!), S.rank(S.by.a1.conv!), S.rank(S.by.a2.conv!)], [3, 1, 2, 3], "석차는 세 명 모두 함께, 환산 점수로");
  eq([S.ms.avg, S.ss.avg, S.tot.avg, S.mixed], [null, 23, null, { m: true, s: false }], "만점이 다른 수학 합계·총점 평균은 비움, 과학은 그대로");
  eq([sumPct(S, S.by.b1, "ms"), sumPct(S, S.by.a1, "ms"), sumPct(S, S.by.a2, "ms"), sumPct(S, S.by.a1, "ss")], [33.3, 66.7, 100, 66.7], "수학 합계 상위 %는 만점 대비 백분율(87.5·75·50)로");
  eq(S.groups, [{ key: "1", ids: [1, 2, 3] }, { key: "2", ids: [1, 3] }]);
  // 반 정보를 주지 않으면 회차 하나로(전 규칙): 정수를 안 본 학생은 합계 없음
  const O = mockStats({ students: ["a1", "a2", "b1"], subjects, recs, max: { 1: 40, 2: 20, 3: 30 }, cw: { m: 60, s: 40 } });
  eq([O.by.b1.ms, O.cnt, O.mixed], [undefined, 2, { m: false, s: false }]);
});

Deno.test("문서 61 1-3 모든 반이 같은 과목을 본 회차는 반 정보를 줘도 값이 전과 똑같음(무작위 300회차)", () => {
  const subjects = [{ id: 1, name: "대수", category: "수학", sort: 1 }, { id: 2, name: "기하", category: "수학", sort: 2 }, { id: 3, name: "정수", category: "수학", sort: 3 }, { id: 4, name: "물리", category: "과학", sort: 4 }, { id: 5, name: "화학", category: "과학", sort: 5 }];
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let t = 0; t < 300; t++) {
    const took = subjects.filter((s, i) => i === 0 || i === 3 || rnd() < 0.6); // 이 회차에 모든 반이 본 과목
    const n = 2 + Math.floor(rnd() * 12), cls: Record<string, number> = {}, recs: { student_id: string; subject_id: number; value: number }[] = [];
    for (let i = 0; i < n; i++) {
      const sid = `s${i}`; cls[sid] = i % 3; // 반 3개, 반마다 첫 학생은 모든 과목을 봄
      for (const s of took) if (i < 3 || rnd() < 0.85) recs.push({ student_id: sid, subject_id: s.id, value: Math.round(rnd() * 400) / 10 });
    }
    const max = Object.fromEntries(subjects.map((s) => [s.id, rnd() < 0.05 ? null : 20 + Math.floor(rnd() * 3) * 10]));
    const cw = { m: 50 + Math.floor(rnd() * 3) * 5, s: 40 };
    const A = mockStats({ students: Object.keys(cls), subjects, recs, max, cw }), B = mockStats({ students: Object.keys(cls), subjects, recs, max, cw, cls });
    eq(B.mixed, { m: false, s: false });
    const pick = (S: typeof A) => JSON.stringify({ by: Object.fromEntries(Object.entries(S.by).map(([k, o]) => [k, [o.ms, o.ss, o.tot, o.cm, o.cs, o.conv, o.mx, o.sx]])), mx: S.mx, sx: S.sx, cnt: S.cnt, used: S.used,
      avg: [S.ms.avg, S.ss.avg, S.tot.avg, S.conv.avg, S.cm.avg, S.cs.avg], rank: S.conv.vals.map((v) => S.rank(v)), pct: Object.values(S.by).map((o) => [sumPct(S, o, "ms"), sumPct(S, o, "ss"), sumPct(S, o, "tot"), o.ms != null ? pctOf(S.ms.vals, o.ms) : null]) });
    eq(pick(B), pick(A), `회차 ${t}`);
  }
});
