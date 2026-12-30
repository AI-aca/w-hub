// 작업공간 B 걷기 3 입시(외고·국제고) — 앞 걷기 둘이 걷지 않은 곳: 문자 복사 · 공통과제 · 반려 · 인쇄(인쇄 모양까지), 선생님 일 차례로(PC 1707).
//   [문자 복사](지원·합격 목록) → 그 글의 링크로 학생이 들어옴 → 학생 공통과제 답 저장 · 인쇄 → 자소서 최종 제출
//   → 면접 목록 '공통과제 답' 칸 · 학생 면접 화면 공통과제 답 카드 → 자소서 기반 예상질문 → 인쇄 → 자소서 보기 인쇄
//   → 관리 [다시 고치게 돌려주기] → 학생 칸이 다시 열림 → 다시 최종 제출 → 학생 자소서 인쇄.
//   인쇄는 인쇄 창을 열지 않고(window.print 바꿔 둠) 인쇄 모양(print 매체)에서 종이만 찍히는지 보고 사진을 남긴다.
//   자료는 모두 가상(이름 · 학교). 입시 영역 · 가짜 AI 키 · 지시문은 이 시험 DB 에만 넣고 끝에 지운다. 사진은 작업공간 이름을 가린다.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { expect as baseExpect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { auditPrint } from "./print_audit";
import { testDb } from "./test_db";
import { API, SIGN, WEB } from "./urls";

