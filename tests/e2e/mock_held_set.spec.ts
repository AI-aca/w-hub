// 모의고사 › 모의고사 설정 · 새 시험 · 학년도 · 성적표 보기 창: 저장(만들기 · 삭제) 답을 늦춰 놓고 다른 시험 · 다른 학년도 · 다른 화면으로 옮기는 걸음. 누른 시험에만 들어가고, 옮긴 화면이 그대로인지 본다.
//   성적 입력 쪽은 mock_held_walk, 표 붙여넣기는 mock_setup_paste_rows. 자료는 모두 가상.
import { execFileSync } from "node:child_process";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API } from "./urls";

const LOAD = { timeout: 30_000 }, S: J = {}, ME = "ht-me@test.kr", NAMES = ["가상가", "가상나", "가상다", "가상라"];
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 30_000 });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const cell = (p: Page, n: string, no = 1, sb = "수학") => p.getByLabel(`${n} ${sb} ${no}번`, { exact: true });
const takers = async (rq: APIRequestContext, id = S.e) => (await call(rq, "mockGet", { id })).takers as J[];
/** 들어간 점수만 "이름:값들" */
const got = async (rq: APIRequestContext, id = S.e) => (await takers(rq, id)).map((t) => [t.name, [...t.m, ...t.s]]).filter(([, v]) => (v as unknown[]).some((x) => x != null)).map(([n, v]) => `${n}:${(v as unknown[]).map((x) => x ?? "-").join()}`).sort().join(" ");
/** action 의 첫 요청을 open() 까지 붙든다. 서버에는 바로 들어가고 답만 늦음 */
async function late(p: Page, action: string): Promise<{ open: () => void; got: Promise<void>; done: Promise<void> }> {
  let open = () => {}, in1 = () => {}, out = () => {}, n = 0;
  const gate = new Promise<void>((ok) => { open = ok; }), here = new Promise<void>((ok) => { in1 = ok; }), done = new Promise<void>((ok) => { out = ok; });
  await p.route((u) => u.href === API, async (r) => {
    if ((r.request().postDataJSON() as J | null)?.action !== action || n++) return r.fallback();
    const res = await r.fetch(); in1(); await gate;
    await r.fulfill({ response: res }); out();
  });
  return { open, got: here, done };
}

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
  S.e = await make(1, "가상 걷기 하나"); S.e2 = await make(2, "가상 걷기 둘");
  const t = await takers(rq); S.c1 = t.find((x) => x.name === "가상가")!.center; S.c2 = t.find((x) => x.name === "가상나")!.center;
});


const see = async (p: Page, tab: string, id = S.e): Promise<void> => { const u = `#/weiz/mock/${id}/${tab}`; if (p.url().includes("#/")) await p.evaluate((x) => { location.hash = x; }, u); else await openAs(p, ME, `/${u}`, 60_000); };
const pick = async (p: Page, id: number) => { const s = p.getByLabel("시험", { exact: true }); await s.selectOption(String(id)); await expect(s).toHaveValue(String(id)); await expect(p.getByRole("link", { name: "종합성적", exact: true })).toHaveAttribute("href", new RegExp(`/mock/${id}/`), LOAD); }; // 왼쪽 목록도 그 시험의 것이 된 뒤
const exam = (rq: APIRequestContext, id: number): Promise<J> => call(rq, "mockGet", { id });
const nos = async (rq: APIRequestContext, id: number) => (await exam(rq, id)).items.math.map((x: J) => x.no).join();
const cuts = async (rq: APIRequestContext, id: number) => (await exam(rq, id)).cutoffs.map((x: J) => x.name) as string[];
const others = (p: Page) => expect.soft(p.getByText(/다른 분/)).toHaveCount(0);
/** 둘째 시험의 설정이 보임(첫 시험의 늦은 답이 와도 그대로인지까지) */
async function second(p: Page, h: { open: () => void; done: Promise<void> }): Promise<void> {
  await expect(p.getByTestId("setup-exam")).toContainText("둘", LOAD); await expect(p.getByLabel("수학 2번 배점", { exact: true })).toBeVisible(LOAD); h.open(); await h.done; await p.waitForTimeout(1200);
  await expect(p.getByTestId("setup-exam")).toContainText("둘"); await expect(p.getByLabel("수학 2번 배점", { exact: true })).toBeVisible(); await others(p);
}

