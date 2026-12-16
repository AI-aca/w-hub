// 학생 요약 옆 창 — 뼈대 9절(표를 보면서 한 학생의 자세한 것을 읽는 일은 옆 창). 항목 117 학생 화면 옆 창 묶음 4·5번.
//   다른 메뉴 표(실전특강 학생·반편성, 모의고사 성적 입력 등 13곳)의 학생 이름을 보통으로 누르면 화면을 옮기지 않고 옆 창: 이름·학교·학년·센터·구분 칩 ·
//   일마다 지금 상태 한 줄(학생 화면 탭 아래 한 줄과 같은 말) · 맨 아래 [학생 화면 열기]. 뒤 표는 그대로 보이고, 닫으면 누른 이름으로 커서가 돌아온다.
//   Ctrl·가운데 누름은 링크 그대로(새 탭). 학생 권한이 없으면 이름이 링크가 아니고, 센터 밖 학생이면 옆 창을 열지 않고 예전처럼 옮긴다.
//   1440·390 두 폭. 자료는 모두 가상.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const WS = "weiz";
const I: J = {};
const Y = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/students_sheets`;
/** 열림 움직임이 끝난 뒤(2초까지) */
const calm = (page: Page) => page.evaluate(() => Promise.race([Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))), new Promise((ok) => setTimeout(ok, 2_000))]));
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await calm(page); await page.screenshot({ path: `${OUT}/${name}.png` }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}, tk = I.owner): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: WS, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const open = async (page: Page, path: string, email = "owner@test.kr") => { await prepare(page); await page.goto("/"); await loginAs(page, email); await page.goto(path); };
const sheet = (page: Page, name: string) => page.getByRole("dialog", { name });
const roster = () => `/#/${WS}/class/${I.term}/roster`;
const nameLink = (page: Page, name: string) => page.locator(".main table").getByRole("link", { name, exact: true });

test("준비: 실전특강 과정·학기·반 · 가상 학생 셋(둘째 센터 하나) · 모의고사 응시 · 권한 계정(수업만 / 학생은 첫 센터만)", async ({ request }) => {
  I.owner = await token(request, "owner@test.kr", "원장");
  sql(`update core.workspace_areas set ready = true where workspace_id = '${WS}' and area in ('class', 'scores_mock')`);
  const cs = ((await call(request, "me")).centers as J[]).filter((c) => c.workspace_id === WS);
  I.c1 = cs[0].id; I.c2 = cs[1].id;
  I.옆가 = (await call(request, "studentSave", { name: "옆가", center_id: I.c1, school_name: "가상중" })).id;
  I.옆나 = (await call(request, "studentSave", { name: "옆나", center_id: I.c1, school_name: "가상중" })).id;
  I.옆다 = (await call(request, "studentSave", { name: "옆다", center_id: I.c2, school_name: "가상중" })).id;
  await call(request, "classSetup", { kind: "course", name: "가상 실전특강반" });
  let meta = await call(request, "classMeta");
  I.course = meta.courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: I.course, name: "올해 학기", starts_on: `${Y}-01-01`, ends_on: `${Y}-12-31` });
  await call(request, "classSetup", { kind: "class", course_id: I.course, name: "S1반" });
  meta = await call(request, "classMeta");
  I.term = meta.terms[0].id;
  await call(request, "rosterAdd", { course_id: I.course, student_ids: [I.옆가, I.옆나, I.옆다] });
  const e = (await call(request, "rosterList", { course_id: I.course })).rows.find((r: J) => r.student_id === I.옆가);
  await call(request, "rosterSave", { course_id: I.course, student_id: I.옆가, ver: e.ver, class_id: meta.classes[0].id, scores: e.scores, note: e.note, status: e.status });
  I.mock = (await call(request, "mockCreate", { school_year: Y + 2, round: 1, title: "가상 모의" })).id;
  // 성적 입력 표가 그려지게 문항 하나씩(click_audit_seed 와 같은 칸)
  const g = await call(request, "mockGet", { id: I.mock });
  const it = (no: string, area: string) => [{ id: null, no, area, max: 10 }];
  await call(request, "mockConfigSave", { id: I.mock, ver: g.exam.ver, revs: g.exam.revs, school_year: Y + 2, round: 1, title: g.exam.title, date: `${Y}-03-14`, conv: g.exam.conv, memo: "",
    areas: g.exam.areas, in_mock_total: true, class_session_id: null, items: { math: it("1", "대수"), sci: it("1", "물리") }, cutoffs: [] });
  await call(request, "mockTakerAdd", { id: I.mock, student_ids: [I.옆가] });
  const m = (area: string, role: string, center_ids: number[] | null = null) => ({ workspace_id: WS, area, role, center_ids });
  for (const [email, name, ms] of [
    ["sh-cls@test.kr", "수업만", [m("class", "viewer")]],
    ["sh-c1@test.kr", "학생첫센터", [m("class", "viewer"), m("students", "viewer", [I.c1])]],
  ] as [string, string, J[]][]) {
    await token(request, email, name);
    await call(request, "userSave", { email, status: "approved", memberships: ms });
  }
});

