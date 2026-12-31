// 틀135: 면접 설정 › 공통면접질문의 처음 학년도는 입시 명단이 온 뒤에 정한다 — 명단이 늦으면 '다음 학년도'가 골라져, 저장해 둔 질문이 0개로 보였다.
//   명단이 4초 늦을 때와 처음에 받지 못했을 때(다시 시도로 이어 감). 틀138: 명단 실패가 설정보다 먼저 오면 같은 실패 띠가 화면 맨 위와 화면 안에 둘 떴고, 다시 받아도 위 띠가 남았다. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect as base, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { loginAs, prepare, resetDb } from "./fixtures";
import { prShot } from "./pr_shot";
import { asksBeforeLeave, leavesQuietly, moveAsk } from "./leave_kit";
import { API } from "./urls";
import { calYear } from "./naesin_year";

const expect = base.configure({ timeout: 30_000 });
test.describe.configure({ timeout: 180_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 20_000 });
const WS = "yonsei", YR = calYear + 3, OWNER = "owner@test.kr", Q = "가상 공통 질문입니다?";
const shot = shooter("ciq_year_late");

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(180_000);
  resetDb();
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", `update core.workspace_areas set ready = true where workspace_id = '${WS}' and area = 'admission'`], { stdio: "inherit" });
  const rq = await playwright.request.newContext(), owner = await token(rq, OWNER, "원장"), call = (a: string, b: J = {}) => apiCall(rq, a, b, owner, WS);
  const cid = ((await call("me")).centers as J[]).find((c) => c.workspace_id === WS)!.id;
  const sid = (await call("studentSave", { name: "가상늦은명단", center_id: cid, school_name: "가상중" })).id;
  await call("studentTrackSave", { student_id: sid, school_year: YR });
  await call("admCiqSave", { school_year: YR, school_name: "전체", questions: [Q], exclude_common: false, sig: "|0" });
  await rq.dispose();
});

const saved = async (page: Page) => {
  await expect(page.getByLabel("공통면접질문 학년도", { exact: true })).toHaveValue(String(YR));
  await expect(page.getByRole("main").getByLabel("1번째 질문", { exact: true })).toHaveValue(Q);
};

test("명단이 4초 늦어도 저장된 질문이 있는 학년도로 열림", async ({ page }) => {
  let sent = 0;
  await page.route(API, async (r) => { if ((r.request().postDataJSON() as J | null)?.action === "admList") { sent++; await new Promise((ok) => setTimeout(ok, 4000)); } await r.fallback(); });
  await openAs(page, OWNER, `/#/${WS}/interview/settings`, 60_000);
  await expect.poll(() => sent, "명단을 늦게 받음").toBeGreaterThan(0);
  await expect(page.getByLabel("공통면접질문 학년도", { exact: true })).toBeVisible();
  await shot(page, "1_명단이_늦음");
  await saved(page);
});

test("고친 질문을 두고 옮김 · 로그아웃 · 새로 고침은 먼저 물음 · 버리면 저장된 질문 · 저장한 뒤에는 묻지 않음", async ({ page }) => {
  await openAs(page, OWNER, `/#/${WS}/interview/settings`, 60_000);
  await saved(page);
  const box = page.getByRole("main").getByLabel("1번째 질문", { exact: true }), away = `#/${WS}/essay`;
  await box.fill("가상 고친 질문?");
  await asksBeforeLeave(page, { msg: "저장하지 않은 공통면접질문이 있습니다.", away, kept: () => expect(box).toHaveValue("가상 고친 질문?") });
  await page.evaluate((h) => { location.hash = h; }, away);
  await moveAsk(page).getByRole("button", { name: "버리고 옮기기" }).click();
  await expect.poll(() => page.evaluate(() => location.hash.split("?")[0])).toBe(away);
  await page.goBack();
  await saved(page);
  await page.getByRole("button", { name: "+ 1문항" }).click();
  await page.getByRole("main").getByLabel("2번째 질문", { exact: true }).fill("가상 둘째 질문?");
  await page.locator('.card[aria-label="공통면접질문"]').getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.locator('.card[aria-label="공통면접질문"]').getByRole("status")).toHaveText("저장했습니다.");
  await leavesQuietly(page, away);
});

test("명단을 받지 못하면 까닭과 [다시 시도]를 보이고, 다시 받으면 저장된 질문이 있는 학년도로 열림", async ({ page }) => {
  let bad = true;
  await page.route(API, (r) => ((r.request().postDataJSON() as J | null)?.action === "admList" && bad ? r.fulfill({ status: 500, json: { ok: false, error: "가상 실패" } }) : r.fallback()));
  await openAs(page, OWNER, `/#/${WS}/interview/settings`, 60_000);
  const here = page.locator(".content .net-here");
  await expect(here).toContainText("불러오지 못했습니다");
  await expect(page.getByLabel("공통면접질문 학년도", { exact: true }), "학년도를 모른 채 빈 목록을 보이지 않음").toHaveCount(0);
  await shot(page, "2_명단을_못_받음");
  bad = false;
  await here.getByRole("button", { name: "다시 시도" }).click();
  await saved(page);
});

