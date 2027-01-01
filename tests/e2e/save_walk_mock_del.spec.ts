// 저장 걷기 — 모의고사 지우기 · 옮기기 · 설정 붙여넣기: 커트라인 옮기기(mockCutoffMove) · 붙여넣기(mockSetupPaste) · 삭제(mockCutoffDelete) · 응시자 삭제(mockTakerDelete) · 시험 삭제(mockDelete).
//   동작마다: 확인 창 · 서버 오류·끊김이면 그대로 + 거짓 성공 없음 · 두 창(그사이 다른 분이 고쳤으면 말없이 지우지 않음) · 새로 고쳐도 그대로.
//   자료는 모두 지어낸 가상 자료. 모의고사 영역은 이 시험 DB 에서만 켠다.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { between, failAction, lastToast, noFalseSaved, sent, shot, shotNames } from "./save_walk_kit";

test.describe.configure({ mode: "serial", timeout: 120_000 });
test.beforeAll(resetDb);
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const PR = 990, S: J = {};
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const get = (rq: APIRequestContext) => call(rq, "mockGet", { id: S.id });
const url = (tab: string) => `/#/weiz/mock/${S.id}/${tab}`;
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const cuts = async (rq: APIRequestContext) => ((await get(rq)).cutoffs as J[]).map((c) => [c.name, c.math, c.sci]);

test("준비: 영역 켜기 · 가상 학생 둘 · 시험 하나(수학 2문항 · 과학 1문항 · 커트라인 세 줄) · 응시자 · 점수(API)", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock'`);
  shotNames();
  S.owner = await token(request, "owner@test.kr", "원장");
  const cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz").id, ids: string[] = [];
  for (const n of ["가상지움가", "가상지움나"]) ids.push((await call(request, "studentSave", { name: n, center_id: cid })).id);
  S.id = (await call(request, "mockCreate", { school_year: 2028, round: 1, title: "가상 지우기 모의고사" })).id;
  const g = await get(request);
  const it = (a: [string, string, number][]) => a.map(([no, area, max]) => ({ id: null, no, area, max }));
  await call(request, "mockConfigSave", { id: S.id, ver: g.exam.ver, revs: g.exam.revs, school_year: 2028, round: 1, title: g.exam.title, date: "2026-11-07", conv: g.exam.conv, memo: "",
    areas: g.exam.areas, in_mock_total: true, class_session_id: null, items: { math: it([["1", "대수", 20], ["2", "기하", 20]]), sci: it([["1", "물리", 30]]) },
    cutoffs: ["하나", "둘", "셋"].map((n, i) => ({ name: `가상학교${n}`, math: 10 + i, sci: 5 + i, grp: null })) });
  await call(request, "mockTakerAdd", { id: S.id, student_ids: ids });
  const s = await get(request);
  S.math = s.items.math.map((x: J) => x.id);
  S.t = s.takers.find((x: J) => x.name === "가상지움가").id;
  await call(request, "mockCell", { id: S.id, attempt_id: S.t, item_id: S.math[0], value: "7", from: null, soft: true });
});

