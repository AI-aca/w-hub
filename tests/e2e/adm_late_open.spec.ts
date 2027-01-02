// 입시 › 누른 뒤 서버 답을 기다리는 사이 화면을 옮기면, 늦게 온 답이 옮겨 간 화면 위에 창을 띄우지 않는가(할 일 목록 142번의 입시 몫).
//   원본 PDF [보기] · 입학요강 [보기] · 학생 링크의 입학요강 [보기] · 선생님 의견이 겹칠 때 합치는 창 · 생기부 [올리고 진단하기] 와 [진단]의 '반영 학기 확인'. 그 화면에 그대로 있으면 전처럼 뜬다. 함께: 제한 글자 수가 없는 문항의 AI 안내 글.
//   자료는 모두 지어낸 가상 자료. 입시 영역은 이 시험 DB 에서만 켠다.
import { expect as base, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { fakePdf } from "./fake_pdf";
import { prepare, resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API, WEB } from "./urls";

const expect = base.configure({ timeout: 15_000 }), OWNER = "owner@test.kr", TWO = "late-two@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("adm_late_open");
const SCH = "가상늦음과고", Q1 = "가상 동기", Q2 = "가상 제한없음", PDF = "2028_가상늦음과고_요강.pdf", EX = "가상합격늦음", KID = "가상늦음갑", REC = "가상늦음을", TERMS = "반영 학기 확인";
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });
const call = (a: string, b: J = {}, tk = S.owner as string) => apiCall(S.rq, a, b, tk, "weiz");
test.beforeAll(async ({ playwright }) => {
  test.setTimeout(180_000); resetDb(); await db`update core.workspace_areas set ready = true where area in ('admission', 'students')`;
  S.rq = await playwright.request.newContext(); S.owner = await token(S.rq, OWNER, "원장");
  await token(S.rq, TWO, "가상둘째"); await call("userSave", { email: TWO, status: "approved", memberships: ["admission", "students"].map((area) => ({ workspace_id: "weiz", area, role: area === "students" ? "viewer" : "editor", center_ids: null })) });
  S.two = await token(S.rq, TWO, "가상둘째");
  await call("admEssaySchoolSave", { school_name: SCH, school_year: null, include_spaces: true, questions: [[Q1, 500], [Q2, null]].map(([label, limit_chars]) => ({ label, content: "가상 문항 내용입니다.", limit_chars, details: [] })) });
  S.sid = (await call("studentSave", { name: KID, school_name: "가상중학교" })).id; await call("studentTrackSave", { student_id: S.sid, school_year: 2028 });
  const r = ((await call("admList")).rows as J[]).find((x) => x.student_id === S.sid)!; S.tid = r.track_id;
  await call("admProfileSave", { track_id: S.tid, ver: r.ver, track_ver: r.track_ver, target_school: SCH }); S.link = (await call("admLink", { track_id: S.tid })).token;
  await db`insert into admission.materials (workspace_id, kind, school_name, file_name, storage_bucket, storage_path, file_size, created_by) values ('weiz', 'guide', ${SCH}, ${PDF}, 'materials', 'guide/1700000000009_dddddddddddd.pdf', 1000, ${OWNER})`;
  await db`insert into admission.exemplar_files (workspace_id, outcome, display_name, school_name, storage_path, file_size, parse_status, parsed_text, created_by) values ('weiz', 'sci_final', ${EX}, '가상처음중', 'ex/late.pdf', 1000, 'done', '가상 글', ${OWNER})`;
  // 생기부: 1학년 글뿐인데 3-1까지로 올려 둔 파일 하나
  S.rec = (await call("studentSave", { name: REC, school_name: "가상중학교" })).id; await call("studentTrackSave", { student_id: S.rec, school_year: 2028 });
  await db`insert into admission.record_files (student_id, stage, storage_path, file_name, parsed_text, parsed_at, uploaded_by) values (${S.rec}, 'ALL', ${`${S.rec}/late.pdf`}, '가상 모자람.pdf', ${`[1학년] 가상 ${REC} 가상중학교`}, now(), ${OWNER})`;
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });

