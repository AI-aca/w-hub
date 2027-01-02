// 관리의 목록이 지금 고른 조건 · 지금 자료와 맞는가(걷기 01-02): 바뀐 내역을 거르는 중에 조건 없는 주소로 감 · 같은 학생 확인에서 다른 원장이 먼저 정한 건을 누름 · 두 화면 모두 다른 메뉴에 다녀오면 새로 받음(고른 것은 그대로).
//   자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdAnswers } from "./slow_kit";
import { API } from "./urls";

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
    insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${CA}, '가람중', '중'), ('weiz', ${CA}, '다솜고', '고');
    insert into assess.assessments (workspace_id, kind, school_year, center_id, semester, period, subject, legacy_ref)
      select 'weiz', 'naesin', y, ${CA}, 1, '중간', '수학', 'naesin.results:' || y from (values (2023), (2024), (2025)) v(y);
    insert into assess.attempts (assessment_id, center_id, taker_name, school_id, school_name_at, grade_at, score, source, legacy_ref)
      select a.id, a.center_id, v.n, s.id, s.name, v.g, 80, 'legacy', 'b' || v.i
      from (values (1, '라온', 2024, '중1'), (2, '라온', 2025, '중1'), (3, '사랑', 2023, '중2'), (4, '사랑', 2024, '중2'), (5, '나래', 2025, '중3'), (6, '나래', 2025, '고1')) v(i, n, y, g)
      join assess.assessments a on a.legacy_ref = 'naesin.results:' || v.y join org.schools s on s.workspace_id = 'weiz' and s.name = case when v.g = '고1' then '다솜고' else '가람중' end;
    insert into people.merge_queue (workspace_id, source, source_key, payload, candidates, reason)
      select 'weiz', 'naesin', 'grp:weiz|' || ${CA} || '|' || v.n || '|0|' || v.g, jsonb_build_object('kind', 'q_multi', 'rows', 1), '{}', 'r'
      from (values ('라온', 2024), ('라온', 2025), ('사랑', 2022), ('사랑', 2023), ('나래', 2022), ('나래', 2023)) v(n, g)`);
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
  const row = (await love.first().locator("b").innerText(LOAD)).trim(); expect(row, "왼쪽 줄 = 이름 · 학년").toMatch(/^사랑 · [중고]\d$/);
  await love.first().click();
  await expect(page.locator(".mq-card h3")).toHaveText("사랑");
  const id = Number(new URLSearchParams(new URL(page.url()).hash.split("?")[1]).get("i"));
  const n0 = ((await call("mergeList", { source: "naesin", done: false })).items as J[]).length;
  await call("mergeDecide", { id, kind: "separate" });
  await page.locator(".mq-acts").getByRole("button", { name: /^다른 학생으로 두기/ }).click();
  // 이름이 같고 학년만 다른 건이 남아 있으므로 두 글 모두 왼쪽 줄과 같은 글(이름 · 학년)로 말한다
  await expect(page.locator(".mq-slot")).toContainText("이미 고른 건입니다. 목록을 다시 불러왔습니다.", LOAD);
  await expect.soft(page.locator(".mq-slot")).toHaveText(`${row} — 이미 고른 건입니다. 목록을 다시 불러왔습니다.`, { timeout: 1500 });
  await expect.soft(page.getByTestId("mq-gone")).toHaveText(`보던 건(${row})은 이미 정해졌습니다. 다시 골라 주세요.`, { timeout: 1500 });
  await expect(page.getByRole("tab", { name: /내신/ })).toContainText(`아직 안 정한 것 ${n0 - 1}건`);
  await expect(love).toHaveCount(1);
  await page.waitForTimeout(800); // 위 실패 띠는 0.3초 뒤에 뜬다
  await expect(page.getByText("다시 불러오세요"), "이미 다시 불러왔으니 또 시키지 않음").toHaveCount(0);
  expect(((await call("mergeList", { source: "naesin", done: false })).items as J[]).length, "한 번만 정해짐").toBe(n0 - 1);
  await both(page, "2_같은학생확인");
  // 새로 받은 목록에서 이어서 정할 수 있다
  const row2 = (await love.first().locator("b").innerText()).trim(); expect(row2, "남은 건은 학년만 다름").not.toBe(row);
  await love.first().click();
  await page.locator(".mq-acts").getByRole("button", { name: /^다른 학생으로 두기/ }).click();
  await expect(page.getByRole("tab", { name: /내신/ })).toContainText(`아직 안 정한 것 ${n0 - 2}건`, LOAD);
  await expect.soft(page.locator(".mq-slot"), "방금 한 것도 왼쪽 줄과 같은 글").toContainText(`방금 ${row2} — 다른 사람으로 둠`, { timeout: 1500 });
});

/** 다른 관리 화면에 다녀와 [뒤로]로 돌아온다(보던 조건 · 보던 건의 주소 그대로) */
const away = async (p: Page) => { await p.getByRole("link", { name: "메뉴 켜기·끄기", exact: true }).first().click(); await expect(p.locator("main h1")).toHaveText("메뉴 켜기·끄기", LOAD); };

test("바뀐 내역: 다른 화면에 다녀오면 그사이 생긴 기록이 맨 위에 · 펼친 줄과 고른 조건은 그대로 · 못 받으면 앞 줄을 두고 알림", async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/admin/logs", 45_000);
  const kind = page.getByLabel("종류", { exact: true }), find = page.getByLabel("검색", { exact: true });
  await expect(count(page)).toContainText("100건", LOAD);
  await kind.selectOption("가상 기록 하나");
  await expect(logs(page).first()).toContainText("가상하나130", LOAD);
  await page.getByTestId("log-more").click();
  await expect(count(page)).toHaveText("130건", LOAD);
  await away(page);
  sql("insert into core.audit_log (workspace_id, area, email, action, detail) select 'weiz', 'students', '', '가상 기록 하나', jsonb_build_object('n', '가상하나' || g) from generate_series(131, 132) g");
  const h = await holdAnswers(page, ["logList"]);
  await page.goBack();
  await h.wait(1);
  await expect(count(page), "받는 동안 앞 줄 그대로").toHaveText("130건");
  await h.free();
  await expect(count(page), "새 기록 둘이 붙고 펼친 줄은 남음").toHaveText("132건", LOAD);
  await expect(logs(page).first()).toContainText("가상하나132");
  await expect(logs(page).last()).toContainText("가상하나1");
  await expect(kind, "고른 종류 그대로").toHaveValue("가상 기록 하나");
  await find.fill("가상하나131");
  await find.press("Enter");
  await expect(logs(page)).toHaveCount(1, LOAD);
  await both(page, "3_바뀐내역_다녀옴");
  // 못 받음
  await away(page);
  await page.route(`${API}**`, (r) => ((r.request().postDataJSON?.() as J | null)?.action === "logList" ? r.fulfill({ status: 400, json: { ok: false, error: "가상으로 거절함" } }) : r.fallback()));
  await page.goBack();
  await expect(page.locator("#toasts")).toContainText("가상으로 거절함", LOAD);
  await expect(logs(page), "앞 줄 그대로").toHaveCount(1);
  await expect(find, "찾던 말 그대로").toHaveValue("가상하나131");
  await page.unroute(`${API}**`);
});

test("같은 학생 확인: 다른 화면에 다녀오면 그사이 정해진 건이 빠짐 · 푼 체크와 보던 건은 그대로 · 받는 동안은 정하는 단추가 잠김", async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/admin/merge", 45_000);
  const tab = page.getByRole("tab", { name: /내신/ }), list = page.locator(".mq-list a"), items = async () => (await call("mergeList", { source: "naesin", done: false })).items as J[];
  const open = (await items()).length, grp = page.getByTestId("mq-grp"), cks = grp.locator("tbody").getByRole("checkbox");
  await list.filter({ hasText: "같은 시험에 성적이 따로" }).first().click(LOAD);
  await expect(grp).toBeVisible(LOAD);
  const all = await cks.count();
  await cks.first().uncheck();
  const near = (await items()).filter((x) => x.name === "라온");
  await away(page);
  await call("mergeDecide", { id: near[0].id, kind: "separate" });
  const h = await holdAnswers(page, ["mergeList"]);
  await page.goBack();
  await h.wait(1);
  await expect(grp, "받는 동안 앞 목록 그대로").toBeVisible();
  await expect(grp.getByRole("button", { name: /건 정하기/ }), "받는 동안은 정하지 못함").toBeDisabled();
  await h.free();
  await expect(tab, "다른 원장이 정한 건이 빠짐").toContainText(`아직 안 정한 것 ${open - 1}건`, LOAD);
  await expect(cks.first(), "푼 체크 그대로").not.toBeChecked();
  await expect(grp.getByRole("button", { name: new RegExp(`^${all - 1}건 정하기`) })).toBeEnabled();
  await both(page, "4_같은학생확인_다녀옴");
  // 보던 건: 다녀와도 그 학생
  await list.filter({ hasText: "라온" }).first().click();
  await expect(page.locator(".mq-card h3")).toHaveText("라온");
  const at = new URL(page.url()).hash;
  await away(page);
  await page.goBack();
  await expect(page.locator(".mq-card h3")).toHaveText("라온", LOAD);
  await expect(page.locator(".mq-acts").getByRole("button", { name: /^다른 학생으로 두기/ })).toBeEnabled(LOAD);
  expect(new URL(page.url()).hash).toBe(at);
});
