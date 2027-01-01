// 모의고사 권한(옛 사이트와 같게): 시험 만들기 · 설정 저장 · 칸 되돌리기는 입력 권한부터, 시험 삭제 · 엑셀 가져오기는 관리만.
// 세 계정(열람 · 입력 · 관리)이 같은 화면을 차례로 써 본다. 자료는 모두 가상. 사진은 SHOTS_DIR 아래 mock_roles/.
import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { loginAs, prepare, resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(resetDb);
type J = Record<string, any>; // deno-lint-ignore no-explicit-any
const S: J = {}, LOAD = { timeout: 20_000 };
const PR = 1073;
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/mock_roles`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
async function raw(rq: APIRequestContext, token: string, action: string, body: J = {}): Promise<J> {
  return await (await rq.post(API, { headers: { origin: WEB }, data: { action, token, ws: "weiz", ...body } })).json();
}
async function call(rq: APIRequestContext, token: string, action: string, body: J = {}): Promise<J> {
  const j = await raw(rq, token, action, body);
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function token(rq: APIRequestContext, email: string): Promise<string> {
  const credential = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await raw(rq, "", "login", { credential })).token;
}
async function shot(page: Page, name: string): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  await page.addStyleTag({ content: ".top .ws-switch,.top .chip.wsname{visibility:hidden}" });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/${name}.png` });
}
const nav = (p: Page) => p.getByRole("navigation", { name: "모의고사 화면" });
const saved = (p: Page) => expect(p.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
async function enter(page: Page, role: string, name: string, path: string): Promise<void> {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, `mr-${role}@test.kr`, name);
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible(LOAD);
  await page.goto(`/#/weiz/${path}`);
  await expect(nav(page)).toBeVisible(LOAD);
}

