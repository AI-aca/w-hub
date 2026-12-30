// 긴 글 칸(실전특강): 저장이 거절돼도 쓴 글을 잃지 않는다(틀75). 자료는 모두 지어낸 가상 자료.
//   (1) 리포트 안내 문구 틀에 없는 자리({학교})를 쓰면 보내지 않고, 어느 자리인지 알리고, 쓴 글은 칸에 남음 → 고치면 저장 · 새로 고치면 저장된 글
//   (2) 서버가 거절한 글(다른 까닭)도 칸에 남고 '저장 안 됨' — 다른 칸을 저장해도 '저장됨'으로 바뀌지 않음 · 다시 고치면 저장
//   (3) 날짜 칸은 지금처럼 거절되면 앞 값으로 돌아가고, 같은 줄의 메모 글은 남음
//   (4)~(7) 진도 글 · 리포트 총평과 실행 계획 · 반편성 메모도 같음(메모는 500자를 넘기면 뒤가 말없이 잘리던 것도) · 주차 이름 · 붙여 넣기
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { logoutAsks } from "./leave_kit";
import { lastToast, secondWindow } from "./save_walk_kit";
import { seedTermMock } from "./term_mock_seed";
import { seedReport } from "./report_seed";
import { API } from "./urls";

test.describe.configure({ mode: "serial", timeout: 120_000 });
test.beforeAll(resetDb);
const S: J = {}, long = { timeout: 30_000 };
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const list = async (rq: APIRequestContext) => await call(rq, "syllabusList", { term_id: S.term });
const shot = shooter("class_text_keep");
const savest = (p: Page) => p.locator(".hsave .savest");
const open = (p: Page, scr: string) => openAs(p, "owner@test.kr", `/#/weiz/class/${S.term}/${scr}`);
/** 이 동작의 호출을 세고, on 이면 400 으로 거절한다 */
async function refuse(page: Page, action: string, on = true) {
  const f = { n: 0, on };
  await page.route(API, async (r) => {
    if (!(r.request().postData() ?? "").includes(`"action":"${action}"`)) return r.fallback();
    f.n++;
    return f.on ? r.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ ok: false, error: "가상 거절 까닭", code: "bad" }) }) : r.fallback();
  });
  return f;
}

