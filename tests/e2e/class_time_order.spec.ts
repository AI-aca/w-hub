// 실전특강: 끝이 시작보다 이른 시각 · 기간은 저장 전에 칸 옆에서 알리고 막음(시간표 요일별 시간표 · 날짜별 수업 · 학기), 이미 그렇게 저장된 줄은 표에 표시. 자료는 모두 가상.
import { type APIRequestContext, expect as baseExpect, type Page, test } from "@playwright/test";
import { call, type J, OWNER, seedBase, seedNormal, sql } from "./click_audit_seed";
import { loginAs, prepare, resetDb, showPast } from "./fixtures";

const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ mode: "serial", timeout: 120_000 });
const S: J = {};
const WHY = "끝 시각은 시작 시각보다 늦어야 합니다.";
const term = async (rq: APIRequestContext) => await call(rq, S.owner, "classTerm", { term_id: S.term }, S.ws);
const shot = async (page: Page, n: string) => {
  for (const w of [1707, 1280]) { await page.setViewportSize({ width: w, height: 897 }); await page.waitForTimeout(300); await page.screenshot({ path: `test-results/shots/time_order_${n}_${w}.png` }); }
  await page.setViewportSize({ width: 1707, height: 897 });
};
async function open(page: Page, scr: string): Promise<void> {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.email);
  await page.goto(`/#/${S.ws}/class/${S.term}/${scr}`);
  await expect(page.locator(".loading")).toHaveCount(0);
}

test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me));
  S.owner = owner; S.ws = S.wsA;
  S.term = ((await call(request, owner, "classMeta", {}, S.ws)).terms as J[]).find((t) => t.name === "가상 학기")!.id;
});

test("요일별 시간표 · 날짜별 수업: 끝이 시작보다 이르거나 같으면 칸 옆에 알리고 [저장]이 꺼짐 → 고치면 저장됨", async ({ page, request }) => {
  const before = await term(request);
  for (const [scr, btn, list, name] of [["summary", "+ 시간대 추가", "slots", "시간대 추가"], ["detail", "+ 회차 추가", "sessions", "회차 추가"]] as const) {
    if (scr === "summary") await open(page, scr); else { await page.goto(`/#/${S.ws}/class/${S.term}/${scr}`); await expect(page.locator(".loading")).toHaveCount(0); }
    await page.getByRole("button", { name: btn }).click();
    const d = page.getByRole("dialog", { name, exact: true }), save = d.getByRole("button", { name: "저장", exact: true });
    if (scr === "detail") await d.getByLabel("날짜").fill("2026-11-04");
    await d.getByLabel("시작").fill("19:00");
    await expect(d.getByText(WHY), "하나만 넣으면 알리지 않음").toHaveCount(0);
    for (const end of ["18:00", "19:00"]) {
      await d.getByLabel("끝").fill(end);
      await expect(d.getByText(WHY)).toBeVisible();
      await expect(save).toBeDisabled();
    }
    await shot(page, `${scr}_막힘`);
    expect((await term(request))[list].length, "저장되지 않음").toBe(before[list].length);
    await d.getByLabel("끝").fill("20:30");
    await expect(d.getByText(WHY)).toHaveCount(0);
    await save.click();
    await expect(d).toHaveCount(0);
    const now = (await term(request))[list] as J[];
    expect(now.length).toBe(before[list].length + 1);
    expect(now.some((x) => x.start_t === "19:00" && x.end_t === "20:30")).toBe(true);
  }
});

test("이미 뒤바뀐 채 저장된 시간대 · 회차 · 학기는 표에 표시 · 고치기 창에서도 알림 · 학기를 통째로 뒤로 미루기는 됨", async ({ page, request }) => {
  sql(`update class.slots set start_t = '19:00', end_t = '18:00' where term_id = ${S.term} and start_t = '19:00'`);
  sql(`update class.sessions set start_t = '19:00', end_t = '18:00' where term_id = ${S.term} and start_t = '19:00'`);
  await open(page, "summary");
  await expect(page.locator("table.tt [data-bad-time]")).toHaveText(["끝 시각이 이름"]);
  await shot(page, "summary_표시");
  await page.locator("table.tt tr", { has: page.locator("[data-bad-time]") }).getByRole("button", { name: /시간 고치기/ }).click();
  await expect(page.getByRole("dialog", { name: "시간대 고치기" }).getByText(WHY)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await page.goto(`/#/${S.ws}/class/${S.term}/detail`);
  await showPast(page);
  await expect(page.locator("[data-bad-time]")).toHaveText(["끝 시각이 이름"]);
  await shot(page, "detail_표시");

  // 학기: 뒤바뀐 기간은 막고, 두 날짜를 함께 뒤로 미루면(시작일이 옛 끝나는 날보다 늦음) 그대로 저장됨
  await page.goto(`/#/${S.ws}/class/${S.term}/setup`);
  const t = page.locator("tr", { hasText: "가상 학기" }).first(), d = page.getByRole("dialog", { name: "학기 고치기" });
  await t.getByRole("button", { name: /고치기/ }).click();
  await d.getByLabel("시작일").fill("2030-05-01");
  await d.getByLabel("끝나는 날").fill("2030-04-01");
  await expect(d.getByText("끝나는 날이 시작일보다 이릅니다.")).toBeVisible();
  await expect(d.getByRole("button", { name: "저장", exact: true })).toBeDisabled();
  await shot(page, "term_막힘");
  await d.getByLabel("끝나는 날").fill("2030-08-31");
  await d.getByRole("button", { name: "저장", exact: true }).click();
  await expect(d).toHaveCount(0);
  const now = ((await call(request, S.owner, "classMeta", {}, S.ws)).terms as J[]).find((x) => x.id === S.term)!;
  expect([now.starts_on, now.ends_on]).toEqual(["2030-05-01", "2030-08-31"]);
  sql(`update class.terms set starts_on = '2030-09-01' where id = ${S.term}`);
  await page.reload();
  await expect(t.locator("[data-bad-time]")).toHaveText("끝나는 날이 이름");
});
