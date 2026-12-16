// 항목 117 PR4: 작업공간 B 의 이미 있는 학생을 외고·국제고 입시에 넣는 길 — 학생 화면 [학생 정보] 탭의 '외고·국제고 입시' 카드.
//   [입시 등록] 창 = 입시 학년도 + 입시 칸(지원학교·담당 강사·학급·참고용, #207 과 같은 칸) → 입시 목록·서버 값에 그대로.
//   이미 등록한 학년도는 다시 넣지 않음 · 끝냄·다시 관리 · 입시 입력 권한이 없으면 칸 대신 안내 · 학생 관리 권한이 없으면 단추 대신 안내 ·
//   미등록 학생의 입시 탭 안내가 이 카드를 가리킴. 자료는 모두 지어낸 가상 자료. 사진은 SHOTS_DIR 아래 stu_foreign_reg/.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/stu_foreign_reg`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
type J = Record<string, unknown>;
const S: Record<string, string> = {};
const SCH = "가상카드외고";
/** 입시 학년도(가상): 고르기에 늘 있는 값 = 올해 학년도(3월 기준, 한국 시간) + 2 */
const AY = (() => { const p = new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric", month: "numeric" }).formatToParts(new Date()); const y = Number(p.find((x) => x.type === "year")!.value); return String((Number(p.find((x) => x.type === "month")!.value) >= 3 ? y : y - 1) + 2); })();

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}, ws = "yonsei", tk = S.owner): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function open(page: Page, email: string, path: string, width = 1440) {
  await page.setViewportSize({ width, height: 900 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(path);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
}
const card = (page: Page) => page.getByTestId("stu-foreign-reg");
/** 입시 목록에서 그 학생의 등록 줄(서버 값) */
async function admRow(rq: APIRequestContext, name: string): Promise<J | undefined> {
  const rows = (await call(rq, "admList", { school_year: Number(AY), include_done: true })).rows as J[];
  return rows.find((x) => String(x.name) === name);
}

test("준비: 입시 영역 켜기(시험 DB 만) · 작업공간 B 가상 학생 셋 · 계정 둘", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where area = 'admission' and workspace_id = 'yonsei'`);
  S.owner = await token(request, "owner@test.kr", "원장");
  const cid = ((await call(request, "me")).centers as { workspace_id: string; id: number }[]).find((c) => c.workspace_id === "yonsei")!.id;
  for (const [k, n] of [["a", "가상카드갑"], ["b", "가상카드을"], ["c", "가상카드병"]]) {
    S[k] = String((await call(request, "studentSave", { name: n, center_id: cid, school_name: "가상중학교" })).id);
  }
  // 학생 관리 + 입시 열람(입시 칸 못 넣음) · 학생 입력만(입시 등록 못 함)
  await call(request, "userSave", { email: "freg-sa@test.kr", status: "approved", memberships: [
    { workspace_id: "yonsei", area: "students", role: "admin", center_ids: null }, { workspace_id: "yonsei", area: "admission", role: "viewer", center_ids: null }] });
  await call(request, "userSave", { email: "freg-ed@test.kr", status: "approved", memberships: [
    { workspace_id: "yonsei", area: "students", role: "editor", center_ids: null }, { workspace_id: "yonsei", area: "admission", role: "editor", center_ids: null }] });
});

test("미등록 학생: 카드에 '등록되지 않았습니다' · [생기부] 탭 안내가 이 카드를 가리킴", async ({ page }) => {
  await open(page, "owner@test.kr", `/#/yonsei/students/${S.a}`);
  await expect(card(page)).toContainText("외고·국제고 입시에 등록되지 않았습니다.");
  await expect(card(page).getByRole("button", { name: "입시 등록" })).toBeVisible();
  await shot(page, "미등록_카드_1440");
  await page.getByRole("tab", { name: /생기부/ }).click();
  await expect(page.getByTestId("stu-adm-none")).toContainText("[학생 정보] 탭의 '외고·국제고 입시' 카드(학생 관리 권한)에서 합니다.");
});

test("[입시 등록] 창: 학년도 + 지원학교·담당 강사·학급 → 카드 '관리 중' · 입시 목록·서버 값에 그대로", async ({ page, request }) => {
  await open(page, "owner@test.kr", `/#/yonsei/students/${S.a}`);
  await card(page).getByRole("button", { name: "입시 등록" }).click();
  const dlg = page.getByRole("dialog", { name: "입시 등록" });
  await dlg.getByLabel("외고·국제고 입시 학년도").selectOption(AY);
  const box = dlg.getByRole("group", { name: "입시 정보" });
  await box.getByLabel("지원학교").fill(SCH);
  await box.getByLabel("담당 강사").fill("가상강사");
  await box.getByLabel("학급").selectOption("B반");
  await shot(page, "등록창_1440");
  await dlg.getByRole("button", { name: "입시 등록" }).click();
  await expect(dlg).toHaveCount(0, { timeout: 15_000 });
  await expect(card(page)).toContainText(`입시 ${AY}학년도`);
  await expect(card(page)).toContainText("관리 중");
  await expect(card(page).getByRole("button", { name: "다른 학년도 입시 등록" })).toBeVisible();
  await shot(page, "등록뒤_카드_1440");
  const r = await admRow(request, "가상카드갑");
  expect(r, "입시 목록에 있음").toBeTruthy();
  expect([r!.target_school, r!.teacher_name, r!.class_group, r!.is_reference]).toEqual([SCH, "가상강사", "B반", false]);
  // 작업공간 B 입시 화면(자소서) 목록에도 보임
  await page.goto("/#/yonsei/essay");
  await expect(page.locator(".content table.t tbody tr").filter({ hasText: "가상카드갑" })).toHaveCount(1, { timeout: 15_000 });
});

test("같은 학년도는 다시 넣지 않음(창이 다른 학년도를 처음 값으로 · 같은 학년도를 고르면 까닭) · 끝냄 · 다시 관리", async ({ page, request }) => {
  await open(page, "owner@test.kr", `/#/yonsei/students/${S.a}`);
  await card(page).getByRole("button", { name: "다른 학년도 입시 등록" }).click();
  const dlg = page.getByRole("dialog", { name: "입시 등록" });
  const sel = dlg.getByLabel("외고·국제고 입시 학년도");
  await expect(sel).not.toHaveValue(AY);
  await sel.selectOption(AY);
  await dlg.getByRole("button", { name: "입시 등록" }).click();
  await expect(dlg.getByRole("alert")).toContainText(`이미 입시 ${AY}학년도에 등록되어 있습니다.`);
  await dlg.getByRole("button", { name: "취소" }).click();
  await expect(dlg).toHaveCount(0);
  await card(page).getByRole("button", { name: "끝냄" }).click();
  await expect(card(page)).toContainText("끝냄", { timeout: 15_000 });
  await expect(card(page).getByRole("button", { name: "다시 관리" })).toBeVisible();
  expect(((await call(request, "studentGet", { id: S.a })).adm_regs as J[]).map((g) => [g.school_year, g.status])).toEqual([[Number(AY), "done"]]);
  await card(page).getByRole("button", { name: "다시 관리" }).click();
  await expect(card(page).getByRole("button", { name: "끝냄" })).toBeVisible({ timeout: 15_000 });
});

test("학생 관리 권한 + 입시 열람: 창에 입시 칸 대신 안내 · 학년도만으로 등록됨", async ({ page, request }) => {
  await open(page, "freg-sa@test.kr", `/#/yonsei/students/${S.b}`);
  await card(page).getByRole("button", { name: "입시 등록" }).click();
  const dlg = page.getByRole("dialog", { name: "입시 등록" });
  await expect(dlg.getByRole("group", { name: "입시 정보" })).toHaveCount(0);
  await expect(dlg).toContainText("입시 입력 권한이 있는 선생님이");
  await dlg.getByLabel("외고·국제고 입시 학년도").selectOption(AY);
  await dlg.getByRole("button", { name: "입시 등록" }).click();
  await expect(dlg).toHaveCount(0, { timeout: 15_000 });
  await expect(card(page)).toContainText(`입시 ${AY}학년도`);
  expect(await admRow(request, "가상카드을"), "입시 목록에 있음").toBeTruthy();
});

test("학생 입력 권한만: 카드는 보이되 [입시 등록] 단추 대신 안내 · 휴대폰 너비에서 카드가 넘치지 않음", async ({ page }) => {
  await open(page, "freg-ed@test.kr", `/#/yonsei/students/${S.c}`, 390);
  await expect(card(page)).toContainText("외고·국제고 입시에 등록되지 않았습니다.");
  await expect(card(page).getByRole("button", { name: /입시 등록/ })).toHaveCount(0);
  await expect(card(page)).toContainText("입시 등록·끝내기는 학생 관리 권한이 있는 분이 합니다.");
  const over = await card(page).evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(over, "카드 가로 넘침 없음").toBeLessThanOrEqual(1);
  await shot(page, "입력권한_카드_390");
});
