// 실전특강 걷기(답이 끊긴 뒤 다시 저장) — 서버에는 들어갔는데 답만 잃음 → 창에 쓴 글이 남음 → 고쳐서 다시 저장 → 하나만 → 새로 고침 → 다른 화면에도 하나.
//   257 회차 · 휴강 추가 · 296 특이사항 쓰기 · 고치기 · 297 요청 쓰기 · 고치기 · 답글. 쓰기 한 번의 여러 갈래(다른 분이 고침 · 창을 닫음)는 class_notes_resend 가 본다.
import { expect, type Page, test } from "@playwright/test";
import { type J, openAs, shooter } from "./daily_kit";
import { resetDb } from "./fixtures";
import { back, type Base, type Call, caller, day, fresh, goto, md, noDialog, OWNER, save, seedCourse, top, WS } from "./class_walk_kit";
import { lostReply } from "./save_walk_kit";

test.describe.configure({ mode: "default", timeout: 120_000 });
const shot = shooter("class_lost_walk");
let call: Call, S: Base;
const url = (p: string) => `/#/${WS}/class/${S.term}/${p}`;
const put = (page: Page) => top(page).locator(".df .btn.pri");
/** 누름 → 서버에는 들어가고 답만 끊김. 창은 남고 단추가 다시 눌림 */
async function lose(page: Page, action: string, press: () => Promise<void>): Promise<void> {
  const x = await lostReply(page, action);
  await press();
  await expect.poll(() => x.n, "서버까지 감").toBe(1);
  await expect(page.locator("dialog[open]"), "창이 남음").toHaveCount(1);
  await expect(put(page), "다시 누를 수 있음").toBeEnabled({ timeout: 15_000 });
}

test.beforeAll(async ({ playwright }) => {
  await resetDb();
  call = await caller(playwright);
  S = await seedCourse(call, { name: "가상 끊김과정", classes: ["가상일반", "가상이반"], subjects: [["대수", "수학"]], staff: ["가상갑쌤"], students: [["가상같은", "가상일반", "가상첫중"], ["가상같은", "가상일반", "가상둘중"]] });
});

test("296 특이사항: 답이 끊긴 뒤 학생 · 글을 고쳐 다시 → 한 줄 → 새로 고침 · 홈 → 고치기도 끊긴 뒤 다시 → 한 줄", async ({ page }) => {
  await openAs(page, OWNER, url("incidents"));
  const rows = page.locator("main table.t tbody tr"), list = async () => (await call("notesList", { course_id: S.course })).incidents as J[];
  await page.getByRole("button", { name: "+ 특이사항 쓰기" }).click();
  await top(page).getByLabel(/^반/).selectOption({ label: "가상일반" });
  await top(page).getByLabel(/^학생/).selectOption(S.stu["가상같은/가상첫중"]);
  await top(page).getByLabel("중요도").selectOption({ label: "긴급" });
  await top(page).getByLabel("내용").fill("가상 처음 글");
  await lose(page, "incidentSave", () => put(page).click());
  expect((await list()).map((x) => x.body), "서버에는 이미 있음").toEqual(["가상 처음 글"]);
  await expect(top(page).getByLabel("내용"), "쓴 글이 창에 남음").toHaveValue("가상 처음 글");
  await shot(page, "296_끊긴뒤_창");
  await top(page).getByLabel(/^학생/).selectOption(S.stu["가상같은/가상둘중"]); // 이름이 같은 다른 학생으로 바로잡음
  await top(page).getByLabel("내용").fill("가상 고쳐 다시\n둘째 줄");
  await put(page).click(); await noDialog(page);
  await expect(rows).toHaveCount(1);
  await fresh(page);
  await expect(rows).toHaveCount(1); await expect(rows).toContainText("둘째 줄"); await expect(rows).toContainText("가상둘중"); await expect(rows).not.toContainText("가상첫중");
  await goto(page, `/#/${WS}/home`);
  await expect(page.locator("main")).toContainText("특이사항");
  await back(page);
  // 고치기: 답이 끊긴 뒤 글을 더 고쳐 다시
  await rows.getByRole("button", { name: /고치기$/ }).click();
  await top(page).getByLabel("내용").fill("가상 둘째로 고침");
  await lose(page, "incidentSave", () => put(page).click());
  await expect(top(page).getByLabel("내용")).toHaveValue("가상 둘째로 고침");
  await top(page).getByLabel("내용").fill("가상 셋째로 고침");
  await put(page).click();
  await page.waitForTimeout(1200);
  console.log("[296 고치기 다시]", JSON.stringify(await page.locator("dialog[open]").allInnerTexts()).slice(0, 500), JSON.stringify((await list()).map((x) => [x.body, x.ver])));
  if (await page.locator("dialog[open]").count()) { await put(page).click(); } // 내 앞 저장을 지금 값으로 보여 준 뒤 한 번 더
  await noDialog(page);
  await fresh(page);
  await expect(rows).toHaveCount(1); await expect(rows).toContainText("가상 셋째로 고침");
  await shot(page, "296_다시저장뒤");
});

