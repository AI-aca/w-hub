// 시간표 · 진도를 열면 지금 자리부터: 지난 회차 숨김 · 주차의 수업 날(web/src/areas/class/open_at.ts). DB 가 필요 없다.
import { deepStrictEqual as eq } from "node:assert";
import { catSpans, daySpans, nowOf, pastHidden, wordOf } from "../../web/src/areas/class/open_at.ts";

Deno.test("지난 회차 숨김: 남은 회차가 있을 때만 · 오늘은 남은 회차 · 사람이 정한 것이 먼저", () => {
  const T = "2026-04-10", past = "2026-04-09", next = "2026-04-11";
  eq([[past, next], [past, T], [past], [next], []].map((L) => pastHidden(null, L, T)), [true, true, false, false, false]);
  eq([pastHidden(false, [past, next], T), pastHidden(true, [past], T)], [false, true]);
});

Deno.test("주차의 수업 날: 그 분야 수업만 · 휴강은 빼고 · 이름 앞뒤 빈칸은 무시 · 수업이 없으면 빈 글", () => {
  const s = (on_date: string, week_label: string, subject_id: number | null, kind = "class") => ({ on_date, week_label, kind, cells: [{ subject_id }] });
  const L = [s("2026-04-11", "2주", 1), s("2026-04-04", "1주 ", 1), s("2026-04-05", "1주", 1), s("2026-04-08", "1주", 9), s("2026-04-01", "1주", 1, "holiday"), s("2026-04-18", "3주", null)];
  eq(["1주", "2주", "3주"].map((w) => catSpans(w, L, (id) => id === 1)), [[["2026-04-04", "2026-04-05"]], [["2026-04-11", "2026-04-11"]], []]);
});

Deno.test("수업 날 토막: 사이가 7일을 넘으면 나눔 · 같은 날은 한 번 · 차례는 상관없음", () => {
  eq(daySpans(["2026-04-18", "2026-04-04", "2026-04-11", "2026-04-04", "2026-05-02"]), [["2026-04-04", "2026-04-18"], ["2026-05-02", "2026-05-02"]]);
  eq(daySpans([]), []);
});

Deno.test("진도의 이번 주: 그 분야 수업 날로만 — 이번 주에 과학 수업 · 수학 휴강만 있으면 수학에는 '이번 주'가 붙지 않음", () => {
  const s = (on_date: string, week_label: string, subject_id: number | null, kind = "class") => ({ on_date, week_label, kind, cells: [{ subject_id }] });
  // 수학(1) 1주 04-04(토) · 3주 04-18, 과학(9) 2주 04-11 · 수학은 2주에 휴강. 오늘 04-09(목)는 2주의 달력 주(04-06 ~ 04-12)
  const L = [s("2026-04-04", "1주", 1), s("2026-04-04", "1주", 9), s("2026-04-11", "2주", 9), s("2026-04-11", "2주", 1, "holiday"), s("2026-04-18", "3주", 1)], W = ["1주", "2주", "3주"];
  const at = (sub: number, d: string) => { const sp = (w: string) => catSpans(w, L, (id) => id === sub), n = nowOf(W, sp, d)!; return [n, wordOf(sp(n), d)]; };
  eq(at(9, "2026-04-09"), ["2주", "이번 주"]);
  eq(at(1, "2026-04-09"), ["1주", "마지막 수업 주"]);
  eq(at(1, "2026-04-11"), ["1주", "마지막 수업 주"], "과학 수업 날 · 수학 휴강 날에도");
  eq(at(1, "2026-04-14"), ["3주", "이번 주"]);
  eq(at(1, "2026-03-01"), ["1주", "첫 수업 주"]);
  eq(at(5, "2026-04-09"), ["1주", ""], "그 분야 수업이 하나도 없으면 표시 없음");
});
