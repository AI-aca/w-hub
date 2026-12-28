// 긴 글 칸(내신 · 모의고사 · 기출): 한도를 넘긴 글을 말없이 자르거나 버리지 않는다(틀82 · 83 · 84).
//   서버는 자르지 않고 "몇 자까지입니다"로 거절 · 쓴 글은 칸에 그대로 · 까닭은 칸(줄) 아래 · 머리는 '저장 안 됨'(다른 칸이 저장돼도) → 줄이면 저장되고 새로 고쳐도 그대로.
//   남긴 글을 고쳐 보낼 때 그사이 다른 분이 바꿨으면 덮지 않고 묻는다. 자료는 모두 지어낸 가상 자료. 사진은 SHOTS_DIR 아래 long_text/.
import { execFileSync } from "node:child_process";
import { expect as base, request as rqNew, test, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";

const expect = base.configure({ timeout: 30_000 });
test.describe.configure({ mode: "serial", timeout: 180_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const OWNER = "owner@test.kr", S: J = {}, YEAR = 2026;
const shot = shooter("long_text");
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (p: Page, a: string, b: J, ws = "weiz") => apiCall(p.request, a, b, S.T, ws);
const long = (n: number) => `${"가상긴글".repeat(n / 4 + 1).slice(0, n - 2)}끝!`;
const savest = (p: Page) => p.locator(".hsave .savest");
const why = (p: Page) => p.getByTestId("kept-why");

/** 넘치는 글 → 칸에 남고 까닭 · '저장 안 됨' · 서버는 앞 글 → 줄이면 저장 · 새로 고쳐도 그대로 */
async function walk(p: Page, c: Locator, max: number, was: string, server: () => Promise<string>, name: string, other?: () => Promise<void>): Promise<void> {
  await expect(c).toHaveValue(was);
  const over = long(max + 50), ok = long(max);
  await c.fill(over); await c.press("Tab");
  await expect(why(p)).toContainText(`${max.toLocaleString()}자까지입니다(지금 ${(max + 50).toLocaleString()}자)`);
  await expect(c, "쓴 글이 그대로").toHaveValue(over);
  await expect(c).toHaveAttribute("aria-invalid", "true");
  await expect(savest(p)).toHaveText("저장 안 됨");
  expect(await server(), "서버는 잘라 넣지 않음").toBe(was);
  await c.scrollIntoViewIfNeeded(); await shot(p, name);
  if (other) { await other(); await expect(savest(p), "다른 칸이 저장돼도 남은 글이 있으면 '저장됨'이 아님").toHaveText("저장 안 됨"); await expect(c).toHaveValue(over); }
  await c.fill(ok); await c.press("Tab");
  await expect(savest(p)).toHaveText("저장됨"); await expect(why(p)).toHaveCount(0); await expect(c).not.toHaveAttribute("aria-invalid", "true");
  expect(await server()).toBe(ok);
  await p.reload(); await expect(c, "한도까지 꽉 찬 글은 새로 고쳐도 그대로").toHaveValue(ok);
}

test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  sql(`update core.workspace_areas set ready = true where area in ('scores_mock', 'scores_naesin', 'analysis')`);
  const rq = await rqNew.newContext();
  S.T = await token(rq, OWNER, "원장");
  await Promise.all(["weiz", "yonsei"].map(async (ws) => {
    const c = (a: string, b: J = {}) => apiCall(rq, a, b, S.T, ws), ct = ((await c("me")).centers as J[]).find((x) => x.workspace_id === ws)!, W: J = S[ws] = { cid: ct.id, name: ct.name };
    await c("naesinSubjectSave", { center_id: ct.id, name: "수학", layout: "basic", sort: 10 });
    sql(`insert into org.schools (workspace_id, center_id, name, level) values ('${ws}', ${ct.id}, '가상긴글중', '중')`);
    W.school = ((await c("naesinPick", { area: "analysis" })).schools as J[]).find((s) => s.name === "가상긴글중")!.id;
    W.exam = (await c("naesinExamEnsure", { center_id: ct.id, school_year: YEAR, semester: 1, period: "중간", subject: "수학" })).id;
    const st = (await c("naesinStudentAdd", { center_id: ct.id, school_year: YEAR, school_id: W.school, grade_at: "중2", name: "가상하나" })).student.id;
    if (ws === "weiz") { // 상세 과목이 둘인 고등학생
      sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${ct.id}, '가상긴글고', '고')`);
      const hi = ((await c("naesinPick", { area: "scores_naesin" })).schools as J[]).find((s) => s.name === "가상긴글고")!.id, sid = (await c("naesinStudentAdd", { center_id: ct.id, school_year: YEAR, school_id: hi, grade_at: "고1", name: "가상두리" })).student.id;
      W.hi = (await c("naesinExamEnsure", { center_id: ct.id, school_year: YEAR, semester: 1, period: "기말", subject: "수학" })).id;
      for (const d of ["물리학", "화학"]) await c("naesinRowAdd", { id: W.hi, school_id: hi, grade_at: "고1", student_id: sid, detail_subject: d, score: "70" });
    }
    await c("naesinRowAdd", { id: W.exam, school_id: W.school, grade_at: "중2", student_id: st, score: "80", memo: "처음 비고", teacher_name: "가상샘" });
    W.paper = (await c("anaEnsure", W.key = { school_id: W.school, school_year: YEAR, subject: "수학", grade: 2, semester: 1, period: "중간" })).id;
    await c("anaRowAdd", { id: W.paper, values: { no: "1", content: "처음 문항", note: "처음 문항 비고" }, client_key: `lt-${ws}` });
    await c("anaCell", { id: W.paper, field: "comment", value: "처음 총평", from: "" });
  }));
  S.mock = (await apiCall(rq, "mockCreate", { school_year: 2028, round: 1, title: "가상 긴글 모의" }, S.T, "weiz")).id;
  await apiCall(rq, "mockExamCell", { id: S.mock, field: "memo", value: "처음 메모", from: "" }, S.T, "weiz");
  await rq.dispose();
});

test("모의고사 설정: 메모 2,000자 · 다른 칸이 저장돼도 남음 · 시험 이름 100자 · 영역 이름은 자르지 않고 거절", async ({ page }) => {
  await openAs(page, OWNER, `/#/weiz/mock/${S.mock}/settings`, 60_000);
  const ex = async () => (await call(page, "mockGet", { id: S.mock })).exam, title = page.getByLabel("시험 이름", { exact: true });
  await walk(page, page.getByLabel("메모", { exact: true }), 2000, "처음 메모", async () => (await ex()).memo, "모의_메모", async () => {
    await title.fill("가상 바꾼 이름"); await title.press("Tab"); await expect.poll(async () => (await ex()).title).toBe("가상 바꾼 이름");
  });
  await walk(page, title, 100, "가상 바꾼 이름", async () => (await ex()).title, "모의_시험이름");
  const area = page.locator('input[data-f="areas.math"]'), was = await area.inputValue();
  await area.fill(`${was}, ${long(31)}`); await area.press("Tab");
  await expect(why(page)).toContainText("영역 이름은 30자까지입니다(지금 31자)"); await expect(area).toHaveValue(`${was}, ${long(31)}`);
  expect((await ex()).areas.math.join(", ")).toBe(was);
});

test("모의고사 설정: 남긴 글을 고쳐 보낼 때 그사이 다른 분이 바꿨으면 덮지 않고 묻기", async ({ page }) => {
  await openAs(page, OWNER, `/#/weiz/mock/${S.mock}/settings`, 60_000);
  const c = page.getByLabel("메모", { exact: true }), memo = async () => (await call(page, "mockGet", { id: S.mock })).exam.memo as string, was = await memo();
  await expect(c).toHaveValue(was);
  await c.fill(long(2100)); await c.press("Tab"); await expect(why(page)).toBeVisible();
  await call(page, "mockExamCell", { id: S.mock, field: "memo", value: "다른 분 메모", from: was });
  await page.waitForTimeout(6_000); // 5초마다 새로 받기가 지나가도
  await expect(c, "남긴 글은 그대로").toHaveValue(long(2100));
  await c.fill("줄인 내 메모"); await c.press("Tab");
  const d = page.getByRole("dialog", { name: "다른 분이 먼저 바꿨습니다" });
  await expect(d).toContainText("다른 분 메모"); expect(await memo()).toBe("다른 분 메모");
  await d.getByRole("button", { name: /^내 값/ }).click();
  await expect.poll(memo).toBe("줄인 내 메모"); await expect(c).toHaveValue("줄인 내 메모"); await expect(savest(page)).toHaveText("저장됨");
});

test("내신 성적 입력: 상세 과목이 같은 학생의 다른 줄과 겹쳐 거절돼도 쓴 글이 남음 → 고치면 저장", async ({ page }) => {
  await openAs(page, OWNER, `/#/weiz/naesin?c=${S.weiz.cid}&y=${YEAR}&s=${encodeURIComponent("수학")}&e=${encodeURIComponent("1-기말")}`, 60_000);
  const c = page.getByLabel("가상긴글고 고1 가상두리 상세 과목", { exact: true }), of = async () => ((await call(page, "naesinExamGet", { id: S.weiz.hi })).rows as J[]).map((r) => r.detail_subject).sort();
  await expect(c).toHaveCount(2);
  const i = await c.nth(0).inputValue() === "화학" ? 0 : 1;
  await c.nth(i).fill("물리학"); await c.nth(i).press("Tab");
  await expect(why(page)).toContainText("줄이 이미 있습니다"); await expect(c.nth(i)).toHaveValue("물리학"); await expect(savest(page)).toHaveText("저장 안 됨");
  expect(await of()).toEqual(["물리학", "화학"]);
  await shot(page, "내신_상세과목_겹침");
  await c.nth(i).fill("지구과학"); await c.nth(i).press("Tab");
  await expect(savest(page)).toHaveText("저장됨"); await expect(why(page)).toHaveCount(0); expect(await of()).toEqual(["물리학", "지구과학"]);
});

for (const ws of ["weiz", "yonsei"]) {
  const nm = ws === "weiz" ? "A" : "B";
  test(`내신 성적 입력(작업공간 ${nm}): 비고 500자 · 담당자 40자 · 붙여넣기도 자르지 않음`, async ({ page }) => {
    await openAs(page, OWNER, `/#/${ws}/naesin?c=${S[ws].cid}&y=${YEAR}&s=${encodeURIComponent("수학")}&e=${encodeURIComponent("1-중간")}`, 60_000);
    const cell = (f: string) => page.getByLabel(`가상긴글중 중2 가상하나 ${f}`, { exact: true });
    const row = async () => (await call(page, "naesinExamGet", { id: S[ws].exam }, ws)).rows[0] as J;
    await walk(page, cell("비고"), 500, "처음 비고", async () => (await row()).memo, `내신_비고_${nm}`, async () => {
      await cell("점수").fill("81"); await cell("점수").press("Tab"); await expect.poll(async () => (await row()).score).toBe(81);
    });
    await walk(page, cell("담당자"), 40, "가상샘", async () => (await row()).teacher_name, `내신_담당자_${nm}`);
    const now = await row();
    await cell("점수").focus();
    await page.evaluate((t) => { const dt = new DataTransfer(); dt.setData("text/plain", t); document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); }, `90\t정상\t가상샘\t${long(560)}`);
    await page.getByRole("button", { name: "계속" }).click();
    await expect(page.locator("#toasts")).toContainText("글이 너무 긴 칸이 1개 있어 아무것도 넣지 않았습니다: 가상긴글중 중2 가상하나 비고(560자 — 500자까지)");
    expect([(await row()).score, (await row()).memo]).toEqual([now.score, now.memo]);
  });

  test(`기출 문항 입력(작업공간 ${nm}): 문항 내용 · 비고 2,000자 · 총평 10,000자 · 새 줄`, async ({ page }) => {
    await openAs(page, OWNER, `/#/${ws}/naesin/qinput`, 60_000);
    const ct = page.getByLabel("센터", { exact: true });
    await expect(page.getByLabel("학년도", { exact: true })).toBeVisible();
    if (await ct.count()) await ct.selectOption({ label: S[ws].name });
    await page.getByLabel("학년도", { exact: true }).selectOption(String(YEAR));
    await page.getByLabel("학교", { exact: true }).selectOption(String(S[ws].school));
    await page.getByLabel("학년", { exact: true }).selectOption({ label: "2학년" });
    await page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 중간" }).click();
    const g = () => call(page, "anaSheet", S[ws].key, ws);
    await walk(page, page.getByLabel("1번째 줄 문항 내용"), 2000, "처음 문항", async () => (await g()).questions[0].content, `기출_문항내용_${nm}`);
    await walk(page, page.getByLabel("1번째 줄 비고"), 2000, "처음 문항 비고", async () => (await g()).questions[0].note, `기출_문항비고_${nm}`);
    await walk(page, page.getByLabel("문항 분석 총평"), 10_000, "처음 총평", async () => (await g()).paper.comment, `기출_총평_${nm}`);
    // 줄 번호는 한 번만 · 낱말에 맞는 조사 · 글자 수는 알림과 같은 한도로(쉼표)
    const q1 = page.getByLabel("1번째 줄 문항 내용"), cm = page.getByLabel("문항 분석 총평"), cnt = page.getByTestId("sum-count");
    await q1.fill(long(2050)); await q1.press("Tab");
    await expect(why(page)).toHaveText("1번째 줄: 저장 안 됨 · 문항 내용은 2,000자까지입니다(지금 2,050자). 쓴 글은 칸에 그대로 있습니다."); await shot(page, `기출_줄번호한번_${nm}`);
    await q1.fill(long(2000)); await q1.press("Tab"); await expect(why(page)).toHaveCount(0);
    await cm.fill(long(10_050)); await cm.press("Tab");
    await expect(why(page)).toHaveText("저장 안 됨 · 총평은 10,000자까지입니다(지금 10,050자). 쓴 글은 칸에 그대로 있습니다."); await expect(cnt).toHaveText("10,050자 · 한도 10,000자 넘음");
    await cm.scrollIntoViewIfNeeded(); await shot(page, `기출_총평한도_${nm}`);
    await cm.fill(long(700)); await cm.press("Tab"); await expect(cnt).toHaveText("700자 · 권장 600자 넘음"); await expect(why(page)).toHaveCount(0);
    // 새 줄: 줄째로 넣지 못해도 쓴 글이 남고, 줄이면 들어감
    await page.getByRole("button", { name: "+ 1문항" }).click();
    const c = page.getByLabel("2번째 줄 문항 내용");
    await c.fill(long(2050)); await c.press("Tab");
    await expect(why(page)).toContainText("2번째 줄: 저장 안 됨"); await expect(why(page)).toContainText("2,000자까지입니다"); await expect(c).toHaveValue(long(2050));
    await expect(savest(page)).toHaveText("저장 안 됨"); await shot(page, `기출_새줄_${nm}`);
    await c.fill("줄인 둘째 문항"); await c.press("Tab");
    await expect(savest(page)).toHaveText("저장됨"); await expect(why(page)).toHaveCount(0);
    expect((await g()).questions.map((q: J) => q.content)).toEqual([long(2000), "줄인 둘째 문항"]);
  });
}
