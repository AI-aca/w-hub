// 홈 할 일 'AI가 못 끝낸 일': 줄(무엇 · 누구 · 언제 · 까닭) → 누르면 그 화면 → 거기서 다시 돌려 성공 → 홈에서 그 줄이 사라짐. 다섯 줄이 넘으면 그 자리에서 [더 보기].
//   실패도 성공도 진짜 서버 작업 + 가짜 AI(tests/local/fake_ai.ts — 표지 없는 지시문은 400)로 만든다. 자료는 모두 가상. 사진은 SHOTS_DIR 이 있을 때만(1707×897).
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { type J, call as rawCall, sql, token } from "./click_audit_seed";
import { shot, shotNames } from "./save_walk_kit";
import { testDb } from "./test_db";

test.describe.configure({ mode: "serial" });
const db = testDb();
const S: J = {};
const AREAS = "'admission', 'analysis', 'scores_naesin', 'scores_diag'";
test.beforeAll(() => { resetDb(); sql(`update core.workspace_areas set ready = true where area in (${AREAS})`); shotNames(); });
test.afterAll(async () => { await db.end(); sql(`update core.workspace_areas set ready = false where area in ('admission', 'scores_diag')`); });

const call = (rq: APIRequestContext, action: string, body: J = {}, ws = "weiz") => rawCall(rq, S.owner, action, body, ws);
let ver = 5000;
const setPrompt = (area: string, key: string, content: string) =>
  sql(`insert into ai.prompts (workspace_id, area, key, version, content) values ('weiz', '${area}', '${key}', ${++ver}, '${content}')`);
const group = (page: Page) => page.locator(".home-todo .ht-g[data-key=ai_fail]");
const line = (page: Page, text: string) => group(page).locator("li a").filter({ hasText: text });
async function home(page: Page, ws = "weiz") {
  await page.goto("about:blank");
  await page.goto(`/#/${ws}/home`);
  await expect(page.locator(".home-todo")).toBeVisible({ timeout: 30_000 });
}
async function start(page: Page) {
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "가상원장");
}
const failed = (n: number) => expect.poll(async () => (await db`select count(*)::int as n from core.jobs where status = 'failed'`)[0].n, { timeout: 30_000 }).toBe(n);

