// 거른 목록 위에서 눌러도 목록보다 넓게 미치는 세 동작이 그 사실을 알리는가(브라우저를 띄우지 않음): 묶음 되살리기 · 다시 채점 · 월별 보고 엑셀. 화면에서 보이는 것은 diag_records · diag_regrade · daily_range 가 본다
import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { sheetSaid } from "../../web/src/areas/daily/period";
import { batchAsk, REGRADE_ALL } from "../../web/src/areas/diag/reach";

const src = (f: string) => readFileSync(`${import.meta.dirname}/../../web/src/areas/${f}`, "utf8");
test("묶음 되살리기: 연도·학년으로 거른 채면 묶음에 남은 기록이 모두 되살아난다고 묻고, 거르지 않았으면 앞 글 그대로", () => {
  const b = { label: "가상 묶음", left: 5, kind: "attempts" }, all = "연도·학년으로 거른 것과 상관없이 묶음에 남은 기록이 모두 되살아납니다.";
  expect(batchAsk(b, true)).toBe(`‘가상 묶음’에 남은 5건을 모두 되살릴까요? ${all} 성적표 모집단·통계·학급 평균에 다시 들어갑니다.`);
  expect(batchAsk(b, false)).toBe("‘가상 묶음’에 남은 5건을 모두 되살릴까요? 성적표 모집단·통계·학급 평균에 다시 들어갑니다.");
  expect(batchAsk({ ...b, kind: "records" }, true)).toMatch(new RegExp(`${all}.*비울 때 숨긴 입장 코드도`));
  expect(src("diag/attempts.ts"), "화면은 연도나 학년 가운데 하나만 골라도 거른 것으로 봄").toContain("batchAsk(b, !!C.year || !!C.grade)");
});
test("다시 채점: 창 첫머리에 이 시험지의 모든 응시를 다시 매긴다고 적음(바뀌는 응시가 없을 때도)", () => {
  expect(REGRADE_ALL).toBe("목록에서 거른 것과 상관없이 이 시험지의 모든 응시를 다시 매깁니다.");
  const s = src("diag/regrade.ts"); expect(s.indexOf("${REGRADE_ALL}"), "줄 수로 갈리는 자리보다 앞").toBeGreaterThan(0); expect(s.indexOf("${REGRADE_ALL}")).toBeLessThan(s.indexOf("${n ? html"));
});
test("월별 보고 엑셀: 구분을 거른 채 내보내면 모든 줄이 들어간다고 알리고, 전체면 알리지 않음", () => {
  for (const g of ["in", "out", "diag", "pre"]) expect(sheetSaid(g), g).toBe("엑셀의 ‘모든 줄’ 시트에는 고른 구분과 상관없이 이 달 모든 줄이 들어갑니다.");
  expect(sheetSaid("all")).toBe("");
  expect(src("daily/range_out.ts"), "월별 파일을 내보낸 뒤에 알림").toMatch(/exportMonth\(r as MonthResp\);\s*const said = sheetSaid\(R\.group\);\s*if \(said\) toast\(said\);/);
});
