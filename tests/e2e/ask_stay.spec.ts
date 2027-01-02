// 단추를 누르거나 표에 붙여넣고 서버의 답을 기다리는 사이 다른 화면으로 옮기면, 늦게 온 답이 옮겨 간 화면 위에 확인 창을 띄우지 않는다(할 일 142번).
//   누르지 않은 것으로 두고 그렇다고 알린다. 같은 화면에 있으면(조건만 바뀐 것 포함) 늦게 온 답이라도 묻고, 화면을 떠날 때 묻는 창은 그대로 뜬다. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { build } from "esbuild";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdNext } from "./hold_kit";

const LOAD = { timeout: 30_000 }, S: J = {}, ME = "as-me@test.kr", shot = shooter("ask_stay"), TOLD = "화면을 옮기셔서 묻지 않았습니다. 하려던 일은 하지 않았습니다.";
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 20_000 });
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const items = async (rq: APIRequestContext) => ((await call(rq, "mockGet", { id: S.e })).items.math as J[]).map((x) => x.no).join(" ");
const go = (p: Page, h: string) => p.evaluate((x) => { location.hash = x; }, h);
const del = (p: Page) => p.getByRole("button", { name: "수학 1번 문항 삭제", exact: true }), asked = (p: Page) => p.getByRole("dialog", { name: "문항 삭제" }), said = (p: Page) => p.locator("#toasts");
test.beforeEach(async ({ page: p, request: rq }) => {
  resetDb();
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", "update core.workspace_areas set ready = true where area in ('scores_mock', 'students')"], { stdio: "inherit" });
  S.owner = await token(rq, "owner@test.kr", "가상원장"); await token(rq, ME, "가상선생"); const c = ((await call(rq, "me")).centers as J[]).find((x) => x.workspace_id === "weiz")!.id;
  await call(rq, "userSave", { email: ME, name: "가상선생", status: "approved", memberships: ["scores_mock", "students"].map((area) => ({ workspace_id: "weiz", area, role: "admin", center_ids: null })) });
  const kid = (await call(rq, "studentSave", { name: "가상물음", center_id: c })).id; S.e = (await call(rq, "mockCreate", { school_year: 2046, round: 1, title: "가상 물음" })).id;
  await call(rq, "mockItemAdd", { id: S.e, subject: "math", items: [1, 2, 3].map((n) => ({ no: String(n), area: "대수", max: 10 })) }); await call(rq, "mockTakerAdd", { id: S.e, student_ids: [kid] });
  const g = await call(rq, "mockGet", { id: S.e }); await call(rq, "mockCell", { id: S.e, attempt_id: g.takers[0].id, item_id: g.items.math[0].id, value: 7 });
  await openAs(p, ME, `/#/weiz/mock/${S.e}/settings`, 60_000); await expect(del(p)).toBeVisible(LOAD);
});

for (const [to, ko] of [["#/weiz/students", "다른 메뉴"], ["#/weiz/mock/<e>/input", "같은 메뉴의 다른 화면"]] as const) test(`[삭제]를 누르고 답을 기다리는 사이 ${ko}로 옮김: 확인 창이 뜨지 않고, 삭제하지 않았다고 알림. 돌아와 누르면 묻고 삭제됨`, async ({ page: p, request: rq }) => {
  const h = await holdNext(p, "mockItemDelete"); await del(p).click(); await expect.poll(h.held).toBe(true); await go(p, to.replace("<e>", String(S.e))); await expect(del(p)).toHaveCount(0);
  h.free(); await expect(said(p)).toContainText(TOLD, LOAD); await p.waitForTimeout(1200); await expect(p.locator("dialog[open]")).toHaveCount(0); await expect(p.locator(".net-band"), "같은 일을 위 붉은 띠로 또 알리지 않음").toHaveCount(0);
  await shot(p, `1_옮김_${ko}`); expect(await items(rq)).toBe("1 2 3");
  await go(p, `#/weiz/mock/${S.e}/settings`); await del(p).click(LOAD); await expect(asked(p)).toContainText("점수 1개도 함께 삭제됩니다", LOAD); await asked(p).getByRole("button", { name: "삭제", exact: true }).click(); await expect.poll(() => items(rq), LOAD).toBe("2 3");
});

