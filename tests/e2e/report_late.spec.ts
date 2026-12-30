// 실전특강 › 학생 리포트: 저장이 끝나기 전에 화면을 열거나 옮겨도, 저장이 끝나면 새 값이 보인다(보기 창 틀73 · 발송 기록 틀76). 자료는 모두 가상.
//   사진은 확인 앞에서 찍는다 — 같은 시험을 고치기 전 코드로 돌리면 고치기 전 모습이 남는다.
import { expect as baseExpect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { seedTermMock } from "./term_mock_seed";
import { seedReport } from "./report_seed";
import { API } from "./urls";

const expect = baseExpect.configure({ timeout: 45_000 });
const S: J = {};
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const url = (scr: string) => `/#/weiz/class/${S.term}/${scr}`;
const ONE = "가상걷기일";

test.beforeEach(({ page }) => { test.setTimeout(300_000); page.setDefaultTimeout(45_000); });
test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  S.owner = await token(request, "owner@test.kr", "원장");
  await call(request, "classSetup", { kind: "course", name: "가상 늦은 저장" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "[시험] 늦은 저장", starts_on: "2026-03-01", ends_on: "2026-06-30" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상평가반" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "가상대수", category: "수학" });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id; S.cls = m.classes[0].id; S.sub = m.subjects[0].id;
  const id: J = {};
  for (const n of [ONE, "가상걷기이"]) {
    id[n] = (await call(request, "studentSave", { name: n })).id;
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [id[n]] });
    const r = ((await call(request, "rosterList", { course_id: S.course })).rows as J[]).find((x) => x.student_id === id[n])!;
    await call(request, "rosterSave", { course_id: S.course, student_id: id[n], ver: r.ver, class_id: S.cls });
  }
  for (const [i, d] of ["2026-03-07", "2026-03-14", "2026-03-21"].entries()) await seedTermMock((a, b) => call(request, a, b), { term_id: S.term, school_year: 2098, round: i + 1, date: d, mathMax: 40, sciMax: 30,
    rows: [{ student_id: id[ONE], m: 36, s: 27 }, { student_id: id["가상걷기이"], m: 18, s: 12 }] });
  const t = await call(request, "sessionSave", { term_id: S.term, on_date: "2026-03-18", start_t: "10:00", end_t: "12:00", week_label: "가상 2주", cells: [{ class_id: S.cls, subject_id: S.sub, staff_id: null, note: "" }] });
  const s = (t.sessions as J[]).find((x) => x.on_date === "2026-03-18")!;
  S.week = ((await call(request, "classTerm", { term_id: S.term })).weeks as J[]).find((w) => w.label === "가상 2주")!.id;
  for (const [n, v] of [[ONE, 90], ["가상걷기이", 40]] as const) await call(request, "recordSave", { session_id: s.id, class_id: S.cls, student_id: id[n], field: "test", value: v });
  await seedReport((a, b) => call(request, a, b), S.term);
});

const shot = async (page: Page, n: string) => {
  for (const w of [1280, 1707]) {
    await page.setViewportSize({ width: w, height: 897 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `test-results/shots/report_late/${n}_${w}.png` });
  }
};
/** 그 저장을 서버에 가기 전에 붙잡아 둔다(놓기 전에 읽은 자료에는 앞 값). held = 붙잡은 수 · free() = 놓고 답이 올 때까지 */
async function hold(page: Page, action: string): Promise<{ held: () => number; free: () => Promise<void> }> {
  let go = () => {}, n = 0;
  const gate = new Promise<void>((ok) => { go = ok; }), is = (d: string | null) => (d ?? "").includes(`"action":"${action}"`);
  await page.route(API, async (r) => { if (is(r.request().postData())) { n++; await gate; } await r.fallback(); });
  return { held: () => n, free: async () => { const done = page.waitForResponse((r) => r.url() === API && is(r.request().postData())); go(); await done; } };
}
/** 새로 고치지 않고 주소만 옮김 */
const move = (page: Page, scr: string) => page.evaluate((h) => { location.hash = h; }, url(scr).slice(2));
const memo = (page: Page) => page.getByLabel(`${ONE} 메모`, { exact: true });

test("73 점수 저장이 끝나기 전에 연 리포트 보기 창: 저장이 끝나면 창을 닫지 않아도 새 점수", async ({ page }) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  await openAs(page, "owner@test.kr", url(`week/now/${S.cls}/${S.sub}/${S.week}`), 45_000);
  const cell = page.locator(`main [data-f="test"][aria-label^="${ONE} "]`).first();
  await expect(cell).toHaveValue("90");
  const h = await hold(page, "recordSave");
  await cell.fill("50"); await cell.press("Tab");
  await expect.poll(h.held).toBe(1);
  await move(page, `report/${S.cls}/1`);
  await page.getByRole("button", { name: `${ONE} 리포트 보기`, exact: true }).click();
  const v = page.getByRole("dialog", { name: "학생 리포트" }), habit = v.locator(".pv-pages table.rp-t", { hasText: "출결 점수" });
  await expect(habit).toContainText("90.0");
  await h.free();
  await expect(habit).toContainText("50.0", { timeout: 10_000 }).catch(() => {}); // 고치기 전에는 끝까지 앞 점수 — 사진은 그때 모습
  await habit.scrollIntoViewIfNeeded();
  await shot(page, "73_저장끝난뒤_보기창");
  await expect(habit).toContainText("50.0");
  await expect(habit).not.toContainText("90.0");
});

