// 줄이 밀린 뒤의 붙여넣기 · 이어 치기 · 칸 이동 · 삭제가 눈에 보인 그 줄에 들어가는가(내신 › 문항 입력 · 성적 입력).
//   모의고사 성적 입력에서 학교 · 학년을 고른 뒤 붙이면 화면에 없는 학생에게 들어가던 것과 같은 꼴을 찾는 시험. 자료는 모두 가상.
import { type APIRequestContext, expect as expect0, type Locator, type Page, test } from "@playwright/test";
import { call, type J, OWNER, seedBase, seedNormal, sql } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { naesinYear } from "./naesin_year";
import { prPhoto } from "./pr_photo";
import { testDb } from "./test_db";
import { API } from "./urls";

const expect = expect0.configure({ timeout: 20_000 }), S: J = {}, en = encodeURIComponent;
test.describe.configure({ timeout: 150_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const db = testDb();
test.afterAll(() => db.end());
test.beforeAll(async ({ request }) => {
  test.setTimeout(150_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me), { owner });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('${S.wsA}', ${S.cA}, '가상나중', '중')`);
  for (const r of await db`select id::int as id, name from org.schools where workspace_id = ${S.wsA}`) S[r.name] = r.id;
});
const api = (rq: APIRequestContext, action: string, body: J) => call(rq, S.owner, action, body, S.wsA);

const settle = async (p: Page) => { await expect(p.locator(".main .loading, .loading")).toHaveCount(0); };
const open = async (p: Page, h: string) => { await prepare(p); await p.goto("/"); await loginAs(p, OWNER.email, OWNER.name); await settle(p); await p.evaluate((x) => { location.hash = x; }, h); await settle(p); };
const paste = (el: Locator, text: string) => el.evaluate((x: HTMLElement, t) => {
  x.focus();
  const d = new DataTransfer(); d.setData("text/plain", t);
  x.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true }));
}, text);
/** 이 동작의 답을 open() 때까지 붙잡는다 */
async function hold(p: Page, action: string): Promise<{ n: number; open: () => void }> {
  let go = () => {};
  const gate = new Promise<void>((ok) => { go = ok; }), h = { n: 0, open: go };
  await p.route(API, async (r) => {
    if ((r.request().postDataJSON() as J | null)?.action !== action) return r.fallback();
    const x = await r.fetch(); h.n++;
    await gate; await r.fulfill({ response: x });
  });
  return h;
}
const saved = (p: Page) => expect(p.locator(".main .savest")).toHaveText("저장됨");

// ---- 문항 입력 ----
/** 문항 여섯 개짜리 시험을 만들고 연다 */
async function paper(p: Page, rq: APIRequestContext, school: string, sem: number, period: string): Promise<J> {
  const key = { school_id: S[school], school_year: naesinYear, subject: "수학", grade: 2, semester: sem, period };
  const st = await api(rq, "anaStamp", key);
  await api(rq, "anaSave", { ...key, base: st.ver, author: "", comment: "", questions: [1, 2, 3, 4, 5, 6].map((i) => ({ no: String(i), form: "객관식", qtype: "계산", unit: "[중2] 수와 식", difficulty: "중", content: `원래 ${i}` })) });
  const sheet = await api(rq, "anaSheet", key);
  await open(p, `#/${S.wsA}/analysis/input?c=${S.cA}&y=${naesinYear}&s=${en("수학")}&l=${en("중")}&sc=${S[school]}&g=2&e=${en(`${sem}-${period}`)}`);
  await expect(text(p, 6)).toHaveValue("원래 6");
  return { key, id: sheet.paper.id, q: sheet.questions };
}
const text = (p: Page, n: number) => p.getByLabel(`${n}번째 줄 세부 내용`);
const now = async (rq: APIRequestContext, x: J): Promise<Record<string, string>> => Object.fromEntries(((await api(rq, "anaSheet", x.key)).questions as J[]).map((q) => [q.no, q.content]));
const del = async (p: Page, n: number) => { await p.getByRole("button", { name: `${n}번째 줄 삭제` }).click(); await p.getByRole("dialog", { name: "줄 삭제" }).getByRole("button", { name: "삭제", exact: true }).click(); };

test("문항 입력: 윗줄 삭제의 답을 기다리는 사이 붙여넣으면 보고 있던 그 문항에 들어감", async ({ page, request }) => {
  const x = await paper(page, request, "가상중", 1, "기말"), h = await hold(page, "anaRowDelete");
  await del(page, 1);
  await expect.poll(() => h.n).toBe(1);
  await paste(text(page, 4), "붙임 가\n붙임 나");
  h.open();
  await expect.poll(async () => Object.values(await now(request, x)).filter((c) => c.startsWith("붙임")).length).toBe(2);
  expect(await now(request, x)).toEqual({ 2: "원래 2", 3: "원래 3", 4: "붙임 가", 5: "붙임 나", 6: "원래 6" });
});

test("문항 입력: [아래로]의 답을 기다리는 사이 붙여넣으면 보고 있던 그 문항에 들어감", async ({ page, request }) => {
  const x = await paper(page, request, "가상중", 2, "중간"), h = await hold(page, "anaRowMove");
  await page.getByRole("button", { name: "1번째 줄 아래로" }).click();
  await expect.poll(() => h.n).toBe(1);
  await paste(text(page, 2), "붙임 가\n붙임 나");
  h.open();
  await expect.poll(async () => Object.values(await now(request, x)).filter((c) => c.startsWith("붙임")).length).toBe(2);
  expect(await now(request, x)).toEqual({ 1: "원래 1", 2: "붙임 가", 3: "붙임 나", 4: "원래 4", 5: "원래 5", 6: "원래 6" });
});

test("문항 입력: 치는 사이 내가 지운 윗줄이 빠져도 이어 친 글은 그 문항에", async ({ page, request }) => {
  const x = await paper(page, request, "가상중", 2, "기말"), h = await hold(page, "anaRowDelete");
  await del(page, 1);
  await expect.poll(() => h.n).toBe(1);
  await text(page, 4).click(); await page.keyboard.press("Control+End"); await page.keyboard.type(" 덧");
  h.open();
  await expect(text(page, 6)).toHaveCount(0);
  await page.keyboard.type("붙임"); await page.keyboard.press("Tab");
  await saved(page);
  await page.waitForTimeout(1500);
  expect(await now(request, x)).toEqual({ 2: "원래 2", 3: "원래 3", 4: "원래 4 덧붙임", 5: "원래 5", 6: "원래 6" });
});

for (const how of ["지움", "넣음"] as const) test(`문항 입력: 치는 사이 다른 분이 윗줄을 ${how} → 이어 친 글은 그 문항에 · 그 뒤 붙여넣기도 보이는 줄에`, async ({ page, request }) => {
  const x = await paper(page, request, "가상나중", 1, how === "지움" ? "중간" : "기말");
  await text(page, 4).click(); await page.keyboard.press("Control+End"); await page.keyboard.type(" 덧");
  if (how === "지움") await api(request, "anaRowDelete", { id: x.id, q_id: x.q[0].id });
  else await api(request, "anaRowAdd", { id: x.id, after_id: 0, client_key: `other-${Date.now()}`, values: { no: "0", form: "객관식", source: "", qtype: "계산", unit: "", difficulty: "중", variant: "", content: "다른 분 문항" } });
  await expect(text(page, how === "지움" ? 5 : 7), "30초 확인이 받아 옴").toHaveValue("원래 6", { timeout: 60_000 });
  await expect(page.locator("#toasts")).toContainText("다른 분이 고친 내용을 반영했습니다.");
  await expect(text(page, how === "지움" ? 3 : 5), "커서와 친 글은 그 문항에 그대로").toBeFocused();
  await expect(text(page, how === "지움" ? 3 : 5)).toHaveValue("원래 4 덧");
  if (how === "지움") for (const w of [1707, 1280] as const) await prPhoto(page, 0, `row-removed-by-other${w === 1280 ? "-1280" : ""}`, w);
  await page.keyboard.type("붙임"); await page.keyboard.press("Tab");
  await saved(page); await page.waitForTimeout(1500);
  const rest = how === "지움" ? {} : { 0: "다른 분 문항", 1: "원래 1" };
  expect(await now(request, x)).toEqual({ ...rest, 2: "원래 2", 3: "원래 3", 4: "원래 4 덧붙임", 5: "원래 5", 6: "원래 6" });
  await paste(text(page, 2), "붙임 가\n붙임 나");
  await expect.poll(async () => Object.values(await now(request, x)).filter((c) => /^붙임 [가나]/.test(c)).length).toBe(2);
  expect(await now(request, x)).toEqual(how === "지움" ? { 2: "원래 2", 3: "붙임 가", 4: "붙임 나", 5: "원래 5", 6: "원래 6" } : { 0: "다른 분 문항", 1: "붙임 가", 2: "붙임 나", 3: "원래 3", 4: "원래 4 덧붙임", 5: "원래 5", 6: "원래 6" });
});

test("문항 입력: 치던 줄을 다른 분이 지움 → 옆 문항에 들어가지 않고, 저장하지 못한 글을 보임", async ({ page, request }) => {
  const x = await paper(page, request, "가상나중", 2, "중간");
  await text(page, 4).click(); await page.keyboard.press("Control+End"); await page.keyboard.type(" 덧");
  await api(request, "anaRowDelete", { id: x.id, q_id: x.q[3].id });
  await expect(text(page, 5), "30초 확인이 받아 옴").toHaveValue("원래 6", { timeout: 60_000 });
  await expect(page.locator("#toasts")).toContainText("쓰던 줄이 지워져 이 글은 저장하지 않았습니다: ‘원래 4 덧’");
  await prPhoto(page, 0, "typed-row-removed", 1707);
  await page.keyboard.type("붙임"); await page.keyboard.press("Tab");
  await page.waitForTimeout(1500);
  expect(await now(request, x)).toEqual({ 1: "원래 1", 2: "원래 2", 3: "원래 3", 5: "원래 5", 6: "원래 6" });
});

test("문항 입력: 새 줄이 저장되어 번호를 받아도 이어 친 글과 커서가 그 줄에", async ({ page, request }) => {
  const x = await paper(page, request, "가상나중", 2, "기말");
  await page.getByRole("button", { name: "+ 1문항" }).click();
  const h = await hold(page, "anaRowAdd");
  await text(page, 7).fill("새 글"); await text(page, 7).press("Tab");
  await expect.poll(() => h.n).toBe(1);
  await text(page, 7).click(); await page.keyboard.press("Control+End"); await page.keyboard.type(" 더");
  h.open();
  await expect(page.locator("table.qin tr[data-qid]").nth(6)).toHaveAttribute("data-qid", /\d+/);
  await expect(text(page, 7), "번호를 받아도 커서는 그 칸").toBeFocused();
  await page.keyboard.type("함"); await page.keyboard.press("Tab");
  await expect.poll(async () => Object.values(await now(request, x))).toEqual(["원래 1", "원래 2", "원래 3", "원래 4", "원래 5", "원래 6", "새 글 더함"]);
});

// ---- 성적 입력 ----
/** 여섯 명짜리 시험(점수는 빈칸): 가상중 중2 셋(11 · 12 · 13) · 가상나중 중1 둘(21 · 22) · 가상고 고1 하나(23) */
async function exam(p: Page, rq: APIRequestContext, sem: number, period: string, subject = "수학"): Promise<number> {
  const id = (await api(rq, "naesinExamEnsure", { center_id: S.cA, school_year: naesinYear, semester: sem, period, subject })).id;
  const who: [string, string][] = [["가상중", "중2"], ["가상중", "중2"], ["가상중", "중2"], ["가상나중", "중1"], ["가상나중", "중1"], ["가상고", "고1"]];
  for (const [i, [sc, g]] of who.entries()) await api(rq, "naesinRowAdd", { id, school_id: S[sc], grade_at: g, student_id: S.ids[i], score: "", status: "정상", teacher_name: "담당A", memo: "", achievement: "", rank_grade: "", detail_subject: "" });
  await open(p, `#/${S.wsA}/naesin/input?c=${S.cA}&y=${naesinYear}&s=${en(subject)}&e=${en(`${sem}-${period}`)}`);
  await expect(scores(p)).toHaveCount(6);
  return id;
}
const scores = (p: Page) => p.locator('.main tr[data-row] input[data-f="score"]');
const of = (p: Page, k: string) => p.locator(".main tr[data-row]").filter({ has: p.locator(`input[aria-label*="가상학생${k} 점수"]`) }).locator('input[data-f="score"]');
const marks = async (id: number): Promise<Record<string, number>> => Object.fromEntries((await db`select right(s.name, 2) as k, a.score::float8 as score from assess.attempts a join people.students s on s.id = a.student_id where a.assessment_id = ${id} and a.score is not null and a.deleted_at is null`).map((r) => [r.k, r.score]));
const cond = (p: Page, lab: string) => p.locator(".head .cond").getByLabel(lab, { exact: true });

test("성적 입력: 학교 · 학년을 고르거나 바꾼 뒤 첫 줄에 붙여넣기 · 칸 이동은 보이는 학생에게", async ({ page, request }) => {
  const id = await exam(page, request, 1, "기말");
  await cond(page, "학교").selectOption(String(S["가상나중"]));
  await expect(scores(page)).toHaveCount(2);
  await paste(scores(page).first(), "61\n62");
  await expect.poll(() => marks(id)).toEqual({ 21: 61, 22: 62 });
  await cond(page, "학교").selectOption(String(S["가상중"]));
  await expect(scores(page)).toHaveCount(3);
  await paste(scores(page).first(), "71\n72\n73\n74"); // 한 줄 넘침: 화면에 없는 학생에게 가지 않음
  await expect.poll(() => marks(id)).toEqual({ 11: 71, 12: 72, 13: 73, 21: 61, 22: 62 });
  await expect(page.locator("#toasts")).toContainText("표 밖으로 넘친 1칸");
  await scores(page).first().focus(); await page.keyboard.press("ArrowDown");
  await expect(of(page, "12")).toBeFocused();
  await cond(page, "학교급").selectOption({ index: 0 }); await cond(page, "학교").selectOption({ index: 0 }); // 학교를 고르면 그 학교급으로 좁혀져 있다
  await cond(page, "학년").selectOption({ label: "1학년" });
  await expect(scores(page)).toHaveCount(3);
  await of(page, "23").fill("81"); await page.keyboard.press("Tab");
  await expect.poll(() => marks(id)).toEqual({ 11: 71, 12: 72, 13: 73, 21: 61, 22: 62, 23: 81 });
});

test("성적 입력: 다른 분이 윗줄에 학생을 넣은 뒤 이어 치기 · 붙여넣기는 보이는 학생에게", async ({ page, request }) => {
  const id = await exam(page, request, 2, "중간");
  const [r0] = await db`select id::int as id from assess.attempts where assessment_id = ${id} and student_id = ${S.ids[0]}`;
  await api(request, "naesinRowDelete", { id, attempt_id: r0.id }); // 맨 위 학생을 빼 두었다가 치는 사이 다른 분이 되넣음
  await expect(of(page, "11")).toHaveCount(0);
  await of(page, "12").click(); await page.keyboard.type("8.");
  await api(request, "naesinRowAdd", { id, school_id: S["가상중"], grade_at: "중2", student_id: S.ids[0], score: "", status: "정상", teacher_name: "다른분", memo: "", achievement: "", rank_grade: "", detail_subject: "" });
  await expect(of(page, "11")).toHaveCount(1);
  await expect(of(page, "12"), "커서는 그 학생에 그대로").toBeFocused();
  await page.keyboard.type("5"); await page.keyboard.press("Tab");
  await expect.poll(() => marks(id)).toEqual({ 12: 8.5 });
  await paste(of(page, "11"), "91");  // 한 칸짜리는 평소 입력
  await paste(of(page, "13"), "93\n94");
  await expect.poll(async () => (await marks(id))["13"]).toBe(93);
  const m = await marks(id), below = await page.locator('.main tr[data-row] input[data-f="score"]').evaluateAll((a) => a.map((e) => [/가상학생(\d+) /.exec(e.getAttribute("aria-label")!)![1], (e as HTMLInputElement).value]));
  expect(m, "화면에 보이는 값과 저장된 값이 같음").toEqual(Object.fromEntries(below.filter(([, v]) => v !== "").map(([k, v]) => [k, Number(v)])));
});

test("성적 입력: 윗줄 삭제의 답을 기다리는 사이 붙여넣기 · 삭제는 보고 있던 그 학생에게", async ({ page, request }) => {
  const id = await exam(page, request, 2, "기말"), h = await hold(page, "naesinRowDelete");
  await page.getByRole("button", { name: /가상학생11 줄 삭제$/ }).click();
  await page.getByRole("dialog", { name: "줄 삭제" }).getByRole("button", { name: "삭제", exact: true }).click();
  await expect.poll(() => h.n).toBe(1);
  await paste(of(page, "12"), "52\n53");
  await expect.poll(() => marks(id)).toEqual({ 12: 52, 13: 53 });
  h.open();
  await expect(of(page, "11")).toHaveCount(0);
  await expect(of(page, "12")).toHaveValue("52"); await expect(of(page, "13")).toHaveValue("53");
  await page.getByRole("button", { name: /가상학생13 줄 삭제$/ }).click();
  await page.getByRole("dialog", { name: "줄 삭제" }).getByRole("button", { name: "삭제", exact: true }).click();
  await expect(of(page, "13")).toHaveCount(0);
  expect(await marks(id)).toEqual({ 12: 52 });
});

test("성적 입력: 센터 · 과목을 바꾼 뒤 첫 줄에 붙여넣으면 바꾼 시험의 학생에게", async ({ page, request }) => {
  await api(request, "naesinSubjectSave", { center_id: S.cA, name: "과학", layout: "basic" });
  const sci = await exam(page, request, 1, "중간", "과학");
  const [math] = await db`select id::int as id from assess.assessments where kind = 'naesin' and center_id = ${S.cA} and school_year = ${naesinYear} and semester = 1 and period = '중간' and subject = '수학'`;
  const was = await marks(math.id);
  await cond(page, "과목").selectOption({ label: "수학" });
  await expect(scores(page)).toHaveCount(3);
  await cond(page, "과목").selectOption({ label: "과학" });
  await expect(scores(page)).toHaveCount(6);
  await paste(of(page, "11"), "31\n32\n33");
  await expect.poll(() => marks(sci)).toEqual({ 11: 31, 12: 32, 13: 33 });
  expect(await marks(math.id), "수학은 그대로").toEqual(was);
  const [other] = await db`select id::int as id, name from org.centers where workspace_id = ${S.wsA} and id <> ${S.cA} order by id limit 1`;
  if (!other) return;
  await api(request, "naesinSubjectSave", { center_id: other.id, name: "과학", layout: "basic" }).catch(() => {});
  await page.reload(); await settle(page);
  await page.locator(".head").getByLabel("센터", { exact: true }).selectOption({ label: other.name });
  await expect(scores(page)).toHaveCount(0);
  await page.locator(".head").getByLabel("센터", { exact: true }).selectOption(String(S.cA));
  await expect(scores(page).first()).toBeVisible();
});
