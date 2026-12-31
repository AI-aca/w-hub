// 모의고사 › 성적 입력 › [점수 되돌리기]: 한 과목을 고른 시점으로. 두 분이 이어 고친 점수를 화면에서 끝까지(고르기 → 바뀌는 칸 → 되돌리기 → 새로 고침 → 다른 화면 → 다시 고치기).
// 자료는 모두 가상. 사진은 SHOTS_DIR 아래 mock_restore/.
import { mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(resetDb);
type J = Record<string, any>; // deno-lint-ignore no-explicit-any
const S: J = {}, LOAD = { timeout: 20_000 };
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/mock_restore`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
async function call(rq: APIRequestContext, token: string, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function token(rq: APIRequestContext, email: string): Promise<string> {
  const credential = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await call(rq, "", "login", { credential })).token;
}
async function shot(page: Page, name: string): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  await page.addStyleTag({ content: ".top .ws-switch,.top .chip.wsname{visibility:hidden}" });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/${name}.png` });
}
const cell = (p: Page, who: string, subj: string, no: number) => p.getByLabel(`${who} ${subj} ${no}번`);

test("준비: 입력 선생님 둘 · 가상 학생 셋 · 점수", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock'`);
  const o = await token(request, "owner@test.kr");
  for (const [k, name] of [["a", "가상일샘"], ["b", "가상이샘"]]) {
    await call(request, o, "userSave", { email: `rs-${k}@test.kr`, name, status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_mock", role: "editor" }] });
  }
  const ids: string[] = [];
  for (const n of ["가상하나", "가상두리", "가상세찬"]) ids.push((await call(request, o, "studentSave", { name: n })).id);
  S.e = (await call(request, o, "mockCreate", { school_year: 2026, round: 1, title: "가상 되돌리기 모의" })).id;
  const g = await call(request, o, "mockGet", { id: S.e });
  await call(request, o, "mockConfigSave", { id: S.e, ver: g.exam.ver, revs: g.exam.revs, school_year: 2026, round: 1, title: g.exam.title, date: "2026-11-07", conv: g.exam.conv, memo: "", areas: g.exam.areas,
    in_mock_total: true, cutoffs: g.cutoffs, items: { math: [1, 2, 3].map((n) => ({ no: String(n), area: g.exam.areas.math[0], max: 10 })), sci: [1, 2].map((n) => ({ no: String(n), area: g.exam.areas.sci[0], max: 10 })) } });
  await call(request, o, "mockTakerAdd", { id: S.e, student_ids: ids });
  const h = await call(request, o, "mockGet", { id: S.e }), A = await token(request, "rs-a@test.kr"), B = await token(request, "rs-b@test.kr");
  const at = (n: string) => h.takers.find((t: J) => t.name === n).id, m = h.items.math.map((x: J) => x.id), s = h.items.sci.map((x: J) => x.id);
  const put = (t: string, who: string, it: number, value: unknown, from: unknown) => call(request, t, "mockCell", { id: S.e, attempt_id: at(who), item_id: it, value, from });
  for (const [i, n] of ["가상하나", "가상두리", "가상세찬"].entries()) { for (const [k, it] of m.entries()) await put(A, n, it, i + k + 4, null); await put(A, n, s[0], 5, null); }
  // 그 뒤 다른 분이: 하나의 수학 1번을 고치고 2번을 비우고, 과학도 고치고, 세찬을 응시자에서 삭제
  await put(B, "가상하나", m[0], 9, 4); await put(B, "가상하나", m[1], "", 5); await put(B, "가상하나", s[0], 8, 5);
  const t = (await call(request, B, "mockGet", { id: S.e })).takers.find((x: J) => x.name === "가상세찬");
  await call(request, B, "mockTakerDelete", { id: S.e, attempt_id: t.id, ver: t.ver });
});

test("고른 시점으로 되돌리기: 다른 분이 넣은 칸을 먼저 알리고, 과학은 그대로, 삭제한 응시자도 돌아옴", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "rs-a@test.kr", "가상일샘");
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible(LOAD);
  await page.goto(`/#/weiz/mock/${S.e}/input?v=all`);
  await expect(cell(page, "가상하나", "수학", 1)).toHaveValue("9", LOAD);
  await shot(page, "1_되돌리기_전");
  const open = page.getByRole("button", { name: "점수 한꺼번에 되돌리기", exact: true }), dlg = page.getByRole("dialog", { name: "점수 한꺼번에 되돌리기" });
  await open.click();
  const rows = dlg.getByRole("table", { name: "되돌아갈 때" }).locator("tbody tr");
  await expect(rows).toHaveCount(3, LOAD);
  await expect(rows.nth(0)).toContainText("가상이샘"); await expect(rows.nth(0)).toContainText("지금 상태");
  await expect(rows.nth(1)).toContainText("점수 6칸"); // 가상세찬 칸(3칸)은 응시자가 삭제되어 세지 않음
  await shot(page, "2_시점_고르기");
  await rows.nth(1).getByRole("button", { name: "이때 점수로 되돌리기" }).click();
  await expect(dlg).toContainText("수학 점수 2칸이 바뀝니다.", LOAD);
  await expect(dlg.getByTestId("restore-others")).toContainText("2칸이 덮입니다");
  await expect(dlg).toContainText("가상세찬");
  await shot(page, "3_바뀌는_칸");
  // 닫으면 아무것도 바뀌지 않음
  await dlg.getByRole("button", { name: "닫기", exact: true }).last().click();
  await expect(cell(page, "가상하나", "수학", 1)).toHaveValue("9");
  await open.click();
  await rows.nth(1).getByRole("button", { name: "이때 점수로 되돌리기" }).click();
  await dlg.getByRole("button", { name: "되돌리기", exact: true }).click();
  await expect(page.locator("#toasts")).toContainText("수학 점수 2칸을 되돌렸습니다", LOAD);
  await expect(dlg).toBeHidden();
  const now = async () => {
    await expect(cell(page, "가상하나", "수학", 1)).toHaveValue("4", LOAD);
    await expect(cell(page, "가상하나", "수학", 2)).toHaveValue("5");
    await expect(cell(page, "가상하나", "과학", 1)).toHaveValue("8"); // 다른 과목은 그대로
    await expect(cell(page, "가상두리", "수학", 3)).toHaveValue("7");
    await expect(cell(page, "가상세찬", "수학", 1)).toHaveValue("6");
    await expect(cell(page, "가상세찬", "과학", 1)).toHaveValue("5");
  };
  await now();
  await page.waitForTimeout(6000); // 5초 확인이 한 번 지난 뒤에도
  await expect(page.getByText("다른 분이 입력한 내용을 반영했습니다"), "내가 되돌린 것을 다른 분이 한 일로 알리지 않음").toHaveCount(0);
  await shot(page, "4_되돌린_뒤");
  await page.reload();
  await now();
  // 다른 화면에 다녀와도, 다시 고쳐도
  await page.getByRole("navigation", { name: "모의고사 화면" }).getByRole("link", { name: "종합성적", exact: true }).click();
  await expect(page.locator("main")).toContainText("가상세찬", LOAD);
  await page.getByRole("navigation", { name: "모의고사 화면" }).getByRole("link", { name: "성적 입력", exact: true }).click();
  await now();
  const c = cell(page, "가상하나", "수학", 1);
  await c.fill("6"); await c.press("Tab");
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  await page.reload();
  await expect(c).toHaveValue("6", LOAD);
  // 칸 되돌리기([바뀐 내역])는 그대로
  await page.getByRole("button", { name: "바뀐 내역", exact: true }).click();
  const dr = page.locator("dialog.drawer[open]");
  await dr.locator("tbody tr", { hasText: "4 → 6" }).getByRole("button", { name: "되돌리기" }).click(LOAD);
  await page.locator("dialog[open]").last().getByRole("button", { name: "되돌리기", exact: true }).click();
  await expect(page.locator("#toasts")).toContainText("되돌렸습니다");
  await page.reload();
  await expect(c).toHaveValue("4", LOAD);
});

