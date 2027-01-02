// 작업공간 A 모의면접 일정 화면 시험(항목 170 3단계, 계획서 총괄 msg_ed9518d662e5 승인): 머리 탭 [영재학교 | 과학고](주소 ?kind=)
//   날짜 추가 → 칸에 학생 배정 → 1차 · 2차 자동 → 탭 바꿈(구분마다 날짜 · 차수 · 확인 필요 · 실제 면접일이 따로) → 다시 앞 탭 그대로.
//   탭 학생 = 그 탭 학교 지원 + 학교 미정(두 탭 모두 '학교 미정'). 왼쪽 목록은 한 줄. 열람은 권한 안내. 작업공간 B 는 탭 없음.
// 자료는 모두 지어낸 가상 자료. 입시 영역은 이 시험 DB 에서만 켠다. AI 는 부르지 않는다.
// 사진은 SHOTS_DIR(없으면 test-results/shots) 아래 admission_mock_a/.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { testDb } from "./test_db";
import { expect, test, type APIRequestContext, type Page, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { leavesQuietly, moveAsk, reloadAsks } from "./leave_kit";
import { prPhoto } from "./pr_photo";
import { audit } from "./uiux_audit";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/admission_mock_a`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const db = testDb();
test.afterAll(() => db.end());
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const WS = "weiz", YR = 2028;

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}, tk = S.owner, ws = WS): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const ready = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
async function open(page: Page, email: string, path = `/#/${WS}/interview/mock`) {
  await page.setViewportSize({ width: 1707, height: 960 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(path);
  await ready(page);
}
const tabs = (page: Page) => page.locator(".head [role=tablist]");
const day = (page: Page, n: number) => page.locator(".content .card[aria-label$=' 모의면접']").nth(n);
const cellSel = (page: Page, n: number, t: string) => day(page, n).getByLabel(new RegExp(` ${t} 면접관 1 학생$`));
/** 칸 차수(1차 · 2차) — 학생 고르기 옆의 차수 고르기에서 지금 고른 글 */
const round = (page: Page, n: number, t: string) => day(page, n).locator("td", { has: page.getByLabel(new RegExp(` ${t} 면접관 1 학생$`)) }).getByLabel(/ 차수$/).locator("option:checked");
const pickNames = async (page: Page) => (await cellSel(page, 0, "09:00").locator("option").allInnerTexts()).map((x) => x.trim());
async function clean(page: Page, where: string) {
  const f = (await audit(page)).findings;
  expect(f.map((x) => `${x.rule} ${x.sig} ${x.sample}`), `${where}: 화면 기준 위반`).toEqual([]);
}

test("준비: 입시 영역 켜기(시험 DB 만) · 가상 학생 넷(영재학교만 · 과학고만 · 둘 다 · 미정) · 열람 계정", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where area = 'admission' and workspace_id in ('weiz', 'yonsei')`);
  S.owner = await token(request, "owner@test.kr", "원장");
  for (const [k, n] of [["G", "가상모영재"], ["C", "가상모과고"], ["B", "가상모둘다"], ["U", "가상모미정"]] as const) {
    S[k] = (await call(request, "studentSave", { name: n, school_name: "가상중학교" })).id;
    await call(request, "studentTrackSave", { student_id: S[k], school_year: YR });
  }
  const tid = async (sid: string) => (await db`select id::int as id from people.student_tracks where student_id = ${sid} and school_year = ${YR}`)[0].id as number;
  const [g, c, b] = [await tid(S.G), await tid(S.C), await tid(S.B)];
  await db`insert into admission.profiles (track_id, gifted_school) values (${g}, '가상영재고'), (${b}, '가상영재고') on conflict (track_id) do update set gifted_school = excluded.gifted_school`;
  await db`insert into admission.targets (track_id, school_name) values (${c}, '가상과고'), (${b}, '가상과고')`;
  await token(request, "ma-vw@test.kr", "모의열람");
  await call(request, "userSave", { email: "ma-vw@test.kr", status: "approved", memberships: [{ workspace_id: WS, area: "admission", role: "viewer" }] });
});

test("영재학교 탭: 왼쪽 한 줄 · 처음은 영재학교 · 빈 상태 → [+ 날짜 추가] → 칸 고르기(탭 학생 + 학교 미정) → 1차 · 둘째 날짜에 2차 자동", async ({ page, request }) => {
  test.setTimeout(120_000);
  await open(page, "owner@test.kr");
  await expect(page.getByRole("heading", { name: "모의면접 일정" })).toBeVisible();
  await expect(page.locator("aside.side").getByRole("link", { name: "모의면접 일정" }), "왼쪽 목록은 한 줄(학교로 나누지 않음)").toHaveCount(1);
  await expect(tabs(page).getByRole("tab")).toHaveText(["영재학교", "과학고"]);
  await expect(tabs(page).getByRole("tab", { name: "영재학교" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".content")).toContainText(`${YR}학년도 영재학교 모의면접 날짜가 없습니다.`);
  await clean(page, "영재학교 빈 상태");
  await shot(page, "01_영재학교_빈상태_1707");
  // 날짜 추가(창 제목에 탭 이름)
  await page.getByRole("button", { name: "+ 날짜 추가" }).click();
  const dlg = page.getByRole("dialog", { name: "영재학교 모의면접 날짜 추가" });
  await dlg.getByLabel("날짜", { exact: true }).fill("2027-07-10");
  await dlg.getByLabel("끝", { exact: true }).fill("10:00");
  await dlg.getByRole("button", { name: "저장" }).click();
  await expect(dlg).toHaveCount(0);
  await expect(day(page, 0)).toBeVisible();
  expect((await db`select kind from admission.mock_interview_days where workspace_id = ${WS} and day_date = '2027-07-10'`)[0].kind, "새 날짜는 영재학교 구분").toBe("gifted");
  // 고를 학생: 영재학교 지원 둘 + 학교 미정(과학고만 지원한 학생은 없음)
  expect((await pickNames(page)).filter((x) => x !== "빈 칸").sort()).toEqual(["가상모둘다 · 가상영재고", "가상모미정 · 학교 미정", "가상모영재 · 가상영재고"]);
  await cellSel(page, 0, "09:00").selectOption({ label: "가상모영재 · 가상영재고" });
  await expect(round(page, 0, "09:00")).toHaveText("1차");
  // 둘째 날짜(서버로 더함 — 같은 구분) → 같은 학생은 2차
  await call(request, "admMockDaySave", { school_year: YR, kind: "gifted", day_date: "2027-07-20", category: "", start_time: "09:00", end_time: "10:00", slot_minutes: 30, breaks: [], interviewers: ["면접관 1"] });
  await page.reload(); await ready(page);
  await expect(page.locator(".content .card[aria-label$=' 모의면접']")).toHaveCount(2);
  await expect(cellSel(page, 1, "09:30").locator("option", { hasText: "가상모영재" }), "이미 잡힌 일정을 고르기 글에").toHaveText("가상모영재 · 가상영재고 · 1차 7/10(토) 09:00 면접관 1");
  await cellSel(page, 1, "09:30").selectOption(S.G);
  await expect(round(page, 1, "09:30")).toHaveText("2차");
  await expect(page.getByRole("alert", { name: "확인 필요" })).toHaveCount(0);
  await clean(page, "영재학교 탭");
  await shot(page, "02_영재학교_탭_1707");
});

test("한 명에 몇 분 · 시작을 바꿔 정해 둔 쉬는 시간이 빠지면 무엇이 빠지는지 먼저 묻는다([취소] = 그대로)", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, "owner@test.kr");
  await page.getByRole("button", { name: "+ 날짜 추가" }).click();
  const dlg = page.getByRole("dialog", { name: "영재학교 모의면접 날짜 추가" }), q = page.getByRole("dialog", { name: "쉬는 시간이 빠집니다" });
  const min = dlg.getByLabel("한 명에 몇 분"), rest = (t: string) => dlg.getByRole("checkbox", { name: t, exact: true });
  await rest("10:00").check();
  await rest("10:30").check();
  // 30분 → 20분: 10:30 만 빠짐(10:00 은 20분 칸에도 있음)
  await min.selectOption("20");
  await expect(q).toContainText("10:30");
  await expect(q).not.toContainText("10:00");
  await shot(page, "05_쉬는시간_빠짐_물음_1707");
  await q.getByRole("button", { name: "취소" }).click();
  await expect(min, "[취소]는 30분 그대로").toHaveValue("30");
  await expect(rest("10:30")).toBeChecked();
  await min.selectOption("20");
  await q.getByRole("button", { name: "바꾸기" }).click();
  await expect(min).toHaveValue("20");
  await expect(rest("10:00"), "그대로 있는 쉬는 시간은 남음").toBeChecked();
  await expect(rest("10:30")).toHaveCount(0);
  // 빠지는 것이 없으면 묻지 않음
  await min.selectOption("30");
  await expect(min).toHaveValue("30");
  await expect(q).toHaveCount(0);
  await expect(rest("10:30"), "빠진 쉬는 시간이 말없이 돌아오지 않음").not.toBeChecked();
  // 시작을 늦춰 10:00 이 빠지면 저장할 때 묻는다
  await dlg.getByLabel("시작", { exact: true }).fill("10:30");
  await dlg.getByRole("button", { name: "저장" }).click();
  await expect(q).toContainText("10:00");
  await q.getByRole("button", { name: "취소" }).click();
  await expect(dlg, "[취소]면 저장하지 않고 창 그대로").toBeVisible();
  await dlg.getByRole("button", { name: "닫기" }).last().click();
});

test("과학고 탭: 주소 ?kind=sci · 영재학교 날짜는 안 보임 · 과학고 날짜의 둘다 학생은 1차(영재학교 칸은 세지 않음) · 실제 면접일 확인 필요는 이 탭만 · 다시 영재학교 탭 그대로", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, "owner@test.kr");
  await tabs(page).getByRole("tab", { name: "과학고" }).click();
  await expect(page).toHaveURL(/[?&]kind=sci(&|$)/);
  await ready(page);
  await expect(page.locator(".content .card[aria-label$=' 모의면접']")).toHaveCount(0);
  await expect(page.locator(".content")).toContainText(`${YR}학년도 과학고 모의면접 날짜가 없습니다.`);
  await shot(page, "03_과학고_빈상태_1707");
  await page.getByRole("button", { name: "+ 날짜 추가" }).click();
  const dlg = page.getByRole("dialog", { name: "과학고 모의면접 날짜 추가" });
  await dlg.getByLabel("날짜", { exact: true }).fill("2027-10-10");
  await dlg.getByLabel("끝", { exact: true }).fill("10:00");
  await dlg.getByRole("button", { name: "저장" }).click();
  await expect(dlg).toHaveCount(0);
  await expect(day(page, 0)).toBeVisible();
  expect((await db`select kind from admission.mock_interview_days where workspace_id = ${WS} and day_date = '2027-10-10'`)[0].kind, "새 날짜는 과학고 구분('')").toBe("");
  expect((await pickNames(page)).filter((x) => x !== "빈 칸").sort(), "과학고 탭 학생: 과학고 지원 둘 + 학교 미정(영재학교만 지원한 학생은 없음)")
    .toEqual(["가상모과고 · 가상과고", "가상모둘다 · 가상과고", "가상모미정 · 학교 미정"]);
  await cellSel(page, 0, "09:00").selectOption({ label: "가상모둘다 · 가상과고" });
  await expect(round(page, 0, "09:00")).toHaveText("1차");
  // 실제 면접일: 과학고 탭 학교 카드에 10/5 → 10/10 칸은 '확인 필요'
  const iv = page.getByLabel("가상과고 실제 면접일");
  await iv.fill("2027-10-05"); await iv.press("Enter");
  await expect(page.getByRole("alert", { name: "확인 필요" })).toContainText("가상모둘다");
  await expect(page.getByRole("alert", { name: "확인 필요" })).toContainText("가상과고 실제 면접일(10/5) 당일이거나 뒤");
  await clean(page, "과학고 탭");
  await shot(page, "04_과학고_탭_1707");
  // 다시 영재학교: 날짜 둘 · 1차 · 2차 그대로, 과학고 실제 면접일 경고 없음
  await tabs(page).getByRole("tab", { name: "영재학교" }).click();
  await expect(page).toHaveURL(/[?&]kind=gifted(&|$)/);
  await ready(page);
  await expect(page.locator(".content .card[aria-label$=' 모의면접']")).toHaveCount(2);
  await expect(page.getByRole("alert", { name: "확인 필요" })).toHaveCount(0);
  await expect(round(page, 1, "09:30")).toHaveText("2차");
  await page.reload(); await ready(page);
  await expect(tabs(page).getByRole("tab", { name: "영재학교" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".content .card[aria-label$=' 모의면접']")).toHaveCount(2);
});

test("탭을 고르지 않고 열면 지원학교가 정해진 학생이 있는 탭 · 고른 탭은 주소에 적혀 새로 고쳐도 그대로", async ({ page }) => {
  const on = (n: string) => expect(tabs(page).getByRole("tab", { name: n })).toHaveAttribute("aria-selected", "true");
  await open(page, "owner@test.kr");
  await on("영재학교"); // 영재학교 · 과학고 학생이 다 있으면 영재학교
  await expect(page).toHaveURL(/[?&]kind=gifted(&|$)/);
  // 면접 목록에서 [과학고] 탭을 보다가 왼쪽 [모의면접 일정]으로: 과학고 탭 → 새로 고쳐도 과학고(예전에는 영재학교로 바뀌었다)
  await page.goto(`/#/${WS}/interview?kind=sci`); await ready(page);
  await page.locator(".side").getByRole("link", { name: "모의면접 일정" }).click();
  await expect(page).toHaveURL(/\/interview\/mock\?.*kind=sci(&|$)/); await ready(page); // 면접 목록에도 같은 이름의 탭이 있어 주소가 옮겨 간 뒤에 본다
  await on("과학고");
  await page.reload(); await ready(page);
  await on("과학고");
  // 영재학교 지원 학생이 하나도 없으면(학교 미정 학생은 두 탭에 다 나와 세지 않음) 처음부터 과학고 탭
  await db`update admission.profiles set gifted_school = '' where gifted_school = '가상영재고'`;
  try {
    await page.goto("about:blank"); await page.goto(`/#/${WS}/interview/mock`); await ready(page);
    await on("과학고");
    await expect(page).toHaveURL(/[?&]kind=sci(&|$)/);
    expect(await pickNames(page), "이 탭 날짜의 칸에서 과학고 지원 학생을 고를 수 있음").toContainEqual(expect.stringContaining("가상모과고"));
    await prPhoto(page, 0, "mock-tab-open");
    await prPhoto(page, 0, "mock-tab-open-1280", 1280);
  } finally { await db`update admission.profiles set gifted_school = '가상영재고' where track_id in (select id from people.student_tracks where student_id = any(${[S.G, S.B]}::uuid[]) and school_year = ${YR})`; }
});

test("실제 면접일: 날짜를 고르고 창을 닫으면 물음 · 주소를 옮기면 고른 날짜를 저장하고 옮김 · 저장이 거절되면 옮기지 않고 알림 · [저장]한 뒤에도 묻지 않음", async ({ page }) => {
  await open(page, "owner@test.kr", `/#/${WS}/interview/mock?kind=sci`);
  const iv = page.getByLabel("가상과고 실제 면접일"), save = page.getByRole("button", { name: "가상과고 면접일 저장" });
  const saved = async () => (await db`select actual_date from admission.mock_interview_schools where workspace_id = ${WS} and school_name = '가상과고'`)[0].actual_date;
  const hash = () => page.evaluate(() => location.hash.split("?")[0]), away = (h: string) => page.evaluate((x) => { location.hash = x; }, h);
  await expect(iv).toHaveValue("2027-10-05");
  const before = await saved();
  await iv.click(); await iv.fill("2027-10-06");
  await expect(save).toBeVisible();
  expect(await reloadAsks(page)).toEqual(["beforeunload"]);
  await expect(iv, "창 닫기에서 머무르면 그대로").toHaveValue("2027-10-06");
  expect(await saved(), "아직 저장되지 않음").toBe(before);
  // 옮김: 메뉴를 눌러 옮길 때처럼 칸을 먼저 떠나 저장하고 옮긴다 — 고른 날짜가 말없이 사라지지 않음(DB)
  await away(`#/${WS}/essay`);
  await expect.poll(saved, { message: "옮긴 뒤 DB 의 면접일" }).toBe("10/6");
  await expect.poll(hash).toBe(`#/${WS}/essay`);
  await expect(moveAsk(page)).toHaveCount(0);
  // 저장이 거절되면 옮기지 않고 까닭을 알림
  await away(`#/${WS}/interview/mock?kind=sci`); await ready(page);
  await expect(iv).toHaveValue("2027-10-06");
  const no = (r: Route) => r.request().postDataJSON()?.action === "admMockSchoolSave" ? r.fulfill({ status: 400, json: { ok: false, error: "가상으로 거절함" } }) : r.fallback();
  await page.route(API, no);
  await iv.click(); await iv.fill("2027-10-07");
  await away(`#/${WS}/essay`);
  await expect(page.locator("#toasts")).toContainText("가상으로 거절함");
  await expect.poll(hash, { message: "거절되면 머무름" }).toBe(`#/${WS}/interview/mock`);
  await expect(iv).toBeVisible();
  expect(await saved(), "거절된 날짜는 저장되지 않음").toBe("10/6");
  await page.unroute(API, no);
  // [저장]을 누른 뒤에는 묻지 않음
  await expect(iv).toBeEnabled();
  await iv.click(); await iv.fill("2027-10-08");
  await save.click();
  await expect.poll(saved).toBe("10/8");
  await expect(save).toHaveCount(0);
  await expect(iv).toBeEnabled();
  await leavesQuietly(page, `#/${WS}/essay`);
});

test("실제 면접일: 다른 분이 먼저 바꿔 막힌 뒤 비우면 비운 것이 저장됨 · 내가 넣은 날을 다른 분이 바꾼 뒤 같은 날을 다시 넣어도 저장됨", async ({ page, request }) => {
  await open(page, "owner@test.kr", `/#/${WS}/interview/mock?kind=sci`);
  const iv = page.getByLabel("가상과고 실제 면접일");
  const row = async () => (await db`select actual_date, ver::int as ver from admission.mock_interview_schools where workspace_id = ${WS} and school_name = '가상과고'`)[0];
  const saved = async () => (await row()).actual_date as string;
  const other = async (d: string) => call(request, "admMockSchoolSave", { school_year: YR, school_name: "가상과고", actual_date: d, ver: (await row()).ver });
  await expect(iv).toBeEnabled();
  await other("11/1"); // 일정 화면을 연 사이 다른 분이 바꿈
  await iv.fill("2027-10-25"); await iv.press("Enter");
  await expect(page.locator("#toasts")).toContainText("최신 일정을 다시 불러왔습니다.");
  await expect(iv, "막히면 다른 분이 넣은 날로").toHaveValue("2027-11-01");
  await expect(iv).toBeEnabled();
  await iv.fill(""); await iv.press("Enter");
  await expect.poll(saved, "막힌 뒤 비운 것도 저장됨").toBe("");
  await page.reload(); await ready(page);
  await expect(iv, "새로 고쳐도 빈 칸").toHaveValue("");
  // 내가 넣은 날 → 다른 분이 바꿈 → 다른 칸을 저장하며 새로 받음 → 같은 날을 다시
  await iv.fill("2027-10-25"); await iv.press("Enter");
  await expect.poll(saved).toBe("10/25");
  await expect(iv).toBeEnabled();
  await other("11/2");
  await cellSel(page, 0, "09:30").selectOption({ label: "가상모과고 · 가상과고" });
  await expect(iv, "다른 분이 바꾼 날").toHaveValue("2027-11-02");
  await expect(iv).toBeEnabled();
  await iv.fill("2027-10-25"); await iv.press("Enter");
  await expect.poll(saved, "같은 날을 다시 넣어도 저장됨").toBe("10/25");
});

test("열람 계정: 권한 안내", async ({ page }) => {
  await open(page, "ma-vw@test.kr");
  await expect(page.locator("main.main")).toContainText("모의면접 일정은 입시 입력 권한이 있는 선생님만 볼 수 있습니다.");
});

test("작업공간 B 는 탭 없이 그대로 · A 과학고 탭 390 너비 넘침 0", async ({ page }) => {
  await open(page, "owner@test.kr", `/#/yonsei/interview/mock`);
  await expect(page.getByRole("heading", { name: "모의면접 일정" })).toBeVisible();
  await expect(tabs(page)).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/#/${WS}/interview/mock?kind=sci`); await ready(page);
  // 위쪽 띠(a.madm) 390 넘침은 이 화면 것이 아니라 작업공간 A 원장 위 띠 공용 흠(면접 목록 390 에서도 같음 — 총괄에 보고) — 본문만 본다
  await expect.poll(async () => (await audit(page)).findings.filter((x) => !x.sig.startsWith("위:")).map((x) => `${x.rule} ${x.sig} ${x.sample}`), { timeout: 5_000 }).toEqual([]);
  await shot(page, "05_과학고_390");
});
