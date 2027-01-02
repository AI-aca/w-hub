// 모의고사 › 성적 입력: [학년 미입력]으로 거른 채 학년을 고르면 그 학생은 목록에서 빠진다. 저장 답을 기다리는 사이 다른 학생의 칸을 열어 두었으면, 앞 줄이 빠진 뒤에도 그 칸은 그 학생의 칸이다.
//   (줄을 '몇 번째'로 그리면 열어 둔 칸이 한 줄 아래 학생 것으로 바뀌어, 고른 학년 · 친 점수가 그 학생에게 저장됐다.) 학생 넣기 창의 [모두 고르기]도 본다. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { prShot } from "./pr_shot";
import { API } from "./urls";

const PR = 1126, LOAD = { timeout: 30_000 }, S: J = {}, ME = "gk-me@test.kr", NAMES = ["가상가", "가상나", "가상다", "가상라", "가상마"];
test.use({ viewport: { width: 1707, height: 897 } });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const takers = async (rq: APIRequestContext) => (await call(rq, "mockGet", { id: S.e })).takers as J[];
const grades = async (rq: APIRequestContext) => Object.fromEntries((await takers(rq)).filter((t) => t.grade).map((t) => [t.name, t.grade]));
const gr = (p: Page, n: string) => p.getByLabel(`${n} 학년`, { exact: true }), cell = (p: Page, n: string) => p.getByLabel(`${n} 수학 1번`, { exact: true });
/** 커서가 있는 칸의 이름 */
const at = (p: Page) => p.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? "");
/** 첫 학년 저장의 답을 open() 까지 붙든다(서버에는 바로 들어감) */
async function hold(p: Page): Promise<{ open: () => void; got: Promise<void> }> {
  let open = () => {}, in1 = () => {}, n = 0;
  const gate = new Promise<void>((ok) => { open = ok; }), got = new Promise<void>((ok) => { in1 = ok; });
  await p.route((u) => u.href === API, async (r) => {
    if ((r.request().postDataJSON() as J | null)?.action !== "mockTakerSave" || n++) return r.fallback();
    const res = await r.fetch(); in1(); await gate; await r.fulfill({ response: res });
  });
  return { open, got };
}

test.beforeEach(async ({ request: rq }) => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where area = 'scores_mock';
    insert into people.students (workspace_id, name, center_id) select 'weiz', n, (select id from org.centers where workspace_id = 'weiz' order by sort limit 1) from unnest(array[${NAMES.map((n) => `'${n}'`).join()}]) n;`);
  S.owner = await token(rq, "owner@test.kr", "가상원장"); await token(rq, ME, "가상선생");
  await call(rq, "userSave", { email: ME, name: "가상선생", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_mock", role: "admin", center_ids: null }] });
  S.ids = Object.fromEntries(((await call(rq, "studentList", { limit: 500 })).rows as J[]).filter((s) => NAMES.includes(s.name)).map((s) => [s.name, s.id]));
  S.e = (await call(rq, "mockCreate", { school_year: 2046, round: 1, title: "가상 학년 채우기" })).id;
  await call(rq, "mockItemAdd", { id: S.e, subject: "math", items: [{ no: "1", area: "대수", max: 10 }, { no: "2", area: "대수", max: 10 }] });
});
/** 다섯을 넣고 [학년 미입력]으로 거른 표를 연다. 보이는 차례대로의 이름 */
async function start(p: Page, rq: APIRequestContext): Promise<string[]> {
  await call(rq, "mockTakerAdd", { id: S.e, student_ids: NAMES.map((n) => S.ids[n]) });
  await openAs(p, ME, `/#/weiz/mock/${S.e}/input?g=none`, 60_000);
  await expect(p.locator("select[aria-label$=' 학년']")).toHaveCount(5, LOAD);
  return await p.locator("select[aria-label$=' 학년']").evaluateAll((a) => a.map((x) => x.getAttribute("aria-label")!.replace(" 학년", "")));
}

test("학년 미입력으로 거른 채 첫 학생의 학년을 고르고 둘째 학생의 학년 칸을 열어 두면, 첫 줄이 빠진 뒤 고른 학년은 둘째 학생에게", async ({ page: p, request: rq }) => {
  const n = await start(p, rq), h = await hold(p);
  await gr(p, n[0]).selectOption("중1"); await h.got;
  await gr(p, n[1]).focus(); h.open();
  await expect(gr(p, n[0])).toHaveCount(0, LOAD);
  expect.soft(await at(p), "열어 둔 칸은 그대로 둘째 학생").toBe(`${n[1]} 학년`);
  await prShot(p, PR, "grade_row_kept"); await prShot(p, PR, "grade_row_kept_1280", 1280);
  await p.locator("select:focus").selectOption("중2");
  await expect.poll(async () => Object.keys(await grades(rq)).length, LOAD).toBe(2);
  expect(await grades(rq)).toEqual({ [n[0]]: "중1", [n[1]]: "중2" });
});

