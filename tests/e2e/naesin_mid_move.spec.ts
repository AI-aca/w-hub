// 내신 성적 입력에서 답이 오기 전에 시험을 옮기거나(늦은 답), 학교 · 학년으로 거른 채 줄을 넣고 고치고 지운다. 어느 시험 · 어느 학생에 들어갔는지는 서버 값으로 본다.
//   naesin_two_ways.spec.ts 에 없는 걸음만 둔다. 걸음마다 시험 하나, 제 과목 하나.
import { test, type Page } from "@playwright/test";
import { call, cellOf, expect, goExam, grade, hash, held, hold, idle, rowGrade, S, school, setup, Walk, walk } from "./naesin_ways_kit";
import { type J } from "./daily_kit";
import { homepageOn } from "./homepage_on";
import { API } from "./urls";
import { API } from "./urls";

test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(async () => { test.setTimeout(180_000); await setup(); });
test.afterAll(() => S.rq?.dispose());

const A = "1-중간", B = "1-기말", toasts = (page: Page) => page.locator("#toasts");
async function addLine(page: Page): Promise<void> { await page.getByRole("button", { name: "+ 줄 추가" }).click(); await page.getByRole("menuitem", { name: "1줄", exact: true }).click(); }
/** 이름 칸에 명부에 없는 이름을 쓰고 [만들고 고르기]까지 */
async function makeStudent(page: Page, box: string | RegExp, name: string): Promise<void> {
  await page.getByLabel(box).first().fill(name);
  await page.getByRole("option", { name: /명부에 새 학생으로 만들기/ }).click();
  await page.getByRole("dialog", { name: "명부에 새 학생 만들기" }).getByRole("button", { name: "만들고 고르기" }).click();
}
/** 만들기를 기다리는 창을 닫고(묻는 창에서 [닫기]) 다른 시험을 누른다 */
async function leaveTo(page: Page, e: string): Promise<void> {
  await page.keyboard.press("Escape"); await expect(page.getByText("닫아도 저장은 끝까지 됩니다.")).toBeVisible();
  await page.getByRole("dialog", { name: "닫을까요?" }).locator(".df").getByRole("button", { name: "닫기", exact: true }).click(); await expect(page.getByRole("dialog", { name: "명부에 새 학생 만들기" })).toHaveCount(0);
  await goExam(page, e);
}
const remove = async (page: Page, who: string) => {
  await page.getByRole("button", { name: new RegExp(`${who} 줄 삭제$`) }).click();
  const d = page.getByRole("dialog", { name: "줄 삭제" }); await expect(d, "지울 학생의 이름").toContainText(who);
  await d.getByRole("button", { name: "삭제" }).click(); await expect(cellOf(page, who)).toHaveCount(0); await idle(page);
};

// ---- 답이 오기 전에 시험을 옮김 ----
test("새 줄에서 새 학생을 만드는 답이 늦은 사이 다른 시험으로 옮기면, 옮긴 시험에 그 점수가 들어가지 않고 까닭을 말해 준다", async ({ page }) => {
  const w = await walk({ [A]: { 가하나: 11 }, [B]: { 가하나: 21, 나하나: 22 } });
  await w.open(page, "input", A); await expect(cellOf(page, "가하나")).toHaveValue("11");
  await addLine(page);
  await page.getByLabel("새 줄 학교").first().selectOption({ label: "가상길중" }); await page.getByLabel("새 줄 학년").first().selectOption("1"); await page.getByLabel("새 줄 점수").first().fill("88");
  const h = await hold(page, "naesinStudentAdd");
  await makeStudent(page, "새 줄 이름", "라하나"); await held(h);
  await leaveTo(page, B); await expect(cellOf(page, "나하나")).toHaveValue("22");
  h.go(); await page.waitForTimeout(800); await idle(page);
  expect(await w.scores(B), "옮긴 시험은 그대로").toEqual({ 가하나: 21, 나하나: 22 });
  await expect(toasts(page)).toContainText("라하나");
  await goExam(page, A); await expect(cellOf(page, "가하나")).toHaveValue("11");
  await expect(page.getByLabel("새 줄 점수").first(), "앞 시험의 새 줄과 친 점수는 남음").toHaveValue("88");
});

