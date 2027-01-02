// 학생 목록 · 학생 한 명: 다른 메뉴에 다녀오면 보이던 것을 둔 채 뒤에서 새로 받아, 그사이 다른 분이 바꾼 것이 보인다(할 일 목록 126번).
//   전에는 이 창에서 저장이 있었을 때만 새로 받아, 다른 분이 등록하거나 고친 것이 새로 고칠 때까지 안 보였다. 찾던 글 · 창에 쓰던 글은 그대로 둔다. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { calYear as Y } from "./naesin_year";
import { holdAnswers } from "./slow_kit";

test.describe.configure({ mode: "default", timeout: 120_000 });
const WS = "weiz", OWNER = "owner@test.kr", S: J = {}, LOAD = { timeout: 30_000 }, A = "가상다녀하나", B = "가상다녀두리", shot = shooter("student_back_fresh");
let call: (a: string, b?: J) => Promise<J>;
test.beforeEach(async ({ request, page }) => {
  resetDb(); execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", "update core.workspace_areas set ready = true"], { stdio: "inherit" });
  const tk = await token(request, OWNER, "가상원장"); call = (a, b = {}) => apiCall(request, a, b, tk, WS); S.cen = ((await call("me")).centers as J[]).find((x) => x.workspace_id === WS)!.id;
  for (const n of [A, B]) S[n] = (await call("studentSave", { name: n, center_id: S.cen, school_name: "가상갑중", memo: "처음 메모" })).id;
  await page.setViewportSize({ width: 1707, height: 897 });
});
const top = async (p: Page, name: string) => { const a = p.getByRole("navigation", { name: "메뉴" }).getByRole("link", { name, exact: true }); await a.click(); await expect(a).toHaveAttribute("aria-current", "page"); };
const row = (p: Page, n: string) => p.locator(".content table tbody tr", { hasText: n }), edit = async (n: string, v: J) => { const s = (await call("studentGet", { id: S[n] })).student; await call("studentSave", { ...s, ...v }); };
const main = (p: Page) => p.locator("main.main"), one = (n: string, menu = "students") => `/#/${WS}/${menu}/${S[n]}?y=all&k=all`, shut = async (p: Page) => { await p.keyboard.press("Escape"); const q = p.locator("dialog[open]").getByRole("button", { name: /^(버리고 닫기|닫기)$/ }).last(); if (await q.isVisible().catch(() => false)) await q.click(); await expect(p.locator("dialog[open]")).toHaveCount(0); };

test("학생 목록: 다른 분이 등록 · 고친 것이 돌아오면 보임. 받는 동안 보이던 줄 · 찾던 글이 남고, 창이 열려 있으면 닫은 뒤에 바뀜", async ({ page: p }) => {
  await openAs(p, OWNER, `/#/${WS}/students?y=all&k=all`, 45_000); const find = p.getByLabel("학생 검색", { exact: true }); await find.fill("가상다녀"); await expect(row(p, A)).toHaveCount(1, LOAD); await top(p, "모의고사");
  await edit(A, { school_name: "가상을중" }); await call("studentSave", { name: "가상다녀새로", center_id: S.cen, school_name: "가상갑중" }); const h = await holdAnswers(p, ["studentList"]);
  await p.goBack(); await h.wait(1); await expect(row(p, B), "받는 동안 보이던 줄").toHaveCount(1); await expect(row(p, A)).toContainText("가상갑중"); await row(p, B).evaluate((x) => { (x as HTMLElement).dataset.mark = "1"; });
  await main(p).getByRole("button", { name: "+ 학생 등록" }).click(); const box = p.locator("dialog[open]").getByRole("textbox").first(); await box.fill("쓰던가상글"); await h.free(); await p.waitForTimeout(1200);
  await expect(box, "창에 쓰던 글").toHaveValue("쓰던가상글"); await expect(row(p, A), "창이 열린 동안은 그대로").toContainText("가상갑중"); await shut(p);
  await expect(row(p, A)).toContainText("가상을중", LOAD); await expect(row(p, "가상다녀새로")).toHaveCount(1); await expect(find).toHaveValue("가상다녀"); await expect(p.locator("tr[data-mark='1']"), "안 바뀐 줄은 새로 그리지 않음").toContainText(B); await shot(p, "1_목록");
});

