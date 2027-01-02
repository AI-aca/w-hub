// 환산 비율이 잘못 저장된 모의고사(0 · 글 · 1/0): 실전특강 평가와 학생 리포트가 틀린 환산 · 석차를 내지 않고 '비율 오류'로 남기는지(DB 없음, 가상 자료)
import { deepStrictEqual } from "node:assert";
import { badConv, mockParts } from "../../supabase/functions/api/lib/mock_parts.ts";
import { areasOf, badTook, type EPart, type EScore, examOf, type ExamS, examStats, in200 } from "../../supabase/functions/api/lib/exam_calc.ts";
import { lowPick } from "../../supabase/functions/api/lib/class_focus.ts";
import { recommend } from "../../supabase/functions/api/lib/weekly_admit.ts";
import { computeAlerts, examIn } from "../../supabase/functions/api/lib/weekly_alerts.ts";
import { evaluate, RULES_DEF } from "../../supabase/functions/api/lib/weekly_eval.ts";
import { actionPlan, hwLetter, mockTable, pctOf, strengths, summaryText } from "../../supabase/functions/api/lib/weekly_report.ts";
import { fullOf, fullShort, fullWord } from "../../supabase/functions/api/lib/mock_full.ts";
import { noneText, tell, tellLines, tellOdd } from "../../supabase/functions/api/lib/mock_tell.ts";
import { rankAmong } from "../../supabase/functions/api/lib/round1.ts";
import { calc } from "../../supabase/functions/api/lib/mock_calc.ts";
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
  deepStrictEqual([of(only, "a").comp[1].mock, of(only, "a").comp[1].off, of(only, "c").comp[1].mock], [null, ["test", "mock"], 0], "비율 오류 회만 본 학생은 모의 몫을 뺌(본 테스트도 없어 그 몫도 뺌) · 안 본 학생은 전과 같이 0");
  const s1 = run({ 1: good }, { mock_mode: "subject" }), s2 = run({ 1: bad }, { mock_mode: "subject" });
  deepStrictEqual(["a", "b"].map((s) => of(s2, s).sub), ["a", "b"].map((s) => of(s1, s).sub), "과목마다 셈은 원점수로 하므로 비율과 상관없이 같음");
  const T = mockTable(of(two, "a"), 1, 2, subjects, (m) => m === 1 ? good : bad, () => "", [1, 2]);
  deepStrictEqual(T.map((t) => [t.round, t.rows.at(-1)!.c.v, r6(t.conv.v), t.bad]), [[1, 170, 156, undefined], [2, 170, null, true]], "성적표: 원점수는 두 회 모두, 환산은 바른 회만");
});

