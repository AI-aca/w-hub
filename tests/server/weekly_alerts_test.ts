// 과목 경보·집중관리 기간 단위 시험(DB 없음). 숫자는 손으로 정한 값. 참고사이트 computeAlerts 와의 대조는 무작위 자료 7묶음으로 따로 함(문서 47).
import { deepStrictEqual } from "node:assert";
import { type AExam, type ARec, type AReview, computeAlerts } from "../../supabase/functions/api/lib/weekly_alerts.ts";
import { type Assign, isNow, mondayOf, namesIn, toNow } from "../../supabase/functions/api/lib/class_teacher.ts";
import { cause, windowsOf } from "../../supabase/functions/api/lib/weekly_focus.ts";

const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const day = (n: number) => `2026-09-${String(n).padStart(2, "0")}`;
// 1주 = 토요일 한 회차, 5주. 시험 = 학기에 이은 모의고사(class.term_mocks) — 시험 1회 = 2주차 날, 2회 = 4주차 날.
const sessions = [1, 2, 3, 4, 5].map((n) => ({ id: n, on_date: new Date(Date.UTC(2026, 8, 7 * n - 2)).toISOString().slice(0, 10), start_t: "18:30", week_label: `${n}주차` }));
const cells = sessions.map((s) => ({ session_id: s.id, class_id: 1, subject_id: 10, staff_id: "t1" }));
const R = (sid: number, st: string, f: Partial<ARec>): ARec => ({ session_id: sid, class_id: 1, student_id: st, att: null, hw: null, nt: null, ...f });
const T = (st: string, no: number, score: number, session_id: number): AReview => ({ student_id: st, subject_id: 10, no, score, state: "응시", date: sessions[session_id - 1].on_date, session_id });
const noExam: AExam = { rounds: [], of: () => null, avg: () => null };
/** 시험: v[학생][회] = 100점 값, 반 = 1 */
const exam = (v: Record<string, Record<number, number>>): AExam => ({
  rounds: [{ round: 1, date: sessions[1].on_date }, { round: 2, date: sessions[3].on_date }],
  of: (no, sid) => v[sid]?.[no] != null ? { v: v[sid][no], cls: 1 } : null,
  avg: (no) => { const xs = Object.values(v).map((o) => o[no]).filter((x) => x != null); return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null; },
});
const base = {
  cfg: { drop: 15, gap: 20, rep: 2, days: 7 }, subjects: [{ id: 10, name: "대수", category: "수학" }], sessions, cells,
  students: [{ student_id: "a", name: "가", class_id: 1 }, { student_id: "b", name: "나", class_id: 1 }],
  reviews: [] as AReview[], exam: noExam, follows: [], today: day(30),
};

Deno.test("경보 종류: 과제 C·D 연속, 노트 미흡 연속, 복습 테스트 연속 하락(회 차례), 결석·지각", () => {
  const out = computeAlerts({ ...base, records: [
    R(1, "a", { hw: "C", nt: 1, att: "지각" }), R(2, "a", { hw: "D", nt: 1 }), R(3, "a", { hw: "C", att: "결석" }),
    R(4, "a", { act_g: "B" }), R(5, "a", { att: "지각" }),
  ], reviews: [T("a", 1, 90, 1), T("a", 2, 80, 2), T("a", 3, 70, 3), T("a", 4, 74, 4), T("a", 5, 60, 5)] });
  eq(out.map((a) => [a.week, a.id.split("_").pop(), a.rs.map((r) => r.x)]).reverse(), [
    [2, "2", ["과제 C·D 2회 연속", "오답노트 미흡 2회 연속"]],
    [3, "t3", ["복습 테스트 2회 연속 하락 (90 → 80 → 70)"]],
    [3, "3", ["결석·지각 최근 3회 중 2회"]],
    [5, "5", ["결석·지각 최근 3회 중 2회"]],
  ], "복습 테스트는 따로 한 줄(id 끝 t회), 4회 74 로 올라 하락은 끊김");
  eq([out[0].date, out[0].due], ["2026-10-03", "2026-10-10"], "기한 = 수업일 + 7일");
});

Deno.test("시험: 반 평균 대비 위치 하락·평균보다 낮음(100점 기준), 학생이 듣는 과목마다", () => {
  const out = computeAlerts({ ...base, records: [R(1, "a", { att: "출석" }), R(1, "b", { att: "출석" })],
    exam: exam({ a: { 1: 80, 2: 50 }, b: { 1: 60, 2: 90 } }) }); // 1회 평균 70 → 가 +10, 나 −10 · 2회 평균 70 → 가 −20(30 하락), 나 +20
  eq(out.map((a) => [a.name, a.week, a.id, a.staff_id, a.rs[0].x]), [["가", 4, "a_10_r2", "t1", "모의고사 반 평균 대비 +10.0 → −20.0 (30.0점 하락)"]], "하락 경보가 나면 '평균보다 낮음'은 겹쳐 내지 않음");
});

