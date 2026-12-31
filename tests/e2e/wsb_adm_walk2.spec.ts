// 작업공간 B 걷기 (나-2) 입시(외고·국제고) — 앞 걷기(wsb_adm_walk)가 걷지 않은 곳과 그 뒤 바뀐 곳만, 선생님 일 차례로(PC 1707).
//   이미 있는 학생 입시 등록([+ 학생 등록] › '이미 있는 학생') → 학생 화면 [지원·합격] 탭 '지원·합격에서 넣기'(그 학생 줄만) → 지원학교 정하기
//   → 점수 넣기 손 계산 둘(감점 2.4 · 감점 상한 4) → 학생 화면 [학생 링크 복사] → 학생이 자소서 쓰고 최종 제출 → 면접 목록
//   → [자소서 기반] 예상질문 → 서류 · 최종 합격 → 입시 입력 계정(점수 넣기 · 질문 만들기 없음) · 입시 열람 계정(합불 · 링크 못 바꿈).
//   자료는 모두 가상(이름 · 학교). 입시 영역 · 가짜 AI 키 · 지시문은 이 시험 DB 에만 넣고 끝에 지운다. 사진은 작업공간 이름을 가린다.
//
// 손 계산(160점 규칙: 영어 4학기 A40·B36·C32·D28·E24, 빈 학기는 같은 학년 다른 학기 → 다른 학년 같은 학기 → A
//          − min(4, (미인정 결석 + ⌊(지각+조퇴+결과)/3⌋) × 0.4)):
//   ① 2-1 A · 2-2 C · 3-1 D · 3-2 빈칸(→ 3-1 D) = 40+32+28+28 = 128, 결석 3 · 지각 4 · 조퇴 2 · 결과 3 → (3 + ⌊9/3⌋) × 0.4 = 2.4 → 125.6
//   ② 같은 성적, 결석 12 → (12 + 3) × 0.4 = 6 → 상한 4 → 124
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { expect as baseExpect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API, SIGN, WEB } from "./urls";

const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000 });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/wsb_adm_walk2`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const db = testDb({ max: 1 });
type J = Record<string, any>; // deno-lint-ignore no-explicit-any
const S: J = {};
const WS = "yonsei", NAME = "가상이미병", SCH = "가상걸음국제고", Q1 = "가상 지원 동기";
const ADM = "wa2-adm@test.kr", ED = "wa2-ed@test.kr", VW = "wa2-vw@test.kr";
const PROMPTS: Record<string, string> = { pdf: "PDF 지시문", common: "공통 지시문", area1: "<<A1>>", iq_ps: "<<IQ>>", iq_record: "<<IQ>>", essay_help: "<<ESSAY>>", essay_check: "<<ESSAY>>" };
const TXT = "가상 학생이 링크로 쓴 지원 동기 글입니다. 국제 토론 동아리에서 사회자를 맡았습니다.";

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function raw(rq: APIRequestContext, tk: string, action: string, body: J = {}): Promise<J> {
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: WS, ...body } })).json()) as J;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await raw(rq, S.owner, action, body);
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}

test.beforeAll(() => {
  resetDb();
  mkdirSync(OUT, { recursive: true });
  sql(`update core.workspace_areas set ready = true where area = 'admission' and workspace_id = '${WS}'`);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
  sql(`insert into ai.prompts (workspace_id, area, key, version, content) values ${Object.entries(PROMPTS).map(([k, c]) => `('${WS}', 'admission', '${k}', 1000, '${c}')`).join(", ")}`);
});
test.afterAll(async () => {
  sql(`delete from ai.prompts where area = 'admission' and version = 1000`);
  sql(`delete from core.settings where key in ('gemini_key', 'gemini_model')`);
  sql(`update core.workspace_areas set ready = false where area = 'admission'`);
  await db.end();
});

// ---- 걸음 기록 ----
interface Step { step: string; clicks: number; typed: number; kept: string; note: string }
const steps: Step[] = [];
let clicks = 0, typed = 0;
const press = async (l: Locator) => { clicks++; await l.click(); };
const pick = async (l: Locator, v: string | { label: string }) => { clicks++; await l.selectOption(v as never); };
const type = async (l: Locator, v: string) => { typed++; await l.fill(v); };
const done = (step: string, kept = "-", note = "") => { steps.push({ step, clicks, typed, kept, note }); console.log(`[걸음] ${step} | ${clicks} | ${typed} | ${kept} | ${note}`); clicks = 0; typed = 0; writeFileSync(`${OUT}/steps.json`, JSON.stringify(steps, null, 1)); };
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 30_000 });
const top = (page: Page, name: string) => page.locator(".top .menu").getByRole("link", { name, exact: true });
const row = (page: Page, who: string) => page.locator(".content table.t tbody tr").filter({ has: page.getByText(who, { exact: true }) });
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });
const flat = async (l: Locator) => (await l.innerText()).replace(/\s+/g, " ").trim();
const maskWs = (page: Page) => page.addStyleTag({ content: ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}.chip.wsname{font-size:0}.chip.wsname::after{font-size:12px;content:'작업공간 B'}input[aria-label=센터]{color:transparent}" });
async function reload(page: Page) { await page.reload(); await idle(page); await maskWs(page); }
async function shot(page: Page, name: string) { mkdirSync(OUT, { recursive: true }); await maskWs(page); await page.mouse.move(1, 1); await page.waitForTimeout(300); await page.screenshot({ path: `${OUT}/${name}.png` }); }
async function teacher(page: Page, email: string, name: string) {
  await page.addInitScript(() => {
    const w = window as unknown as { __copied: string[] };
    w.__copied = [];
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (t: string) => { w.__copied.push(t); return Promise.resolve(); } } });
  });
  await prepare(page);
  await page.goto("/");
  await expect(page.getByRole("button", { name: /Google 계정으로 로그인/ })).toBeVisible({ timeout: 60_000 });
  await loginAs(page, email, name);
  await page.goto(`/#/${WS}/home`);
  await idle(page);
}
const ctxOpt = { baseURL: WEB, viewport: { width: 1707, height: 960 }, locale: "ko-KR", timezoneId: "Asia/Seoul" };

