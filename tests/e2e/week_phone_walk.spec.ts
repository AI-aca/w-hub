// 휴대폰으로 넣은 주간 기록이 끝까지 맞는지(항목 218, 전수조사 26번): 휴대폰 ↔ PC 한 주씩 · 한 항목씩 · 안 쓴 곳 보기 · 평가 · 학생 리포트 · 학생 화면이 같은 값.
//   끊긴 사이 다른 분이 같은 칸을 바꿈 · 결석이면 과제 D 로 셈 · 안 본 테스트와 0점 · 음수 · 1차(0~5점 · 날짜 붙은 복습) 학기 · 선생님으로 이어지지 않은 입력 권한 · 휴회 · 그만둔 학생.
//   넣기 · 이어 누르기 · 겹침 창 · 모두 출석 · 맡은 반 · 반 옮김은 week_phone.spec.ts 에 있다. 자료는 모두 가상.
import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, settled, token } from "./daily_kit";
import { loginAs, prepare, resetDb } from "./fixtures";
import { SHEET_RULES } from "./sheet_rules";
import { API } from "./urls";

test.describe.configure({ mode: "serial", timeout: 180_000 });
test.beforeAll(resetDb);
const S: J = { kid: {} }, LOAD = { timeout: 15_000 }, ED = "wkw1@test.kr";
const N = ["가상강하나", "가상김두리", "가상박세찬", "가상서네모", "가상오다섯", "가상정여섯"];
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/week_phone_walk`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await settled(page); await page.screenshot({ path: `${OUT}/${name}.png` }); };
let call: (a: string, b?: J) => Promise<J>;
test.beforeEach(({ request }) => { call = (a, b = {}) => apiCall(request, a, b, S.owner, "weiz"); });

const PHONE = { width: 390, height: 844 }, PC = { width: 1707, height: 897 };
const item = (page: Page, f: string) => page.locator(`.wkp-items [data-item=${f}]`);
const count = (page: Page, f: string) => item(page, f).locator("span");
const line = (page: Page, n: string) => page.locator(".wkp-list li").filter({ hasText: n });
const btn = (page: Page, n: string, v: string) => line(page, n).getByRole("button", { name: v, exact: true });
const cell = (page: Page, n: string, l: string) => page.getByLabel(`${n} ${l}`, { exact: true });
const saved = (page: Page) => expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
const fill = async (page: Page, n: string, l: string, v: string) => { const x = cell(page, n, l); await x.fill(v); await x.blur(); };
const row = async (n: string, sid: number = S.b1): Promise<J> => (await call("weeklySheet", { session_id: sid, class_id: S.A })).records.find((r: J) => r.student_id === S.kid[n]) ?? {};
const put = (n: string, f: string, value: unknown, sid: number = S.b1) => call("recordSave", { session_id: sid, class_id: S.A, student_id: S.kid[n], field: f, value });
/** 평가의 그 학생 항목 점수(기하) */
const comp = async (n: string, term: number = S.t2): Promise<J> => { const d = await call("evalClass", { term_id: term, class_id: S.A }); return (d.rows as J[]).find((r) => r.student_id === S.kid[n])!; };
const go = async (page: Page, path: string, size = PHONE) => {
  await page.setViewportSize(size);
  await page.goto("about:blank");
  await page.goto(`/#/weiz/${path}`);
  await expect(page.locator("main.main .head")).toBeVisible(LOAD);
  await expect(page.locator(".loading")).toHaveCount(0, LOAD);
};
const week = (w: number, t: number = S.t2) => `class/${t}/week/now/${S.A}/${S.sub}/${w}`;
const enter = async (page: Page, email = "owner@test.kr") => { await prepare(page); await page.goto("/"); await loginAs(page, email, "가상원장"); };

