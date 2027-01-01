// 주간 기록을 두 길로 걷는다: ① 반 · 과목 · 주 · 회차 · 항목 · 내 수업만으로 거르고 줄 차례를 바꾼 채 ② 저장 답을 붙들어 둔 채 다음 칸 · 다음 학생 · 다른 반 · 다른 주로 옮김.
//   친 값은 친 학생 · 친 주에만 들어가고, 답을 놓은 뒤에도 화면에 그대로이고, 혼자 쓰는데 '다른 분이 고쳤다'가 뜨지 않아야 한다. 자료는 모두 지어낸 가상 자료.
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { SHEET_RULES } from "./sheet_rules";
import { holdAnswers, listen, quiet } from "./slow_kit";

test.describe.configure({ mode: "default", timeout: 180_000 });
const S: J = { kid: {} }, LOAD = { timeout: 30_000 }, TEACHER = "sfw1@test.kr";
const A = ["가상가하나", "가상나두리", "가상다세찬", "가상라네모"], B = ["가상마다섯", "가상바여섯", "가상사일곱"];
const shot = shooter("slow_filter_week");
let call: (a: string, b?: J) => Promise<J>;

test.beforeAll(async ({ playwright }) => {
  resetDb();
  const rq = await playwright.request.newContext();
  S.owner = await token(rq, "owner@test.kr", "가상원장");
  const c = (a: string, b: J = {}) => apiCall(rq, a, b, S.owner, "weiz");
  await token(rq, TEACHER, "가상강사하나");
  await c("userSave", { email: TEACHER, name: "가상강사하나", status: "approved", memberships: ["class", "scores_weekly"].map((area) => ({ workspace_id: "weiz", area, role: "editor" })) });
  await c("staffSave", { name: "가상강사하나", email: TEACHER }); await c("staffSave", { name: "가상강사둘" });
  await c("classSetup", { kind: "course", name: "가상 늦은과정" });
  S.course = ((await c("classMeta")).courses as J[]).find((x) => x.name === "가상 늦은과정")!.id;
  await c("classSetup", { kind: "term", course_id: S.course, name: "가상 늦은학기", starts_on: "2026-10-01", ends_on: "2026-12-31" });
  await c("classSetup", { kind: "subject", course_id: S.course, name: "가상기하", category: "수학" });
  await c("classSetup", { kind: "subject", course_id: S.course, name: "가상대수", category: "수학" });
  for (const n of ["가상가반", "가상나반"]) await c("classSetup", { kind: "class", course_id: S.course, name: n });
  const m = await c("classMeta"), id = (a: string, n: string) => (m[a] as J[]).find((x) => x.name === n)!.id;
  Object.assign(S, { term: id("terms", "가상 늦은학기"), geo: id("subjects", "가상기하"), alg: id("subjects", "가상대수"), A: id("classes", "가상가반"), B: id("classes", "가상나반") });
  await c("rulesSave", { course_id: S.course, term_id: S.term, ...SHEET_RULES });
  for (const [cls, names] of [[S.A, A], [S.B, B]] as [number, string[]][]) {
    for (const [k, n] of names.entries()) {
      const s = (await c("studentSave", { name: n, school_name: k % 2 ? "가상갑중" : "가상을중" })).id;
      S.kid[n] = s;
      await c("rosterAdd", { course_id: S.course, student_ids: [s] });
      await c("rosterSave", { course_id: S.course, student_id: s, field: "class_id", value: cls });
    }
  }
  const me = id("staff", "가상강사하나"), other = id("staff", "가상강사둘");
  // 3주차에는 가상가반 수업이 둘(토 · 일)
  for (const [d, w] of [["2026-10-10", 1], ["2026-10-17", 2], ["2026-10-24", 3]] as [string, number][]) {
    await c("sessionSave", { term_id: S.term, on_date: d, start_t: "10:00", end_t: "12:00", week_label: `${w}주차`, cells: [{ class_id: S.A, subject_id: S.geo, staff_id: me }, { class_id: S.B, subject_id: S.geo, staff_id: other }] });
    await c("sessionSave", { term_id: S.term, on_date: d, start_t: "13:00", end_t: "15:00", week_label: `${w}주차`, cells: [{ class_id: S.A, subject_id: S.alg, staff_id: other }, { class_id: S.B, subject_id: S.alg, staff_id: me }] });
  }
  await c("sessionSave", { term_id: S.term, on_date: "2026-10-25", start_t: "10:00", end_t: "12:00", week_label: "3주차", cells: [{ class_id: S.A, subject_id: S.geo, staff_id: me }] });
  const t = await c("classTerm", { term_id: S.term });
  S.w = [1, 2, 3].map((i) => (t.weeks as J[]).find((x) => x.category === "수학" && x.label === `${i}주차`)!.id);
  S.sun = (t.sessions as J[]).find((x) => x.on_date === "2026-10-25")!.id;
  await rq.dispose();
});
test.beforeEach(async ({ request, page }) => { call = (a, b = {}) => apiCall(request, a, b, S.owner, "weiz"); await page.setViewportSize({ width: 1707, height: 897 }); });

