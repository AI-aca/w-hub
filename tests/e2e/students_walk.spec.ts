// 학생 메뉴 둘러보기에서 걸린 곳 고침(항목 117 둘러보기 — 총괄 결정 8곳). 곳마다 한 줄씩:
//   1 목록: 고른 구분 밖 학생 수 + 구분 칩(누르면 바로 바꿈) · 검색은 구분과 상관없이 전체, 결과 줄에 구분 칩
//   2 등록 창 [한 명]: 센터 칸 하나(줄의 '센터'), 두 탭 처음 값 = 내 학생 권한의 첫 센터
//   3 고치기 창: 학년 = 등록 창과 같은 고르기(저장 값은 입학 연도) · 고르기 밖은 '그 밖' + 입학 연도 칸
//   4 구분 카드: 관리 중이면 [다른 학년도 입시 등록] · 체크칸·[끝냄] 옆에 무엇이 바뀌는지 한 줄
//   5 생기부 탭 숨기기 셋의 이름 — admission.spec(진단·파일 숨기기)이 새 이름으로 확인
//   6 면접·지원·합격 탭의 빈 칸 → 그 일을 하는 화면 링크(입시 입력 권한만)
//   7 점수 근거 알림 글 — 서버 글(tests/server/admission_scibasis_test.ts)
//   8 390: 넘치는 탭 줄 끝 흐림(더 있음) · 켜진 탭이 보이게
// 자료는 모두 가상.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const WS = "weiz";
const I: J = {};
const Y = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/students_walk`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/${name}.png` }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
/** 지금 학년이 걸린 해(3월 기준, 한국 시간 — web/src/shared/core/grade.ts 와 같은 셈) */
const gradeYear = () => { const p = new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric", month: "numeric" }).formatToParts(new Date()); const y = Number(p.find((x) => x.type === "year")!.value); return Number(p.find((x) => x.type === "month")!.value) >= 3 ? y : y - 1; };

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: I.owner, ws: WS, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const open = async (page: Page, path: string, email = "owner@test.kr") => { await prepare(page); await page.goto("/"); await loginAs(page, email); await page.goto(path); };
const calm = (page: Page) => expect(page.locator(".main .loading")).toHaveCount(0, { timeout: 15_000 });
const stuTab = (page: Page, name: string) => page.locator(".head .tabs a").filter({ hasText: new RegExp(`^\\s*${name}`) });

test("준비: 입시 관리 하나(올해) · 실전특강 반 둘(올해) · 열람 계정", async ({ request }) => {
  I.owner = await token(request, "owner@test.kr", "원장");
  sql(`update core.workspace_areas set ready = true where workspace_id = '${WS}' and area in ('class', 'admission')`);
  const cs = ((await call(request, "me")).centers as J[]).filter((c) => c.workspace_id === WS);
  I.c1 = cs[0].id;
  I.가 = (await call(request, "studentSave", { name: "걸음가", center_id: I.c1, school_name: "가상중" })).id;
  I.나 = (await call(request, "studentSave", { name: "걸음나", center_id: I.c1, school_name: "가상중" })).id;
  I.다 = (await call(request, "studentSave", { name: "걸음다", center_id: I.c1, school_name: "가상여중" })).id;
  await call(request, "studentTrackSave", { student_id: I.가, school_year: Y + 1 }); // 입시 학년도 Y+1 = 올해 학생
  await call(request, "classSetup", { kind: "course", name: "가상 걸음반" });
  let meta = await call(request, "classMeta");
  const course = meta.courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: course, name: "올해 학기", starts_on: `${Y}-01-01`, ends_on: `${Y}-12-31` });
  meta = await call(request, "classMeta");
  await call(request, "rosterAdd", { course_id: course, student_ids: [I.나, I.다] });
  await token(request, "walk-vw@test.kr", "걸음열람");
  await call(request, "userSave", { email: "walk-vw@test.kr", status: "approved", memberships: [
    { workspace_id: WS, area: "students", role: "viewer", center_ids: null }, { workspace_id: WS, area: "admission", role: "viewer", center_ids: null }] });
});

test("1 목록: 고른 구분 밖 학생 수 + 구분 칩 · 검색은 구분과 상관없이 전체(결과 줄에 구분 칩)", async ({ page }) => {
  await open(page, `/#/${WS}/students?k=manage`);
  await calm(page);
  const more = page.getByTestId("stu-more");
  await expect(more).toContainText("다른 구분에");
  await expect(page.locator(".main table tbody tr", { hasText: "걸음나" })).toHaveCount(0);
  await shot(page, "01_목록_다른구분");
  await more.getByRole("button", { name: /^실전특강/ }).click();
  await expect(page.locator(".main table tbody tr", { hasText: "걸음나" })).toBeVisible();
  await page.getByRole("group", { name: "조건" }).getByLabel("구분").selectOption("manage");
  await page.getByLabel("학생 검색", { exact: true }).fill("걸음다");
  const row = page.locator(".main table tbody tr", { hasText: "걸음다" });
  await expect(row).toBeVisible();
  await expect(row).toContainText("실전특강");
  await shot(page, "02_검색_구분칩");
});

