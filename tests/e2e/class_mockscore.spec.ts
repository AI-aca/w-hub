// 실전특강 › 평가의 '이 학기에 들어가는 모의고사' 묶음(옛 왼쪽 [모의고사 점수] — 12-27 항목 209 로 평가 화면 안으로. 옛 주소도 이리로 온다): 이 학기에 이은 시험 목록 → 줄의 [점수 넣기]는 모의고사 › 성적 입력의 그 시험으로(새 입력 화면을 만들지 않음 — 원장님 12-19).
// 모의고사 입력 권한이 없는 선생님에게는 요청 글만, 이은 시험이 없으면 까닭과 갈 곳. 자료는 모두 가상. 사진은 SHOTS_DIR 아래 class_mockscore/.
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

test("준비: 학기 둘(하나는 이은 시험 없음) · 이은 가상 시험 둘 · 모의고사 권한이 없는 선생님", async ({ request }) => {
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
});

test("이은 시험 목록 → [점수 넣기] → 모의고사 성적 입력의 그 시험 · 점수를 넣고 돌아오면 '있음' · 이은 시험이 없는 학기", async ({ page }) => {
  await enter(page, "owner@test.kr", "원장", `class/${S.t1}/week`);
  await page.getByRole("navigation", { name: "실전특강 화면" }).getByRole("link", { name: "평가", exact: true }).click(LOAD);
  await expect(page.getByRole("navigation", { name: "실전특강 화면" }).getByRole("link", { name: "모의고사 점수" })).toHaveCount(0);
  const sec = page.getByRole("region", { name: "이 학기에 들어가는 모의고사" });
  await expect(sec).toBeVisible(LOAD);
  await expect(sec).toContainText("점수는 모의고사 › 성적 입력 한 곳에서 넣습니다.");
  await expect(sec.getByRole("link", { name: "종합성적" }).or(sec.locator("tbody a")).first()).toBeVisible();
  const rows = page.getByRole("table", { name: "학기 모의고사 점수 표" }).locator("tbody tr");
  await expect(rows).toHaveCount(2, LOAD);
  await expect(rows.nth(0)).toContainText("2026-10-10");
  await expect(rows.nth(0).locator("td").nth(4)).toHaveText("있음");
  await expect(rows.nth(1).locator("td").nth(3)).toHaveText("2명");
  await expect(rows.nth(1).locator("td").nth(4)).toHaveText("아직 없음");
  await expect(page.getByTestId("need-mock")).toHaveCount(0);
  await shot(page, 1, "모의고사_점수_목록");
  await rows.nth(1).getByRole("link", { name: "2회 점수 넣기" }).click();
  await expect(page).toHaveURL(new RegExp(`/mock/${S.aid}/input`));
  const cell = page.getByLabel("가상학생가 수학 1번");
  await cell.fill("33", LOAD);
  await cell.press("Tab");
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  await shot(page, 2, "성적_입력으로_감");
  await page.goto(`/#/weiz/class/${S.t1}/mockscore`);
  await page.reload();
  // 옛 주소: 평가 화면으로 바뀌고 그 묶음이 보이는 자리까지 굴러간다
  await expect(page).toHaveURL(new RegExp(`/class/${S.t1}/dash`), LOAD);
  await expect(rows.nth(1).locator("td").nth(4)).toHaveText("있음", LOAD);
  await expect(sec).toBeInViewport();
  await expect(sec).toBeFocused();
  await shot(page, 4, "옛_주소로_들어옴");
  await page.goto(`/#/weiz/class/${S.t2}/mockscore`);
  await expect(sec).toContainText("이 학기에 이은 모의고사가 없습니다. 평가·경보 기준에서 이을 시험을 고릅니다.", LOAD);
  await shot(page, 5, "이은_시험_없는_학기");
});

test("모의고사 권한이 없는 선생님: 목록은 보이고 [점수 넣기] 대신 요청 글", async ({ page }) => {
  await enter(page, "ms1@test.kr", "가상특강샘", `class/${S.t1}/mockscore`);
  await expect(page.getByTestId("need-mock")).toHaveText("모의고사 입력 권한이 필요합니다 — 관리에 요청", LOAD);
  await expect(page.getByRole("table", { name: "학기 모의고사 점수 표" }).locator("tbody tr")).toHaveCount(2, LOAD);
  await expect(page.locator(".main").getByRole("link", { name: /점수 넣기/ })).toHaveCount(0);
  await shot(page, 3, "권한_없는_선생님");
});
