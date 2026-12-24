// 잘려 보이던 화면 고침(1707x897 — 원장님 화면 크기): 굴릴 때 표 머리가 조건 줄 바로 아래에 다 보임 · 쓸데없는 몇 px 굴림 없음 ·
//   상자 사이 틈 · 상자 제목 여백 · 창 본문이 더 있으면 '아래에 더 있습니다' · 마우스를 올린 줄도 첫 칸 바탕 그대로. 모두 가상 자료.
import { expect, test, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { type J, OWNER, seedBase, seedNormal, sql } from "./click_audit_seed";
import { seedRecordList } from "./frame_seed";

let A = "", B = "";
const EXAM = `c=1&y=2026&s=${encodeURIComponent("수학")}&l=${encodeURIComponent("중")}&sc=1&g=2&e=${encodeURIComponent("1-중간")}`; // seedNormal 이 만드는 기출 한 건
test.use({ viewport: { width: 1707, height: 897 } });

test("준비: 가상 학생 · 내신 · 생기부 기록", async ({ request }) => {
  test.setTimeout(120_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  await seedNormal(request, owner, me);
  [A, B] = (me.workspaces as J[]).map((w) => String(w.id));
  seedRecordList(A);
  // 일일보고: 긴 학급 이름 · 긴 기록이 든 줄
  sql(`insert into daily.entries (workspace_id, day, kind, sub, course, student_name, school_name, grade, class_name, amount, memo, sort, created_by, updated_by)
    select '${B}', (now() at time zone 'Asia/Seoul')::date, 'in', 'new', 'regular', '가상긴기록' || g || '아주긴이름을가진학생', '가상으로지어낸아주긴이름의국제고등학교부설중학교', 2, '가상 심화 특별 보강 주말 집중 과정 월수금 저녁반 2차', 20000,
      repeat('가상 기록을 길게 적었습니다 ', 12), g, 'owner@test.kr', 'owner@test.kr' from generate_series(1, 6) g`);
  // 기출: 문항 30개, 앞부분이 같은 긴 단원 이름
  sql(`delete from exam_analysis.paper_questions where paper_id in (select id from exam_analysis.papers where workspace_id = '${A}');
    insert into exam_analysis.paper_questions (paper_id, seq, no, form, source, qtype, unit, difficulty, variant, content, note)
      select p.id, g, g::text, '객관식', '가상 교과서', '계산', '[중2] 가상 단원 이름을 조금 길게 적은 것 ' || (g % 9), '중', '숫자 변형', '가상 문항 내용', '' from exam_analysis.papers p, generate_series(1, 30) g where p.workspace_id = '${A}'`);
});

async function open(page: Page, tail: string): Promise<void> {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  await page.goto(`/#/${tail}`);
  await expect(page.locator("main.main>.content")).toBeVisible();
  await expect(page.locator("main .loading")).toHaveCount(0, { timeout: 15_000 });
}
/** 본문이 화면보다 얼마나 긴지(px) */
const over = (page: Page) => page.locator("main.main>.content").evaluate((c) => c.scrollHeight - c.clientHeight);
/** 붙은 표 머리(와 묶음 줄) 아래 끝에서 가장 가까운 줄 위 끝까지(px) — 0 이면 잘린 줄이 없음 */
const cutBy = (page: Page) => page.evaluate(() => {
  const top = document.querySelector("main.main>.content")!.getBoundingClientRect().top;
  const t = [...document.querySelectorAll("main .content table")].find((x) => { const b = x.getBoundingClientRect(); return b.top < top && b.bottom > top + 120; })!;
  const line = Math.max(...[...t.querySelectorAll("thead th, tr.sub-h td")].map((e) => e.getBoundingClientRect()).filter((b) => b.top < top + 45).map((b) => b.bottom));
  return Math.min(...[...t.querySelectorAll("tbody tr:not(.sub-h)")].map((e) => Math.abs(Math.round(e.getBoundingClientRect().top - line))));
});
const roll = (page: Page, y: number) => page.locator("main.main>.content").evaluate((c, v) => { c.scrollTop = v; }, y);
const bg = (el: Element) => getComputedStyle(el).backgroundColor;

test("내신 성적 입력: 표가 둘일 때 끝까지 내려도 표 머리가 본문 위 끝에 다 보임 · 올린 줄의 첫 칸 바탕 그대로", async ({ page }) => {
  await open(page, `${A}/naesin/input`);
  await expect(page.locator("main table.g")).toHaveCount(2);
  expect(await over(page), "본문이 굴러가는 길이여야 하는 시험").toBeGreaterThan(200);
  await page.locator("main.main>.content").evaluate((c) => { c.scrollTop = c.scrollHeight; });
  const gap = () => page.locator("main table.g").last().locator("thead th").first().evaluate((th) => Math.round(th.getBoundingClientRect().top - document.querySelector("main.main>.content")!.getBoundingClientRect().top));
  await expect.poll(gap, { message: "표 머리 위 끝 = 본문 위 끝" }).toBeGreaterThanOrEqual(0);
  expect(await gap()).toBeLessThanOrEqual(1);
  // 묶음 줄("가상고 14명")은 표 머리 바로 아래에 다 보이고, 그 아래 줄도 잘리지 않음(끝까지 · 중간에 멈춘 자리)
  const under = () => page.locator("main table.g").last().evaluate((t) => Math.round(t.querySelector("tr.sub-h td")!.getBoundingClientRect().top - t.querySelector("thead th")!.getBoundingClientRect().bottom));
  expect(await under(), "묶음 줄이 머리에 가리지 않음").toBe(0);
  await expect.poll(() => cutBy(page), { message: "끝까지 내린 자리" }).toBeLessThanOrEqual(1);
  await roll(page, 333);
  await expect.poll(() => cutBy(page), { message: "중간에 멈춘 자리" }).toBeLessThanOrEqual(1);
  await roll(page, 99_999);
  const row = page.locator("main table.g").last().locator("tbody tr:not(.sub-h)").last();
  const first = row.locator("td").first(), was = await first.evaluate(bg), other = await row.locator("td").nth(3).evaluate(bg);
  await row.locator("td").nth(3).hover();
  await expect.poll(() => row.locator("td").nth(3).evaluate(bg), { message: "올린 줄은 바탕이 바뀜" }).not.toBe(other);
  expect(await first.evaluate(bg), "첫 칸은 그대로").toBe(was);
});

test("생기부 올리기·진단 기록: 표가 상자 안 · 올린 줄의 첫 칸 바탕 그대로", async ({ page }) => {
  await open(page, `${A}/record/reclog`);
  await expect(page.locator("main .card>.tbox>table.t")).toHaveCount(1);
  for (const y of [99_999, 170, 123]) { await roll(page, y); await expect.poll(() => cutBy(page), { message: `${y} 에 멈춘 자리` }).toBeLessThanOrEqual(1); }
  await roll(page, 0);
  const row = page.locator("main table.t tbody tr").nth(2), first = row.locator("td").first(), was = await first.evaluate(bg);
  await row.locator("td").nth(1).hover();
  await expect.poll(() => row.locator("td").nth(1).evaluate(bg)).not.toBe("rgba(0, 0, 0, 0)");
  expect(await first.evaluate(bg)).toBe(was);
});

test("변경 기록: 두 줄 글이 든 줄도 끝까지 내린 자리에서 잘리지 않음", async ({ page }) => {
  await page.setViewportSize({ width: 1707, height: 620 });
  await open(page, `${A}/admin/logs`);
  await expect.poll(() => over(page), { message: "본문이 굴러가는 길이여야 하는 시험" }).toBeGreaterThan(100);
  await roll(page, 99_999);
  await expect.poll(() => cutBy(page)).toBeLessThanOrEqual(1);
});

test("월별 보고: 긴 기록이 있어도 표가 상자 안 · 기록 칸이 한 낱말 폭으로 눌리지 않음", async ({ page }) => {
  await open(page, `${B}/daily/month`);
  const card = page.getByTestId("daily-month-rows"), memo = card.locator("tbody td[data-wrap]").first();
  await expect(memo).toContainText("가상 기록을 길게");
  const [c, t, m] = [(await card.boundingBox())!, (await card.locator("table").boundingBox())!, (await memo.boundingBox())!];
  expect(t.x + t.width, "표 오른쪽 끝이 카드 안").toBeLessThanOrEqual(c.x + c.width);
  expect(m.width).toBeGreaterThan(260);
});

test("기출: 문항 리포트는 내려도 표 머리가 보임 · 출제 통계의 긴 단원 이름이 잘리지 않음", async ({ page }) => {
  await open(page, `${A}/naesin/qreport?${EXAM}`);
  await expect(page.locator("main .rs-q tbody tr")).toHaveCount(30);
  await roll(page, 500);
  await expect.poll(() => page.locator("main .rs-q thead th").first().evaluate((th) => Math.round(th.getBoundingClientRect().top - document.querySelector("main.main>.content")!.getBoundingClientRect().top))).toBe(0);
  await expect.poll(() => cutBy(page)).toBeLessThanOrEqual(1);
  await page.goto(`/#/${A}/naesin/qstats?${EXAM}`);
  const names = page.locator("main .an-bars span");
  await expect(names.filter({ hasText: "것 8" })).toBeVisible();
  expect(await names.evaluateAll((a) => a.filter((e) => e.scrollWidth > e.clientWidth + 1).length)).toBe(0);
});

test("설정 · 관리: 상자 사이 틈 12px · 상자 제목 여백 16px · 일일보고 설정은 넘치지 않음", async ({ page }) => {
  await open(page, `${A}/apply/settings`);
  const cards = page.locator("main.main>.content>.card");
  await expect(cards).toHaveCount(2);
  const [a, b] = [(await cards.nth(0).boundingBox())!, (await cards.nth(1).boundingBox())!];
  expect(Math.round(b.y - a.y - a.height)).toBe(12);
  await page.goto(`/#/${A}/admin/areas`);
  const card = page.locator(".area-card").last();
  await expect(card).toBeVisible();
  expect(Math.round((await card.locator("h3").boundingBox())!.x - (await card.boundingBox())!.x)).toBeGreaterThanOrEqual(16);
  await page.goto(`/#/${B}/daily/settings`);
  await expect(page.getByTestId("daily-closed-list")).toBeVisible();
  await expect.poll(() => over(page)).toBeLessThanOrEqual(0);
});

test("계정 추가 창: 아래에 내용이 더 있으면 알리고, 끝까지 내리면 사라짐", async ({ page }) => {
  await open(page, `${A}/admin/users`);
  await page.getByRole("button", { name: "+ 계정 추가" }).click();
  const d = page.getByRole("dialog", { name: "계정 추가" });
  await expect(d).toHaveAttribute("data-below", "");
  expect(await d.locator(".df").evaluate((e) => getComputedStyle(e, "::before").content)).toContain("아래에 더 있습니다");
  await d.locator(".db").evaluate((e) => { e.scrollTop = e.scrollHeight; });
  await expect(d).not.toHaveAttribute("data-below", "");
});