test("준비: 가상 과정 · 학기 · 반 · 학생 하나", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  await call(request, "classSetup", { kind: "course", name: "가상 글 과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "가상 글 학기", starts_on: "2026-03-01", ends_on: "2026-06-30" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상글반" });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id; S.cls = m.classes[0].id;
  const s = await call(request, "studentSave", { name: "가상글일" });
  await call(request, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
  const r = ((await call(request, "rosterList", { course_id: S.course })).rows as J[])[0];
  await call(request, "rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: S.cls });
  // 1차 리포트에 넣을 모의고사 세 회
  for (const [i, d] of ["2026-03-07", "2026-03-14", "2026-03-21"].entries()) await seedTermMock((a, b) => call(request, a, b), { term_id: S.term, school_year: 2098, round: i + 1, date: d, mathMax: 40, sciMax: 30, rows: [{ student_id: s.id, m: 30, s: 20 }] });
  await seedReport((a, b) => call(request, a, b), S.term);
});

test("(1) 안내 문구 틀: 없는 자리를 쓰면 보내지 않고 알림 · 쓴 글은 남음 → 고치면 저장 · 새로 고침", async ({ page, request }) => {
  await open(page, "setup");
  const box = page.getByTestId("guide-texts").getByLabel("과정 틀", { exact: true }), why = page.getByTestId("kept-why");
  await expect(box).toHaveValue(/^안녕하세요/, long);
  const f = await refuse(page, "guideTextSave", false), bad = "가상 틀 첫 줄 {이름}\n{학교} 둘째 줄 {담임}", good = "가상 틀 첫 줄 {이름}\n둘째 줄";
  await box.fill(bad); await box.press("Tab");
  await expect(lastToast(page)).toContainText("{학교} · {담임} 자리는 없습니다");
  await expect(box, "쓴 글이 남음").toHaveValue(bad);
  await expect(box).toHaveAttribute("aria-invalid", "true");
  await expect(why).toContainText("저장 안 됨 · {학교} · {담임}");
  await expect(savest(page)).toHaveText("저장 안 됨");
  expect(f.n, "보내지 않음").toBe(0);
  await shot(page, "1_없는_자리");
  await logoutAsks(page, () => expect(box, "로그아웃을 멈추면 쓴 글 그대로").toHaveValue(bad), "stay");
  // 다른 화면에 다녀와도 남음
  await page.evaluate((h) => { location.hash = h; }, `/weiz/class/${S.term}/summary`);
  await expect(box).toHaveCount(0);
  await page.evaluate((h) => { location.hash = h; }, `/weiz/class/${S.term}/setup`);
  await expect(box).toHaveValue(bad, long);
  // 새로 고치면 저장된 앞 글
  await page.reload();
  await expect(box).toHaveValue(/^안녕하세요/, long);
  await expect(why).toHaveCount(0);
  // 고치면 저장
  await box.fill(bad); await box.press("Tab");
  await expect(why).toBeVisible();
  await box.fill(good); await box.press("Tab");
  await expect(savest(page)).toHaveText("저장됨", long);
  await expect(why).toHaveCount(0);
  await expect(box).not.toHaveAttribute("aria-invalid", "true");
  expect((await list(request)).guide.course).toBe(good);
  await page.reload();
  await expect(box).toHaveValue(good, long);
});

test("(2) 서버가 거절한 글도 남음 · 다른 칸을 저장해도 '저장 안 됨' · 다시 고치면 저장", async ({ page, request }) => {
  await open(page, "setup");
  const tpl = page.getByTestId("guide-texts").getByLabel("과정 틀", { exact: true }), box = page.getByLabel("운영 개요", { exact: true }), why = page.getByTestId("kept-why");
  await expect(tpl).toHaveValue(/^가상 틀/, long);
  const g = await refuse(page, "guideTextSave");
  await tpl.fill("가상 거절될 틀 {이름}"); await tpl.press("Tab");
  await expect(why).toHaveText("저장 안 됨 · 가상 거절 까닭", long);
  await expect(tpl).toHaveValue("가상 거절될 틀 {이름}");
  expect(g.n).toBe(1);
  await box.fill("가상 운영 개요 글"); await box.press("Tab");
  await expect.poll(async () => (await list(request)).texts.overview.body, long).toBe("가상 운영 개요 글");
  await expect(savest(page), "남은 글이 있으면 '저장됨'이라 하지 않음").toHaveText("저장 안 됨");
  await expect(tpl).toHaveValue("가상 거절될 틀 {이름}");
  g.on = false;
  await tpl.fill("가상 다시 고친 틀 {이름}"); await tpl.press("Tab");
  await expect(savest(page)).toHaveText("저장됨", long);
  await expect(why).toHaveCount(0);
  expect((await list(request)).guide.course).toBe("가상 다시 고친 틀 {이름}");
});

test("(2-1) 남은 글을 고쳐 보낼 때 그사이 다른 분이 바꿨으면 덮지 않고 묻기", async ({ page, request }) => {
  await open(page, "setup");
  const tpl = page.getByTestId("guide-texts").getByLabel("과정 틀", { exact: true });
  await expect(tpl).toHaveValue("가상 다시 고친 틀 {이름}", long);
  await tpl.fill("가상 {학교}"); await tpl.press("Tab");
  await expect(page.getByTestId("kept-why")).toBeVisible();
  await call(request, "guideTextSave", { course_id: S.course, term_id: null, value: "다른 분 틀", from: "가상 다시 고친 틀 {이름}" });
  await tpl.fill("가상 내 틀"); await tpl.press("Tab");
  const q = page.getByTestId("class-conflict");
  await expect(q).toContainText("다른 분 틀", long);
  expect((await list(request)).guide.course).toBe("다른 분 틀");
  await page.getByRole("button", { name: "그대로 두기" }).click();
  await expect(tpl).toHaveValue("다른 분 틀");
  await expect(page.getByTestId("kept-why")).toHaveCount(0);
});

test("(3) 발송 기록: 거절되면 날짜 칸은 앞 값으로, 메모 · 안내 문구 글은 남음", async ({ page }) => {
  await open(page, `reportsend/${S.cls}/1`);
  const day = page.getByLabel("가상글일 보낸 날"), memo = page.getByLabel("가상글일 메모"), text = page.getByLabel("가상글일 안내 문구", { exact: true });
  await expect(memo).toBeVisible(long);
  const f = await refuse(page, "sendSave");
  await day.fill("2026-04-02"); await day.press("Tab");
  await expect.poll(() => f.n, long).toBeGreaterThan(0);
  await expect(day, "날짜 칸은 지금처럼 앞 값으로").toHaveValue("", long);
  await memo.fill("가상 메모 글"); await memo.press("Tab");
  await expect(memo).toHaveAttribute("aria-invalid", "true", long);
  await expect(memo).toHaveValue("가상 메모 글");
  await text.fill("가상 직접 고친 안내"); await text.press("Tab");
  await expect(page.getByTestId("kept-why"), "메모 · 안내 문구 칸마다 까닭").toHaveText(["저장 안 됨 · 가상 거절 까닭", "저장 안 됨 · 가상 거절 까닭"], long);
  await expect(text).toHaveValue("가상 직접 고친 안내");
  await expect(savest(page)).toHaveText("저장 안 됨");
  await shot(page, "2_발송_기록");
  await page.reload();
  await expect(memo, "새로 고치면 저장된 값").toHaveValue("", long);
});

// ── 같은 흠이 있던 실전특강의 다른 긴 글 칸 ──
test("(4) 진도 글: 1,000자를 넘겨 거절돼도 쓴 글이 남음 → 줄이면 저장", async ({ page, request }) => {
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "가상대수", category: "수학" });
  await call(request, "weekSave", { term_id: S.term, category: "수학", label: "가상1주" });
  await open(page, "math");
  const box = page.getByLabel("가상1주 가상글반", { exact: true }), tail = " 가상 끝말", over = "가상 진도 ".repeat(170) + tail;
  await expect(box).toBeVisible(long);
  await box.fill(over); await box.press("Tab");
  await expect(page.getByTestId("kept-why")).toContainText("1,000자까지", long);
  await expect(box, "쓴 글이 남음").toHaveValue(over);
  await expect(box).toHaveAttribute("aria-invalid", "true");
  await expect(savest(page)).toHaveText("저장 안 됨");
  const ok = `가상 진도${tail}`, red = page.locator("#toasts .toast.bad:not(.out)").filter({ hasText: "1,000자까지" });
  await expect(red).toHaveCount(1);
  await box.fill(ok); await box.press("Tab");
  await expect(savest(page)).toHaveText("저장됨", long);
  await expect(red, "저장되면 앞의 빨간 알림도 접힘").toHaveCount(0);
  await expect(page.getByTestId("kept-why")).toHaveCount(0);
  await page.reload();
  await expect(box).toHaveValue(ok, long);
});

