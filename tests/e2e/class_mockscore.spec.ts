// 실전특강 › 평가 › [모의고사 점수] 탭(왼쪽 메뉴를 빼고 옮김 — 원장님 결정. 옛 총괄 묶음 다, 12-25): 이 과정 학년도의 모의고사 전부(어느 학기에서 봐도 같음 — 원장님 12-29) → 줄의 [점수 넣기]는 모의고사 › 성적 입력의 그 시험으로(새 입력 화면을 만들지 않음 — 원장님 12-19).
// 모의고사 입력 권한이 없는 선생님에게는 요청 글만, 학년도를 알 수 없으면 까닭과 할 일. 자료는 모두 가상. 사진은 SHOTS_DIR 아래 class_mockscore/.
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
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/class_mockscore`;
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

test("그 학년도 시험 전부 · 체크칸(넣기 · 빼기) · 학기가 끝난 뒤 시험은 들어갈 학기와 못 누르는 체크칸 → [점수 넣기] → 모의고사 성적 입력의 그 시험 · 점수를 넣고 돌아오면 '있음' · 다른 학기에서도 같은 목록 · 학년도를 모르면 까닭", async ({ page }) => {
  await enter(page, "owner@test.kr", "원장", `class/${S.t1}/week`);
  // 왼쪽에는 [모의고사 점수] 메뉴가 없고, 평가의 넷째 보기 탭이다. 들어가 있으면 왼쪽은 [평가]가 켜진다
  const nav = page.getByRole("navigation", { name: "실전특강 화면" });
  await expect(nav.getByRole("link", { name: /^평가/ })).toBeVisible(LOAD);
  await expect(nav.getByRole("link", { name: "모의고사 점수" })).toHaveCount(0);
  await nav.getByRole("link", { name: /^평가/ }).click(LOAD);
  await expect(page.getByRole("tablist", { name: "보기" }).getByRole("tab")).toHaveText(["반 명단", "합친 석차", "관리 대상", "모의고사 점수"], LOAD);
  await page.getByRole("tab", { name: "모의고사 점수" }).click(LOAD);
  await expect(page).toHaveURL(new RegExp(`/class/${S.t1}/mockscore$`));
  await expect(page.getByRole("tab", { name: "모의고사 점수" })).toHaveAttribute("aria-selected", "true", LOAD);
  await expect(page.getByRole("heading", { name: "평가", exact: true })).toBeVisible(LOAD);
  await expect(nav.getByRole("link", { name: /^평가/ })).toHaveClass(/(^| )on( |$)/);
  const rows = page.getByRole("table", { name: "모의고사 점수 표" }).locator("tbody tr");
  await expect(rows).toHaveCount(4, LOAD);
  const ticks = rows.getByRole("checkbox"), used = () => ticks.evaluateAll((xs) => xs.map((x) => (x as HTMLInputElement).checked)), rounds = () => rows.locator("td:nth-child(3)").allInnerTexts();
  expect(await rounds()).toEqual(["2026학년도 1회", "2026학년도 2회", "2026학년도 3회", "2026학년도 4회"]);
  expect(await used()).toEqual([true, true, false, true]);
  await expect(rows.nth(3).locator("td").nth(1)).toContainText("'가상 2학기' 평가에 들어갑니다(이 학기는 12월 31일까지)");
  // 한 칸에 한 가지: 체크칸 칸에는 글이 없고, 둘째 칸은 들어가는 학기 이름(체크하지 않은 줄만 -)
  expect((await rows.locator("td:nth-child(1)").allInnerTexts()).map((x) => x.trim())).toEqual(["", "", "", ""]);
  for (const [i, t] of ["가상 1학기", "가상 1학기", "-"].entries()) await expect(rows.nth(i).locator("td").nth(1)).toHaveText(t);
  await expect(rows.nth(3).locator("td").nth(1).locator("div").first()).toHaveText("가상 2학기");
  await expect(ticks.nth(3), "이 학기에서는 못 누름").toBeDisabled();
  await expect(ticks.nth(0)).toBeEnabled();
  await expect(rows.nth(0)).toContainText("2026-10-10");
  await expect(rows.nth(0).locator("td").nth(6)).toHaveText("있음");
  await expect(rows.nth(1).locator("td").nth(5)).toHaveText("2명");
  await expect(rows.nth(1).locator("td").nth(6)).toHaveText("아직 없음");
  await expect(rows.nth(2).locator("td").nth(6)).toHaveText("아직 없음");
  await expect(page.locator(".content")).not.toContainText(/이은|이을|잇기/);
  await expect(page.getByTestId("need-mock")).toHaveCount(0);
  await shot(page, 1, "모의고사_점수_목록");
  await rows.nth(1).getByRole("link", { name: "2026학년도 2회 점수 넣기" }).click();
  await expect(page).toHaveURL(new RegExp(`/mock/${S.aid}/input`));
  const cell = page.getByLabel("가상학생가 수학 1번");
  await cell.fill("33", LOAD);
  await cell.press("Tab");
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  await shot(page, 2, "성적_입력으로_감");
  await page.goto(`/#/weiz/class/${S.t1}/mockscore`);
  await page.reload();
  await expect(rows.nth(1).locator("td").nth(6)).toHaveText("있음", LOAD);
  await page.goto(`/#/weiz/class/${S.t2}/mockscore`);
  await expect(rows).toHaveCount(4, LOAD);
  await expect(rows.nth(3).locator("td").nth(1)).not.toContainText("들어갑니다", LOAD);
  await expect(rows.nth(3).locator("td").nth(1).locator("div").first()).toHaveText("가상 2학기");
  await expect(rows.nth(2).locator("td").nth(1)).toHaveText("-");
  await expect(ticks.nth(3), "들어가는 학기에서는 누를 수 있음").toBeEnabled();
  expect(await used(), "체크는 과정 것 — 어느 학기에서 봐도 같음").toEqual([true, true, false, true]);
  expect(await rounds()).toEqual(["2026학년도 1회", "2026학년도 2회", "2026학년도 3회", "2026학년도 4회"]);
  await expect(rows.nth(1).locator("td").nth(6)).toHaveText("있음");
  await shot(page, 4, "다른_학기에서도_같은_목록");
  // 평가·경보 기준의 두 카드(낱말)
  await page.goto(`/#/weiz/class/${S.t1}/rules`);
  const card = page.getByRole("table", { name: "평가에 넣는 모의고사 표" }), dlg = page.locator("dialog[open]").last();
  await expect(card.locator("tbody tr")).toHaveCount(4, LOAD);
  // 점수가 있는 시험은 묻고([취소]면 그대로), 점수가 없는 시험은 바로
  const one = card.getByLabel("2026학년도 1회 평가 · 리포트에 넣기"), three = card.getByLabel("2026학년도 3회 평가 · 리포트에 넣기");
  await one.click();
  await expect(dlg).toContainText("2026학년도 1회(가상 모의 1회)를 빼면 이 과정의 평가 · 관리 대상 · 학생 리포트가 이 시험 없이 다시 계산됩니다.");
  await shot(page, 6, "빼기_물음");
  await dlg.getByRole("button", { name: "취소" }).click();
  await expect(one).toBeChecked();
  await three.click();
  await expect(three).toBeEnabled(LOAD); await expect(three).toBeChecked();
  await three.click();
  await expect(three).toBeEnabled(LOAD); await expect(three).not.toBeChecked();
  await expect(page.locator("[data-card=report-periods]"), "리포트 묶음을 정하던 카드는 없음").toHaveCount(0);
  await expect(page.locator(".content")).not.toContainText(/이은|이을|잇기|풀기|리포트 기간/);
  await card.scrollIntoViewIfNeeded();
  await shot(page, 5, "평가경보_기준_모의고사_카드");
  // 과정 이름 앞의 숫자로 찾기 · 알 수 없으면 까닭
  await page.goto(`/#/weiz/class/${S.t3}/mockscore`);
  await expect(rows).toHaveCount(4, LOAD);
  await expect(rows.nth(3).locator("td").nth(1), "뒤 학기가 없는 과정").toContainText("들어갈 학기가 아직 없습니다(이 학기는 12월 31일까지)");
  await expect(ticks.nth(3)).toBeDisabled();
  await shot(page, 7, "들어갈_학기가_없음");
  await page.goto(`/#/weiz/class/${S.t4}/mockscore`);
  await expect(page.locator(".content")).toContainText("이 과정이 몇 학년도인지 알 수 없어 모의고사를 찾지 못했습니다.", LOAD);
});

test("모의고사 권한이 없는 선생님: 목록은 보이고 [점수 넣기] 대신 요청 글", async ({ page }) => {
  await enter(page, "ms1@test.kr", "가상특강샘", `class/${S.t1}/mockscore`);
  await expect(page.getByTestId("need-mock")).toHaveText("모의고사 입력 권한이 필요합니다 — 관리에 요청", LOAD);
  await expect(page.getByRole("table", { name: "모의고사 점수 표" }).locator("tbody tr")).toHaveCount(4, LOAD);
  await expect(page.locator(".main").getByRole("checkbox"), "체크는 관리 권한만").toHaveCount(0);
  expect((await page.getByRole("table", { name: "모의고사 점수 표" }).locator("tbody td:nth-child(1)").allInnerTexts()).every((x) => x === "넣음" || x === "안 넣음"), "빈칸이 없음").toBe(true);
  await expect(page.locator(".content")).not.toContainText("관리자에게 요청하세요");
  await expect(page.locator(".main").getByRole("link", { name: /점수 넣기/ })).toHaveCount(0);
  await shot(page, 3, "권한_없는_선생님");
});