test("학년을 고친 뒤 둘째 학생의 점수를 치는 사이 첫 줄이 빠져도, 친 점수는 둘째 학생에게", async ({ page: p, request: rq }) => {
  const n = await start(p, rq), h = await hold(p);
  await gr(p, n[0]).selectOption("중1"); await h.got;
  await cell(p, n[1]).focus(); await p.keyboard.type("7"); h.open();
  await expect(gr(p, n[0])).toHaveCount(0, LOAD);
  expect.soft(await at(p), "치던 칸은 그대로 둘째 학생").toBe(`${n[1]} 수학 1번`);
  expect.soft(await p.evaluate(() => (document.activeElement as HTMLInputElement).value), "친 글도 그대로").toBe("7");
  await p.keyboard.press(".") ; await p.keyboard.type("5"); await p.keyboard.press("Enter");
  await expect.poll(async () => (await takers(rq)).filter((t) => t.m[0] != null).length, LOAD).toBe(1);
  expect((await takers(rq)).filter((t) => t.m[0] != null).map((t) => [t.name, t.m[0]])).toEqual([[n[1], 7.5]]);
  expect(await at(p), "Enter 는 그다음 학생").toBe(`${n[2]} 수학 1번`);
});

test("학생 넣기 창: 앞서 찾아 고른 학생이 안 보이면 몇 명인지 알리고, [모두 고르기]의 체크는 보이는 학생으로 셈", async ({ page: p, request: rq }) => {
  await call(rq, "mockTakerAdd", { id: S.e, student_ids: [S.ids.가상마] });
  await openAs(p, ME, `/#/weiz/mock/${S.e}/input`, 60_000);
  await p.getByRole("button", { name: "+ 학생 넣기" }).first().click();
  const d = p.locator("dialog"), all = d.getByLabel("모두 고르기"), out = d.getByTestId("taker-unseen"), go = d.locator(".df .btn.pri");
  const find = async (q: string, n: string) => { await d.getByLabel("이름 검색").fill(q); await d.getByRole("button", { name: "검색", exact: true }).click(); await expect(d.locator("label.item", { hasText: n })).toBeVisible(LOAD); };
  await find("가상가", "가상가"); await d.locator("label.item", { hasText: "가상가" }).click();
  await expect(out).toHaveCount(0); await expect(all).toBeChecked();
  await find("가상나", "가상나"); // 안 보이는 1명을 고른 채 1명이 나옴 — 전에는 수가 같아 '모두 고름'으로 보였다
  await expect(all).not.toBeChecked(); await expect(out).toContainText("안 보이는 고른 학생 1명"); await expect(out).toContainText("가상가"); await expect(go).toHaveText("1명 넣기");
  await all.click(); await expect(all).toBeChecked(); await expect(go).toHaveText("2명 넣기");
  await all.click(); await expect(all).not.toBeChecked(); await expect(go).toHaveText("1명 넣기"); await expect(out, "보이지 않는 학생은 말없이 풀지 않음").toContainText("1명");
  await prShot(p, PR, "taker_unseen"); await prShot(p, PR, "taker_unseen_1280", 1280);
  await go.click(); await expect(d).toHaveCount(0, LOAD);
  expect((await takers(rq)).map((t) => t.name).sort()).toEqual(["가상가", "가상마"]);
});

/** 다른 분이 고친 학년이 5초 확인으로 화면에 들어올 때까지 */
async function theirs(p: Page, rq: APIRequestContext, n: string, g: string): Promise<void> {
  const t = (await takers(rq)).find((x) => x.name === n)!; await call(rq, "mockTakerSave", { id: S.e, attempt_id: t.id, ver: t.ver, grade: g }); await expect(gr(p, n)).toHaveValue(g, LOAD);
}

