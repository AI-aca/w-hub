// 보던 것이 새로 받은 목록에 없으면 다른 것으로 넘어가지 않는가(할 일 143번): 새 학기 반(다음 학기) · 같은 학생 확인(건 · 갈래 표).
//   전에는 다른 메뉴에 다녀온 사이 다른 분이 지우거나 정하면 다음 것이 열려, 그대로 누르면 다른 학기 · 학생에 들어갔다. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";

test.describe.configure({ mode: "default", timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const OWNER = "owner@test.kr", LOAD = { timeout: 30_000 }, S: J = {}, shot = shooter("gone_stay");
const CA = "(select id from org.centers where workspace_id = 'weiz' and kind = 'current' order by sort, id limit 1)";
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const day = (n: number) => new Date(Date.now() + 9 * 3600_000 + n * 864e5).toISOString().slice(0, 10);
let call: (a: string, b?: J) => Promise<J>;
const meta = () => call("classMeta"), idOf = (L: J[], name: string): number => L.find((x) => x.name === name)!.id;
const term = (name: string, a: number, b: number) => call("classSetup", { kind: "term", course_id: S.course, name, starts_on: day(a), ends_on: day(b) });
test.beforeAll(async ({ playwright }) => {
  resetDb();
  const rq = await playwright.request.newContext();
  call = (a, b = {}) => apiCall(rq, a, b, S.owner, "weiz");
  S.owner = await token(rq, OWNER, "가상원장");
  await call("classSetup", { kind: "course", name: "가상 과정" });
  S.course = idOf((await meta()).courses, "가상 과정");
  await term("가상 이번학기", -30, 20);
  await call("classSetup", { kind: "class", course_id: S.course, name: "가상가반" });
  S.term = idOf((await meta()).terms, "가상 이번학기");
  S.kid = (await call("studentSave", { name: "가상학생" })).id;
  await call("rosterAdd", { course_id: S.course, student_ids: [S.kid] });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${CA}, '가람중', '중'), ('weiz', ${CA}, '다솜고', '고');
    insert into assess.assessments (workspace_id, kind, school_year, center_id, semester, period, subject, legacy_ref)
      select 'weiz', 'naesin', y, ${CA}, 1, '중간', '수학', 'naesin.results:' || y from (values (2023), (2024), (2025)) v(y);
    insert into assess.attempts (assessment_id, center_id, taker_name, school_id, school_name_at, grade_at, score, source, legacy_ref)
      select a.id, a.center_id, v.n, s.id, s.name, v.g, 80, 'legacy', 'b' || v.i
      from (values (1, '라온', 2024, '중1'), (2, '라온', 2025, '중1'), (3, '사랑', 2023, '중2'), (4, '사랑', 2024, '중2'), (5, '나래', 2025, '중3'), (6, '나래', 2025, '고1')) v(i, n, y, g)
      join assess.assessments a on a.legacy_ref = 'naesin.results:' || v.y join org.schools s on s.workspace_id = 'weiz' and s.name = case when v.g = '고1' then '다솜고' else '가람중' end;
    insert into people.merge_queue (workspace_id, source, source_key, payload, candidates, reason)
      select 'weiz', 'naesin', 'grp:weiz|' || ${CA} || '|' || v.n || '|0|' || v.g, jsonb_build_object('kind', 'q_multi', 'rows', 1), '{}', 'r'
      from (values ('라온', 2024), ('라온', 2025), ('사랑', 2022), ('사랑', 2023), ('나래', 2022), ('나래', 2023)) v(n, g)`);
  await rq.dispose();
});
test.beforeEach(({ request }) => { call = (a, b = {}) => apiCall(request, a, b, S.owner, "weiz"); });
/** 위 메뉴의 [홈]에 다녀온다 */
const home = async (p: Page) => { await p.locator("header.top").getByRole("link", { name: "홈", exact: true }).click(); await expect(p.locator("main .home")).toBeVisible(LOAD); };
const both = async (p: Page, n: string) => { await shot(p, `${n}_1707`); await p.setViewportSize({ width: 1280, height: 720 }); await shot(p, `${n}_1280`); await p.setViewportSize({ width: 1707, height: 897 }); };

for (const how of ["고른 학기", "처음 열린 학기"] as const) test(`새 학기 반: 보던 다음 학기(${how})를 다른 분이 지우면 다른 학기의 표로 넘어가지 않고 알림 · 다시 고르면 그 표`, async ({ page }) => {
  const near = `가상 봄학기 ${how}`, far = `가상 여름학기 ${how}`;
  await term(near, 30, 90); await term(far, 100, 160);
  const t = (await meta()).terms as J[], a = idOf(t, near), b = idOf(t, far), sel = page.getByLabel("다음 학기", { exact: true }), pick = page.getByLabel("가상학생 새 학기 반", { exact: true });
  await openAs(page, OWNER, `/#/weiz/class/${S.term}/roster/next${how === "고른 학기" ? `/${a}` : ""}`, 45_000);
  await expect(sel).toHaveValue(String(a), LOAD);
  await expect(pick).toBeVisible(LOAD);
  await home(page);
  await call("classSetup", { kind: "term", course_id: S.course, id: a, remove: true });
  await page.goBack();
  await expect(page.getByTestId("next-gone")).toHaveText(`보던 학기(${near})가 삭제되었거나 꺼졌습니다. 다시 골라 주세요.`, LOAD);
  await expect(pick, "다른 학기의 반 고르기를 열지 않음").toHaveCount(0);
  await expect(page.getByRole("button", { name: /임시 저장|새 학기에 넣기/ })).toHaveCount(0);
  await expect(sel).toHaveValue("");
  if (how === "고른 학기") await both(page, "1_새학기반_지운학기");
  await sel.selectOption(String(b));
  await expect(pick).toBeVisible(LOAD);
  await expect(page.getByTestId("next-gone")).toHaveCount(0);
  await page.getByRole("tab", { name: "지금 반", exact: true }).click();
  await page.getByRole("tab", { name: "새 학기 반", exact: true }).click(LOAD);
  await expect(pick, "다시 고른 뒤에는 메뉴로 들어와도 없어진 학기를 또 알리지 않음").toBeVisible(LOAD);
  await expect(page.getByTestId("next-gone")).toHaveCount(0);
  await call("classSetup", { kind: "term", course_id: S.course, id: b, remove: true });
});

test("새 학기 반: 메뉴로 들어와 보던 다음 학기보다 더 가까운 학기를 다른 분이 만들어도 보던 학기에 머문다", async ({ page }) => {
  const near = "가상 먼저생긴학기", was = "가상 보던학기";
  await term(was, 100, 160);
  const b = idOf((await meta()).terms, was), sel = page.getByLabel("다음 학기", { exact: true }), pick = page.getByLabel("가상학생 새 학기 반", { exact: true });
  await openAs(page, OWNER, `/#/weiz/class/${S.term}/roster/next`, 45_000);
  await expect(sel).toHaveValue(String(b), LOAD);
  await expect(pick).toBeVisible(LOAD);
  await home(page);
  await term(near, 30, 90);
  const a = idOf((await meta()).terms, near);
  await page.goBack();
  await expect(sel.locator(`option[value="${a}"]`), "새로 생긴 학기가 목록에 들어옴").toHaveCount(1, LOAD);
  await expect(pick).toBeVisible(LOAD);
  await expect(sel).toHaveValue(String(b));
  await expect(page.getByTestId("next-gone")).toHaveCount(0);
  for (const id of [a, b]) await call("classSetup", { kind: "term", course_id: S.course, id, remove: true });
});

const mq = (p: Page) => ({ list: p.locator(".mq-list a"), h: p.locator(".mq-card h3"), acts: p.locator(".mq-acts button"), gone: p.getByTestId("mq-gone"), grp: p.getByTestId("mq-grp") });
const items = async () => (await call("mergeList", { source: "naesin", done: false })).items as J[];
test("같은 학생 확인: 보던 건을 다른 분이 정하면 다음 학생의 건이 열리지 않고 알림 · 다시 고르면 그 건", async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/admin/merge", 45_000);
  const m = mq(page);
  await m.list.filter({ hasText: "사랑" }).first().click(LOAD);
  await expect(m.h).toHaveText("사랑");
  const id = Number(new URLSearchParams(new URL(page.url()).hash.split("?")[1]).get("i"));
  await home(page);
  await call("mergeDecide", { id, kind: "separate" });
  await page.goBack();
  await expect(m.gone).toHaveText(/^보던 건\(사랑.*\)은 이미 정해졌습니다\. 다시 골라 주세요\.$/, LOAD);
  await expect(m.acts, "다른 학생을 정하는 단추가 없음").toHaveCount(0);
  await expect(m.grp).toHaveCount(0);
  await expect(m.list.and(page.locator('.on, [aria-current="true"], [aria-current="page"]')), "왼쪽도 고른 줄이 없음").toHaveCount(0);
  await both(page, "3_같은학생확인_정해진건");
  await m.list.filter({ hasText: "라온" }).first().click();
  await expect(m.h).toHaveText("라온");
  await expect(m.acts.first()).toBeEnabled(LOAD);
  await expect(m.gone).toHaveCount(0);
});

