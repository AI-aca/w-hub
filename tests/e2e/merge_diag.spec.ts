// 관리 › 같은 학생 확인 › 온라인 진단 화면 시험 — 가짜 자료만(이름·학교 모두 지어낸 것, 시험 DB).
//   탭은 온라인 진단이 있는 작업공간에만 · [후보 찾기] · 한 번에 잇기 표(1·2월 응시는 색과 글로 따로, 기본 고름에서 빠짐, 뺀 건은 남음) · 물음 뒤에만 이음 ·
//   하나씩 잇기·따로 두기 · 고른 것에서 한 건만 되돌리기 · 학생 화면 [온라인 진단] 탭 → 성적표 · 390 은 목록 → 표.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { testDb } from "./test_db";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string, w = 1707, h = 897) => {
  if (!shots) return;
  const vp = page.viewportSize();
  await page.setViewportSize({ width: w, height: h }); await page.screenshot({ path: `${shots}/${name}_${w}.png` });
  if (vp) await page.setViewportSize(vp);
};
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const db = testDb();
test.afterAll(async () => { await db.end(); });
const linked = async (name: string): Promise<number> => Number((await db`select count(*)::int as n from assess.attempts where kind = 'diag' and taker_name = ${name} and student_id is not null`)[0].n);
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

test("준비: 가상 시험지 · 응시 · 명부 학생", async () => {
  sql(`
    update core.workspace_areas set ready = true where workspace_id = 'yonsei' and area in ('bank', 'scores_diag', 'students');
    with a as (insert into assess.assessments (workspace_id, kind, school_year) values ('yonsei', 'diag', 2025) returning id)
      insert into bank.papers (workspace_id, assessment_id, name) select 'yonsei', id, '가상 진단 시험지' from a;
    insert into people.students (workspace_id, name, name_no, center_id, school_name, entry_year, created_by, updated_by)
      select 'yonsei', v.n, v.no, (select id from org.centers where workspace_id = 'yonsei' and kind = 'current' order by sort, id limit 1), v.sc, v.e, 'test', 'test'
      from (values ('가온', 0, '가람중', 2025), ('나래', 0, '누리중', 2025), ('다온', 0, '가람중', 2025), ('라온', 0, '가람중', 2025), ('라온', 1, '누리중', 2025), ('마루', 0, '가람중', 2024), ('바다', 0, '누리중', 2026)) v(n, no, sc, e);
    insert into assess.attempts (assessment_id, taker_name, grade_at, test_date, status, source, total_score, max_score, class_name, grade_status)
      select p.assessment_id, v.n, v.g, v.d::date, 'submitted', 'legacy', 70, 100, '가상반', 'confirmed' from bank.papers p,
      (values ('가온', '중1', '2025-05-01'), ('가온', '중1', '2025-09-01'), ('나래', '중1', '2026-01-10'), ('바다', '중1', '2026-02-10'), ('다온', '중1', '2025-05-01'), ('라온', '중1', '2025-05-01'), ('마루', '중1', '2025-05-01'), ('없음', '중1', '2025-05-01')) v(n, g, d)
      where p.name = '가상 진단 시험지';
  `);
});

const open = async (page: Page, to: string) => { await prepare(page); await page.goto("/"); await loginAs(page, "owner@test.kr", "원장"); await page.goto(`/#/${to}`); };
const slotT = (page: Page) => page.locator(".mq-slot");

