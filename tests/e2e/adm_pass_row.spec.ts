// 지원 · 합격 표: 앞 학생의 합불 저장을 기다리는 사이 다음 학생의 합불 칸을 열어 두면, 답이 와서 줄이 빠지거나 차례가 바뀌어도 열어 둔 칸은 그 학생 것이고 고른 결과도 그 학생에게 저장된다.
//   거른 채 고른 줄은 조건을 바꿀 때까지 그 자리에 남는다 — 저장되자마자 빠지면 다음 학생이 같은 자리로 올라와, 이어서 누른 것이 다른 학생의 결과를 바꿨다(틀313).
//   전에는 공용 표가 줄을 몇 번째인지로 그려, 열어 둔 칸이 다른 학생 것이 되고 그 학생에게 저장됐다. 두 작업공간 · 세 길(결과 안 넣은 학생 · 최종 합격 되돌리기 · 합불 칸 머리로 차례를 바꿔 둠). 자료는 모두 가상.
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API } from "./urls";

const expect = base.configure({ timeout: 20_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("adm_pass_row");
const KIDS = ["가상줄가", "가상줄나", "가상줄다", "가상줄라"] as const;
const WS = { weiz: { name: "작업공간 A", last: "과학고 최종 합불", head: "최종", chip: "sf" }, yonsei: { name: "작업공간 B", last: "최종 합격 합불", head: "최종 합격", chip: "pf" } } as const;
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });

test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  await db`update core.workspace_areas set ready = true where area in ('admission', 'students')`;
  const rq = S.rq = await rqNew.newContext(), tk = await token(rq, OWNER, "원장");
  for (const ws of Object.keys(WS)) for (const n of KIDS) {
    const id = (await apiCall(rq, "studentSave", { name: n, school_name: "가상중학교" }, tk, ws)).id;
    await apiCall(rq, "studentTrackSave", { student_id: id, school_year: 2028 }, tk, ws);
    const t = (await db`select id::int as id from people.student_tracks where student_id = ${id}`)[0].id;
    S[`${ws} ${n}`] = t; S[t] = n;
    await db`insert into admission.profiles (track_id) values (${t}) on conflict (track_id) do nothing`;
    await db`insert into admission.targets (track_id, school_name) values (${t}, ${ws === "weiz" ? "가상줄과학고" : "가상줄국제고"})`;
  }
});
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });

type Ws = keyof typeof WS;
/** 네 학생의 최종을 모두 v 로(앞 시험의 결과를 지움) */
const start = (ws: Ws, v: string) => db`update admission.profiles set result_1st = ${v}, result_2nd = ${v}, result_final = ${v} where track_id in ${db(KIDS.map((n) => S[`${ws} ${n}`] as number))}`;
const finals = async (ws: Ws) => Object.fromEntries((await db`select track_id::int as t, result_final as v from admission.profiles where track_id in ${db(KIDS.map((n) => S[`${ws} ${n}`] as number))}`).map((r) => [S[r.t], r.v]));
/** first 의 최종을 v1 로 고르고, 그 답이 오기 전에 가상줄나의 칸을 누름 → 답이 옴 → 연 칸에서 자판으로 v2 를 고름 */
async function pickWhileOpen(page: Page, ws: Ws, first: string, v1: string, keys: string[], v2: string, moved: () => Promise<unknown>, name: string): Promise<void> {
  const cell = (n: string) => page.getByLabel(`${n} ${WS[ws].last}`, { exact: true }), sent: J[] = [];
  let free = () => {}; const gate = new Promise<void>((ok) => { free = ok; });
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON() as J | null;
    if (b?.action !== "admPassSave") return r.fallback();
    sent.push(b); if (sent.length === 1) await gate;
    return r.fallback();
  });
  await cell(first).selectOption(v1);
  await expect.poll(() => sent.length, "첫 학생의 저장이 나감").toBe(1);
  await cell("가상줄나").click(); // 목록이 펼쳐짐
  await shot(page, `${name}_1_연채로기다림`);
  free();
  await moved();
  await expect.soft(page.locator("select.pass:focus"), "열어 둔 칸은 그대로 가상줄나의 것").toHaveAttribute("aria-label", `가상줄나 ${WS[ws].last}`);
  for (const k of keys) await page.keyboard.press(k);
  await expect.poll(() => sent.length, "고른 값이 저장으로 나감").toBe(2);
  await page.waitForTimeout(800);
  await shot(page, `${name}_2_고른뒤`);
  expect.soft([S[sent[1].track_id], sent[1].value], "고른 결과가 가는 학생").toEqual(["가상줄나", v2]);
}

