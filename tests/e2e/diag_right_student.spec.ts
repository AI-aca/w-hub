// 생기부 진단을 누르고 답이 오기 전에 다른 학생을 열면: 그 학생 화면에 앞 학생의 진행 상황 · 결과 요약이 뜨지 않고, 앞 학생을 다시 열면 진행이 이어 보인다.
//   두 작업공간의 [진단](파일 줄)과 멈춘 작업의 [다시 시작], 그리고 진단이 끝나 학생 자료를 새로 받는 사이에 옮긴 때. 진단 시작 · 진행 확인만 가짜 응답이고 나머지는 진짜 시험 서버. 자료는 모두 가상.
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API } from "./urls";

const expect = base.configure({ timeout: 15_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("diag_right_student");
const WS = { weiz: { name: "작업공간 A", kind: "record_diag" }, yonsei: { name: "작업공간 B", kind: "record_fo" } } as const, A = "가상진단갑", B = "가상진단을";
type Ws = keyof typeof WS;
const MSG = "가상 진단 진행 중(갑의 것)", DIED = "가상 진단이 멈췄습니다.", jobId = (n: number) => `00000000-0000-4000-8000-0000000009${n}`, OLD = jobId(10), NEW = jobId(20);
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });

test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  await db`update core.workspace_areas set ready = true where area in ('admission', 'students')`;
  await db`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`;
  for (const ws of Object.keys(WS)) for (const k of ["pdf", "common", "area1", "area2", "area3", "gate", "advice"]) await db`insert into ai.prompts (workspace_id, area, key, version, content) values (${ws}, 'admission', ${k}, 1000, '가상 지시문')`;
  const rq = S.rq = await rqNew.newContext(), tk = await token(rq, OWNER, "원장");
  for (const ws of Object.keys(WS)) for (const n of [A, B]) {
    const id = S[`${ws} ${n}`] = (await apiCall(rq, "studentSave", { name: n, school_name: "가상중학교" }, tk, ws)).id;
    await apiCall(rq, "studentTrackSave", { student_id: id, school_year: 2028 }, tk, ws);
    S[`${ws} ${n} 파일`] = (await db`insert into admission.record_files (student_id, stage, storage_path, file_name, parsed_text, parsed_at, uploaded_by)
      values (${id}, ${ws === "weiz" ? "A" : "ALL"}, ${`${id}/1_e2e.pdf`}, ${`${n} 생기부.pdf`}, ${`${n} 가상중학교 1학년 1학기 2학기 읽은 글 `.repeat(20)}, now(), ${OWNER}) returning id::int as id`)[0].id;
  }
  // 갑의 진단 결과 하나(끝난 뒤 결과 요약이 뜨는 길)
  S.diag = (await db`insert into admission.diagnoses (student_id, record_file_id, stage, total, gate_status, scores_json, status) values (${S[`weiz ${A}`]}, null, 'A', 321, 'pass', '{"currentTotal":321}', 'active') returning id::int as id`)[0].id;
});
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });

const card = (page: Page) => page.getByLabel("작업 진행", { exact: true });
const go = async (page: Page, ws: Ws, n: string) => { await page.evaluate((h) => { location.hash = h; }, `#/${ws}/record/${S[`${ws} ${n}`]}`); await expect(page.getByLabel("올린 생기부").getByText(`${n} 생기부.pdf`)).toBeVisible(); };
/** 진단 시작 · 진행 확인을 가짜로. hold = 진단 시작 답을 붙잡음 · failed = 갑에게 멈춘 작업이 하나 있음 · done() = 그 뒤 진행 확인은 '끝남' · late() = 그 뒤 갑의 학생 자료 답을 붙잡음 */
async function fake(page: Page, ws: Ws, o: { failed?: boolean } = {}) {
  let n = 0, asked = 0, end = false, free = () => {}, freeLate = () => {}, late: Promise<void> | null = null, reads = 0;
  const gate = new Promise<void>((ok) => { free = ok; }), a = S[`${ws} ${A}`];
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON() as J | null, now = new Date().toISOString();
    if (b?.action === "admDiagStart") { n++; await gate; return r.fulfill({ json: { ok: true, job_id: NEW } }); }
    if (b?.action === "admJobGet") {
      asked++;
      const died = b.job_id === OLD, status = died ? "failed" : end ? "done" : "running";
      return r.fulfill({ json: { ok: true, job: { id: b.job_id, kind: WS[ws].kind, status, step: 0, steps: 3, message: died ? DIED : MSG, error: died ? DIED : null,
        result: died ? { record_file_id: S[`${ws} ${A} 파일`] } : end ? { diagnosis_id: S.diag } : null, created_at: now, started_at: now, finished_at: null, now } } });
    }
    if (b?.action === "admStudent" && b.student_id === a) { // 서버처럼 끝나지 않은 작업 번호를 함께 준다
      const res = await r.fetch(), j = await res.json() as J; reads++;
      if (late) await late;
      return r.fulfill({ json: { ...j, job_id: n && !end ? NEW : o.failed && !n ? OLD : null } });
    }
    return r.fallback();
  });
  return { free: () => free(), started: () => n, asked: () => asked, reads: () => reads, done: () => { late = new Promise<void>((ok) => { freeLate = ok; }); reads = 0; end = true; }, freeLate: () => freeLate() };
}

for (const ws of Object.keys(WS) as Ws[]) for (const how of ["진단", "다시 시작"]) test(`${WS[ws].name} [${how}]을 누르고 답이 오기 전에 다른 학생을 엶: 그 학생에는 안 뜨고, 돌아오면 이어 보임`, async ({ page }) => {
  const f = await fake(page, ws, { failed: how === "다시 시작" });
  await openAs(page, OWNER, `/#/${ws}/record/${S[`${ws} ${A}`]}`, 60_000);
  if (how === "진단") await page.getByLabel("올린 생기부").locator('[data-act="record-diag"]').click();
  else { await expect(card(page)).toContainText(DIED); await card(page).getByRole("button", { name: "다시 시작" }).click(); }
  await expect.poll(f.started, "진단 시작이 나감").toBe(1);
  await go(page, ws, B);
  f.free();
  await expect(page.locator("#toasts")).toContainText("시작했습니다");
  await page.waitForTimeout(1500); // 첫 진행 확인이 그려질 틈
  await shot(page, `${ws}_${how === "진단" ? "진단" : "다시시작"}_1_다른학생`);
  await expect(card(page), "을의 화면에 갑의 진행이 뜨지 않음").toHaveCount(0, { timeout: 1000 });
  await expect(page.getByLabel("올린 생기부").locator('[data-act="record-diag"]'), "을의 [진단]은 누를 수 있음").toBeEnabled();
  await go(page, ws, A);
  await expect(card(page), "갑을 다시 열면 이어 보임").toContainText(MSG);
  await shot(page, `${ws}_${how === "진단" ? "진단" : "다시시작"}_2_돌아옴`);
});

test("작업공간 A 진단이 끝나 학생 자료를 새로 받는 사이 다른 학생을 엶: 그 학생에 앞 학생의 결과 요약이 뜨지 않음", async ({ page }) => {
  const f = await fake(page, "weiz"); f.free();
  await openAs(page, OWNER, `/#/weiz/record/${S[`weiz ${A}`]}`, 60_000);
  await page.getByLabel("올린 생기부").locator('[data-act="record-diag"]').click();
  await expect(card(page)).toContainText(MSG);
  f.done();
  await expect.poll(f.reads, "끝난 것을 알고 갑의 자료를 새로 부름").toBeGreaterThan(0);
  await go(page, "weiz", B);
  f.freeLate();
  await page.waitForTimeout(1500);
  await shot(page, "weiz_끝남_다른학생");
  await expect(page.getByLabel("결과 요약", { exact: true }), "을은 진단한 적이 없음").toHaveCount(0, { timeout: 1000 });
  await expect(page.locator(".content")).not.toContainText("321");
});
