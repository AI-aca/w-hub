// 실전특강 › 주간 기록을 처음 열 때 잡는 주(총괄 결정 2026-12-29): 왼쪽 메뉴로 들어오면(주소에 주가 없으면) 이번 주에 고른 반 · 과목 수업이 있으면 그 주 → 없으면 기록이 있는 가장 최근 주 → 그것도 없으면 전처럼.
//   반 · 과목을 바꿔도 주는 그대로. 주 고르기의 날짜는 고른 반 · 과목의 그 주 수업 날(없으면 '수업 없음'), 기록이 있는 주는 '기록 있음'.
// 자료는 모두 가상(날짜는 돌리는 날에 맞춰 만듦). 사진은 SHOTS_DIR 아래 week_open/(왼쪽 위에 번호).
import { mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
type J = Record<string, any>; // deno-lint-ignore no-explicit-any
const S: J = {};
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/week_open`;
const LOAD = { timeout: 20_000 };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// 이번 주 월요일(한국 날짜)에서 n 주 · d 일 뒤
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
const plus = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const mon = plus(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
const day = (w: number, d: number) => plus(mon, 7 * w + d); // d: 월 0 ~ 토 5 · 일 6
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

const md = (d: string) => `${d.slice(5)} (${"일월화수목금토"[new Date(`${d}T00:00:00Z`).getUTCDay()]})`;
const wk = (page: Page) => page.locator(".head .cond").getByLabel("주", { exact: true });
const opts = async (page: Page) => (await wk(page).locator("option").allInnerTexts()).map((x) => x.trim());
const picked = (page: Page) => wk(page).locator("option:checked");
/** 왼쪽 메뉴로 들어옴(주소에 주가 없음) */
const menu = async (page: Page) => {
  await page.locator(".side").getByRole("link", { name: "수업 현황", exact: true }).click();
  await expect(page.getByRole("heading", { name: "수업 현황", exact: true })).toBeVisible(LOAD);
  await page.locator(".side").getByRole("link", { name: "주간 기록", exact: true }).click();
  await expect(wk(page)).toBeVisible(LOAD);
  await expect(page.locator(".main .loading")).toHaveCount(0, LOAD);
};
/** 고르기 칸을 편 모습으로 찍음(브라우저가 띄우는 목록은 사진에 안 나와, 찍는 동안만 줄을 다 보이게) */
const shotOpen = async (page: Page, no: number, name: string) => {
  await wk(page).evaluate((e: HTMLSelectElement) => { e.size = e.options.length; e.style.cssText += ";height:auto;position:absolute;z-index:50;background-image:none"; });
  await shot(page, no, name);
  await wk(page).evaluate((e: HTMLSelectElement) => { e.removeAttribute("size"); for (const k of ["height", "position", "z-index", "background-image"]) e.style.removeProperty(k); });
};

test("준비", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly')`);
  S.owner = await token(request, "owner@test.kr");
  await call(request, "classSetup", { kind: "course", name: "가상 과정" });
  const course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: course, name: "가상 학기", starts_on: day(-6, 0), ends_on: day(1, 6) });
  for (const name of ["대수", "기하"]) await call(request, "classSetup", { kind: "subject", course_id: course, name, category: "수학" });
  for (const name of ["가상A반", "가상B반"]) await call(request, "classSetup", { kind: "class", course_id: course, name });
  const m = await call(request, "classMeta"), sub = (n: string) => m.subjects.find((x: J) => x.name === n).id, cls = (n: string) => m.classes.find((x: J) => x.name === n).id;
  Object.assign(S, { term: m.terms[0].id, a: cls("가상A반"), b: cls("가상B반"), geo: sub("기하"), alg: sub("대수") });
  // 토요일 대수(두 반) · 일요일 기하(A반, 5주차는 없음). 이번 주에는 수업이 없다
  S.id = {};
  const add = async (w: number, d: number, label: string, cells: J[]) => (await call(request, "sessionSave", { term_id: S.term, on_date: day(w, d), start_t: "10:00", end_t: "12:00", week_label: label, cells })).sessions.find((x: J) => x.on_date === day(w, d)).id;
  for (let n = 1; n <= 5; n++) {
    S.id[`대수${n}`] = await add(n - 7, 5, `${n}주차`, [S.a, S.b].map((class_id) => ({ class_id, subject_id: S.alg, staff_id: null })));
    if (n < 5) S.id[`기하${n}`] = await add(n - 7, 6, `${n}주차`, [{ class_id: S.a, subject_id: S.geo, staff_id: null }]);
  }
  for (const [name, class_id] of [["가상학생가", S.a], ["가상학생나", S.a], ["가상학생다", S.b]]) {
    const s = await call(request, "studentSave", { name });
    await call(request, "rosterAdd", { course_id: course, student_ids: [s.id] });
    const r = (await call(request, "rosterList", { course_id: course })).rows.find((x: J) => x.student_id === s.id);
    await call(request, "rosterSave", { course_id: course, student_id: s.id, ver: r.ver, class_id });
    // 기록: A반 대수 1 · 3주차, 기하 2 · 4주차. B반은 없음
    if (class_id === S.a) for (const k of ["대수1", "대수3", "기하2", "기하4"]) await call(request, "recordSave", { session_id: S.id[k], class_id, student_id: s.id, field: "hw", value: "A" });
  }
});

