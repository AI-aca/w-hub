// 이름이 같은 학생을 학생 · 입시(생기부 · 자소서 · 면접 · 지원·합격) · 홈 · 변경 기록에서도 같은 글로 가른다(첫째도 '(1)', 학교가 다르면 학교 — 모의고사 · 내신과 같은 규칙).
//   찾기는 새 꼴('이름 (2)') · 옛 꼴('이름1') · 이름만. 저장된 동명 번호는 바꾸지 않는다. 자료는 모두 지어낸 가상 자료. 사진은 SHOTS_DIR 아래 same_name_menus/.
import { execFileSync } from "node:child_process";
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";

const expect = base.configure({ timeout: 25_000 }), OPEN = { timeout: 60_000 };
test.describe.configure({ timeout: 150_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 20_000 });
const S: J = {}, shot = shooter("same_name_menus"), OWNER = "owner@test.kr", YR = 2028, db = testDb({ max: 1 });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (a: string, b: J = {}, ws = "weiz"): Promise<J> => apiCall(S.rq, a, b, S.T, ws);
const SHOWN = ["쌍둥이 (1)", "쌍둥이 (2)", "학교쌍 (가상가중)", "학교쌍 (가상나중)", "홀로가상"];

test.beforeAll(async () => {
  test.setTimeout(150_000);
  resetDb();
  sql("update core.workspace_areas set ready = true where area in ('admission', 'students')");
  S.rq = await rqNew.newContext();
  S.T = await token(S.rq, OWNER, "원장");
  for (const ws of ["weiz", "yonsei"]) {
    S[ws] = [];
    for (const [name, name_no, school_name] of [["쌍둥이", 0, "가상가중"], ["쌍둥이", 1, "가상가중"], ["학교쌍", 0, "가상가중"], ["학교쌍", 0, "가상나중"], ["홀로가상", 0, "가상가중"]]) {
      const id = (await call("studentSave", { name, name_no, school_name }, ws)).id;
      S[ws].push(id);
      await call("studentTrackSave", { student_id: id, school_year: YR }, ws);
      const t = (await db`select id::int as id from people.student_tracks where student_id = ${id}`)[0].id;
      await db`insert into admission.profiles (track_id) values (${t}) on conflict (track_id) do nothing`;
      await db`insert into admission.targets (track_id, school_name) values (${t}, ${ws === "weiz" ? "가상칸과학고" : "가상칸국제고"}) on conflict do nothing`;
    }
  }
});
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });
/** 표가 뜬 뒤 사진을 찍고, 다섯 학생이 그 글로 보이는지 */
async function names(page: Page, name: string): Promise<void> {
  await expect(page.locator(".content")).toContainText("홀로가상", OPEN);
  await shot(page, name);
  for (const n of SHOWN) await expect(page.locator(".content").getByText(n, { exact: true }).first(), n).toBeVisible();
}

test("학생 목록: 같은 글 · 새 꼴과 옛 꼴로 찾기", async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/students", 60_000);
  await names(page, "1_학생목록");
  const box = page.getByRole("searchbox").or(page.getByPlaceholder(/이름/)).first(), rows = page.locator(".content tbody tr");
  for (const [q, n] of [["쌍둥이 (2)", "쌍둥이 (2)"], ["쌍둥이1", "쌍둥이 (2)"], ["학교쌍 (가상나중)", "학교쌍 (가상나중)"]]) { // 옛 꼴의 1 = 저장된 번호 1 = 둘째
    await box.fill(q); await expect(rows).toHaveCount(1); await expect(rows).toContainText(n);
  }
  await box.fill("쌍둥이"); await expect(rows).toHaveCount(2);
});

for (const [ws, k] of [["weiz", "A"], ["yonsei", "B"]]) test(`입시 네 목록(작업공간 ${k}): 같은 글`, async ({ page }) => {
  await openAs(page, OWNER, `/#/${ws}/record`, 60_000);
  await names(page, `2_${k}_생기부`);
  for (const [m, n] of [["essay", "자소서"], ["interview", "면접"], ["apply", "지원합격"]]) { await page.goto(`/#/${ws}/${m}${ws === "weiz" && m !== "essay" ? "?kind=sci" : ""}`); await names(page, `2_${k}_${n}`); }
});

test("홈 · 변경 기록: 같은 글", async ({ page }) => {
  await call("studentSave", { ...(await call("studentGet", { id: S.weiz[1] })).student, memo: "가상 메모" });
  await openAs(page, OWNER, "/#/weiz/home", 60_000);
  await expect(page.locator(".content")).toContainText("쌍둥이", OPEN);
  await shot(page, "3_홈");
  await expect(page.locator(".content")).toContainText("쌍둥이 (2)");
  await page.goto("/#/weiz/admin/logs");
  await expect(page.locator(".content")).toContainText("쌍둥이", OPEN);
  await shot(page, "4_변경기록");
  await expect(page.locator(".content")).toContainText("쌍둥이 (2)");
});