test("준비: [1차](0~5점 · 복습) · [2차](처음 기준) 학기 · 반 하나 · 학생 여섯 · 선생님으로 이어지지 않은 입력 권한 하나", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "가상원장");
  const setup = (b: J) => call("classSetup", b);
  await setup({ kind: "course", name: "가상 써보기과정" });
  S.course = (await call("classMeta")).courses[0].id;
  await setup({ kind: "term", course_id: S.course, name: "[1차] 가상학기", starts_on: "2026-10-01", ends_on: "2026-11-30" });
  await setup({ kind: "term", course_id: S.course, name: "[2차] 가상학기", starts_on: "2026-12-01", ends_on: "2027-02-28" });
  await setup({ kind: "subject", course_id: S.course, name: "기하", category: "수학" });
  await setup({ kind: "class", course_id: S.course, name: "가상가반" });
  const m = await call("classMeta");
  [S.t1, S.t2] = ["[1차] 가상학기", "[2차] 가상학기"].map((n) => m.terms.find((x: J) => x.name === n).id);
  S.sub = m.subjects[0].id; S.A = m.classes[0].id;
  await call("rulesSave", { course_id: S.course, term_id: S.t1, ...SHEET_RULES });
  for (const n of N) {
    S.kid[n] = (await call("studentSave", { name: n, school_name: "가상중학교" })).id;
    await call("rosterAdd", { course_id: S.course, student_ids: [S.kid[n]] });
    await call("rosterSave", { course_id: S.course, student_id: S.kid[n], field: "class_id", value: S.A });
  }
  for (const [k, t, days] of [["a", S.t1, ["2026-10-10", "2026-10-17"]], ["b", S.t2, ["2026-12-12", "2026-12-19"]]] as [string, number, string[]][]) {
    for (const [i, d] of days.entries()) {
      const s = await call("sessionSave", { term_id: t, on_date: d, start_t: "10:00", end_t: "12:00", week_label: `${i + 1}주차`, cells: [{ class_id: S.A, subject_id: S.sub }] });
      S[`${k}${i + 1}`] = s.sessions.find((x: J) => x.on_date === d).id;
    }
    const wk = (await call("classTerm", { term_id: t })).weeks as J[];
    for (const i of [1, 2]) S[`${k}w${i}`] = wk.find((x) => x.category === "수학" && x.label === `${i}주차`)!.id;
  }
  await token(request, ED, "가상입력만");
  await call("userSave", { email: ED, name: "가상입력만", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_weekly", role: "editor" }] });
});

/** PC 세 보기 · 평가 · 학생 화면 · 리포트가 모두 이 값인지. v = 학생마다 [출결, 과제, 테스트 1주차 글] */
async function everywhere(page: Page, v: Record<string, [string, string, string]>, no: string): Promise<void> {
  await go(page, week(S.bw1), PC);
  for (const [n, x] of Object.entries(v)) for (const [i, l] of ["출결", "과제", "테스트"].entries()) await expect(cell(page, n, l), `한 주씩 ${n} ${l}`).toHaveValue(x[i], LOAD);
  await shot(page, `${no}_PC_한주씩`);
  for (const [i, f, l] of [[0, "att", "출결"], [1, "hw", "과제"], [2, "test", "테스트"]] as [number, string, string][]) {
    await go(page, `class/${S.t2}/week/item/${S.A}/${S.sub}/${f}`, PC);
    for (const [n, x] of Object.entries(v)) await expect(cell(page, n, `1주차 ${l}`), `한 항목씩 ${n} ${l}`).toHaveValue(x[i], LOAD);
  }
  await go(page, `class/${S.t2}/report/${S.A}/${S.rep}?o=${S.kid[N[0]]}`, PC);
  const c = (await comp(N[0])).comp[S.sub], habit = page.locator(".rp-sheet").first().locator("table", { hasText: "출결 점수" }).locator("tbody td");
  const f1 = (x: number) => x.toFixed(1), n1 = (x: number) => String(Math.round(x * 10) / 10); // 리포트 · 학생 화면의 숫자 꼴
  await expect(habit.nth(0), "리포트 출결").toContainText(f1(c.attendance), LOAD);
  await expect(habit.nth(1), "리포트 과제").toContainText(`${f1(c.homework)}점`);
  await expect(habit.nth(3), "리포트 테스트").toContainText(c.test == null ? "기록 없음" : f1(c.test));
  await shot(page, `${no}_리포트`);
  await go(page, `class/${S.kid[N[0]]}`, PC);
  await expect(page.getByTestId("stu-course")).toContainText(n1((await comp(N[0])).final), LOAD);
  await shot(page, `${no}_학생화면`);
}