for (const [w, h] of [[1440, 900], [390, 844]] as const) {
  test(`실전특강 학생·반편성(${w}): 이름 → 옆 창(뒤 표 그대로·주소 그대로) · 일마다 지금 상태 · [학생 화면 열기] · 닫으면 이름으로 커서`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await open(page, roster());
    const url = page.url();
    const link = nameLink(page, "옆가");
    await link.click();
    const sh = sheet(page, "옆가");
    await expect(sh).toBeVisible();
    expect(page.url()).toBe(url);
    await expect(sh).toHaveClass(/\bsheet\b/);
    await expect(page.locator(".main table").first()).toBeVisible(); // 뒤 표 그대로
    await expect(sh.locator(".dh .note")).toContainText("가상중");
    const tabs = sh.getByLabel("일마다 지금 상태");
    await expect(tabs.locator("div", { hasText: "실전특강" })).toContainText("가상 실전특강반 · S1반");
    await expect(tabs.locator("div", { hasText: "모의고사" })).toContainText("1회 응시");
    await expect(tabs.locator("div", { hasText: "내신" })).toHaveCount(0); // 위 띠에 없는 메뉴(이 시험 DB 는 내신·입시 영역 꺼짐)는 학생 화면 탭처럼 뺌
    await expect(sh.getByRole("link", { name: "학생 화면 열기" })).toHaveAttribute("href", new RegExp(`#/${WS}/class/${I.옆가}$`));
    if (w === 390) { await calm(page); const b = (await sh.boundingBox())!; expect([Math.round(b.width), Math.round(b.height)], "390: 옆 창 화면 가득").toEqual([390, 844]); }
    await shot(page, `01_요약옆창_${w}`);
    await page.keyboard.press("Escape");
    await expect(sh).toHaveCount(0);
    await expect(link).toBeFocused();
    // 기록이 없는 일은 흐리게(학생 화면 탭과 같은 말)
    await nameLink(page, "옆나").click();
    await expect(sheet(page, "옆나").getByLabel("일마다 지금 상태").locator("div.dim", { hasText: "모의고사" })).toContainText("기록 없음");
    await page.keyboard.press("Escape");
    await expect(sheet(page, "옆나")).toHaveCount(0);
    // [학생 화면 열기] → 학생 화면 실전특강 탭, 처음 연 목록은 떠나온 그 표
    await link.click();
    await sh.getByRole("link", { name: "학생 화면 열기" }).click();
    await expect(page).toHaveURL(new RegExp(`#/${WS}/class/${I.옆가}(\\?[^?]*)?$`));
    await expect(sheet(page, "옆가")).toHaveCount(0);
    if (w === 1440) await expect(page.locator(".side .s1 a.btn")).toHaveAttribute("href", new RegExp(`/class/${I.term}/roster`));
  });
}

test("Ctrl 누름·가운데 누름은 링크 그대로 새 탭(옆 창 없음)", async ({ page, context }) => {
  await open(page, roster());
  for (const how of [{ modifiers: ["Control"] as ("Control")[] }, { button: "middle" as const }]) {
    const next = context.waitForEvent("page");
    await nameLink(page, "옆가").click(how);
    const p = await next;
    await p.waitForLoadState();
    expect(p.url()).toMatch(new RegExp(`#/${WS}/class/${I.옆가}$`));
    await p.close();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
});

test("모의고사 성적 입력 표의 이름도 같은 옆 창", async ({ page }) => {
  await open(page, `/#/${WS}/mock/${I.mock}/input`);
  await page.locator(".main").getByRole("link", { name: "옆가" }).first().click();
  await expect(sheet(page, "옆가")).toBeVisible();
  await expect(sheet(page, "옆가").getByRole("link", { name: "학생 화면 열기" })).toHaveAttribute("href", new RegExp(`#/${WS}/mock/${I.옆가}$`));
  await expect(page).toHaveURL(new RegExp(`/mock/${I.mock}/input`));
});

test("학생 권한이 없는 계정: 이름이 링크가 아님(옆 창 없음) · 센터 밖 학생: 옆 창 없이 예전처럼 학생 주소로", async ({ page, browser }) => {
  await open(page, roster(), "sh-cls@test.kr");
  await expect(page.locator(".main table")).toContainText("옆가");
  await expect(page.locator(".main a[data-sheet]")).toHaveCount(0);
  page = await browser.newPage(); // 계정을 바꾸려면 새 창(로그인이 남아 있어 로그인 단추가 없음)
  await open(page, roster(), "sh-c1@test.kr");
  await nameLink(page, "옆가").click();
  await expect(sheet(page, "옆가")).toBeVisible();
  await page.keyboard.press("Escape");
  await nameLink(page, "옆다").click();
  await expect(page).toHaveURL(new RegExp(`#/${WS}/class/${I.옆다}`));
  await expect(sheet(page, "옆다")).toHaveCount(0);
  await page.close();
});

test("끝: 시험 DB 영역 다시 끄기", () => {
  sql(`update core.workspace_areas set ready = false where workspace_id = '${WS}' and area in ('class', 'scores_mock')`);
});
