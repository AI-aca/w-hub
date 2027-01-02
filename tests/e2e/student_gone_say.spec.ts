// 학생 한 명 › [정보 고치기]: 쓰는 사이 다른 분이 그 학생을 명단에서 빼거나 다시 넣으면 겹침 상자가 그 일을 말한다(할 일 목록 114번 · 틀383). 전에는 바뀐 칸이 없어 무엇이 바뀌었는지 알 수 없었다. 자료는 모두 지어낸 가상 자료.
import { expect, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";

test.describe.configure({ mode: "default", timeout: 90_000 });
const WS = "weiz", OWNER = "owner@test.kr", S: J = {}, LOAD = { timeout: 30_000 }, A = "가상빠질하나", B = "가상넣을두리", snap = shooter("student_gone_say");
/** 사진은 두 너비로(1707 · 1280) */
const shot = async (p: Page, n: string): Promise<void> => { await snap(p, `${n}_1707`); await p.setViewportSize({ width: 1280, height: 720 }); await snap(p, `${n}_1280`); await p.setViewportSize({ width: 1707, height: 897 }); };
let call: (a: string, b?: J) => Promise<J>;
test.beforeAll(async ({ playwright }) => {
  resetDb();
  const rq = await playwright.request.newContext(); S.tk = await token(rq, OWNER, "가상원장"); const c = (a: string, b: J = {}) => apiCall(rq, a, b, S.tk, WS), cen = ((await c("me")).centers as J[]).find((x) => x.workspace_id === WS)!.id;
  for (const n of [A, B]) S[n] = (await c("studentSave", { name: n, center_id: cen, school_name: "가상갑중", memo: "처음 메모" })).id;
  await c("studentArchive", { id: S[B], archived: true }); await rq.dispose();
});
test.beforeEach(async ({ request, page }) => { call = (a, b = {}) => apiCall(request, a, b, S.tk, WS); await page.setViewportSize({ width: 1707, height: 897 }); });
const dlg = (p: Page) => p.getByRole("dialog", { name: "학생 정보 고치기" }), box = (p: Page) => dlg(p).getByTestId("stu-conflict"), get = async (n: string) => (await call("studentGet", { id: S[n], include_archived: true })).student;
const write = async (p: Page, n: string) => { await openAs(p, OWNER, `/#/${WS}/students/${S[n]}?y=all&k=all`, 45_000); await p.locator("main .head").getByRole("button", { name: "정보 고치기" }).click(LOAD); await dlg(p).getByLabel("메모", { exact: true }).fill("내가 쓴 메모"); };
const save = (p: Page) => dlg(p).getByRole("button", { name: "저장", exact: true }).click(), mine = (p: Page) => box(p).getByRole("button", { name: "내가 고친 칸만 내 내용으로" }).click();

test("쓰는 사이 명단에서 뺌 → 뺐다고 말하고, 내 글만 저장되고 뺀 채로 남음", async ({ page }) => {
  await write(page, A); await call("studentArchive", { id: S[A], archived: true }); await save(page);
  await expect(box(page).getByTestId("stu-conflict-status")).toContainText("다른 분이 이 학생을 명단에서 뺐습니다. 여기서 저장해도 명단에서 뺀 채로 있습니다.", LOAD); await expect(box(page)).toContainText("내가 고친 칸 — 메모: 내가 쓴 메모"); await shot(page, "1_뺌");
  await mine(page); await expect(dlg(page)).toHaveCount(0, LOAD); const s = await get(A); expect([s.status, s.memo]).toEqual(["archived", "내가 쓴 메모"]); await expect(page.locator("main")).toContainText("명단에서 뺌"); await shot(page, "1_저장뒤");
});

test("쓰는 사이 명단에 다시 넣음 → 넣었다고 말함 · 칸만 바뀐 겹침에는 그 줄이 없음", async ({ page }) => {
  await write(page, B); await call("studentArchive", { id: S[B], archived: false }); await save(page);
  await expect(box(page).getByTestId("stu-conflict-status")).toContainText("다른 분이 이 학생을 명단에 다시 넣었습니다.", LOAD); await shot(page, "2_다시넣음"); const s = await get(B); await call("studentSave", { ...s, school_name: "가상을중" });
  await mine(page); await expect(box(page)).toContainText("다른 분이 바꾼 칸 — 학교", LOAD); await expect(box(page).getByTestId("stu-conflict-status")).toHaveCount(0); await mine(page); await expect(dlg(page)).toHaveCount(0, LOAD); const z = await get(B); expect([z.status, z.memo, z.school_name]).toEqual(["active", "내가 쓴 메모", "가상을중"]);
});
