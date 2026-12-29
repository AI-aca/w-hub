// 긴 이름 · 긴 값이 잘리지 않는지(원장님 12-24, 가짜 자료): 고르기 칸 글 폭 ≤ 칸 안쪽 폭(실전특강 · 모의고사), 학기 계획 표 값이 상자 안에서 줄바꿈
//   자료는 class_175b 와 같은 꼴에 휴강 14일(사유 있음) · 이름이 긴 모의고사 둘을 더한다. 1707×897.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(() => {
  resetDb();
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", "update core.workspace_areas set ready = true"], { stdio: "inherit" }); // 모의고사 화면을 엶(시험 DB)
});
type J = Record<string, any>;
const S: J = {};
const LOAD = { timeout: 15_000 };

async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function owner(page: Page, path: string) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "가상원장");
  await page.goto(`/#/weiz/class/${S.term}/${path}`);
}

test("준비: 과정 · 학기 · 과목 둘 · 반 둘 · 선생님 둘 · 토요일 두 시간대 · 3주 회차 · 모의고사 두 회(날짜만)", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr");
  await call(request, "classSetup", { kind: "course", name: "가상 시간표과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "[시험] 시간표" });
  for (const name of ["대수", "기하"]) await call(request, "classSetup", { kind: "subject", course_id: S.course, name, category: "수학" });
  for (const name of ["가상가반", "가상나반"]) await call(request, "classSetup", { kind: "class", course_id: S.course, name });
  for (const name of ["가상강사갑", "가상강사을"]) await call(request, "staffSave", { name, subjects: ["수학"] });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id;
  const sub = (n: string) => m.subjects.find((x: J) => x.name === n).id, cls = (n: string) => m.classes.find((x: J) => x.name === n).id, st = (n: string) => m.staff.find((x: J) => x.name === n).id;
  const [A, B, alg, geo, gap, eul] = [cls("가상가반"), cls("가상나반"), sub("대수"), sub("기하"), st("가상강사갑"), st("가상강사을")];
  await call(request, "slotSave", { term_id: S.term, weekday: 6, start_t: "10:00", end_t: "12:00", cells: [{ class_id: A, subject_id: alg, staff_id: gap }, { class_id: B, subject_id: geo, staff_id: eul }] });
  await call(request, "slotSave", { term_id: S.term, weekday: 6, start_t: "13:00", end_t: "15:00", cells: [{ class_id: A, subject_id: geo, staff_id: eul }, { class_id: B, subject_id: alg, staff_id: gap }] });
  for (const [wl, d] of [["1주차", "2026-11-07"], ["2주차", "2026-11-14"], ["3주차", "2026-11-21"]]) await call(request, "sessionsFromSlots", { term_id: S.term, week_label: wl, dates: { 6: d } });
  // 모의고사(점수 없음): 1회 = 2주차 토요일, 2회 = 수업 없는 날
  for (const [round, d] of [[1, "2026-11-14"], [2, "2026-11-28"]] as [number, string][]) {
    const mid = (await call(request, "mockCreate", { school_year: 2096, round, title: `가상 시간표 모의 ${round}` })).id;
    await call(request, "termMockSave", { term_id: S.term, assessment_id: mid, on_date: d });
  }
  expect((await call(request, "termMockDays", { term_id: S.term })).days).toEqual([{ no: 1, date: "2026-11-14" }, { no: 2, date: "2026-11-28" }]);
});

const W = { width: 1707, height: 897 };
/** 보이는 고르기 칸 가운데 가장 긴 선택지가 칸 안쪽 폭을 넘는 것 */
const cut = (page: Page) => page.evaluate(() => {
  const cv = document.createElement("canvas").getContext("2d")!, out: string[] = [];
  for (const s of document.querySelectorAll("select")) {
    const b = s.getBoundingClientRect(); if (!b.width) continue;
    const c = getComputedStyle(s); cv.font = c.font;
    const inner = s.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight);
    const long = Math.max(0, ...[...s.options].map((o) => cv.measureText(o.text.trim()).width));
    if (long > inner + 1) out.push(`${s.getAttribute("aria-label")} 글 ${Math.round(long)} > 칸 ${Math.round(inner)}`);
  }
  return out;
});

