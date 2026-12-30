// 실전특강의 [저장] 단추 있는 카드에서 저장을 보낸 뒤 답이 오기 전에 화면을 옮길 때(평가·경보 기준 · 새 학기 반 배정):
//   묻지 않고 답을 기다린다 → 저장되면 그대로 옮김 · 거절 · 끊김이면 머무르고 고친 값과 까닭이 남음 · 15초가 넘으면 그때 묻는다.
//   전에는 저장이 되고 있는데 '저장하지 않은 …이 있습니다'라고 물었고, 평가·경보 기준은 고친 채 옮겨도 묻지 않았다. 자료는 모두 가상.
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, openAs, settled, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { shot, shotNames } from "./save_walk_kit";
import { seedTermMock } from "./term_mock_seed";
import { API } from "./urls";

test.describe.configure({ mode: "serial", timeout: 180_000 });
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(resetDb);
const S: J = {}, LOAD = { timeout: 30_000 };
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const url = (scr: string, term = S.term) => `/#/weiz/class/${term}/${scr}`;
const box = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const WAIT = "저장하는 중입니다…", MOVE = "화면을 옮길까요?";
const abs1 = (page: Page) => page.getByLabel("결석 1번마다 뺌");
const day = (n: number) => new Date(Date.now() + 9 * 3600_000 + n * 864e5).toISOString().slice(0, 10);
const leave = (page: Page) => page.getByLabel("실전특강 화면").getByRole("link", { name: "시간표" }).first().click();
/** 옮긴 화면이 뜬 뒤에 새로 고친다: 주소를 바꾸자마자 새로 고치면 브라우저가 가끔 앞 주소를 연다(저장과 상관없음 — 10번 중 2번, 뜬 뒤에는 10번 중 0번) */
const openThen = async (page: Page, seen: Locator) => { await expect(seen).toBeVisible(LOAD); await page.reload(); };
const gone = (page: Page) => expect(page).toHaveURL(/\/class\/\d+\/(summary|detail)/, LOAD);

type How = "ok" | "500" | "cut" | "late";
/** action 의 답을 붙잡아 둔다. free("ok" 그대로 보냄 · "500" 거절 · "cut" 끊음 · "late" 다른 분이 먼저 저장함) */
async function hold(page: Page, action: string): Promise<{ sent: Promise<void>; free: (how: How) => void }> {
  let free!: (h: How) => void, got!: () => void;
  const how = new Promise<How>((f) => { free = f; }), sent = new Promise<void>((f) => { got = f; });
  await page.route(API, async (r) => {
    if (!(r.request().postData() ?? "").includes(`"action":"${action}"`)) return r.fallback();
    got();
    const h = await how;
    if (h === "cut") return r.abort("internetdisconnected");
    if (h === "500") return r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ ok: false, error: "가상 서버 오류", code: "server" }) });
    if (h === "late") return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, conflict: true }) });
    return r.continue();
  });
  return { sent, free };
}
/** 평가·경보 기준의 '결석 1번마다 뺌'을 고치고 [저장]을 눌러 보낸 데까지 */
async function sendAbs(page: Page, v: string): Promise<Awaited<ReturnType<typeof hold>>> {
  await openAs(page, "owner@test.kr", url("rules"), 60_000);
  await abs1(page).fill(v, LOAD);
  const h = await hold(page, "rulesSave");
  await page.locator(".head, .main").getByRole("button", { name: "저장", exact: true }).first().click();
  await Promise.race([h.sent, box(page, "평가·경보 기준 바꾸기").getByRole("button", { name: "바꾸기" }).click(LOAD).catch(() => {})]);
  await h.sent;
  return h;
}
const saved1 = async (rq: APIRequestContext) => String((await call(rq, "rulesGet", { course_id: S.course })).rules.points.abs);

test("준비: 가상 과정 · 학기 둘 · 반 · 학생 · 이은 모의고사 셋", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  await call(request, "classSetup", { kind: "course", name: "가상 옮김 과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  for (const [n, a, b] of [["가상 이번학기", day(-60), day(20)], ["가상 다음학기", day(30), day(90)]]) await call(request, "classSetup", { kind: "term", course_id: S.course, name: n, starts_on: a, ends_on: b });
  for (const name of ["가상가반", "가상나반"]) await call(request, "classSetup", { kind: "class", course_id: S.course, name });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "가상대수", category: "수학" });
  const m = await call(request, "classMeta"), T = (n: string) => (m.terms as J[]).find((x) => x.name === n)!.id;
  S.term = T("가상 이번학기"); S.next = T("가상 다음학기"); S.cls = (m.classes as J[]).map((x) => x.id);
  const s = await call(request, "studentSave", { name: "가상옮김일" });
  await call(request, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
  const r = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === s.id);
  await call(request, "rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: S.cls[0] });
  for (const i of [0, 1, 2]) await seedTermMock((a, b) => call(request, a, b), { term_id: S.term, school_year: 2098, round: i + 1, date: day(-50 + i * 7), mathMax: 40, sciMax: 30, rows: [{ student_id: s.id, m: 30, s: 20 }], link: true });
  shotNames();
});

