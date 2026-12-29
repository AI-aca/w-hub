// 실전특강·내신 기출 분석 읽기 실패 자리(항목 117 누름 점검 class 메뉴 그 밖 '다시 시도 없음'): 화면 자료를 받지 못하면 그 자리에 까닭 + [다시 시도](공용 failHere),
//   [다시 시도]로 다시 받으면 내용. 누름 점검에서 잡힌 곳(집중관리 focusData · 실전특강 설정 classUsage)과 같은 꼴(과목 경보 · 학생 리포트 · 모의고사 시트 · 커트라인).
// 집중관리 교사 표의 고른 줄을 다시 누르면 그대로인 것이 맞다(누름 점검 '무반응' 2건 — 도구 헛짚음, 도구 쪽에서 셈하지 않게 고침).
// 자료는 모두 가상(누름 점검과 같은 씨앗 click_audit_seed.ts). 작업공간은 DB 에서 받은 id 로만 쓴다(이름을 코드에 적지 않음).
import { type APIRequestContext, expect, test, type Page, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API } from "./urls";
import { call, type J, OWNER, seedBase, seedNormal, sql } from "./click_audit_seed";
import { DEFAULT_SCORING, gateByStage, scoreByStage } from "../../supabase/functions/api/lib/admission_score";
import { makeExtract, rng } from "../server/wadmission/gen";
import { shooter } from "./daily_kit";

test.describe.configure({ mode: "serial" });
const shot = shooter("read_retry");
let N: J = {};

test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  N = await seedNormal(request, owner, me);
  N.c1 = (await call(request, owner, "classMeta", {}, N.wsA)).classes[0].id;
  // 입시 학생 한 명(작업공간 A)에 가상 생기부 두 건 + 진단 한 번, 둘째 생기부는 숨김(숨긴 것 보기 카드가 보이게)
  const sid = N.ids[0] as string, ex = makeExtract(rng(117), true), sc = { ...scoreByStage(ex, "B", DEFAULT_SCORING), gate: gateByStage(ex, "B") };
  sql(`insert into admission.record_files (student_id, stage, storage_path, file_name, file_size, parsed_text, parsed_at, uploaded_by, uploaded_at)
       values ('${sid}', 'B', '${sid}/1_B_rr01.pdf', '가상 생기부 1.pdf', 1000, '가상 생기부 글자 ' || (select name || ' ' || school_name from people.students where id = '${sid}'), now(), 'owner@test.kr', now() - interval '2 days'),
              ('${sid}', 'B', '${sid}/2_B_rr02.pdf', '가상 생기부 2.pdf', 1000, '가상 생기부 글자 ' || (select name || ' ' || school_name from people.students where id = '${sid}'), now(), 'owner@test.kr', now() - interval '1 days')`);
  sql(`insert into admission.diagnoses (student_id, record_file_id, stage, total, gate_status, extracted_json, scores_json, advice_json, model, created_by, created_by_role, created_at)
       select '${sid}', f.id, 'B', ${sc.currentTotal}, '${sc.gate.status}', '{}'::jsonb, '${JSON.stringify(sc).replace(/'/g, "''")}'::jsonb, '{"summary":"가상 종합 의견입니다."}'::jsonb,
              'test-model', 'owner@test.kr', 'admin', f.uploaded_at + interval '5 minutes' from admission.record_files f where f.storage_path = '${sid}/1_B_rr01.pdf'`);
  const st = await call(request, owner, "admStudent", { student_id: sid }, N.wsA);
  const two = (st.files as J[]).find((f) => f.file_name === "가상 생기부 2.pdf")!;
  await call(request, owner, "admRecordHide", { record_file_id: two.id, hidden: true }, N.wsA);
  N.sid = sid; N.did = (st.diagnoses as J[])[0].id; N.owner = owner;
  // 모의고사 응시자가 아닌 가상 학생 하나(시험 자료의 학생은 모두 응시자라 기본 목록이 비어 있다 — 이름으로 찾아 넣기 실패를 본다)
  await call(request, owner, "studentSave", { name: "가상새학생", center_id: N.cA, school_name: "가상중학교", entry_year: new Date().getFullYear() - 1 }, N.wsA);
});

