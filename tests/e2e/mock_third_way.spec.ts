// 모의고사 › 시험 목록 · 엑셀 가져오기 · [바뀐 내역]의 되돌리기: 열어 둔 사이 다른 분이 고친 걸음. 다른 시험이 열리거나, 다른 분이 넣은 것을 말없이 지우거나 덮지 않는지 본다.
//   응시자 · 시험 [삭제]의 두 창은 save_walk_mock_del, 학년은 mock_grade_keep. 자료는 모두 가상.
import { execFileSync } from "node:child_process";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { toolSheets } from "../../web/src/areas/scores/tool";
import { xlsxBytes } from "../../web/src/shared/core/xlsx";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";

const LOAD = { timeout: 30_000 }, S: J = {}, ME = "tw-me@test.kr", NAMES = ["가상가", "가상나", "가상다", "가상라"];
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 30_000 });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const cell = (p: Page, n: string, no = 1, sb = "수학") => p.getByLabel(`${n} ${sb} ${no}번`, { exact: true });
const takers = async (rq: APIRequestContext, id = S.e) => (await call(rq, "mockGet", { id })).takers as J[];
/** 들어간 점수만 "이름:값들" */
const got = async (rq: APIRequestContext, id = S.e) => (await takers(rq, id)).map((t) => [t.name, [...t.m, ...t.s]]).filter(([, v]) => (v as unknown[]).some((x) => x != null)).map(([n, v]) => `${n}:${(v as unknown[]).map((x) => x ?? "-").join()}`).sort().join(" ");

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
const exam = (rq: APIRequestContext, id = S.e): Promise<J> => call(rq, "mockGet", { id });
/** 다른 분(원장)이 넣는 점수 */
const other = async (rq: APIRequestContext, n: string, value: number | null, before: number | null = null, id = S.e) => { const s = await exam(rq, id); await call(rq, "mockCell", { id, attempt_id: s.takers.find((x: J) => x.name === n).id, item_id: s.items.math[0].id, value, ...(before == null ? {} : { from: before }) }); };
const list = async (rq: APIRequestContext) => ((await call(rq, "mockList")).rows as J[]).map((x) => `${x.round}:${x.title}`).sort();
const line = (p: Page, title: string) => p.locator("table.t tbody tr", { hasText: title });
const said = (p: Page) => p.locator("#toasts");

test("시험 목록: 목록을 연 뒤 다른 분이 점수를 넣은 시험은 말없이 지우지 않음", async ({ page: p, request: rq }) => {
  await see(p, "manage"); await expect(line(p, "가상 걷기 둘")).toContainText("4명", LOAD); await other(rq, "가상나", 7, null, S.e2);
  await line(p, "가상 걷기 둘").getByRole("button", { name: "삭제", exact: true }).click(); const d = p.getByRole("dialog", { name: "시험 삭제" }); await expect(d).toBeVisible(LOAD);
  const told = /점수 1칸/.test(await d.innerText()); // 묻는 글이 그 점수를 말했으면 알고 지우는 것
  await d.getByRole("button", { name: "삭제", exact: true }).click(); await p.waitForTimeout(3000); if (!told) expect(await list(rq)).toEqual(["1:가상 걷기 하나", "2:가상 걷기 둘"]);
});

for (const at of ["시험 목록", "모의고사 설정"] as const) {
  test(`${at} [삭제]: 확인 창에 넣은 점수 칸 수를 적고, 창을 띄운 사이 다른 분이 점수를 넣으면 지우지 않고 알림. 다시 누르면 지금 수로 묻고 삭제됨`, async ({ page: p, request: rq }) => {
    await other(rq, "가상가", 4, null, S.e2); await see(p, at === "시험 목록" ? "manage" : "settings", S.e2);
    const del = at === "시험 목록" ? line(p, "가상 걷기 둘").getByRole("button", { name: "삭제", exact: true }) : p.getByRole("button", { name: "시험 삭제" }), d = p.getByRole("dialog", { name: "시험 삭제" }), yes = d.getByRole("button", { name: "삭제", exact: true });
    await del.click(LOAD); await expect(d).toBeVisible(LOAD); await expect.soft(d).toContainText("점수 1칸"); await other(rq, "가상나", 7, null, S.e2); await yes.click(); await p.waitForTimeout(3000);
    expect(await list(rq)).toEqual(["1:가상 걷기 하나", "2:가상 걷기 둘"]); expect(await got(rq, S.e2)).toBe("가상가:4,-,- 가상나:7,-,-"); await expect(said(p)).toContainText("다른 분이 이 시험을 고쳐 삭제하지 않았습니다");
    await del.click(); await expect(d).toContainText("점수 2칸", LOAD); await yes.click(); await expect.poll(() => list(rq), LOAD).toEqual(["1:가상 걷기 하나"]);
  });
}

