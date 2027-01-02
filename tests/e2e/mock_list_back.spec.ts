// 모의고사를 떠났다 오거나 그 안에서 화면을 옮기면 시험 목록(왼쪽 · 시험 고르는 칸 · [시험 목록] 표)을 뒤에서 새로 받는다(할 일 목록 126번).
//   전에는 한 번만 받아, 다른 분이 새로 만든 시험 · 고친 이름 · 응시 수가 새로 고칠 때까지 안 보였다. 보던 시험 · 보이던 줄 · 창에 쓰던 글은 그대로 둔다. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdNext } from "./hold_kit";
import { API } from "./urls";
import { mockSchoolYear } from "../../web/src/shared/core/year_pick";

test.describe.configure({ mode: "default", timeout: 120_000 });
const WS = "weiz", S: J = {}, LOAD = { timeout: 30_000 }, OWNER = "owner@test.kr", Y = mockSchoolYear(), shot = shooter("mock_list_back");
let call: (a: string, b?: J) => Promise<J>;
test.beforeEach(async ({ request, page }) => {
  resetDb(); execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", "update core.workspace_areas set ready = true"], { stdio: "inherit" });
  const tk = await token(request, OWNER, "가상원장"); call = (a, b = {}) => apiCall(request, a, b, tk, WS);
  const ce = ((await call("me")).centers as J[]).find((x) => x.workspace_id === WS)!;
  S.ids = []; for (const n of ["가상목록하나", "가상목록두리"]) S.ids.push((await call("studentSave", { name: n, center_id: ce.id, school_name: "가상갑중" })).id);
  S.e = []; for (const r of [1, 2]) { const id = (await call("mockCreate", { school_year: Y, round: r, title: `가상 시험 ${r}` })).id; S.e.push(id); await call("mockItemAdd", { id, subject: "math", items: [{ no: "1", area: "대수", max: 10 }] }); await call("mockTakerAdd", { id, student_ids: [S.ids[0]] }); }
  await page.setViewportSize({ width: 1707, height: 897 });
});
const exam = (p: Page) => p.getByLabel("시험", { exact: true }), line = (p: Page, t: string) => p.locator(".content tbody tr", { hasText: t });
const top = async (p: Page, name: string) => { const a = p.getByRole("navigation", { name: "메뉴" }).getByRole("link", { name, exact: true }); await a.click(); await expect(a).toHaveAttribute("aria-current", "page"); };
const side = (p: Page, name: string) => p.getByRole("navigation", { name: "모의고사 화면" }).getByRole("link", { name, exact: true }).click();
/** 다른 분이: 1차 이름을 고치고 응시자를 더하고, 새 차수를 만듦 */
async function others(round: number, title: string): Promise<void> {
  const g = await call("mockGet", { id: S.e[0] }); await call("mockExamCell", { id: S.e[0], field: "title", value: title, from: g.exam.title });
  if (g.takers.length < 2) await call("mockTakerAdd", { id: S.e[0], student_ids: [S.ids[1]] });
  await call("mockCreate", { school_year: Y, round, title: `가상 새 시험 ${round}` });
}

test("다른 메뉴에 다녀오면 고르는 칸에 새 시험 · 새 이름 · 새 응시 수. 보던 시험은 그대로이고 받는 동안에도 비지 않음", async ({ page: p }) => {
  await openAs(p, OWNER, `/#/${WS}/mock/${S.e[1]}/input`, 45_000); await expect(exam(p)).toHaveValue(String(S.e[1]), LOAD); await expect(exam(p).locator("option")).toHaveText(["1차 · 가상 시험 1 · 1명", "2차 · 가상 시험 2 · 1명"]);
  await top(p, "학생"); await others(3, "가상 고친 이름"); const h = await holdNext(p, "mockList");
  await p.goBack(); await expect.poll(h.held, "돌아오면 새로 받음").toBe(true); await expect(exam(p).locator("option")).toHaveCount(2); await expect(p.getByRole("table", { name: "모의고사 성적" })).toBeVisible(); h.free();
  await expect(exam(p).locator("option")).toHaveText(["1차 · 가상 고친 이름 · 2명", "2차 · 가상 시험 2 · 1명", "3차 · 가상 새 시험 3 · 0명"], LOAD); await expect(exam(p)).toHaveValue(String(S.e[1])); await shot(p, "1_고르는칸");
});