test("확인 창을 보는 사이 다른 분이 그 칸을 바꾸면 되돌리지 않고 다시 보여 줌", async ({ page, request }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "rs-a@test.kr", "가상일샘");
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible(LOAD);
  await page.goto(`/#/weiz/mock/${S.e}/input`);
  await page.getByRole("button", { name: "점수 한꺼번에 되돌리기", exact: true }).click(LOAD);
  const dlg = page.getByRole("dialog", { name: "점수 한꺼번에 되돌리기" });
  await dlg.getByRole("row", { name: /맨 처음/ }).getByRole("button", { name: "이때 점수로 되돌리기" }).click(LOAD);
  await expect(dlg).toContainText("점수", LOAD);
  await expect(dlg.getByRole("table", { name: "바뀌는 칸" })).toBeVisible(LOAD);
  const B = await token(request, "rs-b@test.kr"), g = await call(request, B, "mockGet", { id: S.e }), t = g.takers.find((x: J) => x.name === "가상두리");
  await call(request, B, "mockCell", { id: S.e, attempt_id: t.id, item_id: g.items.math[0].id, value: 10, from: t.m[0] });
  await dlg.getByRole("button", { name: "되돌리기", exact: true }).click();
  await expect(dlg.getByRole("alert")).toContainText("그사이 점수가 바뀌어 되돌리지 않았습니다", LOAD);
  await expect(dlg.getByRole("row", { name: /^가상두리 .*1번/ })).toContainText("10 → 빈칸");
  await shot(page, "5_그사이_바뀜");
});