test("커트라인 옮기기 · 붙여넣기: 서버 오류·끊김이면 그대로 → 다시 하면 저장 · 다른 창이 고친 칸이 있으면 붙여넣지 않음 · 새로 고쳐도 그대로", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", url("settings"));
  const name = (i: number) => page.getByLabel(`커트라인 ${i} 이름`, { exact: true }), down = page.getByRole("button", { name: "커트라인 1 아래로" });
  await expect(name(1)).toHaveValue("가상학교하나", { timeout: 15_000 });
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "mockCutoffMove", how);
    await down.click();
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    f.off();
    await expect(lastToast(page), `${how}: 실패 알림`).toHaveClass(/bad/);
    await expect(name(1), `${how}: 차례 그대로`).toHaveValue("가상학교하나");
  }
  await sent(page, "mockCutoffMove", () => down.click());
  await expect(name(1)).toHaveValue("가상학교둘", { timeout: 15_000 });
  await page.reload();
  await expect(name(1), "새로 고쳐도 그대로").toHaveValue("가상학교둘", { timeout: 45_000 });
  await expect(name(2)).toHaveValue("가상학교하나");
  const paste = async (text: string) => {
    await page.getByLabel("커트라인 1 수학", { exact: true }).focus();
    await page.evaluate((t) => { const dt = new DataTransfer(); dt.setData("text/plain", t); document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); }, text);
    const ask = dlg(page, "붙여넣기로 계산 값 바꾸기"); // 점수가 든 시험이라 한 번 묻는다
    await ask.locator(".btn.pri").click();
  };
  const f = await failAction(page, "mockSetupPaste", "500");
  await paste("20\t8\n21\t9\n");
  await expect.poll(() => f.hit.length).toBeGreaterThan(0);
  f.off();
  await noFalseSaved(page, /붙여넣어 저장했습니다/);
  expect((await cuts(request)).slice(0, 2), "실패하면 그대로").toEqual([["가상학교둘", 11, 6], ["가상학교하나", 10, 5]]);
  // 물음 창이 떠 있는 사이 다른 창이 그 칸을 고침 → 아무것도 넣지 않음
  await page.route("**/api", async (r) => { // 5초 확인이 먼저 받아 가지 않게 그 답만 늦춘다
    if ((r.request().postData() ?? "").includes('"action":"mockChanged"') && S.hold) await new Promise((ok) => setTimeout(ok, 4000));
    await r.fallback();
  });
  S.hold = true;
  const c1 = (await get(request)).cutoffs[0];
  await page.getByLabel("커트라인 1 수학", { exact: true }).focus();
  await page.evaluate((t) => { const dt = new DataTransfer(); dt.setData("text/plain", t); document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); }, "20\t8\n21\t9\n");
  await expect(dlg(page, "붙여넣기로 계산 값 바꾸기")).toBeVisible();
  await call(request, "mockCutoffCell", { id: S.id, cutoff_id: c1.id, field: "math", value: 30, from: c1.math });
  await sent(page, "mockSetupPaste", () => dlg(page, "붙여넣기로 계산 값 바꾸기").locator(".btn.pri").click());
  S.hold = false;
  await noFalseSaved(page, /붙여넣어 저장했습니다/);
  expect((await cuts(request)).slice(0, 2), "다른 창 값 그대로 · 다른 칸도 안 넣음").toEqual([["가상학교둘", 30, 6], ["가상학교하나", 10, 5]]);
  await expect(page.getByLabel("커트라인 1 수학", { exact: true }), "지금 값을 새로 받음").toHaveValue("30", { timeout: 15_000 });
  await paste("20\t8\n21\t9\n");
  await expect(page.locator("#toasts")).toContainText("4칸을 붙여넣어 저장했습니다", { timeout: 15_000 });
  await page.reload();
  await expect(page.getByLabel("커트라인 2 과학", { exact: true }), "새로 고쳐도 그대로").toHaveValue("9", { timeout: 45_000 });
  expect((await cuts(request)).slice(0, 2)).toEqual([["가상학교둘", 20, 8], ["가상학교하나", 21, 9]]);
});

test("커트라인 삭제: 묻기 · 서버 오류·끊김이면 남음 · 그사이 다른 창이 고친 줄이면 지금 값으로 다시 묻기 · 이미 지운 줄이면 안내 · 새로 고쳐도 그대로", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", url("settings"));
  const del = page.getByRole("button", { name: "커트라인 3 삭제" }), ask = dlg(page, "커트라인 삭제"), yes = ask.getByRole("button", { name: "삭제", exact: true });
  await del.click();
  await ask.getByRole("button", { name: "취소" }).click();
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "mockCutoffDelete", how);
    await del.click(); await yes.click();
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    f.off();
    await noFalseSaved(page, /^삭제했습니다/);
    await expect(del).toBeEnabled({ timeout: 15_000 });
  }
  expect(await cuts(request)).toHaveLength(3);
  const c3 = (await get(request)).cutoffs[2];
  await del.click();
  await expect(ask).toContainText("가상학교셋");
  await call(request, "mockCutoffCell", { id: S.id, cutoff_id: c3.id, field: "math", value: 33, from: c3.math });
  await yes.click();
  await expect(ask, "지금 값으로 다시 물음").toContainText("33", { timeout: 15_000 });
  await ask.getByRole("button", { name: "취소" }).click();
  expect(await cuts(request), "[취소]면 그대로").toHaveLength(3);
  await expect(page.getByLabel("커트라인 3 수학", { exact: true })).toHaveValue("33", { timeout: 15_000 });
  // 다시 받은 뒤 지우기가 닿기 직전에 또 고침 → 서버가 지우지 않고, 지금 값으로 다시 물음
  await between(page, "mockCutoffDelete", () => call(request, "mockCutoffCell", { id: S.id, cutoff_id: c3.id, field: "math", value: 34, from: 33 }));
  await del.click(); await yes.click();
  await expect(ask, "틈에 바뀐 값으로 다시 물음").toContainText("34", { timeout: 15_000 });
  await noFalseSaved(page, /^삭제했습니다/);
  await ask.getByRole("button", { name: "취소" }).click();
  expect(await cuts(request), "틈에 바뀌면 지우지 않음").toHaveLength(3);
  await expect(page.getByLabel("커트라인 3 수학", { exact: true })).toHaveValue("34", { timeout: 15_000 });
  await del.click(); await yes.click();
  await expect(lastToast(page)).toContainText("삭제했습니다", { timeout: 15_000 });
  const c2 = (await get(request)).cutoffs[1];
  await page.getByRole("button", { name: "커트라인 2 삭제" }).click();
  await call(request, "mockCutoffDelete", { id: S.id, cutoff_id: c2.id });
  await yes.click();
  await expect(lastToast(page), "다른 창이 먼저 지움").toContainText("이미 삭제되어", { timeout: 15_000 });
  await page.reload();
  await expect(page.getByLabel("커트라인 1 이름", { exact: true })).toHaveValue("가상학교둘", { timeout: 45_000 });
  await expect(page.getByLabel("커트라인 2 이름", { exact: true })).toHaveCount(0);
});