test("준비: 계정 셋과 가상 시험 하나(점수를 3 → 7 로 잘못 고친 칸)", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock'`);
  const o = S.owner = await token(request, "owner@test.kr");
  for (const [k, name] of [["viewer", "가상열람샘"], ["editor", "가상입력샘"], ["admin", "가상관리샘"]]) {
    await call(request, o, "userSave", { email: `mr-${k}@test.kr`, name, status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_mock", role: k }] });
  }
  const stu = (await call(request, o, "studentSave", { name: "가상권한이" })).id;
  S.e = (await call(request, o, "mockCreate", { school_year: 2026, round: 1, title: "가상 권한 모의" })).id;
  const g = await call(request, o, "mockGet", { id: S.e });
  await call(request, o, "mockConfigSave", { id: S.e, ver: g.exam.ver, revs: g.exam.revs, school_year: 2026, round: 1, title: g.exam.title, date: "2026-11-07", conv: g.exam.conv, memo: "", areas: g.exam.areas,
    in_mock_total: true, cutoffs: g.cutoffs, items: { math: [{ no: "1", area: g.exam.areas.math[0], max: 10 }], sci: [{ no: "1", area: g.exam.areas.sci[0], max: 10 }] } });
  await call(request, o, "mockTakerAdd", { id: S.e, student_ids: [stu] });
  const h = await call(request, o, "mockGet", { id: S.e });
  S.t = h.takers[0].id; S.i = h.items.math[0].id;
  await call(request, o, "mockCell", { id: S.e, attempt_id: S.t, item_id: S.i, value: 3, from: null });
  await call(request, o, "mockCell", { id: S.e, attempt_id: S.t, item_id: S.i, value: 7, from: 3 });
});

test("입력 권한: 설정 고치기 → 새로 고쳐도 그대로 · 칸 되돌리기 · 새 시험 만들기 · 삭제와 가져오기는 없음", async ({ page, request }) => {
  await enter(page, "editor", "가상입력샘", `mock/${S.e}/manage`);
  await expect(page.locator("main")).toContainText("가상 권한 모의", LOAD);
  await shot(page, "1_입력_시험목록");
  await expect(page.getByTestId("who-makes"), "목록에 시험이 있어도 누가 지우는지 보임").toHaveText("시험 삭제는 관리 권한이 있는 분이 합니다.");
  await prPhoto(page, PR, "list_editor_1707"); await prPhoto(page, PR, "list_editor_1280", 1280);
  await page.goto(`/#/weiz/mock/${S.e}/settings`);
  await page.waitForTimeout(800);
  await expect(page.getByRole("button", { name: "+ 커트라인" })).toBeVisible(LOAD);
  await expect(page.getByRole("button", { name: "시험 삭제", exact: true }), "누르면 거절되는 단추를 보이지 않음(삭제는 관리만)").toHaveCount(0);
  await shot(page, "2_입력_설정");
  await page.goto(`/#/weiz/mock/${S.e}/input`);
  await page.getByRole("button", { name: "바뀐 내역", exact: true }).click();
  const dr = page.locator("dialog.drawer[open]");
  await expect(dr.locator("tbody tr", { hasText: "3 → 7" })).toBeVisible(LOAD);
  await shot(page, "3_입력_바뀐내역");
  // 되돌리기
  await dr.locator("tbody tr", { hasText: "3 → 7" }).getByRole("button", { name: "되돌리기" }).click();
  await page.locator("dialog[open]").last().getByRole("button", { name: "되돌리기", exact: true }).click();
  await expect(page.locator("#toasts")).toContainText("되돌렸습니다");
  await page.reload();
  await expect(page.getByLabel("가상권한이 수학 1번")).toHaveValue("3", LOAD);
  // 설정: 배점을 고치고 새로 고쳐도 남음
  await page.goto("/#/weiz/mock");
  await nav(page).getByRole("link", { name: "모의고사 설정", exact: true }).click();
  await expect(page.locator("main h1")).toHaveText("모의고사 설정", LOAD);
  const max = page.getByLabel("수학 1번 배점");
  await max.fill("12"); await max.press("Tab");
  await saved(page);
  await page.reload();
  await expect(max).toHaveValue("12", LOAD);
  // 시험 목록: 설정은 있고 삭제 · 가져오기는 없음 → 새 시험
  await nav(page).getByRole("link", { name: "시험 목록", exact: true }).click();
  await expect(page.getByRole("link", { name: "2026학년도 1차 설정" })).toBeVisible(LOAD);
  await expect(page.getByRole("button", { name: "삭제", exact: true })).toHaveCount(0);
  await expect(page.locator(".mk-imp")).toHaveCount(0);
  await page.getByRole("button", { name: "+ 새 시험 만들기" }).click();
  await page.getByRole("dialog", { name: "새 시험 만들기" }).getByRole("button", { name: "만들기", exact: true }).click();
  await expect(page.locator("main h1")).toHaveText("모의고사 설정", LOAD);
  await expect(page.locator("#toasts")).toContainText("시험을 만들었습니다");
  await shot(page, "4_입력_새시험");
  // 서버도 같은 규칙
  const ed = await token(request, "mr-editor@test.kr"), g = await call(request, ed, "mockGet", { id: S.e });
  expect((await raw(request, ed, "mockDelete", { id: S.e, ver: g.exam.ver })).code).toBe("forbidden");
  expect((await raw(request, ed, "mockImportCheck", {})).code).toBe("forbidden");
});

test("열람 권한: 만들기 · 설정 · 바뀐 내역이 없고 서버도 거절", async ({ page, request }) => {
  await enter(page, "viewer", "가상열람샘", `mock/${S.e}/manage`);
  await expect(page.locator("main")).toContainText("가상 권한 모의", LOAD);
  await expect(page.getByRole("button", { name: "+ 새 시험 만들기" })).toHaveCount(0);
  await expect(nav(page).getByRole("link", { name: "모의고사 설정" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "2026학년도 1차 설정" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "바뀐 내역", exact: true })).toHaveCount(0);
  await shot(page, "5_열람_시험목록");
  await expect(page.getByTestId("who-makes"), "목록에 시험이 있어도 누가 만들고 지우는지 보임").toHaveText("보기 전용입니다. 시험은 입력 권한이 있는 분이 만들고, 삭제는 관리 권한이 있는 분이 합니다.");
  await prPhoto(page, PR, "list_viewer_1707"); await prPhoto(page, PR, "list_viewer_1280", 1280);
  const vw = await token(request, "mr-viewer@test.kr");
  for (const a of ["mockCreate", "mockConfigSave", "mockExamCell", "mockItemCell", "mockItemAdd", "mockItemDelete", "mockItemMove", "mockCutoffCell", "mockCutoffAdd", "mockCutoffDelete", "mockCutoffMove", "mockSetupPaste", "mockRevert", "mockDelete", "mockImport"]) {
    expect((await raw(request, vw, a, { id: S.e })).code, a).toBe("forbidden");
  }
});

test("관리 권한: 전과 같이 설정 · 가져오기 · 시험 삭제까지", async ({ page }) => {
  await enter(page, "admin", "가상관리샘", `mock/${S.e}/manage`);
  await expect(page.locator(".mk-imp")).toBeVisible(LOAD);
  await expect(page.getByRole("link", { name: "2026학년도 1차 설정" })).toBeVisible();
  await expect(page.getByRole("button", { name: "삭제", exact: true })).toHaveCount(2);
  await expect(page.getByTestId("who-makes")).toHaveCount(0);
  await shot(page, "6_관리_시험목록");
  await page.goto(`/#/weiz/mock/${S.e}/settings`);
  await expect(page.getByRole("button", { name: "시험 삭제", exact: true })).toBeVisible(LOAD);
});
