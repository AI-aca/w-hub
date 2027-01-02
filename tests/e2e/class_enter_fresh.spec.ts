// 실전특강 화면에 다시 들어오면 그사이 다른 분이 바꾼 것이 보이는가(걷기 01-02, 할 일 127번): 학기 자료 · 진도 · 명단 · 담임 · 새 학기 반 · 평가·경보 기준 · 과정·반 설정.
//   받는 동안 보이던 것은 그대로 · 거른 것, 치던 글, 고른 것은 남음 · 바뀐 것이 없으면 딸린 무거운 자료를 다시 받지 않음 · 못 받으면 보이던 것을 두고 알림. 자료는 모두 가상.
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdAnswers } from "./slow_kit";
import { API } from "./urls";

test.describe.configure({ mode: "default", timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const OWNER = "owner@test.kr", LOAD = { timeout: 30_000 }, S: J = {}, shot = shooter("class_enter_fresh");
const KIDS = ["가상다시일", "가상다시이"];
const day = (n: number) => new Date(Date.now() + 9 * 3600_000 + n * 864e5).toISOString().slice(0, 10);
let call: (a: string, b?: J) => Promise<J>;
test.beforeAll(async ({ playwright }) => {
  resetDb();
  const rq = await playwright.request.newContext(), c = (a: string, b: J = {}) => apiCall(rq, a, b, S.owner, "weiz");
  S.owner = await token(rq, OWNER, "가상원장");
  await c("staffSave", { name: "가상쌤하나", subjects: ["수학"] });
  await c("classSetup", { kind: "course", name: "가상 과정" });
  const course = S.course = (await c("classMeta")).courses[0].id;
  for (const [name, a, b] of [["가상 이번학기", day(-30), day(20)], ["가상 다음학기", day(30), day(90)]]) await c("classSetup", { kind: "term", course_id: course, name, starts_on: a, ends_on: b });
  for (const name of ["가상가반", "가상나반"]) await c("classSetup", { kind: "class", course_id: course, name });
  await c("classSetup", { kind: "subject", course_id: course, name: "가상대수", category: "수학" });
  const m = await c("classMeta"), T = (n: string) => (m.terms as J[]).find((x) => x.name === n)!.id;
  Object.assign(S, { term: T("가상 이번학기"), next: T("가상 다음학기"), cls: (m.classes as J[]).map((x) => x.id), sub: m.subjects[0].id, staff: (m.staff as J[]).find((x) => x.name === "가상쌤하나")!.id, kids: [] as string[] });
  for (const name of KIDS) {
    const s = await c("studentSave", { name });
    await c("rosterAdd", { course_id: course, student_ids: [s.id] });
    await c("rosterSave", { course_id: course, term_id: S.term, student_id: s.id, field: "class_id", value: S.cls[0] });
    S.kids.push(s.id);
  }
  for (const label of ["1주", "2주"]) S[label] = ((await c("weekSave", { term_id: S.term, category: "수학", label })).weeks as J[]).find((x) => x.label === label)!.id;
  await c("sessionSave", { term_id: S.term, on_date: day(3), start_t: "10:00", end_t: "12:00", week_label: "1주", cells: [{ class_id: S.cls[0], subject_id: S.sub, staff_id: null }] });
  await rq.dispose();
});
test.beforeEach(({ request }) => { call = (a, b = {}) => apiCall(request, a, b, S.owner, "weiz"); });

const at = (scr: string) => `/#/weiz/class/${S.term}/${scr}`;
const open = (p: Page, scr: string) => openAs(p, OWNER, at(scr), 45_000);
/** 위 메뉴의 [홈]에 다녀온다 */
const home = async (p: Page) => { await p.locator("header.top").getByRole("link", { name: "홈", exact: true }).click(); await expect(p.locator("main .home")).toBeVisible(LOAD); };
const both = async (p: Page, n: string) => { await shot(p, `${n}_1707`); await p.setViewportSize({ width: 1280, height: 720 }); await shot(p, `${n}_1280`); await p.setViewportSize({ width: 1707, height: 897 }); };
const roster = (k: number, field: string, value: unknown) => call("rosterSave", { course_id: S.course, term_id: S.term, student_id: S.kids[k], field, value });

test("시간표: 홈에 다녀오면 다른 분이 넣은 수업이 보임 · 받는 동안 보이던 표 그대로 · 못 받으면 그대로 두고 알림", async ({ page }) => {
  await open(page, "detail");
  const rows = page.getByRole("button", { name: /날짜·시간 고치기$/ });
  await expect(rows).toHaveCount(1, LOAD);
  await home(page);
  await call("sessionSave", { term_id: S.term, on_date: day(5), start_t: "10:00", end_t: "12:00", week_label: "1주", cells: [{ class_id: S.cls[1], subject_id: S.sub, staff_id: null }] });
  const h = await holdAnswers(page, ["classTerm"]);
  await page.goBack();
  await h.wait(1);
  await expect(rows, "받는 동안 보이던 표").toHaveCount(1);
  await h.free();
  await expect(rows).toHaveCount(2, LOAD);
  await both(page, "1_시간표_다녀옴");
  // 못 받음
  await home(page);
  await call("sessionSave", { term_id: S.term, on_date: day(7), start_t: "10:00", end_t: "12:00", week_label: "2주", cells: [{ class_id: S.cls[1], subject_id: S.sub, staff_id: null }] });
  await page.route(`${API}**`, (r) => ((r.request().postDataJSON?.() as J | null)?.action === "classTerm" ? r.fulfill({ status: 400, json: { ok: false, error: "가상으로 거절함" } }) : r.fallback()));
  await page.goBack();
  await expect(page.getByRole("alert").filter({ hasText: "가상으로 거절함" })).toContainText("지금 보이는 것은 앞 자료입니다", LOAD);
  await expect(rows).toHaveCount(2);
  await page.unroute(`${API}**`);
  // 실전특강 안의 다른 화면에 다녀와도
  await page.getByLabel("실전특강 화면").getByRole("link", { name: "진도·계획" }).click();
  await expect(page.locator("main textarea").first()).toBeVisible(LOAD);
  await page.goBack();
  await expect(rows).toHaveCount(3, LOAD);
});

test("진도: 다녀오면 다른 분의 글이 보임 · 답이 오기 전에 치던 칸은 그대로 · 같은 칸이면 저장할 때 물음", async ({ page }) => {
  await open(page, "math");
  const cell = (w: string) => page.getByLabel(new RegExp(`^${w} .*가`)).first();
  await expect(cell("1주")).toBeVisible(LOAD);
  await home(page);
  for (const w of ["1주", "2주"]) await call("currSave", { week_id: S[w], subject_id: S.sub, class_id: S.cls[0], field: "content", value: `다른 분 글 ${w}`, from: "" });
  const h = await holdAnswers(page, ["classTerm"]);
  await page.goBack();
  await h.wait(1);
  await cell("1주").click();
  await cell("1주").pressSequentially("내가 치던 글");
  await h.free();
  await expect(cell("2주")).toHaveValue("다른 분 글 2주", LOAD);
  await expect(cell("1주"), "치던 글은 그대로").toHaveValue("내가 치던 글");
  await cell("2주").click();
  const ask = page.locator("dialog[open]");
  await expect(ask, "보지 못한 다른 분의 글은 말없이 덮지 않음").toContainText("다른 분 글 1주", LOAD);
  await ask.getByRole("button", { name: /그대로/ }).click();
  await expect(cell("1주")).toHaveValue("다른 분 글 1주", LOAD);
});

test("학생·반편성: 다녀오면 다른 분이 고친 반 · 새 학생이 보임 · 찾던 말은 그대로", async ({ page }) => {
  await open(page, "roster");
  const q = page.getByLabel("명단에서 검색"), row = page.locator("table.roster tbody tr").filter({ hasText: KIDS[0] });
  await expect(row).toBeVisible(LOAD);
  await q.fill("가상다시일");
  await expect(page.locator("table.roster tbody tr")).toHaveCount(1);
  await home(page);
  await roster(0, "note", "다른 분 메모");
  await page.goBack();
  await expect(row.getByLabel(`${KIDS[0]} 메모`)).toHaveValue("다른 분 메모", LOAD);
  await expect(q, "찾던 말 그대로").toHaveValue("가상다시일");
  await expect(page.locator("table.roster tbody tr")).toHaveCount(1);
});

test("담임: 다녀오면 다른 분이 시간표에 넣은 선생님이 고르기에 보임 · 고른 것은 그대로", async ({ page }) => {
  await open(page, "roster/homeroom");
  const who = page.getByLabel("담임 고르기");
  await expect(who).toBeVisible(LOAD);
  await who.selectOption("none");
  await expect(who.locator("option", { hasText: "가상쌤하나" })).toHaveCount(0);
  await home(page);
  await call("slotSave", { term_id: S.term, weekday: 6, start_t: "14:00", end_t: "16:00", cells: [{ class_id: S.cls[0], subject_id: S.sub, staff_id: S.staff }] });
  await page.goBack();
  await expect(who.locator("option", { hasText: "가상쌤하나" })).toHaveCount(1, LOAD);
  await expect(who).toHaveValue("none");
});

test("새 학기 반: 다녀오면 다른 분의 배정이 보임 · 답이 오기 전에 고른 반은 남고, 저장하면 다른 분이 먼저 저장했다고 알림", async ({ page }) => {
  await open(page, `roster/next/${S.next}`);
  const pick = (k: number) => page.getByLabel(`${KIDS[k]} 새 학기 반`, { exact: true });
  const place = async (k: number, cls: number) => { const b = await call("classBoard", { term_id: S.term, view: "next", next_term_id: S.next }); await call("nextPlace", { term_id: S.term, next_term_id: S.next, from: b.from, rows: [{ student_id: S.kids[k], class_id: cls }] }); };
  await expect(pick(0)).toHaveValue("", LOAD);
  await home(page);
  await place(0, S.cls[1]);
  await page.goBack();
  await expect(pick(0)).toHaveValue(String(S.cls[1]), LOAD);
  await both(page, "2_새학기반_다녀옴");
  await home(page);
  await place(0, S.cls[0]);
  const h = await holdAnswers(page, ["classBoard"]);
  await page.goBack();
  await h.wait(1);
  await pick(0).selectOption("");
  await h.free();
  await page.waitForTimeout(700); // 늦은 답이 그려질 만한 시간
  await expect(pick(0), "고른 것 그대로").toHaveValue("");
  await page.getByRole("button", { name: "임시 저장 (1명)" }).click();
  await expect(page.getByTestId("next-late")).toContainText("다른 분이 먼저 저장해", LOAD);
  expect(((await call("classBoard", { term_id: S.term, view: "next", next_term_id: S.next })).rows as J[]).find((r) => r.student.id === S.kids[0])!.next_class, "말없이 덮지 않음").toBe(S.cls[0]);
  await page.evaluate(() => window.onbeforeunload = null);
});

test("평가·경보 기준: 다녀오면 다른 분이 바꾼 값이 보임 · 답이 오기 전에 치던 값은 그대로이고 저장할 때 물음", async ({ page }) => {
  await open(page, "rules");
  const abs = page.getByLabel("결석 1번마다 뺌"), late = page.getByLabel("지각 1번마다 뺌");
  const other = async (v: number) => { const r = (await call("rulesGet", { course_id: S.course })).rules; await call("rulesSave", { course_id: S.course, ...r, points: { ...r.points, abs: v }, from: r }); };
  await expect(abs).toBeVisible(LOAD);
  await home(page);
  await other(7);
  await page.goBack();
  await expect(abs).toHaveValue("7", LOAD);
  await home(page);
  await other(8);
  const h = await holdAnswers(page, ["rulesGet"]);
  await page.goBack();
  await h.wait(1);
  await late.fill("4");
  await h.free();
  await page.waitForTimeout(700);
  await expect(late, "치던 값 그대로").toHaveValue("4");
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.locator("dialog[open]")).toContainText("다른 분이 먼저 바꿨습니다", LOAD);
  await page.locator("dialog[open]").getByRole("button", { name: "바뀐 기준 불러오기" }).click();
  await expect(abs).toHaveValue("8", LOAD);
});

test("과정·반 설정: 다녀오면 다른 분이 바꾼 반 이름과 딸린 기록 수가 보임 · 바뀐 것이 없으면 관리 대상을 다시 셈하지 않음", async ({ page }) => {
  const acts: string[] = [];
  page.on("request", (r) => { const a = (r.postDataJSON?.() as J | null)?.action; if (a) acts.push(a); });
  await open(page, "setup");
  const row = (n: string) => page.locator("main tr").filter({ hasText: n }).first(), kids = (n: string) => row(n).locator("[data-use]").first();
  await expect(kids("가상나반")).not.toHaveText("-", LOAD);
  const was = await kids("가상나반").innerText();
  await home(page);
  acts.length = 0;
  await page.goBack();
  await expect.poll(() => acts.filter((a) => ["classMeta", "classTerm", "classUsage"].includes(a)).sort(), LOAD).toEqual(["classMeta", "classTerm", "classUsage"]);
  await page.waitForTimeout(700);
  expect(acts.filter((a) => a === "focusData" || a === "alertsTerm"), "바뀐 것이 없으면 무거운 셈을 다시 시키지 않음").toEqual([]);
  await home(page);
  await call("setupCell", { kind: "class", id: S.cls[1], field: "name", value: "가상다반", from: "가상나반" });
  await roster(1, "class_id", S.cls[1]);
  await page.goBack();
  await expect(row("가상다반")).toBeVisible(LOAD);
  await expect(kids("가상다반")).not.toHaveText(was, LOAD);
  await both(page, "3_설정_다녀옴");
});

test("바로가기 주소: 다녀와 답이 오기 전에 치던 주소는 그대로이고, 그사이 다른 분이 바꿨으면 저장할 때 물음", async ({ page }) => {
  const A = "https://chat.example.test/room/a1", chat = async () => (await call("classMeta")).links.chat;
  await call("classLinkSave", { link: "chat", value: A, from: "" });
  await open(page, "setup");
  const f = page.getByTestId("links-card").getByLabel("구글 채팅 주소"), dlg = page.locator("dialog[open]").last();
  await expect(f).toHaveValue(A, LOAD);
  await home(page);
  await call("classLinkSave", { link: "chat", value: `${A}-other`, from: A }); // 다른 분
  const h = await holdAnswers(page, ["classMeta"]);
  await page.goBack();
  await h.wait(1);
  await expect(f).toHaveValue(A, LOAD);
  await f.fill(`${A}-mine`);
  await h.free();
  await expect(page.getByTestId("out-links").getByRole("link", { name: /구글 채팅/ }), "새 값이 실려 옴").toHaveAttribute("href", `${A}-other`, LOAD);
  await expect(f, "치던 주소 그대로").toHaveValue(`${A}-mine`);
  await f.press("Tab");
  await expect(dlg).toContainText(`${A}-other`, LOAD);
  expect(await chat(), "묻기 전에는 다른 분의 주소 그대로").toBe(`${A}-other`);
  await shot(page, "4_주소_물음");
  await dlg.getByRole("button", { name: /그대로 두기$/ }).click();
  await expect(f).toHaveValue(`${A}-other`, LOAD);
  expect(await chat()).toBe(`${A}-other`);
  await f.fill(`${A}-mine`); await f.press("Tab"); // 새 값을 본 뒤에 고치면 묻지 않음
  await expect.poll(chat, LOAD).toBe(`${A}-mine`);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
});

test("특이사항: 다녀오면 다른 분이 고친 학교 · 같은 이름이 된 학생의 구별 글이 보임(명단을 받은 적이 없어도) · 무거운 셈은 다시 시키지 않음", async ({ page }) => {
  const other = async (k: number, v: J) => { await call("studentSave", { ...(await call("studentGet", { id: S.kids[k] })).student, ...v }); };
  await other(0, { school_name: "가상갑중" });
  await call("incidentSave", { course_id: S.course, on_date: day(0), kind: "기타", level: "normal", class_id: S.cls[0], student_id: S.kids[0], body: "가상 학교 글" });
  const acts: string[] = [];
  page.on("request", (r) => { const a = (r.postDataJSON?.() as J | null)?.action; if (a) acts.push(a); });
  await open(page, "incidents");
  const row = page.locator("main tbody tr").filter({ hasText: "가상 학교 글" });
  await expect(row).toContainText("가상갑중", LOAD);
  await expect(row).not.toContainText("(1)");
  await home(page);
  await other(0, { school_name: "가상을중" });
  await other(1, { name: KIDS[0], name_no: 2, school_name: "가상을중" });
  acts.length = 0;
  await page.goBack();
  await expect(row).toContainText("가상을중", LOAD);
  await expect(row).not.toContainText("가상갑중");
  await expect(row, "이름 · 학교가 같아진 학생의 번호").toContainText(/\([12]\)/);
  await page.waitForTimeout(700);
  expect(acts.filter((a) => ["rosterList", "focusData", "alertsTerm"].includes(a)), "명단 · 무거운 셈은 받지 않음").toEqual([]);
  await both(page, "5_특이사항_학교");
});

test("주간 기록: 설정에서 반 · 과목 · 선생님 이름을 바꾼 뒤 다녀오면 고르는 칸과 안 쓴 곳 보기에 새 이름이 보임", async ({ page }) => {
  await call("sessionSave", { term_id: S.term, on_date: day(-4), start_t: "10:00", end_t: "12:00", week_label: "1주", cells: [{ class_id: S.cls[0], subject_id: S.sub, staff_id: S.staff }] });
  const m = await call("classMeta"), nm = (L: J[], id: unknown) => L.find((x) => x.id === id)!.name as string, was = { cls: nm(m.classes, S.cls[0]), sub: nm(m.subjects, S.sub), staff: nm(m.staff, S.staff) };
  await open(page, `week/fill/${S.cls[0]}/${S.sub}/all`);
  const th = (c: string, s: string) => page.getByRole("table", { name: "주간 기록 안 쓴 곳" }).locator("thead th").filter({ hasText: `${c} ${s}` });
  await expect(th(was.cls, was.sub)).toHaveAttribute("title", new RegExp(was.staff), LOAD);
  await home(page);
  await call("setupCell", { kind: "class", id: S.cls[0], field: "name", value: "가상라반", from: was.cls });
  await call("setupCell", { kind: "subject", id: S.sub, field: "name", value: "가상기하", from: was.sub });
  await call("staffSave", { id: S.staff, name: "가상쌤둘", subjects: ["수학"] });
  await page.goBack();
  await expect(th("가상라반", "가상기하")).toHaveAttribute("title", /가상쌤둘/, LOAD);
  await expect(page.locator("main")).not.toContainText(was.cls);
  await both(page, "6_주간기록_이름");
  await page.getByRole("tab", { name: "한 주씩 쓰기" }).click();
  await expect(page.locator("main select option", { hasText: "가상라반" }).first()).toBeAttached(LOAD);
  await expect(page.locator("main select option", { hasText: was.cls })).toHaveCount(0);
});

test("반별 성적: 같은 이름이던 학생의 이름이 바뀐 뒤 다녀오면 이름 옆 구별 글이 사라짐(옛 글이 이름에 붙어 남지 않음)", async ({ page }) => {
  const other = async (k: number, v: J) => { await call("studentSave", { ...(await call("studentGet", { id: S.kids[k] })).student, ...v }); };
  await other(1, { name: KIDS[0], name_no: 2, school_name: "가상을중" }); await other(0, { school_name: "가상을중" });
  await roster(1, "class_id", S.cls[0]);
  const x = await call("sessionSave", { term_id: S.term, on_date: day(-5), start_t: "10:00", end_t: "12:00", week_label: "1주", cells: [{ class_id: S.cls[0], subject_id: S.sub, staff_id: null }] });
  await call("recordsPaste", { session_id: (x.sessions as J[]).find((y) => y.on_date === day(-5))!.id, class_id: S.cls[0], field: "hw", rows: S.kids.map((student_id: string) => ({ student_id, value: "A" })) });
  await open(page, `dash/${S.cls[0]}`);
  const cells = page.locator("main tbody tr td").filter({ hasText: KIDS[0] });
  await expect(cells).toHaveText([/\(1\)/, /\(2\)/], LOAD);
  await home(page);
  await other(1, { name: KIDS[1], name_no: 0 });
  await page.goBack();
  await expect(page.locator("main tbody")).toContainText(KIDS[1], LOAD);
  await expect(cells).toHaveCount(1); await expect(cells).not.toContainText("(");
});

test("관리 대상: 다녀오는 사이 이름이 같아진 학생은 번호가 붙고, 다시 달라지면 새 이름만 보임(옛 이름 · 옛 번호가 남지 않음)", async ({ page }) => {
  const other = async (k: number, v: J) => { await call("studentSave", { ...(await call("studentGet", { id: S.kids[k] })).student, ...v }); };
  // 5명 이하인 반은 반 평균보다 낮은 학생만 오른다(lib/class_focus.ts): 둘째 학생만 낮게
  await roster(1, "class_id", S.cls[0]); await other(0, { school_name: "가상을중" }); await other(1, { name: KIDS[1], name_no: 0, school_name: "가상을중" });
  const x = await call("sessionSave", { term_id: S.term, on_date: day(-6), start_t: "10:00", end_t: "12:00", week_label: "1주", cells: [{ class_id: S.cls[0], subject_id: S.sub, staff_id: null }] });
  await call("recordsPaste", { session_id: (x.sessions as J[]).find((y) => y.on_date === day(-6))!.id, class_id: S.cls[0], field: "hw", rows: [[0, "A"], [1, "D"]].map(([k, value]) => ({ student_id: S.kids[k as number], value })) });
  await open(page, `care/class/${S.cls[0]}`);
  const main = page.locator("main tbody");
  await expect(main).toContainText(KIDS[1], LOAD);
  await home(page);
  await other(1, { name: KIDS[0], name_no: 2 });
  await page.goBack();
  await expect(main).toContainText(new RegExp(`${KIDS[0]}\\s*\\(2\\)`), LOAD); await expect(main).not.toContainText(KIDS[1]);
  await both(page, "7_관리대상_번호");
  await home(page);
  await other(1, { name: KIDS[1], name_no: 0 });
  await page.goBack();
  await expect(main).toContainText(KIDS[1], LOAD); await expect(main).not.toContainText("(2)");
});
