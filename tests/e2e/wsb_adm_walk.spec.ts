// 작업공간 B 입시(외고·국제고)를 선생님이 하는 일 순서로 화면에서 끝까지 걷는다(총괄 task_b4d7ca819fd2 (나)).
//   학생 넣기([+ 학생 등록] 창) → 생기부 올리기 · 진단(가짜 AI) → 점수 넣기(손 채점, 160점 손 계산 대조) → 학생 링크로 자소서 쓰기
//   → 선생님 편집창 첨삭 → 학생에게 첨삭 보임 → 면접 예상질문(가짜 AI) → 모의면접 일정 → 지원·합격(서류 · 최종)
//   걸음마다 누른 수 · 새로 고친 뒤 값을 적는다(steps.json). adm_walk.spec 의 작업공간 B 걸음보다 앞(학생 넣기)·가운데(손 채점 · 학생 링크 · 첨삭 · 예상질문)를 더 걷는다.
// 자료는 모두 가상(이름·학교·면접관). 입시 영역·AI 키 자리·지시문은 이 시험 DB 에만 넣고 끝에 지운다. 사진은 작업공간 이름을 가린다.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { expect as baseExpect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API, SIGN, WEB } from "./urls";

const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000 });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/wsb_adm_walk`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const db = testDb({ max: 1 });
type J = Record<string, unknown>;
const S: Record<string, string> = {};
const WS = "yonsei", NAME = "가상입시갑", SCH = "가상걸음외고", Q1 = "가상 자기주도학습", TEACHER = "가상담당쌤";
const PROMPTS: Record<string, string> = { pdf: "PDF 지시문", common: "공통 지시문", area1: "<<A1>>", iq_ps: "<<IQ>>", iq_record: "<<IQ>>", essay_help: "<<ESSAY>>", essay_check: "<<ESSAY>>" };
const TXT = "가상 학생이 링크로 쓴 자기주도학습 글입니다. 영어 신문을 매주 읽고 요약했습니다.";

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: WS, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}

test.beforeAll(() => {
  resetDb();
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
const pick = async (l: Locator, v: string | { label: string } | { index: number }) => { clicks++; await l.selectOption(v as never); };
const type = async (l: Locator, v: string) => { typed++; await l.fill(v); };
const done = (step: string, kept = "-", note = "") => { steps.push({ step, clicks, typed, kept, note }); console.log(`[걸음] ${step} | ${clicks} | ${typed} | ${kept} | ${note}`); clicks = 0; typed = 0; };
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 30_000 });
const top = (page: Page, name: string) => page.locator(".top .menu").getByRole("link", { name, exact: true });
const row = (page: Page, who: string) => page.locator(".content table.t tbody tr").filter({ has: page.getByText(who, { exact: true }) });
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });
/** 사진에 찍히는 작업공간 이름(단추 · 머리 칩)·센터 이름은 가상 이름으로(화면 코드는 그대로) */
const maskWs = (page: Page) => page.addStyleTag({ content: ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}.chip.wsname{font-size:0}.chip.wsname::after{font-size:12px;content:'작업공간 B'}input[aria-label=센터]{color:transparent}" });
async function reload(page: Page) { await page.reload(); await idle(page); await maskWs(page); }
let n = 0;
async function shot(page: Page, name: string) {
  mkdirSync(OUT, { recursive: true });
  n++;
  await maskWs(page);
  await page.mouse.move(1, 1);
  await page.screenshot({ path: `${OUT}/${String(n).padStart(2, "0")}_${name}.png` });
}
/** 160점 손 계산(외고·국제고 생기부 점수 규칙을 시험 안에서 따로 셈): 영어 4학기 A40·B36·C32·D28·E24(빈 학기는 같은 학년 다른 학기 → 다른 학년 같은 학기 → A) − min(4, (결석 + ⌊(지각+조퇴+결과)/3⌋) × 0.4) */
function hand(b: J): number {
  const P: Record<string, number> = { A: 40, B: 36, C: 32, D: 28, E: 24 };
  const e = (b.englishGrades ?? {}) as Record<string, string>, g = (s: string) => (P[String(e[s] ?? "").toUpperCase()] ? String(e[s]).toUpperCase() : "");
  let [a, bb, c, d] = ["2-1", "2-2", "3-1", "3-2"].map(g);
  if (!a && bb) a = bb; if (!bb && a) bb = a; if (!c && d) c = d; if (!d && c) d = c;
  if (!a && !bb && c && d) { a = c; bb = d; } if (!c && !d && a && bb) { c = a; d = bb; }
  const eng = [a, bb, c, d].reduce((s, x) => s + P[x || "A"], 0);
  const at = (b.attendance ?? {}) as Record<string, unknown>, k = (x: string) => parseInt(String(at[x])) || 0;
  const ded = Math.min(4, (k("unexcusedAbsences") + Math.floor((k("unexcusedLates") + k("unexcusedEarlyLeaves") + k("unexcusedResults")) / 3)) * 0.4);
  return Number((eng - ded).toFixed(1));
}

test("준비: 선생님 계정(작업공간 B 입시 관리 · 학생 관리) · 지원학교 문항 하나", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  await token(request, "wa-adm@test.kr", "가상입시쌤");
  await call(request, "userSave", { email: "wa-adm@test.kr", status: "approved", memberships: [
    { workspace_id: WS, area: "admission", role: "admin", center_ids: null }, { workspace_id: WS, area: "students", role: "admin", center_ids: null }] });
  await call(request, "admEssaySchoolSave", { school_name: SCH, school_year: null, include_spaces: true, questions: [{ label: Q1, content: "가상 자기주도학습 문항입니다.", limit_chars: 800, details: [] }] });
});

test("작업공간 B 입시: 학생 넣기 → 생기부·진단 → 손 채점 → 학생 링크 자소서 → 첨삭 → 예상질문 → 모의면접 → 지원·합격", async ({ browser }) => {
  test.setTimeout(900_000);
  const ctxOpt = { baseURL: WEB, viewport: { width: 1707, height: 960 }, locale: "ko-KR", timezoneId: "Asia/Seoul" };
  const tc = await browser.newContext(ctxOpt), sc = await browser.newContext(ctxOpt);
  const page = await tc.newPage(), sp = await sc.newPage();
  await page.addInitScript(() => {
    const w = window as unknown as { __copied: string[] };
    w.__copied = [];
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (t: string) => { w.__copied.push(t); return Promise.resolve(); } } });
  });
  const copied = async () => (await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied)).at(-1) ?? "";
  await prepare(page);
    await page.goto("/");
  await expect(page.getByRole("button", { name: /Google 계정으로 로그인/ })).toBeVisible({ timeout: 60_000 });
  await loginAs(page, "wa-adm@test.kr", "가상입시쌤");
  await page.goto(`/#/${WS}/home`);
  await idle(page);
  await maskWs(page);

  // 1. 학생 넣기: 생기부 목록 → [+ 학생 등록] → 이름·학교·학년 · 입시 정보(지원학교·담당 강사·학급) → 등록
  await press(top(page, "생기부"));
  await idle(page);
  await press(page.locator(".head").getByRole("button", { name: "+ 학생 등록" }));
  const reg = dlg(page, "학생 등록");
  await expect(reg.getByLabel("1번째 줄 이름")).toBeVisible();
  await expect(reg.getByLabel("외고·국제고 입시 등록까지 함께")).toBeChecked();
  const yr = await reg.getByLabel("입시 학년도").inputValue();
  await type(reg.getByLabel("1번째 줄 이름"), NAME);
  await type(reg.getByLabel("1번째 줄 학교"), "가상걸음중학교");
  const grades = await reg.getByLabel("1번째 줄 학년").locator("option").allTextContents();
  console.log("학년 고르기:", grades.join(" / "));
  await pick(reg.getByLabel("1번째 줄 학년"), { label: grades.find((g) => /중3|중학교 3/.test(g)) ?? grades[1] });
  const box = reg.getByRole("group", { name: "지원학교 · 담당" });
  await pick(box.getByLabel("지원학교"), SCH);
  await type(box.getByLabel("담당 선생님"), TEACHER);
  const cls = (await box.getByLabel("학급").locator("option").allTextContents()).filter((t) => t.trim() && !/고르|없음|미정/.test(t));
  console.log("학급 고르기:", cls.join(" / "));
  if (cls[0]) await pick(box.getByLabel("학급"), { label: cls[0] });
  await shot(page, "학생등록창");
  await press(reg.getByRole("button", { name: "등록", exact: true }));
  await expect(reg).toHaveCount(0);
  await expect(row(page, NAME)).toHaveCount(1);
  await reload(page);
  await expect(row(page, NAME), "새로 고친 뒤 학생 줄").toHaveCount(1);
  const [st] = await db`select s.id::text as sid, t.id::text as tid, (select x.school_name from admission.targets x where x.track_id = t.id order by x.sort, x.id limit 1) as target_school, p.teacher_name, p.class_group from people.students s join people.student_tracks t on t.student_id = s.id left join admission.profiles p on p.track_id = t.id where s.name = ${NAME}`;
  S.sid = st.sid; S.tid = st.tid;
  expect([st.target_school, st.teacher_name], "등록 창 값이 DB 에").toEqual([SCH, TEACHER]);
  await shot(page, "생기부목록_학생");
  done("학생 넣기(생기부 목록 → [+ 학생 등록] → 이름·학교·학년·지원학교·담당 선생님·학급 → 등록)", `줄 남음(학년도 ${yr}, 학급 ${st.class_group || "-"})`);

  // 2. 생기부 올리기 → 진단(가짜 AI)
  await press(row(page, NAME).locator('[data-act="record-up"]'));
  const up = dlg(page, `${NAME} 생기부 올리기`);
  const [fc] = await Promise.all([page.waitForEvent("filechooser"), press(up.getByRole("button", { name: "PDF 고르기" }))]);
  await fc.setFiles({ name: "가상입시갑.pdf", mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4 ${NAME} 가상걸음중 ` + "가상 입시 갑 생기부 영어 세특·창체·행특 글. ".repeat(8)) });
  await shot(page, "생기부올리기창");
  await press(up.getByRole("button", { name: "올리기", exact: true }));
  await expect(up).toHaveCount(0, { timeout: 30_000 });
  await expect.poll(async () => (await db`select count(*)::int as n from admission.record_files where student_id = ${S.sid} and parsed_text is not null`)[0].n, { timeout: 120_000 }).toBeGreaterThan(0);
  console.log("올린 뒤 주소:", page.url());
  let upNote = "";
  if (!/\/record$/.test(page.url())) { await press(top(page, "생기부")); await idle(page); }
  const dg = row(page, NAME).locator('[data-act="record-diag"]');
  if (!await dg.isVisible().catch(() => false)) { await page.waitForTimeout(8_000); if (!await dg.isVisible()) { await reload(page); upNote = "목록 [진단하기]가 새로 고친 뒤에야 보임 · "; } }
  await press(dg);
  await expect.poll(async () => (await db`select count(*)::int as n from admission.diagnoses where student_id = ${S.sid} and status = 'active'`)[0].n, { timeout: 180_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(3_000);
  await shot(page, "진단중_또는_끝");
  await reload(page);
  if (!/\/record$/.test(page.url())) { await press(top(page, "생기부")); await idle(page); }
  const [d1] = await db`select total::float8 as t, extracted_json as b from admission.diagnoses where student_id = ${S.sid} and status = 'active' order by id desc limit 1`;
  console.log("AI 근거:", JSON.stringify(d1.b));
  const h1 = hand(d1.b as J);
  expect(d1.t, "AI 진단 점수 = 손 계산").toBe(h1);
  await expect(row(page, NAME), "새로 고친 뒤 목록 점수").toContainText(String(h1));
  await shot(page, "진단끝_목록점수");
  done("생기부 올리기(창 → PDF 고르기 → 올리기) → 목록 [진단하기]", `점수 ${h1} 남음 · 손 계산 ${h1}`, `${upNote}올리기와 진단이 두 번`);

  // 3. 점수 넣기(손 채점): 학생 줄 누름 → 생기부 진단 화면 → 영어 2-1 B · 3-2 C · 미인정 결석 1 · 지각 5 → 점수 저장
  await press(row(page, NAME).locator("td").first());
  await idle(page);
  console.log("학생 화면 주소:", page.url());
  const form = page.getByLabel("점수 넣기");
  await expect(form).toBeVisible();
  await pick(form.getByLabel("영어 2학년 1학기"), "B");
  await pick(form.getByLabel("영어 3학년 2학기"), "C");
  await type(form.getByLabel("미인정 결석"), "1");
  await type(form.getByLabel("미인정 지각"), "5");
  await shot(page, "점수넣기_입력");
  await press(page.getByRole("button", { name: "점수 저장" }));
  await expect(page.locator("#toasts")).toContainText("점수를 저장했습니다");
  const [d2] = await db`select total::float8 as t, extracted_json as b from admission.diagnoses where student_id = ${S.sid} and status = 'active' order by id desc limit 1`;
  const h2 = hand(d2.b as J);
  console.log("손 채점 근거:", JSON.stringify(d2.b), "DB", d2.t, "손", h2);
  expect(d2.t, "손 채점 점수 = 손 계산").toBe(h2);
  await reload(page);
  await expect(page.getByLabel("지금 점수"), "새로 고친 뒤 지금 점수").toContainText(String(h2));
  await expect(page.getByLabel("점수 넣기").getByLabel("영어 2학년 1학기"), "새로 고친 뒤 칸").toHaveValue("B");
  await expect(page.getByLabel("점수 넣기").getByLabel("미인정 지각")).toHaveValue("5");
  await shot(page, "점수넣기_저장뒤");
  done("점수 넣기(학생 → 점수 넣기 칸 4개 → 점수 저장)", `점수 ${h2} 남음 · 손 계산 ${h2}`);

  // 4. 학생 링크로 자소서 쓰기: 지원·합격 → [링크 복사] → 학생이 그 주소로 열어 쓰기·저장 → 새로 고침
  await press(top(page, "지원·합격"));
  await idle(page);
  await press(row(page, NAME).getByRole("button", { name: `${NAME} 링크 복사` }));
  await expect.poll(copied).toContain("?student=");
  const url = await copied();
  await prepare(sp);
    await sp.goto(url);
  await idle(sp);
  await shot(sp, "학생링크_첫화면");
  await sp.getByRole("button", { name: "본인 자소서 쓰기" }).click();
  await sp.getByLabel("자소서 글").fill(TXT);
  await sp.getByRole("button", { name: "저장", exact: true }).click();
  await dlg(sp, "자소서 저장").getByRole("button", { name: "저장" }).click();
  await expect(sp.locator(".ps-top .savest")).toHaveText("저장됨");
  await sp.reload();
  await idle(sp);
  await sp.getByRole("button", { name: "본인 자소서 쓰기" }).click();
  await expect(sp.getByLabel("자소서 글"), "새로 고친 뒤 학생 글").toHaveValue(TXT);
  await shot(sp, "학생링크_자소서저장");
  done("학생 링크(선생님: 지원·합격 → 링크 복사 / 학생: 본인 자소서 쓰기 → 쓰기 → 저장하기 → 저장)", "학생 글 남음", "누른 수는 선생님 쪽만 셈(학생 4번)");

  // 5. 첨삭: 선생님 자소서 → 학생 → 첨삭 탭 → 문장 고르기 → 색·메모 달기 → 학생 화면에 보임
  await press(top(page, "자소서"));
  await idle(page);
  await press(row(page, NAME).locator("td").first());
  await idle(page);
  const ta = page.getByRole("textbox", { name: "자소서 글" });
  await expect(ta, "선생님 편집창에 학생 글").toHaveValue(TXT);
  await press(page.getByRole("tab", { name: /문장 표시/ }));
  await ta.evaluate((el: HTMLTextAreaElement) => { const s = el.value.indexOf("영어 신문"); el.focus(); el.setSelectionRange(s, s + 5); el.dispatchEvent(new Event("mouseup", { bubbles: true })); });
  await press(page.getByRole("button", { name: "색·메모 달기" }));
  const ad = dlg(page, "첨삭 달기");
  await type(ad.getByLabel("메모(2,000자까지)"), "가상 첨삭: 요약한 기사 하나를 예로 드세요");
  await shot(page, "첨삭달기창");
  await press(ad.getByRole("button", { name: "저장" }));
  await expect(page.locator(".toast").last()).toContainText("첨삭을 달았습니다.");
  await reload(page);
  await press(page.getByRole("tab", { name: /문장 표시/ }));
  await expect(page.locator("body"), "새로 고친 뒤 선생님 화면 첨삭").toContainText("가상 첨삭: 요약한 기사 하나를 예로 드세요");
  await shot(page, "첨삭_선생님");
  await sp.reload();
  await idle(sp);
  await sp.getByRole("button", { name: "본인 자소서 쓰기" }).click();
  await sp.getByRole("tab", { name: /문장 표시/ }).click();
  await expect(sp.locator(".ps-side")).toContainText("가상 첨삭: 요약한 기사 하나를 예로 드세요");
  await expect(sp.locator("mark.ps-mk")).toContainText("영어 신문");
  await shot(sp, "첨삭_학생에게보임");
  done("첨삭(자소서 → 학생 → 첨삭 탭 → 문장 고르기 → 색·메모 달기 → 메모 → 저장)", "첨삭 남음 · 학생 화면에 보임");

  // 6. 면접 예상질문(가짜 AI): 면접 → 학생 → 종류 탭 → 만들기 → 확인
  await press(top(page, "면접"));
  await idle(page);
  await shot(page, "면접목록");
  await press(row(page, NAME).locator("td").first());
  await idle(page);
  const kinds = page.getByRole("tablist", { name: "예상질문 종류" });
  await expect(kinds.getByRole("tab").first()).toBeVisible();
  const kt = await kinds.getByRole("tab").allTextContents();
  const ivNote = (await page.getByRole("status").allTextContents()).filter((t) => t.trim()).join(" ");
  console.log("예상질문 종류:", kt.join(" / "));
  await press(kinds.getByRole("tab", { name: /생기부로 만든/ })); // 자소서 기반은 최종 제출 뒤에만(화면 안내)
  await press(page.getByRole("button", { name: "질문 만들기", exact: true }));
  await press(page.getByRole("dialog").getByRole("button", { name: "만들기" }));
  await expect(page.getByText("가상 AI 면접 질문 1").first()).toBeVisible({ timeout: 90_000 });
  await reload(page);
  await expect(page.getByText("가상 AI 면접 질문 1").first(), "새로 고친 뒤 질문").toBeVisible();
  await shot(page, "예상질문");
  done("예상질문 만들기(면접 → 학생 → 생기부 기반 → 만들기 → 확인)", "질문 남음", `처음 열린 탭 = 자소서 기반 · 안내: ${ivNote}`);

  // 7. 모의면접 일정: 면접 › 모의면접 일정 → + 날짜 추가 → 칸에 학생
  await press(top(page, "면접"));
  await idle(page);
  const side = page.getByRole("link", { name: /모의면접/ }).first();
  if (await side.isVisible().catch(() => false)) await press(side); else { clicks++; await page.goto(`/#/${WS}/interview/mock`); }
  await idle(page);
  await press(page.locator(".head").getByRole("button", { name: "+ 날짜 추가" }));
  const dd = dlg(page, "모의면접 날짜 추가");
  await type(dd.getByLabel("날짜", { exact: true }), `${Number(yr) - 1}-10-05`);
  await type(dd.getByLabel("시작", { exact: true }), "09:00");
  await type(dd.getByLabel("끝", { exact: true }), "10:00");
  await type(dd.getByLabel("면접관"), "가상면접관1");
  await press(dd.getByRole("button", { name: "저장" }));
  await expect(dd).toHaveCount(0);
  const cell = page.getByLabel(/09:00 가상면접관1 학생$/);
  await expect.poll(async () => (await cell.locator("option").allTextContents()).join(" / ")).toContain(NAME);
  const opt = (await cell.locator("option").allTextContents()).find((t) => t.startsWith(NAME))!;
  await pick(cell, { label: opt });
  await expect.poll(async () => (await db`select count(*)::int as n from admission.mock_interview_slots where student_id = ${S.sid}`)[0].n).toBe(1);
  await reload(page);
  await expect(page.getByLabel(/09:00 가상면접관1 학생$/).locator("option:checked"), "새로 고친 뒤 칸의 학생").toHaveText(opt);
  await shot(page, "모의면접");
  done("모의면접 일정(면접 → 모의면접 일정 → + 날짜 추가 → 저장 → 칸에 학생)", "칸 학생 남음");

  // 8. 지원·합격: 서류 전형 합 → 최종 합격 합
  await press(top(page, "지원·합격"));
  await idle(page);
  for (const k of ["서류 전형 합불", "최종 합격 합불"]) {
    await pick(page.getByLabel(new RegExp(`${NAME}.* ${k}$`)), "합");
    await expect(page.locator(".head")).toContainText("저장됨");
  }
  await reload(page);
  for (const k of ["서류 전형 합불", "최종 합격 합불"]) await expect(page.getByLabel(new RegExp(`${NAME}.* ${k}$`)), `새로 고친 뒤 ${k}`).toHaveValue("합");
  await shot(page, "지원합격");
  done("지원·합격(서류 전형 → 최종 합격)", "합불 둘 남음");
  await tc.close(); await sc.close();
});

