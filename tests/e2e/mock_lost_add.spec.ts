// 모의고사: 저장은 됐는데 답만 끊긴 뒤 다시 누름(2027-01-01). 앞에는 ① 커트라인 새 줄의 이름을 고쳐 다시 보내면 두 줄이 되고
//   ② [+ 문항]을 다시 누르면 다음 번호의 문항이 더 생기고 ③ 이미 되돌려진 칸의 [되돌리기]를 다시 누르면 "그 뒤에 이 칸이 또 바뀌었습니다"가 떴다.
//   서버까지 가지 못하고 끊긴 때도 함께 본다(고친 값 · 한 번만 들어감). 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API } from "./urls";

const LOAD = { timeout: 30_000 }, S: J = {}, ME = "ml-me@test.kr";
test.use({ viewport: { width: 1707, height: 897 } });
test.describe.configure({ timeout: 120_000 });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const sheet = async (rq: APIRequestContext) => await call(rq, "mockGet", { id: S.mock });
const cuts = async (rq: APIRequestContext) => ((await sheet(rq)).cutoffs as J[]).map((c) => [c.name, c.math, c.sci]);
const nos = async (rq: APIRequestContext) => ((await sheet(rq)).items.math as J[]).map((x) => x.no);

/** 이 동작들의 답이 끊긴다. reach = 서버에는 들어간 뒤 끊김(아니면 가지도 못함). stop() 뒤로는 그대로 보낸다 */
async function cut(page: Page, actions: string[], reach = true): Promise<{ n: number; stop: () => void }> {
  const s = { n: 0, on: true, stop: () => { s.on = false; } };
  await page.route((u) => u.href === API, async (r) => {
    const a = (r.request().postDataJSON() as J | null)?.action;
    if (!s.on || !actions.includes(a)) return r.fallback();
    if (reach) await r.fetch();
    if (a === actions[0]) s.n++;
    await r.abort("internetdisconnected");
  });
  return s;
}

/** 누른 사람에게 알린 실패(알림 · 띠 · 창 안 어디든) */
const told = (p: Page) => p.getByText(/연결하지 못했습니다/).first();
/** 선을 다시 잇는다. 다시 받기까지 끊겼으면 화면이 [다시 시도]를 보이고 있다 */
async function mend(p: Page, s: { stop: () => void }, more: string[]): Promise<void> {
  const again = p.getByRole("button", { name: "다시 시도" });
  if (more.length) await expect(again).toBeVisible(LOAD);
  s.stop();
  if (more.length) await again.click();
}

