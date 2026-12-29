// 홈 내신 판(원장님 12-29): '남은 70줄' 대신 점수 안 넣은 학생 수 · 과목 수. 누르면 빈 줄이 가장 많은 시험의 성적 입력이 빈 줄만 보이게 열리고,
//   띠에 나머지 시험. 자료는 모두 가상. 사진은 SHOTS_DIR 아래 home_naesin_blank/.
import { execFileSync } from "node:child_process";
import { expect, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1707, height: 897 } });
const shot = shooter("home_naesin_blank"), T: J = {}, OWNER = "owner@test.kr", LOAD = { timeout: 30_000 };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const YEAR = 2026;
/** 시험마다 [과목, 학기, 이름 → 점수("" = 빈 줄)]. 빈 줄: 수학 1학기 셋(빈갑 · 빈을 · 빈병), 과학 1학기 둘(빈갑 · 빈을), 수학 2학기 하나(빈갑) → 학생 3명 · 6과목 */
const EXAMS: [string, number, Record<string, string>][] = [
  ["수학", 1, { 가상빈갑: "", 가상빈을: "", 가상빈병: "", 가상찬정: "91" }],
  ["과학", 1, { 가상빈갑: "", 가상빈을: "", 가상찬정: "82" }],
  ["수학", 2, { 가상빈갑: "", 가상찬정: "73" }],
  ["과학", 2, { 가상찬정: "64" }],
];

test.beforeAll(async ({ request }) => {
  test.setTimeout(180_000);
  resetDb();
  T.o = await token(request, OWNER, "원장");
  for (const ws of ["weiz", "yonsei"]) {
    sql(`update core.workspace_areas set ready = true where workspace_id = '${ws}' and area = 'scores_naesin'`);
    const call = (a: string, b: J = {}) => apiCall(request, a, b, T.o, ws);
    const cid = ((await call("me")).centers as J[]).find((c) => c.workspace_id === ws)!.id;
    sql(`insert into org.schools (workspace_id, center_id, name, level) values ('${ws}', ${cid}, '가상빈줄중', '중')`);
    for (const [i, name] of ["수학", "과학"].entries()) await call("naesinSubjectSave", { center_id: cid, name, layout: "basic", sort: (i + 1) * 10 });
    const sc = ((await call("naesinPick", { area: "scores_naesin" })).schools as J[]).find((s) => s.name === "가상빈줄중")!.id, st: J = {};
    for (const [subject, semester, who] of EXAMS) {
      const id = (await call("naesinExamEnsure", { center_id: cid, school_year: YEAR, semester, period: "중간", subject })).id;
      for (const [name, score] of Object.entries(who)) {
        st[name] ??= (await call("naesinStudentAdd", { center_id: cid, school_year: YEAR, school_id: sc, grade_at: "중2", name })).student.id;
        await call("naesinRowAdd", { id, school_id: sc, grade_at: "중2", student_id: st[name], score });
      }
    }
  }
});

const card = (p: Page) => p.locator(".hm-prog [data-key=naesin]"), bar = (p: Page) => p.getByTestId("naesin-blank");
const table = (p: Page) => p.locator("main table[aria-label^=\"내신 성적\"]");
const names = async (p: Page) => (await table(p).locator("tr[data-row] td.stk input").evaluateAll((a) => a.map((x) => (x as HTMLInputElement).value))).sort();
const score = (p: Page, n: string) => p.getByLabel(`가상빈줄중 중2 ${n} 점수`, { exact: true });

for (const [ws, tag] of [["weiz", "A"], ["yonsei", "B"]]) test(`작업공간 ${tag}: 학생 · 과목 수 → 누르면 빈 줄만 → 넣으면 줄어듦 → 새로 고침 → 다른 시험 → 모든 줄`, async ({ page }) => {
  test.setTimeout(180_000);
  await openAs(page, OWNER, `/#/${ws}/home`, 90_000);
  await expect(card(page)).toContainText("점수 안 넣은 학생 3명 · 6과목", LOAD);
  await expect(card(page)).toContainText(/4\s*\/\s*10과목/);
  await shot(page, `후_1_홈_${tag}`);
  await card(page).click();
  // 빈 줄이 가장 많은 시험(수학 1학기 중간)이 빈 줄만
  await expect(bar(page)).toContainText("이 시험 3명", LOAD);
  await expect.poll(() => names(page)).toEqual(["가상빈갑", "가상빈병", "가상빈을"]);
  await expect(bar(page)).toContainText("전체 학생 3명 · 6과목");
  await expect(bar(page)).toContainText("이 밖에 2개 시험에 빈 줄이 있습니다");
  const go = bar(page).locator("a.btn[href*=\"b=\"]");
  expect(await go.allInnerTexts(), "빈 줄이 많은 시험부터").toEqual(["과학 1학기 중간 · 2명", "수학 2학기 중간 · 1명"]);
  await shot(page, `후_2_빈줄만_${tag}`);
  // 넣은 줄은 자리에 남고 수만 줄어듦
  await score(page, "가상빈갑").fill("88"); await score(page, "가상빈갑").blur();
  await expect(bar(page)).toContainText("이 시험 2명");
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  expect(await names(page)).toEqual(["가상빈갑", "가상빈병", "가상빈을"]);
  // 새로 고치면 아직 빈 줄만
  await page.reload();
  await expect.poll(() => names(page), LOAD).toEqual(["가상빈병", "가상빈을"]);
  await expect(bar(page)).toContainText("전체 학생 3명 · 5과목", LOAD);
  // 띠의 다른 시험
  await go.first().click();
  await expect.poll(() => names(page), LOAD).toEqual(["가상빈갑", "가상빈을"]);
  await expect(page.locator(".cond").getByLabel("과목", { exact: true })).toHaveValue("과학");
  // 모든 줄
  await bar(page).getByRole("link", { name: "모든 줄 보기" }).click();
  await expect(bar(page)).toHaveCount(0);
  await expect.poll(() => names(page), LOAD).toEqual(["가상빈갑", "가상빈을", "가상찬정"]);
  await expect(page).not.toHaveURL(/[?&]b=/);
  // 홈으로 돌아오면 넣은 만큼 줄어 있음
  await page.goto(`/#/${ws}/home`);
  await expect(card(page)).toContainText("점수 안 넣은 학생 3명 · 5과목", LOAD);
});

