// 요구 네 가지(11 · 30 · 31 · 63) — 원장님 노트북 화면 1707x897. 자료는 모두 지어낸 가상 자료.
//   11 통계의 막대그래프가 카드 폭을 쓰고 글자는 늘어나지 않음 · 만점 막대는 무늬 없는 옅은 색 / 30 짧은 글 칸은 가운데
//   31 창 · 옆 창 안 표에도 칸 사이 세로 선 / 63 표의 머리 칸은 비지 않음(단추 칸도 이름이 있음)
// SHOT_TAG=전 이면 재지 않고 '전' 사진만 찍는다(고치기 전 화면).
import { execFileSync } from "node:child_process";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { diagAccounts, diagPaper, diagTake, WS as DIAG } from "./diag_kit";
import { resetDb } from "./fixtures";
import { seedTermMock } from "./term_mock_seed";

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(resetDb);
const TAG = process.env.SHOT_TAG ?? "후", BEFORE = TAG === "전";
const save = shooter("demand_four");
const S: J = {};
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 30_000 });
/** 사진(보고용): 창이 다 뜬 뒤 · 작업공간 · 센터 이름은 가림 */
const shot = async (page: Page, name: string, at?: Locator) => {
  await at?.evaluate((e) => e.scrollIntoView({ block: "center" }));
  await page.evaluate(async (hide: string[]) => {
    const ends = document.getAnimations().filter((a) => Number.isFinite(Number(a.effect?.getComputedTiming().endTime)));
    await Promise.all(ends.map((a) => a.finished.catch(() => null)));
    for (const e of document.querySelectorAll<HTMLElement>('.top [role="tablist"], .top .chip.wsname, .area-card h3')) e.style.visibility = "hidden";
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let x = w.nextNode(); x; x = w.nextNode()) for (const h of hide) if (x.nodeValue?.includes(h)) x.nodeValue = x.nodeValue.split(h).join("○○");
  }, S.hide ?? []);
  await save(page, `${name}_${TAG}`);
};
/** 보이는 목록 표(table.t, 종이 빼고) 전부: 빈 머리 칸 · 세로 선 없는 칸 */
const flaws = (page: Page) => page.evaluate(() => {
  const out: string[] = [];
  for (const t of document.querySelectorAll<HTMLTableElement>("main table.t, dialog[open] table.t")) {
    if (t.closest(".rp-page, .paper") || t.classList.contains("rp-t") || !t.getClientRects().length) continue;
    const name = t.getAttribute("aria-label") ?? (t.tHead?.textContent ?? "").trim().slice(0, 30);
    for (const h of t.querySelectorAll("thead th")) if (!h.textContent?.trim() && !h.querySelector("input")) out.push(`${name}: 빈 머리 칸`);
    const bare = [...t.querySelectorAll("tr > :is(th,td):not(:last-child)")].filter((c) => parseFloat(getComputedStyle(c).borderRightWidth) < 0.5).length;
    if (bare) out.push(`${name}: 세로 선 없는 칸 ${bare}`);
  }
  return out;
});
const clean = async (page: Page, where: string) => { if (!BEFORE) expect(await flaws(page), where).toEqual([]); };
const mid = async (cell: Locator, why: string) => { if (!BEFORE) await expect(cell, why).toHaveCSS("text-align", "center"); };