test("(5) 학생 리포트 총평 · 실행 계획: 거절돼도 쓴 글이 남고, 닫으려 하면 묻기 → 다시 고치면 저장", async ({ page }) => {
  await open(page, `report/${S.cls}/1`);
  const d = page.locator("dialog.sheet"), sum = d.getByLabel("총평", { exact: true }), goal = d.getByLabel("실행 계획 2 목표", { exact: true }), why = d.getByTestId("kept-why");
  const edit = () => page.getByRole("button", { name: "가상글일 총평·계획 쓰기" }).click(long);
  await edit();
  await expect(goal).toBeVisible(long);
  const a = await refuse(page, "reportTextSave"), b = await refuse(page, "reportPlanSave");
  await sum.fill("가상 총평 새 글"); await sum.press("Tab");
  await expect(why).toHaveCount(1, long);
  await goal.fill("가상 목표 새 글"); await goal.press("Tab");
  await expect(why).toHaveText(["저장 안 됨 · 가상 거절 까닭", "저장 안 됨 · 가상 거절 까닭"], long);
  await expect(page.locator("#net").getByText("가상 거절 까닭"), "까닭은 칸 아래에 한 번만(위 띠에 또 쓰지 않음)").toHaveCount(0);
  await expect(sum).toHaveValue("가상 총평 새 글");
  await expect(goal).toHaveValue("가상 목표 새 글");
  await d.getByRole("button", { name: "닫기" }).first().click();
  const ask = page.getByRole("dialog", { name: "닫을까요?" });
  await ask.getByRole("button", { name: "취소" }).click();
  await expect(sum, "취소하면 그대로").toHaveValue("가상 총평 새 글");
  await expect(savest(page)).toHaveText("저장 안 됨");
  a.on = b.on = false;
  await sum.fill("가상 총평 고친 글"); await sum.press("Tab");
  await goal.fill("가상 목표 고친 글"); await goal.press("Tab");
  await expect(why).toHaveCount(0, long);
  // 3000자를 넘기면 보내지 않고 알리고, 줄여 저장하면 그 알림도 접힘(총괄 12-29)
  const over = page.getByText("총평은 3000자까지 쓸 수 있습니다");
  await sum.fill("가".repeat(3001)); await sum.press("Tab");
  await expect(over.first()).toBeVisible(long);
  await expect(sum, "쓴 글이 남음").toHaveValue("가".repeat(3001));
  await sum.fill("가상 총평 고친 글 "); await sum.press("Tab");
  await expect(savest(page)).toHaveText("저장됨", long);
  await expect(over, "줄여 저장하면 알림이 접힘").toHaveCount(0);
  await sum.fill("가상 총평 고친 글"); await sum.press("Tab");
  await expect(savest(page)).toHaveText("저장됨", long);
  await page.reload();
  await edit();
  await expect(sum).toHaveValue("가상 총평 고친 글", long);
  await expect(goal).toHaveValue("가상 목표 고친 글", long);
});

