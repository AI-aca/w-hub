// 찾기 시험(작업공간 A 입시)에서 나온 자리 문제 넷을 고친 것을 화면에서 확인(총괄 12-22 결정 — PC 1707 사진 전·후).
//   1) [면접] 목록은 학생이 있는 학교 탭으로 열고, 줄을 누르면 질문이 있는 종류를 먼저 연다. 학생 면접 화면의 빈 칸에도 [질문 만들기](못 만들면 까닭).
//   2) 학생 화면 '지원·합격에서 넣기' → 그 학생 줄만 보이는 합격·링크 목록(넣을 것이 있는 학교 구분 탭). 홈 할 일 주소는 home.spec 의 goHref 표가 본다.
//   3) 학생 화면 [지원·합격] 탭의 [학생 링크 복사].
//   4) 입시 메뉴 [+ 학생 등록] 창의 '이미 있는 학생' 탭 — 학생 명단의 학생을 골라 입시 명단에 넣기.
// 자료는 모두 가상(이름 · 학교). 입시 영역은 이 시험 DB 에서만 켠다. 사진은 SHOTS_DIR 아래 adm_find4/(FIND4_BEFORE=1 이면 고치기 전 화면을 같은 자리에서 찍기만 함).
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial", timeout: 90_000 });
test.beforeAll(resetDb);
const BEFORE = process.env.FIND4_BEFORE === "1";
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/adm_find4${BEFORE ? "_before" : ""}`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
type J = Record<string, any>; // deno-lint-ignore no-explicit-any
const S: J = {};
const AY = (() => { const p = new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric", month: "numeric" }).formatToParts(new Date()); const y = Number(p.find((x) => x.type === "year")!.value); return String((Number(p.find((x) => x.type === "month")!.value) >= 3 ? y : y - 1) + 2); })();
const js = (v: unknown) => `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;
const qq = (n: number) => ({ qNum: n, mainCategory: "가상 대분류", subCategory: "가상 중분류", subTitle: `가상 자소서 질문 ${n}`, mainQuestion: `가상 면접 질문 ${n}`, intention: "가상 의도", tailQuestions: [] });
/** 사진에 찍히는 작업공간 이름은 가상 이름으로(시험 DB 사본 값) */
const MASK = ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}"
  + ".top .chip.wsname{font-size:0 !important}.top .chip.wsname::after{content:'작업공간 A';font-size:12px !important}";

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function shot(page: Page, name: string) {
  mkdirSync(OUT, { recursive: true });
  await page.addStyleTag({ content: MASK });
  await page.mouse.move(1, 1);
  await page.waitForTimeout(800); // 화면 바뀜 흐림이 끝난 뒤
  await page.screenshot({ path: `${OUT}/${name}.png` });
}
/** 원장으로 로그인(클립보드를 가로채 복사한 글을 모음) */
async function open(page: Page, path: string) {
  await page.addInitScript(() => {
    const w = window as unknown as { __copied: string[] };
    w.__copied = [];
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (t: string) => { w.__copied.push(t); return Promise.resolve(); } } });
  });
  await page.setViewportSize({ width: 1707, height: 960 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(path);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 20_000 });
}
const row = (page: Page, who: string) => page.locator(".content table.t tbody tr").filter({ hasText: who });
const headTab = (page: Page, name: string) => page.locator(".head [role=tablist]").getByRole("tab", { name, exact: true });

test("준비: 입시 영역 켜기 · 가상 학생 셋(과학고만 둘 — [영재학교] 탭은 빈 탭 · 입시 등록 없는 하나) · 한 명에 자소서 기반 질문", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`);
  S.owner = await token(request, "owner@test.kr", "원장");
  // 시험 DB 의 가명 센터(tests/local/test_centers.sql) — 사진에 진짜 센터 이름이 찍히지 않게
  const cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz" && c.name === "달빛(지역)")!.id;
  const r = await call(request, "studentBulkSave", { sci: true, school_year: Number(AY), adm_work: "manage", rows: [
    { key: "1", name: "가상찾기가", school_name: "가상찾기중", center_id: cid, adm: { target_school: "가상찾기과고" } },
    { key: "2", name: "가상찾기나", school_name: "가상찾기중", center_id: cid, adm: { target_school: "가상찾기과고" } }] });
  for (const x of r.results as J[]) { expect(x.result, JSON.stringify(x)).toBe("saved"); S[x.key] = x.id; }
  S.ra = (await call(request, "studentSave", { name: "가상찾기라", school_name: "가상찾기중", center_id: cid })).id;
  const rows = (await call(request, "admList", {})).rows as J[];
  for (const k of ["1", "2"]) S["t" + k] = rows.find((x) => x.student_id === S[k]).track_id;
  sql(`insert into admission.interviews (track_id, kind, basis, questions_json, base_version, model, created_by) values (${S.t1}, 'ps', '', ${js([qq(1), qq(2)])}, '자소서 최신버전', 'test-model', 'owner@test.kr')`);
});

test("1 면접: 학생이 있는 [과학고] 탭으로 열림 → 줄을 누르면 질문이 있는 [자소서 기반] · 빈 칸에 [질문 만들기](까닭)", async ({ page }) => {
  await open(page, "/#/weiz/interview");
  await expect(row(page, "가상찾기가")).toHaveCount(BEFORE ? 0 : 1, { timeout: 20_000 });
  await shot(page, "1a_면접목록_처음");
  if (!BEFORE) await expect(headTab(page, "과학고")).toHaveAttribute("aria-selected", "true");
  else await headTab(page, "과학고").click();
  await row(page, "가상찾기가").locator("td").first().click();
  await expect(page.getByRole("tablist", { name: "예상질문 종류" })).toBeVisible({ timeout: 20_000 });
  if (!BEFORE) await expect(page.getByText("가상 면접 질문 1").first()).toBeVisible();
  await shot(page, "1b_줄누름_학생면접");
  if (!BEFORE) {
    await expect(page.getByRole("tablist", { name: "예상질문 종류" }).getByRole("tab", { name: /자소서 기반/ })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText("가상 면접 질문 1").first()).toBeVisible();
  }
  // 질문이 없는 학생의 면접 화면: 빈 칸 안 [질문 만들기](생기부가 없어 꺼짐 + 까닭)
  await page.goto(`/#/weiz/interview/${S["2"]}/${S.t2}`);
  await expect(page.getByRole("tablist", { name: "예상질문 종류" })).toBeVisible({ timeout: 20_000 });
  if (!BEFORE) await expect(page.locator("[data-act=iq-make-here]")).toBeVisible();
  await shot(page, "1c_빈칸_질문만들기");
  if (!BEFORE) {
    await expect(page.locator("[data-act=iq-make-here]")).toBeDisabled();
    await expect(page.locator("[data-act=iq-make-why]")).not.toBeEmpty();
  }
});

