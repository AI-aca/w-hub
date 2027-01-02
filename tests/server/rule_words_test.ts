// 규칙을 말하는 글(web/src/areas/class/rule_words.ts)이 셈과 함께 가는가(목록 26번). 글에서 숫자를 읽어, 딱 그 값이면 셈이 걸리고 조금 모자라면 안 걸리는지 본다.
//   글만 고치거나 셈만 고치면 진다. 자료는 모두 지어낸 것. DB 가 필요 없다.
import "../local/guard_first.ts";
import { deepStrictEqual as eq, ok } from "node:assert";
import { alertLines, convWay, DUE_RULE, REP_RULES, SCORE_HEAD, SCORE_WAY, SUM_WAY, SW_NONE, swRule } from "../../web/src/areas/class/rule_words.ts";
import { type AExam, type ARec, type AReview, computeAlerts } from "../../supabase/functions/api/lib/weekly_alerts.ts";
import { evaluate, RULES_DEF } from "../../supabase/functions/api/lib/weekly_eval.ts";
import { strengths } from "../../supabase/functions/api/lib/weekly_report.ts";
import { examStats } from "../../supabase/functions/api/lib/exam_calc.ts";
import { parseRatio } from "../../supabase/functions/api/lib/mock_calc.ts";

const EV = "모의고사";
/** 글의 그 자리 숫자. 글이 바뀌어 못 찾으면 진다 */
const num = (s: string, re: RegExp): number => { const m = re.exec(s); ok(m, `글에서 못 찾음: ${re} ← ${s}`); return Number(m[1]); };

// ── 경보 ── 기준은 처음 값과 다른 수로(글이 숫자를 박아 두었으면 드러나게)
const cfg = { drop: 12, gap: 18, rep: 2, days: 5 }, L = alertLines(EV, cfg);
const line = (w: string) => { const x = L.filter((t) => t.includes(w)); eq(x.length, 1, `'${w}' 줄이 하나`); return x[0]; };
const ses = [1, 2, 3, 4, 5].map((n) => ({ id: n, on_date: `2026-09-${String(7 * n - 6).padStart(2, "0")}`, start_t: "18:00", week_label: `${n}주차` }));
ses.push({ id: 6, on_date: "2026-09-02", start_t: "18:00", week_label: "1주차" }); // 1주차의 둘째 수업
const run = (o: { records?: ARec[]; tests?: number[]; exam?: [number, number][]; today?: string }) => {
  const seat = { session_id: 1, class_id: 1, student_id: "a", att: null, hw: null, nt: null };
  const rounds = (o.exam ?? []).map((_, i) => ({ round: i + 1, date: ses[i].on_date }));
  const exam: AExam = { rounds, of: (r) => ({ v: o.exam![r - 1][0], cls: 1 }), avg: (r) => o.exam![r - 1][1] };
  const reviews: AReview[] = (o.tests ?? []).map((score, i) => ({ student_id: "a", subject_id: 10, no: i + 1, score, state: "응시", date: ses[i].on_date, session_id: i + 1 }));
  return computeAlerts({ cfg, subjects: [{ id: 10, name: "가상과목", category: "수학" }], sessions: ses, cells: ses.map((s) => ({ session_id: s.id, class_id: 1, subject_id: 10, staff_id: "t" })),
    students: [{ student_id: "a", name: "가상학생", class_id: 1 }], records: o.records ?? [{ ...seat, hw: "A" }], reviews, exam, follows: [], today: o.today ?? "2026-12-31" });
};
const kinds = (o: Parameters<typeof run>[0]) => run(o).flatMap((a) => a.rs.map((r) => r.t));
const rec = (session_id: number, f: Partial<ARec>): ARec => ({ session_id, class_id: 1, student_id: "a", att: null, hw: null, nt: null, ...f });

