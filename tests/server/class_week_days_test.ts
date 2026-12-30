// 어느 주인지 셈(lib/week_days.ts): 같은 주차 이름이 멀리 떨어진 두 수업에 적혀 있어도 그 사이의 다른 주를 덮지 않음(총괄 지시 2026-12-29). 자료 없이 셈만.
import { deepStrictEqual as eq } from "node:assert";
import { inWeek, spansOf, weekFrom, weekNext, weekNow, weekOn } from "../../supabase/functions/api/lib/week_days.ts";

const w = (label: string, ...days: string[]) => ({ label, days });
const one = [w("1주차", "2026-11-07", "2026-11-08"), w("2주차", "2026-11-14"), w("3주차", "2026-11-21"), w("4주차")];
const far = [w("1주차", "2026-11-07", "2027-01-09"), w("2주차", "2026-11-14"), w("3주차", "2026-11-21")];

Deno.test("한 주 안의 수업은 처음 날 ~ 끝 날 하나 · 7일을 넘으면 토막을 나눔", () => {
  eq(spansOf([]), []);
  eq(spansOf(["2026-11-03", "2026-11-07"]), [["2026-11-03", "2026-11-07"]]);
  eq(spansOf(["2026-11-07", "2026-11-14"]), [["2026-11-07", "2026-11-14"]], "꼭 7일은 이음");
  eq(spansOf(["2026-11-07", "2026-11-15"]), [["2026-11-07", "2026-11-07"], ["2026-11-15", "2026-11-15"]]);
});
Deno.test("오늘이 든 주 · 다음 주", () => {
  eq([weekOn(one, "2026-11-08")?.label, weekOn(one, "2026-11-10")?.label, weekNext(one, "2026-11-10")?.label, weekNext(one, "2026-11-30")?.label], ["1주차", undefined, "2주차", undefined]);
  eq([weekOn(far, "2026-11-14")?.label, weekOn(far, "2026-11-17")?.label, weekNext(far, "2026-11-17")?.label, weekNext(far, "2026-12-01")?.label], ["2주차", undefined, "3주차", "1주차"]);
});
Deno.test("이번 주 = 달력 주(월 ~ 일): 토요일에만 수업이면 일요일은 방금 끝난 주, 월요일부터 다음 주 · 쉬는 주는 없음(828 검수)", () => {
  const sat = [w("1주차", "2026-11-07"), w("2주차", "2026-11-14"), w("3주차", "2026-11-28")];
  eq(["2026-11-07", "2026-11-08", "2026-11-09", "2026-11-14", "2026-11-15", "2026-11-16", "2026-11-22", "2026-11-23", "2026-11-29"].map((d) => weekNow(sat, d)?.label),
    ["1주차", "1주차", "2주차", "2주차", "2주차", undefined, undefined, "3주차", "3주차"]);
  // 고치기 전 시간표 · 진도의 셈(든 주 → 다음 주)은 일요일에 다음 주를 골랐다
  eq((weekOn(sat, "2026-11-08") ?? weekNext(sat, "2026-11-08"))?.label, "2주차");
  eq([weekNow(far, "2026-11-15")?.label, weekNow(far, "2027-01-10")?.label], ["2주차", "1주차"], "같은 이름이 멀리 떨어져 있어도");
});
Deno.test("그 주의 모의고사 = 수업 날 토막 안의 날만(멀리 떨어진 두 토막 사이는 아님)", () => {
  eq(["2026-11-07", "2026-11-14", "2026-12-20", "2027-01-09"].map((d) => inWeek(far[0], d)), [true, false, false, true]);
});
Deno.test("반을 옮긴 날 뒤 첫 수업이 든 주", () => {
  eq([weekFrom(one, "2026-11-09")?.label, weekFrom(far, "2026-11-10")?.label, weekFrom(far, "2026-11-22")?.label, weekFrom(far, "2027-02-01")?.label], ["2주차", "2주차", "1주차", undefined]);
});