test.beforeEach(async ({ request: rq }) => {
  resetDb();
  sql("update core.workspace_areas set ready = true where area = 'scores_mock'");
  S.owner = await token(rq, "owner@test.kr", "가상원장");
  await token(rq, ME, "가상선생");
  await call(rq, "userSave", { email: ME, name: "가상선생", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_mock", role: "admin", center_ids: null }] });
  const center = ((await call(rq, "me")).centers as J[]).find((c) => c.workspace_id === "weiz")!;
  const st = (await call(rq, "studentSave", { name: "가상하나", center_id: center.id })).id;
  S.mock = (await call(rq, "mockCreate", { school_year: 2041, round: 1, title: "가상 답 끊김" })).id;
  await call(rq, "mockItemAdd", { id: S.mock, subject: "math", items: [{ no: "1", area: "대수", max: 100 }, { no: "2", area: "대수", max: 100 }] });
  await call(rq, "mockTakerAdd", { id: S.mock, student_ids: [st] });
  S.cuts = await cuts(rq);
});

// 끊김이 세 가지: 저장의 답만 · 그 뒤의 다시 받기까지(화면이 옛 표 그대로) · 저장이 서버에 가지도 못함
for (const [name, more, reach] of [["답만 끊김", [], true], ["답과 다시 받기가 함께 끊김", ["mockChanged", "mockRev"], true], ["서버에 가지도 못함", ["mockChanged", "mockRev"], false]] as [string, string[], boolean][]) {
  test(`커트라인 새 줄: ${name} 뒤 이름을 고쳐 다시 보내도 한 줄`, async ({ page: p, request: rq }) => {
    await openAs(p, ME, `/#/weiz/mock/${S.mock}/settings`, 45_000);
    await p.getByRole("button", { name: "+ 커트라인" }).click();
    const s = await cut(p, ["mockCutoffAdd", ...more], reach), el = p.getByLabel("새 커트라인 줄 이름");
    await el.fill("가상고"); await el.press("Tab");
    await expect.poll(() => s.n, LOAD).toBe(1);
    await expect(told(p)).toBeVisible(LOAD);
    expect(await cuts(rq)).toEqual(reach ? [...S.cuts, ["가상고", null, null]] : S.cuts);
    await mend(p, s, more);
    await expect(p.locator("tr[data-newcut]"), "쓴 줄이 남아 있음").toContainText("이름을 넣으면 저장", LOAD);
    await expect(el).toHaveValue("가상고");
    await el.fill("가상고등학교"); await el.press("Tab");
    await expect.poll(async () => JSON.stringify(await cuts(rq)), LOAD).toContain("가상고등학교");
    await expect(p.locator("tr[data-newcut]")).toHaveCount(0, LOAD);
    await expect(p.locator(".hsave .savest")).toHaveText(/^저장됨/, LOAD);
    expect(await cuts(rq), "고친 이름으로 한 줄만").toEqual([...S.cuts, ["가상고등학교", null, null]]);
    await expect(p.locator("tr[data-cut]")).toHaveCount(S.cuts.length + 1);
  });

  test(`[+ 문항]: ${name} 뒤 다시 눌러도 한 문항만`, async ({ page: p, request: rq }) => {
    await openAs(p, ME, `/#/weiz/mock/${S.mock}/settings`, 45_000);
    const s = await cut(p, ["mockItemAdd", ...more], reach), add = p.getByRole("button", { name: "+ 문항" }).first();
    await add.click();
    await expect.poll(() => s.n, LOAD).toBe(1);
    await expect(told(p)).toBeVisible(LOAD);
    expect(await nos(rq)).toEqual(reach ? ["1", "2", "3"] : ["1", "2"]);
    await mend(p, s, more);
    await expect(p.getByLabel(`수학 ${reach ? 3 : 2}번 배점`), "다시 받은 표").toBeVisible(LOAD);
    const back = p.waitForResponse((r) => (r.request().postDataJSON() as J | null)?.action === "mockItemAdd", LOAD);
    await add.click(); await back;
    await expect(p.getByLabel("수학 3번 배점")).toBeVisible(LOAD);
    expect(await nos(rq), "다시 누른 것은 앞 것과 같은 한 번").toEqual(["1", "2", "3"]);
    // 그다음 누름은 다음 문항(기억이 남아 막지 않음)
    await add.click();
    await expect.poll(() => nos(rq), LOAD).toEqual(["1", "2", "3", "4"]);
  });
}

test("커트라인 새 줄: 서버에 가지 못한 이름이 이미 있는 이름이었고 그사이 고쳤으면, 거절 알림 없이 고친 이름으로 들어감", async ({ page: p, request: rq }) => {
  await call(rq, "mockCutoffAdd", { id: S.mock, rows: [{ name: "가상고" }] });
  await openAs(p, ME, `/#/weiz/mock/${S.mock}/settings`, 45_000);
  await p.getByRole("button", { name: "+ 커트라인" }).click();
  const s = await cut(p, ["mockCutoffAdd"], false), el = p.getByLabel("새 커트라인 줄 이름");
  await el.fill("가상고"); await el.press("Tab");
  await expect(told(p)).toBeVisible(LOAD);
  s.stop();
  await expect(p.locator("tr[data-newcut]")).toContainText("이름을 넣으면 저장", LOAD);
  await el.fill("가상나고"); await el.press("Tab");
  await expect.poll(() => cuts(rq), LOAD).toEqual([...S.cuts, ["가상고", null, null], ["가상나고", null, null]]);
  await expect(p.locator("tr[data-newcut]")).toHaveCount(0, LOAD);
  await expect(p.getByText("저장하지 않았습니다")).toHaveCount(0);
});

test("바뀐 내역 [되돌리기]: 되돌려졌는데 답만 끊긴 뒤 다시 눌러도 '또 바뀌었습니다'가 뜨지 않음", async ({ page: p, request: rq }) => {
  const g = await sheet(rq), cell = { id: S.mock, attempt_id: g.takers[0].id, item_id: g.items.math[0].id };
  const mine = await token(rq, ME, "가상선생");
  await apiCall(rq, "mockCell", { ...cell, value: 80, from: null }, mine, "weiz");
  await apiCall(rq, "mockCell", { ...cell, value: 85, from: 80 }, mine, "weiz");
  const now = async () => (await sheet(rq)).takers[0].m[0];
  await openAs(p, ME, `/#/weiz/mock/${S.mock}/input`, 45_000);
  await p.getByRole("button", { name: "바뀐 내역" }).click();
  const row = p.getByRole("row").filter({ hasText: "80 → 85" }), undo = async () => { await row.getByRole("button", { name: "되돌리기" }).click(); await p.getByRole("dialog", { name: "칸 되돌리기" }).getByRole("button", { name: "되돌리기" }).click(); };
  const s = await cut(p, ["mockRevert"]);
  await undo();
  await expect.poll(() => s.n, LOAD).toBe(1);
  await expect(told(p)).toBeVisible(LOAD);
  expect(await now(), "답만 끊김 — 서버에서는 되돌려짐").toBe(80);
  s.stop();
  await undo();
  await expect(p.locator("#toasts")).toContainText("되돌렸습니다", LOAD);
  await expect(p.getByText("또 바뀌었습니다")).toHaveCount(0);
  await expect(row.getByRole("button", { name: "되돌리기" }), "내역을 다시 받아 단추가 없어짐").toHaveCount(0, LOAD);
  expect(await now()).toBe(80);
});
