// 관리 › 같은 학생 확인 › 내신 갈래별 한 번에 확정 화면 시험 — 가짜 자료만(이름·학교 모두 지어낸 것, 시험 DB).
//   갈래 표(답을 미리 고름) · 새 학생 수 안내(체크를 풀면 바뀜) · 물음 뒤에만 확정 · 방금 한 것에서 묶음 되돌리기 · 고른 것에서 묶음 되돌리기 ·
//   학교별로 두 사람 · 직접 볼 건은 왼쪽 목록에 하나씩 · 390 은 목록 → 표.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { testDb } from "./test_db";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string, w = 1440, h = 900) => {
  if (!shots) return;
  const vp = page.viewportSize();
  await page.setViewportSize({ width: w, height: h }); await page.screenshot({ path: `${shots}/${name}_${w}.png`, fullPage: true });
  if (vp) await page.setViewportSize(vp);
};
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const db = testDb();
test.afterAll(async () => { await db.end(); });
const students = async (name: string): Promise<number> => Number((await db`select count(*)::int as n from people.students where name = ${name} and status = 'active'`)[0].n);
const linked = async (): Promise<number> => Number((await db`select count(*)::int as n from assess.attempts where student_id is not null`)[0].n);
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
const CA = "(select id from org.centers where workspace_id = 'weiz' and kind = 'current' order by sort, id limit 1)";

test("준비: 네 까닭의 가상 기록", async () => {
  sql(`
    insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${CA}, '가람중', '중'), ('weiz', ${CA}, '누리중', '중'), ('weiz', ${CA}, '다솜고', '고');
    insert into people.students (workspace_id, name, center_id, school_name, entry_year, created_by, updated_by) values ('weiz', '하람', ${CA}, '가람중', 2025, 'test', 'test');
    insert into assess.assessments (workspace_id, kind, school_year, center_id, semester, period, subject, legacy_ref)
      select 'weiz', 'naesin', v.y, ${CA}, v.s, v.p, '수학', 'naesin.results:' || v.y || v.s || v.p
      from (values (2022, 1, '중간'), (2023, 1, '중간'), (2024, 1, '중간'), (2025, 1, '중간'), (2025, 1, '기말'), (2025, 2, '중간')) v(y, s, p);
    insert into assess.attempts (assessment_id, center_id, taker_name, school_id, school_name_at, grade_at, score, source, legacy_ref)
      select a.id, a.center_id, v.n, s.id, s.name, v.g, 80, 'legacy', 'b' || v.i
      from (values (1, '가온', '20251중간', '중1', '가람중'), (2, '가온', '20251중간', '중2', '가람중'), (3, '나래', '20251중간', '중3', '가람중'), (4, '나래', '20251중간', '고1', '다솜고'),
                   (5, '다온', '20231중간', '중1', '가람중'), (6, '다온', '20251중간', '중1', '가람중'), (7, '라온', '20241중간', '중1', '가람중'), (8, '라온', '20251중간', '중1', '가람중'),
                   (9, '차오', '20251중간', '중1', '가람중'), (10, '차오', '20251중간', '중1', '누리중'), (11, '카이', '20251중간', '중1', '가람중'), (12, '카이', '20252중간', '중1', '누리중'),
                   (13, '하람', '20251중간', '중1', '가람중')) v(i, n, e, g, sc)
      join assess.assessments a on a.legacy_ref = 'naesin.results:' || v.e join org.schools s on s.workspace_id = 'weiz' and s.name = v.sc;
    insert into people.merge_queue (workspace_id, source, source_key, payload, candidates, reason)
      select 'weiz', 'naesin', 'grp:weiz|' || ${CA} || '|' || v.n || '|0|' || v.g, jsonb_build_object('kind', v.k, 'rows', 1), '{}', 'r'
      from (values ('가온', 2025, 'q_multi'), ('가온', 2024, 'q_multi'), ('나래', 2023, 'q_a3'), ('나래', 2022, 'q_a3'), ('다온', 2023, 'q_multi'), ('다온', 2025, 'q_multi'),
                   ('라온', 2024, 'q_multi'), ('라온', 2025, 'q_multi'), ('차오', 2025, 'q_a1'), ('카이', 2025, 'q_a1'), ('하람', 2025, 'q_elsewhere')) v(n, g, k);
  `);
});

const open = async (page: Page) => { await prepare(page); await page.goto("/"); await loginAs(page, "owner@test.kr", "원장"); await page.goto("/#/weiz/admin/merge"); };
const slotT = (page: Page) => page.locator(".mq-slot");
const side = (page: Page, t: string) => page.locator(".mq-list a").filter({ hasText: t });