test("같은 이름 검색 → 1·2월 응시는 따로 표시하고 빼 둠 → 뺄 것 빼고 한 번에 합치기 → 한 건만 되돌리기", async ({ page }) => {
  await open(page, "weiz/admin/merge");
  await expect(page.getByRole("tab", { name: /모의고사/ })).toBeVisible();
  await expect(page.getByRole("tab", { name: /온라인 진단/ })).toHaveCount(0); // 온라인 진단이 없는 작업공간
  await page.goto("/#/yonsei/admin/merge");
  await page.getByRole("tab", { name: /온라인 진단/ }).click();
  await expect(page.locator(".mq-card")).toContainText("남은 확인이 없습니다.");
  await page.getByRole("button", { name: "같은 이름 검색" }).click();
  await expect(slotT(page)).toContainText("새 후보 6건");
  await expect(page.getByRole("tab", { name: /온라인 진단/ })).toContainText("아직 안 정한 것 6건");
  const bulk = page.getByTestId("mq-bulk"), row = (n: string) => bulk.locator("tbody tr").filter({ hasText: n });
  await expect(bulk.locator("tbody tr")).toHaveCount(4); // 가온 · 다온 · 나래(1월) · 바다(2월)
  // 1·2월 응시: 맨 위, 색과 글, 기본으로 고르지 않음
  await expect(bulk.locator("tbody tr").first()).toContainText("나래");
  await expect(row("나래")).toHaveClass(/mq-unsure/);
  await expect(row("나래")).toContainText("1·2월 응시");
  await expect(row("나래")).toContainText("지난 학년으로 보면 같음"); // 2026-01 중1, 명단은 2025 입학
  await expect(row("나래").getByRole("checkbox")).not.toBeChecked();
  await expect(bulk).toContainText("1·2월 응시 2건은 미리 고르지 않았습니다.");
  await expect(row("가온").getByRole("checkbox")).toBeChecked();
  await expect(row("가온")).toContainText("외 1건");
  await expect(bulk.getByRole("button", { name: "고른 2건 합치기" })).toBeEnabled();
  // 왼쪽 목록 = 한 번에 잇기 한 줄 + 하나씩 볼 건 둘(표에 있는 건은 되풀이하지 않음)
  await expect(page.locator(".mq-list a")).toHaveCount(3);
  await noOverflow(page);
  await shot(page, "merge_diag_1_bulk");
  // 머리 체크는 학년이 분명한 건만
  const all = bulk.locator("thead").getByRole("checkbox");
  await all.uncheck();
  await expect(bulk.getByRole("button", { name: "고른 0건 합치기" })).toBeDisabled();
  await all.check();
  await expect(row("나래").getByRole("checkbox")).not.toBeChecked();
  // 새 학년으로 보면 같은 건만 한꺼번에 고르고, 다시 누르면 뺀다. 지난 학년으로 볼 때만 맞는 건은 그대로
  await expect(row("바다")).toContainText("새 학년으로 보면 같음");
  await expect(row("바다").getByRole("checkbox")).not.toBeChecked();
  await bulk.getByRole("button", { name: "새 학년으로 보면 같은 1건 고르기" }).click();
  await expect(row("바다").getByRole("checkbox")).toBeChecked();
  await expect(row("나래").getByRole("checkbox")).not.toBeChecked();
  await expect(bulk.getByRole("button", { name: "고른 3건 합치기" })).toBeEnabled();
  await bulk.getByRole("button", { name: "새 학년으로 보면 같은 1건 빼기" }).click();
  await expect(bulk.getByRole("button", { name: "고른 2건 합치기" })).toBeEnabled();
  await bulk.getByRole("button", { name: "새 학년으로 보면 같은 1건 고르기" }).click();
  await row("다온").getByRole("checkbox").uncheck(); // 뺄 것
  await bulk.getByRole("button", { name: "고른 2건 합치기" }).click();
  const dlg = page.getByRole("dialog");
  await expect(dlg).toContainText("고른 2건의 응시를 명부 학생의 것으로 합칩니다.");
  await dlg.getByRole("button", { name: "취소" }).click();
  expect(await linked("가온"), "취소하면 아무것도 잇지 않음").toBe(0);
  await bulk.getByRole("button", { name: "고른 2건 합치기" }).click();
  await dlg.getByRole("button", { name: "합치기", exact: true }).click();
  await expect(slotT(page)).toContainText("2건을 합쳤습니다.");
  expect([await linked("가온"), await linked("바다"), await linked("다온"), await linked("나래")]).toEqual([2, 1, 0, 0]);
  await expect(bulk.locator("tbody tr")).toHaveCount(2);
  // 1월 응시는 이름을 눌러 보고 하나로 잇는다 → 표로 돌아옴
  await row("나래").getByRole("link", { name: "나래" }).click();
  const card = page.locator(".mq-card[data-item]");
  await expect(card.locator("h3")).toHaveText("나래");
  await expect(card).toContainText("학년이 분명하지 않음");
  await expect(card.locator("tbody tr").nth(1).locator(".mq-me")).toHaveText(/^\S+ 또는 \S+$/); // 볼 수 있는 두 학년
  await expect(card).toContainText("2026-01-10");
  await shot(page, "merge_diag_2_one");
  await card.getByRole("button", { name: /^같은 학생으로 합치기/ }).click();
  await expect(slotT(page)).toContainText("나래 — 명부 학생과 이음");
  await expect(bulk.locator("tbody tr")).toHaveCount(1);
  expect(await linked("나래")).toBe(1);
  // 고른 것에서 한 건만 되돌림
  await page.getByRole("button", { name: /이미 정한 것 3건/ }).click();
  await page.locator(".mq-list a").filter({ hasText: "가온" }).click();
  await expect(card).toContainText("같은 사람 — 가온에 이음");
  await shot(page, "merge_diag_3_done");
  await card.getByRole("button", { name: /^이 결정 되돌리기/ }).click();
  await expect(slotT(page)).toContainText("되돌렸습니다.");
  expect([await linked("가온"), await linked("나래")]).toEqual([0, 1]);
  await expect(page.locator(".toast")).toHaveCount(0);
});

