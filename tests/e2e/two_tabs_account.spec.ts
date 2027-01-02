// 한 브라우저에 탭 둘(틀377): 한 탭에서 로그아웃하고 다른 분이 로그인하면, 앞 탭은 앞 분 화면인 채 뒤 분의 로그인 값으로 저장하고 있었다. 권한이 똑같은 두 분일 때.
//   앞 탭은 알리고 새로 열린다. 쓰던 글이 있으면 글은 두고 화면에 덮개를 씌우며(로그아웃만 해도), 앞 분이 다시 로그인하면 이어 쓴다. 가상 로그인과 지어낸 자료만 쓴다.
import { execFileSync } from "node:child_process";
import { type BrowserContext, expect as base, type Page, test } from "@playwright/test";
import { apiCall, type J, token } from "./daily_kit";
import { diagAccounts, diagIssue, diagPaper } from "./diag_kit";
import { loginAs, prepare, resetDb } from "./fixtures";
import { calYear } from "./naesin_year";
import { API } from "./urls";

const expect = base.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 120_000 });
type Who = readonly [email: string, name: string];
const ONE: Who = ["tab-one@test.kr", "가상첫째"], TWO: Who = ["tab-two@test.kr", "가상둘째"], THREE: Who = ["tab-three@test.kr", "가상셋째"];
const S: J = {};
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const me = (page: Page) => page.getByRole("button", { name: "내 계정" }), toasts = (page: Page) => page.locator("#toasts");
const box = (page: Page) => page.getByRole("dialog", { name: "학생 정보 고치기" }), memo = (page: Page) => page.locator('dialog [name="memo"]');
const save = (page: Page) => box(page).getByRole("button", { name: "저장", exact: true });
/** 서버에 든 이 학생의 메모와 마지막으로 고친 분 */
const kept = async (): Promise<[string, string]> => { const s = (await apiCall(S.rq, "studentGet", { id: S.kid }, S.T, "weiz")).student; return [s.memo, s.updated_by_name]; };
async function enter(page: Page, [email, name]: Who): Promise<void> { await loginAs(page, email, name); await expect(me(page)).toContainText(name); }
async function leave(page: Page): Promise<void> {
  await me(page).click(); await page.getByRole("button", { name: "로그아웃" }).click(); await expect(page.getByRole("button", { name: "Google 계정으로 로그인" })).toBeVisible();
}
/** 첫째로 연 탭 둘: 앞 탭은 학생 화면, 옆 탭은 처음 화면 */
async function two(context: BrowserContext): Promise<[Page, Page]> {
  const a = await context.newPage(); await prepare(a); await a.goto("/"); await enter(a, ONE);
  await a.goto(`/#/weiz/students/${S.kid}`); await expect(a.getByRole("button", { name: "정보 고치기" })).toBeVisible();
  const b = await context.newPage(); await prepare(b); await b.goto("/"); await expect(me(b)).toContainText(ONE[1]);
  return [a, b];
}
/** 옆 탭에서 로그아웃을 거치지 않고 로그인 값만 바뀜(다른 창에서 먼저 로그인해 둔 경우) */
const put = async (b: Page, [email, name]: Who): Promise<void> => { const t = await token(S.rq, email, name); await b.evaluate((x) => localStorage.setItem("whub_token", x), t); };
const lid = (page: Page) => page.getByRole("dialog").filter({ hasText: "저장하지 않은 글이 있습니다" });
/** 덮개 안에서 이 계정으로 로그인 */
async function back(a: Page, [email, name]: Who): Promise<void> {
  const again = lid(a).getByRole("button", { name: "앞 계정으로 다시 로그인해 이어 쓰기" }); if (await again.count()) await again.click();
  await a.evaluate(([e, n]) => { Object.assign(window, { __email: e, __name: n }); }, [email, name]); await lid(a).getByRole("button", { name: "Google 계정으로 로그인" }).click();
}
/** 덮개만 보이고 학생 자료 · 쓰던 글은 보이지 않음 */
async function hidden(a: Page): Promise<void> {
  await expect(lid(a)).toBeVisible(); await expect(a.getByText(S.name).first()).toBeHidden(); await expect(memo(a)).toHaveCount(1); await expect(memo(a)).toBeHidden(); await expect(me(a)).toBeHidden();
  await a.keyboard.press("Escape"); await a.mouse.click(5, 5); await a.waitForTimeout(1500); await expect(lid(a), "Esc · 바깥 누름 뒤에도").toBeVisible(); await expect(memo(a)).toBeHidden();
}
async function swap(b: Page, who: Who): Promise<void> { await leave(b); await enter(b, who); }
async function typed(a: Page, text: string): Promise<void> { await a.getByRole("button", { name: "정보 고치기" }).click(); await memo(a).fill(text); }
/** 이 탭의 내 정보 답을 늦춘다(계정이 바뀐 것을 아직 모르는 동안) */
const slowMe = (page: Page, ms: number) => page.route(API, async (r) => { if ((r.request().postDataJSON() as J | null)?.action === "me") await new Promise((ok) => setTimeout(ok, ms)); return r.fallback(); });

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(120_000); resetDb(); S.rq = await playwright.request.newContext(); S.T = await token(S.rq, "owner@test.kr", "원장");
  S.cid = ((await apiCall(S.rq, "me", {}, S.T, "weiz")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  for (const [[email, name], ...areas] of [[ONE, "students", "scores_naesin"], [TWO, "students", "scores_naesin"], [THREE, "class"]] as const) {
    await token(S.rq, email, name);
    await apiCall(S.rq, "userSave", { email, status: "approved", memberships: areas.map((area) => ({ workspace_id: "weiz", area, role: "editor", center_ids: area === "scores_naesin" ? [S.cid] : null })) }, S.T, "weiz");
  }
  sql("update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_naesin'");
  const call = (x: string, b: J) => apiCall(S.rq, x, b, S.T, "weiz"); await call("naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic" });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '가상탭중', '중')`);
  const kid = (await call("studentSave", { name: "가상탭점수", center_id: S.cid })).id; S.exam = (await call("naesinExamEnsure", { center_id: S.cid, school_year: calYear, semester: 1, period: "중간", subject: "수학" })).id;
  sql(`insert into assess.attempts (assessment_id, center_id, student_id, school_id, school_name_at, grade_at, score) select ${S.exam}, ${S.cid}, '${kid}', id, name, '중2', 50 from org.schools where name = '가상탭중'`);
});
test.beforeEach(async () => { S.n = (S.n ?? 0) + 1; S.name = `가상탭${S.n}`; S.kid = (await apiCall(S.rq, "studentSave", { name: S.name, center_id: S.cid, memo: "처음 메모" }, S.T, "weiz")).id; });
test.afterAll(() => S.rq?.dispose());

test("옆 탭에서 권한이 같은 다른 분이 로그인하면, 앞 탭은 알리고 그분 화면으로 새로 열린다", async ({ context }) => {
  const [a, b] = await two(context); await put(b, TWO); await a.bringToFront();
  await expect(me(a), "앞 탭에 보이는 이름").toContainText(TWO[1]); await expect(toasts(a)).toContainText("다른 계정");
  await expect(a.getByRole("button", { name: "정보 고치기" }), "보던 화면 그대로").toBeVisible();
});

test("쓰던 글이 있으면 덮개가 화면을 가리고, 뒤 분으로 로그인하면 글을 넘기지 않고 버릴지 묻는다 · 앞 분으로 다시 로그인하면 이어서 앞 분 이름으로 저장된다", async ({ context }) => {
  const [a, b] = await two(context); await typed(a, "앞 분이 쓰던 글"); await swap(b, TWO); await a.bringToFront(); await hidden(a);
  await expect(lid(a)).toContainText(`${TWO[1]} 계정으로 넘어가지 않습니다`); await expect(lid(a).getByRole("button", { name: `글을 버리고 ${TWO[1]} 화면으로` })).toBeVisible();
  await back(a, TWO); await expect(lid(a)).toContainText(`${ONE[1]} 계정이 아닙니다`); await expect(memo(a)).toBeHidden(); expect(await kept()).toEqual(["처음 메모", "원장"]);
  await back(a, ONE); await expect(lid(a)).toHaveCount(0); await expect(memo(a)).toBeVisible(); await expect(memo(a)).toHaveValue("앞 분이 쓰던 글");
  await save(a).click(); await expect(box(a)).toHaveCount(0); expect(await kept()).toEqual(["앞 분이 쓰던 글", ONE[1]]);
});

test("옆 탭에서 로그아웃만 해도 쓰던 글은 덮개 뒤에 남고, 옆 탭에서 앞 분이 다시 로그인하면 덮개가 걷혀 이어서 저장된다", async ({ context }) => {
  const [a, b] = await two(context); await typed(a, "로그아웃 전에 쓴 글"); await leave(b); await a.bringToFront(); await hidden(a);
  await expect(a.getByRole("heading", { name: "다른 탭에서 로그아웃했습니다" })).toBeVisible(); await expect(lid(a).getByRole("button", { name: "글을 버리고 로그인 화면으로" })).toBeVisible();
  await enter(b, ONE); await a.bringToFront(); await expect(lid(a)).toHaveCount(0); await expect(memo(a)).toHaveValue("로그아웃 전에 쓴 글");
  await save(a).click(); await expect(box(a)).toHaveCount(0); expect(await kept()).toEqual(["로그아웃 전에 쓴 글", ONE[1]]);
});

test("쓰던 글이 없으면, 옆 탭에서 로그아웃하면 앞 탭도 곧바로 로그인 화면이 된다", async ({ context }) => {
  const [a, b] = await two(context); await leave(b); await a.bringToFront();
  await expect(a.getByRole("button", { name: "Google 계정으로 로그인" })).toBeVisible(); await expect(toasts(a)).toContainText("다른 탭에서 로그아웃해");
});

test("덮개에서 글을 버리면 로그아웃 뒤에는 로그인 화면, 다른 분이 로그인한 뒤에는 그분 화면으로 열린다", async ({ context }) => {
  const [a, b] = await two(context); await typed(a, "버릴 글"); await leave(b); await a.bringToFront();
  await lid(a).getByRole("button", { name: "글을 버리고 로그인 화면으로" }).click(); await expect(a.getByRole("button", { name: "Google 계정으로 로그인" })).toBeVisible();
  await enter(b, ONE); await a.reload(); await typed(a, "또 버릴 글"); await swap(b, TWO); await a.bringToFront();
  await lid(a).getByRole("button", { name: `글을 버리고 ${TWO[1]} 화면으로` }).click(); await expect(me(a)).toContainText(TWO[1]); expect(await kept()).toEqual(["처음 메모", "원장"]);
});

test("자동으로 저장되는 칸(내신 점수)에 친 값도 덮개를 지나 앞 분 이름으로 저장된다", async ({ context }) => {
  const [a, b] = await two(context), cell = a.getByLabel("가상탭중 중2 가상탭점수 점수");
  await a.goto("/#/weiz/naesin"); await expect(cell).toHaveValue("50"); await cell.fill("77"); await leave(b); await a.bringToFront(); await expect(lid(a)).toBeVisible();
  const row = async () => (await apiCall(S.rq, "naesinExamGet", { id: S.exam }, S.T, "weiz")).rows[0] as J; expect(Number((await row()).score)).toBe(50);
  await back(a, ONE); await expect(lid(a)).toHaveCount(0); await expect.poll(async () => Number((await row()).score), { timeout: 20_000 }).toBe(77); await expect(cell).toHaveValue("77");
});

test("계정이 바뀐 것을 아직 모르는 사이에 [저장]을 눌러도 뒤 분 이름으로 들어가지 않는다", async ({ context }) => {
  const [a, b] = await two(context); await typed(a, "바로 누른 글"); await slowMe(a, 2500); await put(b, TWO);
  await save(a).click(); await expect(lid(a)).toBeVisible(); await a.waitForTimeout(1000);
  expect(await kept(), "서버의 메모 · 고친 분").toEqual(["처음 메모", "원장"]); await expect(memo(a)).toHaveValue("바로 누른 글");
});

test("쓰던 글이 없이 옆 탭에서 로그아웃하고 다른 분이 로그인하면, 앞 탭은 로그인 화면에 있고 새로 고치면 그분 화면이다", async ({ context }) => {
  const [a, b] = await two(context); await swap(b, TWO); await a.bringToFront(); await expect(a.getByRole("button", { name: "Google 계정으로 로그인" })).toBeVisible();
  await a.reload(); await expect(me(a)).toContainText(TWO[1]);
});

test("옆 탭에서 같은 분이 다시 로그인한 것이면, 앞 탭은 그대로이고 쓰던 글도 저장된다", async ({ context }) => {
  const [a, b] = await two(context); await typed(a, "이어 쓴 글"); await put(b, ONE); await a.bringToFront(); await a.waitForTimeout(1000); await expect(lid(a)).toHaveCount(0);
  await expect(memo(a)).toHaveValue("이어 쓴 글"); await expect(toasts(a)).not.toContainText("다른 계정");
  await save(a).click(); await expect(box(a)).toHaveCount(0); expect(await kept()).toEqual(["이어 쓴 글", ONE[1]]);
});

test("앞 탭에서 [로그아웃]을 눌러도 옆 탭에 로그인한 다른 분의 로그인이 끊기지 않는다", async ({ context }) => {
  const [a, b] = await two(context); await slowMe(a, 2000); await put(b, TWO); await b.reload(); await expect(me(b)).toContainText(TWO[1]);
  await me(a).click(); await a.getByRole("button", { name: "로그아웃" }).click(); await a.waitForTimeout(4000);
  await b.reload(); await expect(me(b), "옆 탭은 새로 고쳐도 로그인 그대로").toContainText(TWO[1]);
});

test("권한이 다른 분이 로그인해도 '권한이 바뀌었다'가 아니라 계정이 바뀌었다고 알리고 그분 화면으로 연다", async ({ context }) => {
  const [a, b] = await two(context); await put(b, THREE); await a.bringToFront();
  await expect(me(a)).toContainText(THREE[1]); await expect(toasts(a)).toContainText("다른 계정"); await expect(toasts(a)).not.toContainText("권한이 바뀌어");
});

const openEssay = async (p: Page) => { await expect(p.locator(".loading")).toHaveCount(0); await p.getByRole("button", { name: "본인 자소서 쓰기" }).click(); await expect(p.getByLabel("자소서 글")).toBeVisible(); };
async function saveEssay(p: Page): Promise<void> {
  await p.getByRole("button", { name: "저장", exact: true }).click(); await p.getByRole("dialog", { name: "자소서 저장" }).getByRole("button", { name: "저장" }).click(); await expect(p.locator(".ps-top .savest")).toHaveText("저장됨");
}
/** 이 탭이 서버에 보낸 동작을 차례로 적는다 */
function sent(page: Page): string[] { const l: string[] = []; page.on("request", (r) => { if (r.url() === API) l.push(String((r.postDataJSON() as J | null)?.action)); }); return l; }

test("로그인이 바뀌지 않았으면 저장할 때 더 부르는 것이 없다(누구인지 묻지 않음)", async ({ context }) => {
  const [a] = await two(context); await typed(a, "그냥 저장"); const l = sent(a);
  await save(a).click(); await expect(box(a)).toHaveCount(0); expect(await kept()).toEqual(["그냥 저장", ONE[1]]);
  expect(l[0], "첫 부름").toBe("studentSave"); expect(l, "누구인지 묻는 부름").not.toContain("me");
});

test("로그인 없이 쓰는 학생 링크 화면은, 같은 브라우저에서 선생님 로그인이 바뀌어도 그대로 쓰고 저장된다", async ({ context }) => {
  sql("update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'");
  const call = (x: string, b: J) => apiCall(S.rq, x, b, S.T, "weiz");
  await call("studentTrackSave", { student_id: S.kid, school_year: 2028 });
  await call("admEssaySchoolSave", { school_name: "가상탭과고", school_year: null, include_spaces: true, questions: [{ label: "가상 지원 동기", content: "가상 문항입니다.", limit_chars: 800, details: [] }] });
  const track = ((await call("admList", {})).rows as J[]).find((r) => r.student_id === S.kid)!.track_id; await call("admProfileSave", { track_id: track, ver: 0, target_school: "가상탭과고" });
  const link = (await call("admLink", { track_id: track })).token as string;
  const [, b] = await two(context), stu = await context.newPage(); await prepare(stu); await stu.goto(`/?student=${encodeURIComponent(link)}`);
  await openEssay(stu); await swap(b, TWO); const l = sent(stu);
  await stu.getByLabel("자소서 글").fill("가상 학생이 쓴 글"); await saveEssay(stu);
  await stu.reload(); await openEssay(stu); await expect(stu.getByLabel("자소서 글")).toHaveValue("가상 학생이 쓴 글"); expect(l).not.toContain("me");
});

test("로그인 없이 쓰는 온라인 진단 응시 화면도, 같은 브라우저에서 선생님 로그인이 바뀐 뒤 그대로 입장 · 시작 · 답 저장이 된다", async ({ context }) => {
  const D = await diagAccounts(S.rq, "tab"), paper = await diagPaper(S.rq, D.owner, "가상 탭 진단", 40), code = (await diagIssue(S.rq, D.de, paper.pid, "가상탭응시")).code;
  const [, b] = await two(context), x = await context.newPage(); await prepare(x); await x.goto("/?diag=1"); await expect(x.getByRole("region", { name: "입장 코드 입력" })).toBeVisible();
  await swap(b, TWO); const l = sent(x);
  await x.getByLabel("입장 코드", { exact: true }).fill(code); await x.getByLabel("이름", { exact: true }).fill("가상탭응시"); await x.getByRole("button", { name: "입장" }).click();
  await expect(x.getByRole("region", { name: "응시자 확인" })).toContainText("가상탭응시"); await x.getByRole("button", { name: "시험 시작" }).click();
  await expect(x.getByRole("timer", { name: "남은 시간" })).toBeVisible(); await x.getByRole("radio", { name: /가상 둘/ }).check();
  await expect.poll(() => l.filter((a) => a === "diagSave").length, "답 저장을 보냄").toBeGreaterThan(0); expect(l).not.toContain("me");
});
