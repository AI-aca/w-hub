// 저장 걷기 — 실전특강 시간표: 시간대 추가·고치기·삭제(slotSave · slotDelete) · 반 칸(slotCellSave) · 회차 추가(sessionSave).
//   동작마다: 넣기 → 새로 고침 → 그대로 · 두 창(늦은 쪽은 덮지 않고 안내) · 서버 오류·끊김 때 거짓 '저장했습니다' 없음 + 쓴 것 남음
//   · 서버는 넣었는데 답이 끊긴 뒤 다시 눌러도 두 번 들어가지 않음.
//   이미 다른 시험이 보는 것: [저장] 두 번 = 요청 하나 · 저장 중 닫기 물음(class — saveChecks) · 여러 주 수업 한꺼번에 만들기 다시 누름(class_moves 등).
//   자료는 모두 지어낸 가상 자료.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { failAction, lastToast, lostReply, noFalseSaved, secondWindow, oneNotice, sent, shot, shotNames } from "./save_walk_kit";
import { API } from "./urls";

test.describe.configure({ mode: "serial", timeout: 120_000 });
test.beforeAll(async () => { await resetDb(); shotNames(); });
const S: J = {};
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const term = async (rq: APIRequestContext) => await call(rq, "classTerm", { term_id: S.term });
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });
const url = (scr: string) => `/#/weiz/class/${S.term}/${scr}`;

test("준비: 가상 과정·학기·과목 둘·반 하나 · 토 10:00 시간대(API)", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  await call(request, "classSetup", { kind: "course", name: "가상 시간표 걷기" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "[시험] 시간표 걷기", starts_on: "2026-03-01", ends_on: "2026-06-30" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상시간반" });
  for (const name of ["가상대수", "가상기하"]) await call(request, "classSetup", { kind: "subject", course_id: S.course, name, category: "수학" });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id; S.A = m.classes[0].id;
  [S.alg, S.geo] = ["가상대수", "가상기하"].map((n) => (m.subjects as J[]).find((x) => x.name === n).id);
  await call(request, "slotSave", { term_id: S.term, weekday: 6, start_t: "10:00", end_t: "12:00", cells: [] });
});

test("시간대 추가: 서버 오류·끊김이면 창과 쓴 시각이 남고 '저장했습니다' 없음 → 답이 끊긴 뒤 다시 눌러도 시간대 하나 · 새로 고쳐도 그대로", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", url("summary"));
  await page.getByRole("button", { name: "+ 시간대 추가" }).click();
  const d = dlg(page, "시간대 추가");
  await d.getByLabel("요일").selectOption({ label: "일요일" });
  await d.getByLabel("시작").fill("14:00");
  await d.getByLabel("끝").fill("16:00");
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "slotSave", how);
    await d.getByRole("button", { name: "저장" }).click();
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    await noFalseSaved(page, /^저장했습니다/);
    await expect(d, `${how}: 창 남음`).toBeVisible();
    await expect(d.getByLabel("시작"), `${how}: 쓴 시각 남음`).toHaveValue("14:00");
    f.off();
  }
  expect((await term(request)).slots.filter((s: J) => s.weekday === 0)).toHaveLength(0);
  const lost = await lostReply(page, "slotSave");
  await d.getByRole("button", { name: "저장" }).click();
  await expect.poll(() => lost.n, { timeout: 30_000 }).toBe(1);
  await noFalseSaved(page, /^저장했습니다/);
  await expect(d.getByRole("button", { name: "저장" })).toBeEnabled({ timeout: 15_000 });
  await sent(page, "slotSave", () => d.getByRole("button", { name: "저장" }).click());
  await expect(d).toHaveCount(0);
  expect((await term(request)).slots.filter((s: J) => s.weekday === 0), "다시 눌러도 하나").toHaveLength(1);
  await page.reload();
  await expect(page.locator("table.tt tbody"), "새로 고쳐도 그대로").toContainText("일요일 14:00~16:00", { timeout: 15_000 });
});

