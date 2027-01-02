// 합격 사례 [문장 고치기]: 저장을 기다리는 사이 창을 닫고 다른 문장의 [고치기]를 열어 글을 침 → 앞 저장의 답이 그 창을 닫거나(쓰던 글이 사라짐) 그 창에 앞 문장의 까닭을 적지 않음(틀309).
//   됨 · 오류 · 같은 내용 · 먼저 고침. 이 화면은 작업공간 A 에만 있다. 자료는 모두 가상.
import { expect as base, test, type Page } from "@playwright/test";
import { type J, openAs, shooter } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API } from "./urls";

const expect = base.configure({ timeout: 15_000 }), OWNER = "owner@test.kr", db = testDb({ max: 1 }), shot = shooter("adm_exedit_late");
const WS = { weiz: "작업공간 A" } as const, ONE = "가상 첫 문장으로 물의 순환을 관찰함", TWO = "가상 둘째 문장으로 별자리를 관찰함", NEW1 = "가상 첫 문장을 고쳐 씀", NEW2 = "가상 둘째 문장에 치던 글";
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });
test.beforeAll(async () => { test.setTimeout(180_000); resetDb(); await db`update core.workspace_areas set ready = true where area in ('admission', 'students')`; });
test.beforeEach(async () => {
  await db`delete from admission.exemplars`;
  for (const ws of Object.keys(WS)) for (const t of [ONE, TWO]) await db`insert into admission.exemplars (workspace_id, file_id, category, kind, outcome, content, created_by) values (${ws}, null, 'sci_research', 'text', '', ${t}, ${OWNER})`;
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));
test.afterAll(() => db.end());

const ed = (p: Page) => p.getByRole("dialog", { name: "문장 고치기" }), box = (p: Page) => ed(p).getByLabel("고칠 내용"), toasts = (p: Page) => p.locator("#toasts");
/** 지금 창에 보이는 까닭(알림 상자 밖) */
const said = (p: Page) => ed(p).evaluate((d) => [...d.querySelectorAll("[role=alert]")].filter((x) => !x.closest("#toasts") && x.getClientRects().length).map((x) => x.textContent?.trim()));
const texts = async (ws: string) => (await db`select content from admission.exemplars where workspace_id = ${ws} order by id`).map((r) => r.content as string);

for (const [ws, W] of Object.entries(WS)) for (const [what, fake, say] of [
  ["됨", null, "앞서 고친 문장을 저장했습니다"],
  ["오류", { status: 500, json: { ok: false, error: "가상 서버 오류" } }, "앞서 고친 문장은 저장하지 못했습니다"],
  ["같은 내용", { status: 409, json: { ok: false, error: "같은 내용이 이미 있습니다.", code: "conflict" } }, "앞서 고친 문장은 저장하지 못했습니다"],
  ["먼저 고침", "other", "앞서 고친 문장은 저장하지 못했습니다"]] as [string, { status: number; json: J } | "other" | null, string][])
  test(`${W} 문장 고치기 저장 답(${what})을 기다리는 사이 다른 문장을 열어 글을 침: 그 창과 친 글이 남고, 그 글은 그 문장에 저장됨`, async ({ page: p }) => {
    await openAs(p, OWNER, `/#/${ws}/record/exemplars`, 60_000);
    const card = p.getByLabel("저장된 문장"), fix = (t: string) => card.locator("tbody tr").filter({ hasText: t }).getByRole("button", { name: "고치기" });
    await card.getByLabel("분류", { exact: true }).selectOption(""); await expect(card.locator("tbody tr")).toHaveCount(2);
    let free = () => {}, sent = 0; const gate = new Promise<void>((ok) => { free = ok; });
    await p.route(API, async (r) => {
      const b = r.request().postDataJSON() as J | null; if (b?.action !== "admExUpdate" || sent) return r.fallback();
      sent++; if (fake && fake !== "other") { await gate; return r.fulfill(fake); }
      if (fake === "other") await db`update admission.exemplars set content = '가상으로 먼저 고친 글', ver = ver + 1 where id = ${b.id}`; // 그새 다른 선생님이 고침
      const res = await r.fetch(); await gate; return r.fulfill({ response: res });
    });
    await fix(ONE).click(); await box(p).fill(NEW1); await ed(p).getByRole("button", { name: "저장", exact: true }).click(); await expect.poll(() => sent).toBe(1);
    await ed(p).getByRole("button", { name: "취소" }).click(); await p.getByRole("button", { name: "닫기", exact: true }).last().click(); await expect(ed(p)).toHaveCount(0);
    await fix(TWO).click(); await expect(box(p)).toHaveValue(TWO); await box(p).fill(NEW2); free(); await p.waitForTimeout(1200); await shot(p, `${ws}_309_${what.replace(" ", "_")}`);
    await expect(ed(p), "둘째 문장의 창이 그대로 열려 있음").toBeVisible(); await expect(box(p)).toHaveValue(NEW2); expect(await said(p), "앞 문장의 까닭이 이 창에 뜨지 않음").toEqual([]);
    await expect(toasts(p)).toContainText(say); if (fake === "other") await expect(card).toContainText("다른 분이 이 문장을 먼저 고쳤습니다");
    await ed(p).getByRole("button", { name: "저장", exact: true }).click(); await expect(ed(p)).toHaveCount(0);
    expect(await texts(ws)).toEqual([what === "됨" ? NEW1 : fake === "other" ? "가상으로 먼저 고친 글" : ONE, NEW2]);
  });

for (const [ws, W] of Object.entries(WS))
  test(`${W} 문장을 고쳐 저장한 바로 뒤(목록이 새로 오기 전) 다시 [고치기]: 방금 저장한 글로 열리고, 분류만 바꿔 저장해도 그 글이 앞 글로 돌아가지 않음`, async ({ page: p }) => {
    await openAs(p, OWNER, `/#/${ws}/record/exemplars`, 60_000);
    const card = p.getByLabel("저장된 문장"); await card.getByLabel("분류", { exact: true }).selectOption(""); await expect(card.locator("tbody tr")).toHaveCount(2);
    const at = await card.locator("tbody tr").evaluateAll((L, t) => L.findIndex((x) => x.textContent!.includes(t)), ONE), fix = card.locator("tbody tr").nth(at).getByRole("button", { name: "고치기" });
    let free = () => {}, held = 0; const gate = new Promise<void>((ok) => { free = ok; });
    await fix.click(); await expect(box(p)).toHaveValue(ONE); await box(p).fill(NEW1);
    await p.route(API, async (r) => { const b = r.request().postDataJSON() as J | null; if (b?.action !== "admExList") return r.fallback(); held++; const res = await r.fetch(); await gate; return r.fulfill({ response: res }); });
    await ed(p).getByRole("button", { name: "저장", exact: true }).click(); await expect(ed(p)).toHaveCount(0); await expect.poll(() => held).toBeGreaterThan(0); expect(await texts(ws)).toEqual([NEW1, TWO]);
    await fix.click(); await shot(p, `${ws}_저장_바로뒤_다시_열기`); await expect.soft(box(p), "방금 저장한 글로 열림").toHaveValue(NEW1);
    await ed(p).getByLabel("고칠 분류").selectOption("math_research"); await ed(p).getByRole("button", { name: "저장", exact: true }).click(); await expect(ed(p)).toHaveCount(0); free();
    expect(await texts(ws), "방금 고친 글이 앞 글로 덮이지 않음").toEqual([NEW1, TWO]);
  });
