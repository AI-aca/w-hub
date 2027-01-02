// 평가 계산 단위 시험(DB 없음). 숫자는 손으로 계산한 값(화면 짜임 '실전특강' 7절 — 원장님 기록표 기준).
// 기록표 산식과의 무작위 대조는 class_sheet_compare_test.ts.
import "../local/guard_first.ts"; // 맨 앞: 가져오는 서버 코드가 DB 에 닿는 모듈을 끌어와도 시험 DB 지킴이를 거침
import { deepStrictEqual, strictEqual } from "node:assert";
import { evaluate, type ExamIn, type Rec, type Review, weeksOf } from "../../supabase/functions/api/lib/weekly_eval.ts";
import { type EPart, type EScore, areasOf, type ExamOf, examOf, examStats } from "../../supabase/functions/api/lib/exam_calc.ts";
import { subjectsOn, trackOf } from "../../supabase/functions/api/lib/class_track.ts";
import { actionPlan, chartNote, hwLetter, mockTable, type Stats, strengths, summaryText, vsAvg, vsCut } from "../../supabase/functions/api/lib/weekly_report.ts";
import { FIELD_KO, valueKo } from "../../supabase/functions/api/lib/class_change.ts";
import { fix1, sign1 } from "../../supabase/functions/api/lib/round1.ts";
import { cause } from "../../supabase/functions/api/lib/weekly_focus.ts";
import { lowPick } from "../../supabase/functions/api/lib/class_focus.ts";
import { sameSubj } from "../../supabase/functions/api/lib/subject_name.ts";
import { withDefaults } from "../../supabase/functions/api/lib/week_default.ts";
import { classOn, type MoveRow } from "../../supabase/functions/api/lib/class_on.ts";
import { hwScore } from "../../supabase/functions/api/lib/week_score.ts";

const near = (a: number | null | undefined, b: number, m: string) => { if (a == null || Math.abs(a - b) > 1e-9) throw new Error(`${m}: ${a} ≠ ${b}`); };
const R = (session_id: number, student_id: string, subject_id: number, f: Partial<Rec>): Rec =>
  ({ session_id, student_id, subject_id, att: null, book: null, beh: null, nt: null, hw: null, act_g: null, ...f });
const V = (student_id: string, subject_id: number, no: number, score: number | null, state = "응시"): Review => ({ student_id, subject_id, no, score, state });
const ex = (m: Record<string, Record<number, number | "skip">>): ExamIn => ({
  rounds: [1, 2],
  of: (no, sid) => { const v = m[sid]?.[no]; return v == null ? null : v === "skip" ? "skip" : { math: null, sci: null, comp: v }; },
});
const base = {
  rules: { weights: { att: 5, book: 5, beh: 10, hw: 15, act: 5, test: 25, mock: 35 }, hw_scale: { A: 100, B: 60, C: 20, D: 0 }, note_penalty: 0, cat_weights: { 수학: 60, 과학: 40 } },
  subjects: [{ id: 1, name: "대수", category: "수학", sort: 1 }, { id: 2, name: "기하", category: "수학", sort: 2 }, { id: 3, name: "물리", category: "과학", sort: 3 }],
  sessions: [
    { id: 1, on_date: "2026-09-05", start_t: "18:30", week_label: "1주차" }, { id: 2, on_date: "2026-09-06", start_t: "15:00", week_label: "1주차" },
    { id: 3, on_date: "2026-09-12", start_t: "18:30", week_label: "2주차" }, { id: 4, on_date: "2026-09-13", start_t: "15:00", week_label: "2주차" },
  ],
  students: [{ student_id: "a", name: "가", name_no: 1 }, { student_id: "b", name: "나", name_no: 1 }, { student_id: "c", name: "다", name_no: 1 }],
};

Deno.test("주차 묶기: 같은 주차 이름 = 한 주", () => {
  const { weeks, weekOf } = weeksOf(base.sessions);
  deepStrictEqual(weeks.map((w) => [w.no, w.label, w.from, w.to]), [[1, "1주차", "2026-09-05", "2026-09-06"], [2, "2주차", "2026-09-12", "2026-09-13"]]);
  deepStrictEqual([...weekOf.entries()], [[1, 1], [2, 1], [3, 2], [4, 2]]);
});

Deno.test("7절 계산(손 계산): 출결·교재 = 수업마다, 태도 = 지적 횟수, 과제·적극성 등급 평균, 복습 = 복습 테스트(빼기 회 제외), 모의 몫 세 과목 공통, 빈 항목 0(본 점수가 없는 테스트는 몫을 뺌)", () => {
  const out = evaluate({ ...base,
    records: [
      R(1, "a", 1, { att: "지각", hw: "A", beh: 1, act_g: "A" }), R(2, "a", 1, { att: "결석", book: true, beh: 1, hw: "C" }), // 1주: 지각 1·결석 1(같은 주 두 수업을 따로 셈 — 원장님 결정 12-28)·미지참 1·지적 2회(횟수 × 3 — 총괄 결정 12-20, 옛 D3 '한 주 1회'를 바꿈)
      R(3, "a", 1, { att: "지각", act_g: "C" }), // 2주: 지각 1
    ],
    reviews: [V("a", 1, 1, 80), V("a", 1, 2, 50, "빼기"), V("b", 1, 1, 40, "빼기")],
    exam: ex({ a: { 1: 150, 2: "skip" }, c: { 1: 200 } }),
    subjectsOf: (sid) => sid === "a" ? [1, 2] : [1],
  });
  const a = out.rows.find((r) => r.student_id === "a")!;
  const c1 = a.comp[1];
  deepStrictEqual([c1.attendance, c1.textbook, c1.attitude, c1.homework, c1.activity, c1.test, c1.mock], [91, 95, 94, 60, 60, 80, 75]);
  near(a.sub[1], 91 * 0.05 + 95 * 0.05 + 94 * 0.1 + 60 * 0.15 + 60 * 0.05 + 80 * 0.25 + 75 * 0.35, "대수 종합 76.95");
  near(a.sub[2], (5 + 5 + 10 + 60 * 0.15 + 0 + 75 * 0.35) * 100 / 75, "기하 = 기록 없는 시간표 과목: 과제는 B(총괄 결정 01-01), 발표 0점, 안 본 테스트 25% 는 뺌 → 55.25 ÷ 75 × 100(모의 몫은 같게)");
  near(a.math, (a.sub[1] + a.sub[2]) / 2, "수학 = 과목 종합 평균"); near(a.final, a.math!, "과학 없으면 수학 그대로");
  deepStrictEqual(a.trend.map((t) => [t.round, t.comp]), [[1, 150]], "빼기 회는 추이에 없음");
  const b = out.rows.find((r) => r.student_id === "b")!;
  deepStrictEqual([b.comp[1].test, b.comp[1].off, b.comp[1].mock], [null, ["test"], 0], "복습이 빼기만 → 남는 회 없음 → 0점이 아니라 안 본 것(기록표와 일부러 다름), 시험 없음 → 0점");
  near(b.sub[1], 29 * 100 / 75, "출결·교재·태도 20 + 빈 과제 B 9, 테스트 25% 뺌");
  const c = out.rows.find((r) => r.student_id === "c")!;
  near(c.sub[1], (29 + 100 * 0.35) * 100 / 75, "모의 200 → 100: 64 ÷ 75 × 100 = 85.3");
  deepStrictEqual(out.list.map((r) => [r.student_id, r.rank]), [["c", 1], ["a", 2], ["b", 3]], "c 85.3 · a (76.95 + 73.67) ÷ 2 = 75.3 · b 38.7");
  const w = evaluate({ ...base, rules: { ...base.rules, weights: { ...base.rules.weights, mock: 0 } }, records: [], reviews: [], exam: ex({ c: { 1: 200 } }), subjectsOf: () => [1] });
  near(w.rows.find((r) => r.student_id === "c")!.sub[1], 29 * 100 / 40, "비율 합이 100 이 아니면 넣은 비율 합으로 나눠 100점 기준");
  near(out.st.final, (a.final! + b.final! + c.final!) / 3, "반 평균(0점 포함)");
});

Deno.test("같은 점수 같은 석차(1,1,3), 과학 과목이 있으면 수학:과학 비율", () => {
  const out = evaluate({ ...base, records: [R(1, "c", 3, { act_g: "B" }), R(1, "a", 1, { att: "출석" }), R(1, "b", 1, { att: "출석" })] /* 가 · 나는 출석만(점수 그대로 — 기록이 하나도 없으면 석차에서 빠짐) */, reviews: [], exam: ex({}), subjectsOf: () => [1] });
  const ranks = Object.fromEntries(out.list.map((r) => [r.student_id, r.rank]));
  deepStrictEqual([ranks.a, ranks.b], [2, 2], "a·b 같은 점수 → 같은 석차 2");
  const c = out.rows.find((r) => r.student_id === "c")!;
  near(c.sci, (29 + 60 * 0.05) * 100 / 75, "물리 = 20 + 빈 과제 B 9 + 적극성 B(60)×5%, 안 본 테스트 25% 뺌");
  near(c.final, 29 * 100 / 75 * 0.6 + c.sci! * 0.4, "최종 60:40");
  deepStrictEqual(ranks.c, 1);
});