test("시간대 고치기: 두 창 — 늦게 저장한 창은 덮지 않고 창 안에 '다른 분이 먼저 고쳤습니다 · 지금 값' · 쓴 칸은 남고 손대지 않은 칸은 지금 값 → 다시 저장하면 둘 다 살아 있음", async ({ page, browser, request }) => {
  await openAs(page, "owner@test.kr", url("summary"));
  const b = await secondWindow(browser, "owner@test.kr", url("summary"));
  const edit = (p: Page) => p.getByRole("button", { name: /^토요일 10:00~12:00.* 시간 고치기$/ });
  await edit(page).click();
  await edit(b).click();
  await dlg(page, "시간대 고치기").getByLabel("끝").fill("12:30");
  await sent(page, "slotSave", () => dlg(page, "시간대 고치기").getByRole("button", { name: "저장" }).click());
  await expect(lastToast(page)).toContainText("저장했습니다");
  const db = dlg(b, "시간대 고치기");
  await db.getByLabel("시작").fill("09:30");
  await sent(b, "slotSave", () => db.getByRole("button", { name: "저장" }).click());
  await noFalseSaved(b, /^저장했습니다/);
  await expect(db.getByTestId("tt-clash"), "늦은 창: 창 안 안내 · 지금 값").toContainText("토요일 10:00~12:30", { timeout: 15_000 });
  await oneNotice(b, "tt-clash");
  await expect(db.getByLabel("시작"), "내가 고친 칸은 쓴 값").toHaveValue("09:30");
  await expect(db.getByLabel("끝"), "손대지 않은 칸은 지금 값(먼저 저장한 12:30)").toHaveValue("12:30");
  let s0 = (await term(request)).slots.find((x: J) => x.weekday === 6);
  expect([s0.start_t, s0.end_t], "서버 = 먼저 저장한 값").toEqual(["10:00", "12:30"]);
  await shot(b, "걷기_시간표_두창_안내");
  await sent(b, "slotSave", () => db.getByRole("button", { name: "저장" }).click());
  await expect(db).toHaveCount(0);
  s0 = (await term(request)).slots.find((x: J) => x.weekday === 6);
  expect([s0.start_t, s0.end_t], "다시 저장: 내 시작 + 먼저 창의 끝 둘 다").toEqual(["09:30", "12:30"]);
  await b.context().close();
});

test("반 칸: 서버 오류·끊김이면 창과 고른 과목이 남음 · 두 창 — 늦은 창은 '다른 분이 먼저 바꿨습니다'로 묻고 [그대로 두기]면 먼저 것", async ({ page, browser, request }) => {
  await openAs(page, "owner@test.kr", url("summary"));
  const b = await secondWindow(browser, "owner@test.kr", url("summary"));
  const cellBtn = (p: Page) => p.getByRole("button", { name: "토 09:30 가상시간반 칸 고치기" });
  await cellBtn(page).click();
  await cellBtn(b).click();
  const d = page.locator("dialog[open]").last(), db = b.locator("dialog[open]").last();
  await d.getByLabel("과목").selectOption({ label: "가상대수" });
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "slotCellSave", how);
    await d.getByRole("button", { name: "저장" }).click();
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    await noFalseSaved(page, /저장했습니다/);
    await expect(d, `${how}: 창 남음`).toBeVisible();
    await expect(d.getByLabel("과목"), `${how}: 고른 과목 남음`).toHaveValue(String(S.alg));
    f.off();
  }
  await sent(page, "slotCellSave", () => d.getByRole("button", { name: "저장" }).click());
  await expect(page.locator("table.tt tbody")).toContainText("가상대수");
  await expect(page.locator("#toasts .toast.bad:not(.out)"), "저장된 뒤에는 실패 알림이 남지 않음").toHaveCount(0);
  await db.getByLabel("과목").selectOption({ label: "가상기하" });
  await db.getByRole("button", { name: "저장" }).click();
  const ask = b.getByTestId("class-conflict");
  await expect(ask, "늦은 창: 묻기").toBeVisible();
  await b.getByRole("button", { name: "그대로 두기" }).click();
  const c = (await term(request)).slots.find((x: J) => x.weekday === 6).cells.find((x: J) => x.class_id === S.A);
  expect(c.subject_id, "서버 = 먼저 것").toBe(S.alg);
  await page.reload();
  await expect(page.locator("table.tt tbody"), "새로 고쳐도 그대로").toContainText("가상대수", { timeout: 15_000 });
  await b.context().close();
});

