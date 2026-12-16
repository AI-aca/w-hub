// 모의고사·내신·실전특강 둘러보기(항목 117, 처음 보는 선생님 눈) 고침 넷 — 가상 자료(사용 안내 시험 seed, 작업공간·센터 가명)
//   1 모의고사 설정 끝에 '다음 할 일' → 성적 입력(+ 학생 넣기)으로 이어짐
//   2 기출 시험 목록: 학교를 고르기 전에는 목록이 센터 전체 → 범위 칸도 '센터 전체 학교'(앞 둘은 고를 수 없음), 학교를 고르면 '고른 학교·학년'
//   3·4 학생·반편성의 반 칸(1440·390) · 성적 입력의 출결 칸(390)이 글자를 자르지 않을 만큼 넓음
import { expect, test, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { NS, OWNER, seed, WS } from "./guide_steps";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);

test("준비: 가상 자료", async ({ request }) => {
  test.setTimeout(180_000);
  await seed(request);
});

const open = async (page: Page, path: string) => { await prepare(page); await page.goto("/"); await loginAs(page, OWNER.email, OWNER.name); await page.goto(path); };
const calm = (page: Page) => expect(page.locator("main .loading, main.main[aria-busy=true]")).toHaveCount(0, { timeout: 15_000 });
/** 고르기 칸에 지금 보이는 글자가 칸 안에 다 들어가는지(화살표 자리 24px 빼고) */
const fits = (sel: Locator) => sel.evaluate((el: HTMLSelectElement) => {
  const s = getComputedStyle(el), c = document.createElement("canvas").getContext("2d")!;
  c.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
  const text = el.selectedOptions[0]?.textContent ?? "";
  return { text, need: Math.ceil(c.measureText(text).width) + 24, have: Math.floor(el.clientWidth) };
});

test("1 모의고사 설정 끝의 '다음 할 일' → 성적 입력에서 학생 넣기", async ({ page }) => {
  await open(page, `/#/${WS}/mock`);
  await page.locator("aside.side").getByRole("link", { name: "모의고사 설정", exact: true }).click();
  await expect(page.locator("main h1")).toHaveText("모의고사 설정");
  const next = page.locator("main p.note", { hasText: "다음 할 일" });
  await expect(next).toBeVisible();
  await next.getByRole("link", { name: "성적 입력", exact: true }).click();
  await expect(page.locator("main h1")).toHaveText("성적 입력");
  await expect(page.getByRole("button", { name: "+ 학생 넣기" })).toBeVisible();
});

test("2 기출 시험 목록: 학교를 고르기 전에는 범위 칸이 '센터 전체 학교'(보이는 목록과 같음), 고르면 '고른 학교·학년'", async ({ page }) => {
  await open(page, `/#/${WS}/naesin/qlist`);
  await calm(page);
  const scope = page.getByLabel("범위", { exact: true });
  await expect(scope).toHaveValue("all");
  await expect(scope.locator("option[value=school]")).toBeDisabled();
  await expect(scope.locator("option[value=school_all]")).toBeDisabled();
  await expect(page.locator("main table tbody tr")).toHaveCount(1); // 가상중 2학년 1학기 중간(학교를 안 골라도 보임)
  await page.locator(".head .cond select").filter({ has: page.locator("option", { hasText: NS.m1 }) }).first().selectOption({ label: NS.m1 });
  await expect(scope).toHaveValue("school");
  await expect(scope.locator("option[value=school]")).toBeEnabled();
});

test("3·4 학생·반편성 반 칸(1440·390) · 성적 입력 출결 칸(390)이 글자를 자르지 않음", async ({ page }) => {
  await open(page, `/#/${WS}/class`);
  await calm(page);
  await page.locator("aside.side").getByRole("link", { name: "학생·반편성", exact: true }).click();
  await expect(page.locator("main h1")).toHaveText("학생·반편성");
  const roster = page.url();
  // 1440: 칸이 글자 폭보다 좁아져 반 이름이 잘려 보이던 곳
  const c0 = await fits(page.getByLabel(/ 반$/).first());
  expect(c0.need, `1440 반 칸 '${c0.text}'`).toBeLessThanOrEqual(c0.have);
  await page.locator("aside.side").getByRole("link", { name: "성적 입력", exact: true }).click();
  await expect(page.locator("main h1")).toHaveText("성적 입력");
  const input = page.url();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(roster); await calm(page);
  const cls = page.getByLabel(/ 반$/).first();
  await expect(cls).toBeVisible();
  const a = await fits(cls);
  expect(a.need, `반 칸 '${a.text}'`).toBeLessThanOrEqual(a.have);
  await page.goto(input); await calm(page);
  const att = page.locator("main table select").first();
  await expect(att).toBeVisible();
  const b = await fits(att);
  expect(b.text).toBe("출석");
  expect(b.need, `출결 칸 '${b.text}'`).toBeLessThanOrEqual(b.have);
});
