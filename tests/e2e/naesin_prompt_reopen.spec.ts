// 내신 설정 › AI 지시문: 저장이 막히거나 답을 잃은 뒤 안내대로 창을 다시 열면 최신 글이 보이고 저장된다(틀243).
//   전에는 창이 처음 받은 목록의 옛 글 · 옛 판 번호를 다시 주어, 화면을 새로 고치기 전에는 계속 막혔다. 자료는 모두 가상.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { failAction, lostReply, sent } from "./save_walk_kit";
import { execFileSync } from "node:child_process";
import { API } from "./urls";

test.describe.configure({ mode: "serial", timeout: 120_000 });
test.beforeAll(resetDb);
const S: J = {};
const OWNER = "owner@test.kr", NAME = "4. 총평";
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
/** 서버에 있는 총평 지시문 */
const now = async (rq: APIRequestContext) => { const p = ((await call(rq, "anaAiPrompts")).prompts as J[]).find((x) => x.key === "summary")!; return [p.version, p.content]; };
const row = (page: Page) => page.getByRole("table", { name: "AI 지시문 목록" }).locator("tbody tr").filter({ hasText: NAME });
const d = (page: Page) => page.getByRole("dialog", { name: `AI 지시문 · ${NAME}` });
const text = (page: Page) => d(page).getByLabel("지시문 글");
const save = (page: Page) => d(page).getByTestId("ai-prompt-save");
const openIt = async (page: Page) => { await row(page).getByRole("button", { name: "고치기" }).click(); await expect(d(page)).toBeVisible(); };
/** 고친 채 창을 닫음(버릴지 물으면 버린다) */
async function shut(page: Page): Promise<void> {
  await d(page).getByRole("button", { name: "닫기" }).first().click();
  const ask = page.locator("dialog[open]").last().getByRole("button", { name: /버리|닫기/ }).last();
  if (await page.locator("dialog[open]").count() > 1) await ask.click();
  await expect(d(page)).toHaveCount(0);
}

test("준비: 내신 · 기출 켜기, 총평 지시문 1판", async ({ request }) => {
  sql("update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('analysis', 'scores_naesin')");
  S.owner = await token(request, OWNER, "원장");
  await call(request, "anaAiPromptSave", { key: "summary", content: "가상 총평 1판", base: 0 });
});

test("다른 분이 먼저 고쳐 막힘 → 다시 열면 그분의 글과 판 번호가 보이고, 고쳐 저장됨", async ({ page, request }) => {
  await openAs(page, OWNER, "/#/weiz/naesin/qsettings");
  await openIt(page);
  await expect(text(page)).toHaveValue("가상 총평 1판");
  await call(request, "anaAiPromptSave", { key: "summary", content: "가상 다른 분의 2판", base: 1 });
  await text(page).fill("가상 내가 고친 글");
  await sent(page, "anaAiPromptSave", () => save(page).click());
  await expect(d(page).getByRole("alert")).toContainText("다시 열어 최신 글을 확인한 뒤 저장해 주세요");
  expect(await now(request), "덮지 않음").toEqual([2, "가상 다른 분의 2판"]);
  await shut(page);
  await openIt(page);
  await expect(text(page)).toHaveValue("가상 다른 분의 2판");
  await expect(d(page)).toContainText("지금 버전 2판");
  await expect(row(page), "뒤의 표도 새로").toContainText("2판");
  await text(page).fill("가상 내가 고친 3판");
  await save(page).click();
  await expect(d(page)).toHaveCount(0);
  expect(await now(request)).toEqual([3, "가상 내가 고친 3판"]);
});

test("내 저장이 들어갔는데 답을 잃음 → 다시 열면 내 글이 보이고, 이어서 고쳐 저장됨", async ({ page, request }) => {
  await openAs(page, OWNER, "/#/weiz/naesin/qsettings");
  await openIt(page);
  const lost = await lostReply(page, "anaAiPromptSave");
  await text(page).fill("가상 답 잃은 4판");
  await save(page).click();
  await expect.poll(() => lost.n).toBe(1);
  await expect(d(page).getByRole("alert")).toBeVisible();
  expect(await now(request)).toEqual([4, "가상 답 잃은 4판"]);
  await shut(page);
  await openIt(page);
  await expect(text(page)).toHaveValue("가상 답 잃은 4판");
  await text(page).fill("가상 이어서 고친 5판");
  await save(page).click();
  await expect(d(page)).toHaveCount(0);
  expect(await now(request)).toEqual([5, "가상 이어서 고친 5판"]);
});

test("창을 열 때 글을 받지 못하면 옛 글을 보이지 않고 까닭을 말함 · 다시 열면 보임", async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/naesin/qsettings");
  await expect(row(page)).toContainText("5판");
  const f = await failAction(page, "anaAiPrompts");
  await openIt(page);
  await expect(d(page).getByRole("alert")).toBeVisible({ timeout: 15_000 });
  await expect(text(page)).toBeDisabled();
  await expect(save(page)).toBeDisabled();
  f.off();
  await shut(page);
  await openIt(page);
  await expect(text(page)).toHaveValue("가상 이어서 고친 5판");
});

test("막힌 답이 오기 전에 창을 닫으면, 알림에 까닭과 할 일이 한 번만 나온다", async ({ page, request }) => {
  await openAs(page, OWNER, "/#/weiz/naesin/qsettings"); await openIt(page); await expect(text(page)).toHaveValue("가상 이어서 고친 5판");
  await call(request, "anaAiPromptSave", { key: "summary", content: "가상 다른 분의 6판", base: 5 });
  let free = () => {}, n = 0; const gate = new Promise<void>((ok) => { free = ok; });
  await page.route(API, async (r) => { if ((r.request().postDataJSON() as J | null)?.action !== "anaAiPromptSave") return r.fallback(); const res = await r.fetch(); n++; await gate; return r.fulfill({ response: res }); });
  await text(page).fill("가상 막힐 글"); await save(page).click(); await expect.poll(() => n).toBe(1); await shut(page); free();
  const t = page.locator("#toasts"); await expect(t).toContainText(`[${NAME}] 지시문을 저장하지 못했습니다. 그사이 다른 분이`); expect(((await t.textContent()) ?? "").split("다시 열어").length - 1, "할 일은 한 번만").toBe(1);
});
