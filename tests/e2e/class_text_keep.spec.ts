// 긴 글 칸(실전특강): 저장이 거절돼도 쓴 글을 잃지 않는다(틀75). 자료는 모두 지어낸 가상 자료.
//   (1) 리포트 안내 문구 틀에 없는 자리({학교})를 쓰면 보내지 않고, 어느 자리인지 알리고, 쓴 글은 칸에 남음 → 고치면 저장 · 새로 고치면 저장된 글
//   (2) 서버가 거절한 글(다른 까닭)도 칸에 남고 '저장 안 됨' — 다른 칸을 저장해도 '저장됨'으로 바뀌지 않음 · 다시 고치면 저장
//   (3) 날짜 칸은 지금처럼 거절되면 앞 값으로 돌아가고, 같은 줄의 메모 글은 남음
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { lastToast } from "./save_walk_kit";
import { seedTermMock } from "./term_mock_seed";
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
  // 리포트 1차 기간이 생기도록 모의고사 세 회
  for (const [i, d] of ["2026-03-07", "2026-03-14", "2026-03-21"].entries()) await seedTermMock((a, b) => call(request, a, b), { term_id: S.term, school_year: 2098, round: i + 1, date: d, mathMax: 40, sciMax: 30, rows: [{ student_id: s.id, m: 30, s: 20 }] });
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
  await expect(page.getByTestId("kept-why")).toHaveText("저장 안 됨 · 가상 거절 까닭", long);
  await expect(text).toHaveValue("가상 직접 고친 안내");
  await expect(savest(page)).toHaveText("저장 안 됨");
  await shot(page, "2_발송_기록");
  await page.reload();
  await expect(memo, "새로 고치면 저장된 값").toHaveValue("", long);
});
