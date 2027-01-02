// 모의고사 설정의 문항 · 커트라인 표: 위 줄을 [삭제]하거나 [아래로]를 누르고 그 답이 오기 전에 아래 줄에 붙여도, 붙인 그 줄에 들어간다
//   (전에는 답을 기다린 뒤 '몇 번째 줄'로 다시 찾아 한 줄 밀린 줄에 들어갈 수 있었다). 붙인 줄이 그사이 없어졌거나 줄이 늘었으면 아무것도 넣지 않고 알린다. 자료는 모두 가상.
import { execFileSync } from "node:child_process";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API } from "./urls";

const LOAD = { timeout: 30_000 }, S: J = {}, ME = "sp-me@test.kr";
test.use({ viewport: { width: 1707, height: 897 } });
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const maxes = async (rq: APIRequestContext) => ((await call(rq, "mockGet", { id: S.e })).items.math as J[]).map((x) => `${x.no}:${x.max}`).join(" ");
const cuts = async (rq: APIRequestContext) => ((await call(rq, "mockGet", { id: S.e })).cutoffs as J[]).map((x) => [x.name, x.math, x.sci]);
const max = (p: Page, no: number) => p.getByLabel(`수학 ${no}번 배점`, { exact: true });
/** 이 동작의 답을 open() 을 부를 때까지 붙든다(서버에는 바로 들어감) */
async function holdBack(p: Page, action: string): Promise<{ open: () => void; got: Promise<void> }> {
  let open = () => {}, in1 = () => {};
  const gate = new Promise<void>((ok) => { open = ok; }), got = new Promise<void>((ok) => { in1 = ok; });
  await p.route((u) => u.href === API, async (r) => {
    if ((r.request().postDataJSON() as J | null)?.action !== action) return r.fallback();
    const res = await r.fetch(); in1(); await gate; await r.fulfill({ response: res });
  });
  return { open, got };
}
const paste = (p: Page, label: string, text: string) => p.getByLabel(label, { exact: true }).evaluate((x: HTMLElement, t) => {
  x.focus(); const d = new DataTransfer(); d.setData("text/plain", t);
  x.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true }));
}, text);