test("학년 칸을 펼쳐 둔 사이 다른 분이 그 학생의 학년을 바꾸면, 고른 학년으로 덮지 않고 묻는다", async ({ page: p, request: rq }) => {
  await call(rq, "mockTakerAdd", { id: S.e, student_ids: NAMES.map((n) => S.ids[n]) });
  await openAs(p, ME, `/#/weiz/mock/${S.e}/input`, 60_000); const c = gr(p, "가상나"), d = p.locator("dialog[open]"); await expect(c).toBeVisible(LOAD);
  await c.focus(); await c.dispatchEvent("mousedown"); await theirs(p, rq, "가상나", "중2"); await c.selectOption("중3");
  await expect(d).toContainText("가상나", LOAD); await expect(d).toContainText("중2"); await expect(d).toContainText("중3"); expect((await grades(rq)).가상나).toBe("중2");
  await d.getByRole("button", { name: "그대로 두기" }).click(); await expect(c).toHaveValue("중2"); expect((await grades(rq)).가상나).toBe("중2");
});

test("다른 분이 바꾼 학년을 본 뒤에 펼쳐 고르거나, 내가 막 고른 학년을 이어서 고치면 묻지 않고 저장", async ({ page: p, request: rq }) => {
  await call(rq, "mockTakerAdd", { id: S.e, student_ids: NAMES.map((n) => S.ids[n]) });
  await openAs(p, ME, `/#/weiz/mock/${S.e}/input`, 60_000); const c = gr(p, "가상나"), d = p.locator("dialog[open]"); await expect(c).toBeVisible(LOAD);
  await c.focus(); await c.dispatchEvent("mousedown"); await theirs(p, rq, "가상나", "중2"); await c.dispatchEvent("mousedown"); await c.selectOption("중3"); await expect.poll(async () => (await grades(rq)).가상나, LOAD).toBe("중3");
  const h = await hold(p); await c.dispatchEvent("mousedown"); await c.selectOption("중1"); await h.got; await expect(c).toHaveValue("중1"); await c.dispatchEvent("mousedown"); h.open(); await p.waitForTimeout(1500); await c.selectOption("초6"); // 답이 오기 전에 다시 펼침
  await expect.poll(async () => (await grades(rq)).가상나, LOAD).toBe("초6"); await expect(d).toHaveCount(0); await expect(c).toHaveValue("초6");
});

test("학년 칸을 마우스로 잇달아 두 줄 펼쳐도, 둘째 줄을 펼쳐 둔 사이 다른 분이 바꾼 학년을 덮지 않고 묻는다", async ({ page: p, request: rq }) => {
  await call(rq, "mockTakerAdd", { id: S.e, student_ids: NAMES.map((n) => S.ids[n]) });
  await openAs(p, ME, `/#/weiz/mock/${S.e}/input`, 60_000); const a = gr(p, "가상가"), b = gr(p, "가상나"), d = p.locator("dialog[open]"); await expect(a).toBeVisible(LOAD);
  await a.focus(); await a.dispatchEvent("mousedown"); await a.selectOption("중1"); await b.click(); // 진짜 누름: 둘째 칸의 누름 → 첫째 칸의 떠남 차례로 온다
  await expect.poll(async () => (await grades(rq)).가상가, LOAD).toBe("중1"); await theirs(p, rq, "가상나", "중2"); await b.selectOption("중3");
  await expect(d).toContainText("가상나", LOAD); await expect(d).toContainText("중2"); expect((await grades(rq)).가상나).toBe("중2");
  await d.getByRole("button", { name: "그대로 두기" }).click(); await expect(b).toHaveValue("중2"); expect(await grades(rq)).toMatchObject({ 가상가: "중1", 가상나: "중2" });
});

test("다음 줄의 학년 칸을 누른 뒤에 앞 줄의 고름이 늦게 와도, 그사이 다른 분이 바꾼 앞 줄의 학년을 덮지 않고 묻는다", async ({ page: p, request: rq }) => {
  await call(rq, "mockTakerAdd", { id: S.e, student_ids: NAMES.map((n) => S.ids[n]) });
  await openAs(p, ME, `/#/weiz/mock/${S.e}/input`, 60_000); const a = gr(p, "가상가"), b = gr(p, "가상나"), d = p.locator("dialog[open]"); await expect(a).toBeVisible(LOAD);
  await a.focus(); await p.keyboard.press("Space"); await theirs(p, rq, "가상가", "중2"); // 시험 크롬은 글쇠로 고르는 때마다 바로 고름을 보내 이 차례가 저절로 나지 않는다(다섯 길로 잼) → 누름만 먼저 보낸다
  await b.dispatchEvent("mousedown"); await a.selectOption("중1");
  await expect(d).toContainText("가상가", LOAD); await expect(d).toContainText("중2"); expect((await grades(rq)).가상가).toBe("중2");
  await d.getByRole("button", { name: /그대로 두기/ }).click(); await expect(a).toHaveValue("중2"); expect((await grades(rq)).가상가).toBe("중2");
});
