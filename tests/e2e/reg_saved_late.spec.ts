// 틀136: 학생 화면으로 돌아온 직후(뒤에서 학생 자료를 다시 받는 동안) 등록 줄을 저장하면, 늦게 온 옛 답이 저장한 값을 덮어 단추 · 체크칸이 앞 모습으로 남았다.
//   [생기부 목록에 다시 보이기]와 '입시 관리' 체크칸. 다시 받는 답만 4초 늦춘다(서버가 읽은 것은 저장 전 값). 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect as base, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API } from "./urls";

const expect = base.configure({ timeout: 30_000 }), OWNER = "owner@test.kr", S: J = {}, shot = shooter("reg_saved_late");
test.describe.configure({ timeout: 180_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 20_000 });

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(180_000);
  resetDb();
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", "update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'"], { stdio: "inherit" });
  S.rq = await playwright.request.newContext();
  const owner = await token(S.rq, OWNER, "원장");
  S.call = (a: string, b: J = {}) => apiCall(S.rq, a, b, owner, "weiz");
  const cid = ((await S.call("me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  S.sid = (await S.call("studentSave", { name: "가상늦은답", center_id: cid, school_name: "가상중" })).id;
  await S.call("studentTrackSave", { student_id: S.sid, school_year: 2028 });
});
test.afterAll(() => S.rq?.dispose());

const reg = async (): Promise<J> => (await S.call("admStudent", { student_id: S.sid })).regs[0];
/** 학생 화면을 열고 → 목록 → 다시 학생 화면(다시 받는 답은 free() 를 부를 때까지 붙듦 — 정한 시간만 붙들면 느린 컴퓨터에서 저장보다 먼저 왔다). done = 늦은 답이 옴 */
async function comeBack(page: Page): Promise<{ on: boolean; done: boolean; free: () => void }> {
  const h = { on: false, done: false, free: () => {} }, held = new Promise<void>((ok) => { h.free = ok; }), at = `/#/weiz/record/${S.sid}`;
  await openAs(page, OWNER, at, 60_000);
  await expect(page.getByRole("button", { name: /^생기부 목록(에 다시 보이기|에서 숨기기)$/ })).toBeVisible({ timeout: 60_000 });
  await page.goto("/#/weiz/record");
  await expect(page.locator(".content table.t").first()).toBeVisible();
  await page.route(API, async (r) => {
    if ((r.request().postDataJSON() as J | null)?.action !== "admStudent" || h.on) return r.fallback();
    h.on = true;
    const x = await r.fetch();
    await held;
    h.done = true; await r.fulfill({ response: x });
  });
  await page.goto(at);
  await expect.poll(() => h.on, "돌아와 다시 받음").toBe(true);
  return h;
}

test("[생기부 목록에 다시 보이기]: 저장한 뒤 늦게 온 옛 답이 단추를 되돌리지 않음", async ({ page }) => {
  const r0 = await reg();
  await S.call("admRecordListHide", { hidden: true, tracks: [{ track_id: r0.id, ver: r0.ver ?? 0 }] });
  const h = await comeBack(page);
  await page.getByRole("button", { name: "생기부 목록에 다시 보이기" }).click();
  await expect(page.locator("#toasts")).toContainText("생기부 목록에 다시 보이게 했습니다.");
  expect(h.done, "아직 옛 답이 오기 전").toBe(false);
  h.free();
  await expect.poll(() => h.done).toBe(true); await page.waitForTimeout(700);
  await shot(page, "1_다시_보이기");
  expect((await reg()).diag_hidden).toBe(false);
  await expect(page.getByRole("button", { name: "생기부 목록에서 숨기기" })).toBeVisible({ timeout: 3_000 });
  await expect(page.getByRole("button", { name: "생기부 목록에 다시 보이기" })).toHaveCount(0);
});

test("[생기부 진단만 하기]: 저장한 뒤 늦게 온 옛 답이 단추를 되돌리지 않음", async ({ page }) => {
  const h = await comeBack(page), box = page.getByRole("button", { name: /자소서 · 면접도 쓰기|생기부 진단만 하기/ });
  await expect(box).toHaveText("생기부 진단만 하기");
  await box.click();
  await page.getByRole("dialog", { name: "입시 관리 끄기" }).getByRole("button", { name: "생기부 진단만으로" }).click();
  await expect(page.locator("#toasts")).toContainText("으로 바꿨습니다. 자료는 그대로 있습니다.");
  expect(h.done, "아직 옛 답이 오기 전").toBe(false);
  h.free();
  await expect.poll(() => h.done).toBe(true); await page.waitForTimeout(700);
  await shot(page, "2_입시_관리");
  expect((await reg()).work_manage).toBe(false);
  await expect(box).toHaveText("자소서 · 면접도 쓰기", { timeout: 3_000 });
});
