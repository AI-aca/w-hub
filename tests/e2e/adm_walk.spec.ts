// 입시를 선생님이 하는 일 순서로 화면에서 끝까지(총괄 msg_0e2c7fb7d480 (2)) — 걸음마다 누른 수 · 저장 뒤 새로 고쳐도 값이 남는지.
//   작업공간 A: 학생 고르기 → 생기부 올리기(반영 학기 3-1) → 진단(시험 서버의 가짜 AI) → 결과표 2종 · 점수 근거 · 인쇄 → 예상질문 만들기(가짜 AI)
//               → 자소서 쓰기·저장 → 지원·합격(과학고 1차·2차·최종 합) → 합격 사례에 자동 등록
//   작업공간 B: 학생 고르기 → 생기부 올리기 · 진단(가짜 AI) → 자소서 쓰기·저장 → 면접(모의면접 날짜·칸) → 지원·합격(서류 전형·최종 합격)
//   화면에서 누른 것이 진짜 서버 함수까지 가고, AI·파일 저장소만 시험 서버 안의 가짜(tests/local/fake_ai.ts · fake_storage.ts)가 받는다.
//   누른 수 = 단추·링크·탭·고르기 한 번(글자 넣기·파일 고르기 창은 따로). 새로 고침 확인은 page.reload() 뒤 화면 값.
// 자료는 모두 가상(이름·학교). 입시 영역·AI 키 자리·지시문은 이 시험 DB 에만 넣고 끝에 지운다. 사진은 SHOTS_DIR 아래 adm_walk/.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/adm_walk`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const db = testDb({ max: 1 });
type J = Record<string, unknown>;
const S: Record<string, string | number> = {};
const A = { name: "가상걸음가", school: "가상걸음중학교", sch: "가상걸음과학고" }, B = { name: "가상걸음나", school: "가상걸음중학교" };
/** fake_ai.ts 표지(서버 시험과 같은 글) */
const PROMPTS: Record<string, string> = { pdf: "PDF 지시문", common: "공통 지시문", area1: "<<A1>>", area2: "<<A2>>", area3: "<<A3>>", gate: "<<GATE>>", advice: "ADVICE {{PLAN}} 값={{PAYLOAD}}",
  iq_ps: "<<IQ>>", iq_record: "<<IQ>>", essay_help: "<<ESSAY>>", essay_check: "<<ESSAY>>" };
const PROMPTS_B: Record<string, string> = { pdf: "PDF 지시문", common: "공통 지시문", area1: "<<A1>>" };

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}, ws = "weiz"): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}