test("이미 있는 줄의 이름을 새 학생으로 바꾸는 답이 늦은 사이 옮기면, 두 시험 모두 그대로이고 바뀌지 않았다고 말해 준다", async ({ page }) => {
  const w = await walk({ [A]: { 가하나: 11 }, [B]: { 가하나: 21 } });
  await w.open(page, "input", A); await expect(cellOf(page, "가하나")).toHaveValue("11");
  const h = await hold(page, "naesinStudentAdd");
  await makeStudent(page, /가하나 이름$/, "라두리"); await held(h);
  await leaveTo(page, B); await expect(cellOf(page, "가하나")).toHaveValue("21");
  h.go(); await page.waitForTimeout(800); await idle(page);
  expect(await w.scores(B)).toEqual({ 가하나: 21 });
  const now = await w.scores(A);
  if (now.가하나 !== undefined) await expect(toasts(page), "줄이 안 바뀌었으면 그렇다고").toContainText("라두리");
  else expect(now).toEqual({ 라두리: 11 });
});

test("학년을 바꾼 답이 늦은 사이 옮겨도 앞 시험의 그 줄만 바뀐다", async ({ page }) => {
  const w = await walk({ [A]: { 가하나: 11, 가두리: 12 }, [B]: { 가하나: 21, 가두리: 22 } });
  await w.open(page, "input", A);
  const h = await hold(page, "naesinCell");
  await rowGrade(page, "가하나", "3"); await held(h);
  await goExam(page, B); await expect(cellOf(page, "가하나")).toHaveValue("21");
  h.go(); await page.waitForTimeout(800); await idle(page);
  const at = async (e: string) => Object.fromEntries((await w.rows(e)).map((r) => [r.name, r.grade_at]));
  expect(await at(A)).toEqual({ 가하나: "중3", 가두리: "중1" }); expect(await at(B)).toEqual({ 가하나: "중1", 가두리: "중1" });
  await expect(page.getByLabel("가상길중 중1 가하나 점수")).toHaveValue("21"); await expect(cellOf(page, "가하나")).toHaveCount(1);
});

test("이미 있는 학생을 새 줄로 넣은 답이 늦은 사이 옮기면, 옮긴 시험에서 묻지 않고 앞 시험의 이름으로 알리며 새 줄은 그 시험에 남는다", async ({ page }) => {
  const w = await walk({ [A]: { 가하나: 11 }, [B]: { 가두리: 22 } });
  await w.open(page, "input", A); await expect(cellOf(page, "가하나")).toBeVisible(); await addLine(page);
  await page.getByLabel("새 줄 학교").first().selectOption({ label: "가상길중" }); await page.getByLabel("새 줄 학년").first().selectOption("1"); await page.getByLabel("새 줄 점수").first().fill("77");
  const h = await hold(page, "naesinRowAdd");
  await page.getByLabel("새 줄 이름").first().fill("가하나"); await page.getByRole("option", { name: /^가하나/ }).first().click(); await held(h);
  await goExam(page, B); await expect(cellOf(page, "가두리")).toHaveValue("22");
  h.go();
  await expect(toasts(page)).toContainText("1학기 중간"); await expect(page.getByText("이미 입력된 학생입니다")).toHaveCount(0);
  expect([await w.scores(A), await w.scores(B)]).toEqual([{ 가하나: 11 }, { 가두리: 22 }]);
  await goExam(page, A); await expect(page.getByLabel("새 줄 점수").first()).toHaveValue("77");
});

for (const what of ["되살리기", "되돌리기"] as const) test(`바뀐 내역의 [${what}] 답이 늦은 사이 옮겨도 옮긴 시험의 표는 그대로이고, 돌아오면 되어 있다`, async ({ page }) => {
  const w = await walk({ [A]: { 가하나: 11, 가두리: 12 }, [B]: { 나하나: 21 } });
  await w.open(page, "input", A); await expect(cellOf(page, "가하나")).toBeVisible();
  if (what === "되살리기") await remove(page, "가하나");
  else { await cellOf(page, "가하나").fill("19"); await cellOf(page, "가하나").blur(); await idle(page); await expect.poll(async () => (await w.scores(A)).가하나).toBe(19); }
  await page.locator(".head").getByRole("button", { name: "바뀐 내역" }).click();
  const d = page.getByRole("dialog", { name: "바뀐 내역" }), h = await hold(page, "naesinUndo");
  await d.getByRole("table", { name: "바뀐 내역" }).locator("tbody tr").first().getByRole("button", { name: what }).click();
  await page.getByRole("dialog", { name: what }).getByRole("button", { name: what }).click(); await held(h);
  await hash(page, w.url("input", B));
  const go = page.getByRole("button", { name: "옮기기", exact: true }); await go.or(cellOf(page, "나하나")).first().waitFor(); if (await go.count()) await go.click();
  await expect(cellOf(page, "나하나")).toHaveValue("21");
  h.go(); await page.waitForTimeout(800); await idle(page);
  await expect(cellOf(page, "나하나")).toHaveValue("21"); await expect(cellOf(page, "가하나")).toHaveCount(0);
  expect([await w.scores(A), await w.scores(B)]).toEqual([{ 가하나: 11, 가두리: 12 }, { 나하나: 21 }]);
  await goExam(page, A); await expect(cellOf(page, "가하나")).toHaveValue("11");
});