test("문항 삭제: 묻는 사이 다른 분이 점수를 더 넣었으면 지우지 않고 새 수로 다시 묻기 · 취소하면 그대로 · 다시 누르면 삭제", async ({ page, request }) => {
  const g = await get(request), sci = g.items.sci[0].id as number, other = (g.takers as J[]).find((x) => x.name === "가상지움나")!.id as number;
  const put = (attempt_id: number, value: string) => call(request, "mockCell", { id: S.id, attempt_id, item_id: sci, value, from: null, soft: true });
  const left = async () => ((await get(request)).items.sci as J[]).length;
  await put(S.t, "3");
  await openAs(page, "owner@test.kr", url("settings"));
  const del = page.getByRole("button", { name: "과학 1번 문항 삭제" }), ask = dlg(page, "문항 삭제"), yes = ask.getByRole("button", { name: "삭제", exact: true });
  await del.click();
  await expect(ask).toContainText("점수 1개");
  await put(other, "4"); // 물음 창이 떠 있는 사이 다른 분이 점수를 넣음
  await yes.click();
  await expect(ask, "새 수로 다시 물음").toContainText("1개에서 2개가 되었습니다", { timeout: 15_000 });
  await prPhoto(page, PR, "item-delete-again"); await prPhoto(page, PR, "item-delete-again-1280", 1280);
  expect(await left(), "아직 지우지 않음").toBe(1);
  await ask.getByRole("button", { name: "취소" }).click();
  await expect(ask).toHaveCount(0);
  expect(await left(), "[취소]면 그대로").toBe(1);
  await expect(del).toBeEnabled({ timeout: 15_000 });
  await del.click();
  await expect(ask).toContainText("점수 2개");
  await yes.click();
  await expect(lastToast(page)).toContainText("점수 2개를 삭제했습니다", { timeout: 15_000 });
  expect(await left()).toBe(0);
});

