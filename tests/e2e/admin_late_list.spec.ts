// 관리의 목록이 지금 고른 조건 · 지금 자료와 맞는가(걷기 01-02): 바뀐 내역을 거르는 중에 조건 없는 주소로 감 · 같은 학생 확인에서 다른 원장이 먼저 정한 건을 누름.
//   자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdAnswers } from "./slow_kit";

test.describe.configure({ mode: "default", timeout: 120_000 });
const OWNER = "owner@test.kr", LOAD = { timeout: 30_000 }, S: J = {}, shot = shooter("admin_late_list");
const CA = "(select id from org.centers where workspace_id = 'weiz' and kind = 'current' order by sort, id limit 1)";
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
let call: (a: string, b?: J) => Promise<J>;
test.beforeAll(async ({ playwright }) => {
  resetDb();
  const rq = await playwright.request.newContext();
  S.owner = await token(rq, OWNER, "가상원장");
  await rq.dispose();
  sql(`insert into core.audit_log (workspace_id, area, email, action, detail) select 'weiz', 'students', '', '가상 기록 하나', jsonb_build_object('n', '가상하나' || g) from generate_series(1, 130) g;
    insert into core.audit_log (workspace_id, area, email, action, detail) select 'weiz', 'students', '', '가상 기록 둘', jsonb_build_object('n', '가상둘' || g) from generate_series(1, 3) g;
    insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${CA}, '가람중', '중');
    insert into assess.assessments (workspace_id, kind, school_year, center_id, semester, period, subject, legacy_ref)
      select 'weiz', 'naesin', y, ${CA}, 1, '중간', '수학', 'naesin.results:' || y from (values (2023), (2024), (2025)) v(y);
    insert into assess.attempts (assessment_id, center_id, taker_name, school_id, school_name_at, grade_at, score, source, legacy_ref)
      select a.id, a.center_id, v.n, s.id, s.name, v.g, 80, 'legacy', 'b' || v.i
      from (values (1, '라온', 2024, '중1'), (2, '라온', 2025, '중1'), (3, '사랑', 2023, '중2'), (4, '사랑', 2024, '중2')) v(i, n, y, g)
      join assess.assessments a on a.legacy_ref = 'naesin.results:' || v.y join org.schools s on s.workspace_id = 'weiz' and s.name = '가람중';
    insert into people.merge_queue (workspace_id, source, source_key, payload, candidates, reason)
      select 'weiz', 'naesin', 'grp:weiz|' || ${CA} || '|' || v.n || '|0|' || v.g, jsonb_build_object('kind', 'q_multi', 'rows', 1), '{}', 'r'
      from (values ('라온', 2024), ('라온', 2025), ('사랑', 2022), ('사랑', 2023)) v(n, g)`);
});
test.beforeEach(async ({ request, page }) => {
  call = (a, b = {}) => apiCall(request, a, b, S.owner, "weiz");
  await page.setViewportSize({ width: 1707, height: 897 });
});
/** 두 너비(1707 · 1280)로 찍는다 */
const both = async (p: Page, n: string) => {
  await shot(p, `${n}_1707`);
  await p.setViewportSize({ width: 1280, height: 720 });
  await shot(p, `${n}_1280`);
  await p.setViewportSize({ width: 1707, height: 897 });
};
const logs = (p: Page) => p.locator(".log-card tbody tr"), count = (p: Page) => p.getByTestId("log-count");

test("바뀐 내역: 거른 목록을 받는 중에 메뉴를 다시 누름 → 조건은 '전체'이고 줄도 전체", async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/admin/logs", 45_000);
  const kind = page.getByLabel("종류", { exact: true });
  await expect(count(page)).toContainText("100건", LOAD);
  const h = await holdAnswers(page, ["logList"]);
  await kind.selectOption("가상 기록 둘");
  await h.wait(1);
  await page.getByRole("link", { name: "바뀐 내역", exact: true }).first().click();
  await h.wait(2); // 조건 없는 목록을 새로 받는다
  await h.free();
  await expect(kind).toHaveValue("");
  await expect(count(page)).toContainText("100건", LOAD);
  await both(page, "1_바뀐내역");
  // 거꾸로: 전체를 받는 중에 [뒤로]로 거른 주소에 돌아옴
  await kind.selectOption("가상 기록 둘");
  await expect(logs(page)).toHaveCount(3, LOAD);
  const h2 = await holdAnswers(page, ["logList"]);
  await page.getByRole("link", { name: "바뀐 내역", exact: true }).first().click();
  await h2.wait(1);
  await page.goBack();
  await h2.wait(2);
  await h2.free();
  await expect(kind).toHaveValue("가상 기록 둘");
  await expect(logs(page)).toHaveCount(3, LOAD);
});

test("같은 학생 확인: 보고 있는 건을 다른 원장이 먼저 정함 → 두 번 정해지지 않고, 누구의 까닭인지 보이며 목록 · 수가 지금 것으로", async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/admin/merge", 45_000);
  const list = page.locator(".mq-list a"), love = list.filter({ hasText: "사랑" });
  await love.first().click(LOAD);
  await expect(page.locator(".mq-card h3")).toHaveText("사랑");
  const id = Number(new URLSearchParams(new URL(page.url()).hash.split("?")[1]).get("i"));
  const n0 = ((await call("mergeList", { source: "naesin", done: false })).items as J[]).length;
  await call("mergeDecide", { id, kind: "separate" });
  await page.locator(".mq-acts").getByRole("button", { name: /^다른 학생으로 두기/ }).click();
  await expect(page.locator(".mq-slot")).toHaveText(/^\s*사랑.* — 이미 고른 건입니다\. 목록을 다시 불러왔습니다\.\s*$/, LOAD);
  await expect(page.getByRole("tab", { name: /내신/ })).toContainText(`아직 안 정한 것 ${n0 - 1}건`);
  await expect(love).toHaveCount(1);
  await page.waitForTimeout(800); // 위 실패 띠는 0.3초 뒤에 뜬다
  await expect(page.getByText("다시 불러오세요"), "이미 다시 불러왔으니 또 시키지 않음").toHaveCount(0);
  expect(((await call("mergeList", { source: "naesin", done: false })).items as J[]).length, "한 번만 정해짐").toBe(n0 - 1);
  await both(page, "2_같은학생확인");
  // 새로 받은 목록에서 이어서 정할 수 있다
  await love.first().click();
  await page.locator(".mq-acts").getByRole("button", { name: /^다른 학생으로 두기/ }).click();
  await expect(page.getByRole("tab", { name: /내신/ })).toContainText(`아직 안 정한 것 ${n0 - 2}건`, LOAD);
});
