// 새 줄 저장(new_row_keep.spec.ts)을 고친 화면에서 원래 되던 길이 그대로 되는지 하나씩 눌러 본다(시연 전 확인, 12-27):
//   한 칸씩 넣기 · 점수를 먼저 치고 이름 고르기 · 있던 값 고치기 · 칸 비워 지우기 · 줄 지우기 · Enter 와 화살표 · 엑셀 붙여넣기 · 새로 고침 · 바뀐 내역 · 다른 화면의 같은 값.
//   화면: 내신 성적 입력 · 모의고사 설정 커트라인 · 기출 문항 입력. 서버 답은 늦추지 않는다. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { shot, shotNames } from "./save_walk_kit";

test.describe.configure({ mode: "serial", timeout: 180_000 }); // 한 화면의 길을 한 시험에서 차례로
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(resetDb);
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const S: J = {};
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const NAMES = ["본길가", "본길나", "본길다"];
const saved = (page: Page) => expect(page.locator(".hsave .savest")).toHaveText("저장됨", { timeout: 30_000 });
const long = { timeout: 30_000 };
async function pasteAt(page: Page, label: string, text: string): Promise<void> {
  await page.getByLabel(label, { exact: true }).focus();
  await page.evaluate((t) => {
    const dt = new DataTransfer(); dt.setData("text/plain", t);
    document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, text);
}
/** [바뀐 내역] 옆 창의 표 글 */
async function history(page: Page): Promise<string> {
  await page.locator(".head").getByRole("button", { name: "바뀐 내역" }).click();
  const d = page.getByRole("dialog", { name: "바뀐 내역" }), t = d.getByRole("table", { name: "바뀐 내역" });
  await expect(t.locator("tbody tr").first()).toBeVisible(long);
  const text = (await t.locator("tbody").innerText()).replace(/\s+/g, " ");
  await d.getByRole("button", { name: "닫기", exact: true }).click();
  return text;
}

test("준비: 내신 · 모의고사 · 기출 켜기, 가상 학교 · 학생 셋 · 시험", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('scores_naesin', 'scores_mock', 'analysis')`);
  shotNames();
  S.owner = await token(request, "owner@test.kr", "원장");
  S.cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  await call(request, "naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '본길중', '중')`);
  S.school = ((await call(request, "naesinPick", { area: "scores_naesin" })).schools as J[]).find((s) => s.name === "본길중")!.id;
  S.exam = (await call(request, "naesinExamEnsure", { center_id: S.cid, school_year: year, semester: 1, period: "중간", subject: "수학" })).id;
  for (const n of NAMES) S[n] = (await call(request, "naesinStudentAdd", { center_id: S.cid, school_year: year, school_id: S.school, grade_at: "중2", name: n })).student.id;
  S.mock = (await call(request, "mockCreate", { school_year: 2051, round: 1, title: "가상 본길 1차" })).id;
});

test("내신 성적 입력: 원래 되던 길", async ({ page, request }) => {
  const c = (n: string, f = "점수") => page.getByLabel(`본길중 중2 ${n} ${f}`, { exact: true });
  const scores = async () => Object.fromEntries(((await call(request, "naesinExamGet", { id: S.exam })).rows as J[]).map((r) => [r.name, r.score]));
  const q = `c=${S.cid}&y=${year}&s=${encodeURIComponent("수학")}&e=${encodeURIComponent("1-중간")}`;
  await openAs(page, "owner@test.kr", `/#/weiz/naesin?${q}`, 60_000);
  const add = async (n: string, score: string) => {
    await page.getByRole("button", { name: "+ 줄 추가" }).click();
    await page.getByRole("menuitem", { name: "1줄" }).click();
    await page.getByLabel("새 줄 학교").first().selectOption({ label: "본길중" });
    await page.getByLabel("새 줄 학년").first().selectOption("2");
    await page.getByLabel("새 줄 점수").first().fill(score);
    await page.getByLabel("새 줄 이름").first().fill(n);
    await page.getByRole("option", { name: new RegExp(`^${n}`) }).first().click(); // 마우스로 고르기
    await expect(c(n)).toHaveValue(score, long);
  };
  // 점수를 먼저 치고 이름 고르기
  await add(NAMES[0], "81"); await add(NAMES[1], "72"); await add(NAMES[2], "63");
  await saved(page);
  expect(await scores(), "점수 먼저 → 이름").toEqual({ [NAMES[0]]: 81, [NAMES[1]]: 72, [NAMES[2]]: 63 });
  // 한 칸씩 넣기(담당자 · 비고)
  await c(NAMES[0], "담당 선생님").fill("가상샘"); await c(NAMES[0], "담당 선생님").press("Tab");
  await c(NAMES[0], "비고").fill("가상 비고"); await c(NAMES[0], "비고").press("Tab");
  await saved(page);
  // 있던 값 고치기 → 칸 비워 지우기
  await c(NAMES[0]).fill("95"); await c(NAMES[0]).press("Tab");
  await expect.poll(async () => (await scores())[NAMES[0]], long).toBe(95);
  await c(NAMES[1]).fill(""); await c(NAMES[1]).press("Tab");
  await expect.poll(async () => (await scores())[NAMES[1]], long).toBeNull();
  // Enter · 화살표로 옮기기
  await c(NAMES[0]).focus();
  await page.keyboard.press("Enter"); await expect(c(NAMES[1])).toBeFocused();
  await page.keyboard.press("ArrowDown"); await expect(c(NAMES[2])).toBeFocused();
  await page.keyboard.press("ArrowUp"); await expect(c(NAMES[1])).toBeFocused();
  // 엑셀 붙여넣기(빈칸 없음)
  await pasteAt(page, `본길중 중2 ${NAMES[0]} 점수`, "91\n82\n73\n");
  await page.getByRole("dialog", { name: "이미 값이 있는 칸을 바꿉니다" }).getByRole("button", { name: "계속" }).click(); // 있던 점수를 바꾸면 먼저 묻는다(#642)
  await expect.poll(scores, long).toEqual({ [NAMES[0]]: 91, [NAMES[1]]: 82, [NAMES[2]]: 73 });
  // 줄 지우기
  await page.getByRole("button", { name: `본길중 중2 ${NAMES[2]} 줄 삭제` }).click();
  await page.getByRole("dialog", { name: "줄 삭제" }).getByRole("button", { name: "삭제" }).click();
  await expect(c(NAMES[2])).toHaveCount(0);
  await saved(page);
  // 새로 고침 뒤 값
  await page.reload();
  await expect(c(NAMES[0])).toHaveValue("91", { timeout: 60_000 });
  await expect(c(NAMES[1])).toHaveValue("82");
  await expect(c(NAMES[2])).toHaveCount(0);
  await expect(c(NAMES[0], "담당 선생님")).toHaveValue("가상샘");
  await expect(c(NAMES[0], "비고")).toHaveValue("가상 비고");
  await shot(page, "old_naesin_1_input");
  // 바뀐 내역
  const h = await history(page);
  for (const w of [NAMES[0], NAMES[1], NAMES[2], "삭제", "95", "91"]) expect(h, "바뀐 내역").toContain(w);
  // 다른 화면: 성적 통계(평균 86.5) · 학생 한 명 화면
  await page.goto(`/#/weiz/naesin/stats?${q}`);
  await expect(page.locator(".main h1")).toHaveText("성적 통계", long);
  await expect(page.locator(".main .kpi-strip")).toContainText("86.5", long);
  await shot(page, "old_naesin_2_stats");
  await page.goto(`/#/weiz/naesin/${S[NAMES[0]]}`);
  await expect(page.locator(".main")).toContainText(NAMES[0], long);
  await expect(page.locator(".main")).toContainText("91", long);
  await shot(page, "old_naesin_3_student");
});