test("앞 시험을 다른 분이 고쳤는지 묻는 답이 시험을 옮기는 사이 먼저 와도, 옮긴 시험의 표가 나온다", async ({ page }) => {
  const w = await walk({ [A]: { 가하나: 11 }, [B]: { 나하나: 21 } });
  await w.open(page, "input", A); await expect(cellOf(page, "가하나")).toHaveValue("11");
  const rev = await hold(page, "naesinRev"), get = await hold(page, "naesinExamGet", (b) => b.period === "기말");
  const r = (await w.rows(A))[0];
  await call("naesinCell", { id: (await call("naesinExamEnsure", w.key(A))).id, attempt_id: r.id, field: "score", value: "12", from: 11 });
  await held(rev); await goExam(page, B); await held(get);
  const came = page.waitForResponse((x) => (x.request().postDataJSON() as J | null)?.action === "naesinRev"); rev.go(); await came; await page.waitForTimeout(300);
  get.go(); await expect(cellOf(page, "나하나")).toHaveValue("21"); await expect(page.locator(".loading")).toHaveCount(0);
});

for (const late of [true, false]) test(`지금 같이 보는 분: ${late ? "앞 시험의 답이 옮긴 뒤에 와도 옮긴 시험에 앞 시험의 이름이 뜨지 않는다" : "기록이 없는 시험으로 옮기면 앞 시험의 이름이 남지 않는다"}`, async ({ page }) => {
  const w = await walk({ [A]: { 가하나: 11 }, [B]: { 나하나: 21 } }), id = (await call("naesinExamEnsure", w.key(A))).id, who = page.getByText("지금 같이 보는 분: 가상선생"); let n = 0, free = () => {};
  const gate = late ? new Promise<void>((done) => { free = done; }) : Promise.resolve();
  await page.route(API, async (r) => { const b = r.request().postDataJSON() as J; if (b?.action !== "naesinPing") return r.fallback(); if (b.id !== id) return r.fulfill({ json: { ok: true, viewers: [] } }); n++; await gate; return r.fulfill({ json: { ok: true, viewers: ["가상선생"] } }).catch(() => {}); });
  await w.open(page, "input", A); await expect(cellOf(page, "가하나")).toHaveValue("11"); await expect.poll(() => n).toBeGreaterThan(0); if (!late) await expect(who).toBeVisible();
  if (late) { await goExam(page, B); await expect(cellOf(page, "나하나")).toHaveValue("21"); } else { await goExam(page, "2-중간"); await expect(cellOf(page, "가하나")).toHaveCount(0); await idle(page); }
  free(); await page.waitForTimeout(800); await expect(who).toHaveCount(0);
});

test("시험과 과목을 잇달아 바꾸고 처음 답이 맨 뒤에 와도 마지막에 고른 것만 보인다", async ({ page }) => {
  const w = await walk({ [A]: { 가하나: 11 }, [B]: { 나하나: 21 } }), v = await walk({ [A]: { 가두리: 31 }, [B]: { 나두리: 41 } });
  await w.open(page, "input", A); await expect(cellOf(page, "가하나")).toBeVisible();
  const h = await hold(page, "naesinExamGet", (b) => b.period === "기말" && b.subject === w.subject);
  await goExam(page, B); await held(h); await goExam(page, A); await page.getByLabel("과목", { exact: true }).selectOption(v.subject); await goExam(page, B);
  await expect(cellOf(page, "나두리")).toHaveValue("41"); h.go(); await page.waitForTimeout(800);
  await expect(cellOf(page, "나두리")).toHaveValue("41"); await expect(page.getByLabel(/ 점수$/)).toHaveCount(1);
});