Deno.test("상태: 대응 대기 → 기한 경과, 조치 완료·늦은 조치", () => {
  const recs = [R(1, "a", { hw: "D" }), R(2, "a", { hw: "D" })]; // 2주차(9/12) 경보, 기한 9/19
  const st = (follows: { on_date: string; alert_key: string | null }[], today: string) =>
    computeAlerts({ ...base, records: recs, today, follows: follows.map((f) => ({ student_id: "a", subject_id: 10, ...f })) })[0];
  eq([st([], day(15)).st, st([], day(15)).left], ["wait", 4]);
  eq([st([], day(20)).st, st([], day(20)).left], ["over", -1]);
  eq([st([{ on_date: day(14), alert_key: null }], day(30)).st, st([{ on_date: day(14), alert_key: null }], day(30)).days], ["done", 2]);
  eq(st([{ on_date: day(25), alert_key: null }], day(30)).st, "late");
  eq(st([{ on_date: day(1), alert_key: null }], day(15)).st, "wait", "경보 전에 쓴 기록은 세지 않음");
  eq(st([{ on_date: day(1), alert_key: "a_10_2" }], day(15)).st, "done", "그 경보에서 쓴 기록이면 날짜와 무관");
});

Deno.test("집중관리 기간: 모의 3회마다, 3회 미만이면 '지금까지'", () => {
  const six = [1, 5, 9, 17, 21, 25].map((d, i) => ({ round: i + 1, date: day(d) }));
  const w = windowsOf(six, "2026-09-30");
  eq(w.map((x) => [x.k, x.upto, x.from, x.to, x.label]), [[1, day(9), day(9), day(25), "9/9 ~ 9/25"], [2, day(25), day(25), "2026-10-01", "9/25 ~ 9/30"]]);
  eq(windowsOf(six.slice(0, 2), null).map((x) => [x.k, x.label]), [[0, "지금까지"]]);
  eq(cause({ attendance: 100, textbook: 100, attitude: 94, activity: 0, homework: 60, test: 55, mock: 70, nt: 2, ded: 4, total: 0, actN: 0, behN: 2, off: [] }), "복습 테스트 55.0 · 노트 미흡 2회 · 태도 지적 2회");
});

// ── 경계 값(총괄 지시 12-21 '계산 끝에서 끝까지'): 손으로 정한 기대 값. 기준 drop 15 · gap 20 · rep 2(기본) ──
const ids = (out: ReturnType<typeof computeAlerts>) => out.map((a) => `${a.name}:${a.id.split("_").pop()}:${a.class_id}:${a.rs.map((r) => r.x).join("/")}`).sort();

Deno.test("경계: 복습 테스트 하락 합이 정확히 15 면 경보 · 14 면 없음 · 0점도 점수로 셈", () => {
  const out = computeAlerts({ ...base, students: [...base.students, { student_id: "c", name: "다", class_id: 1 }], records: [],
    reviews: [T("a", 1, 50, 1), T("a", 2, 40, 2), T("a", 3, 35, 3), T("b", 1, 50, 1), T("b", 2, 40, 2), T("b", 3, 36, 3), T("c", 1, 30, 1), T("c", 2, 15, 2), T("c", 3, 0, 3)] });
  eq(ids(out), ["가:t3:1:복습 테스트 2회 연속 하락 (50 → 40 → 35)", "다:t3:1:복습 테스트 2회 연속 하락 (30 → 15 → 0)"], "나(50→40→36, 14점)는 없음");
});

Deno.test("경계: 노트 칸이 빈 주(기록은 있음)는 노트 연속을 끊음 · 기록이 아예 없는 주(휴강·휴회)는 건너뛰고 이어 셈", () => {
  const out = computeAlerts({ ...base, records: [
    R(1, "a", { nt: 1 }), R(2, "a", { att: "출석" }), R(3, "a", { nt: 1 }), R(4, "a", { nt: 1 }), // 가: 2주 노트 빈칸 → 3주는 아님, 4주에 경보
    R(1, "b", { hw: "D" }), R(3, "b", { hw: "C" }), // 나: 2주 기록 없음 → 1·3주가 이어져 3주에 과제 경보
  ] });
  eq(ids(out), ["가:4:1:오답노트 미흡 2회 연속", "나:3:1:과제 D·C 2회 연속"]);
});