test("두 창: 다른 창이 시간대 시각을 바꾼 뒤 이 창에서 반 칸을 저장 → 이 창의 [시간대 고치기]가 다른 창 시각을 되돌리지 않음(칸 저장 답의 판을 그대로 받던 결함)", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", url("summary"));
  await expect(page.locator("table.tt tbody")).toContainText("토요일 09:30~12:30");
  // 다른 창이 시작 시각을 08:00 으로(칸은 그대로)
  const s0 = (await term(request)).slots.find((x: J) => x.weekday === 6);
  await call(request, "slotSave", { term_id: S.term, id: s0.id, ver: s0.ver, weekday: 6, start_t: "08:00", end_t: s0.end_t, cells: s0.cells });
  // 이 창(옛 화면): 같은 줄의 반 칸 과목을 바꿈 — 칸 저장은 from 으로 보므로 됨. 답의 판에는 다른 창 고침이 들어 있음
  await page.getByRole("button", { name: "토 09:30 가상시간반 칸 고치기" }).click();
  const d = page.locator("dialog[open]").last();
  await d.getByLabel("과목").selectOption({ label: "가상기하" });
  await sent(page, "slotCellSave", () => d.getByRole("button", { name: "저장" }).click());
  await expect(d).toHaveCount(0);
  // 화면이 다른 창 시각을 받아 옴(판에 틈 → 학기 새로 받기)
  await expect(page.locator("table.tt tbody"), "다른 창 시각을 받아 옴").toContainText("토요일 08:00~12:30", { timeout: 15_000 });
  await page.getByRole("button", { name: /^토요일 .* 시간 고치기$/ }).click();
  const e = dlg(page, "시간대 고치기");
  await e.getByLabel("끝").fill("13:00");
  await sent(page, "slotSave", () => e.getByRole("button", { name: "저장" }).click());
  await expect(e).toHaveCount(0);
  const now = (await term(request)).slots.find((x: J) => x.weekday === 6);
  expect([now.start_t, now.end_t], "다른 창 시작(08:00)이 살아 있음").toEqual(["08:00", "13:00"]);
  expect(now.cells.find((x: J) => x.class_id === S.A).subject_id, "내 칸도 그대로").toBe(S.geo);
});

