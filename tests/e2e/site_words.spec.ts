// 사이트 전체 훑기(항목 117 2절 표) PR 1 — 글·빈 자리. 화면에서 확인하는 것만(단추 이름 바꿈은 그 화면 시험이 새 이름으로 누름):
//   8  학생 › 모의고사·내신·실전특강 탭의 빈 자리: 입력 권한이면 그 입력 화면 링크 하나 · 열람은 글만
//   8  학생 정보 › 구분 카드 '실전특강 반 없음' 옆 [학생·반편성으로](수업 입력 권한만)
//   32 구분 카드: 관리 권한이 아니면 '입시 등록·끝내기는 학생 관리 권한' 한 줄
//   7  실전특강 평가 대시보드·학생 리포트 '반이 없습니다' 뒤 [실전특강 설정](설정 권한) / 요청 안내
//   11 입시 '옛 …' 글은 화면 기준 검사(tools/ui-check.mjs '옛·예전·(구)' 규칙)가 막는다
// 자료는 모두 가상.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const WS = "weiz";
const I: J = {};
const Y = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/site_words`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/${name}.png` }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const AREAS = "('class', 'admission', 'scores_mock', 'scores_naesin')";
const VW = "words-vw@test.kr";

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: I.owner, ws: WS, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const open = async (page: Page, path: string, email = "owner@test.kr") => { await prepare(page); await page.goto("/"); await loginAs(page, email); await page.goto(path); };
const calm = (page: Page) => expect(page.locator(".main .loading")).toHaveCount(0, { timeout: 15_000 });

test("준비: 기록이 하나도 없는 학생 · 반이 없는 실전특강 학기 · 열람 계정", async ({ request }) => {
  I.owner = await token(request, "owner@test.kr", "원장");
  sql(`update core.workspace_areas set ready = true where workspace_id = '${WS}' and area in ${AREAS}`);
  const cs = ((await call(request, "me")).centers as J[]).filter((c) => c.workspace_id === WS);
  I.빈 = (await call(request, "studentSave", { name: "빈자리가", center_id: cs[0].id, school_name: "가상중" })).id;
  await call(request, "classSetup", { kind: "course", name: "가상 빈반 과정" });
  const course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: course, name: "올해 학기", starts_on: `${Y}-01-01`, ends_on: `${Y}-12-31` });
  I.term = ((await call(request, "classMeta")).terms as J[])[0].id;
  await token(request, VW, "빈자리열람");
  await call(request, "userSave", { email: VW, status: "approved", memberships: [
    { workspace_id: WS, area: "students", role: "viewer", center_ids: null }, { workspace_id: WS, area: "class", role: "viewer", center_ids: null },
    { workspace_id: WS, area: "scores_weekly", role: "viewer", center_ids: null },
    { workspace_id: WS, area: "scores_mock", role: "viewer", center_ids: null }, { workspace_id: WS, area: "scores_naesin", role: "viewer", center_ids: null }] });
});

test("8 학생 탭 빈 자리: 입력 권한이면 입력 화면 링크(모의고사·내신·실전특강) · 열람은 글만", async ({ page, browser }) => {
  await open(page, `/#/${WS}/students/${I.빈}/mock`);
  await calm(page);
  const mock = page.getByTestId("stu-mock");
  await expect(mock).toContainText("아직 모의고사 기록이 없습니다.");
  await expect(mock.getByRole("link", { name: "모의고사 성적 입력으로" })).toHaveAttribute("href", new RegExp(`#/${WS}/mock$`));
  await shot(page, "01_학생_모의고사_빈자리");
  await page.goto(`/#/${WS}/students/${I.빈}/naesin`);
  await calm(page);
  await expect(page.getByTestId("stu-naesin").getByRole("link", { name: "내신 성적 입력으로" })).toHaveAttribute("href", new RegExp(`#/${WS}/naesin/input$`));
  await page.goto(`/#/${WS}/students/${I.빈}/class`);
  await calm(page);
  const go = page.locator(".main").getByRole("link", { name: "실전특강 학생·반편성으로" });
  await expect(go).toBeVisible();
  await shot(page, "02_학생_실전특강_빈자리");
  await go.click();
  await expect(page).toHaveURL(/\/class\/\d+\/roster/);
  await expect(page.locator(".side").getByRole("link", { name: "학생·반편성" })).toHaveAttribute("aria-current", "page");
  const p2 = await browser.newPage();
  await open(p2, `/#/${WS}/students/${I.빈}/mock`, VW);
  await calm(p2);
  await expect(p2.getByTestId("stu-mock")).toContainText("아직 모의고사 기록이 없습니다.");
  await expect(p2.getByTestId("stu-mock").getByRole("link")).toHaveCount(0);
  await p2.goto(`/#/${WS}/students/${I.빈}/class`);
  await calm(p2);
  await expect(p2.locator(".main")).toContainText("아직 실전특강 수강 기록이 없습니다.");
  await expect(p2.locator(".main").getByRole("link", { name: /반편성/ })).toHaveCount(0);
  await p2.close();
});

test("8·32 구분 카드: 반 없음 옆 [학생·반편성으로](수업 입력) · 관리 권한이 아니면 입시 등록이 누구 일인지 한 줄", async ({ page, browser }) => {
  await open(page, `/#/${WS}/students/${I.빈}`);
  await calm(page);
  const card = page.getByLabel("학생 구분");
  await expect(card.getByRole("link", { name: "학생·반편성으로" })).toBeVisible();
  await expect(card).not.toContainText("학생 관리 권한이 있는 분이 합니다");
  const p2 = await browser.newPage();
  await open(p2, `/#/${WS}/students/${I.빈}`, VW);
  await calm(p2);
  const c2 = p2.getByLabel("학생 구분");
  await expect(c2).toContainText("입시 등록·끝내기는 학생 관리 권한이 있는 분이 합니다.");
  await expect(c2.getByRole("button", { name: "입시 등록" })).toHaveCount(0);
  await expect(c2.getByRole("link", { name: "학생·반편성으로" })).toHaveCount(0);
  await shot(p2, "03_구분카드_열람");
  await p2.close();
});

test("7 실전특강 반이 없는 학기: 평가 대시보드·학생 리포트에 [실전특강 설정] 링크 · 열람은 요청 안내", async ({ page, browser }) => {
  await open(page, `/#/${WS}/class/${I.term}/dash`);
  const empty = page.locator(".main .empty");
  await expect(empty).toContainText("반이 없습니다.");
  await expect(empty.getByRole("link", { name: "실전특강 설정" })).toHaveAttribute("href", new RegExp(`#/${WS}/class/${I.term}/setup$`));
  await shot(page, "04_평가대시보드_반없음");
  await page.goto(`/#/${WS}/class/${I.term}/report`);
  await expect(page.locator(".main .empty").getByRole("link", { name: "실전특강 설정" })).toBeVisible();
  const p2 = await browser.newPage();
  await open(p2, `/#/${WS}/class/${I.term}/dash`, VW);
  await expect(p2.locator(".main .empty")).toContainText("반이 없습니다. 원장님께 요청하세요.");
  await expect(p2.locator(".main .empty").getByRole("link")).toHaveCount(0);
  await p2.close();
});

test("끝: 시험 DB 영역 다시 끄기", () => {
  sql(`update core.workspace_areas set ready = false where workspace_id = '${WS}' and area in ('admission', 'scores_mock', 'scores_naesin')`); // 실전특강(class)은 처음부터 켜져 있음(0004)
});