test("시험 목록: 그사이 다른 분이 삭제한 시험을 열거나 엑셀로 받으면, 다른 시험이 아니라 없다고 알림", async ({ page: p, request: rq }) => {
  await other(rq, "가상가", 4); await see(p, "manage"); await expect(line(p, "가상 걷기 둘")).toBeVisible(LOAD); await call(rq, "mockDelete", { id: S.e2, ver: (await exam(rq, S.e2)).exam.ver });
  let down = 0; p.on("download", () => { down++; }); await line(p, "가상 걷기 둘").getByRole("button", { name: "점수 엑셀 받기" }).click(); await expect(said(p)).toContainText("없는 시험입니다", LOAD); expect(down).toBe(0);
  await line(p, "가상 걷기 둘").getByRole("link", { name: "열기" }).click(); await expect(p.locator(".content")).toContainText("없는 시험입니다", LOAD); await expect(p.getByLabel(/수학 1번$/)).toHaveCount(0);
  await see(p, "input", S.e); await expect(cell(p, "가상가")).toHaveValue("4", LOAD);
});

test("시험 목록: 그사이 다른 분이 두 시험의 차수를 맞바꿔도, 누른 줄의 시험이 열리고 새 차수 · 이름으로 보임", async ({ page: p, request: rq }) => {
  await other(rq, "가상가", 4); await other(rq, "가상가", 8, null, S.e2); await see(p, "manage"); await expect(line(p, "가상 걷기 둘")).toBeVisible(LOAD);
  const set = async (id: number, field: string, from: unknown, value: unknown) => { const r = await call(rq, "mockExamCell", { id, field, from, value }); expect(r.conflict).toBeFalsy(); };
  await set(S.e, "round", 1, 9); await set(S.e2, "round", 2, 1); await set(S.e, "round", 9, 2); await set(S.e2, "title", "가상 걷기 둘", "가상 새 이름");
  await line(p, "가상 걷기 둘").getByRole("link", { name: "열기" }).click(); await expect(cell(p, "가상가")).toHaveValue("8", LOAD); await expect(p.getByLabel("시험", { exact: true })).toHaveValue(String(S.e2)); await expect(p.getByLabel("시험", { exact: true }).locator("option:checked")).toContainText("1차 · 가상 새 이름");
  await cell(p, "가상나").fill("3"); await p.keyboard.press("Tab"); await expect(p.locator(".savest")).toHaveText("저장됨", LOAD); expect([await got(rq), await got(rq, S.e2)]).toEqual(["가상가:4,-,-", "가상가:8,-,- 가상나:3,-,-"]);
});

test("새 시험 만들기: 창을 띄운 사이 다른 분이 같은 차수를 만들면 덮거나 둘로 만들지 않고 알림", async ({ page: p, request: rq }) => {
  await see(p, "manage"); await p.getByRole("button", { name: "+ 새 시험 만들기" }).click(LOAD); const d = p.locator("dialog[open]"); await d.getByLabel("학년도").fill("2046"); await expect(d.getByLabel("차수")).toHaveValue("3", LOAD); await d.getByLabel("시험 이름").fill("가상 내가 만든 것");
  await call(rq, "mockCreate", { school_year: 2046, round: 3, title: "가상 다른 분 것" }); await d.getByRole("button", { name: "만들기", exact: true }).click(); await expect(d).toContainText("이미 있습니다", LOAD); await expect(d.getByLabel("시험 이름")).toHaveValue("가상 내가 만든 것");
  expect(await list(rq)).toEqual(["1:가상 걷기 하나", "2:가상 걷기 둘", "3:가상 다른 분 것"]); await expect(line(p, "가상 다른 분 것")).toHaveCount(1, LOAD);
});

