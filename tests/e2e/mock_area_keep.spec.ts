// 모의고사 › 모의고사 설정의 문항 영역 고르기 칸: 칸을 펼쳐 둔 사이 다른 분이 그 문항의 영역을 바꾸면, 고른 영역으로 덮지 않고 묻는다(성적 입력의 학년 칸과 같음 — mock_grade_keep).
//   (다시 그릴 때마다 '고치기 전 값'을 새로 잡아, 본 적 없는 영역을 묻지 않고 덮었다.) 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";

const LOAD = { timeout: 30_000 }, S: J = {}, ME = "ak-me@test.kr";
test.use({ viewport: { width: 1707, height: 897 } });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const first = async (rq: APIRequestContext): Promise<J> => (await call(rq, "mockGet", { id: S.e })).items.math[0];
const areaOf = async (rq: APIRequestContext) => (await first(rq)).area as string;
const cell = (p: Page) => p.getByLabel("수학 1번 영역", { exact: true }), dlg = (p: Page) => p.locator("dialog[open]");
/** 다른 분이 고친 영역이 5초 확인으로 화면에 들어올 때까지 */
async function theirs(p: Page, rq: APIRequestContext, v: string): Promise<void> {
  const it = await first(rq); await call(rq, "mockItemCell", { id: S.e, item_id: it.id, field: "area", value: v, from: it.area }); await expect(cell(p)).toHaveValue(v, LOAD);
}

test.beforeEach(async ({ page: p, request: rq }) => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where area = 'scores_mock';`);
  S.owner = await token(rq, "owner@test.kr", "가상원장"); await token(rq, ME, "가상선생");
  await call(rq, "userSave", { email: ME, name: "가상선생", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_mock", role: "admin", center_ids: null }] });
  S.e = (await call(rq, "mockCreate", { school_year: 2046, round: 1, title: "가상 영역 고치기" })).id;
  await call(rq, "mockItemAdd", { id: S.e, subject: "math", items: [{ no: "1", area: "대수", max: 10 }, { no: "2", area: "대수", max: 10 }] });
  await openAs(p, ME, `/#/weiz/mock/${S.e}/settings`, 60_000); await expect(cell(p)).toHaveValue("대수", LOAD);
});

test("영역 칸을 펼쳐 둔 사이 다른 분이 그 문항의 영역을 바꾸면, 고른 영역으로 덮지 않고 묻는다", async ({ page: p, request: rq }) => {
  const c = cell(p); await c.focus(); await c.dispatchEvent("mousedown"); await theirs(p, rq, "기하"); await c.selectOption("조합");
  await expect(dlg(p)).toContainText("수학 1번 영역", LOAD); await expect(dlg(p)).toContainText("다른 분이 넣은 값: 기하"); expect(await areaOf(rq)).toBe("기하");
  await dlg(p).getByRole("button", { name: "그대로 두기" }).click(); await expect(c).toHaveValue("기하"); expect(await areaOf(rq)).toBe("기하");
});

test("다른 분이 바꾼 영역을 본 뒤에 펼쳐 고르거나, 내가 막 고른 영역을 이어서 고치면 묻지 않고 저장", async ({ page: p, request: rq }) => {
  const c = cell(p); await c.focus(); await c.dispatchEvent("mousedown"); await theirs(p, rq, "기하"); await c.dispatchEvent("mousedown"); await c.selectOption("조합");
  await expect.poll(() => areaOf(rq), LOAD).toBe("조합"); await c.dispatchEvent("mousedown"); await c.selectOption("대수"); await expect.poll(() => areaOf(rq), LOAD).toBe("대수");
  await expect(dlg(p)).toHaveCount(0); await expect(c).toHaveValue("대수");
});
