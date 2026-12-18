// 관리 › 같은 학생 확인(항목 67) 화면 시험 — 가짜 자료만(이름·학교 모두 지어낸 것, 시험 DB). 실제 학생 없음.
//   왼쪽 목록 줄 · 탭(내신·모의고사, 남은 건수) · 한 건 카드(이 기록과 후보 나란히, 같음 초록·다름 주황, 추천 칩) ·
//   [같은 사람 — 합치기] → 다음 건 · 알림 [되돌리기] · [다른 사람 — 따로 두기] · [나중에] · '고른 것' 표의 [되돌리기] · 모의고사 탭 · 1440/390 캡처
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { testDb } from "./test_db";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); };
async function shot2(page: Page, name: string) {
  const vp = page.viewportSize();
  await page.setViewportSize({ width: 1440, height: 900 }); await shot(page, `${name}_1440`);
  await page.setViewportSize({ width: 390, height: 844 }); await shot(page, `${name}_390`);
  if (vp) await page.setViewportSize(vp);
}
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const db = testDb();
test.afterAll(async () => { await db.end(); });
const val = async (q: string): Promise<string> => String(Object.values((await db.unsafe(q))[0] ?? {})[0] ?? "");
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
const CA = "(select id from org.centers where workspace_id = 'weiz' and kind = 'current' order by sort, id limit 1)";
const sidOf = (ref: string) => val(`select coalesce(student_id::text, '') from assess.attempts where legacy_ref = '${ref}'`);

test("준비: 가상 학교·학생·옮겨 온 성적·확인 목록", async () => {
  sql(`
    insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${CA}, '가람중', '중'), ('weiz', ${CA}, '다솜중', '중'), ('weiz', ${CA}, '누리중', '중');
    insert into people.students (workspace_id, name, center_id, school_name, entry_year, created_by, updated_by) values
      ('weiz', '가온', ${CA}, '가람중', 2024, 'test', 'test'), ('weiz', '나래', ${CA}, '누리중', 2022, 'test', 'test'),
      ('weiz', '바다2', ${CA}, '', 2024, 'migrate:mock', 'migrate:mock'), ('weiz', '바다', ${CA}, '가람중', 2024, 'test', 'test');
    insert into assess.assessments (workspace_id, kind, school_year, center_id, semester, period, subject, legacy_ref)
      values ('weiz', 'naesin', 2025, ${CA}, 1, '중간', '수학', 'naesin.results:e2e1');
    insert into assess.attempts (assessment_id, center_id, taker_name, school_id, school_name_at, grade_at, score, source, legacy_ref)
      select a.id, a.center_id, v.n, s.id, s.name, '중2', 80, 'legacy', v.r
      from assess.assessments a, (values ('가온', '가람중', 'e1'), ('나래', '다솜중', 'e2'), ('라온', '가람중', 'e3')) v(n, sc, r)
      join org.schools s on s.workspace_id = 'weiz' and s.name = v.sc
      where a.legacy_ref = 'naesin.results:e2e1';
    -- 나래 명부 학생은 2025 기말에 중3(같은 해에 학년이 다름 → 다른 사람 추천). 사랑 = 2023 중2 · 2024 중1 두 기록(학생 없음, 해가 달라 추천 없음)
    insert into assess.assessments (workspace_id, kind, school_year, center_id, semester, period, subject, legacy_ref) values
      ('weiz', 'naesin', 2025, ${CA}, 1, '기말', '수학', 'naesin.results:e2e2'), ('weiz', 'naesin', 2023, ${CA}, 1, '중간', '수학', 'naesin.results:e2e3'),
      ('weiz', 'naesin', 2024, ${CA}, 1, '중간', '수학', 'naesin.results:e2e4');
    insert into assess.attempts (assessment_id, center_id, student_id, taker_name, school_id, school_name_at, grade_at, score, source, legacy_ref)
      select a.id, a.center_id, v.sid, case when v.sid is null then v.n else '' end, s.id, s.name, v.g, 70, 'legacy', v.r
      from (values ('naesin.results:e2e2', (select id from people.students where name = '나래'), '나래', '누리중', '중3', 'e2s'),
                   ('naesin.results:e2e3', null::uuid, '사랑', '가람중', '중2', 'e4a'), ('naesin.results:e2e4', null::uuid, '사랑', '가람중', '중1', 'e4b')) v(ref, sid, n, sc, g, r)
      join assess.assessments a on a.legacy_ref = v.ref join org.schools s on s.workspace_id = 'weiz' and s.name = v.sc;
    insert into people.merge_queue (workspace_id, source, source_key, payload, candidates, reason) values
      ('weiz', 'naesin', 'grp:weiz|' || ${CA} || '|가온|0|2024', '{"kind":"q_roster","rows":1}', array(select id from people.students where name = '가온'), 'r'),
      ('weiz', 'naesin', 'grp:weiz|' || ${CA} || '|나래|0|2024', '{"kind":"q_roster","rows":1}', array(select id from people.students where name = '나래'), 'r'),
      ('weiz', 'naesin', 'grp:weiz|' || ${CA} || '|라온|0|2024', '{"kind":"q_entry","rows":1}', '{}', 'r'),
      ('weiz', 'naesin', 'grp:weiz|' || ${CA} || '|사랑|0|2022', '{"kind":"q_multi","rows":1}', '{}', 'r'),
      ('weiz', 'naesin', 'grp:weiz|' || ${CA} || '|사랑|0|2024', '{"kind":"q_multi","rows":1}', '{}', 'r');
    insert into assess.assessments (workspace_id, kind, school_year, round, legacy_ref) values ('weiz', 'mock', 2025, 1, 'mock.exams:e2e1');
    insert into assess.attempts (assessment_id, center_id, student_id, grade_at, legacy_ref)
      select a.id, ${CA}, (select id from people.students where name = '바다2'), '중2', 'm1' from assess.assessments a where a.legacy_ref = 'mock.exams:e2e1';
    insert into people.student_aliases (student_id, source, source_key) select id, 'mock', '바다2⏐가상센터' from people.students where name = '바다2';
    insert into people.merge_queue (workspace_id, source, source_key, payload, candidates, reason)
      values ('weiz', 'mock', '바다2⏐가상센터', '{"kind":"current","rows":1,"refs":["mock.exams:e2e1"]}', '{}', '이름 끝 숫자(동명이인 표시일 수 있음, Q-04 ①)');
  `);
});

