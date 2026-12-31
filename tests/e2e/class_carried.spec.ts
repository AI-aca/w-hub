// 실전특강: 결석 · 지각은 수업마다 셈(한 주에 같은 과목 수업이 둘) · '날짜 모르는 지난 기록'(날짜 없는 지난 횟수) 넣기(원장님 12-28). 자료는 모두 지어낸 가상 자료.
//   한 주 두 수업을 둘 다 결석 → 출결 90 · 학생 상세에서 횟수 넣기 → 새로 고쳐도 그대로 · 점수가 다시 셈됨 · 틀린 값은 저장 안 함 · 빠르게 이어 치기 · 두 사람이 같은 칸 → 묻기 · 서버 오류면 쓴 값 남음
//   · 보기 권한은 글만 · 항목별 · 리포트에 따로 밝힘 · 바뀐 내역.
// 맨 끝: 지난 날짜로 반을 옮기면 기록이 새 반을 따라가고(알림의 개수), 새 반에 없는 수업의 기록은 앞 반 장에 '반 옮김' 줄로 남아 고칠 수 있음.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { failAction } from "./save_walk_kit";
import { seedTermMock } from "./term_mock_seed";
import { seedReport } from "./report_seed";

test.describe.configure({ mode: "serial", timeout: 180_000 });
test.beforeAll(resetDb);
const S: J = {}, NAME = "가상횟수일", long = { timeout: 45_000 };
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const shot = shooter("class_carried");
const cell = (p: Page, ko: string, sub = "가상대수") => p.getByLabel(`${NAME} ${sub} 날짜 모르는 지난 ${ko}`, { exact: true });
const comp = async (rq: APIRequestContext) => ((await call(rq, "evalClass", { term_id: S.term, class_id: S.cls })).rows as J[]).find((r) => r.student_id === S.stu)!.comp[S.sub];
const put = async (p: Page, ko: string, v: string) => { await cell(p, ko).fill(v); await cell(p, ko).press("Tab"); };
const open = (page: Page, who = "owner@test.kr") => openAs(page, who, `/#/weiz/class/${S.term}/dash/${S.cls}/${S.stu}`, 45_000);
const box = (p: Page) => p.getByRole("dialog").getByTestId("carried");

test("준비: 가상 과정 · 한 주 두 수업 · 학생 둘 · 모의고사 세 회 · 보기 계정", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  await call(request, "classSetup", { kind: "course", name: "가상 횟수 과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "[시험] 횟수", starts_on: "2026-03-01", ends_on: "2026-06-30" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상횟수반" });
  for (const n of ["가상대수", "가상기하"]) await call(request, "classSetup", { kind: "subject", course_id: S.course, name: n, category: "수학" });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id; S.cls = m.classes[0].id; S.sub = (m.subjects as J[]).find((s) => s.name === "가상대수")!.id;
  const ids: string[] = [];
  for (const n of [NAME, "가상횟수이"]) {
    const s = await call(request, "studentSave", { name: n });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
    const r = ((await call(request, "rosterList", { course_id: S.course })).rows as J[]).find((x) => x.student_id === s.id)!;
    await call(request, "rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: S.cls });
    ids.push(s.id);
  }
  S.stu = ids[0];
  for (const [i, d] of ["2026-03-07", "2026-03-14", "2026-03-21"].entries()) await seedTermMock((a, b) => call(request, a, b), { term_id: S.term, school_year: 2098, round: i + 1, date: d, mathMax: 40, sciMax: 30,
    rows: [{ student_id: ids[0], m: 30, s: 20 }, { student_id: ids[1], m: 28, s: 18 }] });
  // 한 주(1주차)에 대수 두 번: 둘 다 결석
  for (const d of ["2026-03-04", "2026-03-06"]) {
    const t = await call(request, "sessionSave", { term_id: S.term, on_date: d, start_t: "18:00", end_t: "20:00", week_label: "1주차", cells: [{ class_id: S.cls, subject_id: S.sub, staff_id: null, note: "" }] });
    const sid = (t.sessions as J[]).find((x) => x.on_date === d)!.id;
    await call(request, "recordSave", { session_id: sid, class_id: S.cls, student_id: S.stu, field: "att", value: "결석" });
  }
  await seedReport((a, b) => call(request, a, b), S.term);
  await token(request, "seer@test.kr", "보는샘");
  await call(request, "userSave", { email: "seer@test.kr", status: "approved", memberships: [{ workspace_id: "weiz", area: "class", role: "viewer" }, { workspace_id: "weiz", area: "scores_weekly", role: "viewer" }] });
  expect((await comp(request)).attendance, "한 주 두 수업을 둘 다 결석 = 두 번").toBe(90);
});

