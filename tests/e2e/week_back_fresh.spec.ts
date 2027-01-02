// 주간 기록: 붙여넣은 점수를 저장하는 사이 다른 화면에 갔다가 표로 돌아왔을 때(할 일 156번). 표를 받는 중에 저장이 끝나면 그 표에는 옛 점수가 들어 있으므로, 받기가 끝난 뒤 한 번 더 받아야 한다.
//   전에는 받는 중이면 '저장 뒤 다시 받기'를 건너뛰어 새로 고칠 때까지 옛 점수가 보였다(저장은 되어 있음). 자료는 모두 지어낸 가상 자료.
import { expect, type Page, test } from "@playwright/test";
import { type Call, caller, day, seedCourse, WS as A } from "./class_walk_kit";
import { type J, openAs, shooter } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdNext } from "./hold_kit";
import { SHEET_RULES } from "./sheet_rules";
import { API } from "./urls";

test.describe.configure({ mode: "default", timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 20_000 });
const LOAD = { timeout: 30_000 }, S: J = {}, shot = shooter("week_back_fresh");
let wk: Call;
test.beforeAll(async ({ playwright }) => {
  test.setTimeout(120_000); resetDb(); wk = await caller(playwright);
  S.w = await seedCourse(wk, { name: "가상 돌아온과정", term: [day(-60), day(60)], classes: ["가상가반"], subjects: [["가상기하", "수학"]], students: [["가상하나", "가상가반"], ["가상두리", "가상가반"]] });
  await wk("rulesSave", { course_id: S.w.course, term_id: S.w.term, ...SHEET_RULES });
  await wk("sessionSave", { term_id: S.w.term, on_date: day(-3), start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [{ class_id: S.w.cls.가상가반, subject_id: S.w.sub.가상기하 }] });
  S.week = ((await wk("classTerm", { term_id: S.w.term })).weeks as J[]).find((x) => x.label === "1주차")!.id;
});
const dlg = (p: Page, name: string) => p.getByRole("dialog", { name }), now = (p: Page) => p.locator('main [data-f="test"]');
const url = (view: string, x: string | number) => `#/${A}/class/${S.w.term}/week/${view}/${S.w.cls.가상가반}/${S.w.sub.가상기하}/${x}`;
const go = (p: Page, h: string) => p.evaluate((x) => { location.hash = x; }, h);
/** 70 · 71 을 넣어 두고 80 · 81 을 붙여넣는다. 저장은 서버에 닿기 전에 붙잡아 둠 */
async function paste(p: Page): Promise<() => Promise<void>> {
  await openAs(p, "owner@test.kr", `/${url("now", S.week)}`, 45_000); const c = now(p); await expect(c).toHaveCount(2, LOAD);
  await c.nth(0).fill("70"); await c.nth(0).press("Tab"); await c.nth(1).fill("71"); await c.nth(1).press("Tab"); await expect(p.locator(".head")).toContainText("저장됨", LOAD);
  let free = () => {}, held = false, done = false; const gate = new Promise<void>((ok) => { free = ok; });
  await p.route(API, async (r) => { if ((r.request().postDataJSON() as J | null)?.action !== "recordsPaste") return r.fallback(); held = true; await gate; const x = await r.fetch(); await r.fulfill({ response: x }); done = true; });
  await p.getByRole("button", { name: "엑셀에서 붙여넣기", exact: true }).click(); const d = dlg(p, "엑셀에서 붙여넣기"); await d.getByLabel("붙여넣을 항목").selectOption("test"); await d.getByLabel("붙여넣을 내용").fill("80\n81"); await d.getByRole("button", { name: "넣기", exact: true }).click();
  await dlg(p, "이미 값이 있는 칸을 바꿉니다").getByRole("button", { name: "계속" }).click(); await expect.poll(() => held, LOAD).toBe(true);
  return async () => { free(); await expect.poll(() => done, LOAD).toBe(true); };
}
/** 저장 중인 창에서 옮김: "옮겨도 저장은 끝까지 됩니다" */
const moveOn = async (p: Page, h: string) => { await go(p, h); await dlg(p, "화면을 옮길까요?").getByRole("button", { name: "옮기기", exact: true }).click(); };
const both = async (p: Page, name: string) => { await shot(p, name); await p.setViewportSize({ width: 1280, height: 800 }); await shot(p, `${name}_1280`); await p.setViewportSize({ width: 1707, height: 897 }); };

test("주차별 표: 다른 화면에 갔다가 돌아와 표를 받는 사이 붙여넣기가 저장됨 → 새 점수가 보임", async ({ page: p }) => {
  const saved = await paste(p); await moveOn(p, `#/${A}/students`); await expect(p.locator("nav.menu a.on").filter({ hasText: "학생" })).toHaveCount(1, LOAD);
  const h = await holdNext(p, "weekSheet"); await p.goBack(); await expect.poll(h.held, LOAD).toBe(true); await saved(); h.free(); // 옛 점수가 든 답이 저장보다 늦게 옴
  await expect.poll(async () => [await now(p).nth(0).inputValue(), await now(p).nth(1).inputValue()], LOAD).toEqual(["80", "81"]); await both(p, "1_주차별_돌아온뒤");
});
test("항목별 표: 붙여넣기를 저장하는 사이 항목별로 옮겨 표를 받는 중에 저장됨 → 새 점수가 보임", async ({ page: p }) => {
  const saved = await paste(p), h = await holdNext(p, "weekItemGrid"); await moveOn(p, url("item", "test")); await expect.poll(h.held, LOAD).toBe(true); await saved(); h.free();
  const vals = () => p.locator("main table input").evaluateAll((xs) => xs.map((x) => (x as HTMLInputElement).value).filter(Boolean));
  await expect.poll(vals, LOAD).toEqual(["80", "81"]); await both(p, "2_항목별_옮긴뒤");
});
test("저장이 겹치지 않으면 돌아올 때 표를 한 번만 받음", async ({ page: p }) => {
  const saved = await paste(p); await moveOn(p, `#/${A}/students`); await expect(p.locator("nav.menu a.on").filter({ hasText: "학생" })).toHaveCount(1, LOAD); await saved(); await p.waitForTimeout(800);
  let n = 0; p.on("request", (r) => { if ((r.postData() ?? "").includes('"weekSheet"')) n++; });
  await p.goBack(); await expect.poll(async () => await now(p).count() && await now(p).nth(0).inputValue(), LOAD).toBe("80"); await p.waitForTimeout(1500); expect(n).toBe(1);
});
