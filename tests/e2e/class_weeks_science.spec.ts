// 실전특강 걷기 12-22(총괄 결정 msg_dea4d287c1b3): [여러 주 수업 한꺼번에 만들기]은 요일별 시간표에 과학 과목이 있으면 과학 진도 주차도 같은 이름으로 만든다
//   (전에는 수학 주차만 — 과학 진도는 '주차가 없습니다'로 비어 과학 선생님이 손으로 만들어야 했다). 과학이 없는 과정은 그대로. 1707 사진.
// 자료는 서버 기능으로 넣는다(가상 이름). 파일마다 DB 를 비우고(resetDb) 스스로 만든다.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const shots = process.env.SHOTS_DIR;
const LOAD = { timeout: 20_000 };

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
const shot = async (page: Page, name: string) => { if (shots) { await expect(page.getByRole("progressbar")).toHaveCount(0, LOAD); await page.waitForTimeout(500); await maskWs(page); await page.mouse.move(1, 1); await page.screenshot({ path: `${shots}/${name}.png` }); } };

test("준비: 가상 과정 · 학기 · 대수(수학) · 물리(과학) · 반 둘 · 요일별 시간표(토 한 시간대)", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr");
  await call(request, "classSetup", { kind: "course", name: "가상 과학주차과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "가상 학기", starts_on: "2026-11-01", ends_on: "2027-01-31" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "물리", category: "과학" });
  for (const name of ["가상주차A반", "가상주차B반"]) await call(request, "classSetup", { kind: "class", course_id: S.course, name });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id;
  const sub = (n: string) => m.subjects.find((x: J) => x.name === n).id;
  const cls = (n: string) => m.classes.find((x: J) => x.name === n).id;
  await call(request, "slotSave", { term_id: S.term, weekday: 6, start_t: "10:00", end_t: "12:00", cells: [{ class_id: cls("가상주차A반"), subject_id: sub("대수") }, { class_id: cls("가상주차B반"), subject_id: sub("물리") }] });
});

test("[여러 주 수업 한꺼번에 만들기] 두 주 → 진도 수학 · 과학 모두 1 · 2주차 줄", async ({ page }) => {
  await page.setViewportSize({ width: 1707, height: 960 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  await page.goto(`/#/weiz/class/${S.term}/summary`);
  for (const d of ["2026-11-07", "2026-11-14"]) {
    await page.getByRole("button", { name: "여러 주 수업 한꺼번에 만들기" }).click();
    const dlg = page.locator("dialog[open]").last();
    await dlg.getByLabel("토요일 날짜").fill(d);
    await dlg.getByRole("button", { name: "복사해 만들기" }).click();
    await expect(page.locator("dialog[open]")).toHaveCount(0, LOAD);
  }
  await page.goto(`/#/weiz/class/${S.term}/math`);
  for (const w of ["1주차", "2주차"]) await expect(page.getByLabel(`${w} 가상주차A반`)).toBeVisible(LOAD);
  const sub = page.getByLabel("보기 과목", { exact: true });
  await sub.selectOption(await sub.locator("option").filter({ hasText: "물리" }).first().getAttribute("value") ?? ""); // 과목별 보기는 수학 · 과학 과목이 한 고르기에
  await expect(page.getByText("주차가 없습니다.")).toHaveCount(0);
  for (const w of ["1주차", "2주차"]) await expect(page.getByLabel(`${w} 가상주차B반`)).toBeVisible(LOAD);
  // 과학 칸에 바로 진도를 쓸 수 있다(새로 고쳐도 남음)
  await page.getByLabel("1주차 가상주차B반").fill("가상 물리 1단원");
  await page.getByLabel("1주차 가상주차B반").press("Tab");
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  await page.reload();
  await expect(page.getByLabel("1주차 가상주차B반")).toHaveValue("가상 물리 1단원", LOAD);
  await shot(page, "weeks_sci_01_진도_과학_주차_1707");
  const t = await call(page.request, "classTerm", { term_id: S.term });
  expect(t.weeks.map((w: J) => `${w.category} ${w.label}`).sort()).toEqual(["과학 1주차", "과학 2주차", "수학 1주차", "수학 2주차"]);
  // 바뀐 내역: 이름이 같은 주차 둘이 수학 · 과학으로 갈려 읽힌다(전에는 '진도 주차 · 1주차' 두 줄)
  await page.getByRole("button", { name: "바뀐 내역", exact: true }).click();
  const log = page.locator("dialog[open]").last();
  for (const w of ["수학 · 1주차", "과학 · 1주차", "수학 · 2주차", "과학 · 2주차"]) await expect(log.getByText(`진도 주차 · ${w}`)).toHaveCount(1, LOAD);
  await shot(page, "weeks_sci_02_바뀐내역_1707");
  await page.setViewportSize({ width: 1280, height: 800 });
  await shot(page, "weeks_sci_02_바뀐내역_1280");
});
