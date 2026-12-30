// 홈 '실전특강 성적 미입력' = 입력 현황에서 아무도 넣지 않은 칸(총괄 결정 12-26 — 두 화면이 lib/week_fill.ts 셈 하나를 씀).
//   날짜를 고정한다: 시험 서버의 '지금'(SIGN 포트 /clock)과 브라우저 시계를 같은 때로 옮겨, 어느 날 돌려도 토요일 아침 · 토요일 저녁 · 수요일을 본다.
//   자료: 복습 테스트만 넣은 칸 · 그날 휴회 학생뿐인 칸 · 수업 뒤에 옮겨 온 학생뿐인 칸 · 아무도 안 넣은 칸. 모두 가상.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { call as rawCall, type J, sql, token } from "./click_audit_seed";
import { shot, shotNames } from "./save_walk_kit";
import { SIGN } from "./urls";

test.describe.configure({ mode: "serial" });
const S: J = {};
const CLOCK = SIGN.replace(/\/sign$/, "/clock");
const call = (rq: APIRequestContext, action: string, body: J = {}) => rawCall(rq, S.owner, action, body, "weiz");
test.beforeAll(() => { resetDb(); sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly')`); shotNames(); });
test.afterEach(async ({ request }) => { await request.get(CLOCK); }); // 진짜 시각으로

/** 그때의 홈: 미입력 수(묶음이 없으면 0)와 줄 */
async function homeAt(page: Page, at: string): Promise<{ n: number; rows: string[] }> {
  await page.request.get(`${CLOCK}?at=${encodeURIComponent(`${at}:00+09:00`)}`);
  await page.clock.setFixedTime(new Date(`${at}:00+09:00`));
  await page.goto("about:blank");
  await page.goto("/#/weiz/home");
  await expect(page.locator(".home-todo")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".hm-day")).toContainText(at.slice(0, 10)); // 서버의 오늘이 옮긴 날
  const g = page.locator('.ht-g[data-key="weekly_missing"]');
  if (!await g.count()) return { n: 0, rows: [] };
  return { n: Number(await g.locator(".ht-n b").innerText()), rows: (await g.locator("li:not([hidden]) a").allInnerTexts()).map((x) => x.replace(/\s+/g, " ")) };
}
/** 입력 현황 표에서 센 수: weeks(시작한 수업의 주차) 줄의 '0/n'(n > 0) 칸 */
async function countGrid(page: Page, weeks: string[]): Promise<number> {
  await page.goto(`/#/weiz/class/${S.term}/status?only=0`);
  const t = page.getByRole("table", { name: "주간 기록 안 쓴 곳" });
  await expect(t.locator("tbody a").first()).toBeVisible({ timeout: 30_000 });
  const labels = await t.locator("tbody a").evaluateAll((as) => as.map((a) => a.getAttribute("aria-label") ?? ""));
  return labels.filter((l) => weeks.includes(l.split(" ")[0]) && / 0\/[1-9]\d*명 입력$/.test(l)).length;
}

test("준비: 두 반 · 다섯 주(토 · 토 · 수 · 토 · 토)", async ({ request }) => {
  test.setTimeout(90_000);
  S.owner = await token(request, "owner@test.kr", "가상원장");
  await call(request, "classSetup", { kind: "course", name: "가상 과정" });
  const course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: course, name: "가상 학기", starts_on: "2026-11-01", ends_on: "2027-02-28" });
  await call(request, "classSetup", { kind: "subject", course_id: course, name: "대수", category: "수학" });
  for (const name of ["가1반", "가2반"]) await call(request, "classSetup", { kind: "class", course_id: course, name });
  const m = await call(request, "classMeta");
  const sub = m.subjects[0].id, [A, B] = (m.classes as J[]).map((k) => k.id as number);
  Object.assign(S, { course, term: m.terms[0].id, sub, A, B });
  const ids: string[] = [];
  const roster = async (sid: string) => (await call(request, "rosterList", { course_id: course })).rows.find((x: J) => x.student_id === sid);
  for (const [name, cls] of [["가상하나", A], ["가상둘", A], ["가상셋", B]] as [string, number][]) {
    const id = (await call(request, "studentSave", { name })).id as string;
    await call(request, "rosterAdd", { course_id: course, student_ids: [id] });
    await call(request, "rosterSave", { course_id: course, student_id: id, ver: (await roster(id)).ver, class_id: cls });
    ids.push(id);
  }
  S.mk = {};
  for (const [label, on_date, start_t] of [["1주차", "2026-12-05", "18:30"], ["2주차", "2026-12-12", "18:30"], ["3주차", "2026-12-16", "17:00"], ["4주차", "2026-12-19", "18:30"], ["5주차", "2026-12-26", "18:30"]]) {
    const d = await call(request, "sessionSave", { term_id: S.term, on_date, start_t, end_t: "21:30", week_label: label, cells: [A, B].map((class_id) => ({ class_id, subject_id: sub })) });
    S.mk[label] = d.sessions.find((x: J) => x.on_date === on_date).id;
  }
  // 1주차 가1반: 복습 테스트 점수만(→ 입력한 것) · 가2반: 아무도 안 넣음(→ 미입력)
  await call(request, "reviewSave", { term_id: S.term, subject_id: sub, student_id: ids[0], no: 1, score: 80, state: "응시", session_id: S.mk["1주차"] });
  // 2주차 가2반: 셋이 12-10 ~ 12-14 휴회(→ 그날 학생 없음). 3주차부터 복귀
  const ver = async (sid: string) => Number((await roster(sid)).ver);
  await call(request, "classPause", { course_id: course, student_id: ids[2], paused: true, on_date: "2026-12-10", note: "", from_ver: await ver(ids[2]) });
  await call(request, "classPause", { course_id: course, student_id: ids[2], paused: false, on_date: "2026-12-15", note: "", from_ver: await ver(ids[2]) });
});