test("준비: 진단 응시 셋 · 실전특강 학기 · 학생 · 모의고사 한 회", async ({ request }) => {
  test.setTimeout(90_000);
  S.T = await diagAccounts(request, "d4");
  await apiCall(request, "diagClassesSave", { grade: "중2", stamp: "0", rows: [{ name: "가상A반" }, { name: "가상B반" }] }, S.T.owner, DIAG);
  const p = await diagPaper(request, S.T.owner, "가상 네 요구", 40), q = p.q;
  for (const [nm, ans, cls] of [["가상학생일", { [q[0]]: "2", [q[1]]: "1,3", [q[2]]: "apple", [q[3]]: "가상 작문" }, "가상A반"], ["가상학생이", { [q[0]]: "1" }, "가상A반"], ["가상학생삼", { [q[0]]: "2", [q[2]]: "red car" }, "가상B반"]] as const) {
    const id = await diagTake(request, S.T.de, p.pid, nm, ans, cls);
    const g = await apiCall(request, "diagGradeGet", { attempt_id: id }, S.T.de, DIAG);
    const empty = Object.fromEntries(g.items.filter((x: J) => x.score == null).map((x: J) => [x.item_id, x.max - 1]));
    if (Object.keys(empty).length) await apiCall(request, "diagGradeSave", { attempt_id: id, ver: g.attempt.ver, scores: empty, confirm: true }, S.T.de, DIAG);
  }
  S.pid = p.pid;

  S.owner = await token(request, "owner@test.kr", "원장");
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly', 'scores_mock')`);
  const call = (a: string, b: J = {}) => apiCall(request, a, b, S.owner, "weiz");
  const cs = (await call("me")).centers as J[];
  S.hide = [...new Set(cs.map((c) => String(c.name)))].filter((x) => !/달빛|물빛/.test(x));
  const cid = cs.find((c) => c.workspace_id === "weiz" && c.name === "달빛(지역)")!.id;
  await call("staffSave", { name: "가상강사" });
  await call("classSetup", { kind: "course", name: "가상 과정" });
  const course = (await call("classMeta")).courses[0].id;
  await call("classSetup", { kind: "term", course_id: course, name: "가상 학기", starts_on: "2026-03-01", ends_on: "2026-12-31" });
  await call("classSetup", { kind: "subject", course_id: course, name: "대수", category: "수학" });
  await call("classSetup", { kind: "subject", course_id: course, name: "물리", category: "과학" });
  await call("classSetup", { kind: "class", course_id: course, name: "가상일반" });
  const m = await call("classMeta");
  S.term = m.terms[0].id; S.cls = m.classes[0].id;
  await call("sessionSave", { term_id: S.term, on_date: "2026-03-07", start_t: "10:00", end_t: "12:00", week_label: "1주", mock: true, cells: [{ class_id: S.cls, subject_id: m.subjects[0].id, staff_id: m.staff[0].id }] });
  const rows: J[] = [];
  for (const [nm, a, b] of [["가상갑", 40, 15], ["가상을", 30, 30]] as const) {
    const s = await call("studentSave", { name: nm, center_id: cid, school_name: "가상중학교" });
    await call("rosterAdd", { course_id: course, student_ids: [s.id] });
    const r = (await call("rosterList", { course_id: course })).rows.find((x: J) => x.student_id === s.id);
    await call("rosterSave", { course_id: course, student_id: s.id, ver: r.ver, class_id: S.cls });
    rows.push({ student_id: s.id, m: a, s: b });
  }
  await seedTermMock((a, b) => call(a, b), { term_id: S.term, school_year: 2026, round: 1, date: "2026-03-07", mathMax: 40, sciMax: 30, rows: rows as never, title: "가상 모의 1회", cutoffs: [{ name: "서울", math: 90, sci: 60 }] });
});

test("11 통계 막대그래프: 카드 폭 · 글자 크기 그대로 · 만점은 무늬 없는 옅은 색 · 좁은 화면은 밖으로 넘치지 않음", async ({ page }) => {
  await openAs(page, "d4-de@test.kr", `/#/${DIAG}/diag/stats?p=${S.pid}&t=students`);
  const g = page.locator("svg[aria-label='영역별 평균 점수']"), h = page.locator("svg[aria-label='중2 학급별 평균 점수'], svg[aria-label$='학급별 평균 점수']").first();
  await expect(g).toBeVisible();
  await shot(page, "11_학생통계", g);
  await shot(page, "11_학급별평균", h);
  if (!BEFORE) {
    /** 그림 폭 ÷ 카드 안쪽 폭 · 막대가 차지하는 끝에서 끝 ÷ 그림 폭 */
    const fill = (l: Locator) => l.evaluate((s) => {
      const cb = s.closest(".cb")!, cs = getComputedStyle(cb), inner = cb.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), b = s.getBoundingClientRect(), pad = parseFloat(getComputedStyle(s.parentElement!).paddingLeft);
      const bars = [...s.querySelectorAll("rect")].filter((r) => !r.closest("defs")).map((r) => r.getBoundingClientRect());
      return { card: (b.width + pad) / inner, span: (Math.max(...bars.map((r) => r.right)) - Math.min(...bars.map((r) => r.left))) / b.width, wide: s.getAttribute("aria-label") !== "영역별 평균 점수" || bars.every((r) => r.width <= 56),
        off: [...s.querySelectorAll("rect")].filter((r) => { const x = r.getBoundingClientRect(), y = r.nextElementSibling!.getBoundingClientRect(); return s.getAttribute("aria-label") === "영역별 평균 점수" ? Math.abs((x.left + x.right) / 2 - (y.left + y.right) / 2) > 1.5 : Math.abs(y.left - x.right - 6) > 2; }).length, out: bars.some((r) => r.right > b.right + 1 || r.left < b.left - 1) };
    });
    for (const [l, nm] of [[g, "영역별 평균"], [h, "학급별 평균"]] as const) {
      const f = await fill(l);
      expect(f.card, `${nm}: 그림이 카드 폭을 씀`).toBeGreaterThan(0.98);
      expect(f.span, `${nm}: 막대가 그림 폭에 퍼짐`).toBeGreaterThan(0.7);
      expect(f.wide, `${nm}: 막대 하나는 56px 까지(세로 막대)`).toBe(true);
      expect(f.off, `${nm}: 숫자가 제 막대에서 벗어난 곳`).toBe(0);
      expect(f.out, `${nm}: 막대가 그림 밖으로 안 나감`).toBe(false);
    }
    expect(await g.locator("text").first().evaluate((t) => t.getBoundingClientRect().height), "글자는 늘어나지 않음").toBeLessThan(16);
    await expect(page.getByTestId("diag-student-stats").locator("rect[fill^='url(']"), "무늬 겹친 막대 없음").toHaveCount(0);
    const full = await page.evaluate(() => { const i = document.createElement("i"); i.style.color = "var(--p-full)"; document.body.append(i); const c = getComputedStyle(i).color; i.remove(); return c; });
    const fulls = g.locator("rect", { has: page.locator("title", { hasText: "만점" }) });
    expect(await fulls.count(), "만점 막대").toBeGreaterThan(1);
    for (const r of await fulls.all()) await expect(r).toHaveCSS("fill", full);
  }
  await clean(page, "학생 통계");
  await page.goto(`/#/${DIAG}/diag/stats?p=${S.pid}`);
  const c = page.locator("svg[aria-label='배점별 문항 수']");
  await expect(c).toBeVisible();
  await shot(page, "11_문항통계_배점별", c);
  if (!BEFORE) {
    expect(await c.evaluate((s) => (s.getBoundingClientRect().width + 40) / s.parentElement!.clientWidth), "배점별 문항 수").toBeGreaterThan(0.98);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/#/${DIAG}/diag/stats?p=${S.pid}&t=students`);
    await expect(g).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "390: 화면이 옆으로 밀리지 않음").toBe(true);
    await shot(page, "11_학생통계_390", g);
  }
});

