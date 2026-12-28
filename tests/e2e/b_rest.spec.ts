// 작업공간 B 의 남은 틀림: 학생 요약 옆 창의 입시 표 · 생기부 점수를 다시 열면 새 점수 · 문항 창 미리 보기의 그림 · AI 문항 분석에서 둘 다 넣기.
// 자료는 모두 지어낸 가상 자료. 사진은 SHOTS_DIR(없으면 test-results/shots) 아래 b_rest/. AI 는 시험 서버의 가짜 AI.
import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs } from "./daily_kit";
import { diagAccounts, diagPaper, WS } from "./diag_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const db = testDb();
test.afterAll(() => db.end());
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/b_rest`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.setViewportSize({ width: 1707, height: 897 }); await page.waitForTimeout(500); await page.screenshot({ path: `${OUT}/${name}.png` }); };
const S: J = {};
const YR = 2028, LOAD = { timeout: 15_000 };
const basis = (en: J) => ({ englishGrades: en, koreanGrades: { "3-1": "A" }, socialGrades: { "3-1": "A" }, attendance: {}, schoolViolence: "" });
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });
const openQ = async (page: Page, text: string, no: number) => {
  await openAs(page, "owner@test.kr", `/#/${WS}/diag/questions?p=${S.p.pid}`);
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.getByTestId("diag-questions").locator("tr", { hasText: text }).getByRole("button", { name: "고치기" }).click();
  return dlg(page, `${no}번 문항 고치기`);
};

test("준비: 가상 학생 둘(입시 등록 · 등록 없음) · 내신 줄 · 생기부 점수 · 시험지 · 가짜 AI 지시문", async ({ request }) => {
  S.T = await diagAccounts(request, "br");
  const api = (a: string, b: J = {}) => apiCall(request, a, b, S.T.owner, WS);
  await db`update core.workspace_areas set ready = true where workspace_id = ${WS} and area in ('admission', 'scores_naesin')`;
  const [c] = await db`select id::int as id from org.centers where workspace_id = ${WS} order by id limit 1`;
  S.c = c.id;
  S.a = (await api("studentSave", { name: "가상외가", center_id: c.id, school_name: "가상중" })).id;
  S.b = (await api("studentSave", { name: "가상외나", center_id: c.id, school_name: "가상중" })).id;
  await api("studentTrackSave", { student_id: S.a, school_year: YR });
  await api("naesinSubjectSave", { center_id: c.id, name: "수학", layout: "basic" });
  await db`insert into org.schools (workspace_id, center_id, name, level, sort) values (${WS}, ${c.id}, '가상중', '중', 1) on conflict do nothing`;
  const ex = (await api("naesinExamEnsure", { center_id: c.id, school_year: 2026, semester: 1, period: "중간", subject: "수학" })).id;
  for (const id of [S.a, S.b]) await db`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status) values (${ex}, ${id}, ${c.id}, (select id from org.schools where workspace_id = ${WS} and name = '가상중' limit 1), '중2', 90, '정상')`;
  await api("admForeignSave", { student_id: S.a, basis: basis({ "2-1": "B", "2-2": "B", "3-1": "B" }) });
  S.p = await diagPaper(request, S.T.owner, "가상 남은 시험지", 30);
  await db`insert into core.settings (key, value) values ('gemini_key', '"test-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`;
  await db`insert into ai.prompts (workspace_id, area, key, version, content, created_by) values (${WS}, 'diag', 'q_analyze', 1, '<<QA>>', 'owner@test.kr') on conflict do nothing`;
});

test("학생 요약 옆 창: 입시에 등록한 학생은 등록한 학년도 · 등록하지 않은 학생은 '입시 등록 없음'('구분 없음'이 아님)", async ({ page }) => {
  await openAs(page, "owner@test.kr", `/#/${WS}/naesin/input?c=${S.c}&y=2026&s=${encodeURIComponent("수학")}&e=${encodeURIComponent("1-중간")}`);
  const sheet = page.getByTestId("stu-sheet"), name = (id: string) => page.locator(`.main td.act a[data-sheet][href*="${id}"]`).first();
  await name(S.a).click();
  await expect(sheet).toBeVisible(LOAD);
  await shot(page, "1_옆창_입시등록");
  await expect(sheet.locator(".stu-sum-chips")).toHaveText(`외고·국제고 입시 ${YR}학년도`);
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await name(S.b).click();
  await expect(sheet.locator(".stu-sum-chips")).toHaveText("입시 등록 없음", LOAD);
});

