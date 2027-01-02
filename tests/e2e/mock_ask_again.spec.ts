// 모의고사 › 성적 입력 · 모의고사 설정: "다른 분이 먼저 바꿨습니다" 창이 떠 있는 사이 그 칸이 한 번 더 바뀌면, [내 값으로 바꾸기]가 창에서 못 본 값을 말없이 덮지 않고 새 값으로 다시 묻는다.
//   (5초 확인이 뒤에서 새 값을 받아 와, 그 값을 본 것으로 치고 보냈다.) 자료는 모두 가상.
import { execFileSync } from "node:child_process";
import { type APIRequestContext, expect, type Locator, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";

const LOAD = { timeout: 30_000 }, S: J = {}, ME = "aa-me@test.kr", NAMES = ["가상가", "가상나", "가상다", "가상라"];
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 30_000 });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const cell = (p: Page, n: string, no = 1, sb = "수학") => p.getByLabel(`${n} ${sb} ${no}번`, { exact: true });
const takers = async (rq: APIRequestContext, id = S.e) => (await call(rq, "mockGet", { id })).takers as J[];

test.beforeEach(async ({ request: rq }) => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where area = 'scores_mock';
    insert into people.students (workspace_id, name, center_id) select 'weiz', v.n, (select id from org.centers where workspace_id = 'weiz' order by sort offset v.c limit 1) from (values ('가상가', 0), ('가상나', 1), ('가상다', 0), ('가상라', 1)) v(n, c);`);
  S.owner = await token(rq, "owner@test.kr", "가상원장"); await token(rq, ME, "가상선생");
  await call(rq, "userSave", { email: ME, name: "가상선생", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_mock", role: "admin", center_ids: null }] });
  S.ids = Object.fromEntries(((await call(rq, "studentList", { limit: 500 })).rows as J[]).filter((s) => NAMES.includes(s.name)).map((s) => [s.name, s.id]));
  const make = async (round: number, title: string) => {
    const id = (await call(rq, "mockCreate", { school_year: 2046, round, title })).id;
    await call(rq, "mockItemAdd", { id, subject: "math", items: [{ no: "1", area: "대수", max: 10 }, { no: "2", area: "대수", max: 10 }] });
    await call(rq, "mockItemAdd", { id, subject: "sci", items: [{ no: "1", area: "물리", max: 10 }] });
    await call(rq, "mockTakerAdd", { id, student_ids: NAMES.map((n) => S.ids[n]) });
    return id;
  };
  S.e = await make(1, "가상 되묻기 하나");
});

const see = async (p: Page, tab: string, id = S.e): Promise<void> => { const u = `#/weiz/mock/${id}/${tab}`; if (p.url().includes("#/")) await p.evaluate((x) => { location.hash = x; }, u); else await openAs(p, ME, `/${u}`, 60_000); };
const exam = (rq: APIRequestContext, id = S.e): Promise<J> => call(rq, "mockGet", { id });
/** 다른 분(원장)이 넣는 점수 */
const other = async (rq: APIRequestContext, n: string, value: number | null, before: number | null = null, id = S.e) => { const s = await exam(rq, id); await call(rq, "mockCell", { id, attempt_id: s.takers.find((x: J) => x.name === n).id, item_id: s.items.math[0].id, value, ...(before == null ? {} : { from: before }) }); };
const ask = (p: Page) => p.locator("dialog[open]");
/** 사진은 두 너비로(1707 · 1280) */
const snap = shooter("mock_ask_again"), shot = async (p: Page, n: string): Promise<void> => { await snap(p, `${n}_1707`); await p.setViewportSize({ width: 1280, height: 720 }); await snap(p, `${n}_1280`); await p.setViewportSize({ width: 1707, height: 897 }); };
/** 창에 지금 값(was)이 보이고, 창 뒤의 칸이 더 새 값(now)으로 바뀐 것을 본 다음 [내 값으로 바꾸기] → now 로 다시 묻고 서버 값은 그대로. 다시 누르면 내 값(mine) */
async function again(p: Page, o: { c: Locator; was: string; now: string; mine: string; more: () => Promise<unknown>; get: () => Promise<unknown> }): Promise<void> {
  const d = ask(p), yes = d.getByRole("button", { name: /^내 값/ });
  await expect(d).toContainText(`다른 분이 넣은 값: ${o.was}`, LOAD); await o.more(); await expect(o.c).toHaveValue(o.now, LOAD); await expect(d).toContainText(`다른 분이 넣은 값: ${o.was}`);
  await yes.click(); await expect.soft(d).toContainText(`다른 분이 넣은 값: ${o.now}`, { timeout: 10_000 }); expect(String(await o.get())).toBe(o.now); await shot(p, `${test.info().title.split(":")[0]}_다시물음`);
  await yes.click(); await expect(d).toHaveCount(0); await expect.poll(async () => String(await o.get()), LOAD).toBe(o.mine); await expect(o.c).toHaveValue(o.mine); await expect(p.locator(".savest")).toHaveText("저장됨", LOAD);
}

test("성적 입력 점수: 창이 떠 있는 사이 한 번 더 바뀌면 [내 값으로 바꾸기]가 새 값으로 다시 묻고, 다시 누르면 내 값이 들어감", async ({ page: p, request: rq }) => {
  await see(p, "input"); const c = cell(p, "가상가"); await expect(c).toBeVisible(LOAD); await c.fill("3"); await other(rq, "가상가", 5); await p.keyboard.press("Tab");
  await again(p, { c, was: "5", now: "8", mine: "3", more: () => other(rq, "가상가", 8, 5), get: async () => (await takers(rq)).find((t) => t.name === "가상가")!.m[0] });
});

test("성적 입력 학년: 창이 떠 있는 사이 한 번 더 바뀌면 [내 값으로 바꾸기]가 새 학년으로 다시 묻고, 다시 누르면 내 학년이 들어감", async ({ page: p, request: rq }) => {
  const now = async () => (await takers(rq)).find((t) => t.name === "가상가")!, set = async (g: string) => { const t = await now(); await call(rq, "mockTakerSave", { id: S.e, attempt_id: t.id, ver: t.ver, grade: g }); };
  await see(p, "input"); const c = p.getByLabel("가상가 학년", { exact: true }); await expect(c).toBeVisible(LOAD); await c.click(); await set("중2"); await expect(c).toHaveValue("중2", LOAD); await c.selectOption("중1");
  await again(p, { c, was: "중2", now: "중3", mine: "중1", more: () => set("중3"), get: async () => (await now()).grade });
});

for (const [what, field, was, next, mine] of [["배점", "max", "20", "30", "15"], ["영역", "area", "기하", "확률", "함수"]] as const) {
  test(`모의고사 설정 문항 ${what}: 창이 떠 있는 사이 한 번 더 바뀌면 [내 값으로 바꾸기]가 새 값으로 다시 묻고, 다시 누르면 내 값이 들어감`, async ({ page: p, request: rq }) => {
    const it = async () => (await exam(rq)).items.math[1], first = String((await it())[field]);
    if (field === "area") await call(rq, "mockExamCell", { id: S.e, field: "areas.math", from: (await exam(rq)).exam.areas.math, value: ["대수", "기하", "확률", "함수"] });
    const set = async (from: string, value: string) => { const r = await call(rq, "mockItemCell", { id: S.e, item_id: (await it()).id, field, from: field === "max" ? Number(from) : from, value: field === "max" ? Number(value) : value, ...(field === "max" ? { cap: [] } : {}) }); expect(r.conflict).toBeFalsy(); };
    await see(p, "settings"); const c = p.getByLabel(`수학 2번 ${what}`, { exact: true }); await expect(c).toHaveValue(first, LOAD);
    if (field === "max") { await c.fill(mine); await set(first, was); await p.keyboard.press("Tab"); } else { await c.click(); await set(first, was); await expect(c).toHaveValue(was, LOAD); await c.selectOption(mine); }
    await again(p, { c, was, now: next, mine, more: () => set(was, next), get: async () => (await it())[field] });
  });
}
