// 지원·합격 [연락처] 표의 번호(틀403): 선생님이 보고 전화하는 번호라, 고친 뒤 · 돌아온 뒤 · 표를 다시 연 뒤에는 지금 번호여야 한다.
//   ① 그 표의 [정보 고치기]로 내가 고친 번호 ② 다른 메뉴에 다녀옴(그사이 다른 분이 고침) ③ [지원 결과]로 갔다가 돌아옴
//   ④ 새로 받는 동안 · 받지 못했을 때도 보이던 번호는 그대로 두고, 못 받았으면 알림. '다른 분'은 DB 에 바로 넣은 저장이다. 자료는 모두 가상.
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API } from "./urls";

const expect = base.configure({ timeout: 15_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("adm_tel_fresh", false);
const A = "가상번호갑", B = "가상번호을", OLD = "010-0000-1111", NEW = "010-0000-2222", KID = "010-0000-3333", OTHER = "010-0000-9999";
const WS = { weiz: { name: "작업공간 A", s: "가상번호과학고" }, yonsei: { name: "작업공간 B", s: "가상번호외고" } } as const;
type Ws = keyof typeof WS;
const BOTH = Object.keys(WS) as Ws[];
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });

test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  await db`update core.workspace_areas set ready = true where area in ('admission', 'students')`;
  const rq = S.rq = await rqNew.newContext(), tk = await token(rq, OWNER, "원장");
  for (const ws of BOTH) for (const n of [A, B]) {
    const call = (a: string, b: J = {}) => apiCall(rq, a, b, tk, ws);
    const id = S[`${ws} ${n}`] = (await call("studentSave", { name: n, school_name: "가상번호중학교" })).id;
    await call("studentTrackSave", { student_id: id, school_year: 2028 });
    const r = ((await call("admList")).rows as J[]).find((x) => x.student_id === id)!;
    await call("admProfileSave", { track_id: r.track_id, ver: r.ver, track_ver: r.track_ver, target_school: WS[ws].s });
  }
});
test.beforeEach(async () => { for (const ws of BOTH) for (const n of [A, B]) await db`update people.students set parent_phone = ${n === A ? OLD : OTHER}, student_phone = ${KID} where id = ${S[`${ws} ${n}`]}`; });
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });

const row = (p: Page, n: string) => p.locator("tbody tr").filter({ hasText: n }), tab = (p: Page, n: string) => p.getByRole("tablist", { name: "지원·합격 표" }).getByRole("tab", { name: n, exact: true });
/** 다른 분이 학생 메뉴에서 학부모 번호를 고침 */
const change = (ws: Ws) => db`update people.students set parent_phone = ${NEW}, ver = ver + 1, updated_at = now() where id = ${S[`${ws} ${A}`]}`;
const openTel = async (p: Page, ws: Ws) => { await openAs(p, OWNER, `/#/${ws}/apply`, 60_000); await tab(p, "연락처").click(); await expect(row(p, A)).toContainText(OLD); await expect(row(p, B)).toContainText(OTHER); };
/** 지금 번호만 있고 다른 학생 줄은 그대로 */
const now = async (p: Page) => { await expect(row(p, A)).toContainText(NEW); await expect(row(p, A)).not.toContainText(OLD); await expect(row(p, A)).toContainText(KID); await expect(row(p, B)).toContainText(OTHER); await expect(row(p, B)).not.toContainText(NEW); };
/** 사진은 두 너비로 */
const both = async (p: Page, n: string) => { for (const [w, h] of [[1280, 720], [1707, 897]]) { await p.setViewportSize({ width: w, height: h }); await shot(p, `${n}_${w}`); } };
/** 연락처 받기를 오류로 답하거나(fail) 놓아줄 때까지 붙잡음(hold) */
async function block(p: Page, how: "fail" | "hold") {
  let on = true, n = 0, free = () => {}; const gate = new Promise<void>((ok) => { free = ok; });
  await p.route(API, async (r) => {
    if ((r.request().postDataJSON() as J | null)?.action !== "admContacts" || !on) return r.fallback();
    n++; if (how === "fail") return r.fulfill({ status: 500, contentType: "application/json", body: '{"ok":false,"error":"가상 오류"}' });
    await gate; return r.fallback();
  });
  return { off: () => { on = false; free(); }, n: () => n };
}

for (const ws of BOTH) {
  const W = WS[ws];

  test(`${W.name} [연락처] 표에서 [정보 고치기]로 고친 번호가 표에 바로 나옴`, async ({ page: p }) => {
    await openTel(p, ws);
    await row(p, A).getByRole("button", { name: /지원학교 · 담당 고치기/ }).click();
    const info = p.getByRole("dialog", { name: "지원학교 · 담당" }), ed = p.getByRole("dialog", { name: "학생 정보 고치기" });
    await info.getByRole("button", { name: "정보 고치기" }).click(); await ed.getByLabel("학부모 연락처").fill(NEW); await ed.getByRole("button", { name: "저장", exact: true }).click();
    await expect(ed).toHaveCount(0); await expect(info).toBeVisible(); await info.getByRole("button", { name: "닫기" }).first().click(); await expect(info).toHaveCount(0);
    await now(p); await both(p, `1_${ws}_고친뒤`);
  });

  test(`${W.name} [연락처] 표: 다른 메뉴에 다녀오면 그사이 다른 분이 고친 번호가 나옴`, async ({ page: p }) => {
    await openTel(p, ws); await p.evaluate((w) => { location.hash = `#/${w}/students`; }, ws); await expect(tab(p, "연락처")).toHaveCount(0);
    await change(ws); await p.evaluate((w) => { location.hash = `#/${w}/apply`; }, ws); await expect(tab(p, "연락처")).toHaveAttribute("aria-selected", "true"); await now(p);
  });

  test(`${W.name} [지원 결과]로 갔다가 [연락처]를 다시 열면 그사이 다른 분이 고친 번호가 나옴`, async ({ page: p }) => {
    await openTel(p, ws); await tab(p, "지원 결과").click(); await expect(row(p, A)).not.toContainText(OLD); await change(ws); await tab(p, "연락처").click(); await now(p);
  });

  test(`${W.name} [연락처] 표: 새로 받는 동안 보이던 번호는 그대로, 못 받으면 알리고 [다시 시도] 뒤에는 지금 번호`, async ({ page: p }) => {
    await openTel(p, ws); await tab(p, "지원 결과").click(); await change(ws); const h = await block(p, "hold");
    await tab(p, "연락처").click(); await expect.poll(h.n, "다시 열면 새로 받음").toBe(1); await expect(row(p, A), "받는 동안 빈칸이 되지 않음").toContainText(OLD); h.off(); await now(p);
    await db`update people.students set parent_phone = ${OLD} where id = ${S[`${ws} ${A}`]}`; await tab(p, "지원 결과").click(); const f = await block(p, "fail");
    await tab(p, "연락처").click(); const bad = p.locator("main .content").getByRole("alert"); await expect(bad.first()).toContainText("가상 오류"); await expect(row(p, A), "보이던 번호는 그대로").toContainText(NEW);
    await p.waitForTimeout(1200); expect(f.n(), "못 받았다고 끝없이 다시 부르지 않음").toBeLessThan(4); await both(p, `2_${ws}_못받음`);
    f.off(); await p.locator("main .content").getByRole("button", { name: "다시 시도" }).first().click(); await expect(row(p, A)).toContainText(OLD); await expect(row(p, A)).not.toContainText(NEW); await expect(p.locator("main .content").getByRole("alert")).toHaveCount(0);
  });
}
