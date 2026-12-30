// 시간표 · 진도를 열면 지금 자리부터: 지난 회차 숨김 · 주차의 수업 날(web/src/areas/class/open_at.ts). DB 가 필요 없다.
import { deepStrictEqual as eq } from "node:assert";
import { pastHidden, weekSpans } from "../../web/src/areas/class/open_at.ts";

Deno.test("지난 회차 숨김: 남은 회차가 있을 때만 · 오늘은 남은 회차 · 사람이 정한 것이 먼저", () => {
  const T = "2026-04-10", past = "2026-04-09", next = "2026-04-11";
  eq([[past, next], [past, T], [past], [next], []].map((L) => pastHidden(null, L, T)), [true, true, false, false, false]);
  eq([pastHidden(false, [past, next], T), pastHidden(true, [past], T)], [false, true]);
});

Deno.test("주차의 수업 날: 그 분야 수업만 · 휴강은 빼고 · 이름 앞뒤 빈칸은 무시 · 수업이 없으면 빈 글", () => {
  const s = (on_date: string, week_label: string, subject_id: number | null, kind = "class") => ({ on_date, week_label, kind, cells: [{ subject_id }] });
  const L = [s("2026-04-11", "2주", 1), s("2026-04-04", "1주 ", 1), s("2026-04-05", "1주", 1), s("2026-04-08", "1주", 9), s("2026-04-01", "1주", 1, "holiday"), s("2026-04-18", "3주", null)];
  eq(weekSpans([{ label: "1주" }, { label: "2주" }, { label: "3주" }], L, (id) => id === 1),
    [{ label: "1주", from: "2026-04-04", to: "2026-04-05" }, { label: "2주", from: "2026-04-11", to: "2026-04-11" }, { label: "3주", from: "", to: "" }]);
});
