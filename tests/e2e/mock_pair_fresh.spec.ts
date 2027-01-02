// 모의고사 › 종합성적 › 두 시험 합산 · 비교: 이 보기를 연 채 다른 분이 '함께 볼 시험'(견줄 시험)을 고치거나 지우면, 나갔다 오지 않아도 새 합계가 보인다.
//   (고른 시험만 5초마다 확인해서, 견줄 시험의 점수가 바뀌면 나갔다 올 때까지 앞 점수로 더한 합계가 화면과 엑셀에 남았다.) 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { type APIRequestContext, expect, type Locator, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API } from "./urls";

const LOAD = { timeout: 30_000 }, S: J = {}, ME = "pf-me@test.kr", NAMES = ["가상가", "가상나"];
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 30_000 });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
/** 그 시험에서 그 학생의 수학 1번을 from → value 로(다른 분이 고침) */
async function put(rq: APIRequestContext, id: number, name: string, value: string, from: number | null = null): Promise<void> {
  const g = await call(rq, "mockGet", { id }), r = await call(rq, "mockCell", { id, attempt_id: (g.takers as J[]).find((x) => x.name === name)!.id, item_id: g.items.math[0].id, value, from });
  expect(r.conflict ?? false).toBe(false);
}
const line = (p: Page, n = "가상가"): Locator => p.locator('table[aria-label="두 시험 합산 · 비교"] tbody tr', { hasText: n }), cond = (p: Page) => p.getByLabel("함께 볼 시험", { exact: true });
/** 합계 칸(굵은 글) */
const sum = (p: Page, n = "가상가"): Locator => line(p, n).locator("td.sum");
/** 원점수의 합 → 환산 합계(환산 비율 1.2) */
const want = (raw: number) => (raw * 1.2).toFixed(1);
/** 보낸 요청 가운데 그 동작의 수 */
const count = (p: Page, action: string): { n: number } => { const c = { n: 0 }; p.on("request", (r) => { if (r.url() === API && (r.postDataJSON() as J | null)?.action === action) c.n++; }); return c; };

test.beforeEach(async ({ request: rq }) => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where area = 'scores_mock';
    insert into people.students (workspace_id, name, center_id) select 'weiz', n, (select id from org.centers where workspace_id = 'weiz' order by sort limit 1) from unnest(array[${NAMES.map((n) => `'${n}'`).join()}]) n;`);
  S.owner = await token(rq, "owner@test.kr", "가상원장"); await token(rq, ME, "가상선생");
  await call(rq, "userSave", { email: ME, name: "가상선생", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_mock", role: "admin", center_ids: null }] });
  const ids = ((await call(rq, "studentList", { limit: 500 })).rows as J[]).filter((s) => NAMES.includes(s.name)).map((s) => s.id);
  const make = async (round: number, title: string, v: [string, string]) => {
    const id = (await call(rq, "mockCreate", { school_year: 2046, round, title })).id;
    await call(rq, "mockItemAdd", { id, subject: "math", items: [{ no: "1", area: "대수", max: 10 }] }); await call(rq, "mockTakerAdd", { id, student_ids: ids });
    for (const [i, n] of NAMES.entries()) await put(rq, id, n, v[i]);
    return id;
  };
  S.a = await make(1, "가상 합산 하나", ["3", "4"]); S.b = await make(2, "가상 합산 둘", ["5", "6"]); S.c = await make(3, "가상 합산 셋", ["1", "2"]);
});
const snap = shooter("mock_pair_fresh"), shot = async (p: Page, n: string): Promise<void> => { await snap(p, `${n}_1707`); await p.setViewportSize({ width: 1280, height: 720 }); await snap(p, `${n}_1280`); await p.setViewportSize({ width: 1707, height: 897 }); };
/** 둘째 시험에서 첫째를 견주는 합산 보기 */
const open = async (p: Page): Promise<void> => { await openAs(p, ME, `/#/weiz/mock/${S.b}/total?w=sum`, 60_000); await expect(sum(p)).toHaveText(want(8), LOAD); await expect(cond(p)).toHaveValue(String(S.a)); };

test("합산을 연 채 다른 분이 견줄 시험의 점수를 고치면, 나갔다 오지 않아도 새 합계 · 새 석차. 안 바뀌는 동안에는 시험 전체를 다시 받지 않음", async ({ page: p, request: rq }) => {
  const all = count(p, "mockTrend"); await open(p); await expect(line(p).locator("td").first()).toHaveText("2"); const n = all.n;
  await p.waitForTimeout(11_000); expect(all.n, "그대로인 두 번의 확인").toBe(n);
  await put(rq, S.a, "가상가", "9", 3); await expect(sum(p)).toHaveText(want(14), LOAD); await expect(line(p).locator("td").first()).toHaveText("1"); await expect(sum(p, "가상나")).toHaveText(want(10));
  await shot(p, "1_새합계"); await put(rq, S.b, "가상나", "10", 6); await expect(sum(p, "가상나")).toHaveText(want(14), LOAD); // 고른 시험은 전처럼
});

test("새로 받는 동안 앞 표가 그대로 보이고, 그 답이 늦은 사이 견줄 시험을 바꾸면 바꾼 시험의 합계", async ({ page: p, request: rq }) => {
  await open(p); let go = () => {}, in1 = () => {}, n = 0; const gate = new Promise<void>((ok) => { go = ok; }), got = new Promise<void>((ok) => { in1 = ok; });
  await p.route((u) => u.href === API, async (r) => { if ((r.request().postDataJSON() as J | null)?.action !== "mockTrend" || n++) return r.fallback(); const x = await r.fetch(); in1(); await gate; await r.fulfill({ response: x }); });
  await put(rq, S.a, "가상가", "9", 3); await got; await expect(sum(p)).toHaveText(want(8)); await cond(p).selectOption(String(S.c)); go();
  await expect(sum(p)).toHaveText(want(6), LOAD); await p.waitForTimeout(6000); await expect(sum(p)).toHaveText(want(6)); await expect(cond(p)).toHaveValue(String(S.c));
});

test("견주던 시험을 다른 분이 지우면, 불러오는 중에 머물지 않고 남은 시험과 견줌", async ({ page: p, request: rq }) => {
  await open(p); const g = await call(rq, "mockGet", { id: S.a }); await call(rq, "mockDelete", { id: S.a, ver: g.exam.ver, takers: g.takers.length });
  await expect(cond(p)).toHaveValue(String(S.c), LOAD); await expect(sum(p)).toHaveText(want(6), LOAD); await expect(cond(p).locator("option")).toHaveCount(1); await shot(p, "3_삭제됨");
});

test("합산을 연 채 다른 분이 학생 이름을 고치면 새 이름으로 바뀜", async ({ page: p, request: rq }) => {
  await open(p); const id = ((await call(rq, "studentList", { limit: 500 })).rows as J[]).find((x) => x.name === "가상가")!.id, s = (await call(rq, "studentGet", { id })).student; await call(rq, "studentSave", { ...s, name: "가상새이름" });
  await expect(line(p, "가상새이름").locator("td.sum")).toHaveText(want(8), LOAD); await expect(line(p)).toHaveCount(0); await shot(p, "4_새이름");
});
