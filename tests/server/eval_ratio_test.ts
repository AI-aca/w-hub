// 환산 비율이 잘못 저장된 모의고사(0 · 글 · 1/0): 실전특강 평가와 학생 리포트가 틀린 환산 · 석차를 내지 않고 '비율 오류'로 남기는지(DB 없음, 가상 자료)
import { deepStrictEqual } from "node:assert";
import { badConv, mockParts } from "../../supabase/functions/api/lib/mock_parts.ts";
import { areasOf, badTook, type EPart, examOf, type ExamS, examStats } from "../../supabase/functions/api/lib/exam_calc.ts";
import { evaluate, RULES_DEF } from "../../supabase/functions/api/lib/weekly_eval.ts";
import { mockTable } from "../../supabase/functions/api/lib/weekly_report.ts";
import type { MockExam } from "../../supabase/functions/api/lib/mock_calc.ts";

const item = (area: string, max: number) => ({ area, max });
/** 대수 50 + 기하 50 · 물리 60 + 화학 60. 가 = 80 · 90, 나 = 60 · 60, 다 = 안 봄 */
const exam = (conv?: { math?: unknown; sci?: unknown }): MockExam => ({
  config: { conv, math: { areas: ["대수", "기하"], items: [item("대수", 50), item("기하", 50)] }, sci: { areas: ["물리", "화학"], items: [item("물리", 60), item("화학", 60)] }, cutoffs: [] },
  students: [{ name: "가", center: "", grade: "", m: [45, 35], s: [50, 40] }, { name: "나", center: "", grade: "", m: [30, 30], s: [30, 30] }, { name: "다", center: "", grade: "", m: [null, null], s: [null, null] }],
}) as unknown as MockExam;
const keyed = (ps: EPart[]) => ps.map((p, i) => ({ ...p, key: i + 1 }));
const statsOf = (conv?: { math?: unknown; sci?: unknown }): ExamS => { const x = mockParts(exam(conv), ["a", "b", "c"], 0); return examStats(keyed(x.parts), x.scores, x.conv, null); };
const NAMES = ["대수", "기하", "물리", "화학"], name = (k: number) => NAMES[k - 1];
const r6 = (v: number | null | undefined) => v == null ? null : Math.round(v * 1e6) / 1e6;

Deno.test("비율 검사: 저장이 막는 값과 같은 규칙, 없으면 기본값(1.2 · 2/3)", () => {
  deepStrictEqual([badConv(undefined), badConv({}), badConv({ math: "1.2", sci: "2/3" }), badConv({ math: 1.2 })], [[], [], [], []]);
  deepStrictEqual([badConv({ math: "0" }), badConv({ sci: "글" }), badConv({ math: "1/0", sci: "-1" }), badConv({ math: "" })], [['수학 "0"'], ['과학 "글"'], ['수학 "1/0"', '과학 "-1"'], ['수학 ""']]);
});

Deno.test("비율이 잘못된 시험: 원점수 · 합계 · 과목 칸은 그대로, 환산 · 석차 · 환산 평균만 비움", () => {
  const ok = statsOf(), want = (S: ExamS) => ["a", "b"].map((s) => [S.by[s].ms, S.by[s].ss, S.by[s].tot, r6(S.by[s].pm), r6(S.by[s].ps), areasOf(S, s, name)]);
  deepStrictEqual([r6(ok.by.a.conv), r6(ok.by.b.conv), ok.cnt, ok.bad], [156, 112, 2, undefined], "바른 비율은 전과 같음: 80×1.2 + 90×2/3 · 60×1.2 + 60×2/3");
  for (const conv of [{ math: "0" }, { sci: "글" }, { math: "1/0" }, { math: "1.2", sci: "0/3" }]) {
    const S = statsOf(conv), lab = JSON.stringify(conv);
    deepStrictEqual(want(S), want(ok), `${lab} 원점수`);
    deepStrictEqual([S.by.a.conv, S.by.a.cm, S.by.a.cs, S.cnt, S.ranked.size, S.conv.avg, S.bad], [undefined, undefined, undefined, 0, 0, null, true], `${lab} 환산`);
    const raw = (x: ExamS) => [x.ms, x.ss, x.tot, x.pm, x.ps, x.pt, x.sub];
    deepStrictEqual([raw(S), S.ms.avg, S.tot.avg], [raw(ok), 70, 145], `${lab} 원점수 평균은 비율과 상관없음`);
    const T = (x: ExamS) => mockTable({ student_id: "a", raw: { 1: {} } } as never, 1, 1, NAMES.map((n, i) => ({ id: i + 1, name: n, category: i < 2 ? "수학" : "과학", sort: i })) as never, () => x, () => "", [1])[0];
    deepStrictEqual([T(S).rows, T(S).conv.v, T(S).conv.avg, T(S).conv.pct], [T(ok).rows, null, null, null], `${lab} 성적표: 과목 · 합계의 평균과 상위 % 는 바른 비율일 때와 같음`);
    deepStrictEqual([examOf(S, "a", name), badTook(S, "a"), badTook(S, "c"), badTook(ok, "a")], [null, true, false, false], `${lab} 본 학생만 비율 오류`);
  }
});