test("(6) 학생 · 반편성 메모: 남은 글자 수 · 500자를 넘기면 자르지 않고 보내지 않음 · 쓴 글이 남음 → 줄이면 저장", async ({ page, request }) => {
  await open(page, "roster");
  const box = page.getByLabel("가상글일 메모", { exact: true }), cell = page.locator("th.ro-left"), f = await refuse(page, "rosterSave", false);
  const note = async () => ((await call(request, "rosterList", { course_id: S.course })).rows as J[])[0].note;
  await expect(box).toBeVisible(long);
  await box.fill("가상 메모");
  await expect(cell).toHaveAttribute("data-left", "남은 글자 495 / 500자");
  const over = "가".repeat(503) + "끝말";
  await box.fill(over);
  await expect(cell).toHaveAttribute("data-left", "5자 넘음 / 500자");
  await box.press("Tab");
  await expect(page.getByTestId("kept-why")).toHaveText("저장 안 됨 · 메모는 500자까지입니다(지금 505자).", long);
  await expect(box, "쓴 글이 남음").toHaveValue(over);
  await expect(cell, "칸을 떠나면 글자 수는 숨김").not.toHaveAttribute("data-left", /./);
  expect(f.n, "보내지 않음").toBe(0);
  expect(await note()).toBe("");
  const fit = "가".repeat(498) + "끝말";
  await box.fill(fit); await box.press("Tab");
  await expect(savest(page)).toHaveText("저장됨", long);
  await expect(page.locator("#toasts .toast.bad:not(.out)").filter({ hasText: "500자까지" }), "저장되면 앞의 빨간 알림도 접힘").toHaveCount(0);
  expect(await note(), "500자는 끝까지 저장").toBe(fit);
  await page.reload();
  await expect(box).toHaveValue(fit, long);
});

test("(5-1) 총평을 쓰는 사이 성적 권한이 '열람'으로 줄면: 창이 닫히지 않고 쓴 글과 까닭이 남음(복사할 수 있게)", async ({ page, browser, request }) => {
  const mem = (role: string) => ({ email: "keep@test.kr", name: "가상권한", status: "approved", memberships: [{ workspace_id: "weiz", area: "class", role: "viewer" }, { workspace_id: "weiz", area: "scores_weekly", role }] });
  await token(request, "keep@test.kr", "가상권한");
  await call(request, "userSave", mem("editor"));
  const p = await secondWindow(browser, "keep@test.kr", `/#/weiz/class/${S.term}/report/${S.cls}/1`);
  await p.getByRole("button", { name: "가상글일 총평·계획 쓰기" }).click(long);
  const d = p.locator("dialog.sheet"), sum = d.getByLabel("총평", { exact: true });
  await expect(sum).toBeVisible(long);
  await call(request, "userSave", mem("viewer"));
  await sum.fill("가상 권한이 준 뒤의 총평"); await sum.press("Tab");
  await expect(d.getByTestId("kept-why")).toContainText("저장 안 됨", long);
  await p.waitForTimeout(8000); // 권한을 다시 읽고(403 뒤 3초) 화면을 맞출 시간
  await expect(sum, "창과 글이 남음").toHaveValue("가상 권한이 준 뒤의 총평");
  await p.context().close();
  void page;
});

test("(7) 주차 이름: 30자를 넘기면 자르지 않고 알리고 쓴 이름이 남음 · 한도를 넘긴 글을 붙여 넣어도 잘리지 않고 남음", async ({ page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await open(page, "math");
  await page.getByRole("button", { name: "+ 주차 추가" }).click(long);
  const d = page.getByRole("dialog", { name: "주차 추가" }), box = d.getByLabel("주차 이름"), over = "가상 긴 주차 이름 ".repeat(5).trim();
  await box.fill(over);
  await d.getByRole("button", { name: "저장" }).click();
  await expect(d).toContainText("주차 이름은 30자까지입니다", long);
  await expect(box, "쓴 이름이 남음").toHaveValue(over);
  await box.fill("가상2주"); await d.getByRole("button", { name: "저장" }).click();
  await expect(d).toHaveCount(0, long);
  // 글자 한도가 있는 칸에 붙여 넣기(발송 기록 메모 200자)
  await page.goto(`/#/weiz/class/${S.term}/reportsend/${S.cls}/1`);
  const memo = page.getByLabel("가상글일 메모");
  await expect(memo).toBeVisible(long);
  await page.evaluate((t) => navigator.clipboard.writeText(t), "가".repeat(207));
  await memo.focus(); await page.keyboard.press("ControlOrMeta+a"); await page.keyboard.press("ControlOrMeta+v");
  await expect(memo, "뒤가 잘리지 않음").toHaveValue("가".repeat(207));
  await memo.press("Tab");
  await expect(page.getByTestId("kept-why")).toContainText("메모는 200자까지입니다(지금 207자)", long);
  await expect(memo).toHaveValue("가".repeat(207));
  await expect(savest(page)).toHaveText("저장 안 됨");
});
