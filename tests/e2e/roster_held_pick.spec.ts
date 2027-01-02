// 실전특강 › 학생·반편성: 고르기 칸(수학 반 · 과학 반 · 학생 담임)을 펼쳐 둔 사이 다른 분이 바꾼 값이 화면에 오면(틀364)
//   고른 순간의 화면 값이 아니라 펼칠 때 본 값을 '고치기 전 값'으로 보내, 본 적 없는 값을 덮기 전에 묻는다.
//   명단을 새로 받는 때 = 과학 반이 따로 있는 학생의 수학 반을 저장한 뒤. 그 저장의 답을 붙들어 둔 사이에 다른 학생의 칸을 펼친다.
//   '다른 분'은 서버에 바로 보낸 저장. 자료는 모두 가상. 서버에 든 값까지 본다.
import { type APIRequestContext, expect as baseExpect, type Locator, type Page, test } from "@playwright/test";
import { call as callAs, type J, OWNER, seedBase, sql } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { hold } from "./late_kit";
import { prPhoto } from "./pr_photo";

const expect = baseExpect.configure({ timeout: 10_000 });
test.describe.configure({ mode: "default", timeout: 150_000 });
const S: J = {}, KIDS = ["가상펼침가", "가상펼침나", "가상펼침다"], STAFF = ["가상쌤갑", "가상쌤을", "가상쌤병"], CLS = ["펼1반", "펼2반", "펼3반"];
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
const plus = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
type Field = "class_id" | "sci_class_id" | "homeroom_staff_id";
const LABEL: Record<Field, string> = { class_id: "수학 반", sci_class_id: "과학 반", homeroom_staff_id: "담임" };

const put = (name: string, field: Field, value: unknown) => S.c("rosterSave", { course_id: S.course, term_id: S.term, student_id: S[name], field, value });
const has = async (name: string, field: Field) => ((await S.c("rosterList", { course_id: S.course, term_id: S.term })).rows as J[]).find((r) => r.student_id === S[name])![field] ?? null;

test.beforeEach(async ({ request }) => {
  resetDb();
  const { owner, me } = await seedBase(request);
  const wsA = (me.workspaces as J[])[0].id as string, cA = (me.centers as J[]).find((c) => c.workspace_id === wsA)!.id;
  const c = (action: string, body: J = {}): Promise<J> => callAs(request as APIRequestContext, owner, action, body, wsA);
  Object.assign(S, { wsA, c });
  sql(`update core.workspace_areas set ready = true where workspace_id = '${wsA}'`);
  for (const name of STAFF) await c("staffSave", { name });
  await c("classSetup", { kind: "course", name: "가상 펼침과정", split_sci: true });
  S.course = (await c("classMeta")).courses[0].id;
  await c("classSetup", { kind: "term", course_id: S.course, name: "가상 펼침학기", starts_on: plus(-10), ends_on: plus(60) });
  for (const name of CLS) await c("classSetup", { kind: "class", course_id: S.course, name });
  const m = await c("classMeta"), id = (k: string, n: string) => (m[k] as J[]).find((x) => x.name === n)!.id;
  Object.assign(S, { term: m.terms[0].id, k: CLS.map((n) => id("classes", n)), t: STAFF.map((n) => id("staff", n)) });
  for (const name of KIDS) {
    S[name] = (await c("studentSave", { name, center_id: cA, school_name: "가상중" })).id;
    await c("rosterAdd", { course_id: S.course, student_ids: [S[name]] });
    await put(name, "class_id", S.k[0]); await put(name, "sci_class_id", S.k[1]); await put(name, "homeroom_staff_id", S.t[0]);
  }
});