// ---- 거른 채로 함 ----
test("학교 하나로 거른 채 [+ 줄 추가]: 새 줄의 학교가 거른 학교이고, 저장 뒤 그 줄이 보인다", async ({ page }) => {
  const w = await walk({ [A]: { 가하나: 11, 다하나: 13 } });
  await w.open(page, "input", A); await school(page, "가상길중"); await expect(cellOf(page, "다하나")).toHaveCount(0); await addLine(page);
  expect(await page.getByLabel("새 줄 학교").first().evaluate((x) => (x as HTMLSelectElement).selectedOptions[0]?.textContent?.trim())).toBe("가상길중");
  await page.getByLabel("새 줄 학년").first().selectOption("1"); await page.getByLabel("새 줄 점수").first().fill("14");
  await page.getByLabel("새 줄 이름").first().fill("가두리"); await page.getByRole("option", { name: /^가두리/ }).first().click();
  await expect(page.getByLabel("가상길중 중1 가두리 점수")).toHaveValue("14"); await idle(page);
  expect(await w.scores(A)).toEqual({ 가하나: 11, 가두리: 14, 다하나: 13 });
});

test("학교 · 학년으로 거른 채 새 학생을 만들면 만든 학생의 학교 · 학년이 그 줄의 것이다", async ({ page }) => {
  const w = await walk({ [A]: { 가하나: 11, 나하나: 12, 다하나: 13 } });
  await w.open(page, "input", A); await school(page, "가상길중"); await grade(page, "2"); await expect(cellOf(page, "가하나")).toHaveCount(0); await addLine(page);
  const g = page.getByLabel("새 줄 학년").first(); if (!(await g.inputValue()) || (await g.inputValue()) === "0") await g.selectOption("2");
  await page.getByLabel("새 줄 점수").first().fill("15"); await makeStudent(page, "새 줄 이름", "마하나");
  await expect(page.getByLabel("가상길중 중2 마하나 점수")).toHaveValue("15"); await idle(page);
  expect((await w.rows(A)).filter((r) => r.name === "마하나").map((r) => [r.school_name, r.grade_at, Number(r.score)])).toEqual([["가상길중", "중2", 15]]);
});

test("학년으로 거른 채 둘째 줄의 담당 선생님 · 비고를 고치면 그 줄에만 저장된다", async ({ page }) => {
  const w = await walk({ [A]: { 가하나: 11, 가두리: 12, 나하나: 13, 나두리: 14 } });
  await w.open(page, "input", A); await grade(page, "2"); await expect(cellOf(page, "가하나")).toHaveCount(0);
  for (const [what, v] of [["담당 선생님", "가상쌤"], ["비고", "둘째 줄"]]) { const c = cellOf(page, "나하나", what); await c.fill(v); await c.blur(); }
  await idle(page);
  await expect.poll(async () => Object.fromEntries((await w.rows(A)).map((r) => [r.name, `${r.teacher_name ?? ""}|${r.memo ?? ""}`]))).toEqual({ 가하나: "|", 가두리: "|", 나하나: "가상쌤|둘째 줄", 나두리: "|" });
});

test("학년으로 거른 채 첫 줄의 학년을 바꾸고 바로 그 자리에 점수를 쓰면, 지금 그 자리에 보이는 학생에게 들어간다", async ({ page }) => {
  const w = await walk({ [A]: { 가하나: 11, 가두리: 12, 가세나: 13 } });
  await w.open(page, "input", A); await grade(page, "1");
  const first = page.getByLabel(/ 점수$/).first(), who = async () => (await first.getAttribute("aria-label"))!.split(" ").at(-2)!, was = await who();
  const h = await hold(page, "naesinCell");
  await rowGrade(page, was, "3"); await held(h);
  await first.click(); const at = await who(); h.go(); await page.keyboard.press("Control+A"); await page.keyboard.type("55"); await page.keyboard.press("Enter"); await idle(page);
  const now = await w.scores(A), want: J = { 가하나: 11, 가두리: 12, 가세나: 13, [at]: 55 };
  await expect.poll(() => w.scores(A), `${at} 줄에 쓴 점수`).toEqual(want); expect(Object.keys(now).length).toBe(3);
});