Deno.test("환산 만점: 과목 만점 합계 × 비율 — 200 을 넘어도 못 미쳐도 그 수, 수학이나 과학 하나뿐이면 그 과목의 만점, 비율 오류 · 배점 없음이면 200", () => {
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

Deno.test("수학이나 과학 하나만 있는 시험: 환산이 모의고사 종합성적과 같은 수 · 모의 몫 · 경보에 쓰는 100점 값은 전(백분율)과 같음", () => {
  for (const [only, km, ks] of [["math", undefined, undefined], ["sci", undefined, undefined], ["math", "1.1", undefined], ["sci", undefined, "0.7"]] as const) {
    const e = exam({ ...(km ? { math: km } : {}), ...(ks ? { sci: ks } : {}) }) as unknown as { config: Record<string, unknown>; students: { m: unknown[]; s: unknown[] }[] };
    if (only === "math") { e.config.sci = { areas: [], items: [] }; for (const s of e.students) s.s = []; } else { e.config.math = { areas: [], items: [] }; for (const s of e.students) s.m = []; }
    const x = mockParts(e as unknown as MockExam, ["a", "b", "c"], 0), S = examStats(keyed(x.parts), x.scores, x.conv, null), C = calc(e as unknown as MockExam);
    const mine = ["a", "b"].map((k) => r6(S.by[k].conv)), pct = ["a", "b"].map((k) => S.by[k].pt!);
    deepStrictEqual(mine, C.rows.slice(0, 2).map((r) => r6(r.conv)), `${only} ${km ?? ks ?? ""}: 종합성적과 같은 수`);
    deepStrictEqual(["a", "b"].map((k) => r6(in200(S, S.by[k].conv!) / 2)), pct.map(r6), "100점 값 = 백분율");
    const o = examOf(S, "a", name); deepStrictEqual(o && o !== "skip" && [o.full, r6(o.even! / 2)], [S.full, r6(pct[0])]);
  }
});

Deno.test("실행 계획의 처음 글: 요일 · 과목 수 · 시험 시간을 박아 두지 않음(수업 요일이 다른 반의 학부모 종이에도 나가는 글)", () => {
  const sub = (v: number) => ({ 1: v, 2: v }), subjects = [{ id: 1, name: "대수", category: "수학", sort: 1 }, { id: 2, name: "물리", category: "과학", sort: 2 }] as never;
  const low = (o: Record<string, unknown>) => ({ student_id: "a", name: "가", sub: sub(80), agg: { att: null, hw: 80, test: 80, act: 80 }, note: 0, ntM: 0, ntS: 0, mockMath: 80, mockSci: 80, trend: [], ...o }) as never;
  const st = { sub: sub(80), round: {}, note: 0, act: 80, test: 80, hw: 80, mockMath: 80, mockSci: 80 } as never;
  const rows = [{ sub: { 1: 50, 2: 80 } }, { sub: { 1: 80, 2: 50 } }, { mockMath: 50 }, { mockSci: 50 }, { agg: { att: null, hw: 80, test: 50, act: 80 } }, { agg: { att: null, hw: 20, test: 80, act: 80 } }, { note: 3, ntM: 2, ntS: 1 }, { agg: { att: null, hw: 80, test: 80, act: 40 } }, {}];
  const plans = rows.flatMap((o) => actionPlan(low(o), st, [], subjects, "", () => "가상", { tw: "위클리테스트" }));
  deepStrictEqual(plans.map((p) => p.t), ["대수 보강", "물리 개념 다지기", "모의고사 수학", "모의고사 과학", "위클리테스트", "과제 성실도", "오답노트 · 이론노트 정리", "수업 발표", "지금의 흐름 유지"]);
  const text = plans.map((p) => `${p.a} ${p.h} ${p.goal}`).join("\n");
  deepStrictEqual(text.match(/[월화수목금토일]요일|주말|평일|저녁|[두세네]\s?과목|\d+분 시간 배분/g), null);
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

Deno.test("만든 직후 알림: 환산 만점은 점수에 드는 문항만으로 세고(결과 화면의 만점과 같음), 200 이 아니면 볼 자리 · 영역이 빈 문항은 몇 개인지", () => {
  const areas = { math: ["대수", "기하"], sci: ["물리", "화학"] }, conv = { math: "1.2", sci: "2/3" };
  const of = (math: [string, number][], sci: [string, number][], c = conv) => { const its = { math: math.map((x) => item(...x)), sci: sci.map((x) => item(...x)) }; return { its, t: tell(its, areas, c) }; };
  const good = of([["대수", 50], ["기하", 50]], [["물리", 60], ["화학", 60]]).t;
  deepStrictEqual([good.full, tellOdd(good), tellLines(good, conv)], [200, false, ["환산 만점은 200점입니다(수학 100점 × 1.2 + 과학 120점 × 2/3)."]]);
  const odd = of([["대수", 50], ["기하", 50]], [["물리", 50], ["화학", 50]]).t; // 과학 만점 100
  deepStrictEqual([odd.full, tellOdd(odd), tellLines(odd, conv)], [186.7, true,
    ["환산 만점은 186.7점입니다(수학 100점 × 1.2 + 과학 100점 × 2/3). 보통은 200점입니다. [모의고사 설정]의 기본 정보에서 환산 비율을, 문항 표에서 배점을 확인하세요."]]);
  const none = of([["대수", 50], ["기하", 40], ["", 5], ["", 5]], [["물리", 60], ["화학", 50], ["", 10]]); // 영역이 빈 문항 3개
  deepStrictEqual([none.t.max, none.t.none, tellOdd(none.t)], [{ math: 90, sci: 110 }, { math: 2, sci: 1 }, true]);
  deepStrictEqual(noneText(none.t.none), "영역이 빈 문항 3개(수학 2 · 과학 1)는 점수와 만점에 들어가지 않습니다. [모의고사 설정]의 문항 표에서 영역을 고르세요.");
  const k = calc({ config: { conv, math: { areas: areas.math, items: none.its.math }, sci: { areas: areas.sci, items: none.its.sci }, cutoffs: [] }, students: [] } as unknown as MockExam);
  deepStrictEqual([k.max.mt, k.max.st, r6(Math.round(k.max.ct * 10) / 10)], [90, 110, none.t.full], "결과 화면의 만점과 같음");
  deepStrictEqual([of([["대수", 50]], []).t.full, of([["대수", 50]], [["물리", 60]], { math: "0", sci: "2/3" }).t.full, tellLines(of([], []).t, conv)], [null, null, []], "한 과목뿐이거나 비율이 틀리면 환산 만점을 말하지 않음");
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

// ---- 같은 점수인데 소수 끝자리만 다른 값(셈 차례가 달라 생김)도 같은 점수로 견준다: 석차만 그랬고 상위 %와 경계는 그대로 견주었다 ----
/** 수학 100점 · 과학 120점 시험의 환산 */
const convAt = (m: number, s: number) => m / 100 * 120 + s / 120 * 80;
Deno.test("동점의 상위 %: 환산이 같은 두 학생(수학 60 · 과학 61 = 수학 65 · 과학 52)은 석차도 상위 %도 같음 — 상위 % = 석차 ÷ 본 학생 수", () => {
  const a = convAt(60, 61), b = convAt(65, 52), L = [convAt(90, 100), a, b, convAt(30, 30)];
  deepStrictEqual([a === b, Math.abs(a - b) < 1e-9], [false, true], "끝자리만 다른 같은 점수");
  for (const v of [a, b]) deepStrictEqual([rankAmong(L, v), pctOf(L, v)], [2, 50]);
  for (let k = 0; k < 300; k++) { const V = Array.from({ length: 12 }, () => convAt(Math.floor(Math.random() * 20) + 60, Math.floor(Math.random() * 30) + 60)); for (const v of V) deepStrictEqual(pctOf(V, v), Math.round(rankAmong(V, v) / V.length * 1000) / 10); }
});
Deno.test("경계에 딱 놓인 평균: 과제 평균 80 · 50 · 20 이 79.99999999999999 처럼 들려 있어도 그 등급, 0.1 아래는 다음 등급", () => {
  const mean = (x: number[]) => x.reduce((p, q) => p + q, 0) / x.length, of = (subs: number[][]) => mean(subs.map(mean));
  const A = of([[100, 100, 60, 100, 100, 100], [100, 100], [60, 60, 20]]), B = of([[60], [60, 60, 100], [60], [20, 0, 0]]), C = of([[20, 60, 60], [0, 20, 0], [20, 0, 0]]);
  deepStrictEqual([A < 80, B < 50, C < 20], [true, true, true], "손셈으로는 딱 80 · 50 · 20");
  deepStrictEqual([A, B, C].map((v) => hwLetter(v)), ["A", "B", "C"]);
  deepStrictEqual([79.9, 49.9, 19.9].map((v) => hwLetter(v)), ["B", "C", "D"]);
});
Deno.test("강점 · 흐름의 경계: 딱 6점 오른 흐름과 반 평균보다 딱 3점 높은 과목은 적히고, 5.9점 · 2.9점은 적히지 않음", () => {
  const st = { n: 2, sub: { 1: 61.1 }, math: null, sci: null, final: null, mockMath: null, mockSci: null, mockRecent: null, note: null, ntM: null, ntS: null, test: null, hw: null, act: null, att: null, round: {} };
  const good = (from: number, to: number, sub: number) => strengths({ sub: { 1: sub }, mockMath: null, mockSci: null, trend: [{ round: 1, comp: from }, { round: 2, comp: to }], agg: { test: null, hw: null, act: 0 }, note: 1 } as never, st as never, [{ id: 1, name: "대수", category: "수학", sort: 1 }] as never).good.map((x) => x.k);
  const from = convAt(77, 45), to = convAt(57, 90);
  deepStrictEqual([to - from < 6, 64.1 - 61.1 < 3], [true, true], "손셈으로는 딱 6점 · 딱 3점");
  deepStrictEqual([good(from, to, 61.1), good(from, to - 0.1, 61.1), good(0, 0, 64.1), good(0, 0, 64)], [["tr"], [], ["sub"], []]);
});
Deno.test("우리 판단 · 과목 하위 3 · 약한 과목: 차이가 같은 둘은 적힌 차례(끝자리가 아니라)", () => {
  const g = (gi: number, m: number) => ({ gi, gname: String(gi), cut: 100, stu: 100 + m, m, pv: "근접" });
  deepStrictEqual(recommend([g(0, -5.000000000000014), g(1, -5)])!.gi, 0);
  deepStrictEqual(lowPick([{ n: 1, v: 50.00000000000001 }, { n: 2, v: 50 }, { n: 3, v: 90 }], (x) => x.v).map((x) => x.n), [1, 2]);
});
Deno.test("경보: 9.2 → 6.2 로 딱 3점 떨어진 것도 하락 폭 3 에 듦", () => {
  deepStrictEqual(9.2 - 6.2 < 3, true);
  const A = (v: number[]) => computeAlerts({ cfg: { rep: 1, drop: 3, gap: 99, days: 7 }, subjects: [{ id: 1, name: "대수", category: "수학" }], sessions: [], cells: [], records: [], follows: [], today: "2026-09-30", students: [{ student_id: "a", name: "가", class_id: 1 }], exam: { rounds: [], of: () => null, avg: () => null }, reviews: v.map((score, i) => ({ student_id: "a", subject_id: 1, no: i + 1, date: `2026-09-0${i + 1}`, state: "응시", score, session_id: null })) } as never).length;
  deepStrictEqual([A([9.2, 6.2]), A([9.2, 6.3])], [1, 0]);
});