async function open(page: Page, width: 1707 | 1280): Promise<void> {
  await page.setViewportSize(width === 1707 ? { width, height: 897 } : { width, height: 800 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.email);
  await page.goto(`/#/${S.wsA}/class/${S.term}/roster`);
  await expect(box(page, KIDS[0], "class_id")).toHaveValue(String(S.k[0]));
}
const box = (page: Page, name: string, f: Field) => page.getByLabel(`${name} ${LABEL[f]}`, { exact: true });
/** 칸을 펼친다. 실제 마우스와 같은 차례: 누름이 먼저 오고, 그다음 앞 칸을 떠나 이 칸에 들어온다(시험 브라우저는 목록을 실제로 펼치지 않음) */
const unfold = async (b: Locator) => { await b.dispatchEvent("mousedown"); await b.focus(); };
const ask = (page: Page) => page.locator("dialog[open]", { has: page.getByTestId("class-conflict") });
/** 앞 학생의 수학 반을 비우는 저장의 답이 오기 전에 name 의 칸을 펼치고, 그사이 다른 분이 theirs 로 바꾼 것이 새 명단으로 화면에 온다 */
async function crossed(page: Page, name: string, f: Field, theirs: unknown): Promise<Locator> {
  const b = box(page, name, f), h = await hold(page, "rosterSave");
  await box(page, KIDS[0], "class_id").selectOption("");
  await h.ready;
  await unfold(b);
  await put(name, f, theirs);
  await h.late();
  await expect(b, "다른 분의 값이 펼쳐 둔 칸에 옴").toHaveValue(String(theirs ?? ""));
  return b;
}

for (const width of [1707, 1280] as const) {
  test(`담임 칸을 펼쳐 둔 사이 다른 분이 담임을 바꾸면 덮지 않고 묻는다(${width})`, async ({ page }) => {
    await open(page, width);
    await (await crossed(page, KIDS[1], "homeroom_staff_id", S.t[1])).selectOption(S.t[2]);
    await expect(ask(page)).toContainText(KIDS[1]); await expect(ask(page)).toContainText(STAFF[1]); await expect(ask(page)).toContainText(STAFF[2]);
    expect(await has(KIDS[1], "homeroom_staff_id"), "묻는 동안 서버는 다른 분의 값").toBe(S.t[1]);
    await prPhoto(page, 0, `held-home-${width}`, width);
    await ask(page).getByRole("button", { name: /그대로 두기$/ }).click();
    await expect(box(page, KIDS[1], "homeroom_staff_id")).toHaveValue(S.t[1]);
    expect(await has(KIDS[1], "homeroom_staff_id")).toBe(S.t[1]);
  });

  test(`수학 반 칸을 펼쳐 둔 사이 다른 분이 반을 옮기면 미배정으로 비우기 전에 묻는다(${width})`, async ({ page }) => {
    await open(page, width);
    await (await crossed(page, KIDS[1], "class_id", S.k[2])).selectOption("");
    await expect(ask(page)).toContainText(CLS[2]);
    expect(await has(KIDS[1], "class_id"), "묻는 동안 서버는 다른 분의 값").toBe(S.k[2]);
    await prPhoto(page, 0, `held-class-${width}`, width);
    await ask(page).getByRole("button", { name: /바꾸기$/ }).click();
    await expect.poll(() => has(KIDS[1], "class_id"), "내 값으로 바꾸기").toBe(null);
  });
}

test("펼쳐 둔 사이 다른 분이 과학 반 · 수학 반을 비우면, 처음 정하는 것처럼 바로 넣지 않고 묻는다", async ({ page }) => {
  await open(page, 1707);
  await (await crossed(page, KIDS[1], "sci_class_id", null)).selectOption(String(S.k[2]));
  await expect(ask(page)).toContainText(CLS[2]);
  expect(await has(KIDS[1], "sci_class_id")).toBe(null);
  await ask(page).getByRole("button", { name: /그대로 두기$/ }).click();
  await expect(box(page, KIDS[1], "sci_class_id")).toHaveValue("");
  // 앞 학생을 처음대로 되돌린 뒤 수학 반 칸도 같은지
  await put(KIDS[0], "class_id", S.k[0]); await put(KIDS[0], "sci_class_id", S.k[1]);
  await page.reload(); await expect(box(page, KIDS[0], "class_id")).toHaveValue(String(S.k[0]));
  await (await crossed(page, KIDS[2], "class_id", null)).selectOption(String(S.k[2]));
  await expect(ask(page)).toContainText(CLS[2]);
  expect(await has(KIDS[2], "class_id")).toBe(null);
});

test("새 값을 본 뒤에 다시 펼쳐 고르거나, 내가 고른 칸을 이어서 고치면 묻지 않고 저장", async ({ page }) => {
  await open(page, 1707);
  const b = await crossed(page, KIDS[1], "homeroom_staff_id", S.t[1]);
  await unfold(b); await b.selectOption(S.t[2]);
  await expect.poll(() => has(KIDS[1], "homeroom_staff_id")).toBe(S.t[2]);
  // 앞 저장의 답이 오기 전에 이어서 펼치고, 답이 온 뒤 고름
  const c = box(page, KIDS[2], "homeroom_staff_id"), h = await hold(page, "rosterSave");
  await unfold(c); await c.selectOption(S.t[1]); await h.ready;
  await unfold(c); await h.late(); await c.selectOption("");
  await expect.poll(() => has(KIDS[2], "homeroom_staff_id")).toBe(null);
  // 펼치기만 하고 다른 칸으로 갔다가, 명단이 바뀐 뒤 글쇠로 고름
  await unfold(c); await b.focus(); await c.focus();
  await c.dispatchEvent("keydown", { key: " " }); await c.selectOption(S.t[2]);
  await expect.poll(() => has(KIDS[2], "homeroom_staff_id")).toBe(S.t[2]);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
});
