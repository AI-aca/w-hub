// 작업공간 B › 면접 설정 › 공통면접질문: [저장]의 답이 온 뒤 목록을 다시 받는 사이에 처음 고친 것이 목록이 올 때 남는지(할 일 목록 163번). 자료는 모두 가상.
//   반대쪽: 고치지 않았으면 그사이 다른 분이 저장한 새 목록이 보이는지, 고친 것이 남았을 때 다른 분의 글을 모르고 덮지 않는지.
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdNext } from "./hold_kit";
import { testDb } from "./test_db";

const expect = base.configure({ timeout: 15_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("adm_ciq_late_type"), YR = 2028;
const call = (a: string, b: J = {}) => apiCall(S.rq, a, b, S.tk, "yonsei");
const put = async (v: string) => { const g = ((await call("admCiqGet", { school_year: YR })).groups as J[]).find((x) => x.school_name === "전체"); await call("admCiqSave", { school_year: YR, school_name: "전체", questions: [v], exclude_common: false, sig: g?.sig ?? "|0" }); };
const stored = async () => (await db`select question as v from admission.common_interview_questions where school_year = ${YR} and school_name = '전체' order by sort_order`).map((x) => x.v as string);
const OLD = "가상 처음 질문?", SENT = "가상 저장한 질문?", TYPED = "가상 저장한 질문? 이어 친 글", OTHER = "가상 다른 분 질문?";
test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });
test.beforeAll(async () => {
  test.setTimeout(180_000); resetDb(); await db`update core.workspace_areas set ready = true where area in ('admission', 'students')`;
  S.rq = await rqNew.newContext(); S.tk = await token(S.rq, OWNER, "원장");
  const id = (await call("studentSave", { name: "가상늦은글", school_name: "가상중학교" })).id; await call("studentTrackSave", { student_id: id, school_year: YR });
  const n = (await call("studentSave", { name: "가상늦은글둘", school_name: "가상중학교" })).id; await call("studentTrackSave", { student_id: n, school_year: YR + 1 });
});
test.beforeEach(() => put(OLD));
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });

const card = (p: Page) => p.locator('.card[aria-label="공통면접질문"]'), q = (p: Page, n = 1) => card(p).getByLabel(`${n}번째 질문`, { exact: true }), saveBtn = (p: Page) => card(p).getByRole("button", { name: "저장", exact: true });
const press = async (p: Page) => { await saveBtn(p).click(); await p.getByRole("dialog", { name: "질문 삭제" }).getByRole("button", { name: "저장", exact: true }).click(); };
/** 새 글을 [저장] → 저장의 답은 왔고, 다시 받는 목록의 답만 붙잡힌 때까지. between = 내 저장과 목록 사이에 다른 분이 한 일 */
const year = (p: Page) => p.getByLabel("공통면접질문 학년도", { exact: true });
/** 화면을 열고 그 학년도의 질문이 다 온 때까지 */
async function opened(p: Page) {
  await openAs(p, OWNER, "/#/yonsei/interview/settings", 60_000);
  if (await year(p).inputValue() !== String(YR)) { const r = p.waitForResponse((x) => (x.request().postDataJSON() as J | null)?.action === "admCiqGet"); await year(p).selectOption(String(YR)); await r; await p.waitForTimeout(500); }
  await expect(q(p)).toHaveValue(OLD);
}
async function saved(p: Page, between?: () => Promise<void>) {
  await opened(p); await q(p).fill(SENT);
  const s = await holdNext(p, "admCiqSave"); await press(p); await expect.poll(stored).toEqual([SENT]); await between?.();
  const g = await holdNext(p, "admCiqGet"); s.free(); await expect.poll(g.held, "목록을 다시 받는 중").toBe(true); await expect(p.locator("#toasts")).toContainText("공통면접질문을 저장했습니다");
  return async () => { g.free(); await p.waitForTimeout(1200); };
}

test("목록을 다시 받는 사이에 처음 친 글이 남고, 이어 저장됨", async ({ page: p }) => {
  const free = await saved(p); await q(p).fill(TYPED); await free(); await shot(p, "1_친글");
  expect(await q(p).inputValue(), "친 글이 그대로").toBe(TYPED); await expect(card(p)).toContainText("저장하지 않은 고친 내용이 있습니다.");
  await press(p); await expect.poll(stored).toEqual([TYPED]); await expect(q(p)).toHaveValue(TYPED);
});
test("목록을 다시 받는 사이에 [+ 1문항]으로 더한 질문이 남음", async ({ page: p }) => {
  const free = await saved(p); await card(p).getByRole("button", { name: "+ 1문항" }).click(); await q(p, 2).fill("가상 더한 질문?"); await free(); await shot(p, "2_더한질문");
  await expect(q(p, 2), "더한 질문이 그대로").toHaveValue("가상 더한 질문?"); await saveBtn(p).click(); await expect.poll(stored).toEqual([SENT, "가상 더한 질문?"]);
});
test("반대쪽: 고치지 않았으면 그사이 다른 분이 저장한 새 목록이 보임", async ({ page: p }) => {
  const free = await saved(p, () => put(OTHER)); expect(await q(p).inputValue()).toBe(SENT); await free(); await shot(p, "3_새목록");
  await expect(q(p)).toHaveValue(OTHER); await expect(saveBtn(p)).toBeDisabled();
});
test("친 글이 남았는데 그사이 다른 분이 저장함: 모르고 덮지 않고 알림", async ({ page: p }) => {
  const free = await saved(p, () => put(OTHER)); await q(p).fill(TYPED); await free();
  expect(await q(p).inputValue(), "친 글이 그대로").toBe(TYPED); await press(p); await expect(p.getByTestId("ciq-msg")).toContainText("다른 분이 모든 학교 질문을 먼저 고쳤습니다"); await shot(p, "4_다른분");
  expect(await stored(), "다른 분의 글이 그대로").toEqual([OTHER]); expect(await q(p).inputValue()).toBe(TYPED);
});
test("학년도를 바꾸고 목록이 오기 전: 앞 학년도의 칸이 남아 있지 않음(거기 친 글이 다른 학년도로 들어가지 않게)", async ({ page: p }) => {
  await opened(p); const g = await holdNext(p, "admCiqGet"); await year(p).selectOption(String(YR + 1)); await expect.poll(g.held).toBe(true); await p.waitForTimeout(300); await shot(p, "5_학년도바꿈");
  const left = await q(p).count(); if (left) await q(p).fill(TYPED); g.free(); await p.waitForTimeout(1200);
  expect(await q(p).count(), "새 학년도에는 질문이 없음").toBe(0); await expect(saveBtn(p)).toBeDisabled(); expect(await stored()).toEqual([OLD]); expect(left, "기다리는 동안 앞 학년도의 칸이 안 보임").toBe(0);
});
