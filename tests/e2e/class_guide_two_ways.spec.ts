// 리포트 안내 문구를 첫째 길로 걷는다: 저장 답을 붙잡아 둔 채 [처음 글로 되돌리기] · [글 복사]를 누르거나, 설정에서 틀을 저장하는 사이 학기를 바꾸고 놓는다.
//   걸음마다 시험 하나. 자료는 모두 지어낸 것.
import { expect as base, type Page, test } from "@playwright/test";
import { type Call, caller, day, OWNER, seedCourse, type Base, WS } from "./class_walk_kit";
import { type J, openAs } from "./daily_kit";
import { resetDb } from "./fixtures";
import { seedReport } from "./report_seed";
import { seedTermMock } from "./term_mock_seed";
import { API } from "./urls";

const expect = base.configure({ timeout: 10_000 }), KID = "가상하나", OLD = "가상 먼저 고친 글";
test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 }, permissions: ["clipboard-read", "clipboard-write"] });
let call: Call, S: Base, t2 = 0;

/** 이 동작의 첫 답을 붙잡아 둔다(서버 일은 이미 끝남). go() 뒤에 화면에 닿는다 */
async function hold(page: Page, action: string): Promise<{ n: number; go: () => void }> {
  let free = () => {};
  const gate = new Promise<void>((ok) => { free = ok; }), h = { n: 0, go: () => free() };
  await page.route(API, async (r) => {
    if ((r.request().postDataJSON() as J)?.action !== action || h.n) return r.fallback();
    const res = await r.fetch(); h.n++; await gate; return r.fulfill({ response: res }).catch(() => {}); // 화면이 그 요청을 이미 버렸으면 그대로 둔다
  });
  return h;
}
const held = (h: { n: number }) => expect.poll(() => h.n, "답을 붙잡음").toBe(1);
const idle = async (page: Page) => { await expect(page.getByText("저장 중…"), "저장이 끝남").toHaveCount(0); await expect(page.locator(".loading")).toHaveCount(0); };
const clip = async (page: Page) => (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r/g, "");
const box = (page: Page) => page.getByLabel(`${KID} 안내 문구`, { exact: true });
const copy = (page: Page) => page.getByRole("button", { name: `${KID} 안내 문구 글 복사`, exact: true }).click();
const back = (page: Page) => page.getByRole("button", { name: `${KID} 처음 글로 되돌리기`, exact: true });
const stu = (name: string) => S.stu[`${name}/가상중`]!;
/** 서버에 담긴 이 학생의 고친 글(없으면 null = 처음 글) */
const own = async (): Promise<string | null> => ((await call("reportExtra", { term_id: S.term, k: 1 })).sends as J[]).find((s) => s.student_id === stu(KID))?.guide ?? null;
const put = async (value: string | null) => { await call("sendSave", { term_id: S.term, student_id: stu(KID), kind: "report", k: 1, field: "guide", value, from: await own() }); expect(await own()).toBe(value); };
const sends = async (page: Page) => { await openAs(page, OWNER, `/#/${WS}/class/${S.term}/reportsend/${S.cls.가상매화}/1`, 30_000); await expect(box(page)).toBeVisible(); await idle(page); };
const undo = async (page: Page) => { await back(page).click(); await page.getByRole("button", { name: "되돌리기", exact: true }).click(); };

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(150_000);
  await resetDb();
  call = await caller(playwright);
  S = await seedCourse(call, { name: "가상 문구과정", term: [day(-60), day(20)], classes: ["가상매화"], subjects: [["대수", "수학"]], staff: ["가상갑쌤"], students: [[KID, "가상매화", "가상중"], ["가상두리", "가상매화", "가상중"]] });
  await call("classSetup", { kind: "term", course_id: S.course, name: "다음 학기", starts_on: day(21), ends_on: day(80) });
  t2 = ((await call("classMeta")).terms as J[]).find((t) => t.name === "다음 학기")!.id;
  for (const [i, n] of [-20, -13].entries()) await seedTermMock((a, b) => call(a, b), { term_id: S.term, school_year: 2097, round: i + 1, date: day(n), mathMax: 40, sciMax: 30,
    rows: [KID, "가상두리"].map((name, j) => ({ student_id: stu(name), m: 30 - j, s: 20 - j })), cutoffs: [{ name: "경기", math: 90, sci: 60 }, { name: "인천", math: 80, sci: 55 }] });
  await seedReport((a, b) => call(a, b), S.term);
});