/** failOnce = 다음 한 번만 500 · cutOnce = 다음 한 번만 연결을 끊음(응답 없음). login = false 면 로그인하지 않음(학생 링크 화면) */
async function open(page: Page, login = true): Promise<{ failOnce: Set<string>; cutOnce: Set<string> }> {
  const h = { failOnce: new Set<string>(), cutOnce: new Set<string>() };
  await prepare(page);
  await page.route(API, async (r: Route) => {
    let a = "";
    try { a = String((JSON.parse(r.request().postData() ?? "{}") as J).action ?? ""); } catch { /* 글이 아님 */ }
    if (h.cutOnce.delete(a)) { await r.abort("failed").catch(() => {}); return; }
    if (h.failOnce.delete(a)) { await r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ ok: false, error: "가상 서버 오류(시험)" }) }).catch(() => {}); return; }
    await r.continue().catch(() => { /* 화면이 이미 떠남 */ });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  if (!login) return h;
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  return h;
}

const CASES = () => [
  { key: "care_focus", hash: `#/${N.wsA}/class/${N.term}/care`, action: "focusData", where: "main" }, // 평가 › 관리 대상(옛 집중관리 · 과목 경보 자료 둘)
  { key: "setup", hash: `#/${N.wsA}/class/${N.term}/setup`, action: "classUsage", where: "main .card" },
  { key: "care_alerts", hash: `#/${N.wsA}/class/${N.term}/care`, action: "alertsTerm", where: "main" },
  { key: "report", hash: `#/${N.wsA}/class/${N.term}/report/${N.c1}/1`, action: "reportData", where: "main" },
  // 설정의 학기 모의고사 칸(실전특강 시험 = 모의고사 — 옛 커트라인 칸 대신)
  { key: "rules_mock", hash: `#/${N.wsA}/class/${N.term}/rules`, action: "evalRounds", where: "main .card" },
  // 내신 실행에서 같은 꼴: 기출 분석 시작 자료(naesinPick — 글만 보이고 다시 받을 길이 없었다) · 출제 통계
  { key: "naesin_boot", hash: `#/${N.wsA}/naesin/qinput`, action: "naesinPick", where: "main" },
  { key: "naesin_stats", hash: `#/${N.wsA}/naesin/qstats`, action: "anaStats", where: "main" },
];
// 입시·모의고사(글만 보이던 실패 자리 10곳). act = 화면을 연 뒤 실패 자리까지 가는 누름(탭·펼치기)
const ADM_CASES = (): { key: string; hash: string; action: string; where: string; act?: string }[] => [
  { key: "adm_bulk_students", hash: `#/${N.wsA}/record/bulk`, action: "admList", where: "main" },
  { key: "adm_bulk_pending", hash: `#/${N.wsA}/record/bulk`, action: "admPending", where: "main" },
  { key: "adm_settings", hash: `#/${N.wsA}/record/settings`, action: "admSettings", where: "main" },
  { key: "adm_sciset", hash: `#/${N.wsA}/essay/settings`, action: "admSciSettings", where: "main" },
  { key: "adm_assign", hash: `#/${N.wsB}/interview/assign`, action: "admAsgSettings", where: "main" },
  { key: "adm_ciq", hash: `#/${N.wsB}/interview/settings`, action: "admCiqGet", where: "main", act: "공통면접질문" },
  { key: "adm_diag", hash: `#/${N.wsA}/record/${N.sid}`, action: "admDiagGet", where: "main" },
  { key: "adm_hidden", hash: `#/${N.wsA}/record/${N.sid}`, action: "admHiddenList", where: "main", act: "숨긴 것 보기" },
  { key: "adm_report", hash: `#/${N.wsA}/record/${N.sid}/report/${N.did}/parent`, action: "admReport", where: "main" },
  { key: "mock_sheet", hash: `#/${N.wsA}/mock/${N.mock}/input`, action: "mockChanged", where: "main" },
];

