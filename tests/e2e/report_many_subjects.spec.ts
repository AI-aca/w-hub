// 과목이 많은 학기의 리포트 종이: 열 과목까지는 성적표가 한 표, 열한 과목부터는 나머지 과목 · 합계 줄을 다음 쪽 표로 잇는다(원장님 승인 12-29). 학기 리포트와 모의고사만 리포트 둘 다 · 화면과 인쇄. 자료는 모두 가상.
import { mkdirSync } from "node:fs";
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { seedPaper, sheets } from "./report_page_kit";
import { seedReport } from "./report_seed";

const expect = baseExpect.configure({ timeout: 45_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/report_many_subjects`, KID = { rec: "가상과목많음" };
mkdirSync(OUT, { recursive: true });
const MATH = ["대수", "기하", "조합", "정수", "확률", "논리"], SCI = ["물리", "화학", "생명과학", "지구과학", "통합과학", "융합과학"];

/** 한 리포트를 화면 · 인쇄로 열어 쪽마다 넘침 없음 · 표가 옆으로 나가지 않음 · 과목 줄이 빠지거나 겹치지 않음을 본다 */
async function look(page: Page, path: string, tag: string, names: string[], pages: number, split: number[]): Promise<void> {
  await page.goto(path);
  await page.getByRole("table", { name: "학생 리포트 목록" }).getByRole("button", { name: `${KID.rec} 리포트 보기`, exact: true }).click();
  const v = page.getByRole("dialog", { name: "학생 리포트" });
  await expect(v.locator(".rp-kpi")).toBeVisible();
  await expect(v.locator(".rp-page")).toHaveCount(pages);
  await page.waitForTimeout(500);
  for (let i = 1; i < pages; i++) await v.locator(".rp-page").nth(i).screenshot({ path: `${OUT}/${tag}_${i + 1}쪽.png` });
  const small = await v.locator(".rp-page table.rk :is(td, th)").evaluateAll((L) => Math.min(...L.map((e) => parseFloat(getComputedStyle(e).fontSize))));
  const bars = await v.locator(".rp-card.fill svg").evaluateAll((L) => L.map((e) => Math.round(e.getBoundingClientRect().height)));
  await page.evaluate(() => { window.print = () => {}; });
  const seen = async (where: string, root: ReturnType<Page["locator"]>) => {
    const L = await sheets(root), wide = await root.locator(".rp-page").evaluateAll((P) => P.map((p) => { const b = p.querySelector(".paper-b")!.getBoundingClientRect().right; return Math.max(0, ...[...p.querySelectorAll("table, svg")].map((t) => Math.round(t.getBoundingClientRect().right - b))); }));
    console.log(tag, where, JSON.stringify(L), "옆", JSON.stringify(wide), "그림", JSON.stringify(bars), "글자", small);
    expect.soft(L.map((x) => [x.spill, x.foot >= 0]), `${tag} ${where}: 넘친 높이 0 · 꼬리와 겹치지 않음`).toEqual(Array.from({ length: pages }, () => [0, true]));
    expect.soft(wide, `${tag} ${where}: 옆으로 나간 길이`).toEqual(Array.from({ length: pages }, () => 0));
    const T = await root.locator("table.rk").evaluateAll((P) => P.map((t) => [...t.querySelectorAll("tbody tr:not(.sumr) td:first-child")].map((x) => x.textContent!.trim())));
    expect.soft(T.map((x) => x.length), `${tag} ${where}: 표마다 과목 수`).toEqual(split);
    expect.soft(T.flat().sort(), `${tag} ${where}: 과목이 빠지거나 겹치지 않음`).toEqual([...names].sort());
    expect.soft(await root.locator("table.rk tr.cv").count(), `${tag} ${where}: 환산 총점 줄 하나`).toBe(1);
  };
  await seen("화면", v);
  for (const h of bars) expect.soft(h, `${tag}: 과목별 성취 그림이 읽힐 높이`).toBeGreaterThanOrEqual(120);
  expect.soft(small, `${tag}: 성적표의 가장 작은 글자`).toBeGreaterThanOrEqual(10);
  await v.getByRole("button", { name: "인쇄", exact: true }).click();
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("#paper-print .rp-page")).toHaveCount(pages);
  await seen("인쇄", page.locator("#paper-print"));
  await expect(page.locator("body")).toHaveClass(/pr-paper/); // 종이는 한 프레임 먼저 붙는다 — 인쇄 모양을 입은 뒤(끝을 기다리는 중)에 끝을 알림
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => dispatchEvent(new Event("afterprint")));
  await page.keyboard.press("Escape");
}

for (const n of [8, 10, 11, 12]) {
  test(`${n}과목: 학기 리포트 · 모의고사만 리포트가 쪽마다 들어감${n > 10 ? " · 열한째 과목부터 다음 쪽 표" : ""}`, async ({ page, request }) => {
    test.setTimeout(240_000);
    resetDb();
    const math = MATH.slice(0, Math.floor(n / 2)), sci = SCI.slice(0, Math.ceil(n / 2)), more = n > 10 ? 1 : 0, split = more ? [10, n - 10] : [n];
    const owner = await token(request, "owner@test.kr", "원장"), call = (a: string, b: J = {}) => apiCall(request, a, b, owner, "weiz");
    const S = await seedPaper(call, math, sci, KID), at = (no: number) => `/#/weiz/class/${S.term}/report/${S.cls}/${no}`;
    await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/report`, 60_000);
    await look(page, at(await seedReport(call, S.term)), `${n}과목_학기`, [...math, ...sci], 3 + more, split);
    await call("setupCell", { kind: "course", id: S.course, field: "school_year", value: 2098, from: null });
    await look(page, at(await seedReport(call, S.term, { name: "가상 모의만", only: S.nov })), `${n}과목_모의만`, [...math, ...sci], 2 + more, split);
  });
}
