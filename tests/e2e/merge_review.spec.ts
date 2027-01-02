// 관리 › 같은 학생 확인(항목 67) 화면 시험 — 가짜 자료만(이름·학교 모두 지어낸 것, 시험 DB). 실제 학생 없음.
//   왼쪽 건 목록(이름·까닭·추천) + 오른쪽 한 건(이 기록과 후보 나란히, 같음·다름을 색과 글로) · 표 바로 아래 같은 크기 단추 한 줄 ·
//   고르면 다음 건 · 오른쪽 맨 위 '방금 한 것' [되돌리기] 한 자리(떠다니는 알림 없음) · 고른 것(같은 이름 두 줄 구별) · 되돌리기 막힘은 그 단추 자리에 까닭 ·
//   390 은 목록 → 한 건, 고르는 단추가 첫 화면에 · 모의고사 탭 · 1440/390 캡처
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
    -- 나래 명부 학생은 2025 기말에 중3(같은 해에 학년이 다름 → 다른 사람 추천). 사랑 = 2023 중2 · 2024 중2 두 기록(학생 없음, 같은 학교·학년 1 차이라 추천 없음 = 직접 볼 것)
    -- 가온(명부와 같음)·나래(학년이 2 어긋남)는 규칙으로 답이 나와 갈래 표에 묶인다(merge_bulk.spec.ts) — 표의 이름을 눌러 한 건씩 본다
    insert into assess.assessments (workspace_id, kind, school_year, center_id, semester, period, subject, legacy_ref) values
      ('weiz', 'naesin', 2025, ${CA}, 1, '기말', '수학', 'naesin.results:e2e2'), ('weiz', 'naesin', 2023, ${CA}, 1, '중간', '수학', 'naesin.results:e2e3'),
      ('weiz', 'naesin', 2024, ${CA}, 1, '중간', '수학', 'naesin.results:e2e4');
    insert into assess.attempts (assessment_id, center_id, student_id, taker_name, school_id, school_name_at, grade_at, score, source, legacy_ref)
      select a.id, a.center_id, v.sid, case when v.sid is null then v.n else '' end, s.id, s.name, v.g, 70, 'legacy', v.r
      from (values ('naesin.results:e2e2', (select id from people.students where name = '나래'), '나래', '누리중', '중3', 'e2s'),
                   ('naesin.results:e2e3', null::uuid, '사랑', '가람중', '중2', 'e4a'), ('naesin.results:e2e4', null::uuid, '사랑', '가람중', '중2', 'e4b')) v(ref, sid, n, sc, g, r)
      join assess.assessments a on a.legacy_ref = v.ref join org.schools s on s.workspace_id = 'weiz' and s.name = v.sc;
    insert into people.merge_queue (workspace_id, source, source_key, payload, candidates, reason) values
      ('weiz', 'naesin', 'grp:weiz|' || ${CA} || '|가온|0|2024', '{"kind":"q_roster","rows":1}', array(select id from people.students where name = '가온'), 'r'),
      ('weiz', 'naesin', 'grp:weiz|' || ${CA} || '|나래|0|2024', '{"kind":"q_roster","rows":1}', array(select id from people.students where name = '나래'), 'r'),
      ('weiz', 'naesin', 'grp:weiz|' || ${CA} || '|라온|0|2024', '{"kind":"q_entry","rows":1}', '{}', 'r'),
      ('weiz', 'naesin', 'grp:weiz|' || ${CA} || '|사랑|0|2022', '{"kind":"q_multi","rows":1}', '{}', 'r'),
      ('weiz', 'naesin', 'grp:weiz|' || ${CA} || '|사랑|0|2023', '{"kind":"q_multi","rows":1}', '{}', 'r');
    insert into assess.assessments (workspace_id, kind, school_year, round, legacy_ref) values ('weiz', 'mock', 2025, 1, 'mock.exams:e2e1');
    insert into assess.attempts (assessment_id, center_id, student_id, grade_at, legacy_ref)
      select a.id, ${CA}, (select id from people.students where name = '바다2'), '중2', 'm1' from assess.assessments a where a.legacy_ref = 'mock.exams:e2e1';
    insert into people.student_aliases (student_id, source, source_key) select id, 'mock', '바다2⏐가상센터' from people.students where name = '바다2';
    insert into people.merge_queue (workspace_id, source, source_key, payload, candidates, reason)
      values ('weiz', 'mock', '바다2⏐가상센터', '{"kind":"current","rows":1,"refs":["mock.exams:e2e1"]}', '{}', '이름 끝 숫자(동명이인 표시일 수 있음, Q-04 ①)');
  `);
});

const btn = (page: Page, name: RegExp) => page.locator(".mq-acts").getByRole("button", { name });
const slotT = (page: Page) => page.locator(".mq-slot");
/** 갈래 표를 열고 그 표의 이름을 눌러 한 건 보기 */
const openIn = async (page: Page, grp: string, name: string) => {
  await page.locator(".mq-list a").filter({ hasText: grp }).click();
  await page.getByTestId("mq-grp").getByRole("link", { name, exact: true }).click();
};

test("내신: 목록에서 한 건씩 보고 한 번 눌러 끝내기 → 방금 한 것 되돌리기 → 고른 것 · 되돌리기 막힘", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/admin/users");
  await page.getByRole("link", { name: "같은 학생 확인" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "같은 학생 확인" })).toBeVisible();
  await expect(page.getByRole("tab", { name: /내신/ })).toContainText("아직 안 정한 것 5건");
  await expect(page.getByRole("tab", { name: /모의고사/ })).toContainText("아직 안 정한 것 1건");
  const list = page.locator(".mq-list a"), card = page.locator(".mq-card");
  await expect(list).toHaveCount(5);
  await expect(list.first()).toHaveAttribute("aria-current", "true");
  await openIn(page, "명부 학생과 같음", "가온");
  // 첫 건: 같은 센터·학교·학년 → 추천 같은 사람, 칸은 초록 + '같음' 글, 추천 후보의 단추가 주 단추
  await expect(card.locator("h3")).toHaveText("가온");
  await expect(card.locator("[data-rec=same]")).toHaveText("같은 사람 추천(참고)");
  await expect(card.locator(".mq-cmp td.eq")).toHaveCount(3);
  await expect(card.locator(".mq-cmp td.eq").first()).toContainText("같음");
  await expect(card.locator(".mq-cmp td.ne")).toHaveCount(0);
  await expect(btn(page, /^같은 학생으로 합치기/)).toHaveClass(/pri/);
  await expect(page.locator(".mq-acts .mq-act")).toHaveCount(3);
  await expect(page.locator(".toast")).toHaveCount(0);
  await noOverflow(page);
  await shot2(page, "merge_1_one");
  expect(await sidOf("e1"), "누르기 전에는 아무것도 바뀌지 않음").toBe("");
  await btn(page, /^같은 학생으로 합치기/).click();
  await expect(slotT(page)).toContainText(/방금 가온 · [초중고]\d — 같은 사람으로 합침/);
  await expect(page.getByTestId("mq-grp")).toContainText("학년이 2년 이상 다름"); // 그 갈래가 끝나 다음 갈래 표로
  await expect(page.locator(".toast")).toHaveCount(0);
  expect(await sidOf("e1")).toBe(await val("select id::text from people.students where name = '가온'"));
  await openIn(page, "학년이 2년 이상 다름", "나래");
  // 명부 학생이 같은 해(2025)에 두 학년 위 → 추천 다른 사람, 칸 주황 + '다름' 글, 따로 두기가 주 단추
  await expect(card.locator("[data-rec=diff]")).toHaveText("다른 사람 추천(참고)");
  await expect(card.locator("thead")).toContainText("학년이 2년 이상 어긋납니다");
  await expect(card.locator(".mq-cmp td.ne")).toHaveCount(3);
  await expect(card.locator(".mq-cmp td.ne").first()).toContainText("다름");
  await expect(btn(page, /^다른 학생으로 두기/)).toHaveClass(/pri/);
  await shot(page, "merge_2_diff_1440");
  // 방금 한 것 [되돌리기] — 첫 건이 다시 남은 것으로, 그 건이 열림
  await slotT(page).getByRole("button", { name: "되돌리기" }).click();
  await expect(slotT(page)).toContainText("되돌렸습니다.");
  await expect(page.getByRole("tab", { name: /내신/ })).toContainText("아직 안 정한 것 5건");
  await expect(card.locator("h3")).toHaveText("가온");
  expect(await sidOf("e1")).toBe("");
  // 나래: 목록에서 골라 다른 사람 — 따로 두기(학생 없는 줄 → 새 학생). 화면을 바꾸면 알림은 사라짐
  await openIn(page, "학년이 2년 이상 다름", "나래");
  await expect(slotT(page)).toHaveCount(0);
  await expect(card.locator("h3")).toHaveText("나래");
  await expect(btn(page, /^다른 학생으로 두기/)).toContainText("다른 사람 · 새 학생으로");
  await btn(page, /^다른 학생으로 두기/).click();
  await expect(slotT(page)).toContainText(/나래 · [초중고]\d — 다른 사람으로 둠/);
  expect(await val("select count(*) from people.students where name = '나래' and status = 'active'")).toBe("2");
  await list.filter({ hasText: "라온" }).click();
  // 후보 없는 건: 단추는 따로 두기·나중에 둘 → 나중에 = 맨 뒤로
  await expect(card.locator("h3")).toHaveText("라온");
  await expect(card.locator(".mq-none")).toContainText("명부에 같은 이름 후보 없음");
  await expect(page.locator(".mq-acts .mq-act")).toHaveCount(2);
  await btn(page, /^나중에/).click();
  await expect(slotT(page)).toContainText(/라온 · [초중고]\d — 나중에 보기로 뒤로 보냄/);
  // 다음 건 = 사랑: 같은 센터·이름·번호의 다른 기록(아직 학생 없음)이 후보 → 합치면 새 학생 하나에 두 기록
  await expect(card.locator("h3")).toHaveText("사랑");
  await expect(card.locator("th[data-kind=record]")).toContainText("다른 기록(학생 없음)");
  await expect(card.locator("[data-rec]")).toHaveCount(0);
  await expect(btn(page, /^같은 학생으로 합치기/)).toContainText("같은 사람 · 새 학생 하나로");
  await shot2(page, "merge_2b_record");
  await btn(page, /^같은 학생으로 합치기/).click();
  await expect(page.getByRole("tab", { name: /내신/ })).toContainText("아직 안 정한 것 2건");
  expect(await sidOf("e4a")).toBe(await sidOf("e4b"));
  await expect(list.filter({ hasText: "라온" })).toContainText("나중에"); // 남은 것 = 가온 · 라온(뒤로 미룸)
  // 고른 것: 왼쪽 목록 3줄, 함께 고른 같은 이름 두 줄은 학년으로 구별
  await page.getByRole("button", { name: /이미 정한 것 3건/ }).click();
  await expect(list).toHaveCount(3);
  const sa = list.filter({ hasText: "사랑" });
  await expect(sa).toHaveCount(2);
  expect(await sa.nth(0).locator("b").textContent()).not.toBe(await sa.nth(1).locator("b").textContent());
  await expect(sa.first()).toContainText("같은 사람 — 새 학생 사랑");
  await expect(list.filter({ hasText: "나래" })).toContainText("다른 사람 — 새 학생 나래");
  await noOverflow(page);
  await shot2(page, "merge_3_done");
  // 되돌리기 막힘: 새 학생에 입시 구분이 생기면 [되돌리기] 자리에 까닭(떠다니는 알림 아님)
  sql(`insert into people.student_tracks (student_id, track, school_year) select student_id, 'sci', 2028 from assess.attempts where legacy_ref = 'e4a'`);
  await sa.nth(1).click();
  await expect(card).toContainText("함께 정한 건");
  await btn(page, /^이 결정 되돌리기/).click();
  await expect(card.locator(".mq-block")).toContainText("되돌릴 수 없습니다");
  await expect(card.locator(".mq-block")).toContainText("입시 구분 1");
  await expect(page.locator(".toast")).toHaveCount(0);
  expect(await sidOf("e4a")).not.toBe("");
  // 막힌 것을 아는 동안은 [되돌리기] 단추 대신 까닭만(함께 정한 건도 같음)
  await expect(card.locator("[data-act=undo]")).toHaveCount(0);
  await shot2(page, "merge_3b_blocked");
  await sa.nth(0).click();
  await expect(card.locator(".mq-block")).toContainText("되돌릴 수 없습니다");
  await expect(card.locator("[data-act=undo]")).toHaveCount(0);
  await sa.nth(1).click();
  sql(`delete from people.student_tracks where student_id = (select student_id from assess.attempts where legacy_ref = 'e4a')`);
  await page.reload(); // 새로 열면 다시 해 볼 수 있다
  await btn(page, /^이 결정 되돌리기/).click(); // 함께 고른 두 건이 함께 되돌아감
  await expect(slotT(page)).toContainText("되돌렸습니다.");
  expect([await sidOf("e4a"), await sidOf("e4b")]).toEqual(["", ""]);
  await page.getByRole("button", { name: /이미 정한 것 1건/ }).click();
  await list.filter({ hasText: "나래" }).click();
  await btn(page, /^이 결정 되돌리기/).click();
  await expect(slotT(page)).toContainText("되돌렸습니다.");
  expect(await sidOf("e2")).toBe("");
  expect(await val("select count(*) from people.students where name = '나래' and status = 'active'")).toBe("1");
});

test("390: 목록 → 한 건, 고르는 단추가 첫 화면에 보임, [목록으로]", async ({ page }) => {
  await prepare(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/admin/merge");
  await expect(page.locator(".mq-list a").first()).toBeVisible();
  await expect(page.locator(".mq-pane")).toBeHidden();
  await openIn(page, "학년이 2년 이상 다름", "나래");
  await expect(page.locator(".mq-side")).toBeHidden();
  await expect(page.locator(".mq-card h3")).toHaveText("나래");
  const acts = page.locator(".mq-acts");
  for (const b of await acts.locator(".mq-act").all()) await expect(b).toBeInViewport();
  // 단추 줄은 화면 폭 전체, 큰 글은 한 낱말, 작은 글은 "누구 · 무엇"
  expect((await acts.boundingBox())!.width).toBe(390);
  await expect(acts.locator(".mq-act").first()).toHaveText(/^\s*같은 학생으로 합치기\s*같은 사람 · 나래에 합침\s*$/);
  // 끝까지 밀어 올리면 표 마지막 줄이 단추 줄에 덮이지 않는다
  // 밀어 올리는 곳은 main.main(redesign 틀 — 767px 아래 .content 는 늘어나기만 하고 스크롤은 main 이 한다). 정말 맨 끝까지 갔는지도 본다
  await page.locator("main.main").evaluate((el) => { el.scrollTop = el.scrollHeight; });
  expect(await page.locator("main.main").evaluate((el) => el.scrollTop), "본문이 실제로 밀려 올라감").toBeGreaterThan(0);
  const last = (await page.locator(".mq-cmp tbody tr").last().boundingBox())!, bar = (await acts.boundingBox())!;
  expect(last.y + last.height).toBeLessThanOrEqual(bar.y);
  await noOverflow(page);
  await page.getByRole("link", { name: "목록으로" }).click();
  await expect(page.locator(".mq-list a").first()).toBeVisible();
});

test("모의고사 탭: 이 기록의 학생과 후보를 나란히 → 합치기(빈 옛 학생 보관)", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/admin/merge");
  await page.getByRole("tab", { name: /모의고사/ }).click();
  const card = page.locator(".mq-card");
  await expect(card.locator("h3")).toHaveText("바다2");
  await expect(card).toContainText("이름 끝에 숫자");
  await expect(card).toContainText("옮겨 온 모의고사");
  await expect(btn(page, /^다른 학생으로 두기/)).toContainText("지금 학생 그대로");
  await shot2(page, "merge_4_mock");
  await btn(page, /^같은 학생으로 합치기/).click();
  await expect(card).toContainText("남은 확인이 없습니다.");
  expect(await sidOf("m1")).toBe(await val("select id::text from people.students where name = '바다'"));
  expect(await val("select status from people.students where name = '바다2'")).toBe("archived");
});
