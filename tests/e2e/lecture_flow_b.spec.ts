// 실전특강 걷기에서 나온 것 고치기(총괄 묶음 나, 2026-12-25): 여러 주 수업 한꺼번에 만들기 '몇 주' · 시험 1 · 2회 학기의 [리포트 만들기] · 최종 종합 아래 셈한 범위 ·
// 이번 주에 수업이 없을 때의 말(마지막 수업 주 · 밀린 입력) · 셈 방식을 바꿀 때 안 보이게 되는 칸 · 시험 날은 모의고사 시행일 하나만 · 과목 이름과 영역 이름이 다를 때 알림.
// 자료는 모두 가상(날짜는 돌리는 날에 맞춰 만듦). 사진은 SHOTS_DIR 아래 lecture_flow_b/(왼쪽 위에 번호).
import { mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";
import { seedTermMock } from "./term_mock_seed";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
type J = Record<string, any>; // deno-lint-ignore no-explicit-any
const S: J = {};
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/lecture_flow_b`;
const LOAD = { timeout: 20_000 };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// 이번 주 월요일(한국 날짜)에서 n 주 · d 일 뒤
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
const plus = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const mon = plus(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
const day = (w: number, d: number) => plus(mon, 7 * w + d); // d: 월 0 ~ 토 5 · 일 6
const md = (d: string) => d.slice(5);
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
/** 사진: 1707 x 897, 왼쪽 위 번호. 위 띠(작업공간 · 계정 이름)는 가린다. 번호는 열린 창 위에도 보이게 창 안에도 붙인다 */
async function shot(page: Page, no: number, name: string): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  await page.setViewportSize({ width: 1707, height: 897 });
  const tag = `content:"${no}";position:fixed;left:8px;top:8px;z-index:99999;background:#c00;color:#fff;font:700 22px/34px sans-serif;width:34px;text-align:center;border-radius:17px`;
  await page.addStyleTag({ content: `.top .ws-switch,.top .chip.wsname{visibility:hidden}.paper-org{visibility:hidden}body::after{${tag}}` });
  await page.mouse.move(1, 1);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/${String(no).padStart(2, "0")}_${name}.png` });
}
async function enter(page: Page, email: string, name: string, path: string): Promise<void> {
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.goto("/");
  await loginAs(page, email, name);
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible(LOAD);
  await page.goto(`/#/weiz/${path}`);
}
const dlg = (page: Page) => page.locator("dialog[open]").last();