test("하나씩: 후보가 여럿이면 골라 잇고, 다른 사람은 응시자로 둠(새 학생 없음)", async ({ page }) => {
  const n0 = (await db`select count(*)::int as n from people.students`)[0].n;
  await open(page, "yonsei/admin/merge?s=diag");
  const list = page.locator(".mq-list a"), card = page.locator(".mq-card[data-item]");
  await list.filter({ hasText: "라온" }).click();
  await expect(card).toContainText("이름·학년이 같은 학생 여럿");
  await expect(card.locator("[data-same]")).toHaveCount(2);
  await card.locator("[data-same]").nth(1).click();
  await expect(slotT(page)).toContainText(/라온 · [초중고]\d — 명부 학생과 이음/);
  await expect(card.locator("h3")).toHaveText("마루"); // 다음 건
  await expect(card.locator("td.ne")).toContainText("다름");
  await card.getByRole("button", { name: /^다른 학생으로 두기/ }).click();
  await expect(slotT(page)).toContainText(/마루 · [초중고]\d — 다른 사람으로 둠/);
  expect([await linked("라온"), await linked("마루")]).toEqual([1, 0]);
  expect((await db`select count(*)::int as n from people.students`)[0].n).toBe(n0);
  await page.getByRole("button", { name: "같은 이름 검색" }).click();
  await expect(slotT(page)).toContainText("새 후보가 없습니다.");
});

test("학생 화면 › 온라인 진단: 이은 응시가 보이고 시험지 이름을 누르면 그 응시의 성적표", async ({ page }) => {
  const id = (await db`select id::text as id from people.students where name = '나래'`)[0].id as string;
  await open(page, `yonsei/students/${id}`);
  const tab = page.getByRole("tab", { name: /온라인 진단/ });
  await expect(tab).toContainText("1회 · 1.10");
  await tab.click();
  const card = page.getByTestId("stu-diag");
  await expect(card.locator("tbody tr")).toHaveCount(1);
  await expect(card).toContainText("70 / 100");
  await shot(page, "merge_diag_4_student");
  await card.getByRole("link", { name: "가상 진단 시험지" }).click();
  await expect(page.getByRole("dialog")).toContainText("나래");
});

test("390: 목록 → 한 번에 합치기 표", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "yonsei/admin/merge?s=diag");
  await expect(page.locator(".mq-pane")).toBeHidden();
  await page.locator(".mq-list a").filter({ hasText: "한 번에 합치기" }).click();
  await expect(page.getByTestId("mq-bulk")).toBeVisible();
  await noOverflow(page);
  await shot(page, "merge_diag_5_bulk", 390, 844);
  await page.getByRole("link", { name: "목록으로" }).click();
  await expect(page.locator(".mq-list a").first()).toBeVisible();
});
