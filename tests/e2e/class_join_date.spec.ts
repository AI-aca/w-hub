// 학기 중간에 들어온 학생의 첫 반: "언제부터 이 반입니까?"(반 옮기기 창 — shell/classmove.ts, 총괄 결정 12-31).
//   지난 수업이 있는 학기 → 창이 뜨고 '이 날부터'면 그 날짜로 '입반' · '이 학기 처음부터'면 이력 줄 없음 · 들어오기 전 주는 한 항목씩 쓰기에서 '이 반 아님', 한 주씩 쓰기 명단에 없음.
//   지난 수업이 없는 학기 → 창 없이 바로 저장. 자료는 모두 가상.
import { expect as baseExpect, request as http, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ mode: "serial" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = { kid: {} };
const NOW = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const day = (n: number) => new Date(Date.parse(NOW) + n * 86400e3).toISOString().slice(0, 10);
let rq: APIRequestContext;
async function call(action: string, b: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...b } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
test.afterAll(async () => { await rq?.dispose(); });
test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  rq = await http.newContext();
  S.owner = (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: await (await rq.get(`${SIGN}?email=owner%40test.kr&name=owner%40test.kr`)).text() } })).json()).token;
  // 과정 둘: 지난 수업이 두 번 있는 것 · 오늘 첫 수업인 것
  for (const [k, days] of [["old", [-21, -14, 0]], ["fresh", [0]]] as [string, number[]][]) {
    await call("classSetup", { kind: "course", name: `가상 ${k} 과정` });
    const course = (await call("classMeta")).courses.find((c: J) => c.name === `가상 ${k} 과정`).id;
    await call("classSetup", { kind: "term", course_id: course, name: "가상 학기", starts_on: day(-30), ends_on: day(60) });
    await call("classSetup", { kind: "subject", course_id: course, name: "대수", category: "수학" });
    await call("classSetup", { kind: "class", course_id: course, name: "가상가반" });
    const m = await call("classMeta"), id = (L: J[]) => L.find((x) => x.course_id === course)!.id;
    S[k] = { course, term: id(m.terms), cls: id(m.classes), sub: id(m.subjects) };
    for (const [i, d] of days.entries()) await call("sessionSave", { term_id: S[k].term, on_date: day(d), start_t: "10:00", end_t: "12:00", week_label: `${i + 1}주차`, cells: [{ class_id: S[k].cls, subject_id: S[k].sub }] });
    for (const name of [`가상${k === "old" ? "중간" : "첫날"}이`, ...(k === "old" ? ["가상처음이"] : [])]) {
      S.kid[name] = (await call("studentSave", { name })).id;
      await call("rosterAdd", { course_id: course, student_ids: [S.kid[name]] });
    }
  }
});
const open = async (page: Page, k: string, path: string, w = 1707, h = 897) => {
  await page.setViewportSize({ width: w, height: h });
  await prepare(page); await page.goto("/"); await loginAs(page, "owner@test.kr", "가상원장");
  await page.goto(`/#/weiz/class/${S[k].term}/${path}`);
  await expect(page.locator("main.main .head")).toBeVisible({ timeout: 45_000 });
  await expect(page.locator(".loading")).toHaveCount(0);
};
const pick = (page: Page, kid: string) => page.locator("main table").getByLabel(`${kid} 반`, { exact: true });
const dlg = (page: Page) => page.getByRole("dialog", { name: "반 옮기기 · 휴회" });
const hist = (k: string, kid: string) => call("classHistory", { course_id: S[k].course, student_id: S.kid[kid] });
const photo = (page: Page, name: string) => page.screenshot({ path: `${process.env.SHOTS_DIR ?? "test-results/shots"}/pr/924/${name}.png` });

