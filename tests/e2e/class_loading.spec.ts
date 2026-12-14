// 실전특강 불러오기(검수 Lq7 낮음 2): 학기·과정을 빨리 바꾸면 늦게 온 앞 응답이 지금 학기 시간표·지금 과정 명단을 덮지 않는다.
//   앞 학기(과정) 요청을 붙잡아 두고 다음 학기(과정)로 옮겨 그 화면이 뜬 뒤 앞 응답을 보낸다. 시험 DB 에 가상 과정·학기·학생만 만든다.
import { expect, test, type Page, type Request, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
type J = Record<string, any>;
const S: J = {};
const body = (r: Request): J => { try { return JSON.parse(r.postData() ?? "{}"); } catch { return {}; } };
const go = (page: Page, hash: string) => page.evaluate((h) => { location.hash = h; }, hash);

async function owner(page: Page) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await expect(page.getByRole("heading", { name: "원장님, 안녕하세요" })).toBeVisible(); // 로그인 뒤 홈으로 옮겨 간 다음에 주소를 바꾼다
}
async function apiCall(page: Page, action: string, b: J = {}): Promise<J> {
  const j = await page.evaluate(async ([url, a, x]) => {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...(x as object), action: a, ws: "weiz", token: localStorage.getItem("whub_token") }) });
    return await r.json();
  }, [API, action, b] as const);
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
/** 이 동작·이 값의 요청이 앞서 왔으면 ms 동안 붙잡았다가 보낸다. 붙잡은 요청의 응답이 오면 끝나는 약속을 { late } 로 돌려준다(그냥 돌려주면 await 가 응답까지 기다림) */
async function hold(page: Page, action: string, match: (b: J) => boolean, ms = 3_000) {
  await page.route((u) => u.href === API, async (r: Route) => {
    const b = body(r.request());
    if (b.action !== action || !match(b)) return r.fallback();
    await new Promise((ok) => setTimeout(ok, ms));
    await r.fallback().catch(() => {});
  });
  return { late: page.waitForResponse((r) => r.url() === API && body(r.request()).action === action && match(body(r.request())), { timeout: ms + 10_000 }) };
}

test("준비: 가상 과정 둘(첫 과정 학기 둘 · 시간대 다름) · 과정마다 가상 학생 하나", async ({ page }) => {
  await owner(page);
  for (const name of ["가상과정가", "가상과정나"]) await apiCall(page, "classSetup", { kind: "course", name });
  let m = await apiCall(page, "classMeta");
  S.c1 = m.courses.find((c: J) => c.name === "가상과정가").id; S.c2 = m.courses.find((c: J) => c.name === "가상과정나").id;
  for (const [cid, name] of [[S.c1, "가상학기1"], [S.c1, "가상학기2"], [S.c2, "가상학기3"]]) await apiCall(page, "classSetup", { kind: "term", course_id: cid, name });
  m = await apiCall(page, "classMeta");
  for (const k of ["1", "2", "3"]) S["t" + k] = m.terms.find((t: J) => t.name === `가상학기${k}`).id;
  await apiCall(page, "slotSave", { term_id: S.t1, weekday: 1, start_t: "09:00", end_t: "09:50", cells: [] });
  await apiCall(page, "slotSave", { term_id: S.t2, weekday: 2, start_t: "13:00", end_t: "13:50", cells: [] });
  for (const [cid, name] of [[S.c1, "가상명단갑"], [S.c2, "가상명단을"]]) {
    const s = await apiCall(page, "studentSave", { name });
    await apiCall(page, "rosterAdd", { course_id: cid, student_ids: [s.id] });
  }
});

test("학기: 앞 학기 시간표 응답이 늦게 와도 지금 학기 시간표를 덮지 않음", async ({ page }) => {
  await owner(page);
  const { late } = await hold(page, "classTerm", (b) => b.term_id === S.t1);
  const q1 = page.waitForRequest((r) => r.url() === API && body(r).action === "classTerm" && body(r).term_id === S.t1);
  await page.goto(`/#/weiz/class/${S.t1}/summary`);
  await q1;
  await go(page, `#/weiz/class/${S.t2}/summary`);
  const main = page.locator("main");
  await expect(main).toContainText("13:00~13:50", { timeout: 5_000 });
  await late;
  await page.waitForTimeout(500);
  await expect(main).toContainText("13:00~13:50");
  await expect(main).not.toContainText("09:00~09:50");
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("과정: 앞 과정 명단 응답이 늦게 와도 지금 과정 명단을 덮지 않음", async ({ page }) => {
  await owner(page);
  const { late } = await hold(page, "rosterList", (b) => b.course_id === S.c1);
  const q1 = page.waitForRequest((r) => r.url() === API && body(r).action === "rosterList" && body(r).course_id === S.c1);
  await page.goto(`/#/weiz/class/${S.t1}/roster`);
  await q1;
  await go(page, `#/weiz/class/${S.t3}/roster`);
  const main = page.locator("main");
  await expect(main).toContainText("가상명단을", { timeout: 5_000 });
  await late;
  await page.waitForTimeout(500);
  await expect(main).toContainText("가상명단을");
  await expect(main).not.toContainText("가상명단갑");
  await page.unrouteAll({ behavior: "ignoreErrors" });
});
