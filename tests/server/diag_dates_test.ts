// 온라인 진단 화면의 응시 날짜 공용 규칙(web/src/areas/diag/dates.ts — 채점 관리·응시 기록·성적표가 함께 씀) 시험. DB 가 필요 없다.
//   (같은 파일: 응시 화면 묶음 머리의 문항 번호 범위 web/src/areas/diag/exam/range.ts — 화면 없는 작은 규칙)
//   (같은 파일: [PDF로 저장]이 이어지는 종이를 쪽으로 나누는 셈 web/src/shared/core/page_cut.ts)
//   한국 날짜 기준: 응시일 그대로 → 없으면 제출 → 시작 시각을 한국 날짜로. 최근 1개월 = 한국 날짜로 오늘에서 달을 하나 뺀 날 이후.
import { deepStrictEqual as eq, strictEqual } from "node:assert";
import { diagDay, diagRecent, diagYear, diagYears, monthAgo } from "../../web/src/areas/diag/dates.ts";
import { bundleRange } from "../../web/src/areas/diag/exam/range.ts";
import { cutPages } from "../../web/src/shared/core/page_cut.ts";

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

Deno.test("한 달 빼기는 한국 날짜로(이 PC 시간대와 상관없음, 검수 Rv282 3) · 넘치는 날은 원본 setMonth 처럼 다음 달로", () => {
  // 한국 4월 1일 01:00 = UTC·하와이로는 아직 3월 31일. 이 PC 달력으로 빼면 '2월 31일' → 3월 3일이 되어 기준이 3월 4일로 밀렸다.
  const kApr1 = new Date("2026-03-31T16:00:00Z");
  strictEqual(monthAgo(kApr1), "2026-03-01");
  strictEqual(diagRecent({ test_date: "2026-03-01" }, kApr1), true);
  strictEqual(diagRecent({ test_date: "2026-02-28" }, kApr1), false);
  strictEqual(monthAgo(new Date("2026-03-31T03:00:00Z")), "2026-03-03", "한국 3월 31일 → '2월 31일' → 3월 3일(원본과 같음)");
  strictEqual(monthAgo(new Date("2028-03-31T03:00:00Z")), "2028-03-02", "윤년");
  strictEqual(monthAgo(new Date("2027-01-15T03:00:00Z")), "2026-12-15", "1월 → 앞 해 12월");
  strictEqual(monthAgo(new Date("2026-12-31T15:30:00Z")), "2026-12-01", "한국 1월 1일 00:30 → 12월 1일");
});

Deno.test("묶음 번호 범위: 이어지면 [1~3] · 하나면 [4] · 흩어지면 [1,2,5](검수 Rv285 5) · 없으면 빈 글", () => {
  const q = (no: number, b: string | null) => ({ no: String(no), bundle_id: b });
  const qs = [q(1, "a"), q(2, "a"), q(3, "a"), q(4, "b"), q(5, "c"), q(6, "c"), q(7, null), q(9, "c"), q(8, "d"), q(10, "d")];
  strictEqual(bundleRange(qs, "a"), "[1~3]");
  strictEqual(bundleRange(qs, "b"), "[4]");
  strictEqual(bundleRange(qs, "c"), "[5,6,9]");
  strictEqual(bundleRange(qs, "d"), "[8,10]");
  strictEqual(bundleRange([q(3, "e"), q(1, "e"), q(2, "e")], "e"), "[1~3]", "차례가 섞여 와도");
  strictEqual(bundleRange(qs, "x"), "");
});

Deno.test("PDF 쪽 나누기: 한 쪽이면 그대로 · 표 줄 가운데서 나누지 않음 · 이어지는 쪽에 표 머리 · 빠지거나 겹치는 곳 없음", () => {
  eq(cutPages({ height: 90, page: 100, tops: [50], keep: [] }), [{ from: 0, to: 90, head: -1 }]);
  // 머리 20 + 줄 30씩 9줄(20~290), 그 아래 글 290~310
  const rows = Array.from({ length: 9 }, (_, i): [number, number] => [20 + i * 30, 50 + i * 30]);
  const got = cutPages({ height: 310, page: 100, tops: [0, 20, ...rows.map((r) => r[1]), 310], keep: [[0, 20], ...rows, [290, 310]], heads: [{ top: 0, bottom: 20, end: 290 }] });
  eq(got, [{ from: 0, to: 80, head: -1 }, { from: 80, to: 140, head: 0 }, { from: 140, to: 200, head: 0 }, { from: 200, to: 260, head: 0 }, { from: 260, to: 310, head: 0 }]);
  for (const c of got) strictEqual(rows.some(([a, b]) => c.to > a && c.to < b), false, "줄 가운데서 나눔");
});
Deno.test("PDF 쪽 나누기: 통째로 둘 카드는 다음 쪽으로 · 한 쪽보다 긴 덩어리는 들어가는 데까지 · 끝없이 돌지 않음", () => {
  eq(cutPages({ height: 160, page: 100, tops: [60, 80, 140], keep: [[60, 140]] }), [{ from: 0, to: 60, head: -1 }, { from: 60, to: 160, head: -1 }]);
  eq(cutPages({ height: 250, page: 100, tops: [], keep: [] }), [{ from: 0, to: 100, head: -1 }, { from: 100, to: 200, head: -1 }, { from: 200, to: 250, head: -1 }]);
  eq(cutPages({ height: 0, page: 100, tops: [], keep: [] }), []);
});
