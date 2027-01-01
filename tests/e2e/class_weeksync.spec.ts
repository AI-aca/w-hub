// 실전특강 주차 같이 생김 · 걷기 시험(12-21)에서 고친 두 곳 화면 시험(가짜 자료, 실제 학생 아님):
//   (가) 시간표 [여러 주 수업 한꺼번에 만들기]가 같은 이름의 진도 주차도 만들고(총괄 결정 msg_4c859afcf4a4), 새로 고치지 않고 [주간 기록]으로 가도 그 주가 바로 보임
//        (전에는 진도에서 같은 주차를 또 만들어야 했고, 만든 뒤에도 새로 고침 전까지 '주차가 없습니다'로 남았다 — state.ts termDirty)
//   (나) 학부모 안내장의 보기 · 반은 주소에 둔다(letter/<letter|sends>/<반>) — 발송 기록을 보다 새로 고쳐도 같은 보기 · 같은 반
//   안내장 발송 기록: 보낸 날을 넣으면 저장되고 새로 고쳐도 남음
// 파일마다 DB 를 비우고(resetDb) 스스로 과정·학기·과목·반·요일별 시간표·학생을 만든다(주차 · 회차는 화면에서 만든다).
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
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
const hash = (page: Page) => page.evaluate(() => location.hash);
const side = (page: Page, name: string) => page.locator("aside").getByRole("link", { name, exact: true });

test("준비: 과정·학기·과목·반 둘·요일별 시간표(토, 두 반)·학생 셋 — 주차 · 회차는 없음", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr");
  await call(request, "classSetup", { kind: "course", name: "가상 주차과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "[시험] 주차" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  for (const name of ["가상가반", "가상나반"]) await call(request, "classSetup", { kind: "class", course_id: S.course, name });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id;
  S.alg = m.subjects.find((x: J) => x.name === "대수").id;
  S.A = m.classes.find((x: J) => x.name === "가상가반").id; S.B = m.classes.find((x: J) => x.name === "가상나반").id;
  await call(request, "slotSave", { term_id: S.term, weekday: 6, start_t: "10:00", end_t: "12:00", cells: [{ class_id: S.A, subject_id: S.alg }, { class_id: S.B, subject_id: S.alg }] });
  for (const [name, cls] of [["가상하나", S.A], ["가상두리", S.A], ["가상세찬", S.B]]) {
    const st = await call(request, "studentSave", { name });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [st.id] });
    const r = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === st.id);
    await call(request, "rosterSave", { course_id: S.course, student_id: st.id, ver: r.ver, class_id: cls });
  }
  const t = await call(request, "classTerm", { term_id: S.term });
  expect([t.weeks.length, t.sessions.length]).toEqual([0, 0]);
});

test("(가) 주간 기록이 비어 있음 → [시간표로 가기] → [여러 주 수업 한꺼번에 만들기] → 새로 고치지 않고 [주간 기록]: 그 주 · 그 반 학생이 바로 보임", async ({ page }) => {
  await owner(page, "week");
  await expect(page.getByText("이 학기에 아직 주차가 없습니다", { exact: false })).toBeVisible(LOAD);
  await page.getByRole("link", { name: "시간표로 가기", exact: true }).click();
  await expect.poll(() => hash(page), LOAD).toMatch(new RegExp(`^#/weiz/class/${S.term}/detail`));
  await page.getByRole("button", { name: "여러 주 수업 한꺼번에 만들기", exact: true }).click();
  const d = page.getByRole("dialog", { name: "여러 주 수업 한꺼번에 만들기" });
  await d.getByLabel("주차 이름").fill("1주차");
  await d.locator("input[type=date]").fill("2026-11-07");
  await d.getByRole("button", { name: "복사해 만들기" }).click();
  await expect(d).toHaveCount(0, LOAD);
  await expect(page.locator("table.tt tbody tr")).toHaveCount(1, LOAD);
  // 새로 고침 없이 왼쪽 목록으로
  await side(page, "주간 기록").click();
  await expect(page.locator("main h1")).toHaveText("주간 기록");
  await expect(page.getByText("이 학기에 아직 주차가 없습니다", { exact: false })).toHaveCount(0, LOAD);
  await expect(page.locator(".head .cond").getByLabel("주", { exact: true })).toContainText("1주차", LOAD);
  await expect(page.getByLabel("가상하나 출결", { exact: true }).or(page.getByLabel("가상세찬 출결", { exact: true })).first()).toBeVisible(LOAD);
  // 진도에도 같은 이름 주차 하나(두 번 만들지 않음)
  const t = await call(page.request, "classTerm", { term_id: S.term });
  expect(t.weeks.filter((w: J) => w.label === "1주차").map((w: J) => w.category)).toEqual(["수학"]);
});

