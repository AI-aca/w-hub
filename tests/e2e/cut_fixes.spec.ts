// 잘려 보이던 화면 고침(1707x897 — 원장님 화면 크기): 굴릴 때 표 머리가 조건 줄 바로 아래에 다 보임 · 쓸데없는 몇 px 굴림 없음 ·
//   상자 사이 틈 · 상자 제목 여백 · 창 본문이 더 있으면 '아래에 더 있습니다' · 마우스를 올린 줄도 첫 칸 바탕 그대로. 모두 가상 자료.
import { expect, test, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { type J, OWNER, seedBase, seedMany, seedNormal, sql } from "./click_audit_seed";
import { seedRecordList } from "./frame_seed";
import { testDb } from "./test_db";
import { namePinned } from "./pin_name";
import { naesinYear } from "./naesin_year";

let A = "", B = "";
let term = 0, mock = 0;
const EXAM = `c=1&y=${naesinYear}&s=${encodeURIComponent("수학")}&l=${encodeURIComponent("중")}&sc=1&g=2&e=${encodeURIComponent("1-중간")}`; // seedNormal 이 만드는 기출 한 건
test.describe.configure({ mode: "serial" }); // 준비에서 만든 값(A · B · 시험 번호)을 뒤 시험이 쓴다 — 하나가 실패하면 준비부터 다시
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
      select p.id, g, g::text, '객관식', '가상 교과서', '계산', '[중2] 가상 단원 이름을 조금 길게 적은 것 ' || (g % 9), '중', '숫자 변형', '가상 문항 내용', '' from exam_analysis.papers p, generate_series(1, 30) g where p.workspace_id = '${A}';
    update exam_analysis.paper_questions set no = '서답형 ' || (seq - 28) where seq > 28`);
  // 학생 500명(실전특강 · 모의고사)
  const db = testDb();
  try {
    const id = async (q: string) => Number((await db.unsafe(q))[0].id);
    term = await id("select id from class.terms order by id limit 1");
    mock = await id("select id from assess.assessments where kind = 'mock' order by id limit 1");
    const cA = await id(`select center_id id from people.students where workspace_id = '${A}' and center_id is not null limit 1`), cB = await id(`select center_id id from people.students where workspace_id = '${B}' and center_id is not null limit 1`);
    seedMany({ wsA: A, wsB: B, cA, cB, term, mock });
  } finally { await db.end(); }
});

async function open(page: Page, tail: string): Promise<void> {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  await page.goto(`/#/${tail}`);
  await expect(page.locator("main.main>.content")).toBeVisible({ timeout: 15_000 }); // 다른 일꾼과 같이 도는 PC 에서 첫 응답이 5초를 넘기도 한다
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
  const names = page.locator("main .rp-panel .lg em");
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

test("월별 보고: 여러 줄짜리 줄에서 조금씩 굴려도 줄이 걸치지 않고, 굴린 쪽으로 나아감", async ({ page }) => {
  sql(`insert into daily.entries (workspace_id, day, kind, sub, course, student_name, school_name, grade, class_name, amount, memo, sort, created_by, updated_by)
    select '${B}', (now() at time zone 'Asia/Seoul')::date, 'in', 'new', 'regular', '가상긴줄' || g, '가상중', 2, '가1반', 20000, repeat('가상 기록을 길게 적었습니다 ', 12), 100 + g, 'owner@test.kr', 'owner@test.kr' from generate_series(1, 25) g`);
  await open(page, `${B}/daily/month`);
  const rows = page.getByTestId("daily-month-rows").locator("tbody tr").filter({ hasText: "가상긴줄" });
  await rows.nth(3).evaluate((e) => e.scrollIntoView());
  const at = () => page.locator("main.main>.content").evaluate((c) => c.scrollTop);
  // 줄 맞춤은 부드럽게 움직인다. 끝나기 1px 전에 굴리면 브라우저가 그 한 번을 먹는다(잰 것: 14번에 5번, 멈춘 뒤 굴리면 0번) — 멈춘 뒤 다음을 굴린다
  const still = async () => { for (let last = -1, same = 0; same < 4;) { const y = await at(); same = y === last ? same + 1 : 0; last = y; await page.waitForTimeout(50); } return await at(); };
  await page.mouse.move(1000, 600);
  let was = await still();
  for (let i = 0; i < 4; i++) {
    await page.mouse.wheel(0, 60);
    await expect.poll(at, { message: `${i + 1}번째 굴림은 아래로 나아감` }).toBeGreaterThan(was + 20);
    // 줄 맞춤(row_stop.ts)이 다 끝난 뒤에 다음 굴림을 한다 — 맞추는 중에 굴리면 그 굴림이 맞춤에 묻힌다
    await expect.poll(async () => { const a = await at(); await page.waitForTimeout(200); return Math.abs(await at() - a); }, { message: `${i + 1}번째 굴림이 멈춤` }).toBe(0);
    await expect.poll(() => cutBy(page), { message: `${i + 1}번째 멈춘 자리` }).toBeLessThanOrEqual(1);
    was = await still();
  }
  await roll(page, 99_999);
  await expect.poll(() => cutBy(page), { message: "끝까지 내린 자리" }).toBeLessThanOrEqual(1);
});

test("줄이 아주 많은 표: 학생 목록 · 평가 반 명단은 내려도 표 머리가 붙어 있음", async ({ page }) => {
  await open(page, `${A}/class/${term}/dash`);
  for (const path of [`class/${term}/dash`, "students?y=all&k=all"]) {
    await page.goto(`/#/${A}/${path}`);
    await expect.poll(() => page.locator("main .content table tbody tr").count(), { message: path, timeout: 15_000 }).toBeGreaterThan(100);
    await roll(page, 1500);
    await expect.poll(() => page.locator("main .content table thead th").first().evaluate((th) => Math.round(th.getBoundingClientRect().top - document.querySelector("main.main>.content")!.getBoundingClientRect().top)), { message: `${path} 표 머리 위 끝` }).toBe(0);
    await expect.poll(() => cutBy(page), { message: path }).toBeLessThanOrEqual(1);
  }
});

test("상자 안에서 굴러가는 표: 멈춘 자리에서 줄이 걸치지 않고, 끝 학생까지 내려감 · 머리 두 줄 사이에 틈 없음", async ({ page }) => {
  await open(page, `${A}/mock/${mock}/rank`);
  for (const path of [`mock/${mock}/rank`, `class/${term}/roster`]) {
    await page.goto(`/#/${A}/${path}`);
    const g = page.locator("main .gridwrap");
    await expect.poll(() => g.locator("tbody tr").count(), { message: path, timeout: 15_000 }).toBeGreaterThan(400);
    const cut = () => g.evaluate((b) => { const line = Math.max(...[...b.querySelectorAll("thead th")].map((e) => e.getBoundingClientRect().bottom)); return Math.min(...[...b.querySelectorAll("tbody tr")].map((e) => Math.abs(Math.round(e.getBoundingClientRect().top - line)))); });
    await g.evaluate((b) => { b.scrollTop = 333; });
    await expect.poll(cut, { message: `${path} 중간` }).toBeLessThanOrEqual(1);
    const heads = await g.evaluate((b) => { const r = [...b.querySelectorAll("thead tr")].map((t) => t.lastElementChild!.getBoundingClientRect()); return { gap: Math.round(r[1].top - r[0].bottom), end: Math.round(Math.max(...[...b.querySelectorAll("thead th")].map((e) => e.getBoundingClientRect().bottom)) - r[1].bottom) }; });
    if (path.startsWith("mock")) expect(heads, "둘째 머리 줄이 윗줄 바로 아래, 머리 끝까지").toEqual({ gap: 0, end: 0 });
    await g.evaluate((b) => { b.scrollTop = b.scrollHeight; });
    await page.waitForTimeout(500); // 굴린 뒤 다시 맞추면서 당겨지지 않는지
    expect(await g.evaluate((b) => Math.round(b.scrollHeight - b.clientHeight - b.scrollTop)), `${path} 끝에 머묾`).toBeLessThanOrEqual(1);
  }
});

test("평가 학생 상세 옆 창: 표가 옆으로 굴러가지 않음", async ({ page }) => {
  await open(page, `${A}/class/${term}/dash`);
  await page.locator('main [data-act="detail"]').first().click();
  const d = page.locator("dialog.ev-sheet");
  await expect(d.locator("h4", { hasText: "항목별 점수" })).toBeVisible();
  for (const w of [1707, 1440]) {
    await page.setViewportSize({ width: w, height: 897 });
    await expect.poll(() => d.locator(".tbox").evaluateAll((a) => a.filter((b) => b.scrollWidth > b.clientWidth + 1).length), { message: String(w) }).toBe(0);
    expect((await d.boundingBox())!.x, `${w}: 뒤의 명단이 왼쪽 삼분의 일 넘게 보임`).toBeGreaterThan(w / 3);
  }
});

test("기출: '서답형 1' 같은 긴 문항 번호가 입력 표와 문항 리포트 종이에서 잘리지 않음", async ({ page }) => {
  await open(page, `${A}/naesin/qinput?${EXAM}`);
  const no = page.locator("main td.q-no input");
  await expect(no).toHaveCount(30);
  expect(await no.last().inputValue()).toBe("서답형 2");
  expect(await no.evaluateAll((a) => a.filter((e) => e.scrollWidth > e.clientWidth + 1).length)).toBe(0);
  await page.goto(`/#/${A}/naesin/qreport?${EXAM}`);
  await page.getByRole("button", { name: "보기·인쇄" }).click();
  const cells = page.locator("dialog[open] td.no");
  await expect(cells).toHaveCount(30);
  expect(await cells.evaluateAll((a) => a.filter((e) => e.scrollWidth > e.clientWidth + 1).length)).toBe(0);
});

test("모의고사 종합성적: 끝까지 내려도 표 머리 세 줄과 만점 · 평균 줄이 남고 본문은 굴러가지 않음 · 구간별 환산 평균은 창으로", async ({ page }) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  await open(page, `${A}/mock/${mock}/total`);
  const g = page.locator("main .gridwrap");
  await expect.poll(() => g.locator("tbody tr").count(), { timeout: 15_000 }).toBeGreaterThan(400);
  await expect.poll(() => over(page), { message: "본문 굴림 없음" }).toBeLessThanOrEqual(0);
  await g.evaluate((b) => { b.scrollTop = b.scrollHeight; });
  await page.waitForTimeout(500);
  const s = await g.evaluate((b) => { const top = b.getBoundingClientRect().top; return { left: Math.round(b.scrollHeight - b.clientHeight - b.scrollTop), heads: [...b.querySelectorAll("thead tr")].map((r) => Math.round(r.lastElementChild!.getBoundingClientRect().top - top)) }; });
  expect(s.left, "끝 학생까지").toBeLessThanOrEqual(1);
  expect(s.heads).toHaveLength(5);
  expect(s.heads[0]).toBeLessThanOrEqual(2);
  expect(s.heads[4], "만점 · 평균 줄까지 상자 위에 붙음").toBeLessThan(180);
  expect(s.heads.every((y, i) => !i || y - s.heads[i - 1] >= 30), `머리 줄끼리 겹치지 않음 ${s.heads}`).toBe(true);
  // 과목 이름 칸에는 이름만, 만점 · 평균은 성적 입력 표와 같은 이름의 줄에
  await expect(g.locator("thead tr.r2")).not.toContainText(/만점|평균/);
  await expect(g.locator("thead .mk-rl")).toHaveText(["만점", "평균"]);
  const bar = page.locator("main .pickbar");
  await expect(bar).toHaveCount(1);
  expect(new Set(await bar.getByRole("button").evaluateAll((a) => a.map((b) => Math.round(b.getBoundingClientRect().top)))).size, "단추 셋이 한 줄").toBe(1);
  await bar.getByRole("button", { name: "구간별 환산 평균" }).click();
  const d = page.locator("dialog[open]");
  await expect(d.getByRole("heading", { name: "상위 % 구간별 수학 · 과학 환산 평균" })).toBeVisible();
  await expect(d.locator("thead th")).toHaveText(["구분", "5~10%", "10~15%", "15~20%", "20~25%", "25~30%"]);
  await expect(d.locator("tbody tr")).toHaveCount(2);
});

