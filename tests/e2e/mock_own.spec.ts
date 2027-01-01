// 과목 선생님의 모의고사 성적 입력(원장님 12-25 "과목 선생님이 넣어요" — 총괄 묶음 가): 실전특강 학기에 이은 시험에서 자기 과목 칸만 열리고 남의 칸은 잠김,
// 응시자 [삭제] 없음, 남의 칸이 섞인 붙여넣기는 통째로 거절, 관리는 전부. 진도 표도 남의 과목 칸은 처음부터 잠기고 담당 선생님 이름이 보인다.
// 자료는 모두 가상. 사진은 SHOTS_DIR 아래 mock_own/(왼쪽 위에 번호).
import { mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";
import { seedTermMock } from "./term_mock_seed";
import { prPhoto } from "./pr_photo";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
type J = Record<string, any>; // deno-lint-ignore no-explicit-any
const S: J = {};
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/mock_own`;
const LOAD = { timeout: 20_000 };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
/** 사진: 1707 x 897, 왼쪽 위 번호. 위 띠(작업공간 · 계정 이름)는 가린다 */
async function shot(page: Page, no: number, name: string): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.addStyleTag({ content: `.top .ws-switch,.top .chip.wsname{visibility:hidden}body::after{content:"${no}";position:fixed;left:8px;top:8px;z-index:99999;background:#c00;color:#fff;font:700 22px/34px sans-serif;width:34px;text-align:center;border-radius:17px}` });
  await page.mouse.move(1, 1);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/${String(no).padStart(2, "0")}_${name}.png` });
}
async function enter(page: Page, email: string, name: string, path: string): Promise<void> {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, name);
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible(LOAD);
  await page.goto(`/#/weiz/${path}`);
}

test("준비: 과목 넷(대수 · 기하 · 물리 · 화학)과 선생님 둘 · 학기에 이은 가상 시험", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly', 'scores_mock')`);
  S.owner = await token(request, "owner@test.kr");
  const area = (role: string) => ["class", "scores_weekly", "scores_mock"].map((a) => ({ workspace_id: "weiz", area: a, role }));
  await call(request, "userSave", { email: "mo1@test.kr", name: "가상물리샘", status: "approved", memberships: area("editor") });
  await call(request, "staffSave", { name: "가상물리샘", email: "mo1@test.kr" });
  await call(request, "staffSave", { name: "가상대수샘" });
  await call(request, "classSetup", { kind: "course", name: "가상 과목과정" });
  const course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: course, name: "가상 1학기", starts_on: "2026-11-01", ends_on: "2027-01-31" });
  for (const [name, category] of [["대수", "수학"], ["기하", "수학"], ["물리", "과학"], ["화학", "과학"]]) await call(request, "classSetup", { kind: "subject", course_id: course, name, category });
  for (const name of ["가상A반", "가상B반"]) await call(request, "classSetup", { kind: "class", course_id: course, name });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id;
  const sub = (n: string) => m.subjects.find((x: J) => x.name === n).id, st = (n: string) => m.staff.find((x: J) => x.name === n).id;
  for (const [h, name, who] of [[9, "대수", "가상대수샘"], [11, "물리", "가상물리샘"], [13, "화학", "가상대수샘"]] as [number, string, string][]) {
    await call(request, "sessionSave", { term_id: S.term, on_date: "2026-11-07", start_t: `${String(h).padStart(2, "0")}:00`, end_t: `${h + 2}:00`, week_label: "1주차",
      cells: m.classes.map((c: J) => ({ class_id: c.id, subject_id: sub(name), staff_id: st(who) })) });
  }
  const wk = (await call(request, "classTerm", { term_id: S.term })).weeks.find((x: J) => x.category === "과학" || x.label === "1주차");
  if (!(await call(request, "classTerm", { term_id: S.term })).weeks.some((x: J) => x.category === "과학")) await call(request, "weekSave", { term_id: S.term, category: "과학", label: wk.label });
  const ids: string[] = [];
  for (const name of ["가상학생가", "가상학생나", "가상학생다"]) ids.push((await call(request, "studentSave", { name })).id);
  S.aid = (await seedTermMock((a, b) => call(request, a, b), { term_id: S.term, school_year: 2026, round: 1, date: "2026-11-14", mathMax: 50, sciMax: 50, rows: ids.map((student_id, i) => ({ student_id, m: 30 + i, s: null })) })).aid;
});