test("준비: 예상질문 · 생기부 진단 · 시험지 총평이 진짜로 실패(가짜 AI 400) + 자소서 AI 넷 · 온라인 진단 채점 실패 하나", async ({ request }) => {
  test.setTimeout(120_000);
  S.owner = await token(request, "owner@test.kr", "가상원장");
  const cen = (await rawCall(request, S.owner, "me")).centers as J[], cid = cen.find((c) => c.workspace_id === "weiz")!.id;
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
  for (const k of ["pdf", "common", "area1", "area2", "area3", "gate", "iq_ps"]) setPrompt("admission", k, "가상 지시문(표지 없음)");
  setPrompt("admission", "advice", "ADVICE {{PLAN}} 값={{PAYLOAD}}");
  await call(request, "admEssaySchoolSave", { school_name: "가상과고", school_year: null, include_spaces: true, questions: [{ label: "가상 동기", content: "가상 지원 동기", limit_chars: 100, details: [] }] });
  for (const k of ["가", "나"]) {
    const id = (await call(request, "studentSave", { name: `가상다시${k}`, center_id: cid, school_name: "가상다시중학교" })).id;
    await call(request, "studentTrackSave", { student_id: id, school_year: 2028 });
    const r = ((await call(request, "admList")).rows as J[]).find((x) => x.student_id === id)!;
    await call(request, "admProfileSave", { track_id: r.track_id, ver: r.ver, target_school: "가상과고" });
    S[k] = { id, t: r.track_id };
  }
  sql(`insert into admission.essays (track_id, school_name, question_label, content, writer) values (${S["가"].t}, '가상과고', '가상 동기', '가상 실험을 하며 빛의 굴절을 탐구했습니다.', '학생')`);
  sql(`update admission.profiles set essay_status = '최종제출' where track_id = ${S["가"].t}`);
  await call(request, "admIqAi", { track_id: S["가"].t, kind: "ps", basis: "", req: "home-aifail-1" });
  await failed(1);
  const [f] = await db`insert into admission.record_files (student_id, stage, storage_path, file_name, parsed_text) values (${S["나"].id}, 'ALL', '가상/다시.pdf', '가상 생기부.pdf', ${"가상다시나 가상다시중 생기부 글자 1학년 1학기 수학 A 가상 탐구 활동. ".repeat(60)}) returning id::int as id`;
  await call(request, "admDiagStart", { record_file_id: f.id, diagnose: true });
  await failed(2);
  // 시험지: 확정한 시험의 ④ 총평만 실패(분석 줄은 확정된 채로 넣고 총평 작업은 진짜로 돌림)
  await call(request, "naesinSubjectSave", { center_id: cid, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${cid}, '가상다시중', '중')`);
  for (const [kind, names] of [["form", ["객관식"]], ["qtype", ["계산"]], ["difficulty", ["중"]], ["unit", ["[중2] 수와 식 (22개정)"]]] as [string, string[]][]) await call(request, "anaCodesSave", { kind, subject: "수학", level: "중", names });
  const school = ((await call(request, "naesinPick", { area: "analysis" })).schools as J[]).find((s) => s.name === "가상다시중")!.id;
  S.y = Number(new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 4));
  await call(request, "anaSave", { school_id: school, school_year: S.y, subject: "수학", grade: 2, semester: 1, period: "중간", comment: "", questions: [{ no: "1", form: "객관식", qtype: "계산", unit: "[중2] 수와 식", difficulty: "중", content: "가상 문항" }] });
  for (const k of ["common", "orient", "read", "analyze_basic", "summary"]) setPrompt("exam_analysis", k, "가상 시험지 지시문(표지 없음)");
  const [run] = await db`insert into exam_analysis.ai_runs (workspace_id, school_id, school_year, subject, grade, semester, period, picked, status, paper_id)
    select 'weiz', p.school_id, p.school_year, p.subject, p.grade, p.semester, p.period, '{}'::jsonb, 'confirmed', p.id from exam_analysis.papers p where p.school_id = ${school} returning id::int as id`;
  await call(request, "anaAiRedo", { run_id: run.id, what: "summary" });
  await failed(3);
  for (let i = 1; i <= 4; i++) {
    sql(`insert into core.jobs (workspace_id, area, kind, target, status, error, created_at, finished_at) values ('weiz', 'admission', 'essay_check', jsonb_build_object('track_id', '${S["가"].t}', 'school', '가상과고', 'label', '가상 문항 ${i}'),
      'failed', '가상 AI 가 붐벼 답하지 못했습니다. 잠시 뒤 다시 눌러 주세요.', now() - interval '${i} days', now() - interval '${i} days')`);
  }
  // 온라인 진단(작업공간 B): 제출한 응시의 자동 채점 실패
  const [x] = await db`insert into assess.assessments (workspace_id, kind, title, school_year) values ('yonsei', 'diag', '가상 진단지', ${S.y}) returning id::int as id`;
  await db`insert into bank.papers (workspace_id, name, assessment_id) values ('yonsei', '가상 진단지', ${x.id})`;
  const [sec] = await db`insert into assess.sections (assessment_id, key, name) values (${x.id}, 'reading', 'Reading') returning id::int as id`;
  const [it] = await db`insert into assess.items (assessment_id, section_id, no, max, sort) values (${x.id}, ${sec.id}, '1', 5, 1) returning id::int as id`;
  const [a] = await db`insert into assess.attempts (assessment_id, kind, taker_name, status, grade_status, submitted_at) values (${x.id}, 'diag', '가상응시생', 'submitted', 'ungraded', now()) returning id::int as id`;
  await db`insert into assess.item_scores (attempt_id, item_id, answer, ai_failed) values (${a.id}, ${it.id}, '가상 답', true)`;
});

test("홈: 일곱 건 가운데 다섯 줄 · [더 보기]로 그 자리에서 펼침 · 줄마다 무엇 · 언제 · 까닭", async ({ page }) => {
  test.setTimeout(90_000);
  await start(page); await home(page);
  const g = group(page), rows = g.locator("li:not([hidden])");
  await expect(g.locator(".ht-n b")).toHaveText("7");
  await expect(rows).toHaveCount(5);
  for (const t of ["면접 예상질문 자소서 · 가상다시가", "생기부 진단 · 가상다시나", "문항 분석 총평 · 가상다시중 2학년 수학"]) {
    await expect(line(page, t)).toHaveCount(1);
    await expect(line(page, t).locator(".ht-tx > span"), t).toHaveText(/\d\d-\d\d \d\d:\d\d · .{4,}/);
  }
  // 이름도 까닭도 잘리지 않음(말줄임이면 까닭을 읽을 수 없음)
  const cut = () => g.locator("li:not([hidden]) .ht-tx > b, li:not([hidden]) .ht-tx > span").evaluateAll((es) => es.filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline").map((e) => e.textContent));
  expect(await cut()).toEqual([]);
  await shot(page, "home_aifail_1707");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await cut(), "휴대전화 폭").toEqual([]);
  await expect(rows, "휴대전화 폭은 준 줄을 다 보임").toHaveCount(7);
  await page.setViewportSize({ width: 1707, height: 897 });
  await expect(rows).toHaveCount(5);
  await g.getByRole("button", { name: "더 보기 (2건)" }).click();
  await expect(rows).toHaveCount(7);
  await g.getByRole("button", { name: "접기" }).click();
  await expect(rows).toHaveCount(5);
});

test("면접 예상질문: 줄 → 그 학생 면접 화면 → 다시 만들어 성공 → 줄이 사라짐", async ({ page }) => {
  test.setTimeout(90_000);
  setPrompt("admission", "iq_ps", "<<IQ>>");
  await start(page); await home(page);
  await line(page, "면접 예상질문").click();
  await expect(page).toHaveURL(new RegExp(`/weiz/interview/${S["가"].id}/${S["가"].t}`));
  await page.getByRole("tablist", { name: "예상질문 종류" }).getByRole("tab", { name: /자소서로 만든/ }).click();
  await page.getByRole("button", { name: "질문 만들기", exact: true }).click();
  await page.getByRole("dialog", { name: "자소서 예상질문 만들기" }).getByRole("button", { name: "만들기" }).click();
  await expect(page.getByText("가상 AI 면접 질문 1").first()).toBeVisible({ timeout: 30_000 });
  await home(page);
  await expect(group(page).locator(".ht-n b")).toHaveText("6");
  await expect(line(page, "면접 예상질문")).toHaveCount(0);
});

test("생기부 진단: 줄 → 그 학생 생기부 화면 → 다시 진단해 성공 → 줄이 사라짐", async ({ page }) => {
  test.setTimeout(120_000);
  for (const [k, v] of [["common", "공통 지시문"], ["area1", "<<A1>>"], ["area2", "<<A2>>"], ["area3", "<<A3>>"], ["gate", "<<GATE>>"]]) setPrompt("admission", k, v);
  await start(page); await home(page);
  await line(page, "생기부 진단").click();
  await expect(page).toHaveURL(new RegExp(`/weiz/record/${S["나"].id}`));
  await page.getByRole("button", { name: /진단하기|다시 시작/ }).first().click();
  const d = page.locator("dialog[open]");
  await d.first().waitFor({ timeout: 5_000 }).catch(() => undefined);
  if (await d.count()) await d.first().getByRole("button", { name: /진단|진행|시작/ }).last().click();
  await expect.poll(async () => (await db`select status from core.jobs where kind = 'record_diag' order by created_at desc limit 1`)[0].status, { timeout: 60_000 }).toBe("done");
  await home(page);
  await expect(group(page).locator(".ht-n b")).toHaveText("5");
  await expect(line(page, "생기부 진단")).toHaveCount(0);
});

test("시험지 총평: 줄 → 그 시험 문항 입력에 까닭과 [총평 다시]가 다시 보임 → 성공 → 줄이 사라짐", async ({ page }) => {
  test.setTimeout(120_000);
  setPrompt("exam_analysis", "summary", "<<EX_SUMMARY>>");
  await start(page); await home(page);
  await line(page, "문항 분석 총평").click();
  await expect(page).toHaveURL(/\/weiz\/naesin\/qinput\?.*e=1-/);
  const card = page.getByRole("region", { name: "AI 총평" });
  await expect(card.getByRole("alert")).toContainText("총평을 쓰지 못했습니다", { timeout: 30_000 });
  await card.getByRole("button", { name: "총평 다시" }).click();
  await page.locator("dialog[open]").getByRole("button", { name: "다시 하기" }).click();
  await expect(page.getByLabel("문항 분석 총평")).toHaveValue(/가상 총평/, { timeout: 60_000 });
  await home(page);
  await expect(group(page).locator(".ht-n b")).toHaveText("4");
  await expect(line(page, "문항 분석 총평")).toHaveCount(0);
});

test("작업공간 B 온라인 진단: 줄 → 채점 관리의 그 학생 채점 창", async ({ page }) => {
  test.setTimeout(90_000);
  await start(page); await home(page, "yonsei");
  await line(page, "온라인 진단 채점 · 가상응시생").click();
  await expect(page).toHaveURL(/\/yonsei\/diag\/grading/);
  await expect(page.locator("dialog[open]")).toContainText("가상응시생", { timeout: 30_000 });
});
