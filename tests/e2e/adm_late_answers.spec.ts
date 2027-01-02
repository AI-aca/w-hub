// 늦게 온 답이 바뀐 화면에 쓰이지 않음(입시): ① 설정 셋(생기부 · 자소서 · 지원·합격)이 뜨기 전에 작업공간을 바꾸면 새 작업공간의 설정이 뜨고 앞 것이 들어오지 않는다
//   ② 자소서 · 예상질문의 AI 작업이 끝나는 그때 다른 학생을 열면 그 학생 화면이 그대로이고 막 친 글이 남는다. 늦은 답은 붙잡아 두었다가 놓아 만든다. AI 작업만 가짜 응답이고 나머지는 진짜 시험 서버. 자료는 모두 가상.
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API } from "./urls";

const expect = base.configure({ timeout: 15_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("adm_late_answers");
const WS = { weiz: { name: "작업공간 A", sch: "가상늦은과학고", ver: 1003, sms: "가상 문자 글 가" }, yonsei: { name: "작업공간 B", sch: "가상늦은외고", ver: 1007, sms: "가상 문자 글 나" } } as const;
type Ws = keyof typeof WS;
const A = "가상늦음갑", B = "가상늦음을", Q1 = "가상 문항 하나", JOB = "00000000-0000-4000-8000-000000000931";
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });

test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  await db`update core.workspace_areas set ready = true where area in ('admission', 'students')`;
  const rq = S.rq = await rqNew.newContext(), tk = await token(rq, OWNER, "원장");
  for (const ws of Object.keys(WS) as Ws[]) {
    await db`insert into ai.prompts (workspace_id, area, key, version, content) values (${ws}, 'admission', 'pdf', ${WS[ws].ver}, '가상 지시문')`;
    await apiCall(rq, "admEssaySchoolSave", { school_name: WS[ws].sch, school_year: null, include_spaces: true, questions: [{ label: Q1, content: "가상 문항 내용입니다.", limit_chars: 800, details: [] }] }, tk, ws);
    await apiCall(rq, "admSmsNoticeSave", { notice: WS[ws].sms, base_at: "" }, tk, ws);
  }
  for (const n of [A, B]) {
    const id = S[n] = (await apiCall(rq, "studentSave", { name: n, school_name: "가상중학교" }, tk, "weiz")).id;
    await apiCall(rq, "studentTrackSave", { student_id: id, school_year: 2028 }, tk, "weiz");
    const t = S[`${n} 등록`] = ((await apiCall(rq, "admList", {}, tk, "weiz")).rows as J[]).find((r) => r.student_id === id)!.track_id;
    await apiCall(rq, "admProfileSave", { track_id: t, ver: 0, target_school: WS.weiz.sch }, tk, "weiz");
  }
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" })); // 끝날 때 아직 오가던 가짜 응답 때문에 지지 않게
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });

const go = (page: Page, h: string) => page.evaluate((x) => { location.hash = x; }, h);
/** 붙잡아 두는 문: free() 하면 열림 */
function gate() { let free = () => {}; const wait = new Promise<void>((ok) => { free = ok; }); return { wait, free: () => free() }; }

// ── ① 설정 셋: 답이 오기 전에 작업공간을 바꿈 ──
const SETS = [
  { menu: "record", name: "생기부 설정", action: "admSettings", see: (p: Page) => p.getByRole("table", { name: "AI 지시문 목록" }), of: (w: Ws) => `${WS[w].ver}번째 글` },
  { menu: "essay", name: "자소서 설정", action: "admSciSettings", see: (p: Page) => p.getByLabel(/별 자소서 문항 및 글자 수$/), of: (w: Ws) => WS[w].sch },
  { menu: "apply", name: "지원·합격 설정", action: "admSciSettings", see: (p: Page) => p.getByRole("textbox", { name: "학생에게 보낼 문자 글" }), of: (w: Ws) => WS[w].sms },
];
for (const s of SETS) for (const [from, to] of [["weiz", "yonsei"], ["yonsei", "weiz"]] as [Ws, Ws][]) test(`${s.name}이 뜨기 전에 ${WS[from].name} → ${WS[to].name}: 새 작업공간의 설정이 뜨고 늦게 온 앞 답은 버림`, async ({ page }) => {
  const g = gate(); let held = 0;
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON() as J | null;
    if (b?.action !== s.action || b.ws !== from || held) return r.fallback();
    held++; const res = await r.fetch(); await g.wait; return r.fulfill({ response: res });
  });
  await openAs(page, OWNER, `/#/${from}/home`, 60_000);
  await go(page, `#/${from}/${s.menu}/settings`);
  await expect.poll(() => held, "앞 작업공간의 설정을 부름").toBe(1);
  await go(page, `#/${to}/${s.menu}/settings`);
  await expect(page.locator(".head h1, .head h2").first()).toContainText(s.name);
  await page.waitForTimeout(1000); // 새 작업공간의 답이 먼저 온 꼴
  g.free();
  await page.waitForTimeout(1000); // 늦은 답이 그려질 틈
  await shot(page, `설정_${s.menu}_${from}_${to}`);
  const now = s.see(page), text = async () => s.menu === "apply" ? await now.inputValue() : await now.innerText();
  await expect(now).toBeVisible({ timeout: 3000 });
  expect(await text(), "새 작업공간의 설정").toContain(s.of(to));
  expect(await text(), "앞 작업공간의 설정은 안 보임").not.toContain(s.of(from));
  await go(page, `#/${from}/${s.menu}/settings`); // 돌아오면 그 작업공간의 것
  await expect.poll(async () => await now.isVisible() ? await text() : "", "돌아오면 그 작업공간의 설정").toContain(s.of(from));
});

