// 어느 주인지 셈(lib/week_days.ts): 같은 주차 이름이 멀리 떨어진 두 수업에 적혀 있어도 그 사이의 다른 주를 덮지 않음(총괄 지시 2026-12-29). 자료 없이 셈만.
import { deepStrictEqual as eq } from "node:assert";
import { spansOf, weekFrom, weekNext, weekOn } from "../../supabase/functions/api/lib/week_days.ts";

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
Deno.test("반을 옮긴 날 뒤 첫 수업이 든 주", () => {
  eq([weekFrom(one, "2026-11-09")?.label, weekFrom(far, "2026-11-10")?.label, weekFrom(far, "2026-11-22")?.label, weekFrom(far, "2027-02-01")?.label], ["2주차", "2주차", "1주차", undefined]);
});
