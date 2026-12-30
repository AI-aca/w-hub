// 입시 학생 화면 불러오기(검수 Es150 — 자소서 [뷰어]·[편집] '무반응'): 앞 학생 요청이 늦거나 걸려도 다른 학생을 누르면 바로 그 학생 요청이 나가고 열린다.
//   늦게 온 앞 응답은 지금 화면을 덮지 않는다. 실패·시간 넘김은 오류 글과 [다시 시도]. 누른 직후 '어느 학생의 무엇을 여는 중인지'가 보인다.
//   자소서(편집·뷰어)·면접·점수 근거·학생 한 명 화면을 본다. 시험 DB 에 가상 학생 둘만 만든다(센터는 이름 대신 순서로 고름).
import { mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page, type Request, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { audit } from "./uiux_audit";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/admission_loading`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
type J = Record<string, any>;
const S: J = {};
const HOLD = 20_000;

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function open(page: Page, path: string) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "owner@test.kr");
  await page.goto(path);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
}
const body = (r: Request): J => { try { return JSON.parse(r.postData() ?? "{}"); } catch { return {}; } };
/** 이 동작·이 값의 요청만 ms 동안 붙잡았다가 보낸다(앞 학생 요청이 늦는 경우) */
async function hold(page: Page, action: string, match: (b: J) => boolean, ms = HOLD) {
  await page.route((u) => u.href === API, async (r: Route) => {
    const b = body(r.request());
    if (b.action !== action || !match(b)) return r.fallback();
    await new Promise((ok) => setTimeout(ok, ms));
    await r.fallback().catch(() => {});
  });
}
/** 이 동작·이 값의 요청이 나가기를 기다린다(1초 안) */
const sent = (page: Page, action: string, match: (b: J) => boolean) =>
  page.waitForRequest((r) => r.url() === API && body(r).action === action && match(body(r)), { timeout: 1_000 });
const go = (page: Page, hash: string) => page.evaluate((h) => { location.hash = h; }, hash);

test("준비: 입시 영역 켜기(시험 DB 만)·가상 학생 둘(입시 등록·지원학교)", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`);
  S.owner = await token(request, "owner@test.kr", "원장");
  const cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz").id; // 작업공간 A 의 첫 센터(이름은 쓰지 않음)
  for (const [k, n] of [["A", "가상느림갑"], ["B", "가상느림을"]]) {
    S[k] = (await call(request, "studentSave", { name: n, center_id: cid, school_name: "가상중학교" })).id;
    await call(request, "studentTrackSave", { student_id: S[k], school_year: 2028 });
  }
  // 자소서 문항 하나(편집창에 글 칸이 나오게 — 늦은 응답 시험)
  await call(request, "admEssaySchoolSave", { school_name: "가상느림과고", school_year: null, include_spaces: true, questions: [
    { label: "가상 문항", content: "가상 지원 동기를 쓰세요.", limit_chars: 100, details: [] }] });
  const rows = (await call(request, "admList")).rows as J[];
  for (const k of ["A", "B"]) {
    S["t" + k] = rows.find((r) => r.student_id === S[k]).track_id;
    await call(request, "admProfileSave", { track_id: S["t" + k], ver: 0, target_school: "가상느림과고" });
  }
  // 작성전 줄은 [자소서 보기] 칸이 '-'(총괄 msg_26c80c9147f9) — 가상 학생 둘을 작성중으로(시험 DB 만)
  sql(`update admission.profiles set essay_status = '작성중' where track_id in (${S.tA}, ${S.tB})`);
});

