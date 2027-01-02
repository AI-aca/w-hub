// 내신 › 성적 입력 · 기출 문항 입력의 고르기 칸: 칸을 펼쳐 둔 사이 다른 분이 그 값이나 그 줄의 학생을 바꾼다(화면은 5초 · 30초마다 확인해 받는다 — 시험에서는 0.7초로 줄인다).
//   본 적 없는 값을 묻지 않고 덮지 않는지 · 바뀐 학생에게 말없이 들어가지 않는지 · 나 혼자 고칠 때는 묻지 않는지를 서버 값으로 본다. 자료는 모두 지어낸 것.
import { type Locator, type Page, test } from "@playwright/test";
import { type J, openAs } from "./daily_kit";
import { naesinYear as year } from "./naesin_year";
import { call, cellOf, expect, held, hold, idle, OWNER, S, setup, sql, type Walk, walk } from "./naesin_ways_kit";

test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(async () => { test.setTimeout(180_000); await setup();
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '가상갈중', '중')`); S.near = ((await call("naesinPick", { area: "scores_naesin" })).schools as J[]).find((x) => x.name === "가상갈중")!.id;
});
test.afterAll(() => S.rq?.dispose());
const E = "1-중간", clash = (page: Page) => page.getByRole("dialog", { name: "다른 분이 먼저 바꿨습니다" }), kid = (page: Page) => page.getByRole("dialog", { name: "고르는 사이 학생이 바뀌었습니다" });
const fast = (page: Page) => page.addInitScript(() => { const t = window.setTimeout.bind(window); (window as unknown as J).setTimeout = (f: () => void, ms?: number, ...a: unknown[]) => t(f, ms === 5_000 || ms === 30_000 ? 700 : ms, ...a); });
async function open(page: Page, w: Walk, who = "가두리"): Promise<void> { await fast(page); await w.open(page, "input", E); await expect(cellOf(page, who)).toBeVisible(); }
const rowOf = async (w: Walk, n: string): Promise<J> => (await w.rows(E)).find((r) => r.name === n)!;
/** 다른 분의 칸 고침 */
const edit = async (w: Walk, n: string, field: string, value: unknown, from: unknown): Promise<J> => call("naesinCell", { id: (await call("naesinExamGet", w.key(E))).exam.id, attempt_id: (await rowOf(w, n)).id, field, value, from });
/** 마우스로 칸을 펼침(브라우저의 목록 창은 시험에서 뜨지 않는다) */
const unfold = async (c: Locator): Promise<void> => { await c.focus(); await c.dispatchEvent("mousedown"); };

for (const [what, field, seen, theirs, mine, left] of [["학년", "grade_at", "중1", "중3", "2", "3"], ["상태", "status", "정상", "휴회", "미응시", "휴회"]] as const) {
  test(`${what} 칸을 펼쳐 둔 사이 다른 분이 바꾸면, 고른 값으로 덮기 전에 묻는다`, async ({ page }) => {
    const w = await walk({ [E]: { 가두리: 82 } }); await open(page, w); const c = cellOf(page, "가두리", what); // 줄 하나: 학년이 바뀌어 줄이 옮겨 가면 펼친 목록이 닫히고 새 값이 보인다
    await unfold(c); await edit(w, "가두리", field, theirs, seen); await expect(c).toHaveValue(left); await c.selectOption(mine);
    await expect(clash(page)).toContainText(theirs); expect((await rowOf(w, "가두리"))[field], "묻는 동안은 그대로").toBe(theirs);
    await clash(page).getByRole("button", { name: /그대로 두기/ }).click(); await expect(c).toHaveValue(left); await idle(page); expect((await rowOf(w, "가두리"))[field]).toBe(theirs);
    await unfold(c); await c.selectOption(mine); await expect.poll(async () => (await rowOf(w, "가두리"))[field], "다시 펼쳐 고르면 묻지 않음").toBe(field === "grade_at" ? `중${mine}` : mine); await expect(clash(page)).toHaveCount(0);
  });
}

test("한 칸을 고른 바로 뒤 마우스로 다른 칸을 펼쳐도, 둘째 칸에서 본 값과 학생을 잊지 않는다", async ({ page }) => {
  const w = await walk({ [E]: { 가하나: 71, 가두리: 82 } }); await open(page, w); const a = cellOf(page, "가하나", "상태"), b = cellOf(page, "가두리", "상태");
  await unfold(a); await a.selectOption("특강신청"); await b.dispatchEvent("mousedown"); await b.focus(); await idle(page); await edit(w, "가두리", "status", "휴회", "정상"); await expect(b).toHaveValue("휴회"); await b.selectOption("미응시"); // 둘째 칸의 누름이 첫 칸의 떠남보다 먼저 온다
  await expect(clash(page)).toContainText("휴회"); await clash(page).getByRole("button", { name: /그대로 두기/ }).click(); await idle(page); expect([(await rowOf(w, "가하나")).status, (await rowOf(w, "가두리")).status]).toEqual(["특강신청", "휴회"]);
  await unfold(a); await a.selectOption("기타"); await b.dispatchEvent("mousedown"); await b.focus(); await idle(page); await edit(w, "가두리", "student_id", S.kids.가세나.id, S.kids.가두리.id); await expect(cellOf(page, "가세나")).toBeVisible();
  await cellOf(page, "가세나", "상태").selectOption("미응시"); await expect(kid(page)).toContainText("가두리"); await kid(page).getByRole("button", { name: "넣지 않기" }).click(); await idle(page); expect((await rowOf(w, "가세나")).status).toBe("휴회");
});

test("학교 칸을 펼쳐 둔 사이 다른 분이 바꾸면, 고른 학교로 덮기 전에 묻는다", async ({ page }) => {
  const w = await walk({ [E]: { 가두리: 82 } }); await open(page, w); const c = cellOf(page, "가두리", "학교"), now = async () => (await rowOf(w, "가두리")).school_id;
  await unfold(c); await edit(w, "가두리", "school_id", S.near, S.sch.가상길중); await expect(c).toHaveValue(String(S.near)); await c.selectOption(String(S.sch.가상길고));
  await expect(clash(page)).toContainText("가상갈중"); await expect(clash(page)).toContainText("가상길고"); expect(await now(), "묻는 동안은 그대로").toBe(S.near);
  await clash(page).getByRole("button", { name: /그대로 두기/ }).click(); await idle(page); expect(await now()).toBe(S.near);
});

test("상태 칸을 펼쳐 둔 사이 다른 분이 그 줄의 이름을 다른 학생으로 바꾸면, 고른 상태가 바뀐 학생에게 말없이 들어가지 않는다", async ({ page }) => {
  const w = await walk({ [E]: { 가하나: 71, 가두리: 82 } }); await open(page, w);
  await unfold(cellOf(page, "가두리", "상태")); await edit(w, "가두리", "student_id", S.kids.가세나.id, S.kids.가두리.id); await expect(cellOf(page, "가세나")).toBeVisible();
  await cellOf(page, "가세나", "상태").selectOption("미응시"); await expect(kid(page)).toContainText("가두리"); await expect(kid(page)).toContainText("고른 값(미응시)"); expect((await rowOf(w, "가세나")).status).toBe("정상");
  await kid(page).getByRole("button", { name: "넣지 않기" }).click(); await expect(cellOf(page, "가세나", "상태")).toHaveValue("정상"); await idle(page); expect((await rowOf(w, "가세나")).status).toBe("정상");
  await unfold(cellOf(page, "가세나", "상태")); await cellOf(page, "가세나", "상태").selectOption("미응시"); await expect.poll(async () => (await rowOf(w, "가세나")).status, "다시 펼쳐 고르면 묻지 않음").toBe("미응시"); await expect(kid(page)).toHaveCount(0);
  await unfold(cellOf(page, "가세나", "상태")); await edit(w, "가세나", "student_id", S.kids.가두리.id, S.kids.가세나.id); await expect(cellOf(page, "가두리")).toBeVisible(); await cellOf(page, "가두리", "상태").selectOption("휴회");
  await kid(page).getByRole("button", { name: "넣기", exact: true }).click(); await expect.poll(async () => (await rowOf(w, "가두리")).status, "[넣기]면 바뀐 학생에게").toBe("휴회"); await idle(page); await expect(cellOf(page, "가두리", "상태")).toHaveValue("휴회");
});

test("이름을 고르는 사이 다른 분이 그 줄의 학생을 바꾸면, 고른 학생으로 덮기 전에 묻는다", async ({ page }) => {
  const w = await walk({ [E]: { 가두리: 82 } }); await open(page, w); const row = await rowOf(w, "가두리"), id = async () => (await w.rows(E))[0].student_id;
  const c = page.getByLabel(/ 이름$/).first(); await c.click(); await page.keyboard.type("가하나"); await expect(page.getByRole("option", { name: /^가하나/ })).toBeVisible();
  await edit(w, "가두리", "student_id", S.kids.가세나.id, row.student_id); await expect(cellOf(page, "가세나")).toBeVisible(); await page.getByRole("option", { name: /^가하나/ }).first().click();
  await expect(clash(page)).toContainText("가세나"); expect(await id()).toBe(S.kids.가세나.id); await clash(page).getByRole("button", { name: /그대로 두기/ }).click(); await idle(page); expect(await id()).toBe(S.kids.가세나.id);
});

test("나 혼자 고칠 때: 같은 칸을 잇달아 고르고, 이름을 잇달아 바꿔도 묻지 않는다", async ({ page }) => {
  const w = await walk({ [E]: { 가두리: 82 } }); await open(page, w); const h = await hold(page, "naesinCell"), c = cellOf(page, "가두리", "상태");
  await unfold(c); await c.selectOption("휴회"); await held(h); await unfold(c); h.go(); await idle(page); await c.selectOption("미응시"); await expect.poll(async () => (await rowOf(w, "가두리")).status).toBe("미응시");
  for (const n of ["가하나", "가세나"]) { const box = page.getByLabel(/ 이름$/).first(); await box.click(); await page.keyboard.press("Control+A"); await page.keyboard.type(n); await page.getByRole("option", { name: new RegExp(`^${n}`) }).first().click(); await expect.poll(async () => (await w.rows(E))[0].student_id).toBe(S.kids[n].id); }
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("기출 문항의 형태 · 난이도 칸을 펼쳐 둔 사이 다른 분이 바꾸면, 고른 값으로 덮기 전에 묻는다", async ({ page }) => {
  const w = await walk({ [E]: {} }), key = { school_id: S.sch.가상길중, school_year: year, subject: w.subject, grade: 1, semester: 1, period: "중간" }, sheet = async () => call("anaSheet", key);
  for (const [kind, names] of [["form", ["객관식", "서술형", "단답형"]], ["difficulty", ["상", "중", "하"]]] as const) await call("anaCodesSave", { kind, subject: w.subject, level: "중", names });
  await call("anaSave", { ...key, base: 0, comment: "", questions: [{ no: "1", form: "객관식", difficulty: "중", content: "가상 문항" }] });
  await fast(page); await openAs(page, OWNER, `/#/weiz/naesin/qinput?${new URLSearchParams({ c: String(S.cid), y: String(year), s: w.subject, l: "중", sc: String(S.sch.가상길중), g: "1", e: E })}`, 30_000);
  for (const [lab, field, seen, theirs, mine] of [["형태", "form", "객관식", "서술형", "단답형"], ["난이도", "difficulty", "중", "상", "하"]] as const) {
    const c = page.getByLabel(`1번째 줄 ${lab}`), s = await sheet(), now = async () => (await sheet()).questions[0][field]; await expect(c).toHaveValue(seen); await unfold(c);
    await call("anaCell", { id: s.paper.id, q_id: s.questions[0].id, field, value: theirs, from: seen }); await expect(c).toHaveValue(theirs, { timeout: 15_000 }); await c.selectOption(mine);
    await expect(clash(page)).toContainText(theirs); expect(await now(), "묻는 동안은 그대로").toBe(theirs); await clash(page).getByRole("button", { name: /그대로 두기/ }).click(); await expect(c).toHaveValue(theirs); expect(await now()).toBe(theirs);
    await unfold(c); await c.selectOption(mine); await expect.poll(now, "다시 펼쳐 고르면 묻지 않음").toBe(mine); await expect(clash(page)).toHaveCount(0);
  }
});
