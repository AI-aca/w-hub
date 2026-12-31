// 홈 낱말 묶음(총괄 결정 2026-12-29): 판 · 할 일 · 보기만 묶음 · 이어서 하기의 글. 서버 답은 실제 것을 쓰고, 보기만 묶음만 가상 답을 더한다. 자료는 모두 가상
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { type J, OWNER, seedBase, seedNormal } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API } from "./urls";
import { prPhoto } from "./pr_photo";

const expect = baseExpect.configure({ timeout: 45_000 });
const S: J = {};
test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me));
});
test.beforeEach(async ({ page }) => {
  test.setTimeout(300_000);
  page.setDefaultTimeout(45_000);
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
});
const shot = async (page: Page, n: string) => { await page.waitForTimeout(500); await page.screenshot({ path: `test-results/shots/home_words/${n}.png` }); };
const home = async (page: Page) => {
  await page.goto(`/#/${S.wsA}/home`);
  await expect(page.locator(".home-todo")).toBeVisible();
  await expect(page.locator(".main .loading")).toHaveCount(0);
};

test("판 · 할 일: 무엇을 센 수인지, 줄 끝은 모두 '가기', 앞 말은 셋, 머리는 '모두 n건'", async ({ page }) => {
  await home(page);
  await shot(page, "1_홈");
  await prPhoto(page, 841, "home");
  await prPhoto(page, 841, "home-1280", 1280);
  const main = page.locator(".main");
  await expect(main).not.toContainText(/전 센터|남은 \d|묶음 ·|차례대로|실전특강 성적 미입력|실패한 AI 작업|최근 모의고사 응시|이번 주 입력/);
  await expect(page.locator('.hm-prog .pg[data-key="weekly"] .pg-k')).toHaveText("이번 주 주간 기록 쓴 수업");
  await expect(page.locator(".ht-sum")).toHaveText(/^모두 [\d,]+건$/);
  const g = page.locator(".home-todo .ht-g");
  expect(await g.count(), "할 일 묶음이 있어야 뜻이 있다").toBeGreaterThan(0);
  for (const w of await g.locator(".ht-u").allInnerTexts()) expect(["급함", "이번 주", "밀린 입력", "천천히"]).toContain(w);
  for (const w of await g.locator(".ht-go").allInnerTexts()) expect(w).toBe("가기");
  await page.setViewportSize({ width: 1280, height: 800 });
  await shot(page, "2_홈_1280");
});

test("보기만 묶음: '다른 분이 할 일(보기만)', AI 줄의 앞 말은 '이번 주'", async ({ page }) => {
  const go = { menu: "class", screen: "status", params: { term_id: 1 } };
  const todo = (key: string, title: string, view?: true) => ({ key, title, total: 1, items: [{ text: "가상줄", sub: "가상", go }], more: go, ...(view ? { view } : {}) });
  await page.route(API, async (r) => {
    if ((r.request().postDataJSON() as J | null)?.action !== "homeData") return r.fallback();
    return r.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: true, ws: S.wsA, today: "2026-12-16", cards: [], recent: [], todos: [todo("ai_fail", "AI가 못 끝낸 일"), todo("weekly_missing", "주간 기록 안 쓴 수업", true)] }) });
  });
  await page.goto(`/#/${S.wsA}/students`);
  await expect(page.locator('header.top a[aria-current="page"]')).toHaveText("학생");
  await page.reload(); // 로그인하며 받아 둔 홈 자료 대신 가상 답을 받게
  await home(page);
  await expect(page.locator(".ht-view h3")).toHaveText("다른 분이 할 일(보기만)");
  await expect(page.locator('.ht-g[data-key="ai_fail"] .ht-u')).toHaveText("이번 주");
  await expect(page.locator('.ht-g[data-key="weekly_missing"] .ht-n')).toHaveText("1개");
  await shot(page, "3_보기만");
});
