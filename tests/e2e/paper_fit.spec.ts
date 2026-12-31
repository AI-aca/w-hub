// 출력물 보기 창: 종이를 창 안쪽 폭에 맞춰 키움(위 한계 1.6배). 자료는 모두 지어낸 가상 자료.
// 보는 것: 종이 여섯 가지(학생 리포트 · 모의고사 성적표 · 문항 리포트 · 출제 통계 · 일별 보고 · 진단 성적표 세로 · 가로)마다
//   1707 · 1280 폭에서 커짐 · 옆 굴림 없음 · 잘린 쪽 없음 · 쪽 나눔이 원래 크기와 같음 · 종이 속과 아래의 누르는 자리가 보이는 자리와 같음 · 인쇄 자리는 A4 그대로.
//   앞·뒤 학생 · 창 크기 바꾸기 · 좁은 화면 [글자 크게]도 그대로.
import { expect, test, type Page } from "@playwright/test";
import { type J, seedBase, seedNormal } from "./click_audit_seed";
import { apiCall, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagPaper, diagTake } from "./diag_kit";
import { resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shot = shooter("paper_fit");
const S: J = {};
const A = "weiz", B = "yonsei", DAY = "2026-03-10", MAX = 1.6;
const OWNER = "owner@test.kr";
const pv = (page: Page) => page.locator("dialog.pv");
const PAPER = "dialog.pv .pv-pages :is(.paper,.rp-page,.mrp)";
const exam = () => `c=1&y=${S.year}&s=${encodeURIComponent("수학")}&l=${encodeURIComponent("중")}&sc=1&g=2&e=${encodeURIComponent("1-중간")}`;

test("준비: 가상 학생 · 모의고사 · 내신 문항 · 일일보고 · 온라인 진단", async ({ request }) => {
  test.setTimeout(240_000);
  const b = await seedBase(request);
  S.term = (await seedNormal(request, b.owner, b.me)).term;
  S.year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
  S.exam = (await apiCall(request, "mockList", {}, b.owner, A)).rows.find((x: J) => x.title === "가상 모의고사").id;
  for (const n of [1, 2, 3]) await apiCall(request, "dailyEntrySave", { day: DAY, values: { type: "new", course: "regular", student_name: `가상학생0${n}`, amount: 300000 } }, b.owner, B);
  const t = await diagAccounts(request, "pf");
  const p = await diagPaper(request, t.owner, "가상 진단", 40);
  S.pid = p.pid;
  for (const n of ["가상학생가", "가상학생나"]) await diagTake(request, t.de, p.pid, n, { [p.q[0]]: "2", [p.q[1]]: "1,3", [p.q[2]]: "apple", [p.q[3]]: "가상 작문" }, "가상A반");
});

/** 보기 창의 종이 재기: 종이 폭 · 창 안쪽 폭 · 옆 굴림 · 잘린 쪽 · 쪽 높이(배율을 뺀 크기) */
const measure = (page: Page) => page.evaluate((sel) => {
  const box = document.querySelector<HTMLElement>("dialog.pv .pv-db")!, cs = getComputedStyle(box);
  const ps = [...document.querySelectorAll<HTMLElement>(sel)], r = ps[0].getBoundingClientRect();
  const z = Number(document.querySelector<HTMLElement>("dialog.pv .pv-pages")!.style.getPropertyValue("zoom")) || 1;
  return { w: r.width, base: r.width / z, z, avail: box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), side: box.scrollWidth - box.clientWidth,
    over: document.querySelectorAll("dialog.pv .paper.over").length, n: ps.length, hs: ps.map((p) => Math.round(p.getBoundingClientRect().height / z)) };
}, PAPER);
/** 종이 폭이 = 창 안쪽 폭과 (원래 폭 × 1.6) 가운데 작은 쪽 */
async function fits(page: Page, where: string): Promise<Awaited<ReturnType<typeof measure>>> {
  await expect.poll(async () => { const m = await measure(page); return Math.abs(m.w - Math.min(m.avail, m.base * MAX)); }, { message: `${where}: 종이가 창 폭에 맞음` }).toBeLessThanOrEqual(3);
  const m = await measure(page);
  expect(m.side, `${where}: 옆으로 굴러가지 않음`).toBeLessThanOrEqual(0);
  expect(m.over, `${where}: 잘린 쪽 없음`).toBe(0);
  return m;
}
/** 누르는 자리: 창 안 단추 · 링크 · 글 칸의 보이는 가운데를 누르면 그것이 눌림(화면 밖 · 못 누르게 둔 것은 뺌) */
const missed = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>("dialog.pv .pv-db :is(button,a,input,textarea,select)")]
  .filter((e) => !e.closest("[inert]") && e.offsetParent).map((e) => {
    e.scrollIntoView({ block: "center" });
    const r = e.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return hit === e || e.contains(hit) ? "" : (e.textContent ?? e.tagName).trim().slice(0, 30);
  }).filter(Boolean));
