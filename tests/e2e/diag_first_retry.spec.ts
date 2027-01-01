// 온라인 진단을 처음 여는 순간 시험지 목록을 못 받으면(인터넷 끊김 · 서버 오류 500) 그 글 자리에 [다시 불러오기] — 누르면 처음 받기를 다시 한다.
//   전에는 글만 남아(문항 관리는 '불러오는 중'이 끝없이) 화면을 새로 고쳐야 했다. 자료는 모두 지어낸 가상 자료. AI 는 부르지 않는다.
// 저장의 답만 끊긴 뒤(서버에는 들어감): 새 시험지 · 입장 코드는 값을 고쳐 다시 눌러도 하나 · 응시 기록 고치기는 다시 눌러도 '다른 분이 고쳤다'고 하지 않는다.
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagPaper, WS } from "./diag_kit";
import { API } from "./urls";
import { resetDb } from "./fixtures";
import { type Fail, failAction } from "./save_walk_kit";

test.describe.configure({ mode: "serial", timeout: 150_000 });
test.use({ actionTimeout: 30_000, viewport: { width: 1707, height: 897 } });
const LOAD = { timeout: 30_000 }, snap = shooter("diag_first_retry");
const SAY: Record<Fail, string> = { cut: "서버에 연결하지 못했습니다", "500": "가상 서버 오류" };
/** 두 너비 사진: 1707 · 1280 */
const shot = async (p: Page, name: string) => { await snap(p, name); await p.setViewportSize({ width: 1280, height: 800 }); await snap(p, `${name}_1280`); await p.setViewportSize({ width: 1707, height: 897 }); };

/** 그 동작을 서버까지 보내고 답만 끊는다 — off() 부터는 답을 받는다 */
async function loseAnswer(page: Page, action: string): Promise<{ sent: J[]; off: () => void }> {
  const s = { sent: [] as J[], on: true };
  await page.route((u) => u.href === API, async (r) => {
    const b = r.request().postDataJSON() as J | null;
    if (b?.action !== action) return r.fallback();
    s.sent.push(b);
    if (!s.on) return r.fallback();
    await r.fetch(); await r.abort("internetdisconnected");
  });
  return { sent: s.sent, off: () => { s.on = false; } };
}
const S = { owner: "", pid: 0 };

test.beforeAll(async ({ playwright }) => {
  resetDb();
  const rq = await playwright.request.newContext(), T = await diagAccounts(rq, "dfr");
  S.owner = T.owner;
  S.pid = (await diagPaper(rq, T.owner, "가상 진단 갑", 40)).pid;
  await diagPaper(rq, T.owner, "가상 진단 을", 40);
  await rq.dispose();
});

for (const [how, screens] of [["cut", ["sessions", "manual", "questions"]], ["500", ["report", "stats", "questions"]]] as const) {
  test(`본문의 [다시 불러오기](${how}): 아직 안 되면 글과 단추가 남고, 되면 시험지를 고르는 화면이 열림`, async ({ page }) => {
    await openAs(page, "owner@test.kr", `/#/${WS}/home`);
    for (const s of screens) {
      await page.goto("about:blank"); // 화면이 들고 있던 목록까지 버리고 처음 여는 때로
      const f = await failAction(page, "bankPapers", how);
      await page.goto(`/#/${WS}/diag/${s}`);
      const main = page.locator("main.main"), box = main.getByRole("alert"), again = page.getByRole("button", { name: "다시 불러오기", exact: true });
      await expect(box, s).toContainText(SAY[how], LOAD);
      await expect(again, `${s}: 단추는 하나`).toHaveCount(1);
      await expect(page.getByTestId("diag-paper-pick")).toContainText("불러오지 못했습니다");
      await expect(main, `${s}: 못 받았는데 고르라고 하지 않음`).not.toContainText("고르세요");
      if (s !== "questions" || how === "500") await shot(page, `${how}_${s}`);
      const had = f.hit.length;
      await again.click();
      await expect.poll(() => f.hit.length, { message: `${s}: 다시 받기를 보냄`, ...LOAD }).toBeGreaterThan(had);
      await expect(box, `${s}: 아직 안 되면 그대로`).toContainText(SAY[how], LOAD);
      f.off();
      await again.click();
      await expect(page.getByTestId("diag-pick-list").getByRole("link"), `${s}: 열림`).toHaveCount(2, LOAD);
      await expect(box).toHaveCount(0);
    }
  });
}

test("본문이 따로 열리는 화면(응시 기록)은 왼쪽 시험지 칸 아래에 [다시 불러오기]: 누르면 시험지를 고를 수 있음", async ({ page }) => {
  const f = await failAction(page, "bankPapers", "cut");
  await openAs(page, "owner@test.kr", `/#/${WS}/diag/attempts`);
  const pick = page.getByTestId("diag-paper-pick"), again = page.locator(".diag-pick + button", { hasText: "다시 불러오기" });
  await expect(again).toBeVisible(LOAD);
  await page.waitForTimeout(1000); // 붉은 줄은 실패 0.3초 뒤에 뜬다
  await expect(page.locator("#net .net-band"), "까닭은 왼쪽 칸이 알림 — 본문은 새로 받은 자료라 '앞 자료입니다' 붉은 줄이 뜨지 않음").toHaveCount(0);
  await expect(page.locator("main.main")).toContainText("아직 응시 기록이 없습니다.");
  await shot(page, "cut_attempts");
  f.off();
  await again.click();
  await expect(pick.locator("option", { hasText: "가상 진단" })).toHaveCount(2, LOAD);
  await expect(again).toHaveCount(0);
});

