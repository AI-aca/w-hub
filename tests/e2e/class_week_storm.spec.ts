// 실전특강 걷기 12-22: 주간 기록 칸을 빨리 넣어도 무거운 요청(관리 대상 focusData · 경보 alertsTerm · 표 weekSheet)이 겹겹이 쌓이지 않는다
//   (전에는 저장마다 왼쪽 [평가] 숫자가 두 요청을, 저장 뒤 표 새로 받기가 weekSheet 를 또 보내 — 칸 15개에 30개 넘게 쌓이고 하나에 16초까지 걸렸다).
//   서버를 일부러 느리게(요청마다 0.8초) 하고, 같은 요청이 동시에 둘 이상 나가지 않는지 · 끝난 뒤 값이 모두 남는지 본다.
// 자료는 서버 기능으로 넣는다(가상 이름). 파일마다 DB 를 비우고(resetDb) 스스로 만든다. 1707 사진.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";
import { SHEET_RULES } from "./sheet_rules";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const shots = process.env.SHOTS_DIR;
const LOAD = { timeout: 20_000 };
const NAMES = ["가상폭주하나", "가상폭주두리", "가상폭주세찬", "가상폭주네온"];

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

test("준비: 가상 과정 · 학기 · 대수 · 반 하나 · 주차 하나 · 수업 하나 · 학생 넷", async ({ request }) => {
  test.setTimeout(90_000); // 바쁜 PC 에서 자료 넣기가 30초를 넘은 적이 있다
  S.owner = await token(request, "owner@test.kr");
  await call(request, "classSetup", { kind: "course", name: "가상 폭주과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "rulesSave", { course_id: S.course, ...SHEET_RULES }); // 엑셀 방식 과정(손 계산 기준)
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "가상 학기" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상폭주반" });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id;
  S.alg = m.subjects.find((x: J) => x.name === "대수").id;
  S.A = m.classes.find((x: J) => x.name === "가상폭주반").id;
  await call(request, "sessionSave", { term_id: S.term, on_date: "2026-11-07", start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [{ class_id: S.A, subject_id: S.alg }] });
  await call(request, "weekSave", { term_id: S.term, category: "수학", label: "1주차" });
  S.w1 = (await call(request, "classTerm", { term_id: S.term })).weeks.find((x: J) => x.category === "수학" && x.label === "1주차").id;
  for (const name of NAMES) {
    const st = await call(request, "studentSave", { name });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [st.id] });
    const r = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === st.id);
    await call(request, "rosterSave", { course_id: S.course, student_id: st.id, ver: r.ver, class_id: S.A });
  }
});

test("칸 16개를 빨리 넣어도 focusData · alertsTerm · weekSheet 는 한 번에 하나씩 · 값은 모두 남는다", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1707, height: 960 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  const HEAVY = ["focusData", "alertsTerm", "weekSheet"];
  const now: Record<string, number> = {}, top: Record<string, number> = {}, sent: Record<string, number> = {};
  await page.route(API, async (route) => {
    const a = (route.request().postDataJSON() as J | null)?.action as string | undefined;
    if (!a || !HEAVY.includes(a)) return route.continue();
    now[a] = (now[a] ?? 0) + 1; sent[a] = (sent[a] ?? 0) + 1; top[a] = Math.max(top[a] ?? 0, now[a]);
    try {
      await new Promise((r) => setTimeout(r, 800)); // 느린 서버 흉내
      const res = await route.fetch();
      await route.fulfill({ response: res });
    } catch { /* 창을 닫는 중 끊긴 요청 */ } finally { now[a]--; }
  });
  await page.goto(`/#/weiz/class/${S.term}/week/now/${S.A}/${S.alg}/${S.w1}`);
  await expect(page.getByLabel(`${NAMES[0]} 출결`, { exact: true })).toBeVisible(LOAD);
  await expect.poll(() => HEAVY.every((a) => !now[a]), LOAD).toBe(true); // 처음 읽기가 끝난 뒤부터 센다
  for (const a of HEAVY) { top[a] = 0; sent[a] = 0; }
  // 학생 넷 × 출결 · 과제 · 발표 · 태도 지적 = 16칸을 기다리지 않고 넣는다
  for (const n of NAMES) {
    await page.getByLabel(`${n} 출결`, { exact: true }).selectOption("지각");
    await page.getByLabel(`${n} 과제`, { exact: true }).selectOption("B");
    const act = page.getByLabel(`${n} 발표`, { exact: true });
    await act.fill("5"); await act.press("Tab");
    const beh = page.getByLabel(`${n} 태도 지적`, { exact: true });
    await beh.fill("2"); await beh.press("Tab");
  }
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", { timeout: 45_000 }); // 저장은 한 칸씩 차례(느린 PC 에서 넉넉히)
  await expect.poll(() => HEAVY.every((a) => !now[a]), LOAD).toBe(true);
  console.log(`동시 최대 ${JSON.stringify(top)} · 보낸 수 ${JSON.stringify(sent)}`);
  for (const a of HEAVY) expect(top[a] ?? 0, `${a} 동시에 나간 수`).toBeLessThanOrEqual(1);
  await shot(page, "week_storm_01_빨리_넣은_뒤_1707");
  // 새로 열어도 16칸 그대로
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.reload();
  for (const n of NAMES) {
    await expect(page.getByLabel(`${n} 출결`, { exact: true })).toHaveValue("지각", LOAD);
    await expect(page.getByLabel(`${n} 과제`, { exact: true })).toHaveValue("B");
    await expect(page.getByLabel(`${n} 발표`, { exact: true })).toHaveValue("5");
    await expect(page.getByLabel(`${n} 태도 지적`, { exact: true })).toHaveValue("2");
  }
});
