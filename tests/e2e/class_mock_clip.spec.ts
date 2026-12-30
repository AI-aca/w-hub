// 실전특강 · 모의고사 잘림(원장님 12-24, 가상 자료 · 1707×897): 고르기 칸 글, 표 상자 마지막 줄, 상자 안쪽 여백, 바뀐 내역 옆 창 폭과 붙은 머리 줄.
import { expect, test, type Page } from "@playwright/test";
import { call, type J, seedBase, seedNormal } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";

test.describe.configure({ mode: "serial" });
const LONG = "영재학교 대비 심화 특별반";
const S: J = {};
test.beforeAll(() => { resetDb(); });

test("준비: 보통 자료 + 학생 24명 · 이름이 긴 반 · 회차 12개", async ({ request }) => {
  test.setTimeout(180_000);
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me), { owner });
  const c = (a: string, b: J = {}) => call(request, owner, a, b, S.wsA);
  const m = await c("classMeta"), course = m.courses[0].id, cls = (m.classes as J[]).map((x) => x.id as number);
  const sub = (x: string) => m.subjects.find((s: J) => s.name === x).id;
  await c("classSetup", { kind: "class", course_id: course, name: LONG, short: "심화", sort: 3 });
  for (let i = 1; i <= 24; i++) {
    const s = await c("studentSave", { name: `가상많은${String(i).padStart(2, "0")}`, center_id: S.cA, school_name: i % 5 ? "가상중학교" : "가상이름이긴사범대학부속중학교", entry_year: new Date().getFullYear() - 1 });
    await c("rosterAdd", { course_id: course, student_ids: [s.id] });
    const r = (await c("rosterList", { course_id: course })).rows.find((x: J) => x.student_id === s.id);
    await c("rosterSave", { course_id: course, student_id: s.id, ver: r.ver, class_id: cls[i % 2] });
  }
  const day = (k: number) => new Date(Date.now() + 9 * 36e5 + k * 864e5).toISOString().slice(0, 10);
  for (let w = 2; w <= 9; w++) await c("sessionSave", { term_id: S.term, on_date: day(w * 7), start_t: "18:30", end_t: "21:30", week_label: `${w + 4}주`, mock: false, cells: [{ class_id: cls[0], subject_id: sub("대수"), staff_id: m.staff[0].id }] });
});

const open = async (page: Page, to: string) => {
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "가상원장");
  await page.goto("about:blank");
  await page.goto(`/#/weiz/${to}`);
  await expect(page.locator("main.main .head")).toBeVisible();
  await expect(page.locator(".loading")).toHaveCount(0);
};
/** 표 상자가 안에서 굴러가면 맨 위에 있을 때 상자 아래 끝이 줄 경계와 같아야 한다 */
const cut = (page: Page) => page.evaluate(() => {
  const g = document.querySelector<HTMLElement>("main.main .content .gridwrap")!, gb = g.getBoundingClientRect().top + g.clientTop + g.clientHeight;
  const off = Math.min(...[...g.querySelectorAll("tbody tr")].map((r) => Math.abs(r.getBoundingClientRect().bottom - gb)));
  return { rolls: g.scrollHeight > g.clientHeight + 2, off: Math.round(off), wide: g.scrollWidth - g.clientWidth };
});

for (const [name, to] of [["시간표 날짜별 회차", "detail"], ["평가 반 명단", "dash"], ["보고·요청 특이사항", "incidents"], ["학생·반편성", "roster"]]) {
  test(`고르기 칸 '반'에 긴 반 이름이 다 보인다: ${name}`, async ({ page }) => {
    await open(page, `class/${S.term}/${to}`);
    const s = page.locator("main.main .cond select", { has: page.locator("option", { hasText: LONG }) }).first();
    await expect(s).toBeVisible();
    const [text, room] = await s.evaluate((e: HTMLSelectElement, long) => {
      const c = getComputedStyle(e), x = document.createElement("canvas").getContext("2d")!;
      x.font = c.font;
      return [x.measureText(long).width, e.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight)];
    }, LONG);
    expect(text).toBeLessThanOrEqual(room - 2); // 글 폭에 딱 맞으면 마지막 글자 끝이 깎여 보인다
  });
}

test("고르기 칸 글이 끝까지 보인다: 담임 시험 · 선생님별 시간표 · 주간 기록 · 관리 대상 · 안내장", async ({ page, request }) => {
  test.setTimeout(180_000);
  await call(request, S.owner, "mockCreate", { school_year: new Date().getFullYear() + 3, round: 9, title: "가상 이름이 아주 긴 모의고사 아홉 번째 시험" }, S.wsA);
  const bad: string[] = [], seen: string[] = [];
  await open(page, `class/${S.term}/roster`);
  for (const to of ["roster", "roster/homeroom", "byteacher", "week", "care", "letter"]) {
    await page.goto(`/#/weiz/class/${S.term}/${to}`);
    const sel = page.locator("main.main .cond select:visible");
    await expect(sel.first(), to).toBeVisible();
    await expect(page.locator(".loading")).toHaveCount(0);
    for (const x of await sel.evaluateAll((es) => es.map((n) => {
      const e = n as HTMLSelectElement, c = getComputedStyle(e), g = document.createElement("canvas").getContext("2d")!;
      g.font = c.font;
      const long = Math.max(...[...e.options].map((o) => g.measureText(o.text.trim()).width));
      return { name: e.getAttribute("aria-label") ?? "", long, room: e.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight), cap: e.offsetWidth >= parseFloat(c.maxWidth) - 1 };
    }))) { seen.push(`${to} ${x.name}`); if (x.long > x.room - 2 && !x.cap) bad.push(`${to} ${x.name}: 글 ${Math.round(x.long)} · 칸 ${Math.round(x.room)}`); }
  }
  for (const x of ["roster/homeroom 1차 시험", "roster/homeroom 2차 시험", "byteacher 선생님", "week 주", "week 반", "care 볼 때", "letter 받는 분"]) expect(seen, "본 칸").toContain(x);
  expect(bad).toEqual([]);
});