test("응시자 삭제: 묻기(점수 칸 수) · 서버 오류·끊김이면 남음 · 그사이 점수가 늘었으면 지우지 않고 새 수로 다시 묻기 · 새로 고쳐도 그대로", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", url("input"));
  const del = page.getByRole("button", { name: /^가상지움가.* 응시자 삭제$/ }), ask = dlg(page, "응시자 삭제"), yes = ask.getByRole("button", { name: "삭제", exact: true });
  const n = async () => (await get(request)).takers.length;
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "mockTakerDelete", how);
    await del.click();
    await expect(ask).toContainText("점수 1칸");
    await yes.click();
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    f.off();
    await noFalseSaved(page, /^삭제했습니다/);
    await expect(del, `${how}: 남음`).toBeEnabled({ timeout: 15_000 });
  }
  await del.click();
  await expect(ask).toContainText("점수 1칸");
  await call(request, "mockCell", { id: S.id, attempt_id: S.t, item_id: S.math[1], value: "9", from: null, soft: true }); // 물음 창이 떠 있는 사이 다른 창이 점수를 넣음
  await yes.click();
  await expect(ask, "새 수로 다시 물음").toContainText("점수 2칸", { timeout: 15_000 });
  await shot(page, "걷기_응시자삭제_다시묻기");
  expect(await n(), "아직 지우지 않음").toBe(2);
  await ask.getByRole("button", { name: "취소" }).click();
  await expect(page.getByLabel(/^가상지움가.* 수학 2번$/), "새 점수가 보임").toHaveValue("9", { timeout: 15_000 });
  expect(await n(), "[취소]면 그대로").toBe(2);
  // 칸 수는 같고 점수만 바뀜 → 다시 물음
  const put = (value: string, from: string) => call(request, "mockCell", { id: S.id, attempt_id: S.t, item_id: S.math[1], value, from, soft: true });
  await del.click();
  await put("8", "9");
  await yes.click();
  await expect(ask).toContainText("그사이 다른 분이 점수를 고쳤습니다", { timeout: 15_000 });
  // 다시 받은 뒤 지우기가 닿기 직전에 또 바뀜 → 서버가 지우지 않음
  await between(page, "mockTakerDelete", () => put("7", "8"));
  await yes.click();
  await expect(page.locator("#toasts .toast.bad").filter({ hasText: "점수를 고쳐 삭제하지 않았습니다" })).toBeVisible({ timeout: 15_000 });
  await noFalseSaved(page, /^삭제했습니다/);
  expect(await n(), "틈에 바뀌면 지우지 않음").toBe(2);
  await expect(page.getByLabel(/^가상지움가.* 수학 2번$/), "바뀐 점수가 보임").toHaveValue("7", { timeout: 15_000 });
  await del.click(); await yes.click();
  await expect(lastToast(page)).toContainText("삭제했습니다", { timeout: 15_000 });
  expect(await n()).toBe(1);
  await page.reload();
  await expect(page.getByRole("button", { name: /^가상지움나.* 응시자 삭제$/ })).toBeVisible({ timeout: 45_000 });
  await expect(del, "새로 고쳐도 없음").toHaveCount(0);
});

test("시험 삭제(목록): 두 창 — 목록을 연 뒤 다른 창이 설정을 고쳤거나 응시자를 넣었으면 지우지 않고 알림 하나 · 새 목록이 보임 · 내가 고친 것은 막지 않음", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", url("settings"));
  // 내가 이 창에서 고친 뒤 목록으로: 내 고침 때문에 '다른 분이 고침'으로 막히지 않아야 함
  const c1 = page.getByLabel("커트라인 1 이름", { exact: true }); // 점수 칸은 점수 있는 학생이 있을 때만 물어 앞 시험에 따라 달라지므로 이름 칸을 고친다
  await c1.fill("가상학교고침");
  await sent(page, "mockCutoffCell", () => c1.press("Tab"));
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", { timeout: 15_000 });
  await page.evaluate((h) => { location.hash = h; }, url("manage").slice(1));
  const row = page.getByRole("row", { name: /가상 지우기 모의고사/ }), del = row.getByRole("button", { name: "삭제", exact: true });
  const ask = dlg(page, "시험 삭제"), yes = ask.getByRole("button", { name: "삭제", exact: true });
  const mine = async () => ((await call(request, "mockList")).rows as J[]).find((x) => x.id === S.id);
  const body: J[] = [];
  page.on("request", (q) => { if ((q.postData() ?? "").includes('"action":"mockDelete"')) body.push(q.postDataJSON()); });
  await del.click();
  await ask.getByRole("button", { name: "취소" }).click();
  // ① 다른 창이 이름을 고침 — 목록은 옛 이름을 보이는 채
  await call(request, "mockExamCell", { id: S.id, field: "title", value: "가상 지우기 모의고사 고침", from: "가상 지우기 모의고사" });
  const stop = async () => {
    await expect(del).toBeEnabled({ timeout: 15_000 });
    await del.click();
    await sent(page, "mockDelete", () => yes.click());
    await expect(page.locator("#toasts .toast.bad:not(.out)")).toContainText("고쳐 삭제하지 않았습니다", { timeout: 15_000 });
    await noFalseSaved(page, /삭제했습니다/);
    await page.waitForTimeout(600); // 맨 위 실패 띠는 0.3초 뒤에 뜬다
    await expect(page.locator("#toasts .toast.bad:not(.out)"), "알림 하나").toHaveCount(1);
    await expect(page.locator(".net-band:visible"), "맨 위 띠가 같은 글을 또 알리지 않음").toHaveCount(0);
    expect(await mine(), "지우지 않음").toBeTruthy();
  };
  await stop();
  await expect(row, "새 이름이 보임").toContainText("모의고사 고침", { timeout: 15_000 });
  await shot(page, "막힘_시험목록삭제");
  // ② 다른 창이 응시자를 넣음(시험 판은 그대로) — 확인 창이 말한 응시 수와 달라 막음
  const n = (await mine())!.takers as number;
  const cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz").id;
  const s3 = (await call(request, "studentSave", { name: "가상지움다", center_id: cid })).id;
  await call(request, "mockTakerAdd", { id: S.id, student_ids: [s3] });
  await page.getByRole("button", { name: "닫기" }).last().click();
  await stop();
  await expect(row, "새 응시 수가 보임").toContainText(`${n + 1}명`, { timeout: 15_000 });
  // ③ 이제 본 것이 지금 값 → 보낸 판 · 응시 수가 서버와 같음(지우기는 아래 설정 시험이 하므로 여기서는 서버에 닿기 전에 끊음)
  const f = await failAction(page, "mockDelete", "cut");
  await del.click(); await yes.click();
  await expect.poll(() => f.hit.length).toBeGreaterThan(0);
  f.off();
  const now = (await mine())!;
  expect([body.at(-1)!.ver, body.at(-1)!.takers]).toEqual([now.ver, now.takers]);
  await call(request, "mockExamCell", { id: S.id, field: "title", value: "가상 지우기 모의고사", from: "가상 지우기 모의고사 고침" });
});