test("학생 화면 탭 날짜는 한국 날짜: 한국 아침 8시 30분(UTC 전날 23시 30분)에 한 진단이 '12.22'로(전에는 '12.21')", async ({ browser }) => {
  await db`update admission.diagnoses set created_at = '2026-12-21T23:30:00Z'::timestamptz + (id % 1000) * interval '1 second' where student_id = ${S.sid}`;
  const c = await browser.newContext({ baseURL: WEB, viewport: { width: 1707, height: 960 }, locale: "ko-KR", timezoneId: "Asia/Seoul" });
  const page = await c.newPage();
  await prepare(page);
  await page.goto("/");
  await expect(page.getByRole("button", { name: /Google 계정으로 로그인/ })).toBeVisible({ timeout: 60_000 });
  await loginAs(page, "wa-adm@test.kr", "가상입시쌤");
  await page.goto(`/#/${WS}/record/${S.sid}`);
  await idle(page);
  await expect(page.getByText("진단 12.22", { exact: true }), "생기부 탭 = 한국 날짜").toBeVisible();
  await expect(page.getByLabel("점수 기록"), "점수 기록도 같은 날").toContainText("2026-12-22 (화)");
  await shot(page, "탭날짜_한국날짜");
  await c.close();
});

test("걸음 표 출력", () => {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/steps.json`, JSON.stringify(steps, null, 1));
  console.log(["| 걸음 | 누름 | 글자 칸 | 새로 고친 뒤 | 메모 |", "|---|---|---|---|---|", ...steps.map((s) => `| ${s.step} | ${s.clicks} | ${s.typed} | ${s.kept} | ${s.note} |`)].join("\n"));
});
