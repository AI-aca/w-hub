// 모의고사 › 성적 입력: 붙여넣기는 늘 '지금 보이는 줄'에 들어간다. 값이 그대로인 줄은 다시 그리지 않으므로(큰 표), 그 줄이 앞서 그릴 때의 학생 줄을 쥐고 있으면
//   ① 센터를 고른 뒤 첫 줄에 붙이면 안 보이는 학생에게 들어가고 ② 다른 분이 학생을 넣은 뒤 붙이면 한 줄씩 밀리고 ③ 다른 분이 고친 값이 화면에 온 뒤 붙여도 '다른 분이 바꿈'으로 막혔다. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";

const LOAD = { timeout: 30_000 }, S: J = {}, ME = "pr-me@test.kr";
test.use({ viewport: { width: 1707, height: 897 } });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const cell = (p: Page, n: string, no = 1) => p.getByLabel(`${n} 수학 ${no}번`, { exact: true });
const scores = async (rq: APIRequestContext) => Object.fromEntries(((await call(rq, "mockGet", { id: S.e })).takers as J[]).map((t) => [t.name, t.m]).sort());
async function pasteAt(p: Page, n: string, text: string): Promise<void> {
  await cell(p, n).focus();
  await p.evaluate((t) => { const d = new DataTransfer(); d.setData("text/plain", t); document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); }, text);
}

test.beforeEach(async ({ request: rq }) => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where area = 'scores_mock';
    insert into people.students (workspace_id, name, center_id) select 'weiz', v.n, (select id from org.centers where workspace_id = 'weiz' order by sort offset v.c limit 1) from (values ('가상가', 0), ('가상나', 1), ('가상다', 0), ('가상라', 1)) v(n, c);`);
  S.owner = await token(rq, "owner@test.kr", "가상원장");
  await token(rq, ME, "가상선생");
  await call(rq, "userSave", { email: ME, name: "가상선생", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_mock", role: "admin", center_ids: null }] });
  S.ids = Object.fromEntries(((await call(rq, "studentList", { limit: 500 })).rows as J[]).filter((s) => /^가상[가-라]$/.test(s.name)).map((s) => [s.name, s.id]));
  S.e = (await call(rq, "mockCreate", { school_year: 2046, round: 1, title: "가상 붙여넣는 줄" })).id;
  await call(rq, "mockItemAdd", { id: S.e, subject: "math", items: [{ no: "1", area: "대수", max: 10 }, { no: "2", area: "대수", max: 10 }] });
});
const add = (rq: APIRequestContext, ...names: string[]) => call(rq, "mockTakerAdd", { id: S.e, student_ids: names.map((n) => S.ids[n]) });

test("센터를 고른 뒤 첫 줄에 붙이면 보이는 학생에게만 들어감", async ({ page: p, request: rq }) => {
  await add(rq, "가상가", "가상나", "가상다", "가상라");
  await openAs(p, ME, `/#/weiz/mock/${S.e}/input`, 60_000);
  await expect(cell(p, "가상라")).toBeVisible(LOAD);
  await p.evaluate((c) => { location.hash += (location.hash.includes("?") ? "&" : "?") + `c=${encodeURIComponent(c)}`; }, ((await call(rq, "mockGet", { id: S.e })).takers as J[]).find((t) => t.name === "가상가")!.center);
  await expect(cell(p, "가상나")).toHaveCount(0, LOAD); await expect(cell(p, "가상다")).toBeVisible();
  await pasteAt(p, "가상가", "1\t2\n3\t4");
  await expect(p.locator("#toasts")).toContainText("4칸을 붙여넣어 저장했습니다", LOAD);
  expect(await scores(rq)).toEqual({ 가상가: [1, 2], 가상나: [null, null], 가상다: [3, 4], 가상라: [null, null] });
});

test("다른 분이 학생을 넣어 줄이 밀린 뒤 붙여도 보이는 줄 차례대로", async ({ page: p, request: rq }) => {
  await add(rq, "가상가", "가상다");
  await openAs(p, ME, `/#/weiz/mock/${S.e}/input`, 60_000);
  await expect(cell(p, "가상다")).toBeVisible(LOAD);
  await add(rq, "가상나"); await expect(cell(p, "가상나")).toBeVisible(LOAD);
  const shown = await p.locator("input[aria-label$=' 수학 1번']").evaluateAll((a) => a.map((x) => x.getAttribute("aria-label")!.split(" ")[0]));
  await pasteAt(p, "가상가", "1\t1\n2\t2\n3\t3");
  await expect(p.locator("#toasts")).toContainText("6칸을 붙여넣어 저장했습니다", LOAD);
  expect(await scores(rq)).toEqual(Object.fromEntries(shown.map((n, i) => [n, [i + 1, i + 1]]).sort()));
});

test("다른 분이 고친 값이 화면에 온 뒤 첫 줄에 붙이면 막히지 않음", async ({ page: p, request: rq }) => {
  await add(rq, "가상가", "가상나");
  const g = await call(rq, "mockGet", { id: S.e }), other = (g.takers as J[]).find((t) => t.name === "가상나")!;
  await openAs(p, ME, `/#/weiz/mock/${S.e}/input`, 60_000);
  await expect(cell(p, "가상나")).toBeVisible(LOAD);
  await call(rq, "mockCell", { id: S.e, attempt_id: other.id, item_id: g.items.math[0].id, value: "5", from: null });
  await expect(cell(p, "가상나")).toHaveValue("5", LOAD);
  await pasteAt(p, "가상가", "1\t2\n3\t4");
  const ask = p.getByRole("dialog", { name: "이미 값이 있는 칸을 바꿉니다" });
  await expect(ask).toContainText("이미 값이 있는 1칸이 바뀝니다", LOAD); await ask.getByRole("button", { name: "계속" }).click();
  await expect(p.locator("#toasts")).toContainText("4칸을 붙여넣어 저장했습니다", LOAD);
  await expect(p.locator("#toasts")).not.toContainText("다른 분");
  expect(await scores(rq)).toEqual({ 가상가: [1, 2], 가상나: [3, 4] });
});
