// 품질 C1·C2 화면 쪽 — 내신·기출 분석을 다른 계정으로 화면에서 직접 열어 본다(서버 직접 부르기 표는 tests/server/naesin_access_test.ts).
//   (가) 승인 대기  (나) 권한 없는 선생님(학생 명부 열람만)  (다) 다른 센터 선생님(두 영역 관리, 센터 범위 = 센터 2)  (라) 다른 작업공간 관리자
// 메뉴에 내신이 없거나, 주소를 직접 쳐도 안내 화면만 나오고, 센터 1 의 가상 자료(표지 글자)가 화면 어디에도 보이지 않는지 본다.
// 주소에 센터 1 번호를 넣어도(c=) 다른 센터·다른 작업공간 계정에게 센터 1 이 열리지 않는지 본다. 열람 계정(보기만)은 naesin_input·analysis 시험이 본다.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";
import { calYear } from "./naesin_year";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: false }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const year = calYear;
async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, tk: string, action: string, body: J = {}, ws = "weiz"): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
// 센터 1 에만 있는 가상 자료 글자. 다른 계정 화면에 보이면 섞인 것
const MARK = ["접근소라중", "접근가상가", "접근표총평", "접근표문항"];
async function noMark(page: Page) {
  await page.waitForLoadState("networkidle");
  const text = await page.locator("body").innerText();
  expect(MARK.filter((m) => text.includes(m)), "센터 1 자료가 화면에 보임").toEqual([]);
}
async function open(page: Page, email: string) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
}
const both = (ws: string, role: string, cids: number[] | null = null) => [
  { workspace_id: ws, area: "scores_naesin", role, center_ids: cids }, { workspace_id: ws, area: "analysis", role, center_ids: cids }, { workspace_id: ws, area: "students", role: "editor", center_ids: cids }];
const naesinUrl = (ws: string, cid: number) => `/#/${ws}/naesin?c=${cid}&y=${year}&s=${encodeURIComponent("수학")}&e=${encodeURIComponent("1-중간")}`;

test("준비: 두 작업공간 내신·기출 분석 켜기 · 계정 넷 · 센터 1 가상 자료(학교·학생·성적 줄·기출 문항)", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where area in ('scores_naesin', 'analysis')`);
  S.owner = await token(request, "owner@test.kr");
  const centers = (await call(request, S.owner, "me")).centers as J[];
  // 센터 이름은 적지 않고 me 의 순서(작업공간별 정렬)로: 센터 1·센터 2 = 작업공간 A 의 첫째·둘째, 센터 Y = 작업공간 B 의 첫째
  const wsc = (ws: string) => centers.filter((c) => c.workspace_id === ws);
  [S.cA, S.cB] = wsc("weiz"); S.cY = wsc("yonsei")[0];
  S.A = S.cA.id; S.B = S.cB.id;
  for (const [u, ms] of [["ac-pend", both("weiz", "admin")], ["ac-noperm", [{ workspace_id: "weiz", area: "students", role: "viewer", center_ids: null }]],
    ["ac-oc", both("weiz", "admin", [S.B])], ["ac-ow", both("yonsei", "admin")]] as [string, J[]][]) {
    await token(request, `${u}@test.kr`);
    await call(request, S.owner, "userSave", { email: `${u}@test.kr`, status: "approved", memberships: ms });
  }
  for (const c of [S.A, S.B]) await call(request, S.owner, "naesinSubjectSave", { center_id: c, name: "수학", layout: "basic", sort: 10 });
  await call(request, S.owner, "naesinSubjectSave", { center_id: S.cY.id, name: "수학", layout: "basic", sort: 10 }, "yonsei");
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.A}, '접근소라중', '중'), ('weiz', ${S.B}, '접근다래중', '중')`);
  const schools = (await call(request, S.owner, "naesinPick", { area: "analysis" })).schools as J[];
  S.school = schools.find((s) => s.name === "접근소라중")!.id;
  S.exam = (await call(request, S.owner, "naesinExamEnsure", { center_id: S.A, school_year: year, semester: 1, period: "중간", subject: "수학" })).id;
  await call(request, S.owner, "naesinExamEnsure", { center_id: S.B, school_year: year, semester: 1, period: "중간", subject: "수학" });
  const st = (await call(request, S.owner, "naesinStudentAdd", { center_id: S.A, school_year: year, school_id: S.school, grade_at: "중2", name: "접근가상가" })).student.id;
  await call(request, S.owner, "naesinRowAdd", { id: S.exam, school_id: S.school, grade_at: "중2", student_id: st, score: "88" });
  await call(request, S.owner, "anaSave", { school_id: S.school, school_year: year, subject: "수학", grade: 2, semester: 1, period: "중간", base: 0,
    comment: "접근표총평", questions: [{ no: "1", form: "객관식", content: "접근표문항" }] });
});

test("대조: 원장은 센터 1 의 성적 입력에서 가상 자료가 보임(표지 글자 검사가 실제로 작동함)", async ({ page }) => {
  await open(page, "owner@test.kr");
  await page.goto(naesinUrl("weiz", S.A));
  await expect(page.getByLabel("접근소라중 중2 접근가상가 점수")).toHaveValue("88");
});

test("(가) 승인 대기: 처음 로그인한 계정은 내신 주소를 직접 쳐도 승인 대기 화면만", async ({ page }) => {
  await open(page, "ac-new@test.kr");
  await expect(page.getByRole("heading", { name: "승인 대기 중" })).toBeVisible();
  for (const u of [naesinUrl("weiz", S.A), "/#/weiz/naesin/qsettings", "/#/weiz/naesin/qreport"]) {
    await page.goto(u);
    await expect(page.getByRole("heading", { name: "승인 대기 중" })).toBeVisible();
    await expect(page.locator("nav.menu")).toHaveCount(0);
    await noMark(page);
  }
  await shot(page, "C1_승인대기_내신주소");
});