test("내신: 한 건씩 나란히 보고 합치기 → 되돌리기 → 다른 사람·나중에", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/admin/users");
  await page.getByRole("link", { name: "같은 학생 확인" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "같은 학생 확인" })).toBeVisible();
  await expect(page.getByRole("tab", { name: /내신/ })).toContainText("남은 것 5건");
  await expect(page.getByRole("tab", { name: /모의고사/ })).toContainText("남은 것 1건");
  const card = page.locator(".mq-card");
  // 첫 건: 같은 센터·학교·학년 → 추천 같은 사람, 칸은 초록, 추천 후보의 합치기 단추가 주 단추
  await expect(card.locator("h3")).toHaveText("가온");
  await expect(card.locator("[data-rec=same]")).toHaveText("추천(참고): 같은 사람");
  await expect(card.locator(".mq-cmp td.eq")).toHaveCount(3);
  await expect(card.locator(".mq-cmp td.ne")).toHaveCount(0);
  await expect(card.getByRole("button", { name: "후보 1과 같은 사람 — 합치기" })).toHaveClass(/pri/);
  await noOverflow(page);
  await shot2(page, "merge_1_one");
  expect(await sidOf("e1"), "누르기 전에는 아무것도 바뀌지 않음").toBe("");
  await card.getByRole("button", { name: "후보 1과 같은 사람 — 합치기" }).click();
  await expect(page.locator(".toast").filter({ hasText: "합쳤습니다." })).toBeVisible();
  await expect(card.locator("h3")).toHaveText("나래"); // 다음 건이 바로
  expect(await sidOf("e1")).toBe(await val("select id::text from people.students where name = '가온'"));
  // 다음 건: 명부 학생이 같은 해(2025)에 다른 학년 → 추천 다른 사람, 칸 주황(학교·학년·같은 해 다른 학년)
  await expect(card.locator("[data-rec=diff]")).toHaveText("추천(참고): 다른 사람");
  await expect(card.locator("thead")).toContainText("같은 해에 학년이 다릅니다");
  await expect(card.locator(".mq-cmp td.ne")).toHaveCount(3);
  await shot(page, "merge_2_diff_1440");
  // 알림의 [되돌리기] — 첫 건이 다시 남은 것으로
  await page.locator(".toast").filter({ hasText: "합쳤습니다." }).getByRole("button", { name: "되돌리기" }).click();
  await expect(page.locator(".toast").filter({ hasText: "되돌렸습니다." })).toBeVisible();
  await expect(page.getByRole("tab", { name: /내신/ })).toContainText("남은 것 5건");
  expect(await sidOf("e1")).toBe("");
  // 나래: 다른 사람 — 따로 두기(학생 없는 줄 → 새 학생)
  await card.getByRole("button", { name: "다음 건" }).click();
  await expect(card.locator("h3")).toHaveText("나래");
  await expect(card).toContainText("새 학생으로 등록해 이 성적을 잇습니다");
  await card.getByRole("button", { name: "다른 사람 — 따로 두기" }).click();
  await expect(page.locator(".toast").filter({ hasText: "다른 사람으로 두었습니다." })).toBeVisible();
  expect(await val("select count(*) from people.students where name = '나래' and status = 'active'")).toBe("2");
  // 후보 없는 건(남은 것의 다음 건이 바로 열림): 안내 + 나중에 → 맨 뒤로
  await expect(card.locator("h3")).toHaveText("라온");
  await expect(card.locator(".mq-none")).toBeVisible();
  await card.getByRole("button", { name: "나중에" }).click();
  await expect(page.locator(".toast").filter({ hasText: "나중에 보도록" })).toBeVisible();
  // 다음 건 = 사랑: 같은 센터·이름·번호의 다른 기록(아직 학생 없음)이 후보 → 합치면 새 학생 하나에 두 기록
  await expect(card.locator("h3")).toHaveText("사랑");
  await expect(card.locator("th[data-kind=record]")).toContainText("다른 기록 · 아직 학생 없음");
  await expect(card.locator("[data-rec]")).toHaveCount(0);
  await expect(card.locator(".mq-pick")).toContainText("두 기록으로 새 학생 하나를 만듭니다");
  await shot2(page, "merge_2b_record");
  await card.getByRole("button", { name: "후보 1과 같은 사람 — 합치기" }).click();
  await expect(page.locator(".toast").filter({ hasText: "합쳤습니다." }).last()).toBeVisible();
  await expect(page.getByRole("tab", { name: /내신/ })).toContainText("남은 것 2건");
  expect(await sidOf("e4a")).toBe(await sidOf("e4b"));
  await expect(card).toContainText("나중에 보기로 한 건"); // 남은 것 = 가온 · 라온(뒤로 미룸)
  await card.getByRole("button", { name: "앞 건" }).click();
  await expect(card.locator("h3")).toHaveText("가온");
  // 고른 것: 표 + 줄 옆 [되돌리기]
  await page.getByRole("button", { name: /고른 것 3건/ }).click();
  const row = page.locator(".mq-done tbody tr");
  await expect(row).toHaveCount(3);
  await expect(row.filter({ hasText: "사랑" })).toHaveCount(2);
  await expect(row.filter({ hasText: "사랑" }).first()).toContainText("같은 사람 — 새 학생 사랑(으)로 함께");
  await expect(row.filter({ hasText: "나래" })).toContainText("다른 사람 — 새 학생 나래");
  await noOverflow(page);
  await shot2(page, "merge_3_done");
  await row.filter({ hasText: "나래" }).getByRole("button", { name: "되돌리기" }).click();
  await expect(row).toHaveCount(2);
  await row.filter({ hasText: "사랑" }).first().getByRole("button", { name: "되돌리기" }).click(); // 함께 끝낸 두 건이 함께 되돌아감
  await expect(page.locator(".mq-empty")).toContainText("아직 고른 건이 없습니다.");
  expect([await sidOf("e4a"), await sidOf("e4b")]).toEqual(["", ""]);
  expect(await sidOf("e2")).toBe("");
  expect(await val("select count(*) from people.students where name = '나래' and status = 'active'")).toBe("1");
});

test("모의고사 탭: 이 기록의 학생과 후보를 나란히 → 합치기(빈 옛 학생 보관)", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/admin/merge");
  await page.getByRole("tab", { name: /모의고사/ }).click();
  const card = page.locator(".mq-card");
  await expect(card.locator("h3")).toHaveText("바다2");
  await expect(card).toContainText("이름 끝에 숫자가 붙어 있습니다");
  await expect(card).toContainText("옮겨 온 모의고사 성적");
  await expect(card).toContainText("지금 이어진 학생을 그대로 둡니다");
  await shot2(page, "merge_4_mock");
  await card.getByRole("button", { name: "후보 1과 같은 사람 — 합치기" }).click();
  await expect(page.locator(".toast").filter({ hasText: "합쳤습니다." })).toBeVisible();
  await expect(page.locator(".mq-empty")).toContainText("남은 확인이 없습니다.");
  expect(await sidOf("m1")).toBe(await val("select id::text from people.students where name = '바다'"));
  expect(await val("select status from people.students where name = '바다2'")).toBe("archived");
});