test.beforeAll(() => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where area = 'admission'`);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
  const v = (ws: string, p: Record<string, string>) => Object.entries(p).map(([k, c]) => `('${ws}', 'admission', '${k}', 1000, '${c}')`).join(", ");
  sql(`insert into ai.prompts (workspace_id, area, key, version, content) values ${v("weiz", PROMPTS)}, ${v("yonsei", PROMPTS_B)}`);
});
test.afterAll(async () => {
  sql(`delete from ai.prompts where area = 'admission' and version = 1000`);
  sql(`delete from core.settings where key in ('gemini_key', 'gemini_model')`);
  sql(`update core.workspace_areas set ready = false where area = 'admission'`);
  await db.end();
});

// ---- 걸음 기록 ----
interface Step { ws: string; step: string; clicks: number; typed: number; kept: string; note: string }
const steps: Step[] = [];
let clicks = 0, typed = 0;
const press = async (l: Locator) => { clicks++; await l.click(); };
const pick = async (l: Locator, v: string | { label: string } | { index: number }) => { clicks++; await l.selectOption(v as never); };
const type = async (l: Locator, v: string) => { typed++; await l.fill(v); };
const done = (ws: string, step: string, kept = "-", note = "") => { steps.push({ ws, step, clicks, typed, kept, note }); clicks = 0; typed = 0; };
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 20_000 });
const top = (page: Page, name: string) => page.locator(".top .menu").getByRole("link", { name, exact: true });
const row = (page: Page, who: string) => page.locator(".content table.t tbody tr").filter({ has: page.getByText(who, { exact: true }) });
/** 새로 고침(F5) 뒤 다시 그려질 때까지 */
async function reload(page: Page) { await page.reload(); await idle(page); await maskWs(page); }
let n = 0;
async function shot(page: Page, name: string) {
  mkdirSync(OUT, { recursive: true });
  n++;
  await page.mouse.move(1, 1);
  await page.screenshot({ path: `${OUT}/${String(n).padStart(2, "0")}_${name}.png` });
}
/** 사진에 찍히는 작업공간 단추 이름은 가상 이름으로(화면 코드는 그대로) */
function maskWs(page: Page) { return page.addStyleTag({ content: ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}" }); }

test("준비: 선생님 계정(두 작업공간 입시 관리) · 가상 학생 둘(작업공간 A 과학고 지원 · 작업공간 B) · 자소서 문항", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  const cs = (await call(request, "me")).centers as { workspace_id: string; id: number }[];
  const ca = cs.find((c) => c.workspace_id === "weiz")!.id, cb = cs.find((c) => c.workspace_id === "yonsei")!.id;
  await token(request, "walk-t@test.kr", "걸음선생");
  const m = (ws: string, area: string, role: string) => ({ workspace_id: ws, area, role, center_ids: null });
  await call(request, "userSave", { email: "walk-t@test.kr", status: "approved", memberships: [m("weiz", "admission", "admin"), m("weiz", "students", "editor"), m("yonsei", "admission", "admin"), m("yonsei", "students", "editor")] });
  S.A = (await call(request, "studentSave", { name: A.name, center_id: ca, school_name: A.school })).id as string;
  await call(request, "studentTrackSave", { student_id: S.A, school_year: 2028 });
  const t = ((await call(request, "admList")).rows as { student_id: string; track_id: number; ver: number }[]).find((x) => x.student_id === S.A)!;
  S.tA = t.track_id;
  await call(request, "admProfileSave", { track_id: t.track_id, ver: t.ver, target_school: A.sch });
  await call(request, "admEssaySchoolSave", { school_name: A.sch, school_year: "", include_spaces: true, questions: [{ label: "지원 동기", content: "가상 문항: 지원 동기를 쓰세요.", limit_chars: 800, details: [] }] });
  S.B = (await call(request, "studentSave", { name: B.name, center_id: cb, school_name: B.school }, "yonsei")).id as string;
  await call(request, "studentTrackSave", { student_id: S.B, school_year: 2028 }, "yonsei");
});

test("작업공간 A: 학생 고르기 → 생기부 올리기·진단 → 결과표 2종·점수 근거·인쇄 → 예상질문 → 자소서 → 지원·합격 → 합격 사례 자동 등록", async ({ page }) => {
  test.setTimeout(420_000);
  await prepare(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await loginAs(page, "walk-t@test.kr", "걸음선생");
  await page.goto("/#/weiz/home");
  await idle(page);
  await maskWs(page);
  const W = "A";

  // 1. 학생 고르기
  await press(top(page, "생기부"));
  await idle(page);
  await expect(row(page, A.name)).toBeVisible();
  await shot(page, "A_생기부목록");
  done(W, "학생 고르기(홈 → 생기부 목록에서 학생 줄)");

  // 2. 생기부 올리기(반영 학기 3-1) → 진단(가짜 AI)
  const [fc] = await Promise.all([page.waitForEvent("filechooser"), press(row(page, A.name).getByRole("button", { name: "생기부 올리기" }))]);
  await fc.setFiles({ name: "가상걸음.pdf", mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4 가상 걸음 생기부 ${A.name} ${A.school}`) });
  const up = page.getByRole("dialog", { name: `${A.name} 생기부 올리기` });
  await pick(up.getByLabel("반영 학기"), "ALL");
  await shot(page, "A_생기부올리기창");
  await press(up.getByRole("button", { name: "올리고 진단하기" }));
  await expect(up).toHaveCount(0, { timeout: 30_000 });
  await expect(row(page, A.name).getByRole("link", { name: "결과표 · 점수 근거" })).toBeVisible({ timeout: 120_000 });
  const score = (await db`select total::int as t from admission.diagnoses where student_id = ${S.A} and status = 'active' order by id desc limit 1`)[0].t as number;
  await expect(row(page, A.name)).toContainText(String(score));
  await reload(page);
  await expect(row(page, A.name), "새로 고친 뒤 점수").toContainText(String(score));
  await shot(page, "A_진단끝");
  done(W, "생기부 올리기(3-1) → 진단", `점수 ${score} 남음`);

  // 3. 결과표 2종 · 점수 근거 · 인쇄
  await press(row(page, A.name).getByRole("link", { name: "결과표 · 점수 근거" }));
  const rep = page.getByRole("dialog", { name: "진단 결과표" });
  await expect(rep.locator(".dg-ring .c b").first()).toHaveText(String(score));
  await expect(rep.getByRole("tab")).toHaveText(["학부모용", "선생님용", "점수 근거"]);
  for (const t of ["선생님용"]) {
    await press(rep.getByRole("tab", { name: t }));
    await expect(rep.getByRole("tab", { name: t })).toHaveAttribute("aria-selected", "true");
    await expect(rep.locator(".dg-ring .c b").first(), `${t} 점수`).toHaveText(String(score));
  }
  await shot(page, "A_결과표_선생님용");
  await press(rep.getByRole("tab", { name: "점수 근거" }));
  const basis = page.getByRole("dialog", { name: "점수 근거" });
  await expect(basis).toContainText(`${score}점`);
  await shot(page, "A_점수근거");
  await press(basis.getByRole("tab", { name: "학부모용" }));
  await page.evaluate(() => { const w = window as unknown as { __printed: number }; w.__printed = 0; window.print = () => { w.__printed++; }; }); // 새로 고침 뒤라 여기서 바꿔 둠
  await press(rep.getByRole("button", { name: "인쇄" }));
  await press(page.getByRole("dialog", { name: "인쇄" }).getByRole("button", { name: "인쇄" }));
  await expect.poll(() => page.evaluate(() => (window as unknown as { __printed: number }).__printed)).toBe(1);
  await press(rep.getByRole("button", { name: "닫기" }));
  await expect(rep).toHaveCount(0);
  done(W, "결과표(학부모용 → 선생님용) → 점수 근거 → 학부모용 인쇄 → 닫기");

  // 4. 예상질문 만들기(생기부 기반, 가짜 AI)
  await press(top(page, "면접"));
  await idle(page);
  await shot(page, "A_면접목록");
  // 면접 목록을 탭 없이 열면 [영재학교] 탭이 비었고 [과학고] 탭에 학생이 있으니 [과학고] 탭으로 열린다(찾기 시험 A32 — 예전에는 빈 [영재학교] 탭이 [과학고] 탭을 알려 줌)
  await expect(page.locator(".head").getByRole("tab", { name: "과학고" }), "학생이 있는 [과학고] 탭으로 열림").toHaveAttribute("aria-selected", "true");
  await press(row(page, A.name).locator("td").first());
  await idle(page);
  const kinds = page.getByRole("tablist", { name: "예상질문 종류" });
  await press(kinds.getByRole("tab", { name: /생기부 기반/ }));
  await press(page.getByRole("button", { name: "질문 만들기", exact: true }));
  await press(page.getByRole("dialog").getByRole("button", { name: "만들기" }));
  await expect(page.getByText("가상 AI 면접 질문 1").first()).toBeVisible({ timeout: 60_000 });
  await reload(page);
  await expect(page.getByText("가상 AI 면접 질문 1").first(), "새로 고친 뒤 질문").toBeVisible();
  await shot(page, "A_예상질문");
  done(W, "예상질문 만들기(면접 목록 → [과학고] 탭 → 학생 → 생기부 기반 → 만들기 → 확인)", "질문 남음", "면접 목록이 [영재학교] 탭으로 열림 — 빈 목록 글이 '학생을 등록하세요'였던 것을 '위 [과학고] 탭에 1명'으로 고침");

  // 5. 자소서 쓰기·저장
  await press(top(page, "자소서"));
  await idle(page);
  await press(row(page, A.name).locator("td").first());
  await idle(page);
  const TXT = "가상 걸음 학생이 쓴 지원 동기 첫 문단입니다.";
  await type(page.locator("textarea.ps-ta").first(), TXT);
  await press(page.getByRole("button", { name: "저장", exact: true }));
  await press(page.getByRole("dialog", { name: "자소서 저장" }).getByRole("button", { name: "저장", exact: true }));
  await expect(page.locator(".head .savest")).toHaveText("저장됨", { timeout: 15_000 });
  await reload(page);
  await expect(page.locator("textarea.ps-ta").first(), "새로 고친 뒤 자소서 글").toHaveValue(TXT);
  await shot(page, "A_자소서");
  done(W, "자소서 쓰기 → 저장(자소서 목록 → 학생 → 쓰기 → 저장하기 → 확인)", "글 남음");

  // 6. 지원·합격: 과학고 1차·2차·최종 합
  await press(top(page, "지원·합격"));
  await idle(page);
  for (const k of ["과학고 1차 합불", "과학고 2차 합불", "과학고 최종 합불"]) {
    const s = page.getByLabel(new RegExp(`${A.name}.* ${k}$`));
    await pick(s, "합");
    await expect(page.locator(".head")).toContainText("저장됨", { timeout: 15_000 });
  }
  await reload(page);
  for (const k of ["과학고 1차 합불", "과학고 2차 합불", "과학고 최종 합불"]) await expect(page.getByLabel(new RegExp(`${A.name}.* ${k}$`)), `새로 고친 뒤 ${k}`).toHaveValue("합");
  await shot(page, "A_지원합격");
  done(W, "지원·합격(1차 → 2차 → 최종 합)", "합불 셋 남음");

  // 7. 합격 사례 자동 등록 확인
  await page.goto("/#/weiz/record/cases");
  await idle(page);
  clicks++; // 왼쪽 목록 [합격 사례] 한 번(주소로 갔지만 누름으로 셈)
  await expect(row(page, A.name), "자동 등록 줄").toBeVisible({ timeout: 20_000 });
  await shot(page, "A_합격사례");
  done(W, "합격 사례 자동 등록 보기(생기부 › 합격 사례)", "자동 사례 줄 있음");
});

