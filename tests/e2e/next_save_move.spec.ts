// 새 학기 반 [임시 저장]의 답을 기다리지 않고 다른 학기로 옮겼을 때(할 일 122번): 늦게 온 답이 옮겨 간 학기의 표를 앞 학기 것으로 다시 받지 않는다.
//   고르는 칸은 저장이 끝날 때까지 잠겨 있어 고른 것이 지워지지는 않았고, 표를 두 번 더 받았다. 저장은 누른 때의 학기에만 들어간다. 넣을 학기가 같으면(이번 학기만 바꿈) 보고 있는 표를 다시 받아 바로 저장된다. 자료는 모두 가상.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API } from "./urls";

test.describe.configure({ mode: "serial", timeout: 180_000 });
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(resetDb);
const S: J = {}, LOAD = { timeout: 30_000 }, shot = shooter("next_save_move");
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const day = (n: number) => new Date(Date.now() + 9 * 3600_000 + n * 864e5).toISOString().slice(0, 10);
const url = (from: number, to: number) => `/#/weiz/class/${from}/roster/next/${to}`;
const pick = (page: Page, name = "가상옮김일") => page.getByLabel(`${name} 새 학기 반`, { exact: true });
const save = (page: Page) => page.getByRole("button", { name: /^(임시 저장|저장 중…)/ });
const planned = async (rq: APIRequestContext, to: number) => ((await call(rq, "classBoard", { term_id: S.now, view: "next", next_term_id: to })).rows as J[]).filter((r) => r.next_class != null).map((r) => [r.student.name, r.next_class]).sort();

