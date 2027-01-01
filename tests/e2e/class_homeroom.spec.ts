// 항목 175 화면 시험(가상 자료): 학생·반편성 표의 학년 · 지난 반 · 담임 칸과 반마다 승급·유급 후보, [담임] 탭(선생님 단추 · 담임 학생 표 ·
//   [담임 돌려 맡기] 창 — 규칙 넷 글 · 선생님 고르기 · 차례 위로·아래로 · 미리보기 → 적용 · 덮어쓰기 확인), 적용 뒤 반편성 줄에서 한 명씩 바꾸기,
//   관리 › 기관 강사의 직함 · 영역 · 지메일 · 연락처 · 비고 칸과 편집 창 직함.
// 자료는 서버 기능으로 넣는다(가상 이름 · 가상 학교, 실제 학생 아님). 파일마다 DB 를 비우고(resetDb) 스스로 만든다.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { auditPrint } from "./print_audit";
import { API, SIGN, WEB } from "./urls";
import { seedTermMock } from "./term_mock_seed";
import { seedReport } from "./report_seed";
import { prPhoto } from "./pr_photo";
import { gradeOf } from "../../web/src/shared/core/grade";

test.describe.configure({ mode: "serial", timeout: 120_000 }); // 처음 여는 기다림(LOAD)이 시험 하나의 기본 30초보다 길어서
test.beforeAll(resetDb);
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {}, PR = 946;
const dlg = (page: Page) => page.locator("dialog[open]");

async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function owner(page: Page, path: string): Promise<void> {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  await page.goto(path);
}
/** 화면을 처음 열거나 새로고침한 뒤 첫 표가 뜨기를 기다림(바쁜 컴퓨터에서 늦게 뜰 뿐인 것을 실패로 세지 않게). 값 견주기는 그 뒤 줄들이 그대로 한다 */
const LOAD = { timeout: 45_000 };
const shown1 = (page: Page) => expect(page.locator(".content table").first()).toBeVisible(LOAD);
const homeOf = async (rq: APIRequestContext) => Object.fromEntries((await call(rq, "rosterList", { course_id: S.course, term_id: S.term })).rows.map((r: J) => [r.name, r.homeroom_staff_id]));

// 반편성 합(대수만): 1반 가1 90 · 가2 80 · 가3 70 / 2반 나1 85 · 나2 60 · 나3 55 / 3반 다1 50 · 다2 40
// 모의 두 시험(수학만): 합계 차례 가1 · 나1 · 가2 · 다1 · 나2 · 가3 · 나3, 다2 는 2차 없음(맨 뒤)
const STU: [string, number, number, [number, number | null]][] = [
  ["가상가1", 0, 90, [95, 95]], ["가상가2", 0, 80, [85, 85]], ["가상가3", 0, 70, [70, 70]],
  ["가상나1", 1, 85, [90, 90]], ["가상나2", 1, 60, [75, 75]], ["가상나3", 1, 55, [65, 65]],
  ["가상다1", 2, 50, [80, 80]], ["가상다2", 2, 40, [99, null]],
];