/** 인쇄 자리: 종이 폭이 A4 그대로(배율이 묻지 않음) */
async function printKeeps(page: Page, base: number, n: number): Promise<void> {
  await page.evaluate(() => { window.print = () => {}; });
  await pv(page).getByRole("button", { name: "인쇄", exact: true }).click();
  const ask = page.locator("dialog.confirm[open]"); // 진단: 총평이 없으면 묻는다
  const ready = page.locator("#paper-print :is(.paper,.rp-page,.mrp)").first();
  await expect(ask.or(ready).first()).toBeAttached();
  if (await ask.count()) await ask.getByRole("button", { name: "인쇄", exact: true }).click();
  await expect(ready).toBeAttached();
  await expect(page.locator("body")).toHaveClass(/pr-paper/); // 종이는 한 프레임 먼저 붙는다 — 인쇄 모양을 입은 뒤(끝을 기다리는 중)에 끝을 알림
  await page.emulateMedia({ media: "print" });
  const got = await page.locator("#paper-print :is(.paper,.rp-page,.mrp)").evaluateAll((ps) => ps.map((p) => Math.round(p.getBoundingClientRect().width)));
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => dispatchEvent(new Event("afterprint")));
  expect(got.length, "인쇄 쪽 수").toBe(n);
  for (const w of got) expect(Math.abs(w - base), `인쇄 종이 폭 ${w}`).toBeLessThanOrEqual(2);
}
const EN: Record<string, string> = { 학생리포트: "class-report", 모의고사성적표: "mock-report", 문항리포트: "question-report", 출제통계: "question-stats", 일별보고: "daily", 진단성적표_세로: "diag-tall", 진단성적표_가로: "diag-wide" };
async function kind(page: Page, name: string, url: string, open: (p: Page) => Promise<void>): Promise<void> {
  await page.setViewportSize({ width: 1707, height: 897 });
  await openAs(page, OWNER, url);
  await open(page);
  await look(page, name);
}
/** 열린 보기 창 하나를 두 폭에서 본다 */
async function look(page: Page, name: string): Promise<void> {
  await expect(page.locator(PAPER).first()).toBeVisible();
  await page.waitForFunction(() => !document.querySelector("dialog.pv")?.getAnimations().length);
  await page.evaluate(() => document.fonts.ready);
  for (const w of [1707, 1280] as const) await prPhoto(page, 829, `${EN[name]}-${w}`, w); // 종이마다 한 장씩(총괄 지시) · 키우는 위 한계를 두 폭에서 견줌
  await shot(page, `${name}_1707`); // 재기 전에 찍음: 고치기 전 화면도 사진이 남게
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(300); // 창 크기 따라 다시 맞춘 뒤의 사진
  await shot(page, `${name}_1280`);
  if (process.env.BEFORE) return; // 고치기 전 사진만(키우지 않던 것은 아래 '앞·뒤 학생' 시험이 잡음)
  const small = await fits(page, `${name} 1280`);
  await page.setViewportSize({ width: 1707, height: 897 });
  const big = await fits(page, `${name} 1707`);
  expect(big.z, `${name}: 1707 에서 커짐`).toBeGreaterThan(1.05);
  expect(big.w).toBeGreaterThanOrEqual(small.w - 1);
  expect(big.n, `${name}: 쪽 수가 창 폭에 따라 달라지지 않음`).toBe(small.n);
  for (const [i, h] of big.hs.entries()) expect(Math.abs(h - small.hs[i]), `${name} ${i + 1}쪽 높이`).toBeLessThanOrEqual(3);
  expect(await missed(page), `${name}: 누르는 자리`).toEqual([]);
  await printKeeps(page, big.base, big.n);
}
const paperBtn = (page: Page) => page.getByRole("button", { name: "보기·인쇄" }).first().click();