test("모의고사 안에서 [시험 목록]으로 옮겨도 새로 받음. 새 시험 창이 열려 있는 동안은 뒤 표와 쓰던 글이 그대로이고 닫으면 바뀜", async ({ page: p }) => {
  await openAs(p, OWNER, `/#/${WS}/mock/${S.e[1]}/input`, 45_000); await expect(exam(p)).toBeVisible(LOAD); await others(3, "가상 고친 이름"); const h = await holdNext(p, "mockList");
  await side(p, "시험 목록"); await expect.poll(h.held).toBe(true); await expect(line(p, "가상 시험 1")).toHaveCount(1);
  await p.getByRole("button", { name: "+ 새 시험 만들기" }).click(); const d = p.getByRole("dialog", { name: "새 시험 만들기" }), name = d.getByLabel("시험 이름"); await name.fill("가상 쓰던 이름"); h.free(); await p.waitForTimeout(1200);
  await expect(name).toHaveValue("가상 쓰던 이름"); await expect(line(p, "가상 시험 1"), "창이 열린 동안").toHaveCount(1); await d.getByRole("button", { name: "취소" }).click(); await p.getByRole("button", { name: "버리고 닫기" }).click(); await expect(d).toHaveCount(0);
  await expect(line(p, "가상 고친 이름")).toContainText("2명", LOAD); await expect(line(p, "가상 새 시험 3")).toHaveCount(1); await shot(p, "2_시험목록");
});

test("늦은 목록 답이 그사이 내가 만든 시험을 지우지 않음", async ({ page: p }) => {
  await openAs(p, OWNER, `/#/${WS}/mock/${S.e[1]}/input`, 45_000); await expect(exam(p)).toBeVisible(LOAD); await top(p, "학생"); const h = await holdNext(p, "mockList"); await p.goBack(); await expect.poll(h.held).toBe(true);
  await p.getByRole("button", { name: "+ 새 시험 만들기" }).click(); const d = p.getByRole("dialog", { name: "새 시험 만들기" }); await d.getByLabel("시험 이름").fill("가상 내 시험"); await d.getByRole("button", { name: "만들기", exact: true }).click(); await expect(d).toHaveCount(0);
  const mine = exam(p).locator("option", { hasText: "3차 · 가상 내 시험" }); await expect(mine).toHaveCount(1, LOAD); const at = p.url(); h.free(); await p.waitForTimeout(1500); await expect(mine).toHaveCount(1); expect(p.url(), "만든 시험의 화면 그대로").toBe(at);
});

test("목록을 처음 받는 사이 화면을 여러 번 다시 그려도(주소의 조건이 바뀜) 답이 오면 바로 열리고, 목록을 거듭 받지 않음", async ({ page: p }) => {
  await openAs(p, OWNER, `/#/${WS}/students`, 45_000); const go = (q: string) => p.evaluate((h) => { location.hash = h; }, `#/${WS}/mock/${S.e[1]}/input${q}`);
  let open = () => {}, n = 0; const gate = new Promise<void>((ok) => { open = ok; });
  await p.route(API, async (r) => { if ((r.request().postDataJSON() as J | null)?.action !== "mockList") return r.fallback(); n++; await gate; return r.fallback(); });
  await go(""); await expect.poll(() => n).toBeGreaterThan(0); const before = n;
  for (const q of ["?p=1", "?p=2", "?p=1"]) { await go(q); await p.waitForTimeout(150); }
  open(); await expect(exam(p)).toHaveValue(String(S.e[1]), { timeout: 10_000 }); await p.waitForTimeout(1500); expect(n - before, "다시 그린 만큼만(세 번까지)").toBeLessThanOrEqual(3);
});

