// 답이 늦은 사이 다른 학생으로 옮겨도 앞 학생의 것이 지금 학생에게 들어가거나, 치던 글을 지우거나, 복사한 링크를 덮지 않음.
//   ① 첨삭 달기의 '함께 저장'(틀303) ② 자소서 저장(틀302) — 됨 · 오류 · 막힘(409) ③ 학생 링크 · 문자 글 · 새 링크 복사(틀298)
//   진짜 시험 서버에 저장하고 DB 로 확인한다. 두 학생은 지원학교가 같다(다르면 서버가 막음). 자료는 모두 가상.
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API } from "./urls";

const expect = base.configure({ timeout: 15_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("adm_right_student");
const A = "가상바른갑", B = "가상바른을", Q = "가상 문항", OLD = { [A]: "갑의 가상 처음 글입니다.", [B]: "을의 가상 처음 글입니다." } as Record<string, string>;
const WS = { weiz: { name: "작업공간 A", s: "가상바른과학고" }, yonsei: { name: "작업공간 B", s: "가상바른외고" } } as const;
type Ws = keyof typeof WS;
const BOTH = Object.keys(WS) as Ws[];
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });

let tk = "";
const call = (ws: Ws, a: string, b: J = {}) => apiCall(S.rq, a, b, tk, ws), tid = (ws: Ws, n: string) => S[`${ws} ${n}`] as number, sid = (ws: Ws, n: string) => S[`${ws} ${n} 학생`] as string;
test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  await db`update core.workspace_areas set ready = true where area in ('admission', 'students')`;
  const rq = S.rq = await rqNew.newContext(); tk = await token(rq, OWNER, "원장");
  for (const ws of BOTH) {
    await call(ws, "admEssaySchoolSave", { school_name: WS[ws].s, school_year: null, include_spaces: true, questions: [{ label: Q, content: "가상 내용", limit_chars: 800, details: [] }] });
    for (const n of [A, B]) {
      const id = S[`${ws} ${n} 학생`] = (await call(ws, "studentSave", { name: n, school_name: "가상중학교" })).id;
      await call(ws, "studentTrackSave", { student_id: id, school_year: 2028 });
      const r = ((await call(ws, "admList")).rows as J[]).find((x) => x.student_id === id)!; S[`${ws} ${n}`] = r.track_id;
      await call(ws, "admProfileSave", { track_id: r.track_id, ver: r.ver, track_ver: r.track_ver, target_school: WS[ws].s });
    }
  }
});
test.beforeEach(async () => {
  await db`delete from admission.annotations`; await db`delete from admission.essays`;
  for (const ws of BOTH) for (const n of [A, B]) await db`insert into admission.essays (track_id, school_name, question_label, content, writer) values (${tid(ws, n)}, ${WS[ws].s}, ${Q}, ${OLD[n]}, '학생')`;
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });

const at = (ws: Ws, n: string) => `#/${ws}/essay/${sid(ws, n)}/${tid(ws, n)}`, go = (p: Page, h: string) => p.evaluate((x) => { location.hash = x; }, h);
const head = (p: Page) => p.locator(".head h1, .head h2").first(), toasts = (p: Page) => p.locator("#toasts"), late = (p: Page) => p.waitForTimeout(1200), body = (p: Page) => p.getByRole("textbox", { name: "자소서 글" });
const last = async (ws: Ws, n: string) => (await db`select content from admission.essays where track_id = ${tid(ws, n)} order by id desc limit 1`)[0].content as string;
const marks = async (ws: Ws, n: string) => (await db`select quote from admission.annotations where track_id = ${tid(ws, n)}`).map((x) => x.quote as string);
/** action 의 첫 답을 붙잡음. fake = 서버에 보내지 않고 이 답을 줌. got = 보낸 것 모두 */
async function hold(p: Page, action: string, pred: (b: J) => boolean = () => true, fake?: { status: number; json: J }) {
  let free = () => {}, n = 0; const gate = new Promise<void>((ok) => { free = ok; });
  await p.route(API, async (r) => {
    const b = r.request().postDataJSON() as J | null; if (b?.action !== action || n || !pred(b)) return r.fallback();
    n++; if (fake) { await gate; return r.fulfill(fake); }
    const res = await r.fetch(); await gate; return r.fulfill({ response: res });
  });
  return { free: () => free(), sent: () => n };
}
/** 갑의 글을 고치고 저장을 보냄(답은 붙잡아 둠) → 을을 엶. drop = [고친 글 버리고 열기]를 눌러 을의 자소서까지 */
async function pressSave(p: Page): Promise<void> { await p.getByRole("dialog", { name: "자소서 저장" }).getByRole("button", { name: "저장", exact: true }).click(); }
async function toB(p: Page, ws: Ws, drop: boolean): Promise<void> {
  await go(p, at(ws, B)); await expect(head(p)).toHaveText(/저장하지 않은 글/);
  if (drop) { await p.getByRole("button", { name: "고친 글 버리고 열기" }).click(); await expect(head(p)).toContainText(B); await expect(body(p)).toHaveValue(OLD[B]); }
}
const clip = (p: Page) => p.addInitScript(() => {
  const w = window as unknown as { __c: string[] }; w.__c = [];
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (t: string) => { w.__c.push(t); return Promise.resolve(); } } });
});
const copied = (p: Page) => p.evaluate(() => (window as unknown as { __c: string[] }).__c);
const link = async (ws: Ws, n: string) => (await call(ws, "admLink", { track_id: tid(ws, n) })).token as string;

