// 온라인 진단 화면의 응시 날짜 공용 규칙(web/src/areas/diag/dates.ts — 채점 관리·응시 기록·성적표가 함께 씀) 시험. DB 가 필요 없다.
//   한국 날짜 기준: 응시일 그대로 → 없으면 제출 → 시작 시각을 한국 날짜로. 최근 1개월 = 한국 날짜로 오늘에서 달을 하나 뺀 날 이후.
import { deepStrictEqual as eq, strictEqual } from "node:assert";
import { diagDay, diagRecent, diagYear, diagYears } from "../../web/src/areas/diag/dates.ts";

Deno.test("응시 날짜: 응시일 그대로 · 없으면 제출 · 시작 시각을 한국 날짜로(1월 1일 0~9시 제출이 앞 해로 잡히지 않음)", () => {
  strictEqual(diagDay({ test_date: "2026-03-02", submitted_at: "2027-01-01T00:00:00Z" }), "2026-03-02");
  strictEqual(diagDay({ submitted_at: "2026-12-31T15:30:00Z" }), "2027-01-01", "한국 2027-01-01 00:30");
  strictEqual(diagYear({ submitted_at: "2026-12-31T15:30:00Z" }), "2027");
  strictEqual(diagDay({ submitted_at: null, started_at: "2026-05-04T14:59:00Z" }), "2026-05-04");
  strictEqual(diagDay({ started_at: "2026-05-04T15:00:00Z" }), "2026-05-05");
  strictEqual(diagDay({}), "");
  strictEqual(diagDay({ submitted_at: "날짜 아님" }), "");
  eq(diagYears([{ test_date: "2025-01-01" }, { submitted_at: "2026-12-31T15:30:00Z" }, {}, { test_date: "2025-06-01" }]), ["2027", "2025"]);
});

Deno.test("최근 1개월: 한국 날짜로 오늘에서 달을 하나 뺀 날부터 · 날짜 없으면 빼냄", () => {
  const now = new Date("2026-12-18T03:00:00Z"); // 한국 2026-12-18 12:00
  strictEqual(diagRecent({ test_date: "2026-11-18" }, now), true, "딱 한 달 전 날");
  strictEqual(diagRecent({ test_date: "2026-11-17" }, now), false);
  strictEqual(diagRecent({ submitted_at: "2026-11-17T15:10:00Z" }, now), true, "한국 2026-11-18 00:10 제출");
  strictEqual(diagRecent({}, now), false);
});