Deno.test("시험 회차 계산: 환산 120·80, 안 본 과목 = 0점(수학도, 원장님 12-29), 빼기 = 회 빼기, 같은 점수 같은 석차, 기준 인원", () => {
  const P: EPart[] = [{ id: 1, key: 1, label: "수학", category: "수학", max: 100, sort: 0 }, { id: 2, key: 2, label: "물리", category: "과학", max: 30, sort: 1 },
    { id: 3, key: 3, label: "화학", category: "과학", max: 30, sort: 2 }];
  const sc = (part_id: number, student_id: string, score: number | null, state: EScore["state"] = "응시"): EScore => ({ part_id, student_id, score, state, class_id: 7 });
  const S = examStats(P, [sc(1, "x", 80), sc(2, "x", 15), sc(1, "w", 80), sc(2, "w", 15), sc(3, "w", 0), sc(2, "y", 30), sc(1, "z", 90, "빼기"), sc(1, "v", 50), sc(2, "v", 30), sc(3, "v", 30)],
    { km: 1.2, ks: 4 / 3 }, new Set(["x", "w", "y", "z"])); // 모의고사 환산 비율: 수학 100 × 1.2 = 120 · 과학 60 × 4/3 = 80
  near(S.by.x.conv, 80 / 100 * 120 + 15 / 60 * 80, "x 116"); near(S.by.w.conv, 116, "w 같은 값");
  near(S.by.y.conv, 30 / 60 * 80, "y 물리만 → 수학 0 · 화학 0 → 40");
  deepStrictEqual([S.skip.has("z"), S.ranked.has("v"), S.cnt, S.rank(S.by.y.conv!)], [true, false, 3, 3], "z 빼기, v 는 기준 인원 밖, y 도 석차에 듦");
  deepStrictEqual([S.rank(S.by.x.conv!), S.rank(S.by.w.conv!)], [1, 1]);
  deepStrictEqual(examOf(S, "z", () => ""), "skip");
  deepStrictEqual(examOf(S, "x", (k) => P[k - 1].label), { math: 80, sci: 15 / 60 * 100, comp: 116, part: ["화학"], areas: { 수학: 80, 물리: 50, 화학: 0 } }); // areas = 영역마다 100점 눈금, 안 본 영역은 0(mock_mode subject)
  const N = examStats(P, [sc(1, "v", 50), sc(2, "v", 30), sc(3, "v", 30)], { km: 1.2, ks: 4 / 3 }, null);
  deepStrictEqual([N.cnt, N.rank(N.by.v.conv!)], [1, 1], "응시자 전체 기준이면 수강생 밖도 석차");
});

Deno.test("안 본 과목은 0점(원장님 결정 12-29), 손셈: 환산 · 석차 · 과목 칸 · 두 셈 방식의 최종 · 리포트 성적표 · 안 본 회와 넣기 전은 전과 같음", () => {
  const P: EPart[] = [["대수", "수학", 40], ["기하", "수학", 60], ["물리", "과학", 30], ["화학", "과학", 30]].map(([label, category, max], i) => ({ id: i + 1, key: i + 1, label: label as string, category: category as string, max: max as number, sort: i }));
  const row = (sid: string, v: (number | null)[], st: EScore["state"] = "응시"): EScore[] => v.flatMap((score, i) => score == null ? [] : [{ part_id: i + 1, student_id: sid, score, state: st, class_id: 7 }]);
  const conv = { km: 1.2, ks: 4 / 3 }, name = (k: number) => P[k - 1].label;
  const all: [string, (number | null)[]][] = [
    ["다봄", [32, 48, 24, 12]], // 수학 80% · 과학 60% → 96 + 48 = 144
    ["수학만", [32, 48, null, null]], // 96 + 0 = 96
    ["과학만", [null, null, 24, 21]], // 0 + 45/60 × 80 = 60(전에는 안 본 회)
    ["대수안봄", [null, 45, 30, 15]], // 45/100 × 120 = 54, 45/60 × 80 = 60 → 114
    ["과학0점", [32, 48, 0, 0]], // 수학만과 같은 값
  ];
  const S = examStats(P, [...all.flatMap(([n, v]) => row(n, v)), { part_id: 1, student_id: "미응시", score: null, state: "미응시", class_id: 7 }], conv, null);
  const r6 = (v: number | null | undefined) => v == null ? null : Math.round(v * 1e6) / 1e6;
  const want: Record<string, number | null> = { 다봄: 144, 수학만: 96, 과학만: 60, 대수안봄: 114, 과학0점: 96, 미응시: null };
  deepStrictEqual(Object.fromEntries(Object.entries(S.by).map(([k, o]) => [k, r6(o.conv)])), want);
  deepStrictEqual(["다봄", "대수안봄", "수학만", "과학0점", "과학만"].map((k) => S.rank(S.by[k].conv!)), [1, 2, 3, 3, 5], "석차: 안 본 학생이 다 본 학생 아래, 0점을 받은 학생과 같음");
  deepStrictEqual([S.cnt, r6(S.conv.avg), r6(S.sub[3].avg)], [5, (144 + 96 + 60 + 114 + 96) / 5, (24 + 0 + 24 + 30 + 0) / 5], "평균도 0점으로");
  const E = (sid: string) => examOf(S, sid, name) as ExamOf;
  deepStrictEqual([E("수학만"), E("과학만")].map((x) => [r6(x.math), r6(x.sci), r6(x.comp), x.part, x.areas]), [
    [80, 0, 96, ["물리", "화학"], { 대수: 80, 기하: 80, 물리: 0, 화학: 0 }], [0, 75, 60, ["대수", "기하"], { 대수: 0, 기하: 0, 물리: 80, 화학: 70 }]]);
  deepStrictEqual({ ...E("수학만"), part: null }, E("과학0점"), "안 본 과목과 0점은 표시만 다르고 값이 같음");
  deepStrictEqual([S.by.수학만[3], S.by.수학만.zero], [undefined, [3, 4]], "과목 칸 원점수는 빈 채(엑셀 백업에서 안 봄과 0점을 가름)");
  deepStrictEqual(examOf(S, "미응시", name), null, "한 과목도 안 본 회는 전처럼 셈에서 뺌");
  // 두 셈 방식 모두: 안 본 학생 = 0점을 받은 학생, 다 본 학생은 다른 학생이 안 봤든 0점이든 값이 같음
  const subjects = P.map((p) => ({ id: p.key, name: p.label, category: p.category, sort: p.sort })), students = all.map(([n], i) => ({ student_id: n, name: n, name_no: i + 1 }));
  for (const mock_mode of ["subject", "avg"]) {
    const out = evaluate({ ...base, subjects, students, rules: { ...base.rules, mock_mode }, records: [], reviews: [], exam: { rounds: [1], of: (_, sid) => examOf(S, sid, name) }, subjectsOf: () => [1, 2, 3, 4] });
    const of = (n: string) => out.rows.find((r) => r.student_id === n)!;
    deepStrictEqual([of("수학만").final, of("수학만").sub, of("수학만").rank], [of("과학0점").final, of("과학0점").sub, of("과학0점").rank], mock_mode);
    deepStrictEqual(["수학만", "과학만", "대수안봄"].map((n) => of(n).final! < of("다봄").final!), [true, true, true], `${mock_mode}: 다 본 학생 아래`);
    // 리포트 성적표: 안 본 과목 칸이 0(평균 · 상위 % 도 나옴)
    const T = mockTable(of("과학만"), 1, 1, subjects, () => S, () => "")[0], c = (l: string) => T.rows.find((x) => x.label === l)!.c;
    deepStrictEqual([c("대수").v, c("수학 합계").v, c("수학 합계").max, c("과학 합계").v, r6(T.conv.v), T.miss], [0, 0, 100, 45, 60, ["대수", "기하"]]);
    deepStrictEqual([c("대수").avg != null, c("수학 합계").avg != null, c("총점").avg != null], [true, true, true]);
  }
  // 아직 아무도 넣지 않은 과목은 안 본 것이 아니다: 과목 칸은 비고, 수학을 아무도 넣기 전이면 환산이 없음(전과 같음)
  const onlySci = examStats(P, [...row("a", [null, null, 24, 21]), ...row("b", [null, null, 30, null])], conv, null);
  deepStrictEqual([onlySci.by.a.conv, onlySci.cnt, areasOf(onlySci, "a", name), areasOf(onlySci, "b", name)], [undefined, 0, { 물리: 80, 화학: 70 }, { 물리: 100, 화학: 0 }]);
  const onlyMath = examStats(P, row("a", [32, 48, null, null]), conv, null);
  deepStrictEqual([r6(onlyMath.by.a.conv), areasOf(onlyMath, "a", name)], [96, { 대수: 80, 기하: 80 }]);
});

Deno.test("반 이력(lib/class_on.ts 를 학생 번호로 — dashboard.ts trackOf): 그 날짜의 반 · 휴회 · 옮겨 온 표시", () => {
  const mv = (id: number, on_date: string, from_class: number | null, to_class: number | null, kind: string) =>
    ({ id, student_id: "a", on_date, from_class, to_class, kind, note: "", by: "", at: "", ver: 1 });
  const T = trackOf(new Map([
    ["a", { e: { student_id: "a", class_id: 1, status: "active" }, moves: [mv(1, "2026-10-18", 2, 1, "승급"), mv(2, "2026-11-01", null, null, "휴회"), mv(3, "2026-11-15", null, null, "복귀")] }],
    ["b", { e: { student_id: "b", class_id: 2, status: "paused" }, moves: [] }],
  ]));
  deepStrictEqual([T.classOn("a", "2026-10-17"), T.classOn("a", "2026-10-18"), T.classOn("a", "2026-12-01"), T.classOn("b", "2026-10-01"), T.classOn("x", "2026-10-01")], [2, 1, 1, 2, null]);
  deepStrictEqual([T.pausedOn("a", "2026-10-31"), T.pausedOn("a", "2026-11-01"), T.pausedOn("a", "2026-11-15"), T.pausedOn("b", "2026-10-01")], [false, true, false, true]);
  deepStrictEqual([T.movedIn("a", "2026-12-01"), T.movedIn("a", "2026-10-01")], [{ on_date: "2026-10-18", from_class: 2 }, null]);
});