test("모의고사 설정 [+ 문항]: 답을 기다리는 사이 다른 시험으로 옮겨도 누른 시험에만 한 줄", async ({ page: p, request: rq }) => {
  await see(p, "settings"); const b = p.getByRole("button", { name: "+ 문항" }).first(); await expect(b).toBeVisible(LOAD); const h = await late(p, "mockItemAdd"); await b.click(); await h.got; await pick(p, S.e2);
  await second(p, h); await expect(p.getByLabel("수학 3번 배점", { exact: true })).toHaveCount(0); expect([await nos(rq, S.e), await nos(rq, S.e2)]).toEqual(["1,2,3", "1,2"]);
});

test("모의고사 설정 문항 [삭제]: 답을 기다리는 사이 다른 시험으로 옮겨도 누른 시험의 문항만 삭제", async ({ page: p, request: rq }) => {
  await see(p, "settings"); const b = p.locator("table.mk-items").first().getByRole("button", { name: "삭제" }).nth(1); await expect(b).toBeVisible(LOAD); const h = await late(p, "mockItemDelete"); await b.click(); await h.got; await pick(p, S.e2);
  await second(p, h); expect([await nos(rq, S.e), await nos(rq, S.e2)]).toEqual(["1", "1,2"]);
});

test("모의고사 설정 커트라인 새 줄: 이름의 답을 기다리는 사이 점수까지 치고 옮겨도 앞 시험에 모두 들어가고 새 시험에는 줄이 없음", async ({ page: p, request: rq }) => {
  const was = await cuts(rq, S.e2); await see(p, "settings"); await p.getByRole("button", { name: "+ 커트라인" }).click(LOAD); const h = await late(p, "mockCutoffAdd");
  await p.getByLabel("새 커트라인 줄 이름").fill("가상고"); await p.keyboard.press("Tab"); await h.got; await p.getByLabel("새 커트라인 줄 수학").fill("8"); await p.keyboard.press("Tab"); await pick(p, S.e2);
  await second(p, h); await expect(p.getByLabel("새 커트라인 줄 이름")).toHaveCount(0); expect(await cuts(rq, S.e2)).toEqual(was); expect(await cuts(rq, S.e)).toEqual([...was, "가상고"]); await expect.poll(async () => (await exam(rq, S.e)).cutoffs.at(-1).math, LOAD).toBe(8);
});

test("모의고사 설정 차례 바꾸기: 답을 기다리는 사이 그 줄의 배점을 고쳐도 그 문항에", async ({ page: p, request: rq }) => {
  await see(p, "settings"); const b = p.getByRole("button", { name: "수학 2번 위로" }); await expect(b).toBeVisible(LOAD); const h = await late(p, "mockItemMove"); await b.click(); await h.got; await p.getByLabel("수학 2번 배점", { exact: true }).fill("6"); await p.keyboard.press("Tab"); h.open(); await h.done;
  await expect.poll(async () => (await exam(rq, S.e)).items.math.map((x: J) => `${x.no}:${x.max}`).join(), LOAD).toBe("2:6,1:10"); await expect(p.getByLabel("수학 2번 배점", { exact: true })).toHaveValue("6"); await p.waitForTimeout(6000); await others(p);
});

