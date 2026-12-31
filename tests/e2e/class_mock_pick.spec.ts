// 실전특강의 모의고사(원장님 12-31): 왼쪽 '모의고사 점수' 화면은 없고 옛 주소는 모의고사 › 성적 입력으로. 시험을 고르는 표는 실전특강 설정 › 평가·경보 기준에만 있다(과정 학년도의 시험 전부, 어느 학기에서 봐도 같음 — 원장님 12-29).
// 학년도를 알 수 없으면 까닭과 할 일. 자료는 모두 가상. 사진은 SHOTS_DIR 아래 class_mock_pick/.
import { mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";
import { seedTermMock } from "./term_mock_seed";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
type J = Record<string, any>; // deno-lint-ignore no-explicit-any
const S: J = {};
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/class_mock_pick`;
const LOAD = { timeout: 20_000 };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
/** 사진: 1707 x 897, 왼쪽 위 번호. 위 띠(작업공간 · 계정 이름)는 가린다. 번호는 열린 창 위에도 보이게 창 안에도 붙인다 */
async function shot(page: Page, no: number, name: string): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  await page.setViewportSize({ width: 1707, height: 897 });
  const tag = `content:"${no}";position:fixed;left:8px;top:8px;z-index:99999;background:#c00;color:#fff;font:700 22px/34px sans-serif;width:34px;text-align:center;border-radius:17px`;
  await page.addStyleTag({ content: `.top .ws-switch,.top .chip.wsname{visibility:hidden}.paper-org{visibility:hidden}body::after{${tag}}` });
  await page.mouse.move(1, 1);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/${String(no).padStart(2, "0")}_${name}.png` });
}
async function enter(page: Page, email: string, name: string, path: string): Promise<void> {
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.goto("/");
  await loginAs(page, email, name);
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible(LOAD);
  await page.goto(`/#/weiz/${path}`);
}

test("준비: 학기 둘 · 그 학년도 시험 셋(1학기 평가에 둘) · 다른 학년도 시험 하나 · 시험이 없는 과정 둘 · 모의고사 권한이 없는 선생님", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly', 'scores_mock')`);
  S.owner = await token(request, "owner@test.kr");
  await call(request, "userSave", { email: "ms1@test.kr", name: "가상특강샘", status: "approved", memberships: ["class", "scores_weekly"].map((a) => ({ workspace_id: "weiz", area: a, role: "editor" })) });
  await call(request, "classSetup", { kind: "course", name: "가상 점수과정" });
  const course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: course, name: "가상 1학기", starts_on: "2026-09-01", ends_on: "2026-12-31" });
  await call(request, "classSetup", { kind: "term", course_id: course, name: "가상 2학기", starts_on: "2027-01-01", ends_on: "2027-03-31" });
  const m = await call(request, "classMeta"), term = (n: string) => m.terms.find((x: J) => x.name === n).id;
  S.t1 = term("가상 1학기"); S.t2 = term("가상 2학기");
  const ids: string[] = [];
  for (const name of ["가상학생가", "가상학생나"]) ids.push((await call(request, "studentSave", { name })).id);
  const c = (a: string, b: J) => call(request, a, b);
  await seedTermMock(c, { term_id: S.t1, school_year: 2026, round: 1, date: "2026-10-10", mathMax: 50, sciMax: 50, rows: ids.map((student_id, i) => ({ student_id, m: 40 - i, s: 30 + i })) });
  S.aid = (await seedTermMock(c, { term_id: S.t1, school_year: 2026, round: 2, date: "2026-11-14", mathMax: 50, sciMax: 50, rows: ids.map((student_id) => ({ student_id, m: null, s: null })) })).aid;
  const more = (school_year: number, round: number, date: string) => seedTermMock(c, { term_id: S.t1, school_year, round, date, mathMax: 50, sciMax: 50, rows: [], link: false });
  S.m3 = (await more(2026, 3, "2026-12-12")).aid; await more(2025, 1, "2025-10-11"); await more(2026, 4, "2027-02-06");
  // 과정의 학년도를 정한다: 그 학년도 시험이 모두 체크된 채 들어온다. 3회는 관리 권한이 빼 둔 것(지금 [1차]와 같은 꼴)
  await call(request, "setupCell", { kind: "course", id: course, field: "school_year", value: 2026, from: null });
  await call(request, "termMockDelete", { term_id: S.t1, assessment_id: S.m3, ver: 0 });
  // 시험을 넣은 적이 없는 과정: 이름 앞의 네 자리 숫자가 학년도 · 숫자가 없으면 알 수 없음
  for (const [k, name] of [["t3", "2026 가상 이름과정"], ["t4", "가상 이름없음"]]) {
    await call(request, "classSetup", { kind: "course", name });
    const cid = (await call(request, "classMeta")).courses.find((x: J) => x.name === name).id;
    await call(request, "classSetup", { kind: "term", course_id: cid, name: `${name} 학기`, starts_on: "2026-09-01", ends_on: "2026-12-31" });
    S[k] = (await call(request, "classMeta")).terms.find((x: J) => x.course_id === cid).id;
  }
});