Deno.test("학생이 듣는 과목(subjectsOn): 옮겨 간 반의 과목은 옮긴 뒤 그 수업 날이 한 번 지난 다음부터(원장님 답 12-24, 항목 185)", () => {
  const mv = (id: number, on_date: string, from_class: number | null, to_class: number, kind: string) => ({ id, student_id: "s", on_date, from_class, to_class, kind, note: "", by: "", at: "", ver: 1 });
  const of = (class_id: number, moves: ReturnType<typeof mv>[]) => trackOf(new Map([["s", { e: { student_id: "s", class_id, status: "active" }, moves }]]));
  // 반 1 = 과목 1 · 3, 반 2 = 과목 1 · 2(기하). 수업 날 9-05 · 9-12 · 9-19(9-19 에 반 2 는 과목 4 도 처음)
  const cells = ["2026-09-05", "2026-09-12", "2026-09-19"].flatMap((on_date) => [[1, 1], [1, 3], [2, 1], [2, 2]].map(([class_id, subject_id]) => ({ on_date, class_id, subject_id }))).concat([{ on_date: "2026-09-19", class_id: 2, subject_id: 4 }]);
  const end = "9999-12-31", moved = of(2, [mv(1, "2026-09-10", 1, 2, "승급")]);
  const run = (tr: ReturnType<typeof trackOf>, upto: string, today: string) => subjectsOn(tr, "s", cells, upto, today).sort();
  deepStrictEqual(run(moved, end, "2026-09-10"), [1, 3], "옮긴 날: 새 과목 없음");
  deepStrictEqual(run(moved, end, "2026-09-12"), [1, 3], "수업 당일: 아직(기록을 넣으면 셈이 셈)");
  deepStrictEqual(run(moved, end, "2026-09-13"), [1, 2, 3], "수업 날이 지남: 기하부터. 아직 안 한 과목 4 는 아님");
  deepStrictEqual(run(moved, end, "2026-09-20"), [1, 2, 3, 4]);
  deepStrictEqual(run(moved, "2026-09-05", "2026-12-01"), [1, 3], "이미 끝난 기간: 나중 반의 과목 없음");
  deepStrictEqual(run(of(2, []), end, "2026-09-01"), [1, 2, 4], "안 옮긴 학생: 시간표 그대로");
  deepStrictEqual(run(of(2, [mv(1, "2026-09-10", null, 2, "입반")]), end, "2026-09-10"), [1, 2, 4], "처음 들어온 반: 시간표 그대로");
  deepStrictEqual(run(of(2, [mv(1, "2026-03-10", 1, 2, "승급")]), end, "2026-09-01"), [1, 2, 4], "지난 학기에 옮김: 지금 반만(옛 반 과목 3 없음)");
  deepStrictEqual(run(of(1, [mv(1, "2026-09-06", 1, 2, "기타"), mv(2, "2026-09-08", 2, 1, "바로잡음")]), end, "2026-12-01"), [1, 3], "바로잡음: 옮기지 않은 것과 같음");
});

Deno.test("학생이 듣는 과목(subjectsOn): 수학 반과 과학 반을 따로 두는 과정은 과학 과목만 과학 반의 시간표로 — 반마다 첫 반 · 옮겨 간 반 규칙이 따로(원장님 12-31)", () => {
  const mv = (id: number, on_date: string, from_class: number | null, to_class: number, kind: string) => ({ id, student_id: "s", on_date, from_class, to_class, kind, note: "", by: "", at: "", ver: 1 });
  const of = (class_id: number, moves: ReturnType<typeof mv>[], sci: ReturnType<typeof mv>[]) => trackOf(new Map([["s", { e: { student_id: "s", class_id, status: "active" }, moves, sci }]]));
  // 반 1 = 대수 1 · 물리 11, 반 2 = 대수 1 · 기하 2 · 화학 12(9-19 에 지학 13 도 처음). 수업 날 9-05 · 9-12 · 9-19
  const cells = ["2026-09-05", "2026-09-12", "2026-09-19"].flatMap((on_date) => [[1, 1], [1, 11], [2, 1], [2, 2], [2, 12]].map(([class_id, subject_id]) => ({ on_date, class_id, subject_id }))).concat([{ on_date: "2026-09-19", class_id: 2, subject_id: 13 }]);
  const run = (tr: ReturnType<typeof trackOf>, today: string, split = true) => subjectsOn(tr, "s", cells, "9999-12-31", today, split ? (id) => id > 10 : undefined).sort((a, b) => a - b);
  const sci = of(1, [], [mv(1, "2026-09-10", 1, 2, "승급")]);
  deepStrictEqual(run(sci, "2026-09-12"), [1, 11], "과학 반만 옮김 · 수업 당일: 새 반의 과학 과목은 아직");
  deepStrictEqual(run(sci, "2026-09-13"), [1, 11, 12], "수업 날이 지남: 새 과학 반의 화학부터. 그 반의 수학 과목(기하)은 아님");
  deepStrictEqual(run(sci, "2026-09-20"), [1, 11, 12, 13]);
  const math = of(2, [mv(1, "2026-09-10", 1, 2, "승급")], [mv(2, "2026-09-10", null, 1, "승급")]);
  deepStrictEqual(run(math, "2026-09-20"), [1, 2, 11], "수학 반만 옮김: 기하가 더해지고 과학은 옛 반 그대로(화학 · 지학 없음)");
  deepStrictEqual(run(sci, "2026-09-20", false), [1, 11], "따로 두지 않는 과정: 지금 반의 과목만");
});

Deno.test("복습 테스트: 점수를 적은 회만 평균 — 미응시 · 빼기 · 빈칸은 안 본 것(원장님 12-31), 셀 회가 없으면 0점이 아니라 없음", () => {
  const out = evaluate({ ...base, records: [], exam: ex({}), subjectsOf: () => [1],
    reviews: [V("a", 1, 1, 90), V("a", 1, 2, null, "미응시"), V("b", 1, 1, 70, "빼기"), V("b", 1, 2, 50), V("c", 1, 1, 40, "빼기")] });
  const t = (sid: string) => out.rows.find((r) => r.student_id === sid)!.comp[1].test;
  deepStrictEqual([t("a"), t("b"), t("c")], [90, 50, null]);
});

Deno.test("과정 설정 셈 방식(총괄 결정 12-19): 모의 몫 과목마다 · 적극성 발표 횟수 · 테스트 수업마다 · 과제 등급표(hw_scale). 기본값은 기록표 셈 그대로", () => {
  // 모의 2회: a = 1회 대수 30/40(75) · 기하 15/30(50) · 물리 24/30(80), 환산 150 / 2회 대수 20/40(50) · 기하 없음, 환산 100
  const exA: ExamIn = { rounds: [1, 2], of: (no, sid) => sid !== "a" ? null : no === 1
    ? { math: null, sci: null, comp: 150, areas: { 대수: 75, 기하: 50, 물리: 80 } } : { math: null, sci: null, comp: 100, areas: { 대수: 50 } as Record<string, number> } };
  const records = [R(1, "a", 1, { hw: "A", act_g: "B", act: 3, test: 80 }), R(3, "a", 1, { hw: "B", act: 2, test: null }), R(4, "a", 1, { test: 60 }), R(2, "a", 2, { act: 30, test: 90 })];
  const reviews = [V("a", 1, 1, 70), V("a", 1, 2, 50)];
  const run = (more: Record<string, unknown>, records1 = records) => evaluate({ ...base, rules: { ...base.rules, ...more }, records: records1, reviews, exam: exA, subjectsOf: () => [1, 2, 3] }).rows.find((r) => r.student_id === "a")!;
  const old = records.map((r) => ({ ...r, act: null, test: null })); // 등급 · 복습만 넣던 자료
  const d = run({}, old), dm = run({ mock_mode: "avg", act_mode: "grade", test_mode: "review", hw_scale: { A: 100, B: 60, C: 20, D: 0 } }, old);
  deepStrictEqual(JSON.stringify(d.comp), JSON.stringify(dm.comp), "기본값 = 셈 방식을 적지 않은 것과 같음");
  deepStrictEqual([d.comp[1].mock, d.comp[2].mock, d.comp[1].activity, d.comp[1].test, d.comp[1].homework], [62.5, 62.5, 60, 60, 80], "기록표 꼴: 모의 (150 + 100) / 2 / 2 · 적극성 B · 복습 평균 · 과제 (A5 + B3) / 2 × 20");
  const s = run({ mock_mode: "subject" });
  deepStrictEqual([s.comp[1].mock, s.comp[2].mock, s.comp[3].mock], [62.5, 50, 80], "과목마다: 대수 (75 + 50) / 2 · 기하 50(본 회 하나) · 물리 80");
  const c = run({ act_mode: "count" });
  deepStrictEqual([c.comp[1].activity, c.comp[1].actN, c.comp[2].activity], [25, 5, 100], "발표 1회 5점: 대수 5회 = 25, 기하 30회 = 최대 100");
  const w = run({ test_mode: "week" });
  deepStrictEqual([w.comp[1].test, w.comp[2].test, w.comp[3], w.agg.test], [70, 90, undefined, 80], "수업마다: 대수 (80 + 60) / 2(빈칸 = 안 봄), 기하 90, 물리는 넣은 값이 하나도 없어 과목째 뺌(항목 186) · 평균은 넣은 과목만");
  const h = run({ hw_scale: { A: 90, B: 50, C: 10, D: 0 } });
  deepStrictEqual(h.comp[1].homework, 70, "과제 등급표를 바꾸면 그 값으로: (90 + 50) / 2");
});