test("삭제한 문항 되살리기: 어디에 몇 번으로 들어가는지 보이고, 점수·만점·합계가 삭제하기 전과 같음 · 바뀐 문항 설정은 고를 때만", async ({ page, request }) => {
  const o = await token(request, "owner@test.kr"), A = await token(request, "rs-a@test.kr"), B = await token(request, "rs-b@test.kr");
  const e = (await call(request, o, "mockCreate", { school_year: 2027, round: 1, title: "가상 문항 되살리기" })).id;
  const area = (await call(request, o, "mockGet", { id: e })).exam.areas.math[0];
  const m = (await call(request, o, "mockItemAdd", { id: e, subject: "math", items: [1, 2, 3].map((n) => ({ no: String(n), area, max: 10 })) })).items.map((x: J) => x.id);
  const st = (await call(request, o, "mockGet", { id: S.e })).takers.filter((t: J) => ["가상하나", "가상두리"].includes(t.name)).map((t: J) => t.student_id);
  await call(request, o, "mockTakerAdd", { id: e, student_ids: st });
  const h = await call(request, o, "mockGet", { id: e }), at = (n: string) => h.takers.find((t: J) => t.name === n).id;
  const put = (t: string, who: string, it: number, value: unknown, from: unknown) => call(request, t, "mockCell", { id: e, attempt_id: at(who), item_id: it, value, from });
  for (const [i, n] of ["가상하나", "가상두리"].entries()) for (const [k, it] of m.entries()) await put(A, n, it, i + k + 4, null);
  await put(B, "가상하나", m[1], 9, 5); // 삭제하기 바로 앞에 고친 점수
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "rs-a@test.kr", "가상일샘");
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible(LOAD);
  /** 종합성적 표의 글(학생마다 합계·석차)과 모의고사 설정의 환산 만점 줄 */
  const seen = async (): Promise<string[]> => {
    await page.goto(`/#/weiz/mock/${e}/total`);
    const row = page.locator("main tbody tr", { hasText: "가상하나" }).first();
    await expect(row).toBeVisible(LOAD);
    await expect(page.locator("main tbody").getByText("…", { exact: true })).toHaveCount(0, LOAD); // 반 칸은 표보다 늦게 채워진다
    const rows = await page.locator("main tbody tr", { hasText: "가상" }).allInnerTexts();
    await page.goto(`/#/weiz/mock/${e}/settings`);
    const line = page.getByText(/환산 만점: 수학/).first();
    await expect(line).toBeVisible(LOAD);
    return [...rows, await line.innerText()];
  };
  const was = await seen();
  // 다른 분이 2번 문항을 삭제하고, 3번을 2번으로 고치고, 배점을 20으로
  await call(request, B, "mockItemDelete", { id: e, item_id: m[1], confirm: true });
  await call(request, B, "mockItemCell", { id: e, item_id: m[2], field: "no", value: "2", from: "3" });
  await call(request, B, "mockItemCell", { id: e, item_id: m[2], field: "max", value: 20, from: 10 });
  await page.goto(`/#/weiz/mock/${e}/input`);
  await page.reload();
  await expect(cell(page, "가상하나", "수학", 2)).toHaveValue("6", LOAD);
  await expect(cell(page, "가상하나", "수학", 3)).toHaveCount(0);
  await shot(page, "6_문항_삭제한_뒤");
  const dlg = page.getByRole("dialog", { name: "점수 한꺼번에 되돌리기" });
  await page.getByRole("button", { name: "점수 한꺼번에 되돌리기", exact: true }).click();
  const rows = dlg.getByRole("table", { name: "되돌아갈 때" }).locator("tbody tr");
  await expect(rows.nth(0)).toContainText("문항 1개 삭제", LOAD);
  await shot(page, "7_시점에_문항_삭제");
  await rows.nth(1).getByRole("button", { name: "이때 점수로 되돌리기" }).click();
  await expect(dlg).toContainText("그 뒤 삭제한 문항 1개를 점수와 함께 다시 넣습니다.", LOAD);
  await expect(dlg).toContainText("수학 만점은 30점에서 40점이 됩니다.");
  const it = dlg.getByRole("table", { name: "다시 넣는 문항" }).locator("tbody tr");
  await expect(it).toContainText(/2번\s*번호 겹침/); await expect(it).toContainText("1번 다음"); await expect(it).toContainText("2칸 · 고른 때의 점수");
  await expect(dlg.getByTestId("restore-setup")).toContainText("2번 문항번호 2 → 3 / 2번 배점 20 → 10");
  await shot(page, "8_다시_넣는_문항");
  await dlg.getByRole("checkbox", { name: /그 뒤 바뀐 문항 설정 2칸도 되돌리기/ }).check();
  await expect(dlg.getByText("번호 겹침")).toHaveCount(0, LOAD);
  await expect(it).toContainText("1번 다음", LOAD);
  await shot(page, "9_설정도_고름");
  await dlg.getByRole("button", { name: "되돌리기", exact: true }).click();
  await expect(page.locator("#toasts")).toContainText("문항 1개를 다시 넣었습니다. 문항 설정 2칸을 되돌렸습니다.", LOAD);
  for (let i = 0; i < 2; i++) { // 바로, 그리고 새로 고친 뒤에도
    for (const [n, v] of [[1, "4"], [2, "9"], [3, "6"]] as [number, string][]) await expect(cell(page, "가상하나", "수학", n)).toHaveValue(v, LOAD);
    if (!i) { await shot(page, "10_되살린_뒤"); await page.reload(); }
  }
  expect(await seen(), "합계·석차·환산 만점이 삭제하기 전과 같음").toEqual(was);
});