test("토요일 아침 · 저녁 · 수요일: 홈의 수 = 입력 현황에서 센 수 · 시작 전 수업은 세지 않음", async ({ page }) => {
  test.setTimeout(180_000);
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "가상원장");
  // 1주차 가2반 + 2주차 가1반 = 2, 3주차(수 17:00) 두 반, 4주차(토 18:30) 두 반
  for (const [at, weeks, want] of [
    ["2026-12-16T09:00", ["1주차", "2주차"], 2], // 수요일 아침: 그날 17:00 수업은 아직
    ["2026-12-16T17:30", ["1주차", "2주차", "3주차"], 4],
    ["2026-12-19T09:00", ["1주차", "2주차", "3주차"], 4], // 토요일 아침: 18:30 수업은 아직
    ["2026-12-19T18:30", ["1주차", "2주차", "3주차", "4주차"], 6],
  ] as [string, string[], number][]) {
    const h = await homeAt(page, at);
    expect(h.n, `${at} 홈`).toBe(want);
    expect(h.rows.some((r) => r.includes("1주차") && r.includes("가1반")), "복습만 넣은 칸은 없음").toBe(false);
    if (at === "2026-12-19T09:00") await shot(page, "home_weekly_count_1707");
    expect(await countGrid(page, weeks), `${at} 입력 현황`).toBe(h.n);
  }
});