for (const [n, to] of [["종합성적", "total"], ["순위별 정리", "rank"]]) test(`모의고사 ${n}: 옆으로 끝까지 밀어도 이름 칸은 왼쪽 끝에 남고 덮이지 않음`, async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1707, height: 897 });
  await open(page, `${A}/mock/${mock}/${to}`);
  const g = page.locator("main .gridwrap", { has: page.getByRole("table", { name: n }) });
  await expect.poll(() => g.locator("tbody tr").count(), { timeout: 30_000 }).toBeGreaterThan(100);
  await namePinned(page, g, n, [1707, 1280], `cut_fixes/이름칸_${to}`);
});

test("AI 분석 검수: 방향을 못 정한 쪽이 스무 장이어도 안내는 한 줄", async ({ page }) => {
  const Q = JSON.stringify({ questions: [{ no: "1", form: "객관식", source: "", qtype: "계산", unit: "", difficulty: "중", variant: "", content: "가상 문항", note: "" }], comment: "", author: "" });
  sql(`with p as (select workspace_id, school_id from exam_analysis.papers where workspace_id = '${A}' order by id limit 1),
      r as (insert into exam_analysis.ai_runs (workspace_id, school_id, school_year, subject, grade, semester, period, picked, status, draft, draft_ver, created_by)
        select workspace_id, school_id, ${naesinYear}, '수학', 3, 2, '기말', jsonb_build_object('school_id', school_id, 'school_year', ${naesinYear}, 'subject', '수학', 'grade', 3, 'semester', 2, 'period', '기말'), 'review', '${Q}'::jsonb, 1, 'owner@test.kr' from p returning id),
      f as (insert into exam_analysis.ai_files (run_id, seq, kind, storage_bucket, storage_path, file_size) select id, 1, 'jpg', 'exam', 'zz/orient.jpg', 1000 from r returning id, run_id)
    insert into exam_analysis.ai_pages (run_id, file_id, seq, page_key, thumb_path, image_path, width, height, status, rotate_cw, orient_note, transcript)
      select f.run_id, f.id, g, 'f1p' || g, 'zz/t' || g, 'zz/i' || g, 1000, 1414, 'read', case when g in (3, 4) then 0 end, case when g = 7 then '글자가 옆으로 누움' else '' end, '{"kind":"문항","review":[],"shared":[],"questions":[]}'::jsonb from f, generate_series(1, 20) g`);
  await open(page, `${A}/naesin/qinput?${EXAM.replace(/&g=\d/, "&g=3").replace(/&e=[^&]*/, `&e=${encodeURIComponent("2-기말")}`)}`);
  const card = page.getByRole("region", { name: "AI 분석 검수" });
  await expect(card.getByTestId("ai-orient")).toHaveText("AI 가 방향을 못 정한 쪽: 1, 2, 5~20쪽(7쪽 글자가 옆으로 누움). [쪽 그림 보기]로 확인해 주세요.");
  await expect(card).toContainText("방향을 못 정한 쪽: 1, 2, 5~20쪽");
});

