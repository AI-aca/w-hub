// 7-D 검수 고침 화면 시험: 작업공간 B [생기부 채점]
//   M-2 종합 총평 읽기 칸 — 열람도 보고(줄바꿈 그대로, HTML 로 풀지 않음), 총평 없으면 칸 없음, 1440·1280·390·360 넘침 0
//   L-5 AI 채점이 끝났을 때 채점 입력 칸: 고친 것 없으면 새 값으로 · 고친 것 있으면 칸은 그대로 + '새 AI 채점 결과가 있습니다' [불러오기]
//   L-1 이미 채점한 파일의 멈춘 AI 채점 [다시 시작] → [다시 AI 채점]과 같은 확인 창 → redo 로 보냄
//   성적 누락 안내(원본 backend_logic.js 642~651): missing_terms 인 채점은 점수 카드 아래 안내 + 이력 줄 '빠진 학기 있음'(열람도 봄)
// 자료는 모두 지어낸 가상 자료. AI·작업은 가짜 응답(서버 길은 tests/server/admission_yonsei_ai_test.ts). 사진은 SHOTS_DIR(없으면 test-results/shots)/admission_yonsei/.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { testDb } from "./test_db";
import { expect, test, type APIRequestContext, type Page, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { audit } from "./uiux_audit";
import { API, SIGN, WEB } from "./urls";
import { addPromptsSql, PROMPTS_B } from "./ai_prompts";
import { prPhoto } from "./pr_photo";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/admission_yonsei`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const db = testDb();
test.afterAll(() => db.end());
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const WS = "yonsei";
const REPORT = "가상 총평 첫 줄입니다. 영어 성취도가 고르게 높습니다.\n가상 총평 둘째 줄 — <b>굵게</b> 는 글자 그대로 보입니다. " + "아주긴가상낱말".repeat(30);

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}, tk = S.owner): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: WS, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function widths(page: Page, where: string, name: string) {
  for (const [w, h] of [[1440, 900], [1280, 800], [390, 844], [360, 780]]) {
    await page.setViewportSize({ width: w, height: h });
    await expect.poll(async () => (await audit(page)).findings.map((x) => `${x.rule} ${x.sig} ${x.sample}`), { message: `${where} ${w}: 화면 기준 위반`, timeout: 5_000 }).toEqual([]);
    mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}_${w}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1360, height: 860 });
}
async function open(page: Page, email: string, path: string) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(path);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
}
const basis = (e21: string) => ({ englishGrades: { "2-1": e21, "2-2": "A", "3-1": "A" }, koreanGrades: { "3-1": "A" }, socialGrades: { "3-1": "A" }, attendance: {}, schoolViolence: "" });
/** AI 채점 한 줄을 넣는다(손 채점 저장 + model 표시 = AI 채점과 같은 줄 모양) */
async function aiRow(rq: APIRequestContext, sid: string, e21: string, fid?: number): Promise<number> {
  const id = (await call(rq, "admForeignSave", { student_id: sid, basis: basis(e21), report: REPORT, ...(fid ? { record_file_id: fid } : {}) }, S.ad)).id;
  await db`update admission.diagnoses set model = 'test-model' where id = ${id}`;
  return id;
}

test("준비: 입시 영역 켜기(시험 DB 만)·계정(작업공간 B 열람·관리)·가상 학생 2명·AI 키·읽은 가상 생기부", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where area = 'admission' and workspace_id = 'yonsei'`);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
  sql(addPromptsSql(WS, PROMPTS_B)); // AI 잠금을 푸는 지어낸 지시문
  S.owner = await token(request, "owner@test.kr", "원장");
  const cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === WS).id;
  for (const [k, e, r] of [["vw", "yai-vw@test.kr", "viewer"], ["ad", "yai-ad@test.kr", "admin"]]) {
    await token(request, e, e);
    await call(request, "userSave", { email: e, status: "approved", memberships: [{ workspace_id: WS, area: "admission", role: r, center_ids: null }, { workspace_id: WS, area: "students", role: "viewer", center_ids: null }] });
    S[k] = await token(request, e, e);
  }
  for (const [k, n] of [["G1", "가상총평가"], ["G2", "가상총평나"]]) {
    S[k] = (await call(request, "studentSave", { name: n, center_id: cid, school_name: "가상중학교" })).id;
    await call(request, "studentTrackSave", { student_id: S[k], school_year: 2028 });
  }
  await aiRow(request, S.G1, "A");
  await call(request, "admForeignSave", { student_id: S.G2, basis: basis("A"), report: "" }, S.ad); // 총평 없는 채점
  const [f] = await db`insert into admission.record_files (student_id, stage, file_name, parsed_text, parsed_at) values (${S.G1}, 'ALL', '가상 생기부.pdf', ${"가상총평가 가상중 파싱 원문 ".repeat(20)}, now()) returning id::int as id`;
  S.file = f.id;
});

