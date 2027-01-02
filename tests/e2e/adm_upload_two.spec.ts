// 생기부 올리기: 파일이 저장소에 다 오르기 전에 창을 닫고 다음 일을 할 때(할 일 목록 157번).
//   다른 학생의 올리기 창은 열린 채 고른 파일이 남는가 · 저마다 그 학생에게 오르는가 · 오르는 것이 하나라도 남았으면 탭을 닫을 때 묻는가 · 닫은 뒤 실패하면 어느 학생인지 알리는가 · 같은 학생의 창을 다시 열면 올리는 중임이 보이는가.
//   저장소와 등록 답은 흉내(AI 키 없음) — 무엇을 어느 학생에게 보냈는지 센다. 자료는 모두 지어낸 가상 자료.
import { expect as base, test, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API, WEB } from "./urls";

const expect = base.configure({ timeout: 15_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("adm_upload_two");
const A = "가상올림갑", B = "가상올림을", WS = [["weiz", "작업공간 A"], ["yonsei", "작업공간 B"]] as const;
type Ws = (typeof WS)[number][0];
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });
test.beforeAll(async ({ playwright }) => {
  test.setTimeout(180_000); resetDb(); await db`update core.workspace_areas set ready = true where area in ('admission', 'students')`;
  S.rq = await playwright.request.newContext(); const tk = await token(S.rq, OWNER, "원장");
  for (const [ws] of WS) for (const n of [A, B]) { const id = S[`${ws} ${n}`] = (await apiCall(S.rq, "studentSave", { name: n, school_name: "가상중학교" }, tk, ws)).id; await apiCall(S.rq, "studentTrackSave", { student_id: id, school_year: 2028 }, tk, ws); }
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });

interface Store { /** 그 학생의 올림을 끝냄(ok = 저장소가 받음) */ end: (n: string, ok?: boolean) => void; puts: string[]; adds: string[] }
/** AI 잠금을 풀고, 저장소에 올리는 것을 학생마다 붙잡는다. puts = 오르기 시작한 학생 · adds = 등록한 '학생 파일' */
async function store(p: Page, ws: Ws): Promise<Store> {
  const gate: Record<string, { go: (ok: boolean) => void; wait: Promise<boolean> }> = {}, puts: string[] = [], adds: string[] = [], who = (id: unknown) => (id === S[`${ws} ${A}`] ? A : B);
  for (const n of [A, B]) { let go = (_: boolean) => {}; const wait = new Promise<boolean>((ok) => { go = ok; }); gate[n] = { go, wait }; }
  await p.route(API, async (r) => {
    const b = r.request().postDataJSON() as J | null;
    if (b?.action === "admUploadUrl") return r.fulfill({ json: { ok: true, path: `${b.student_id}/9_up.pdf`, url: `${WEB}/__fake_store/${who(b.student_id) === A ? "a" : "b"}` } });
    if (b?.action === "admRecordAdd") { adds.push(`${who(b.student_id)} ${b.src_name} ${who(String(b.path).split("/")[0])}`); return r.fulfill({ json: { ok: true, job_id: null } }); }
    if (b?.action !== "admStudent" && b?.action !== "admList") return r.fallback();
    const res = await r.fetch(); return r.fulfill({ response: res, json: { ...(await res.json()), ai: true, ready: { parse: null, diag: null } } });
  });
  await p.route(`${WEB}/__fake_store/*`, async (r) => { const n = r.request().url().endsWith("/a") ? A : B; puts.push(n); const ok = await gate[n].wait; return ok ? r.fulfill({ status: 200, body: "{}" }) : r.abort(); });
  return { end: (n, ok = true) => gate[n].go(ok), puts, adds };
}
const pdf = (name: string) => ({ name, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 가상") }), win = (p: Page, n: string) => p.getByRole("dialog", { name: new RegExp(`^${n} 생기부`) }), toasts = (p: Page) => p.locator("#toasts"), send = (d: Locator) => d.getByRole("button", { name: "올리기", exact: true });
/** 목록 줄의 [생기부 올리기] → 그 학생의 창에 파일을 고름 */
async function open(p: Page, ws: Ws, n: string, file: string): Promise<Locator> {
  const btn = p.locator("main tbody tr").filter({ hasText: n }).getByRole("button", { name: "생기부 올리기" }), d = win(p, n);
  if (ws === "weiz") { const ch = p.waitForEvent("filechooser"); await btn.click(); await (await ch).setFiles(pdf(file)); await d.getByLabel("반영 학기").selectOption("ALL"); } else { await btn.click(); await d.locator("input[type=file]").setInputFiles(pdf(file)); }
  await expect(d).toContainText(file); return d;
}
/** 올리는 중에 창을 닫음 */
async function shut(p: Page, d: Locator): Promise<void> { await p.keyboard.press("Escape"); await p.getByRole("dialog").filter({ hasText: "저장은 끝까지 됩니다" }).getByRole("button", { name: "닫기", exact: true }).last().click(); await expect(d).toHaveCount(0); }
/** 탭을 닫으려 하면 묻는가 */
const asks = (p: Page) => p.evaluate(() => { const e = new Event("beforeunload", { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; });

for (const [ws, ko] of WS) {
  const list = async (p: Page) => { const s = await store(p, ws); await openAs(p, OWNER, `/#/${ws}/record`, 60_000); return s; };
  test(`${ko}: 앞 학생의 파일이 오르는 사이 닫고 다른 학생의 창을 열면, 앞 것이 끝나도 창과 고른 파일이 그대로이고 저마다 그 학생에게 오름`, async ({ page: p }) => {
    const s = await list(p), a = await open(p, ws, A, "가상 갑.pdf"); await send(a).click(); await expect.poll(() => s.puts).toEqual([A]); await shut(p, a);
    const b = await open(p, ws, B, "가상 을.pdf"); await expect(send(b)).toBeEnabled(); s.end(A); await expect(toasts(p)).toContainText("올렸습니다"); await p.waitForTimeout(800); await shot(p, `둘째창_${ws}`);
    await expect(b, "둘째 학생의 창이 열린 채").toBeVisible(); await expect(b, "고른 파일이 그대로").toContainText("가상 을.pdf");
    await send(b).click(); await expect.poll(() => s.puts).toEqual([A, B]); s.end(B); await expect(b, "그 학생의 창은 올린 뒤 닫힘").toHaveCount(0); expect(s.adds).toEqual([`${A} 가상 갑.pdf ${A}`, `${B} 가상 을.pdf ${B}`]);
  });
  test(`${ko}: 둘을 함께 올릴 때 하나가 먼저 끝나도, 오르는 것이 남았으면 탭을 닫을 때 물음 · 다 끝나면 묻지 않음`, async ({ page: p }) => {
    const s = await list(p), a = await open(p, ws, A, "가상 갑.pdf"); await send(a).click(); await expect.poll(() => s.puts).toEqual([A]); await shut(p, a); expect(await asks(p), "창을 닫아도 오르는 중이면 물음").toBe(true);
    const b = await open(p, ws, B, "가상 을.pdf"); await send(b).click(); await expect.poll(() => s.puts).toEqual([A, B]); s.end(B); await expect(b).toHaveCount(0);
    expect.soft(await asks(p), "앞 학생의 파일이 아직 오르는 중").toBe(true); s.end(A); await expect.poll(() => s.adds.length).toBe(2); await p.waitForTimeout(300); expect(await asks(p), "다 끝남").toBe(false);
  });
  test(`${ko}: 창을 닫은 뒤 앞 학생의 파일이 오르지 못하면 어느 학생인지 알리고, 다른 학생의 창에는 적지 않음`, async ({ page: p }) => {
    const s = await list(p), a = await open(p, ws, A, "가상 갑.pdf"); await send(a).click(); await expect.poll(() => s.puts).toEqual([A]); await shut(p, a);
    const b = await open(p, ws, B, "가상 을.pdf"); s.end(A, false); await p.waitForTimeout(1500); await shot(p, `앞실패_${ws}`); await expect(b.locator(".db"), "둘째 학생의 칸에는 적지 않음").not.toContainText("올리지 못했습니다", { timeout: 1000 });
    await expect(toasts(p)).toContainText(A); await expect(toasts(p)).toContainText("올리지 못했습니다"); await expect(b).toContainText("가상 을.pdf"); expect(s.adds).toEqual([]);
  });
  test(`${ko}: 오르는 사이 같은 학생의 창을 다시 열면 올리는 중임이 보이고 [올리기]가 눌리지 않음 · 끝나면 닫힘`, async ({ page: p }) => {
    const s = await list(p), a = await open(p, ws, A, "가상 갑.pdf"); await send(a).click(); await expect.poll(() => s.puts).toEqual([A]); await shut(p, a);
    const btn = p.locator("main tbody tr").filter({ hasText: A }).getByRole("button", { name: "생기부 올리기" }); if (ws === "weiz") { const ch = p.waitForEvent("filechooser"); await btn.click(); await (await ch).setFiles(pdf("가상 갑 둘째.pdf")); } else await btn.click();
    await expect(a).toBeVisible(); await shot(p, `같은학생_${ws}`); await expect.soft(a).toContainText("올리는 중", { timeout: 3000 }); await expect.soft(send(a)).toBeDisabled({ timeout: 3000 }); s.end(A); await expect(a).toHaveCount(0); expect(s.adds).toEqual([`${A} 가상 갑.pdf ${A}`]);
  });
}
/** 작업공간 B 학생 화면 안의 올리기 칸(창이 아님)에 파일을 골라 올림 */
async function inCard(p: Page): Promise<{ s: Store; card: Locator }> {
  const s = await store(p, "yonsei"), card = p.getByLabel("올린 생기부"); await openAs(p, OWNER, `/#/yonsei/record/${S[`yonsei ${A}`]}`, 60_000); await card.getByRole("button", { name: "생기부 올리기" }).click();
  await card.locator("input[type=file]").setInputFiles(pdf("가상 칸.pdf")); await send(card).click(); await expect.poll(() => s.puts).toEqual([A]); return { s, card };
}
test("작업공간 B 학생 화면의 올리기 칸: 그대로 있을 때 실패하면 칸에만 까닭이 나옴", async ({ page: p }) => {
  const { s, card } = await inCard(p); s.end(A, false); await expect(card.getByRole("alert")).toContainText("파일을 올리지 못했습니다"); await p.waitForTimeout(500); await expect(toasts(p)).toBeEmpty({ timeout: 500 }); await expect(send(card)).toBeEnabled();
});
test("작업공간 B 학생 화면의 올리기 칸: 오르는 사이 다른 메뉴로 간 뒤 실패하면 어느 학생인지 알림", async ({ page: p }) => {
  const { s } = await inCard(p); await p.evaluate(() => { location.hash = "#/yonsei/students"; }); await expect(p.locator("main")).toContainText(B); s.end(A, false); await expect(toasts(p)).toContainText(A); await expect(toasts(p)).toContainText("올리지 못했습니다"); await shot(p, "칸_옮긴뒤실패");
});
