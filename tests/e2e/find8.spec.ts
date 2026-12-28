// 찾기 시험 여덟째에서 고친 것: 홈 줄 · 다른 화면의 '~로 가기'가 고른 값(시험 · 학년도 · 학생 · 센터 · 과목)을 들고 간다(이어서 하기가 다른 시험을 열던 것)
//   · 작업공간 B 입학요강 학교 고르기에 표의 학교가 모두(작업공간 A 도 같이 봄) · 응시가 아주 적은 최근 시험은 먼저 열지 않음(성적 통계 · 우수자 명단). 자료는 모두 가상.
import { type APIRequestContext, expect as baseExpect, type Locator, test, type Page } from "@playwright/test";
import { call, type J, OWNER, seedBase, seedNormal, sql } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";

const expect = baseExpect.configure({ timeout: 20_000 }); // 첫 불러오기가 느린 컴퓨터
const S: J = {};
const YEAR = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const SIZES = [1707, 1280];
const en = encodeURIComponent;

/** 내신 시험 하나 + 점수 줄(학생 차례 번호 · 점수) */
async function exam(rq: APIRequestContext, tk: string, o: { c: number; y: number; sem: number; per: string; subject: string; school: string }, vals: [string, number][]): Promise<number> {
  const id = (await call(rq, tk, "naesinExamEnsure", { center_id: o.c, school_year: o.y, semester: o.sem, period: o.per, subject: o.subject }, S.wsA)).id as number;
  for (const [stu, score] of vals) sql(`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status, teacher_name, updated_by)
    values (${id}, '${stu}', ${o.c}, (select id from org.schools where name = '${o.school}' and center_id = ${o.c}), '중2', ${score}, '정상', '담당A', 'owner@test.kr')`);
  return id;
}
test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me));
  const c = (a: string, b: J = {}, ws = S.wsA) => call(request, owner, a, b, ws);
  // 센터 2: 과목 과학, 지난 학년도 2학기 기말 — 첫 센터 · 올해 · 수학 · 최근 시험과 모두 다른 시험
  S.c2 = (me.centers as J[]).filter((x) => x.workspace_id === S.wsA && x.id !== S.cA)[0].id;
  await c("naesinSubjectSave", { center_id: S.c2, name: "과학", layout: "basic" });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('${S.wsA}', ${S.c2}, '가상둘중', '중')`);
  S.stu2 = (await c("studentSave", { name: "가상둘째센터", center_id: S.c2, school_name: "가상둘중", entry_year: YEAR - 1 })).id;
  const far = await exam(request, owner, { c: S.c2, y: YEAR - 1, sem: 2, per: "기말", subject: "과학", school: "가상둘중" }, [[S.stu2, 64.5]]);
  // 센터 1: 올해 1학기 기말 응시 1명(95점 — 우수자 명단에도 듦). 1학기 중간은 3명
  const few = await exam(request, owner, { c: S.cA, y: YEAR, sem: 1, per: "기말", subject: "수학", school: "가상중" }, [[S.ids[0], 95]]);
  const mid = (await c("naesinExamEnsure", { center_id: S.cA, school_year: YEAR, semester: 1, period: "중간", subject: "수학" })).id;
  // 이어서 하기 맨 위 = 내신 셋 → 기출(준비하며 남은 다른 기록은 뒤로 — 칸 높이에 들어가는 줄만 보인다)
  sql("update core.audit_log set at = at - case when action = '문항 분석 저장' then interval '10 minutes' else interval '3 hours' end");
  sql("update assess.attempt_log set at = at - interval '3 hours'");
  for (const [i, id] of [far, few, mid].entries()) sql(`insert into assess.attempt_log (assessment_id, field, at, email) values (${id}, 'score', now() - interval '${i + 1} minutes', 'owner@test.kr')`);
  // 진단 전 생기부 하나(홈 할 일의 입시 묶음)
  sql(`insert into admission.record_files (student_id, stage, file_name, parsed_text) values ('${S.ids[0]}', 'A', '가상.pdf', '가상 생기부 글 ' || (select name || ' ' || school_name from people.students where id = '${S.ids[0]}'))`);
  // 입학요강: 설정에 없는 학교의 자료(작업공간 A · B)
  for (const [ws, k, names] of [[S.wsA, "a", ["가상영재하나"]], [S.wsB, "b", ["가상외고하나", "가상국제고둘", "기타"]]] as [string, string, string[]][])
    for (const [i, n] of names.entries()) sql(`insert into admission.materials (workspace_id, kind, school_name, file_name, storage_bucket, storage_path, file_size, created_by)
      values ('${ws}', 'guide', '${n}', '${YEAR + 1}_${n}_요강.pdf', 'materials', 'guide/f8_${k}${i}.pdf', 1048576, 'owner@test.kr')`);
});
async function open(page: Page, path: string, w = 1707): Promise<void> {
  await page.setViewportSize({ width: w, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.email);
  await page.goto(`/#/${path}`);
  await expect(page.locator(".main h1").first()).toBeVisible();
}
const shots = async (page: Page, n: string) => {
  for (const w of SIZES) {
    await page.setViewportSize({ width: w, height: 897 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${n} ${w} 옆으로 넘침`).toBe(true);
    // 나타나는 중에 흐리게 찍히지 않게(스크롤에 묶인 움직임은 끝나지 않으므로 1초까지만)
    await page.evaluate(() => Promise.race([Promise.allSettled(document.getAnimations().map((a) => a.finished)), new Promise((r) => setTimeout(r, 1000))]).then(() => undefined));
    await page.screenshot({ path: `test-results/shots/find8_${n}_${w}.png` });
  }
  await page.setViewportSize({ width: 1707, height: 897 });
};
const slot = (page: Page) => page.getByRole("group", { name: "시험", exact: true }).locator("button.on");
const picked = (page: Page, name: string) => page.locator(".main").getByRole("combobox", { name, exact: true }).locator("option:checked");
const recent = (page: Page, re: RegExp): Locator => page.locator(".home-recent .hr-list a").filter({ hasText: re }).first();
/** 이어서 하기 줄은 칸 높이에 들어가는 만큼만 보인다(글꼴 · 화면마다 다름) — 안 보이면 [더 보기]로 펼친다 */
const seen = (page: Page, row: Locator) => expect(async () => {
  if (!await row.isVisible()) await page.locator(".home-recent").getByText(/^더 보기/).click({ timeout: 1000 });
  await expect(row).toBeVisible({ timeout: 1000 });
}).toPass({ timeout: 20_000 });

test("홈 › 이어서 하기: 누른 그 내신 시험이 열린다(센터 · 학년도 · 과목 · 시험) · 앞에 보던 학교로 가려지지 않음 · 새로 고쳐도 그대로", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, `${S.wsA}/home`);
  await expect(page.locator('.home-recent .hr-list a[href*="/naesin/input"]')).toHaveCount(4);
  await shots(page, "1_홈_이어서하기");
  const links = await page.locator(".home-recent .hr-list a").evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? "").filter((h) => h.includes("/naesin/input")));
  for (const [cid, y, sub, e] of [[S.c2, YEAR - 1, "과학", "2-기말"], [S.cA, YEAR, "수학", "1-기말"], [S.cA, YEAR, "수학", "1-중간"]])
    expect(links, `${y} ${sub} ${e}`).toContain(`#/${S.wsA}/naesin/input?c=${cid}&y=${y}&s=${en(sub)}&e=${en(e)}`);
  const go = async (cid: number, e: string, score: string) => {
    await page.goto(`/#/${S.wsA}/home`);
    const row = page.locator(`.home-recent .hr-list a[href*="/naesin/input?c=${cid}&"][href$="e=${en(e)}"]`);
    await seen(page, row);
    await row.click();
    await expect(page.locator(".main h1")).toHaveText("성적 입력");
    await expect(slot(page)).toContainText(e.replace("-", "학기 "));
    await expect.poll(() => page.locator(".main table input").evaluateAll((xs) => xs.map((x) => (x as HTMLInputElement).value)).then((v) => v.some((x) => Number(x) === Number(score))).catch(() => false), { timeout: 20_000 }).toBe(true);
  };
  await go(S.c2, "2-기말", "64.5");
  await expect(picked(page, "과목")).toHaveText("과학");
  await shots(page, "1_누른시험_센터2_지난해");
  await page.reload();
  await expect(slot(page)).toContainText("2학기 기말");
  await go(S.cA, "1-기말", "95");
  await shots(page, "1_누른시험_센터1");
  await go(S.cA, "1-중간", "93.5");
});

test("홈 › 이어서 하기: 기출 줄은 그 시험의 문항 입력", async ({ page }) => {
  await open(page, `${S.wsA}/home`);
  await seen(page, recent(page, /가상중 2학년 수학/));
  await recent(page, /가상중 2학년 수학/).click();
  await expect(page.locator(".main h1")).toHaveText("문항 입력");
  await expect(slot(page)).toContainText("1학기 중간");
  await expect(picked(page, "학교")).toContainText("가상중");
  await expect(picked(page, "학년")).toHaveText("2학년");
  await shots(page, "1_기출_문항입력");
});

test("홈 › 할 일: 경보 줄은 그 학생만 · [모두 보기]로 전체 · 고른 센터는 목록까지", async ({ page }) => {
  await open(page, `${S.wsA}/home`);
  const row = page.locator(`.ht-list a[href*="/alerts/"][href*="s=${S.ids[0]}"]`).first();
  await expect(row).toContainText("가상학생11");
  await row.click();
  const one = page.getByTestId("care-one"), rows = page.locator(".main table tbody tr");
  await expect(one).toContainText("가상학생11 학생의 것만 보입니다.");
  await expect(rows.first()).toContainText("가상학생11");
  await expect(rows.filter({ hasNotText: "가상학생11" })).toHaveCount(0);
  await shots(page, "1_할일_그학생만");
  await one.getByRole("button", { name: "모두 보기" }).click();
  await expect(one).toHaveCount(0);
  expect(page.url()).not.toContain("s=");
  // 센터를 고르면 입시 목록 · 학생 카드도 그 센터로
  await page.goto(`/#/${S.wsA}/home`);
  await page.locator(".main").getByRole("combobox", { name: "센터", exact: true }).selectOption(String(S.cA));
  const more = page.locator('.home [data-more*="/record?"]').first();
  await expect(more).toHaveAttribute("data-more", new RegExp(`[?&]c=${S.cA}(&|$)`));
  await page.goto(`/${await more.getAttribute("data-more")}`);
  await expect(picked(page, "센터")).toHaveAttribute("value", String(S.cA));
});

test("학생 화면에서 가는 길: 학생별 추이 · 관리 대상 · 실전특강 · 모의고사가 그 학생으로", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, `${S.wsA}/students/${S.ids[1]}/naesin`);
  await page.locator(".stu-trend").first().click();
  await expect(page.locator(".main h1")).toHaveText("학생별 추이");
  await expect(picked(page, "학생")).toContainText("가상학생12");
  await shots(page, "1_학생별추이");
  await page.reload();
  await expect(picked(page, "학생")).toContainText("가상학생12");
  await page.goto(`/#/${S.wsA}/students/${S.ids[1]}/class`);
  await page.getByRole("link", { name: "실전특강 화면에서 보기" }).click();
  const body = page.locator(".main table tbody");
  await expect(body.first()).toContainText("가상학생12");
  await expect(body.first()).not.toContainText("가상학생11");
  await page.goto(`/#/${S.wsA}/students/${S.ids[0]}/class`);
  const care = page.getByRole("link", { name: "관리 대상 화면" });
  const cls = (await care.getAttribute("href"))!.match(/\/care\/class\/(\d+)/)![1];
  await expect(care).toHaveAttribute("href", new RegExp(`/care/class/\\d+\\?f=all&s=${S.ids[0]}$`));
  await care.click();
  await expect(page.getByTestId("care-one")).toContainText("가상학생11");
  await page.goto(`/#/${S.wsA}/class/${S.term}/dash/${cls}/${S.ids[1]}`);
  const mock = page.getByRole("link", { name: "모의고사에서 보기" });
  await expect(mock).toHaveAttribute("href", new RegExp(`/mock/\\d+/trend\\?s=${S.ids[1]}$`)); // 받은 뒤의 주소
  await mock.click();
  await expect(page.locator(".main")).toContainText("가상학생12");
});