test("과목 선생님: 물리 칸만 열리고 대수 칸은 잠김 · [삭제] 없음 · 저장 뒤 새로 고쳐도 남음 · 남의 칸이 섞인 붙여넣기는 거절", async ({ page, request }) => {
  await enter(page, "mo1@test.kr", "가상물리샘", `mock/${S.aid}/input`);
  const own = page.getByTestId("mock-own"), grid = page.getByRole("table", { name: "모의고사 성적" });
  await page.getByRole("tab", { name: "수학만" }).or(page.getByRole("link", { name: "수학만" })).first().click();
  await expect(own).toContainText("맡은 과목(물리) 칸만 고칠 수 있습니다.", LOAD);
  await expect(own, "내 칸이 없는 탭이면 어디 있는지").toContainText("내 칸은 [과학만] 탭에 있습니다");
  await page.getByRole("tab", { name: "전체", exact: true }).or(page.getByRole("link", { name: "전체", exact: true })).first().click();
  const alg = page.getByLabel("가상학생가 수학 1번"), phy = page.getByLabel("가상학생가 과학 1번");
  await expect(alg).toBeDisabled(LOAD);
  await expect(alg).toHaveValue("30");
  await expect(phy).toBeEnabled();
  await expect(own).not.toContainText("탭에 있습니다");
  await expect(grid.getByRole("button", { name: "응시자 삭제" })).toHaveCount(0);
  await expect(grid.locator("thead")).not.toContainText("삭제");
  await phy.fill("41");
  await phy.press("Tab");
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  await page.reload();
  await expect(phy).toHaveValue("41", LOAD);
  // 넓은 붙여넣기(물리 칸에서 시작하지만 학생 줄은 맞음) → 물리는 됨
  await page.getByLabel("가상학생나 과학 1번").evaluate((el) => { const d = new DataTransfer(); d.setData("text", "42\n43"); el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); });
  await expect(page.getByLabel("가상학생다 과학 1번")).toHaveValue("43", LOAD);
  await expect(alg, "붙여넣은 뒤에도 잠김").toBeDisabled();
  await shot(page, 1, "모의고사_물리선생님");
  // 되돌리기도 점수와 같은 칸만: 원장이 고친 대수 칸은 [되돌리기]가 없고 서버도 거절, 물리 칸은 됨
  const g = await call(request, "mockGet", { id: S.aid }), t = g.takers.find((x: J) => x.name === "가상학생가"), it = g.items.math[0].id;
  await call(request, "mockCell", { id: S.aid, attempt_id: t.id, item_id: it, value: 31, from: 30 });
  const tk = await token(request, "mo1@test.kr"), rows = (await call(request, "mockLog", { id: S.aid, v: 2, token: tk })).rows as J[];
  const alg1 = rows.find((r) => r.item_id === it && r.after === 31)!, phy1 = rows.find((r) => r.attempt_id === t.id && r.after === 41)!;
  expect([alg1.can_undo, phy1.can_undo], "남의 과목 칸은 되돌리기 표시 없음").toEqual([false, true]);
  await expect(call(request, "mockRevert", { id: S.aid, log_id: alg1.id, token: tk })).rejects.toThrow("맡은 과목(물리) 칸만");
  // 그 까닭이 창에도 보인다: 표 위 한 줄, 물리 줄에만 [되돌리기]
  await page.locator(".main").getByRole("button", { name: "바뀐 내역", exact: true }).click();
  const d = page.getByRole("dialog", { name: "바뀐 내역" }), line = (x: string) => d.locator("tbody tr", { hasText: "가상학생가" }).filter({ hasText: x });
  await expect(d.getByTestId("undo-why")).toHaveText("되돌리기는 맡은 과목의 점수만 할 수 있습니다. 다른 과목 점수는 그 과목 선생님이 되돌립니다.", LOAD);
  await expect(line("30 → 31").getByRole("button", { name: "되돌리기" })).toHaveCount(0);
  await expect(line("빈칸 → 41").getByRole("button", { name: "되돌리기" })).toBeVisible();
  await prPhoto(page, 0, "undo-why-mock"); await prPhoto(page, 0, "undo-why-mock-1280", 1280);
  await page.keyboard.press("Escape");
  expect((await call(request, "mockRevert", { id: S.aid, log_id: phy1.id, token: tk })).value).toBeNull();
});

test("관리(원장)는 전부 고치고 [삭제]도 그대로", async ({ page }) => {
  await enter(page, "owner@test.kr", "원장", `mock/${S.aid}/input?v=all`);
  await expect(page.getByLabel("가상학생가 수학 1번")).toBeEnabled(LOAD);
  await expect(page.getByLabel("가상학생가 과학 1번")).toBeEnabled();
  await expect(page.getByRole("button", { name: "가상학생가 응시자 삭제" })).toBeVisible();
  await expect(page.getByTestId("mock-own")).toHaveCount(0);
  await shot(page, 2, "모의고사_관리");
  await page.locator(".main").getByRole("button", { name: "바뀐 내역", exact: true }).click();
  const d = page.getByRole("dialog", { name: "바뀐 내역" });
  await expect(d.getByRole("button", { name: "되돌리기" }).first()).toBeVisible(LOAD);
  await expect(d.getByTestId("undo-why"), "전부 고치는 분께는 까닭 줄이 없음").toHaveCount(0);
});

test("진도(반별 보기): 남의 과목 칸은 처음부터 잠기고 머리에 담당 선생님", async ({ page }) => {
  await enter(page, "mo1@test.kr", "가상물리샘", `class/${S.term}/science`);
  await page.getByRole("combobox", { name: "보기", exact: true }).selectOption({ label: "반별 보기" });
  const grid = page.getByRole("table", { name: "과학 진도 표" });
  await expect(grid.locator("thead")).toContainText("담당 가상대수샘", LOAD);
  await expect(grid.locator("thead")).toContainText("담당 가상물리샘");
  const mine = page.getByLabel("1주차 물리", { exact: true });
  await expect(page.getByLabel("1주차 화학", { exact: true })).toHaveAttribute("readonly", "");
  await mine.fill("가상 1단원 힘");
  await mine.blur();
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  await page.reload();
  await page.getByRole("combobox", { name: "보기", exact: true }).selectOption({ label: "반별 보기" });
  await expect(mine).toHaveValue("가상 1단원 힘", LOAD);
  await shot(page, 3, "진도_물리선생님");
});