test("준비: 가상 과정·반 셋·선생님 셋(직함)·시간표·학생 여덟·모의고사 둘(11월)", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr");
  for (const [name, title] of [["가상강사갑", "팀장"], ["가상강사을", ""], ["가상강사병", ""]]) await call(request, "staffSave", { name, title, phone: "010-0000-0000", memo: "가상 비고", subjects: ["수학"] });
  await call(request, "classSetup", { kind: "course", name: "가상 담임과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "가상 학기", starts_on: "2026-09-01", ends_on: "2026-12-31" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  for (const n of ["가상1반", "가상2반", "가상3반"]) await call(request, "classSetup", { kind: "class", course_id: S.course, name: n });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id; S.cls = m.classes.map((c: J) => c.id);
  const sub = m.subjects[0].id;
  S.t = Object.fromEntries(m.staff.map((x: J) => [x.name, x.id]));
  await call(request, "slotSave", { term_id: S.term, weekday: 6, start_t: "10:00", end_t: "12:00",
    cells: [{ class_id: S.cls[0], subject_id: sub, staff_id: S.t["가상강사갑"] }, { class_id: S.cls[1], subject_id: sub, staff_id: S.t["가상강사을"] }] });
  S.sid = {};
  for (const [name, k, alg] of STU) {
    const s = await call(request, "studentSave", { name, entry_year: 2025, school_name: "가상중학교" });
    S.sid[name] = s.id;
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
    await call(request, "rosterSave", { course_id: S.course, student_id: s.id, field: "class_id", value: S.cls[k] });
    await call(request, "rosterSave", { course_id: S.course, student_id: s.id, field: "alg", value: alg });
  }
  const c = (a: string, b: J) => call(request, a, b);
  for (const [round, date] of [[1, "2096-11-01"], [2, "2096-11-15"]] as [number, string][]) {
    await seedTermMock(c, { term_id: S.term, school_year: 2096, round, date, mathMax: 100, sciMax: 100, link: false,
      rows: STU.filter(([, , , sc]) => sc[round - 1] != null).map(([n, , , sc]) => ({ student_id: S.sid[n], m: sc[round - 1], s: 0 })) });
  }
});

test("반편성: 학년 · 지난 반 · 담임 칸, 반마다 승급·유급 후보(첫 반 유급만 · 끝 반 승급만 · 3명 반은 1명씩)", async ({ page, request }) => {
  await owner(page, `/#/weiz/class/${S.term}/roster`);
  await shown1(page);
  const grid = page.getByRole("table", { name: "학생·반편성 표" });
  await expect(grid).toBeVisible();
  for (const h of ["학년", "지난 반", "학생 담임"]) await expect(grid.getByRole("columnheader", { name: new RegExp(`^${h}`) })).toBeVisible();
  const row = grid.locator("tbody tr", { hasText: "가상가1" });
  await expect(row.locator("td").nth(3)).toHaveText(gradeOf(2025)); // 이름 · 센터 · 학교 · 학년(항목 117 점검 1). 명부 입학 연도로 셈(화면과 같은 함수 — 3월에 오름)
  const kpi = (i: number) => page.locator(`.kpi[data-cls="${S.cls[i]}"]`);
  await expect(kpi(0).locator("[data-promo=up]")).toHaveCount(0);
  await expect(kpi(0).locator("[data-promo=down]")).toHaveText(["가상가3 합계 70", "가상가2 합계 80"]);
  await expect(kpi(1).locator("[data-promo]")).toHaveText(["가상나1 합계 85", "가상나3 합계 55"]);
  await expect(kpi(2).locator("[data-promo=down]")).toHaveCount(0);
  await expect(kpi(2).locator("[data-promo=up]")).toHaveText(["가상다1 합계 50", "가상다2 합계 40"]);
  // 지난 반 · 담임 칸 저장
  await row.getByLabel("가상가1 지난 반").fill("가상W2");
  await row.getByLabel("가상가1 지난 반").press("Tab");
  await row.getByLabel("가상가1 담임").selectOption({ label: "가상강사병" });
  await expect.poll(async () => (await call(request, "rosterList", { course_id: S.course, term_id: S.term })).rows.find((r: J) => r.name === "가상가1"))
    .toMatchObject({ prev_class: "가상W2", homeroom_staff_id: S.t["가상강사병"] });
  await page.reload();
  await shown1(page);
  await expect(grid.locator("tbody tr", { hasText: "가상가1" }).getByLabel("가상가1 지난 반")).toHaveValue("가상W2");
});

test("담임 탭: 돌려 맡기 창(규칙 글 · 고르기 · 차례 · 미리보기 · 덮어쓰기 확인) → 선생님 단추 · 표 · 적용 뒤 한 명씩 바꾸기", async ({ page, request }) => {
  await owner(page, `/#/weiz/class/${S.term}/roster`);
  await shown1(page);
  await page.getByRole("tab", { name: "담임", exact: true }).click();
  await expect(page).toHaveURL(/\/roster\/homeroom$/);
  const tch = page.getByLabel("담임 고르기", { exact: true });
  await expect(tch.locator("option").first()).toHaveText("전체 · 학생 8명");
  await page.getByRole("button", { name: "담임 차례로 나눠 주기" }).click();
  const d = dlg(page);
  await expect(d.locator("[data-rules]")).toContainText("① 맡을 선생님");
  await expect(d.locator("[data-rules] > div")).toHaveCount(4);
  await expect(d.getByTestId("hr-all")).toHaveText("화면에서 고른 담임과 상관없이 수강 중인 학생 전체를 나눕니다.");
  await expect(d.getByLabel("가상강사갑 맡기")).toBeChecked();
  await expect(d.getByLabel("가상강사을 맡기")).toBeChecked();
  await expect(d.getByLabel("가상강사병 맡기")).not.toBeChecked(); // 시간표 칸 없음
  await expect(d.locator("li[data-staff]")).toHaveCount(3);
  await d.getByRole("button", { name: "가상강사을 위로" }).click(); // 이름순(갑 · 병 · 을) → 갑 · 을 · 병
  await d.getByRole("button", { name: "가상강사을 위로" }).click(); // → 을 · 갑 · 병
  await expect(d.getByRole("button", { name: "적용" })).toBeDisabled();
  await d.getByRole("button", { name: "미리 보기" }).click();
  const pv = d.getByRole("table", { name: "나눠 주기 미리 보기" });
  await expect(pv.locator("tbody tr")).toHaveCount(8);
  await expect(pv.locator("tbody tr").first()).toContainText("가상가1");
  await expect(pv.locator("tbody tr").first().locator("td").last()).toHaveText("가상강사을");
  await expect(pv.locator("tbody tr").last()).toContainText("가상다2"); // 2차 점수 없음 → 맨 뒤
  expect((await pv.locator("thead th").allTextContents()).slice(0, 4), "미리 보기: 학교는 이름 바로 옆 칸").toEqual(["차례", "학생", "학교", "반"]);
  for (const width of [1280, 1707]) {
    const vp = page.viewportSize()!;
    await page.setViewportSize({ width, height: 897 });
    expect(await pv.evaluate((t) => t.parentElement!.scrollWidth - t.parentElement!.clientWidth), `미리 보기 ${width}: 표가 상자 안`).toBeLessThanOrEqual(1);
    await pv.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `test-results/shots/class_homeroom/돌려맡기_미리보기_${width}.png` });
    await page.setViewportSize(vp);
  }
  await expect(d.locator("[data-preview-sum]")).toContainText("이미 담임이 있던 학생 1명");
  await d.getByRole("button", { name: "적용" }).click();
  const confirm = page.locator("dialog[open]").last();
  await expect(confirm).toContainText("담임 덮어쓰기");
  await confirm.getByRole("button", { name: "적용" }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  const want = { 가상가1: "을", 가상나1: "갑", 가상가2: "을", 가상다1: "갑", 가상나2: "을", 가상가3: "갑", 가상나3: "을", 가상다2: "갑" };
  expect(await homeOf(request)).toEqual(Object.fromEntries(Object.entries(want).map(([n, t]) => [n, S.t[`가상강사${t}`]])));
  await expect(tch.locator("option", { hasText: "가상강사을" })).toHaveText("가상강사을 · 학생 4명");
  await tch.selectOption({ label: "가상강사을 · 학생 4명" });
  await expect(page.locator("[data-hr-title]")).toContainText("학생 4명");
  const t = page.getByRole("table", { name: "담임 학생 목록" });
  await expect(t.locator("tbody tr")).toHaveCount(4);
  await expect(t.locator("tbody tr").first()).toContainText("가상가1");
  expect((await t.locator("thead th").allTextContents()).slice(0, 5), "학생 표 앞 칸 차례: 이름 → 센터 → 학교 → 반(요구 1 · 화면_기준.md)").toEqual(["합계 석차", "학생", "센터", "학교", "반"]);
  expect((await t.locator("tbody tr").first().locator("td").allTextContents()).slice(2, 5).map((x) => x.trim()), "값 칸도 머리와 같은 차례").toEqual(["-", "가상중", "가상1반"]);
  for (const width of [1707, 1280]) {
    await page.setViewportSize({ width, height: 897 });
    await page.screenshot({ path: `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/class_homeroom/담임_표_${width}.png` });
  }
  // 칸 머리 정렬: 작은 것부터 → 큰 것부터 → 처음(합계 석차) 차례
  const names = async () => (await t.locator("tbody tr").allInnerTexts()).map((x) => x.match(/가상[가나다]\d/)![0]), first = await names(), kid = t.locator("thead th", { hasText: /^학생/ }), abc = ["가상가1", "가상가2", "가상나2", "가상나3"];
  await kid.click(); await expect(kid).toContainText("▲"); expect(await names()).toEqual(abc);
  await kid.click(); await expect(kid).toContainText("▼"); expect(await names()).toEqual([...abc].reverse());
  await kid.click(); await expect(kid).toHaveText("학생"); expect(await names(), "세 번째 누르면 처음 차례").toEqual(first);
  // 적용 뒤에도 반편성 줄에서 한 명씩
  await page.getByRole("tab", { name: "지금 반" }).click();
  const row = page.getByRole("table", { name: "학생·반편성 표" }).locator("tbody tr", { hasText: "가상다2" });
  await row.getByLabel("가상다2 담임").selectOption({ label: "가상강사병" });
  await expect.poll(async () => (await homeOf(request))["가상다2"]).toBe(S.t["가상강사병"]);
  await page.getByRole("tab", { name: "담임", exact: true }).click();
  await expect(tch.locator("option", { hasText: "가상강사병" })).toHaveText("가상강사병 · 학생 1명");
});