Deno.test("경보 글 › 시험: 적힌 점수 '이상'이면 딱 그 점수도 걸림", () => {
  const d = num(line("지난번보다"), /(\d+)점 이상 내려간/), g = num(line("반 평균보다"), /(\d+)점 이상 낮은/);
  eq([kinds({ exam: [[60, 60], [60 - d, 60]] }), kinds({ exam: [[60, 60], [60 - d + 0.5, 60]] })], [["mock"], []], "내려감");
  eq([kinds({ exam: [[60 - g, 60]] }), kinds({ exam: [[60 - g + 0.5, 60]] })], [["mock"], []], "반 평균보다 낮음");
});
Deno.test("경보 글 › 테스트: 이어서 내려가고 모두 적힌 점수 이상 떨어져야 걸림", () => {
  const t = line("테스트 점수가"), n = num(t, /(\d+)번 이어서 내려가고/), d = num(t, /모두 (\d+)점 이상 떨어진/);
  const down = (total: number, k = n) => Array.from({ length: k + 1 }, (_, i) => 90 - total * i / k);
  eq([kinds({ tests: down(d) }), kinds({ tests: down(d - 1) }), kinds({ tests: down(d, n - 1) })], [["test"], [], []], "딱 그 점수 · 모자람 · 한 번 덜 내려감");
  ok(/이어서 내려가고.*떨어진 점수가 모두 정한 점수.*이상/.test(REP_RULES[0][1]) && REP_RULES[0][2].includes("15점"), "사용 안내의 글도 두 조건을 말함");
});
Deno.test("경보 글 › 과제 · 노트: 수업이 아니라 주로 셈", () => {
  const t = line("과제 C"), n = num(t, /(\d+)주 이어진/);
  ok(t.includes("한 주에 같은 과목 수업이 둘이면 한 번으로") && REP_RULES.slice(1).every((x) => x[1].includes("한 주에 같은 과목 수업이 둘이면 한 번으로")));
  eq(kinds({ records: [rec(1, { hw: "C", nt: 1 }), rec(6, { hw: "D", nt: 1 })] }), [], "한 주의 두 수업");
  eq(kinds({ records: Array.from({ length: n }, (_, i) => rec(i + 1, { hw: "C", nt: 1 })) }).sort(), ["hw", "nt"], "적힌 주 수만큼");
});
Deno.test("경보 글 › 기한: 수업 날 · 시험 날부터", () => {
  const t = line("조치 기록은"), n = num(t, /수업 날\(시험 경보는 시험 날\)부터 (\d+)일 안에/);
  for (const a of [...run({ records: [rec(1, { hw: "C" }), rec(2, { hw: "C" })] }), ...run({ exam: [[60, 60], [30, 60]] })]) {
    eq(a.date, ses[1].on_date, "수업 날 · 시험 날"); eq((Date.parse(a.due) - Date.parse(a.date)) / 864e5, n, "기한");
  }
  ok(DUE_RULE[0].startsWith("수업 날(시험 경보는 시험 날)부터"), "사용 안내의 글도 같은 날부터"); eq(num(DUE_RULE[1], /^(\d+)일/), RULES_DEF.alert.days, "처음 값");
  // '2일 지남': 기한 날까지는 기한 안이고, 기한에서 이틀 뒤에 2일 지남
  const late = num(DUE_RULE[0], /(\d+)일 지남/), at = (k: number) => { const a = run({ records: [rec(1, { hw: "C" }), rec(2, { hw: "C" })], today: new Date(Date.parse(ses[1].on_date) + (n + k) * 864e5).toISOString().slice(0, 10) })[0]; return [a.st, a.left]; };
  eq([at(0), at(late)], [["wait", 0], ["over", -late]], "기한 날 · 지난 뒤");
});