test("준비: 이번 주에 수업이 없는 학기 · 과목 대수 · 생물 · 통합과학 · 이은 가상 시험 둘(영역은 대수 · 생명과학) · 시행일 없는 시험 하나", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly', 'scores_mock')`);
  S.owner = await token(request, "owner@test.kr");
  await call(request, "userSave", { email: "fb1@test.kr", name: "가상통합샘", status: "approved", memberships: ["class", "scores_weekly", "scores_mock"].map((a) => ({ workspace_id: "weiz", area: a, role: "editor" })) });
  await call(request, "staffSave", { name: "가상통합샘", email: "fb1@test.kr" });
  await call(request, "staffSave", { name: "가상대수샘" });
  await call(request, "classSetup", { kind: "course", name: "가상 흐름과정" });
  const course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: course, name: "가상 학기", starts_on: day(-8, 0), ends_on: day(8, 6) });
  for (const [name, category] of [["대수", "수학"], ["생물", "과학"], ["통합과학", "과학"]]) await call(request, "classSetup", { kind: "subject", course_id: course, name, category });
  await call(request, "classSetup", { kind: "class", course_id: course, name: "가상A반" });
  const m = await call(request, "classMeta"), sub = (n: string) => m.subjects.find((x: J) => x.name === n).id;
  S.term = m.terms[0].id; S.cls = m.classes[0].id; S.course = course;
  const staff = (n: string) => m.staff.find((x: J) => x.name === n).id;
  const cell = (n: string) => [{ class_id: S.cls, subject_id: sub(n), staff_id: n === "통합과학" ? staff("가상통합샘") : n === "대수" ? staff("가상대수샘") : null }];
  await call(request, "slotSave", { term_id: S.term, weekday: 6, start_t: "10:00", end_t: "12:00", cells: cell("대수") });
  await call(request, "slotSave", { term_id: S.term, weekday: 0, start_t: "14:00", end_t: "16:00", cells: cell("생물") });
  let first = 0;
  for (const [w, label] of [[-4, "1주차"], [-3, "2주차"]] as [number, string][]) {
    const d = await call(request, "sessionSave", { term_id: S.term, on_date: day(w, 5), start_t: "10:00", end_t: "12:00", week_label: label, cells: cell("대수") });
    first ||= d.sessions[0].id;
    await call(request, "sessionSave", { term_id: S.term, on_date: day(w, 6), start_t: "14:00", end_t: "16:00", week_label: label, cells: cell("생물") });
  }
  await call(request, "sessionSave", { term_id: S.term, on_date: day(-3, 6), start_t: "17:00", end_t: "18:00", week_label: "2주차", cells: cell("통합과학") });
  // 휴강: 세 주 뒤 토 · 일 모두, 네 주 뒤 일요일만
  for (const on_date of [day(3, 5), day(3, 6), day(4, 6)]) await call(request, "sessionSave", { term_id: S.term, on_date, kind: "holiday", note: "가상 휴강", cells: [] });
  const ids: string[] = [];
  for (const name of ["가상학생가", "가상학생나", "가상학생다"]) {
    const s = await call(request, "studentSave", { name });
    await call(request, "rosterAdd", { course_id: course, student_ids: [s.id] });
    const r = (await call(request, "rosterList", { course_id: course })).rows.find((x: J) => x.student_id === s.id);
    await call(request, "rosterSave", { course_id: course, student_id: s.id, ver: r.ver, class_id: S.cls });
    ids.push(s.id);
  }
  await call(request, "recordSave", { session_id: first, class_id: S.cls, student_id: ids[0], field: "test", value: 80 }); // 기록이 있어야 기준을 바꿀 때 묻는다
  const c = (a: string, b: J) => call(request, a, b);
  for (const [round, w] of [[1, -4], [2, -3]]) {
    const { aid } = await seedTermMock(c, { term_id: S.term, school_year: 2026, round, date: day(w, 5), mathMax: 50, sciMax: 50, rows: ids.map((student_id, i) => ({ student_id, m: 45 - 10 * i, s: 40 - 10 * i })) });
    sql(`update assess.items set area = '생명과학' where assessment_id = ${aid} and area = '물리'`);
    S.aid = aid;
  }
  S.nodate = (await call(request, "mockCreate", { school_year: 2026, round: 3, title: "가상 시행일 없는 모의" })).id;
});

test("시간표 [여러 주 수업 한꺼번에 만들기]: 몇 주 = 5 → 미리 보기 · 휴강 건너뜀 · 다음 번호로 이어 만듦", async ({ page }) => {
  await enter(page, "owner@test.kr", "원장", `class/${S.term}/summary`);
  await page.getByRole("button", { name: "여러 주 수업 한꺼번에 만들기" }).click();
  await dlg(page).getByLabel("토요일 날짜").fill(day(1, 5));
  await dlg(page).getByLabel("일요일 날짜").fill(day(1, 6));
  const plan = dlg(page).getByTestId("batch-plan");
  await expect(plan).toContainText("1주 만듦: 3주차");
  await dlg(page).getByLabel("몇 주").fill("5");
  await expect(plan).toContainText("5주 가운데 4주 만듦(3주차 ~ 6주차) · 1주는 모두 휴강이라 건너뜀");
  await expect(plan).toContainText("휴강이라 건너뜀: ");
  await shot(page, 1, "주차_일괄_생성_창");
  await dlg(page).getByRole("button", { name: "복사해 만들기" }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0, LOAD);
  await expect(page.locator("#toasts")).toContainText("5주 가운데 4주 만듦(3주차 ~ 6주차) · 1주는 모두 휴강이라 건너뜀. 새로 만든 회차 7개.");
  const rows = page.locator("table.tt tbody tr");
  await expect(rows.filter({ hasText: day(5, 5) })).toHaveCount(1, LOAD);
  for (const [w, label] of [[1, "3주차"], [2, "4주차"], [4, "5주차"], [5, "6주차"]] as [number, string][]) await expect(rows.filter({ hasText: day(w, 5) })).toContainText(label);
  await expect(rows.filter({ hasText: day(3, 5) }), "휴강 날은 휴강 줄만").toHaveCount(1);
  await expect(rows.filter({ hasText: day(4, 6) })).toHaveCount(1);
  await rows.filter({ hasText: day(1, 5) }).scrollIntoViewIfNeeded();
  await shot(page, 2, "만들어진_회차");
});

