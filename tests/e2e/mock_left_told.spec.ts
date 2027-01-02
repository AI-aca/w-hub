// 모의고사(할 일 174번): 누르고 앞 저장 · 점수 세기를 기다리는 사이 다른 시험을 고르면 하려던 일은 하지 않는다 — 전에는 아무 말이 없어, 붙여넣은 분은 들어간 줄, '저장한 뒤 내보냅니다'를 본 분은 파일이 나온 줄 알았다.
//   이제 어느 시험의 무엇을 하지 않았는지 [닫기]까지 남는 알림으로 알린다. 시험 삭제는 다른 메뉴로 옮겨도 같다. 저장 · 셈은 전과 같다. 자료는 모두 지어낸 가상 자료.
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdNext } from "./hold_kit";
import { testDb } from "./test_db";

const expect = base.configure({ timeout: 20_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("mock_left_told", false);
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });
const call = (a: string, b: J = {}) => apiCall(S.rq, a, b, S.tk, "weiz"), exam = (id = S.a) => call("mockGet", { id });
const at = (id: number, tab: string) => `#/weiz/mock/${id}/${tab}`;
const go = (p: Page, h: string) => p.evaluate((x) => { location.hash = x; }, h);
const paste = (p: Page, label: string, text: string) => p.getByLabel(label, { exact: true }).evaluate((x, t) => { (x as HTMLElement).focus(); const d = new DataTransfer(); d.setData("text/plain", t); x.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); }, text);
/** 시험의 점수 전부(학생:칸 …) */
const marks = async (id = S.a) => ((await exam(id)).takers as J[]).map((t) => `${t.name}:${[...t.m, ...t.s].map((x: unknown) => x ?? "-").join()}`).sort().join(" ");

test.beforeAll(async () => {
  test.setTimeout(180_000); resetDb();
  await db`update core.workspace_areas set ready = true where area in ('students', 'scores_mock')`;
  S.rq = await rqNew.newContext(); S.tk = await token(S.rq, OWNER, "원장"); S.kids = []; S.n = 0;
  for (const n of ["가상하", "가상파"]) S.kids.push((await call("studentSave", { name: n, entry_year: 2025 })).id);
});
test.beforeEach(async () => {
  const mk = async () => {
    const id = (await call("mockCreate", { school_year: 2046, round: ++S.n, title: `가상 옮김 ${S.n}` })).id;
    await call("mockItemAdd", { id, subject: "math", items: [1, 2].map((n) => ({ no: String(n), area: "대수", max: 10 })) });
    await call("mockTakerAdd", { id, student_ids: S.kids });
    const g = await exam(id);
    for (const t of g.takers as J[]) await call("mockCell", { id, attempt_id: t.id, item_id: g.items.math[0].id, value: 7 });
    return id;
  };
  S.a = await mk(); S.b = await mk(); S.name = `2046학년도 ${S.n - 1}차`;
  const c = ((await exam()).cutoffs as J[])[0]; S.cut = c.name;
  for (const [f, v] of [["math", 5], ["sci", 4]] as const) await call("mockCutoffCell", { id: S.a, cutoff_id: c.id, field: f, value: v, from: null });
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });

const start = async (p: Page, tab: string, label: string) => { await openAs(p, OWNER, `/${at(S.a, tab)}`, 60_000); await expect(p.getByLabel(label, { exact: true })).toBeVisible(); };
/** 다른 시험(B)의 화면이 뜬 뒤 붙잡은 답을 놓는다 */
const moveTo = async (p: Page, tab: string, h: { free: () => void }) => { await go(p, at(S.b, tab)); await expect(p.locator("main")).toContainText(`${S.n}차`); h.free(); };
/** 알림 하나 · 창 없음 · 5초 넘게 지나도 남고 [닫기]로 닫힌다 */
const told = async (p: Page, what: string, photo = "", menu = false) => {
  const t = p.locator("#toasts .toast").filter({ hasText: `[${S.name}] ${menu ? "화면을 옮기셔서" : "다른 시험을 고르셔서"} ${what} 않았습니다.` });
  await expect(t).toHaveCount(1);
  await expect(p.locator("dialog[open]")).toHaveCount(0);
  await expect(p.locator("#toasts .toast"), "같은 일을 두 번 알리지 않는다").toHaveCount(1);
  if (photo) for (const [width, height] of [[1280, 800], [1707, 897]] as const) { await p.setViewportSize({ width, height }); await shot(p, `${photo}_${width}`); }
  await t.getByRole("button", { name: "알림 닫기" }).click();
  await expect(t).toHaveCount(0);
};