Deno.test("경계: 결석한 주(과제 칸 빈)는 과제 연속을 끊지 않음 · 결석·지각은 최근 3주 안 2회만", () => {
  const out = computeAlerts({ ...base, students: [...base.students, { student_id: "c", name: "다", class_id: 1 }], records: [
    R(1, "a", { hw: "D", att: "출석" }), R(2, "a", { att: "결석" }), R(3, "a", { hw: "D", att: "출석" }), // 가: 과제 1·3주 D → 3주 과제 경보, 결석 1회는 아님
    R(1, "b", { att: "결석" }), R(2, "b", { att: "출석" }), R(3, "b", { att: "출석" }), R(4, "b", { att: "결석" }), // 나: 1·4주 결석(사이 2주) → 최근 3주 안 1회 → 없음
    R(1, "c", { att: "지각" }), R(2, "c", { att: "출석" }), R(3, "c", { att: "결석" }), // 다: 1·3주 → 3주에 경보
  ] });
  eq(ids(out), ["가:3:1:과제 D·D 2회 연속", "다:3:1:결석·지각 최근 3회 중 2회"]);
});

Deno.test("경계: 시험 반 평균보다 정확히 20 낮으면(하락 없이) 경보 · 19 면 없음 · 다음 회도 낮으면 다시 내지 않음 · 하락 정확히 15 면 경보", () => {
  const three = [...base.students, { student_id: "c", name: "다", class_id: 1 }];
  const recs = ["a", "b", "c"].map((s) => R(1, s, { att: "출석" }));
  const g20 = computeAlerts({ ...base, students: three, records: recs, exam: exam({ a: { 1: 50, 2: 50 }, b: { 1: 70, 2: 70 }, c: { 1: 90, 2: 90 } }) });
  eq(ids(g20), ["가:r1:1:모의고사 반 평균보다 −20.0"], "1회 평균 70 → 가 −20(경보) · 2회도 −20 이지만 이어서 낮음 → 다시 내지 않음");
  const g19 = computeAlerts({ ...base, students: three, records: recs, exam: exam({ a: { 1: 51 }, b: { 1: 70 }, c: { 1: 89 } }) });
  eq(ids(g19), [], "−19 는 없음");
  const d15 = computeAlerts({ ...base, students: three, records: recs, exam: exam({ a: { 1: 70, 2: 55 }, b: { 1: 70, 2: 77.5 }, c: { 1: 70, 2: 77.5 } }) });
  eq(ids(d15), ["가:r2:1:모의고사 반 평균 대비 +0.0 → −15.0 (15.0점 하락)"], "2회 평균 70 → 가 0 → −15");
});

Deno.test("경계: 중간에 반 옮김 — 시험 반 평균은 시험 날의 반, 경보의 반은 지금 반", () => {
  const cells2 = [...cells, ...sessions.map((s) => ({ session_id: s.id, class_id: 2, subject_id: 10, staff_id: "t2" }))];
  const v: Record<number, Record<string, [number, number]>> = { 1: { a: [70, 1], b: [70, 1], c: [90, 2] }, 2: { a: [70, 2], b: [70, 1], c: [110, 2] } }; // [100점 값, 그 회 반]
  const ex2: AExam = {
    rounds: [{ round: 1, date: sessions[1].on_date }, { round: 2, date: sessions[3].on_date }],
    of: (no, sid) => v[no][sid] ? { v: v[no][sid][0], cls: v[no][sid][1] } : null,
    avg: (no, cls) => { const xs = Object.values(v[no]).filter((x) => x[1] === cls).map((x) => x[0]); return xs.length ? xs.reduce((p, q) => p + q, 0) / xs.length : null; },
  };
  const out = computeAlerts({ ...base, cells: cells2, students: [{ student_id: "a", name: "가", class_id: 2 }, { student_id: "b", name: "나", class_id: 1 }, { student_id: "c", name: "다", class_id: 2 }],
    records: [R(1, "a", { att: "출석" }), R(1, "b", { att: "출석" }), { ...R(1, "c", { att: "출석" }), class_id: 2 }], exam: ex2 });
  // 가: 1회 1반(평균 70) 위치 0 → 2회 2반(가 70 · 다 110, 평균 90) 위치 −20 → 20 하락. 1반 평균으로 셌다면 하락 없음
  eq(ids(out).filter((s) => s.startsWith("가")), ["가:r2:2:모의고사 반 평균 대비 +0.0 → −20.0 (20.0점 하락)"]);
  eq(out.find((a) => a.name === "가")!.staff_id, "t2", "담당 = 지금 반 그 과목 강사");
});