test("표 상자 마지막 줄이 반만 잘려 보이지 않는다 · 반편성 표는 옆으로 넘치지 않는다", async ({ page }) => {
  await open(page, `class/${S.term}/roster`);
  await expect.poll(() => cut(page)).toEqual({ rolls: true, off: 0, wide: 0 });
  // 끝까지 굴려 둔 채 화면이 다시 그려져도 굴린 자리가 그대로
  const at = await page.locator("main.main .content .gridwrap").evaluate(async (g) => {
    g.scrollTop = g.scrollHeight; const before = g.scrollTop;
    document.querySelector("main.main .content")!.append(document.createElement("i")); // 화면이 다시 그려진 것과 같은 알림(본문 안 태그가 늚)
    for (let i = 0; i < 4; i++) await new Promise((ok) => requestAnimationFrame(ok));
    return [before, g.scrollTop, g.scrollHeight - g.clientHeight];
  });
  expect(at[0]).toBeGreaterThan(100);
  expect(Math.abs(at[1] - at[0])).toBeLessThanOrEqual(1);
  await page.goto(`/#/weiz/class/${S.term}/detail`);
  await expect(page.locator("main.main table.g.tt")).toBeVisible();
  await expect.poll(() => cut(page)).toEqual({ rolls: true, off: 0, wide: 0 });
});

test("날짜별 회차에서 반을 고르면 나오는 과목 순서 상자에 안쪽 여백이 있다", async ({ page }) => {
  await open(page, `class/${S.term}/detail`);
  await page.locator("main.main").getByLabel("반", { exact: true }).selectOption({ label: "가1반" });
  const pad = await page.getByTestId("class-order").evaluate((e) => { const r = e.getBoundingClientRect(), k = e.firstElementChild!.getBoundingClientRect(); return [k.left - r.left, k.top - r.top, r.bottom - k.bottom]; });
  expect(Math.min(...pad)).toBeGreaterThanOrEqual(10);
});

test("바뀐 내역 옆 창: [되돌리기]가 다 보이고, 굴려도 머리 줄이 창 머리에 붙는다", async ({ page }) => {
  await open(page, `class/${S.term}/roster`);
  await page.getByRole("button", { name: "바뀐 내역", exact: true }).click();
  const db = page.locator("dialog[open] .db");
  await expect(db.getByRole("button", { name: "되돌리기" }).first()).toBeVisible();
  const r = await db.evaluate((e) => { e.scrollTop = 330; const b = e.getBoundingClientRect(), th = e.querySelector("th")!.getBoundingClientRect(); return { over: e.scrollWidth - e.clientWidth, gap: Math.round(th.top - b.top) }; });
  expect(r).toEqual({ over: 0, gap: 0 });
});

test("모의고사 성적 입력(전체): 합계 머리글과 학년 · 삭제 칸이 잘리지 않는다", async ({ page }) => {
  await open(page, `mock/${S.mock}/input`);
  await page.locator("main.main").getByRole("tab", { name: "전체", exact: true }).click();
  await expect(page.locator("table.mki th", { hasText: "과학 합계" })).toBeVisible();
  const bad = await page.locator("table.mki").evaluate((t) => [...t.querySelectorAll<HTMLElement>("thead th, tbody tr:first-child td")].filter((x) => x.scrollWidth > x.clientWidth + 1).map((x) => `${x.textContent!.trim()} ${x.scrollWidth}/${x.clientWidth}`));
  expect(bad).toEqual([]);
  // 오른쪽에 칸이 더 있으면 알리고, 끝까지 밀면 사라진다
  const more = page.getByText("표 오른쪽에 칸이 더 있습니다");
  await expect(more).toBeVisible();
  await page.locator("main.main .content .gridwrap").evaluate((g) => { g.scrollLeft = g.scrollWidth; });
  await expect(more).toBeHidden();
});

test("모의고사 학생 넣기 창: 목록 마지막 줄이 반만 잘려 보이지 않는다", async ({ page }) => {
  await open(page, `mock/${S.mock}/input`);
  await page.getByRole("button", { name: "+ 학생 넣기", exact: true }).click();
  const row = page.locator("dialog[open] label.item");
  await expect(row.first()).toBeVisible();
  const r = await row.first().evaluate((e) => { const l = e.parentElement!, b = l.getBoundingClientRect().bottom; return { rolls: l.scrollHeight > l.clientHeight, off: Math.round(Math.min(...[...l.children].map((k) => Math.abs(k.getBoundingClientRect().bottom - b)))) }; });
  expect(r).toEqual({ rolls: true, off: 0 });
});
