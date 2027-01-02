// 실전특강 › 수업 계획서 · 학부모 안내장 · 발송 기록 · 수업 현황과 설정의 글 카드: 보는 사이 다른 분이 고친 뒤, 다른 화면에 다녀오면 새 글로 보이는지(할 일 127번).
//   전에는 학기를 바꾸거나 새로 고칠 때까지 처음 받은 글이 아무 표시 없이 남았다. 새로 받는 사이 쓰던 글 · 방금 저장한 글은 그대로다. 자료는 모두 지어낸 것.
import { expect as base, type Page, test } from "@playwright/test";
import { type Call, caller, day, OWNER, seedCourse, type Base, WS } from "./class_walk_kit";
import { type J, openAs } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API } from "./urls";

const expect = base.configure({ timeout: 10_000 }), KID = "가상하나";
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 } });
let call: Call, S: Base, no = 0;
test.beforeAll(async ({ playwright }) => {
  test.setTimeout(150_000); await resetDb(); call = await caller(playwright);
  S = await seedCourse(call, { name: "가상 계획과정", term: [day(-10), day(50)], classes: ["가상매화"], subjects: [["대수", "수학"], ["물리", "과학"]], staff: ["가상갑쌤"], students: [[KID, "가상매화", "가상중"]] });
});
const list = (): Promise<J> => call("syllabusList", { term_id: S.term });
const FIELD = ["goal", "content", "diff", "summary"] as const;
/** 다른 분이 계획서 칸 · 과정 글을 고침(글마다 번호가 달라 앞 시험과 섞이지 않는다) */
async function plan(name: string, f: typeof FIELD[number], text = `가상 글 ${++no}`): Promise<string> {
  const s = ((await list()).subjects as J[]).find((x) => x.name === name)!; expect((await call("syllabusSave", { term_id: S.term, subject_id: s.id, field: f, value: text, from: s[f] })).conflict ?? false).toBe(false); return text;
}
async function words(part: string, text = `가상 과정 글 ${++no}`): Promise<string> { const d = await list(); await call("letterTextSave", { course_id: S.course, part, value: text, from: d.texts[part].body }); return text; }
const idle = async (page: Page) => { await expect(page.getByText("저장 중…"), "저장이 끝남").toHaveCount(0); await expect(page.locator(".loading")).toHaveCount(0); };
const hash = (page: Page, h: string) => page.evaluate((x) => { location.hash = x; }, h);
const open = async (page: Page, tab: string) => { await openAs(page, OWNER, `/#/${WS}/class/${S.term}/${tab}`, 30_000); await idle(page); };
/** 학생 메뉴에 갔다가 뒤로 가기로 돌아온다 */
const away = async (page: Page) => { const cond = page.locator("main.main h1").first(), was = (await cond.textContent())!; await hash(page, `#/${WS}/students`); await expect(cond).not.toHaveText(was); await idle(page); await page.goBack(); await expect(cond).toHaveText(was); };
const box = (page: Page, name: string, f: typeof FIELD[number]) => page.locator(`section[aria-label="${name} 수업 계획서"] textarea`).nth(FIELD.indexOf(f));
/** syllabusList 의 다음 답 하나를 붙잡는다(서버 일은 이미 끝남) */
async function hold(page: Page, kill = false): Promise<{ n: number; go: () => void }> {
  let free = () => {}; const gate = new Promise<void>((ok) => { free = ok; }), h = { n: 0, go: () => free() };
  await page.route(API, async (r) => {
    if ((r.request().postDataJSON() as J)?.action !== "syllabusList" || h.n) return r.fallback();
    h.n++; if (kill) return r.fulfill({ status: 500, json: { ok: false, error: "가상 오류" } });
    const res = await r.fetch(); await gate; return r.fulfill({ response: res }).catch(() => {});
  });
  return h;
}
const held = (h: { n: number }) => expect.poll(() => h.n, "답을 붙잡음").toBe(1);

test("수업 계획서: 다른 메뉴에 다녀오면 다른 분이 고친 글이 보이고, 고른 과목 갈래는 그대로다", async ({ page }) => {
  const a = await plan("대수", "goal"); await open(page, "syllabus"); await expect(box(page, "대수", "goal")).toHaveValue(a); await page.getByLabel("수학/과학").selectOption("수학");
  const b = await plan("대수", "goal"); await away(page); await expect(box(page, "대수", "goal")).toHaveValue(b);
  await expect(page.getByLabel("수학/과학")).toHaveValue("수학"); await expect(box(page, "물리", "goal")).toHaveCount(0);
});

test("수업 계획서 → 학부모 안내장 → 발송 기록: 옆 탭으로 옮길 때마다 그사이 고친 것이 보인다", async ({ page }) => {
  await open(page, "syllabus"); await hash(page, `#/${WS}/class/${S.term}/letter/letter/0`); await expect(page.locator("main.main")).toContainText("운영 개요"); await hash(page, `#/${WS}/class/${S.term}/syllabus`); await expect(box(page, "대수", "goal")).toBeVisible();
  const a = await plan("대수", "summary"), o = await words("overview"); await hash(page, `#/${WS}/class/${S.term}/letter/letter/0`);
  await expect(page.locator("main.main")).toContainText(a); await expect(page.locator("main.main")).toContainText(o);
  await call("sendSave", { term_id: S.term, student_id: S.stu[`${KID}/가상중`], kind: "letter", k: 0, field: "note", value: "가상 메모", from: "" });
  await hash(page, `#/${WS}/class/${S.term}/letter/sends/0`); await expect(page.getByLabel(`${KID} 메모`)).toHaveValue("가상 메모");
});

