// 관리 › 같은 학생 확인 — 작업공간 B 의 내신 기록(같은 화면의 나머지 시험은 작업공간 A 로만 봄). 한 건씩 합치기 · 따로 두기 · 나누기 · 한 번에 정하기 · 되돌리기 ·
//   다른 작업공간의 건은 보이지도 바뀌지도 않음. 자료는 모두 가상(지어낸 이름 · 학교).
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { openAs, shooter } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";

test.describe.configure({ mode: "serial", timeout: 120_000 });
test.beforeAll(resetDb);
const db = testDb(), shot = shooter("merge_b");
test.afterAll(() => db.end());
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const kids = async (ws: string, name: string) => (await db`select id::text as id, school_name from people.students where workspace_id = ${ws} and name = ${name} and status = 'active' order by school_name`) as unknown as { id: string; school_name: string }[];
/** 그 작업공간에서 학생에 이은 내신 기록 '이름:이은 학생 이름' */
const linked = async (ws: string) => (await db`select a.legacy_ref as r, s.name as n, s.id::text as id from assess.attempts a join assess.assessments x on x.id = a.assessment_id join people.students s on s.id = a.student_id where x.workspace_id = ${ws} order by a.legacy_ref`) as unknown as { r: string; n: string; id: string }[];

test("준비: 두 작업공간에 같은 이름의 가상 기록(A 의 것은 손대면 안 됨)", () => {
  for (const ws of ["yonsei", "weiz"]) {
    const C = `(select id from org.centers where workspace_id = '${ws}' and kind = 'current' order by sort, id limit 1)`;
    sql(`
      insert into org.schools (workspace_id, center_id, name, level) values ('${ws}', ${C}, '가람중', '중'), ('${ws}', ${C}, '누리중', '중'), ('${ws}', ${C}, '다솜고', '고');
      insert into people.students (workspace_id, name, center_id, school_name, entry_year, created_by, updated_by) values ('${ws}', '하람', ${C}, '가람중', 2025, 'test', 'test');
      insert into assess.assessments (workspace_id, kind, school_year, center_id, semester, period, subject, legacy_ref) values ('${ws}', 'naesin', 2025, ${C}, 1, '중간', '수학', '${ws}:e1');
      insert into assess.attempts (assessment_id, center_id, taker_name, school_id, school_name_at, grade_at, score, source, legacy_ref)
        select a.id, a.center_id, v.n, s.id, s.name, v.g, 80, 'legacy', '${ws}:' || v.i
        from (values ('a', '가온', '중1', '가람중'), ('b', '가온', '중2', '가람중'), ('c', '차오', '중1', '가람중'), ('d', '차오', '중1', '누리중'), ('e', '하람', '중1', '가람중')) v(i, n, g, sc)
        join assess.assessments a on a.legacy_ref = '${ws}:e1' join org.schools s on s.workspace_id = '${ws}' and s.name = v.sc;
      insert into people.merge_queue (workspace_id, source, source_key, payload, candidates, reason)
        select '${ws}', 'naesin', 'grp:${ws}|' || ${C} || '|' || v.n || '|0|' || v.g, jsonb_build_object('kind', v.k, 'rows', 1), '{}', 'r'
        from (values ('가온', 2025, 'q_multi'), ('가온', 2024, 'q_multi'), ('차오', 2025, 'q_a1'), ('하람', 2025, 'q_elsewhere')) v(n, g, k);`);
  }
});

