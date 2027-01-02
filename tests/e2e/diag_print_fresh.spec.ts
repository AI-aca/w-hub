// 온라인 진단 › 성적표 보기 창의 [인쇄] · [PDF로 저장]: 창을 연 사이 다른 분이 점수 · 학급 · 코멘트를 고치거나, 내가 방금 친 것의 답이 오기 전에 누름
//   → 앞 값으로 말없이 나가지 않고, 누를 때 새로 받은 값으로 나가거나 못 나간 까닭을 알린다. 자료는 모두 지어낸 가상 자료.
import { expect, type Page, type Route, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagPaper, WS } from "./diag_kit";
import { resetDb } from "./fixtures";
import { heard, holdAnswers, listen, quiet } from "./slow_kit";
import { API } from "./urls";

test.describe.configure({ mode: "default", timeout: 120_000 });
const S: J = {}, LOAD = { timeout: 30_000 }, shot = shooter("diag_print_fresh");
let call: (a: string, b?: J) => Promise<J>, n = 0;
test.beforeAll(async ({ playwright }) => { resetDb(); const rq = await playwright.request.newContext(); S.T = await diagAccounts(rq, "pf"); S.p = await diagPaper(rq, S.T.owner, "가상 인쇄시험", 40); await rq.dispose(); });
test.beforeEach(async ({ request, page }) => { call = (a, b = {}) => apiCall(request, a, b, S.T.owner, WS); await page.setViewportSize({ width: 1707, height: 897 }); });
const vals = (name: string, reading: number, cls: string): J => ({ taker_name: name, grade: "중2", class_name: cls, test_date: "2026-03-02", mode: "sections", items: {}, sections: { Listening: 2, Reading: reading } });
const row = async (id: number): Promise<J> => ((await call("diagAttempts", { paper_id: S.p.pid })).rows as J[]).find((r) => r.id === id)!;
/** 다른 분(원장)이 점수 · 학급을 고침 */
const fix = async (id: number, reading: number, cls: string) => { const r = await row(id); await call("diagManualSave", { id, ver: r.ver, values: vals(r.taker_name, reading, cls) }); };
/** 다른 분(원장)이 학습 TIP 을 고침 */
const tip = async (id: number, body: string) => { const c = ((await call("diagReport", { attempt_id: id })).comments as J[]).find((x) => x.kind === "overall"); expect((await call("diagCommentSave", { attempt_id: id, kind: "overall", section: "", body, ver: c?.ver ?? 0 })).conflict).toBeFalsy(); };
const kid = async (name: string, reading = 1) => { const id = (await call("diagManualSave", { client_key: `e2e${Date.now()}pf${n++}`, paper_id: S.p.pid, values: vals(name, reading, "가상A반") })).id as number; await tip(id, `${name} 앞 글`); return id; };
/** 성적표 창을 열고, 인쇄 창 대신 나간 종이를 적어 둔다(학습 TIP 은 첫 쪽 · 둘째 쪽으로 나뉠 수 있어 이어 붙인 글도 함께) */
const open = async (p: Page, name: string) => {
  await openAs(p, "pf-de@test.kr", `/#/${WS}/diag/report?p=${S.p.pid}`, 45_000); await p.getByTestId("diag-report-recent").uncheck(); await listen(p);
  await p.evaluate(() => { const w = window as unknown as { __out: string[][] }; w.__out = []; window.print = () => { const e = document.querySelector("#paper-print"); const tips = [...(e?.querySelectorAll(".dr-ov p") ?? [])].map((x) => x.textContent).join(" "); w.__out.push([`${e?.textContent ?? ""} ${tips}`, e?.querySelector(".dr-ring b")?.textContent ?? ""]); }; });
  await p.getByTestId("diag-report-list").locator("tr", { hasText: name }).getByRole("button", { name: "보기" }).click(); const v = p.getByRole("dialog", { name: "진단 성적표" }); await expect(v.locator(".pv-pages")).toContainText(`${name} 앞 글`, LOAD); return v;
};
const papers = (p: Page) => p.evaluate(() => (window as unknown as { __out: string[][] }).__out);
const one = async (p: Page, k = 1) => { await expect.poll(async () => (await papers(p)).length, { message: "나간 종이", ...LOAD }).toBe(k); return (await papers(p))[k - 1]; };
/** 아직(또는 끝내) 나가지 않음 */
const none = async (p: Page, k = 0) => { await p.waitForTimeout(1500); expect.soft((await papers(p)).length, "나간 종이 없음").toBe(k); };
const press = (p: Page, name: "인쇄" | "PDF로 저장") => p.getByRole("dialog", { name: "진단 성적표" }).getByRole("button", { name, exact: true }).click();
const has = (got: string[], all: string[], score: string) => { for (const t of all) expect.soft(got[0], `종이에 ${t}`).toContain(t); expect.soft(got[1], "종이의 총점").toBe(score); };