test("이번 주에 수업이 없으면: 입력 현황은 '마지막 수업 주', 홈 할 일은 '밀린 입력'", async ({ page }) => {
  await enter(page, "owner@test.kr", "원장", `class/${S.term}/status`);
  const t = page.getByRole("table", { name: "주간 기록 안 쓴 곳" });
  await expect(t).toBeVisible(LOAD);
  await expect(t.locator("tr", { hasText: "마지막 수업 주" })).toContainText("2주차");
  await expect(t).not.toContainText("이번 주");
  await shot(page, 3, "입력_현황");
  await page.goto("/#/weiz/home");
  const g = page.locator('.ht-g[data-key="weekly_missing"]');
  await expect(g).toBeVisible(LOAD);
  await expect(g.locator(".ht-u")).toHaveText("밀린 입력");
  await shot(page, 4, "홈");
});

test("학생 리포트: 시험 2회 → [리포트 만들기](처음 고른 값 그대로) → 목록 · 최종 종합 아래 셈한 범위", async ({ page, request }) => {
  await enter(page, "owner@test.kr", "원장", `class/${S.term}/report`);
  await expect(page.getByTestId("rp-none")).toContainText("아직 만든 리포트가 없습니다", LOAD);
  await expect(page.getByTestId("rp-none")).toContainText("만들어도 학부모에게 나가는 것은 없습니다.");
  await shot(page, 5, "리포트_빈_자리");
  await page.getByRole("button", { name: "리포트 만들기" }).click();
  const d = page.getByRole("dialog", { name: "리포트 만들기" });
  await expect(d.getByLabel("리포트 이름")).toHaveValue("1번째 리포트");
  await expect(d.getByLabel("시작 주").locator("option:checked")).toHaveText(/1주차/);
  // 끝 주의 처음 값 = 기록이 있는 마지막 주(1주차). 2주차로 늘리면 그 주에 본 2회도 골라짐
  await expect(d.getByLabel("끝 주").locator("option:checked")).toHaveText(/1주차/);
  await expect(d.getByLabel("1회 넣기")).toBeChecked(); await expect(d.getByLabel("2회 넣기")).not.toBeChecked();
  await d.getByLabel("끝 주").selectOption({ label: (await d.getByLabel("끝 주").locator("option", { hasText: "2주차" }).innerText()).trim() });
  for (const n of [1, 2]) await expect(d.getByLabel(`${n}회 넣기`), "범위 안에 본 시험이 처음부터 골라져 있음").toBeChecked();
  await shot(page, 6, "리포트_만들기_창");
  await d.getByRole("button", { name: "만들기", exact: true }).click();
  const list = page.getByRole("table", { name: "학생 리포트 목록" });
  await expect(list.locator("tbody tr").filter({ hasText: "가상학생가" })).toBeVisible(LOAD);
  expect((await call(request, "reportSets", { term_id: S.term })).sets.map((p: J) => [p.no, p.name, p.n])).toEqual([[1, "1번째 리포트", 3]]);
  await list.locator("tbody tr").filter({ hasText: "가상학생가" }).locator(".pv-open").click();
  const v = page.getByRole("dialog", { name: "학생 리포트" });
  await expect(v.getByTestId("rp-upto").first()).toHaveText(/^1주차.* 기록으로 계산$/, LOAD);
  await shot(page, 7, "리포트_셈한_범위");
});

