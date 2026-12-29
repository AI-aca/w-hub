// 고르는 칸은 늘 저장된 값(지금 값)을 보인다 — 한 번 고른 뒤 탭(영재학교 · 과학고)을 오가도 앞 탭의 값이 남아 보이지 않게(입시 걷기 12-25).
//   브라우저는 사람이 한 번 고른 <select> 의 'selected' 속성 바뀜을 따르지 않는다 → 칸은 속성이 아니라 값(.selected)으로 맞춘다.
//   지원·합격 합불: 영재 2차 '불'이 과학고 탭을 다녀오면 '합'으로 보이던 것(저장값은 맞고 화면만 틀림). 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const db = testDb({ max: 1 });
test.beforeAll(() => { resetDb(); sql(`update core.workspace_areas set ready = true where area = 'admission' and workspace_id = 'weiz'`); });
test.afterAll(async () => { await db.end(); sql(`update core.workspace_areas set ready = false where area = 'admission' and workspace_id = 'weiz'`); });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {}, YR = 2028, G = "가상칸영재학교", H = "가상칸과학고";
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const ready = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
async function open(page: Page, path: string) {
  await page.setViewportSize({ width: 1707, height: 960 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(path);
  await ready(page);
}
/** 누르면 저장되는 칸: 서버가 답할 때까지 기다림 */
const saved = async (page: Page, action: string, f: () => Promise<unknown>) => {
  const r = page.waitForResponse((x) => (x.request().postData() ?? "").includes(`"${action}"`));
  await f();
  expect((await r).status()).toBe(200);
  await expect(page.locator(".head")).toContainText("저장됨");
};

test("준비: 영재학교 · 과학고 둘 다 지원한 가상 학생 하나", async ({ request }) => {
  const cred = await (await request.get(`${SIGN}?email=${encodeURIComponent("owner@test.kr")}&name=${encodeURIComponent("원장")}`)).text();
  S.owner = (await (await request.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
  S.id = (await call(request, "studentSave", { name: "가상칸학생", school_name: "가상중학교" })).id;
  await call(request, "studentTrackSave", { student_id: S.id, school_year: YR });
  S.t = (await db`select id::int as id from people.student_tracks where student_id = ${S.id}`)[0].id;
  await db`insert into admission.profiles (track_id, gifted_school) values (${S.t}, ${G}) on conflict (track_id) do update set gifted_school = excluded.gifted_school`;
  await db`insert into admission.targets (track_id, school_name) values (${S.t}, ${H})`;
});

test("지원·합격: 영재 1차 합 · 2차 불 → 과학고 1차 · 2차 · 최종 합 → 탭을 오가도 칸이 저장된 값 그대로", async ({ page }) => {
  await open(page, "/#/weiz/apply");
  const tab = (n: string) => page.getByRole("tablist", { name: "지원·합격 표" }).getByRole("tab", { name: n }).click();
  const shown = () => page.locator("select.pass").evaluateAll((x) => x.map((e) => (e as HTMLSelectElement).value));
  const pick = (i: number, v: string) => saved(page, "admPassSave", () => page.locator("select.pass").nth(i).selectOption(v));
  await tab("영재학교");
  await pick(0, "합"); await pick(1, "불");
  await expect.poll(shown).toEqual(["합", "불", "불"]);
  await tab("과학고");
  for (const i of [0, 1, 2]) await pick(i, "합");
  await expect.poll(shown).toEqual(["합", "합", "합"]);
  await tab("영재학교");
  await expect.poll(shown, "영재학교 칸은 영재학교 값").toEqual(["합", "불", "불"]);
  await tab("과학고");
  await expect.poll(shown, "과학고 칸은 과학고 값").toEqual(["합", "합", "합"]);
  // 앞 단계를 바꾸면 뒤 단계가 '대기'로 따라 바뀐 것도 바로 보임
  await pick(0, "대기");
  const [p] = await db`select result_1st, result_2nd, result_final from admission.profiles where track_id = ${S.t}`;
  await expect.poll(shown, "저장된 값과 같음").toEqual([p.result_1st, p.result_2nd, p.result_final].map((v) => v || "대기"));
});