async function failCases(page: Page, h: { failOnce: Set<string> }, cases: { key: string; hash: string; action: string; where: string; act?: string }[]): Promise<string[]> {
  const miss: string[] = [];
  for (const c of cases) {
    await page.goto(`/#/${N.wsA}/home`);
    await expect(page.locator("main .head")).toBeVisible();
    await page.reload(); // 화면 상태(받아 둔 자료)를 비우고 처음부터
    await expect(page.locator("header.top")).toBeVisible();
    h.failOnce.add(c.action);
    await page.goto(`/${c.hash}`);
    if (c.act) await page.locator("main").getByRole(/보기/.test(c.act) ? "button" : "tab", { name: new RegExp(c.act) }).click({ timeout: 15_000 }).catch(() => {});
    const here = page.locator(`${c.where} .net-here`).first();
    if (!(await here.waitFor({ state: "visible", timeout: 10_000 }).then(() => true, () => false))) { miss.push(c.key); h.failOnce.clear(); continue; }
    await expect(here).toContainText("가상 서버 오류(시험)");
    if (["focus", "setup", "adm_settings", "mock_sheet"].includes(c.key)) await shot(page, `${c.key}_fail_1440`);
    await here.getByRole("button", { name: "다시 시도" }).click();
    await expect(page.locator("main .net-here"), `${c.key}: 다시 시도 뒤`).toHaveCount(0, { timeout: 10_000 });
  }
  return miss;
}

test("읽기 실패: 그 자리에 까닭 + [다시 시도] → 누르면 다시 받아 내용(실전특강 6곳 · 내신 기출 분석 2곳)", async ({ page }) => {
  test.setTimeout(180_000);
  const h = await open(page);
  const miss = await failCases(page, h, CASES());
  expect(miss, "실패 자리에 까닭 + [다시 시도]가 없던 곳").toEqual([]);
});

test("읽기 실패: 입시·모의고사 10곳도 그 자리에 까닭 + [다시 시도]", async ({ page }) => {
  test.setTimeout(240_000);
  const h = await open(page);
  expect(await failCases(page, h, ADM_CASES()), "실패 자리에 까닭 + [다시 시도]가 없던 곳").toEqual([]);
});

test("진단 이력 읽기 실패: 그 자리 까닭 + [다시 시도]만 — 같은 글의 빨강 알림은 띄우지 않음(같은 정보 두 번 · 알림이 [다시 시도]를 가림, 총괄 msg_fba9a594d95d) 1440 · 390", async ({ page }) => {
  test.setTimeout(120_000);
  const h = await open(page);
  for (const [w, ht] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width: w, height: ht });
    await page.goto(`/#/${N.wsA}/home`);
    await expect(page.locator("main .head")).toBeVisible();
    await page.reload(); // 받아 둔 진단을 비우고 처음부터
    await expect(page.locator("header.top")).toBeVisible();
    h.failOnce.add("admDiagGet");
    await page.goto(`/#/${N.wsA}/record/${N.sid}`);
    const here = page.locator("main .net-here").first();
    await expect(here).toContainText("가상 서버 오류(시험)");
    await expect(page.locator("#toasts .toast.bad")).toHaveCount(0);
    await here.scrollIntoViewIfNeeded();
    await shot(page, `adm_diag_fail_${w}`);
    await here.getByRole("button", { name: "다시 시도" }).click();
    await expect(page.locator("main .net-here")).toHaveCount(0, { timeout: 10_000 });
  }
});

test("관리 대상 선생님별 대응 현황: 선생님 이름을 누르면 그 강사로 거른 표 · 선생님 고르기 칸도 그 선생님 · 같은 강사를 다시 골라도 그대로", async ({ page }) => {
  await open(page);
  await page.goto(`/#/${N.wsA}/class/${N.term}/care/teacher/all?f=all`);
  const box = page.locator("main details", { hasText: "선생님별 대응 현황" });
  await box.locator("summary").click();
  const names = box.locator("tbody a.lnk");
  await expect(names.first()).toBeVisible();
  expect(await names.count()).toBeGreaterThanOrEqual(2);
  const name = (await names.nth(1).innerText()).trim();
  await names.nth(1).click();
  await expect(page).toHaveURL(/\/care\/teacher\/(?!all)[^/?]+\?/);
  const pick = page.locator(".head .cond").getByLabel("선생님", { exact: true });
  await expect(pick.locator("option:checked")).toHaveText(name);
  await expect(page.locator("main details", { hasText: "선생님별 대응 현황" }), "한 강사를 고르면 전체 현황 칸은 없음").toHaveCount(0);
  const before = await page.locator("main").innerText();
  const url = page.url();
  await pick.selectOption({ label: name });
  await page.waitForTimeout(300);
  expect(page.url()).toBe(url);
  expect(await page.locator("main").innerText()).toBe(before);
});

