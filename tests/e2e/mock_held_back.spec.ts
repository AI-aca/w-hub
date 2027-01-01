// 모의고사 › 커트라인 · [바뀐 내역]의 되돌리기 · 엑셀 가져오기 실행: 답을 늦춰 놓고 다음 일을 하는 걸음. 누른 시험에만 들어가고, 내가 한 일을 다른 분 것으로 알리지 않는지 본다.
//   배점 · 문항 · 새 시험은 mock_held_set, 성적 입력 쪽은 mock_held_walk. 자료는 모두 가상.
import { execFileSync } from "node:child_process";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { toolSheets } from "../../web/src/areas/scores/tool";
import { xlsxBytes } from "../../web/src/shared/core/xlsx";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API } from "./urls";

const LOAD = { timeout: 30_000 }, S: J = {}, ME = "hb-me@test.kr", NAMES = ["가상가", "가상나", "가상다", "가상라"];
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 30_000 });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const cell = (p: Page, n: string, no = 1, sb = "수학") => p.getByLabel(`${n} ${sb} ${no}번`, { exact: true });
const takers = async (rq: APIRequestContext, id = S.e) => (await call(rq, "mockGet", { id })).takers as J[];
/** 들어간 점수만 "이름:값들" */
const got = async (rq: APIRequestContext, id = S.e) => (await takers(rq, id)).map((t) => [t.name, [...t.m, ...t.s]]).filter(([, v]) => (v as unknown[]).some((x) => x != null)).map(([n, v]) => `${n}:${(v as unknown[]).map((x) => x ?? "-").join()}`).sort().join(" ");
/** action 의 첫 요청을 open() 까지 붙든다. 서버에는 바로 들어가고 답만 늦음(wait = 서버에도 go() 뒤에 들어감) */
async function late(p: Page, action: string, wait = false): Promise<{ go: () => void; open: () => void; got: Promise<void>; done: Promise<void> }> {
  let go = () => {}; const sent = new Promise<void>((ok) => { go = ok; }); if (!wait) go();
  let open = () => {}, in1 = () => {}, out = () => {}, n = 0;
  const gate = new Promise<void>((ok) => { open = ok; }), here = new Promise<void>((ok) => { in1 = ok; }), done = new Promise<void>((ok) => { out = ok; });
  await p.route((u) => u.href === API, async (r) => {
    if ((r.request().postDataJSON() as J | null)?.action !== action || n++) return r.fallback();
    await sent; const res = await r.fetch(); in1(); await gate;
    await r.fulfill({ response: res }); out();
  });
  return { go, open, got: here, done };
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
const cuts = async (rq: APIRequestContext, id: number) => (await exam(rq, id)).cutoffs.map((x: J) => `${x.name}:${x.math ?? "-"}`) as string[];
const others = (p: Page) => expect.soft(p.getByText(/다른 분/)).toHaveCount(0);
/** 둘째 시험의 설정이 보임(첫 시험의 늦은 답이 와도 그대로인지까지) */
async function second(p: Page, h: { open: () => void; done: Promise<void> }): Promise<void> {
  await expect(p.getByTestId("setup-exam")).toContainText("둘", LOAD); await expect(p.getByLabel("수학 2번 배점", { exact: true })).toBeVisible(LOAD); h.open(); await h.done; await p.waitForTimeout(1200);
  await expect(p.getByTestId("setup-exam")).toContainText("둘"); await expect(p.getByLabel("수학 2번 배점", { exact: true })).toBeVisible(); await others(p);
}

/** 내가 한 일이 5초 확인에 먼저 실려 와도 '다른 분'이라 하지 않음 */
const mine = async (p: Page) => { await p.waitForTimeout(7000); await expect.soft(p.getByText("다른 분이 입력한 내용을 반영했습니다")).toHaveCount(0); };

test("모의고사 설정 커트라인 [삭제]: 답을 기다리는 사이 다른 시험으로 옮겨도 누른 시험의 줄만 삭제", async ({ page: p, request: rq }) => {
  const was = await cuts(rq, S.e2), [one, two, three] = was; // 새 시험에는 커트라인 줄이 셋
  await see(p, "settings"); const b = p.locator("table.mk-cut").getByRole("button", { name: "삭제" }).first(); await expect(b).toBeVisible(LOAD); const h = await late(p, "mockCutoffDelete"); await b.click();
  await p.getByRole("dialog", { name: "커트라인 삭제" }).getByRole("button", { name: "삭제", exact: true }).click(LOAD); await h.got; await pick(p, S.e2);
  await second(p, h); await expect(p.locator("table.mk-cut").getByRole("button", { name: "삭제" })).toHaveCount(3); expect([await cuts(rq, S.e), await cuts(rq, S.e2)]).toEqual([[two, three], [one, two, three]]);
});

test("모의고사 설정 커트라인 점수: 답을 기다리는 사이 다른 시험의 같은 줄을 고쳐도 저마다 제 시험에", async ({ page: p, request: rq }) => {
  const was = await cuts(rq, S.e), now = (v: number) => [was[0].replace(/-$/, String(v)), ...was.slice(1)];
  await see(p, "settings"); const c = p.locator("table.mk-cut input[data-f=math]").first(); await expect(c).toBeVisible(LOAD); const h = await late(p, "mockCutoffCell"); await c.fill("7"); await p.keyboard.press("Tab"); await h.got; await pick(p, S.e2);
  await expect(p.getByTestId("setup-exam")).toContainText("둘", LOAD); await expect(c).toHaveValue("", LOAD); await c.fill("9"); await p.keyboard.press("Tab"); await second(p, h);
  await expect(c).toHaveValue("9"); await expect.poll(async () => [await cuts(rq, S.e), await cuts(rq, S.e2)], LOAD).toEqual([now(7), now(9)]);
});

test("[바뀐 내역]의 되돌리기: 답이 늦어도 내가 되돌린 것을 다른 분 것으로 알리지 않고, 화면의 점수도 되돌아감", async ({ page: p, request: rq }) => {
  const a = (await takers(rq)).find((x) => x.name === "가상가")!.id, it = (await exam(rq, S.e)).items.math[0].id; await call(rq, "mockCell", { id: S.e, attempt_id: a, item_id: it, value: 4 });
  await see(p, "input"); await expect(cell(p, "가상가")).toHaveValue("4", LOAD); await p.getByRole("button", { name: "바뀐 내역", exact: true }).click(); const dr = p.locator("dialog.drawer[open]"), h = await late(p, "mockRevert");
  await dr.locator("tbody tr", { hasText: "→ 4" }).getByRole("button", { name: "되돌리기" }).click(LOAD); await p.getByRole("dialog", { name: "칸 되돌리기" }).getByRole("button", { name: "되돌리기", exact: true }).click(); await h.got;
  await mine(p); h.open(); await h.done; await expect(p.locator("#toasts")).toContainText("되돌렸습니다", LOAD); await expect(cell(p, "가상가")).toHaveValue(""); expect(await got(rq)).toBe(""); await expect(p.getByText("다른 분이 입력한 내용을 반영했습니다")).toHaveCount(0);
  // 정말 다른 분이 바꾼 것은 전처럼 알린다
  await p.waitForTimeout(6000); const b = (await takers(rq)).find((x) => x.name === "가상나")!.id; await call(rq, "mockCell", { id: S.e, attempt_id: b, item_id: it, value: 9 }); await expect(p.getByText("다른 분이 입력한 내용을 반영했습니다")).toHaveCount(1, LOAD); await expect(cell(p, "가상나")).toHaveValue("9");
});

test("[바뀐 내역]의 되돌리기: 답을 기다리는 사이 다른 시험을 열어도 그 시험의 점수는 그대로", async ({ page: p, request: rq }) => {
  for (const id of [S.e, S.e2]) { const a = (await takers(rq, id)).find((x) => x.name === "가상가")!.id, it = (await exam(rq, id)).items.math[0].id; await call(rq, "mockCell", { id, attempt_id: a, item_id: it, value: 4 }); }
  await see(p, "input"); await expect(cell(p, "가상가")).toHaveValue("4", LOAD); await p.getByRole("button", { name: "바뀐 내역", exact: true }).click(); const dr = p.locator("dialog.drawer[open]"), h = await late(p, "mockRevert");
  await dr.locator("tbody tr", { hasText: "→ 4" }).getByRole("button", { name: "되돌리기" }).click(LOAD); await p.getByRole("dialog", { name: "칸 되돌리기" }).getByRole("button", { name: "되돌리기", exact: true }).click(); await h.got;
  await see(p, "input", S.e2); await p.locator("dialog[open]").last().getByRole("button", { name: "옮기기", exact: true }).click(LOAD); // 저장하는 중이라 묻는다
  await expect(p.getByLabel("시험", { exact: true })).toHaveValue(String(S.e2), LOAD); await expect(cell(p, "가상가")).toHaveValue("4", LOAD); h.open(); await h.done; await p.waitForTimeout(1200);
  await expect(cell(p, "가상가")).toHaveValue("4"); expect([await got(rq), await got(rq, S.e2)]).toEqual(["", "가상가:4,-,-"]); await expect(p.getByText("다른 분이 입력한 내용을 반영했습니다")).toHaveCount(0);
});

test("엑셀 가져오기 실행: 답을 기다리는 사이 그 시험의 성적 입력으로 가도, 내가 넣은 것을 다른 분 것으로 알리지 않고 모두 보임", async ({ page: p, request: rq }) => {
  await see(p, "manage"); const title = "가상 걷기 하나", items = { math: [{ no: "1", area: "대수", max: 10 }, { no: "2", area: "대수", max: 10 }], sci: [{ no: "1", area: "물리", max: 10 }] };
  const buffer = Buffer.from(xlsxBytes(toolSheets({ year: 2046, round: 1, title, items, cutoffs: [], rows: NAMES.map((name, i) => ({ name, center: i % 2 ? S.c2 : S.c1, sid: S.ids[name], m: [1, 2], s: [3] })), avg: { m: [1, 2], s: [3] } })));
  await p.locator("input[type=file]").setInputFiles({ name: "가상 걷기.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer }, LOAD); await expect(p.locator("tr", { hasText: "가상 걷기.xlsx" })).toContainText("넣을 점수 12개", LOAD);
  const h = await late(p, "mockImport", true); await p.getByRole("button", { name: "가져오기 실행" }).click(); await p.getByRole("dialog", { name: "가져오기 실행" }).getByRole("button", { name: "가져오기", exact: true }).click();
  await p.evaluate((x) => { location.hash = x; }, `#/weiz/mock/${S.e}/input`); await expect(cell(p, "가상라")).toHaveValue("", LOAD); h.go(); await h.got; await mine(p); h.open(); await h.done; await expect(p.locator("#toasts")).toContainText("가져왔습니다", LOAD); await p.waitForTimeout(6000);
  await expect(cell(p, "가상라", 2)).toHaveValue("2"); await expect(p.getByText("다른 분이 입력한 내용을 반영했습니다")).toHaveCount(0); expect((await got(rq)).split(" ").length).toBe(4);
});

test("학생 넣기: 답이 늦어도 내가 넣은 학생을 다른 분이 넣은 것으로 알리지 않음", async ({ page: p, request: rq }) => {
  const a = (await takers(rq)).find((x) => x.name === "가상라")!; await call(rq, "mockTakerDelete", { id: S.e, attempt_id: a.id, seen: [] });
  await see(p, "input"); await expect(cell(p, "가상가")).toBeVisible(LOAD); await expect(cell(p, "가상라")).toHaveCount(0); await p.getByRole("button", { name: "+ 학생 넣기" }).first().click(); const d = p.locator("dialog[open]");
  await d.getByLabel("이름 검색").fill("가상라"); await p.keyboard.press("Enter"); await d.locator("label.item", { hasText: "가상라" }).click(LOAD); const h = await late(p, "mockTakerAdd"); await d.getByRole("button", { name: "1명 넣기" }).click(); await h.got; await mine(p); h.open(); await h.done;
  await expect(cell(p, "가상라")).toBeVisible(LOAD); await p.waitForTimeout(6000); await expect(p.getByText("다른 분이 입력한 내용을 반영했습니다")).toHaveCount(0); expect((await takers(rq)).length).toBe(4);
});