test("표 폭 맞춤은 한 번에 끝남: 움직임 줄이기를 켜도 떨리지 않고, 띄어쓰기 없는 긴 이름도 카드 안(관리 학교 표 1280 · 1707)", async ({ page }) => {
  sql(`insert into org.schools (workspace_id, name, level, center_id) select '${A}', '가상여중', '중', min(id) from org.centers where workspace_id = '${A}'`);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, `${A}/admin/org`);
  const box = page.locator("[data-org=school] .tbox");
  await expect(box.locator("tbody tr")).not.toHaveCount(0);
  /** 화면이 다시 그려진 것처럼 본문을 한 번 바꾼 뒤 40프레임 동안 표 폭 · 상자 높이가 바뀐 횟수 */
  const watch = (name: string) => box.evaluate(async (b, nm) => {
    const t = b.querySelector("table")!, frame = () => new Promise((r) => requestAnimationFrame(r));
    if (nm) t.tBodies[0].rows[0].cells[0].textContent = nm;
    b.closest(".content")!.append(document.createComment("바뀜"));
    let last = "", flips = 0;
    for (let i = 0; i < 40; i++) { await frame(); const k = `${t.getBoundingClientRect().width.toFixed(1)} ${b.clientHeight}`; if (i > 2 && k !== last) flips++; last = k; }
    return { flips, out: Math.max(0, Math.round(t.getBoundingClientRect().width - b.clientWidth)) };
  }, name);
  for (const w of [1280, 1366, 1440, 1707]) {
    await page.setViewportSize({ width: w, height: 800 });
    await page.waitForTimeout(200);
    expect(await watch(""), String(w)).toEqual({ flips: 0, out: 0 });
    expect(await watch("가상으로지어낸아주긴이름의국제고등학교부설중학교"), `${w} 긴 이름`).toEqual({ flips: 0, out: 0 });
    await page.reload();
    await expect(box.locator("tbody tr")).not.toHaveCount(0);
  }
});

