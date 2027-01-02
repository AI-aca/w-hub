// 시험 목록의 [점수 엑셀 받기]는 늘 지금 값을 내보낸다. 전에는 앞서 연 시험의 것이면 받아 둔 자료를 그대로 썼다 —
//   시험이 없는 학년도를 고르고 다른 메뉴에 다녀오면 5초 확인이 멈춘 채라, 그사이 다른 분이 고친 점수 · 이름 · 학교가 빠진 엑셀이 나갔다. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { mockSchoolYear } from "../../web/src/shared/core/year_pick";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";

test.describe.configure({ mode: "default", timeout: 120_000 });
const WS = "weiz", S: J = {}, LOAD = { timeout: 30_000 }, OWNER = "owner@test.kr", Y = mockSchoolYear(), NONE = Y > 2027 ? 2027 : 2028;
let call: (a: string, b?: J) => Promise<J>;
test.beforeEach(async ({ request, page }) => {
  resetDb(); execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", "update core.workspace_areas set ready = true"], { stdio: "inherit" });
  const tk = await token(request, OWNER, "가상원장"); call = (a, b = {}) => apiCall(request, a, b, tk, WS);
  const ce = ((await call("me")).centers as J[]).find((x) => x.workspace_id === WS)!;
  S.s = (await call("studentSave", { name: "가상엑셀하나", center_id: ce.id, school_name: "가상갑중" })).id;
  S.e = (await call("mockCreate", { school_year: Y, round: 1, title: "가상 엑셀 시험" })).id;
  await call("mockItemAdd", { id: S.e, subject: "math", items: [{ no: "1", area: "대수", max: 10 }] }); await call("mockTakerAdd", { id: S.e, student_ids: [S.s] });
  const g = await call("mockGet", { id: S.e }); S.cell = { id: S.e, attempt_id: g.takers[0].id, item_id: g.items.math[0].id }; await call("mockCell", { ...S.cell, value: "7", from: null });
  await page.setViewportSize({ width: 1707, height: 897 });
});
const top = async (p: Page, name: string) => { const a = p.getByRole("navigation", { name: "메뉴" }).getByRole("link", { name, exact: true }); await a.click(); await expect(a).toHaveAttribute("aria-current", "page"); };
/** 받은 엑셀에서 그 학생의 줄(점수 7 또는 4 가 든 줄)을 글자로 */
async function rowsOf(p: Page): Promise<string[]> {
  const [dl] = await Promise.all([p.waitForEvent("download"), p.getByRole("button", { name: "점수 엑셀 받기" }).click()]);
  return (await readXlsx(new Uint8Array(readFileSync(await dl.path())))).flatMap((s) => s.rows.map((r) => r.map(String))).filter((r) => r.some((c) => c.startsWith("가상엑셀") || c.startsWith("가상바뀐"))).map((r) => r.join("|"));
}

test("시험을 연 뒤 시험 없는 학년도를 고르고 다른 메뉴에 다녀와도, 엑셀은 그사이 바뀐 점수 · 이름 · 학교로", async ({ page: p }) => {
  await openAs(p, OWNER, `/#/${WS}/mock/${S.e}/input`, 45_000); await expect(p.getByRole("table", { name: "모의고사 성적" })).toContainText("가상엑셀하나", LOAD);
  await p.getByLabel("학년도", { exact: true }).selectOption(String(NONE)); await expect(p.locator("main")).toContainText(`${NONE}학년도 시험이 없습니다`); await top(p, "학생");
  await p.waitForTimeout(6000); // 모의고사를 떠나면 5초 확인이 다음 차례에 멈춘다
  await call("mockCell", { ...S.cell, value: "4", from: 7 }); const s = (await call("studentGet", { id: S.s })).student; await call("studentSave", { ...s, name: "가상바뀐하나", school_name: "가상을중" });
  await top(p, "모의고사"); await p.getByRole("navigation", { name: "모의고사 화면" }).getByRole("link", { name: "시험 목록", exact: true }).click();
  const rows = await rowsOf(p); expect(rows.length).toBeGreaterThan(0);
  for (const r of rows) { expect(r).toContain("가상바뀐하나"); expect(r).not.toContain("가상갑중"); }
  expect(rows.some((r) => r.split("|").includes("4")), rows.join(" / ")).toBe(true); expect(rows.some((r) => r.split("|").includes("7"))).toBe(false);
});

test("다른 메뉴에서 돌아오자마자 누르거나 5초 확인이 답을 못 받는 동안에도 지금 값", async ({ page: p }) => {
  await openAs(p, OWNER, `/#/${WS}/mock/${S.e}/manage`, 45_000); await expect(p.getByRole("button", { name: "점수 엑셀 받기" })).toBeVisible(LOAD); await p.waitForTimeout(1500);
  await p.route("**/api", (r) => (["mockRev", "mockChanged"].includes((r.request().postDataJSON() as J | null)?.action) ? r.fulfill({ status: 500, json: { ok: false, error: "가상 실패" } }) : r.fallback()));
  await call("mockCell", { ...S.cell, value: "4", from: 7 }); const rows = await rowsOf(p); expect(rows.some((r) => r.split("|").includes("4")), rows.join(" / ")).toBe(true); expect(rows.some((r) => r.split("|").includes("7"))).toBe(false);
});
