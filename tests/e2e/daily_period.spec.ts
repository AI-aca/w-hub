// 일일보고 › 화면 쪽 기간 셈(web/src/areas/daily/period.ts) 단위 시험 — 브라우저를 띄우지 않고 함수만 부른다(PR #144 검수 낮음 3).
// 다루는 경계: 월요일 시작 · 일요일 · 달·해가 걸친 주 · 말일(30·31일) · 윤년 2월 29일 · 12월↔1월 · 오늘을 넘는 ▶ 는 오늘로 · 오늘이 든 주·달에서 ▶ 꺼짐.
import { expect, test } from "@playwright/test";
import { addDays, addMonths, closedWhy, laterMsg, monday, monthLeft, monthStart, monthWhy, nextDay, nextOpen, openBefore, shift, unlockMsg } from "../../web/src/areas/daily/period";

test("addDays: 달·해 넘김 · 윤년 2월 29일", () => {
  expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
  expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
  expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
  expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  expect(addDays("2027-01-01", -1)).toBe("2026-12-31");
  expect(addDays("2026-03-29", 0)).toBe("2026-03-29"); // 서머타임이 있는 시간대에서도 하루 밀리지 않음(UTC 셈)
});

test("monday: 주는 월요일 시작 · 일요일은 앞 주 · 달·해가 걸친 주", () => {
  expect(monday("2026-03-09")).toBe("2026-03-09"); // 월
  expect(monday("2026-03-15")).toBe("2026-03-09"); // 일 → 그 주 월요일(앞)
  expect(monday("2026-03-14")).toBe("2026-03-09"); // 토
  expect(monday("2026-12-03")).toBe("2026-11-30"); // 달이 걸친 주
  expect(monday("2026-12-06")).toBe("2026-11-30");
  expect(monday("2027-01-01")).toBe("2026-12-28"); // 해가 걸친 주
  expect(monday("2028-03-01")).toBe("2028-02-28"); // 윤년: 2/28(월) · 2/29(화) · 3/1(수)
  expect(monday("2028-02-29")).toBe("2028-02-28");
});

test("addMonths: 같은 날, 그 달에 없으면 말일 · 윤년 · 12월↔1월", () => {
  expect(addMonths("2026-03-31", -1)).toBe("2026-02-28");
  expect(addMonths("2028-03-31", -1)).toBe("2028-02-29");
  expect(addMonths("2028-02-29", 12)).toBe("2029-02-28");
  expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
  expect(addMonths("2026-05-31", 1)).toBe("2026-06-30");
  expect(addMonths("2026-01-31", -1)).toBe("2025-12-31");
  expect(addMonths("2026-12-15", 1)).toBe("2027-01-15");
  expect(addMonths("2026-03-15", 0)).toBe("2026-03-15");
  expect(monthStart("2026-03-31")).toBe("2026-03-01");
});

test("shift(◀ ▶ 한 칸): 일 = 하루 · 주 = 7일(달 걸침) · 달 = 한 달(말일)", () => {
  expect([shift("day", "2026-03-01", -1), shift("day", "2026-12-31", 1)]).toEqual(["2026-02-28", "2027-01-01"]);
  expect([shift("week", "2026-11-30", 1), shift("week", "2026-12-03", -1)]).toEqual(["2026-12-07", "2026-11-26"]);
  expect([shift("month", "2026-03-31", -1), shift("month", "2026-12-31", 1)]).toEqual(["2026-02-28", "2027-01-31"]);
  // 03-31 에서 ◀ 두 번: 02-28 → 01-28(한 번 말일로 맞춘 날을 이어 씀 — 화면 시험 daily_range 와 같은 기대)
  expect(shift("month", shift("month", "2026-03-31", -1), -1)).toBe("2026-01-28");
});