Deno.test("낮은 까닭의 태도 지적 횟수: 1회에 빼는 점수를 바꿔도(3 · 4 · 50) 넣은 횟수 그대로, 0점까지 깎여도 그대로", () => {
  for (const beh of [3, 4, 50]) {
    const c = evaluate({ ...base, rules: { ...base.rules, points: { beh } }, records: [R(1, "a", 1, { beh: 2 }), R(3, "a", 1, { beh: 1 })], reviews: [], exam: ex({}), subjectsOf: () => [1] }).rows.find((r) => r.student_id === "a")!.comp[1];
    deepStrictEqual([c.attitude, cause(c).split(" · ").at(-1)], [Math.max(0, 100 - beh * 3), "태도 지적 3회"]);
  }
});

// ── 경계 값(총괄 지시 12-21 '계산 끝에서 끝까지'): 손으로 셈한 기대 값 ──
Deno.test("과목 하위 3(lowPick — 총괄 결정 12-25): 과목 반 평균보다 낮은 학생 가운데 가장 낮은 셋, 평균과 같거나 높으면 안 잡음", () => {
  const P = (xs: (number | null)[]) => lowPick(xs.map((v, i) => ({ i, v })), (r) => r.v).map((r) => r.i);
  deepStrictEqual(P([90, 80, 70]), [2], "셋 반: 예전에는 셋 다");
  deepStrictEqual(P([90, 10, 20, 30, 40, 95, 99]), [1, 2, 3], "낮은 넷 가운데 셋");
  deepStrictEqual([P([70, 70, 70]), P([null, 50]), P([]), P([null, 60, 40])], [[], [], [], [2]], "모두 같음 · 하나 · 없음 · 빈 값은 평균에 안 들어감");
});

Deno.test("같은 과목으로 보는 이름(sameSubj): 띄어쓰기 · 생물 = 생명과학 · 지학 = 지구과학", () => {
  deepStrictEqual([["생물", "생명과학"], ["지구 과학", "지학"], ["물 리", "물리"], ["대수", "정수"], ["", ""]].map(([a, b]) => sameSubj(a, b)), [true, true, true, false, false]);
});

Deno.test("경계: 태도·출결·교재는 0 아래로 안 감 · 적은 0점은 0으로 셈(미응시 · 빈 칸은 안 셈) · 모의 0점은 본 회", async () => {
  const ss = Array.from({ length: 21 }, (_, i) => ({ id: 100 + i, on_date: new Date(Date.UTC(2026, 8, 5 + 7 * i)).toISOString().slice(0, 10), start_t: "18:30", week_label: `${i + 1}주차` }));
  const out = evaluate({ ...base, sessions: ss,
    records: [...ss.map((s) => R(s.id, "a", 1, { att: "결석", book: true })), R(100, "a", 1, { beh: 34, hw: "A" }), R(101, "a", 1, { hw: null }), R(100, "b", 1, { beh: 33 })],
    reviews: [V("a", 1, 1, 0), V("a", 1, 2, 100), V("b", 1, 1, null, "미응시"), V("b", 1, 2, 80), V("b", 1, 3, null), V("c", 1, 1, 0)],
    exam: ex({ a: { 1: 0 } }), subjectsOf: () => [1] });
  const a = out.rows.find((r) => r.student_id === "a")!, b = out.rows.find((r) => r.student_id === "b")!, c = out.rows.find((r) => r.student_id === "c")!;
  deepStrictEqual([a.comp[1].attendance, a.comp[1].textbook, a.comp[1].attitude, a.comp[1].homework, a.comp[1].test, a.comp[1].mock], [0, 0, 0, 100, 50, 0],
    "결석 21주 = 100 − 105 → 0 · 미지참 21주 → 0 · 지적 34회 = 100 − 102 → 0 · 과제 빈 칸은 안 셈(A 하나 = 100) · 복습 0·100 → 50");
  near(a.sub[1], 100 * 0.15 + 50 * 0.25, "가 대수 27.5");
  deepStrictEqual([b.comp[1].attitude, b.comp[1].test, c.comp[1].test], [1, 80, 0], "지적 33회 = 1 · 미응시는 빼고 80(점수 없는 칸 안 셈) · 0점 하나 → 0");
  deepStrictEqual(a.trend.map((t) => [t.round, t.comp]), [[1, 0]], "모의 0점 = 본 회(추이에 남음)");
  deepStrictEqual([80, 79.99, 50, 49.99, 20, 19.99, 0, null].map((v) => hwLetter(v)), ["A", "B", "B", "C", "C", "D", "D", "-"], "리포트 과제 등급 글자 경계(80 · 50 · 20)");
});

Deno.test("반 하위 5(focusTop, 손 계산): 낮은 차례 · 같은 점수는 학생 목록 차례(서버는 반 · 이름 · 동명 번호 차례로 줌) · 딱 5명에서 자름 · 5번째 동점자는 목록 뒤쪽이 빠짐", async () => {
  const { focusTop } = await import("../../supabase/functions/api/areas/weekly/focus.ts");
  // 모의 몫만 다르게: 과목 종합 = 출결·교재·태도 20 + 빈 과제 B 9 + 모의(환산 ÷ 2) × 0.35 를 안 본 테스트를 뺀 75 로 나눈 100점, 수학 한 과목이면 최종 = 종합
  const st = ["a", "b", "c", "d", "e", "f", "g", "h"].map((k, i) => ({ student_id: k, name: `가상${i}`, name_no: 1 }));
  const comp: Record<string, number> = { a: 100, b: 80, c: 80, d: 120, e: 60, f: 80, g: 140, h: 100 };
  const out = evaluate({ ...base, students: st, records: [], reviews: [], exam: ex(Object.fromEntries(Object.entries(comp).map(([k, v]) => [k, { 1: v }]))), subjectsOf: () => [1] });
  near(out.rows.find((r) => r.student_id === "e")!.final, (29 + 30 * 0.35) * 100 / 75, "e = (29 + 30 × 0.35) ÷ 75 × 100 = 52.7");
  deepStrictEqual(out.list.map((r) => [r.student_id, r.rank]), [["g", 1], ["d", 2], ["a", 3], ["h", 3], ["b", 5], ["c", 5], ["f", 5], ["e", 8]], "높은 차례, 같은 점수는 같은 석차(목록 차례 그대로)");
  deepStrictEqual(focusTop(out.list).map((r) => r.student_id), ["e", "b", "c", "f", "a"], "낮은 5명: e(60) · b·c·f(80, 목록 차례) · a(100) — 같은 100 인 h 는 목록 뒤라 빠짐");
  // 4명(g 140 · d 120 · a 100 · h 100 → 모의 몫만 다름): 평균 모의 115 → 최종도 평균 아래는 a · h 뿐(원장님 12-22 18번 — 예전에는 4명 모두)
  deepStrictEqual(focusTop(out.list.slice(0, 4)).map((r) => r.student_id), ["a", "h"], "5명 이하 반: 반 평균보다 낮은 학생만");
});

Deno.test("반 하위 5 작은 반(focusPick, 손 계산 — 원장님 12-22 18번): 3명 · 5명 · 6명 반 · 평균과 같은 점수 · 동점", async () => {
  const { focusPick } = await import("../../supabase/functions/api/lib/class_focus.ts");
  const ids = (xs: { id: string }[]) => xs.map((x) => x.id);
  const of = (o: Record<string, number | null>) => Object.entries(o).map(([id, final]) => ({ id, final }));
  // 3명: 70 · 80 · 90 → 평균 80. 80 은 평균과 같아 빠짐 → 70 한 명
  deepStrictEqual(ids(focusPick(of({ a: 90, b: 70, c: 80 }))), ["b"], "3명 반: 평균(80)보다 낮은 70 만");
  // 3명: 60 · 62 · 100 → 평균 74 → 60 · 62(낮은 차례)
  deepStrictEqual(ids(focusPick(of({ a: 100, b: 62, c: 60 }))), ["c", "b"], "3명 반: 평균(74) 아래 둘, 낮은 차례");
  // 5명: 50 · 60 · 70 · 80 · 90 → 평균 70 → 50 · 60(70 은 평균과 같음)
  deepStrictEqual(ids(focusPick(of({ a: 90, b: 80, c: 70, d: 60, e: 50 }))), ["e", "d"], "5명 반: 평균(70)보다 낮은 둘");
  // 6명: 50 · 60 · 70 · 80 · 90 · 100 → 지금대로 아래 5명(평균 75 와 상관없이)
  deepStrictEqual(ids(focusPick(of({ a: 100, b: 90, c: 80, d: 70, e: 60, f: 50 }))), ["f", "e", "d", "c", "b"], "6명 반: 아래에서 5명");
  // 모두 같은 점수(평균과 같음) → 아무도 잡지 않음 · 나눗셈 오차(0.1 + 0.2 꼴)에도 같은 점수는 빠짐
  deepStrictEqual(ids(focusPick(of({ a: 80, b: 80, c: 80 }))), [], "모두 평균과 같으면 없음");
  deepStrictEqual(ids(focusPick(of({ a: 0.1, b: 0.1, c: 0.1 }))), [], "소수 점수도 평균과 같으면 없음");
  // 동점이 있는 4명: 60 · 60 · 90 · 90 → 평균 75 → 60 둘(받은 차례 그대로)
  deepStrictEqual(ids(focusPick(of({ x: 90, p: 60, y: 90, q: 60 }))), ["p", "q"], "동점 반: 평균 아래 동점 둘, 받은 차례");
  // 2명: 85 · 86 → 평균 85.5 → 85 한 명 · 1명 반 → 평균과 같아 없음 · 평가 없는 학생(점수 없음)은 반 인원에 넣지 않음
  deepStrictEqual(ids(focusPick(of({ a: 86, b: 85 }))), ["b"], "2명 반");
  deepStrictEqual(ids(focusPick(of({ a: 70 }))), [], "1명 반: 평균과 같아 없음");
  deepStrictEqual(ids(focusPick(of({ a: 90, b: 70, c: 80, d: null, e: null, f: null }))), ["b"], "점수 없는 줄은 세지 않음(3명 반)");
});

