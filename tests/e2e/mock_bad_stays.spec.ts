// 모의고사 성적 입력: 틀린 점수(만점 초과 · 글자 · 음수)는 칸을 떠나도 빨간 칸에 그대로 남고 까닭이 그 줄 아래에 보인다(총괄 결정 12-28, 내신과 같게).
//   지킬 것: 저장하지 않음 · 다른 칸의 저장 · Enter · Tab · 화살표 · 붙여넣기는 그대로 · 합계 · 평균은 저장된 값으로만 · 새로 고치면 저장된 값 · 떠나려 하면 묻기.
//   자료는 모두 지어낸 가상 자료. 사진은 SHOTS_DIR 아래 mock_bad/.
import { execFileSync } from "node:child_process";
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";

const expect = base.configure({ timeout: 30_000 });
test.describe.configure({ mode: "serial", timeout: 180_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const OWNER = "owner@test.kr", S: J = {}, shot = shooter("mock_bad");
const get = (p: Page) => apiCall(p.request, "mockGet", { id: S.id }, S.T, "weiz");
const m = async (p: Page, n: string) => ((await get(p)).takers as J[]).find((t) => t.name === n)!.m;
const cell = (p: Page, n: string, no: number) => p.getByLabel(`${n} 수학 ${no}번`);
const note = (p: Page) => p.locator("tr.row-note.bad"), savest = (p: Page) => p.locator(".hsave .savest");
const row = (p: Page, n: string) => p.locator("table.mki tbody tr", { has: p.getByLabel(`${n} 수학 1번`) });
const open = (p: Page) => openAs(p, OWNER, `/#/weiz/mock/${S.id}/input`, 60_000);

test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", "update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock'"], { stdio: "inherit" });
  const rq = await rqNew.newContext();
  S.T = await token(rq, OWNER, "원장");
  const c = (a: string, b: J = {}) => apiCall(rq, a, b, S.T, "weiz"), cid = ((await c("me")).centers as J[]).find((x) => x.workspace_id === "weiz")!.id;
  S.id = (await c("mockCreate", { school_year: 2028, round: 1, title: "가상 빨간 칸" })).id;
  await c("mockItemAdd", { id: S.id, subject: "math", items: [1, 2, 3].map((n) => ({ no: String(n), area: "대수", max: 10 })) });
  const st: string[] = [];
  for (const n of ["가상가람", "가상나래", "가상다온"]) st.push((await c("studentSave", { name: n, center_id: cid })).id);
  await c("mockTakerAdd", { id: S.id, student_ids: st });
  const g = await c("mockGet", { id: S.id }), t = (g.takers as J[]).find((x) => x.name === "가상가람")!;
  await c("mockCell", { id: S.id, attempt_id: t.id, item_id: g.items.math[0].id, value: 8, from: null });
  await rq.dispose();
});

test("틀린 값이 남은 채 다른 칸을 Enter · Tab · 화살표로 이어 넣어도 저장되고, 합계는 저장된 값으로만", async ({ page }) => {
  await open(page);
  await cell(page, "가상가람", 1).click(); await page.keyboard.press("Control+a"); await page.keyboard.type("11"); await page.keyboard.press("Enter");
  await expect(cell(page, "가상나래", 1), "Enter = 아래 칸").toBeFocused();
  await expect(cell(page, "가상가람", 1)).toHaveValue("11"); await expect(cell(page, "가상가람", 1)).toHaveAttribute("aria-invalid", "true");
  await expect(note(page)).toContainText('가상가람 수학 1번 "11": 만점(10) 초과(저장된 점수 8)');
  await page.keyboard.type("7"); await page.keyboard.press("Tab");
  await expect(cell(page, "가상나래", 2), "Tab = 옆 칸").toBeFocused(); await page.keyboard.type("6"); await page.keyboard.press("ArrowDown");
  await expect(cell(page, "가상다온", 2), "아래 화살표").toBeFocused(); await page.keyboard.type("7점"); await page.keyboard.press("ArrowUp");
  await expect(cell(page, "가상나래", 2)).toBeFocused();
  await expect.poll(async () => [await m(page, "가상가람"), await m(page, "가상나래"), await m(page, "가상다온")]).toEqual([[8, null, null], [7, 6, null], [null, null, null]]);
  await expect(savest(page), "빨간 칸이 남아 있으면 저장됨이라 하지 않음").toHaveText("저장 안 됨");
  await expect(note(page)).toHaveCount(2);
  expect(await note(page).first().evaluate((r) => [(r.firstElementChild as HTMLTableCellElement).colSpan, r.previousElementSibling!.children.length]).then(([a, b]) => a - b), "저장 안 됨 줄은 표 끝(삭제 칸)까지").toBe(0);
  await expect(row(page, "가상가람").locator("td.tot").first(), "합계는 저장된 8").toHaveText("8.0"); await expect(row(page, "가상나래").locator("td.tot").first()).toHaveText("13.0"); await expect(row(page, "가상다온").locator("td.tot").first()).toHaveText("-");
  await shot(page, "1_빨간칸_남음");
  // 붙여넣기는 그대로: 빨간 칸 위에 붙이면 그 값으로 저장되고 빨강이 없어짐
  await cell(page, "가상다온", 2).focus();
  await page.evaluate(() => { const dt = new DataTransfer(); dt.setData("text/plain", "5\t4"); document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); });
  await expect.poll(() => m(page, "가상다온")).toEqual([null, 5, 4]);
  await expect(cell(page, "가상다온", 2)).toHaveValue("5"); await expect(note(page)).toHaveCount(1);
  // 맞는 값으로 고치면 묻지 않고 저장
  await cell(page, "가상가람", 1).fill("9"); await cell(page, "가상가람", 1).press("Tab");
  await expect.poll(async () => (await m(page, "가상가람"))[0]).toBe(9);
  await expect(note(page)).toHaveCount(0); await expect(page.getByRole("dialog")).toHaveCount(0); await expect(savest(page)).toHaveText("저장됨");
});