test("왼쪽 메뉴로 들어오면 기록이 있는 가장 최근 주 · 주 고르기는 고른 반 · 과목의 수업 날과 '기록 있음'", async ({ page }) => {
  await enter(page, "owner@test.kr", "원장", `class/${S.term}/overview`);
  await menu(page);
  await shot(page, 1, "메뉴로_처음_들어온_모습");
  await shotOpen(page, 2, "주_고르기를_편_모습_대수");
  await page.goto(`/#/weiz/class/${S.term}/week/now/${S.a}/${S.geo}`);
  await expect(page.locator(".head .cond").getByLabel("과목", { exact: true })).toHaveValue(String(S.geo), LOAD);
  await shotOpen(page, 3, "주_고르기를_편_모습_기하");
  // 기하: 이번 주 수업이 없음 → 기록이 있는 가장 최근 주 = 4주차. 5주차에는 기하 수업이 없음
  await expect(picked(page)).toHaveText(`4주차 · ${md(day(-3, 6))} · 기록 있음`);
  expect(await opts(page)).toEqual([`1주차 · ${md(day(-6, 6))}`, `2주차 · ${md(day(-5, 6))} · 기록 있음`, `3주차 · ${md(day(-4, 6))}`, `4주차 · ${md(day(-3, 6))} · 기록 있음`, "5주차 · 수업 없음"]);
  // 메뉴로 다시(A반 대수): 3주차
  await menu(page);
  await expect(picked(page)).toHaveText(`3주차 · ${md(day(-4, 5))} · 기록 있음`);
  await expect(page.getByLabel("가상학생가 과제", { exact: true })).toHaveValue("A", LOAD);
  // 과목을 바꿔도 주는 그대로, 날짜만 그 과목의 날로
  await page.locator(".head .cond").getByLabel("과목", { exact: true }).selectOption(String(S.geo));
  await expect(picked(page)).toHaveText(`3주차 · ${md(day(-4, 6))}`, LOAD);
  await page.locator(".head .cond").getByLabel("반", { exact: true }).selectOption(String(S.b));
  await expect(page.locator(".head .cond").getByLabel("과목", { exact: true })).toHaveValue(String(S.alg), LOAD);
  await expect(picked(page)).toHaveText(`3주차 · ${md(day(-4, 5))}`);
});

test("기록이 하나도 없는 반은 전처럼 마지막 수업 주 · 방금 넣은 기록도 다음에 들어올 때 셈 · 이번 주에 수업이 있으면 기록이 없어도 그 주", async ({ page, request }) => {
  await enter(page, "owner@test.kr", "원장", `class/${S.term}/week/now/${S.b}/${S.alg}`);
  await expect(picked(page)).toHaveText(`5주차 · ${md(day(-2, 5))}`, LOAD);
  // A반 대수 5주차에 하나 넣음 → 고르기에 바로 '기록 있음', 메뉴로 다시 들어오면 5주차
  await page.locator(".head .cond").getByLabel("반", { exact: true }).selectOption(String(S.a));
  await page.getByLabel("가상학생가 과제", { exact: true }).selectOption("B");
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  await expect(picked(page)).toHaveText(`5주차 · ${md(day(-2, 5))} · 기록 있음`, LOAD);
  await menu(page);
  await expect(picked(page)).toHaveText(`5주차 · ${md(day(-2, 5))} · 기록 있음`);
  // 이번 주 토요일에 대수 수업이 생기면 그 주(기록은 아직 없음)
  await call(request, "sessionSave", { term_id: S.term, on_date: day(0, 5), start_t: "10:00", end_t: "12:00", week_label: "6주차", cells: [{ class_id: S.a, subject_id: S.alg, staff_id: null }] });
  await page.reload();
  await menu(page);
  await expect(picked(page)).toHaveText(`6주차 · ${md(day(0, 5))}`);
  await shot(page, 4, "이번_주에_수업이_있을_때");
});

test("주차 이름이 같은 수업이 멀리 떨어져 있어도(학기 끝에 '1주차') 그 사이의 주를 1주차로 보지 않음", async ({ page, request }) => {
  await call(request, "sessionSave", { term_id: S.term, on_date: day(1, 6), start_t: "15:00", end_t: "17:00", week_label: "1주차", cells: [{ class_id: S.b, subject_id: S.geo, staff_id: null }] });
  // B반 대수는 기록이 없어 지금 주로 연다 — 이번 주 수업이 있는 6주차(고치기 전에는 1주차)
  await enter(page, "owner@test.kr", "원장", `class/${S.term}/overview`);
  await page.goto(`/#/weiz/class/${S.term}/week/now/${S.b}/${S.alg}`);
  await expect(page.locator(".head .cond").getByLabel("과목", { exact: true })).toHaveValue(String(S.alg), LOAD);
  await shot(page, 5, "1주차가_둘_떨어져_있을_때_여는_주");
  await prPhoto(page, 828, "week-open");
  await expect.soft(picked(page)).toHaveText("6주차 · 수업 없음");
  await page.goto(`/#/weiz/class/${S.term}/week/fill`);
  const now = page.locator(".main table.t tbody tr").filter({ hasText: "이번 주" });
  await expect(now).toHaveCount(1, LOAD);
  await shot(page, 6, "1주차가_둘_떨어져_있을_때_입력_현황");
  await prPhoto(page, 828, "week-fill");
  await expect.soft(now).toContainText("6주차");
  // 옛 주소(회차 번호 · 반)로 열어도 그 회차의 주
  await page.goto(`/#/weiz/class/${S.term}/input/${S.id["대수3"]}/${S.a}`);
  await expect.soft(picked(page)).toHaveText(new RegExp("^3주차 "), LOAD);
});