test("M-2 종합 총평: 열람도 읽기 칸으로 봄(줄바꿈 그대로·HTML 로 풀지 않음·긴 낱말 넘침 없음) · 총평 없으면 칸 없음", async ({ page }) => {
  test.setTimeout(90_000); // 첫 화면 시험이라 화면 묶기(vite) 시간이 더 든다 + 네 너비 검사
  await open(page, "yai-vw@test.kr", `/#/${WS}/record/${S.G2}`);
  await expect(page.getByLabel("점수 근거 카드")).toBeVisible();
  await expect(page.getByLabel("총평"), "총평 없으면 칸 없음").toHaveCount(0);
  await page.goto(`/#/${WS}/record/${S.G1}`);
  const card = page.getByLabel("총평");
  await expect(card).toContainText("가상 총평 첫 줄입니다.");
  await expect(card).toContainText("<b>굵게</b> 는 글자 그대로");
  await expect(card.locator("b"), "총평 글은 HTML 로 풀지 않음").toHaveCount(0);
  expect(await card.locator(".cb > div").innerText(), "줄바꿈 그대로").toContain("영어 성취도가 고르게 높습니다.\n가상 총평 둘째 줄");
  await expect(page.getByLabel("점수 넣기"), "열람은 고치는 칸 없음").toHaveCount(0);
  await widths(page, "총평(열람)", "28_종합총평_열람");
  // 화면 사진은 첫 화면만 찍히므로 총평 칸만 따로(좁은 화면에서 긴 글이 칸 안에서 꺾이는지)
  await page.setViewportSize({ width: 390, height: 844 });
  await card.scrollIntoViewIfNeeded();
  expect(await card.evaluate((el) => el.scrollWidth <= el.clientWidth), "총평 칸 가로 넘침 없음").toBe(true);
  await card.screenshot({ path: `${OUT}/28_종합총평_칸_390.png` });
  await page.setViewportSize({ width: 1360, height: 860 });
});

test("성적 누락 안내(원본 보고서 머리 경고): AI 채점이 빈 학기를 찾았으면 열람도 안내·이력 표시를 봄 · 없으면 안내 없음 · 네 너비 넘침 0", async ({ page, request }) => {
  test.setTimeout(90_000);
  const cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === WS).id;
  S.G3 = (await call(request, "studentSave", { name: "가상누락다", center_id: cid, school_name: "가상중학교" })).id;
  await call(request, "studentTrackSave", { student_id: S.G3, school_year: 2028 });
  const id = await aiRow(request, S.G3, "A");
  await db`update admission.diagnoses set missing_terms = true where id = ${id}`; // AI 채점이 2-1·2-2·3-1 칸을 못 찾은 줄(서버 판정은 서버 시험)
  await open(page, "yai-vw@test.kr", `/#/${WS}/record/${S.G1}`);
  await expect(page.getByLabel("점수 근거 카드")).toBeVisible();
  await expect(page.getByLabel("성적 누락 안내"), "빈 학기 없으면 안내 없음").toHaveCount(0);
  await page.goto(`/#/${WS}/record/${S.G3}`);
  const note = page.getByLabel("성적 누락 안내");
  await expect(note).toContainText("성적이 빠진 학기가 있습니다.");
  await expect(note).toContainText("2학년 1학기 · 2학년 2학기 · 3학년 1학기");
  await expect(page.getByLabel("점수 기록").locator("tbody tr").first().locator("td").last(), "빠진 학기").toHaveText("있음");
  await widths(page, "성적 누락 안내(열람)", "30_성적누락_안내");
  await page.setViewportSize({ width: 360, height: 780 });
  expect(await note.evaluate((el) => el.scrollWidth <= el.clientWidth), "안내 가로 넘침 없음").toBe(true);
  await note.screenshot({ path: `${OUT}/30_성적누락_안내_칸_360.png` });
  await page.setViewportSize({ width: 1360, height: 860 });
});

