// "다른 분이 입력한 내용을 반영했습니다"는 정말 다른 분이 바꾼 것이 있을 때만: 5초 변경 확인이 내 저장의 답보다 먼저 돌아와도 내 저장을 남이 한 일로 알리지 않는다(총괄 12-29).
//   모의고사 성적 입력(붙여넣기 · 한 칸) · 내신 성적 입력 · 모의고사 성적 추이. 자료는 모두 지어낸 가상 자료. 사진은 SHOTS_DIR 아래 own_save_toast/.
import { execFileSync } from "node:child_process";
import { expect as base, request as rqNew, test, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API } from "./urls";

const expect = base.configure({ timeout: 25_000 });
test.describe.configure({ timeout: 180_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 20_000 });
const S: J = {}, shot = shooter("own_save_toast"), ME = "ot-a@test.kr", OTHER = "ot-b@test.kr", SAID = "다른 분이 입력한 내용을 반영했습니다";
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (a: string, b: J = {}, tk = S.owner): Promise<J> => apiCall(S.rq, a, b, tk, "weiz");

test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  sql("update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('scores_mock', 'scores_naesin')");
  S.rq = await rqNew.newContext();
  S.owner = await token(S.rq, "owner@test.kr", "원장");
  for (const e of [ME, OTHER]) { await token(S.rq, e); await call("userSave", { email: e, name: e === ME ? "가상나샘" : "가상남샘", status: "approved", memberships: ["scores_mock", "scores_naesin"].map((area) => ({ workspace_id: "weiz", area, role: "editor" })) }); }
  S.other = await token(S.rq, OTHER);
  const ids: string[] = [];
  for (const n of ["가상하나", "가상두리", "가상세찬"]) ids.push((await call("studentSave", { name: n })).id);
  for (const [k, round] of [["e", 1], ["e2", 2]] as const) {
    S[k] = (await call("mockCreate", { school_year: 2026, round, title: `가상 확인 모의 ${round}` })).id;
    const g = await call("mockGet", { id: S[k] });
    await call("mockItemAdd", { id: S[k], subject: "math", items: [1, 2, 3].map((n) => ({ no: String(n), area: g.exam.areas.math[0], max: 10 })) });
    if (k === "e2") await call("mockItemAdd", { id: S[k], subject: "sci", items: [1, 2].map((n) => ({ no: String(n), area: g.exam.areas.sci[0], max: 10 })) });
    await call("mockTakerAdd", { id: S[k], student_ids: ids });
  }
  S.cid = ((await call("me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  await call("naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '가상확인중', '중')`);
  const school = ((await call("naesinPick", { area: "scores_naesin" })).schools as J[]).find((s) => s.name === "가상확인중")!.id;
  S.nx = (await call("naesinExamEnsure", { center_id: S.cid, school_year: year, semester: 1, period: "중간", subject: "수학" })).id;
  for (const n of ["확인가", "확인나"]) {
    const st = (await call("naesinStudentAdd", { center_id: S.cid, school_year: year, school_id: school, grade_at: "중2", name: n })).student.id;
    await call("naesinRowAdd", { id: S.nx, school_id: school, grade_at: "중2", student_id: st, score: "88" });
  }
});
test.afterAll(() => S.rq?.dispose());

const cell = (page: Page, who: string, no: number) => page.getByLabel(`${who} 수학 ${no}번`);
const said = (page: Page) => page.getByText(SAID);
async function mock(page: Page, id = S.e): Promise<void> { await openAs(page, ME, `/#/weiz/mock/${id}/input`, 60_000); await expect(cell(page, "가상하나", 1)).toBeVisible({ timeout: 60_000 }); }
/** 이 동작은 서버가 곧바로 저장하되 답만 붙잡는다. go() 로 놓음. polls = 그사이 돌아온 변경 확인 수 */
async function late(page: Page, action: string, poll: string): Promise<{ n: number; polls: number; go: () => void }> {
  let go = () => {}; const gate = new Promise<void>((f) => { go = f; }), h = { n: 0, polls: 0, go: () => go() };
  await page.route(API, async (r) => {
    const a = (r.request().postDataJSON() as J)?.action;
    if (a === action) { h.n++; const res = await r.fetch(); await gate; return r.fulfill({ response: res }); }
    if (a === poll && h.n) { const res = await r.fetch(); h.polls++; return r.fulfill({ response: res }); }
    return r.fallback();
  });
  return h;
}
async function paste(page: Page, c: Locator, text: string): Promise<void> {
  await c.focus();
  await page.evaluate((t) => { const dt = new DataTransfer(); dt.setData("text/plain", t); document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); }, text);
}
const mockNow = async (id: number) => { const g = await call("mockGet", { id }); return Object.fromEntries((g.takers as J[]).map((t) => [t.name, t.m])); };
async function otherPuts(id: number, who: string, no: number, value: number): Promise<void> {
  const g = await call("mockGet", { id }), t = (g.takers as J[]).find((x) => x.name === who)!;
  await call("mockCell", { id, attempt_id: t.id, item_id: g.items.math[no - 1].id, value, from: t.m[no - 1] }, S.other);
}

test("모의고사: 붙여넣은 저장의 답보다 변경 확인이 먼저 돌아와도 '다른 분' 글이 없음", async ({ page }) => {
  await mock(page);
  const h = await late(page, "mockPaste", "mockRev");
  await paste(page, cell(page, "가상두리", 1), "4\t5\n6\t7"); // 이름 차례: 가상두리 · 가상세찬 · 가상하나
  await expect.poll(() => h.polls, "답을 기다리는 동안 변경 확인이 돌아옴").toBeGreaterThanOrEqual(1);
  await page.waitForTimeout(500);
  h.go();
  await expect(page.locator("#toasts")).toContainText("4칸을 붙여넣어 저장했습니다");
  await page.waitForTimeout(6500); // 다음 확인까지
  await shot(page, "1_붙여넣은_직후");
  await expect(said(page)).toHaveCount(0);
  expect(await mockNow(S.e)).toMatchObject({ 가상두리: [4, 5, null], 가상세찬: [6, 7, null] });
});

test("모의고사: 한 칸 저장도 같음 · 정말 다른 분이 다른 칸 · 내가 방금 친 칸을 바꾸면 알리고 반영 · 다른 시험으로 가면 그 글이 남지 않음", async ({ page }) => {
  await mock(page);
  const h = await late(page, "mockCell", "mockRev"), one = cell(page, "가상하나", 1);
  await one.fill("3"); await one.press("Tab");
  await expect.poll(() => h.polls).toBeGreaterThanOrEqual(1);
  h.go(); await expect(page.locator(".hsave .savest")).toHaveText("저장됨"); await page.waitForTimeout(6500);
  await expect(said(page)).toHaveCount(0);
  await otherPuts(S.e, "가상하나", 1, 8); // 내가 방금 친 바로 그 칸
  await expect(one).toHaveValue("8"); await expect(said(page)).toBeVisible();
  await shot(page, "2_다른_분이_바꿈");
  // 다른 시험에는 다른 사람이 없다
  await page.evaluate((id) => { location.hash = `#/weiz/mock/${id}/input`; }, S.e2);
  await expect(one).toHaveValue(""); await expect(said(page)).toHaveCount(0);
  await otherPuts(S.e2, "가상세찬", 2, 9);
  await expect(cell(page, "가상세찬", 2)).toHaveValue("9"); await expect(said(page)).toBeVisible();
});

test("모의고사: 답을 기다리는 사이 다른 분이 다른 칸을 바꾸면 알림 · 같은 칸을 먼저 바꿨으면 묻는 창", async ({ page }) => {
  await mock(page, S.e2);
  const h = await late(page, "mockCell", "mockRev"), c = cell(page, "가상두리", 1);
  await c.fill("2"); await c.press("Tab"); await expect.poll(() => h.n).toBe(1);
  await otherPuts(S.e2, "가상두리", 3, 7);
  await expect.poll(() => h.polls).toBeGreaterThanOrEqual(1); h.go();
  await expect(cell(page, "가상두리", 3)).toHaveValue("7"); await expect(said(page)).toBeVisible();
  await expect(c).toHaveValue("2");
  await c.focus(); await c.fill("5"); await otherPuts(S.e2, "가상두리", 1, 1); await c.press("Tab");
  const d = page.getByRole("dialog", { name: "다른 분이 먼저 바꿨습니다" }); await expect(d).toBeVisible();
  await d.getByRole("button", { name: /그대로 두기$/ }).click(); await expect(c).toHaveValue("1");
});

/** 5초 확인을 세워 둔다(그사이 다른 분의 저장과 내 저장을 끼움). 돌려준 함수로 놓음 */
async function holdRev(page: Page): Promise<() => void> {
  let go = () => {}; const gate = new Promise<void>((f) => { go = f; });
  await page.route(API, async (r) => { if ((r.request().postDataJSON() as J)?.action === "mockRev") await gate; return r.fallback(); });
  return go;
}

test("모의고사: 다른 분이 다른 과목을 고친 바로 뒤 내가 저장해도 그분의 값이 옴(내 저장의 답에 든 번호를 따라가 값을 건너뛰던 것 — 틀126)", async ({ page }) => {
  await openAs(page, ME, `/#/weiz/mock/${S.e2}/input?v=all`, 60_000);
  const mine = cell(page, "가상하나", 2), sci = page.getByLabel("가상세찬 과학 2번");
  await expect(sci).toHaveValue("", { timeout: 60_000 });
  const go = await holdRev(page), g = await call("mockGet", { id: S.e2 }), t = (g.takers as J[]).find((x) => x.name === "가상세찬")!;
  await page.waitForTimeout(1000); // 앞서 떠난 확인이 끝남
  await call("mockCell", { id: S.e2, attempt_id: t.id, item_id: g.items.sci[1].id, value: 6, from: null }, S.other);
  await mine.fill("4"); await mine.press("Tab");
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨");
  await expect(sci).toHaveValue(""); go();
  await expect(sci).toHaveValue("6"); await expect(said(page)).toBeVisible();
  await expect(mine).toHaveValue("4");
});

test("모의고사: 내 수학 저장이 도는 사이 다른 분이 과학 칸을 저장해도 그분의 값이 옴(틀126)", async ({ page }) => {
  await openAs(page, ME, `/#/weiz/mock/${S.e2}/input?v=all`, 60_000);
  const mine = cell(page, "가상두리", 2), sci = page.getByLabel("가상하나 과학 1번");
  await expect(sci).toHaveValue("", { timeout: 60_000 });
  const go = await holdRev(page), g = await call("mockGet", { id: S.e2 }), t = (g.takers as J[]).find((x) => x.name === "가상하나")!;
  // 내 저장의 요청이 서버에 닿기 전에 붙잡아 두고, 그사이 다른 분의 저장을 끝낸다
  let send = () => {}, sent = 0; const gate = new Promise<void>((f) => { send = f; });
  await page.route(API, async (r) => { if ((r.request().postDataJSON() as J)?.action === "mockCell") { sent++; await gate; } return r.fallback(); });
  await page.waitForTimeout(1000); // 앞서 떠난 확인이 끝남
  await mine.fill("3"); await mine.press("Tab");
  await expect.poll(() => sent).toBe(1);
  await call("mockCell", { id: S.e2, attempt_id: t.id, item_id: g.items.sci[0].id, value: 5, from: null }, S.other);
  send();
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨");
  await expect(sci).toHaveValue(""); go();
  await expect(sci).toHaveValue("5"); await expect(said(page)).toBeVisible();
  await expect(mine).toHaveValue("3");
});

test("모의고사 시험 설정: 다른 분이 커트라인을 넣은 바로 뒤 내가 메모를 저장해도 그 줄이 옴", async ({ page }) => {
  await openAs(page, ME, `/#/weiz/mock/${S.e2}/settings`, 60_000);
  const memo = page.getByRole("textbox", { name: "메모", exact: true }), cut = page.locator("table.mk-cut");
  await expect(memo).toBeVisible({ timeout: 60_000 });
  const go = await holdRev(page), has = () => cut.locator("input").evaluateAll((a) => a.some((x) => (x as HTMLInputElement).value === "가상 커트"));
  await page.waitForTimeout(1000);
  await call("mockCutoffAdd", { id: S.e2, rows: [{ name: "가상 커트", math: 10, sci: 5 }] });
  await memo.fill("가상 메모"); await memo.blur();
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨");
  expect(await has()).toBe(false); go();
  await expect.poll(has, { timeout: 25_000 }).toBe(true);
  await expect(memo).toHaveValue("가상 메모");
});

test("내신 성적 입력: 내 저장과 변경 확인이 엇갈려도 글이 없음 · 다른 분이 바꾸면 알리고 반영", async ({ page }) => {
  await openAs(page, ME, `/#/weiz/naesin?c=${S.cid}&y=${year}&s=${encodeURIComponent("수학")}&e=${encodeURIComponent("1-중간")}`, 60_000);
  const c = (n: string) => page.getByLabel(`가상확인중 중2 ${n} 점수`);
  await expect(c("확인가")).toHaveValue("88", { timeout: 60_000 });
  // 변경 확인의 답(내 저장 앞의 번호)을 붙잡아 두고, 그사이 내 저장을 끝낸 뒤 놓는다
  let go = () => {}; let held = 0; const gate = new Promise<void>((f) => { go = f; });
  await page.route(API, async (r) => { if ((r.request().postDataJSON() as J)?.action !== "naesinRev" || held++) return r.fallback(); const res = await r.fetch(); await gate; return r.fulfill({ response: res }); });
  await expect.poll(() => held).toBeGreaterThanOrEqual(1);
  await c("확인가").fill("91"); await c("확인가").press("Tab");
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨");
  go(); await page.waitForTimeout(6500);
  await shot(page, "3_내신_저장_직후");
  await expect(said(page)).toHaveCount(0);
  await expect(c("확인가")).toHaveValue("91");
  const row = ((await call("naesinExamGet", { id: S.nx })).rows as J[]).find((x) => x.name === "확인나")!;
  await call("naesinCell", { id: S.nx, attempt_id: row.id, field: "score", value: "77", from: "88" }, S.other);
  await expect(c("확인나")).toHaveValue("77"); await expect(said(page)).toBeVisible();
});

test("모의고사 성적 추이: 내가 고친 것이면 묻지 않고 새로 받고, 다른 분이 고치면 안내", async ({ page }) => {
  await openAs(page, ME, `/#/weiz/mock/${S.e}/trend`, 60_000);
  await expect(page.locator(".mtrend table.mk-tr")).toBeVisible({ timeout: 60_000 });
  let n = 0; await page.route(API, (r) => { if ((r.request().postDataJSON() as J)?.action === "mockTrend") n++; return r.fallback(); });
  const mine = await token(S.rq, ME), g = await call("mockGet", { id: S.e }), t = g.takers[0];
  await call("mockCell", { id: S.e, attempt_id: t.id, item_id: g.items.math[2].id, value: 6, from: t.m[2] }, mine);
  await expect.poll(() => n, "새로 받음").toBeGreaterThanOrEqual(1);
  await expect(page.locator(".mk-fresh")).toHaveCount(0);
  await otherPuts(S.e, "가상하나", 2, 4);
  await expect(page.locator(".mk-fresh")).toContainText("다른 분이 새로 입력한 점수가 있습니다");
});

test("모의고사 성적 추이: 점수를 받는 사이 다른 분이 저장해도 안내가 나오고, 다시 불러오면 그 점수가 보임(틀131)", async ({ page }) => {
  let gets = 0;
  await page.route(API, async (r) => {
    if ((r.request().postDataJSON() as J)?.action !== "mockTrend") return r.fallback();
    const res = await r.fetch();
    if (!gets++) await otherPuts(S.e, "가상두리", 1, (await mockNow(S.e))["가상두리"][0] === 1 ? 2 : 1); // 서버가 점수를 읽은 뒤, 답이 화면에 닿기 전에 끝난 저장
    return r.fulfill({ response: res });
  });
  await openAs(page, ME, `/#/weiz/mock/${S.e}/trend`, 60_000);
  const table = page.locator(".mtrend table.mk-tr");
  await expect(table).toBeVisible({ timeout: 60_000 });
  const was = await table.innerText();
  await expect(page.locator(".mk-fresh"), "10초 확인이 그 저장을 알아챔").toContainText("다른 분이 새로 입력한 점수가 있습니다");
  await page.locator(".mk-fresh").getByRole("button", { name: "다시 불러오기" }).click();
  await expect(page.locator(".mk-fresh")).toHaveCount(0);
  await expect.poll(() => table.innerText(), "그 점수가 보임").not.toBe(was);
  expect(gets).toBe(2);
});