const table = (page: Page) => page.getByRole("table", { name: "평가에 넣는 모의고사 표" });
const rules = (t: number) => `class/${t}/rules`;

test("왼쪽에 '모의고사 점수'가 없음 · 옛 주소는 모의고사 › 성적 입력으로(원장 · 모의고사 권한이 없는 선생님은 까닭)", async ({ page }) => {
  await enter(page, "owner@test.kr", "원장", `class/${S.t1}/week`);
  const side = page.getByRole("navigation", { name: "실전특강 화면" });
  await expect(side.getByRole("link", { name: "주간 기록" })).toBeVisible(LOAD);
  await expect(side.getByRole("link", { name: /모의고사/ })).toHaveCount(0);
  await shot(page, 1, "왼쪽_목록");
  await page.goto(`/#/weiz/class/${S.t1}/mockscore`);
  await expect(page).toHaveURL(/#\/weiz\/mock\/\d+\/input/, LOAD);
  await expect(page.getByRole("heading", { name: "성적 입력" })).toBeVisible(LOAD);
  await shot(page, 2, "옛_주소는_성적_입력으로");
  // [뒤로] 를 눌러도 없앤 주소에 갇히지 않음
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/class/${S.t1}/week`), LOAD);
});

test("모의고사 권한이 없는 선생님: 옛 주소를 열면 까닭이 보이고 빈 화면이 아님", async ({ page }) => {
  await enter(page, "ms1@test.kr", "가상특강샘", `class/${S.t1}/mockscore`);
  await expect(page.locator("main")).toContainText(/권한/, LOAD);
  await expect(page.getByRole("navigation", { name: "메뉴" }).getByRole("link", { name: "실전특강" })).toBeVisible();
  await shot(page, 3, "권한_없는_선생님");
});

test("평가·경보 기준: 그 학년도 시험 전부 · 넣기 체크(점수가 있으면 물음) · 학기가 끝난 뒤 시험은 들어갈 학기 · 다른 학기에서도 같은 목록 · 학년도를 모르면 까닭", async ({ page }) => {
  await enter(page, "owner@test.kr", "원장", rules(S.t1));
  const card = table(page), rows = card.locator("tbody tr"), ticks = rows.getByRole("checkbox"), dlg = page.locator("dialog[open]").last();
  const used = () => ticks.evaluateAll((xs) => xs.map((x) => (x as HTMLInputElement).checked)), rounds = () => rows.locator("td:nth-child(2)").allInnerTexts();
  await expect(rows).toHaveCount(4, LOAD);
  await expect(card.locator("thead th")).toHaveText(["평가 · 리포트에 넣기", "모의고사 회차", "시험 이름", "시험 날", "응시", "점수", "석차 기준"]);
  expect(await rounds()).toEqual(["2026학년도 1회", "2026학년도 2회", "2026학년도 3회", "2026학년도 4회"]);
  expect(await used()).toEqual([true, true, false, true]);
  await expect(rows.nth(3).locator("td").first()).toContainText("'가상 2학기' 평가에 들어갑니다(이 학기는 12월 31일까지)");
  await expect(ticks.nth(3), "이 학기에서는 못 누름").toBeDisabled();
  await expect(rows.nth(0)).toContainText("2026-10-10");
  await expect(rows.nth(0).locator("td").nth(5)).toHaveText("있음");
  await expect(rows.nth(1).locator("td").nth(4)).toHaveText("2명");
  await expect(rows.nth(1).locator("td").nth(5)).toHaveText("아직 없음");
  await expect(page.locator(".content")).not.toContainText(/이은|이을|잇기|풀기|리포트 기간/);
  // 점수가 있는 시험은 묻고([취소]면 그대로), 점수가 없는 시험은 바로
  const one = card.getByLabel("2026학년도 1회 평가 · 리포트에 넣기"), three = card.getByLabel("2026학년도 3회 평가 · 리포트에 넣기");
  await one.click();
  await expect(dlg).toContainText("2026학년도 1회(가상 모의 1회)를 빼면 이 과정의 평가 · 관리 대상 · 학생 리포트가 이 시험 없이 다시 계산됩니다.");
  await shot(page, 5, "빼기_물음");
  await dlg.getByRole("button", { name: "취소" }).click();
  await expect(one).toBeChecked();
  await three.click();
  await expect(three).toBeEnabled(LOAD); await expect(three).toBeChecked();
  await three.click();
  await expect(three).toBeEnabled(LOAD); await expect(three).not.toBeChecked();
  await expect(page.locator("[data-card=report-periods]"), "리포트 묶음을 정하던 카드는 없음").toHaveCount(0);
  await card.scrollIntoViewIfNeeded();
  await shot(page, 4, "평가에_넣는_모의고사");
  // 다른 학기에서도 같은 목록 · 같은 체크
  await page.goto(`/#/weiz/${rules(S.t2)}`);
  await expect(rows.nth(3).locator("td").first()).not.toContainText("들어갑니다", LOAD);
  // 이 학기가 시작하기 전에 본 시험은 그날이 든 학기 것(원장님 12-31 — 평가의 모의고사는 그 학기 기간 안에 본 것만)
  await expect(rows.nth(0).locator("td").first()).toContainText("'가상 1학기' 평가에 들어갑니다(이 학기는 1월 1일부터)");
  await expect(ticks.nth(3), "들어가는 학기에서는 누를 수 있음").toBeEnabled();
  expect(await used(), "체크는 과정 것").toEqual([true, true, false, true]);
  expect(await rounds()).toEqual(["2026학년도 1회", "2026학년도 2회", "2026학년도 3회", "2026학년도 4회"]);
  // 과정 이름 앞의 숫자로 찾기 · 알 수 없으면 까닭
  await page.goto(`/#/weiz/${rules(S.t3)}`);
  await expect(rows.nth(3).locator("td").first(), "뒤 학기가 없는 과정").toContainText("들어갈 학기가 아직 없습니다(이 학기는 12월 31일까지)", LOAD);
  await expect(ticks.nth(3)).toBeDisabled();
  await page.goto(`/#/weiz/${rules(S.t4)}`);
  await expect(page.locator(".content")).toContainText("이 과정이 몇 학년도인지 알 수 없어 모의고사를 찾지 못했습니다.", LOAD);
});

test("모의 종합 반영을 끈 시험: 체크되지 않은 채 보이고 체크칸 옆에 넣을 수 있다고 적힘 · 체크하면 들어감", async ({ page, request }) => {
  const aid = (await seedTermMock((a, b) => call(request, a, b), { term_id: S.t1, school_year: 2026, round: 5, date: "2026-12-19", mathMax: 50, sciMax: 50, rows: [], link: false })).aid;
  sql(`update assess.assessments set in_mock_total = false where id = ${aid}`);
  await enter(page, "owner@test.kr", "원장", rules(S.t1));
  const row = table(page).locator("tbody tr", { hasText: "2026학년도 5회" }), tick = row.getByRole("checkbox");
  await expect(row.getByTestId("total-off")).toContainText("모의 종합 반영을 끈 시험 — 체크하면 넣을 수 있습니다", LOAD);
  await expect(tick).not.toBeChecked();
  await tick.click(); // 점수가 없는 시험이라 묻지 않고 바로 저장
  await expect(tick).toBeEnabled(LOAD); await expect(tick).toBeChecked();
  await expect(row.getByTestId("total-off")).toHaveCount(0);
});