test("평가·경보 기준: 셈 방식을 바꿔 저장하면 안 보이게 되는 칸 한 줄 · 시험 날은 모의고사 시행일을 보여 주기만", async ({ page }) => {
  await enter(page, "owner@test.kr", "원장", `class/${S.term}/rules`);
  // 과정의 학년도를 정하면 시행일 없는 시험도 목록에 보이고, 왜 안 들어가는지 · 어디서 넣는지 알린다
  sql(`update class.courses set school_year = 2026 where id = ${S.course}`);
  await page.reload();
  const row = page.getByRole("table", { name: "평가에 넣는 모의고사 표" }).locator("tbody tr").filter({ hasText: "가상 시행일 없는 모의" }), tick = row.getByLabel(/평가 · 리포트에 넣기$/);
  await expect(row).toContainText("시험 날이 없어 아직 안 들어감 — 모의고사 설정에서 시행일을 넣으세요", LOAD);
  await expect(tick).toBeChecked();
  await expect(page.getByLabel("시험 날")).toHaveCount(0);
  await row.scrollIntoViewIfNeeded();
  await shot(page, 8, "시험_날");
  sql(`update assess.assessments set date = '${day(1, 5)}' where id = ${S.nodate}`);
  await page.reload();
  await expect(row).toContainText(day(1, 5), LOAD);
  await expect(row).not.toContainText("안 들어감");
  await tick.click();
  await expect(row.getByLabel("2026학년도 3회 석차 기준")).toHaveCount(0, LOAD); // 점수가 없는 시험은 묻지 않고 바로 빠짐 — 아래 시험의 셈은 그대로
  await page.getByLabel("테스트", { exact: true }).last().selectOption("review");
  await page.getByRole("button", { name: "저장", exact: true }).first().click();
  await expect(dlg(page)).toContainText("주간 기록에서 '테스트(점수)' 칸이 안 보이고 '복습 차수' 칸이 나옵니다(셈 방식을 되돌리면 전에 넣은 값이 다시 보임).");
  await shot(page, 9, "셈_방식_물음");
  await dlg(page).getByRole("button", { name: "취소" }).click();
});

test("과목 이름과 영역 이름: 생물 = 생명과학은 이어짐, 통합과학은 설정에서 알림 · 그 과목 선생님에게는 무엇을 하면 되는지", async ({ page }) => {
  await enter(page, "owner@test.kr", "원장", `class/${S.term}/setup`);
  const warn = page.getByTestId("no-area");
  await expect(warn).toContainText("같은 이름의 영역이 없는 과목: 통합과학.", LOAD);
  await expect(warn).toContainText("있는 영역 — 과학: 생명과학");
  await warn.scrollIntoViewIfNeeded();
  await shot(page, 10, "과목_영역_알림");
});

test("맞는 영역이 없는 과목 선생님의 점수 입력 화면", async ({ page }) => {
  await enter(page, "fb1@test.kr", "가상통합샘", `mock/${S.aid}/input`);
  await expect(page.getByTestId("mock-own")).toContainText("관리자가 실전특강 설정에서 과목 이름을 모의고사 영역 이름과 맞추면 넣을 수 있습니다", LOAD);
  await shot(page, 11, "점수_입력_알림");
});

test("과목 하위 3: 세 명 반에서도 그 과목 반 평균보다 낮은 학생만", async ({ page }) => {
  await enter(page, "owner@test.kr", "원장", `class/${S.term}/care`);
  const cond = page.locator(".head .cond");
  await cond.getByLabel("모아 보기", { exact: true }).selectOption("teacher", LOAD);
  await cond.getByLabel("선생님", { exact: true }).selectOption({ label: "가상대수샘" });
  const low = page.locator('table.fu tbody tr[data-kind="low3"]');
  await expect(low, "가 90 · 나 70 · 다 50 — 예전에는 셋 다").toHaveCount(1, LOAD);
  await expect(low).toContainText("가상학생다");
  await shot(page, 13, "과목_하위_3");
});