const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000 });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/wsb_adm_walk3`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const db = testDb({ max: 1 });
type J = Record<string, any>; // deno-lint-ignore no-explicit-any
const S: J = {};
const WS = "yonsei", NAME = "가상걷셋", SCH = "가상걸음셋국제고", Q1 = "가상 지원 동기";
const ADM = "wa3-adm@test.kr";
const PROMPTS: Record<string, string> = { pdf: "PDF 지시문", common: "공통 지시문", area1: "<<A1>>", iq_ps: "<<IQ>>", iq_record: "<<IQ>>", essay_help: "<<ESSAY>>", essay_check: "<<ESSAY>>" };
const TXT = "가상 학생이 쓴 지원 동기 글입니다. 국제 토론 동아리에서 사회자를 맡았습니다.";
const TXT2 = "가상 학생이 반려 뒤 고쳐 쓴 지원 동기 글입니다.";
const ASG = "가상 학생 공통과제 답입니다.";

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = (await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: WS, ...body } })).json()) as J;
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
const type = async (l: Locator, v: string) => { typed++; await l.fill(v); };
const done = (step: string, kept = "-", note = "") => { steps.push({ step, clicks, typed, kept, note }); console.log(`[걸음] ${step} | ${clicks} | ${typed} | ${kept} | ${note}`); clicks = 0; typed = 0; writeFileSync(`${OUT}/steps.json`, JSON.stringify(steps, null, 1)); };
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 30_000 });
const top = (page: Page, name: string) => page.locator(".top .menu").getByRole("link", { name, exact: true });
const row = (page: Page, who: string) => page.locator(".content table.t tbody tr").filter({ has: page.getByText(who, { exact: true }) });
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });
const flat = async (l: Locator) => (await l.innerText()).replace(/\s+/g, " ").trim();
// 사진에서 작업공간 이름을 가림(위 띠 · 종이 머리 · 종이 꼬리 오른쪽)
const maskWs = (page: Page) => page.addStyleTag({ content: ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}.chip.wsname{font-size:0}.chip.wsname::after{font-size:12px;content:'작업공간 B'}.paper-org:not(:empty),.paper-f span:last-child:not(:empty){font-size:0!important}.paper-org:not(:empty)::after,.paper-f span:last-child:not(:empty)::after{font-size:11px;content:'작업공간 B'}" });
async function shot(page: Page, name: string, full = false) { mkdirSync(OUT, { recursive: true }); await maskWs(page); await page.mouse.move(1, 1); await page.waitForTimeout(300); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full }); }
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
/** [인쇄]·[인쇄] → 인쇄 종이 → 인쇄 모양(print 매체)에서 종이 밖은 안 찍힘 · 사진 → 인쇄 끝. 돌려줌 = 종이 글 */
async function printShot(page: Page, btn: Locator, name: string, want: string[]): Promise<string> {
  await page.evaluate(() => { const w = window as unknown as { __pt: string[] }; w.__pt = []; window.print = () => { w.__pt.push(document.title); }; });
  await press(btn);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __pt: string[] }).__pt.length), { timeout: 20_000 }).toBe(1);
  const pp = page.locator("#paper-print .paper").first();
  for (const t of want) await expect(pp).toContainText(t);
  const txt = await pp.evaluate((e) => (e.textContent ?? "").replace(/\s+/g, " ").trim());
  expect(txt, "종이에 소수 꼬리 · 빈 값 글자 없음").not.toMatch(/\d\.\d{5,}|undefined|NaN|\bnull\b/);
  await page.emulateMedia({ media: "print" });
  expect(await page.evaluate(() => [...document.body.children].filter((e) => e.id !== "paper-print" && e.getBoundingClientRect().height > 0).map((e) => e.tagName + "." + e.className)), "인쇄 모양: 종이 밖 화면은 안 찍힘").toEqual([]);
  await shot(page, name, true);
  await page.emulateMedia({ media: null });
  await auditPrint(page, `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/print_all`, `B_${name.replace(/^\d+b?_/, "").replace(/_인쇄모양$/, "")}`); // 인쇄물 점검(A4 미리보기)
  await page.evaluate(() => dispatchEvent(new Event("afterprint")));
  await expect(page.locator("#paper-print")).toHaveCount(0);
  return txt;
}
const ctxOpt = { baseURL: WEB, viewport: { width: 1707, height: 960 }, locale: "ko-KR", timezoneId: "Asia/Seoul" };

test("준비: 입시 관리 계정 · 지원학교 문항 하나 · 지원학교를 정한 학생 하나 · 공통과제 하나", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  await token(request, ADM, "가상입시관리셋");
  await call(request, "userSave", { email: ADM, name: "가상입시관리셋", status: "approved", memberships: [
    { workspace_id: WS, area: "admission", role: "admin", center_ids: null }, { workspace_id: WS, area: "students", role: "admin", center_ids: null }] });
  await call(request, "admEssaySchoolSave", { school_name: SCH, school_year: null, include_spaces: true, questions: [{ label: Q1, content: "가상 지원 동기 문항입니다.", limit_chars: 800, details: [] }] });
  const cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === WS)!.id;
  const y = new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric", month: "numeric" }).formatToParts(new Date());
  const yr = Number(y.find((x) => x.type === "year")!.value), mo = Number(y.find((x) => x.type === "month")!.value);
  S.ay = (mo >= 3 ? yr : yr - 1) + 2;
  const b = await call(request, "studentBulkSave", { sci: true, school_year: S.ay, adm_work: "manage", rows: [{ key: "1", name: NAME, school_name: "가상걷셋중", center_id: cid, adm: { target_school: SCH } }] });
  expect((b.results as J[])[0].result).toBe("saved");
  const [t] = await db`select t.id::text as tid, s.id::text as sid from people.student_tracks t join people.students s on s.id = t.student_id where s.name = ${NAME}`;
  Object.assign(S, t);
  await call(request, "admAsgSave", { school_year: S.ay, sig: "", items: [{ label: "공통과제 1", content: "가상 공통과제 하나: 지원 학교에서 하고 싶은 일을 쓰세요." }] });
});

test("(나-3) 문자 복사 → 학생 링크 · 공통과제 · 최종 제출 · 반려 · 인쇄(관리 계정, 1707)", async ({ browser }) => {
  test.setTimeout(900_000);
  const tc = await browser.newContext(ctxOpt), sc = await browser.newContext(ctxOpt);
  const page = await tc.newPage(), sp = await sc.newPage();
  for (const p of [page, sp]) p.on("response", async (r) => { if (r.status() >= 400) console.log("HTTP", r.status(), (r.request().postData() ?? "").replace(/"token":"[^"]+"/, "").slice(0, 160), (await r.text().catch(() => "")).slice(0, 160)); });
  const copied = async () => (await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied)).at(-1) ?? "";
  await teacher(page, ADM, "가상입시관리셋");
  await maskWs(page);

  // 1. 지원·합격 목록 → 그 학생 줄 [문자 복사] → 문자 글(이름 · 링크)
  await press(top(page, "지원·합격"));
  await idle(page);
  await expect(row(page, NAME)).toHaveCount(1);
  await shot(page, "01_지원합격_목록");
  await press(row(page, NAME).getByRole("button", { name: new RegExp(`${NAME}.*문자에 붙일 글 복사`) }));
  await expect(page.locator("#toasts")).toContainText("문자 글과 링크를 복사했습니다.");
  await expect.poll(copied).toContain("?student=");
  const sms = await copied();
  S.smsLines = sms.split("\n").length;
  expect(sms, "문자 글에 학생 이름").toContain(`${NAME} 학생의 링크`);
  expect(sms, "문자 글에 빈 값 글자 없음").not.toMatch(/undefined|null|NaN|\[\]/);
  const link = sms.match(/링크 주소 - (\S+)/)?.[1] ?? "";
  expect(link, "링크 주소 줄").toMatch(/\?student=[A-Za-z0-9_-]{24}$/);
  S.smsHead = sms.split("\n")[0].replace(/[^\s[\]·]/g, "x"); // 첫 줄 꼴만(작업공간 이름 글자는 남기지 않음)
  await shot(page, "02_문자복사_알림");
  done("1. 지원·합격 → 학생 줄 [문자 복사]", "-", `문자 ${S.smsLines}줄 · 첫 줄 꼴 ${S.smsHead}`);

  // 2. 학생: 문자 글의 링크로 들어옴 → 자기 이름 · 공통과제 연습 → 답 저장 → [인쇄]
  await prepare(sp);
  await sp.goto(link);
  await idle(sp);
  await expect(sp.locator("body")).toContainText(NAME);
  await shot(sp, "03_학생_링크_첫화면");
  await sp.getByRole("navigation", { name: "학생 메뉴" }).getByRole("button", { name: "과제 및 예상질문 연습" }).click();
  const card = sp.getByLabel("내 과제 및 예상질문 연습");
  await expect(card).toBeVisible();
  S.stuCard = await flat(card);
  await card.getByRole("button", { name: "연습하기" }).first().click();
  await expect(sp.getByRole("heading", { name: /공통과제 연습/ })).toBeVisible();
  await expect(sp.locator("body")).toContainText("가상 공통과제 하나");
  await sp.getByLabel("공통과제 1 내 답").fill(ASG);
  await sp.getByRole("button", { name: "답 저장" }).click();
  await expect.poll(async () => (await db`select answer from admission.assignment_answers where track_id = ${S.tid}`).map((r) => r.answer)).toEqual([ASG]);
  await sp.reload(); await idle(sp);
  await sp.getByRole("navigation", { name: "학생 메뉴" }).getByRole("button", { name: "과제 및 예상질문 연습" }).click();
  await sp.getByLabel("내 과제 및 예상질문 연습").getByRole("button", { name: "연습하기" }).first().click();
  await expect(sp.getByLabel("공통과제 1 내 답"), "새로 고친 뒤 답").toHaveValue(ASG);
  await shot(sp, "04_학생_공통과제_답");
  S.asgPaper = await printShot(sp, sp.getByRole("button", { name: "인쇄", exact: true }), "05_학생_공통과제_인쇄모양", ["공통과제", NAME, ASG]);
  await sp.getByRole("button", { name: "← 닫기" }).click();
  done("2. 학생: 문자의 링크 → 과제 및 예상질문 연습 → 공통과제 답 저장 → 인쇄·PDF", "답 남음", `학생 카드: ${String(S.stuCard).slice(0, 80)}`);

  // 3. 학생: 자소서 쓰기 → 저장 → 최종 제출(경고 둘)
  await sp.getByRole("navigation", { name: "학생 메뉴" }).getByRole("button", { name: "자소서" }).click();
  await sp.getByRole("button", { name: "본인 자소서 쓰기" }).click();
  await sp.getByLabel("자소서 글").fill(TXT);
  await sp.getByRole("button", { name: "저장", exact: true }).click();
  await dlg(sp, "자소서 저장").getByRole("button", { name: "저장" }).click();
  await expect(sp.locator(".ps-top .savest")).toHaveText("저장됨");
  await sp.getByRole("button", { name: "모든 문항을 최종본으로 제출하기" }).click();
  await dlg(sp, "최종 제출 — 1차 경고").getByRole("button", { name: "진행" }).click();
  await dlg(sp, "최종 제출 — 최종 경고").getByRole("button", { name: "최종 제출" }).click();
  await expect(sp.locator("body")).toContainText("최종 제출 완료");
  done("3. 학생: 자소서 쓰기 · 저장 · 최종 제출", "최종 제출 남음");

  // 4. 선생님 면접 목록 '공통과제 답' 칸 → 학생 면접 화면 공통과제 답 카드 → 자소서 기반 질문 만들기 → [인쇄]
  await press(top(page, "면접"));
  await idle(page);
  await expect(row(page, NAME)).not.toContainText("…", { timeout: 30_000 });
  await expect(row(page, NAME).locator("[data-act=asg-count]"), "공통과제 답 칸 = 답 1/1").toHaveText("답 1/1");
  S.ivRow = await flat(row(page, NAME));
  await shot(page, "06_면접목록_공통과제답");
  await press(row(page, NAME).locator("td").first());
  await idle(page);
  const ac = page.getByLabel("공통과제 답");
  await expect(ac).toContainText("1/1 답함");
  await press(ac.locator("summary"));
  await expect(ac).toContainText(ASG);
  const kinds = page.getByRole("tablist", { name: "예상질문 종류" });
  await press(kinds.getByRole("tab", { name: /자소서로 만든/ }));
  await press(page.getByRole("button", { name: "질문 만들기", exact: true }).first());
  await press(page.getByRole("dialog").getByRole("button", { name: "만들기" }));
  await expect(page.getByText("가상 AI 면접 질문 1").first()).toBeVisible({ timeout: 90_000 });
  await shot(page, "07_면접_공통과제카드_질문");
  S.ivPaper = await printShot(page, page.getByRole("button", { name: "인쇄", exact: true }).first(), "08_면접_예상질문_인쇄모양", ["가상 AI 면접 질문 1", NAME]);
  done("4. 면접 목록(공통과제 답 1/1) → 학생 → 공통과제 답 카드 → 자소서 기반 질문 만들기 → 인쇄·PDF", "질문 남음");

  // 5. 자소서 보기 → [인쇄]
  await page.goto(`/#/${WS}/essay/${S.sid}/${S.tid}/view`);
  await idle(page);
  await expect(page.locator(".content")).toContainText(TXT);
  await shot(page, "09_자소서보기");
  S.evPaper = await printShot(page, page.locator(".head").getByRole("button", { name: "인쇄", exact: true }), "10_자소서보기_인쇄모양", ["자기소개서", NAME, TXT, SCH]);
  done("5. 자소서 보기 → 인쇄·PDF", "-");

  // 6. 관리: 첨삭 화면 [다시 고치게 돌려주기] → 작성중 → 학생 칸이 다시 열림 → 고쳐 쓰고 다시 최종 제출
  await page.goto(`/#/${WS}/essay/${S.sid}/${S.tid}`);
  await idle(page);
  S.headBefore = await flat(page.locator(".head"));
  await press(page.getByRole("button", { name: /다시 고치게 돌려주기/ }));
  const rj = dlg(page, "다시 고치게 돌려주기");
  await expect(rj).toBeVisible();
  S.rejectAsk = await flat(rj);
  await shot(page, "11_반려_묻기");
  await press(rj.getByRole("button", { name: "돌려주기", exact: true }));
  await expect(page.locator(".head")).toContainText("작성중");
  await page.reload(); await idle(page);
  await expect(page.locator(".head"), "새로 고친 뒤 작성중").toContainText("작성중");
  expect((await db`select essay_status from admission.profiles where track_id = ${S.tid}`)[0]?.essay_status).toBe("작성중");
  await shot(page, "12_반려_뒤_작성중");
  await sp.reload(); await idle(sp);
  S.stuAfterReject = await flat(sp.locator("body"));
  await sp.getByRole("button", { name: "본인 자소서 쓰기" }).click();
  await expect(sp.getByLabel("자소서 글"), "반려 뒤 학생 칸 다시 열림").toBeEditable();
  await expect(sp.getByLabel("자소서 글"), "앞 글 그대로").toHaveValue(TXT);
  await shot(sp, "13_학생_반려뒤_쓰기");
  await sp.getByLabel("자소서 글").fill(TXT2);
  await sp.getByRole("button", { name: "저장", exact: true }).click();
  await dlg(sp, "자소서 저장").getByRole("button", { name: "저장" }).click();
  await expect(sp.locator(".ps-top .savest")).toHaveText("저장됨");
  await sp.getByRole("button", { name: "모든 문항을 최종본으로 제출하기" }).click();
  await dlg(sp, "최종 제출 — 1차 경고").getByRole("button", { name: "진행" }).click();
  await dlg(sp, "최종 제출 — 최종 경고").getByRole("button", { name: "최종 제출" }).click();
  await expect(sp.locator("body")).toContainText("최종 제출 완료");
  await page.reload(); await idle(page);
  await expect(page.locator(".head")).toContainText("최종");
  done("6. 관리: 다시 고치게 돌려주기(묻기 → 반려) → 학생 다시 쓰고 최종 제출", "작성중 → 최종제출", `묻는 글: ${S.rejectAsk}`);

  // 7. 학생: 내 자소서 '자소서 보기' [보기] → [인쇄]
  await sp.reload(); await idle(sp);
  await press(sp.getByLabel("내 자소서").getByRole("button", { name: "보기", exact: true }));
  await expect(sp.locator(".adm-ev")).toContainText(TXT2);
  await shot(sp, "14a_학생_자소서보기");
  S.stuEvPaper = await printShot(sp, sp.getByRole("button", { name: "인쇄", exact: true }).first(), "14b_학생_자소서_인쇄모양", ["자기소개서", NAME, TXT2]);
  done("7. 학생: 자소서 보기 → 인쇄·PDF", "-");
  // 종이 글 · 학생 화면 글에는 작업공간 이름이 들어가므로 기록(공개 CI 로그)에 남기지 않고 길이만
  console.log("PAPERS 글자 수", [S.asgPaper, S.ivPaper, S.evPaper, S.stuEvPaper].map((x) => String(x).length).join(" · "));
  await tc.close(); await sc.close();
});