/** 자료까지 다 받은 뒤에 잰다(그리기 전에 재면 칸이 없어 그냥 통과한다) */
const ready = async (page: Page) => { await page.waitForLoadState("networkidle"); await expect(page.locator(".loading, main[aria-busy=true]")).toHaveCount(0, LOAD); await expect(page.locator(".head select, .side select").first()).toBeVisible(LOAD); await page.waitForTimeout(400); };

test("긴 자료: 휴강 14일(사유) · 이름이 긴 모의고사 둘", async ({ request }) => {
  const why = ["가상 연휴로 쉼", "가상 모의고사 감독", "가상 학교 시험 기간"];
  for (let i = 0; i < 14; i++) await call(request, "sessionSave", { term_id: S.term, on_date: new Date(Date.UTC(2026, 10, 29 + i * 2)).toISOString().slice(0, 10), start_t: "", end_t: "", kind: "holiday", week_label: "", note: why[i % 3], cells: [] });
  for (const r of [3, 4]) S.mock = (await call(request, "mockCreate", { school_year: 2097, round: r, title: `가상 여름방학 실전 모의고사 ${r}회` })).id;
});

test("학기 계획 표: 값이 상자 안에서 줄바꿈 · 왼쪽 맞춤", async ({ page }) => {
  await page.setViewportSize(W);
  await owner(page, "overview");
  const card = page.getByTestId("ov-plan"), t = card.getByRole("table", { name: "이번 학기 한눈에" });
  await expect(t.getByRole("row", { name: /^휴강/ })).toContainText("14일", LOAD);
  await expect(t.getByRole("row", { name: /^기간/ })).toContainText("2026-11-07");
  const m = await card.evaluate((c) => {
    const right = c.getBoundingClientRect().right, bad: string[] = [];
    for (const e of c.querySelectorAll("table, td, td span")) if (e.getBoundingClientRect().right > right) bad.push((e.textContent ?? "").slice(0, 30));
    const td = c.querySelector("tbody td")!;
    return { bad, over: c.scrollWidth - c.clientWidth, align: getComputedStyle(td).textAlign };
  });
  expect(m).toEqual({ bad: [], over: 0, align: "left" });
  // 좁은 폭에서도 줄은 날짜 앞뒤에서만 바뀐다
  for (const w of [1024, 390]) {
    await page.setViewportSize({ width: w, height: 844 });
    await expect(card).toBeVisible();
    await page.waitForTimeout(300);
    expect(await card.evaluate((c) => {
      const bad: string[] = [], tw = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
      for (let n = tw.nextNode() as Text | null; n; n = tw.nextNode() as Text | null) for (const x of n.data.matchAll(/\d{4}-\d{2}-\d{2}/g)) {
        const g = document.createRange(); g.setStart(n, x.index!); g.setEnd(n, x.index! + x[0].length);
        if (new Set([...g.getClientRects()].map((q) => Math.round(q.top))).size > 1) bad.push(x[0]);
      }
      return { bad, over: c.scrollWidth - c.clientWidth };
    }), String(w)).toEqual({ bad: [], over: 0 });
  }
});

test("고르기 칸: 실전특강 · 모의고사에서 가장 긴 선택지도 잘리지 않음", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize(W);
  await owner(page, "roster/homeroom");
  await expect(page.getByLabel("앞 시험")).toBeVisible(LOAD);
  expect(await cut(page), "학생별 담임").toEqual([]);
  for (const k of ["overview", "calendar", "detail", "byteacher", "math", "letter", "week", "dash", "care", "report", "roster", "incidents", "requests"]) {
    await page.goto(`/#/weiz/class/${S.term}/${k}`);
    await ready(page);
    expect.soft(await cut(page), k).toEqual([]);
  }
  for (const k of ["input", "total", "rank"]) {
    await page.goto(`/#/weiz/mock/${S.mock}/${k}`);
    await expect(page.getByLabel("시험", { exact: true })).toBeVisible(LOAD);
    expect(await cut(page), `모의고사 ${k}`).toEqual([]);
  }
});
