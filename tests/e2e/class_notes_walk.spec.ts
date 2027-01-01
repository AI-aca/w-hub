// 실전특강 걷기(특이사항 · 요청) — 넣기 → 저장 → 새로 고침 뒤 그대로 → 다른 화면에 같은 값 → 고치기 → 확인 · 끝냄을 화면으로 끝까지(두 화면 모두 지우는 단추가 없음).
//   296 특이사항 쓰기 · 고치기 · 확인 · 297 요청 쓰기 · 고치기 · 답글 · 상태
import { expect, type Page, test } from "@playwright/test";
import { type J, openAs, shooter } from "./daily_kit";
import { resetDb } from "./fixtures";
import { answer, back, type Base, type Call, caller, day, fresh, goto, noDialog, OWNER, seedCourse, slow, top, WS } from "./class_walk_kit";

test.describe.configure({ mode: "serial", timeout: 120_000 });
const shot = shooter("class_notes_walk");
let call: Call, S: Base;
const url = (p: string) => `/#/${WS}/class/${S.term}/${p}`;
const toasts = (page: Page) => page.locator("#toasts");

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(120_000); // 준비에도 걸음과 같은 시간(가상 자료를 하나씩 저장함)
  await resetDb();
  call = await caller(playwright);
  S = await seedCourse(call, { name: "가상 알림과정", classes: ["가상일반", "가상이반"], subjects: [["대수", "수학"]], students: [["가상같은", "가상일반", "가상첫중"], ["가상같은", "가상일반", "가상둘중"], ["가상다른", "가상이반"]] });
});

test("296 특이사항: 내용 빈칸 · 이름이 같은 둘 가운데 고름 · 반을 바꾸면 학생이 비워짐 · 두 번 누름 → 새로 고침 · 홈 → 고치기 → 확인", async ({ page }) => {
  await openAs(page, OWNER, url("incidents"));
  const rows = page.locator("main table.t tbody tr"), add = page.getByRole("button", { name: "+ 특이사항 쓰기" }), put = () => top(page).locator(".df .btn.pri");
  await add.click();
  await put().click();
  await expect(top(page).getByRole("alert")).toContainText("내용을 입력하세요");
  await top(page).getByLabel("내용").fill("가상 첫 줄\n둘째 줄"); // 내용부터
  await top(page).getByLabel(/^반/).selectOption({ label: "가상일반" });
  const st = top(page).getByLabel(/^학생/), names = (await st.locator("option").allTextContents()).map((t) => t.trim());
  console.log("[296 학생]", JSON.stringify(names));
  expect(new Set(names).size, "이름이 같은 둘이 구별됨").toBe(3);
  await st.selectOption(S.stu["가상같은/가상둘중"]);
  await top(page).getByLabel(/^반/).selectOption({ label: "가상이반" }); // 반을 잘못 골랐다가
  await expect(st).toHaveValue("");
  await top(page).getByLabel(/^반/).selectOption({ label: "가상일반" });
  await st.selectOption(S.stu["가상같은/가상둘중"]);
  await top(page).getByLabel("중요도").selectOption({ label: "긴급" });
  await top(page).getByLabel("분류").selectOption({ label: "건강·안전" });
  await top(page).getByLabel("날짜").fill(day(-1));
  await shot(page, "296_쓰기창");
  const q = await slow(page, "incidentSave");
  await put().dblclick(); await noDialog(page);
  expect(q.sent.length).toBe(1);
  q.off();
  await add.click(); // 같은 글 하나 더(반 · 학생 없이)
  await expect(top(page).getByLabel("내용"), "앞 글이 남지 않음").toHaveValue("");
  await top(page).getByLabel("내용").fill("0"); await put().click(); await noDialog(page);
  await fresh(page);
  await expect(rows).toHaveCount(2);
  const r = rows.filter({ hasText: "가상 첫 줄" });
  for (const t of [day(-1), "건강·안전", "긴급", "가상일반", "가상같은", "가상둘중", "둘째 줄"]) await expect(r).toContainText(t);
  await expect(r).not.toContainText("가상첫중");
  await page.getByLabel("중요도").selectOption({ label: "긴급만" });
  await expect(rows).toHaveCount(1);
  await page.getByLabel("중요도").selectOption({ label: "모든 중요도" });
  await page.getByLabel("반", { exact: true }).selectOption({ label: "가상이반" });
  await expect(page.locator("main")).not.toContainText("가상 첫 줄");
  await page.getByLabel("반", { exact: true }).selectOption({ label: "모든 반" });
  // 다른 화면: 홈의 할 일에 긴급 특이사항
  await goto(page, `/#/${WS}/home`);
  console.log("[296 홈]", JSON.stringify((await page.locator("main").innerText()).split("\n").filter((t) => /특이|가상/.test(t)).slice(0, 8)));
  await expect(page.locator("main")).toContainText("특이사항");
  await back(page);
  // 고치기 → 새로 고침
  await r.getByRole("button", { name: /고치기$/ }).click();
  await expect(top(page).getByLabel(/^학생/)).toHaveValue(S.stu["가상같은/가상둘중"]);
  await top(page).getByLabel("내용").fill("가상 고친 글"); await top(page).getByLabel(/^학생/).selectOption(S.stu["가상같은/가상첫중"]);
  await put().click(); await noDialog(page);
  await fresh(page);
  const r2 = rows.filter({ hasText: "가상 고친 글" });
  await expect(r2).toContainText("가상첫중"); await expect(rows.filter({ hasText: "가상 첫 줄" })).toHaveCount(0);
  // 확인
  await r2.getByRole("button", { name: /확인$/ }).click();
  await expect(toasts(page)).toContainText("확인했습니다");
  await fresh(page);
  await expect(r2.getByRole("button", { name: /확인$/ })).toHaveCount(0);
  await page.getByLabel("상태").selectOption({ label: "확인 전" });
  await expect(rows).toHaveCount(1); await expect(rows).toContainText("0");
  await page.getByLabel("상태").selectOption({ label: "모든 상태" });
  await shot(page, "296_표");
  const d = (await call("notesList", { course_id: S.course }).catch(() => ({}))) as J;
  console.log("[296 서버]", JSON.stringify(d).slice(0, 300));
});