test("학생 리포트", async ({ page }) => { await kind(page, "학생리포트", `/#/${A}/class/${S.term}/report`, async (p) => {
  await p.getByRole("table", { name: "만든 리포트 목록" }).getByRole("link").first().click(); // 첫 화면 = 만든 리포트 목록 → 리포트를 누르면 학생 목록
  await p.getByRole("table", { name: "학생 리포트 목록" }).locator(".pv-open").first().click();
}); });
test("모의고사 성적표", async ({ page }) => { await kind(page, "모의고사성적표", `/#/${A}/mock/${S.exam}/report`, (p) => p.locator(".mk-rp-list button.pv-open").first().click()); });
test("문항 리포트", async ({ page }) => { await kind(page, "문항리포트", `/#/${A}/naesin/qreport?${exam()}`, paperBtn); });
test("출제 통계", async ({ page }) => { await kind(page, "출제통계", `/#/${A}/naesin/qstats?${exam()}`, paperBtn); });
test("일별 보고", async ({ page }) => { await kind(page, "일별보고", `/#/${B}/daily/day?d=${DAY}`, paperBtn); });
const diag = (p: Page) => p.getByTestId("diag-report-list").getByRole("button", { name: "보기" }).first().click();
test("진단 성적표(세로)", async ({ page }) => { await kind(page, "진단성적표_세로", `/#/${B}/diag/report?p=${S.pid}`, diag); });
test("진단 성적표(가로)", async ({ page }) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  await openAs(page, OWNER, `/#/${B}/diag/report?p=${S.pid}`);
  await diag(page);
  const tall = (await page.locator(PAPER).first().boundingBox())!;
  await pv(page).getByRole("group", { name: "인쇄 방향" }).getByRole("button", { name: "가로" }).click();
  await expect.poll(async () => { const b = (await page.locator(PAPER).first().boundingBox())!; return b.width / b.height > tall.width / tall.height * 1.2; }).toBe(true);
  await page.locator("dialog.pv .pv-db").evaluate((e) => { e.scrollTop = 0; });
  await look(page, "진단성적표_가로");
});

test("앞·뒤 학생 · 읽던 자리 · 좁은 화면 [글자 크게] · 다시 넓힘", async ({ page }) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  await openAs(page, OWNER, `/#/${A}/mock/${S.exam}/report`);
  await page.locator(".mk-rp-list button.pv-open").first().click();
  const who = page.locator("dialog.pv .mrp .who .v").first();
  await expect(who).toBeVisible();
  await page.waitForFunction(() => !document.querySelector("dialog.pv")?.getAnimations().length); // 열리는 움직임(0.98배) 도중에 재지 않음
  const first = await who.innerText(), one = await fits(page, "첫 학생");
  await pv(page).getByRole("button", { name: "다음 학생 ▶" }).click();
  await expect(who).not.toHaveText(first);
  expect((await fits(page, "다음 학생")).w).toBeCloseTo(one.w, 0);
  await page.keyboard.press("ArrowLeft");
  await expect(who).toHaveText(first);
  await fits(page, "앞 학생");
  // 읽던 자리: 창 폭을 바꿔도 둘째 쪽 머리가 창 안 같은 곳에
  const box = page.locator("dialog.pv .pv-db");
  const second = () => page.evaluate((sel) => Math.round(document.querySelectorAll(sel)[1].getBoundingClientRect().top - document.querySelector("dialog.pv .pv-db")!.getBoundingClientRect().top), PAPER);
  await box.evaluate((e, sel) => { e.scrollTop += document.querySelectorAll(sel)[1].getBoundingClientRect().top - e.getBoundingClientRect().top - 40; }, PAPER);
  await page.setViewportSize({ width: 1280, height: 800 });
  await fits(page, "1280 으로 줄임");
  expect(Math.abs((await second()) - 40), "둘째 쪽 자리").toBeLessThanOrEqual(40);
  // 390: 폭에 맞춰 줄임 → [글자 크게] 는 원래 크기 → 창을 넓히면 다시 폭 맞추기
  await page.setViewportSize({ width: 390, height: 844 });
  expect((await fits(page, "390")).z).toBeLessThan(1);
  await pv(page).getByRole("button", { name: "글자 크게" }).click();
  await expect.poll(async () => Math.round((await measure(page)).w)).toBe(794);
  await page.setViewportSize({ width: 1707, height: 897 });
  await fits(page, "다시 1707");
});