test("준비: 계정 셋(입시 관리 · 입시 입력 · 입시 열람) · 지원학교 문항 하나 · 학생 명단에만 있는 학생 하나", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  for (const [em, nm, role, stu] of [[ADM, "가상입시관리", "admin", "admin"], [ED, "가상입시입력", "editor", "viewer"], [VW, "가상입시열람", "viewer", "viewer"]]) {
    await token(request, em, nm);
    await call(request, "userSave", { email: em, name: nm, status: "approved", memberships: [
      { workspace_id: WS, area: "admission", role, center_ids: null }, { workspace_id: WS, area: "students", role: stu, center_ids: null }] });
    S[em] = await token(request, em, nm);
  }
  await call(request, "admEssaySchoolSave", { school_name: SCH, school_year: null, include_spaces: true, questions: [{ label: Q1, content: "가상 지원 동기 문항입니다.", limit_chars: 800, details: [] }] });
  const cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === WS)!.id;
  S.sid = String((await call(request, "studentSave", { name: NAME, center_id: cid, school_name: "가상이미중학교" })).id);
  // 입시 명단의 다른 학생 하나('지원·합격에서 넣기'가 그 학생 줄만 보이는지 보려고)
  const y = new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric", month: "numeric" }).formatToParts(new Date());
  const ay = (Number(y.find((x) => x.type === "month")!.value) >= 3 ? Number(y.find((x) => x.type === "year")!.value) : Number(y.find((x) => x.type === "year")!.value) - 1) + 2;
  const b = await call(request, "studentBulkSave", { sci: true, school_year: ay, adm_work: "manage", rows: [{ key: "1", name: "가상다른정", school_name: "가상다른중", center_id: cid, adm: { target_school: SCH } }] });
  expect((b.results as J[])[0].result).toBe("saved");
});