// ── 학생 상세 ──
Deno.test("강점 · 보완할 점 글: 과목 · 시험 · 테스트 3점, 과제 9점, 발표 3점(또는 20%), 흐름 6점", () => {
  const w = swRule(EV), base = num(w, /테스트는 (\d+)점/), hw = num(w, /과제는 (\d+)점/), act = num(w, /발표는 (\d+)점/), pct = num(w, /반 평균의 (\d+)%/), flow = num(w, /처음과 마지막 회가 (\d+)점/);
  type In = { sub?: number; math?: number; test?: number; hw?: number; act?: [number, number]; flow?: number };
  const A = 50, hit = (o: In) => {
    const r = { sub: { 1: A + (o.sub ?? 0) }, mockMath: A + (o.math ?? 0), mockSci: null, trend: [{ round: 1, comp: 100 }, { round: 2, comp: 100 + (o.flow ?? 0) }],
      agg: { test: A + (o.test ?? 0), hw: A + (o.hw ?? 0), act: (o.act?.[1] ?? 10) + (o.act?.[0] ?? 0) }, note: 1, ntM: 0, ntS: 0 } as unknown as Parameters<typeof strengths>[0];
    const st = { sub: { 1: A }, mockMath: A, mockSci: null, test: A, hw: A, note: 0, act: o.act?.[1] ?? 10 } as unknown as Parameters<typeof strengths>[1];
    const x = strengths(r, st, [{ id: 1, name: "가상과목", category: "수학", sort: 1 }] as Parameters<typeof strengths>[2]);
    return [x.good.length, x.bad.length];
  };
  for (const [name, at] of [["과목", (d: number): In => ({ sub: d })], ["시험", (d: number): In => ({ math: d })], ["테스트", (d: number): In => ({ test: d })]] as const)
    eq([hit(at(base)), hit(at(base - 0.1)), hit(at(-base)), hit(at(-base + 0.1))], [[1, 0], [0, 0], [0, 1], [0, 0]], name);
  eq([hit({ hw }), hit({ hw: hw - 0.1 }), hit({ hw: -hw })], [[1, 0], [0, 0], [0, 1]], "과제");
  eq([hit({ act: [act, 10] }), hit({ act: [act - 0.1, 10] }), hit({ act: [80 * pct / 100, 80] }), hit({ act: [80 * pct / 100 - 0.1, 80] })], [[1, 0], [0, 0], [1, 0], [0, 0]], "발표: 3점 · 반 평균의 20%");
  eq([hit({ flow }), hit({ flow: flow - 0.1 }), hit({ flow: -flow })], [[1, 0], [0, 0], [0, 1]], "흐름");
  ok(!/\d/.test(SW_NONE.good + SW_NONE.bad), "빈 줄 글은 한 가지 점수로 말하지 않음");
});
Deno.test("과목 점수 글: 항목별 점수를 비율로 더한 뒤 노트 감점을 뺌", () => {
  ok(/정한 비율로 더한 뒤 노트 감점을 뺀/.test(SCORE_WAY) && /항목별 점수를 정한 비율로 더하고 노트 감점을 뺌/.test(SCORE_HEAD));
  const at = (nt: number, act?: number) => evaluate({ rules: { ...RULES_DEF, note_penalty: 4 }, subjects: [{ id: 1, name: "가상과목", category: "수학", sort: 1 }], sessions: [ses[0]], students: [{ student_id: "a", name: "가상학생", name_no: 1 }],
    records: [{ session_id: 1, student_id: "a", subject_id: 1, att: null, book: null, beh: null, hw: "A", act_g: "A", act, nt }], reviews: [], exam: { rounds: [], of: () => null }, subjectsOf: () => [1] } as unknown as Parameters<typeof evaluate>[0]).rows[0].comp[1];
  const a = at(0), b = at(2);
  ok(a.total > 8, `견줄 점수가 있음 ${a.total}`); eq([b.ded, Math.round((a.total - b.total) * 1e9) / 1e9], [8, 8], "미흡 두 번 × 4점");
  eq(at(0, 20).total, num(SCORE_HEAD, /(\d+)점 만점/), "모두 가장 좋으면 적힌 만점");
});

// ── 학생 리포트 종이 ──
Deno.test("성적표 아래 글: 환산 총점의 기본 몫(수학 · 과학)과 합계 · 만점(모든 과목, 안 본 과목은 0점)", () => {
  const parts = [[1, "수학", 40], [2, "수학", 60], [3, "과학", 60], [4, "과학", 60]].map(([id, category, max]) => ({ id, key: id, category, max, sort: id })) as unknown as Parameters<typeof examStats>[0];
  const marks = (s: Record<string, (number | null)[]>) => Object.entries(s).flatMap(([student_id, xs]) => xs.map((score, i) => ({ student_id, part_id: i + 1, score, state: score == null ? "미응시" : "응시", class_id: 1 }))) as unknown as Parameters<typeof examStats>[1];
  const S = examStats(parts, marks({ full: [40, 60, 60, 60], part: [40, null, 60, null] }), { km: parseRatio("1.2"), ks: parseRatio("2/3") }, null), R = (x?: number | null) => Math.round(x! * 1e6) / 1e6;
  const w = convWay("200점 만점"), m = num(w, /수학 (\d+)점/), s = num(w, /과학 (\d+)점/);
  eq([R(S.by.full.cm), R(S.by.full.cs), R(S.by.full.conv)], [m, s, m + s], "다 맞으면 적힌 몫"); eq(m + s, num(w, /(\d+)점 만점/), "두 몫의 합 = 만점");
  ok(SUM_WAY.includes("모든 과목") && SUM_WAY.includes("안 본 과목은 0점"));
  eq([S.by.part.ms, S.by.part.mx, S.by.part.ss, S.by.part.sx, S.by.part.tot, S.by.part.tx], [40, 100, 60, 120, 100, 220], "안 본 과목 0점 · 만점은 시험 전체");
});
