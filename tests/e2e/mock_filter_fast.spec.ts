// 모의고사 › 종합성적 · 순위별 정리: 답이 오기 전에 센터 · 학년 · 시험을 잇달아 바꾸는 걸음. 표의 줄과 점수, 조건 칸, 주소, 엑셀이 모두 마지막에 고른 것인지 본다.
//   성적 입력 쪽은 mock_held_walk, 성적표 쪽은 mock_held_see. 자료는 모두 가상.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API } from "./urls";

const LOAD = { timeout: 30_000 }, S: J = {}, ME = "ff-me@test.kr", NAMES = ["가상가", "가상나", "가상다", "가상라"];
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 30_000 });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const takers = async (rq: APIRequestContext, id = S.e) => (await call(rq, "mockGet", { id })).takers as J[];
/** action 의 첫 요청을 open() 까지 붙든다. 서버에는 바로 들어가고 답만 늦음(id 를 주면 그 시험을 부른 것만) */
async function late(p: Page, action: string, id = 0): Promise<{ open: () => void; got: Promise<void>; done: Promise<void> }> {
  let open = () => {}, in1 = () => {}, out = () => {}, n = 0;
  const gate = new Promise<void>((ok) => { open = ok; }), here = new Promise<void>((ok) => { in1 = ok; }), done = new Promise<void>((ok) => { out = ok; });
  await p.route((u) => u.href === API, async (r) => {
    const b = r.request().postDataJSON() as J | null; if (b?.action !== action || (id && b.id !== id) || n++) return r.fallback();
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
  // 가상가 · 가상다 = 첫 센터, 가상나 · 가상라 = 둘째 센터. 첫 시험 3 · 4 · 5 · 6점, 둘째 시험 6 · 5 · 4 · 3점
  for (const [id, v] of [[S.e, [3, 4, 5, 6]], [S.e2, [6, 5, 4, 3]]] as [number, number[]][]) {
    const s = await call(rq, "mockGet", { id });
    for (const [i, n] of NAMES.entries()) { const a = s.takers.find((x: J) => x.name === n); await call(rq, "mockCell", { id, attempt_id: a.id, item_id: s.items.math[0].id, value: v[i] }); await call(rq, "mockTakerSave", { id, attempt_id: a.id, ver: a.ver, grade: ["중1", "중2", "중2", "중1"][i] }); }
  }
});

const see = async (p: Page, tab: string, id = S.e): Promise<void> => { const u = `#/weiz/mock/${id}/${tab}`; if (p.url().includes("#/")) await p.evaluate((x) => { location.hash = x; }, u); else await openAs(p, ME, `/${u}`, 60_000); };
/** 표의 줄: "이름:첫 점수"(문항이 있는 첫 영역 · 수학) */
const rows = (p: Page) => p.locator("table.mkr tbody tr").evaluateAll((l) => l.map((r) => `${r.querySelector("td.stk")?.textContent?.trim()}:${[...(r as HTMLTableRowElement).cells].map((c) => c.textContent?.trim() ?? "").find((x) => /^\d+\.\d$/.test(x))}`));
const show = (p: Page, want: string[]) => expect.poll(() => rows(p), LOAD).toEqual(want);
/** 조건 칸을 한꺼번에(사이에 기다림 없이) 바꾼다 */
const quick = (p: Page, l: [string, string | number][]) => p.evaluate((a) => { for (const [n, v] of a) { const s = document.querySelector<HTMLSelectElement>(`select[aria-label="${n}"]`)!; s.value = String(v); s.dispatchEvent(new Event("change", { bubbles: true })); } }, l);
/** 조건 칸과 주소가 이 값 */
async function at(p: Page, id: number, center: string, grade: string): Promise<void> {
  for (const [n, v] of [["시험", String(id)], ["센터", center], ["학년", grade]]) await expect(p.getByLabel(n, { exact: true })).toHaveValue(v, LOAD);
  const u = new URL(p.url()).hash, q = new URLSearchParams(u.split("?")[1] ?? ""); expect([u.includes(`/mock/${id}/`), q.get("c") ?? "", q.get("g") ?? ""]).toEqual([true, center, grade]);
}
/** [엑셀로 내보내기]: 파일 이름과 이름 칸 */
async function xls(p: Page): Promise<{ name: string; who: string[] }> {
  const [d] = await Promise.all([p.waitForEvent("download", LOAD), p.getByRole("button", { name: "엑셀로 내보내기" }).click()]);
  const b = await readXlsx(new Uint8Array(readFileSync((await d.path())!))) as unknown as { rows: unknown[][] }[], at = b[0].rows[0].indexOf("이름");
  return { name: d.suggestedFilename(), who: b[0].rows.slice(1).map((r) => String(r[at])) };
}

test("종합성적: 반을 받는 중에 센터 · 학년을 잇달아 바꾸고 다른 시험까지 열어도, 늦게 온 답이 지금 표를 바꾸지 않음", async ({ page: p }) => {
  const h = await late(p, "mockTrend"); await see(p, "total"); await show(p, ["가상가:3.0", "가상나:4.0", "가상다:5.0", "가상라:6.0"]); await h.got;
  await quick(p, [["센터", S.c1], ["학년", "중2"], ["센터", S.c2]]); await show(p, ["가상나:4.0"]); await expect(p.getByRole("button", { name: "엑셀로 내보내기" })).toBeDisabled(); await at(p, S.e, S.c2, "중2");
  await quick(p, [["시험", S.e2]]); await show(p, ["가상나:5.0"]); h.open(); await h.done; await p.waitForTimeout(1000); await show(p, ["가상나:5.0"]); await at(p, S.e2, S.c2, "중2");
  const x = await xls(p); expect(x.who).toEqual(["가상나"]); expect(x.name).toContain("2차"); expect(x.name).toContain(S.c2); expect(x.name).toContain("중2");
});

for (const [tab, name] of [["total", "종합성적"], ["rank", "순위별 정리"]]) {
  test(`${name}: 다른 시험의 답이 오기 전에 센터 · 학년을 바꾸고 앞 시험으로 돌아와도 앞 시험의 점수, 다시 가면 그 시험의 점수`, async ({ page: p }) => {
    await see(p, tab); await expect.poll(async () => (await rows(p)).sort(), LOAD).toEqual(["가상가:3.0", "가상나:4.0", "가상다:5.0", "가상라:6.0"]);
    const h = await late(p, "mockChanged", S.e2); await quick(p, [["시험", S.e2]]); await h.got; await expect(p.locator("table.mkr")).toHaveCount(0);
    await quick(p, [["학년", "중2"]]); await quick(p, [["시험", S.e]]); await expect.poll(async () => (await rows(p)).sort(), LOAD).toEqual(["가상나:4.0", "가상다:5.0"]);
    h.open(); await h.done; await p.waitForTimeout(1000); expect((await rows(p)).sort()).toEqual(["가상나:4.0", "가상다:5.0"]); await quick(p, [["센터", S.c1]]); await show(p, ["가상다:5.0"]); await at(p, S.e, S.c1, "중2");
    await quick(p, [["시험", S.e2]]); await show(p, ["가상다:4.0"]); await at(p, S.e2, S.c1, "중2"); const x = await xls(p); expect(x.who).toEqual(["가상다"]); expect(x.name).toContain("2차"); expect(x.name).toContain(S.c1);
  });

  test(`${name}: 센터 · 학년 · 시험을 사이 없이 바꿔도 모두 들어가고, 새로 고침 · 뒤로 가기에도 조건 칸과 표가 같음`, async ({ page: p }) => {
    await see(p, tab); await expect.poll(async () => (await rows(p)).length, LOAD).toBe(4);
    await quick(p, [["센터", S.c1], ["학년", "중2"], ["시험", S.e2]]); await show(p, ["가상다:4.0"]); await at(p, S.e2, S.c1, "중2");
    await p.reload(); await show(p, ["가상다:4.0"]); await at(p, S.e2, S.c1, "중2");
    await quick(p, [["시험", S.e], ["센터", S.c2], ["학년", "중1"]]); await show(p, ["가상라:6.0"]); await at(p, S.e, S.c2, "중1");
    await p.goBack(); await expect(p.getByLabel("시험", { exact: true })).toHaveValue(String(S.e2), LOAD); // 뒤로 간 주소의 조건 그대로 보임
    const q = new URLSearchParams(new URL(p.url()).hash.split("?")[1] ?? ""), c = q.get("c") ?? "", g = q.get("g") ?? "", all: [string, string, string][] = [["가상가:6.0", S.c1, "중1"], ["가상나:5.0", S.c2, "중2"], ["가상다:4.0", S.c1, "중2"], ["가상라:3.0", S.c2, "중1"]];
    await expect.poll(async () => (await rows(p)).sort(), LOAD).toEqual(all.filter((x) => (!c || x[1] === c) && (!g || x[2] === g)).map((x) => x[0])); await at(p, S.e2, c, g);
  });
}

test("종합성적에서 고른 센터 · 학년은 순위별 정리로 바로 옮겨도 이어지고, 옮긴 뒤 온 반의 답이 표를 바꾸지 않음", async ({ page: p }) => {
  const h = await late(p, "mockTrend"); await see(p, "total"); await show(p, ["가상가:3.0", "가상나:4.0", "가상다:5.0", "가상라:6.0"]); await h.got; await quick(p, [["센터", S.c2], ["학년", "중1"]]);
  await p.getByRole("link", { name: "순위별 정리" }).first().click(); await expect(p.getByRole("heading", { name: "순위별 정리" })).toBeVisible(LOAD); await show(p, ["가상라:6.0"]); h.open(); await h.done; await p.waitForTimeout(1000); await show(p, ["가상라:6.0"]); await at(p, S.e, S.c2, "중1");
  const x = await xls(p); expect(x.who).toEqual(["가상라"]); expect(x.name).toContain("1차"); expect(x.name).toContain(S.c2); expect(x.name).toContain("중1");
});