test("휴대폰에서 넣은 값이 PC 한 주씩 · 한 항목씩 · 안 쓴 곳 · 평가 · 리포트 · 학생 화면에 같음 → 휴대폰에서 고침 → PC 에서 고침 → 빈칸으로", async ({ page }) => {
  await enter(page);
  await go(page, week(S.bw1));
  await btn(page, N[2], "결석").click();
  await page.getByRole("button", { name: "남은 학생 모두 출석 (5명)" }).click();
  await expect(count(page, "att")).toHaveText("6/6", LOAD);
  await item(page, "hw").click();
  await btn(page, N[0], "A").click(); await btn(page, N[1], "C").click();
  await item(page, "test").click();
  await fill(page, N[0], "테스트", "90"); await fill(page, N[1], "테스트", "0");
  await saved(page);
  const wk = ((await call("reportSets", { term_id: S.t2 })).terms as J[]).find((x) => x.id === S.t2)!.weeks as J[];
  S.rep = (await call("reportSetSave", { term_id: S.t2, name: "가상 리포트", mocks_only: false, from: { term_id: S.t2, on: wk[0].from }, to: { term_id: S.t2, on: wk[1].to }, mock_ids: [], target: "all", class_ids: [], student_ids: [] })).made.no;
  await everywhere(page, { [N[0]]: ["출석", "A", "90"], [N[1]]: ["출석", "C", "0"], [N[2]]: ["결석", "D", ""], [N[3]]: ["출석", "B", ""] }, "1");
  await go(page, `class/${S.t2}/week/fill/${S.A}/${S.sub}/all`, PC);
  const t = page.getByRole("table", { name: "주간 기록 안 쓴 곳" });
  await expect(t.getByRole("link", { name: /^1주차 .* 6\/6명 입력$/ })).toBeVisible(LOAD);
  await expect(t.getByRole("link", { name: /^2주차 .* 0\/6명 입력$/ })).toBeVisible();
  await shot(page, "1_안쓴곳");
  // 휴대폰에서 고침
  await go(page, week(S.bw1));
  await item(page, "hw").click(); await btn(page, N[0], "C").click();
  await item(page, "test").click(); await fill(page, N[0], "테스트", "70.5");
  await item(page, "att").click(); await btn(page, N[0], "지각").click(); await btn(page, N[2], "출석").click();
  await saved(page);
  await everywhere(page, { [N[0]]: ["지각", "C", "70.5"], [N[1]]: ["출석", "C", "0"], [N[2]]: ["출석", "B", ""] }, "2");
  // PC 에서 고침 → 휴대폰
  await go(page, week(S.bw1), PC);
  await cell(page, N[0], "과제").selectOption("A"); await fill(page, N[0], "테스트", "55"); await cell(page, N[1], "출결").selectOption("결석");
  await saved(page);
  await go(page, week(S.bw1));
  await expect(btn(page, N[1], "결석")).toHaveAttribute("aria-pressed", "true", LOAD);
  await item(page, "hw").click(); await expect(btn(page, N[0], "A")).toHaveAttribute("aria-pressed", "true"); await expect(btn(page, N[1], "D")).toBeDisabled();
  await item(page, "test").click(); await expect(cell(page, N[0], "테스트")).toHaveValue("55");
  // 휴대폰에서 빈칸으로: 평가도 넣기 전과 같은 '기록 없음'
  await fill(page, N[0], "테스트", ""); await saved(page);
  await expect.poll(async () => (await row(N[0])).test ?? null, LOAD).toBe(null);
  expect((await comp(N[0])).comp[S.sub].test ?? null, "지운 테스트는 평가에서 안 본 것").toBe(null);
  await page.reload();
  await item(page, "test").click(LOAD);
  await expect(cell(page, N[0], "테스트")).toHaveValue("");
  await item(page, "book").click();
  await btn(page, N[3], "미지참").click(); await saved(page);
  expect((await row(N[3])).book).toBe(true);
  await btn(page, N[3], "미지참").click(); await saved(page);
  expect((await row(N[3])).book ?? false).toBe(false);
});

test("휴대폰을 켜 둔 채 PC 에서 고침: 다른 주에 갔다 오면 새 값", async ({ page }) => {
  await enter(page);
  await go(page, week(S.bw1));
  await item(page, "test").click();
  await put(N[4], "test", 77);
  const to = async (w: number) => { const s = page.locator(".cond").getByLabel("주", { exact: true }); if (!(await s.isVisible())) await page.locator(".cond-sum").click(); await s.selectOption(String(w)); await expect(page).toHaveURL(new RegExp(`/${w}$`)); };
  await to(S.bw2); await expect(count(page, "test")).toHaveText("0/6", LOAD);
  await to(S.bw1);
  await expect(cell(page, N[4], "테스트")).toHaveValue("77", LOAD);
});