Deno.test("기록 없음(총괄 12-23): 기록이 하나도 없는 학생은 점수는 그대로 셈하되 석차 · 반 통계에서만 빠진다 — 기록 있는 학생만인 반은 결과가 그대로", () => {
  // 무작위 반(씨앗 고정): 학생 네 명 모두 기록이 적어도 하나. 가상의 '기록 없는 학생' x 를 넣은 셈과 뺀 셈을 견준다
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
  for (let t = 0; t < 30; t++) {
    const four = ["a", "b", "c", "d"];
    const records = four.flatMap((sid) => [R(1 + Math.floor(rnd() * 4), sid, pick([1, 2, 3]), { att: pick([null, "출석", "지각", "결석"]), hw: pick([null, "A", "B", "C", "D"]), beh: pick([null, 0, 1, 2]), book: pick([null, true]) })]);
    const reviews = four.filter(() => rnd() < 0.5).map((sid) => V(sid, 1, 1, Math.floor(rnd() * 100)));
    const exam = ex({ a: { 1: 120 + Math.floor(rnd() * 80) }, c: { 2: Math.floor(rnd() * 200) } });
    const students = four.map((sid) => ({ student_id: sid, name: sid, name_no: 1 }));
    const subjectsOf = () => [1, 2, 3];
    const only = evaluate({ ...base, students, records, reviews, exam, subjectsOf });
    // 기록 있는 학생만: 모든 학생이 석차 목록에 있고 nrec ≥ 1 (고치기 전 = rows 중 점수 있는 학생 전부)
    deepStrictEqual(only.list.map((r) => r.student_id).sort(), only.rows.filter((r) => r.final != null).map((r) => r.student_id).sort(), "기록 있는 학생만: 석차 목록 = 점수 있는 학생 전부");
    if (only.rows.some((r) => r.nrec < 1)) throw new Error("기록 있는 학생의 nrec 가 0");
    // 기록 없는 학생 x(시간표 과목은 같음 — 감점식이라 점수는 27 근처로 나옴)를 섞은 반
    const mixed = evaluate({ ...base, students: [...students, { student_id: "x", name: "x", name_no: 1 }], records, reviews, exam, subjectsOf });
    const x = mixed.rows.find((r) => r.student_id === "x")!;
    deepStrictEqual([x.nrec, x.rank, mixed.list.some((r) => r.student_id === "x")], [0, 0, false], "기록 없는 학생: nrec 0 · 석차 없음 · 목록에 없음");
    near(x.final, 20 * 100 / 75, "점수 셈은 그대로(출결 · 교재 · 태도 감점식 100점 × 비율 20 ÷ 안 본 테스트를 뺀 75)");
    deepStrictEqual(mixed.st, only.st, "반 통계는 x 를 뺀 셈과 같다");
    deepStrictEqual(mixed.list.map((r) => [r.student_id, r.rank, r.final]), only.list.map((r) => [r.student_id, r.rank, r.final]), "석차 · 최종은 x 를 뺀 셈과 같다");
    deepStrictEqual(mixed.rows.filter((r) => r.student_id !== "x"), only.rows, "다른 학생 줄은 한 글자도 같다");
  }
  // 모의고사만 본 학생 · 복습 테스트만 넣은 학생은 기록 있음(석차에 남음 — 위 7절 시험의 다 · 나와 같은 자리)
  const o = evaluate({ ...base, records: [], reviews: [V("b", 1, 1, 40, "빼기")], exam: ex({ c: { 1: 200 } }), subjectsOf: () => [1] });
  deepStrictEqual(o.rows.map((r) => [r.student_id, r.nrec]), [["a", 0], ["b", 1], ["c", 1]]);
  deepStrictEqual(o.list.map((r) => r.student_id), ["c", "b"]);
});

Deno.test("소수 한 자리(fix1 · sign1): 둘째 자리 5 는 올림 — 80.85 가 소수 오차로 80.8 로 보이지 않게 · 빈 값 '-' · 0.0 으로 보이는 차이에 빼기 없음", () => {
  // 0.00 ~ 200.00 을 0.01 씩 모두: 정수 셈(백분의 일)으로 반올림한 글자와 같음
  for (let c = 0; c <= 20000; c++) { const t = Math.floor((c + 5) / 10); deepStrictEqual(fix1(c / 100), `${Math.floor(t / 10)}.${t % 10}`, `${c / 100}`); }
  deepStrictEqual([fix1(80.85), fix1(73.05), fix1(99.95), fix1(99.94), fix1(0), fix1(null), fix1(undefined), fix1(NaN)], ["80.9", "73.1", "100.0", "99.9", "0.0", "-", "-", "-"]);
  deepStrictEqual([sign1(1.25), sign1(-1.25), sign1(-1e-14), sign1(-0.04), sign1(-0.05), sign1(0), sign1(null)], ["+1.3", "−1.3", "+0.0", "+0.0", "−0.1", "+0.0", ""]);
});

Deno.test("석차에 드는 학생은 기록이 없어도 과제가 0점이 아니다(총괄 결정 01-01): 엑셀 방식 모의만 64 → 76 · 복습만 · 기록도 점수도 없으면 그대로 · 기본 방식은 빈 과제를 빼고 셈", () => {
  const run = (rules: Record<string, unknown>) => evaluate({ ...base, rules: { ...base.rules, ...rules } as typeof base.rules, records: [], reviews: [V("b", 1, 1, 80)], exam: { rounds: [1, 2], of: (no: number, sid: string) => sid === "a" && no === 1 ? { math: 80, sci: null, comp: 160, areas: { 대수: 80 } } : null }, subjectsOf: () => [1] });
  const xl = run({}), of = (o: typeof xl, id: string) => { const r = o.rows.find((x) => x.student_id === id)!; return [fix1(r.final), r.rank > 0, r.comp[1]?.homework ?? null]; };
  deepStrictEqual([of(xl, "a"), of(xl, "b"), of(xl, "c")], [["76.0", true, 60], ["49.0", true, 60], ["26.7", false, 0]], "가 모의만 (20 + 9 + 80 × 0.35) ÷ 75 × 100 = 76 · 나 복습만 20 + 9 + 80 × 0.25 = 49 · 다 아무것도 없음 20 ÷ 75 × 100");
  const two = run({ mock_mode: "subject", act_mode: "count", test_mode: "week" });
  deepStrictEqual([of(two, "a"), two.rows[0].comp[1].off, two.rows[0].comp[1].attendance, two.rows[0].comp[1].attitude], [["80.0", true, null], ["hw", "test"], 100, 100], "수업마다의 테스트로 세는 방식: 모의만 본 학생의 빈 과제는 0점이 아니라 비율에서 뺌, 출결 · 태도는 기본값 100");
});

Deno.test("동점(손 계산): 항목은 다르고 최종이 같은 두 학생은 같은 석차 · 0명 반 · 1명 반", () => {
  // 가: 복습 80(20점) + 모의 60(21점) = 41 / 나: 복습 66(16.5점) + 모의 70(24.5점) = 41 / 다: 복습 0 + 모의 0. 출결 · 교재 · 태도(빈 칸 100) = 20 · 빈 과제 B = 9
  const inp = { ...base, records: [], reviews: [V("a", 1, 1, 80), V("b", 1, 1, 66), V("c", 1, 1, 0)], exam: ex({ a: { 1: 120 }, b: { 1: 140 }, c: { 1: 0 } }), subjectsOf: () => [1] };
  const out = evaluate(inp);
  deepStrictEqual(out.list.map((r) => [r.student_id, fix1(r.final), r.rank]), [["a", "70.0", 1], ["b", "70.0", 1], ["c", "29.0", 3]]);
  deepStrictEqual(fix1(out.st.final), "56.3", "반 평균 (70 + 70 + 29) ÷ 3 = 56.33");
  const none = evaluate({ ...inp, students: [] });
  deepStrictEqual([none.list.length, none.st.n, fix1(none.st.final)], [0, 0, "-"], "0명 반: 평균 없음");
  const one = evaluate({ ...inp, students: base.students.slice(0, 1) });
  deepStrictEqual([one.list[0].rank, fix1(one.st.final)], [1, "70.0"], "1명 반: 1위 · 평균 = 그 학생");
});