test("다른 창 고침을 다시 받는 사이에 다른 줄의 칸을 저장해도 화면이 옛 값으로 돌아가지 않음(다시 받기 답이 늦게 옴 · 창을 연 뒤 옴)", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", url("summary"));
  const tb = page.locator("table.tt tbody"), cellBtn = (day: string) => page.getByRole("button", { name: new RegExp(`^${day} \\d\\d:\\d\\d 가상시간반 칸 고치기$`) }), d = page.locator("dialog[open]").last();
  const s0 = (await term(request)).slots.find((x: J) => x.weekday === 6);
  await call(request, "slotSave", { term_id: S.term, weekday: 3, start_t: "15:00", end_t: "17:00", cells: [] }); // 아무도 안 고친 다른 줄
  await page.reload();
  await expect(tb).toContainText("수요일 15:00~17:00");
  await expect(tb).toContainText(`토요일 ${s0.start_t}~${s0.end_t}`);
  await call(request, "slotSave", { term_id: S.term, id: s0.id, ver: s0.ver, weekday: 6, start_t: "08:30", end_t: s0.end_t, cells: s0.cells });
  // 학기 다시 받기의 답은 문을 열 때까지 붙잡는다(답 내용은 받은 때의 것 = 아래 저장보다 옛 것)
  let open = () => {}, took = false, held = 0, came = false;
  const gate = new Promise<void>((ok) => { open = ok; });
  await page.route(API, async (r) => {
    if (!(r.request().postData() ?? "").includes('"action":"classTerm"') || took) return r.fallback();
    took = true;
    const x = await r.fetch(); held++; // 서버가 답을 만든 뒤에 센다 — 그래야 아래 저장이 이 답에 들어 있지 않음
    await gate; await r.fulfill({ response: x }); came = true;
  });
  const save = async (day: string, memo: string) => {
    await cellBtn(day).click();
    await d.getByLabel("메모").fill(memo);
    await sent(page, "slotCellSave", () => d.getByRole("button", { name: "저장" }).click());
    await expect(d).toHaveCount(0);
  };
  await save("토", "가상 메모 하나"); // 판에 틈 → 다시 받기 시작(답은 붙잡힘)
  await expect.poll(() => held).toBe(1);
  await save("수", "가상 메모 둘"); // 다시 받는 사이의 저장. 같은 줄이면 판에 틈이 또 나서 한 번 더 받으며 고쳐지므로 틈이 없는 다른 줄로 본다
  // 창을 연 채로 답이 옴(화면의 줄이 새 줄로 바뀜) → 그 창에서 저장한 값도 화면에 보임
  await cellBtn("수").click();
  open();
  await expect.poll(() => came).toBe(true);
  await page.waitForTimeout(500); // 옛 답이 화면에 닿은 뒤에 본다(닿기 전에 보면 늘 통과)
  await expect(tb, "다른 창 시각을 받아 옴").toContainText(`토요일 08:30~${s0.end_t}`, { timeout: 15_000 });
  await expect(tb, "옛 답이 내 저장을 되돌려 보이지 않음").toContainText("가상 메모 둘");
  await d.getByLabel("메모").fill("가상 메모 셋");
  await sent(page, "slotCellSave", () => d.getByRole("button", { name: "저장" }).click());
  await expect(d).toHaveCount(0);
  await expect(tb, "창을 연 뒤 다시 받았어도 저장한 값이 보임").toContainText("가상 메모 셋");
  await page.unrouteAll({ behavior: "wait" });
  const now = (await term(request)).slots as J[], note = (w: number) => now.find((x) => x.weekday === w)!.cells.find((x: J) => x.class_id === S.A).note;
  expect([now.find((x) => x.weekday === 6)!.start_t, note(6), note(3)]).toEqual(["08:30", "가상 메모 하나", "가상 메모 셋"]);
});

test("시간대 삭제: 서버 오류·끊김이면 그대로 · 거짓 '삭제했습니다' 없음 → 삭제 · 새로 고쳐도 없음", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", url("summary"));
  const edit = page.getByRole("button", { name: /^일요일 14:00~16:00.* 시간 고치기$/ });
  await edit.click();
  const d = dlg(page, "시간대 고치기");
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "slotDelete", how);
    await d.getByRole("button", { name: "삭제" }).click();
    await page.getByRole("dialog", { name: "시간대 삭제" }).getByRole("button", { name: "삭제" }).click();
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    await noFalseSaved(page, /^삭제했습니다/);
    await expect(d, `${how}: 창 남음`).toBeVisible();
    f.off();
  }
  expect((await term(request)).slots.filter((s: J) => s.weekday === 0)).toHaveLength(1);
  await d.getByRole("button", { name: "삭제" }).click();
  await sent(page, "slotDelete", () => page.getByRole("dialog", { name: "시간대 삭제" }).getByRole("button", { name: "삭제" }).click());
  await expect(lastToast(page)).toContainText("삭제했습니다");
  await page.reload();
  await expect(page.locator("table.tt tbody")).toContainText("토요일", { timeout: 15_000 });
  await expect(page.locator("table.tt tbody"), "새로 고쳐도 없음").not.toContainText("일요일 14:00");
});