test("작업공간 B: 나누기 · 합치기 · 한 번에 다른 사람으로 · 되돌리기 — 작업공간 A 는 그대로", async ({ page }) => {
  await openAs(page, "owner@test.kr", "/#/yonsei/admin/merge");
  await page.setViewportSize({ width: 1707, height: 897 });
  const side = (p: Page, t: string) => p.locator(".mq-list a").filter({ hasText: t }), slot = page.locator(".mq-slot"), dlg = page.getByRole("dialog"), grp = page.getByTestId("mq-grp"), card = page.locator(".mq-card[data-item]");
  await expect(page.getByRole("tab", { name: /내신/ })).toContainText("아직 안 정한 것 4건");
  console.log("[왼쪽]", JSON.stringify(await page.locator(".mq-list a").allInnerTexts()));
  await shot(page, "1_처음");
  // 나누기(한 건): 두 학교의 두 학생
  await side(page, "학교가 다른 두 사람").click();
  await grp.getByRole("link", { name: "차오", exact: true }).click();
  await card.locator("[data-act=split]").click();
  if (await dlg.count()) await dlg.getByRole("button").last().click();
  await expect(page.getByRole("tab", { name: /내신/ })).toContainText("아직 안 정한 것 3건");
  const chao = await kids("yonsei", "차오");
  expect(chao.map((x) => x.school_name)).toEqual(["가람중", "누리중"]);
  expect((await linked("yonsei")).filter((x) => x.n === "차오").map((x) => x.id)).toEqual(chao.map((x) => x.id)); // c = 가람중, d = 누리중
  // 합치기: 명부에 있는 학생과 같음
  await side(page, "명부 학생과 같음").click();
  await expect(page.getByTestId("mq-adds")).toContainText("새 학생이 생기지 않습니다");
  await grp.getByRole("button", { name: /^1건 정하기/ }).click();
  await dlg.getByRole("button", { name: "정하기", exact: true }).click();
  await expect(page.getByRole("tab", { name: /내신/ })).toContainText("아직 안 정한 것 2건");
  const [haram] = await kids("yonsei", "하람");
  expect((await kids("yonsei", "하람")).length).toBe(1);
  expect((await linked("yonsei")).find((x) => x.r === "yonsei:e")?.id).toBe(haram.id);
  // 한 번에: 같은 시험에 성적이 따로 있는 두 기록 = 다른 두 학생
  await side(page, "같은 시험에 성적이 따로").click();
  await grp.getByRole("button", { name: /^2건 정하기/ }).click();
  await dlg.getByRole("button", { name: "정하기", exact: true }).click();
  await expect(page.getByRole("tab", { name: /내신/ })).toContainText("아직 안 정한 것 0건");
  expect((await kids("yonsei", "가온")).length).toBe(2);
  await shot(page, "2_한번에_뒤");
  await slot.getByRole("button", { name: "되돌리기" }).click();
  await dlg.getByRole("button", { name: "되돌리기", exact: true }).click();
  await expect(slot).toContainText("2건을 되돌렸습니다.");
  expect((await kids("yonsei", "가온")).length).toBe(0);
  expect((await linked("yonsei")).map((x) => x.r)).toEqual(["yonsei:c", "yonsei:d", "yonsei:e"]);
  // 새로 고쳐도 그대로 · 작업공간 A 는 아무것도 바뀌지 않음
  await page.reload();
  await expect(page.getByRole("tab", { name: /내신/ })).toContainText("아직 안 정한 것 2건");
  expect(await linked("weiz")).toEqual([]);
  expect((await kids("weiz", "차오")).length + (await kids("weiz", "가온")).length).toBe(0);
  await page.goto("/#/weiz/admin/merge");
  await expect(page.getByRole("tab", { name: /내신/ })).toContainText("아직 안 정한 것 4건");
});

test("작업공간 A: 한 건 [두 학생으로 나누기] — 학교가 다른 두 기록이 각각 새 학생으로 · 나머지 건은 그대로", async ({ page }) => {
  await openAs(page, "owner@test.kr", "/#/weiz/admin/merge");
  const dlg = page.getByRole("dialog"), tab = page.getByRole("tab", { name: /내신/ });
  await expect(tab).toContainText("아직 안 정한 것 4건");
  await page.locator(".mq-list a").filter({ hasText: "학교가 다른 두 사람" }).click();
  await page.getByTestId("mq-grp").getByRole("link", { name: "차오", exact: true }).click();
  await page.locator(".mq-card[data-item]").locator("[data-act=split]").click();
  if (await dlg.count()) await dlg.getByRole("button").last().click();
  await expect(tab).toContainText("아직 안 정한 것 3건");
  const chao = await kids("weiz", "차오");
  expect(chao.map((x) => x.school_name)).toEqual(["가람중", "누리중"]);
  expect((await linked("weiz")).filter((x) => x.n === "차오").map((x) => x.id)).toEqual(chao.map((x) => x.id));
});