const drop = async (id: number) => { const g = await call("mockGet", { id }); await call("mockDelete", { id, ver: g.exam.ver, takers: g.takers.length }); };
const gone = (p: Page) => p.getByTestId("exam-gone");
for (const [tab, ko] of [["input", "성적 입력"], ["total", "종합성적"], ["settings", "모의고사 설정"]] as const) test(`${ko}: 보던 시험을 그사이 다른 분이 삭제: 다른 시험을 열지 않고 없다고 알리며 머묾. 다시 고르면 열림`, async ({ page: p }) => {
  await openAs(p, OWNER, `/#/${WS}/mock/${S.e[1]}/${tab}`, 45_000); await expect(exam(p)).toHaveValue(String(S.e[1]), LOAD); await expect(p.locator(".loading")).toHaveCount(0, LOAD); await top(p, "학생"); await drop(S.e[1]);
  await p.goBack(); await expect(gone(p)).toContainText("없는 시험입니다. 보던 시험(2차 · 가상 시험 2)이 삭제되었거나 목록에 없습니다. 다시 골라 주세요.", LOAD); await p.waitForTimeout(1500); await expect(gone(p)).toBeVisible();
  expect(p.url(), "주소도 그대로").toContain(`/mock/${S.e[1]}/${tab}`); await expect(exam(p).locator("option:checked")).toHaveText("시험 고르기"); await expect(p.locator(".content input, .content table")).toHaveCount(0); await expect(p.locator("#toasts")).not.toContainText("삭제되어"); await shot(p, `3_삭제됨_${tab}`);
  await exam(p).selectOption(String(S.e[0])); await expect(gone(p)).toHaveCount(0, LOAD); await expect(exam(p)).toHaveValue(String(S.e[0])); await expect(p.locator(".content table").first()).toBeVisible(LOAD); expect(p.url()).toContain(`/mock/${S.e[0]}/${tab}`);
});

test("시험 목록을 보는 동안 주소의 시험이 삭제: 목록은 그대로 열리고 알림 글로 알림", async ({ page: p }) => {
  await openAs(p, OWNER, `/#/${WS}/mock/${S.e[1]}/manage`, 45_000); await expect(line(p, "가상 시험 2")).toHaveCount(1, LOAD); await top(p, "학생"); await drop(S.e[1]);
  await p.goBack(); await expect(p.locator("#toasts")).toContainText("2차 · 가상 시험 2 시험이 그사이 삭제되어 목록에서 빠졌습니다", LOAD); await expect(line(p, "가상 시험 2")).toHaveCount(0); await expect(line(p, "가상 시험 1")).toHaveCount(1);
});

test("두 시험 합산: 고른 견줄 시험을 그사이 다른 분이 삭제: 다른 시험과 합치지 않고 알림. 다시 고르면 셈", async ({ page: p }) => {
  const id = (await call("mockCreate", { school_year: Y, round: 3, title: "가상 시험 3" })).id; await call("mockItemAdd", { id, subject: "math", items: [{ no: "1", area: "대수", max: 10 }] }); await call("mockTakerAdd", { id, student_ids: [S.ids[0]] });
  const pick = p.getByLabel("함께 볼 시험", { exact: true }), sum = p.getByRole("table", { name: "두 시험 합산 · 비교" });
  await openAs(p, OWNER, `/#/${WS}/mock/${id}/total?w=sum&b=${S.e[0]}`, 45_000); await expect(pick).toHaveValue(String(S.e[0]), LOAD); await expect(sum).toBeVisible(LOAD); await top(p, "학생"); await drop(S.e[0]);
  await p.goBack(); await expect(p.getByTestId("pair-gone")).toContainText("함께 보던 시험(1차 · 가상 시험 1)이 삭제되었거나 목록에 없습니다", LOAD); await expect(pick.locator("option:checked")).toHaveText("시험 고르기"); await expect(sum).toHaveCount(0); await shot(p, "4_견줄시험삭제");
  await pick.selectOption(String(S.e[1])); await expect(sum).toBeVisible(LOAD); await expect(p.getByTestId("pair-gone")).toHaveCount(0);
});