test("작업공간 B: 학생 고르기 → 생기부 올리기·진단 → 자소서 → 면접·모의면접 일정 → 지원·합격", async ({ page }) => {
  test.setTimeout(420_000);
  await prepare(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await loginAs(page, "walk-t@test.kr", "걸음선생");
  await page.goto("/#/yonsei/home");
  await idle(page);
  await maskWs(page);
  const W = "B";

  await press(top(page, "생기부"));
  await idle(page);
  await expect(row(page, B.name)).toBeVisible();
  await shot(page, "B_생기부목록");
  done(W, "학생 고르기(홈 → 생기부 목록에서 학생 줄)");

  // 작업공간 B: 목록 [생기부 올리기] → 창(학기 고르기 없음) → [PDF 고르기] → [올리기](글자로 바꾸기까지) → 목록 [진단하기](관리 권한)
  await press(row(page, B.name).locator('[data-act="record-up"]'));
  const up = page.getByRole("dialog", { name: `${B.name} 생기부 올리기` });
  await expect(up).toBeVisible();
  const [fc] = await Promise.all([page.waitForEvent("filechooser"), press(up.getByRole("button", { name: "PDF 고르기" }))]);
  await fc.setFiles({ name: "가상걸음B.pdf", mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4 ${B.name} ${B.school} ` + "가상 걸음 B 생기부 세특·창체·행특 글. ".repeat(8)) }); // 진단은 바꾼 글자가 100자 이상이어야 함(FO_MIN_TEXT)
  await shot(page, "B_생기부올리기창");
  await press(up.getByRole("button", { name: "올리기", exact: true }));
  await expect(up).toHaveCount(0, { timeout: 30_000 });
  await expect.poll(async () => (await db`select count(*)::int as n from admission.record_files where student_id = ${S.B} and parsed_text is not null`)[0].n, { timeout: 120_000 }).toBeGreaterThan(0);
  // 올린 뒤 화면 → 왼쪽 [생기부] 로 목록에 돌아감. [진단하기]가 저절로 안 보이면 새로 고침이 필요했다고 적는다
  await press(top(page, "생기부"));
  await idle(page);
  const dg = row(page, B.name).locator('[data-act="record-diag"]');
  let upNote = "";
  if (!await dg.isVisible().catch(() => false)) { await page.waitForTimeout(8_000); if (!await dg.isVisible()) { await reload(page); upNote = "목록에 [진단하기]가 새로 고친 뒤에야 보임 · "; } }
  await expect(dg, "글자로 바꾼 뒤 목록 줄에 [진단하기]").toBeVisible({ timeout: 30_000 });
  await press(dg);
  await expect.poll(async () => (await db`select count(*)::int as n from admission.diagnoses where student_id = ${S.B} and status = 'active'`)[0].n, { timeout: 180_000 }).toBeGreaterThan(0);
  await reload(page);
  if (!/\/record$/.test(page.url())) { await press(top(page, "생기부")); await idle(page); }
  const [d] = await db`select total::int as t from admission.diagnoses where student_id = ${S.B} and status = 'active' order by id desc limit 1`;
  await expect(row(page, B.name), "새로 고친 뒤 점수").toContainText(String(d.t));
  await shot(page, "B_진단끝");
  done(W, "생기부 올리기(창 → PDF 고르기 → 올리기) → 목록 [진단하기]", `점수 ${d.t} 남음`, `${upNote}올리기와 진단이 두 번에 나뉨(작업공간 B 는 학기 없음)`);

  await press(top(page, "자소서"));
  await idle(page);
  await press(row(page, B.name).locator("td").first());
  await idle(page);
  const TXT = "가상 걸음 B 학생이 쓴 자기소개 첫 문단입니다.";
  await type(page.locator("textarea.ps-ta").first(), TXT);
  await press(page.getByRole("button", { name: "저장", exact: true }));
  const conf = page.getByRole("dialog", { name: "자소서 저장" });
  if (await conf.isVisible().catch(() => false)) await press(conf.getByRole("button", { name: "저장", exact: true }));
  await expect(page.locator(".head .savest")).toHaveText("저장됨", { timeout: 15_000 });
  await reload(page);
  await expect(page.locator("textarea.ps-ta").first(), "새로 고친 뒤 자소서 글").toHaveValue(TXT);
  await shot(page, "B_자소서");
  done(W, "자소서 쓰기 → 저장", "글 남음");

  await press(top(page, "면접"));
  await idle(page);
  await shot(page, "B_면접목록");
  await page.goto("/#/yonsei/interview/mock");
  clicks++; // 왼쪽 목록 [모의면접 일정]
  await idle(page);
  await press(page.locator(".head").getByRole("button", { name: "+ 날짜 추가" }));
  const dd = page.getByRole("dialog", { name: "모의면접 날짜 추가" });
  await type(dd.getByLabel("날짜", { exact: true }), "2028-10-05");
  await type(dd.getByLabel("시작", { exact: true }), "09:00");
  await type(dd.getByLabel("끝", { exact: true }), "10:00");
  await type(dd.getByLabel("면접관"), "가상면접관1");
  await press(dd.getByRole("button", { name: "저장" }));
  await expect(dd).toHaveCount(0);
  const cell = page.getByLabel(/09:00 가상면접관1 학생$/);
  await expect.poll(async () => (await cell.locator("option").allTextContents()).join(" / "), { timeout: 15_000 }).toContain(B.name);
  const opt = (await cell.locator("option").allTextContents()).find((t) => t.startsWith(B.name));
  expect(opt, "칸 고르기에 학생").toBeTruthy();
  await pick(cell, { label: opt! });
  await expect.poll(async () => (await db`select count(*)::int as n from admission.mock_interview_slots where student_id = ${S.B}`)[0].n).toBe(1);
  await reload(page);
  await expect(page.getByLabel(/09:00 가상면접관1 학생$/).locator("option:checked"), "새로 고친 뒤 칸의 학생").toHaveText(opt!);
  await shot(page, "B_모의면접");
  done(W, "면접 → 모의면접 날짜 추가 → 칸에 학생", "칸 학생 남음");

  await press(top(page, "지원·합격"));
  await idle(page);
  for (const k of ["서류 전형 합불", "최종 합격 합불"]) {
    await pick(page.getByLabel(new RegExp(`${B.name}.* ${k}$`)), "합");
    await expect(page.locator(".head")).toContainText("저장됨", { timeout: 15_000 });
  }
  await reload(page);
  for (const k of ["서류 전형 합불", "최종 합격 합불"]) await expect(page.getByLabel(new RegExp(`${B.name}.* ${k}$`)), `새로 고친 뒤 ${k}`).toHaveValue("합");
  await shot(page, "B_지원합격");
  done(W, "지원·합격(서류 전형 → 최종 합격)", "합불 둘 남음");
});

test("걸음 표 출력", () => {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/steps.json`, JSON.stringify(steps, null, 1));
  console.log(["[걸음]", "| 작업공간 | 걸음 | 누름 | 글자 칸 | 새로 고친 뒤 | 메모 |", "|---|---|---|---|---|---|", ...steps.map((s) => `| ${s.ws} | ${s.step} | ${s.clicks} | ${s.typed} | ${s.kept} | ${s.note} |`)].join("\n"));
});