test("(나-2) 관리 계정: 이미 있는 학생 등록 → 지원·합격에서 넣기 → 점수 손 계산 둘 → 학생 링크 최종 제출 → 자소서 기반 예상질문 → 합격", async ({ browser }) => {
  test.setTimeout(900_000);
  const tc = await browser.newContext(ctxOpt), sc = await browser.newContext(ctxOpt);
  const page = await tc.newPage(), sp = await sc.newPage();
  page.on("response", async (r) => { if (r.status() >= 400) console.log("HTTP", r.status(), (r.request().postData() ?? "").replace(/"token":"[^"]+"/, "").slice(0, 160), (await r.text().catch(() => "")).slice(0, 160)); });
  const copied = async () => (await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied)).at(-1) ?? "";
  await teacher(page, ADM, "가상입시관리");
  await maskWs(page);

  // 1. 이미 있는 학생 입시 등록: 생기부 목록 → [+ 학생 등록] → '이미 있는 학생' 탭 → 찾기 → 고르기 → 입시 명단에 넣기
  await press(top(page, "생기부"));
  await idle(page);
  await press(page.locator(".head").getByRole("button", { name: "+ 학생 등록" }));
  const reg = dlg(page, "학생 등록");
  await press(reg.getByRole("tab", { name: "입시 명단에 넣기" }));
  const pk = reg.getByLabel("이미 있는 학생");
  await type(pk.getByLabel("학생 검색"), "가상이미");
  await press(pk.getByRole("radiogroup", { name: "넣을 학생" }).getByRole("radio").first());
  S.pickYear = await pk.getByLabel("입시 학년도").inputValue().catch(() => "?");
  S.listYear = await page.locator(".head, .main").getByLabel("입시 학년도").first().inputValue().catch(() => "?");
  S.entryYear = (await db`select entry_year from people.students where id = ${S.sid}`)[0]?.entry_year;
  console.log("PICK year", S.pickYear, "| list year", S.listYear, "| entry_year", S.entryYear);
  // 학년이 적혀 있지 않은 학생은 다음 학년도로 정해진다 — 보고 있는 명단에 넣으려고 그 학년도를 고른다
  await pk.getByLabel("입시 학년도").selectOption(S.listYear as string);
  await shot(page, "01_이미있는학생_탭");
  await press(reg.locator("[data-act=reg-pick-save]"));
  await expect(reg).toHaveCount(0);
  await expect(page.locator("#toasts")).toContainText(`${NAME} 학생을`);
  await expect(row(page, NAME)).toHaveCount(1);
  await reload(page);
  await expect(row(page, NAME), "새로 고친 뒤 줄").toHaveCount(1);
  const [t] = await db`select t.id::text as tid, (select count(*)::int from people.students x where x.name = ${NAME}) as n from people.student_tracks t where t.student_id = ${S.sid}`;
  S.tid = t.tid;
  expect(t.n, "새 학생을 만들지 않음(학생 명단 한 명 그대로)").toBe(1);
  await shot(page, "02_생기부목록_넣은학생");
  done("1. 이미 있는 학생 입시 등록(생기부 → + 학생 등록 → 이미 있는 학생 → 찾기 → 고르기 → 넣기)", "줄 남음 · 학생 한 명 그대로");

  // 2. 학생 화면 [지원·합격] 탭 → '지원·합격에서 넣기' → 그 학생 줄만 → 고치기 창에서 지원학교
  await press(row(page, NAME).locator("td").first());
  await idle(page);
  await press(page.getByRole("tab", { name: "지원·합격" }));
  await shot(page, "03_학생화면_지원합격탭");
  await press(page.getByRole("link", { name: "지원·합격에서 넣기" }).first());
  await idle(page);
  await expect(row(page, NAME)).toHaveCount(1);
  const rowsShown = await page.locator(".content table.t tbody tr").count();
  S.applyHead = await flat(page.locator(".content").first());
  S.applyUrl = page.url().replace(/^.*#/, "#");
  console.log("APPLY", S.applyUrl, "rows", rowsShown, "|", String(S.applyHead).slice(0, 300));
  expect(rowsShown, "그 학생 줄만").toBe(1);
  await press(row(page, NAME).getByRole("button", { name: `${NAME} 지원학교 · 담당 고치기` }));
  const ed = page.getByRole("dialog").last();
  await expect(ed).toBeVisible();
  S.editDlg = await flat(ed);
  const tsel = ed.getByLabel("지원학교");
  if ((await tsel.evaluate((e) => e.tagName)) === "SELECT") await pick(tsel, SCH); else await type(tsel, SCH);
  await shot(page, "04_입시정보고치기");
  await press(ed.getByRole("button", { name: /^(저장|고치기|바꾸기)$/ }).last());
  const ask = page.getByRole("dialog", { name: "지원학교 정하기" });
  await expect(ask).toBeVisible();
  S.askTarget = await flat(ask);
  await press(ask.getByRole("button", { name: "정하기" }));
  await expect.poll(async () => (await db`select x.school_name from admission.targets x where x.track_id = ${S.tid} order by x.sort, x.id limit 1`)[0]?.school_name).toBe(SCH);
  await reload(page);
  await expect(row(page, NAME)).toContainText(SCH);
  done("2. 학생 화면 [지원·합격] → 지원·합격에서 넣기(그 학생 줄만) → 입시 정보 고치기 → 지원학교", "지원학교 남음", `주소 ${S.applyUrl}`);

  // 3. 점수 넣기 손 계산 ①: 2-1 A · 2-2 C · 3-1 D · 결석 3 · 지각 4 · 조퇴 2 · 결과 3 → 125.6
  await page.goto(`/#/${WS}/record/${S.sid}`);
  await idle(page);
  const form = page.getByLabel("점수 넣기");
  await expect(form).toBeVisible();
  await pick(form.getByLabel("영어 2학년 1학기"), "A");
  await pick(form.getByLabel("영어 2학년 2학기"), "C");
  await pick(form.getByLabel("영어 3학년 1학기"), "D");
  for (const [k, v] of [["미인정 결석", "3"], ["미인정 지각", "4"], ["미인정 조퇴", "2"], ["미인정 결과", "3"]]) await type(form.getByLabel(k), v);
  await press(page.getByRole("button", { name: "점수 저장" }));
  await expect(page.locator("#toasts")).toContainText("점수를 저장했습니다");
  const tot = async () => (await db`select total::float8 as t from admission.diagnoses where student_id = ${S.sid} and status = 'active' order by id desc limit 1`)[0]?.t;
  expect(await tot(), "DB = 손 계산 125.6").toBe(125.6);
  await reload(page);
  await expect(page.getByLabel("지금 점수"), "새로 고친 뒤 125.6").toContainText("125.6");
  // 점수 근거 카드: 영어 128 / 160 · 출결 감점 -2.4점(고치기 전 '-2.4000000000000004점')
  await expect(page.locator("[data-card=attendance_deduction] b")).toHaveText("-2.4점");
  await expect(page.locator("[data-card] b").first()).toHaveText("128");
  await shot(page, "05_점수넣기_125.6");
  S.card = await flat(page.locator(".content"));
  done("3. 점수 넣기 ①(영어 3칸 · 출결 4칸 → 점수 저장)", "125.6 남음", "손 계산 128 − 2.4 = 125.6");

  // 4. 손 계산 ②: 결석 12 → 감점 6 → 상한 4 → 124
  await type(page.getByLabel("점수 넣기").getByLabel("미인정 결석"), "12");
  await press(page.getByRole("button", { name: "점수 저장" }));
  await expect(page.locator("#toasts")).toContainText("점수를 저장했습니다");
  expect(await tot(), "DB = 손 계산 124(감점 상한 4)").toBe(124);
  await reload(page);
  await expect(page.getByLabel("지금 점수")).toContainText("124");
  await shot(page, "06_점수넣기_124_감점상한");
  done("4. 점수 넣기 ②(결석 12 → 감점 상한)", "124 남음", "손 계산 128 − min(4, 6) = 124");

  // 5. 학생 화면 [지원·합격] 탭 [학생 링크 복사] → 학생: 쓰기 → 저장 → 모든 문항을 최종본으로 제출하기(경고 둘)
  await press(page.getByRole("tab", { name: "지원·합격" }));
  await press(page.locator("[data-act=stu-link-copy]"));
  await expect.poll(copied).toContain("?student=");
  await prepare(sp);
  await sp.goto(await copied());
  await idle(sp);
  await sp.getByRole("button", { name: "본인 자소서 쓰기" }).click();
  await sp.getByLabel("자소서 글").fill(TXT);
  await sp.getByRole("button", { name: "저장", exact: true }).click();
  await dlg(sp, "자소서 저장").getByRole("button", { name: "저장" }).click();
  await expect(sp.locator(".ps-top .savest")).toHaveText("저장됨");
  await sp.getByRole("button", { name: "모든 문항을 최종본으로 제출하기" }).click();
  await dlg(sp, "최종 제출 — 1차 경고").getByRole("button", { name: "진행" }).click();
  await dlg(sp, "최종 제출 — 최종 경고").getByRole("button", { name: "최종 제출" }).click();
  await expect(sp.locator("body")).toContainText("최종 제출 완료");
  await sp.reload(); await idle(sp);
  await sp.getByRole("button", { name: "본인 자소서 쓰기" }).click();
  await expect(sp.getByLabel("자소서 글"), "최종 제출 뒤 읽기만").not.toBeEditable();
  await shot(sp, "07_학생링크_최종제출");
  done("5. 학생 링크 복사(학생 화면) → 학생: 쓰기 · 저장 · 최종 제출(경고 둘)", "최종 제출 남음 · 칸 잠김", "누른 수는 선생님 쪽만(학생 7번)");

  // 6. 면접: 목록 → 줄(처음 열린 종류) → [자소서 기반] → 질문 만들기(최종 제출 뒤라 됨)
  await press(top(page, "면접"));
  await idle(page);
  await expect(row(page, NAME)).not.toContainText("…", { timeout: 30_000 }); // 질문 칸은 따로 불러옴
  S.ivRow0 = await flat(row(page, NAME));
  await shot(page, "08_면접목록_처음");
  await press(row(page, NAME).locator("td").first());
  await idle(page);
  const kinds = page.getByRole("tablist", { name: "예상질문 종류" });
  await expect(kinds.getByRole("tab").first()).toBeVisible();
  S.kindFirst = (await kinds.getByRole("tab", { selected: true }).allTextContents()).join("");
  console.log("IV row", S.ivRow0, "| first kind", S.kindFirst);
  await press(kinds.getByRole("tab", { name: /자소서로 만든/ }));
  await press(page.getByRole("button", { name: "질문 만들기", exact: true }).first());
  await press(page.getByRole("dialog").getByRole("button", { name: "만들기" }));
  await expect(page.getByText("가상 AI 면접 질문 1").first()).toBeVisible({ timeout: 90_000 });
  await reload(page);
  await expect(page.getByText("가상 AI 면접 질문 1").first(), "새로 고친 뒤 질문").toBeVisible();
  await shot(page, "09_자소서기반_예상질문");
  const [iv] = await db`select count(*)::int as n, string_agg(distinct kind, ',') as k from admission.interviews where track_id = ${S.tid}`;
  console.log("IV db", JSON.stringify(iv));
  done("6. 면접 → 학생 → 자소서 기반 → 질문 만들기 → 만들기", "질문 남음", `처음 열린 종류 = ${S.kindFirst}`);
  await press(top(page, "면접"));
  await idle(page);
  await expect(row(page, NAME)).not.toContainText("…", { timeout: 30_000 });
  S.ivRow1 = await flat(row(page, NAME));
  console.log("IV row after", S.ivRow1);
  await shot(page, "10_면접목록_만든뒤");

  // 7. 지원·합격: 서류 합 → 최종 합
  await press(top(page, "지원·합격"));
  await idle(page);
  for (const k of ["서류 전형 합불", "최종 합격 합불"]) {
    await pick(page.getByLabel(new RegExp(`${NAME}.* ${k}$`)), "합");
    await expect(page.locator(".head")).toContainText("저장됨");
  }
  await reload(page);
  for (const k of ["서류 전형 합불", "최종 합격 합불"]) await expect(page.getByLabel(new RegExp(`${NAME}.* ${k}$`))).toHaveValue("합");
  await shot(page, "11_지원합격_합");
  done("7. 지원·합격: 서류 합 → 최종 합", "합불 둘 남음");
  await tc.close(); await sc.close();
});

test("(나-2) 입시 입력 계정: 점수 넣기 칸 없음(근거 카드는 보임) · 면접 질문 만들기 없음(서버도 거절) · 합불은 바꿈", async ({ browser, request }) => {
  test.setTimeout(300_000);
  const c = await browser.newContext(ctxOpt);
  const page = await c.newPage();
  await teacher(page, ED, "가상입시입력");
  await page.goto(`/#/${WS}/record/${S.sid}`);
  await idle(page);
  S.edRecord = (await flat(page.locator(".content"))).slice(0, 600);
  await expect(page.getByLabel("점수 넣기")).toHaveCount(0);
  console.log("ED record", S.edRecord);
  await shot(page, "12_입력_생기부");
  await page.goto(`/#/${WS}/interview`);
  await idle(page);
  await expect(row(page, NAME)).not.toContainText("…", { timeout: 30_000 });
  S.edIv = await flat(row(page, NAME));
  console.log("ED interview row", S.edIv);
  // 작업공간 B 목록은 종류마다 칸(생기부 기반 · 자소서 기반)이라 '만듦 · 다른 종류'(작업공간 A 묶음 칸, 5123cdf3)는 쓰지 않는다 — 관리 계정과 같은 글
  expect(S.edIv, "입력 계정 목록 줄 = 관리 계정 줄").toBe(S.ivRow1);
  await expect(row(page, NAME).getByRole("button")).toHaveCount(0);
  await shot(page, "13_입력_면접목록");
  await row(page, NAME).locator("td").first().click();
  await idle(page);
  await expect(page.getByRole("button", { name: "질문 만들기", exact: true })).toHaveCount(0);
  await page.goto(`/#/${WS}/apply`);
  await idle(page);
  await expect(page.getByLabel(new RegExp(`${NAME}.* 서류 전형 합불$`))).toBeEnabled();
  // 서버도 막음: 입력 토큰으로 예상질문 만들기
  const r = await raw(request, S[ED], "admIqAi", { track_id: Number(S.tid), kind: "record", req: `w2-${Date.now()}`, redo: true });
  console.log("ED iq server", JSON.stringify(r).slice(0, 200));
  expect(r.ok, "입력 계정 예상질문 만들기 거절").toBe(false);
  await c.close();
});

test("(나-2) 입시 열람 계정: 합불 · 학생 링크 · 입시 정보 고치기 못 함 · 서버도 거절", async ({ browser, request }) => {
  test.setTimeout(300_000);
  const c = await browser.newContext(ctxOpt);
  const page = await c.newPage();
  await teacher(page, VW, "가상입시열람");
  await page.goto(`/#/${WS}/apply`);
  await idle(page);
  S.vwApply = await flat(row(page, NAME));
  console.log("VW apply row", S.vwApply);
  await expect(page.getByLabel(new RegExp(`${NAME}.* 서류 전형 합불$`))).toHaveCount(0);
  await expect(row(page, NAME).getByRole("button")).toHaveCount(0);
  await shot(page, "14_열람_지원합격");
  await page.goto(`/#/${WS}/record/${S.sid}`);
  await idle(page);
  await page.getByRole("tab", { name: "지원·합격" }).click();
  await expect(page.locator("[data-act=stu-link-copy]")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "지원·합격에서 넣기" })).toHaveCount(0);
  await shot(page, "15_열람_학생화면");
  // 서버: 열람 토큰으로 합불 바꾸기 · 학생 링크 만들기
  const mine = async () => ((await call(request, "admList", { include_done: true })).rows as J[]).find((x) => String(x.track_id) === String(S.tid))!;
  const ver = (await mine()).ver;
  const pass = await raw(request, S[VW], "admPassSave", { track_id: Number(S.tid), key: "result_final", value: "불", ver });
  const link = await raw(request, S[VW], "admLink", { track_id: Number(S.tid) });
  console.log("VW server", JSON.stringify([pass.error, link.error]));
  expect([pass.ok, link.ok], "열람 계정 합불 바꾸기 · 학생 링크 거절").toEqual([false, false]);
  const p = { f: (await mine()).result_final };
  expect(p?.f, "최종 합 그대로").toBe("합");
  await c.close();
});
