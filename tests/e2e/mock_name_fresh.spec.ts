// 모의고사를 열어 둔 사이 다른 분이 학생 명부에서 이름 · 학교를 고침: 열어 둔 명단 · 성적표 종이 · 입력표가 새 이름으로 바뀌고, 치던 점수는 그대로(할 일 목록 117번).
//   전에는 5초 확인이 시험의 변경 번호만 봐서, 그 화면을 떠날 때까지 옛 이름 · 옛 학교로 보이고 그대로 인쇄됐다. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { calYear as Y } from "./naesin_year";

test.describe.configure({ mode: "default", timeout: 90_000 });
const WS = "weiz", S: J = {}, LOAD = { timeout: 30_000 }, SOON = { timeout: 15_000 }, OWNER = "owner@test.kr", A = "가상새로하나", B = "가상새로두리";
/** 사진은 두 너비로(1707 · 1280) */
const snap = shooter("mock_name_fresh"), shot = async (p: Page, n: string): Promise<void> => { await snap(p, `${n}_1707`); await p.setViewportSize({ width: 1280, height: 720 }); await snap(p, `${n}_1280`); await p.setViewportSize({ width: 1707, height: 897 }); };
let call: (a: string, b?: J) => Promise<J>;
test.beforeAll(async ({ playwright }) => {
  resetDb(); execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", "update core.workspace_areas set ready = true"], { stdio: "inherit" });
  const rq = await playwright.request.newContext(); S.tk = await token(rq, OWNER, "가상원장"); const c = (a: string, b: J = {}) => apiCall(rq, a, b, S.tk, WS);
  const ce = ((await c("me")).centers as J[]).find((x) => x.workspace_id === WS)!;
  for (const n of [A, B]) S[n] = (await c("studentSave", { name: n, center_id: ce.id, school_name: "가상갑중" })).id;
  S.e = (await c("mockCreate", { school_year: Y + 2, round: 1, title: "가상 모의" })).id;
  await c("mockItemAdd", { id: S.e, subject: "math", items: [{ no: "1", area: "대수", max: 10 }, { no: "2", area: "대수", max: 10 }] }); await c("mockTakerAdd", { id: S.e, student_ids: [S[A], S[B]] });
  const g = await c("mockGet", { id: S.e }); for (const t of g.takers) await c("mockCell", { id: S.e, attempt_id: t.id, item_id: g.items.math[0].id, value: "7", from: null });
  await rq.dispose();
});
test.beforeEach(async ({ request, page }) => { call = (a, b = {}) => apiCall(request, a, b, S.tk, WS); await page.setViewportSize({ width: 1707, height: 897 }); });

const nameOf = async (k: string) => (await call("studentGet", { id: S[k] })).student.name as string;
/** 다른 분이 학생 화면에서 이름 · 학교를 고침 */
const rename = async (k: string, v: J) => { const s = (await call("studentGet", { id: S[k] })).student; await call("studentSave", { ...s, ...v }); };
const row = (p: Page, n: string) => p.getByRole("button", { name: `${n} 성적표 보기` });
/** 처음 받은 뒤 5초 확인이 한 번 돌 때까지 */
const ticked = (p: Page) => p.waitForResponse((r) => r.request().postData()?.includes('"mockRev"') ?? false, LOAD);

test("성적표 명단: 열어 둔 채로 새 이름 · 새 학교로 바뀌고, 고르던 학생은 그대로", async ({ page }) => {
  const was = await nameOf(A); await openAs(page, OWNER, `/#/${WS}/mock/${S.e}/report`, 45_000); await expect(row(page, was)).toBeVisible(LOAD); await ticked(page);
  await page.getByRole("checkbox", { name: `${was} 고르기` }).check(); await rename(A, { name: "가상바뀐하나", school_name: "가상을중" });
  await expect(row(page, "가상바뀐하나")).toBeVisible(SOON); await expect(row(page, was)).toHaveCount(0); await expect(page.locator("main")).toContainText("가상을중"); await expect(page.getByRole("checkbox", { name: "가상바뀐하나 고르기" })).toBeChecked(); await shot(page, "1_명단");
});

test("성적표 종이: 연 채로 종이의 이름이 바뀜(종이에는 학교가 없음)", async ({ page }) => {
  const was = await nameOf(A); await openAs(page, OWNER, `/#/${WS}/mock/${S.e}/report`, 45_000); await row(page, was).click(LOAD); const pv = page.locator("dialog.pv"); await expect(pv).toContainText(was, LOAD); await ticked(page);
  await rename(A, { name: "가상종이하나" }); await expect(pv).toContainText("가상종이하나", SOON); await expect(pv).not.toContainText(was); await shot(page, "2_종이");
});

test("성적 입력: 다른 칸에 점수를 치는 중에 이름이 바뀜 → 치던 글과 커서가 그대로 · 저장됨 · '다른 분이 입력한 내용'이라고 하지 않음", async ({ page }) => {
  const was = await nameOf(A), other = await nameOf(B); await openAs(page, OWNER, `/#/${WS}/mock/${S.e}/input`, 45_000); const cell = page.getByLabel(new RegExp(`^${other}.* 수학 2번$`)); await expect(cell).toBeVisible(LOAD); await ticked(page);
  await cell.click(); await page.keyboard.type("8"); await rename(A, { name: "가상입력하나" }); const grid = page.getByRole("table", { name: "모의고사 성적" }); await expect(grid).toContainText("가상입력하나", SOON); await expect(grid).not.toContainText(was);
  await expect(cell).toHaveValue("8"); await expect(cell).toBeFocused(); await expect(page.getByText("다른 분이 입력한 내용을 반영했습니다")).toHaveCount(0); await shot(page, "3_입력");
  await page.keyboard.press("Enter"); await expect.poll(async () => { const g = await call("mockGet", { id: S.e }); return (g.takers as J[]).find((t) => t.name === other)!.m; }, LOAD).toEqual([7, 8]);
});

test("성적 추이: 연 채로 새 이름으로 바뀌고, 고르지 않고 첫 학생을 보던 중이면 차례가 바뀌어도 그 학생 그대로 · 점수 안내는 뜨지 않음", async ({ page }) => {
  const both = [await nameOf(A), await nameOf(B)].sort((a, b) => a.localeCompare(b, "ko")), k = both[0] === await nameOf(A) ? A : B; await openAs(page, OWNER, `/#/${WS}/mock/${S.e}/trend`, 45_000);
  const pick = page.getByLabel("학생", { exact: true }), on = pick.locator("option:checked"); await expect(on).toContainText(both[0], LOAD); await expect(pick).toHaveValue(S[k]);
  await rename(k, { name: "가상하늘추이" }); await expect(on).toContainText("가상하늘추이", LOAD); await expect(pick).toHaveValue(S[k]); await expect(pick.locator("option", { hasText: both[0] })).toHaveCount(0);
  await expect(page.getByText("다른 분이 새로 입력한 점수가 있습니다")).toHaveCount(0); await shot(page, "4_추이");
});