test("PR #132 검수 M-A 옮겨 온 옛 보고서: 열람 화면 총평에 관리자 전용 구역·SYSTEM_DATA·이름 제목·마크다운 기호가 보이지 않음", async ({ page, request }) => {
  test.setTimeout(90_000);
  const cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === WS).id;
  S.G4 = (await call(request, "studentSave", { name: "가상옛보고라", center_id: cid, school_name: "가상중학교" })).id;
  await call(request, "studentTrackSave", { student_id: S.G4, school_year: 2028 });
  // 원본 backend_logic.js 645~684 모양(가상): 이름 제목 + 점수 요약 + 총평 + ADMIN_ONLY 구역 + SYSTEM_DATA
  const old = "# 📄 가상옛학생 학생 외고·국제고 입학 대비 생기부 정밀 평가 보고서\n\n### 🎯 채점 결과 요약\n* **🔥 종합 생기부 평가 점수**: 160 점 / 160점 만점\n\n---\n"
    + "\n---\n## 🏁 사정관 종합 총평\n가상 옛 총평 문장입니다.\n\n<!-- ADMIN_ONLY_START -->\n---\n## 🔍 관리자 전용: 가상 근거\n- **판정 결과**: 160 / 160 점\n> \"가상 관리자 문장\"\n\n"
    + "<!-- ADMIN_ONLY_END -->\n\n---\n## ⚙️ SYSTEM_DATA (프론트엔드 연동용 JSON 파라미터)\n\n```json\n{\"가상비밀\": 1}\n```\n";
  await db`insert into admission.diagnoses (student_id, engine, stage, total, tb_string, alert, extracted_json, report_md, legacy_key, created_by)
    values (${S.G4}, 'foreign', 'ALL', 160, '미정-미정-미정-미정-미정-미정-미정-미정', false, ${db.json(basis("A"))}, ${old}, 'ysie-basis:가상e2e', 'migrate')`;
  await open(page, "yai-vw@test.kr", `/#/${WS}/record/${S.G4}`);
  const card = page.getByLabel("총평");
  await expect(card).toContainText("가상 옛 총평 문장입니다.");
  const text = await card.innerText();
  for (const bad of ["ADMIN_ONLY", "SYSTEM_DATA", "가상옛학생", "관리자 전용", "가상 관리자 문장", "가상비밀", "#", "**", "```"]) expect(text, `총평에 '${bad}' 없음`).not.toContain(bad);
  expect(text, "총평에 그림 글자 없음(보일 때 뗌 — 원장님 12-18)").not.toMatch(/\p{Extended_Pictographic}/u);
  mkdirSync(OUT, { recursive: true });
  for (const [w, h] of [[1280, 800], [360, 780]]) {
    await page.setViewportSize({ width: w, height: h });
    await expect.poll(async () => (await audit(page)).findings.map((x) => `${x.rule} ${x.sig} ${x.sample}`), { message: `옛 보고서 ${w}: 화면 기준 위반`, timeout: 5_000 }).toEqual([]);
    await card.scrollIntoViewIfNeeded();
    expect(await card.evaluate((el) => el.scrollWidth <= el.clientWidth), "총평 칸 가로 넘침 없음").toBe(true);
    await page.mouse.move(1, 1); await card.screenshot({ path: `${OUT}/31_옛보고서_총평_${w}.png` });
  }
  await page.setViewportSize({ width: 1360, height: 860 });
  await card.scrollIntoViewIfNeeded(); await prPhoto(page, 910, "foreign-report", 1280);
});