test("작업공간 B 입학요강: 표에 있는 학교가 고르기에 모두 있고 고르면 그 학교만 · 작업공간 A 도", async ({ page }) => {
  await open(page, `${S.wsB}/apply/materials`);
  const sel = page.locator(".main").getByRole("combobox", { name: "학교", exact: true }), rows = page.locator(".main table tbody tr");
  await expect(rows).toHaveCount(3);
  for (const n of ["가상외고하나", "가상국제고둘"]) {
    await expect(sel.locator("option", { hasText: n })).toHaveCount(1);
    await sel.selectOption({ label: n });
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText(n);
  }
  await expect(sel.locator("option", { hasText: /^기타$/ })).toHaveCount(1); // 두 번 나오지 않음
  await shots(page, "2_입학요강_B");
  await page.goto(`/#/${S.wsA}/apply/materials`);
  await expect(rows).toHaveCount(1);
  await sel.selectOption({ label: "가상영재하나" });
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("가상영재하나");
});

test("성적 통계 · 우수자 명단: 응시 1명뿐인 최근 시험은 건너뛰고 까닭 한 줄 · 사람이 고른 시험은 그대로(다른 화면 · 새로 고침)", async ({ page }) => {
  await open(page, `${S.wsA}/naesin/stats`);
  const g = page.getByRole("group", { name: "시험", exact: true }), side = (n: string) => page.getByRole("navigation", { name: /화면$/ }).getByRole("link", { name: n, exact: true }).click();
  const why = "1학기 기말에는 아직 응시가 1명뿐이라, 응시가 많은 시험 가운데 가장 최근인 1학기 중간을 열었습니다.";
  await expect(slot(page)).toHaveText("1학기 중간 · 3명");
  await expect(page.locator(".main")).toContainText(why);
  await shots(page, "3_성적통계");
  await side("우수자 명단");
  await expect(slot(page)).toContainText("1학기 중간");
  await expect(page.getByRole("table", { name: "우수자 명단" }).locator("tbody tr")).toHaveCount(2);
  await shots(page, "3_우수자명단");
  await side("문항 리포트"); // 문항이 있는 가장 최근 시험(전과 같음)
  await expect(slot(page)).toContainText("1학기 중간");
  await side("성적 통계");
  await g.getByRole("button", { name: /^1학기 기말/ }).click();
  await expect(slot(page)).toHaveText("1학기 기말 · 1명");
  await expect(page.locator(".main")).not.toContainText("1명뿐이라");
  await expect(page).toHaveURL(/[?&]h=1/);
  await page.reload();
  await expect(slot(page)).toHaveText("1학기 기말 · 1명");
  await side("우수자 명단");
  await expect(slot(page)).toContainText("1학기 기말");
});
