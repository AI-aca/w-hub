// 실전특강 주간 기록(짜임 1절 · 부록 A1~A3) 화면 시험(가짜 자료, 실제 학생 아님):
//   옛 주소(성적 입력 input/<회차>/<반> · 입력 현황 status)는 같은 뜻의 새 보기로 간다(총괄 결정 msg_4a25120fc931 — 화면 시험으로 고정)
//   왼쪽 목록에 옛 두 줄이 없고 [주간 기록] 한 줄 · 보기 셋(조건 줄 맨 앞 탭) · 칸을 바꾸면 바로 저장(머리 오른쪽 '쓰면 바로 저장' 자리)
// 파일마다 DB 를 비우고(resetDb) 스스로 과정·학기·반·주차·수업·학생을 만든다.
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

test("준비: 과정·학기·과목 둘·반 둘·주차 둘(수학 줄)·수업 둘·학생 셋", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr");
  await call(request, "classSetup", { kind: "course", name: "가상 주간과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "[시험] 주간" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "물리", category: "과학" });
  for (const name of ["가상가반", "가상나반"]) await call(request, "classSetup", { kind: "class", course_id: S.course, name });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id;
  S.alg = m.subjects.find((x: J) => x.name === "대수").id; S.phy = m.subjects.find((x: J) => x.name === "물리").id;
  S.A = m.classes.find((x: J) => x.name === "가상가반").id; S.B = m.classes.find((x: J) => x.name === "가상나반").id;
  for (const [d, w] of [["2026-11-07", "1주차"], ["2026-11-14", "2주차"]]) {
    await call(request, "sessionSave", { term_id: S.term, on_date: d, start_t: "10:00", end_t: "12:00", week_label: w,
      cells: [{ class_id: S.A, subject_id: S.alg }, { class_id: S.B, subject_id: S.phy }] });
  }
  for (const label of ["1주차", "2주차"]) await call(request, "weekSave", { term_id: S.term, category: "수학", label });
  const t = await call(request, "classTerm", { term_id: S.term });
  S.s1 = t.sessions.find((x: J) => x.on_date === "2026-11-07").id;
  S.s2 = t.sessions.find((x: J) => x.on_date === "2026-11-14").id;
  S.w2 = t.weeks.find((x: J) => x.category === "수학" && x.label === "2주차").id;
  for (const [name, cls] of [["가상하나", S.A], ["가상두리", S.A], ["가상세찬", S.B]]) {
    const st = await call(request, "studentSave", { name });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [st.id] });
    const r = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === st.id);
    await call(request, "rosterSave", { course_id: S.course, student_id: st.id, ver: r.ver, class_id: cls });
  }
});

test("옛 주소 input/<회차>/<반> → 그 회차가 든 주 · 그 반 · 그 칸 과목의 [주간 입력] 보기", async ({ page }) => {
  await owner(page, `input/${S.s2}/${S.B}`);
  await expect.poll(() => hash(page), LOAD).toBe(`#/weiz/class/${S.term}/week/now/${S.B}/${S.phy}/${S.w2}`);
  await expect(page.locator("main h1")).toHaveText("주간 기록");
  await expect(page.locator(".head .cond").getByRole("tab", { name: "주간 입력", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("가상세찬 출결", { exact: true })).toBeVisible(LOAD);
  await expect(page.getByLabel("가상하나 출결", { exact: true })).toHaveCount(0); // 다른 반 학생은 없음
});

test("옛 주소 status → [입력 현황] 보기, 옛 주소 input(회차 없음) → 주간 기록 처음 보기", async ({ page }) => {
  await owner(page, "status");
  await expect.poll(() => hash(page), LOAD).toMatch(new RegExp(`^#/weiz/class/${S.term}/week/fill/\\d+/\\d+/(all|mine)$`));
  await expect(page.locator(".head .cond").getByRole("tab", { name: "입력 현황", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("table", { name: "주간 기록 입력 현황" })).toBeVisible(LOAD);
  await page.goto(`/#/weiz/class/${S.term}/input`);
  await expect.poll(() => hash(page), LOAD).toMatch(new RegExp(`^#/weiz/class/${S.term}/week/now/\\d+/\\d+/\\d+$`));
  await expect(page.locator("main h1")).toHaveText("주간 기록");
});

test("왼쪽 목록: 옛 [성적 입력] · [입력 현황] 줄 없이 [주간 기록] 한 줄, 칸을 바꾸면 바로 저장 · 새로 열어도 그대로", async ({ page }) => {
  await owner(page, `week/now/${S.A}/${S.alg}/${S.w2}`);
  const side = page.locator("aside.side");
  await expect(side.getByRole("link", { name: "주간 기록", exact: true })).toBeVisible(LOAD);
  await expect(side.getByRole("link", { name: "성적 입력", exact: true })).toHaveCount(0);
  await expect(side.getByRole("link", { name: "입력 현황", exact: true })).toHaveCount(0);
  await expect(page.locator(".head .hsave")).toContainText("쓰면 바로 저장");
  await expect(page.locator(".head .btn.pri")).toHaveCount(0); // 칸 넣기 화면: 주된 단추 없음
  await page.getByLabel("가상하나 출결", { exact: true }).selectOption("지각");
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  await page.reload();
  await expect(page.getByLabel("가상하나 출결", { exact: true })).toHaveValue("지각", LOAD);
  // 보기 바꾸기: [항목별] = 학생 × 주차, 반 · 과목은 그대로
  await page.locator(".head .cond").getByRole("tab", { name: "항목별", exact: true }).click();
  await expect.poll(() => hash(page), LOAD).toBe(`#/weiz/class/${S.term}/week/item/${S.A}/${S.alg}/att`);
  await expect(page.getByRole("table", { name: "가상가반 대수 출결 표" })).toBeVisible(LOAD);
});