test("(가) 날짜별 수업 화면에서 다음 주를 [여러 주 수업 한꺼번에 만들기]로 더하면 새로 고치지 않고 [주간 기록] 주 고르기에 그 주가 더해짐", async ({ page }) => {
  await owner(page, "detail");
  await expect(page.locator("table.tt tbody tr")).toHaveCount(1, LOAD);
  await page.getByRole("button", { name: "여러 주 수업 한꺼번에 만들기", exact: true }).click();
  const d = page.getByRole("dialog", { name: "여러 주 수업 한꺼번에 만들기" });
  await d.getByLabel("주차 이름").fill("2주차");
  await d.locator("input[type=date]").fill("2026-11-14");
  await d.getByRole("button", { name: "복사해 만들기" }).click();
  await expect(page.locator("table.tt tbody tr")).toHaveCount(2, LOAD);
  await side(page, "주간 기록").click();
  const wk = page.locator(".head .cond").getByLabel("주", { exact: true });
  await expect(wk).toContainText("2주차", LOAD);
  await expect(wk).toContainText("1주차");
});

test("(나) 학부모 안내장: 보기 · 반이 주소에 남음 — 발송 기록 · 한 반을 보다 새로 고쳐도 그대로 · 보낸 날은 저장되어 남음", async ({ page }) => {
  await owner(page, "letter");
  const view = page.locator('.cond [role="tab"][aria-selected="true"]');
  await expect(view).toHaveText("학부모 안내장", LOAD);
  await page.getByRole("tab", { name: "안내장 보낸 날 적기" }).click();
  await expect.poll(() => hash(page), LOAD).toBe(`#/weiz/class/${S.term}/letter/sends/0`);
  await page.locator(".cond select[aria-label=\"반\"]").selectOption(String(S.A));
  await expect.poll(() => hash(page), LOAD).toBe(`#/weiz/class/${S.term}/letter/sends/${S.A}`);
  await expect(page.getByLabel("가상세찬 보낸 날", { exact: true })).toHaveCount(0); // 다른 반 학생은 없음
  const on = page.getByLabel("가상하나 보낸 날", { exact: true });
  await on.fill("2026-12-21");
  await page.getByLabel("가상하나 메모", { exact: true }).click(); // 칸을 벗어나면 저장
  await expect.poll(async () => ((await call(page.request, "syllabusList", { term_id: S.term })).sends as J[]).map((x) => x.sent_on), LOAD).toEqual(["2026-12-21"]);
  await page.reload();
  await expect(view).toHaveText("안내장 보낸 날 적기", LOAD);
  await expect(page.locator(".cond select[aria-label=\"반\"]")).toHaveValue(String(S.A));
  await expect(page.getByLabel("가상하나 보낸 날", { exact: true })).toHaveValue("2026-12-21", LOAD);
  await expect(page.getByLabel("가상두리 보낸 날", { exact: true })).toHaveValue("");
});

test("(다) 주차가 일부만 있는 학기: 주차에 안 이어진 수업 n개 알림(휴강은 세지 않음) · [시간표로 가기] · 회차에 주차 이름을 넣으면 사라짐 · 건너 만든 주차도 이름 차례로 보임", async ({ page }) => {
  // 주차 이름이 빈 수업 회차 하나 · 휴강 하나(가짜 자료)
  await call(page.request, "sessionSave", { term_id: S.term, on_date: "2026-11-21", start_t: "10:00", end_t: "12:00", week_label: "", cells: [{ class_id: S.A, subject_id: S.alg }] });
  await call(page.request, "sessionSave", { term_id: S.term, on_date: "2026-11-22", kind: "holiday", start_t: "", end_t: "", week_label: "", cells: [] });
  await owner(page, "week");
  const note = page.getByTestId("no-week");
  await expect(note).toContainText("과목이나 주차가 비어 있는 수업 1개(주차 없음 1) — 시간표에서 정하면 여기에 보입니다", LOAD);
  await note.getByRole("link", { name: "시간표로 가기", exact: true }).click();
  await expect.poll(() => hash(page), LOAD).toMatch(new RegExp(`^#/weiz/class/${S.term}/detail`));
  // 그 회차에 '4주차'를 넣고(3주차를 건너뜀), 다음 회차를 '3주차'로 더함 → 진도 주차 순서는 이름 차례(1 · 2 · 3 · 4)
  const s = (await call(page.request, "classTerm", { term_id: S.term })).sessions.find((x: J) => x.on_date === "2026-11-21");
  await call(page.request, "sessionSave", { term_id: S.term, id: s.id, ver: s.ver, on_date: s.on_date, start_t: s.start_t, end_t: s.end_t, week_label: "4주차", cells: [{ class_id: S.A, subject_id: S.alg }] });
  await call(page.request, "sessionSave", { term_id: S.term, on_date: "2026-11-28", start_t: "10:00", end_t: "12:00", week_label: "3주차", cells: [{ class_id: S.A, subject_id: S.alg }] });
  await page.goto(`/#/weiz/class/${S.term}/week`);
  await page.reload();
  const wk = page.locator(".head .cond").getByLabel("주", { exact: true });
  await expect(wk).toContainText("4주차", LOAD);
  await expect(page.getByTestId("no-week")).toHaveCount(0);
  const opts = (await wk.locator("option").allTextContents()).map((x) => x.split(" · ")[0].trim());
  expect(opts).toEqual(["1주차", "2주차", "3주차", "4주차"]);
});