Deno.test("정확한 분수 셈과 견줌: 보이는 점수(과목 종합 · 최종) · 석차 — 가상 학생 3,600명, 동점 포함", () => {
  // 손셈 = BigInt 분수(소수 오차 없음). 항목 점수를 만드는 규칙은 위 7절 그대로 따로 적음
  type F = [bigint, bigint];
  const gcd = (a: bigint, b: bigint): bigint => (b ? gcd(b, a % b) : a < 0n ? -a : a);
  const fr = (a: bigint, b = 1n): F => { const d = gcd(a, b) || 1n; return [a / d, b / d]; };
  const add = (x: F, y: F) => fr(x[0] * y[1] + y[0] * x[1], x[1] * y[1]), mul = (x: F, y: F) => fr(x[0] * y[0], x[1] * y[1]);
  const int = (v: number) => fr(BigInt(v)), avg = (a: F[]) => mul(a.reduce(add, fr(0n)), fr(1n, BigInt(a.length)));
  const gt = (x: F, y: F) => x[0] * y[1] > y[0] * x[1], eq = (x: F, y: F) => x[0] === y[0] && x[1] === y[1];
  const text = (x: F) => { const q = (x[0] * 20n + x[1]) / (2n * x[1]); return `${q / 10n}.${q % 10n}`; };
  let seed = 20261224;
  const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = <T>(a: T[]): T => a[Math.floor(rnd() * a.length)];
  const PT: Record<string, number> = { A: 100, B: 60, C: 20, D: 0 };
  let ties = 0;
  for (let k = 0; k < 300; k++) {
    const students = Array.from({ length: 12 }, (_, i) => ({ student_id: `s${i}`, name: `가상${i}`, name_no: 0 }));
    const records: Rec[] = [], reviews: Review[] = [], comps: Record<string, Record<number, number>> = {}, fin = new Map<string, F>(), first = new Map<string, F>();
    for (const { student_id: s } of students) {
      comps[s] = { 1: pick([100, 110, 120, 130, 140, 150, 160]), 2: pick([100, 120, 140, 150]) };
      const mock = avg([1, 2].map((r) => fr(BigInt(comps[s][r]), 2n)));
      const sub = base.subjects.map((sb) => {
        let abs = 0, late = 0, beh = 0;
        const hw: string[] = [], act: string[] = [], rv = [pick([60, 70, 75, 80, 90]), pick([60, 70, 80, 85])];
        for (const no of [1, 3]) { // 1주 · 2주 한 줄씩
          const att = pick(["출석", "출석", "지각", "결석"]), b = pick([0, 0, 1, 2]);
          hw.push(pick(["A", "A", "B", "C", "D"])); act.push(pick(["A", "B", "C"])); beh += b; abs += att === "결석" ? 1 : 0; late += att === "지각" ? 1 : 0;
          records.push(R(no, s, sb.id, { att, beh: b || null, hw: hw.at(-1)!, act_g: act.at(-1)! }));
        }
        rv.forEach((v, i) => reviews.push(V(s, sb.id, i + 1, v)));
        const part: [F, bigint][] = [[int(100 - 5 * abs - 2 * late), 5n], [int(100), 5n], [int(100 - 3 * beh), 10n], [avg(hw.map((g) => int(PT[g]))), 15n], [avg(act.map((g) => int(PT[g]))), 5n], [avg(rv.map(int)), 25n], [mock, 35n]];
        return part.reduce((a, [v, w]) => add(a, mul(v, fr(w, 100n))), fr(0n));
      });
      first.set(s, sub[0]);
      fin.set(s, add(mul(avg(sub.slice(0, 2)), fr(3n, 5n)), mul(sub[2], fr(2n, 5n)))); // 수학(대수 · 기하 평균) 60 : 과학 40
    }
    const out = evaluate({ ...base, students, records, reviews, exam: ex(comps), subjectsOf: () => [1, 2, 3] });
    deepStrictEqual(out.list.length, 12);
    for (const r of out.list) {
      const me = fin.get(r.student_id)!, all = [...fin.values()];
      deepStrictEqual(fix1(r.final), text(me), `최종 ${r.final}`);
      deepStrictEqual(fix1(r.sub[1]), text(first.get(r.student_id)!), `대수 종합 ${r.sub[1]}`);
      deepStrictEqual(r.rank, 1 + all.filter((x) => gt(x, me)).length, `석차 ${r.final}`);
      if (all.filter((x) => eq(x, me)).length > 1) ties++;
    }
  }
  deepStrictEqual(ties > 0, true, "동점 학생이 들어 있음");
});

// ── 새 기본 셈(원장님 결정 12-24, 항목 186 '지금 쓰시는 사이트 · 구성 정리 문서'): 모의 50 · 테스트 20 · 과제 10 · 출결 5 · 교재 5 · 태도 5 · 적극성 5, 노트 미흡 1회 −2 ──
Deno.test("새 과정 기본 셈(손 계산): 비율 · 발표 1회 5점 · 위클리테스트 평균 · 과목마다 모의 · 노트 −2 · 수학 60 : 과학 40", async () => {
  const { RULES_DEF } = await import("../../supabase/functions/api/lib/weekly_eval.ts");
  deepStrictEqual([RULES_DEF.weights, RULES_DEF.hw_scale, RULES_DEF.note_penalty, RULES_DEF.cat_weights, RULES_DEF.mock_mode, RULES_DEF.act_mode, RULES_DEF.test_mode],
    [{ att: 5, book: 5, beh: 5, hw: 10, act: 5, test: 20, mock: 50 }, { A: 100, B: 60, C: 20, D: 0 }, 2, { 수학: 60, 과학: 40 }, "subject", "count", "week"]);
  // 가: 대수 = 지각 1 · 결석 1 · 미지참 1 · 지적 2 · 노트 미흡 1 · 과제 A · B · 발표 3 · 테스트 80 · 60 · 모의 30/40(75) · 20/40(50). 물리 = 출석만 + 모의 24/30(80). 기하 = 시간표에만 있음
  const areas: Record<string, Record<number, Record<string, number>>> = { a: { 1: { 대수: 75, 물리: 80 }, 2: { 대수: 50 } } };
  const exam: ExamIn = { rounds: [1, 2], of: (no, sid) => areas[sid]?.[no] ? { math: null, sci: null, comp: 100, areas: areas[sid][no] } : null, areasOf: (no, sid) => sid === "b" && no === 1 ? { 물리: 50 } : null };
  const students = [...base.students, { student_id: "d", name: "라", name_no: 1 }];
  const records = [R(1, "a", 1, { att: "지각", beh: 2, nt: 1, hw: "A", act: 3, test: 80 }), R(3, "a", 1, { att: "결석", book: true, hw: "B", test: 60 }), R(2, "a", 3, { att: "출석" }), R(1, "c", 1, { test: 90, act: 30 })];
  const run = (rules: Record<string, unknown>, records1 = records) => evaluate({ ...base, students, rules: { ...RULES_DEF, ...rules }, records: records1, reviews: [], exam, subjectsOf: () => [1, 2, 3] });
  const out = run({}), of = (sid: string) => out.rows.find((r) => r.student_id === sid)!;
  const a = of("a"), m = a.comp[1];
  deepStrictEqual([m.attendance, m.textbook, m.attitude, m.homework, m.activity, m.test, m.mock, m.ded, m.off], [93, 95, 94, 80, 15, 70, 62.5, 2, []]);
  near(a.sub[1], 66.1, "대수 = 4.65 + 4.75 + 4.7 + 8 + 0.75 + 14 + 31.25 = 68.1 − 2");
  deepStrictEqual([a.comp[3].homework, a.comp[3].test, a.comp[3].mock, a.comp[3].activity, a.comp[3].off], [null, null, 80, 0, ["hw", "test"]], "빈 과제 · 테스트는 뺌, 발표는 기본점수 없이 0점");
  near(a.sub[3], 5500 / 70, "물리 = (5 + 5 + 5 + 0 + 40) ÷ 70 × 100 = 78.571");
  deepStrictEqual(a.comp[2], undefined, "기록이 하나도 없는 과목(기하)은 셈에 넣지 않음");
  near(a.final, 66.1 * 0.6 + 5500 / 70 * 0.4, "최종 = 수학 60% + 과학 40% = 71.089");
  const c = of("c");
  near(c.sub[1], 95, "다 대수 = (15 + 발표 30회 → 100점 5 + 테스트 90 × 0.2 = 18) ÷ 40 × 100 = 95");
  near(c.final, 95, "과학 기록이 없으면 수학만");
  const b = of("b");
  near(b.sub[3], 4000 / 70, "나 = 과학만 본 회의 물리 15/30 도 물리 점수에 듦: (15 + 25) ÷ 70 × 100");
  deepStrictEqual([b.nrec, of("d").nrec, of("d").final, out.list.map((r) => [r.student_id, r.rank])], [1, 0, null, [["c", 1], ["a", 2], ["b", 3]]], "기록 없는 학생(라)은 석차에서 빠짐");
  // 과정 규칙을 엑셀 기록표 값으로 적어 두면(지난 과정) 빈 발표 · 모의는 0점, 안 본 테스트는 뺌
  const xl = run({ weights: base.rules.weights, note_penalty: 0, mock_mode: "avg", act_mode: "grade", test_mode: "review" });
  near(xl.rows.find((r) => r.student_id === "a")!.sub[2], (29 + 50 * 0.35) * 100 / 75, "엑셀 방식: 기록 없는 기하도 (20 + 과제 B 9 + 모의 몫 50 × 0.35) ÷ 75 × 100 = 62");
  // 셋 가운데 하나만 바꿔도 빈 항목은 빼고 셈(등급 · 복습 테스트도)
  const mix = run({ act_mode: "grade", test_mode: "review" }, records.map((r) => ({ ...r, act: null, test: null }))).rows.find((r) => r.student_id === "a")!.comp[1];
  deepStrictEqual([mix.activity, mix.test, mix.off], [null, null, ["act", "test"]], "발표 · 테스트를 하나도 안 넣었으면 뺌");
});