const go = (p: Page, h: string) => p.evaluate((x) => { location.hash = x; }, h), dialogs = (p: Page) => p.getByRole("dialog"), toasts = (p: Page) => p.locator("#toasts"), main = (p: Page) => p.locator("main.main");
/** action 의 답을 붙잡음. fake = 서버에 보내지 않고 이 답을 줌 */
async function hold(p: Page, action: string, fake?: J): Promise<{ free: () => void; sent: () => number }> {
  let free = () => {}, n = 0; const gate = new Promise<void>((ok) => { free = ok; });
  await p.route(API, async (r) => {
    if ((r.request().postDataJSON() as J | null)?.action !== action) return r.fallback();
    n++; if (fake) { await gate; return r.fulfill({ json: fake }); } const res = await r.fetch(); await gate; return r.fulfill({ response: res });
  });
  return { free: () => free(), sent: () => n };
}
const URL = { ok: true, url: `${WEB}/__fake_pdf/late.pdf`, seconds: 600 };
const pdfs = (p: Page) => p.context().route(`${WEB}/__fake_pdf/**`, (r) => r.fulfill({ status: 200, contentType: "application/pdf", body: fakePdf(1), headers: { "access-control-allow-origin": "*" } }));
/** 누른 뒤: 답을 놓아도 창 · 알림이 없음 */
async function quiet(p: Page, h: { free: () => void }): Promise<void> { h.free(); await p.waitForTimeout(1200); await expect(dialogs(p)).toHaveCount(0); await expect(toasts(p)).toBeEmpty(); }

for (const [ko, at, btn, act, title] of [["합격 사례 올리기 › 보관된 원본 [보기]", "record/exemplars", new RegExp(`${EX}.*생기부 보기`), "admExFileUrl", "합격한 학생 생기부 원본"], ["입학요강 [보기]", "apply/materials", `${PDF} 보기`, "admMatUrl", PDF]] as [string, string, string | RegExp, string, string][]) {
  test(`${ko}: 주소를 기다리는 사이 다른 메뉴로 가면 창이 뜨지 않음 · 그대로 있으면 뜸`, async ({ page: p }) => {
    await pdfs(p); await openAs(p, OWNER, `/#/weiz/${at}`, 60_000); const b = p.getByRole("button", { name: btn });
    let h = await hold(p, act, URL); await b.click(); await expect.poll(h.sent).toBe(1); await go(p, "#/weiz/students"); await expect(main(p)).toContainText(KID);
    h.free(); await p.waitForTimeout(1200); await shot(p, act); await quiet(p, h); await p.unrouteAll({ behavior: "ignoreErrors" });
    h = await hold(p, act, URL); await go(p, `#/weiz/${at}`); await b.click(); await expect.poll(h.sent).toBe(1); h.free(); await expect(p.getByRole("dialog", { name: new RegExp(title.replace(/[.]/g, "\\.")) })).toBeVisible();
  });
}

test("학생 링크 › 입학요강 [보기]: 기다리는 사이 [사용안내]로 가면 창이 뜨지 않음 · 그대로 있으면 뜸", async ({ page: p }) => {
  await pdfs(p); await prepare(p); await p.goto(`/?student=${encodeURIComponent(S.link)}`); const nav = (n: string) => p.getByRole("navigation", { name: "학생 메뉴" }).getByRole("button", { name: n, exact: true }), b = p.getByRole("button", { name: `${PDF} 보기` });
  await nav("입학요강").click(); let h = await hold(p, "stuMatUrl", URL); await b.click(); await expect.poll(h.sent).toBe(1); await nav("사용안내").click(); await expect(p.getByRole("heading", { name: "학생 시스템 이용 매뉴얼" })).toBeVisible();
  h.free(); await p.waitForTimeout(1200); await shot(p, "stuMatUrl"); await quiet(p, h); await p.unrouteAll({ behavior: "ignoreErrors" });
  h = await hold(p, "stuMatUrl", URL); await nav("입학요강").click(); await b.click(); await expect.poll(h.sent).toBe(1); h.free(); await expect(p.getByRole("dialog", { name: PDF })).toBeVisible();
});