test("끊긴 채 여러 칸을 넣은 사이 다른 분이 그 가운데 하나를 바꿈: 이으면 그 칸만 고르는 창, 나머지는 저장", async ({ page }) => {
  await enter(page);
  await go(page, week(S.bw2));
  await item(page, "hw").click();
  let cut = true;
  await page.route(API, (r) => (cut ? r.abort("internetdisconnected") : r.continue()));
  for (const n of N.slice(0, 3)) await btn(page, n, "A").click();
  await item(page, "test").click(); await fill(page, N[3], "테스트", "64");
  await expect(page.getByTestId("week-unsent")).toContainText("아직 안 보낸 칸 4개", LOAD);
  await put(N[1], "hw", "C", S.b2);
  cut = false;
  await expect(page.getByTestId("weekly-conflict")).toBeVisible(LOAD);
  const d = page.locator("dialog[open]");
  await expect(d).toContainText(N[1]);
  await expect(page.locator("#toasts .toast:not(.out)"), "끊김 알림이 창의 두 값을 가리지 않음").toHaveCount(0);
  for (const t of ["다른 분이 넣은 값: C", "내가 넣은 값: A"]) await expect(d).toContainText(t);
  await shot(page, "3_끊긴사이_고르는창");
  await page.getByRole("button", { name: "내 값(A)으로 바꾸기" }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0, LOAD);
  await expect(page.getByTestId("week-unsent")).toHaveCount(0, LOAD);
  for (const n of N.slice(0, 3)) await expect.poll(async () => (await row(n, S.b2)).hw, LOAD).toBe("A");
  await expect.poll(async () => (await row(N[3], S.b2)).test, LOAD).toBe(64);
});

test("모두 출석 뒤 결석으로 바꾸면 평가에서 과제 0점 · 안 본 테스트는 평균에서 빠지고 0점은 들어감 · 음수 · 소수", async ({ page }) => {
  await call("recordsPaste", { session_id: S.b2, class_id: S.A, field: "test", rows: N.map((n) => ({ student_id: S.kid[n], value: null })) });
  await call("recordsPaste", { session_id: S.b2, class_id: S.A, field: "hw", rows: N.map((n) => ({ student_id: S.kid[n], value: null })) });
  await call("recordsPaste", { session_id: S.b1, class_id: S.A, field: "hw", rows: N.map((n) => ({ student_id: S.kid[n], value: "A" })) });
  await put(N[4], "test", 80); await put(N[5], "test", 80);
  await enter(page);
  await go(page, week(S.bw2));
  await item(page, "att").click();
  await page.getByRole("button", { name: "남은 학생 모두 출석 (6명)" }).click();
  await expect(count(page, "att")).toHaveText("6/6", LOAD);
  const was = (await comp(N[4])).comp[S.sub].homework;
  expect(was, "1주차 A · 2주차 넣지 않음 = B").toBe(80);
  await btn(page, N[4], "결석").click(); await saved(page);
  expect((await comp(N[4])).comp[S.sub].homework, "결석한 주의 과제는 D(0점)").toBe(50);
  await item(page, "test").click();
  await fill(page, N[5], "테스트", "0"); await saved(page);
  expect((await comp(N[4])).comp[S.sub].test, "빈칸은 평균에서 빠짐").toBe(80);
  expect((await comp(N[5])).comp[S.sub].test, "0점은 평균에 듦").toBe(40);
  await fill(page, N[5], "테스트", "-1");
  await expect(page.locator("#toasts")).toContainText("0~100 점");
  await expect(cell(page, N[5], "테스트")).toHaveValue("0");
  expect((await row(N[5], S.b2)).test).toBe(0);
  await fill(page, N[5], "테스트", "61.25"); await saved(page);
  const got = (await row(N[5], S.b2)).test;
  await page.reload(); await item(page, "test").click(LOAD);
  await expect(cell(page, N[5], "테스트"), "소수 둘째 자리").toHaveValue(String(got));
  await item(page, "beh").click();
  for (const v of ["-1", "1.5"]) { await fill(page, N[5], "태도 지적", v); expect((await row(N[5], S.b2)).beh ?? null, `태도 ${v}`).toBe(null); }
});