test("점수 표 붙여넣기: 앞 점수가 저장되는 사이 다른 시험으로 옮김", async ({ page: p }) => {
  await start(p, "input", "가상하 수학 1번");
  const h = await holdNext(p, "mockCell");
  await p.getByLabel("가상하 수학 2번", { exact: true }).fill("5"); await p.keyboard.press("Tab"); await expect.poll(h.held).toBe(true);
  await paste(p, "가상파 수학 1번", "3\t4");
  await moveTo(p, "input", h);
  await told(p, "점수 표를 붙여넣지", "174_paste");
  expect(await marks(), "앞 점수만 저장").toBe("가상파:7,- 가상하:7,5"); expect(await marks(S.b)).toBe("가상파:7,- 가상하:7,-");
});

test("응시자 삭제: 앞 점수가 저장되는 사이 다른 시험으로 옮김", async ({ page: p }) => {
  await start(p, "input", "가상하 수학 1번");
  const h = await holdNext(p, "mockCell");
  await p.getByLabel("가상하 수학 2번", { exact: true }).fill("5"); await p.keyboard.press("Tab"); await expect.poll(h.held).toBe(true);
  await p.getByRole("button", { name: "가상파 응시자 삭제" }).click();
  await moveTo(p, "input", h);
  await told(p, "가상파 학생을 응시자에서 삭제하지", "174_taker");
  for (const id of [S.a, S.b]) expect((await exam(id)).takers.length).toBe(2);
});

test("응시자 삭제: 확인 창에서 [삭제]를 누른 뒤 다시 받는 사이 다른 시험으로 옮김", async ({ page: p }) => {
  await start(p, "input", "가상하 수학 1번");
  await p.getByRole("button", { name: "가상파 응시자 삭제" }).click();
  const h = await holdNext(p, "mockGet"); // 지우기 직전에 다시 받는 것
  await p.getByRole("dialog", { name: "응시자 삭제" }).getByRole("button", { name: "삭제", exact: true }).click(); await expect.poll(h.held).toBe(true);
  await moveTo(p, "input", h);
  await told(p, "가상파 학생을 응시자에서 삭제하지");
  for (const id of [S.a, S.b]) expect((await exam(id)).takers.length).toBe(2);
});

test("커트라인 표 붙여넣기: 앞 칸이 저장되는 사이 다른 시험으로 옮김", async ({ page: p }) => {
  await start(p, "settings", "커트라인 1 수학");
  const h = await holdNext(p, "mockItemCell");
  await p.getByLabel("수학 2번 배점", { exact: true }).fill("9"); await p.keyboard.press("Tab"); await expect.poll(h.held).toBe(true);
  await paste(p, "커트라인 1 수학", "6\t6");
  await moveTo(p, "settings", h);
  await told(p, "커트라인 표를 붙여넣지", "174_cut");
  const c = (await exam()).cutoffs[0]; expect([c.math, c.sci]).toEqual([5, 4]);
});