test("엑셀 가져오기: 미리 보기를 띄운 사이 다른 분이 그 시험의 점수를 고치면 넣지 않고 알리고, 새 미리 보기로 다시 하면 들어감", async ({ page: p, request: rq }) => {
  await see(p, "manage"); const title = "가상 걷기 하나", items = { math: [{ no: "1", area: "대수", max: 10 }, { no: "2", area: "대수", max: 10 }], sci: [{ no: "1", area: "물리", max: 10 }] };
  const buffer = Buffer.from(xlsxBytes(toolSheets({ year: 2046, round: 1, title, items, cutoffs: [], rows: NAMES.map((name, i) => ({ name, center: i % 2 ? S.c2 : S.c1, sid: S.ids[name], m: [1, 2], s: [3] })), avg: { m: [1, 2], s: [3] } })));
  await p.locator("input[type=file]").setInputFiles({ name: "가상 셋째.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer }, LOAD); const tr = p.locator("tr", { hasText: "가상 셋째.xlsx" }); await expect(tr).toContainText("바뀌는 점수 12개", LOAD);
  await other(rq, "가상나", 1); const go = async () => { await p.getByRole("button", { name: "가져오기 실행" }).click(); await p.getByRole("dialog", { name: "가져오기 실행" }).getByRole("button", { name: "가져오기", exact: true }).click(); };
  await go(); await expect(said(p)).toContainText("다른 분이 이 시험을", LOAD); expect(await got(rq)).toBe("가상나:1,-,-"); await expect(tr).toContainText("바뀌는 점수 11개", LOAD);
  await go(); await expect(tr).toContainText("넣음", LOAD); expect(await got(rq)).toBe(NAMES.map((n) => `${n}:1,2,3`).join(" "));
});

/** [바뀐 내역]을 열고 "→ 글" 줄의 [되돌리기] */
async function undo(p: Page, text: string): Promise<void> {
  await p.locator("dialog.drawer[open] tbody tr", { hasText: text }).getByRole("button", { name: "되돌리기" }).click(LOAD); await p.getByRole("dialog", { name: "칸 되돌리기" }).getByRole("button", { name: "되돌리기", exact: true }).click();
}

test("[바뀐 내역]: 연 사이 다른 분이 그 칸을 또 고치면 되돌리지 않고 알리고, 새 내역을 다시 받아 옛 줄의 [되돌리기]가 사라짐", async ({ page: p, request: rq }) => {
  await other(rq, "가상가", 4); await see(p, "input"); await expect(cell(p, "가상가")).toHaveValue("4", LOAD); await p.getByRole("button", { name: "바뀐 내역", exact: true }).click(); const dr = p.locator("dialog.drawer[open]"); await expect(dr.locator("tbody tr", { hasText: "빈칸 → 4" })).toBeVisible(LOAD);
  await other(rq, "가상가", 9, 4); await undo(p, "빈칸 → 4"); await expect(p.getByText(/또 바뀌(었습니다|어 되돌리지)/).first()).toBeVisible(LOAD); expect(await got(rq)).toBe("가상가:9,-,-");
  await expect(dr.locator("tbody tr", { hasText: "4 → 9" })).toBeVisible(LOAD); await expect(dr.locator("tbody tr", { hasText: "빈칸 → 4" }).getByRole("button", { name: "되돌리기" })).toHaveCount(0);
  await undo(p, "4 → 9"); await expect(p.getByText("되돌렸습니다.").first()).toBeVisible(LOAD); expect(await got(rq)).toBe("가상가:4,-,-"); // 새 줄로는 됨
});

test("[바뀐 내역]: 연 사이 다른 분이 그 학생을 응시자에서 삭제하면 되돌리지 않고 알리고, 다른 학생 점수는 그대로", async ({ page: p, request: rq }) => {
  await other(rq, "가상가", 4); await other(rq, "가상나", 6); await see(p, "input"); await expect(cell(p, "가상가")).toHaveValue("4", LOAD); await p.getByRole("button", { name: "바뀐 내역", exact: true }).click(); await expect(p.locator("dialog.drawer[open] tbody tr", { hasText: "빈칸 → 4" })).toBeVisible(LOAD);
  await call(rq, "mockTakerDelete", { id: S.e, attempt_id: (await takers(rq)).find((x) => x.name === "가상가")!.id }); await undo(p, "빈칸 → 4"); await expect(p.getByText(/되돌릴 수 있는 기록이 아닙니다|응시 줄이 아닙니다/).first()).toBeVisible(LOAD);
  expect(await got(rq)).toBe("가상나:6,-,-"); expect((await takers(rq)).length).toBe(3); await expect(p.locator("dialog.drawer[open] tbody tr", { hasText: "빈칸 → 4" }).getByRole("button", { name: "되돌리기" })).toHaveCount(0);
});