test("(라) 한 주 두 회차: 그 주 그 반 · 과목 회차가 둘이면 '회차' 고르기(하나면 없음) · 고른 회차에 넣음 · 항목별 칸 안에 회차마다 · 입력 현황은 둘 다 셈", async ({ page }) => {
  // 2주차 일요일에 가상가반 대수 회차 하나 더(가짜 자료) — 2주차 가상가반은 토 · 일 둘, 1주차는 하나
  await call(page.request, "sessionSave", { term_id: S.term, on_date: "2026-11-15", start_t: "10:00", end_t: "12:00", week_label: "2주차", cells: [{ class_id: S.A, subject_id: S.alg }] });
  const t = await call(page.request, "classTerm", { term_id: S.term });
  const sat = t.sessions.find((x: J) => x.on_date === "2026-11-14").id, sun = t.sessions.find((x: J) => x.on_date === "2026-11-15").id;
  const w1 = t.weeks.find((w: J) => w.label === "1주차" && w.category === "수학").id, w2 = t.weeks.find((w: J) => w.label === "2주차" && w.category === "수학").id;
  await owner(page, `week/now/${S.A}/${S.alg}/${w1}`);
  const cond = page.locator(".head .cond");
  await expect(cond.getByLabel("주", { exact: true })).toContainText("1주차", LOAD);
  await expect(page.getByLabel("가상하나 출결", { exact: true })).toBeVisible(LOAD);
  await expect(cond.getByLabel("회차", { exact: true })).toHaveCount(0); // 회차 하나 — 고르기 없음
  await cond.getByLabel("주", { exact: true }).selectOption(String(w2));
  const pick = cond.getByLabel("회차", { exact: true });
  await expect(pick).toBeVisible(LOAD);
  expect((await pick.locator("option").allTextContents()).map((x) => x.trim())).toEqual(["11-14 (토) 10:00", "11-15 (일) 10:00"]);
  await expect(pick).toHaveValue(`${w2}.${sat}`);
  await pick.selectOption(`${w2}.${sun}`);
  await expect.poll(() => hash(page), LOAD).toBe(`#/weiz/class/${S.term}/week/now/${S.A}/${S.alg}/${w2}.${sun}`);
  await page.getByLabel("가상하나 출결", { exact: true }).selectOption("결석");
  await expect.poll(async () => (await call(page.request, "weekSheet", { term_id: S.term, class_id: S.A, subject_id: S.alg, week_id: w2, session_id: sun })).rows.find((r: J) => r.student.name === "가상하나").att, LOAD).toBe("결석");
  expect((await call(page.request, "weekSheet", { term_id: S.term, class_id: S.A, subject_id: S.alg, week_id: w2 })).rows.find((r: J) => r.student.name === "가상하나").att).toBeNull(); // 토 회차는 그대로
  await page.reload(); // 새로 고쳐도 고른 회차
  await expect(page.getByLabel("가상하나 출결", { exact: true })).toHaveValue("결석", LOAD);
  await expect(page.locator(".head .cond").getByLabel("회차", { exact: true })).toHaveValue(`${w2}.${sun}`);
  // 항목별 출결: 2주차 칸 안에 토 · 일 따로
  await page.goto(`/#/weiz/class/${S.term}/week/item/${S.A}/${S.alg}/att`);
  await expect(page.getByLabel("가상하나 2주차 (일) 출결", { exact: true })).toHaveValue("결석", LOAD);
  await expect(page.getByLabel("가상하나 2주차 (토) 출결", { exact: true })).toHaveAttribute("data-def", "def");
  await expect(page.getByLabel("가상하나 1주차 출결", { exact: true })).toBeVisible();
  // 입력 현황: 2주차 가상가반 대수 = 두 회차 × 학생 둘 = 4명 중 1명
  await page.goto(`/#/weiz/class/${S.term}/week/fill/${S.A}/${S.alg}/all`);
  await expect(page.getByRole("link", { name: "2주차 가상가반 대수 1/4명 입력", exact: true })).toBeVisible(LOAD);
});