test("왼쪽 목록을 접어 시험지 칸이 안 보이면 붉은 줄이 알림", async ({ page }) => {
  await openAs(page, "owner@test.kr", `/#/${WS}/diag/attempts`);
  await page.getByRole("button", { name: "화면 목록 접기" }).click();
  await failAction(page, "bankPapers", "cut"); await page.reload();
  await expect(page.locator("#net .net-band")).toContainText(SAY.cut, LOAD);
  await expect(page.getByTestId("diag-paper-pick")).toBeHidden();
  await page.getByRole("button", { name: "화면 목록 펼치기" }).click();
});

test("답만 끊긴 뒤 값을 고쳐 다시 누르면: 새 시험지 하나(고친 이름) · 발급 줄 하나(새 코드가 보임)", async ({ page, request }) => {
  const call = (action: string, b: J = {}) => apiCall(request, action, b, S.owner, WS);
  await openAs(page, "owner@test.kr", `/#/${WS}/diag/papers`);
  await page.getByTestId("diag-paper-new").click(LOAD);
  const np = page.getByRole("dialog"), name = np.getByTestId("diag-paper-name"), made = np.getByTestId("diag-paper-save");
  const a = await loseAnswer(page, "bankPaperSave");
  await name.fill("가상 끊긴지"); await made.click();
  await expect(np.getByRole("alert")).toContainText(SAY.cut, LOAD);
  a.off();
  await name.fill("가상 끊긴지 고침"); await made.click();
  await expect(np).toHaveCount(0, LOAD);
  expect(a.sent.at(-1)!.was_keys, "답을 못 받은 앞 열쇠를 함께 보냄").toEqual([a.sent[0]!.client_key]);
  expect((await call("bankPapers")).rows.map((r: J) => r.name).filter((x: string) => x.startsWith("가상 끊긴지"))).toEqual(["가상 끊긴지 고침"]);
  await expect(page.locator("#net .net-band"), "앞 저장이 들어간 것을 알았으므로 붉은 줄 없음").toHaveCount(0);
  await page.goto(`/#/${WS}/diag/sessions?p=${S.pid}`);
  await page.getByTestId("diag-issue").click(LOAD);
  const d = page.getByRole("dialog"), who = d.getByTestId("diag-taker"), c = await loseAnswer(page, "diagSessionIssue");
  await who.fill("가상끊긴이"); await d.getByTestId("diag-issue-go").click();
  await expect(d.getByRole("alert")).toContainText(SAY.cut, LOAD);
  c.off();
  await who.fill("가상끊긴이둘"); await d.getByTestId("diag-issue-go").click();
  await expect(page.getByTestId("diag-code")).toHaveText(/\S{4} \S{4}/, LOAD);
  expect((await call("diagSessions", { paper_id: S.pid })).rows.map((r: J) => r.taker_name)).toEqual(["가상끊긴이둘"]);
});

test("응시 기록 고치기: 답만 끊긴 뒤 그대로 다시 눌러도, 더 고쳐 눌러도 저장됨(다른 분이 고쳤다고 하지 않음)", async ({ page, request }) => {
  const call = (action: string, b: J = {}) => apiCall(request, action, b, S.owner, WS);
  await call("diagManualSave", { paper_id: S.pid, client_key: "e2edfrmanual1", values: { taker_name: "가상고칠이", grade: "중2", class_name: "", test_date: "2026-12-01", mode: "sections", sections: { Reading: 1 } } });
  await openAs(page, "owner@test.kr", `/#/${WS}/diag/attempts?p=${S.pid}`);
  const body = page.locator("body"), names = async () => (await call("diagAttempts", { paper_id: S.pid })).rows.map((r: J) => [r.taker_name, String(r.test_date).slice(0, 10)]);
  let now = "가상고칠이";
  for (const [lost, next, day] of [["가상고친이", "가상고친이", "2026-12-01"], ["가상고친셋", "가상고친넷", "2026-12-05"]] as const) {
    await page.getByRole("button", { name: `${now} 고치기` }).click(LOAD);
    const d = page.getByRole("dialog"), name = d.getByTestId("diag-att-name"), save = d.getByTestId("diag-att-save"), s = await loseAnswer(page, "diagAttemptSave");
    await name.fill(lost); await save.click();
    await expect(d.getByRole("alert")).toContainText(SAY.cut, LOAD);
    expect((await names())[0]![0], "앞 저장은 들어감").toBe(lost);
    s.off();
    await name.fill(next); await d.getByLabel("응시일").fill(day); await save.click();
    await expect(d).toHaveCount(0, LOAD);
    await expect(body).not.toContainText("그사이 다른 분이");
    expect(await names()).toEqual([[next, day]]);
    now = next;
  }
});