test("자소서 선생님 의견이 겹침: 저장 답을 기다리는 사이 다른 메뉴로 가면 합치는 창이 뜨지 않고 저장하지 않았다고 알림 · 먼저 쓴 분의 글은 그대로", async ({ page: p }) => {
  const url = `#/weiz/essay/${S.sid}/${S.tid}`, fb = p.getByRole("textbox", { name: "문항별 선생님 의견" }), kept = async () => (await db`select feedback from admission.essay_feedback where track_id = ${S.tid} and question_label = ${Q1}`)[0]?.feedback;
  await openAs(p, OWNER, `/${url}`, 60_000); await fb.fill("가상 나중 의견");
  const g = await call("admEssayGet", { track_id: S.tid }, S.two); await call("admEssaySave", { track_id: S.tid, base: g.base, items: [], feedback: [{ school: SCH, label: Q1, feedback: "가상 먼저 의견", ver: 0 }] }, S.two);
  const h = await hold(p, "admEssaySave"), send = async () => { await p.locator(".head").getByRole("button", { name: "저장", exact: true }).click(); await p.getByRole("dialog", { name: "자소서 저장" }).getByRole("button", { name: "저장" }).click(); };
  await send(); await expect.poll(h.sent).toBe(1); await go(p, "#/weiz/students");
  const leave = dialogs(p).getByRole("button", { name: /옮기기|나가기|버리기/ }); await expect(leave.or(main(p).getByText(KID)).first()).toBeVisible(); if (await leave.count()) await leave.first().click(); // 쓰던 글이 있다고 묻는 창
  await expect(main(p)).toContainText(KID); h.free(); await p.waitForTimeout(1500); await shot(p, "의견겹침");
  await expect(p.getByRole("dialog", { name: "다른 분이 먼저 저장했습니다" })).toHaveCount(0); await expect(toasts(p)).toContainText("저장하지 않았습니다"); expect(await kept()).toBe("가상 먼저 의견");
});

