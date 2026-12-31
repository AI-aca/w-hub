// 모의고사 메뉴를 선생님처럼 끝까지 해 보다 찾은 것(12-31): ① 점수를 친 바로 뒤 잘못 붙여넣거나 되돌려도 [점수 한꺼번에 되돌리기]로 그 바로 앞으로 ② 학년을 고친 내역에 앞 학년
// ③ "1e1" 같은 글은 점수가 아님 ④ '저장 안 됨' 줄은 표 끝까지. 자료는 모두 가상. PR 사진은 pr_photo.ts.
import { execFileSync } from "node:child_process";
import { expect, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";

const PR = 0, OWNER = "owner@test.kr", S: J = {}, LOAD = { timeout: 20_000 };
test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1707, height: 897 } });
const cell = (p: Page, who: string, no: number) => p.getByLabel(`${who} 수학 ${no}번`, { exact: true }), savest = (p: Page) => p.locator(".hsave .savest");
const photo = async (p: Page, name: string) => { await prPhoto(p, PR, `${name}_1707`); await prPhoto(p, PR, `${name}_1280`, 1280); };

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(180_000);
  resetDb();
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", "update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock'"], { stdio: "inherit" });
  const rq = await playwright.request.newContext(), T = await token(rq, OWNER, "원장"), c = (a: string, b: J = {}) => apiCall(rq, a, b, T, "weiz");
  const cid = ((await c("me")).centers as J[]).find((x) => x.workspace_id === "weiz")!.id;
  S.id = (await c("mockCreate", { school_year: 2028, round: 1, title: "가상 메뉴 고침" })).id;
  await c("mockItemAdd", { id: S.id, subject: "math", items: [1, 2, 3].map((n) => ({ no: String(n), area: "대수", max: 20 })) });
  const st: string[] = [];
  for (const n of ["가상가람", "가상나래", "가상다온"]) st.push((await c("studentSave", { name: n, center_id: cid })).id);
  await c("mockTakerAdd", { id: S.id, student_ids: st });
  await rq.dispose();
});

test("점수를 친 바로 뒤에 잘못 붙여넣어도, 잘못 되돌려도 그 바로 앞으로", async ({ page: p }) => {
  await openAs(p, OWNER, `/#/weiz/mock/${S.id}/input`, 60_000);
  const vals = () => Promise.all([1, 2, 3].map((n) => cell(p, "가상가람", n).inputValue()));
  await cell(p, "가상가람", 1).click();
  for (const v of ["5", "6", "7"]) { await p.keyboard.type(v); await p.keyboard.press("Tab"); }
  await expect(savest(p)).toHaveText("저장됨", LOAD);
  await cell(p, "가상가람", 1).focus();
  await p.evaluate(() => { const dt = new DataTransfer(); dt.setData("text/plain", "11\t12\t13"); document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); });
  await p.getByRole("dialog", { name: "이미 값이 있는 칸을 바꿉니다" }).getByRole("button", { name: "계속" }).click(LOAD);
  await expect.poll(vals, LOAD).toEqual(["11", "12", "13"]);
  const open = p.getByRole("button", { name: "점수 한꺼번에 되돌리기", exact: true }), dlg = p.getByRole("dialog", { name: "점수 한꺼번에 되돌리기" }), rows = dlg.getByRole("table", { name: "되돌아갈 때" }).locator("tbody tr");
  const back = async () => { await rows.nth(1).getByRole("button", { name: "이때 점수로 되돌리기" }).click(); await expect(dlg).toContainText("수학 점수 3칸이 바뀝니다.", LOAD); await dlg.getByRole("button", { name: "되돌리기", exact: true }).click(); await expect(dlg).toBeHidden(LOAD); };
  await open.click();
  await expect(rows.nth(0)).toContainText("붙여넣기 3칸", LOAD); await expect(rows.nth(0)).toContainText("지금 상태"); await expect(rows.nth(1)).toContainText("점수 3칸");
  await back();
  await expect.poll(vals, LOAD).toEqual(["5", "6", "7"]);
  await open.click();
  await expect(rows.nth(0)).toContainText("되돌리기 3칸", LOAD); await expect(rows.nth(1)).toContainText("붙여넣기 3칸");
  await expect(p.locator("#toasts > *")).toHaveCount(0, LOAD);
  await photo(p, "restore_points");
  await back();
  await expect.poll(vals, LOAD).toEqual(["11", "12", "13"]);
});

test("학년을 고치면 바뀐 내역에 앞 학년이 나옴 · 글자가 섞인 점수는 저장하지 않고 까닭 줄이 표 끝까지", async ({ page: p }) => {
  await openAs(p, OWNER, `/#/weiz/mock/${S.id}/input`, 60_000);
  const g = p.getByLabel("가상나래 학년", { exact: true });
  for (const v of ["중1", "중3"]) { await g.selectOption(v); await expect(savest(p)).toHaveText("저장됨", LOAD); }
  for (const v of ["1e1", "0x10"]) {
    await cell(p, "가상다온", 1).fill(v); await cell(p, "가상다온", 1).press("Tab");
    await expect(p.locator("tr.row-note.bad")).toContainText(`가상다온 수학 1번 "${v}": 숫자가 아닙니다(저장된 점수 빈칸)`, LOAD);
  }
  const wide = await p.locator("tr.row-note.bad").evaluate((r) => [r.getBoundingClientRect().right, r.firstElementChild!.getBoundingClientRect().right]);
  expect(Math.abs(wide[0] - wide[1]), "'저장 안 됨' 줄이 [삭제] 칸까지").toBeLessThan(2);
  await photo(p, "bad_row");
  await p.getByRole("button", { name: "바뀐 내역", exact: true }).click();
  const dr = p.locator("dialog.drawer[open]");
  await expect(dr.locator("tbody tr").nth(0)).toContainText("중1 → 중3", LOAD); await expect(dr.locator("tbody tr").nth(1)).toContainText("빈칸 → 중1");
  await photo(p, "log_grade");
});

test("시행일: 숫자 여덟 개를 이어 치면 저장되고, 덜 채우고 떠나면 알림", async ({ page: p }) => {
  await openAs(p, OWNER, `/#/weiz/mock/${S.id}/settings`, 60_000);
  const c = p.getByLabel("시행일", { exact: true });
  await expect(c).toHaveValue("", LOAD);
  await c.focus(); await p.keyboard.type("202612"); await p.keyboard.press("Tab"); await p.getByLabel("시험 이름", { exact: true }).focus();
  await expect(p.locator("#toasts")).toContainText("시행일: 날짜가 덜 채워져 저장하지 않았습니다", LOAD);
  await c.fill(""); await c.focus(); await p.keyboard.type("20261212"); await p.getByLabel("시험 이름", { exact: true }).focus();
  await expect(savest(p)).toHaveText("저장됨", LOAD);
  await p.reload();
  await expect(c).toHaveValue("2026-12-12", LOAD);
});
