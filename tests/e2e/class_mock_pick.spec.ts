// 실전특강의 모의고사(원장님 12-31): 왼쪽 '모의고사 점수' 화면은 없고 옛 주소는 모의고사 › 성적 입력으로. 모의고사 표는 실전특강 설정 › 평가·경보 기준에만 있다(과정 학년도의 시험 가운데 과정 학생이 봤거나 아직 아무도 안 본 것, 어느 학기에서 봐도 같음). 어느 시험이 평가에 드는지는 셈으로 정하고 넣고 빼는 칸은 없다(원장님 12-31).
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

test("준비: 학기 둘 · 그 학년도 시험 넷(1학기 평가에 하나) · 과정 밖 학생만 본 시험 하나 · 다른 학년도 시험 하나 · 시험이 없는 과정 둘 · 모의고사 권한이 없는 선생님", async ({ request }) => {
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
  await call(request, "rosterAdd", { course_id: course, student_ids: ids });
  const other = (await call(request, "studentSave", { name: "가상과정밖" })).id;
  const c = (a: string, b: J) => call(request, a, b);
  // 손으로 잇지 않는다(link: false) — 학년도 · 기간 · 과정 학생의 점수로 저절로 드는지 본다
  await seedTermMock(c, { term_id: S.t1, link: false, school_year: 2026, round: 1, date: "2026-10-10", mathMax: 50, sciMax: 50, rows: ids.map((student_id, i) => ({ student_id, m: 40 - i, s: 30 + i })) });
  S.aid = (await seedTermMock(c, { term_id: S.t1, link: false, school_year: 2026, round: 2, date: "2026-11-14", mathMax: 50, sciMax: 50, rows: ids.map((student_id) => ({ student_id, m: null, s: null })) })).aid;
  const more = (school_year: number, round: number, date: string) => seedTermMock(c, { term_id: S.t1, school_year, round, date, mathMax: 50, sciMax: 50, rows: [], link: false });
  await more(2026, 3, "2026-12-12"); await more(2025, 1, "2025-10-11"); await more(2026, 4, "2027-02-06");
  await seedTermMock(c, { term_id: S.t1, link: false, school_year: 2026, round: 6, date: "2026-12-05", mathMax: 50, sciMax: 50, rows: [{ student_id: other, m: 30, s: 30 }] });
  // 과정의 학년도를 정한다: 그 학년도 시험이 표에 보인다
  await call(request, "setupCell", { kind: "course", id: course, field: "school_year", value: 2026, from: null });
  // 시험을 넣은 적이 없는 과정: 이름 앞의 네 자리 숫자가 학년도 · 숫자가 없으면 알 수 없음
  for (const [k, name] of [["t3", "2026 가상 이름과정"], ["t4", "가상 이름없음"]]) {
    await call(request, "classSetup", { kind: "course", name });
    const cid = (await call(request, "classMeta")).courses.find((x: J) => x.name === name).id;
    await call(request, "classSetup", { kind: "term", course_id: cid, name: `${name} 학기`, starts_on: "2026-09-01", ends_on: "2026-12-31" });
    S[k] = (await call(request, "classMeta")).terms.find((x: J) => x.course_id === cid).id;
  }
});

const table = (page: Page) => page.getByRole("table", { name: "평가에 드는 모의고사 표" });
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

