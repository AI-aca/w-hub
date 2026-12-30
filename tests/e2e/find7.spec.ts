// 찾기 시험 일곱째에서 고친 것: 성적 통계 시험 단추의 응시 수 = 열었을 때의 응시(A08) · 생기부 다시 올리기의 반영 학기는 빈 칸에서 시작(3절 1)
//   · 다른 학년도를 고른 채 생기부 · 자소서 · 면접으로 가도 어느 학년도인지 안내(3절 2) · 문항 리포트가 정리본이라는 글(B04). 자료는 모두 가상.
import { type APIRequestContext, expect as baseExpect, test, type Page } from "@playwright/test";
import { call, type J, OWNER, seedBase, seedNormal, sql, token } from "./click_audit_seed";
import { addPromptsSql, PROMPTS_A } from "./ai_prompts";
import { loginAs, prepare, resetDb } from "./fixtures";

const expect = baseExpect.configure({ timeout: 20_000 }); // 첫 불러오기가 느린 컴퓨터
const S: J = {};
const now = new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric", month: "numeric" }).formatToParts(new Date());
const part = (t: string) => Number(now.find((x) => x.type === t)!.value);
const YEAR = part("year");
/** 학년이 걸린 해(3월에 오름) — 중2 의 입시 학년도 = GY + 2 */
const GY = part("month") >= 3 ? YEAR : YEAR - 1;
const SIZES = [1707, 1280];

async function stu(rq: APIRequestContext, tk: string, ws: string, cid: number, name: string, entry: number, year: number): Promise<string> {
  const id = (await call(rq, tk, "studentSave", { name, center_id: cid, school_name: "가상중", entry_year: entry }, ws)).id as string;
  await call(rq, tk, "studentTrackSave", { student_id: id, school_year: year }, ws);
  return id;
}
test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me));
  // 내신: 2학기 중간 = 점수 없는 줄 1, 2학기 기말 = 점수는 있지만 미응시 1 · 점수 없는 줄 1 → 둘 다 응시 0명
  const row = async (sem: number, period: string, vals: [number, string, string][]) => {
    const e = (await call(request, owner, "naesinExamEnsure", { center_id: S.cA, school_year: YEAR, semester: sem, period, subject: "수학" }, S.wsA)).id;
    for (const [i, score, status] of vals) sql(`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status, teacher_name, updated_by)
      values (${e}, '${S.ids[i]}', ${S.cA}, (select id from org.schools where name = '가상중' and workspace_id = '${S.wsA}'), '중2', ${score}, '${status}', '담당A', 'owner@test.kr')`);
  };
  await row(2, "중간", [[0, "null", "정상"]]);
  await row(2, "기말", [[0, "50", "미응시"], [1, "null", "정상"]]);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do nothing`); // 올리기 단추가 켜지게(AI 는 부르지 않음)
  sql(addPromptsSql(S.wsA, PROMPTS_A));
  // 입시: 두 작업공간에 다음 학년도 둘 · 다음다음 학년도 하나씩
  for (const [ws, cid, k] of [[S.wsA, S.cA, "A"], [S.wsB, S.cB, "B"]] as const) {
    await stu(request, owner, ws, cid, `가상중삼하나${k}`, GY - 2, GY + 1);
    await stu(request, owner, ws, cid, `가상중삼둘${k}`, GY - 2, GY + 1);
    S[`two${k}`] = await stu(request, owner, ws, cid, `가상중이${k}`, GY - 1, GY + 2);
  }
  sql(`insert into admission.record_files (student_id, stage, storage_bucket, storage_path, file_name, file_size, uploaded_by) values ('${S.twoA}', 'B', 'records', 'f7/a.pdf', 'a.pdf', 10, 'owner@test.kr')`);
});
async function open(page: Page, path: string, w = 1707): Promise<void> {
  await page.setViewportSize({ width: w, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.email);
  await page.goto(`/#/${path}`);
  await expect(page.locator(".main h1").first()).toBeVisible();
}
const shot = (page: Page, n: string) => page.screenshot({ path: `test-results/shots/find7_${n}.png` });
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

test("성적 통계: 시험 단추의 수 = 열었을 때의 응시 · 점수 없는 줄 · 미응시 줄만 있는 시험은 수가 없고 먼저 열리지 않음", async ({ page }) => {
  await open(page, `${S.wsA}/naesin/stats`);
  const g = page.getByRole("group", { name: "시험", exact: true }), kpi = page.locator(".kpi-strip");
  await expect(g.locator("button.on")).toHaveText(/^1학기 중간 · \d+명$/); // 응시가 있는 가장 최근 시험
  for (const w of SIZES) { await page.setViewportSize({ width: w, height: 897 }); await fits(page); await shot(page, `1_성적통계_${w}`); }
  for (const e of ["1학기 중간", "1학기 기말", "2학기 중간", "2학기 기말"]) {
    const b = g.getByRole("button", { name: new RegExp(`^${e}`) }), n = Number((await b.innerText()).match(/· (\d+)명$/)?.[1] ?? 0);
    await b.click();
    await expect(g.locator("button.on")).toContainText(e);
    if (n) await expect(kpi).toContainText(new RegExp(`응시\\s*${n}\\s*명`)); else await expect(page.locator(".main")).not.toContainText(/응시\s*[1-9]\d*\s*명/);
    expect(n > 0, e).toBe(e === "1학기 중간");
  }
  await shot(page, "1_응시없는시험_1280");
  // 학교 · 학년으로 좁혀도 같은 셈
  await g.getByRole("button", { name: /^1학기 중간/ }).click();
  await page.getByRole("combobox", { name: "학년", exact: true }).selectOption({ label: "3학년" });
  const n3 = Number((await g.locator("button.on").innerText()).match(/· (\d+)명$/)?.[1] ?? 0);
  if (n3) await expect(kpi).toContainText(new RegExp(`응시\\s*${n3}\\s*명`)); else await expect(g.locator("button.on")).toHaveText("1학기 중간");
});