for (const ws of Object.keys(WS) as Ws[]) {
  const W = WS[ws], row = (page: Page, n: string) => page.locator(".adm-list tbody tr").filter({ hasText: n });
  const rows = (page: Page) => page.locator(".adm-list tbody tr"), stay = (page: Page) => page.getByTestId("adm-stay");
  const names = (page: Page) => rows(page).evaluateAll((l) => l.map((x) => /가상줄[가-라]/.exec(x.textContent ?? "")?.[0]));
  const open = async (page: Page, q: string) => { await openAs(page, OWNER, `/#/${ws}/apply${q}`, 60_000); if (ws === "weiz") await expect(page.getByRole("tab", { name: "과학고" })).toHaveAttribute("aria-selected", "true"); };

  test(`${W.name} 결과 안 넣은 학생(홈 할 일이 여는 목록)에서 첫 학생의 답이 와도 연 칸은 둘째 학생`, async ({ page }) => {
    await start(ws, "");
    await open(page, "?f=nr");
    await expect(page.locator(".adm-list tbody tr")).toHaveCount(4);
    await pickWhileOpen(page, ws, "가상줄가", "합", ["ArrowDown", "ArrowDown", "Enter"], "불", () => expect(stay(page)).toContainText("1명"), `${ws}_안넣은`);
    await expect.poll(() => finals(ws)).toEqual({ 가상줄가: "합", 가상줄나: "불", 가상줄다: "", 가상줄라: "" });
  });
  test(`${W.name} 최종 합격으로 거른 채 되돌리기: 첫 학생의 답이 와도 연 칸은 둘째 학생`, async ({ page }) => {
    await start(ws, "합");
    await open(page, `?f=${W.chip}`);
    await expect(page.locator(".adm-list tbody tr")).toHaveCount(4);
    await pickWhileOpen(page, ws, "가상줄가", "대기", ["ArrowDown", "Enter"], "불", () => expect(stay(page)).toContainText("1명"), `${ws}_되돌리기`);
    await expect.poll(() => finals(ws)).toEqual({ 가상줄가: "대기", 가상줄나: "불", 가상줄다: "합", 가상줄라: "합" });
  });
  for (const [q, from, to] of [["nr", "", "합"], [W.chip, "합", "불"]] as const)
    test(`${W.name} 거른 채(${q === "nr" ? "결과 안 넣은 학생" : "최종 합격"}) 첫 줄의 결과를 고르고 이어서 둘째 줄: 줄이 올라오지 않아 둘째 학생에게 감 · 조건을 바꿨다 돌아오면 빠짐`, async ({ page }) => {
      await start(ws, from); await open(page, `?f=${q}`); await expect(rows(page)).toHaveCount(4); const was = await names(page), pick = (i: number) => rows(page).nth(i).getByLabel(new RegExp(`${W.last}$`));
      const saved = () => page.waitForResponse((r) => r.request().postData()?.includes('"admPassSave"') === true);
      const one = saved(); await pick(0).selectOption(to); await one; await page.waitForTimeout(600); await shot(page, `${ws}_${q}_3_첫줄_고른뒤`);
      const two = saved(); await pick(1).selectOption(to); await two; await page.waitForTimeout(600); expect(await names(page), "줄의 차례가 그대로").toEqual(was); await expect(stay(page)).toContainText("2명");
      await expect.poll(() => finals(ws), "첫째 · 둘째 학생만 바뀜").toEqual(Object.fromEntries(was.map((n, i) => [n, i < 2 ? to : from])));
      const chip = (k: string) => page.locator(`.qchips [data-chip="${k}"]`);
      await chip("all").click(); await expect(stay(page)).toHaveCount(0); await expect(rows(page)).toHaveCount(4); await chip(q).click(); await expect(rows(page)).toHaveCount(2); expect(await names(page)).toEqual(was.slice(2)); await shot(page, `${ws}_${q}_4_돌아온뒤`);
    });
  test(`${W.name} 합불 칸 머리로 차례를 바꿔 둠: 줄의 차례가 바뀌어도 연 칸은 그 학생`, async ({ page }) => {
    await start(ws, "");
    await open(page, "");
    await page.locator(".adm-list thead th").filter({ hasText: new RegExp(`^${W.head}$`) }).click();
    await expect(row(page, "가상줄").first()).toContainText("가상줄가");
    await pickWhileOpen(page, ws, "가상줄가", "불", ["ArrowDown", "Enter"], "합", () => expect(page.locator(".adm-list tbody tr").last()).toContainText("가상줄가"), `${ws}_차례`);
    await expect.poll(() => finals(ws)).toEqual({ 가상줄가: "불", 가상줄나: "합", 가상줄다: "", 가상줄라: "" });
  });
}
