// 입시 › 자소서 보기의 [인쇄] · [PDF로 저장](할 일 목록 150번): 누른 뒤 로고를 기다리는 사이 다른 학생 자소서를 열어도 종이의 이름 · 글 · 파일 이름이 모두 누른 학생 것인지.
//   새로 받는 사이 옮기면 까닭을 알리고 안 나가는지, 앞의 것을 만드는 동안 누른 둘째 누름이 말없이 버려지지 않는지도 본다. 자료는 모두 가상.
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API } from "./urls";

const expect = base.configure({ timeout: 15_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("essay_print_kid");
const A = "가상종이갑", B = "가상종이을", Q = "가상 지원 동기", WS = { weiz: { name: "작업공간 A", s: "가상종이과학고" }, yonsei: { name: "작업공간 B", s: "가상종이외고" } } as const;
type Ws = keyof typeof WS;
const BOTH = Object.keys(WS) as Ws[], text = (n: string) => `${n} 학생이 쓴 가상 자소서 글입니다.`;
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });
test.beforeAll(async () => {
  test.setTimeout(180_000); resetDb(); await db`update core.workspace_areas set ready = true where area in ('admission', 'students')`;
  const rq = S.rq = await rqNew.newContext(), tk = await token(rq, OWNER, "원장");
  for (const ws of BOTH) {
    const call = (a: string, b: J = {}) => apiCall(rq, a, b, tk, ws);
    await call("admEssaySchoolSave", { school_name: WS[ws].s, school_year: null, include_spaces: true, questions: [{ label: Q, content: "가상 문항 내용입니다.", limit_chars: 500, details: [] }] });
    for (const n of [A, B]) {
      const id = S[`${ws} ${n}`] = (await call("studentSave", { name: n, school_name: "가상중학교" })).id; await call("studentTrackSave", { student_id: id, school_year: 2028 });
      const r = ((await call("admList")).rows as J[]).find((x) => x.student_id === id)!; S[`${ws} ${n} 등록`] = r.track_id;
      await call("admProfileSave", { track_id: r.track_id, ver: r.ver, track_ver: r.track_ver, target_school: WS[ws].s });
      await db`insert into admission.essays (track_id, school_name, question_label, content, writer) values (${r.track_id}, ${WS[ws].s}, ${Q}, ${text(n)}, '학생')`;
    }
  }
});
// 인쇄 창은 열지 않고 종이 글만 적음. PDF 로 저장할 종이(.paper-shot)는 가린 자리(shadow root)에 만들어졌다 없어지므로 지켜보다 적음
test.beforeEach(({ page }) => page.addInitScript(() => {
  const w = window as unknown as { __out: string[] }; w.__out = [];
  window.print = () => { w.__out.push(document.querySelector("#paper-print")?.textContent ?? ""); };
  const open = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (init) {
    const root = open.call(this, init); let at = -1;
    new MutationObserver(() => { const t = root.querySelector(".paper-shot")?.textContent ?? ""; if (!t) return; if (at < 0) at = w.__out.push(t) - 1; else if (t.length > w.__out[at].length) w.__out[at] = t; }).observe(root, { childList: true, subtree: true, characterData: true });
    return root;
  };
}));
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });

const at = (ws: Ws, n: string) => `#/${ws}/essay/${S[`${ws} ${n}`]}/${S[`${ws} ${n} 등록`]}/view`, go = (p: Page, h: string) => p.evaluate((x) => { location.hash = x; }, h);
const out = (p: Page) => p.evaluate(() => (window as unknown as { __out: string[] }).__out), btn = (p: Page, t: string) => p.locator(".head").getByRole("button", { name: t, exact: true }), seen = (p: Page) => p.locator("main.main .ev-page"), toasts = (p: Page) => p.locator("#toasts");
/** action 의 답을 붙잡음(pred 에 맞는 것만) */
async function hold(p: Page, action: string, pred: (b: J) => boolean = () => true) {
  let free = () => {}, n = 0; const gate = new Promise<void>((ok) => { free = ok; });
  await p.route(API, async (r) => { const b = r.request().postDataJSON() as J | null; if (b?.action !== action || !pred(b)) return r.fallback(); n++; const res = await r.fetch(); await gate; return r.fulfill({ response: res }); });
  return { free: () => free(), sent: () => n };
}
/** 갑의 보기 화면을 로고를 기다리는 채로 연다 */
async function openHeld(p: Page, ws: Ws) { const h = await hold(p, "brandGet"); await openAs(p, OWNER, `/${at(ws, A)}`, 60_000); await expect(seen(p)).toContainText(text(A)); expect(h.sent(), "로고를 기다리는 중").toBeGreaterThan(0); return h; }
/** 누르고, 새로 받은 글이 온 뒤까지 */
async function press(p: Page, t: string): Promise<void> { const r = p.waitForResponse((x) => (x.request().postDataJSON() as J | null)?.action === "admEssayGet"); await btn(p, t).click(); await r; await p.waitForTimeout(300); }
const kids = (s: string) => [A, B].filter((n) => s.includes(n)), files = (p: Page) => { const f: string[] = []; p.on("download", (d) => f.push(d.suggestedFilename())); return f; };

for (const ws of BOTH) for (const t of ["인쇄", "PDF로 저장"]) {
  test(`${WS[ws].name} [${t}] 뒤 로고를 기다리는 사이 다른 학생 자소서를 엶: 종이의 이름 · 글이 모두 누른 학생 것`, async ({ page: p }) => {
    const f = files(p), h = await openHeld(p, ws); await press(p, t);
    await go(p, at(ws, B)); await expect(seen(p)).toContainText(text(B)); h.free();
    await expect.poll(async () => (await out(p)).length).toBe(1); await p.waitForTimeout(800); const [s] = await out(p);
    expect(kids(s), "종이에 나온 학생").toEqual([A]); expect(s).toContain(text(A)); if (t !== "인쇄") { await expect.poll(() => f.length).toBe(1); expect(f[0]).toContain(A); await expect(toasts(p)).toContainText(A); }
    await shot(p, `${ws}_${t === "인쇄" ? "인쇄" : "PDF"}_옮긴뒤`);
  });
}

for (const t of ["인쇄", "PDF로 저장"]) {
  test(`[${t}]를 누르고 새로 받는 사이 다른 학생을 엶: 나가지 않고 까닭을 알림`, async ({ page: p }) => {
    const f = files(p); await openAs(p, OWNER, `/${at("weiz", A)}`, 60_000); await expect(seen(p)).toContainText(text(A));
    const h = await hold(p, "admEssayGet", (b) => String(b.track_id) === String(S[`weiz ${A} 등록`])); await btn(p, t).click(); await expect.poll(h.sent).toBe(1);
    await go(p, at("weiz", B)); await expect(seen(p)).toContainText(text(B)); h.free(); await expect(toasts(p)).toContainText(`${A} 학생 자소서는 ${t === "인쇄" ? "인쇄" : "저장"}하지 않았습니다`);
    await shot(p, `받는사이_${t === "인쇄" ? "인쇄" : "PDF"}`); await p.waitForTimeout(800); expect([await out(p), f]).toEqual([[], []]);
  });
  test(`[${t}]를 기다리는 사이 다른 학생에서 또 누름: 둘째가 버려졌다고 알리고, 끝난 뒤 다시 누르면 나감`, async ({ page: p }) => {
    const h = await openHeld(p, "weiz"); await press(p, t); await go(p, at("weiz", B)); await expect(seen(p)).toContainText(text(B)); await press(p, t);
    await expect(toasts(p)).toContainText(t === "인쇄" ? "앞의 인쇄를 준비하는 중입니다" : "앞의 PDF를 만드는 중입니다"); await shot(p, `둘째누름_${t === "인쇄" ? "인쇄" : "PDF"}`); h.free();
    await expect.poll(async () => (await out(p)).map(kids)).toEqual([[A]]); if (t === "인쇄") await p.evaluate(() => dispatchEvent(new Event("afterprint"))); else await expect(toasts(p)).toContainText("PDF를 저장했습니다");
    await p.waitForTimeout(500); await press(p, t); await expect.poll(async () => (await out(p)).map(kids)).toEqual([[A], [B]]);
  });
}
