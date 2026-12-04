// 5-A 화면 시험: 성적 › 내신 첫 화면(센터·학년도·과목·시험 4개, 요약·줄 읽기), 학생 탭 '내신' 구분(계산, 지금 학년도 내신 줄이 있는 학생).
// scores_naesin 영역은 운영에서 꺼져 있다(ready=false). 꺼져 있으면 성적 메뉴에 '모의고사/내신' 고르기가 없고(운영 화면 변화 0),
// 이 시험에서만 켠 뒤 화면을 본다. 센터 범위(송도만 계정)·내신만 있는 계정(고르기 없이 바로 내신)·연세국제(센터 고르기 없음)도 본다.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: false }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, tk: string, action: string, body: J = {}, ws = "weiz"): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function open(page: Page, email: string, path: string) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(path);
}

test("준비: 모의고사 영역만 켜짐(운영과 같음)·계정·과목·학교·학생·내신 줄", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock'`);
  S.owner = await token(request, "owner@test.kr");
  const centers = (await call(request, S.owner, "me")).centers as J[];
  S.c = Object.fromEntries(centers.map((c) => [`${c.workspace_id}:${c.name}`, c.id]));
  for (const [e, ms] of [
    ["ns-sadm@test.kr", [{ workspace_id: "weiz", area: "scores_naesin", role: "admin", center_ids: [S.c["weiz:송도"]] }, { workspace_id: "weiz", area: "students", role: "viewer" }]],
    ["ns-vw@test.kr", [{ workspace_id: "weiz", area: "scores_naesin", role: "viewer" }]],
  ] as [string, J[]][]) {
    await token(request, e);
    await call(request, S.owner, "userSave", { email: e, status: "approved", memberships: ms });
  }
  for (const c of ["송도", "청라"]) for (const [i, [n, l]] of [["수학", "basic"], ["과학", "basic"]].entries()) await call(request, S.owner, "naesinSubjectSave", { center_id: S.c["weiz:" + c], name: n, layout: l, sort: i + 1 });
  await call(request, S.owner, "naesinSubjectSave", { center_id: S.c["yonsei:세종"], name: "영어", layout: "english" }, "yonsei");
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.c["weiz:송도"]}, '송도중', '중'), ('weiz', ${S.c["weiz:송도"]}, '송도고', '고'), ('weiz', ${S.c["weiz:청라"]}, '청라중', '중')`);
  const stu: string[] = [];
  for (const n of ["내신가", "내신나", "내신다", "내신라"]) stu.push((await call(request, S.owner, "studentSave", { name: n, center_id: S.c["weiz:송도"] })).id);
  const ex = await call(request, S.owner, "naesinExamEnsure", { center_id: S.c["weiz:송도"], school_year: year, semester: 1, period: "중간", subject: "수학" });
  const sid = (n: string) => `(select id from org.schools where name = '${n}')`;
  sql(`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status, teacher_name, detail_subject) values
    (${ex.id}, '${stu[0]}', ${S.c["weiz:송도"]}, ${sid("송도중")}, '중2', 100, '정상', '담당A', ''),
    (${ex.id}, '${stu[1]}', ${S.c["weiz:송도"]}, ${sid("송도중")}, '중2', 92.5, '정상', '담당A', ''),
    (${ex.id}, '${stu[2]}', ${S.c["weiz:송도"]}, ${sid("송도고")}, '고1', 81, '정상', '담당B', '수학Ⅰ'),
    (${ex.id}, '${stu[3]}', ${S.c["weiz:송도"]}, ${sid("송도고")}, '고1', 95, '특강신청', '', '수학Ⅰ')`);
  const ch = await call(request, S.owner, "naesinExamEnsure", { center_id: S.c["weiz:청라"], school_year: year, semester: 1, period: "중간", subject: "수학" });
  void ch;
});

test("내신 영역이 꺼져 있으면(운영 지금 상태) 성적 화면은 지금 그대로 — 모의고사/내신 고르기 없음", async ({ page }) => {
  await open(page, "owner@test.kr", "/#/weiz/scores");
  await expect(page.locator("nav.menu")).toContainText("성적");
  await expect(page.locator(".main")).toContainText("학년도 시험이 없습니다");
  await expect(page.getByRole("tablist", { name: "성적 종류" })).toHaveCount(0);
  await page.goto("/#/weiz/scores/naesin");
  await expect(page.getByRole("tablist", { name: "성적 종류" })).toHaveCount(0);
  await expect(page.locator(".main")).not.toContainText("내신");
  await shot(page, "62_내신_영역꺼짐_성적화면그대로");
});

test("영역을 켜면: 모의고사/내신 고르기 → 내신 첫 화면(센터·학년도·과목·시험 4개, 요약·줄)", async ({ page }) => {
  sql(`update core.workspace_areas set ready = true where area in ('scores_naesin')`);
  await open(page, "owner@test.kr", "/#/weiz/scores");
  const sw = page.getByRole("tablist", { name: "성적 종류" });
  await expect(sw).toBeVisible();
  await sw.getByRole("tab", { name: "내신" }).click();
  await expect(page).toHaveURL(/#\/weiz\/scores\/naesin/);
  await page.getByLabel("센터").selectOption({ label: "송도" });
  await expect(page.locator(".main h1")).toHaveText(`${year}학년도 1학기 중간고사 수학`);
  const kpis = page.locator(".kpis");
  await expect(kpis).toContainText("응시3명");
  await expect(kpis).toContainText("입력 4명");
  await expect(kpis).toContainText("평균91.2"); // (100+92.5+81)/3 = 91.1666 → 원본 f1 = 91.2 (특강신청 95 는 빠짐, C-03)
  await expect(kpis).toContainText("만점1명");
  await expect(kpis).toContainText("90점 이상2명");
  await expect(kpis).toContainText("66.7%");
  const t = page.getByRole("table", { name: "내신 성적" });
  await expect(t.locator("tbody tr[data-row]")).toHaveCount(4);
  await expect(t).toContainText("90점대");
  await expect(t).toContainText("특강신청");
  await expect(t.locator("thead")).toContainText("상세 과목");
  await expect(page.locator(".s2 .item.on")).toContainText("1학기 중간");
  await expect(page.locator(".s2 .item.on small")).toHaveText("4명");
  await shot(page, "63_내신_첫화면_요약과줄");
  await page.locator(".s2 .item", { hasText: "2학기 기말" }).click();
  await expect(page.locator(".main")).toContainText("이 시험에 입력된 성적이 없습니다");
  await page.getByRole("tab", { name: "과학" }).click();
  await expect(page.locator(".main h1")).toHaveText(`${year}학년도 2학기 기말고사 과학`);
  await sw.getByRole("tab", { name: "모의고사" }).click();
  await expect(page.locator(".main")).toContainText("학년도 시험이 없습니다");
});

test("센터 범위(송도만)·내신만 있는 계정·학생 탭 '내신' 구분", async ({ page }) => {
  await open(page, "ns-sadm@test.kr", "/#/weiz/scores");
  await expect(page.getByRole("tablist", { name: "성적 종류" })).toHaveCount(0); // 모의고사 권한이 없으면 고르기 없이 바로 내신
  await expect(page.locator(".main h1")).toContainText("중간고사 수학");
  await expect(page.getByLabel("센터")).toHaveCount(0); // 볼 수 있는 센터가 하나면 고르기 없음
  await expect(page.locator(".main .crumb")).toContainText("송도");
  await expect(page.getByRole("table", { name: "내신 성적" }).locator("tbody tr[data-row]")).toHaveCount(4);
  await shot(page, "64_내신_송도만계정");
  await page.goto("/#/weiz/students");
  const pick = page.getByRole("combobox", { name: "구분" });
  await expect(pick).toContainText("내신 4");
  await pick.selectOption("naesin");
  await expect(page.locator(".main")).toContainText("내신가");
  await shot(page, "65_학생_구분_내신4");
});

test("연세국제: 센터 고르기 없이 영어 과목", async ({ page }) => {
  await open(page, "owner@test.kr", "/#/yonsei/scores/naesin");
  await expect(page.getByLabel("센터")).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "영어" })).toBeVisible();
  await expect(page.locator(".main h1")).toContainText("영어");
  await expect(page.locator(".main")).toContainText("이 시험에 입력된 성적이 없습니다");
  await shot(page, "66_내신_연세국제_센터고르기없음");
});
