// 실전특강 낱말 · 표시 고침: 특이사항·요청 묶음(총괄 결정 2026-12-29).
//   요청 상태는 셋(답 기다림 · 보는 중 · 끝남) · 특이사항은 상태 칸과 확인 칸이 따로 · 답글 n개 · 반을 정하지 않음. 자료는 모두 가상.
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { call, type J, OWNER, seedBase, seedNormal } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";

const expect = baseExpect.configure({ timeout: 45_000 });
const S: J = {};
test.beforeEach(({ page }) => { test.setTimeout(300_000); page.setDefaultTimeout(45_000); });
test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me), { owner });
  const c = (a: string, b: J) => call(request, owner, a, b, S.wsA);
  const m = await c("classMeta", {});
  const t = m.terms.find((x: J) => x.name === "가상 학기"), course_id = t.course_id;
  S.term = t.id;
  let n = 0;
  const key = () => `nw${Date.now()}k${n++}abcdef`;
  const inc = (body: string) => c("incidentSave", { course_id, client_key: key(), on_date: "2026-12-01", kind: "수업 운영", level: "normal", class_id: m.classes[0].id, student_id: "", body });
  const a = await inc("가상 글 하나");
  await inc("가상 글 둘");
  await c("incidentCheck", { id: a.id, ver: a.ver });
  for (const [title, status, reply] of [["가상 요청 하나", "", ""], ["가상 요청 둘", "review", ""], ["가상 요청 셋", "done", "가상 답글"]]) {
    const q = await c("requestSave", { course_id, client_key: key(), on_date: "2026-12-01", kind: "물품", title, body: "가상 내용" });
    if (status) await c("requestAnswer", { id: q.id, ver: q.ver, status, ...(reply ? { reply } : {}), client_key: key() });
  }
});
async function open(page: Page, path: string): Promise<void> {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  await page.goto(`/#/${S.wsA}/class/${S.term}/${path}`);
  await expect(page.locator("main table.t tbody tr").first()).toBeVisible();
}
const shot = async (page: Page, n: string) => { await page.waitForTimeout(500); await page.screenshot({ path: `test-results/shots/notes_words/${n}.png` }); };
const row = (page: Page, text: string) => page.locator("main table.t tbody tr", { hasText: text });
const cell = async (page: Page, text: string, label: string) => {
  const i = (await page.locator("main table.t thead th").allInnerTexts()).findIndex((h) => h.trim().startsWith(label));
  expect(i, `칸 ${label}`).toBeGreaterThanOrEqual(0);
  return row(page, text).locator("td").nth(i);
};

test("특이사항: 상태 칸과 확인 칸이 따로 · 확인 전 줄에는 [확인] · 창의 반 고르기 글", async ({ page }) => {
  await open(page, "incidents");
  await shot(page, "1_특이사항");
  // 한 칸에 하나: 상태와 [확인] 단추는 칸이 따로(원장님 12-29)
  await expect(await cell(page, "가상 글 하나", "상태")).toHaveText("확인함");
  await expect(await cell(page, "가상 글 하나", "확인")).toHaveText("");
  await expect(await cell(page, "가상 글 둘", "상태")).toHaveText("확인 전");
  const wait = await cell(page, "가상 글 둘", "확인");
  await expect(wait.getByRole("button", { name: /확인$/ })).toBeVisible();
  await page.locator(".head .btn.pri").click();
  await expect(page.locator("dialog[open] select").filter({ hasText: "가1반" }).locator("option").first()).toHaveText("반을 정하지 않음");
  await shot(page, "2_쓰기창");
});

test("요청·건의: 상태는 셋 · 답글 n개 · 거르기와 위 숫자", async ({ page }) => {
  await open(page, "requests");
  await shot(page, "3_요청");
  for (const [t, st] of [["하나", "답 기다림"], ["둘", "보는 중"], ["셋", "끝남"]]) await expect(await cell(page, `가상 요청 ${t}`, "상태")).toHaveText(st);
  await expect(await cell(page, "가상 요청 셋", "답글")).toHaveText("1개");
  await expect(await cell(page, "가상 요청 하나", "답글")).toHaveText("");
  await expect(page.locator(".kpi", { hasText: "끝나지 않음" })).toContainText("2건");
  await page.getByRole("combobox", { name: "상태" }).selectOption({ label: "끝나지 않은 요청" });
  await expect(page.locator("main table.t tbody tr")).toHaveCount(2);
});