test("297 요청: 제목 빈칸 · 두 번 누름 · 같은 제목 둘 → 새로 고침 → 고치기 → 답글 이어 쓰기 · 빈 답글로 상태만 → 끝남", async ({ page }) => {
  await openAs(page, OWNER, url("requests"));
  const rows = page.locator("main table.t tbody tr"), add = page.getByRole("button", { name: "+ 요청 쓰기" }), put = () => top(page).locator(".df .btn.pri");
  await add.click();
  await put().click();
  await expect(top(page).getByRole("alert")).toContainText("제목을 입력하세요");
  await top(page).getByLabel("내용").fill("가상 내용 첫 줄\n둘째 줄");
  await top(page).getByLabel("제목").fill("가상 교재 요청");
  await top(page).getByLabel("분류").selectOption({ label: "물품" });
  const q = await slow(page, "requestSave");
  await put().dblclick(); await noDialog(page);
  expect(q.sent.length).toBe(1);
  q.off();
  await add.click(); await top(page).getByLabel("제목").fill("가상 교재 요청"); await put().click(); await noDialog(page); // 같은 제목(내용 없음)
  await fresh(page);
  await expect(rows).toHaveCount(2);
  const withBody = async () => { for (const i of [0, 1]) { await rows.nth(i).locator("a[data-req]").click(); await expect(top(page).getByLabel("상태")).toBeVisible(); if ((await top(page).innerText()).includes("가상 내용 첫 줄")) return i; await page.keyboard.press("Escape"); await noDialog(page); } return -1; };
  expect(await withBody(), "내용이 든 요청이 있음").toBeGreaterThanOrEqual(0);
  await expect(top(page)).toContainText("둘째 줄"); await expect(top(page)).toContainText("물품");
  await top(page).getByRole("button", { name: "고치기", exact: true }).click();
  await top(page).getByLabel("제목").fill("가상 교재 두 권"); await put().click();
  await expect(page.locator("dialog[open]")).toHaveCount(1);
  await expect(top(page)).toContainText("가상 교재 두 권");
  // 답글: 저장이 끝나기 전에 또 누름 → 하나, 상태만 바꾸는 저장
  const q2 = await slow(page, "requestAnswer");
  await top(page).getByLabel("답글").fill("가상 답글 하나"); await top(page).getByLabel("상태").selectOption({ label: "보는 중" });
  await put().dblclick();
  await expect(page.locator("dialog[open]").first()).toContainText("답글 1개", { timeout: 15_000 });
  await page.waitForTimeout(900); // 늦게 뜨는 물음도 놓치지 않게
  console.log("[297 두 번 누른 뒤 열린 창]", JSON.stringify(await page.locator("dialog[open]").evaluateAll((L) => L.map((x) => x.getAttribute("aria-label")))));
  await expect(page.locator("dialog[open]"), "저장 중에 또 눌러도 '닫을까요?'가 남지 않음").toHaveCount(1);
  console.log("[297 답글 보냄]", q2.sent.length, JSON.stringify(q2.sent.map((x) => [x.status, x.body ?? x.reply])));
  q2.off();
  await expect(top(page)).toContainText("답글 1개");
  await top(page).getByLabel("답글").fill("가상 답글 둘"); await put().click();
  await expect(top(page)).toContainText("답글 2개");
  await top(page).getByLabel("상태").selectOption({ label: "끝남" }); await put().click(); // 빈 답글
  await expect(top(page).locator(".note .chip")).toHaveText("끝남");
  await expect(top(page)).toContainText("답글 2개");
  await shot(page, "297_답글창");
  await page.keyboard.press("Escape"); await noDialog(page);
  await fresh(page);
  const r = rows.filter({ hasText: "가상 교재 두 권" });
  await expect(r).toContainText("끝남"); await expect(r).toContainText("2개");
  await expect(rows.filter({ hasText: "가상 교재 요청" })).toHaveCount(1);
  await page.getByLabel("상태").selectOption({ label: "끝나지 않은 요청" });
  await expect(rows).toHaveCount(1); await expect(rows).toContainText("답 기다림");
  await page.getByLabel("상태").selectOption({ label: "모든 상태" });
  await r.locator("a[data-req]").click();
  await expect(top(page)).toContainText("가상 답글 하나"); await expect(top(page)).toContainText("가상 답글 둘");
  await expect(top(page).getByRole("button", { name: "고치기", exact: true }), "끝난 요청은 못 고침").toHaveCount(0);
  await shot(page, "297_끝남");
});