test("수업 현황 · 설정의 글 카드: 다른 메뉴에 다녀오면 새 글이 보인다", async ({ page }) => {
  await words("plan_diff"); await open(page, "overview"); const c = page.getByTestId("text-plan_diff").locator("textarea"); await expect(c).toBeVisible();
  const a = await words("plan_diff"); await away(page); await expect(c).toHaveValue(a);
  await hash(page, `#/${WS}/class/${S.term}/setup`); const r = page.getByLabel("학생 관리 원칙", { exact: true }); await expect(r).toBeVisible(); await idle(page); const b = await words("rules"); await away(page); await expect(r).toHaveValue(b);
});

test("새로 받는 답이 늦은 사이 쓰던 글은 그대로이고, 그 칸을 다른 분이 고쳤으면 덮지 않고 묻는다", async ({ page }) => {
  const was = await plan("대수", "content"); await open(page, "syllabus"); await expect(box(page, "대수", "content")).toHaveValue(was); const now = await plan("대수", "content"), h = await hold(page); await away(page); await held(h);
  const t = box(page, "대수", "content"); await expect(t, "기다리는 사이 보이던 글").toHaveValue(was); await t.fill("내가 쓰던 글"); h.go(); await page.waitForTimeout(800);
  await expect(t).toHaveValue("내가 쓰던 글"); await expect(t).toBeFocused(); await t.blur();
  await expect(page.getByRole("dialog", { name: "다른 분이 먼저 바꿨습니다" })).toContainText(now); expect(((await list()).subjects as J[]).find((x) => x.name === "대수")!.content).toBe(now);
});

test("새로 받는 답이 늦은 사이 저장한 글이, 저장 전에 나간 답이 와도 옛 글로 돌아가지 않는다", async ({ page }) => {
  const was = await plan("물리", "diff"); await open(page, "syllabus"); await expect(box(page, "물리", "diff")).toHaveValue(was); const h = await hold(page); await away(page); await held(h);
  const t = box(page, "물리", "diff"); await t.fill("방금 저장한 글"); await t.blur(); await expect.poll(async () => ((await list()).subjects as J[]).find((x) => x.name === "물리")!.diff).toBe("방금 저장한 글");
  h.go(); await idle(page); await page.waitForTimeout(800); await expect(t).toHaveValue("방금 저장한 글");
  await t.fill("한 번 더 고친 글"); await t.blur(); await expect.poll(async () => ((await list()).subjects as J[]).find((x) => x.name === "물리")!.diff).toBe("한 번 더 고친 글"); await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("새로 받지 못하면 보이던 글을 두고, 새 글이 아닐 수 있다고 알린다", async ({ page }) => {
  const was = await plan("물리", "goal"); await open(page, "syllabus"); await expect(box(page, "물리", "goal")).toHaveValue(was); await hold(page, true); await away(page);
  await expect(page.getByText(/새로 받지 못했습니다/)).toBeVisible(); await expect(box(page, "물리", "goal")).toHaveValue(was);
});

test("발송 기록의 보낸 날: 칸에 들어가 있는 사이 다른 분이 적은 날짜가 와도 덮지 않고 묻는다 · 내가 이어서 고치는 것은 묻지 않는다", async ({ page }) => {
  const id = S.stu[`${KID}/가상중`], [a, b, c, d] = [-5, -4, -3, -2].map(day), on = async () => ((await list()).sends as J[]).find((x) => x.student_id === id && x.k === 0)?.sent_on ?? "";
  const put = async (v: string) => expect((await call("sendSave", { term_id: S.term, student_id: id, kind: "letter", k: 0, field: "sent_on", value: v, from: await on() })).conflict ?? false).toBe(false);
  await put(a); await open(page, "letter/sends/0"); const t = page.getByLabel(`${KID} 보낸 날`); await expect(t).toHaveValue(a);
  await put(b); const h = await hold(page); await away(page); await held(h); await expect(t, "기다리는 사이 보이던 날짜").toHaveValue(a);
  await t.focus(); h.go(); await expect(t).toHaveValue(b); await t.fill(c);
  const ask = page.getByRole("dialog", { name: "다른 분이 먼저 바꿨습니다" }); await expect(ask).toBeVisible(); expect(await on()).toBe(b);
  await ask.getByRole("button", { name: /내 값/ }).click(); await expect.poll(on).toBe(c); await idle(page);
  await t.focus(); await t.fill(d); await expect.poll(on).toBe(d); await idle(page); await t.fill(a); await expect.poll(on).toBe(a); await expect(page.getByRole("dialog")).toHaveCount(0);
});