Deno.test("리포트 고정 글: 발표를 횟수로 세는 과정은 발표 글(등급 글 없음), 등급 과정도 발표 글 · 목표 점수는 소수 한 자리", () => {
  // a = 대수 발표 6회(30점) · b = 1회(5점) → 반 평균 17.5. b: 17.5 − 5 = 12.5점 모자람 → 목표 ceil(17.5) = 18점, 13 ÷ 5 → 3회 더
  const run = (act_mode: string, recs: Rec[]) => evaluate({ ...base, rules: { ...base.rules, mock_mode: "subject", act_mode, test_mode: "week" }, students: base.students.slice(0, 2),
    subjectsOf: () => [1], records: recs, reviews: [], exam: ex({}) });
  const say = (d: ReturnType<typeof run>, byCount: boolean) => {
    const b = d.rows.find((r) => r.student_id === "b")!, only = d.subjects.filter(() => false); // 과목 줄은 빼고 발표 줄만
    const sw = strengths(b, d.st, only, undefined, "위클리테스트", byCount);
    return { bad: sw.bad.map((x) => [x.t, x.s]), plan: actionPlan(b, d.st, [], only, "", () => "", { tw: "위클리테스트", byCount }), sum: summaryText(b, d.st, [], 1, only, "", [1, 2, 3], undefined, "위클리테스트", byCount) };
  };
  const c = say(run("count", [R(1, "a", 1, { act: 6 }), R(1, "b", 1, { act: 1 })]), true);
  deepStrictEqual(c.bad, [["발표 점수 5.0점, 반 평균 17.5점보다 " + sign1(-12.5) + " (발표 1회 5점)", "수업 발표"]]);
  deepStrictEqual(c.plan.map((p) => [p.t, p.goal]), [["수업 발표", "과목마다 발표 3회 더 · 발표 점수 5.0 → 18.0점 이상 (1회 5점 · 반 평균 17.5)"]]);
  deepStrictEqual([c.sum.includes("다음 리포트까지 수업마다 한 번 이상 발표하는 것이 목표입니다."), /등급|적극성/.test(JSON.stringify(c))], [true, false]);
  // 등급 과정: a = A(100) · b = C(20) → 반 평균 60
  const g = say(run("grade", [R(1, "a", 1, { act_g: "A" }), R(1, "b", 1, { act_g: "C" })]), false);
  deepStrictEqual(g.bad, [["발표 점수 20.0점, 반 평균 60.0점보다 " + sign1(-40), "수업 발표"]]);
  deepStrictEqual(g.plan.map((p) => [p.t, p.a, p.goal]), [["수업 발표", "수업마다 1회 이상 풀이를 발표하거나 질문하는 것을 목표로, 발표할 문항을 미리 정해 옵니다.", "발표 점수 20.0 → 60.0점 이상 (반 평균 60.0)"]]);
  // 지금 등급이 B(60점) 아래면 올리는 것, B 이상이면 유지하는 것
  const goal = (s: string) => /다음 리포트까지 (.*)이 목표입니다/.exec(s)?.[1];
  deepStrictEqual(goal(g.sum), "발표 점수를 60점 이상으로 올리는 것");
  const act = (bs: string[]) => goal(say(run("grade", [R(1, "a", 1, { act_g: "A" }), ...bs.map((x, i) => R(i + 1, "b", 1, { act_g: x }))]), false).sum);
  deepStrictEqual([act(["B"]), act(["B", "C"])], ["발표 점수를 60점 이상으로 유지하는 것", "발표 점수를 60점 이상으로 올리는 것"], "경계: 60점은 유지, 40점은 올림");
  // 과제는 표의 등급 글자와 같은 기준(50점부터 B): a = A(100), b = 넣은 과제의 평균. 실행 계획의 목표 점수는 60 그대로
  const hws = (bs: string) => { const d = run("count", [R(1, "a", 1, { hw: "A" }), ...[...bs].map((x, i) => R(i + 1, "b", 1, { hw: x }))]), cur = d.rows.find((r) => r.student_id === "b")!.agg.hw;
    return [Math.floor(cur!), hwLetter(cur), goal(say(d, true).sum)]; };
  const keep = "과제 등급을 B 이상으로 유지하는 것", up = "과제 등급을 B 이상으로 올리는 것";
  // 50 = (A + D) ÷ 2, 53.3 = (A + B + D) ÷ 3(표는 B, 60점 아래), 40 = (B + C) ÷ 2
  deepStrictEqual([hws("AD"), hws("ABD"), hws("BC")], [[50, "B", keep], [53, "B", keep], [40, "C", up]]);
  const hw = (x: string) => { const p = say(run("count", [R(1, "a", 1, { hw: "A" }), R(1, "b", 1, { hw: x })]), true); return [goal(p.sum), p.plan[0].goal]; };
  deepStrictEqual([hw("B"), hw("C")], [["과제 등급을 B 이상으로 유지하는 것", "과제 평균 B 이상 유지 (현재 60.0점 · 반 평균 80.0)"], ["과제 등급을 B 이상으로 올리는 것", "과제 평균 20.0 → 60.0점 이상 (반 평균 60.0)"]]);
});

Deno.test("발표 0~5점 · 테스트 한 칸(원장님 답 12-31): 전에 든 A · B · C 와 숫자 5 · 3 · 1 의 점수가 끝자리까지 같음 · 새 숫자도 평균 × 20 · 복습과 주간 테스트는 같은 무게로 평균", () => {
  const run = (records: Rec[], reviews: unknown[] = [], rules = {}) => evaluate({ ...base, rules: { ...base.rules, mock_mode: "avg", act_mode: "grade", test_mode: "review", ...rules }, students: base.students.slice(0, 1),
    sessions: [1, 2, 3, 4, 5, 6].map((id) => ({ id, on_date: `2026-09-0${id}`, start_t: "10:00", week_label: `${id}주` })), subjectsOf: () => [1], records, reviews: reviews as never, exam: ex({}) }).rows[0];
  const PT = { A: 5, B: 3, C: 1 } as Record<string, number>;
  let seen = 0;
  for (let n = 1; n <= 6; n++) for (let k = 0; k < 3 ** n; k++) {
    const gs = Array.from({ length: n }, (_, i) => "ABC"[Math.floor(k / 3 ** i) % 3]);
    const a = run(gs.map((g, i) => R(i + 1, "a", 1, { act_g: g }))), b = run(gs.map((g, i) => R(i + 1, "a", 1, { act: PT[g] })));
    strictEqual(a.comp[1].activity, gs.reduce((s, g) => s + PT[g], 0) / n * 20, "지금까지의 식 그대로");
    deepStrictEqual([a.comp, a.final, a.nrec], [b.comp, b.final, b.nrec]);
    seen++;
  }
  strictEqual(seen, 1092);
  const act = (xs: Partial<Rec>[]) => run(xs.map((x, i) => R(i + 1, "a", 1, x))).comp[1].activity;
  deepStrictEqual([act([{ act: 4 }]), act([{ act_g: "A" }, { act: 2 }]), act([{ act: 0 }, { act: 5 }]), act([{ act_g: "A" }, {}]), act([{}])], [80, 70, 50, 100, 0], "0 은 0점으로 세고 빈칸은 뺌, 하나도 없으면 0(전과 같음)");
  const rv = (no: number, score: number | null, state = "응시") => ({ student_id: "a", subject_id: 1, no, score, state });
  const test = (recs: Partial<Rec>[], rvs: unknown[]) => { const c = run(recs.map((x, i) => R(i + 1, "a", 1, x)), rvs); return [c.comp[1].test, c.agg.test]; };
  const v = 230 / 3;
  deepStrictEqual(test([{ test: 90 }], [rv(1, 80), rv(2, 60)]), [v, v], "80 · 60 + 90 → 76.7");
  strictEqual(v.toFixed(1), "76.7");
  deepStrictEqual([test([{ hw: "A" }], [rv(1, 80), rv(2, 60)]), test([{ test: null }, { test: 90 }], [rv(1, 80), rv(2, 60, "빼기")]), test([{ test: 0 }], [rv(1, 80)]), test([{ test: 90 }], [rv(1, null, "미응시")]), test([{ test: 90 }], []), test([{ hw: "A" }], [])],
    [[70, 70], [85, 85], [40, 40], [90, 90], [90, 90], [null, null]], "주간 점수가 없으면 지금과 같음 · 빈칸 · 빼기 · 미응시는 안 본 것 · 적은 0 은 0점");
});

Deno.test("바뀐 내역: 발표 칸에 전에 든 A · B · C 는 5 · 3 · 1 로, 이름은 어느 과정이나 발표", () => {
  deepStrictEqual([FIELD_KO.record!.act_g, FIELD_KO.record!.act], ["발표", "발표"]);
  deepStrictEqual(["A", "B", "C", null].map((x) => valueKo("record", "act_g", x)), ["5", "3", "1", "빈칸"]);
  const say = (act_mode: string) => valueKo("rules", "*", { weights: { act: 5, hw: 10 }, act_mode });
  deepStrictEqual([say("grade"), say("count")], ["발표 5 · 과제 10 / 수학 60 : 과학 40 / 발표 0~5점으로 셈", "발표 5 · 과제 10 / 수학 60 : 과학 40 / 발표 횟수로 셈"]);
});

Deno.test("출결·교재는 수업마다 셈(원장님 결정 12-28): 주 1회 · 주 2회 과목 × 결석 0·1·2 × 지각 섞임 × 학기마다 다른 감점", () => {
  const run = (atts: (string | null)[], books: boolean[] = [], points?: Record<string, number>) => {
    const out = evaluate({ ...base, rules: { ...base.rules, ...(points ? { points } : {}) }, reviews: [], exam: ex({}), subjectsOf: () => [1],
      records: atts.map((att, i) => R(i + 1, "a", 1, { att, book: books[i] ? true : null })) });
    const c = out.rows.find((r) => r.student_id === "a")!.comp[1];
    return [c.attendance, c.textbook];
  };
  // 회차 1·2 = 1주차, 3·4 = 2주차. 주 1회 과목 = 1·3 만(가운데 칸은 기록 없음)
  deepStrictEqual(run(["출석", null, "출석"]), [100, 100], "주 1회 · 결석 0");
  deepStrictEqual(run(["결석", null, "출석"]), [95, 100], "주 1회 · 결석 1");
  deepStrictEqual(run(["결석", null, "결석"]), [90, 100], "주 1회 · 두 주 결석 = 2번(전과 같음)");
  deepStrictEqual(run(["결석", null, "지각"]), [93, 100], "주 1회 · 결석 1 지각 1");
  deepStrictEqual(run(["출석", "출석"]), [100, 100], "주 2회 · 결석 0");
  deepStrictEqual(run(["결석", "출석"]), [95, 100], "주 2회 · 결석 1");
  deepStrictEqual(run(["결석", "결석"]), [90, 100], "주 2회 · 둘 다 결석 = 두 번");
  deepStrictEqual(run(["지각", "결석"]), [93, 100], "주 2회 · 지각 + 결석 = 둘 다");
  deepStrictEqual(run(["지각", "지각"]), [96, 100], "주 2회 · 둘 다 지각");
  deepStrictEqual(run(["결석", "결석", "지각", "결석"]), [83, 100], "두 주 이어서");
  deepStrictEqual(run(["출석", "출석"], [true, true]), [100, 90], "교재 미지참도 수업마다");
  deepStrictEqual(run(["결석", "지각"], [true, false], { abs: 10, late: 4, book: 7 }), [86, 93], "학기 감점 값");
  deepStrictEqual(run(["결석", "결석", "결석", "지각"], [true, true, true, true], { abs: 40, late: 2, book: 30 }), [0, 0], "0 아래로 가지 않음");
});