test("1차 학기: 발표 0~5점 · 날짜 붙은 복습 점수가 테스트 칸에 · 휴대폰에서 고치면 평가도 바뀜 · 2차로 바꾸면 횟수", async ({ page }) => {
  await call("reviewSave", { term_id: S.t1, subject_id: S.sub, student_id: S.kid[N[0]], no: 1, score: 80, session_id: S.a2 });
  await enter(page);
  await go(page, week(S.aw1, S.t1));
  await item(page, "act").click();
  await expect(item(page, "act").locator("b")).toHaveText("발표(0~5점)");
  await fill(page, N[0], "발표", "5"); await saved(page);
  await page.getByRole("button", { name: `${N[1]} 발표(0~5점) 한 번 늘리기` }).click(); await saved(page);
  await fill(page, N[2], "발표", "6");
  await expect(page.locator("#toasts")).toContainText("0~5");
  await expect(cell(page, N[2], "발표")).toHaveValue("");
  const act = async (n: string) => (await comp(n, S.t1)).comp[S.sub];
  expect([(await act(N[0])).activity, (await act(N[1])).activity]).toEqual([100, 20]);
  await shot(page, "4_1차_발표");
  expect((await act(N[1])).test, "이 방식(기록표)은 한 번도 안 본 과목의 테스트가 0점").toBe(0);
  // 겹침 창: 0~5점은 '점'으로, 0점은 빈칸과 다르게
  await put(N[3], "act", 0, S.a1);
  await fill(page, N[3], "발표", "3");
  await expect(page.locator("dialog[open]")).toContainText("다른 분이 넣은 값: 0점", LOAD);
  await expect(page.locator("dialog[open]")).toContainText("내가 넣은 값: 3점");
  await page.getByRole("button", { name: "다른 분 값(0점) 그대로 두기" }).click();
  await expect(cell(page, N[3], "발표")).toHaveValue("0", LOAD);
  await item(page, "test").click(); await fill(page, N[0], "테스트", "60"); await saved(page);
  expect((await act(N[0])).test, "주간 60 과 복습 80 의 평균").toBe(70);
  await go(page, week(S.aw2, S.t1));
  await item(page, "test").click();
  await expect(cell(page, N[0], "테스트")).toHaveValue("80");
  await fill(page, N[0], "테스트", "100"); await saved(page);
  expect((await act(N[0])).test).toBe(80);
  await go(page, `class/${S.t1}/week/item/${S.A}/${S.sub}/review`, PC);
  await expect(page.getByLabel(`${N[0]} 복습 1회 점수`, { exact: true })).toHaveValue("100", LOAD);
  await go(page, week(S.aw2, S.t1));
  await item(page, "act").click();
  const s = page.locator(".cond").getByLabel("학기", { exact: true });
  if (!(await s.isVisible())) await page.locator(".cond-sum").click();
  await s.selectOption(String(S.t2));
  await expect(item(page, "act").locator("b")).toHaveText("발표(횟수)", LOAD);
  await expect(count(page, "act")).toHaveText("0/6");
  await page.goBack();
  await expect(item(page, "act").locator("b")).toHaveText("발표(0~5점)", LOAD);
});

test("입력 권한만 있고 선생님으로 이어지지 않은 분: 맡은 칸이 정해지지 않아 어느 반이든 넣음(서버 teacherScope 규칙 · PC 와 같음)", async ({ page }) => {
  await enter(page, ED);
  await go(page, week(S.bw1));
  await expect(page.getByTestId("view-only")).toHaveCount(0);
  await item(page, "att").click();
  await btn(page, N[0], "결석").click(); await saved(page);
  await expect.poll(async () => (await row(N[0])).att, LOAD).toBe("결석");
  await btn(page, N[0], "출석").click(); await saved(page);
  await shot(page, "5_입력권한만");
});

test("휴회 · 그만둔 학생: 휴회는 칸 대신 글, 넣은 수에서 빠짐 · 그만둔 학생은 그만둔 날부터 안 보이고 그 전 주에는 그대로", async ({ page }) => {
  const ver = ((await call("rosterList", { course_id: S.course })).rows as J[]).find((x) => x.student_id === S.kid[N[1]])!.ver;
  await call("classPauseSet", { course_id: S.course, student_id: S.kid[N[1]], start: "2026-12-15", end: null, note: "", from_ver: ver });
  await call("rosterSave", { course_id: S.course, student_id: S.kid[N[0]], field: "status", value: "left", status_on: "2026-12-16" });
  await call("recordsPaste", { session_id: S.b2, class_id: S.A, field: "att", rows: N.slice(2).map((n) => ({ student_id: S.kid[n], value: null })) });
  await enter(page);
  await go(page, week(S.bw2));
  await item(page, "att").click();
  await expect(line(page, N[1])).toContainText("휴회");
  await expect(line(page, N[1]).getByRole("button")).toHaveCount(0);
  await expect(line(page, N[0])).toHaveCount(0);
  await page.getByRole("button", { name: "남은 학생 모두 출석 (4명)" }).click();
  await expect(count(page, "att")).toHaveText("4/4", LOAD);
  await shot(page, "6_휴회_그만둠");
  await go(page, week(S.bw1));
  await expect(line(page, N[0])).toHaveCount(1);
  await expect(line(page, N[1]).getByRole("button", { name: "출석", exact: true })).toBeEnabled();
});