// ── ② AI 작업이 끝나는 그때 다른 학생을 엶 ──
/** 갑에게 도는 AI 작업이 하나 있고, 첫 진행 확인의 답을 붙잡음. 놓으면 '끝남'. reads = 갑의 자료를 부른 수 · holdB = 을의 자료 답도 붙잡음 */
async function aiFake(page: Page, get: string, poll: string, job: J, holdB?: Promise<void>) {
  const g = gate(), c = { asked: 0, reads: 0, b: 0 };
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON() as J | null;
    if (b?.action === poll) { c.asked++; await g.wait; return r.fulfill({ json: { ok: true, job: { id: JOB, status: "done", message: "", error: null, count: 3 } } }); }
    if (b?.action === get && b.track_id === S[`${A} 등록`]) { c.reads++; const res = await r.fetch(), j = await res.json() as J; return r.fulfill({ json: { ...j, jobs: c.asked ? [] : [{ id: JOB, message: "만드는 중", ...job }] } }); }
    if (b?.action === get && b.track_id === S[`${B} 등록`]) { c.b++; const res = await r.fetch(); if (holdB) await holdB; return r.fulfill({ response: res }); }
    return r.fallback();
  });
  return { c, free: g.free };
}
const at = (menu: string, n: string) => `#/weiz/${menu}/${S[n]}/${S[`${n} 등록`]}`, ta = (p: Page) => p.getByLabel("자소서 글", { exact: true }), head = (p: Page) => p.locator(".head h1, .head h2").first();
const ESSAY = ["admEssayGet", "admEssayAiJob", { kind: "essay_help", school: WS.weiz.sch, label: Q1 }] as const;

test("자소서: 갑의 AI 도움이 끝나는 그때 을을 열어 글을 침: 친 글이 남고 갑의 자소서를 부르지 않음", async ({ page }) => {
  const f = await aiFake(page, ...ESSAY);
  await openAs(page, OWNER, `/${at("essay", A)}`, 60_000);
  await expect.poll(() => f.c.asked, "진행 확인이 나감").toBe(1);
  await go(page, at("essay", B));
  await expect(head(page)).toContainText(B); await expect(ta(page)).toBeVisible();
  const before = f.c.reads, typed = "을에게 막 친 가상 글입니다.";
  await ta(page).click(); await page.keyboard.type(typed);
  f.free();
  await page.waitForTimeout(2000);
  await shot(page, "자소서_을에_친_글");
  expect(await ta(page).inputValue(), "을에게 친 글이 남음").toBe(typed);
  expect(f.c.reads - before, "갑의 자소서를 다시 부르지 않음").toBe(0);
});

test("자소서: 을을 불러오는 사이 갑의 AI 도움이 끝남: 을의 답을 버리고 갑을 부르지 않음", async ({ page }) => {
  const b = gate(), f = await aiFake(page, ...ESSAY, b.wait);
  await openAs(page, OWNER, `/${at("essay", A)}`, 60_000);
  await expect.poll(() => f.c.asked).toBe(1);
  await go(page, at("essay", B));
  await expect.poll(() => f.c.b, "을을 부름").toBe(1);
  const before = f.c.reads;
  f.free();
  await page.waitForTimeout(1000);
  b.free();
  await expect(head(page)).toContainText(B); await expect(ta(page)).toBeVisible();
  await page.waitForTimeout(1000);
  expect(f.c.reads - before, "갑을 다시 부르지 않음").toBe(0);
  await go(page, at("essay", A)); // 돌아오면 새로 받음
  await expect(head(page)).toContainText(A); await expect.poll(() => f.c.reads, "갑을 다시 열면 새로 받음").toBeGreaterThan(before);
});

test("예상질문: 갑의 질문 만들기가 끝나는 그때 을을 엶: 을의 화면이 그대로이고 갑을 부르지 않음", async ({ page }) => {
  const f = await aiFake(page, "admIqGet", "admIqAiJob", { kind: "ps", basis: "" });
  await openAs(page, OWNER, `/${at("interview", A)}`, 60_000);
  await expect.poll(() => f.c.asked, "진행 확인이 나감").toBe(1);
  await go(page, at("interview", B));
  await expect(head(page)).toContainText(B); await expect(page.locator(".loading")).toHaveCount(0);
  const before = { ...f.c };
  f.free();
  await page.waitForTimeout(2000);
  await shot(page, "예상질문_을");
  expect([f.c.reads - before.reads, f.c.b - before.b], "갑도 을도 다시 부르지 않음").toEqual([0, 0]);
  await expect(head(page)).toContainText(B);
});