test("L-5 AI 채점이 끝날 때: 고친 것 없으면 새 값으로 · 고친 것 있으면 그대로 + [불러오기] · L-1 멈춘 다시 채점 [다시 시작]은 확인 뒤 redo", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, "yai-ad@test.kr", `/#/${WS}/record/${S.G1}`);
  const form = page.getByLabel("점수 넣기"), e21 = form.getByLabel("영어 2학년 1학기");
  await expect(e21).toHaveValue("A");
  let finish = false, job = 0, did = 0;
  const sent: J[] = [];
  await page.route(API, async (r: Route) => {
    const b = r.request().postDataJSON() as J;
    if (b.action === "admDiagStart") { sent.push({ redo: b.redo === true }); job++; did = 0; finish = false; return r.fulfill({ json: { ok: true, job_id: `00000000-0000-4000-8000-00000000008${job}` } }); }
    if (b.action !== "admJobGet") return r.continue();
    const now = new Date().toISOString(), base = { id: b.job_id, kind: "record_fo", steps: 1, created_at: now, started_at: now, now };
    if (job === 3) return r.fulfill({ json: { ok: true, job: { ...base, status: "failed", step: 0, message: "가상 실패", error: "AI 오류: 가상", result: { record_file_id: S.file }, finished_at: now } } });
    if (!finish) return r.fulfill({ json: { ok: true, job: { ...base, status: "running", step: 0, message: "AI가 성적·출결을 뽑고 160점을 계산하는 중…", error: null, result: null, finished_at: null } } });
    if (!did) did = await aiRow(page.request, S.G1, job === 1 ? "B" : "C", S.file);
    return r.fulfill({ json: { ok: true, job: { ...base, status: "done", step: 1, steps: 1, message: "진단을 마쳤습니다", error: null, result: { record_file_id: S.file, diagnosis_id: did }, finished_at: now } } });
  });
  const pdf = page.getByLabel("올린 생기부"), progress = page.getByLabel("작업 진행");
  // ① 고친 것 없음 → 끝나면 칸이 새 AI 값(B)으로
  await pdf.getByRole("button", { name: "진단", exact: true }).click();
  await expect(progress).toContainText("계산하는 중");
  finish = true;
  await expect(e21, "고친 것 없으면 새 값").toHaveValue("B", { timeout: 15_000 });
  await expect(form.getByRole("status")).toHaveCount(0);
  await page.getByRole("button", { name: "진행 표시 닫기", exact: true }).click();
  // ② 칸을 고친 채로 다시 AI 채점 → 끝나도 고친 값(E) 그대로 + 안내 → [불러오기] 면 새 값(C)
  await e21.selectOption("E");
  await pdf.getByRole("button", { name: "다시 진단" }).click();
  await page.getByRole("dialog", { name: "다시 진단" }).getByRole("button", { name: "다시 진단" }).click();
  await expect(progress).toContainText("계산하는 중");
  finish = true;
  await expect(form.getByRole("status")).toContainText("새 AI 진단 결과가 있습니다", { timeout: 15_000 });
  await expect(page.getByLabel("점수 기록").locator("tbody tr")).toHaveCount(3);
  await expect(e21, "고친 값은 그대로").toHaveValue("E");
  await widths(page, "새 AI 채점 안내(관리)", "29_AI채점_불러오기");
  await form.scrollIntoViewIfNeeded();
  await form.screenshot({ path: `${OUT}/29_AI채점_불러오기_칸.png` });
  await form.getByRole("button", { name: "불러오기" }).click();
  await expect(e21).toHaveValue("C");
  await expect(form.getByRole("status")).toHaveCount(0);
  await page.getByRole("button", { name: "진행 표시 닫기", exact: true }).click();
  // ③ 이미 채점한 파일의 AI 채점이 멈춤 → [다시 시작] → 확인 창 → redo
  await pdf.getByRole("button", { name: "다시 진단" }).click();
  await page.getByRole("dialog", { name: "다시 진단" }).getByRole("button", { name: "다시 진단" }).click();
  await expect(progress).toContainText("AI 오류: 가상", { timeout: 10_000 });
  await progress.getByRole("button", { name: "다시 시작" }).click();
  await page.getByRole("dialog", { name: "다시 진단" }).getByRole("button", { name: "다시 진단" }).click();
  await expect.poll(() => sent.length).toBe(4);
  expect(sent).toEqual([{ redo: false }, { redo: true }, { redo: true }, { redo: true }]);
});