test("2·3 학생 화면 [지원·합격]: '지원·합격에서 넣기' → 그 학생 줄만(넣을 학교 탭) · [학생 링크 복사]", async ({ page }) => {
  await open(page, `/#/weiz/students/${S["1"]}/apply`);
  const card = page.getByTestId("stu-adm-track");
  await expect(card).toBeVisible({ timeout: 20_000 });
  await shot(page, "2a_학생화면_지원합격");
  if (!BEFORE) {
    await card.getByRole("button", { name: "학생 링크 복사" }).click();
    await expect(page.locator("#toasts")).toContainText("배포용 개별 링크가 복사되었습니다", { timeout: 20_000 });
    expect(await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied.at(-1) ?? "")).toContain("?student=");
    await shot(page, "3_학생링크_복사");
  }
  await card.getByRole("link", { name: "지원·합격에서 넣기" }).first().click();
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 20_000 });
  await page.waitForTimeout(500);
  await shot(page, "2b_넣기_누른뒤");
  if (!BEFORE) {
    await expect(page).toHaveURL(new RegExp(`#/weiz/apply\\?.*s=${S["1"]}`));
    await expect(page.locator(".content table.t tbody tr")).toHaveCount(1, { timeout: 20_000 });
    await expect(row(page, "가상찾기가")).toHaveCount(1);
    await expect(page.getByRole("tablist", { name: "지원·합격 표" }).getByRole("tab", { name: "과학고" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("combobox", { name: "가상찾기가 과학고 최종 합불" })).toBeVisible();
  }
});

test("4 지원·합격 [+ 학생 등록] › '이미 있는 학생' → 입시 명단에 넣기", async ({ page, request }) => {
  await open(page, "/#/weiz/apply");
  await page.locator(".head").getByRole("button", { name: "+ 학생 등록" }).click();
  const reg = page.getByRole("dialog", { name: "학생 등록" });
  await expect(reg).toBeVisible();
  await shot(page, "4a_등록창");
  if (BEFORE) return;
  await reg.getByRole("tab", { name: "이미 있는 학생" }).click();
  await reg.getByLabel("학생 검색").fill("가상찾기라");
  await reg.getByRole("radio", { name: /가상찾기라/ }).check();
  await reg.getByLabel("입시 학년도").selectOption(AY);
  await shot(page, "4b_이미있는학생_고름");
  await reg.locator("[data-act=reg-pick-save]").click();
  await expect(reg).toHaveCount(0, { timeout: 20_000 });
  await expect(page.locator("#toasts")).toContainText("입시 명단에 넣었습니다", { timeout: 20_000 });
  await expect(row(page, "가상찾기라")).toHaveCount(1, { timeout: 20_000 });
  await shot(page, "4c_넣은뒤_목록");
  const rows = (await call(request, "admList", {})).rows as J[];
  expect(rows.filter((x) => x.student_id === S.ra).map((x) => String(x.school_year))).toEqual([AY]);
  // 이미 그 학년도에 있는 학생을 다시 고르면 까닭(새 줄을 만들지 않음)
  await page.locator(".head").getByRole("button", { name: "+ 학생 등록" }).click();
  await reg.getByRole("tab", { name: "이미 있는 학생" }).click();
  await reg.getByLabel("학생 검색").fill("가상찾기라");
  await reg.getByRole("radio", { name: /가상찾기라/ }).check();
  await reg.getByLabel("입시 학년도").selectOption(AY);
  await reg.locator("[data-act=reg-pick-save]").click();
  await expect(reg.getByRole("status").filter({ hasText: "이미" })).toContainText(`${AY}학년도 입시 명단에 있는 학생`);
});

test.afterAll(() => { sql(`update core.workspace_areas set ready = false where area = 'admission'`); });
