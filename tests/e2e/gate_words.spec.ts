// 처음 들어오는 길(항목 117 둘러보기): 로그인 → 승인 대기 → 승인됐지만 맡은 영역 없음 → 영역을 받은 뒤 첫 화면.
// 처음 온 선생님이 '무엇을 기다리는지 · 누구에게 말하는지 · 다음에 무엇을 하는지'를 화면 글만 보고 아는지. 가상 계정만(시험 DB).
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const EMAIL = "gate-new@test.kr", NAME = "가상새선생";
const shot = async (page: Page, name: string) => { if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/gate_${name}.png`, fullPage: true }); };

async function ownerCall(rq: APIRequestContext, action: string, body: Record<string, unknown>): Promise<void> {
  const cred = await (await rq.get(`${SIGN}?email=owner%40test.kr&name=owner`)).text();
  const tk = (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
}
/** 문 화면(.gatebox)이 390 에서도 옆으로 넘치지 않음 */
const fits = async (page: Page) => {
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.setViewportSize({ width: 1360, height: 860 });
};

test("로그인 → 승인 대기 → 영역 없음 → 첫 화면: 글마다 누구에게 말하고 다음에 무엇을 하는지", async ({ page, request }) => {
  test.setTimeout(90_000); // 맡은 업무 없음 화면의 30초 확인을 기다림
  await prepare(page);
  await page.goto("/");
  const box = page.locator(".gatebox");
  await expect(box).toContainText("처음이면 로그인한 뒤 원장님 승인을 받아야 쓸 수 있습니다.");
  await fits(page);
  await loginAs(page, EMAIL, NAME);
  await expect(page.getByRole("heading", { name: "승인 대기 중" })).toBeVisible();
  await expect(box).toContainText("관리자에게 이 이메일을 알리고 승인을 요청하세요.");
  await expect(box).toContainText("승인되면 이 화면에서 바로 들어갑니다.");
  await expect(box).toContainText("창을 닫았으면 다시 로그인하세요."); // 새로 고치면 로그인 화면(대기에는 로그인 토큰이 없음)
  await expect(page.getByTestId("pending-check")).toHaveText("이 화면이 30초마다 승인을 확인합니다.");
  await fits(page);
  await shot(page, "승인대기");
  // 아직이면 [다시 확인]은 글 한 줄만 바꾼다(알림 창 없음)
  await box.getByRole("button", { name: "다시 확인" }).click();
  await expect(page.getByTestId("pending-check")).toContainText("에 확인했습니다 — 아직 승인 전입니다.");
  await expect(page.locator(".toast, dialog[open]")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "승인 대기 중" })).toBeVisible();
  // 승인됐지만 영역 없음: [다시 확인]을 누르면 다시 로그인 없이 '영역 없음'
  await ownerCall(request, "userSave", { email: EMAIL, status: "approved", memberships: [] });
  await box.getByRole("button", { name: "다시 확인" }).click();
  await expect(page.getByRole("heading", { name: "아직 맡은 업무가 없습니다" })).toBeVisible();
  await expect(box).toContainText("관리자에게 쓸 영역(학생·모의고사·내신·실전특강…)을 정해 달라고 요청하세요.");
  await expect(box).toContainText("정해지면 이 화면이 30초마다 확인해 바로 메뉴가 나타납니다.");
  await fits(page);
  await shot(page, "영역없음");
  // 글대로 영역을 받으면 새로 고치지 않아도(30초 확인) 다시 로그인 없이 메뉴가 나타남(총괄 결정 12-23)
  await ownerCall(request, "userSave", { email: EMAIL, status: "approved", memberships: [{ workspace_id: "weiz", area: "students", role: "editor", center_ids: null }] });
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible({ timeout: 45_000 });
  await expect(page.getByRole("navigation", { name: "메뉴" }).getByRole("link", { name: "학생", exact: true })).toBeVisible();
});

// 총괄 결정 D1(12-17): 승인 대기 화면이 스스로 다시 확인 — 30초마다 · 탭이 다시 보이면 곧바로. 다시 로그인하지 않는다.
test("승인 대기에서 기다리기만 하면(30초 확인) 승인 뒤 다시 로그인 없이 첫 화면", async ({ page, request }) => {
  test.setTimeout(90_000);
  const email = "gate-wait@test.kr";
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, "가상기다림");
  await expect(page.getByRole("heading", { name: "승인 대기 중" })).toBeVisible();
  let logins = 0;
  page.on("request", (rq) => { if (rq.url().startsWith(SIGN)) logins++; }); // 새 구글 토큰을 받으면 다시 로그인한 것
  await ownerCall(request, "userSave", { email, status: "approved", memberships: [{ workspace_id: "weiz", area: "students", role: "editor", center_ids: null }] });
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible({ timeout: 45_000 });
  expect(logins).toBe(0);
});

test("탭이 다시 보이면 곧바로 확인 — 차단되면 그 글로 바뀌고 확인을 멈춤", async ({ page, request }) => {
  const email = "gate-block@test.kr";
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, "가상차단");
  await expect(page.getByRole("heading", { name: "승인 대기 중" })).toBeVisible();
  await ownerCall(request, "userSave", { email, status: "blocked", memberships: [] });
  let calls = 0;
  page.on("request", (rq) => { if (rq.url() === API && /"action":"login"/.test(rq.postData() ?? "")) calls++; });
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByRole("heading", { name: "사용할 수 없는 계정" })).toBeVisible();
  expect(calls).toBe(1);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); // 대기 화면을 떠났으니 더 부르지 않는다
  await page.waitForTimeout(500);
  expect(calls).toBe(1);
});

test("쓰던 중에 차단되면 만료가 아니라 차단됐다는 것과 누구에게 말할지 알림 · [다른 계정으로 로그인]은 로그인 화면으로", async ({ page, request }) => {
  const email = "gate-live@test.kr", memberships = [{ workspace_id: "weiz", area: "students", role: "editor", center_ids: null }], box = page.locator(".gatebox");
  await ownerCall(request, "userSave", { email, name: "가상쓰던분", status: "approved", memberships });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, "가상쓰던분");
  const menu = page.getByRole("navigation", { name: "메뉴" });
  await expect(menu).toBeVisible();
  await ownerCall(request, "userSave", { email, name: "가상쓰던분", status: "blocked", memberships });
  await menu.getByRole("link", { name: "학생", exact: true }).click();
  await expect(page.getByRole("heading", { name: "사용할 수 없는 계정" })).toBeVisible({ timeout: 15_000 });
  await expect(box).toContainText(email);
  await expect(box).toContainText("이 계정은 차단되었습니다.");
  await expect(box).toContainText("다시 쓰려면 관리자에게 요청하세요.");
  await expect(page.locator("#toasts")).not.toContainText("만료");
  await prPhoto(page, 891, "blocked");
  await fits(page);
  await box.getByRole("button", { name: "다른 계정으로 로그인" }).click();
  await expect(page.getByRole("heading", { name: "로그인", exact: true })).toBeVisible();
  // 그 자리에서 다른 계정으로 들어온 뒤 로그아웃: 앞 계정의 차단 표시가 남지 않아 로그인 값을 지우고 로그인 화면으로(남으면 값을 둔 채 화면만 다시 불러왔다)
  await loginAs(page, "owner@test.kr", "가상원장");
  await expect(menu).toBeVisible();
  await page.getByRole("button", { name: "내 계정" }).click();
  await page.getByRole("button", { name: "로그아웃" }).click();
  await expect(page.getByRole("heading", { name: "로그인", exact: true })).toBeVisible({ timeout: 15_000 });
  expect(await page.evaluate(() => localStorage.getItem("whub_token"))).toBeNull();
});
