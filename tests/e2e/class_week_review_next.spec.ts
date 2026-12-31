// 실전특강 걷기 12-22(총괄 결정): 주간 입력 표에 복습 테스트 '다음 차수' 빈 칸 하나 · 복습만 넣은 학생도 아래 글 'n/m명 입력'에 셈.
//   넣으면 [한 항목씩 쓰기] › 복습 테스트와 같은 자료로 저장되고, 점수가 들어가면 그다음 차수 빈 칸이 생긴다(한도 = 평가 설정 복습 차수, 기본 2).
// 자료는 서버 기능으로 넣는다(가상 이름). 파일마다 DB 를 비우고(resetDb) 스스로 만든다. 1707 사진.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { SHEET_RULES } from "./sheet_rules";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const shots = process.env.SHOTS_DIR;
const LOAD = { timeout: 20_000 };
const NAMES = ["가상복습하나", "가상복습두리"];

async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const maskWs = (page: Page) => page.addStyleTag({ content: ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}" });
const shot = async (page: Page, name: string) => { if (shots) { await page.waitForTimeout(300); await maskWs(page); await page.mouse.move(1, 1); await page.screenshot({ path: `${shots}/${name}.png` }); } };

test("준비: 가상 과정 · 학기 · 대수 · 반 하나 · 주차 셋 · 수업 셋 · 학생 둘", async ({ request }) => {
  test.setTimeout(90_000);
  S.owner = await token(request, "owner@test.kr");
  await call(request, "classSetup", { kind: "course", name: "가상 복습과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "rulesSave", { course_id: S.course, ...SHEET_RULES }); // 엑셀 방식 과정(항목 186 — 새 과정 기본은 구성 정리 방식)
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "가상 학기" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상복습반" });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id;
  S.alg = m.subjects.find((x: J) => x.name === "대수").id;
  S.A = m.classes.find((x: J) => x.name === "가상복습반").id;
  for (const [d, w] of [["2026-11-07", "1주차"], ["2026-11-14", "2주차"], ["2026-11-21", "3주차"]]) {
    await call(request, "sessionSave", { term_id: S.term, on_date: d, start_t: "10:00", end_t: "12:00", week_label: w, cells: [{ class_id: S.A, subject_id: S.alg }] });
    await call(request, "weekSave", { term_id: S.term, category: "수학", label: w });
  }
  const t = await call(request, "classTerm", { term_id: S.term });
  const wk = (l: string) => t.weeks.find((x: J) => x.category === "수학" && x.label === l).id;
  S.w1 = wk("1주차"); S.w2 = wk("2주차"); S.w3 = wk("3주차");
  for (const name of NAMES) {
    const st = await call(request, "studentSave", { name });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [st.id] });
    const r = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === st.id);
    await call(request, "rosterSave", { course_id: S.course, student_id: st.id, ver: r.ver, class_id: S.A });
  }
});

test("주간 입력: 복습 1차 빈 칸 → 넣으면 저장 · 2주차에 2차 빈 칸 → 넣으면 한도(2)라 더 없음 · 항목별과 같은 값", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1707, height: 960 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  const head = () => page.locator("table thead th").allInnerTexts();
  // 1주차: 복습 점수가 없으니 '복습 1차' 빈 칸
  await page.goto(`/#/weiz/class/${S.term}/week/now/${S.A}/${S.alg}/${S.w1}`);
  const r1 = page.getByLabel(`${NAMES[0]} 복습 1차`, { exact: true });
  await expect(r1).toBeVisible(LOAD);
  await expect(r1).toHaveValue("");
  expect(await head()).toContain("복습 1차");
  await expect(page.getByTestId("week-way")).toHaveText("이 학기는 수업 참여를 A~C 로, 복습 테스트를 차수로 넣습니다.");
  expect(await head()).not.toContain("복습 2차");
  await r1.fill("85"); await r1.press("Tab");
  const r1b = page.getByLabel(`${NAMES[1]} 복습 1차`, { exact: true });
  await r1b.fill("70"); await r1b.press("Tab");
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", { timeout: 45_000 });
  // 점수가 들어가면 그다음 차수 빈 칸(2차)이 붙는다
  await expect.poll(head, LOAD).toContain("복습 2차");
  await shot(page, "review_next_01_1주차_1차_넣은뒤_2차_빈칸_1707");
  await page.reload();
  await expect(page.getByLabel(`${NAMES[0]} 복습 1차`, { exact: true })).toHaveValue("85", LOAD);
  await expect(page.getByLabel(`${NAMES[1]} 복습 1차`, { exact: true })).toHaveValue("70");
  // 복습 점수만 넣은 두 학생도 '입력'으로 센다(전에는 '0/2명 입력' — 총괄 12-22)
  await expect(page.getByTestId("week-note")).toContainText("2/2명 입력");
  // 2주차: 1차는 1주차 칸이라 안 보이고, 다음 차수 2차 빈 칸만
  await page.goto(`/#/weiz/class/${S.term}/week/now/${S.A}/${S.alg}/${S.w2}`);
  const r2 = page.getByLabel(`${NAMES[0]} 복습 2차`, { exact: true });
  await expect(r2).toBeVisible(LOAD);
  expect(await head()).not.toContain("복습 1차");
  await r2.fill("90"); await r2.press("Tab");
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", { timeout: 45_000 });
  await page.reload();
  await expect(page.getByLabel(`${NAMES[0]} 복습 2차`, { exact: true })).toHaveValue("90", LOAD);
  expect(await head()).not.toContain("복습 3차"); // 한도 2차(평가 설정 기본)
  await shot(page, "review_next_02_2주차_2차_한도_1707");
  // 3주차: 차수를 한도까지 넣어 복습 칸이 없으면 표 위 한 줄도 복습을 말하지 않는다(없는 칸을 찾지 않게)
  await page.goto(`/#/weiz/class/${S.term}/week/now/${S.A}/${S.alg}/${S.w3}`);
  await expect(page.getByTestId("week-way")).toHaveText("이 학기는 수업 참여를 A~C 로 넣습니다.", LOAD);
  expect((await head()).filter((x) => x.includes("복습"))).toEqual([]);
  await shot(page, "review_next_04_3주차_복습칸없음_1707");
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByTestId("week-way")).toBeVisible();
  await shot(page, "review_next_05_3주차_복습칸없음_1280");
  await page.setViewportSize({ width: 1707, height: 960 });
  // [한 항목씩 쓰기] › 복습 테스트: 같은 자료
  await page.goto(`/#/weiz/class/${S.term}/week/item/${S.A}/${S.alg}/review`);
  await expect(page.getByLabel(`${NAMES[0]} 복습 1차 점수`, { exact: true })).toHaveValue("85", LOAD);
  await expect(page.getByLabel(`${NAMES[0]} 복습 2차 점수`, { exact: true })).toHaveValue("90");
  await expect(page.getByLabel(`${NAMES[1]} 복습 1차 점수`, { exact: true })).toHaveValue("70");
  await shot(page, "review_next_03_항목별_같은값_1707");
});
