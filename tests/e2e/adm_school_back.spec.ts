// 작업공간 B 지원·합격 › [지원학교 · 담당] 창: 저장의 답이 오기 전에 더 고쳐 창이 남았을 때, 지원학교를 처음 학교로 되돌려 저장하면 묻는가(틀444, 할 일 목록 158번).
//   지원학교가 바뀌면 자소서 상태를 다시 셈하고 최종 제출이 풀릴 수 있어 늘 묻는다. 반대쪽: 더 고치지 않았으면 닫힘 · 또 다른 학교로 바꾸면 물음 · 학교를 그대로 두면 묻지 않음. 자료는 모두 가상.
import { expect as base, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdNext } from "./hold_kit";
import { testDb } from "./test_db";

const expect = base.configure({ timeout: 15_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("adm_school_back");
const KID = "가상되돌갑", [X, Y, Z] = ["가상처음외고", "가상둘째외고", "가상셋째외고"];
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });
const call = (a: string, b: J = {}) => apiCall(S.rq, a, b, S.tk, "yonsei"), line = async () => ((await call("admList")).rows as J[]).find((r) => r.name === KID)!, school = async () => (await line()).target_school;
test.beforeAll(async ({ playwright }) => {
  test.setTimeout(180_000); resetDb(); await db`update core.workspace_areas set ready = true where area in ('admission', 'students')`;
  S.rq = await playwright.request.newContext(); S.tk = await token(S.rq, OWNER, "원장");
  for (const school_name of [X, Y, Z]) await call("admEssaySchoolSave", { school_name, school_year: null, include_spaces: true, questions: [{ label: "가상 문항", content: "가상 내용", limit_chars: 800, details: [] }] });
  await call("studentTrackSave", { student_id: (await call("studentSave", { name: KID, school_name: "가상중학교" })).id, school_year: 2028 });
});
test.beforeEach(async () => { const r = await line(); if (r.target_school !== X) await call("admProfileSave", { track_id: r.track_id, ver: r.ver, track_ver: r.track_ver, target_school: X }); });
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });

const win = (p: Page) => p.getByRole("dialog", { name: "지원학교 · 담당" }), sel = (p: Page) => win(p).getByRole("combobox", { name: "지원학교", exact: true }), ask = (p: Page) => p.getByRole("dialog", { name: "지원학교 바꾸기" }), save = (p: Page) => win(p).getByRole("button", { name: "저장", exact: true }).click();
/** 첫 학교 → 둘째 학교로 저장하고 답을 붙잡음 */
async function saving(p: Page): Promise<{ free: () => void }> {
  await openAs(p, OWNER, "/#/yonsei/apply", 60_000); await p.getByRole("button", { name: `${KID} 지원학교 · 담당 고치기`, exact: true }).click(); await expect(sel(p)).toHaveValue(X); await sel(p).selectOption(Y);
  const h = await holdNext(p, "admProfileSave"); await save(p); await ask(p).getByRole("button", { name: "바꾸기", exact: true }).click(); await expect.poll(school).toBe(Y); return h;
}
for (const [to, ko] of [[X, "처음 학교로 되돌려"], [Z, "또 다른 학교로 바꿔"]] as const) test(`저장하는 동안 ${ko} 이어 저장하면, 지금 학교에서 바꾼다고 묻고 [바꾸기]를 눌러야 바뀜`, async ({ page: p }) => {
  const h = await saving(p); await sel(p).selectOption(to); h.free(); await expect(win(p).getByTestId("typed-more")).toBeVisible(); await p.waitForTimeout(800); await expect.soft(sel(p), "목록을 새로 받은 뒤에도 칸은 고른 학교").toHaveValue(to, { timeout: 1000 }); await expect.soft(win(p), "바꾸면 다시 셈한다는 안내").toContainText("지원학교를 바꾸면");
  await save(p); await expect(ask(p).or(p.locator("#toasts").getByText("저장했습니다.").nth(1)).first()).toBeVisible(); await shot(p, to === X ? "되돌림" : "또바꿈"); await expect(ask(p)).toContainText(`'${Y}'에서 '${to}'`); expect(await school(), "답하기 전에는 그대로").toBe(Y);
  await ask(p).getByRole("button", { name: "바꾸기", exact: true }).click(); await expect(win(p)).toHaveCount(0); expect(await school()).toBe(to);
});
test("저장하는 동안 담당 선생님만 더 고쳐 이어 저장하면 학교는 묻지 않고 저장됨", async ({ page: p }) => {
  const h = await saving(p); await win(p).getByLabel("담당 선생님").fill("가상담당"); h.free(); await expect(win(p).getByTestId("typed-more")).toBeVisible(); await p.waitForTimeout(800); await expect.soft(sel(p)).toHaveValue(Y, { timeout: 1000 }); await save(p); await expect(win(p)).toHaveCount(0); await expect(ask(p)).toHaveCount(0);
  const r = await line(); expect([r.target_school, r.teacher_name]).toEqual([Y, "가상담당"]);
});
test("더 고치지 않았으면 저장한 뒤 닫힘", async ({ page: p }) => { const h = await saving(p); h.free(); await expect(win(p)).toHaveCount(0); expect(await school()).toBe(Y); });