test("내신 성적 시작: 기억한 센터·과목이 있으면 naesinPick 은 한 번(목록 + 기록 점)", async ({ page }) => {
  const calls: string[] = [];
  page.on("request", (rq) => { if (rq.url() === API && /"action":"naesinPick"/.test(rq.postData() ?? "")) calls.push(rq.postData() ?? ""); });
  await open(page);
  await page.goto(`/#/${N.wsA}/naesin/input`);
  await expect(page.locator("main .head")).toBeVisible();
  await page.waitForTimeout(1500); // 처음 들어옴: 기억한 고름이 없으면 두 번(목록 → 고른 센터의 기록 점)
  // 기억은 사람이 고른 것만(shell/naesin.ts pick → savePick): 지금 과목을 한 번 다시 골라 이 브라우저에 기억시킴(과목은 고르기 칸, 항목 117 공용 틀)
  const subj = page.getByRole("combobox", { name: "과목", exact: true });
  await subj.selectOption(await subj.inputValue());
  await page.waitForTimeout(500);
  calls.length = 0;
  await page.reload();
  await expect(page.locator("main .head")).toBeVisible();
  await page.waitForTimeout(2000);
  expect(calls.length, calls.join("\n")).toBe(1);
  expect(calls[0]).toContain("center_id");
  expect(calls[0]).toContain("scores_naesin");
});

test("내신 기출 분석 시작: 기억한 센터·과목이 있으면 naesinPick 은 한 번(목록 + 기록 표시)", async ({ page }) => {
  const calls: string[] = [];
  page.on("request", (rq) => { if (rq.url() === API && /"action":"naesinPick"/.test(rq.postData() ?? "")) calls.push(rq.postData() ?? ""); });
  await open(page);
  await page.goto(`/#/${N.wsA}/naesin/qinput`);
  await expect(page.locator("main .head")).toBeVisible();
  await page.waitForTimeout(1500); // 처음 들어옴: 기억한 고름이 없으면 두 번(목록 → 고른 센터의 기록 표시)
  // 기억은 사람이 고른 것만(shell/naesin.ts — 저절로 고른 센터·과목은 저장하지 않음): 지금 과목을 한 번 다시 골라 이 브라우저에 기억시킴(과목은 고르기 칸, 항목 117 공용 틀)
  const subj = page.getByRole("combobox", { name: "과목", exact: true });
  await subj.selectOption(await subj.inputValue());
  await page.waitForTimeout(500);
  calls.length = 0;
  await page.reload();
  await expect(page.locator("main .head")).toBeVisible();
  await page.waitForTimeout(2000);
  expect(calls.length, calls.join("\n")).toBe(1);
  expect(calls[0]).toContain("center_id");
});

// ── 입시 읽기 실패 9곳 + 훑어 찾은 1곳(항목 117) ─────────────────────────────────
// 학생 링크 화면: 연결이 끊긴 실패에만 [다시 시도](링크·토큰·서버 응답은 그대로). 링크가 맞지 않음(404 link_closed)은 다시 해도 같아 그 말만.
const CUR = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
/** ws 의 입시 등록 줄(가상 학생)마다 링크를 만들어 첫 화면을 보고, pick 이 맞는 첫 링크 */
async function stuLink(rq: APIRequestContext, ws: string, pick: (h: J) => boolean): Promise<{ link: string; h: J }> {
  for (let y = CUR; y <= CUR + 3; y++) {
    for (const r of (await call(rq, N.owner, "admList", { school_year: y }, ws)).rows as J[]) {
      const link = (await call(rq, N.owner, "admLink", { track_id: r.track_id }, ws)).token as string;
      const h = (await (await rq.post(API, { data: { action: "stuHome", link } })).json()) as J;
      if (pick(h)) return { link, h };
    }
  }
  throw new Error("맞는 가상 학생이 없습니다");
}
/** 학생 화면의 실패 자리 → 까닭(연결 끊김) → [다시 시도] → 실패 자리가 사라지고 done 이 보임 */
async function stuRetry(page: Page, key: string, done: () => Promise<void>): Promise<void> {
  const here = page.locator("main.stu-main .net-here");
  await expect(here, `${key}: 실패 자리`).toBeVisible({ timeout: 15_000 });
  await expect(here).toContainText("서버에 연결하지 못했습니다");
  await here.getByRole("button", { name: "다시 시도" }).click();
  await expect(here, `${key}: 다시 시도 뒤`).toHaveCount(0, { timeout: 15_000 });
  await done();
}