Deno.test("리포트 견줌 글: 차이가 0.0 이면 '0.0점 높습니다'가 아니라 '같습니다'(총평 · 차트 아래 글 · 1지망 안전선 · 목표)", () => {
  deepStrictEqual([[131.3, 131.3], [131.32, 131.3], [131.36, 131.34], [133.3, 131.3], [129.3, 131.3], [131.35, 131.3]].map(([x, y]) => vsAvg(x, y)), [
    "반 평균 131.3점과 같습니다", "반 평균 131.3점과 같습니다", "반 평균 131.3점과 거의 같습니다", "반 평균 131.3점보다 2.0점 높습니다", "반 평균 131.3점보다 2.0점 낮습니다", "반 평균 131.3점보다 0.1점 높습니다"]);
  type A = Parameters<typeof vsCut>[0];
  const adm = (m: number | null) => ({ m, stu: 130 + (m ?? 0), cut: 130, pv: "근접" }) as unknown as NonNullable<A>;
  deepStrictEqual([0, -0.02, 3, -3, null].map((m) => vsCut(adm(m), "가상고")), [
    " 1지망 가상고의 합격 안전선(최근 5개년 2단계 지필 통과 실적 기준)과 같습니다.", " 1지망 가상고의 합격 안전선(최근 5개년 2단계 지필 통과 실적 기준) 바로 아래입니다.",
    " 1지망 가상고의 합격 안전선(최근 5개년 2단계 지필 통과 실적 기준)과의 차이는 +3.0점입니다.", " 1지망 가상고의 합격 안전선(최근 5개년 2단계 지필 통과 실적 기준)과의 차이는 −3.0점입니다.", ""]);
  // 총평 · 차트 아래 글 · 목표에 그대로 쓰임(1지망 = 안전선 표의 첫 학교)
  const hope = "서울과학고", row = { name: "가상", trend: [{ round: 1, comp: 130, math: 65, sci: 65 }], sub: {}, mockMath: null, mockSci: null, agg: { test: null, hw: null, act: 0 }, note: 0, final: 80 } as unknown as Parameters<typeof summaryText>[0];
  const st = { round: { 1: { comp: 130, math: 65, sci: 65 } }, sub: {}, mockMath: null, mockSci: null, test: null, hw: null, act: null, note: null } as unknown as Stats;
  const say = (m: number) => summaryText(row, st, [adm(m)], 1, [], hope, [1]);
  deepStrictEqual(say(0).split(". ").slice(0, 2), ["가상 학생은 리포트 1차 기간(모의고사 1회) 모의고사 종합 평균 130.0점(200점 만점)으로 반 평균 130.0점과 같습니다", "1지망(서울과학고)은 합격 안전선과 같아 '안전' 구간입니다"]);
  deepStrictEqual(say(-0.02).split(". ")[1], "1지망(서울과학고)은 합격 안전선 바로 아래로 '근접' 구간입니다");
  deepStrictEqual(chartNote(row, st, null, "", [1]), "1회 모의고사 환산 총점은 130.0점이고, 기간 평균 130.0점은 반 평균 130.0점과 같습니다.");
  const goal = (m: number) => actionPlan(row, st, [adm(m)], [], hope, () => "")[0].goal;
  deepStrictEqual([goal(0), goal(2), goal(-0.02)], ["1지망 안전선 이상 유지", "1지망 안전선 대비 +2.0 이상 유지", "모의고사 종합 130.0 → 안전선 130.0 이상"]);
});

Deno.test("주간 기록 빈칸의 기본값: 과제 빈칸 B · 결석 D(넣은 A 도) · 휴회는 그대로 · 아무것도 안 넣은 수업은 안 셈 · 기록이 하나도 없는 학생은 안 채움(원장님 답 12-31)", () => {
  type WkRec = Parameters<typeof withDefaults>[0][number];
  const rec = (session_id: number, student_id: string, v: Partial<WkRec> = {}): WkRec => ({ session_id, class_id: 1, student_id, subject_id: 7, hc: true, att: null, book: null, beh: null, nt: null, hw: null, act_g: null, act: null, test: null, ...v });
  const cell = (session_id: number, on_date: string) => ({ session_id, class_id: 1, subject_id: 7, on_date });
  // 가 · 나 · 다 = 1반, 다는 2회 날 휴회, 라 = 1반이지만 기록이 하나도 없음, 마 = 2회부터 1반(1회는 2반)
  const day = { classOn: (s: string, d: string) => (s === "마" && d < "2030-01-08" ? 2 : 1), pausedOn: (s: string, d: string) => s === "다" && d === "2030-01-08" };
  const recs = [rec(1, "가", { att: "출석" }), rec(1, "나", { att: "결석", hw: "A" }), rec(1, "다", { hw: "C" }), rec(2, "가", { hw: "A" }), rec(2, "다", { att: "결석" }), rec(3, "가"), rec(4, "마", { test: 90 })];
  const out = withDefaults(recs, [cell(1, "2030-01-01"), cell(2, "2030-01-08"), cell(3, "2030-01-15"), cell(4, "2030-01-22"), cell(5, "2030-01-29")], ["가", "나", "다", "라", "마"], day);
  const hw = (s: number) => Object.fromEntries(out.filter((r) => r.session_id === s).map((r) => [r.student_id, r.hw]).sort());
  deepStrictEqual(hw(1), { 가: "B", 나: "D", 다: "C" }, "빈칸 B · 결석이면 넣은 A 도 D · 넣은 C 그대로 · 그날 2반이던 마는 없음");
  deepStrictEqual(hw(2), { 가: "A", 나: "B", 다: null, 마: "B" }, "줄이 없는 학생도 B · 휴회한 다는 채우지 않음");
  deepStrictEqual(hw(3), { 가: null }, "값이 하나도 없는 수업은 그대로");
  deepStrictEqual(hw(4), { 가: "B", 나: "B", 다: "B", 마: "B" });
  deepStrictEqual(hw(5), {}, "넣기 전 수업은 줄을 만들지 않음");
  deepStrictEqual(out.filter((r) => r.student_id === "라"), [], "기록이 하나도 없는 학생");
  // 넣었다가 모두 비운 학생(빈 줄만 남음)도 기록이 하나도 없는 학생 — 같은 수업에 다른 학생의 기록이 있어도 채우지 않는다
  const wiped = withDefaults([rec(1, "가", { att: "출석" }), rec(1, "라")], [cell(1, "2030-01-01"), cell(2, "2030-01-08")], ["가", "라"], day);
  deepStrictEqual(wiped.map((r) => [r.student_id, r.hw]), [["가", "B"], ["라", null]], "모두 비운 학생의 빈 줄은 그대로");
  // 학기 중간에 들어온 학생('입반' 줄 — 넷째 주): 들어오기 전 세 주에는 B 가 채워지지 않아 과제 점수가 넣은 A 그대로 100점
  const inn = [{ id: 1, student_id: "바", on_date: "2030-01-22", from_class: null, to_class: 1, kind: "입반", note: "" }] as unknown as MoveRow[];
  const late = withDefaults([rec(1, "가", { hw: "B" }), rec(2, "가", { hw: "B" }), rec(3, "가", { hw: "B" }), rec(4, "바", { hw: "A" })], [cell(1, "2030-01-01"), cell(2, "2030-01-08"), cell(3, "2030-01-15"), cell(4, "2030-01-22")], ["가", "바"], { classOn: (s, d) => classOn({ student_id: s, class_id: 1, status: "active" }, s === "바" ? inn : [], d), pausedOn: () => false }).filter((r) => r.student_id === "바").map((r) => r.hw);
  deepStrictEqual([late, hwScore(late as string[], { A: 100, B: 60, C: 20, D: 0 })], [["A"], 100], "들어오기 전 주는 채우지 않음");
  // 수학 반 · 과학 반을 따로 두는 과정(0060): 과학 과목(8)의 명단은 과학 반으로 — 나는 수학 1반 · 과학 2반
  const two = { classOn: () => 1, sciOn: (s: string) => (s === "나" ? 2 : 1), pausedOn: () => false }, on = (session_id: number, subject_id: number, class_id = 1) => ({ session_id, class_id, subject_id, on_date: "2030-01-01" });
  const sci = withDefaults([rec(1, "가", { hw: "A" }), rec(1, "나", { hw: "A" }), rec(2, "가", { hw: "A", subject_id: 8 }), rec(3, "다", { hw: "A", subject_id: 8, class_id: 2 })], [on(1, 7), on(2, 8), on(3, 8, 2)], ["가", "나"], two, new Set([8]));
  deepStrictEqual(sci.map((r) => [r.session_id, r.student_id, r.hw]).sort(), [[1, "가", "A"], [1, "나", "A"], [2, "가", "A"], [3, "나", "B"], [3, "다", "A"]], "과학 수업의 빈 줄은 과학 반 장에만");
  deepStrictEqual(recs.map((r) => r.hw), [null, "A", "C", "A", null, null, null], "넣은 자료는 바꾸지 않음");
  deepStrictEqual(out.filter((r) => r.auto && recs.some((x) => x.session_id === r.session_id && x.student_id === r.student_id)), [], "만든 줄에만 auto 표시");
});