for (const [ws, tag] of [["weiz", "A"], ["yonsei", "B"]]) test(`작업공간 ${tag}: 미응시 · 휴회로 표시한 줄은 홈 · 표 · 나머지 시험 어디에도 세지 않음`, async ({ page, request }) => {
  test.setTimeout(180_000);
  // 앞 시험 뒤: 빈 줄 5(수학 1학기 빈을 · 빈병, 과학 1학기 빈갑 · 빈을, 수학 2학기 빈갑). 거기에 미응시 줄(수학 1학기)과 휴회 줄(다른 빈 줄이 없는 과학 2학기)을 더함
  const call = (a: string, b: J = {}) => apiCall(request, a, b, T.o, ws);
  const cid = ((await call("me")).centers as J[]).find((c) => c.workspace_id === ws)!.id, sc = ((await call("naesinPick", { area: "scores_naesin" })).schools as J[]).find((s) => s.name === "가상빈줄중")!.id;
  const who = (await call("naesinStudentAdd", { center_id: cid, school_year: YEAR, school_id: sc, grade_at: "중2", name: "가상쉼무" })).student.id;
  for (const [subject, semester, status] of [["수학", 1, "미응시"], ["과학", 2, "휴회"]] as const) {
    const id = (await call("naesinExamEnsure", { center_id: cid, school_year: YEAR, semester, period: "중간", subject })).id;
    await call("naesinRowAdd", { id, school_id: sc, grade_at: "중2", student_id: who, score: "", status });
  }
  await openAs(page, OWNER, `/#/${ws}/home`, 90_000);
  await expect(card(page)).toContainText("점수 안 넣은 학생 3명 · 5과목", LOAD);
  await expect(card(page)).toContainText(/5\s*\/\s*10과목/);
  await card(page).click();
  await expect(bar(page)).toContainText("전체 학생 3명 · 5과목", LOAD);
  await expect(bar(page)).toContainText("이 밖에 2개 시험에 빈 줄이 있습니다");
  await expect(bar(page)).not.toContainText("과학 2학기");
  // 미응시 줄이 섞인 시험: 표에도 없음
  const math = bar(page).locator("a.btn[href*=\"b=\"]", { hasText: "수학 1학기 중간" });
  await expect(math).toHaveText("수학 1학기 중간 · 2명");
  await math.click();
  await expect.poll(() => names(page), LOAD).toEqual(["가상빈병", "가상빈을"]);
  await expect(bar(page)).toContainText("이 시험 2명");
  await shot(page, `후_3_미응시휴회뺌_${tag}`);
  // 빈 줄을 미응시로 바꾸면 바로 줄고, 새로 고친 표와 홈에서도 빠짐
  const st = page.getByLabel("가상빈줄중 중2 가상빈병 상태", { exact: true });
  await st.focus(); await st.selectOption("미응시"); // 보기는 칸에 들어갈 때 채워짐(lazy_opts)
  await expect(bar(page)).toContainText("이 시험 1명");
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  await page.reload();
  await expect.poll(() => names(page), LOAD).toEqual(["가상빈을"]);
  await page.goto(`/#/${ws}/home`);
  await expect(card(page)).toContainText("점수 안 넣은 학생 2명 · 4과목", LOAD);
  await expect(card(page)).toContainText(/5\s*\/\s*9과목/);
});

test("빈 줄이 없으면 '모두 끝'이고 누르는 판이 아님", async ({ page }) => {
  sql("update assess.attempts set score = 70 where kind = 'naesin' and score is null and status = '정상'");
  await openAs(page, OWNER, "/#/weiz/home", 90_000);
  await expect(card(page)).toContainText("모두 끝", LOAD);
  expect(await card(page).evaluate((e) => e.tagName)).toBe("DIV");
});