test("정할 것이 남은 수업 · 숨긴 반: 미입력에 안 셈 → 홈 줄 = 입력 현황 안내 수 → 시간표에서 무엇이 비었는지 보고 정하면 미입력으로 옮겨 감", async ({ page, request }) => {
  test.setTimeout(150_000);
  const add = (on_date: string, week_label: string, cells: J[]) => call(request, "sessionSave", { term_id: S.term, on_date, start_t: "17:00", end_t: "19:00", week_label, cells });
  await add("2026-12-17", "", [{ class_id: S.A, subject_id: S.sub }]);
  await add("2026-12-18", "3-2주차", [{ class_id: S.B, subject_id: null, note: "가상 메모" }]);
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상숨김반" });
  const k = ((await call(request, "classMeta")).classes as J[]).find((c) => c.name === "가상숨김반")!.id;
  const id = (await call(request, "studentSave", { name: "가상숨김" })).id;
  await call(request, "rosterAdd", { course_id: S.course, student_ids: [id] });
  const r = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === id);
  await call(request, "rosterSave", { course_id: S.course, student_id: id, ver: r.ver, class_id: k });
  await add("2026-12-15", "2-1주차", [{ class_id: k, subject_id: S.sub }]);
  sql(`update class.classes set active = false where id = ${k}`);

  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "가상원장");
  const AT = "2026-12-19T09:00", W3 = ["1주차", "2주차", "2-1주차", "3주차", "3-1주차", "3-2주차"];
  const g = page.locator('.ht-g[data-key="class_todo"]');
  const h = await homeAt(page, AT);
  expect(h.n, "세 수업 모두 미입력이 아님").toBe(4);
  await expect(g.locator("h4")).toHaveText("과목이나 주차가 비어 있는 수업");
  await expect(g.locator(".ht-n")).toHaveText("2개");
  await expect(g.locator("li a").nth(0)).toContainText("12-18 (금) 17:00");
  await expect(g.locator("li a").nth(0)).toContainText("과목 없음(가2반)");
  await expect(g.locator("li a").nth(1)).toContainText("주차 없음");
  await shot(page, "home_weekly_todo_1707");
  expect(await countGrid(page, W3)).toBe(h.n);
  await expect(page.getByTestId("no-week")).toContainText("과목이나 주차가 비어 있는 수업 2개(주차 없음 1 · 과목 없음 1)");

  // 주차 없는 수업: 홈 줄 → 시간표(정할 것만 · 그 줄 표시) → [고치기]에서 주차 이름
  await homeAt(page, AT);
  await g.locator("li a").filter({ hasText: "주차 없음" }).click();
  await expect(page.getByTestId("tt-todo")).toContainText("과목이나 주차가 비어 있는 수업 2개만 보입니다", { timeout: 20_000 });
  const rows = page.locator("table.tt tbody tr"), here = page.locator("table.tt tbody tr.here");
  await expect(rows).toHaveCount(2);
  await expect(here).toHaveCount(1);
  await expect(here).toContainText("12-17");
  await expect(here.locator(".chip")).toHaveText(["주차 없음"]);
  await expect(rows.filter({ hasText: "12-18" }).locator(".chip")).toHaveText(["과목 없음"]);
  await shot(page, "timetable_todo_1707");
  await here.getByRole("button", { name: /날짜·시간 고치기$/ }).click();
  const dlg = page.getByRole("dialog", { name: "회차 고치기" });
  await dlg.getByLabel("주차", { exact: true }).fill("3-1주차");
  await dlg.getByRole("button", { name: "저장", exact: true }).click();
  await expect(rows, "정한 수업은 빠짐").toHaveCount(1, { timeout: 20_000 });
  // 과목 없는 수업: 반 칸을 눌러 과목
  await rows.getByRole("button", { name: /가2반 칸 고치기$/ }).click();
  const cell = page.locator("dialog[open]");
  await cell.locator("label.fld", { hasText: "과목" }).first().locator("select").selectOption(String(S.sub));
  await cell.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByTestId("tt-todo")).toContainText("과목이나 주차가 비어 있는 수업이 없습니다.", { timeout: 20_000 });

  const h2 = await homeAt(page, AT);
  await expect(g).toHaveCount(0);
  expect(h2.n, "정한 두 수업이 미입력으로").toBe(6);
  expect(await countGrid(page, W3)).toBe(h2.n);
  await expect(page.getByTestId("no-week")).toHaveCount(0);
});

test("한 주에 같은 반 · 과목 수업이 둘: 홈은 수업마다, 입력 현황 칸을 누르면 [회차]에서 그 수업을 고를 수 있음", async ({ page, request }) => {
  test.setTimeout(120_000);
  // 4주차에 일요일 수업 하나 더(가1반). 토요일 수업에는 한 명 넣음 → 표의 칸은 1/4, 홈은 일요일 수업을 미입력으로
  const d = await call(request, "sessionSave", { term_id: S.term, on_date: "2026-12-20", start_t: "10:00", end_t: "12:00", week_label: "4주차", cells: [{ class_id: S.A, subject_id: S.sub }] });
  const sun = d.sessions.find((x: J) => x.on_date === "2026-12-20").id;
  const st = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.class_id === S.A).student_id;
  await call(request, "recordSave", { session_id: S.mk["4주차"], class_id: S.A, student_id: st, field: "att", value: "출석" });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "가상원장");
  const h = await homeAt(page, "2026-12-20T13:00");
  expect(h.rows.filter((r) => r.includes("4주차") && r.includes("가1반"))).toHaveLength(1);
  expect(h.rows.find((r) => r.includes("4주차") && r.includes("가1반"))).toContain("12-20 (일) 10:00");
  // 홈 줄 → 바로 그 수업
  await page.locator('.ht-g[data-key="weekly_missing"] li a').filter({ hasText: "12-20 (일) 10:00" }).click();
  const pick = page.getByLabel("회차", { exact: true });
  await expect(pick.locator("option:checked")).toHaveText("12-20 (일) 10:00", { timeout: 20_000 });
  // 입력 현황 칸 → 그 주 첫 수업이 열리고, 회차 고르기에 일요일 수업이 있음
  await page.goto(`/#/weiz/class/${S.term}/status?only=0`);
  await page.getByRole("link", { name: "4주차 가1반 대수 1/4명 입력" }).click();
  await expect(pick.locator("option:checked")).toHaveText("12-19 (토) 18:30", { timeout: 20_000 });
  await pick.selectOption({ label: "12-20 (일) 10:00" });
  await expect(page).toHaveURL(new RegExp(`\\.${sun}$`));
  await expect(page.getByTestId("week-note")).toContainText("0/2명 입력", { timeout: 20_000 });
});
