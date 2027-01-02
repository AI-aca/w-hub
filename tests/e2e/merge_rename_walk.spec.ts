// 관리 › 학교 이름을 바꾼 뒤 › 같은 학생 확인 › 내신: 옛 이름으로 남아 있던 대기 자료를 한 건씩(다른 학생으로 두기 · 두 기록 합치기) 또는 한 번에 정하면,
//   새로 생긴 학생의 학교가 지금 이름인가(PR 1036)를 학생 화면까지 걸어 봄. 이름을 바꾸지 않은 학교는 전과 같음. 두 작업공간에서 돈다. 자료는 모두 가상.
import { execFileSync } from "node:child_process";
import { expect, type Page, test } from "@playwright/test";
import { type J, openAs, shooter } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";

test.use({ viewport: { width: 1707, height: 897 } });
const OLD = "가상옛이름중", NEW = "가상새이름중", SAME = "가상그대로중", LOAD = { timeout: 30_000 }, db = testDb();
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
test.afterAll(async () => { await db.end(); });
const slot = (page: Page) => page.locator(".mq-slot");
for (const WS of ["weiz", "yonsei"]) test.describe(`작업공간 ${WS === "weiz" ? "A" : "B"}`, () => {
  test.describe.configure({ mode: "serial", timeout: 120_000 });
  const CA = `(select id from org.centers where workspace_id = '${WS}' and kind = 'current' order by sort, id limit 1)`, shot = shooter(`merge_rename_${WS}`);
  const kids = async (name: string) => (await db`select id::text as id, school_name from people.students where name = ${name} and workspace_id = ${WS} and status = 'active' order by created_at, id`) as unknown as J[];
  /** 학생 화면의 학교 글(새로 연 화면) */
  const seen = async (page: Page, name: string, school: string, n = 1) => {
    const rows = await kids(name);
    expect(rows.map((r) => r.school_name), name).toEqual(Array(n).fill(school));
    for (const r of rows) {
      await page.goto(`/#/${WS}/students/${r.id}`); await page.reload();
      await expect(page.getByRole("heading", { level: 1 })).toContainText(name, LOAD);
      await expect(page.locator(".main")).toContainText(school);
      if (school === NEW) await expect(page.locator(".main")).not.toContainText(OLD);
    }
  };
  test.beforeAll(async () => {
    await resetDb();
    // 학교 둘 · 옛 내신 성적(옛 이름 글자로) · 대기: 가상한건(한 건) · 가상그대(안 바꾼 학교) · 가상두해(두 기록) · 가상여럿 · 가상묶음(같은 시험에 성적이 둘 — 한 번에 정하는 갈래)
    sql(`
      insert into org.schools (workspace_id, center_id, name, level) values ('${WS}', ${CA}, '${OLD}', '중'), ('${WS}', ${CA}, '${SAME}', '중');
      insert into assess.assessments (workspace_id, kind, school_year, center_id, semester, period, subject, legacy_ref)
        select '${WS}', 'naesin', v.y, ${CA}, 1, '중간', '수학', 'naesin.results:w' || v.y from (values (2023), (2024), (2025)) v(y);
      insert into assess.attempts (assessment_id, center_id, taker_name, school_id, school_name_at, grade_at, score, source, legacy_ref)
        select a.id, a.center_id, v.n, s.id, s.name, v.g, 80, 'legacy', 'w' || v.i
        from (values (1, '가상한건', 2025, '중2', '${OLD}'), (2, '가상그대', 2025, '중2', '${SAME}'), (3, '가상두해', 2023, '중2', '${OLD}'), (4, '가상두해', 2024, '중2', '${OLD}'),
                     (5, '가상여럿', 2025, '중1', '${OLD}'), (6, '가상여럿', 2025, '중2', '${OLD}'), (7, '가상묶음', 2025, '중1', '${OLD}'), (8, '가상묶음', 2025, '중2', '${OLD}')) v(i, n, y, g, sc)
        join assess.assessments a on a.legacy_ref = 'naesin.results:w' || v.y join org.schools s on s.workspace_id = '${WS}' and s.name = v.sc;
      insert into people.merge_queue (workspace_id, source, source_key, payload, candidates, reason)
        select '${WS}', 'naesin', 'grp:${WS}|' || ${CA} || '|' || v.n || '|0|' || v.g, jsonb_build_object('kind', v.k, 'rows', 1), '{}', 'r'
        from (values ('가상한건', 2024, 'q_entry'), ('가상그대', 2024, 'q_entry'), ('가상두해', 2022, 'q_multi'), ('가상두해', 2023, 'q_multi'),
                     ('가상여럿', 2025, 'q_multi'), ('가상여럿', 2024, 'q_multi'), ('가상묶음', 2025, 'q_multi'), ('가상묶음', 2024, 'q_multi')) v(n, g, k);
    `);
  });
  test("관리 › 학교에서 이름을 바꿈(대기 자료에는 옛 이름이 남음)", async ({ page }) => {
    await openAs(page, "owner@test.kr", `/#/${WS}/admin/org`, 45_000);
    const card = page.locator("[data-org=school]"), d = page.getByRole("dialog", { name: "학교 고치기" });
    await card.getByRole("button", { name: `${OLD} 고치기` }).click(LOAD);
    await d.getByLabel("이름 (40자까지)").fill(NEW);
    await d.getByRole("button", { name: "저장", exact: true }).click();
    await expect(d).toHaveCount(0, LOAD);
    await expect(card).toContainText(NEW); await expect(card).not.toContainText(OLD);
    expect((await db`select count(*)::int as n from assess.attempts where school_name_at = ${OLD}`)[0].n, "성적 줄에는 옛 이름 글자 그대로").toBe(7);
  });

  test("한 건씩: [다른 학생으로 두기]와 두 기록 [같은 학생으로 합치기] → 새 학생의 학교가 지금 이름 · 바꾸지 않은 학교는 그대로", async ({ page }) => {
    await openAs(page, "owner@test.kr", `/#/${WS}/admin/merge`, 45_000);
    const card = page.locator(".mq-card"), act = (n: RegExp) => page.locator(".mq-acts").getByRole("button", { name: n });
    const one = async (name: string, n: RegExp, first: string) => {
      await page.goto(`/#/${WS}/admin/merge`);
      await page.locator(".mq-list a").filter({ hasText: name }).first().click(LOAD);
      await expect(card.locator("h3")).toHaveText(name);
      await shot(page, first);
      await act(n).first().click();
      await expect(slot(page)).toContainText(`방금 ${name}`, LOAD);
    };
    await one("가상한건", /^다른 학생으로 두기|^새 학생/, "1_한건_누르기전");
    await shot(page, "2_한건_누른뒤");
    await one("가상그대", /^다른 학생으로 두기|^새 학생/, "3_안바꾼학교");
    await one("가상두해", /^같은 학생으로 합치기/, "4_두기록");
    await seen(page, "가상한건", NEW); await shot(page, "5_학생화면_한건");
    await seen(page, "가상그대", SAME);
    await seen(page, "가상두해", NEW); await shot(page, "6_학생화면_두기록");
  });

  test("한 번에: 갈래 표에서 여러 건을 정하면 새 학생 넷의 학교가 모두 지금 이름", async ({ page }) => {
    await openAs(page, "owner@test.kr", `/#/${WS}/admin/merge`, 45_000);
    const grp = page.getByTestId("mq-grp"), dlg = page.getByRole("dialog");
    await page.locator(".mq-list a").filter({ hasText: "같은 시험에 성적이 따로" }).click(LOAD);
    await expect(grp.locator("tbody tr")).toHaveCount(4);
    await shot(page, "7_한번에_표");
    await grp.getByRole("button", { name: /^4건 정하기/ }).click();
    await dlg.getByRole("button", { name: "정하기", exact: true }).click();
    await expect(slot(page)).toContainText("새 학생 4명", LOAD);
    await shot(page, "8_한번에_정한뒤");
    await seen(page, "가상여럿", NEW, 2); await seen(page, "가상묶음", NEW, 2);
    await shot(page, "9_학생화면_한번에");
  });
});