for (const [why, slow] of [["설정 자료가 먼저 옴", 0], ["설정 자료가 늦어 본문이 띠보다 나중에 그려짐", 1500]] as const) {
  test(`명단을 받지 못한 글은 하나만, 다시 받으면 사라짐(${why})`, async ({ page }) => {
    let bad = true;
    await page.route(API, async (r) => {
      const a = (r.request().postDataJSON() as J | null)?.action;
      if (a === "admList" && bad) { await r.fulfill({ status: 500, json: { ok: false, error: "가상 실패" } }); return; }
      if (a === "admSettings" && slow) await new Promise((ok) => setTimeout(ok, slow));
      await r.fallback();
    });
    await openAs(page, OWNER, `/#/${WS}/interview/settings`, 60_000);
    const said = page.locator(".net-band").filter({ hasText: "가상 실패" }), here = page.locator(".content .net-here"); // 본문 안(.net-here)도 .net-band 다
    await expect(here).toBeVisible();
    await page.waitForTimeout(800); // 띠는 실패 0.3초 뒤에 뜬다
    await expect(said, "실패 글은 하나").toHaveCount(1);
    if (slow) await prShot(page, 846, "list-fail-one");
    bad = false;
    await here.getByRole("button", { name: "다시 시도" }).click();
    await saved(page);
    await expect(page.locator(".net-band"), "받은 뒤에는 남지 않음").toHaveCount(0);
    if (slow) await prShot(page, 846, "list-back");
  });
}

test("설정 자료를 받지 못한 글도 하나만, 다시 받으면 사라짐", async ({ page }) => {
  let bad = true;
  await page.route(API, (r) => ((r.request().postDataJSON() as J | null)?.action === "admSettings" && bad ? r.fulfill({ status: 500, json: { ok: false, error: "가상 설정 실패" } }) : r.fallback()));
  await openAs(page, OWNER, `/#/${WS}/interview/settings`, 60_000);
  const here = page.locator(".content .net-here");
  await expect(here).toContainText("가상 설정 실패");
  await page.waitForTimeout(800);
  await expect(page.locator(".net-band").filter({ hasText: "가상 설정 실패" })).toHaveCount(1);
  bad = false;
  await here.getByRole("button", { name: "다시 시도" }).click();
  await saved(page);
  await expect(page.locator(".net-band")).toHaveCount(0);
});

test("까닭 글이 같은 읽기 둘을 함께 못 받고 하나만 화면에 보이면, 다른 것의 띠는 남음", async ({ page }) => {
  await page.route(API, async (r) => {
    const a = (r.request().postDataJSON() as J | null)?.action;
    if (a !== "admList" && a !== "admSettings") { await r.fallback(); return; }
    if (a === "admSettings") await new Promise((ok) => setTimeout(ok, 1500)); // 명단의 띠가 뜬 뒤에 설정 실패가 본문에 그려짐
    await r.fulfill({ status: 500, json: { ok: false, error: "가상 같은 실패" } });
  });
  await openAs(page, OWNER, `/#/${WS}/interview/settings`, 60_000);
  await expect(page.locator(".content .net-here")).toContainText("가상 같은 실패");
  await page.waitForTimeout(800);
  await expect(page.locator(".net-band:not(.net-here)").filter({ hasText: "가상 같은 실패" }), "명단을 못 받은 띠").toHaveCount(1);
  await prShot(page, 846, "two-fail-band");
});

test("명단 실패가 설정보다 먼저 와도 실패 띠는 화면 안 하나만, 다시 받아지면 모두 없어짐(틀138)", async ({ page }) => {
  let bad = true, open = () => {};
  const gate = new Promise<void>((ok) => { open = ok; });
  await page.route(API, async (r) => {
    const a = (r.request().postDataJSON() as J | null)?.action;
    if (a === "admList" && bad) return r.fulfill({ status: 500, json: { ok: false, error: "가상 명단 실패" } });
    if (a === "admSettings") await gate; // 설정이 늦어, 명단 실패를 말할 화면이 아직 없음 → 위 띠가 먼저 뜬다
    await r.fallback();
  });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER, OWNER);
  await page.goto(`/#/${WS}/interview/settings`);
  const top = page.locator("#net .net-band"), here = page.locator(".content .net-here");
  await expect(top, "아직 화면이 말하지 못하는 동안은 위 띠가 알림").toContainText("가상 명단 실패");
  open();
  await expect(here).toContainText("가상 명단 실패");
  await expect(top, "같은 실패를 둘이 말하지 않음").toHaveCount(0);
  await shot(page, "3_실패띠_하나");
  bad = false;
  await here.getByRole("button", { name: "다시 시도" }).click();
  await saved(page);
  await expect(page.locator(".net-band"), "다시 받아지면 띠가 남지 않음").toHaveCount(0);
});