const files = async () => Number((await db`select count(*) as n from admission.record_files where student_id = ${S.rec}`)[0]?.n), jobs = async () => Number((await db`select count(*) as n from core.jobs`)[0]?.n);
/** 시험 서버에는 AI 키가 없다 — 학생 자료의 AI 잠금만 풀어 단추를 연다(AI 는 부르지 않음) */
const aiOn = (p: Page) => p.route(API, async (r) => { if ((r.request().postDataJSON() as J | null)?.action !== "admStudent") return r.fallback(); const res = await r.fetch(); return r.fulfill({ response: res, json: { ...(await res.json()), ai: true, ready: { parse: null, diag: null } } }); });
const SHORT = { ok: true, short_terms: ["2-1", "3-1"], stage: "ALL" };
/** 늦게 온 것이 나타날 때까지(고치기 전 = 물음 창, 고친 뒤 = 알림) 기다린 뒤 본다 */
async function told(p: Page, name: string, words: RegExp): Promise<void> {
  const box = p.getByRole("dialog", { name: TERMS }); await expect(box.or(toasts(p).getByText(REC)).first()).toBeVisible({ timeout: 40_000 }); await shot(p, name);
  await expect(box, "옮긴 화면 위에 묻지 않음").toHaveCount(0); await expect(toasts(p)).toContainText(REC); await expect(toasts(p)).toContainText(words);
}
test("생기부 [올리고 진단하기]: PDF 의 학기를 확인하는 사이 다른 메뉴로 가면 '반영 학기 확인'이 뜨지 않고 올리지 않았다고 알림", async ({ page: p, browser }) => {
  const mk = await browser.newPage(); await mk.setContent("<p>[1학년] 가상 교과 글</p>"); const buffer = await mk.pdf(); await mk.close(); const was = await files();
  await aiOn(p); await openAs(p, OWNER, `/#/weiz/record/${S.rec}`, 60_000); await p.getByRole("button", { name: "생기부 다시 올리기" }).click();
  const up = p.getByRole("dialog", { name: `${REC} 생기부 다시 올리기` }); await up.locator("input[type=file]").setInputFiles({ name: "가상 늦음.pdf", mimeType: "application/pdf", buffer }); await up.getByLabel("반영 학기").selectOption("ALL");
  let free = () => {}, n = 0; const gate = new Promise<void>((ok) => { free = ok; }); await p.route(/pdf[^/]*\.m?js/, async (r) => { n++; await gate; return r.continue(); });
  await up.getByRole("button", { name: "올리고 진단하기" }).click(); await expect.poll(() => n, "PDF 읽는 코드를 붙잡음").toBeGreaterThan(0);
  await go(p, "#/weiz/students"); const leave = p.getByRole("dialog", { name: "화면을 옮길까요?" }); await expect.soft(leave, "옮기기 전 물음은 저장이 끝까지 된다고 적지 않음").not.toContainText("저장은 끝까지 됩니다"); await shot(p, "올리기_옮기기_물음"); await leave.getByRole("button", { name: "옮기기", exact: true }).click();
  await expect(main(p)).toContainText(KID); free(); await told(p, "올리기_학기확인", /올리지 않았습니다/); expect(await files(), "올라간 파일 없음").toBe(was);
});
test("생기부 [진단]: 서버가 학기를 확인하는 사이 다른 메뉴로 가면 '반영 학기 확인'이 뜨지 않고 진단을 시작하지 않았다고 알림 · 그대로 있으면 물음", async ({ page: p }) => {
  const at = `#/weiz/record/${S.rec}`, btn = p.getByLabel("올린 생기부").locator("tbody tr").filter({ hasText: "가상 모자람.pdf" }).getByRole("button", { name: "진단", exact: true }), was = await jobs();
  await aiOn(p); await openAs(p, OWNER, `/${at}`, 60_000); let h = await hold(p, "admDiagStart", SHORT); await btn.click(); await expect.poll(h.sent).toBe(1); await go(p, "#/weiz/students"); await expect(main(p)).toContainText(KID);
  h.free(); await told(p, "진단_학기확인", /진단을 시작하지 않았습니다/); expect(await jobs(), "시작한 작업 없음").toBe(was); await p.unrouteAll({ behavior: "ignoreErrors" });
  await aiOn(p); h = await hold(p, "admDiagStart", SHORT); await go(p, at); await btn.click(); await expect.poll(h.sent).toBe(1); h.free(); await expect(p.getByRole("dialog", { name: TERMS })).toContainText("내용이 보이지 않습니다");
});

test("AI 안내 글: 제한 글자 수가 있는 문항은 60%, 없는 문항은 의견 10자 · 점검 1자", async ({ page: p }) => {
  await openAs(p, OWNER, `/#/weiz/essay/${S.sid}/${S.tid}`, 60_000); const side = p.locator(".ps-side"), pick = (q: string) => p.getByRole("combobox", { name: "문항" }).selectOption(`${SCH}|${q}`);
  await side.getByRole("tab", { name: "AI 의견 받기" }).click(); await pick(Q1); await expect(side).toContainText("제한 글자 수의 60% 이상이면 받을 수 있음");
  await pick(Q2); await expect(side).toContainText("10자 이상이면 받을 수 있음"); await expect(side).not.toContainText("60%"); await shot(p, "AI안내_의견");
  const chk = p.locator(".ps-chk"); await expect(chk, "넓은 창에서는 점검이 왼쪽 칸").toContainText("1자 이상이면 받을 수 있음"); await expect(chk).not.toContainText("60%");
});
