// 환산 비율이 잘못 저장된 모의고사(0 · 글 · 1/0): 실전특강 평가와 학생 리포트가 틀린 환산 · 석차를 내지 않고 '비율 오류'로 남기는지(DB 없음, 가상 자료)
import { deepStrictEqual } from "node:assert";
import { badConv, mockParts } from "../../supabase/functions/api/lib/mock_parts.ts";
import { areasOf, badTook, type EPart, type EScore, examOf, type ExamS, examStats, in200 } from "../../supabase/functions/api/lib/exam_calc.ts";
import { computeAlerts, examIn } from "../../supabase/functions/api/lib/weekly_alerts.ts";
import { evaluate, RULES_DEF } from "../../supabase/functions/api/lib/weekly_eval.ts";
import { actionPlan, hwLetter, mockTable, strengths, summaryText } from "../../supabase/functions/api/lib/weekly_report.ts";
import { fullOf, fullShort, fullWord } from "../../supabase/functions/api/lib/mock_full.ts";
import { calc as calcMock, type MockExam } from "../../supabase/functions/api/lib/mock_calc.ts";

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

Deno.test("환산 만점: 과목 만점 합계 × 비율 — 200 을 넘어도 못 미쳐도 그 수, 한 과목뿐이면 그 과목의 만점(모의고사와 같음), 비율 오류 · 배점 없음이면 200", () => {
  const c = { km: 1.2, ks: 2 / 3 };
  deepStrictEqual([fullOf(100, 120, c), fullOf(100, 100, c), fullOf(100, 180, c), fullOf(100, null, c), fullOf(0, 120, c), fullOf(100, 100, null), fullOf(0, 0, c)], [200, 186.7, 240, 120, 80, 200, 200]);
  const of = (m: number) => (m === 3 ? 186.7 : 200);
  deepStrictEqual([fullShort([1, 2], of), fullShort([1, 2], of, "점"), fullShort([3], of, "점"), fullShort([1, 2, 3], of, "점"), fullShort([], of, "점")], ["200", "200점", "186.7점", "만점 200 · 186.7", "200점"]);
  deepStrictEqual([fullWord([1, 2], of), fullWord([3], of), fullWord([3, 1, 2], of), fullWord([1, 3], of, (m) => `11월 ${m}차`), fullWord([], of)],
    ["200점 만점", "186.7점 만점", "만점 1·2회 200점, 3회 186.7점", "만점 11월 1차 200점, 11월 3차 186.7점", "200점 만점"]);
});

Deno.test("환산 만점이 200 이 아닌 시험: 성적표 · 총평 · 흐름 글이 회마다 제 만점을 적고, 환산 · 석차 셈은 그대로", () => {
  const ok = statsOf(), low = statsOf({ sci: "1/2" }), high = statsOf({ sci: "1" }); // 120 + 80 · 120 + 60 · 120 + 120
  deepStrictEqual([ok.full, low.full, high.full], [undefined, 180, 240]);
  deepStrictEqual([ok, low, high].map((S) => [r6(S.by.a.conv), r6(S.by.b.conv), S.rank(S.by.a.conv!), S.rank(S.by.b.conv!), S.cnt]), [[156, 112, 1, 2, 2], [141, 102, 1, 2, 2], [186, 132, 1, 2, 2]]);
  const subjects = NAMES.map((n, i) => ({ id: i + 1, name: n, category: i < 2 ? "수학" : "과학", sort: i })), at: Record<number, ExamS> = { 1: ok, 2: low, 3: high };
  const row = { student_id: "a", name: "가", raw: { 1: {}, 2: {}, 3: {} }, sub: {}, agg: { att: null, hw: null, test: null, act: 0 }, note: 0, ntM: 0, ntS: 0, mockMath: null, mockSci: null, trend: [1, 2, 3].map((m) => ({ round: m, math: 80, sci: 75, comp: at[m].by.a.conv! })) } as never;
  deepStrictEqual(mockTable(row, 1, 3, subjects as never, (m) => at[m], () => "", [1, 2, 3]).map((t) => t.conv.max), [200, 180, 240], "세 회차 나란히");
  const st = { sub: {}, round: { 1: { comp: 134 }, 2: { comp: 121.5 }, 3: { comp: 159 } }, note: null, act: null, test: null, hw: null, mockMath: null, mockSci: null } as never, full = (m: number) => at[m].full ?? 200;
  const say = (R: number[], f?: (m: number) => number) => summaryText(row, st, [], 1, [], "", R, undefined, undefined, undefined, f);
  deepStrictEqual([say([1]), say([1], full), say([2], full), say([1, 2, 3], full)].map((x) => x.match(/점\((.*?)\)으로/)?.[1]), ["200점 만점", "200점 만점", "180점 만점", "만점 1회 200점, 2회 180점, 3회 240점"]);
  const flow = (f?: (m: number) => number) => strengths(row, st, [], undefined, undefined, undefined, undefined, f).good.map((x) => x.t);
  deepStrictEqual([flow(), flow(full), flow(() => 180)], [["모의고사 종합 1회 156.0 → 3회 186.0 (+30.0, 200점)"], [], ["모의고사 종합 1회 156.0 → 3회 186.0 (+30.0, 180점)"]], "만점이 같은 회끼리만 견줌");
});