test("새 시험 만들기: 답을 기다리는 사이 다른 화면으로 가도 끌려가지 않고, 연 시험이 그대로", async ({ page: p, request: rq }) => {
  await see(p, "manage"); await p.getByRole("button", { name: "+ 새 시험 만들기" }).click(LOAD); const d = p.locator("dialog[open]"); await d.getByLabel("학년도").fill("2046"); await d.getByLabel("시험 이름").fill("가상 걷기 셋"); const h = await late(p, "mockCreate"); await d.getByRole("button", { name: "만들기" }).click(); await h.got;
  await p.evaluate((x) => { location.hash = x; }, `#/weiz/mock/${S.e2}/total`); await p.waitForTimeout(800); const q = p.locator("dialog[open]"); console.log("[물음]", JSON.stringify(await q.allInnerTexts())); const leave = q.getByRole("button", { name: /옮기기/ }); if (await leave.count()) await leave.click();
  await expect(p).toHaveURL(new RegExp(`/mock/${S.e2}/total`)); h.open(); await h.done; await p.waitForTimeout(1500); await expect(p).toHaveURL(new RegExp(`/mock/${S.e2}/total`)); await expect(p.getByLabel("시험", { exact: true })).toHaveValue(String(S.e2));
  await expect(p.getByLabel("시험", { exact: true }).locator("option", { hasText: "가상 걷기 셋" })).toHaveCount(1, LOAD); expect(((await call(rq, "mockList")).rows as J[]).length).toBe(3);
});

test("학년도: 점수의 답을 기다리는 사이 다른 학년도로 바꿔 넣고, 시험이 없는 학년도를 거쳐 돌아와도 저마다 제 시험에", async ({ page: p, request: rq }) => {
  const y = (await call(rq, "mockCreate", { school_year: 2045, round: 1, title: "가상 지난해", copy_from: S.e })).id; await call(rq, "mockTakerAdd", { id: y, student_ids: NAMES.map((n) => S.ids[n]) });
  await see(p, "input", S.e2); await expect(cell(p, "가상가")).toBeVisible(LOAD); const yr = p.getByLabel("학년도", { exact: true }), h = await late(p, "mockCell"); await cell(p, "가상가").fill("7"); await p.keyboard.press("Tab"); await h.got;
  await yr.selectOption("2045"); await expect(p).toHaveURL(new RegExp(`/mock/${y}/input`)); await expect(cell(p, "가상가")).toHaveValue("", LOAD); await cell(p, "가상가").fill("4"); await p.keyboard.press("Tab"); h.open(); await h.done; await expect.poll(() => got(rq, y), LOAD).toBe("가상가:4,-,-"); expect(await got(rq, S.e2)).toBe("가상가:7,-,-"); await expect(cell(p, "가상가")).toHaveValue("4"); await others(p);
  const none = (await yr.locator("option").evaluateAll((l) => l.map((o) => [(o as HTMLOptionElement).value, o.textContent ?? ""]))).find(([, t]) => t.includes("시험 0개"))?.[0]; expect(none).toBeTruthy(); await yr.selectOption(none!);
  await expect(p.getByText(`${none}학년도 시험이 없습니다.`)).toBeVisible(LOAD); await yr.selectOption("2046"); await expect(p).toHaveURL(new RegExp(`/mock/${S.e2}/input`)); await expect(cell(p, "가상가")).toHaveValue("7", LOAD);
});

test("성적표 보기 창을 연 채 뒤로 가기로 다른 시험에 가면 창이 닫히고, 다시 열면 그 시험의 종이", async ({ page: p }) => {
  await see(p, "report", S.e); const view = () => p.getByRole("button", { name: "가상가 성적표 보기" }).click(LOAD), v = p.locator("dialog.pv"); await expect(p.getByRole("button", { name: "가상가 성적표 보기" })).toBeVisible(LOAD); await pick(p, S.e2); await view(); await expect(v.locator(".mrp").first()).toContainText("가상 걷기 둘", LOAD);
  await p.goBack(); await expect(v).toHaveCount(0); await p.goBack(); await expect(p.getByLabel("시험", { exact: true })).toHaveValue(String(S.e), LOAD); await view(); await expect(v.locator(".mrp").first()).toContainText("가상 걷기 하나", LOAD);
  await p.evaluate((x) => { location.hash = x; }, `#/weiz/mock/${S.e2}/report?s=${S.ids["가상가"]}&o=1`); await expect(v.locator(".mrp").first()).toContainText("가상 걷기 둘", LOAD); await expect(v).toHaveCount(1);
});