test("평가·경보 기준: 보내는 중에 옮기면 묻지 않고 기다렸다가 저장되면 옮김 · 새로 고침 뒤에도 새 값", async ({ page, request }) => {
  const h = await sendAbs(page, "6");
  await leave(page);
  await expect(box(page, WAIT)).toBeVisible();
  await expect(box(page, MOVE), "저장되고 있는데 고친 것이 없어진다고 묻지 않음").toHaveCount(0);
  await expect(page).toHaveURL(/\/rules/);
  await settled(page);
  await shot(page, "leave_saving_1_기다림");
  h.free("ok");
  await gone(page);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  expect(await saved1(request)).toBe("6");
  await page.goto(url("rules")); await openThen(page, abs1(page));
  await expect(abs1(page)).toHaveValue("6", LOAD);
});

for (const [how, why] of [["500", "가상 서버 오류"], ["cut", ""]] as const) test(`평가·경보 기준: 답이 ${how === "500" ? "거절" : "끊김"}이면 옮기지 않고 고친 값과 까닭이 남음`, async ({ page, request }) => {
  const v = how === "500" ? "7" : "8", was = await saved1(request), h = await sendAbs(page, v);
  await leave(page);
  await expect(box(page, WAIT)).toBeVisible();
  h.free(how);
  await expect(page.locator("dialog[open]")).toHaveCount(0, LOAD);
  await expect(page.locator("#toasts > .toast.bad:not(.out)")).toHaveCount(1);
  if (why) await expect(page.locator("#toasts")).toContainText(why);
  await expect(page).toHaveURL(/\/rules/);
  await expect(abs1(page)).toHaveValue(v);
  await shot(page, `leave_saving_2_${how === "500" ? "거절" : "끊김"}`);
  expect(await saved1(request)).toBe(was);
  // 보내는 중이 아니면 전과 같은 물음
  await leave(page);
  await expect(box(page, MOVE)).toContainText("저장하지 않은 평가·경보 기준");
});

test("평가·경보 기준: 기다리다 [머무르기]면 그대로 · 15초가 넘으면 그때 물음 · Esc 는 머무르기 · [그래도 옮기기]는 한 번에 옮김 · 늦게 온 답은 저장됨", async ({ page, request }) => {
  const h = await sendAbs(page, "9"), q = box(page, MOVE);
  await leave(page);
  await box(page, WAIT).getByRole("button", { name: "머무르기" }).click(LOAD);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(page).toHaveURL(/\/rules/);
  await leave(page);
  await expect(q).toContainText("저장을 보냈지만 답을 아직 받지 못했습니다. 옮기면 저장됐는지 이 화면에서 확인할 수 없습니다.", { timeout: 25_000 });
  await expect(box(page, WAIT)).toHaveCount(0);
  await expect(q.locator(".btn.pri")).toHaveText("머무르기");
  await settled(page);
  await shot(page, "leave_saving_3_15초");
  await page.keyboard.press("Escape");
  await expect(q).toHaveCount(0);
  await expect(page).toHaveURL(/\/rules/);
  await expect(abs1(page)).toHaveValue("9");
  await leave(page);
  await q.getByRole("button", { name: "그래도 옮기기" }).click({ timeout: 25_000 });
  await gone(page);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  h.free("ok");
  await expect.poll(() => saved1(request), LOAD).toBe("9");
  await expect(page.locator("#toasts")).toContainText("저장했습니다");
});