test("297 요청: 답이 끊긴 뒤 제목 · 분류를 고쳐 다시 → 한 줄 → 새로 고침 → 답글도 끊긴 뒤 다시 → 답글 하나", async ({ page }) => {
  await openAs(page, OWNER, url("requests"));
  const rows = page.locator("main table.t tbody tr"), list = async () => (await call("notesList", { course_id: S.course })).requests as J[];
  await page.getByRole("button", { name: "+ 요청 쓰기" }).click();
  await top(page).getByLabel("제목").fill("가상 처음 제목"); await top(page).getByLabel("내용").fill("가상 요청 내용");
  await lose(page, "requestSave", () => put(page).click());
  expect((await list()).map((x) => x.title)).toEqual(["가상 처음 제목"]);
  await expect(top(page).getByLabel("제목")).toHaveValue("가상 처음 제목"); await expect(top(page).getByLabel("내용")).toHaveValue("가상 요청 내용");
  await top(page).getByLabel("제목").fill("가상 고친 제목"); await top(page).getByLabel("분류").selectOption({ label: "물품" });
  await put(page).click(); await noDialog(page);
  await fresh(page);
  await expect(rows).toHaveCount(1); await expect(rows).toContainText("가상 고친 제목"); await expect(rows).toContainText("물품");
  // 답글과 상태: 답이 끊긴 뒤 그대로 다시 누름
  await rows.locator("a[data-req]").click();
  await top(page).getByLabel("답글").fill("가상 답글"); await top(page).getByLabel("상태").selectOption({ label: "보는 중" });
  await lose(page, "requestAnswer", () => put(page).click());
  await expect(top(page).getByLabel("답글"), "쓴 답글이 남음").toHaveValue("가상 답글");
  await shot(page, "297_답글_끊긴뒤");
  await put(page).click();
  await expect(top(page)).toContainText("답글 1개"); await expect(top(page).getByLabel("답글")).toHaveValue("");
  await page.keyboard.press("Escape"); await noDialog(page);
  await fresh(page);
  await expect(rows).toContainText("1개"); await expect(rows).toContainText("보는 중");
  expect((await list()).map((x) => [x.title, x.replies, x.status])).toEqual([["가상 고친 제목", 1, "review"]]);
  // 고치기
  await rows.locator("a[data-req]").click(); await top(page).getByRole("button", { name: "고치기", exact: true }).click();
  await top(page).getByLabel("제목").fill("가상 셋째 제목");
  const x = await lostReply(page, "requestSave"); await put(page).click(); await expect.poll(() => x.n).toBe(1); await expect(put(page)).toBeEnabled({ timeout: 15_000 });
  await page.waitForTimeout(800);
  console.log("[297 고치기 끊긴 뒤]", await page.locator("dialog[open]").count(), JSON.stringify(await top(page).innerText()).slice(0, 300));
  if (await top(page).getByLabel("제목").count()) { await put(page).click(); await page.waitForTimeout(1000); }
  while (await page.locator("dialog[open]").count()) { await page.keyboard.press("Escape"); await page.waitForTimeout(300); }
  await fresh(page);
  await expect(rows).toHaveCount(1); await expect(rows).toContainText("가상 셋째 제목");
});

