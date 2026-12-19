// 과목 경보·집중관리 기간 단위 시험(DB 없음). 숫자는 손으로 정한 값. 참고사이트 computeAlerts 와의 대조는 무작위 자료 7묶음으로 따로 함(문서 47).
import { deepStrictEqual } from "node:assert";
import { type AExam, type ARec, type AReview, computeAlerts } from "../../supabase/functions/api/lib/weekly_alerts.ts";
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
  eq(cause({ attendance: 100, textbook: 100, attitude: 94, activity: 0, homework: 60, test: 55, mock: 70, nt: 2, ded: 4, total: 0, actN: 0, off: [] }), "복습 테스트 55.0 · 노트 미흡 2회 · 태도 지적 2회");
});