test("커트라인 삭제: 앞 칸이 저장되는 사이 다른 시험으로 옮김", async ({ page: p }) => {
  await start(p, "settings", "커트라인 1 수학");
  const h = await holdNext(p, "mockItemCell");
  await p.getByLabel("수학 2번 배점", { exact: true }).fill("9"); await p.keyboard.press("Tab"); await expect.poll(h.held).toBe(true);
  await p.getByRole("button", { name: "커트라인 1 삭제" }).click();
  await moveTo(p, "settings", h);
  await told(p, `커트라인 '${S.cut}' 줄을 삭제하지`, "174_cutline");
  expect((await exam()).cutoffs[0].name).toBe(S.cut);
});

for (const [k, to] of [["다른 시험", () => at(S.b, "settings")], ["다른 메뉴", () => "#/weiz/students"]] as const) test(`시험 삭제: 점수를 세는 사이 ${k}으로 옮김`.replace("메뉴으로", "메뉴로"), async ({ page: p }) => {
  await start(p, "settings", "시험 이름");
  const h = await holdNext(p, "mockGet"), del = p.getByRole("button", { name: "시험 삭제", exact: true });
  await del.click(); await expect.poll(h.held).toBe(true);
  await go(p, to()); await expect(del).toHaveCount(k === "다른 메뉴" ? 0 : 1); if (k === "다른 시험") await expect(p.locator("main")).toContainText(`${S.n}차`);
  h.free();
  await told(p, "시험을 삭제하지", k === "다른 메뉴" ? "174_exam_menu" : "174_exam", k === "다른 메뉴");
  await go(p, at(S.a, "settings")); await expect(p.getByLabel("시험 이름", { exact: true })).toHaveValue(`가상 옮김 ${S.n - 1}`);
  await del.click(); // 돌아와 다시 누르면 전처럼 묻는다
  const q = p.getByRole("dialog", { name: "시험 삭제" }); await expect(q).toContainText("넣은 점수 2칸"); await q.getByRole("button", { name: "취소" }).click();
  await expect(p.locator("#toasts .toast"), "[취소]는 알리지 않는다").toHaveCount(0);
});

for (const [tab, btn, did] of [["total", "엑셀로 내보내기", "내보내지"], ["report", "고른 학생 인쇄", "인쇄하지"]] as const) test(`${btn}: '저장한 뒤 …'라고 알린 뒤 다른 시험으로 옮김`, async ({ page: p }) => {
  let down = 0; p.on("download", () => { down++; });
  await p.addInitScript(() => { const w = window as unknown as { printed: number; print: () => void }; w.printed = 0; w.print = () => { w.printed++; }; });
  await start(p, "input", "가상하 수학 1번");
  const h = await holdNext(p, "mockCell");
  await p.getByLabel("가상하 수학 2번", { exact: true }).fill("5"); await p.keyboard.press("Tab"); await expect.poll(h.held).toBe(true);
  await go(p, at(S.a, tab)); if (tab === "report") await p.getByLabel("모두 고르기").check();
  await p.getByRole("button", { name: new RegExp(`^${btn}`) }).click(); await expect(p.locator("#toasts")).toContainText("방금 고친 것을 저장한 뒤");
  await moveTo(p, tab, h);
  await told(p, did, `174_${tab}`);
  expect([down, await p.evaluate(() => (window as unknown as { printed: number }).printed)], "파일도 인쇄도 없음").toEqual([0, 0]);
});

test("옮기지 않으면 전과 같다: 기다린 뒤 붙여넣기가 들어가고 이 알림은 없다", async ({ page: p }) => {
  await start(p, "input", "가상하 수학 1번");
  const h = await holdNext(p, "mockCell");
  await p.getByLabel("가상하 수학 2번", { exact: true }).fill("5"); await p.keyboard.press("Tab"); await expect.poll(h.held).toBe(true);
  await paste(p, "가상파 수학 1번", "7\t4"); h.free();
  await expect.poll(() => marks()).toBe("가상파:7,4 가상하:7,5");
  await expect(p.locator("#toasts")).not.toContainText("붙여넣지 않았습니다");
});
