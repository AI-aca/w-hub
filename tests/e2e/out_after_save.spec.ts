// 내신 우수자 명단 · 기출 리포트 · 통계 · 한글 파일: 값을 친 직후나 저장하지 못한 칸이 남은 채 내보내면 앞 값이 말없이 나가지 않는다(틀320 · 321 · 322).
//   저장을 늦추거나 끊어 놓고 내보내기를 누른다. 자료는 모두 지어낸 것.
import { readFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import { type Page, test } from "@playwright/test";
import { type J, openAs } from "./daily_kit";
import { homepageOn } from "./homepage_on";
import { naesinYear as year } from "./naesin_year";
import { API } from "./urls";
import { call, cellOf, expect, hash, held, hold, idle, OWNER, S, setup, sql, Walk } from "./naesin_ways_kit";

test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(async () => {
  test.setTimeout(180_000); await setup();
  await call("naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 10 });
  await call("anaCodesSave", { kind: "difficulty", subject: "수학", level: "중", names: ["상", "중", "하"] });
});
test.afterAll(() => S.rq?.dispose());
const act = (r: { postDataJSON: () => unknown }): string => (r.postDataJSON() as J | null)?.action ?? "";
/** 이 동작이 서버에 닿지 않게 한다. ok() 뒤로는 다시 닿는다 */
async function cut(page: Page, ...actions: string[]): Promise<{ ok: () => void }> { const c = { on: true, ok: () => { c.on = false; } }; await page.route(API, (r) => (c.on && actions.includes(act(r.request())) ? r.abort() : r.fallback())); return c; }
const dlgOf = (page: Page, name: string) => page.getByRole("dialog", { name });
const btn = (page: Page, name: string) => page.locator("main .head").getByRole("button", { name, exact: true });

// ── 내신 우수자 명단 → 홈페이지 ──
const E = "1-중간", PUSH = "홈페이지에 명단 보내기", LIST = "홈페이지로 명단 보내기", LEFT = "저장하지 못한 점수";
/** 홈페이지에는 수학 · 과학만 보낸다 → 과목은 수학, 걸음마다 시험을 달리 */
const w = new Walk("수학");
async function input(page: Page, e: string): Promise<void> { await w.seed(e, { 가하나: 95, 가두리: 98 }); await homepageOn(page); await w.open(page, "input", e); await expect(cellOf(page, "가하나")).toBeVisible(); }
const put = async (page: Page, who: string, v: string) => { await cellOf(page, who).fill(v); await page.keyboard.press("Tab"); };

test("1. 우수자 명단: 90점 아래로 고친 점수를 저장하지 못한 채 보내려 하면, 몇 칸이 빠지는지 먼저 묻고 [취소]하면 창이 열리지 않는다", async ({ page }) => {
  await input(page, "1-중간"); await cut(page, "naesinCell"); await put(page, "가하나", "80"); await expect(page.getByText("저장 안 됨").first()).toBeVisible();
  await hash(page, w.url("honor", "1-중간")); await btn(page, PUSH).click(); await expect(dlgOf(page, LEFT)).toContainText("칸 1개");
  await dlgOf(page, LEFT).getByRole("button", { name: "취소" }).click(); await page.waitForTimeout(500); await expect(dlgOf(page, LIST)).toHaveCount(0);
  await btn(page, PUSH).click(); await dlgOf(page, LEFT).getByRole("button", { name: "그대로 만들기" }).click(); await expect(dlgOf(page, LIST)).toContainText("2명");
});

test("2. 우수자 명단: 틀린 점수라 저장되지 않은 칸과 학생을 고르지 않은 새 줄이 있으면 둘 다 세어 묻는다", async ({ page }) => {
  await input(page, "1-기말"); await put(page, "가하나", "150"); await expect(page.getByText("저장 안 됨").first()).toBeVisible();
  await btn(page, "+ 줄 추가").click(); await page.getByRole("menuitem", { name: "1줄", exact: true }).click(); await page.locator('tr[data-new] [data-f="score"]').first().fill("97"); await page.keyboard.press("Tab");
  await hash(page, w.url("honor", "1-기말")); await btn(page, PUSH).click(); await expect(dlgOf(page, LEFT)).toContainText("칸 1개, 새 줄 1개");
});

test("3. 우수자 명단: 끊겼던 저장이 명단 화면에서 마저 들어간 뒤 누르면, 미리 보기가 새 점수로 나온다", async ({ page }) => {
  await input(page, "2-중간"); const c = await cut(page, "naesinCell"); await put(page, "가하나", "80"); await expect(page.getByText("저장 안 됨").first()).toBeVisible();
  await hash(page, w.url("honor", "2-중간")); await expect(btn(page, PUSH)).toBeEnabled(); c.ok(); await expect.poll(() => w.scores("2-중간"), { timeout: 20_000 }).toMatchObject({ 가하나: 80 }); await page.waitForTimeout(500);
  await btn(page, PUSH).click(); await expect(dlgOf(page, LIST)).toContainText("1명"); await expect(dlgOf(page, LIST)).not.toContainText("2명");
});

test("4. 우수자 명단: 새 명단을 받지 못하면 앞 명단으로 창을 열지 않고 알린다", async ({ page }) => {
  await input(page, "2-기말"); await hash(page, w.url("honor", "2-기말")); await expect(btn(page, PUSH)).toBeEnabled(); await cut(page, "naesinQuery");
  await btn(page, PUSH).click(); await expect(page.locator("#toasts")).toContainText("새 명단을 받지 못해 보내지 않았습니다."); await expect(dlgOf(page, LIST)).toHaveCount(0);
});

// ── 기출 문항 리포트 · 통계 · 한글 파일 ──
const LEFTQ = "저장하지 못한 문항";
const url = (tab: string) => `/#/weiz/naesin/${tab}?${new URLSearchParams({ c: String(S.cid), y: String(year), s: "수학", l: "중", sc: String(S.sch.가상길중), g: "1", e: E })}`;
const note = (page: Page) => page.getByLabel("문항 분석 총평", { exact: true }), cell = (page: Page, n: number, what: string) => page.getByLabel(`${n}번째 줄 ${what}`, { exact: true });
async function paper(page: Page): Promise<void> {
  sql("delete from exam_analysis.papers");
  await call("anaSave", { school_id: S.sch.가상길중, school_year: year, subject: "수학", grade: 1, semester: 1, period: "중간", base: 0, comment: "앞 총평", questions: ["하나", "두울"].map((content, i) => ({ no: String(i + 1), form: "객관식", difficulty: "중", content })) });
  await homepageOn(page); await openAs(page, OWNER, url("qinput"), 30_000); await expect(note(page)).toHaveValue("앞 총평");
}
const edit = async (page: Page, text: string) => { await note(page).fill(text); await note(page).blur(); };
/** 눌렀을 때 밖으로 나가는 것(보기 창 · 보내기 창 · 내려받기) */
const outs = async (page: Page, n: { d: number }) => (await dlgOf(page, "문항 리포트").count()) + (await dlgOf(page, "홈페이지로 보내기").count()) + n.d;

test("5. 문항 리포트: 총평을 고치고 저장 답이 오기 전에 [보기·인쇄]를 누르면, 저장이 끝난 뒤 새 총평으로 열린다", async ({ page }) => {
  await paper(page); const h = await hold(page, "anaCell"); await edit(page, "새 총평"); await held(h); await hash(page, url("qreport")); await btn(page, "보기·인쇄").click();
  await expect(page.locator("#toasts")).toContainText("방금 고친 것을 저장한 뒤 엽니다."); await page.waitForTimeout(400); await expect(dlgOf(page, "문항 리포트")).toHaveCount(0);
  h.go(); await expect(dlgOf(page, "문항 리포트").locator(".rp-comment")).toContainText("새 총평");
});

test("6. 문항 리포트: 저장하지 못한 총평이 있으면 [보기·인쇄] · [PDF로 저장] · [이미지로 저장] · [홈페이지로 보내기]가 모두 먼저 묻고, [취소]하면 나가지 않는다", async ({ page }) => {
  const n = { d: 0 }; page.on("download", () => { n.d++; });
  await paper(page); await cut(page, "anaCell"); await edit(page, "못 보낸 총평"); await expect(page.getByText("저장 안 됨").first()).toBeVisible(); await hash(page, url("qreport"));
  for (const b of ["홈페이지로 보내기", "보기·인쇄", "PDF로 저장", "이미지로 저장"]) {
    await btn(page, b).click(); await expect(dlgOf(page, LEFTQ), b).toContainText("칸 1개"); await dlgOf(page, LEFTQ).getByRole("button", { name: "취소" }).click(); await page.waitForTimeout(600); expect(await outs(page, n), b).toBe(0);
  }
  await btn(page, "보기·인쇄").click(); await dlgOf(page, LEFTQ).getByRole("button", { name: "그대로 보기" }).click(); await expect(dlgOf(page, "문항 리포트").locator(".rp-comment")).toContainText("앞 총평");
});

test("7. 문항 리포트: 총평을 고치고 저장 답이 오기 전에 [홈페이지로 보내기]를 누르면, 확인 창에 새 총평이 나온다", async ({ page }) => {
  await paper(page); const h = await hold(page, "anaCell"); await edit(page, "새로 보낼 총평"); await held(h); await hash(page, url("qreport")); await btn(page, "홈페이지로 보내기").click(); await page.waitForTimeout(400);
  await expect(dlgOf(page, "홈페이지로 보내기")).toHaveCount(0); h.go(); await expect(dlgOf(page, "홈페이지로 보내기")).toContainText("새로 보낼 총평");
});

test("8. 문항 리포트: 새 내용을 받지 못하면 앞 내용으로 열지 않고 알린다", async ({ page }) => {
  await paper(page); await hash(page, url("qreport")); await expect(btn(page, "보기·인쇄")).toBeEnabled(); await idle(page); await cut(page, "anaGet");
  await btn(page, "보기·인쇄").click(); await expect(page.locator("#toasts")).toContainText("새 내용을 받지 못해 열지 않았습니다."); await expect(dlgOf(page, "문항 리포트")).toHaveCount(0);
});

test("9. 출제 통계: 난이도를 고치고 저장 답이 오기 전에 [보기·인쇄]를 누르면 새로 센 수로 열리고, 저장하지 못한 칸이 있으면 먼저 묻는다", async ({ page }) => {
  await paper(page); const h = await hold(page, "anaCell"); await cell(page, 1, "난이도").focus(); await cell(page, 1, "난이도").selectOption("상"); await held(h);
  await hash(page, url("qstats")); await btn(page, "보기·인쇄").click(); await page.waitForTimeout(400); await expect(dlgOf(page, "출제 통계")).toHaveCount(0); h.go();
  const v = dlgOf(page, "출제 통계"); await expect(v.locator(".paper").first()).toContainText("상"); await v.getByRole("button", { name: "닫기", exact: true }).last().click();
  await hash(page, url("qinput")); await expect(note(page)).toBeVisible(); await cut(page, "anaCell"); await edit(page, "못 보낸 총평"); await expect(page.getByText("저장 안 됨").first()).toBeVisible();
  await hash(page, url("qstats")); await btn(page, "이미지로 저장").click(); await expect(dlgOf(page, LEFTQ)).toContainText("칸 1개");
});

/** ZIP(.hwpx) 안 본문 글 */
function hwpxText(b: Buffer): string {
  let i = 0, out = "";
  while ((i = b.indexOf("PK\x03\x04", i, "latin1")) >= 0) {
    const method = b.readUInt16LE(i + 8), size = b.readUInt32LE(i + 18), nlen = b.readUInt16LE(i + 26), at = i + 30 + nlen + b.readUInt16LE(i + 28);
    if (/^Contents\/section\d+\.xml$/.test(b.subarray(i + 30, i + 30 + nlen).toString("utf8"))) { const raw = b.subarray(at, at + size); out += (method === 8 ? inflateRawSync(raw) : raw).toString("utf8"); }
    i = at + size;
  }
  return out;
}
test("10. 한글 내려받기: 세부 내용을 고치고 저장 답이 오기 전에 누르면, 저장이 끝난 뒤 새 글이 든 파일이 나온다", async ({ page }, info) => {
  await paper(page); const h = await hold(page, "anaCell"); await cell(page, 1, "세부 내용").fill("새로 고친 문항"); await cell(page, 1, "세부 내용").blur(); await held(h);
  const dl = page.waitForEvent("download", { timeout: 60_000 }); await btn(page, "한글 내려받기").click(); await page.waitForTimeout(400); h.go();
  const ok = page.getByRole("dialog", { name: "한글 파일 확인" }).getByRole("button", { name: "그래도 내려받기" }); void ok.click({ timeout: 50_000 }).catch(() => {});
  const f = info.outputPath("out.hwpx"); await (await dl).saveAs(f); expect(hwpxText(readFileSync(f))).toContain("새로 고친 문항");
});

test("11. 한글 내려받기: 저장하지 못한 칸과 새 줄이 있으면 몇 개가 빠지는지 먼저 묻고, [취소]하면 내려받지 않는다", async ({ page }) => {
  let n = 0; page.on("download", () => { n++; }); await paper(page); await cut(page, "anaCell", "anaRowAdd");
  await cell(page, 1, "세부 내용").fill("못 보낸 문항"); await cell(page, 1, "세부 내용").blur(); await expect(page.getByText("저장 안 됨").first()).toBeVisible();
  await page.getByRole("button", { name: "+ 1문항", exact: true }).first().click(); await cell(page, 3, "세부 내용").fill("못 넣은 새 줄"); await cell(page, 3, "세부 내용").blur(); await page.waitForTimeout(500);
  await btn(page, "한글 내려받기").click(); await expect(dlgOf(page, LEFTQ)).toContainText("칸 1개, 새 줄 1개"); await dlgOf(page, LEFTQ).getByRole("button", { name: "취소" }).click(); await page.waitForTimeout(1500); expect(n).toBe(0);
});