test("넣기: 새로 고쳐도 그대로 · 점수가 다시 셈됨 · 이어 치기 · 틀린 값 · 서버 오류", async ({ page, request }) => {
  await open(page);
  const d = page.getByRole("dialog");
  await expect(d.getByRole("heading", { name: /^날짜 모르는 지난 기록/ })).toBeVisible(long);
  await box(page).locator("summary").click();
  await box(page).scrollIntoViewIfNeeded();
  await shot(page, "1_넣기_전");
  // 저장이 끝나기 전에 다음 칸을 이어 친다
  await put(page, "결석", "2"); await put(page, "지각", "1"); await put(page, "교재 미지참", "1"); await put(page, "태도 지적", "3");
  await expect.poll(async () => (await comp(request)).car, long).toEqual({ abs: 2, late: 1, book: 1, beh: 3 });
  const c = await comp(request);
  expect([c.attendance, c.textbook, c.attitude]).toEqual([78, 95, 91]);
  await expect(box(page).locator("summary")).toHaveText("가상대수 결석 2번 · 지각 1번 · 교재 미지참 1번 · 태도 지적 3번", long);
  await expect(d.locator("tr", { hasText: "가상대수" }).first()).toContainText("78.0", long);
  await shot(page, "2_넣은_뒤");
  await put(page, "결석", "1.5");
  await expect(page.getByRole("alert").filter({ hasText: "저장하지 않았습니다" }).first()).toBeVisible(long);
  await expect(cell(page, "결석")).toHaveValue("2");
  // 서버 오류: 저장됐다고 하지 않고 쓴 값이 남는다 → 다시 보내면 들어간다
  const f = await failAction(page, "carriedSave", "500");
  await put(page, "결석", "4");
  await expect.poll(() => f.hit.length, long).toBeGreaterThan(0);
  expect((await comp(request)).car.abs, "오류 동안은 앞 값").toBe(2);
  await expect(cell(page, "결석"), "쓴 값이 남음").toHaveValue("4");
  f.off();
  await expect.poll(async () => (await comp(request)).car.abs, long).toBe(4); // 저절로 다시 보냄
  await expect.poll(() => page.evaluate(() => { const e = new Event("beforeunload", { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; }), long).toBe(false); // 남은 것이 없어야 새로 고침
  await page.reload();
  await expect(cell(page, "지각")).toHaveValue("1", long);
  await put(page, "결석", "3");
  await expect.poll(async () => (await comp(request)).car.abs, long).toBe(3);
  await page.reload();
  await expect(cell(page, "결석")).toHaveValue("3", long);
  await expect(cell(page, "결석", "가상기하")).toHaveValue("");
});

test("다른 분이 먼저 고친 칸은 덮지 않고 묻기 · 비우면 0 · 바뀐 내역", async ({ page, request }) => {
  await open(page);
  await expect(cell(page, "결석")).toHaveValue("3", long);
  await call(request, "carriedSave", { term_id: S.term, student_id: S.stu, subject_id: S.sub, field: "abs", value: 5, from: 3 }); // 그사이 다른 분
  await put(page, "결석", "1");
  const q = page.getByTestId("class-conflict");
  await expect(q).toContainText("5회", long);
  expect((await comp(request)).car.abs, "묻는 동안 덮지 않음").toBe(5);
  await page.locator("dialog[open]", { has: q }).getByRole("button", { name: "그대로 두기" }).click(); // 단추는 글 상자 밖, 창에 있다
  await expect(cell(page, "결석")).toHaveValue("5", long);
  await put(page, "교재 미지참", "");
  await expect.poll(async () => (await comp(request)).car.book, long).toBe(0);
  const L = (await call(request, "classLog", { term_id: S.term, screen: "dash" })).rows as J[];
  expect(L.filter((x) => x.target === "carried").map((x) => `${x.field_ko} ${x.before_ko}→${x.after_ko}`)).toContain("결석 3→5");
});

test("보기 권한은 글만 · 항목별 출결 · 리포트에 따로 밝힘 · 390", async ({ page, request }) => {
  await open(page, "seer@test.kr");
  const t = page.getByRole("table", { name: "날짜 모르는 지난 기록" });
  await expect(t).toContainText("가상대수", long);
  await expect(t.locator("input")).toHaveCount(0);
  await expect(t.locator("tbody tr"), "횟수가 있는 과목만").toHaveCount(1);
  const g = await call(request, "weekItemGrid", { term_id: S.term, class_id: S.cls, subject_id: S.sub, item: "att" });
  expect((g.rows as J[]).find((r) => r.student.id === S.stu)!.car).toEqual({ abs: 5, late: 1 });
  await page.goto(`/#/weiz/class/${S.term}/report/${S.cls}/1?o=${S.stu}`);
  const p = page.getByTestId("rp-carried").first();
  await expect(p).toContainText("가상대수 결석 5 · 지각 1 · 태도 지적 3", long);
  await p.scrollIntoViewIfNeeded();
  await shot(page, "3_리포트");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/#/weiz/class/${S.term}/dash/${S.cls}/${S.stu}`);
  await expect(t).toBeVisible(long);
  await t.scrollIntoViewIfNeeded();
  await shot(page, "4_390");
});

test("지난 날짜로 반 옮기기: 알림의 개수 · 새 반 장에 따라온 기록 · 앞 반 장의 '반 옮김' 줄을 고침 · 부딪힌 앞 값은 바뀐 내역에", async ({ page, request }) => {
  const KID = "가상옮김일", DAYS = ["2026-04-06", "2026-04-08", "2026-04-10"], shot2 = async (name: string) => { for (const [w, h] of [[1707, 960], [1280, 800]]) { await page.setViewportSize({ width: w, height: h }); await shot(page, `${name}_${w}`); } await page.setViewportSize({ width: 1707, height: 960 }); };
  for (const name of ["가상앞반", "가상새반"]) await call(request, "classSetup", { kind: "class", course_id: S.course, name });
  const A = "가상앞반", B = "가상새반", m = await call(request, "classMeta"), id = (n: string) => (m.classes as J[]).find((c) => c.name === n)!.id as number, a = id(A), b = id(B);
  const kid = (await call(request, "studentSave", { name: KID })).id;
  await call(request, "rosterAdd", { course_id: S.course, student_ids: [kid] });
  const r = ((await call(request, "rosterList", { course_id: S.course })).rows as J[]).find((x) => x.student_id === kid)!;
  await call(request, "rosterSave", { course_id: S.course, student_id: kid, ver: r.ver, class_id: a });
  // 4-06 · 4-10 은 두 반 모두, 4-08 은 앞 반만
  const ses: number[] = []; let week = 0;
  for (const [i, d] of DAYS.entries()) {
    const t = await call(request, "sessionSave", { term_id: S.term, on_date: d, start_t: "18:00", end_t: "20:00", week_label: `${i + 5}주차`, cells: (i === 1 ? [a] : [a, b]).map((class_id) => ({ class_id, subject_id: S.sub, staff_id: null, note: "" })) });
    ses.push((t.sessions as J[]).find((x) => x.on_date === d)!.id); if (i === 1) week = (t.weeks as J[]).find((x) => x.label === "6주차")!.id; else S[i ? "wk7" : "wk5"] = (t.weeks as J[]).find((x) => x.label === `${i + 5}주차`)!.id;
    await call(request, "recordSave", { session_id: ses[i], class_id: a, student_id: kid, field: "test", value: 71 + i });
  }
  // 새 반의 4-10 칸에 이미 다른 값이 든 경우(다른 길로 들어간 줄)
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", `insert into class.records (session_id, class_id, student_id, test) values (${ses[2]}, ${b}, '${kid}', 95)`], { stdio: "inherit" });
  await page.setViewportSize({ width: 1707, height: 960 });
  await openAs(page, "owner@test.kr", `/#/weiz/students/${kid}/class`, 45_000);
  await page.getByTestId("stu-course").first().getByRole("button", { name: "반 옮기기·쉬기" }).click(long);
  const d = page.getByRole("dialog", { name: "반 옮기기 · 휴회" });
  await d.getByLabel("옮길 반").selectOption({ label: B });
  await d.getByLabel("옮긴 날").fill("2026-04-01");
  await d.getByRole("radiogroup", { name: "까닭" }).getByLabel("승급").check();
  await d.getByRole("button", { name: "옮기기", exact: true }).click();
  const say = page.locator("#toasts");
  await expect(say).toContainText("기록 2개가 새 반으로 따라갔습니다.", long);
  await expect(say).toContainText("새 반에 그날 수업이 없는 기록 1개는 앞 반의 주간 기록에 남았습니다.");
  await expect(say).toContainText("값이 부딪혀 새 반 것을 남긴 칸 1개는 바뀐 내역에서 앞 반의 값을 볼 수 있습니다.");
  await expect(d).toHaveCount(0, long); // 저장이 끝나 창이 닫힌 뒤(그 전에 화면을 옮기면 묻는다)
  await shot2("5_옮긴뒤_알림");
  // 새 반 장: 따라온 기록
  await page.goto(`/#/weiz/class/${S.term}/week/now/${b}/${S.sub}/${S.wk5}`);
  await expect(page.getByLabel(`${KID} 테스트`, { exact: true })).toHaveValue("71", long);
  // 앞 반 장: 새 반에 없는 수업의 기록은 여기 남아 보이고 고칠 수 있음
  await page.goto(`/#/weiz/class/${S.term}/week/now/${a}/${S.sub}/${week}`);
  const left = page.getByLabel(`${KID} 테스트`, { exact: true });
  await expect(left).toHaveValue("72", long);
  await expect(page.locator("main tr", { has: left })).toContainText("반 옮김");
  await shot2("6_앞반_반옮김_줄");
  await left.fill("82"); await left.press("Tab");
  const saved = async () => ((await call(request, "weekSheet", { term_id: S.term, class_id: a, subject_id: S.sub, week_id: week })).rows as J[]).find((x) => x.student.id === kid || x.student.student_id === kid)?.test;
  await expect.poll(saved, long).toBe(82);
  await page.goto(`/#/weiz/class/${S.term}/week/item/${a}/${S.sub}/test`);
  await expect(page.locator("main tr", { hasText: KID })).toContainText("반 옮김", long);
  await shot2("7_항목별_반옮김_줄");
  // 바뀐 내역: 부딪혀 지워진 앞 값 — 창은 화면에 보이는 회차의 것만 보이므로 그 회차(4-10, 7주차)의 표가 뜬 뒤에 연다
  await page.goto(`/#/weiz/class/${S.term}/week/now/${b}/${S.sub}/${S.wk7}`);
  await expect(page.getByLabel(`${KID} 테스트`, { exact: true })).toHaveValue("95", long);
  await page.getByRole("button", { name: "바뀐 내역", exact: true }).click(long);
  const log = page.getByRole("dialog", { name: "바뀐 내역" });
  await expect(log).toContainText("73", long);
  await shot2("8_바뀐내역_앞값");
  // 회차의 날짜를 옮긴 날 너머로 고치면 그 기록도 새 반으로(3-25 앞 반 수업 → 4-13, 그날 새 반 수업이 있음)
  const add = async (d: string, cls: number, at: string) => { const t = await call(request, "sessionSave", { term_id: S.term, on_date: d, start_t: at, end_t: "21:00", week_label: "9주차", cells: [{ class_id: cls, subject_id: S.sub, staff_id: null, note: "" }] });
    return { id: (t.sessions as J[]).find((x) => x.on_date === d)!.id, week: (t.weeks as J[]).find((x) => x.label === "9주차")!.id }; };
  const e = await add("2026-03-25", a, "18:00"), n = await add("2026-04-13", b, "19:00");
  await call(request, "recordSave", { session_id: e.id, class_id: a, student_id: kid, field: "test", value: 64 });
  await page.goto(`/#/weiz/class/${S.term}/detail`);
  await page.reload(); // 수업을 이 화면 밖(서버)에서 더했으므로 새로 받는다
  await page.getByRole("button", { name: /^2026-03-25 .*날짜·시간 고치기$/ }).click(long);
  const ed = page.getByRole("dialog", { name: "회차 고치기" });
  await ed.getByLabel("날짜").fill("2026-04-13");
  await ed.getByRole("button", { name: "저장", exact: true }).click();
  await expect(say).toContainText("저장했습니다. 기록 1개가 새 반으로 따라갔습니다.", long);
  await expect(ed).toHaveCount(0, long);
  await shot2("9_회차날짜_고친뒤");
  await page.goto(`/#/weiz/class/${S.term}/week/now/${b}/${S.sub}/${n.week}`);
  await expect(page.getByLabel(`${KID} 테스트`, { exact: true })).toHaveValue("64", long);
});