// 담임 기록의 '이전'(선생님 번호)을 반 번호로 읽어 [바뀐 내역]이 "서버 오류"만 내던 것(12-29) — 앞 시험의 돌려 맡기 · 한 명씩 바꾸기 뒤에 이어 본다
test("바뀐 내역: 담임을 바꾸고 비운 뒤에도 열림 · 선생님 이름으로 앞 → 뒤 · 되돌리기", async ({ page, request }) => {
  await owner(page, `/#/weiz/class/${S.term}/roster`);
  await shown1(page);
  const row = page.getByRole("table", { name: "학생·반편성 표" }).locator("tbody tr", { hasText: "가상다2" });
  await row.getByLabel("가상다2 담임").selectOption({ label: "가상강사갑" });
  await expect.poll(async () => (await homeOf(request))["가상다2"]).toBe(S.t["가상강사갑"]);
  await row.getByLabel("가상다2 담임").selectOption("");
  await expect.poll(async () => (await homeOf(request))["가상다2"]).toBeNull();
  await page.getByRole("button", { name: "바뀐 내역" }).click();
  const log = page.locator("dialog.drawer"), top = log.locator("tbody tr").first();
  await page.waitForTimeout(1500); // 사진은 확인 앞에서(고치기 전 코드로 돌리면 고치기 전 모습)
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.screenshot({ path: `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/class_homeroom/바뀐내역_담임.png` });
  await expect(top).toContainText("가상강사갑 → 빈칸");
  await expect(log.locator("tbody tr").nth(1)).toContainText("가상강사병 → 가상강사갑");
  await expect(log).not.toContainText("서버 오류");
  await top.getByRole("button", { name: "되돌리기" }).click();
  await page.locator("dialog[open]", { hasText: "이 내역을 되돌릴까요?" }).getByRole("button", { name: "되돌리기" }).click();
  await expect.poll(async () => (await homeOf(request))["가상다2"], "비운 담임이 되돌아옴").toBe(S.t["가상강사갑"]);
});

