// 처음 들어오는 길(항목 117 둘러보기): 로그인 → 승인 대기 → 승인됐지만 맡은 영역 없음 → 영역을 받은 뒤 첫 화면.
// 처음 온 선생님이 '무엇을 기다리는지 · 누구에게 말하는지 · 다음에 무엇을 하는지'를 화면 글만 보고 아는지. 가상 계정만(시험 DB).
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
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
  await prepare(page);
  await page.goto("/");
  const box = page.locator(".gatebox");
  await expect(box).toContainText("처음이면 로그인한 뒤 원장님 승인을 받아야 쓸 수 있습니다.");
  await fits(page);
  await loginAs(page, EMAIL, NAME);
  await expect(page.getByRole("heading", { name: "승인 대기 중" })).toBeVisible();
  await expect(box).toContainText("원장님께 이 이메일을 알리고 승인을 요청하세요.");
  await expect(box).toContainText("승인된 뒤 다시 로그인하면 쓸 수 있습니다."); // 새로 고치면 로그인 화면(대기에는 로그인 토큰이 없음)
  await expect(box).not.toContainText("바로 쓸 수");
  await fits(page);
  await shot(page, "승인대기");
  // 승인됐지만 영역 없음: 글이 가리키는 대로 다시 로그인하면 '영역 없음'
  await ownerCall(request, "userSave", { email: EMAIL, status: "approved", memberships: [] });
  await box.getByRole("button", { name: "로그인 화면으로" }).click();
  await expect(page.getByRole("heading", { name: "로그인", exact: true })).toBeVisible();
  await loginAs(page, EMAIL, NAME);
  await expect(page.getByRole("heading", { name: "아직 맡은 업무가 없습니다" })).toBeVisible();
  await expect(box).toContainText("원장님께 쓸 영역(학생·모의고사·내신·실전특강…)을 정해 달라고 요청하세요.");
  await expect(box).toContainText("정해진 뒤 이 화면을 새로 고치면 메뉴가 나타납니다.");
  await fits(page);
  await shot(page, "영역없음");
  // 글대로 영역을 받은 뒤 새로 고치면 메뉴가 나타남
  await ownerCall(request, "userSave", { email: EMAIL, status: "approved", memberships: [{ workspace_id: "weiz", area: "students", role: "editor", center_ids: null }] });
  await page.reload();
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "메뉴" }).getByRole("link", { name: "학생", exact: true })).toBeVisible();
});
