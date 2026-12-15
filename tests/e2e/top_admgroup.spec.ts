// 위 띠 입시 묶음(뼈대 확정 1절, 항목 117 PR 1): 작업공간 A = 홈 · 학생 · 모의고사 · 내신 · 실전특강 · 〔입시: 생기부 · 자소서 · 면접 · 지원·합격〕 · 관리.
//   넷은 한 상자(옅은 바탕·가는 테두리·맨 앞 작은 이름표 '입시'). 1440·1280·1024 는 한 줄에 다 보임(밀지 않음).
//   휴대폰(390)은 '입시' 한 칸 → 누르면 마지막에 쓴 입시 메뉴가 열리고 아래에 네 칸 줄. 작업공간 B 도 같은 묶음 모양이고 각 메뉴가 열린다.
//   옛 주소 보내기는 shell.spec 의 옛 주소 시험. 자료는 시험 DB(영역 켜기만). 사진은 SHOTS_DIR/top_admgroup.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/top_admgroup`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png` }); };
/** 위 띠에 보이는 메뉴 글자(차례대로, 묶음 이름표 포함) */
const barText = (page: Page) => page.evaluate(() => [...document.querySelectorAll(".top .menu > a, .top .menu .mgrp > *")]
  .filter((e) => (e as HTMLElement).offsetParent !== null).map((e) => e.textContent!.trim()));
/** 메뉴 칸 밖으로 나가 밀어야 보이는 메뉴 */
const hidden = (page: Page) => page.evaluate(() => {
  const m = document.querySelector(".top .menu")!.getBoundingClientRect();
  return [...document.querySelectorAll(".top .menu a")].filter((a) => (a as HTMLElement).offsetParent !== null)
    .filter((a) => { const b = a.getBoundingClientRect(); return b.right > m.right + 1 || b.left < m.left - 1; }).map((a) => a.textContent);
});
const idle = async (page: Page) => {
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByText("불러오는 중")).toHaveCount(0, { timeout: 15_000 });
};

test("작업공간 A: 입시 넷이 한 상자 · 차례 · 누르면 그 메뉴 · 1440·1280·1024 한 줄", async ({ page }) => {
  test.setTimeout(120_000);
  sql(`update core.workspace_areas set ready = true where workspace_id in ('weiz','yonsei')`); // 시험 DB 만(끝에 resetDb)
  await prepare(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/record");
  await idle(page);
  expect(await barText(page)).toEqual(["홈", "학생", "모의고사", "내신", "실전특강", "입시", "생기부", "자소서", "면접", "지원·합격", "관리"]);
  const grp = page.locator(".top .menu .mgrp");
  await expect(grp).toHaveAttribute("aria-label", "입시");
  // 상자: 바탕·테두리가 있다(띠 바탕과 다름)
  const box = await grp.evaluate((e) => { const s = getComputedStyle(e); return [s.backgroundColor !== "rgba(0, 0, 0, 0)", s.borderTopWidth]; });
  expect(box).toEqual([true, "1px"]);
  await expect(grp.getByRole("link", { name: "생기부" })).toHaveAttribute("aria-current", "page");
  for (const [name, key, h1] of [["자소서", "essay", "자소서"], ["면접", "interview", "예상질문·답변"], ["지원·합격", "apply", "합격·링크"], ["생기부", "record", "생기부 진단"]]) {
    await grp.getByRole("link", { name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`#/weiz/${key}(\\?.*)?$`));
    await idle(page);
    await expect(grp.getByRole("link", { name, exact: true })).toHaveAttribute("aria-current", "page");
    await expect(page.locator(".head h1")).toHaveText(h1);
    await expect(page.locator(".side a.item.on")).toContainText(h1);
  }
  for (const w of [1440, 1280, 1024]) {
    await page.setViewportSize({ width: w, height: 860 });
    await page.waitForTimeout(250);
    expect.soft(await hidden(page), `${w}: 위 띠 메뉴가 밀지 않아도 모두 보임`).toEqual([]);
    expect.soft(await page.locator(".top .menu").evaluate((e) => e.scrollWidth <= e.clientWidth + 1), `${w}: 메뉴 줄을 밀 것 없음`).toBe(true);
    await shot(page, `A_위띠_${w}`);
  }
});

test("휴대폰 390: '입시' 한 칸 → 마지막에 쓴 입시 메뉴 + 아래 네 칸 줄, 입시 밖에서는 줄 없음", async ({ page }) => {
  await prepare(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/home");
  await expect(page.locator(".head h1")).toBeVisible();
  expect(await page.evaluate(() => [...document.querySelectorAll(".top .menu a")].filter((a) => (a as HTMLElement).offsetParent !== null).map((a) => a.textContent!.trim())))
    .toEqual(["홈", "학생", "모의고사", "내신", "실전특강", "입시", "관리"]);
  await expect(page.locator(".top .msub")).toHaveCount(0);
  expect.soft(await hidden(page), "390: 일곱 칸이 밀지 않아도 보임").toEqual([]);
  await page.locator(".top .menu").getByRole("link", { name: "입시", exact: true }).click();
  await expect(page).toHaveURL(/#\/weiz\/record(\?.*)?$/);
  const sub = page.locator(".top .msub");
  await expect(sub.getByRole("link")).toHaveText(["생기부", "자소서", "면접", "지원·합격"]);
  await idle(page);
  // 몸통은 띠(두 줄 + 네 칸 줄) 바로 아래에서 시작 — 네 칸 줄이 본문을 가리지 않음
  const gap = await page.evaluate(() => Math.round(document.querySelector(".body")!.getBoundingClientRect().top - document.querySelector(".top")!.getBoundingClientRect().bottom));
  expect(gap).toBe(0);
  await shot(page, "A_위띠_390_생기부");
  await sub.getByRole("link", { name: "면접" }).click();
  await expect(page).toHaveURL(/#\/weiz\/interview(\?.*)?$/);
  await expect(sub.getByRole("link", { name: "면접" })).toHaveAttribute("aria-current", "page");
  await idle(page);
  await shot(page, "A_위띠_390_면접");
  await page.locator(".top .menu").getByRole("link", { name: "홈", exact: true }).click();
  await expect(page.locator(".top .msub")).toHaveCount(0);
  await page.locator(".top .menu").getByRole("link", { name: "입시", exact: true }).click();
  await expect(page, "마지막에 쓴 입시 메뉴(면접)가 열림").toHaveURL(/#\/weiz\/interview(\?.*)?$/);
});

test("작업공간 B: 같은 묶음 모양 · 네 메뉴가 열림(안쪽 화면은 다음 차례)", async ({ page }) => {
  test.setTimeout(90_000);
  await prepare(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/yonsei/record");
  await idle(page);
  const t = await barText(page);
  expect(t.slice(t.indexOf("입시"))).toEqual(["입시", "생기부", "자소서", "면접", "지원·합격", "관리"]);
  expect(t).toContain("일일보고");
  for (const key of ["record", "essay", "interview", "apply"]) {
    await page.goto(`/#/yonsei/${key}`);
    await idle(page);
    await expect(page.locator(".head h1")).toBeVisible();
    await expect(page.getByTestId("denied")).toHaveCount(0);
  }
  await page.goto("/#/yonsei/interview/mock");
  await idle(page);
  await expect(page.locator(".side a.item.on")).toContainText("모의면접 일정");
  await shot(page, "B_위띠_1440");
});

test("끝: 시험 DB 영역 다시 처음 상태로", () => {
  resetDb();
});
