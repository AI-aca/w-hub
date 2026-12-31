// 저장 걷기 — 실전특강 설정: 반 고치기 창(setupCell) · 평가·경보 기준 묶음(rulesSave).
//   동작마다: 넣기 → 새로 고침 → 그대로 · 두 창에서 같은 것을 고침(늦은 쪽은 묻기) · 서버 오류·끊김 때 거짓 저장됨 없음 + 쓴 것 남음.
//   이미 다른 시험이 보는 것: 고친 칸만 setupCell · 평가 기준 409 때 묻기(class_4a) · 기준 저장 느림(net_state).
//   자료는 모두 지어낸 가상 자료.
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { failAction, lastToast, noFalseSaved, secondWindow } from "./save_walk_kit";
import { failShown } from "./toast_kit";

test.describe.configure({ mode: "serial", timeout: 120_000 }); // 실패 두 번(500·끊김) + 다시 저장 + 새로 고침을 한 시험에서 하므로 기본 30초로는 모자람
test.beforeAll(resetDb);
const S: J = {};
const call = (rq: import("@playwright/test").APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const card = (page: Page) => page.locator(".card", { has: page.getByRole("heading", { name: "반", exact: true }) });
const shortOf = async (rq: import("@playwright/test").APIRequestContext) => ((await call(rq, "classMeta")).classes as J[]).find((c) => c.id === S.A).short ?? "";
const penalty = (page: Page) => page.locator("label", { hasText: "1회당" }).locator("input");

test("준비: 가상 과정·학기·반(API)", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  await call(request, "classSetup", { kind: "course", name: "가상 걷기과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "[시험] 걷기", starts_on: "2026-03-01", ends_on: "2026-06-30" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상걷기반" });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id; S.A = m.classes[0].id;
});

test("반 고치기: 서버 오류·끊김이면 실패 알림 · 창이 열린 채 쓴 약어가 남음 → 다시 저장 · 새로 고쳐도 그대로", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/setup`);
  await card(page).getByRole("button", { name: "가상걷기반 고치기" }).click();
  const d = page.locator("dialog[open]");
  const sh = d.getByLabel(/^짧은 이름/);
  await sh.fill("걷1");
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "setupCell", how);
    await d.getByRole("button", { name: "저장" }).click();
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    await expect(failShown(page).first(), `${how}: 실패 알림`).toBeVisible();
    await noFalseSaved(page, /^저장했습니다/);
    await expect(d, `${how}: 창이 열린 채`).toBeVisible();
    await expect(sh, `${how}: 쓴 약어 남음`).toHaveValue("걷1");
    f.off();
  }
  expect(await shortOf(request), "실패하는 동안 서버는 그대로").toBe("");
  await d.getByRole("button", { name: "저장" }).click();
  await expect(d).toHaveCount(0);
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨");
  await expect(page.locator("#toasts .toast.bad:not(.out)"), "저장된 뒤에는 실패 알림이 남지 않음").toHaveCount(0);
  await page.reload();
  await expect(card(page).locator("tbody tr", { hasText: "가상걷기반" }).locator("td").nth(1)).toHaveText("걷1", { timeout: 15_000 });
});

test("반 고치기: 두 창 — 늦게 저장한 창은 '다른 분이 먼저 바꿨습니다'로 묻고, [그대로 두기]면 먼저 것이 남음", async ({ page, browser, request }) => {
  await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/setup`);
  const b = await secondWindow(browser, "owner@test.kr", `/#/weiz/class/${S.term}/setup`);
  await card(page).getByRole("button", { name: "가상걷기반 고치기" }).click();
  await card(b).getByRole("button", { name: "가상걷기반 고치기" }).click();
  const da = page.locator("dialog[open]"), db = b.locator("dialog[open]");
  await da.getByLabel(/^짧은 이름/).fill("먼저");
  await da.getByRole("button", { name: "저장" }).click();
  await expect(da).toHaveCount(0);
  await db.getByLabel(/^짧은 이름/).fill("늦게");
  await db.getByRole("button", { name: "저장" }).click();
  const ask = b.locator("dialog[open]", { has: b.getByTestId("class-conflict") });
  await expect(ask, "늦은 창은 덮지 않고 묻는다").toContainText("다른 분이 넣은 값: 먼저");
  await expect(ask).toContainText("내가 넣은 값: 늦게");
  await ask.getByRole("button", { name: "그대로 두기" }).click();
  await expect(lastToast(b)).toContainText("다른 분이 먼저 바꾼 칸은 그대로 두었습니다");
  expect(await shortOf(request), "덮이지 않음").toBe("먼저");
  await b.context().close();
});

test("평가·경보 기준: 서버 오류·끊김이면 실패 알림 · 고친 값이 칸에 남음 · 저장됨 아님 → 다시 저장 · 새로 고쳐도 그대로", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/setup`);
  await page.getByRole("tab", { name: "평가·경보 기준" }).click();
  const p = penalty(page);
  await expect(p).toBeVisible({ timeout: 15_000 });
  const before = (await call(request, "rulesGet", { course_id: S.course })).rules.note_penalty;
  const want = String(Number(before) === 1.5 ? 2 : 1.5);
  await p.fill(want);
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "rulesSave", how);
    await page.getByRole("button", { name: "저장", exact: true }).click();
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    await expect(failShown(page).first(), `${how}: 실패 알림`).toBeVisible();
    await noFalseSaved(page, /^저장했습니다/);
    await expect(p, `${how}: 고친 값 남음`).toHaveValue(want);
    f.off();
  }
  expect((await call(request, "rulesGet", { course_id: S.course })).rules.note_penalty, "실패하는 동안 서버는 그대로").toBe(before);
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(lastToast(page)).toContainText("저장했습니다");
  await expect(page.locator("#toasts .toast.bad:not(.out)"), "저장된 뒤에는 실패 알림이 남지 않음").toHaveCount(0);
  await page.reload();
  await page.getByRole("tab", { name: "평가·경보 기준" }).click();
  await expect(penalty(page)).toHaveValue(want, { timeout: 15_000 });
});