test("갈래 표 → 체크를 풀면 새 학생 수가 바뀜 → 물음 뒤 확정 → 방금 한 것 묶음 되돌리기", async ({ page }) => {
  await open(page);
  const grp = page.getByTestId("mq-grp"), adds = page.getByTestId("mq-adds"), dlg = page.getByRole("dialog");
  await expect(page.getByRole("tab", { name: /내신/ })).toContainText("아직 안 정한 것 11건");
  await expect(page.locator(".mq-list a")).toHaveCount(7); // 갈래 다섯 + 직접 볼 라온 둘
  await expect(grp.locator("h3")).toHaveText("다른 사람 — 같은 시험에 성적이 따로");
  await expect(grp.locator("tbody tr")).toHaveCount(4);
  for (const c of await grp.locator("tbody").getByRole("checkbox").all()) await expect(c).toBeChecked();
  await expect(adds).toHaveText("정하면 명부에 새 학생 4명이 생깁니다(지금 1명 → 5명).");
  await noOverflow(page);
  await shot(page, "merge_bulk_1_table");
  await grp.locator("tbody tr").filter({ hasText: "나래" }).first().getByRole("checkbox").uncheck();
  await expect(adds).toHaveText("정하면 명부에 새 학생 3명이 생깁니다(지금 1명 → 4명).");
  await grp.getByRole("button", { name: "3건 정하기(새 학생 3명 생김)" }).click();
  await expect(dlg).toContainText("고른 3건을 '다른 사람'");
  await expect(dlg).toContainText("새 학생 3명이 생깁니다(지금 1명 → 4명)");
  await shot(page, "merge_bulk_2_ask");
  await dlg.getByRole("button", { name: "취소" }).click();
  expect(await linked(), "취소하면 아무것도 바뀌지 않음").toBe(0);
  await grp.getByRole("button", { name: "3건 정하기(새 학생 3명 생김)" }).click();
  await dlg.getByRole("button", { name: "정하기", exact: true }).click();
  await expect(slotT(page)).toContainText("방금 다른 사람 3건 정함 · 새 학생 3명");
  await expect(page.getByRole("tab", { name: /내신/ })).toContainText("아직 안 정한 것 8건");
  expect([await students("가온"), await students("나래"), await linked()]).toEqual([2, 1, 3]);
  await expect(side(page, "같은 시험에 성적이 따로"), "체크를 푼 건은 갈래 그대로 남음").toContainText("1건");
  await expect(page.locator(".toast")).toHaveCount(0);
  await shot(page, "merge_bulk_3_after");
  await slotT(page).getByRole("button", { name: "되돌리기" }).click();
  await dlg.getByRole("button", { name: "되돌리기", exact: true }).click();
  await expect(slotT(page)).toContainText("3건을 되돌렸습니다.");
  await expect(page.getByRole("tab", { name: /내신/ })).toContainText("아직 안 정한 것 11건");
  expect([await students("가온"), await students("나래"), await linked()]).toEqual([0, 0, 0]);
});

test("학교별로 두 사람 · 전학 한 사람 · 명부와 같음 → 고른 것에서 묶음 되돌리기(막힌 건은 남고 까닭)", async ({ page }) => {
  await open(page);
  const grp = page.getByTestId("mq-grp"), dlg = page.getByRole("dialog"), card = page.locator(".mq-card");
  const go = async (row: string, n: number, adds: string) => {
    await side(page, row).click();
    await expect(page.getByTestId("mq-adds")).toContainText(adds);
    await grp.getByRole("button", { name: new RegExp(`^${n}건 정하기`) }).click();
    await dlg.getByRole("button", { name: "정하기", exact: true }).click();
    await expect(slotT(page)).toContainText(`${n}건 정함`);
  };
  // 두 사람으로 나누는 건은 이름을 눌러 한 건으로도 볼 수 있고, 거기에도 두 학생으로 나누기 단추
  await side(page, "학교가 다른 두 사람").click();
  await expect(grp).toHaveAttribute("data-grp", "split");
  await expect(grp.locator("tbody tr")).toContainText("새 학생 2명");
  await grp.getByRole("link", { name: "차오", exact: true }).click();
  await expect(card.locator("[data-act=split]")).toHaveText(/두 학생으로 나누기\s*두 사람 · 학교별로/);
  await expect(card.locator("[data-act=split]")).toHaveClass(/pri/);
  await shot(page, "merge_bulk_4_split");
  await go("학교가 다른 두 사람", 1, "새 학생 2명이 생깁니다(지금 1명 → 3명)");
  expect(await students("차오")).toBe(2);
  await go("학교를 옮긴 한 사람", 1, "새 학생 1명");
  expect(await students("카이")).toBe(1);
  await go("명부 학생과 같음", 1, "새 학생이 생기지 않습니다");
  expect(await students("하람")).toBe(1);
  await go("같은 시험에 성적이 따로", 4, "새 학생 4명");
  // 고른 것: 나눈 건의 글, 묶음 모두 되돌리기
  await page.getByRole("button", { name: /이미 정한 것 7건/ }).click();
  await side(page, "차오").click();
  await expect(card).toContainText("두 사람 — 새 학생 차오 · 차오");
  sql("insert into people.student_tracks (student_id, track, school_year) select student_id, 'sci', 2028 from assess.attempts where legacy_ref = 'b1'");
  await side(page, "나래").first().click();
  await expect(card).toContainText("한 번에 정한 4건 가운데 하나입니다.");
  await shot(page, "merge_bulk_5_done");
  await card.getByRole("button", { name: "4건 모두 되돌리기" }).click();
  await dlg.getByRole("button", { name: "되돌리기", exact: true }).click();
  await expect(slotT(page)).toContainText("3건을 되돌렸습니다. 1건은 되돌리지 못했습니다(가온).");
  await expect(card.locator(".mq-block")).toContainText("입시 구분 1"); // 막힌 건이 열리고 까닭이 보임
  expect([await students("가온"), await students("나래")]).toEqual([1, 0]);
  await noOverflow(page);
});