test("주별 보고: 짧은 요약표가 끝나는 곳에서 멈춰도 표 머리만 반쯤 걸리지 않음", async ({ page }) => {
  sql(`insert into daily.baselines (workspace_id, day, regular, special, separate, memo) select '${B}', (now() at time zone 'Asia/Seoul')::date - 30, 300, 40, 12, '가상 시작 기준값' on conflict do nothing`);
  await page.setViewportSize({ width: 1707, height: 620 });
  await open(page, `${B}/daily/week`);
  const c = page.locator("main.main>.content"), first = page.getByTestId("daily-rep").locator("table").first();
  const top = await first.evaluate((t) => { const b = document.querySelector("main.main>.content")!; return t.getBoundingClientRect().bottom - b.getBoundingClientRect().top + b.scrollTop; });
  await expect.poll(() => over(page), { message: "요약표를 지날 만큼 본문이 길어야 하는 시험" }).toBeGreaterThan(top + 10);
  for (const back of [20, 60]) { // 요약표 아래 끝에서 20 · 60px 못 미친 자리 — 붙은 머리가 표와 같이 밀려 올라가는 중
    await roll(page, top - back);
    await expect.poll(() => page.evaluate(() => {
      const y = document.querySelector("main.main>.content")!.getBoundingClientRect().top;
      return [...document.querySelectorAll("main .content thead th")].filter((e) => { const b = e.getBoundingClientRect(); return b.top < y - 1.5 && b.bottom > y + 1.5; }).length;
    }), { message: `${back}px 못 미친 자리` }).toBe(0);
  }
});