test("관리 › 기관 선생님: 직함 · 영역 · 지메일 · 연락처 · 비고 칸 · 편집 창 직함", async ({ page }) => {
  await owner(page, "/#/weiz/admin/org");
  await shown1(page);
  const t = page.getByRole("table", { name: "선생님 목록" });
  for (const h of ["직함", "과목", "이메일(구글 계정)", "연락처", "비고"]) await expect(t.getByRole("columnheader", { name: h })).toBeVisible();
  const r = t.locator("tbody tr", { hasText: "가상강사갑" });
  await expect(r).toContainText("팀장");
  await expect(r).toContainText("010-0000-0000");
  await expect(r).toContainText("가상 비고");
  await r.getByRole("button", { name: "가상강사갑 고치기" }).click();
  await dlg(page).getByLabel(/^직함/).fill("가상부장");
  await dlg(page).getByRole("button", { name: "저장" }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(t.locator("tbody tr", { hasText: "가상강사갑" })).toContainText("가상부장");
});

// 소수 꼬리(보이는 자리만): 서버는 반편성 합을 0.1 단위로 끊어 오지만, 받은 합에 꼬리(70.30000000000001)가 있어도 승급 · 유급 후보 글은 짧게(roster.ts numText)
test("반편성 승급 · 유급 후보: 받은 총점에 소수 꼬리가 있어도 '총점 70.3'", async ({ page }) => {
  await page.route(API, async (route) => {
    const b = route.request().postDataJSON() as J | null;
    if (b?.action !== "rosterList") return route.continue();
    const res = await route.fetch(), j = await res.json() as J;
    for (const r of (j.rows ?? []) as J[]) if (r.name === "가상가3" && r.scores) r.scores.total = 70.30000000000001;
    await route.fulfill({ response: res, json: j });
  });
  await owner(page, `/#/weiz/class/${S.term}/roster`);
  await shown1(page);
  const kpi = page.locator(`.kpi[data-cls="${S.cls[0]}"]`);
  await expect(kpi.locator("[data-promo=down]").first()).toHaveText("가상가3 합계 70.3", LOAD);
  await expect(page.locator(".content")).not.toContainText("70.3000");
  await page.unroute(API);
});

// 11월 진단 학생 리포트 인쇄: 학기에 잇지 않은 가상 모의고사 둘(준비의 11월 두 회)으로 모의고사만 리포트를 만들고 → 반 전체 인쇄를 A4 로 점검
test("인쇄물 점검: 11월 진단 학생 리포트 반 전체 인쇄(A4 미리보기)", async ({ page, request }) => {
  test.setTimeout(240_000);
  const pv = await call(request, "reportPeriods", { term_id: S.term });
  const ids = (pv.choices as J[]).map((x) => x.id);
  expect(ids.length, "학기에 잇지 않은 가상 모의고사 둘").toBe(2);
  await call(request, "setupCell", { kind: "course", id: S.course, field: "school_year", value: 2096, from: null }); // 학년도를 정해야 그 학년도 모의고사를 고를 수 있음
  const no = await seedReport((a, b) => call(request, a, b), S.term, { name: "11월 진단", only: ids });
  await owner(page, `/#/weiz/class/${S.term}/report/${S.cls[0]}/${no}`);
  const all = page.getByRole("button", { name: "반 전체 인쇄" });
  await expect(all).toBeVisible({ timeout: 20_000 });
  await page.evaluate(() => { window.print = () => {}; });
  await all.click();
  await expect(page.locator("#paper-print .paper").first()).toBeVisible();
  await auditPrint(page, `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/print_all`, "A_실전특강_11월진단_반전체");
  await page.evaluate(() => dispatchEvent(new Event("afterprint")));
});

// 담임을 학기마다(0057): 새 학기에서 고친 담임은 그 학기에만 — 앞 학기를 열면 앞 학기 담임 그대로
test("담임은 학기마다: 새 학기에서 반 담임 · 학생 담임을 바꿔도 앞 학기는 그대로", async ({ page, request }) => {
  const kid = async (term: number) => (await call(request, "rosterList", { course_id: S.course, term_id: term })).rows.find((r: J) => r.name === "가상가1").homeroom_staff_id;
  const old = await kid(S.term);
  expect(old).toBe(S.t["가상강사을"]);
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "가상 다음 학기", starts_on: "2027-01-01", ends_on: "2027-06-30" });
  const t2 = (await call(request, "classMeta")).terms.find((t: J) => t.name === "가상 다음 학기").id as number;
  await owner(page, `/#/weiz/class/${t2}/setup`);
  await shown1(page);
  const cls = page.getByRole("table", { name: "반 목록" }).locator("tbody tr", { hasText: "가상1반" });
  await cls.getByRole("button", { name: "가상1반 고치기" }).click();
  await expect(dlg(page).getByTestId("set-home-term")).toContainText("(가상 다음 학기)부터 바뀝니다");
  await dlg(page).getByLabel("반 담임").selectOption({ label: "가상강사병" });
  await dlg(page).getByRole("button", { name: "저장" }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(cls).toContainText("가상강사병");
  await page.goto(`/#/weiz/class/${t2}/roster`);
  const row = page.getByRole("table", { name: "학생·반편성 표" }).locator("tbody tr", { hasText: "가상가1" });
  await row.getByLabel("가상가1 담임").selectOption({ label: "가상강사병" });
  await expect.poll(() => kid(t2)).toBe(S.t["가상강사병"]);
  await expect(page.getByTestId("class-homeroom")).toContainText("반 담임(가상 다음 학기): 가상1반 가상강사병");
  // 앞 학기
  await page.goto(`/#/weiz/class/${S.term}/roster`);
  await expect(page.getByTestId("class-homeroom")).toContainText("반 담임(가상 학기): 가상1반 정하지 않음", LOAD);
  await expect(row.getByLabel("가상가1 담임").locator("option:checked")).toHaveText("가상강사을");
  expect(await kid(S.term)).toBe(old);
});