test("떠나려 하면 묻고(머무르기 = 그대로) · 같은 화면의 조건은 묻지 않음 · 저장된 값으로 되돌려 써도 풀림 · 새로 고치면 저장된 값", async ({ page }) => {
  await open(page);
  await cell(page, "가상나래", 1).fill("-1"); await cell(page, "가상나래", 1).press("Tab");
  await expect(note(page)).toContainText("음수입니다");
  await page.getByRole("button", { name: "전체", exact: true }).or(page.getByRole("tab", { name: "전체" })).or(page.getByRole("link", { name: "전체", exact: true })).first().click();
  await expect(page.getByRole("dialog")).toHaveCount(0); await expect(cell(page, "가상나래", 1)).toHaveValue("-1");
  await page.getByRole("link", { name: "종합성적", exact: true }).first().click();
  const d = page.getByRole("dialog", { name: "화면을 옮길까요?" });
  await expect(d).toContainText("저장하지 않은 점수(빨간 칸)가 남아 있습니다"); await shot(page, "2_떠날때_물음");
  await d.getByRole("button", { name: "머무르기" }).click(); await expect(cell(page, "가상나래", 1)).toHaveValue("-1");
  await cell(page, "가상나래", 1).fill("7"); await cell(page, "가상나래", 1).press("Tab"); // 저장돼 있던 값
  await expect(note(page)).toHaveCount(0);
  await cell(page, "가상나래", 1).fill("99"); await cell(page, "가상나래", 1).press("Tab"); await expect(note(page)).toHaveCount(1);
  await page.getByRole("link", { name: "종합성적", exact: true }).first().click(); await d.getByRole("button", { name: "버리고 옮기기" }).click();
  await expect(page.locator("table.mki")).toHaveCount(0);
  await page.goto(`/#/weiz/mock/${S.id}/input`); await expect(cell(page, "가상나래", 1)).toHaveValue("7"); expect((await m(page, "가상나래"))[0]).toBe(7);
  await cell(page, "가상나래", 1).fill("99"); await cell(page, "가상나래", 1).press("Tab"); await expect(note(page)).toHaveCount(1);
  await page.reload(); await expect(cell(page, "가상나래", 1), "새로 고치면 저장된 값").toHaveValue("7"); await expect(note(page)).toHaveCount(0);
});

test("소수 둘째 자리 이하는 반올림해 저장하고 그 줄에서 알림 · 붙여넣기는 몇 칸인지 한 번에 · 딱 맞는 값은 알리지 않음", async ({ page }) => {
  await open(page);
  const rd = page.locator("tr.row-note:not(.bad)");
  await cell(page, "가상다온", 1).fill("1.234"); await cell(page, "가상다온", 1).press("Tab");
  await expect(rd).toContainText("가상다온 수학 1번 1.234 를 1.2 로 저장했습니다"); await expect(cell(page, "가상다온", 1)).toHaveValue("1.2");
  expect((await m(page, "가상다온"))[0]).toBe(1.2); await expect(savest(page)).toHaveText("저장됨");
  await shot(page, "3_반올림");
  await cell(page, "가상다온", 1).fill("1.5"); await cell(page, "가상다온", 1).press("Tab");
  await expect.poll(async () => (await m(page, "가상다온"))[0]).toBe(1.5); await expect(rd).toHaveCount(0);
  await cell(page, "가상다온", 1).focus();
  await page.evaluate(() => { const dt = new DataTransfer(); dt.setData("text/plain", "2.345\t3\t4.56"); document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); });
  await page.getByRole("button", { name: "계속" }).click();
  await expect(page.locator("#toasts")).toContainText("2칸은 소수 첫째 자리로 반올림해 저장했습니다(예: 2.345 를 2.3 로)");
  await shot(page, "4_붙여넣기_반올림");
  await expect.poll(() => m(page, "가상다온")).toEqual([2.3, 3, 4.6]);
});