for (const ws of BOTH) {
  const W = WS[ws];

  for (const drop of [true, false]) test(`${W.name} 첨삭 달기의 '함께 저장'을 기다리는 사이 다른 학생을 엶(${drop ? "고친 글 버리고 열기" : "묻는 화면에서 기다림"}): 앞 학생 문장의 첨삭이 그 학생에게 달리지 않음`, async ({ page: p }) => {
    await openAs(p, OWNER, `/${at(ws, A)}`, 60_000); await expect(body(p)).toHaveValue(OLD[A]);
    await p.getByRole("tab", { name: /^문장 표시/ }).click(); await body(p).fill("갑이 고친 가상 글입니다. 가상 표시할 문장.");
    await body(p).evaluate((el: HTMLTextAreaElement) => { const s = el.value.indexOf("가상 표시할"); el.focus(); el.setSelectionRange(s, s + 6); el.dispatchEvent(new Event("mouseup", { bubbles: true })); });
    const h = await hold(p, "admEssaySave");
    await p.getByRole("button", { name: "색·메모 달기" }).click();
    await p.getByRole("dialog", { name: "고친 자소서도 함께 저장할까요?" }).getByRole("button", { name: "저장", exact: true }).click(); await pressSave(p); await expect.poll(h.sent).toBe(1);
    await toB(p, ws, drop); h.free(); await expect(toasts(p)).toContainText("저장했습니다"); await expect(head(p)).toContainText(B); await late(p);
    await shot(p, `${ws}_303_${drop ? "버림" : "기다림"}`);
    const d = p.getByRole("dialog", { name: "첨삭 달기" }), up = await d.isVisible();
    if (up) { await d.getByRole("button", { name: "저장", exact: true }).click(); await late(p); } // 흠이 있던 때: 그대로 누르면 어디에 들어가는지까지 봄
    expect({ 창: up, 갑: await marks(ws, A), 을: await marks(ws, B) }, "을에게 달린 첨삭이 없고 창도 뜨지 않음").toEqual({ 창: false, 갑: [], 을: [] });
    await expect(toasts(p)).toContainText(`${A} 학생의 첨삭은 달지 않았습니다`);
    expect([await last(ws, A), await last(ws, B)], "갑의 글은 저장됨").toEqual(["갑이 고친 가상 글입니다. 가상 표시할 문장.", OLD[B]]);
  });

  for (const [what, fake, say] of [["됨", undefined, `${A} 학생 자소서를 저장했습니다`], ["오류", { status: 500, json: { ok: false, error: "가상 서버 오류" } }, `${A} 학생 자소서를 저장하지 못했습니다`],
    ["막힘", { status: 409, json: { ok: false, error: "가상으로 지원학교가 바뀌었습니다", code: "conflict" } }, `${A} 학생 자소서를 저장하지 못했습니다`],
    ["먼저 저장됨", { status: 200, json: { ok: false, conflict: { at: "2027-01-02T00:00:00Z", writer: "학생", by_name: "", what: "essay" } } }, `${A} 학생 자소서를 저장하지 못했습니다`]] as const)
    test(`${W.name} 자소서 저장 답(${what})을 기다리는 사이 다른 학생을 열어 글을 침: 친 글이 그대로 남고, 그 글이 그 학생에게 저장됨`, async ({ page: p }) => {
      await openAs(p, OWNER, `/${at(ws, A)}`, 60_000); await body(p).fill("갑이 고친 가상 글");
      const h = await hold(p, "admEssaySave", () => true, fake as { status: number; json: J } | undefined);
      await p.locator(".head").getByRole("button", { name: "저장", exact: true }).click(); await pressSave(p); await expect.poll(h.sent).toBe(1);
      await toB(p, ws, true); await body(p).fill("을에게 치던 가상 글"); h.free();
      await late(p); await shot(p, `${ws}_302_${what.replace(" ", "_")}`);
      await expect(body(p), "을에게 치던 글").toHaveValue("을에게 치던 가상 글"); await expect(head(p)).toContainText(B); await expect(toasts(p)).toContainText(say);
      await expect(p.locator(".head"), "을의 저장 표시에 갑의 결과가 뜨지 않음").not.toContainText(/저장 안 됨|저장됨/);
      await p.locator(".head").getByRole("button", { name: "저장", exact: true }).click(); await pressSave(p); await expect.poll(() => last(ws, B)).toBe("을에게 치던 가상 글");
      expect(await last(ws, A)).toBe(what === "됨" ? "갑이 고친 가상 글" : OLD[A]);
    });

  for (const what of ["링크 복사", "문자에 붙일 글 복사"]) test(`${W.name} 지원·합격 [${what}] 답이 오기 전에 다음 학생의 것을 복사: 복사되어 있는 것은 나중에 누른 학생의 것, 알림에 이름`, async ({ page: p }) => {
    await clip(p); await openList(p, ws);
    const h = await hold(p, "admLink", (b) => b.track_id === tid(ws, A));
    await btn(p, A, what).click(); await expect.poll(h.sent).toBe(1); await btn(p, B, what).click(); await expect.poll(() => copied(p), "을의 것이 먼저 복사됨").toHaveLength(1);
    h.free(); await late(p); await shot(p, `${ws}_298_${what.slice(0, 2)}`);
    expect((await copied(p)).at(-1), "복사되어 있는 것은 을의 링크").toContain(await link(ws, B)); expect(await copied(p)).toHaveLength(1);
    await expect(toasts(p)).toContainText(what === "링크 복사" ? `${B} 학생 링크를 복사했습니다` : `${B} 학생의 문자 글과 링크를 복사했습니다`);
  });

  test(`${W.name} 지원·합격 갑의 새 링크를 만드는 창을 닫고 을의 링크를 복사: 을의 링크가 남고, 갑의 새 링크는 복사하지 않았다고 알림`, async ({ page: p }) => {
    await clip(p); await openList(p, ws); const was = await link(ws, A), h = await hold(p, "admLink", (b) => b.renew === true), d = p.getByRole("dialog", { name: "지원학교 · 담당" });
    await btn(p, A, "지원학교 · 담당 고치기").click(); await d.getByRole("button", { name: "새 링크 만들기" }).click(); await p.getByRole("dialog", { name: "새 링크 만들기" }).getByRole("button", { name: "새 링크 만들기" }).click(); await expect.poll(h.sent).toBe(1);
    await d.getByRole("button", { name: "닫기", exact: true }).last().click(); await p.getByRole("dialog").filter({ hasText: "끝까지" }).getByRole("button", { name: /닫기|옮기기/ }).last().click(); await expect(p.locator("dialog[open]")).toHaveCount(0);
    await btn(p, B, "링크 복사").click(); await expect.poll(() => copied(p)).toHaveLength(1); h.free(); await late(p); await shot(p, `${ws}_298_새링크`);
    expect((await copied(p)).at(-1)).toContain(await link(ws, B)); expect(await link(ws, A), "갑의 새 링크는 만들어짐").not.toBe(was);
    await expect(toasts(p)).toContainText(`${A} 학생의 새 링크를 만들었지만`);
  });

  test(`${W.name} 학생 화면 · 자소서 머리의 [학생 링크 복사] 답이 오기 전에 다른 학생의 것을 복사: 나중에 누른 학생의 것`, async ({ page: p }) => {
    await clip(p); await openAs(p, OWNER, `/#/${ws}/apply/${sid(ws, A)}`, 60_000);
    const one = p.locator("[data-act=stu-link-copy]").first(), h = await hold(p, "admLink", (b) => b.track_id === tid(ws, A));
    await one.click(); await expect.poll(h.sent).toBe(1); await go(p, at(ws, B)); await expect(body(p)).toHaveValue(OLD[B]);
    await p.locator("[data-act=adm-link-copy]").click(); await expect.poll(() => copied(p)).toHaveLength(1);
    h.free(); await late(p); await shot(p, `${ws}_298_학생화면`); expect((await copied(p)).at(-1), "복사되어 있는 것은 을의 링크").toContain(await link(ws, B)); expect(await copied(p)).toHaveLength(1); await expect(toasts(p)).toContainText(`${B} 학생 링크를 복사했습니다`);
    await go(p, `#/${ws}/apply/${sid(ws, B)}`); await one.click(); await expect.poll(() => copied(p)).toHaveLength(2); await expect(toasts(p)).toContainText(`${B} 학생 링크를 복사했습니다`);
  });
}
const btn = (p: Page, n: string, what: string) => p.locator(".adm-list tbody tr").filter({ hasText: n }).getByRole("button", { name: `${n} ${what}`, exact: true });
async function openList(p: Page, ws: Ws): Promise<void> {
  await openAs(p, OWNER, `/#/${ws}/apply`, 60_000); if (ws === "weiz") await p.getByRole("tab", { name: "과학고", exact: true }).click();
  await expect(p.locator(".adm-list tbody tr").filter({ hasText: B })).toHaveCount(1);
}