test("2 등록 창: [한 명]은 센터 칸 하나(내 학생 권한의 첫 센터) · [여러 명] 기본 센터는 비어 있음(센터가 여럿인 계정)", async ({ page }) => {
  await open(page, `/#/${WS}/students`);
  await page.locator(".head").getByRole("button", { name: "+ 학생 등록" }).click();
  const reg = page.getByRole("dialog", { name: "학생 등록" });
  await expect(reg.getByLabel("모두 이 센터로")).toHaveCount(0);
  await expect(reg.getByLabel("센터", { exact: true })).toHaveValue(String(I.c1));
  await shot(page, "03_등록창_한명");
  await reg.getByRole("tab", { name: "여러 명" }).click();
  await expect(reg.getByLabel("모두 이 센터로")).toHaveValue("");
});

test("3 고치기 창: 학년 고르기(저장 = 입학 연도) · 고르기 밖은 '그 밖' + 입학 연도 칸", async ({ page, request }) => {
  await open(page, `/#/${WS}/students/${I.다}`);
  await page.locator("main .head").getByRole("button", { name: "정보 고치기" }).click();
  const d = page.getByRole("dialog", { name: "학생 정보 고치기" });
  await expect(d.locator('input[name="entry_year"]')).toHaveCount(0);
  await d.getByLabel("학년", { exact: true }).selectOption({ label: "중2" });
  await shot(page, "04_고치기창_학년");
  await d.getByRole("button", { name: "저장", exact: true }).click();
  await expect(d).toHaveCount(0);
  expect((await call(request, "studentGet", { id: I.다 })).student.entry_year).toBe(gradeYear() - 1);
  await page.locator("main .head").getByRole("button", { name: "정보 고치기" }).click();
  await expect(d.getByLabel("학년", { exact: true })).toHaveValue("m2");
  await d.getByLabel("학년", { exact: true }).selectOption("x");
  await expect(d.locator('input[name="entry_year"]')).toHaveValue(String(gradeYear() - 1));
});

test("4 구분 카드: 관리 중이면 [다른 학년도 입시 등록] · 체크칸·[끝냄] 옆에 무엇이 바뀌는지", async ({ page }) => {
  await open(page, `/#/${WS}/students/${I.가}`);
  const card = page.getByLabel("학생 구분");
  await expect(card.getByRole("button", { name: "다른 학년도 입시 등록", exact: true })).toBeVisible();
  await expect(card).toContainText("끄면 생기부 진단만 하고 자소서·면접·지원·합격 목록에서 빠집니다");
  await expect(card).toContainText("끝내면 입시 목록에서 빠집니다");
  await shot(page, "05_구분카드");
});

test("6 면접·지원·합격 탭의 빈 칸: 입력 권한이면 그 일을 하는 화면 링크 · 열람은 글만", async ({ page, browser }) => {
  await open(page, `/#/${WS}/students/${I.가}/apply`);
  await calm(page);
  const card = page.getByTestId("stu-adm-track");
  await expect(card.getByRole("link", { name: "지원·합격에서 넣기" })).toHaveCount(2);
  await expect(card.getByRole("link", { name: "지원·합격에서 넣기" }).first()).toHaveAttribute("href", new RegExp(`#/${WS}/apply\\?y=\\d+&s=${I.가}$`));
  await shot(page, "06_지원합격_빈칸");
  await stuTab(page, "면접").click();
  await expect(card.getByRole("link", { name: "면접 화면에서 만들기" })).toBeVisible();
  const p2 = await browser.newPage();
  await open(p2, `/#/${WS}/students/${I.가}/interview`, "walk-vw@test.kr");
  await expect(p2.getByTestId("stu-adm-track")).toContainText("아직 없음");
  await expect(p2.getByTestId("stu-adm-track").getByRole("link")).toHaveCount(0);
  await p2.close();
});

test("8 390: 넘치는 탭 줄 끝이 흐림(더 있음) · 끝 탭을 켜면 그 탭이 보이고 앞쪽이 흐림", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, `/#/${WS}/students/${I.가}`);
  await calm(page);
  const tabs = page.locator(".head .tabs");
  await expect(tabs).toHaveAttribute("data-more", /r/);
  await shot(page, "07_390_탭줄_더있음");
  const last = page.locator(".head .tabs a").last();
  await page.goto(await last.evaluate((a) => (a as HTMLAnchorElement).href));
  await calm(page);
  await expect(page.locator(".head .tabs a.on")).toBeInViewport();
  await expect(tabs).toHaveAttribute("data-more", /l/);
  await shot(page, "08_390_끝탭");
});

test("끝: 시험 DB 영역 다시 끄기", () => {
  sql(`update core.workspace_areas set ready = false where workspace_id = '${WS}' and area = 'admission'`); // 실전특강(class)은 처음부터 켜져 있음(0004)
});