test("평가·경보 기준: 과정 학생이 봤거나 아직 아무도 안 본 그 학년도 시험 · 과정 밖 학생만 본 시험은 없음 · 넣고 빼는 칸 없음 · 학기가 끝난 뒤 시험은 들어갈 학기 · 석차 기준은 점수가 있으면 물음 · 학년도를 모르면 까닭", async ({ page }) => {
  await enter(page, "owner@test.kr", "원장", rules(S.t1));
  const card = table(page), rows = card.locator("tbody tr"), dlg = page.locator("dialog[open]").last();
  const col = (n: number) => rows.locator(`td:nth-child(${n})`), ROUNDS = [1, 2, 3, 4].map((n) => `2026학년도 ${n}회`);
  await expect(rows).toHaveCount(4, LOAD);
  await expect(card.locator("thead th")).toHaveText(["모의고사 회차", "시험 이름", "시험 날", "응시", "점수 들어옴", "이 학기 평가", "석차 기준"]);
  await expect(col(1), "6회(과정 밖 학생만 봄)와 다른 학년도는 없음").toHaveText(ROUNDS);
  await expect(card.getByRole("checkbox")).toHaveCount(0);
  await expect(col(5)).toHaveText(["2명 중 2명", "아직 없음", "아직 없음", "아직 없음"]);
  await expect(col(6)).toHaveText(["1회", "점수를 넣으면 들어갑니다", "점수를 넣으면 들어갑니다", "'가상 2학기' 평가에 들어갑니다(이 학기는 12월 31일까지)"]);
  await expect(rows.nth(0)).toContainText("2026-10-10");
  await expect(rows.nth(1).locator("td").nth(3), "수강생 둘이 모두 봄").toHaveText("2명 중 2명");
  await expect(page.locator(".content")).not.toContainText(/이은|이을|잇기|풀기|리포트 기간|체크/);
  await expect(page.locator("[data-card=report-periods]"), "리포트 묶음을 정하던 카드는 없음").toHaveCount(0);
  // 석차 기준: 점수가 있는 시험은 묻고([취소]면 그대로), 점수가 없는 시험은 바로
  const one = card.getByLabel("2026학년도 1회 석차 기준"), three = card.getByLabel("2026학년도 3회 석차 기준");
  await one.selectOption("all");
  await expect(dlg).toContainText("2026학년도 1회(가상 모의 1회)의 석차 기준을 '특강 수강생' → '응시자 전체'로 바꾸면");
  await shot(page, 5, "석차_기준_물음");
  await dlg.getByRole("button", { name: "취소" }).click();
  await expect(one).toHaveValue("course");
  await three.selectOption("all");
  await expect(three).toBeEnabled(LOAD); await expect(three).toHaveValue("all");
  await card.scrollIntoViewIfNeeded();
  await shot(page, 4, "평가에_드는_모의고사");
  // 다른 학기에서도 같은 목록 · 같은 석차 기준, 평가에 드는 학기만 다름
  await page.goto(`/#/weiz/${rules(S.t2)}`);
  await expect(col(6).nth(3)).toHaveText("점수를 넣으면 들어갑니다", LOAD);
  await expect(col(6).nth(0)).toContainText("'가상 1학기' 평가에 들어갑니다");
  await expect(col(1)).toHaveText(ROUNDS);
  await expect(three).toHaveValue("all");
  // 과정 이름 앞의 숫자로 찾기 · 알 수 없으면 까닭
  await page.goto(`/#/weiz/${rules(S.t3)}`);
  await expect(col(6).last(), "뒤 학기가 없는 과정").toContainText("들어갈 학기가 아직 없습니다(이 학기는 12월 31일까지)", LOAD);
  await page.goto(`/#/weiz/${rules(S.t4)}`);
  await expect(page.locator(".content")).toContainText("이 과정이 몇 학년도인지 알 수 없어 모의고사를 찾지 못했습니다.", LOAD);
});

test("모의 종합 반영을 끈 시험: 과정 학생의 점수가 있어도 평가에 안 들고 까닭이 보임 · 다시 켜면 들어감", async ({ page, request }) => {
  const ids = ((await call(request, "rosterList", { course_id: (await call(request, "classMeta")).courses[0].id })).rows as J[]).map((r) => r.student_id);
  const aid = (await seedTermMock((a, b) => call(request, a, b), { term_id: S.t1, school_year: 2026, round: 5, date: "2026-12-19", mathMax: 50, sciMax: 50, rows: ids.map((student_id) => ({ student_id, m: 30, s: 30 })), link: false })).aid;
  sql(`update assess.assessments set in_mock_total = false where id = ${aid}`);
  await enter(page, "owner@test.kr", "원장", rules(S.t1));
  const row = table(page).locator("tbody tr", { hasText: "2026학년도 5회" });
  await expect(row.getByTestId("total-off")).toHaveText("모의 종합 반영을 끈 시험이라 안 들어감", LOAD);
  await expect(row.getByRole("combobox")).toHaveCount(0);
  sql(`update assess.assessments set in_mock_total = true where id = ${aid}`);
  await page.reload();
  await expect(row.locator("td").nth(5)).toHaveText("5회", LOAD);
});

test("그만둔 학생만 점수가 있는 시험: 평가의 회차에 들어 있고, 점수 칸은 '아직 없음'이 아니라 그만둔 학생 점수만 있다고 적음", async ({ page, request }) => {
  const course = (await call(request, "classMeta")).courses[0].id, rows = (await call(request, "rosterList", { course_id: course })).rows as J[], na = rows.find((r) => r.name === "가상학생나")!;
  await seedTermMock((a, b) => call(request, a, b), { term_id: S.t1, school_year: 2026, round: 7, date: "2026-12-26", mathMax: 50, sciMax: 50, rows: [{ student_id: na.student_id, m: 30, s: 30 }], link: false });
  await enter(page, "owner@test.kr", "원장", rules(S.t1));
  const row = table(page).locator("tbody tr", { hasText: "2026학년도 7회" }), cell = (n: number) => row.locator("td").nth(n);
  await expect(cell(4), "그만두기 전").toHaveText("1명 중 1명", LOAD);
  const no = await cell(5).innerText();
  expect(no).toMatch(/^\d+회$/);
  await call(request, "rosterSave", { course_id: course, student_id: na.student_id, field: "status", value: "left", status_on: "2026-12-28" });
  await page.reload();
  await expect(row.getByTestId("left-only")).toHaveText("그만둔 학생 점수만 있음", LOAD);
  await expect(cell(3), "지금 수강생 한 명은 이 시험을 안 봄").toHaveText("1명 중 0명");
  await expect(cell(5), "평가에서는 그대로 한 회차").toHaveText(no);
  await expect(table(page).locator("tbody tr", { hasText: "2026학년도 3회" }).locator("td").nth(4), "아무도 점수가 없는 시험").toHaveText("아직 없음");
  await row.scrollIntoViewIfNeeded();
  await shot(page, 6, "그만둔_학생_점수만");
  await page.setViewportSize({ width: 1280, height: 800 }); await page.waitForTimeout(300); await row.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/06_그만둔_학생_점수만_1280.png` });
});