test("같은 화면에 있으면 늦게 온 답이라도 묻고, [삭제]를 누르면 삭제됨. 기다리는 사이 다른 화면에 갔다 와도 지금 그 화면이면 물음", async ({ page: p, request: rq }) => {
  const h = await holdNext(p, "mockItemDelete"); await del(p).click(); await expect.poll(h.held).toBe(true); await p.waitForTimeout(2500); h.free(); await expect(asked(p)).toBeVisible(LOAD); await expect(said(p)).not.toContainText(TOLD);
  await asked(p).getByRole("button", { name: "취소" }).click(); expect(await items(rq)).toBe("1 2 3"); await p.unrouteAll({ behavior: "ignoreErrors" });
  const g = await holdNext(p, "mockItemDelete"); await del(p).click(LOAD); await expect.poll(g.held).toBe(true); await go(p, "#/weiz/students"); await expect(del(p)).toHaveCount(0); await go(p, `#/weiz/mock/${S.e}/settings`); await expect(del(p)).toBeVisible(LOAD);
  g.free(); await expect(asked(p)).toBeVisible(LOAD); await asked(p).getByRole("button", { name: "삭제", exact: true }).click(); await expect.poll(() => items(rq), LOAD).toBe("2 3");
});

test("떠날 때 묻는 창은 그대로: 창에 쓰던 글이 있는 채로 메뉴를 누르면 물음. 앞 누름의 답이 떠난 뒤에 와도 다음 물음은 막히지 않음", async ({ page: p }) => {
  const leave = p.getByRole("dialog", { name: "화면을 옮길까요?" }), d = p.getByRole("dialog", { name: "새 시험 만들기" });
  const h = await holdNext(p, "mockItemDelete"); await del(p).click(); await expect.poll(h.held).toBe(true); await go(p, `#/weiz/mock/${S.e}/input`); await p.getByRole("button", { name: "+ 새 시험 만들기" }).click(LOAD); await d.getByLabel("시험 이름").fill("가상 쓰던 글");
  h.free(); await expect(said(p)).toContainText(TOLD, LOAD); await go(p, "#/weiz/students"); await expect(leave).toBeVisible(LOAD); await shot(p, "2_떠날때"); await leave.getByRole("button", { name: "머무르기" }).click(); await expect(d.getByLabel("시험 이름")).toHaveValue("가상 쓰던 글");
  await go(p, "#/weiz/students"); await leave.getByRole("button", { name: "버리고 옮기기" }).click(); await expect(d).toHaveCount(0); await expect(p).toHaveURL(/#\/weiz\/students/);
});

test("내 점수 저장이 도는 동안 [응시자 삭제]: 화면을 옮기면 묻지 않고 알림, 같은 화면이면 저장이 끝난 뒤 물음. 옮긴 화면에서 새로 누른 [삭제]의 물음은 막히지 않음", async ({ page: p, request: rq }) => {
  const box = p.getByLabel("가상물음 수학 2번", { exact: true }), out = p.getByRole("button", { name: "가상물음 응시자 삭제" }), sure = p.getByRole("dialog", { name: "응시자 삭제" }), input = `#/weiz/mock/${S.e}/input`;
  const marks = async () => ((await call(rq, "mockGet", { id: S.e })).takers as J[]).map((t) => t.m.map((x: unknown) => x ?? "-").join()).join(" ");
  const press = async (v: string) => { const h = await holdNext(p, "mockCell"); await box.fill(v); await box.press("Tab"); await expect.poll(h.held).toBe(true); await out.click(); return h; };
  await go(p, input); await expect(box).toBeVisible(LOAD); const a = await press("5"); await p.waitForTimeout(600); await expect(sure, "저장이 도는 동안은 묻지 않고 기다림").toHaveCount(0);
  await go(p, "#/weiz/students"); await expect(out).toHaveCount(0); a.free(); await expect(said(p)).toContainText(TOLD, LOAD); await p.waitForTimeout(1200); await expect(p.locator("dialog[open]")).toHaveCount(0); await shot(p, "3_저장뒤_옮김"); expect(await marks()).toBe("7,5,-");
  await p.unrouteAll({ behavior: "ignoreErrors" }); await go(p, input); await expect(box).toHaveValue("5", LOAD); await expect(said(p)).not.toContainText(TOLD, LOAD);
  const b = await press("6"); await p.waitForTimeout(600); b.free(); await expect(sure).toBeVisible(LOAD); await expect(said(p)).not.toContainText(TOLD); await sure.getByRole("button", { name: "취소" }).click(); expect(await marks()).toBe("7,6,-");
  await p.unrouteAll({ behavior: "ignoreErrors" }); const c = await press("4"), list = await holdNext(p, "mockList"); await go(p, `#/weiz/mock/${S.e}/settings`); await expect(del(p)).toBeVisible(LOAD); await expect.poll(list.held, "옮긴 화면이 시험 목록을 새로 받음").toBe(true);
  // 저장의 답 → 목록의 답('시험 설정에서 누름'을 적음) → 저장을 기다리던 일의 차례로 겹치게 한다(바쁜 PC 에서 생긴 차례 — 전에는 이때 떠난 화면의 확인 창이 떴다): 기다림 타이머(50)는 쥐고, 곧바로 도는 타이머(0)는 늦춘다
  await p.evaluate(() => { const w = window as unknown as { setTimeout: (f: () => void, ms?: number) => number; go50?: () => void }, real = w.setTimeout.bind(window), held: (() => void)[] = []; w.setTimeout = (fn, ms) => ms === 50 ? held.push(fn) : real(fn, ms || 2000); w.go50 = () => { w.setTimeout = real; held.forEach((fn) => fn()); }; });
  const got = (action: string) => p.waitForResponse((r) => (r.request().postDataJSON() as { action?: string } | null)?.action === action);
  await p.waitForTimeout(200); const cell = got("mockCell"); c.free(); await (await cell).finished(); await p.waitForTimeout(200); const rows = got("mockList"); list.free(); await (await rows).finished(); await p.waitForTimeout(200);
  await p.evaluate(() => (window as unknown as { go50: () => void }).go50()); await expect(said(p)).toContainText(TOLD, LOAD); await expect(sure).toHaveCount(0);
  await del(p).click(); await expect(asked(p)).toBeVisible(LOAD); await asked(p).getByRole("button", { name: "취소" }).click(); expect(await marks()).toBe("7,4,-"); expect(await items(rq)).toBe("1 2 3");
});

const pasteIn = (p: Page, t: string) => p.evaluate((x) => { const d = new DataTransfer(); d.setData("text/plain", x); document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); }, t);
// 내 칸 저장이 도는 동안 붙여넣으면 그 저장이 끝난 뒤에 묻는다. 그사이 메뉴를 옮긴 때와 그대로 있는 때
for (const [where, action, first, typed, cell, text, title, named] of [
  ["input", "mockCell", "가상물음 수학 2번", "5", "가상물음 수학 1번", "3\t4", "이미 값이 있는 칸을 바꿉니다", "이미 값이 있는 칸을 바꿉니다"],
  ["settings", "mockItemCell", "수학 2번 배점", "9", "수학 1번 배점", "8\t넘침\n7\t넘침", "표 밖으로 넘친 칸이 있습니다", "표 밖으로 넘친 칸이 있습니다 · 빼고 붙여넣기"],
] as const) test(`붙여넣기(${where}): 내 저장을 기다리는 사이 화면을 옮기면 묻지 않고 알림, 아무것도 넣지 않음. 같은 화면이면 물음`, async ({ page: p, request: rq }) => {
  const at = `#/weiz/mock/${S.e}/${where}`, a = p.getByLabel(first, { exact: true }), b = p.getByLabel(cell, { exact: true }), d = p.getByRole("dialog", { name: title });
  const now = async () => { const g = await call(rq, "mockGet", { id: S.e }); return JSON.stringify([g.takers[0].m, (g.items.math as J[]).map((x) => x.max)]); };
  const put = async (v: string) => { const h = await holdNext(p, action); await a.fill(v); await b.focus(); await expect.poll(h.held).toBe(true); await pasteIn(p, text); return h; };
  await go(p, at); await expect(b).toBeVisible(LOAD); const h = await put(typed); await expect.poll(now, "앞 저장은 서버에 들어감").toContain(typed); const was = await now(); await p.waitForTimeout(600); await expect(d, "저장이 도는 동안은 묻지 않고 기다림").toHaveCount(0);
  await go(p, "#/weiz/students"); await expect(b).toHaveCount(0); h.free(); await expect(said(p)).toContainText(`[${named}] ${TOLD}`, LOAD); await p.waitForTimeout(1200); await expect(p.locator("dialog[open]")).toHaveCount(0); await shot(p, `4_붙여넣기_옮김_${where}`); expect(await now()).toBe(was);
  await p.unrouteAll({ behavior: "ignoreErrors" }); await go(p, at); await expect(a).toHaveValue(typed, LOAD); await expect(said(p)).not.toContainText(TOLD, LOAD);
  const g = await put("6"); await p.waitForTimeout(600); g.free(); await expect(d).toBeVisible(LOAD); await expect(said(p)).not.toContainText(TOLD); await d.getByRole("button", { name: "취소" }).click();
});

