// 보는 화면은 자료가 있는 가장 최근 시험을 먼저 연다(찾기 시험 넷째 A19 · A22 · A07 · A14). 입력 화면은 새로 만든 시험이 먼저(전과 같음).
//   같은 표의 헤맴 셋도 여기서: 내신 학생별 추이 이름 검색(A09) · 여러 명 등록 안내(A04) · 반 옮기기 까닭(A40). 자료는 모두 가상.
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { call, type J, OWNER, seedBase, seedNormal, sql } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";

const expect = baseExpect.configure({ timeout: 20_000 }); // 첫 불러오기가 느린 컴퓨터
const S: J = {};
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));

test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  const N = await seedNormal(request, owner, me);
  Object.assign(S, N);
  // 2차 모의고사: 만들기만 하고 응시자 0명
  S.mock2 = (await call(request, owner, "mockCreate", { school_year: year, round: 2, title: "가상 모의고사 둘" }, N.wsA)).id;
  // 내신 1학기 기말: 90점 이상 0명 · 문항 없음(1학기 중간에는 100 · 85 · 93.5 와 문항 2개)
  const e2 = (await call(request, owner, "naesinExamEnsure", { center_id: N.cA, school_year: year, semester: 1, period: "기말", subject: "수학" }, N.wsA)).id;
  sql(`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status, teacher_name, updated_by)
    values (${e2}, '${N.ids[0]}', ${N.cA}, (select id from org.schools where name = '가상중' and workspace_id = '${N.wsA}'), '중2', 71, '정상', '담당A', 'owner@test.kr')`);
});
async function open(page: Page, path: string, email: string = OWNER.email): Promise<void> {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(`/#/${S.wsA}/${path}`);
  await expect(page.locator(".main h1").first()).toBeVisible();
}
const side = (page: Page, name: string) => page.getByRole("navigation", { name: /화면$/ }).getByRole("link", { name, exact: true }).click();
const exam = (page: Page) => page.getByRole("combobox", { name: "시험", exact: true });
const slot = (page: Page) => page.getByRole("group", { name: "시험", exact: true }).locator("button.on");

test("모의고사: 입력은 새 차수, 보는 화면은 응시자가 있는 마지막 차수 · 사람이 고른 시험은 그대로", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, "mock");
  await expect(exam(page)).toHaveValue(String(S.mock2)); // 성적 입력 = 새로 만든 2차
  await side(page, "성적표");
  await expect(exam(page)).toHaveValue(String(S.mock));
  await expect(page.getByText("가상학생11").first()).toBeVisible();
  await side(page, "종합성적");
  await expect(exam(page)).toHaveValue(String(S.mock));
  await side(page, "성적 입력"); // 입력으로 돌아와도 1차를 다시 여는지: 종합성적에서 온 주소가 1차라 저절로 연 시험이 아니면 그대로
  await expect(exam(page)).toBeVisible();
  // 2차를 손으로 고르면 보는 화면도 2차 — 빈 자리에 1차로 가는 단추
  await exam(page).selectOption(String(S.mock2));
  await side(page, "종합성적");
  await expect(exam(page)).toHaveValue(String(S.mock2));
  await expect(page.getByText("2차 시험에 입력된 학생이 없습니다")).toBeVisible();
  await page.getByRole("link", { name: "1차 · 6명 보기" }).click();
  await expect(exam(page)).toHaveValue(String(S.mock));
});

test("모의고사: 열람 계정은 메뉴를 누르면 바로 1차 · 입력으로 옮기면 새 차수", async ({ page }) => {
  await open(page, "mock/0/total");
  await expect(exam(page)).toHaveValue(String(S.mock));
  await side(page, "성적 입력");
  await expect(exam(page)).toHaveValue(String(S.mock2));
});

test("모의고사 바뀐 내역: 창 안에서 시험을 고른다", async ({ page }) => {
  await open(page, "mock");
  await expect(exam(page)).toHaveValue(String(S.mock2));
  await page.getByRole("button", { name: "바뀐 내역" }).click();
  const dlg = page.getByRole("dialog"), pick = dlg.getByRole("combobox", { name: "바뀐 내역을 볼 시험" });
  await expect(pick).toHaveValue(String(S.mock2));
  await pick.selectOption(String(S.mock));
  await expect(dlg.getByText("가상학생11").first()).toBeVisible();
});

test("내신: 우수자 명단의 다른 시험 단추 · 문항 리포트는 문항이 있는 시험 · 입력은 들고 온 시험", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, "naesin/honor");
  await expect(slot(page)).toHaveText("1학기 기말"); // 성적은 있는 시험
  await page.getByTestId("honor-others").getByRole("link", { name: "1학기 중간 · 2명" }).click();
  await expect(slot(page)).toHaveText("1학기 중간");
  await expect(page.getByRole("table", { name: "우수자 명단" }).locator("tbody tr")).toHaveCount(2);
  await page.goto("about:blank");
  await page.evaluate(() => sessionStorage.clear()).catch(() => undefined);
  await page.goto(`/#/${S.wsA}/naesin/stats`);
  await side(page, "문항 리포트");
  await expect(page.locator(".main h1")).toHaveText("문항 리포트");
  await expect(page.getByTestId("rep-key")).toHaveText("= 리포트 있음");
  await page.getByRole("combobox", { name: "학교", exact: true }).selectOption({ label: "가상중" });
  await page.getByRole("combobox", { name: "학년", exact: true }).selectOption({ label: "2학년" });
  await expect(slot(page)).toContainText("1학기 중간");
  await expect(page.getByTestId("rep-key")).toHaveText("= 리포트 있음");
  // 사람이 빈 시험을 누르면 그대로 둔다
  await page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 기말" }).click();
  await expect(slot(page)).toContainText("1학기 기말");
});

test("내신: 빈 시험을 들고 문항 리포트로 가면 있는 시험, 문항 입력으로 가면 들고 온 시험", async ({ page }) => {
  await open(page, "naesin/stats");
  await expect(slot(page)).toHaveText("1학기 기말");
  await side(page, "출제 통계");
  await expect(slot(page)).toContainText("1학기 중간");
  await side(page, "문항 입력");
  await expect(slot(page)).toContainText("1학기 기말");
});

test("내신 학생별 추이: 이름만 적고 Enter — 한 명이면 바로 열고 없으면 까닭", async ({ page }) => {
  await open(page, "naesin/student");
  const box = page.getByRole("combobox", { name: "학생 이름 검색" });
  await box.fill("가상학생11"); await box.press("Enter");
  await expect(page.getByRole("combobox", { name: "학생", exact: true }).locator("option:checked")).toContainText("가상학생11");
  await box.fill("없는이름"); await box.press("Enter");
  await expect(page.locator("#toasts .toast").last()).toContainText("없는이름 학생이 이 센터의 수학 기록에 없습니다");
});

test("등록 · 옮기기: 꼭 넣을 칸을 화면에 적는다", async ({ page }) => {
  await open(page, "students");
  await page.getByRole("button", { name: /학생 등록/ }).first().click();
  await page.getByRole("tab", { name: "여러 명" }).or(page.getByRole("button", { name: "여러 명" })).first().click();
  await expect(page.getByText("기본 센터와 줄마다 이름은 꼭 넣습니다.")).toBeVisible();
  await expect(page.getByText("기본 센터 *")).toBeVisible();
});