test("학생 한 명: 다른 메뉴에 다녀오면 보이던 정보를 둔 채 새로 받음. 그사이 명단에서 뺀 것도 보임", async ({ page: p }) => {
  await openAs(p, OWNER, one(A), 45_000); await expect(main(p)).toContainText("처음 메모", LOAD); await top(p, "모의고사"); await edit(A, { memo: "다른 분 메모" }); await edit(B, { name: "가상새이름두리" }); await call("studentArchive", { id: S[A], archived: true }); const h = await holdAnswers(p, ["studentGet"]);
  await p.goBack(); await h.wait(1); await expect(main(p), "받는 동안 비지 않음").toContainText("처음 메모"); await h.free(); await expect(main(p)).toContainText("다른 분 메모", LOAD); await expect(main(p)).toContainText("명단에서 뺌"); await expect(p.locator("body"), "왼쪽 명단의 이름도").toContainText("가상새이름두리", LOAD); await shot(p, "2_한명");
});

test("학생 한 명 [모의고사] 탭: 다녀온 사이 다른 분이 고친 점수가 보임. 받는 동안 앞 점수가 그대로 보임", async ({ page: p }) => {
  const e = (await call("mockCreate", { school_year: Y + 1, round: 1, title: "가상 모의" })).id; await call("mockItemAdd", { id: e, subject: "math", items: [{ no: "1", area: "대수", max: 100 }] }); await call("mockTakerAdd", { id: e, student_ids: [S[A]] });
  const put = async (value: string, from: number | null) => { const g = await call("mockGet", { id: e }); await call("mockCell", { id: e, attempt_id: g.takers[0].id, item_id: g.items.math[0].id, value, from }); }; await put("37", null);
  await openAs(p, OWNER, one(A, "mock"), 45_000); const t = p.locator(".content table", { hasText: "37" }).first(); await expect(t).toBeVisible(LOAD); await top(p, "학생"); await p.goBack(); await expect(t).toBeVisible(LOAD);
  await top(p, "내신"); await put("83", 37); const h = await holdAnswers(p, ["studentScores"]); await p.goBack(); await h.wait(1); await expect(t, "받는 동안").toBeVisible(); await h.free(); await expect(p.locator(".content table", { hasText: "83" }).first()).toBeVisible(LOAD); await expect(t).toHaveCount(0); await shot(p, "3_모의고사탭");
});

test("돌아와 새로 받는 사이 [정보 고치기] 창에 쓰던 글은 그대로이고, 저장하면 다른 분이 고친 것을 덮지 않고 묻는다", async ({ page: p }) => {
  await openAs(p, OWNER, one(B), 45_000); await expect(main(p)).toContainText("처음 메모", LOAD); await top(p, "모의고사"); await edit(B, { memo: "다른 분 메모" }); const h = await holdAnswers(p, ["studentGet"]);
  await p.goBack(); await h.wait(1); await p.locator("main .head").getByRole("button", { name: "정보 고치기" }).click(LOAD); const d = p.getByRole("dialog", { name: "학생 정보 고치기" }), memo = d.getByLabel("메모", { exact: true }); await memo.fill("내가 쓰던 메모"); await h.free(); await p.waitForTimeout(1200); await expect(memo).toHaveValue("내가 쓰던 메모");
  await d.getByRole("button", { name: "저장", exact: true }).click(); await expect(d.getByTestId("stu-conflict")).toContainText("다른 분 메모", LOAD); expect((await call("studentGet", { id: S[B] })).student.memo).toBe("다른 분 메모"); await shot(p, "4_겹침");
});