for (const [scr, key, action, cellAction, name, edit] of [["summary", "slots", "slotDelete", "slotCellSave", "시간대", /^금요일 18:00~19:00.* 시간 고치기$/], ["detail", "sessions", "sessionDelete", "sessionCellSave", "회차", /^2026-05-01.*날짜·시간 고치기$/]] as const) {
  test(`${name} 삭제: 두 창 — 창을 연 사이 다른 창이 반 칸을 채웠으면 지우지 않고 알림 하나 · 새 칸이 보임 → 다시 누르면 삭제 · 새로 고쳐도 없음`, async ({ page, browser, request }) => {
    if (scr === "summary") await call(request, "slotSave", { term_id: S.term, weekday: 5, start_t: "18:00", end_t: "19:00", cells: [] });
    else await call(request, "sessionSave", { term_id: S.term, on_date: "2026-05-01", start_t: "18:00", end_t: "19:00", week_label: "", cells: [] });
    const n = async () => ((await term(request))[key] as J[]).filter((x) => x.weekday === 5 || x.on_date === "2026-05-01").length;
    await openAs(page, "owner@test.kr", url(scr));
    const b = await secondWindow(browser, "owner@test.kr", url(scr));
    const row = (p: Page) => p.locator("table.tt tbody tr", { has: p.getByRole("button", { name: edit }) });
    await row(page).getByRole("button", { name: edit }).click();
    await row(b).getByRole("button", { name: /가상시간반 칸 고치기$/ }).click();
    const cell = b.locator("dialog[open]").last();
    await cell.getByLabel("메모").fill("가상 못 본 메모");
    await sent(b, cellAction, () => cell.getByRole("button", { name: "저장" }).click());
    const d = dlg(page, `${name} 고치기`);
    const del = async () => { await d.getByRole("button", { name: "삭제" }).click(); await sent(page, action, () => dlg(page, `${name} 삭제`).getByRole("button", { name: "삭제" }).click()); };
    await del();
    await noFalseSaved(page, /^삭제했습니다/);
    await expect(d, "옛 줄을 보이던 창은 닫힘").toHaveCount(0, { timeout: 15_000 });
    await expect(page.locator("#toasts .toast.bad:not(.out)"), "알림 하나").toHaveCount(1);
    await expect(page.locator(".net-band:visible"), "맨 위 띠가 같은 글을 또 알리지 않음").toHaveCount(0);
    await expect(lastToast(page)).toContainText("고쳐 삭제하지 않았습니다");
    await expect(row(page), "다른 창이 채운 칸이 보임").toContainText("가상 못 본 메모", { timeout: 15_000 });
    await expect(page.locator(".net-band:visible"), "새로 받은 뒤에도 띠 없음").toHaveCount(0);
    expect(await n(), "지우지 않음").toBe(1);
    await expect(page.locator(".hsave .savest").filter({ hasText: "저장 안 됨" }), "저장할 것이 없으므로 '저장 안 됨'이 남지 않음").toHaveCount(0);
    if (scr === "summary") await shot(page, "시간대삭제_그사이바뀜");
    await row(page).getByRole("button", { name: edit }).click();
    await del();
    await expect.poll(n, { message: "본 뒤 다시 누르면 지움" }).toBe(0);
    await page.reload();
    await expect(page.getByRole("button", { name: /^토요일 .* 시간 고치기$/ }).or(page.getByRole("button", { name: "+ 회차 추가" })).first()).toBeVisible({ timeout: 45_000 });
    await expect(page.getByRole("button", { name: edit }), "새로 고쳐도 없음").toHaveCount(0);
    await b.context().close();
  });
}

test("회차 추가(날짜별 수업): 답이 끊긴 뒤 다시 눌러도 회차 하나 · 새로 고쳐도 그대로", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", url("detail"));
  await page.getByRole("button", { name: "+ 회차 추가" }).click();
  const d = dlg(page, "회차 추가");
  await d.getByLabel("날짜").fill("2026-04-04");
  await d.getByLabel("주차").fill("가상 5주차");
  await d.getByLabel("시작").fill("10:00");
  await d.getByLabel("끝").fill("12:00");
  const lost = await lostReply(page, "sessionSave");
  await d.getByRole("button", { name: "저장" }).click();
  await expect.poll(() => lost.n, { timeout: 30_000 }).toBe(1);
  await noFalseSaved(page, /^저장했습니다/);
  await expect(d.getByRole("button", { name: "저장" })).toBeEnabled({ timeout: 15_000 });
  await sent(page, "sessionSave", () => d.getByRole("button", { name: "저장" }).click());
  await expect(d).toHaveCount(0);
  expect((await term(request)).sessions.filter((s: J) => s.on_date === "2026-04-04"), "회차 하나").toHaveLength(1);
  await page.reload();
  await expect(page.locator("table.tt tbody"), "새로 고쳐도 그대로").toContainText("가상 5주차", { timeout: 45_000 });
});