test("생기부 점수: 다른 분이 새 점수를 넣은 뒤 다시 열면 새 점수와 새 칸 · 고치던 칸은 그대로 두고 저장할 때 물음", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", `/#/${WS}/students/${S.a}/record`);
  const now = page.locator("[aria-label='지금 점수'] h2 b").first(), en = page.getByLabel("영어 3학년 1학기");
  await expect(en).toHaveValue("B", LOAD);
  const first = await now.innerText();
  await page.goto(`/#/${WS}/home`);
  await expect(now).toHaveCount(0, LOAD);
  await apiCall(request, "admForeignSave", { student_id: S.a, basis: basis({ "2-1": "A", "2-2": "A", "3-1": "A" }) }, S.T.owner, WS);
  const read = page.waitForResponse((r) => r.request().postData()?.includes("studentAdmission") === true || r.request().postData()?.includes("admForeignGet") === true, LOAD).catch(() => null);
  await page.goto(`/#/${WS}/students/${S.a}/record`);
  await read;
  await expect(now).toBeVisible(LOAD);
  await page.waitForTimeout(1500);
  await shot(page, "2_생기부점수_다시열기");
  await expect(now).not.toHaveText(first);
  await expect(en).toHaveValue("A");
  await expect(page.locator("[aria-label='점수 기록'] tbody tr")).toHaveCount(2);
  // 고치던 칸이 있으면 같은 학생의 다른 탭에 갔다 와도 그대로 · 그사이 새 점수가 있으면 저장할 때 묻는다
  await en.selectOption("C");
  await page.goto(`/#/${WS}/students/${S.a}/essay`);
  await expect(en).toHaveCount(0, LOAD);
  await apiCall(request, "admForeignSave", { student_id: S.a, basis: basis({ "2-1": "A", "2-2": "B", "3-1": "A" }) }, S.T.owner, WS);
  await page.goto(`/#/${WS}/students/${S.a}/record`);
  await expect(en).toHaveValue("C", LOAD);
  await page.getByRole("button", { name: "점수 저장" }).click();
  await expect(dlg(page, "다른 점수 기록이 있습니다")).toBeVisible(LOAD);
  await dlg(page, "다른 점수 기록이 있습니다").getByRole("button", { name: "취소" }).click();
  await expect(en).toHaveValue("C");
});

test("문항 창의 학생 화면 미리 보기: 문항에 붙인 그림이 질문 아래에 보임", async ({ page }) => {
  const q = await openQ(page, "가상 독해 질문", 3);
  const jpg = await page.screenshot({ type: "jpeg", clip: { x: 0, y: 0, width: 320, height: 120 } }); // 가짜 저장소는 JPEG 만 그림으로 돌려준다
  await q.getByLabel("문항 그림 파일").setInputFiles({ name: "가상그림.jpg", mimeType: "image/jpeg", buffer: jpg });
  await expect(q.locator(".diag-media-now img")).toBeVisible(LOAD);
  await q.getByTestId("diag-side-preview").click();
  const pv = q.getByTestId("diag-preview");
  await expect(pv).toContainText("가상 독해 질문");
  await shot(page, "3_미리보기_그림");
  await expect(pv.locator("img[alt='문항 그림']")).toBeVisible();
  await expect.poll(() => pv.locator("img[alt='문항 그림']").evaluate((i: HTMLImageElement) => i.naturalWidth), { message: "그림이 실제로 그려짐", ...LOAD }).toBeGreaterThan(100);
  await q.getByRole("button", { name: "빼기", exact: true }).first().click();
  await expect(pv.locator("img"), "빼면 미리 보기에서도 빠짐").toHaveCount(0);
});

test("AI 문항 분석: 세부영역을 넣어도 제안이 남아 난이도도 넣을 수 있음", async ({ page }) => {
  const q = await openQ(page, "가상 듣기 질문", 1);
  await q.getByTestId("diag-ai-q_analyze").click();
  const res = q.getByTestId("diag-ai-result");
  await expect(res).toContainText("가상 세부영역", LOAD);
  await res.locator("dd", { hasText: "가상 세부영역" }).getByRole("button", { name: "넣기" }).click();
  await expect(q.getByTestId("diag-q-sub")).toHaveValue("가상 세부영역");
  await q.getByTestId("diag-ai-q_analyze").scrollIntoViewIfNeeded();
  await shot(page, "4_문항분석_하나넣은뒤");
  await expect(res.locator("dd", { hasText: "가상 세부영역" }).getByRole("button", { name: "넣음" })).toBeDisabled();
  await res.locator("dd", { hasText: "상" }).first().getByRole("button", { name: "넣기" }).click();
  await expect(q.getByLabel("난이도")).toHaveValue("상");
  await res.getByRole("button", { name: "제안 닫기" }).click();
  await expect(res).toHaveCount(0);
});