test("(가) 승인 대기: 쓰던 중 대기로 바뀐 계정은 새로 고치면 내신 화면이 사라짐", async ({ page }) => {
  await open(page, "ac-pend@test.kr");
  await page.goto(naesinUrl("weiz", S.A));
  await expect(page.getByLabel("접근소라중 중2 접근가상가 점수")).toHaveValue("88"); // 승인돼 있을 때는 보임
  sql(`update core.users set status = 'pending' where email = 'ac-pend@test.kr'`);
  await page.reload();
  await expect(page.getByLabel("접근소라중 중2 접근가상가 점수")).toHaveCount(0);
  await expect(page.locator("nav.menu")).toHaveCount(0);
  await noMark(page);
  await shot(page, "C1_쓰던중_승인대기");
});

test("(나) 권한 없는 선생님: 위 메뉴에 내신 없음 · 주소를 직접 쳐도 권한 안내만", async ({ page }) => {
  await open(page, "ac-noperm@test.kr");
  await expect(page.locator("nav.menu")).toBeVisible();
  await expect(page.locator("nav.menu").getByRole("link", { name: "내신" })).toHaveCount(0);
  for (const u of [naesinUrl("weiz", S.A), "/#/weiz/naesin/stats", "/#/weiz/naesin/qinput", "/#/weiz/naesin/qlist", "/#/weiz/naesin/qsettings"]) {
    await page.goto(u);
    await expect(page.getByTestId("denied")).toHaveAttribute("data-kind", "perm");
    await expect(page.locator(".main input, .main textarea, .main select")).toHaveCount(0);
    await noMark(page);
  }
  await shot(page, "C1_권한없음_내신주소");
});

test("(다) 다른 센터 선생님: 주소에 센터 1 번호를 넣으면 알리고 센터 2 만 고를 수 있음 · 고르면 센터 고르기 없음 · 선택 목록(공통)은 보기만", async ({ page }) => {
  await open(page, "ac-oc@test.kr");
  // 볼 수 없는 센터가 적힌 주소: 내 센터를 말없이 대신 열지 않고 알린다(할 일 143번 · 틀436). 센터 1 의 이름은 어디에도 없음
  const ctr = page.getByLabel("센터", { exact: true }), lost = async (h1: string) => {
    await expect(page.locator(".main h1")).toHaveText(h1);
    await expect(page.getByTestId("pick-gone")).toHaveText("보던 센터가 꺼졌거나 담당에서 빠졌습니다. 다시 골라 주세요.");
    await expect(ctr.locator("option")).toHaveText(["센터를 고르세요", S.cB.name]);
    await noMark(page);
    await ctr.selectOption({ label: S.cB.name });
    await expect(page.getByTestId("pick-gone")).toHaveCount(0);
  };
  await page.goto(naesinUrl("weiz", S.A));
  await lost("성적 입력");
  await expect(ctr).toHaveCount(0);
  await expect(page.locator(".main")).toContainText("이 시험에 입력된 성적이 없습니다");
  await noMark(page);
  await shot(page, "C1_다른센터_성적입력");
  for (const u of [`/#/weiz/naesin/qinput?c=${S.A}&y=${year}&s=${encodeURIComponent("수학")}&l=${encodeURIComponent("중")}&sc=${S.school}&g=2&e=${encodeURIComponent("1-중간")}`,
    "/#/weiz/naesin/qreport", "/#/weiz/naesin/qlist", "/#/weiz/naesin/qstats", "/#/weiz/naesin/stats", "/#/weiz/naesin/school", "/#/weiz/naesin/student", "/#/weiz/naesin/honor"]) {
    await page.goto(u);
    await expect(page.locator(".main h1")).toBeVisible();
    if (u.includes("?c=")) await lost("문항 입력");
    await expect(ctr).toHaveCount(0);
    await noMark(page);
    const sc = page.getByLabel("학교", { exact: true });
    if (await sc.count()) await expect(sc.locator("option", { hasText: "접근소라중" })).toHaveCount(0);
  }
  await page.goto("/#/weiz/naesin/qsettings");
  await expect(page.locator(".main").getByLabel("선택 목록")).toBeDisabled();
  await expect(page.locator(".main").getByLabel("학원 표시 이름")).toHaveAttribute("placeholder", S.cB.name);
  await noMark(page);
});

test("(라) 다른 작업공간 관리자: 이 작업공간 주소는 알림 뒤 자기 작업공간으로 · 자기 작업공간 주소에 센터 1 번호를 넣어도 안 보임", async ({ page }) => {
  await open(page, "ac-ow@test.kr");
  await page.goto(naesinUrl("weiz", S.A));
  await expect(page.locator("#toasts")).toContainText("그 주소의 작업공간을 쓸 권한이 없어");
  await expect.poll(() => decodeURIComponent(page.url())).toContain("#/yonsei/");
  await noMark(page);
  for (const u of [naesinUrl("yonsei", S.A), `/#/yonsei/naesin/qinput?c=${S.A}&sc=${S.school}&g=2`, "/#/weiz/naesin/qsettings"]) {
    await page.goto(u);
    await expect(page.locator(".main")).toBeVisible();
    await expect(page.getByLabel("센터", { exact: true }).locator("option", { hasText: S.cA.name })).toHaveCount(0);
    await noMark(page);
  }
  await shot(page, "C1_다른작업공간_내신");
});

test("끝: 시험 DB 두 영역 다시 끄기", () => {
  sql(`update core.workspace_areas set ready = false where area in ('scores_naesin', 'analysis')`);
});