test("nextOpen(▶ 켜짐): 다음 칸의 첫날이 오늘보다 뒤면 꺼짐", () => {
  const today = "2026-12-15"; // 화
  expect(nextOpen("day", "2026-12-14", today)).toBe(true);
  expect(nextOpen("day", today, today)).toBe(false);
  expect(nextOpen("week", "2026-12-10", today)).toBe(true); // 다음 주 월요일 12-14 ≤ 오늘
  expect(nextOpen("week", "2026-12-14", today)).toBe(false); // 이번 주: 다음 주 월요일 12-21
  expect(nextOpen("week", "2026-12-13", today)).toBe(true); // 일요일 → 다음 주는 이번 주
  expect(nextOpen("month", "2026-11-30", today)).toBe(true); // 다음 달 12월 1일 ≤ 오늘
  expect(nextOpen("month", "2026-12-01", today)).toBe(false); // 이번 달
  expect(nextOpen("month", "2026-12-31", "2027-01-01")).toBe(true); // 해 넘김
});

test("nextDay(▶ 로 갈 날): 오늘을 넘으면 오늘", () => {
  const today = "2026-12-15";
  expect(nextDay("week", "2026-12-13", today)).toBe(today); // 일 + 7 = 12-20 > 오늘
  expect(nextDay("week", "2026-12-07", today)).toBe("2026-12-14");
  expect(nextDay("month", "2026-11-30", today)).toBe(today); // 12-30 > 오늘
  expect(nextDay("month", "2026-10-31", today)).toBe("2026-11-30"); // 말일 맞춤
  expect(nextDay("day", "2026-12-14", today)).toBe(today);
});

test("마감 까닭 끝 한마디(항목 117 A1): 관리 권한은 '먼저 푸세요', 입력 권한은 관리 권한으로 풀어야 · 푸는 곳은 [월별 보고]·[일일보고 설정]('(관리)' 아님)", () => {
  expect(unlockMsg("", true)).toBe("[월별 보고]나 [일일보고 설정]에서 마감을 먼저 푸세요.");
  expect(unlockMsg("", false)).toBe("마감을 풀어야 고칠 수 있습니다(일일보고 관리 권한 — [월별 보고]·[일일보고 설정]).");
  expect(laterMsg(["2026-03-01"])).toMatch(/2026년 3월 마감을 먼저 푸세요\.$/); // 기본 = 관리(설정·월별 화면)
  expect(laterMsg(["2026-03-01"], false)).toMatch(/2026년 3월 마감을 풀어야 고칠 수 있습니다\(일일보고 관리 권한 — \[월별 보고\]·\[일일보고 설정\]\)\.$/);
  expect(monthWhy("2026-03-10", ["2026-03-01"], false)).toBe("2026년 3월은 마감한 달입니다. 마감을 풀어야 고칠 수 있습니다(일일보고 관리 권한 — [월별 보고]·[일일보고 설정]).");
  expect(closedWhy("2026-02-10", ["2026-03-01"], false)).toBe(laterMsg(["2026-03-01"], false));
  for (const m of [laterMsg(["2026-03-01"]), laterMsg(["2026-03-01"], false), monthWhy("2026-03-10", ["2026-03-01"])]) expect(m).not.toContain("(관리)");
});

test("monthLeft: 오늘이 든 달만 · 말일이면 null · 윤년 2월", () => {
  expect(monthLeft("2026-12", "2026-12-25")).toEqual({ last: "2026-12-31", days: 6 });
  expect(monthLeft("2028-02-01", "2028-02-28")).toEqual({ last: "2028-02-29", days: 1 });
  expect(monthLeft("2026-12", "2026-12-31")).toBeNull();
  expect(monthLeft("2026-11", "2026-12-25")).toBeNull();
});

test("openBefore: 시작 기준값이 든 달부터 그 앞 달까지 가운데 마감하지 않은 달", () => {
  expect(openBefore("2026-04", ["2026-03-01"], "2026-02-27")).toEqual(["2026-02-01"]);
  expect(openBefore("2027-02", [], "2026-12-31")).toEqual(["2026-12-01", "2027-01-01"]);
  expect(openBefore("2026-02", [], "2026-02-27")).toEqual([]);
  expect(openBefore("2026-01", [], "2026-02-27")).toEqual([]);
});