test("줄 맞춤이 옮겨 가는 사이에 또 굴려도 떠난 줄로 되돌아가지 않음", async ({ page }) => {
  test.setTimeout(90_000);
  sql(`insert into daily.entries (workspace_id, day, kind, sub, course, student_name, school_name, grade, class_name, amount, memo, sort, created_by, updated_by)
    select '${B}', (now() at time zone 'Asia/Seoul')::date, 'in', 'new', 'regular', '가상넘김' || g, '가상중', 2, '가1반', 20000, repeat('가상 기록을 길게 적었습니다 ', 12), 200 + g, 'owner@test.kr', 'owner@test.kr' from generate_series(1, 25) g`);
  await open(page, `${B}/daily/month`);
  const rows = page.getByTestId("daily-month-rows").locator("tbody tr").filter({ hasText: "가상넘김" });
  await expect(rows.nth(8)).toBeVisible();
  const got = await rows.nth(3).evaluate(async (row, how) => {
    const c = document.querySelector<HTMLElement>("main.main>.content")!, h = row.getBoundingClientRect().height, wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const out: Record<string, number> = { h };
    for (const k of how) {
      row.scrollIntoView(); await wait(900);
      c.scrollTop += 4; await wait(900); // 줄 경계에서 멈춤
      const was = c.scrollTop;
      if (k === "옮기는 중") { c.scrollTop = was + 0.2 * h; for (let i = 0; i < 100 && c.scrollTop <= was + 0.2 * h + 2; i++) await wait(5); c.scrollTop = was + 0.45 * h; }
      else { // 닿기 직전: 그 자리를 알리는 scroll 신호를 받은 바로 뒤에 굴린다(scrollTop 은 신호보다 한 그림 먼저 바뀌기도 해서, 값만 보고 굴리면 화면이 아직 모르는 사이가 된다 — 01-02)
        const near = new Promise<void>((ok) => { const f = () => { if (c.scrollTop >= was + h - 1.6) { document.removeEventListener("scroll", f, true); ok(); } }; document.addEventListener("scroll", f, true); });
        c.scrollTop = was + 0.6 * h; await Promise.race([near, wait(2000)]); c.scrollTop = was + 1.4 * h;
      }
      await wait(1100);
      out[k] = Math.round((c.scrollTop - was) / h * 10) / 10;
    }
    return out;
  }, ["옮기는 중", "닿기 직전"]);
  expect(got.h, "반 줄 굴림이 한 줄 안인 큰 줄이어야 하는 시험").toBeGreaterThan(80);
  expect(got).toMatchObject({ "옮기는 중": 1, "닿기 직전": 2 });

  // 진짜 휠: 맞추는 사이 어느 때에 한 칸을 더 굴려도(위로 맞추는 중 · 아래로 맞추는 중) 그 한 칸이 사라지지 않고 다음 줄까지 나아감
  await page.mouse.move(1000, 600);
  for (const [part, ms] of [[0.6, 0], [0.6, 40], [0.6, 80], [0.6, 120], [1.3, 0], [1.3, 40], [1.3, 80]]) {
    const [was, h] = await rows.nth(3).evaluate(async (row, p) => {
      const c = document.querySelector<HTMLElement>("main.main>.content")!, wait = (t: number) => new Promise((r) => setTimeout(r, t));
      row.scrollIntoView(); await wait(900); c.scrollTop += 4; await wait(900);
      const at = c.scrollTop, hh = row.getBoundingClientRect().height;
      c.scrollTop = at + p * hh;
      return [at, hh];
    }, part);
    await page.waitForTimeout(ms);
    await page.mouse.wheel(0, 60);
    await page.waitForTimeout(1200);
    expect(Math.round((await page.locator("main.main>.content").evaluate((c) => c.scrollTop) - was) / h * 10) / 10, `${part}줄 굴린 뒤 ${ms}ms 에 한 칸 더`).toBe(2);
  }
});

test("폭 1280 · 움직임 줄이기: 성적 통계 · 학생별 점수 변화 · 계정 · 지원 결과 표가 상자 안에 들어감", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, `${A}/home`);
  for (const r of [`naesin/stats?${EXAM}`, "admin/users", "apply", `naesin/student?${EXAM}`]) {
    await page.goto(`/#/${A}/${r}`);
    if (r.includes("student")) { await page.getByLabel("학생", { exact: true }).selectOption({ index: 1 }); await expect(page.locator("main table.nr-tbl.many")).toBeVisible(); }
    await expect(page.locator("main .tbox > table.t tbody tr").first()).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(400);
    expect(await page.locator("main .tbox > table.t").evaluateAll((ts) => ts.map((t) => Math.round(t.getBoundingClientRect().right - t.parentElement!.getBoundingClientRect().right)).filter((d) => d > 1)), r).toEqual([]);
  }
});