test("학생 링크 화면 5곳: 연결을 한 번 끊음 → 그 자리에 [다시 시도] → 누르면 내용", async ({ page, request }) => {
  test.setTimeout(180_000);
  const A = await stuLink(request, N.wsA, (h) => ((h.interviews as J | undefined)?.ps ?? 0) > 0);
  const B = await stuLink(request, N.wsB, () => true);
  sql(`insert into admission.assignments (workspace_id, school_year, label, content) values ('${N.wsB}', ${Number(B.h.school_year)}, '가상 공통과제 1', '가상 과제 내용입니다.') on conflict do nothing`);
  const h = await open(page, false);
  const nav = page.getByRole("navigation", { name: "학생 메뉴" });
  // ① 첫 화면(stuHome)
  h.cutOnce.add("stuHome");
  await page.goto(`/?student=${encodeURIComponent(A.link)}`);
  await expect(page.getByRole("heading", { name: "화면을 불러오지 못했습니다" })).toBeVisible({ timeout: 15_000 });
  await shot(page, "stu_home_fail_1440");
  await stuRetry(page, "stuHome", () => expect(nav).toBeVisible());
  // ② 자소서 보기(stuEssayGet)
  h.cutOnce.add("stuEssayGet");
  await page.getByLabel("내 자소서").getByRole("button", { name: "보기", exact: true }).click();
  await stuRetry(page, "stuEssayGet", () => expect(page.getByRole("button", { name: "인쇄·PDF", exact: true })).toBeVisible());
  await page.getByRole("button", { name: "← 닫기" }).click();
  // ③ 예상질문 연습(stuIqGet)
  await nav.getByRole("button", { name: "예상질문 연습", exact: true }).click();
  h.cutOnce.add("stuIqGet");
  await page.getByLabel("내 예상질문 연습").getByRole("button", { name: "연습하기" }).first().click();
  await stuRetry(page, "stuIqGet", () => expect(page.getByLabel("내 답")).toBeVisible());
  await page.getByRole("button", { name: "← 닫기" }).click();
  // ④ 입학요강 목록(stuMatList)
  h.cutOnce.add("stuMatList");
  await nav.getByRole("button", { name: "입학요강", exact: true }).click();
  await stuRetry(page, "stuMatList", () => expect(page.getByLabel("입학요강 목록")).toContainText("파일 0개"));
  // ⑤ 작업공간 B 공통과제(stuAsgGet)
  await page.goto(`/?student=${encodeURIComponent(B.link)}`);
  await nav.getByRole("button", { name: "과제 및 예상질문 연습", exact: true }).click();
  h.cutOnce.add("stuAsgGet");
  await page.getByRole("button", { name: "연습하기" }).first().click();
  await stuRetry(page, "stuAsgGet", () => expect(page.getByRole("heading", { name: /공통과제 연습/ })).toBeVisible());
  await expect(page.getByLabel("가상 공통과제 1", { exact: true })).toContainText("가상 과제 내용입니다.");
});

test("학생 링크가 맞지 않으면 [다시 시도] 없이 그 말만(링크 응답은 그대로)", async ({ page }) => {
  await open(page, false);
  await page.goto("/?student=rr117-no-such-link");
  await expect(page.getByRole("heading", { name: "링크를 열 수 없습니다" })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("main.stu-main [role=alert]")).toContainText("열 수 없는 링크입니다");
  await expect(page.getByRole("button", { name: "다시 시도" })).toHaveCount(0);
  await expect(page.locator(".net-here")).toHaveCount(0);
});