for (const hand of [true, false]) test(`성적 추이: ${hand ? "골라" : "고르지 않고"} 보던 학생이 그사이 응시자에서 빠짐: 다른 학생으로 넘어가지 않고 알림. 다시 고르면 보임`, async ({ page: p }) => {
  for (const id of S.e) { const g = await call("mockGet", { id }); if (g.takers.length < 2) await call("mockTakerAdd", { id, student_ids: [S.ids[1]] }); }
  const who = p.getByLabel("학생", { exact: true }); await openAs(p, OWNER, `/#/${WS}/mock/${S.e[0]}/trend`, 45_000); await expect(who.locator("option")).toHaveCount(2, LOAD);
  if (hand) await who.selectOption({ index: 1 }); const was = await who.inputValue(), other = S.ids.find((x: string) => x !== was), name = (await who.locator("option:checked").innerText()).trim(); await expect(p.locator(".content table")).toBeVisible(LOAD); await top(p, "학생");
  for (const id of S.e) { const g = await call("mockGet", { id }); await call("mockTakerDelete", { id, attempt_id: (g.takers as J[]).find((x) => x.student_id === was)!.id }); }
  await p.goBack(); await expect(p.getByTestId("stu-gone")).toContainText(`보던 학생(${name})이 삭제되었거나`, LOAD); await expect(who.locator("option:checked")).toHaveText("학생 고르기"); await expect(p.locator(".content table")).toHaveCount(0); await shot(p, `5_추이학생_${hand ? "고름" : "첫학생"}`);
  await who.selectOption(other); await expect(p.getByTestId("stu-gone")).toHaveCount(0); await expect(p.locator(".content table")).toBeVisible(LOAD);
});

test("목록을 못 받으면 보이던 목록을 그대로 둠", async ({ page: p }) => {
  await openAs(p, OWNER, `/#/${WS}/mock/${S.e[1]}/manage`, 45_000); await expect(line(p, "가상 시험 1")).toHaveCount(1, LOAD); await top(p, "학생"); let n = 0;
  await p.route("**/api", (r) => ((r.request().postDataJSON() as J | null)?.action === "mockList" ? (n++, r.fulfill({ status: 500, json: { ok: false, error: "가상 실패" } })) : r.fallback()));
  await p.goBack(); await expect.poll(() => n).toBeGreaterThan(0); await p.waitForTimeout(800); await expect(line(p, "가상 시험 1")).toHaveCount(1); await expect(line(p, "가상 시험 2")).toHaveCount(1);
});

for (const tab of ["input", "report"]) test(`삭제된 시험을 주소로 바로 엶(${tab === "input" ? "성적 입력" : "성적표"}): 첫 시험이 열리지 않고 없다고 알림(틀423)`, async ({ page: p }) => {
  await drop(S.e[0]); await openAs(p, OWNER, `/#/${WS}/mock/${S.e[0]}/${tab}`, 45_000); await expect(gone(p)).toContainText("없는 시험입니다.", LOAD); await p.waitForTimeout(1000); await expect(gone(p)).toBeVisible();
  expect(p.url()).toContain(`/mock/${S.e[0]}/${tab}`); await expect(p.locator(".content input, .content table")).toHaveCount(0); await shot(p, `6_주소로엶_${tab}`);
  await exam(p).selectOption(String(S.e[1])); await expect(gone(p)).toHaveCount(0, LOAD); await expect(p.locator(".content table").first()).toBeVisible(LOAD);
});