/** [임시 저장]의 답을 붙잡아 두고, 그 뒤 나간 표 읽기(이번:다음)를 적는다 */
async function watch(page: Page): Promise<{ sent: Promise<void>; free: () => Promise<void>; reads: string[] }> {
  let open!: () => void, got!: () => void;
  const gate = new Promise<void>((f) => { open = f; }), sent = new Promise<void>((f) => { got = f; }), reads: string[] = [];
  await page.route(API, async (r) => {
    const b = r.request().postData() ?? "";
    if (b.includes('"action":"classBoard"')) { const x = JSON.parse(b) as J; reads.push(`${x.term_id}:${x.next_term_id}`); }
    if (!b.includes('"action":"nextPlace"')) return r.fallback();
    const a = await r.fetch(); got(); await gate; await r.fulfill({ response: a }); // 서버에는 들어갔고 답만 늦다
  });
  return { sent, reads, free: async () => { const back = page.waitForResponse((r) => (r.request().postData() ?? "").includes('"action":"nextPlace"')); reads.length = 0; open(); await (await back).finished(); } };
}
/** 저장하는 중에 주소를 옮기고 [그래도 옮기기]. 주소는 곧바로 바뀌고 표는 조금 뒤에 바뀐다 — 옮겨 간 표를 받으러 나갈 때까지 기다린다(앞 표를 보고 이어 가면 그 첫 받기를 늦은 답 뒤의 것으로 셌다) */
async function away(page: Page, to: string, reads: string[]): Promise<void> {
  await page.evaluate((h) => { location.hash = h; }, to.slice(1));
  await page.getByRole("dialog", { name: "화면을 옮길까요?", exact: true }).getByRole("button", { name: "그래도 옮기기" }).click({ timeout: 25_000 });
  await expect(page).toHaveURL(new RegExp(to.replace(/^\/#/, "") + "$"));
  const [, from, next] = /class\/(\d+)\/roster\/next\/(\d+)/.exec(to)!;
  await expect.poll(() => reads, LOAD).toContain(`${from}:${next}`);
}

test("준비: 가상 과정 · 학기 넷 · 반 둘 · 학생 둘", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  await call(request, "classSetup", { kind: "course", name: "가상 과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  for (const [n, a, b] of [["가상 지난학기", day(-150), day(-70)], ["가상 이번학기", day(-60), day(20)], ["가상 다음학기", day(30), day(90)], ["가상 그다음학기", day(100), day(160)]]) await call(request, "classSetup", { kind: "term", course_id: S.course, name: n, starts_on: a, ends_on: b });
  for (const name of ["가상가반", "가상나반"]) await call(request, "classSetup", { kind: "class", course_id: S.course, name });
  const m = await call(request, "classMeta"), T = (n: string) => (m.terms as J[]).find((x) => x.name === n)!.id;
  S.past = T("가상 지난학기"); S.now = T("가상 이번학기"); S.next = T("가상 다음학기"); S.far = T("가상 그다음학기"); S.cls = (m.classes as J[]).map((x) => x.id);
  for (const name of ["가상옮김일", "가상옮김이"]) {
    const s = await call(request, "studentSave", { name });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
    const r = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === s.id);
    await call(request, "rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: S.cls[0] });
  }
});

test("답을 기다리다 다른 다음 학기로 옮김 → 늦은 답이 그 표를 다시 받지 않고, 거기서 고른 반이 남아 그 학기에 저장됨", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", url(S.now, S.next), 60_000);
  await pick(page).selectOption(String(S.cls[1]), LOAD);
  const w = await watch(page);
  await save(page).click(); await w.sent;
  await away(page, url(S.now, S.far), w.reads);
  await expect(pick(page)).toBeVisible(LOAD);
  const locked = await pick(page).isDisabled();
  console.log(`[재기] 답을 기다리는 동안 옮겨 간 표의 칸: ${locked ? "잠김" : "열림"}`);
  if (!locked) await pick(page, "가상옮김이").selectOption(String(S.cls[0]));
  await w.free();
  if (locked) await pick(page, "가상옮김이").selectOption(String(S.cls[0]), LOAD);
  await page.waitForTimeout(1500); // 늦은 답 뒤의 다시 읽기가 올 만한 시간
  console.log(`[재기] 답이 온 뒤 읽은 표: ${JSON.stringify(w.reads)} (앞 ${S.now}:${S.next} · 보는 것 ${S.now}:${S.far})`);
  await expect(pick(page, "가상옮김이"), "고른 반이 남음").toHaveValue(String(S.cls[0]));
  await shot(page, "옮긴표_고른것남음_1707");
  await page.setViewportSize({ width: 1280, height: 720 }); await shot(page, "옮긴표_고른것남음_1280"); await page.setViewportSize({ width: 1707, height: 897 });
  expect(w.reads, "앞 학기 표를 다시 받지 않음").toEqual([]);
  await save(page).click(LOAD);
  await expect(page.getByRole("button", { name: "임시 저장", exact: true })).toBeDisabled(LOAD);
  await expect.poll(() => planned(request, S.far), LOAD).toEqual([["가상옮김이", S.cls[0]]]);
  expect(await planned(request, S.next)).toEqual([["가상옮김일", S.cls[1]]]);
});

test("넣을 학기가 같은 다른 표로 옮김 → 보고 있는 표를 다시 받아 방금 저장이 보이고, 이어 고른 것이 바로 저장됨", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", url(S.now, S.next), 60_000);
  await pick(page).selectOption(String(S.cls[0]), LOAD);
  const w = await watch(page);
  await save(page).click(); await w.sent;
  await away(page, url(S.past, S.next), w.reads);
  await expect(pick(page)).toBeVisible(LOAD);
  await w.free();
  await expect(pick(page)).toHaveValue(String(S.cls[0]), LOAD);
  await pick(page, "가상옮김이").selectOption(String(S.cls[1]), LOAD);
  await page.unroute(API);
  await save(page).click(LOAD);
  await expect(page.getByRole("button", { name: "임시 저장", exact: true })).toBeDisabled(LOAD);
  await expect(page.getByTestId("next-late")).toHaveCount(0);
  await expect.poll(() => planned(request, S.next), LOAD).toEqual([["가상옮김이", S.cls[1]], ["가상옮김일", S.cls[0]]]);
});

test("저장한 뒤 표를 다시 받는 사이 [지금 반]에 갔다 옴 → 저장하기 전 반이 남지 않고 저장한 반이 보임", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", url(S.now, S.next), 60_000);
  const old = await pick(page).inputValue(), want = String(S.cls.find((c: number) => String(c) !== old));
  let saved = false, n = 0, open!: () => void;
  const gate = new Promise<void>((f) => { open = f; });
  await page.route(API, async (r) => {
    const b = r.request().postData() ?? "";
    if (b.includes('"action":"nextPlace"')) saved = true;
    if (!saved || !b.includes('"action":"classBoard"')) return r.fallback();
    n++; const a = await r.fetch(); await gate; await r.fulfill({ response: a }); // 저장 뒤의 다시 받기가 늦다
  });
  await pick(page).selectOption(want, LOAD);
  await save(page).click();
  await expect.poll(() => n, LOAD).toBe(1);
  await page.getByRole("tab", { name: "지금 반", exact: true }).click();
  await expect(pick(page)).toHaveCount(0, LOAD);
  await page.getByRole("tab", { name: "새 학기 반", exact: true }).click();
  await expect(pick(page)).toBeVisible(LOAD);
  open();
  await expect(pick(page)).toBeEnabled(LOAD);
  await shot(page, "저장뒤_나갔다옴_1707");
  await expect(pick(page), "저장한 반이 보임").toHaveValue(want);
  await expect(page.getByTestId("next-late")).toHaveCount(0);
  expect((await planned(request, S.next)).find(([k]) => k === "가상옮김일")?.[1]).toBe(Number(want));
});