test("지난 수업이 있는 학기: 반을 고르면 언제부터인지 묻고 · 이 날부터 = 그 날짜로 입반 한 줄", async ({ page }) => {
  await open(page, "old", "roster");
  await pick(page, "가상중간이").selectOption({ label: "가상가반" });
  const d = dlg(page);
  await expect(d.getByRole("radiogroup", { name: "언제부터 이 반입니까?" })).toBeVisible();
  await expect(d.getByLabel("넣을 반")).toHaveValue(String(S.old.cls));
  await expect(d.getByRole("radio", { name: "이 날부터" })).toBeChecked();
  await expect(d.getByLabel("들어온 날", { exact: true })).toHaveValue(NOW);
  await photo(page, "join-date");
  await page.setViewportSize({ width: 1280, height: 800 });
  await photo(page, "join-date-1280");
  await page.setViewportSize({ width: 1707, height: 897 });
  await d.getByLabel("들어온 날", { exact: true }).fill(day(-7));
  await d.getByRole("button", { name: "넣기", exact: true }).click();
  await expect(d).toHaveCount(0);
  await expect(pick(page, "가상중간이")).toHaveValue(String(S.old.cls));
  const h = await hist("old", "가상중간이");
  expect(h.moves.map((m: J) => [m.on_date, m.from_class, m.to_class, m.kind])).toEqual([[day(-7), null, S.old.cls, "입반"]]);
});

test("이 학기 처음부터: 날짜 칸이 없고 이력 줄도 없음 · 취소하면 미배정 그대로", async ({ page }) => {
  await open(page, "old", "roster");
  await pick(page, "가상처음이").selectOption({ label: "가상가반" });
  const d = dlg(page);
  await expect(d.getByRole("radio", { name: "이 날부터" })).toBeChecked();
  await d.locator(".df").getByRole("button", { name: "닫기", exact: true }).click(); // 위 ✕ 도 이름이 '닫기'라 아래 단추로 고름
  await expect(d).toHaveCount(0);
  await expect(pick(page, "가상처음이")).toHaveValue("");
  expect((await hist("old", "가상처음이")).class_id).toBeNull();
  await pick(page, "가상처음이").selectOption({ label: "가상가반" });
  await d.getByRole("radio", { name: "이 학기 처음부터" }).check();
  await expect(d.getByLabel("들어온 날", { exact: true })).toHaveCount(0);
  await d.getByRole("button", { name: "넣기", exact: true }).click();
  await expect(d).toHaveCount(0);
  await expect(pick(page, "가상처음이")).toHaveValue(String(S.old.cls));
  const h = await hist("old", "가상처음이");
  expect([h.class_id, h.moves]).toEqual([S.old.cls, []]);
});

test("들어오기 전 주: 한 항목씩 쓰기는 '이 반 아님', 한 주씩 쓰기 명단에는 없음", async ({ page }) => {
  await open(page, "old", `week/item/${S.old.cls}/${S.old.sub}/hw`);
  const row = (kid: string) => page.locator("main table tbody tr", { hasText: kid });
  await expect(row("가상중간이").locator("select")).toHaveCount(1); // 3주차(오늘)만
  await expect(row("가상처음이").locator("select")).toHaveCount(3);
  await expect(row("가상중간이").locator("td.c.note")).toHaveText(["이 반 아님", "이 반 아님"]);
  await photo(page, "join-item");
  const wk = (await call("classTerm", { term_id: S.old.term })).weeks as J[], id = (l: string) => wk.find((w) => w.label === l && w.category === "수학")!.id;
  for (const [l, n] of [["1주차", 0], ["3주차", 1]] as const) {
    await page.goto(`/#/weiz/class/${S.old.term}/week/now/${S.old.cls}/${S.old.sub}/${id(l)}`);
    await expect(row("가상처음이")).toHaveCount(1);
    await expect(row("가상중간이")).toHaveCount(n);
  }
});

test("지난 수업이 없는 학기: 창 없이 바로 저장되고 이력 줄 없음", async ({ page }) => {
  await open(page, "fresh", "roster");
  await pick(page, "가상첫날이").selectOption({ label: "가상가반" });
  await expect(page.locator(".main .hsave .savest")).toHaveText("저장됨");
  await expect(dlg(page)).toHaveCount(0);
  const h = await hist("fresh", "가상첫날이");
  expect([h.class_id, h.moves]).toEqual([S.fresh.cls, []]);
});