test("새 학기 반 배정: 보내는 중에 옮기면 기다렸다가 옮김 · 끊기면 머무르고 배정이 남음", async ({ page }) => {
  const pick = page.getByLabel("가상옮김일 새 학기 반"), go = () => page.getByRole("button", { name: "임시 저장 (1명)" }).click(LOAD);
  await openAs(page, "owner@test.kr", url(`roster/next/${S.next}`), 60_000);
  await pick.selectOption(String(S.cls[1]), LOAD);
  const bad = await hold(page, "nextPlace");
  await go(); await bad.sent; await leave(page);
  await expect(box(page, WAIT)).toBeVisible();
  await expect(box(page, MOVE)).toHaveCount(0);
  await shot(page, "leave_saving_4_새학기");
  bad.free("cut");
  await expect(page.locator("dialog[open]")).toHaveCount(0, LOAD);
  await expect(page).toHaveURL(/roster\/next/);
  await expect(pick).toHaveValue(String(S.cls[1]));
  await expect(page.locator("#toasts > .toast.bad:not(.out)")).toHaveCount(1);
  await page.unroute(API);
  const h = await hold(page, "nextPlace");
  await go(); await h.sent; await leave(page);
  await expect(box(page, WAIT)).toBeVisible();
  h.free("ok");
  await gone(page);
  await page.goto(url(`roster/next/${S.next}`)); await openThen(page, pick);
  await expect(pick).toHaveValue(String(S.cls[1]), LOAD);
});

test("새 학기 반 배정: [그래도 옮기기]로 떠난 뒤 다른 분이 먼저 저장한 것으로 끝나면 저장되지 않았다고 알림", async ({ page }) => {
  await openAs(page, "owner@test.kr", url(`roster/next/${S.next}`), 60_000);
  await page.getByLabel("가상옮김일 새 학기 반").selectOption(String(S.cls[0]), LOAD);
  const h = await hold(page, "nextPlace");
  await page.getByRole("button", { name: "임시 저장 (1명)" }).click(LOAD); await h.sent; await leave(page);
  await box(page, MOVE).getByRole("button", { name: "그래도 옮기기" }).click({ timeout: 25_000 });
  await gone(page);
  h.free("late");
  await expect(page.locator("#toasts")).toContainText("다른 분이 먼저 저장해 새 학기 반 배정이 저장되지 않았습니다.", LOAD);
});

test("평가·경보 기준: 고친 채 옮기면 물음 · 보내는 중이면 기다림 · 끊기면 머무름 · 저장한 뒤에는 묻지 않음", async ({ page }) => {
  await openAs(page, "owner@test.kr", url("rules"), 60_000);
  const cell = page.locator(".rules input[type=number]").last(), save = page.locator(".head, .main").getByRole("button", { name: "저장", exact: true }).first(), q = box(page, MOVE);
  await expect(cell).toBeVisible(LOAD);
  const was = await cell.inputValue(), v = String(Number(was) + 1);
  const send = async (h: Awaited<ReturnType<typeof hold>>) => { await save.click(); const a = box(page, "평가·경보 기준 바꾸기").getByRole("button", { name: "바꾸기" }); await Promise.race([h.sent, a.click(LOAD).catch(() => {})]); await h.sent; };
  await leave(page); await gone(page); // 고친 것이 없으면 묻지 않음
  await page.goto(url("rules"));
  await cell.fill(v, LOAD);
  await leave(page);
  await expect(q).toContainText("저장하지 않은 평가·경보 기준이 있습니다.");
  await settled(page);
  await shot(page, "leave_saving_5_기준물음");
  await q.getByRole("button", { name: "머무르기" }).click();
  await expect(cell).toHaveValue(v);
  await page.getByLabel("학기", { exact: true }).selectOption(String(S.next)); // 같은 과정의 다른 학기: 고친 값이 남아 묻지 않음
  await expect(page).toHaveURL(new RegExp(`class/${S.next}/rules`));
  await expect(q).toHaveCount(0);
  await expect(cell).toHaveValue(v, LOAD);
  await page.getByLabel("학기", { exact: true }).selectOption(String(S.term));
  const bad = await hold(page, "rulesSave");
  await send(bad); await leave(page);
  await expect(box(page, WAIT)).toBeVisible();
  bad.free("cut");
  await expect(page.locator("dialog[open]")).toHaveCount(0, LOAD);
  await expect(page).toHaveURL(/\/rules/);
  await expect(cell).toHaveValue(v, LOAD);
  await page.unroute(API);
  const h = await hold(page, "rulesSave");
  await send(h); await leave(page);
  await expect(box(page, WAIT)).toBeVisible();
  h.free("ok");
  await gone(page);
  await page.goto(url("rules")); await openThen(page, cell);
  await expect(cell).toHaveValue(v, LOAD);
  await leave(page); await gone(page);
  await expect(q).toHaveCount(0);
  // [버리고 옮기기] 뒤에 돌아오면 저장된 값
  await page.goto(url("rules")); await cell.fill(was, LOAD); await leave(page);
  await q.getByRole("button", { name: "버리고 옮기기" }).click();
  await gone(page);
  await page.goto(url("rules"));
  await expect(cell).toHaveValue(v, LOAD);
});