test("칸에 넣은 값을 두고 묻는 것은 화면을 옮겨도 물음: [만점으로 맞추고 저장] 사이 점수가 또 바뀌면 새 목록으로 묻고, 넣은 배점이 말없이 버려지지 않음", async ({ page: p, request: rq }) => {
  const d = p.getByRole("dialog", { name: "배점보다 큰 점수" }), max = async () => ((await call(rq, "mockGet", { id: S.e })).items.math as J[])[0].max, g = await call(rq, "mockGet", { id: S.e });
  await p.getByLabel("수학 1번 배점", { exact: true }).fill("5"); await p.keyboard.press("Tab"); await expect(d).toBeVisible(LOAD);
  await call(rq, "mockCell", { id: S.e, attempt_id: g.takers[0].id, item_id: g.items.math[0].id, value: 9, from: 7 }); const h = await holdNext(p, "mockItemCell");
  await d.getByRole("button", { name: "만점으로 맞추고 저장" }).click(); await expect.poll(h.held).toBe(true); await go(p, "#/weiz/students"); await expect(del(p)).toHaveCount(0);
  h.free(); await expect(d).toBeVisible(LOAD); await expect(d).toContainText("9"); await expect(said(p)).not.toContainText(TOLD); await shot(p, "5_넣은값은_물음"); expect(await max()).toBe(10);
  await d.getByRole("button", { name: "만점으로 맞추고 저장" }).click(); await expect.poll(max, LOAD).toBe(5);
});

