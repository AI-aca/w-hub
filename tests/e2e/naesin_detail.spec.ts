// 내신 › 학생별 점수 변화: 한 시험에 상세 과목이 둘인 학생은 상세 과목마다 한 줄(둘째 점수도 보임) · 하나뿐이거나 없는 학생은 한 줄 그대로 · 한쪽만 결시.
// 자료는 모두 지어낸 가상 자료. 사진은 SHOTS_DIR(없으면 test-results/shots) 아래 naesin_detail/.
import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const db = testDb();
test.afterAll(() => db.end());
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/naesin_detail`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png` }); };
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const WS = "weiz", LOAD = { timeout: 15_000 };
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));

async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: WS, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function open(page: Page) {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/${WS}/naesin/student?c=${S.center}&y=${year}&s=${encodeURIComponent("과학")}&sc=${S.school}`);
  await expect(page.locator(".main .ch h3")).toHaveText("가상고 전체 학생별 점수", LOAD);
}

test("준비: 가상 학생 넷(상세 과목 둘 · 하나 · 없음 · 한쪽만 결시) · 과학 시험 세 번", async ({ request }) => {
  const cred = await (await request.get(`${SIGN}?email=owner@test.kr&name=${encodeURIComponent("원장")}`)).text();
  S.owner = (await (await request.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
  await db`update core.workspace_areas set ready = true where workspace_id = ${WS} and area = 'scores_naesin'`;
  const [c] = await db`select id::int as id from org.centers where workspace_id = ${WS} order by id limit 1`;
  S.center = c.id;
  await call(request, "naesinSubjectSave", { center_id: c.id, name: "과학", layout: "basic" });
  const [sc] = await db`insert into org.schools (workspace_id, center_id, name, level) values (${WS}, ${c.id}, '가상고', '고') returning id::int as id`;
  S.school = sc.id;
  const ex: number[] = [];
  for (const [y, sem, period] of [[year - 1, 2, "기말"], [year, 1, "중간"], [year, 1, "기말"]] as [number, number, string][]) {
    ex.push((await call(request, "naesinExamEnsure", { center_id: c.id, school_year: y, semester: sem, period, subject: "과학" })).id);
  }
  type Row = [exam: number, detail: string, score: number | null, status?: string];
  const add = async (name: string, rows: Row[]) => {
    const id = (await call(request, "studentSave", { name, center_id: c.id })).id as string;
    for (const [i, detail, score, status] of rows) {
      await db`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, detail_subject, score, status)
        values (${ex[i]}, ${id}, ${c.id}, ${sc.id}, ${i ? "고2" : "고1"}, ${detail}, ${score}, ${status ?? "정상"})`;
    }
  };
  await add("가상가둘", [[0, "물리학", 82], [0, "화학", 61], [1, "물리학", 88], [1, "화학", 74], [2, "물리학", 91], [2, "화학", 69.5]]);
  await add("가상나하나", [[0, "물리학", 70], [1, "물리학", 79], [2, "물리학", 85]]);
  await add("가상다없음", [[0, "", 95], [1, "", 100], [2, "", 93]]);
  await add("가상라결시", [[1, "물리학", 77], [1, "화학", 66], [2, "물리학", null, "미응시"], [2, "화학", 99]]);
});

test("학생별 점수 표: 상세 과목이 둘인 학생은 두 줄, 나머지는 한 줄 · 직전 대비는 같은 과목끼리", async ({ page }) => {
  await open(page);
  await shot(page, "1_학생별점수");
  const got = await page.locator("table.nr-st tbody tr").evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll("td")].filter((_, i, a) => i !== 1 && i !== a.length - 2).map((td) => (td.textContent ?? "").replace(/\s+/g, " ").trim())));
  expect(got).toEqual([
    ["가상가둘 물리학", "82", "88", "91", "↑3"], ["가상가둘 화학", "61", "74", "69.5", "↓4.5"],
    ["가상나하나", "70", "79", "85", "↑6"],
    ["가상다없음", "95", "100", "93", "↓7"],
    ["가상라결시 물리학", "", "77", "", "-"], ["가상라결시 화학", "", "66", "99", "↑33"],
  ]);
  await expect(page.locator(".main .ch .note").last()).toContainText("4명"); // 줄이 늘어도 사람 수는 그대로
});

test("한 학생: 상세 과목마다 선 하나 · 표의 회차에 상세 과목 · 상세 과목이 하나뿐인 학생은 그대로", async ({ page }) => {
  await open(page);
  await page.locator("table.nr-st").getByRole("link", { name: "가상가둘" }).last().click();
  const main = page.locator(".main");
  await expect(main.locator("table.many tbody tr")).toHaveCount(6, LOAD);
  await shot(page, "2_한학생_둘");
  await expect(main.locator(".nr-legend li")).toHaveText(["물리학", "화학", "같은 학교·학년 평균"]);
  await expect(main.locator("table.many tbody tr td:first-child").filter({ hasText: "· 화학" })).toHaveCount(3);
  await main.getByRole("button", { name: "다음 학생" }).click();
  await expect(main.locator("table.many tbody tr")).toHaveCount(3);
  await shot(page, "3_한학생_하나");
  await expect(main.locator(".nr-legend li")).toHaveText(["가상나하나", "같은 학교·학년 평균"]);
  await expect(main.locator("table.many tbody tr td:first-child").filter({ hasText: "물리학" })).toHaveCount(0);
});