test("리포트 안내 문구: 고친 글의 저장 답이 늦은 채 [처음 글로 되돌리기]를 누르면 마지막에 한 대로 처음 글이 된다", async ({ page }) => {
  await put(null); await sends(page); const auto = await box(page).inputValue();
  await put(OLD); await page.reload(); await expect(box(page)).toHaveValue(OLD); await idle(page);
  const h = await hold(page, "sendSave");
  await box(page).fill("가상 새로 고친 글"); await box(page).blur(); await held(h);
  await undo(page); h.go(); await idle(page);
  await expect(page.locator("dialog[open]"), "혼자 고쳤으니 묻지 않음").toHaveCount(0);
  await expect(box(page)).toHaveValue(auto); await expect(back(page)).toHaveCount(0); await expect.poll(own).toBeNull();
  await page.reload(); await expect(box(page)).toHaveValue(auto);
});

test("리포트 안내 문구: [처음 글로 되돌리기]의 답이 늦은 채 새 글을 쓰면 새 글이 남는다", async ({ page }) => {
  await put(OLD); await sends(page); await expect(box(page)).toHaveValue(OLD);
  const h = await hold(page, "sendSave"); await undo(page); await held(h);
  await box(page).fill("가상 되돌린 뒤 쓴 글"); await box(page).blur(); h.go(); await idle(page);
  await expect(page.locator("dialog[open]"), "혼자 고쳤으니 묻지 않음").toHaveCount(0);
  await expect(box(page)).toHaveValue("가상 되돌린 뒤 쓴 글"); await expect.poll(own).toBe("가상 되돌린 뒤 쓴 글");
});

test("리포트 안내 문구: 저장 답이 늦은 채 [글 복사]를 누르면 칸에 보이는 글이 복사된다(고친 글 · 되돌린 글)", async ({ page }) => {
  await put(null); await sends(page); const auto = await box(page).inputValue();
  await put(OLD); await page.reload(); await expect(box(page)).toHaveValue(OLD); await idle(page);
  const h = await hold(page, "sendSave");
  await box(page).fill("가상 복사할 글\n둘째 줄"); await box(page).blur(); await held(h);
  await copy(page); await expect.poll(() => clip(page)).toBe("가상 복사할 글\n둘째 줄"); h.go(); await idle(page);
  const b = await hold(page, "sendSave"); await undo(page); await held(b);
  const shown = await box(page).inputValue(); await copy(page); await expect.poll(() => clip(page), "칸에 보이는 글 그대로").toBe(shown);
  b.go(); await idle(page); await expect(box(page)).toHaveValue(auto); await copy(page); await expect.poll(() => clip(page)).toBe(auto);
});

test("설정의 안내 문구 틀: 저장 답이 늦은 채 학기를 바꿔도 쓴 학기에만 들어가고, 바꾼 학기의 칸은 그대로", async ({ page }) => {
  const at = (t: number) => `/${WS}/class/${t}/setup`, cell = page.getByTestId("guide-texts").getByLabel(/^이 학기만 따로/), text = async (t: number) => (await call("syllabusList", { term_id: t })).guide.term as string;
  await openAs(page, OWNER, `/#${at(S.term)}`, 30_000); await expect(cell).toHaveValue(""); await idle(page);
  const h = await hold(page, "guideTextSave");
  await cell.fill("가상 이 학기 틀 {이름}"); await cell.blur(); await held(h);
  await page.evaluate((x) => { location.hash = x; }, at(t2)); await expect(cell).toHaveValue("");
  h.go(); await idle(page); await expect(cell).toHaveValue("");
  await expect(page.getByLabel("안내 문구 보기"), "바꾼 학기의 미리 보기에 앞 학기 틀이 뜨지 않음").not.toContainText("가상 이 학기 틀");
  expect([await text(S.term), await text(t2)]).toEqual(["가상 이 학기 틀 {이름}", ""]);
  await page.evaluate((x) => { location.hash = x; }, at(S.term)); await expect(cell).toHaveValue("가상 이 학기 틀 {이름}");
});