const cell = (p: Page, n: string, l: string) => p.getByLabel(`${n} ${l}`, { exact: true });
const type = async (p: Page, n: string, l: string, v: string) => { const x = cell(p, n, l); await x.fill(v); await x.press("Tab"); };
const ready = (p: Page) => expect(p.locator(".loading")).toHaveCount(0, LOAD);
const hash = async (p: Page, path: string) => { await p.evaluate((h) => { location.hash = h; }, `#/weiz/class/${S.term}/week/${path}`); await ready(p); };
const enter = async (p: Page, path: string, who = "owner@test.kr") => { await openAs(p, who, `/#/weiz/class/${S.term}/week/${path}`, 45_000); await ready(p); await listen(p); };
const pick = async (p: Page, l: string, v: string | number) => { await p.locator(".cond").getByLabel(l, { exact: true }).selectOption(String(v)); await ready(p); };
const saved = (p: Page) => expect(p.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
const names = async (p: Page) => (await p.locator("main table tbody tr td:first-child").allInnerTexts()).map((x) => x.split("\n")[0].trim());
/** 그 주 그 반 그 과목 기록 가운데 이 학생의 한 칸(DB 값) */
const val = async (w: number, n: string, f: string, o: { cls?: number; sub?: number; sid?: number } = {}) =>
  ((await call("weekSheet", { term_id: S.term, class_id: o.cls ?? S.A, subject_id: o.sub ?? S.geo, week_id: S.w[w - 1], ...(o.sid ? { session_id: o.sid } : {}) })).rows as J[]).find((r) => r.student.id === S.kid[n])?.[f];
const vals = async (w: number, ns: string[], f: string, o: { cls?: number; sub?: number; sid?: number } = {}) => { const r: unknown[] = []; for (const n of ns) r.push(await val(w, n, f, o)); return r; };

test("1 한 주씩: 답을 붙든 채 다음 칸 → 다음 학생 → 다른 반 → 다른 과목 → 다른 주 → 둘째 회차에 이어 침", async ({ page }) => {
  await enter(page, `now/${S.A}/${S.geo}/${S.w[0]}`);
  await expect(cell(page, A[0], "테스트")).toBeVisible(LOAD);
  const h = await holdAnswers(page, ["recordSave"]);
  await type(page, A[0], "테스트", "91"); await type(page, A[0], "발표", "3"); await type(page, A[1], "테스트", "72");
  await h.wait(3);
  await pick(page, "반", S.B); await expect(cell(page, B[0], "테스트")).toHaveValue("", LOAD);
  await type(page, B[0], "테스트", "53");
  await pick(page, "과목", S.alg); await expect(cell(page, B[0], "테스트"), "앞 과목에서 친 값이 보이지 않음").toHaveValue("", LOAD);
  await type(page, B[0], "테스트", "54");
  await pick(page, "주", S.w[1]); await expect(cell(page, B[0], "테스트"), "앞 주에서 친 값이 보이지 않음").toHaveValue("", LOAD);
  await type(page, B[1], "태도 지적", "2");
  await h.wait(6);
  await pick(page, "반", S.A); await pick(page, "과목", S.geo); await pick(page, "주", S.w[2]);
  await pick(page, "회차", `${S.w[2]}.${S.sun}`); await expect(cell(page, A[0], "과제")).toBeVisible(LOAD);
  await cell(page, A[0], "과제").selectOption("C");
  await expect.soft(cell(page, A[0], "과제"), "답을 기다리는 동안 고른 값 그대로").toHaveValue("C");
  await h.free(); await saved(page);
  await expect.soft(cell(page, A[0], "과제"), "답이 온 뒤에도").toHaveValue("C");
  expect.soft([await vals(1, A, "test"), await vals(1, A, "act")], "가반 1주차").toEqual([[91, 72, null, null], [3, null, null, null]]);
  expect.soft([await vals(1, B, "test", { cls: S.B }), await vals(1, B, "test", { cls: S.B, sub: S.alg })], "나반 1주차 두 과목").toEqual([[53, null, null], [54, null, null]]);
  expect.soft(await vals(2, B, "beh", { cls: S.B, sub: S.alg }), "나반 2주차").toEqual([null, 2, null]);
  expect.soft([await val(3, A[0], "hw", { sid: S.sun }), await val(3, A[0], "hw")], "고른 회차에만").toEqual(["C", null]);
  await pick(page, "주", S.w[0]); await expect.soft(cell(page, A[0], "테스트"), "돌아오면 친 값").toHaveValue("91", LOAD);
  await quiet(page, "혼자 쓰는데 부딪힘 · 실패 글 없음");
  await shot(page, "1_돌아온뒤");
});

test("2 한 주씩: 답을 붙든 채 같은 칸을 다시 고침 · 지움 → 다른 주에 다녀와도 마지막에 친 값", async ({ page }) => {
  await enter(page, `now/${S.A}/${S.geo}/${S.w[1]}`);
  await expect(cell(page, A[0], "테스트")).toBeVisible(LOAD);
  const h = await holdAnswers(page, ["recordSave"]);
  await type(page, A[0], "테스트", "11"); await h.wait(1);
  await type(page, A[0], "테스트", "12"); await type(page, A[1], "테스트", "20"); await type(page, A[1], "테스트", "");
  await cell(page, A[2], "출결").selectOption("결석"); await cell(page, A[2], "출결").selectOption("지각");
  await pick(page, "주", S.w[0]); await expect(cell(page, A[0], "테스트")).toBeVisible(LOAD);
  await pick(page, "주", S.w[1]);
  await expect.soft(cell(page, A[0], "테스트"), "답 오기 전에 돌아와도 마지막에 친 값").toHaveValue("12", LOAD);
  await expect.soft(cell(page, A[1], "테스트")).toHaveValue(""); await expect.soft(cell(page, A[2], "출결")).toHaveValue("지각");
  await h.free(); await saved(page);
  await expect.poll(async () => [await vals(2, A, "test"), await val(2, A[2], "att")], LOAD).toEqual([[12, null, null, null], "지각"]);
  await expect.soft(cell(page, A[0], "테스트")).toHaveValue("12"); await expect.soft(cell(page, A[1], "테스트")).toHaveValue("");
  await quiet(page, "내가 앞서 친 값을 다른 분의 값으로 보지 않음");
});

test("3 이름 · 학교로 줄 차례를 바꾼 채: 답을 붙든 사이 Enter 로 내려가며 치고 차례를 또 바꿈 → 친 학생에게만", async ({ page }) => {
  await enter(page, `now/${S.A}/${S.alg}/${S.w[0]}`);
  const head = page.locator("main table thead th");
  await head.first().click(); await expect.poll(() => names(page), LOAD).toEqual([...A].reverse());
  const h = await holdAnswers(page, ["recordSave"]);
  await cell(page, A[3], "테스트").fill("44"); await cell(page, A[3], "테스트").press("Enter");
  await expect.soft(cell(page, A[2], "테스트"), "Enter 는 지금 보이는 아래 학생").toBeFocused();
  await page.keyboard.type("33"); await page.keyboard.press("Enter"); await h.wait(2);
  await head.nth(1).click(); // 학교 차례로 — 앞의 두 답은 아직
  const now = await names(page); expect.soft(now, "차례가 바뀜").not.toEqual([...A].reverse());
  await expect.soft(cell(page, A[3], "테스트")).toHaveValue("44"); await expect.soft(cell(page, A[2], "테스트")).toHaveValue("33");
  await type(page, now[0], "노트 미흡", "1"); await type(page, now[3], "노트 미흡", "2");
  await h.free(); await saved(page);
  expect.soft(await vals(1, A, "test", { sub: S.alg })).toEqual([null, null, 33, 44]);
  expect.soft(await vals(1, [now[0], now[3]], "nt", { sub: S.alg })).toEqual([1, 2]);
  expect.soft(await names(page), "답이 온 뒤에도 고른 차례 그대로").toEqual(now);
  await quiet(page, "부딪힘 글 없음");
});

test("4 한 항목씩: 답을 붙든 채 다음 학생 · 다음 주 → 다른 항목 → 다른 반 → 복습", async ({ page }) => {
  await enter(page, `item/${S.A}/${S.geo}/beh`);
  await expect(cell(page, A[0], "1주차 태도 지적")).toBeVisible(LOAD);
  const h = await holdAnswers(page, ["recordSave", "reviewSave"]);
  await type(page, A[0], "1주차 태도 지적", "1"); await type(page, A[1], "1주차 태도 지적", "2"); await type(page, A[0], "2주차 태도 지적", "3"); await type(page, A[3], "3주차 (일) 태도 지적", "4");
  await h.wait(4);
  await pick(page, "항목", "act"); await expect(cell(page, A[0], "2주차 발표"), "앞 항목에서 친 값이 보이지 않음").toHaveValue("", LOAD);
  await type(page, A[0], "2주차 발표", "4");
  await pick(page, "반", S.B); await expect(cell(page, B[2], "1주차 발표")).toHaveValue("", LOAD);
  await type(page, B[2], "1주차 발표", "5"); await h.wait(6);
  await pick(page, "항목", "review"); await expect(cell(page, B[0], "복습 1회 점수")).toBeVisible(LOAD);
  await type(page, B[0], "복습 1회 점수", "88");
  await pick(page, "반", S.A); await expect.soft(cell(page, A[0], "복습 1회 점수"), "다른 반 학생 칸은 빈 채").toHaveValue("", LOAD);
  await type(page, A[1], "복습 1회 점수", "66");
  await h.free(); await saved(page);
  expect.soft([await vals(1, A, "beh"), await val(2, A[0], "beh"), await val(3, A[3], "beh", { sid: S.sun }), await val(3, A[3], "beh")]).toEqual([[1, 2, null, null], 3, 4, null]);
  expect.soft([await vals(2, A, "act"), await vals(1, B, "act", { cls: S.B })]).toEqual([[4, null, null, null], [null, null, 5]]);
  await expect.soft(cell(page, A[1], "복습 1회 점수")).toHaveValue("66");
  await pick(page, "반", S.B); await expect.soft(cell(page, B[0], "복습 1회 점수")).toHaveValue("88", LOAD);
  await pick(page, "항목", "act"); await expect.soft(cell(page, B[2], "1주차 발표"), "답이 온 뒤 그 항목으로 돌아와도").toHaveValue("5", LOAD);
  await quiet(page, "부딪힘 글 없음"); await shot(page, "4_한항목씩");
});

/** 떠 있는 창 · 물음을 모두 닫음 */
const shut = async (p: Page) => { for (let i = 0; i < 6 && await p.getByRole("dialog").count(); i++) { await p.keyboard.press("Escape"); await p.waitForTimeout(200); } await expect(p.getByRole("dialog")).toHaveCount(0); };
const pasteBox = async (page: Page, what: string, text: string) => {
  await page.getByRole("button", { name: "엑셀에서 붙여넣기", exact: true }).click();
  const d = page.getByRole("dialog", { name: "엑셀에서 붙여넣기" });
  await d.getByLabel("붙여넣을 항목").selectOption(what); await d.getByLabel("붙여넣을 내용").fill(text);
  return d;
};

/** '이미 값이 있는 칸' 물음이 뜨면 [계속](고치기 전에는 뜨지 않고 그 칸이 빠졌음) */
const goOn = async (p: Page, who: string) => { const d = p.getByRole("dialog", { name: "이미 값이 있는 칸을 바꿉니다" }); await expect.soft(d, "방금 친 값도 '이미 있는 값'으로 물음").toContainText(who, { timeout: 8000 }); if (await d.count()) await d.getByRole("button", { name: "계속", exact: true }).click(); };
const put = (page: Page) => page.getByRole("dialog", { name: "엑셀에서 붙여넣기" }).getByRole("button", { name: "넣기", exact: true }).click();

test("5 붙여넣기: 줄 차례를 바꾼 채 · 방금 친 칸의 답을 붙든 채 같은 열에 붙임 → 보이는 차례대로 모두 들어감", async ({ page }) => {
  await enter(page, `now/${S.B}/${S.geo}/${S.w[1]}`);
  await page.locator("main table thead th").first().click(); await expect.poll(() => names(page), LOAD).toEqual([...B].reverse());
  const h = await holdAnswers(page, ["recordSave"]);
  await type(page, B[2], "테스트", "10"); await h.wait(1); // 서버에는 들어갔고 답만 아직
  const d = await pasteBox(page, "test", "71\n62\n53");
  await put(page); await page.waitForTimeout(500); await h.free(); await goOn(page, B[2]);
  await expect.soft(d, "셋 다 들어감").toContainText("3명에게 넣었습니다(표 순서대로)", { timeout: 8000 });
  await shot(page, "5_붙여넣은뒤"); await shut(page);
  await expect.poll(() => vals(2, B, "test", { cls: S.B }), { timeout: 8000 }).toEqual([53, 62, 71]);
  for (const [n, v] of [[B[2], "71"], [B[1], "62"], [B[0], "53"]]) await expect.soft(cell(page, n, "테스트")).toHaveValue(v, LOAD);
  await quiet(page, "방금 내가 친 칸을 다른 분의 칸으로 보지 않음");
});

test("5-2 붙여넣기: 창을 연 뒤 [넣기] 앞에 그 답이 와도(표를 새로 받아도) 방금 친 칸이 빠지지 않음", async ({ page }) => {
  await enter(page, `now/${S.B}/${S.alg}/${S.w[1]}`); await expect(cell(page, B[0], "테스트")).toBeVisible(LOAD);
  const h = await holdAnswers(page, ["recordSave"]);
  await type(page, B[0], "테스트", "10"); await h.wait(1);
  const d = await pasteBox(page, "test", "31\n32\n33");
  const again = page.waitForResponse((r) => (r.request().postData() ?? "").includes('"weekSheet"'), { timeout: 15_000 }); await h.free(); await again; await page.waitForTimeout(500);
  await put(page); await goOn(page, B[0]);
  await expect.soft(d).toContainText("3명에게 넣었습니다(표 순서대로)", { timeout: 8000 }); await shut(page);
  expect.soft(await vals(2, B, "test", { cls: S.B, sub: S.alg })).toEqual([31, 32, 33]);
  await quiet(page, "방금 내가 친 칸을 다른 분의 칸으로 보지 않음");
});

test("5-3 붙여넣기: 창이 열린 사이 정말 다른 분이 고친 칸은 전처럼 빠지고 알림 — 내가 방금 친 칸은 들어감", async ({ page }) => {
  const o = { cls: S.B, sub: S.alg };
  await enter(page, `now/${S.B}/${S.alg}/${S.w[1]}`); await expect(cell(page, B[0], "발표")).toBeVisible(LOAD);
  const sh = await call("weekSheet", { term_id: S.term, class_id: S.B, subject_id: S.alg, week_id: S.w[1] });
  const h = await holdAnswers(page, ["recordSave"]);
  await type(page, B[0], "발표", "1"); await h.wait(1);
  const d = await pasteBox(page, "act", "3\n4\n5");
  await call("recordSave", { session_id: sh.cell.session_id, class_id: S.B, student_id: S.kid[B[1]], field: "act", value: 2, from: null }); // 다른 분
  await put(page); await page.waitForTimeout(500); await h.free(); await goOn(page, B[0]);
  await expect.soft(page.locator("#toasts")).toContainText("1칸은 그사이 다른 분이 고쳐 붙여넣지 않았습니다", LOAD); await expect.soft(d, "막힌 칸이 보이게 창을 닫음").toHaveCount(0);
  await shot(page, "5_3_다른분이고친칸"); await shut(page);
  expect.soft(await vals(2, B, "act", o), "다른 분의 2 는 그대로 · 나머지는 들어감").toEqual([3, 2, 5]);
  await expect.soft(cell(page, B[1], "발표")).toHaveValue("2", LOAD);
});

test("6 붙여넣기 답을 붙든 사이: 창이 닫히지 않고 다른 반으로 옮겨지지 않음 → 답이 온 뒤 다른 반에 이어 붙임", async ({ page }) => {
  await enter(page, `now/${S.A}/${S.geo}/${S.w[2]}`);
  await expect(cell(page, A[0], "노트 미흡")).toBeVisible(LOAD);
  const h = await holdAnswers(page, ["recordsPaste"]);
  const d = await pasteBox(page, "nt", "1\n2\n3\n4");
  await d.getByRole("button", { name: "넣기", exact: true }).click(); await h.wait(1);
  await expect.soft(d.getByRole("button", { name: "넣기", exact: true }), "두 번 눌리지 않음").toBeDisabled();
  await page.keyboard.press("Escape"); await page.waitForTimeout(300);
  await shot(page, "6_기다리는중");
  const open = await d.count();
  await h.free();
  if (open) { await expect.soft(d).toContainText("4명에게 넣었습니다", LOAD); }
  await shut(page);
  expect.soft(h.hit.length, "한 번만 보냄").toBe(1);
  await expect.soft(cell(page, A[3], "노트 미흡")).toHaveValue("4", LOAD);
  await pick(page, "반", S.B); await expect(cell(page, B[0], "노트 미흡")).toHaveValue("", LOAD);
  const e = await pasteBox(page, "nt", "7\n8\n9"); await e.getByRole("button", { name: "넣기", exact: true }).click();
  await expect.soft(e).toContainText("3명에게 넣었습니다", LOAD); await shut(page);
  expect.soft([await vals(3, A, "nt"), await vals(3, B, "nt", { cls: S.B })]).toEqual([[1, 2, 3, 4], [7, 8, 9]]);
  await quiet(page, "부딪힘 글 없음");
});

test("7 내 수업만으로 거른 채: 수를 눌러 들어가 치고 답을 붙든 채 돌아옴 → 답이 온 뒤 수가 맞고 거른 것도 그대로", async ({ page }) => {
  await enter(page, `fill/${S.A}/${S.alg}/all`, TEACHER);
  await pick(page, "누구 수업", "mine");
  const t = page.getByRole("table", { name: "주간 기록 안 쓴 곳" }), link = (n: number) => t.getByRole("link", { name: `3주차 가상나반 가상대수 ${n}/3명 입력`, exact: true });
  await expect(t.locator("thead th"), "주 · 시작 날짜 · 때 + 내 수업 둘").toHaveCount(5, LOAD);
  await link(0).click(); await expect(cell(page, B[0], "테스트")).toBeVisible(LOAD);
  const h = await holdAnswers(page, ["recordSave"]);
  await type(page, B[0], "테스트", "5"); await type(page, B[2], "테스트", "6"); await h.wait(2);
  await hash(page, `fill/${S.B}/${S.alg}/mine`);
  await h.free();
  await expect.soft(link(2), "답이 온 뒤 수(새로 고치지 않아도)").toBeVisible(LOAD);
  await expect.soft(page.getByLabel("누구 수업", { exact: true })).toHaveValue("mine"); await expect.soft(t.locator("thead th")).toHaveCount(5);
  expect.soft(await vals(3, B, "test", { cls: S.B, sub: S.alg })).toEqual([5, null, 6]);
  await quiet(page, "부딪힘 글 없음"); await shot(page, "7_내수업만");
});

test("8 바뀐 내역에서 되돌리는 답을 붙든 채 닫고 그 칸 · 다음 학생에 이어 침 → 마지막에 친 값", async ({ page }) => {
  await enter(page, `now/${S.B}/${S.alg}/${S.w[0]}`);
  await expect(cell(page, B[1], "테스트")).toBeVisible(LOAD);
  await type(page, B[1], "테스트", "30"); await saved(page); await type(page, B[1], "테스트", "40"); await saved(page);
  await expect.poll(() => val(1, B[1], "test", { cls: S.B, sub: S.alg }), LOAD).toBe(40);
  const h = await holdAnswers(page, ["classUndo"]);
  await page.getByRole("button", { name: "바뀐 내역", exact: true }).click();
  const L = page.getByRole("dialog", { name: "바뀐 내역" }); await expect(L.locator("tbody tr").first()).toContainText("30 → 40", LOAD);
  await L.locator("tbody tr").first().getByRole("button", { name: "되돌리기" }).click();
  await page.getByRole("dialog", { name: "되돌리기", exact: true }).getByRole("button", { name: "되돌리기", exact: true }).click(); await h.wait(1);
  await page.keyboard.press("Escape"); await page.waitForTimeout(300);
  const locked = await page.getByRole("dialog").count(); // 답을 기다리는 동안 창이 잠겨 있으면 놓은 뒤에 친다
  if (locked) { await h.free(); await expect(page.locator("#toasts")).toContainText("되돌렸습니다", LOAD); while (await page.getByRole("dialog").count()) { await page.keyboard.press("Escape"); await page.waitForTimeout(200); } }
  console.log("8 되돌리는 동안 창 잠김", !!locked);
  await type(page, B[1], "테스트", "50"); await type(page, B[2], "테스트", "60");
  await h.free(); await saved(page);
  await expect.poll(() => vals(1, B.slice(1), "test", { cls: S.B, sub: S.alg }), LOAD).toEqual([50, 60]);
  await expect.soft(cell(page, B[1], "테스트")).toHaveValue("50"); await expect.soft(cell(page, B[2], "테스트")).toHaveValue("60");
  await quiet(page, "내가 되돌린 값을 다른 분의 값으로 보지 않음");
});