/** 선생님 화면 실패 자리(공용 failHere) → [다시 시도] → 사라짐 */
async function teacherRetry(page: Page, key: string, scope: string, text = "가상 서버 오류(시험)"): Promise<void> {
  const here = page.locator(`${scope} .net-here`).first();
  await expect(here, `${key}: 실패 자리`).toBeVisible({ timeout: 15_000 });
  await expect(here).toContainText(text);
  await here.getByRole("button", { name: "다시 시도" }).click();
  await expect(page.locator(`${scope} .net-here`), `${key}: 다시 시도 뒤`).toHaveCount(0, { timeout: 15_000 });
}

test("입시 선생님 화면 5곳: 읽기 실패 → 그 자리에 [다시 시도] → 누르면 내용(앞 자료를 보던 중 실패 포함)", async ({ page, request }) => {
  test.setTimeout(180_000);
  const h = await open(page);
  // ① 작업공간 B [면접] 목록의 공통과제 상태(admAsgList)
  h.failOnce.add("admAsgList");
  await page.goto(`/#/${N.wsB}/interview`);
  await teacherRetry(page, "admAsgList", "main");
  // ② 같은 목록 머리의 [공통면접질문] 보기 창(admCiqGet)
  h.failOnce.add("admCiqGet");
  await page.locator("main").getByRole("button", { name: "공통면접질문" }).click();
  const dlg = page.getByRole("dialog", { name: "공통면접질문" });
  await teacherRetry(page, "admCiqGet", "dialog[open]");
  // 처음부터 '전체'(모든 학교 공통)를 골라 둔다(#262) — 가상 자료에는 전체 공통 질문이 없다
  await expect(dlg.getByRole("combobox", { name: "지원학교" })).toHaveValue("전체");
  await expect(dlg).toContainText("모든 학교 공통 질문이 없습니다.");
  await dlg.locator(".df").getByRole("button", { name: "닫기" }).click();
  await expect(dlg).toHaveCount(0);
  // ③ 작업공간 B 학생 [면접] 화면의 공통과제 답 카드(admAsgAnswers — 훑어 찾은 곳)
  let row: J | undefined;
  for (let y = CUR; y <= CUR + 3 && !row; y++) row = ((await call(request, N.owner, "admList", { school_year: y }, N.wsB)).rows as J[])[0];
  h.failOnce.add("admAsgAnswers");
  await page.goto(`/#/${N.wsB}/interview/${row!.student_id}/${row!.track_id}`);
  await teacherRetry(page, "admAsgAnswers", "main");
  await expect(page.getByLabel("공통과제 답")).toBeVisible();
  // ④ 합격 사례 › 저장된 사례: 받아 둔 목록을 보던 중 거르기를 바꿔 실패(admExList)
  await page.goto(`/#/${N.wsA}/record/exemplars`);
  const saved = page.getByLabel("저장된 합격 사례");
  await expect(saved.getByRole("status")).toContainText("저장된 사례");
  h.failOnce.add("admExList");
  await saved.getByLabel("합격 구분 거르기").selectOption("none");
  await expect(saved.locator(".net-here")).toContainText("새로 불러오지 못했습니다");
  await teacherRetry(page, "admExList", "main");
  await expect(saved.getByRole("status")).toContainText("저장된 사례");
  // ⑤ 생기부 설정 › 지시문: 한 지시문 창을 보고 닫은 뒤 다른 지시문 창을 열 때 받기 실패(admPromptGet) — 실패 자리는 창 안(항목 170: 표 + [고치기] 창)
  await page.goto(`/#/${N.wsA}/record/settings`);
  const edits = page.getByRole("table", { name: "AI 지시문 목록" }).getByRole("button");
  await edits.nth(0).click();
  const ta = page.getByLabel("지시문 내용");
  await expect(ta).toBeVisible();
  await page.getByRole("dialog", { name: /^AI 지시문 · / }).getByRole("button", { name: "닫기" }).click();
  h.failOnce.add("admPromptGet");
  await edits.nth(1).click();
  await expect(page.locator("dialog .net-here")).toContainText("불러오지 못했습니다: 가상 서버 오류(시험)");
  await shot(page, "adm_prompt_fail_1440");
  await teacherRetry(page, "admPromptGet", "dialog");
  await expect(ta).toBeVisible();
});