test("257 회차 · 휴강: 답이 끊긴 뒤 날짜 · 시각을 고쳐 다시 → 하나 → 새로 고침 · 달력에도 하나 → 고치기도 끊긴 뒤 다시", async ({ page }) => {
  await openAs(page, OWNER, url("detail"));
  const ses = async () => ((await call("classTerm", { term_id: S.term })).sessions as J[]).map((x) => [x.kind, x.on_date, x.start_t]).sort();
  const row = (d: string) => page.locator("table.g.tt tbody tr").filter({ hasText: new RegExp(`${d}|(?<!\\d)${md(d)}(?!\\d)`) });
  const A = day(8), B = day(9), H = day(15), H2 = day(16);
  await page.getByRole("button", { name: "+ 회차 추가" }).click();
  await top(page).getByLabel("날짜").fill(A); await top(page).getByLabel(/^시작/).fill("10:00"); await top(page).getByLabel(/^끝/).fill("12:00"); await top(page).getByLabel("주차").fill("1주차");
  await lose(page, "sessionSave", () => save(page).click());
  expect(await ses(), "서버에는 이미 있음").toEqual([["class", A, "10:00"]]);
  await expect(top(page).getByLabel("날짜")).toHaveValue(A);
  await top(page).getByLabel("날짜").fill(B); await top(page).getByLabel(/^시작/).fill("14:00"); await top(page).getByLabel(/^끝/).fill("16:00");
  await shot(page, "257_끊긴뒤_고침");
  await save(page).click(); await noDialog(page);
  expect(await ses(), "앞 날짜에 남지 않음").toEqual([["class", B, "14:00"]]);
  await fresh(page);
  await expect(row(A)).toHaveCount(0); await expect(row(B)).toHaveCount(1); await expect(row(B)).toContainText("14:00~16:00");
  // 고치기: 시각만
  await row(B).getByRole("button", { name: /날짜·시간 고치기/ }).click();
  await top(page).getByLabel(/^시작/).fill("15:00"); await top(page).getByLabel(/^끝/).fill("17:00");
  await lose(page, "sessionSave", () => save(page).click());
  expect(await ses(), "서버에는 이미 있음").toEqual([["class", B, "15:00"]]);
  // 그대로 다시: 앞 저장이 이미 들어가 줄이 바뀌어 있음 → 창이 지금 값(내가 쓴 값)을 보이고, 한 번 더 눌러야 닫힌다(말이 '다른 분이 먼저'인 것은 보고서에 흠으로 적음)
  await save(page).click();
  await expect(top(page).getByTestId("tt-clash")).toContainText("15:00~17:00");
  await shot(page, "257_고치기_끊긴뒤_다시");
  await save(page).click(); await noDialog(page);
  expect(await ses()).toEqual([["class", B, "15:00"]]);
  // 휴강 추가
  await page.getByRole("button", { name: "+ 휴강 추가" }).click();
  await top(page).getByLabel("날짜").first().fill(H); await top(page).getByLabel(/사유/).fill("가상 휴원");
  await lose(page, "sessionSave", () => put(page).click());
  await top(page).getByLabel("날짜").first().fill(H2);
  await put(page).click(); await noDialog(page);
  await fresh(page);
  expect(await ses(), "휴강도 하나").toEqual([["class", B, "15:00"], ["holiday", H2, ""]].map((x) => x[0] === "holiday" ? [x[0], x[1], expect.anything()] : x));
  await expect(row(H)).toHaveCount(0); await expect(row(H2)).toContainText("가상 휴원");
  for (const [d, kind, n] of [[B, "class", 1], [H2, "holiday", 1], [H, "holiday", 0]] as const) { // 다른 화면: 달력
    await goto(page, url(`calendar/${d.slice(0, 7)}`));
    await expect(page.locator(`.cal-day[data-date="${d}"]`).first()).toBeVisible();
    console.log("[257 달력]", d, JSON.stringify(await page.locator(`.cal-day[data-date="${d}"]`).first().innerText()));
    await expect(page.locator(`.cal-day[data-date="${d}"]`).first().getByText(kind === "class" ? "15:00" : "가상 휴원")).toHaveCount(n);
  }
  await shot(page, "257_달력");
});