test("점수 한꺼번에 되돌리기: 과목 · 때를 잇달아 고르고 앞 답이 늦게 와도, 마지막에 고른 과목 · 때의 것이 보이고 그때로 되돌아감", async ({ page: p, request: rq }) => {
  const t = await takers(rq), g = (await call(rq, "mockGet", { id: S.e })).items, id = (n: string) => t.find((x) => x.name === n)!.id, me = await token(rq, ME, "가상선생");
  const put = async (n: string, item: number, value: string, from: number | null, tk: string) => { await apiCall(rq, "mockCell", { id: S.e, attempt_id: id(n), item_id: item, value, from }, tk, "weiz"); };
  await put("가상가", g.math[0].id, "3", null, S.owner); await put("가상가", g.math[0].id, "9", 3, me); await put("가상나", g.sci[0].id, "7", null, S.owner); // 수학은 두 때(사람이 달라 두 줄), 과학은 한 때
  /** 고른 mockLog 요청 하나의 답만 늦춤 */
  const hold = async (is: (b: J) => boolean): Promise<{ open: () => void; got: Promise<void>; done: Promise<void> }> => {
    let open = () => {}, in1 = () => {}, out = () => {}, n = 0; const gate = new Promise<void>((ok) => { open = ok; }), here = new Promise<void>((ok) => { in1 = ok; }), done = new Promise<void>((ok) => { out = ok; });
    await p.route((u) => u.href === API, async (r) => { const b = r.request().postDataJSON() as J | null; if (b?.action !== "mockLog" || !is(b) || n++) return r.fallback(); const x = await r.fetch(); in1(); await gate; await r.fulfill({ response: x }); out(); });
    return { open, got: here, done };
  };
  await see(p, "input"); await expect(cell(p, "가상가")).toHaveValue("9", LOAD); const d = p.getByRole("dialog", { name: "점수 한꺼번에 되돌리기" }), rows = d.getByRole("table", { name: "되돌아갈 때" }).locator("tbody tr"), back = (i: number) => rows.nth(i).getByRole("button", { name: "이때 점수로 되돌리기" });
  const a = await hold((b) => b.restore === "points" && b.subj === "math"); await p.getByRole("button", { name: "점수 한꺼번에 되돌리기", exact: true }).click(); await a.got;
  await d.getByRole("button", { name: "과학", exact: true }).click(); await expect(rows).toHaveCount(2, LOAD); a.open(); await a.done; await p.waitForTimeout(500);
  await expect(rows, "늦게 온 수학의 목록(세 줄)이 덮지 않음").toHaveCount(2); await back(1).click(); await expect(d).toContainText("과학 점수 1칸이 바뀝니다", LOAD); await expect(d.getByRole("table", { name: "바뀌는 칸" })).toContainText("가상나");
  await d.getByRole("button", { name: "다른 때 고르기" }).click(); await d.getByRole("button", { name: "수학", exact: true }).click(); await expect(rows).toHaveCount(3, LOAD);
  const c = await hold((b) => b.restore === "preview" && b.subj === "math"); await back(2).click(); await c.got; await d.getByRole("button", { name: "다른 때 고르기" }).click(); await expect(rows).toHaveCount(3, LOAD); await back(1).click();
  const plan = d.getByRole("table", { name: "바뀌는 칸" }); await expect(plan).toContainText("9 → 3", LOAD); c.open(); await c.done; await p.waitForTimeout(500); await expect(plan, "늦게 온 '맨 처음'의 것이 덮지 않음").toContainText("9 → 3");
  await d.getByRole("button", { name: "되돌리기", exact: true }).click(); await expect(d).toHaveCount(0, LOAD); await expect(cell(p, "가상가")).toHaveValue("3", LOAD); expect(await got(rq)).toBe("가상가:3,-,- 가상나:-,-,7");
});