test("같은 학생 확인 › 이미 정한 것: 보던 건을 다른 분이 되돌리면 이름 · 학년으로 알림", async ({ page }) => {
  const x = (await items()).find((y) => y.name === "라온")!; await call("mergeDecide", { id: x.id, kind: "separate" });
  await openAs(page, OWNER, `/#/weiz/admin/merge?d=1&i=${x.id}`, 45_000);
  const m = mq(page), row = (await m.list.and(page.locator(`[data-item="${x.id}"]`)).locator("b").innerText(LOAD)).trim(); expect(row).toMatch(/^라온 · [중고]\d$/);
  await expect(m.h).toHaveText("라온");
  await home(page);
  await call("mergeUndo", { id: x.id });
  await page.goBack();
  await expect(m.gone).toHaveText(`보던 건(${row})은 이미 되돌려졌습니다. 다시 골라 주세요.`, LOAD);
});

test("같은 학생 확인: 보던 갈래 표를 다른 분이 모두 정하면 다른 갈래의 표나 건이 열리지 않음", async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/admin/merge", 45_000);
  const m = mq(page);
  await expect(m.grp, "고른 것이 없으면 갈래 표가 먼저").toBeVisible(LOAD);
  const title = (await m.grp.locator("h3").first().innerText()).trim(), plan = (await items()).filter((x) => x.plan), g = plan[0].plan.grp;
  await home(page);
  for (const x of plan.filter((y) => y.plan.grp === g)) await call("mergeDecide", { id: x.id, kind: "separate" });
  await page.goBack();
  await expect(m.gone).toContainText("은 이미 정해졌습니다. 다시 골라 주세요.", LOAD);
  await expect(m.grp, `앞 표: ${title}`).toHaveCount(0);
  await expect(m.acts).toHaveCount(0);
  await m.list.first().click();
  await expect(m.gone).toHaveCount(0);
});

test("같은 학생 확인: 주소에 번호 없이 맨 앞 건을 보던 때도 다음 학생의 건으로 바뀌지 않음", async ({ page }) => {
  for (const x of (await items()).filter((y) => y.plan)) await call("mergeDecide", { id: x.id, kind: "separate" });
  await openAs(page, OWNER, "/#/weiz/admin/merge", 45_000);
  const m = mq(page), first = (await items())[0];
  await expect(m.h).toHaveText(first.name, LOAD);
  await home(page);
  await call("mergeDecide", { id: first.id, kind: "separate" });
  await page.goBack();
  await expect(m.gone).toContainText(`보던 건(${first.name}`, LOAD);
  await expect(m.acts).toHaveCount(0);
});