for (const [k, way] of [[1, "인쇄"], [2, "PDF로 저장"]] as [number, "인쇄" | "PDF로 저장"][]) {
  test(`${k} [${way}]: 창을 연 사이 다른 분이 점수 · 학급 · 학습 TIP 을 고침 → 새 값으로 나가고 창의 종이도 새 값`, async ({ page }) => {
    const nm = `가상새값${k}`, id = await kid(nm), v = await open(page, nm); await expect(v.locator(".pv-pages .dr-ring b")).toHaveText("3"); await fix(id, 3, "가상B반"); await tip(id, `${nm} 다른 분 글`);
    await press(page, way); has(await one(page), [`${nm} 다른 분 글`, "가상B반"], "5");
    await expect(v.locator(".pv-pages"), "창의 종이").toContainText(`${nm} 다른 분 글`, LOAD); await expect.soft(v.locator(".pv-pages .dr-ring b")).toHaveText("5"); await expect.soft(v, "창 위 이름 줄").toContainText(`${nm} (가상B반)`); await expect.soft(page.getByTestId("diag-report-list").locator("tr", { hasText: nm }), "뒤 목록").toContainText("5 / 10"); await shot(page, `${k}_나간뒤`); await none(page, 1); await quiet(page, "혼자 누른 것에 실패 글 없음");
    if (k === 2) { expect.soft((await heard(page)).some((t) => t.includes("‘PDF로 저장’을 고르세요"))).toBe(true); await page.setViewportSize({ width: 1280, height: 720 }); await shot(page, "2_나간뒤_1280"); }
  });
}

test("3 내가 방금 저장한 코멘트의 답이 오기 전에 [인쇄] → 기다렸다가 새 글로 한 장만", async ({ page }) => {
  await kid("가상기다림"); const v = await open(page, "가상기다림"), h = await holdAnswers(page, ["diagCommentSave"]); await v.getByTestId("diag-comment-overall").fill("가상 방금 쓴 글");
  await v.locator(".dr-edit:has([data-testid=diag-comment-overall])").getByRole("button", { name: "저장", exact: true }).click(); await h.wait(1); await press(page, "인쇄"); await none(page); expect.soft((await heard(page)).join(" | ")).toContain("방금 고친 것을 저장한 뒤 인쇄합니다."); await shot(page, "3_기다리는중");
  await h.free(); has(await one(page), ["가상 방금 쓴 글"], "3"); await none(page, 1); await expect.soft(page.locator("dialog.confirm")).toHaveCount(0);
});

test("4 새 값을 받지 못함 → 앞 값으로 나가지 않고 까닭을 알림 · 다시 누르면 새 값으로 나감", async ({ page }) => {
  const id = await kid("가상끊김"); await open(page, "가상끊김"); await fix(id, 2, "가상B반"); const cut = async (r: Route) => ((r.request().postDataJSON?.() as J | null)?.action === "diagReport" ? r.fulfill({ status: 500, json: { ok: false, error: "가상 오류" } }) : r.fallback());
  await page.route(`${API}**`, cut); await press(page, "인쇄"); await none(page); await expect.poll(async () => (await heard(page)).join(" | "), LOAD).toContain("새 값을 받지 못해 인쇄하지 않았습니다. 다시 눌러 주세요."); await shot(page, "4_못받음");
  await page.setViewportSize({ width: 1280, height: 720 }); await shot(page, "4_못받음_1280"); await page.unroute(`${API}**`, cut); await press(page, "인쇄"); has(await one(page), ["가상B반"], "4");
});

test("5 새 값을 기다리는 사이 다음 학생으로 옮김 → 누구의 것도 나가지 않고 알림 · 옮긴 학생은 그대로 보임", async ({ page }) => {
  await kid("가상옮김둘"); await kid("가상옮김하나"); const v = await open(page, "가상옮김하나"), h = await holdAnswers(page, ["diagReport"]); await press(page, "인쇄"); await h.wait(1);
  const next = v.getByRole("button", { name: "다음 학생 ▶" }), to = (await next.isEnabled()) ? next : v.getByRole("button", { name: "◀ 앞 학생" }); await to.click(); await h.free(); await expect(v.locator(".pv-pages")).not.toContainText("가상옮김하나 앞 글", LOAD);
  await none(page); expect.soft((await heard(page)).join(" | ")).toContain("기다리는 사이 다른 학생으로 옮기거나 창을 닫아 인쇄하지 않았습니다.");
});

test("6 그사이 다른 분이 학급을 비움 → 학급이 빈 종이로 나가지 않고 학급 칸으로", async ({ page }) => {
  const id = await kid("가상빈학급"); const v = await open(page, "가상빈학급"); await fix(id, 1, ""); await press(page, "인쇄"); await none(page); expect.soft((await heard(page)).join(" | ")).toMatch(/학급이 (비어 있어|아직 저장되지 않아) 인쇄할 수 없습니다/); await expect.soft(v.getByTestId("diag-report-class")).toBeFocused();
});

test("7 혼자일 때: 고친 것이 없으면 묻지도 알리지도 않고 바로 나감 · 고치던 글이 있으면 전처럼 묻고 쓰던 글은 남음", async ({ page }) => {
  await kid("가상혼자"); const v = await open(page, "가상혼자"); await press(page, "인쇄"); has(await one(page), ["가상혼자 앞 글", "가상A반"], "3"); await expect.soft(page.locator("dialog.confirm")).toHaveCount(0); expect.soft(await heard(page)).toEqual([]);
  await v.getByTestId("diag-comment-overall").fill("가상 쓰던 글"); await press(page, "인쇄"); const ask = page.locator("dialog.confirm"); await expect(ask).toContainText("저장하지 않고 고치던 코멘트가 있습니다", LOAD); await ask.getByRole("button", { name: "인쇄", exact: true }).click(); has(await one(page, 2), ["가상혼자 앞 글"], "3");
  await expect.soft(v.getByTestId("diag-comment-overall")).toHaveValue("가상 쓰던 글");
});
