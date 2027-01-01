// 모의고사 메뉴를 선생님처럼 끝까지 해 보다 찾은 것(12-31): ① 점수를 친 바로 뒤 잘못 붙여넣거나 되돌려도 [점수 한꺼번에 되돌리기]로 그 바로 앞으로 ② 학년을 고친 내역에 앞 학년
// ③ "1e1" 같은 글은 점수가 아님 ④ '저장 안 됨' 줄은 표 끝까지. 자료는 모두 가상. PR 사진은 pr_photo.ts.
import { execFileSync } from "node:child_process";
import { expect, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";

const PR = 979, OWNER = "owner@test.kr", S: J = {}, LOAD = { timeout: 20_000 };
test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1707, height: 897 } });
const cell = (p: Page, who: string, no: number) => p.getByLabel(`${who} 수학 ${no}번`, { exact: true }), savest = (p: Page) => p.locator(".hsave .savest");
const photo = async (p: Page, name: string) => { await prPhoto(p, PR, `${name}_1707`); await prPhoto(p, PR, `${name}_1280`, 1280); };
/** 날짜 칸에 이어 칠 숫자 여덟 개. 칸 차례가 브라우저 말에 따라 달라(한국어 = 연월일, GitHub 검사의 영어 = 월일연) 빈 날짜 칸에 먼저 쳐 보고 맞춘다 */
async function digits(p: Page, y: string, md: string): Promise<string> {
  await p.evaluate(() => { const i = Object.assign(document.createElement("input"), { type: "date", max: "9999-12-31", id: "date-order" }); document.body.append(i); i.focus(); });
  await p.keyboard.type("20261112");
  const ymd = (await p.locator("#date-order").inputValue()) === "2026-11-12";
  await p.locator("#date-order").evaluate((e) => e.remove());
  return ymd ? y + md : md + y;
}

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
  const k = await digits(p, "2026", "1212"); // 앞 네 자리만 치면 어느 차례든 덜 채운 날짜
  await c.focus(); await p.keyboard.type(k.slice(0, 4)); await p.keyboard.press("Tab"); await p.getByLabel("시험 이름", { exact: true }).focus();
  await expect(p.locator("#toasts")).toContainText("시행일: 연 · 월 · 일을 다 채우지 않아 넣지 않았습니다", LOAD);
  await c.fill(""); await c.focus(); await p.keyboard.type(k); await p.getByLabel("시험 이름", { exact: true }).focus();
  await expect(savest(p)).toHaveText("저장됨", LOAD);
  await p.reload();
  await expect(c).toHaveValue("2026-12-12", LOAD);
});

test("시행일의 해를 잘못 쳤다 고치면: 학년도 기간을 알리고, 저절로 채워진 학년만 물어 본 뒤 따라 바꿈", async ({ page: p, request: rq }) => {
  const T = await token(rq, OWNER, "원장"), c = (a: string, b: J = {}) => apiCall(rq, a, b, T, "weiz");
  const cid = ((await c("me")).centers as J[]).find((x) => x.workspace_id === "weiz")!.id, st: string[] = [];
  for (const [n, y] of [["가상라온", 2024], ["가상마루", 2025], ["가상바다", 2025]] as const) st.push((await c("studentSave", { name: n, center_id: cid, entry_year: y })).id);
  S.day = (await c("mockCreate", { school_year: 2028, round: 2, title: "가상 해 틀림" })).id;
  await c("mockTakerAdd", { id: S.day, student_ids: st });
  const grades = async () => { const g = await c("mockGet", { id: S.day }); return [g.exam.date, ...st.map((id) => g.takers.find((t: J) => t.student_id === id).grade)]; };
  await openAs(p, OWNER, `/#/weiz/mock/${S.day}/settings`, 60_000);
  const day = p.getByLabel("시행일", { exact: true }), out = p.getByTestId("year-out"), away = () => p.getByLabel("시험 이름", { exact: true }).focus();
  await expect(day).toHaveValue("", LOAD); await expect(out).toHaveCount(0);
  const k = await digits(p, "2026", "0109"); await day.focus(); await p.keyboard.type(k); await away();
  await expect(p.locator("#toasts")).toContainText("학년이 비어 있던 3명을 채웠습니다.", LOAD);
  await expect(out).toContainText("2028학년도는 2026년 9월 ~ 2027년 7월", LOAD);
  await expect.poll(grades, LOAD).toEqual(["2026-01-09", "중2", "중1", "중1"]);
  await expect(p.locator("#toasts > *")).toHaveCount(0, LOAD);
  await p.setViewportSize({ width: 1280, height: 800 }); await expect(out, "1280 에서도 시행일을 고친 자리에서 바로 보임").toBeInViewport(); await p.setViewportSize({ width: 1707, height: 897 });
  await photo(p, "year_out");
  const t = (await c("mockGet", { id: S.day })).takers.find((x: J) => x.student_id === st[2]);
  await c("mockTakerSave", { id: S.day, attempt_id: t.id, ver: t.ver, grade: "초6" }); // 선생님이 고친 학년
  const dlg = p.getByRole("dialog", { name: "시행일과 함께 바뀌는 학년" });
  await day.fill("2027-01-09"); await away();
  await expect(dlg).toContainText("저절로 채워졌던 2명의 학년", LOAD);
  await expect(dlg).toContainText("가상라온 중2 → 중3"); await expect(dlg).toContainText("가상마루 중1 → 중2"); await expect(dlg).not.toContainText("가상바다");
  await photo(p, "grade_ask");
  await dlg.getByRole("button", { name: "취소", exact: true }).click();
  await expect(day).toHaveValue("2026-01-09", LOAD);
  expect(await grades(), "취소하면 아무것도 쓰지 않음").toEqual(["2026-01-09", "중2", "중1", "초6"]);
  await day.fill("2027-01-09"); await away();
  await dlg.getByRole("button", { name: "바꾸고 저장", exact: true }).click(LOAD);
  await expect(p.locator("#toasts")).toContainText("학년 2명을 새 시행일에 맞게 바꿨습니다.", LOAD);
  await expect(out).toHaveCount(0);
  await expect(day).toHaveValue("2027-01-09");
  expect(await grades()).toEqual(["2027-01-09", "중3", "중2", "초6"]);
});