test("76 메모 저장이 끝나기 전에 [리포트]에 갔다 온 발송 기록: 저장이 끝나면 쓴 메모가 보임", async ({ page }) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  await openAs(page, "owner@test.kr", url(`reportsend/${S.cls}/1`), 45_000);
  const h = await hold(page, "sendSave");
  await memo(page).fill("가상 전화함"); await memo(page).press("Tab");
  await expect.poll(h.held).toBe(1);
  await page.getByRole("tab", { name: "리포트", exact: true }).click();
  await expect(page.getByRole("button", { name: `${ONE} 리포트 보기`, exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "보낸 날 적기", exact: true }).click();
  await expect(memo(page)).toBeVisible();
  await expect(page.locator(".loading")).toHaveCount(0);
  await h.free();
  await expect(memo(page)).toHaveValue("가상 전화함", { timeout: 10_000 }).catch(() => {});
  await shot(page, "76_1_메모");
  await expect(memo(page)).toHaveValue("가상 전화함");
  await page.reload();
  await expect(memo(page)).toHaveValue("가상 전화함");
});

test("실행 계획 저장이 끝나기 전에 [고치기]를 다시 열어도(닫았다가 · 화면을 옮겼다가): 저장이 끝나면 쓴 글이 보임", async ({ page }) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  await openAs(page, "owner@test.kr", url(`report/${S.cls}/1`), 45_000);
  const sheet = page.getByRole("dialog", { name: new RegExp(`${ONE} 리포트 .* 총평·계획 쓰기`) });
  const edit = async () => { await page.getByRole("button", { name: `${ONE} 총평·계획 쓰기`, exact: true }).click(); await expect(sheet.getByLabel("실행 계획 1 제목", { exact: true })).toBeVisible(); };
  const box = sheet.getByLabel("실행 계획 1 제목", { exact: true });
  for (const [n, text, away] of [["91_닫았다_열기", "가상 첫 계획", false], ["92_옮겼다_열기", "가상 둘째 계획", true]] as const) {
    await edit();
    const h = await hold(page, "reportPlanSave");
    await box.fill(text); await box.press("Tab");
    await expect.poll(h.held).toBe(1);
    await sheet.getByRole("button", { name: "닫기" }).first().click();
    await expect(sheet).toHaveCount(0);
    if (away) { await page.getByRole("tab", { name: "보낸 날 적기", exact: true }).click(); await expect(memo(page)).toBeVisible(); await page.getByRole("tab", { name: "리포트", exact: true }).click(); }
    await edit();
    await expect.soft(box, "보내는 중인 내 글이 보임(앞 값이 아님)").toHaveValue(text, { timeout: 3_000 });
    await h.free();
    await expect(box).toHaveValue(text, { timeout: 10_000 }).catch(() => {});
    await shot(page, n);
    await expect.soft(box, "저장이 끝나면 쓴 글").toHaveValue(text);
    await page.unrouteAll({ behavior: "wait" });
    await page.reload();
    await edit();
    await expect(box, "새로 고쳐도 그대로").toHaveValue(text);
    await sheet.getByRole("button", { name: "닫기" }).first().click();
  }
});

