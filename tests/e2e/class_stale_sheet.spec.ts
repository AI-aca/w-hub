// 주간 기록 한 주를 본 뒤 반편성에서 학생 상태를 바꾸고 같은 주로 돌아오면 새로 고치지 않아도 바뀐 명단이 나오는지. 자료는 모두 가상.
import { expect, type Page, test } from "@playwright/test";
import { type J, openAs, shooter } from "./daily_kit";
import { resetDb } from "./fixtures";
import { type Base, type Call, caller, day, goto, noDialog, OWNER, seedCourse, top, WS } from "./class_walk_kit";

test.describe.configure({ mode: "default", timeout: 90_000 });
const shot = shooter("class_stale_sheet");
let call: Call, S: Base, ses = 0;
const url = (p: string) => `/#/${WS}/class/${S.term}/${p}`;

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(90_000); // 준비에도 걸음과 같은 시간(가상 자료를 하나씩 저장함)
  await resetDb();
  call = await caller(playwright);
  S = await seedCourse(call, { name: "가상 돌아오기", term: [day(-60), day(60)], classes: ["가상일반", "가상이반"], subjects: [["대수", "수학"]], students: [["가상떠남", "가상일반"], ["가상바꿈", "가상일반"], ["가상쉼", "가상일반"], ["가상남음", "가상일반"]] });
  await call("sessionSave", { term_id: S.term, on_date: day(-3), start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: ["가상일반", "가상이반"].map((k) => ({ class_id: S.cls[k], subject_id: S.sub.대수 })) });
  ses = ((await call("classTerm", { term_id: S.term })).sessions as J[])[0].id;
});
const sheet = async (page: Page, k = "가상일반") => { await goto(page, url(`week/now/${S.cls[k]}/${S.sub.대수}/s${ses}`)); await expect(page.locator("main")).toContainText("가상남음"); };
const kid = (page: Page, n: string) => page.locator("main tbody tr").filter({ hasText: n });
const roster = async (page: Page) => { await goto(page, url("roster")); await expect(page.getByRole("table", { name: "학생·반편성 표" })).toBeVisible(); return (n: string) => page.getByRole("table", { name: "학생·반편성 표" }).locator("tbody tr").filter({ hasText: n }); };

test("그만둠: 본 주로 돌아오면 바로 빠짐 → 그만둔 날을 뒤로 고치면 다시 나옴", async ({ page }) => {
  await openAs(page, OWNER, url("roster"));
  await sheet(page); await expect(kid(page, "가상떠남")).toHaveCount(1);
  let r = await roster(page);
  await r("가상떠남").getByRole("button", { name: /그만둠$/ }).click();
  await top(page).getByLabel("그만둔 날").fill(day(-5));
  await top(page).getByRole("button", { name: "그만둠", exact: true }).click(); await noDialog(page);
  await sheet(page);
  await shot(page, "그만둔뒤");
  await expect.soft(kid(page, "가상떠남"), "그만둔 날 뒤의 수업").toHaveCount(0);
  await page.reload(); await expect(page.locator("main")).toContainText("가상남음"); await expect(kid(page, "가상떠남"), "새로 고치면 빠짐").toHaveCount(0);
  r = await roster(page);
  await page.getByLabel("그만둔 학생도 보기").check();
  await r("가상떠남").getByRole("button", { name: /그만둔 날 고치기$/ }).click();
  await top(page).getByLabel("그만둔 날").fill(day(-1)); await top(page).getByRole("button", { name: "저장", exact: true }).click(); await noDialog(page);
  await sheet(page);
  await shot(page, "날짜고친뒤");
  await expect.soft(kid(page, "가상떠남"), "그만두기 전 수업").toHaveCount(1);
  await page.reload(); await expect(page.locator("main")).toContainText("가상남음"); await expect(kid(page, "가상떠남"), "새로 고치면 나옴").toHaveCount(1);
});

test("반 옮기기: 본 주로 돌아오면 앞 반 표에서 빠짐", async ({ page }) => {
  await openAs(page, OWNER, url("roster"));
  await sheet(page); await expect(kid(page, "가상바꿈")).toHaveCount(1);
  const r = await roster(page);
  await r("가상바꿈").getByRole("button", { name: /^반 옮기기·쉬기/ }).click();
  await top(page).getByLabel("옮길 반").selectOption({ label: "가상이반" }); await top(page).getByLabel("옮긴 날").fill(day(-5));
  await top(page).getByRole("radiogroup", { name: "까닭" }).getByLabel("하락").check();
  await top(page).getByRole("button", { name: "옮기기", exact: true }).click(); await noDialog(page);
  await sheet(page);
  await shot(page, "옮긴뒤");
  await expect.soft(kid(page, "가상바꿈")).toHaveCount(0);
  await page.reload(); await expect(page.locator("main")).toContainText("가상남음"); await expect(kid(page, "가상바꿈"), "새로 고치면 빠짐").toHaveCount(0);
});