test("같은 문항번호 · 같은 이름 커트라인 · 만점보다 큰 커트라인은 저장하지 않고 어느 줄인지 알림 · 새 시험 창에 학년도 기간", async ({ page: p, request: rq }) => {
  const T = await token(rq, OWNER, "원장"), get = () => apiCall(rq, "mockGet", { id: S.id }, T, "weiz");
  await openAs(p, OWNER, `/#/weiz/mock/${S.id}/settings`, 60_000);
  const say = p.locator("#toasts"), no = p.getByLabel("수학 3번째 문항번호", { exact: true }), cut = (f: string) => p.getByLabel(`커트라인 1 ${f}`, { exact: true });
  await expect(no).toHaveValue("3", LOAD);
  await no.fill("2"); await no.press("Tab");
  await expect(say).toContainText("수학 문항번호 2가 겹칩니다(2 · 3번째 줄)", LOAD); await expect(no).toHaveValue("3", LOAD);
  await cut("수학").fill("9999"); await cut("수학").press("Tab");
  await expect(say).toContainText("환산 만점 200점보다 큽니다", LOAD); await expect(cut("수학")).toHaveValue("", LOAD);
  const second = (await get()).cutoffs[1].name;
  await cut("이름").fill(second); await cut("이름").press("Tab");
  await expect(say).toContainText("겹칩니다(1 · 2번째 줄)", LOAD);
  const g = await get(); expect([g.items.math.map((x: J) => x.no), g.cutoffs[0].math, g.cutoffs[0].name === second]).toEqual([["1", "2", "3"], null, false]);
  // 전에 그렇게 저장된 시험은 열리고 알리기만
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", `update assess.items set no = '2' where assessment_id = ${S.id} and no = '3'; update assess.cutoffs set math = 9999 where assessment_id = ${S.id} and sort = 1`], { stdio: "inherit" });
  await p.reload();
  await expect(p.getByTestId("dup-math")).toContainText("수학 문항번호 2가 겹칩니다(2 · 3번째 줄)", LOAD);
  await expect(p.getByTestId("bad-cut")).toContainText("환산 만점 200점보다 큽니다");
  await expect(p.locator("#toasts > *")).toHaveCount(0, LOAD);
  for (const w of [1707, 1280] as const) { await p.setViewportSize({ width: w, height: w === 1707 ? 897 : 800 }); await p.getByTestId("bad-cut").evaluate((e) => e.scrollIntoView({ block: "center" })); await prPhoto(p, PR, `bad_setup_${w}`, w); }
  await p.setViewportSize({ width: 1707, height: 897 });
  await p.getByRole("link", { name: "시험 목록", exact: true }).click();
  await p.locator(".head").getByRole("button", { name: "+ 새 시험 만들기" }).click(LOAD);
  const dlg = p.getByRole("dialog", { name: "새 시험 만들기" }), year = dlg.getByLabel("학년도", { exact: true });
  await expect(dlg).toContainText(/\d{4}학년도는 \d{4}년 9월 ~ \d{4}년 7월에 봅니다/, LOAD); await expect(dlg.getByTestId("year-out")).toHaveCount(0);
  await year.fill("2020");
  await expect(dlg.getByTestId("year-out")).toContainText("2020학년도는 2018년 9월 ~ 2019년 7월");
  await photo(p, "new_exam_year");
});
