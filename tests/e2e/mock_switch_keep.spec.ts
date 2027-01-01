// 모의고사 › 성적 입력: 5초마다 바뀐 것을 묻는 답이 시험을 바꾼 뒤에 와도, 새로 연 시험의 표와 치던 점수가 그대로다.
//   (전에는 앞 시험의 답을 새 시험과 견줘 늘 '바뀜'이 되어 앞 시험을 다시 불렀고, 새 시험의 표가 비워져 치던 점수 한 칸이 없어졌다.) 자료는 모두 가상.
import { execFileSync } from "node:child_process";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API } from "./urls";

const LOAD = { timeout: 30_000 }, S: J = {}, ME = "sk-me@test.kr", NAMES = ["가상가", "가상나"];
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 30_000 });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const cell = (p: Page, n: string) => p.getByLabel(`${n} 수학 1번`, { exact: true });
/** 들어간 점수만 "이름:값들" */
const got = async (rq: APIRequestContext, id: number) => ((await call(rq, "mockGet", { id })).takers as J[]).filter((t) => t.m[0] != null).map((t) => `${t.name}:${t.m[0]}`).join(" ");
/** action 의 첫 요청을 open() 까지 붙든다(서버에는 바로 가고 답만 늦음) */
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
    insert into people.students (workspace_id, name, center_id) select 'weiz', n, (select id from org.centers where workspace_id = 'weiz' order by sort limit 1) from unnest(array['가상가', '가상나']) n;`);
  S.owner = await token(rq, "owner@test.kr", "가상원장"); await token(rq, ME, "가상선생");
  await call(rq, "userSave", { email: ME, name: "가상선생", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_mock", role: "admin", center_ids: null }] });
  S.ids = Object.fromEntries(((await call(rq, "studentList", { limit: 500 })).rows as J[]).filter((s) => NAMES.includes(s.name)).map((s) => [s.name, s.id]));
  const make = async (round: number, title: string) => {
    const id = (await call(rq, "mockCreate", { school_year: 2046, round, title })).id;
    await call(rq, "mockItemAdd", { id, subject: "math", items: [{ no: "1", area: "대수", max: 10 }] });
    await call(rq, "mockTakerAdd", { id, student_ids: NAMES.map((n) => S.ids[n]) });
    return id;
  };
  S.e = await make(1, "가상 걷기 하나"); S.e2 = await make(2, "가상 걷기 둘");
});

test("5초 확인의 답이 시험을 바꾼 뒤에 와도, 새로 연 시험의 표가 그대로이고 치던 점수가 남음", async ({ page: p, request: rq }) => {
  await call(rq, "mockCutoffAdd", { id: S.e, rows: [{ name: "가상고" }] }); // 두 시험의 판 번호가 다르게
  await openAs(p, ME, `/#/weiz/mock/${S.e}/input`, 60_000); const h = await late(p, "mockRev"); await h.got;
  await p.getByLabel("시험", { exact: true }).selectOption(String(S.e2)); await expect(p.getByLabel("시험", { exact: true })).toHaveValue(String(S.e2)); await expect(cell(p, "가상나")).toBeVisible(LOAD);
  const asked: number[] = []; p.on("request", (r) => { const b = r.url() === API ? r.postDataJSON() as J | null : null; if (b && b.action === "mockChanged") asked.push(Number(b.id)); });
  await cell(p, "가상나").focus(); await p.keyboard.type("7"); h.open(); await h.done; await p.waitForTimeout(1500);
  console.log("[알림]", JSON.stringify(await p.locator("#toasts").innerText()), "[칸]", JSON.stringify(await cell(p, "가상나").inputValue().catch(() => "없음")));
  expect.soft(asked, "앞 시험을 다시 부르지 않음").not.toContain(Number(S.e)); await expect.soft(cell(p, "가상나")).toBeFocused(); await p.keyboard.type(".5"); await p.keyboard.press("Tab");
  await expect.poll(() => got(rq, S.e2), LOAD).toBe("가상나:7.5"); expect(await got(rq, S.e)).toBe("");
});