test("우수자 명단: 점수 없는 줄만 있는 시험도 [성적 입력으로 가기]", async ({ page }) => {
  await open(page, `${S.wsA}/naesin/honor`);
  const g = page.getByRole("group", { name: "시험", exact: true });
  await g.getByRole("button", { name: "2학기 중간" }).click();
  await expect(page.getByText("90점 이상 학생이 없습니다.")).toBeVisible();
  await expect(page.getByRole("link", { name: "성적 입력으로 가기" })).toBeVisible();
});

test("문항 리포트: 정리본이라는 글 · 응시한 학생이 있으면 [성적 통계]", async ({ page }) => {
  await open(page, `${S.wsA}/naesin/qreport`);
  await expect(page.locator(".main h1")).toHaveText("문항 리포트");
  await page.getByRole("combobox", { name: "학교", exact: true }).selectOption({ label: "가상중" });
  await page.getByRole("combobox", { name: "학년", exact: true }).selectOption({ label: "2학년" });
  await page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 중간" }).click();
  await expect(page.locator(".head").getByRole("link", { name: "성적 통계", exact: true })).toBeVisible(); // 응시한 학생이 있는 시험
  await expect(page.getByText("우리 학생 점수")).toBeVisible();
  await expect(page.getByTestId("rep-what")).toHaveText("문항 정리본 · 인쇄용");
  for (const w of SIZES) { await page.setViewportSize({ width: w, height: 897 }); await fits(page); await shot(page, `4_문항리포트_${w}`); }
});

test("생기부 다시 올리기(중2): 반영 학기는 빈 칸 · 앞서 올린 학기는 글로 · 고르지 않으면 막음", async ({ page }) => {
  await open(page, `${S.wsA}/record/${S.twoA}`);
  await page.locator(".main").getByRole("button", { name: /^생기부 (다시 )?올리기$/ }).first().click({ timeout: 20_000 });
  const box = page.getByLabel("생기부 올리기"), st = box.getByLabel("반영 학기");
  await expect(st).toHaveValue("");
  await expect(st.locator("option")).toHaveText(["고르세요", /중1 2학기까지/, /중2 1학기까지/, /중2 2학기까지/, /중3 1학기까지/]);
  await expect(box.getByTestId("last-stage")).toHaveText(/^앞서 올린 생기부: 중2 1학기까지 · \d{4}/);
  await page.waitForTimeout(600); // 창이 다 열린 뒤
  for (const w of SIZES) { await page.setViewportSize({ width: w, height: 897 }); await shot(page, `2_다시올리기_${w}`); }
  await box.getByRole("button", { name: "올리기", exact: true }).click();
  await expect(box.getByRole("alert")).toHaveText("올릴 생기부의 학기를 고르세요.");
});

for (const k of ["A", "B"] as const) test(`다른 학년도를 고른 채 생기부 · 자소서 · 면접 · 지원·합격(작업공간 ${k}): 네 목록 모두 안내 상자 · 누르면 그 학년도`, async ({ page }) => {
  test.setTimeout(120_000);
  const ws = k === "A" ? S.wsA : S.wsB;
  await open(page, `${ws}/apply?y=${GY + 1}`);
  const box = page.getByTestId("other-years"), yr = page.locator(".head").getByRole("combobox", { name: "입시 학년도" });
  await box.getByRole("button", { name: new RegExp(`^${GY + 2}학년도 · \\d+명 보기$`) }).click();
  await expect(yr).toHaveValue(String(GY + 2));
  for (const [menu, name] of [["record", "생기부"], ["essay", "자소서"], ["interview", "면접"], ["apply", "지원합격"]] as const) {
    await page.goto(`/#/${ws}/${menu}`);
    await expect(yr).toHaveValue(String(GY + 2));
    await expect(box).toContainText("다른 해에 지원하는 학생은 따로 있습니다");
    const back = box.getByRole("button", { name: new RegExp(`^${GY + 1}학년도 · \\d+명 보기$`) });
    const n = Number((await back.innerText()).match(/(\d+)명/)![1]);
    for (const w of SIZES) { await page.setViewportSize({ width: w, height: 897 }); await fits(page); await shot(page, `3_${name}_${k}_${w}`); }
    await back.click(); // 단추의 수 = 간 뒤의 줄 수
    await expect(yr).toHaveValue(String(GY + 1));
    await expect(page.locator(".adm-list tbody tr")).toHaveCount(n);
    await box.getByRole("button", { name: new RegExp(`^${GY + 2}학년도`) }).click();
    await expect(yr).toHaveValue(String(GY + 2));
  }
});
