// 온라인 진단 화면의 응시 날짜 공용 규칙(web/src/areas/diag/dates.ts — 채점 관리·응시 기록·성적표가 함께 씀) 시험. DB 가 필요 없다.
//   (같은 파일: 응시 화면 묶음 머리의 문항 번호 범위 web/src/areas/diag/exam/range.ts — 화면 없는 작은 규칙)
//   (같은 파일: [PDF로 저장]이 이어지는 종이를 쪽으로 나누는 셈 web/src/shared/core/page_cut.ts)
//   한국 날짜 기준: 응시일 그대로 → 없으면 제출 → 시작 시각을 한국 날짜로. 최근 1개월 = 한국 날짜로 오늘에서 달을 하나 뺀 날 이후.
import { deepStrictEqual as eq, strictEqual } from "node:assert";
import { diagDay, diagRecent, diagYear, diagYears, monthAgo, recentOn } from "../../web/src/areas/diag/dates.ts";
import { bundleRange } from "../../web/src/areas/diag/exam/range.ts";
import { cutPages } from "../../web/src/shared/core/page_cut.ts";
import { paperMedia } from "../../web/src/shared/core/paper_media.ts";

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

Deno.test("목록을 처음 열 때 '최근 1개월만': 최근 것이 있으면 켬 · 앞 것만 있으면 끔 · 하나도 없으면 켬", () => {
  const now = new Date("2026-12-18T03:00:00Z"), old = { test_date: "2026-11-17" }, near = { test_date: "2026-12-01" };
  eq([recentOn([old, near], now), recentOn([old], now), recentOn([{}], now), recentOn([], now)], [true, false, false, true]);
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
Deno.test("PDF 쪽 나누기: 한 쪽보다 긴 글(자소서 · 표 한 칸의 긴 답)도 글 줄 가운데서 자르지 않음", () => {
  // 글 줄 22px(글자 20). 글 앞에 제목 · 표 머리, 뒤에 다른 표 줄. 글 높이 300~22,000px
  for (let h = 300; h <= 22_000; h += h < 1700 ? 1 : 97) for (const table of [true, false]) {
    const top = table ? 113 : 180, lines: [number, number][] = [];
    for (let y = top; y + 22 <= top + h; y += 22) lines.push([y, y + 22]);
    const end = top + h + 6, page = 1025, block: [number, number] = table ? [100, end] : [170, end];
    const got = cutPages({ height: end + 40, page, tops: [70, 100, ...block], lines,
      keep: end - block[0] <= page ? [block] : [], heads: table ? [{ top: 70, bottom: 100, end }] : [] });
    let at = 0;
    for (const c of got) {
      strictEqual(c.from, at, "빠지거나 겹침"); at = c.to;
      if (c.to - c.from + (c.head >= 0 ? 30 : 0) > page) throw new Error(`쪽을 넘침 ${h}`);
      if (lines.some(([a, b]) => c.to > a + 1 && c.to < b - 1)) throw new Error(`글 줄 가운데서 나눔: 글 높이 ${h} · 자리 ${c.to}`);
    }
    strictEqual(at, end + 40);
  }
});
Deno.test("PDF 쪽 나누기: 표 머리만 쪽 끝에 남지 않음(머리 바로 아래에서 나누지 않고 머리 앞에서)", () => {
  eq(cutPages({ height: 200, page: 100, tops: [50, 60, 80, 120, 160], keep: [[60, 80], [80, 120], [120, 160]], heads: [{ top: 60, bottom: 80, end: 160 }] }),
    [{ from: 0, to: 60, head: -1 }, { from: 60, to: 160, head: -1 }, { from: 160, to: 200, head: -1 }]);
  // 무작위(차례가 늘 같은 셈): 표 1~3개, 줄 높이 20~120
  let seed = 7; const rnd = (a: number, b: number) => { seed = (seed * 48271) % 2147483647; return a + (seed / 2147483647) * (b - a); };
  for (let t = 0; t < 1500; t++) {
    let y = 0; const tops: number[] = [], keep: [number, number][] = [], heads: { top: number; bottom: number; end: number }[] = [];
    for (let k = 0; k < 1 + (t % 3); k++) {
      y += rnd(10, 200); const top = y, bottom = y + rnd(20, 60); tops.push(Math.floor(top), Math.ceil(bottom)); keep.push([top, bottom]); y = bottom;
      for (let r = Math.floor(rnd(1, 60)); r > 0; r--) { const a = y; y += rnd(20, 120); tops.push(Math.floor(a), Math.ceil(y)); keep.push([a, y]); }
      heads.push({ top, bottom, end: y });
    }
    const height = Math.ceil(y + rnd(0, 80));
    for (const c of cutPages({ height, page: 1025, tops, keep, heads })) {
      if (c.to < height && heads.some((x) => Math.abs(c.to - x.bottom) < 1.01)) throw new Error(`머리만 남음 ${t}`);
      if (c.to < height && keep.some(([a, b]) => c.to > a + 1 && c.to < b - 1)) throw new Error(`줄 가운데서 나눔 ${t}`);
    }
  }
});
Deno.test("종이의 @media: 창이 아니라 인쇄 · 종이 폭으로(휴대폰에서 저장해도 같은 모양)", () => {
  const m = (q: string, w = 794) => paperMedia(q, w, (x) => x === "(prefers-reduced-motion: reduce)");
  strictEqual(m("(max-width: 767px)"), false, "휴대폰 규칙은 794px 종이에 넣지 않음");
  strictEqual(m("(max-width:1099px)"), true);
  strictEqual(m("(min-width: 768px) and (max-width: 1399px)"), true);
  strictEqual(m("(min-width: 1100px)"), false); strictEqual(m("(min-width: 1100px)", 1123), true, "가로 종이");
  strictEqual(m("print"), true); strictEqual(m("screen"), false); strictEqual(m("screen and (max-width: 1099px)"), false); strictEqual(m("not screen"), true);
  strictEqual(m("(prefers-reduced-motion: reduce)"), true); strictEqual(m("(hover: none)"), false); strictEqual(m("screen, print"), true);
});