test("반 전체의 학년이 1 다름: 미리 고르지 않음 → 원장님이 켠 것만 확정(두 기록이 새 학생 하나)", async ({ page }) => {
  sql(`
    insert into assess.attempts (assessment_id, center_id, taker_name, school_id, school_name_at, grade_at, teacher_name, score, source, legacy_ref)
      select a.id, a.center_id, v.n, s.id, s.name, '중1', '가상샘', 80, 'legacy', 's' || v.n || a.school_year
      from (values ('마루'), ('바다'), ('사랑')) v(n) join assess.assessments a on a.legacy_ref in ('naesin.results:20221중간', 'naesin.results:20231중간')
      join org.schools s on s.workspace_id = 'weiz' and s.name = '누리중';
    insert into people.merge_queue (workspace_id, source, source_key, payload, candidates, reason)
      select 'weiz', 'naesin', 'grp:weiz|' || ${CA} || '|' || v.n || '|0|' || v.g, '{"kind":"q_multi","rows":1}', '{}', 'r'
      from (values ('마루', 2022), ('마루', 2023), ('바다', 2022), ('바다', 2023), ('사랑', 2022), ('사랑', 2023)) v(n, g);
  `);
  await open(page);
  const grp = page.getByTestId("mq-grp"), adds = page.getByTestId("mq-adds"), dlg = page.getByRole("dialog");
  await side(page, "반 전체의 학년이 1 다름").click();
  await expect(grp).toHaveAttribute("data-grp", "slip");
  await expect(grp.locator("tbody tr")).toHaveCount(3); // 여섯 건이 세 줄(짝은 한 줄)
  for (const c of await grp.locator("tbody").getByRole("checkbox").all()) await expect(c).not.toBeChecked();
  await expect(grp.getByRole("button", { name: /^0건 정하기/ })).toBeDisabled();
  await expect(adds).toContainText("고른 건이 없습니다.");
  await expect(page.locator(".mq-list a").filter({ hasText: "마루" })).toHaveCount(0);
  await noOverflow(page);
  await shot(page, "merge_bulk_7_slip", 1707, 897);
  await grp.locator("tbody tr").filter({ hasText: "마루" }).getByRole("checkbox").check();
  await expect(adds).toContainText("새 학생 1명이 생깁니다");
  await shot(page, "merge_bulk_8_slip_on", 1707, 897);
  await grp.getByRole("button", { name: /^1건 정하기/ }).click();
  await dlg.getByRole("button", { name: "정하기", exact: true }).click();
  await expect(slotT(page)).toContainText("같은 사람 1건 정함 · 새 학생 1명");
  expect([await students("마루"), await students("바다")]).toEqual([1, 0]);
});

test("390: 목록 → 갈래 표 → [목록으로]", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await expect(side(page, "같은 시험에 성적이 따로")).toBeVisible();
  await expect(page.locator(".mq-pane")).toBeHidden();
  await side(page, "학년이 2년 이상 다름").click();
  await expect(page.getByTestId("mq-grp").locator("tbody tr").first()).toBeVisible();
  await expect(page.getByTestId("mq-adds")).toBeInViewport();
  await noOverflow(page);
  await shot(page, "merge_bulk_6", 390, 844);
  await page.getByRole("link", { name: "목록으로" }).click();
  await expect(side(page, "라온").first()).toBeVisible();
});
