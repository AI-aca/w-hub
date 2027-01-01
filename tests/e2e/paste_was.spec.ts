// 답만 잃은 뒤 고친 표를 다시 붙여넣기(2027-01-01) — 내신 성적 표 · 기출 문항 표.
//   서버에는 들어갔는데 답이 끊기면 화면에는 앞 값이 남는다. 엑셀에서 숫자를 고쳐 다시 붙이면 혼자 쓰는데도 '다른 분이 먼저 바꿨습니다'라며 하나도 안 들어갔다 → 내가 앞서 보낸 값이면 들어간다.
//   그사이 다른 분이 한 칸이라도 정말 바꿨으면 전처럼 하나도 넣지 않는다. 자료는 모두 가상.
import { execFileSync } from "node:child_process";
import { type APIRequestContext, expect, type Locator, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { naesinYear as year } from "./naesin_year";
import { API } from "./urls";

const LOAD = { timeout: 30_000 }, S: J = {}, ME = "pw-me@test.kr";
test.use({ viewport: { width: 1707, height: 897 } });
test.describe.configure({ timeout: 120_000 });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
/** 다른 분(원장)의 저장 */
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const paper = () => ({ school_id: S.school, school_year: year, subject: "수학", grade: 2, semester: 1, period: "중간" });

test.beforeAll(async ({ request: rq }) => {
  test.setTimeout(180_000);
  resetDb();
  sql("update core.workspace_areas set ready = true where area in ('scores_naesin', 'analysis')");
  S.owner = await token(rq, "owner@test.kr", "가상원장");
  await token(rq, ME, "가상선생");
  await call(rq, "userSave", { email: ME, name: "가상선생", status: "approved", memberships: ["scores_naesin", "analysis"].map((area) => ({ workspace_id: "weiz", area, role: "admin", center_ids: null })) });
  S.center = ((await call(rq, "me")).centers as J[]).find((c) => c.workspace_id === "weiz")!;
  await call(rq, "naesinSubjectSave", { center_id: S.center.id, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.center.id}, '되붙임중', '중')`);
  S.school = ((await call(rq, "naesinPick", { area: "analysis" })).schools as J[]).find((s) => s.name === "되붙임중")!.id;
  S.naesin = (await call(rq, "naesinExamEnsure", { center_id: S.center.id, school_year: year, semester: 1, period: "중간", subject: "수학" })).id;
  for (const name of ["가상가", "가상나"]) {
    const id = (await call(rq, "naesinStudentAdd", { center_id: S.center.id, school_year: year, school_id: S.school, grade_at: "중2", name })).student.id;
    await call(rq, "naesinRowAdd", { id: S.naesin, school_id: S.school, grade_at: "중2", student_id: id, ...(name === "가상가" ? { score: "50" } : {}) });
  }
  await call(rq, "anaSave", { ...paper(), base: 0, comment: "", questions: [{ no: "1", form: "객관식", content: "처음 하나" }, { no: "2", form: "객관식", content: "처음 둘" }] });
});

/** 엑셀에서 복사한 세로 두 칸을 그 칸부터 붙여넣기 */
const paste = async (at: Locator, text: string, ask = false) => {
  await at.focus();
  await at.evaluate((el, t) => { const d = new DataTransfer(); d.setData("text/plain", t); el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); }, text);
  if (ask) await at.page().getByRole("dialog", { name: "이미 값이 있는 칸을 바꿉니다" }).getByRole("button", { name: "계속", exact: true }).click(); // 내신: 값이 든 칸을 바꾸면 먼저 묻는다
};
/** 답을 한 번 잃은 뒤 고친 표를 붙이면 들어감 → 또 잃은 뒤 다른 분이 한 칸을 바꾸면 하나도 안 들어감 */
async function twice(p: Page, action: string, at: Locator, v: [string, string][], now: () => Promise<unknown[]>, saved: (x: [string, string]) => unknown[], other: () => Promise<unknown>, last: unknown[], ask = false): Promise<void> {
  let lose = true, lost = 0;
  await p.route(API, async (r) => {
    if (!lose || r.request().method() !== "POST" || r.request().postDataJSON()?.action !== action) return r.fallback();
    await r.fetch(); lose = false; lost++; await r.abort("internetdisconnected");
  });
  await paste(at, v[0].join("\n"), ask); await expect.poll(() => lost, LOAD).toBe(1);
  expect(await now(), "답만 잃음 — 서버에는 들어감").toEqual(saved(v[0]));
  await expect(p.locator("#toasts .toast.bad").first()).toBeVisible(LOAD);
  await paste(at, v[1].join("\n"), ask);
  await expect.poll(now, { ...LOAD, message: "고친 표가 들어감" }).toEqual(saved(v[1])); await expect(p.getByText("칸을 붙여넣어 저장했습니다", { exact: false }).first()).toBeVisible(LOAD);
  await expect(at).toHaveValue(v[1][0]);
  lose = true; await paste(at, v[2].join("\n"), ask); await expect.poll(() => lost, LOAD).toBe(2); expect(await now()).toEqual(saved(v[2]));
  await other(); await paste(at, v[3].join("\n"), ask);
  await expect(p.getByText(/다른 분|다른 사람|먼저 바/).first(), "다른 분이 바꾼 것은 전처럼 알림").toBeVisible(LOAD); expect(await now(), "하나도 넣지 않음").toEqual(last);
  await p.unrouteAll({ behavior: "wait" });
}

test("내신 성적 표: 고친 표를 다시 붙이면 들어가고, 다른 분이 바꿨으면 하나도 안 들어감", async ({ page: p, request: rq }) => {
  await openAs(p, ME, `/#/weiz/naesin?c=${S.center.id}&y=${year}&s=${encodeURIComponent("수학")}&e=${encodeURIComponent("1-중간")}`, 45_000);
  const rows = async () => ((await call(rq, "naesinExamGet", { id: S.naesin })).rows as J[]).sort((a, b) => a.name < b.name ? -1 : 1);
  await twice(p, "naesinPaste", p.getByLabel("되붙임중 중2 가상가 점수"), [["80", "70"], ["85", "75"], ["88", "78"], ["89", "79"]], async () => (await rows()).map((r) => r.score), (x) => x.map(Number),
    async () => call(rq, "naesinCell", { id: S.naesin, attempt_id: (await rows())[1].id, field: "score", value: "33", from: 78 }), [88, 33], true);
});

test("기출 문항 표: 고친 표를 다시 붙이면 들어가고, 다른 분이 바꿨으면 하나도 안 들어감", async ({ page: p, request: rq }) => {
  await openAs(p, ME, `/#/weiz/analysis/input?c=${S.center.id}&y=${year}`, 45_000);
  const sc = p.getByLabel("학교", { exact: true });
  await sc.selectOption((await sc.locator("option", { hasText: "되붙임중" }).getAttribute("value"))!);
  await p.getByLabel("학년", { exact: true }).selectOption({ label: "2학년" });
  await p.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 중간" }).click();
  const sheet = () => call(rq, "anaSheet", paper()), now = async () => ((await sheet()).questions as J[]).map((q) => q.content);
  await twice(p, "anaCells", p.locator(".main").getByLabel("1번째 줄 세부 내용"), [["가상 하나", "가상 둘"], ["고친 하나", "고친 둘"], ["셋째 하나", "셋째 둘"], ["넷째 하나", "넷째 둘"]], now, (x) => x,
    async () => { const s = await sheet(); return call(rq, "anaCell", { id: s.paper.id, q_id: s.questions[1].id, field: "content", value: "다른 분 글", from: "셋째 둘" }); }, ["셋째 하나", "다른 분 글"]);
});
