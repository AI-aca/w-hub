// 새로 고친 학생 · 반편성에서 위 카드의 학생 수만큼 줄이 보인다(틀134). 전에는 표가 들어갈 자리가 몇 px 모자라면 상자를 묶고 줄 경계까지 줄여, 화면 맨 아래가 두 줄만큼 비어 있는데 마지막 학생이 상자 안에 숨었다(fit.ts).
//   창 높이를 바꿔 가며 '줄이 숨었으면 아래에 한 줄 들어갈 빈 자리가 없다' 도 본다. 자료는 모두 지어낸 가상 자료. 사진은 SHOTS_DIR 아래 last_row/.
import { execFileSync } from "node:child_process";
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";

const expect = base.configure({ timeout: 25_000 }), OPEN = { timeout: 60_000 };
test.describe.configure({ timeout: 180_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 20_000 });
const S: J = {}, OWNER = "owner@test.kr", shot = shooter("last_row"), N = 7;

test.beforeAll(async () => {
  test.setTimeout(150_000);
  resetDb();
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", "update core.workspace_areas set ready = true where area in ('class', 'scores_weekly', 'students')"], { stdio: "inherit" });
  const rq = await rqNew.newContext(), T = await token(rq, OWNER, "원장"), call = (a: string, b: J = {}): Promise<J> => apiCall(rq, a, b, T, "weiz");
  await call("classSetup", { kind: "course", name: "가상 과정" });
  const course = (await call("classMeta")).courses[0].id;
  await call("classSetup", { kind: "term", course_id: course, name: "가상 학기", starts_on: "2026-10-01", ends_on: "2027-02-28" });
  for (const name of ["가1반", "가2반", "가3반"]) await call("classSetup", { kind: "class", course_id: course, name });
  const m = await call("classMeta");
  S.term = m.terms[0].id;
  for (let i = 0; i < N; i++) {
    const id = (await call("studentSave", { name: `가상학생${11 + i}`, school_name: "가상중학교" })).id;
    await call("rosterAdd", { course_id: course, student_ids: [id] });
    await call("rosterSave", { course_id: course, student_id: id, field: "class_id", value: m.classes[i < 4 ? 0 : 1].id });
  }
  await rq.dispose();
});

interface Look { n: number; seen: number; row: number; blank: number; roll: number; cards: number }
/** 표 상자 안에서 온전히 보이는 줄 수 · 맨 아래 글 밑의 빈 자리 · 본문이 굴러가는 길이 */
const look = (page: Page): Promise<Look> => page.evaluate(() => {
  const c = document.querySelector<HTMLElement>("main.main>.content")!, g = c.querySelector<HTMLElement>(".gridwrap")!, end = g.getBoundingClientRect().bottom, floor = c.getBoundingClientRect().bottom;
  const rows = [...g.querySelectorAll("tbody tr")].map((r) => r.getBoundingClientRect());
  const cards = [...c.querySelectorAll(".kpis .kpi, .kpi")].reduce((a, k) => a + (Number(/(\d+)\s*명/.exec((k as HTMLElement).innerText)?.[1]) || 0), 0);
  return { n: rows.length, seen: rows.filter((r) => r.bottom <= end + 1).length, row: rows[0].height, blank: floor - Math.max(...[...c.children].map((k) => k.getBoundingClientRect().bottom)), roll: c.scrollHeight - c.clientHeight, cards };
});
const open = async (page: Page) => { await expect(page.locator(".gridwrap tbody tr")).toHaveCount(N, OPEN); await page.waitForTimeout(600); };

for (const w of [1707, 1280]) test(`학생·반편성 새로 고침(${w}): 보이는 줄 수 = 카드의 학생 수 · 창 높이를 바꿔도 빈 자리를 두고 숨기지 않음`, async ({ page }) => {
  await page.setViewportSize({ width: w, height: 897 });
  await openAs(page, OWNER, `/#/weiz/class/${S.term}/roster`, 60_000);
  await open(page);
  for (let i = 0; i < 2; i++) {
    await page.reload(); await open(page);
    if (!i) await shot(page, `${w}_새로_고친_뒤`);
    const a = await look(page);
    expect([a.seen, a.cards], `새로 고침 ${i + 1}번째: 보이는 줄 · 카드의 합`).toEqual([N, N]);
    expect(a.roll, "본문은 굴러가지 않음").toBeLessThanOrEqual(0);
  }
  for (let h = 860; h <= 960; h += 10) {
    await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(250);
    const a = await look(page);
    if (a.seen < a.n) expect(a.blank, `창 높이 ${h}: ${a.n - a.seen}줄이 숨었는데 맨 아래가 빔`).toBeLessThan(a.row + 14);
    if (a.roll <= 0) expect(a.blank, `창 높이 ${h}: 맨 아래 글이 창 끝에 붙지 않음`).toBeGreaterThanOrEqual(11);
  }
});