interface Lone { pressOpen: () => void; pressEnd: () => void; pressSent: () => J | null; pressBack: (p: J | null) => void; leftScreen: (k: "view" | "save", name?: string) => boolean; askName: (title: string, ok: string) => string; mySaves: (pend: () => number) => Promise<void> }
/** leave_wait.ts 와 cell_queue.ts 만 묶는다. 나머지는 흉내: 알림은 saidNow, 타이머는 laterNow 에 쌓아 시험이 부른다 */
async function lone(): Promise<Lone> {
  const fake = { name: "fake", setup: (b: { onResolve: (o: { filter: RegExp }, f: () => object) => void; onLoad: (o: { filter: RegExp; namespace: string }, f: () => object) => void }) => {
    b.onResolve({ filter: /^(\.\/(ui|dialog|net)|\.\.\/core\/.+)$/ }, () => ({ path: "fake", namespace: "fake" }));
    b.onLoad({ filter: /.*/, namespace: "fake" }, () => ({ contents: "exports.after = (ms, fn) => { globalThis.laterNow?.push(fn); }; exports.toast = (m) => globalThis.saidNow.push(m); exports.guardLeave = () => {};" })); } };
  const js = (await build({ stdin: { contents: 'export * from "./leave_wait"; export { mySaves } from "./cell_queue";', resolveDir: `${import.meta.dirname}/../../web/src/shared/ui`, loader: "ts" }, bundle: true, write: false, format: "esm", platform: "node", logLevel: "error", plugins: [fake] })).outputFiles[0].text;
  return await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`) as Lone;
}
test("저장을 기다린 뒤 이어지는 물음(mySaves): 그 순간 옮겨 간 화면의 다른 답이 누름을 적어 두었어도 내가 누른 화면으로 가름. 그 답의 물음은 제 차례대로", async () => {
  const w = globalThis as unknown as { location?: { hash: string }; laterNow?: (() => void)[] }, had = w.location, to = (hash: string) => { w.location = { hash }; }, lw = await lone();
  /** 성적 입력에서 누르고 저장을 기다림 → 옮김(또는 그대로) → 그 화면의 목록 답이 온 바로 뒤 저장이 끝남 */
  const wait = async (at: string, pressed = true) => {
    const later: (() => void)[] = w.laterNow = []; let pend = 1; to("#/w/a"); lw.pressEnd(); if (pressed) lw.pressOpen(); const mine = lw.mySaves(() => pend), tick = later.at(-1)!; lw.pressEnd();
    to(at); lw.pressOpen(); const list = lw.pressSent(); lw.pressEnd(); lw.pressBack(list); const listLeft = lw.leftScreen("view"); pend = 0; tick(); await mine; return { listLeft, mineLeft: lw.leftScreen("view"), list };
  };
  try {
    const moved = await wait("#/w/b"); expect([moved.listLeft, moved.mineLeft], "옮겼으면 묻지 않음").toEqual([false, true]);
    lw.pressBack(moved.list); expect(lw.leftScreen("view"), "옮긴 화면에서 누른 것은 물음").toBe(false);
    expect((await wait("#/w/a?x=1")).mineLeft, "같은 화면이면 물음").toBe(false); expect((await wait("#/w/b", false)).mineLeft, "누름에서 이어지지 않은 기다림은 막지 않음").toBe(false);
  } finally { lw.pressEnd(); w.location = had; delete w.laterNow; }
});

test("다른 창이 쓰는 한 줄(leftScreen): 떠난 뒤의 답에만 true. 안 떠났거나 · 갔다가 돌아왔거나 · 누름에서 이어지지 않으면 false. 알림은 save 만", async () => {
  const w = globalThis as unknown as { location?: { hash: string }; saidNow?: string[] }, had = w.location, out: string[] = w.saidNow = [], to = (hash: string) => { w.location = { hash }; };
  const lw = await lone();
  try {
    const back = (...way: string[]) => { to("#/w/a?x=1"); lw.pressOpen(); const p = lw.pressSent(); lw.pressEnd(); way.forEach(to); lw.pressBack(p); return lw.leftScreen("view"); };
    expect([back("#/w/b"), back("#/w/a?x=2"), back(), back("#/w/b", "#/w/a")]).toEqual([true, false, false, false]); expect(lw.leftScreen("save")).toBe(false);
    back("#/w/b"); const next = lw.pressSent(); lw.pressEnd(); lw.pressBack(next); expect(lw.leftScreen("view"), "떠난 뒤 이어 부른 요청의 답도 떠난 것").toBe(true); expect(out, "보기만 하는 창은 말없이").toEqual([]);
    expect(lw.leftScreen("save")).toBe(true); expect(out).toEqual([TOLD]); lw.leftScreen("save", "가상 일"); expect(out.pop(), "이름을 적으면 맨 앞에").toBe(`[가상 일] ${TOLD}`);
    expect([lw.askName("문항 삭제", "삭제"), lw.askName("값을 바꿉니다", "계속"), lw.askName("다른 분이 먼저 저장했습니다", "그래도 저장")], "단추 글은 제목에 없을 때만").toEqual(["문항 삭제", "값을 바꿉니다", "다른 분이 먼저 저장했습니다 · 그래도 저장"]);
    lw.pressEnd(); expect(lw.leftScreen("save"), "누름에서 이어지지 않음").toBe(false); lw.pressBack(null); expect(lw.leftScreen("save")).toBe(false); expect(out).toEqual([TOLD]);
  } finally { lw.pressEnd(); w.location = had; delete w.saidNow; }
});