test("30 · 63 메뉴 켜기·끄기: 위 띠 메뉴 가운데 · 단추 칸 머리 글", async ({ page }) => {
  await openAs(page, "owner@test.kr", "/#/weiz/admin/areas");
  const t = page.locator(".area-card").first();
  await expect(t.locator("tbody tr").first()).toBeVisible();
  await shot(page, "30_63_영역열기닫기");
  await mid(t.locator("tbody tr").first().locator("td").nth(1), "위 띠 메뉴");
  if (!BEFORE) await expect(t.locator("thead th").last()).toHaveText("켜기 · 끄기");
  await clean(page, "메뉴 켜기·끄기");
});

test("30 · 31 · 63 평가 › 학생 상세 옆 창 · 바뀐 내역 옆 창", async ({ page }) => {
  await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/dash/${S.cls}`);
  await idle(page);
  await page.getByRole("link", { name: "가상갑 성적 자세히" }).click();
  const d = page.getByRole("dialog", { name: "학생 상세" });
  const adm = d.locator("table.t").filter({ has: page.locator("th", { hasText: "영재학교" }) }), mk = d.getByRole("table", { name: "가상갑 모의고사 회차" });
  await expect(mk).toBeVisible();
  await shot(page, "30_31_학생상세_영재학교표", adm);
  await shot(page, "31_63_학생상세_회차표", mk);
  await mid(adm.locator("tbody td").first(), "영재학교 이름");
  if (!BEFORE) await expect(mk.locator("thead th").last()).toHaveText("빼기 · 다시 넣기");
  await clean(page, "학생 상세 옆 창");
  await mk.locator("tbody tr").first().getByRole("button", { name: "1회 계산에서 빼기" }).click();
  await d.getByLabel("1회 빼는 까닭").fill("시험 날 몸이 아팠음(가상)");
  await d.getByRole("button", { name: "빼기 저장" }).click();
  await expect(mk.getByRole("button", { name: "1회 다시 넣기" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "바뀐 내역" }).click();
  const lg = page.getByRole("table", { name: "바뀐 내역" });
  await expect(lg.locator("tbody tr").filter({ hasText: "모의고사 빼기" }).first()).toBeVisible();
  await shot(page, "30_31_바뀐내역");
  await mid(lg.locator("tbody tr").first().locator("td").nth(3), "대상");
  await clean(page, "바뀐 내역 옆 창(평가)");
  await page.keyboard.press("Escape");
  await page.goto(`/#/weiz/class/${S.term}/math`);
  await idle(page);
  await page.getByRole("button", { name: "바뀐 내역" }).click();
  await expect(lg).toBeVisible();
  if (!BEFORE) await expect(lg.locator("thead th").last()).toHaveText("되돌리기");
  await clean(page, "바뀐 내역 옆 창(진도)");
});