// 수업·성적 쪽 남은 두 곳(항목 117 — shrimp 누름 점검 '다시 시도 없음'): 모의고사 성적 입력 › [+ 학생 넣기] 창의 목록 받기 · 출력물 보기 창(paper_viewer)의 종이 받기
test("모의고사 [+ 학생 넣기] 창: 목록 받기 실패는 그 자리에 [다시 시도](넣을 학생이 없다는 글은 안 보임) · 넣기 실패는 아래 줄에 따로", async ({ page }) => {
  const h = await open(page);
  await page.goto(`/#/${N.wsA}/mock/${N.mock}/input`);
  const add = page.getByRole("button", { name: "+ 학생 넣기" }).first();
  await expect(add).toBeVisible({ timeout: 15_000 });
  h.failOnce.add("mockStudents");
  await add.click();
  const d = page.locator("dialog[open]", { hasText: "학생 넣기" });
  const band = d.locator(".net-here");
  await expect(band).toContainText("불러오지 못했습니다");
  await expect(d.getByText("넣을 학생이 없습니다"), "받기 실패를 '학생 없음'으로 보이지 않음").toHaveCount(0);
  await shot(page, "mock_add_fail");
  await band.getByRole("button", { name: "다시 시도" }).click();
  await expect(band).toHaveCount(0);
  await expect(d.getByText("넣을 학생이 없습니다"), "다시 시도로 목록을 받음(시험 자료의 학생은 모두 응시자라 빈 목록)").toBeVisible();
  // 이름 찾기도 같은 받기 — 실패하면 그 자리에 [다시 시도]
  await d.getByLabel("이름 검색", { exact: true }).fill("가상새학생");
  h.failOnce.add("mockStudents");
  await d.getByRole("button", { name: "검색", exact: true }).click();
  await expect(band).toContainText("불러오지 못했습니다");
  await band.getByRole("button", { name: "다시 시도" }).click();
  const pick = d.locator("label.item", { hasText: "가상새학생" }).locator("input[type=checkbox]");
  await expect(pick, "다시 시도로 찾은 학생").toBeVisible();
  // 넣기(저장) 실패는 받기 실패 자리가 아니라 아래 줄 — 목록은 그대로
  await pick.check();
  h.failOnce.add("mockTakerAdd");
  await d.getByRole("button", { name: /명 넣기$/ }).click();
  await expect(d.locator(".note b").filter({ hasText: "가상 서버 오류" })).toBeVisible();
  await expect(d.locator(".net-here")).toHaveCount(0);
  await expect(pick).toBeVisible();
  await d.getByRole("button", { name: "닫기", exact: true }).first().click();
});

test("출력물 보기 창: 종이를 받지 못하면 그 자리에 까닭 + [다시 시도] → 다시 받으면 종이", async ({ page }) => {
  await open(page);
  await page.goto(`/#/${N.wsA}/home`);
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  // 보기 창은 화면마다 받는 길이 달라(화면이 가진 자료로 그림) 공용 부품을 바로 불러 시험한다 — 첫 받기는 실패, 다음은 종이
  await page.evaluate(() => import("/src/shared/ui/paper_viewer.ts").then((m) => {
    let n = 0; // 종이는 글자 하나로(lit 은 글자도 그린다 — 브라우저 안에서 lit-html 을 따로 불러오지 않음)
    m.openViewer({ title: "보기 시험", list: () => [{ key: "a", label: "가상 학생" }], width: 400,
      load: () => { if (n++ === 0) throw new Error("가상 받기 실패(시험)"); return "가상 종이"; },
      print: () => {}, pdf: () => {}, moved: () => {}, onClose: () => {} }, "a");
  }));
  const d = page.locator("dialog.pv");
  const band = d.locator(".net-here");
  await expect(band).toContainText("가상 받기 실패(시험)");
  await expect(band.getByRole("button", { name: "다시 시도" })).toBeVisible();
  await band.getByRole("button", { name: "다시 시도" }).click();
  await expect(d.locator(".pv-pages")).toHaveText("가상 종이");
  await expect(band).toHaveCount(0);
});