// 0057 학기마다 담임: 뒤 학기에서 고른 담임은 이어받던 분과 같아도 그 학기에 적힌다(전에는 저장되는 줄이 없어 앞 학기를 고치면 말없이 따라 바뀜 — 12-31 다시 해 보기)
test("뒤 학기 담임: '(이어받음)'으로 보임 → 같은 분을 골라도 이 학기에 적힘 → 앞 학기를 고쳐도 그대로 · 반 담임도 · 나눠 주기는 미리 본 뒤 달라지면 적용하지 않고 알림", async ({ page, request }) => {
  test.setTimeout(180_000);
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "가상 뒤 학기", starts_on: "2027-07-01", ends_on: "2027-12-31" });
  const t2 = (await call(request, "classMeta")).terms.find((t: J) => t.name === "가상 뒤 학기").id as number, KID = "가상가2"; // 앞 시험이 사이 학기에 적은 가상가1 · 가상1반은 피함
  const homes = async (term: number) => Object.fromEntries((await call(request, "rosterList", { course_id: S.course, term_id: term })).rows.map((r: J) => [r.name, r.homeroom_staff_id]));
  const put = async (term: number, name: string, to: string) => { const from = (await homes(term))[name]; await call(request, "rosterSave", { course_id: S.course, term_id: term, student_id: S.sid[name], field: "homeroom_staff_id", value: to, from }); };
  await put(S.term, KID, S.t["가상강사을"]);
  await page.setViewportSize({ width: 1707, height: 897 });
  await owner(page, `/#/weiz/class/${t2}/roster`);
  await shown1(page);
  const sel = page.getByRole("table", { name: "학생·반편성 표" }).getByLabel(`${KID} 담임`), shown = () => sel.evaluate((e) => (e as HTMLSelectElement).selectedOptions[0].textContent);
  await expect(sel).toBeVisible(LOAD);
  await expect.poll(shown).toBe("↳ 가상강사을");
  await expect(page.getByTestId("class-homeroom")).toContainText("이어받습니다(이름 앞 ↳)");
  for (const w of [1707, 1280] as const) await prPhoto(page, PR, `homeroom-inherited-${w}`, w);
  await sel.selectOption({ label: "가상강사을" });
  await expect.poll(shown, "이 학기에 적힘").toBe("가상강사을");
  await put(S.term, KID, S.t["가상강사갑"]);
  expect([(await homes(S.term))[KID], (await homes(t2))[KID]], "앞 학기를 고쳐도 그대로").toEqual([S.t["가상강사갑"], S.t["가상강사을"]]);
  await page.reload();
  await shown1(page);
  await expect(sel).toBeVisible(LOAD);
  await expect.poll(shown).toBe("가상강사을");
  // 돌려 맡기: 미리 본 사이 다른 분이 담임을 바꿈
  await page.getByRole("tab", { name: "담임", exact: true }).click();
  await page.getByRole("button", { name: "담임 차례로 나눠 주기" }).click();
  const d = dlg(page).last();
  await d.getByRole("button", { name: "미리 보기" }).click();
  await expect(d.locator("[data-preview-sum]")).toContainText("바뀌는 학생");
  await put(t2, KID, S.t["가상강사병"]);
  const go = async () => { await d.getByRole("button", { name: "적용", exact: true }).click(); const q = page.locator("dialog[open]", { hasText: "담임 덮어쓰기" }); await q.getByRole("button", { name: "적용", exact: true }).click(); };
  await go();
  await expect(d.getByTestId("hr-stale")).toContainText("적용하지 않았습니다");
  expect((await homes(t2))[KID], "아직 쓰지 않음").toBe(S.t["가상강사병"]);
  await d.getByTestId("hr-stale").scrollIntoViewIfNeeded();
  for (const w of [1707, 1280] as const) await prPhoto(page, PR, `homeroom-rotate-stale-${w}`, w);
  await go();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  const now = await homes(t2);
  for (const [name] of STU) await put(S.term, name, S.t["가상강사병"]);
  expect(await homes(t2), "앞 학기를 모두 고쳐도 나눠 준 담임은 그대로").toEqual(now);
  // 반 담임: 설정 창에서도 같음
  const cls = (await call(request, "classMeta")).classes.find((c: J) => c.name === "가상2반") as J, home = async (term: number) => (await call(request, "focusData", { term_id: term })).classes.find((c: J) => c.id === cls.id).homeroom_staff_id;
  const cell = async (term: number, value: string) => await call(request, "setupCell", { kind: "class", id: cls.id, term_id: term, field: "homeroom_staff_id", value, from: await home(term) });
  await cell(S.term, S.t["가상강사갑"]);
  await page.goto(`/#/weiz/class/${t2}/setup`); await page.reload();
  await shown1(page);
  await page.getByRole("table", { name: "반 목록" }).locator("tbody tr", { hasText: cls.name }).getByRole("button", { name: /고치기$/ }).click(LOAD);
  const cs = dlg(page).getByLabel("반 담임");
  expect(await cs.evaluate((e) => (e as HTMLSelectElement).selectedOptions[0].textContent)).toBe("가상강사갑 (이어받음)");
  await cs.selectOption({ label: "가상강사갑" });
  await dlg(page).getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await cell(S.term, S.t["가상강사병"]);
  expect([await home(S.term), await home(t2)]).toEqual([S.t["가상강사병"], S.t["가상강사갑"]]);
});