test("학년으로 거른 채 첫 줄을 지우고 이어서 그 자리 줄을 지우면 묻는 창의 학생만 지워지고, 안 보이는 줄은 그대로", async ({ page }) => {
  const w = await walk({ [A]: { 가하나: 11, 가두리: 12, 가세나: 13, 나하나: 14 } });
  await w.open(page, "input", A); await grade(page, "1");
  const firstName = async () => (await page.getByLabel(/ 점수$/).first().getAttribute("aria-label"))!.split(" ").at(-2)!, gone: string[] = [];
  for (let i = 0; i < 2; i++) { const n = await firstName(); gone.push(n); await remove(page, n); }
  const want = { 가하나: 11, 가두리: 12, 가세나: 13, 나하나: 14 } as J; for (const n of gone) delete want[n];
  expect(await w.scores(A)).toEqual(want);
});

test("학년으로 거른 채 다른 학년의 줄을 되살리면 거른 표는 그대로이고, 거르기를 풀면 보인다", async ({ page }) => {
  const w = await walk({ [A]: { 가하나: 11, 나하나: 14, 나두리: 15 } });
  await w.open(page, "input", A); await expect(cellOf(page, "나하나")).toBeVisible(); await remove(page, "나하나"); await grade(page, "1");
  await page.locator(".head").getByRole("button", { name: "바뀐 내역" }).click(); const d = page.getByRole("dialog", { name: "바뀐 내역" });
  await d.getByRole("table", { name: "바뀐 내역" }).locator("tbody tr").first().getByRole("button", { name: "되살리기" }).click();
  await page.getByRole("dialog", { name: "되살리기" }).getByRole("button", { name: "되살리기" }).click(); await expect(toasts(page)).toContainText("되살렸습니다");
  await d.getByRole("button", { name: "닫기", exact: true }).click();
  await expect(page.getByLabel(/ 점수$/)).toHaveCount(1); await grade(page, "0"); await expect(cellOf(page, "나하나")).toHaveValue("14");
});

test("우수자 명단 [홈페이지에 명단 보내기]: 보내는 사이 창을 닫고 다른 시험으로 옮겨도 창을 연 때의 시험이 한 번만 가고, 학교로 거른 것은 명단 보기에만 걸린다", async ({ page }) => {
  await call("naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 1 }); const w = new Walk("수학"); await w.seed(A, { 가하나: 95, 나하나: 97, 다하나: 92 }); await w.seed(B, { 가두리: 100 }); await homepageOn(page);
  const sent: J[] = []; let free = () => {}; const gate = new Promise<void>((done) => { free = done; });
  await page.route(API, async (r) => { const b = r.request().postDataJSON() as J; if (b?.action !== "naesinPushHonorsList") return r.fallback(); sent.push(b); await gate; return r.fulfill({ json: { ok: true, deduplicated: false, post_id: "p", review_url: null } }); });
  await w.open(page, "honor", A); const list = page.getByRole("table", { name: "우수자 명단" }); await expect(list.locator("tbody tr")).toHaveCount(3);
  await page.getByRole("table", { name: "학교별 우수자 수" }).locator("tbody tr").filter({ hasText: "가상길고" }).click(); await expect(list.locator("tbody tr")).toHaveCount(1);
  await page.getByRole("button", { name: "홈페이지에 명단 보내기" }).click(); const d = page.getByRole("dialog", { name: "홈페이지로 명단 보내기" }); await expect(d).toContainText("센터 전체"); await expect(d).toContainText("3명");
  await d.getByRole("checkbox").check(); await d.getByRole("button", { name: "보내기", exact: true }).dblclick(); await expect.poll(() => sent.length).toBe(1); await expect(d.getByRole("button", { name: "보내는 중…" })).toBeDisabled();
  await page.keyboard.press("Escape"); await expect(page.getByText("닫아도 보내기는 끝까지 됩니다.")).toBeVisible(); await page.getByRole("dialog", { name: "닫을까요?" }).locator(".df").getByRole("button", { name: "닫기", exact: true }).click(); await expect(d).toHaveCount(0);
  await goExam(page, B); await expect(list.locator("tbody tr")).toHaveCount(1); free(); await expect(page.getByText("홈페이지로 보냈습니다.")).toBeVisible(); await expect(list.locator("tbody tr")).toHaveCount(1); await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(sent.map((b) => [b.center_id, b.subject, b.semester, b.period, b.cut, [...b.groups].sort()])).toEqual([[S.cid, "수학", 1, "중간", 90, ["고등", "중1", "중2"]]]);
});