test("모의고사 설정 커트라인: 원래 되던 길", async ({ page, request }) => {
  const cuts = async () => ((await call(request, "mockGet", { id: S.mock })).cutoffs as J[]).map((x) => [x.name, x.math, x.sci]);
  const c = (i: number, f: string) => page.getByLabel(`커트라인 ${i} ${f}`, { exact: true });
  await openAs(page, "owner@test.kr", `/#/weiz/mock/${S.mock}/settings`, 60_000);
  const card = page.locator(".card", { hasText: "학교별 합격 커트라인" });
  const n0 = (await cuts()).length;
  const nw = (f: string) => page.getByLabel(`새 커트라인 줄 ${f}`);
  // 한 칸씩 넣기(이름 → 저장된 뒤 점수) · 점수를 먼저 치고 이름
  await card.getByRole("button", { name: "+ 커트라인" }).click();
  await nw("이름").fill("가상본길고"); await nw("이름").blur();
  await expect(c(n0 + 1, "이름")).toHaveValue("가상본길고", long);
  await c(n0 + 1, "수학").fill("20"); await c(n0 + 1, "수학").blur();
  await c(n0 + 1, "과학").fill("10"); await c(n0 + 1, "과학").blur();
  await card.getByRole("button", { name: "+ 커트라인" }).click();
  await nw("수학").fill("21"); await nw("과학").fill("11"); await nw("이름").fill("가상본길영재고"); await nw("이름").blur();
  await expect(c(n0 + 2, "이름")).toHaveValue("가상본길영재고", long);
  await saved(page);
  expect((await cuts()).slice(n0)).toEqual([["가상본길고", 20, 10], ["가상본길영재고", 21, 11]]);
  // 있던 값 고치기 · 비워 지우기
  await c(n0 + 1, "수학").fill("22"); await c(n0 + 1, "수학").blur();
  await c(n0 + 2, "과학").fill(""); await c(n0 + 2, "과학").blur();
  await expect.poll(async () => (await cuts()).slice(n0), long).toEqual([["가상본길고", 22, 10], ["가상본길영재고", 21, null]]);
  // Enter · 화살표
  await c(n0 + 1, "수학").focus();
  await page.keyboard.press("Enter"); await expect(c(n0 + 2, "수학")).toBeFocused();
  await page.keyboard.press("ArrowUp"); await expect(c(n0 + 1, "수학")).toBeFocused();
  // 엑셀 붙여넣기
  await pasteAt(page, `커트라인 ${n0 + 1} 수학`, "24\t12\n25\t13\n");
  await expect.poll(async () => (await cuts()).slice(n0), long).toEqual([["가상본길고", 24, 12], ["가상본길영재고", 25, 13]]);
  // 줄 지우기 · 새로 고침 · 바뀐 내역
  await page.getByRole("button", { name: `커트라인 ${n0 + 2} 삭제`, exact: true }).click();
  await page.getByRole("dialog", { name: "커트라인 삭제" }).getByRole("button", { name: "삭제" }).click();
  await expect.poll(async () => (await cuts()).slice(n0), long).toEqual([["가상본길고", 24, 12]]);
  await page.reload();
  await expect(c(n0 + 1, "수학")).toHaveValue("24", { timeout: 60_000 });
  await expect(c(n0 + 1, "과학")).toHaveValue("12");
  await shot(page, "old_cutoff");
  expect(await history(page), "바뀐 내역").toContain("가상본길고");
});

test("끝: 켠 영역 다시 끄기", () => {
  sql(`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area in ('scores_naesin', 'scores_mock', 'analysis')`);
});