Deno.test("결석·지각 경보는 수업마다 셈(원장님 결정 12-28): 한 주에 같은 과목 수업이 둘", () => {
  // 1주차 = 회차 1·6(토·수), 2주차 = 회차 2·7
  const two = { sessions: [...sessions, { id: 6, on_date: "2026-09-09", start_t: "18:30", week_label: "1주차" }, { id: 7, on_date: "2026-09-16", start_t: "18:30", week_label: "2주차" }],
    cells: [...cells, { session_id: 6, class_id: 1, subject_id: 10, staff_id: "t1" }, { session_id: 7, class_id: 1, subject_id: 10, staff_id: "t1" }] };
  const run = (m: Record<number, string>) => computeAlerts({ ...base, ...two, records: Object.entries(m).map(([id, att]) => R(Number(id), "a", { att })) }).map((a) => [a.id, a.rs.map((r) => r.x)]);
  eq(run({ 1: "결석", 6: "결석" }), [["a_10_1", ["결석·지각 최근 3회 중 2회"]]], "한 주에 둘 다 결석 = 2회");
  eq(run({ 1: "결석", 6: "출석" }), [], "하나만 결석");
  eq(run({ 1: "지각", 6: "출석", 2: "결석" }), [["a_10_2", ["결석·지각 최근 3회 중 2회"]]], "주를 넘어 이어 셈");
  eq(run({ 1: "출석", 6: "결석", 2: "지각", 7: "결석" }), [["a_10_2", ["결석·지각 최근 3회 중 3회"]]], "한 주에 이유는 한 줄(큰 횟수)");
  eq(run({ 1: "결석", 6: "출석", 2: "출석", 7: "결석" }), [], "최근 3회 밖");
});

Deno.test("학기 도중 선생님이 바뀜: 지금 맡은 분 · 리포트 범위의 이름 · 남은 경보만 새 선생님에게", () => {
  eq([mondayOf("2026-09-06"), mondayOf("2026-09-07")], ["2026-08-31", "2026-09-07"], "일요일은 앞 월요일의 주");
  // 마지막 수업 9/12(토): 그 주부터 뒤로 칸이 있으면 지금 선생님. 아직 수업 전(held 없음)이면 모두
  eq([isNow("2026-09-05", "2026-09-12"), isNow("2026-09-07", "2026-09-12"), isNow("2026-09-26", "2026-09-12"), isNow("2026-09-05", null)], [false, true, true, true]);
  const L = [["2026-09-05", "앞"], ["2026-09-12", "앞"], ["2026-09-19", "새"], ["2026-09-26", "새"]].map(([on_date, name]) => ({ subject_id: 10, name, on_date }));
  const at = (a: string, b: string, sub = 10) => namesIn(L, sub, a, b);
  eq([at("0000-01-01", "2026-09-12"), at("2026-09-19", "2026-09-30"), at("2026-09-12", "2026-09-19")], [["앞"], ["새"], ["앞", "새"]], "범위 안에서 바뀌었으면 두 분");
  eq([at("2026-09-13", "2026-09-18"), at("2026-10-01", "2026-10-31"), at("2026-08-01", "2026-08-31"), at("2026-09-01", "2026-09-30", 11)], [["앞"], ["새"], ["앞"], []], "범위에 수업이 없으면 그 앞 마지막 수업의 선생님");
  // 경보: 결석·지각 — 2주차(앞 선생님 칸) · 5주차(새 선생님 칸)
  const mid = cells.map((c) => ({ ...c, staff_id: c.session_id <= 2 ? "t1" : "t2" }));
  const run = (follows: { student_id: string; subject_id: number; on_date: string; alert_key: string | null }[], assign: Assign[]) =>
    toNow(computeAlerts({ ...base, cells: mid, follows, records: [R(1, "a", { hw: "C" }), R(2, "a", { hw: "D" }), R(3, "a", { hw: "A" }), R(4, "a", { hw: "C" }), R(5, "a", { hw: "D" })] }), assign)
      .map((x) => [x.week, x.st, x.staff_id]);
  const as = (staff_id: string, now: boolean, class_id = 1): Assign => ({ class_id, subject_id: 10, staff_id, now });
  eq(run([], [as("t1", false), as("t2", true)]), [[5, "wait", "t2"], [2, "over", "t2"]], "남은 경보는 새 선생님");
  eq(run([{ student_id: "a", subject_id: 10, on_date: day(13), alert_key: `a_10_2` }], [as("t1", false), as("t2", true)]).find((x) => x[0] === 2), [2, "done", "t1"], "끝난 경보는 그때 선생님");
  eq(run([], [as("t1", true), as("t2", true)]).map((x) => x[2]), ["t2", "t1"], "두 분이 함께 맡으면 그대로");
  eq(run([], [as("t1", false)]).map((x) => x[2]), ["t2", "t1"], "넘길 분이 없으면 그대로");
});