test.beforeEach(async ({ page: p, request: rq }) => {
  resetDb();
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", "update core.workspace_areas set ready = true where area = 'scores_mock'"], { stdio: "inherit" });
  S.owner = await token(rq, "owner@test.kr", "가상원장"); await token(rq, ME, "가상선생");
  await call(rq, "userSave", { email: ME, name: "가상선생", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_mock", role: "admin", center_ids: null }] });
  S.e = (await call(rq, "mockCreate", { school_year: 2046, round: 1, title: "가상 설정 붙임" })).id;
  await call(rq, "mockItemAdd", { id: S.e, subject: "math", items: [1, 2, 3, 4, 5].map((n) => ({ no: String(n), area: "대수", max: 10 })) });
  await openAs(p, ME, `/#/weiz/mock/${S.e}/settings`, 60_000); await expect(max(p, 5)).toBeVisible(LOAD);
});

test("1번을 삭제하는 답을 기다리는 사이 3번 · 4번 배점에 붙이면 3번 · 4번에 들어감", async ({ page: p, request: rq }) => {
  const h = await holdBack(p, "mockItemDelete");
  await p.getByRole("button", { name: "수학 1번 문항 삭제", exact: true }).click(); await h.got;
  await paste(p, "수학 3번 배점", "3\n4"); h.open();
  await expect(p.locator("#toasts")).toContainText("2칸을 붙여넣어 저장했습니다", LOAD);
  expect(await maxes(rq)).toBe("2:10 3:3 4:4 5:10"); await expect(max(p, 3)).toHaveValue("3");
});

test("1번을 아래로 옮기는 답을 기다리는 사이 1번 배점에 붙이면 1번에 들어감", async ({ page: p, request: rq }) => {
  const h = await holdBack(p, "mockItemMove");
  await p.getByRole("button", { name: "수학 1번 아래로", exact: true }).click(); await h.got;
  await paste(p, "수학 1번 배점", "1\n2"); h.open();
  await expect(p.locator("#toasts")).toContainText("2칸을 붙여넣어 저장했습니다", LOAD);
  expect(await maxes(rq)).toBe("2:2 1:1 3:10 4:10 5:10");
});

test("붙인 줄이 그사이 삭제됐거나 줄이 늘었으면 아무것도 넣지 않고 알림", async ({ page: p, request: rq }) => {
  let h = await holdBack(p, "mockItemDelete");
  await p.getByRole("button", { name: "수학 2번 문항 삭제", exact: true }).click(); await h.got;
  await paste(p, "수학 1번 배점", "1\n2\n3"); h.open();
  await expect(p.locator("#toasts")).toContainText("줄이 바뀌어 아무것도 넣지 않았습니다", LOAD);
  expect(await maxes(rq)).toBe("1:10 3:10 4:10 5:10");
  await p.unrouteAll({ behavior: "wait" }); h = await holdBack(p, "mockItemAdd");
  await p.locator(".card", { has: p.getByRole("heading", { name: "수학 문항" }) }).getByRole("button", { name: "+ 문항", exact: true }).click(); await h.got;
  await paste(p, "수학 4번째 문항번호", "5\t대수\t7\n6\t대수\t8"); h.open();
  await expect.poll(async () => (await p.locator("#toasts").innerText()).split("줄이 바뀌어 아무것도 넣지 않았습니다").length, LOAD).toBeGreaterThan(1);
  await p.waitForTimeout(1000); expect(await maxes(rq)).toBe("1:10 3:10 4:10 5:10 6:10");
});

test("커트라인: 첫 줄을 아래로 옮기는 답을 기다리는 사이 첫 줄에 붙이면 그 줄에 들어감", async ({ page: p, request: rq }) => {
  const was = await cuts(rq); expect(was.length).toBeGreaterThan(1); await expect(p.getByLabel("커트라인 2 수학", { exact: true })).toBeVisible(LOAD);
  const h = await holdBack(p, "mockCutoffMove");
  await p.getByRole("button", { name: "커트라인 1 아래로", exact: true }).click(); await h.got;
  await paste(p, "커트라인 1 수학", "21\t11"); h.open();
  await expect(p.locator("#toasts")).toContainText("2칸을 붙여넣어 저장했습니다", LOAD);
  expect((await cuts(rq)).slice(0, 2)).toEqual([[was[1][0], null, null], [was[0][0], 21, 11]]);
});

for (const [what, action, btn, no, want, all] of [["삭제하는", "mockItemDelete", "수학 1번 문항 삭제", 2, "2:75 3:10 4:10 5:10"], ["아래로 옮기는", "mockItemMove", "수학 1번 아래로", 2, "2:75 1:10 3:10 4:10 5:10"],
  ["아래로 옮기는", "mockItemMove", "수학 1번 아래로", 1, "2:10 1:75 3:10 4:10 5:10"], ["아래로 옮기는", "mockItemMove", "수학 1번 아래로", 1, "2:10 1:75 3:10 4:10 5:10", "75"]] as const) {
  test(`1번을 ${what} 답을 기다리는 사이 ${no}번 배점을 ${all ? "다 치고 그대로 떠나도" : "치고 있으면"}, 줄이 바뀐 뒤에도 친 값은 ${no}번에`, async ({ page: p, request: rq }) => {
    const h = await holdBack(p, action), at = () => p.evaluate(() => [document.activeElement?.getAttribute("aria-label"), (document.activeElement as HTMLInputElement).value]);
    await p.getByRole("button", { name: btn, exact: true }).click(); await h.got;
    await max(p, no).focus(); await p.keyboard.press("ControlOrMeta+a"); await p.keyboard.type(all ?? "7"); h.open();
    await expect.poll(() => p.locator("input[aria-label$='번 배점'][aria-label^='수학']").first().getAttribute("aria-label"), LOAD).toBe("수학 2번 배점");
    await p.waitForTimeout(300); expect.soft(await at(), "치던 칸 · 친 글 그대로").toEqual([`수학 ${no}번 배점`, all ?? "7"]);
    if (!all) await p.keyboard.type("5"); await p.keyboard.press("Tab");
    await expect.poll(async () => (await maxes(rq)).includes("75"), LOAD).toBe(true); expect(await maxes(rq)).toBe(want);
  });
}

test("[아래로]를 눌러 줄이 옮겨 간 뒤에도 커서는 그 줄의 [아래로]에", async ({ page: p }) => {
  const b = p.getByRole("button", { name: "수학 1번 아래로", exact: true }), first = () => p.locator("input[aria-label$='번 배점'][aria-label^='수학']").evaluateAll((a) => a.map((x) => x.getAttribute("aria-label")!.replace(/\D/g, "")).join(""));
  await b.focus(); await p.keyboard.press("Enter"); await expect.poll(first, LOAD).toBe("21345");
  await expect(b).toBeFocused(); await p.keyboard.press("Enter"); await expect.poll(first, LOAD).toBe("23145");
});