test("시험 삭제(설정): 묻기 · 서버 오류·끊김이면 남음 · 그사이 다른 창이 설정을 고쳤으면 지우지 않고 안내 → 다시 삭제 · 새로 고쳐도 목록에 없음", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", url("settings"));
  const del = page.getByRole("button", { name: "시험 삭제" }), ask = dlg(page, "시험 삭제"), yes = ask.getByRole("button", { name: "삭제", exact: true });
  const listed = async () => ((await call(request, "mockList")).rows as J[]).some((x) => x.id === S.id);
  // 되살리는 동작이 없으므로 되살릴 수 있다고 적지 않음 — 설정 · 시험 목록 두 곳
  await page.goto(url("manage"));
  await page.getByRole("row", { name: /가상 지우기 모의고사/ }).getByRole("button", { name: "삭제", exact: true }).click();
  await expect(ask).toContainText("되살리는 기능은 없습니다");
  await expect(ask).not.toContainText("되살릴 수 있");
  await shot(page, "모의고사시험삭제_목록");
  await ask.getByRole("button", { name: "취소" }).click();
  await page.goto(url("settings"));
  await del.click();
  await expect(ask).toContainText("되살리는 기능은 없습니다");
  await expect(ask).not.toContainText("되살릴 수 있");
  await shot(page, "모의고사시험삭제_설정");
  await ask.getByRole("button", { name: "취소" }).click();
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "mockDelete", how);
    await del.click(); await yes.click();
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    f.off();
    await noFalseSaved(page, /삭제했습니다/);
    await expect(del).toBeEnabled({ timeout: 15_000 });
  }
  await page.route("**/api", async (r) => { if ((r.request().postData() ?? "").includes('"action":"mockChanged"') && S.hold) await new Promise((ok) => setTimeout(ok, 4000)); await r.fallback(); });
  S.hold = true;
  await del.click();
  const c = (await get(request)).cutoffs[0];
  await call(request, "mockCutoffCell", { id: S.id, cutoff_id: c.id, field: "math", value: 25, from: c.math });
  await sent(page, "mockDelete", () => yes.click());
  S.hold = false;
  await noFalseSaved(page, /삭제했습니다/);
  expect(await listed(), "못 본 고침이 있으면 지우지 않음").toBe(true);
  await expect(page.getByLabel("커트라인 1 수학", { exact: true }), "다른 창 고침을 받아 옴").toHaveValue("25", { timeout: 20_000 });
  await del.click();
  await sent(page, "mockDelete", () => yes.click());
  await expect(lastToast(page)).toContainText("삭제했습니다", { timeout: 15_000 });
  expect(await listed()).toBe(false);
  await page.reload();
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 45_000 });
  await expect(page.getByText("가상 지우기 모의고사"), "새로 고쳐도 없음").toHaveCount(0);
});

test("끝: 시험 DB 영역 다시 끄기", async () => {
  sql(`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'scores_mock'`);
});