// 틀101: 보내는 중에 닫았다 열어 이어 쓰면 먼저 쓴 글이 말없이 사라졌다(다시 연 칸에 앞 값이 보여 그 뒤에 이어 씀)
for (const [n, label, action, away] of [
  ["101_1_계획", "실행 계획 2 학원에서 할 일", "reportPlanSave", false], ["101_2_계획_옮김", "실행 계획 3 가정에서 할 일", "reportPlanSave", true],
  ["101_3_총평", "총평", "reportTextSave", false], ["101_4_총평_옮김", "총평", "reportTextSave", true]] as const) {
  test(`101 ${n}: 저장 중에 닫았다${away ? "(화면도 옮겼다)" : ""} 열어 이어 쓰면 먼저 쓴 글 뒤에 이어짐`, async ({ page }) => {
    await page.setViewportSize({ width: 1707, height: 897 });
    await openAs(page, "owner@test.kr", url(`report/${S.cls}/1`), 45_000);
    const sheet = page.getByRole("dialog", { name: new RegExp(`${ONE} 리포트 .* 총평·계획 쓰기`) });
    const edit = async () => { await page.getByRole("button", { name: `${ONE} 총평·계획 쓰기`, exact: true }).click(); await expect(sheet.getByLabel("실행 계획 1 제목", { exact: true })).toBeVisible(); };
    const shut = async () => { await sheet.getByRole("button", { name: "닫기" }).first().click(); await expect(sheet).toHaveCount(0); };
    const box = sheet.getByLabel(label, { exact: true }), old = `가상 옛 글 ${n}`, mine = `가상 먼저 글 ${n}`;
    await edit();
    const was = page.waitForResponse((r) => r.url() === API && (r.request().postData() ?? "").includes(`"action":"${action}"`));
    await box.fill(old); await box.press("Tab"); await was;
    await shut(); await page.reload(); await edit();
    await expect(box).toHaveValue(old);
    const h = await hold(page, action);
    await box.fill(mine); await box.press("Tab");
    await expect.poll(h.held).toBe(1);
    await shut();
    if (away) { await page.getByRole("tab", { name: "보낸 날 적기", exact: true }).click(); await expect(memo(page)).toBeVisible(); await page.getByRole("tab", { name: "리포트", exact: true }).click(); }
    await edit();
    await expect.soft(box, `${n} 다시 열 때 보내는 중인 글이 보임`).toHaveValue(mine, { timeout: 3_000 });
    await box.scrollIntoViewIfNeeded();
    await shot(page, `${n}_a_다시_연_때`);
    await box.press("End"); await box.press("ControlOrMeta+End");
    await box.pressSequentially(" 뒤에 더"); await box.press("Tab");
    await h.free();
    await expect(sheet.locator('[aria-invalid="true"]')).toHaveCount(0);
    await page.waitForTimeout(1500);
    await shot(page, `${n}_b_이어_쓴_뒤`);
    await expect.soft(box, `${n} 먼저 쓴 글 뒤에 이어짐`).toHaveValue(`${mine} 뒤에 더`, { timeout: 5_000 });
    await expect(page.getByTestId("class-conflict"), "내 글끼리는 겹침을 묻지 않음").toHaveCount(0);
    await page.unrouteAll({ behavior: "wait" });
    await page.reload(); await edit();
    await expect.soft(box, `${n} 새로 고쳐도 그대로`).toHaveValue(`${mine} 뒤에 더`, { timeout: 10_000 });
    await shut();
  });
}

test("101 학생 상세 1지망: 저장 중에 화면을 옮겼다 와도 고른 학교가 보임", async ({ page }) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  await openAs(page, "owner@test.kr", url(`dash/${S.cls}`), 45_000);
  const see = async () => { await page.getByRole("link", { name: `${ONE} 성적 자세히`, exact: true }).click(); await expect(sel).toBeVisible(); };
  const sel = page.locator("dialog.ev-sheet").getByLabel("1지망", { exact: true });
  await see();
  const h = await hold(page, "hopeSave"), v = await sel.locator("option").nth(1).getAttribute("value");
  await sel.selectOption(v!);
  await expect.poll(h.held).toBe(1);
  await page.locator("dialog.ev-sheet").getByRole("button", { name: "닫기" }).first().click();
  await move(page, `report/${S.cls}/1`);
  await expect(page.getByRole("button", { name: `${ONE} 리포트 보기`, exact: true })).toBeVisible();
  const again = page.waitForResponse((r) => r.url() === API && (r.request().postData() ?? "").includes('"action":"evalClass"'));
  await move(page, `dash/${S.cls}`);
  await again; // 돌아와 다시 받은 자료(서버의 앞 값)가 그려진 뒤에 본다
  await see();
  await page.waitForTimeout(800);
  await shot(page, "101_5_지망_다시_연_때");
  await expect.soft(sel, "보내는 중인 학교가 보임").toHaveValue(v!, { timeout: 3_000 });
  await h.free();
  await expect(sel).toHaveValue(v!);
  await page.reload();
  await expect(sel.or(page.getByRole("link", { name: `${ONE} 성적 자세히`, exact: true })).first()).toBeVisible();
  if (!(await sel.isVisible())) await see();
  await expect(sel, "새로 고쳐도 그대로").toHaveValue(v!);
});

test("76 안내 문구 틀 저장이 끝나기 전에 연 발송 기록: 저장이 끝나면 새 틀로 채워짐", async ({ page }) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  await openAs(page, "owner@test.kr", url("setup"), 45_000);
  const h = await hold(page, "guideTextSave"), box = page.getByTestId("guide-texts").getByLabel("과정 틀", { exact: true });
  await box.fill("가상 새 틀 {이름}"); await box.press("Tab");
  await expect.poll(h.held).toBe(1);
  await move(page, `reportsend/${S.cls}/1`);
  const guide = page.getByLabel(`${ONE} 안내 문구`, { exact: true });
  await expect(guide).toHaveValue(/^안녕하세요/);
  await h.free();
  await expect(guide).toHaveValue(`가상 새 틀 ${ONE}`, { timeout: 10_000 }).catch(() => {});
  await shot(page, "76_2_안내틀");
  await expect(guide).toHaveValue(`가상 새 틀 ${ONE}`);
});