test("자소서: 앞 학생 요청이 20초 걸려도 다른 학생 [보기] 창은 1초 안에 요청이 나가 열림 · 늦게 온 앞 응답이 덮지 않음 · 누른 직후 누구의 무엇인지 보임", async ({ page }) => {
  test.setTimeout(90_000);
  await open(page, "/#/weiz/record");
  await page.locator(".top").getByRole("link", { name: "자소서", exact: true }).click();
  await hold(page, "admEssayGet", (b) => b.track_id === S.tA);
  const lateA = page.waitForResponse((r) => r.url() === API && body(r.request()).action === "admEssayGet" && body(r.request()).track_id === S.tA, { timeout: HOLD + 10_000 });
  // 앞 학생(갑) [보기] = 목록 위 큰 창(항목 117): 요청이 붙잡혀 있는 동안 창 제목·글에 학생 이름('가상느림갑 · 자소서 불러오는 중…')
  await page.locator(".content table.t tbody tr", { hasText: "가상느림갑" }).locator('[data-act="essay-view"]').click();
  const dg = page.getByRole("dialog", { name: "자소서 보기" }), title = dg.locator(".bv-t");
  await expect(dg.getByRole("status")).toContainText("가상느림갑 · 자소서 불러오는 중…", { timeout: 1_000 });
  await expect(title).toContainText("가상느림갑");
  await shot(page, "01_자소서_불러오는중_학생이름");
  // 뒤로 가기 = 창 닫기 → 다른 학생(을) [보기]: 앞 요청을 기다리지 않고 1초 안에 을 요청이 나감 → 열림
  await page.goBack();
  await expect(dg).toHaveCount(0);
  const reqB = sent(page, "admEssayGet", (b) => b.track_id === S.tB);
  await page.locator(".content table.t tbody tr", { hasText: "가상느림을" }).locator('[data-act="essay-view"]').click();
  await reqB;
  await expect(title).toContainText("가상느림을", { timeout: 5_000 });
  await expect(dg.getByRole("button", { name: "인쇄" })).toBeVisible();
  // 앞 학생 응답이 늦게 와도 을 창 그대로
  await lateA;
  await page.waitForTimeout(300);
  await expect(title).toContainText("가상느림을");
  await expect(title).not.toContainText("가상느림갑");
  await expect(dg.locator(".ev-title")).toContainText("가상느림을");
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("자소서·면접·점수 근거·학생 화면: 실패 응답이면 끝없는 '불러오는 중' 대신 오류 글과 [다시 시도] → 누르면 열림", async ({ page }) => {
  await open(page, "/#/weiz/record");
  let fail = true;
  await page.route((u) => u.href === API, async (r: Route) => {
    const b = body(r.request());
    if (!fail || !["admEssayGet", "admIqGet", "admSciBasis", "admStudent"].includes(b.action)) return r.fallback();
    await r.fulfill({ status: 500, json: { ok: false, error: "가상 서버 오류입니다." } });
  });
  for (const [hash, what] of [[`#/weiz/essay/${S.B}/${S.tB}`, "자소서를 열 수 없습니다"], [`#/weiz/interview/${S.B}/${S.tB}`, "예상질문을 열 수 없습니다"],
    [`#/weiz/record/${S.A}`, "학생을 열 수 없습니다"]] as const) {
    fail = true;
    await go(page, hash);
    await expect(page.getByRole("alert")).toContainText("가상 서버 오류입니다.");
    // 학생 화면(사이트에 하나, 차례 4-2)은 머리가 학생 이름이고 생기부 탭 본문 자리에 까닭을 보인다. 자소서·면접 편집 화면은 머리에
    await expect(page.locator(what === "학생을 열 수 없습니다" ? ".main .content" : ".head")).toContainText(what);
    if (what === "자소서를 열 수 없습니다") { await expect(page.getByRole("link", { name: "목록으로", exact: true })).toBeVisible(); await shot(page, "02_자소서_실패_다시시도"); }
    fail = false;
    await page.getByRole("button", { name: "다시 시도" }).click();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.locator(".loading")).toHaveCount(0);
    await expect(page.locator(".head")).toContainText(what === "학생을 열 수 없습니다" ? "가상느림갑" : "가상느림을");
  }
  // 점수 근거(학생 정보는 받아 둔 뒤): 실패 → [다시 시도]
  fail = true;
  await go(page, `#/weiz/record/${S.A}/basis`);
  await expect(page.getByRole("alert")).toContainText("가상 서버 오류입니다.");
  fail = false;
  await page.getByRole("button", { name: "다시 시도" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.locator(".loading")).toHaveCount(0);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("면접·학생 화면: 앞 학생 요청이 걸려 있어도 다른 학생 요청이 1초 안에 나가고 열림", async ({ page }) => {
  test.setTimeout(90_000);
  await open(page, "/#/weiz/record");
  // 면접
  await hold(page, "admIqGet", (b) => b.track_id === S.tA);
  await go(page, `#/weiz/interview/${S.A}/${S.tA}`);
  await expect(page.getByRole("status").filter({ hasText: "면접 예상질문 불러오는 중…" })).toBeVisible({ timeout: 1_000 });
  const iqB = sent(page, "admIqGet", (b) => b.track_id === S.tB);
  await go(page, `#/weiz/interview/${S.B}/${S.tB}`);
  await iqB;
  await expect(page.getByRole("tablist", { name: "예상질문 종류" })).toBeVisible({ timeout: 5_000 });
  await expect(page.locator(".head")).toContainText("가상느림을");
  await page.unrouteAll({ behavior: "ignoreErrors" });
  // 학생 한 명
  await hold(page, "admStudent", (b) => b.student_id === S.A);
  await go(page, "#/weiz/record");
  await expect(page.locator(".loading")).toHaveCount(0);
  await go(page, `#/weiz/record/${S.A}`);
  // 학생 한 명 화면(사이트에 하나, 차례 4-2)의 [생기부] 탭 본문 자리에 '불러오는 중'
  await expect(page.getByRole("status").filter({ hasText: "생기부 불러오는 중…" })).toBeVisible({ timeout: 1_000 });
  await shot(page, "03_학생화면_불러오는중");
  const stB = sent(page, "admStudent", (b) => b.student_id === S.B);
  await go(page, `#/weiz/record/${S.B}`);
  await stB;
  await expect(page.getByLabel("올린 생기부")).toBeVisible({ timeout: 5_000 });
  await expect(page.locator(".head")).toContainText("가상느림을");
  await clean(page);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("늦게 온 앞 학생 응답이 지금 학생의 쓰던 글·고른 탭을 지우지 않음 · 지금 학생 요청은 1번(자소서 편집·면접)", async ({ page }) => {
  test.setTimeout(90_000);
  await open(page, "/#/weiz/record");
  const n: Record<string, number> = {};
  page.on("request", (r) => { const b = body(r); if (r.url() === API && b.track_id === S.tB) n[b.action] = (n[b.action] ?? 0) + 1; });
  const late = (action: string) => page.waitForResponse((r) => r.url() === API && body(r.request()).action === action && body(r.request()).track_id === S.tA, { timeout: 20_000 });
  // 자소서: 갑 편집 요청을 5초 붙잡음 → 을 편집에서 글 입력 → 갑 응답 도착 → 을 글 그대로
  await hold(page, "admEssayGet", (b) => b.track_id === S.tA, 5_000);
  const lateE = late("admEssayGet");
  await go(page, `#/weiz/essay/${S.A}/${S.tA}`);
  await expect(page.getByRole("status").filter({ hasText: "가상느림갑 · 자소서 불러오는 중…" })).toBeVisible({ timeout: 1_000 });
  await go(page, `#/weiz/essay/${S.B}/${S.tB}`);
  const ta = page.getByRole("textbox", { name: "자소서 글" });
  await ta.fill("을 학생이 쓰는 중인 글");
  await lateE;
  await page.waitForTimeout(500);
  await expect(page.locator(".head")).toContainText("가상느림을");
  await expect(ta).toHaveValue("을 학생이 쓰는 중인 글");
  expect(n.admEssayGet, "을 자소서 요청 수").toBe(1);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  // 면접: 갑 요청을 5초 붙잡음 → 을 면접에서 '생기부 기반' 탭을 고름 → 갑 응답 도착 → 을 탭 그대로
  await go(page, "#/weiz/record");
  await expect(page.locator(".loading")).toHaveCount(0);
  await hold(page, "admIqGet", (b) => b.track_id === S.tA, 5_000);
  const lateQ = late("admIqGet");
  await go(page, `#/weiz/interview/${S.A}/${S.tA}`);
  await expect(page.getByRole("status").filter({ hasText: "면접 예상질문 불러오는 중…" })).toBeVisible({ timeout: 1_000 });
  await go(page, `#/weiz/interview/${S.B}/${S.tB}`);
  const kinds = page.getByRole("tablist", { name: "예상질문 종류" });
  await kinds.getByRole("tab", { name: /생기부로 만든/ }).click();
  await expect(kinds.getByRole("tab", { name: /생기부로 만든/ })).toHaveAttribute("aria-selected", "true");
  await lateQ;
  await page.waitForTimeout(500);
  await expect(page.locator(".head")).toContainText("가상느림을");
  await expect(kinds.getByRole("tab", { name: /생기부로 만든/ })).toHaveAttribute("aria-selected", "true");
  expect(n.admIqGet, "을 면접 요청 수").toBe(1);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

async function clean(page: Page) {
  const f = (await audit(page)).findings;
  expect(f.map((x) => `${x.rule} ${x.sig} ${x.sample}`), "화면 기준 위반").toEqual([]);
}

test("학생 번호 꼴이 틀린 주소(학생 한 명 · 자소서 · 면접 · 결과표): 제목 '학생을 찾을 수 없습니다' · 본문 · 주된 단추 [목록으로] · 다시 시도 없음 · 서버에 묻지 않음", async ({ page }) => {
  await open(page, "/#/weiz/record");
  const asked: string[] = [];
  page.on("request", (r) => { if (r.url() === API && JSON.stringify(body(r)).includes("not-a-student")) asked.push(String(body(r).action)); });
  for (const h of ["#/weiz/record/not-a-student", "#/weiz/essay/not-a-student/1", "#/weiz/interview/not-a-student/1", "#/weiz/record/not-a-student/report/1"]) {
    await go(page, h);
    await expect(page.locator(".head h1"), h).toContainText("학생을 찾을 수 없습니다");
    const box = page.locator(".main .content [role=alert]");
    await expect(box, h).toContainText("주소의 학생을 찾을 수 없습니다. 목록에서 학생을 골라 주세요.");
    await expect(box.getByRole("link", { name: "목록으로" }), h).toHaveClass(/\bpri\b/);
    await expect(page.getByRole("button", { name: "다시 시도" }), h).toHaveCount(0);
  }
  await clean(page);
  expect(asked, "틀린 학생 번호로 서버에 묻지 않음").toEqual([]);
  await page.locator(".main .content [role=alert]").getByRole("link", { name: "목록으로" }).click();
  await expect(page).toHaveURL(/#\/weiz\/record(\?.*)?$/);
});
