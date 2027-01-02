// 온라인 진단 응시 화면: 선생님이 못 쓰게 한 입장 코드로 학생이 들어올 때. 전에는 한 번도 틀리지 않은 학생에게 "5번 틀려 입장이 막혔습니다"라고 했다. 자료는 모두 지어낸 가상 자료.
//   어느 까닭인지는 가려 주지 않는다(대입하는 사람에게 힌트가 되지 않게 — exam/entry.ts) → 5번 틀린 때와 같은 한 글이고, 두 까닭 모두 맞는 말이어야 한다.
import { expect, type Page, test } from "@playwright/test";
import { apiCall, type J, shooter } from "./daily_kit";
import { diagAccounts, diagIssue, diagPaper, WS } from "./diag_kit";
import { prepare, resetDb } from "./fixtures";

test.use({ viewport: { width: 1707, height: 897 } });
const S: J = {}, shot = shooter("diag_stopped_code"), SAY = "들어갈 수 없는 코드입니다. 코드나 이름을 5번 틀렸거나, 선생님이 이 코드를 못 쓰게 했습니다. 선생님께 새 코드를 받아 주세요.";
test.beforeAll(async ({ playwright }) => {
  resetDb(); const rq = await playwright.request.newContext(); S.T = await diagAccounts(rq, "sc"); S.p = await diagPaper(rq, S.T.owner, "가상 막는시험", 40);
  S.a = await diagIssue(rq, S.T.de, S.p.pid, "가상그만"); S.b = await diagIssue(rq, S.T.de, S.p.pid, "가상틀림"); await apiCall(rq, "diagSessionRevoke", { id: S.a.id }, S.T.de, WS);
});
const enter = async (p: Page, code: string, name: string) => { await p.getByLabel("입장 코드", { exact: true }).fill(code); await p.getByLabel("이름", { exact: true }).fill(name); await p.getByRole("button", { name: "입장", exact: true }).click(); };
const open = async (p: Page) => { await prepare(p); await p.goto("/?diag=1"); await expect(p.getByRole("region", { name: "입장 코드 입력" })).toBeVisible(); };

test("선생님이 못 쓰게 한 코드: 코드와 이름이 맞아도 못 들어가고, 틀리지 않은 학생에게 '5번 틀려'라고만 하지 않음 · [다른 코드 넣기]로 다시 넣음", async ({ page }) => {
  await open(page); await enter(page, S.a.code, "가상그만"); const say = page.getByRole("alert"); await expect(say).toBeVisible(); await shot(page, "1_못쓰게_한_코드"); await page.setViewportSize({ width: 1280, height: 800 }); await shot(page, "1_못쓰게_한_코드_1280");
  await expect(say).toHaveText(SAY); await expect(page.getByLabel("입장 코드", { exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "다른 코드 넣기" }).click(); await expect(page.getByLabel("입장 코드", { exact: true })).toBeEnabled(); await expect(say).toHaveCount(0);
});
test("이름을 5번 틀린 코드: 못 쓰게 한 코드와 같은 글(까닭을 가려 주지 않음)", async ({ page }) => {
  await open(page); for (let i = 1; i < 5; i++) { await enter(page, S.b.code, `가상아님${i}`); await expect(page.getByRole("button", { name: "입장", exact: true })).toBeEnabled(); await expect(page.getByRole("alert")).toContainText("입장 코드나 이름이 맞지 않습니다."); }
  await enter(page, S.b.code, "가상아님5"); await expect(page.getByRole("alert")).toHaveText(SAY);
});