Deno.test("만점이 다른 두 회: 같은 백분율이어도 점수가 달라지므로 상승 · 하락 글 · 총평 · 목표 · 흐름 회복 계획을 내지 않음", () => {
  const st = { sub: {}, round: {}, note: null, act: null, test: null, hw: null, mockMath: null, mockSci: null } as never;
  const of = (a: number, b: number, f: (m: number) => number) => {
    const row = { student_id: "a", name: "가", sub: {}, agg: { att: null, hw: null, test: null, act: 0 }, note: 0, ntM: 0, ntS: 0, mockMath: null, mockSci: null, trend: [{ round: 1, comp: a }, { round: 2, comp: b }] } as never;
    const sw = strengths(row, st, [], undefined, undefined, undefined, undefined, f), sum = summaryText(row, st, [], 1, [], "", [1, 2], undefined, undefined, undefined, f), plan = actionPlan(row, st, [], [], "", () => "", { full: f, keep: "유지" });
    return [sw.good.length, sw.bad.length, /흐름\(|하락 흐름/.test(sum), plan.map((p) => p.t)];
  };
  const odd = (m: number) => (m === 2 ? 186.7 : 200), rev = (m: number) => (m === 1 ? 186.7 : 200), same = () => 200;
  deepStrictEqual([of(180, 168, odd), of(168, 180, rev)], [[0, 0, false, ["지금의 흐름 유지"]], [0, 0, false, ["지금의 흐름 유지"]]], "두 회 모두 90%");
  deepStrictEqual([of(180, 168, same), of(168, 180, same)], [[0, 1, true, ["모의고사 흐름 회복"]], [1, 0, true, ["지금의 흐름 유지"]]], "만점이 같으면 전과 같음");
});

Deno.test("과제 등급 글자 · 목표는 평가 설정의 등급 점수를 따르고, 처음 값이면 80 · 50 · 20 그대로", () => {
  const S = (A: number, B: number, C: number) => ({ A, B, C, D: 0 }), all = (s: Record<string, number>) => ["A", "B", "C", "D"].map((g) => hwLetter(s[g], s));
  deepStrictEqual([S(100, 60, 20), S(90, 70, 50), S(100, 80, 60), S(100, 70, 40)].map(all), Array(4).fill(["A", "B", "C", "D"]), "한 등급만 받은 학생은 그 등급");
  for (let v = 0; v <= 100; v += 0.5) deepStrictEqual(hwLetter(v, S(100, 60, 20)), v >= 80 ? "A" : v >= 50 ? "B" : v >= 20 ? "C" : "D", String(v));
  deepStrictEqual(hwLetter(null, S(90, 70, 50)), "-");
  const goal = (hw: number, scale?: Record<string, number>) => {
    const row = { student_id: "a", name: "가", sub: {}, agg: { att: null, hw, test: null, act: 0 }, note: 0, ntM: 0, ntS: 0, mockMath: null, mockSci: null, trend: [], final: 70 } as never;
    const st = { sub: {}, round: {}, note: null, act: null, test: null, hw: 95, mockMath: null, mockSci: null, final: 80, hw_scale: scale } as never;
    return [strengths(row, st, []).bad[0].g, actionPlan(row, st, [], [], "", () => "")[0].goal];
  };
  deepStrictEqual([goal(70), goal(70, S(100, 80, 60))], [["과제 등급을 B 이상으로 유지하는 것", "과제 평균 B 이상 유지 (현재 70.0점 · 반 평균 95.0)"], ["과제 등급을 B 이상으로 올리는 것", "과제 평균 70.0 → 95.0점 이상 (반 평균 95.0)"]]);
});

/* ───── 모의 몫(환산 평균) · 경보: 환산 ÷ 그 회 만점 × 100 ───── */
const SUBJ = NAMES.map((n, i) => ({ id: i + 1, name: n, category: i < 2 ? "수학" : "과학", sort: i }));
/** 환산 평균 방식 과정의 학생마다 [모의 몫, 최종 점수, 석차] */
const shareOf = (Ss: Record<number, ExamS>, ids: string[]) => {
  const out = evaluate({
    rules: { ...RULES_DEF, mock_mode: "avg", act_mode: "grade", test_mode: "review" } as never, subjects: SUBJ, sessions: [{ id: 1, on_date: "2026-03-02", start_t: "09:00", week_label: "1주" }] as never,
    students: ids.map((s, i) => ({ student_id: s, name: s, name_no: i + 1 })), reviews: [],
    records: SUBJ.flatMap((x) => ids.map((s) => ({ session_id: 1, class_id: 1, student_id: s, subject_id: x.id, att: "출석", book: null, beh: null, nt: null, hw: "A", act_g: "A", act: null, test: null }))) as never,
    exam: { rounds: Object.keys(Ss).map(Number), of: (no, s) => examOf(Ss[no], s, name), areasOf: (no, s) => areasOf(Ss[no], s, name), badOf: (no, s) => badTook(Ss[no], s) }, subjectsOf: () => [1, 2, 3, 4],
  });
  return Object.fromEntries(out.rows.map((r) => [r.student_id, [r.mock100, r.final, r.rank] as [number, number | null, number]]));
};
const PARTS = (max: number[]): EPart[] => max.map((m, i) => ({ id: i + 1, key: i + 1, label: NAMES[i], category: i < 2 ? "수학" : "과학", max: m, sort: i }));
const marks = (ids: string[], v: (s: string, i: number) => number | null, cls: (s: string) => number = () => 1): EScore[] =>
  ids.flatMap((s) => [0, 1, 2, 3].flatMap((i) => { const x = v(s, i); return x == null ? [] : [{ part_id: i + 1, student_id: s, score: x, state: "응시" as const, class_id: cls(s) }]; }));

Deno.test("만점이 200 인 회만 있으면 모의 몫 · 경보 값이 바꾸기 전 셈(환산 ÷ 2)과 끝자리까지 같음 — 무작위 300묶음", () => {
  let z = 20261230; const rnd = () => (z = (z * 1103515245 + 12345) % 2147483648) / 2147483648; // 늘 같은 무작위
  const ids = Array.from({ length: 8 }, (_, i) => `s${i}`), max = [[50, 50, 60, 60], [30, 70, 45, 75], [40, 60, 20, 100]], c = { km: 1.2, ks: 2 / 3 };
  let n = 0;
  for (let k = 0; k < 300; k++) {
    const Ss: Record<number, ExamS> = {};
    for (let no = 1; no <= 1 + Math.floor(rnd() * 5); no++) {
      const mx = max[Math.floor(rnd() * 3)], out = new Set(ids.filter(() => rnd() < 0.15));
      Ss[no] = examStats(PARTS(mx), marks(ids, (s, i) => out.has(s) || rnd() < 0.05 ? null : Math.round(rnd() * mx[i] * 10) / 10, (s) => Number(s.slice(1)) % 2 + 1), c, null);
      deepStrictEqual([Ss[no].top, Ss[no].full], [undefined, undefined]);
    }
    const got = shareOf(Ss, ids), E = examIn(Object.keys(Ss).map((x) => ({ round: Number(x), date: "2026-03-02" })), (no) => Ss[no]);
    for (const s of ids) {
      const v = Object.values(Ss).map((S) => S.by[s]?.conv).filter((x): x is number => x != null);
      let sum = 0; for (const x of v) sum += x;
      deepStrictEqual(got[s][0], v.length ? sum / 2 / v.length : 0, `${k} ${s} 모의 몫`);
      for (const [no, S] of Object.entries(Ss)) {
        const x = S.by[s]?.conv, o = E.of(Number(no), s); n++;
        deepStrictEqual(o?.v ?? null, x == null ? null : x / 2, `${k} ${s} ${no}회 경보 값`);
        if (o) { const all = Object.keys(S.by).filter((q) => S.by[q].conv != null && S.cls[q] === o.cls).map((q) => S.by[q].conv! / 2); deepStrictEqual(E.avg(Number(no), o.cls), all.reduce((a, b) => a + b, 0) / all.length); }
      }
    }
  }
  if (n < 5000) throw new Error(`견준 값이 적음: ${n}`);
});

Deno.test("만점 186.7 인 회(수학 100 × 1.2 + 과학 100 × 2/3): 모의 몫과 경보가 만점 대비로 셈해 200 인 회와 같은 눈금", () => {
  const c = { km: 1.2, ks: 2 / 3 }, ids = ["a", "b", "c"], rate: Record<string, number> = { a: 1, b: 0.9, c: 0.5 };
  const at = (mx: number[]) => examStats(PARTS(mx), marks(ids, (s, i) => mx[i] * rate[s]), c, null);
  const full = at([50, 50, 60, 60]), low = at([50, 50, 50, 50]);
  deepStrictEqual([low.full, r6(low.by.a.conv), in200(low, low.by.a.conv!), in200(full, full.by.b.conv!)], [186.7, 186.666667, 200, full.by.b.conv]);
  const want = shareOf({ 1: full, 2: full }, ids);
  deepStrictEqual(ids.map((s) => r6(want[s][0])), [100, 90, 50]);
  for (const Ss of [{ 1: low }, { 1: full, 2: low }, { 1: low, 2: full }] as Record<number, ExamS>[]) {
    const got = shareOf(Ss, ids);
    deepStrictEqual(ids.map((s) => [r6(got[s][0]), r6(got[s][1]), got[s][2]]), ids.map((s) => [r6(want[s][0]), r6(want[s][1]), want[s][2]]), "몫 · 최종 · 석차");
  }
  deepStrictEqual(examOf(low, "b", name) && (examOf(low, "b", name) as { comp: number }).comp, low.by.b.conv, "화면에 적는 환산 점수는 그대로(168.0)");
  // 경보: 반 평균 80, c = 50 → 30점 낮음. 만점이 달라진 2회에서 위치가 그대로면 '하락'이 뜨지 않고 '낮음' 숫자도 같다
  const say = (Ss: ExamS[]) => computeAlerts({
    cfg: { drop: 15, gap: 20, rep: 2, days: 7 }, subjects: [SUBJ[0]], sessions: [{ id: 1, on_date: "2026-03-02", start_t: "09:00", week_label: "1주" }, { id: 2, on_date: "2026-03-09", start_t: "09:00", week_label: "2주" }] as never,
    cells: [1, 2].map((id) => ({ session_id: id, class_id: 1, subject_id: 1, staff_id: null })), students: ids.map((s) => ({ student_id: s, name: s, class_id: 1 })),
    records: ids.map((s) => ({ session_id: 1, class_id: 1, student_id: s, att: "출석", hw: null, nt: null })), reviews: [], follows: [], today: "2026-03-10",
    exam: examIn(Ss.map((_, i) => ({ round: i + 1, date: ["2026-03-02", "2026-03-09"][i] })), (no) => Ss[no - 1]),
  }).map((x) => [x.student_id, x.rs.map((r) => r.x)]);
  deepStrictEqual([say([low]), say([full, low])], [say([full]), say([full, full])]);
  deepStrictEqual(say([low]), [["c", ["모의고사 반 평균보다 −30.0"]]]);
});

Deno.test("수학이나 과학 한쪽만 있는 시험: 환산이 모의고사 종합성적과 같은 수(108/120)이고, 100점으로 바꾸는 모의 몫은 백분율 그대로", () => {
  const one = (side: "math" | "sci"): MockExam => ({
    config: { math: { areas: side === "math" ? ["대수", "기하"] : [], items: side === "math" ? [item("대수", 50), item("기하", 50)] : [] }, sci: { areas: side === "sci" ? ["물리", "화학"] : [], items: side === "sci" ? [item("물리", 60), item("화학", 60)] : [] }, cutoffs: [] },
    students: [{ name: "가", center: "", grade: "", m: side === "math" ? [50, 40] : [], s: side === "sci" ? [54, 54] : [] }],
  }) as unknown as MockExam;
  for (const [side, conv, full] of [["math", 108, 120], ["sci", 72, 80]] as ["math" | "sci", number, number][]) {
    const e = one(side), x = mockParts(e, ["a"], 0), S = examStats(keyed(x.parts), x.scores, x.conv, null), m = calcMock(e);
    deepStrictEqual([r6(S.by.a.conv), S.full, r6(in200(S, S.by.a.conv!))], [conv, full, 180], side);
    deepStrictEqual([r6(m.rows[0].conv), r6(m.max.ct)], [conv, full], `${side}: 모의고사 종합성적과 같음`);
  }
});

Deno.test("실행 계획 글: 요일 · 과학 과목 수 · 시험 시간처럼 과정마다 다른 것을 적지 않음", () => {
  const subjects = NAMES.map((n, i) => ({ id: i + 1, name: n, category: i < 2 ? "수학" : "과학", sort: i }));
  const base = { student_id: "a", name: "가", raw: {}, sub: { 1: 80, 2: 80, 3: 80, 4: 80 }, agg: { att: 100, hw: 80, test: 80, act: 80 }, note: 0, ntM: 0, ntS: 0, mockMath: 80, mockSci: 80, trend: [] };
  const st = { n: 5, sub: { 1: 80, 2: 80, 3: 80, 4: 80 }, round: {}, note: 0, act: 80, test: 80, hw: 80, att: 100, mockMath: 80, mockSci: 80 } as never;
  const seen = new Set<string>();
  for (const low of [{ sub: { ...base.sub, 1: 40 } }, { sub: { ...base.sub, 3: 40 } }, { mockMath: 40 }, { mockSci: 40 }, { agg: { ...base.agg, test: 40 } }, { agg: { ...base.agg, hw: 40 } }, { agg: { ...base.agg, act: 40 } }, { note: 6, ntM: 3, ntS: 3 }]) {
    const plans = actionPlan({ ...base, ...low } as never, st, [], subjects as never, "", () => "가상", { tw: "위클리테스트" });
    for (const p of plans) { seen.add(p.t); deepStrictEqual(`${p.a} ${p.h} ${p.goal}`.match(/[월화수목금토일]요일|주말|평일|[두세네한] 과목 중|\d+분 시간 배분/g), null, p.t); }
  }
  deepStrictEqual(["대수 보강", "물리 개념 다지기", "모의고사 수학", "모의고사 과학", "위클리테스트", "과제 성실도", "오답노트 · 이론노트 정리"].filter((t) => !seen.has(t)), [], "갈래마다 한 번은 나옴");
});