Deno.test("평가 · 성적표: 비율 오류 회는 추이 · 평균에서 빠지고, 그 회만 본 학생의 모의 몫은 0점이 아니라 뺌", () => {
  const subjects = NAMES.map((n, i) => ({ id: i + 1, name: n, category: i < 2 ? "수학" : "과학", sort: i }));
  const run = (Ss: Record<number, ExamS>, way: Record<string, string>) => evaluate({
    rules: { ...RULES_DEF, ...way } as never, subjects, sessions: [{ id: 1, on_date: "2026-03-02", start_t: "09:00", week_label: "1주" }] as never,
    students: ["a", "b", "c"].map((s, i) => ({ student_id: s, name: s, name_no: i + 1 })),
    records: [1, 2, 3, 4].flatMap((sub) => ["a", "b", "c"].map((s) => ({ session_id: 1, class_id: 1, student_id: s, subject_id: sub, att: "출석", book: null, beh: null, nt: null, hw: "A", act_g: "A", act: null, test: null }))) as never, reviews: [],
    exam: { rounds: Object.keys(Ss).map(Number), of: (no, s) => examOf(Ss[no], s, name), areasOf: (no, s) => areasOf(Ss[no], s, name), badOf: (no, s) => badTook(Ss[no], s) }, subjectsOf: () => [1, 2, 3, 4],
  });
  const good = statsOf(), bad = statsOf({ math: "0" }), sheet = { mock_mode: "avg", act_mode: "grade", test_mode: "review" };
  const of = (o: ReturnType<typeof run>, s: string) => o.rows.find((r) => r.student_id === s)!;
  const one = run({ 1: good }, sheet), two = run({ 1: good, 2: bad }, sheet), only = run({ 2: bad }, sheet);
  deepStrictEqual(["a", "b"].map((s) => [of(two, s).final, of(two, s).rank, of(two, s).trend]), ["a", "b"].map((s) => [of(one, s).final, of(one, s).rank, of(one, s).trend]), "바른 회만으로 낸 값과 같음");
  deepStrictEqual([two.st.round[2], two.st.mockRecent], [undefined, one.st.mockRecent], "반 평균에도 안 듦");
  deepStrictEqual([of(only, "a").comp[1].mock, of(only, "a").comp[1].off, of(only, "c").comp[1].mock], [null, ["mock"], 0], "비율 오류 회만 본 학생은 모의 몫을 뺌 · 안 본 학생은 전과 같이 0");
  const s1 = run({ 1: good }, { mock_mode: "subject" }), s2 = run({ 1: bad }, { mock_mode: "subject" });
  deepStrictEqual(["a", "b"].map((s) => of(s2, s).sub), ["a", "b"].map((s) => of(s1, s).sub), "과목마다 셈은 원점수로 하므로 비율과 상관없이 같음");
  const T = mockTable(of(two, "a"), 1, 2, subjects, (m) => m === 1 ? good : bad, () => "", [1, 2]);
  deepStrictEqual(T.map((t) => [t.round, t.rows.at(-1)!.c.v, r6(t.conv.v), t.bad]), [[1, 170, 156, undefined], [2, 170, null, true]], "성적표: 원점수는 두 회 모두, 환산은 바른 회만");
});
