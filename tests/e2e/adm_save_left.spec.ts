// 입시 설정(공통면접질문 · 학생에게 보낼 문자 글 · 목표 점수 · 공통과제): [저장]의 답이 15초를 넘겨 [그래도 옮기기]로 떠난 뒤에 답이 옴(틀438, 할 일 목록 151번).
//   저장이 됐으면 돌아왔을 때 저장한 글이 보이고 다시 [저장]해도 옛 글로 되돌아가지 않는지, 거절됐으면 떠난 화면에서 알리는지, 다른 작업공간의 칸을 바꾸지 않는지. 자료는 모두 가상.
//   공통과제는 기다리지 않고 [버리고 옮기기]로 떠난다(저장하는 동안 칸이 잠김). 학년도만 옮긴 때도 본다.
import { expect as base, request as rqNew, test, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API } from "./urls";

const expect = base.configure({ timeout: 15_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("adm_save_left");
const YR = 2028, one = async (q: Promise<J[]>): Promise<string> => String((await q)[0]?.v ?? "");
type Ws = "weiz" | "yonsei";
interface Case { ko: string; ws: Ws; at: string; act: string; card: string; cell: (c: Locator) => Locator; v: [string, string, string, string]; put: (v: string) => Promise<unknown>; stored: () => Promise<string> }
const call = (ws: Ws, a: string, b: J = {}) => apiCall(S.rq, a, b, S.tk, ws);
const sms = (ws: Ws, ko: string): Case => ({ ko: `${ko} 학생에게 보낼 문자 글`, ws, at: "apply/settings", act: "admSmsNoticeSave", card: "학생에게 보낼 문자 글", cell: (c) => c.locator("textarea"), v: [`가상 ${ws} 처음 글`, `가상 ${ws} 새 글`, `가상 ${ws} 더 고친 글`, `가상 ${ws} 다른 분 글`],
  put: async (v) => call(ws, "admSmsNoticeSave", { notice: v, base_at: (await call(ws, "admSciSettings")).updated_at ?? "" }), stored: async () => (await call(ws, "admSciSettings")).sms_notice });
const CASES: Case[] = [
  { ko: "작업공간 B 공통면접질문", ws: "yonsei", at: "interview/settings", act: "admCiqSave", card: "공통면접질문", cell: (c) => c.getByLabel("1번째 질문", { exact: true }), v: ["가상 처음 질문?", "가상 새 질문?", "가상 더 고친 질문?", "가상 다른 분 질문?"],
    put: async (v) => { const g = ((await call("yonsei", "admCiqGet", { school_year: YR })).groups as J[]).find((x) => x.school_name === "전체"); return call("yonsei", "admCiqSave", { school_year: YR, school_name: "전체", questions: [v], exclude_common: false, sig: g?.sig ?? "|0" }); },
    stored: () => one(db`select string_agg(question, ' / ') as v from admission.common_interview_questions where school_year = ${YR} and school_name = '전체'`) },
  sms("weiz", "작업공간 A"), sms("yonsei", "작업공간 B"),
  { ko: "작업공간 A 목표 점수", ws: "weiz", at: "record/settings", act: "admScoringSave", card: "목표 점수 · 몇 점이면 무엇이라고 적을지", cell: (c) => c.getByLabel("목표 점수", { exact: true }), v: ["311", "322", "333", "344"],
    put: async (v) => { const s = await call("weiz", "admSettings"); return call("weiz", "admScoringSave", { target: Number(v), cutoffs: s.scoring.cutoffs, base_at: s.scoring_at ?? "" }); }, stored: () => one(db`select value ->> 'target' as v from core.settings where key = 'admission_scoring'`) },
  { ...sms("yonsei", "작업공간 B"), ko: "작업공간 B 문자 첫 줄", cell: (c) => c.getByLabel("문자 첫 줄", { exact: true }), v: ["가상 처음 머리", "가상 새 머리", "가상 더 고친 머리", "가상 다른 분 머리"],
    put: async (v) => call("yonsei", "admSmsNoticeSave", { notice: "가상 같은 글", head: v, base_at: (await call("yonsei", "admSciSettings")).updated_at ?? "" }), stored: async () => (await call("yonsei", "admSciSettings")).sms_head },
];
test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });
test.beforeAll(async () => {
  test.setTimeout(180_000); resetDb(); await db`update core.workspace_areas set ready = true where area in ('admission', 'students')`;
  S.rq = await rqNew.newContext(); S.tk = await token(S.rq, OWNER, "원장");
  for (const ws of ["weiz", "yonsei"] as const) { const id = (await call(ws, "studentSave", { name: "가상떠남", school_name: "가상중학교" })).id; await call(ws, "studentTrackSave", { student_id: id, school_year: YR }); }
  const n = (await call("yonsei", "studentSave", { name: "가상떠남둘", school_name: "가상중학교" })).id; await call("yonsei", "studentTrackSave", { student_id: n, school_year: YR + 1 });
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });

const go = (p: Page, h: string) => p.evaluate((x) => { location.hash = x; }, h), toasts = (p: Page) => p.locator("#toasts");
const card = (p: Page, c: Case) => p.locator(`.card[aria-label="${c.card}"]`), cell = (p: Page, c: Case) => c.cell(card(p, c));
const press = async (p: Page, c: Case): Promise<void> => {
  await card(p, c).getByRole("button", { name: "저장", exact: true }).click();
  const q = p.getByRole("dialog", { name: "질문 삭제" }); if (c.act === "admCiqSave") await q.getByRole("button", { name: "저장", exact: true }).click();
};
/** 처음 글로 맞춘 뒤 화면을 열고, 새 글을 [저장] → 답이 15초 넘게 안 옴 → [그래도 옮기기]로 떠남. late = 서버에도 아직 안 간 채 */
async function leave(p: Page, c: Case, to: string, late = false) {
  await c.put(c.v[0]); await openAs(p, OWNER, `/#/${c.ws}/${c.at}`, 60_000); if (c.act === "admCiqSave") await p.getByLabel("공통면접질문 학년도", { exact: true }).selectOption(String(YR));
  await expect(cell(p, c)).toHaveValue(c.v[0]); await cell(p, c).fill(c.v[1]);
  let free = () => {}, n = 0; const gate = new Promise<void>((ok) => { free = ok; });
  await p.route(API, async (r) => { const b = r.request().postDataJSON() as J | null; if (b?.action !== c.act || n) return r.fallback(); n++; if (late) { await gate; return r.fulfill({ response: await r.fetch() }); } const res = await r.fetch(); await gate; return r.fulfill({ response: res }); });
  await press(p, c); await expect.poll(() => n, "저장을 보냄").toBe(1); if (!late) await expect.poll(c.stored, "서버에는 저장됨").toBe(c.v[1]);
  await go(p, to); await p.getByRole("dialog", { name: "화면을 옮길까요?" }).getByRole("button", { name: "그래도 옮기기" }).click({ timeout: 25_000 }); await expect.poll(() => p.evaluate(() => location.hash)).toContain(to);
  return async () => { const r = p.waitForResponse((x) => (x.request().postDataJSON() as J | null)?.action === c.act); free(); await r; await p.waitForTimeout(600); };
}
/** 저장 단추가 켜져 있으면 한 번 더 누르고, 서버에 처음 저장한 글이 그대로인지 */
async function again(p: Page, c: Case): Promise<void> {
  if (await card(p, c).getByRole("button", { name: "저장", exact: true }).isEnabled()) { const sent = p.waitForResponse((x) => (x.request().postDataJSON() as J | null)?.action === c.act); await press(p, c); await sent; }
  expect(await c.stored(), "다시 [저장]한 뒤 서버의 글").toBe(c.v[1]);
}

for (const c of CASES) {
  const away = `#/${c.ws}/students`, back = `#/${c.ws}/${c.at}`;
  test(`${c.ko}: 떠난 뒤 저장이 되면, 돌아왔을 때 저장한 글이 있고 다시 [저장]해도 옛 글로 돌아가지 않음`, async ({ page: p }) => {
    const free = await leave(p, c, away); await free(); await go(p, back); await p.waitForTimeout(600); await shot(p, `${c.ko.replaceAll(" ", "_")}_돌아옴`);
    await expect(p.getByRole("dialog", { name: "화면을 옮길까요?" }), "고친 것이 없는 학생 화면을 떠날 때 묻지 않음").toHaveCount(0); await expect(cell(p, c)).toBeVisible();
    await expect.soft(cell(p, c), "저장한 글").toHaveValue(c.v[1]); await expect.soft(card(p, c), "더 고친 것이 없음").not.toContainText("저장 전");
    await again(p, c);
  });
  test(`${c.ko}: 떠났다가 답이 오기 전에 돌아와 고치지 않고 있으면, 저장한 글로 바뀌고 다시 [저장]해도 옛 글로 돌아가지 않음`, async ({ page: p }) => {
    const free = await leave(p, c, away, true); await go(p, back); await expect(cell(p, c)).toBeVisible(); await free(); await shot(p, `${c.ko.replaceAll(" ", "_")}_돌아와_기다림`);
    await expect.soft(cell(p, c), "저장한 글").toHaveValue(c.v[1]); await expect.soft(card(p, c), "더 고친 것이 없음").not.toContainText("저장 전"); await again(p, c);
  });
  test(`${c.ko}: 떠났다가 답이 오기 전에 돌아와 고친 글은 덮지 않고 알림`, async ({ page: p }) => {
    const free = await leave(p, c, away); await go(p, back); await expect(cell(p, c)).toBeVisible(); await cell(p, c).fill(c.v[2]); await free();
    await expect(cell(p, c)).toHaveValue(c.v[2]); await expect(card(p, c)).toContainText("저장 전"); await shot(p, `${c.ko.replaceAll(" ", "_")}_돌아와_고침`);
    await press(p, c); await expect.poll(c.stored).toBe(c.v[2]);
  });
  test(`${c.ko}: 떠난 뒤 다른 분이 먼저 고쳐 거절되면 그 자리에서 알리고, 돌아오면 다른 분의 글`, async ({ page: p }) => {
    const free = await leave(p, c, away, true); await expect(p.locator("main.main"), "옮긴 화면이 다 뜬 뒤").toContainText("가상떠남"); await c.put(c.v[3]); await free(); await expect(p.locator("#toasts, .net-band").filter({ hasText: "먼저" }).first(), "떠난 화면의 알림").toBeVisible(); await shot(p, `${c.ko.replaceAll(" ", "_")}_거절`);
    await go(p, back); await expect(cell(p, c)).toHaveValue(c.v[3]); expect(await c.stored()).toBe(c.v[3]);
  });
}
test("작업공간 A 문자 글을 저장하다 작업공간 B 의 같은 설정으로 옮김: 늦게 온 답이 B 의 칸을 바꾸지 않음", async ({ page: p }) => {
  const [, a, b] = CASES; await b.put(b.v[0]); const free = await leave(p, a, `#/yonsei/${b.at}`); await expect(cell(p, b)).toHaveValue(b.v[0]); await free(); await shot(p, "다른_작업공간");
  await expect(cell(p, b)).toHaveValue(b.v[0]); await expect(card(p, b)).not.toContainText("저장했습니다"); await expect(toasts(p)).not.toContainText("먼저");
});
test("작업공간 B 공통면접질문을 저장하다 작업공간 A 로 옮김: 돌아오면 저장한 질문", async ({ page: p }) => {
  const c = CASES[0], free = await leave(p, c, "#/weiz/students"); await free(); await go(p, `#/yonsei/${c.at}`); await expect(cell(p, c)).toHaveValue(c.v[1]);
});

// ── 공통과제(작업공간 B) ──
const ASG = "#/yonsei/interview/assign", asgAt = (y: number) => `${ASG}?y=${y}`, asgBox = (p: Page) => p.getByLabel("1번째 과제 내용", { exact: true });
const asgSig = async (y: number): Promise<string> => ((await call("yonsei", "admAsgSettings")).sets as J[]).find((x) => x.school_year === y)?.sig ?? "";
const asgPut = async (y: number, v: string) => call("yonsei", "admAsgSave", { school_year: y, sig: await asgSig(y), items: [{ label: "가상 과제", content: v }] });
/** 2028 과제를 고쳐 [저장] → 답이 오기 전에 [버리고 옮기기]. late = 서버에도 아직 안 간 채 */
async function asgLeave(p: Page, to: string, late: boolean) {
  await asgPut(YR, "가상 처음 과제"); await asgPut(YR + 1, "가상 이듬해 과제"); await openAs(p, OWNER, `/${asgAt(YR)}`, 60_000); await expect(asgBox(p)).toHaveValue("가상 처음 과제"); await asgBox(p).fill("가상 새 과제");
  let free = () => {}, n = 0; const gate = new Promise<void>((ok) => { free = ok; });
  await p.route(API, async (r) => { const b = r.request().postDataJSON() as J | null; if (b?.action !== "admAsgSave" || n) return r.fallback(); n++; if (late) { await gate; return r.fulfill({ response: await r.fetch() }); } const res = await r.fetch(); await gate; return r.fulfill({ response: res }); });
  await p.locator('.card[aria-label="공통과제"]').getByRole("button", { name: "저장", exact: true }).click(); await expect.poll(() => n).toBe(1);
  await go(p, to); await p.getByRole("dialog", { name: "화면을 옮길까요?" }).getByRole("button", { name: "버리고 옮기기" }).click();
  return async () => { const r = p.waitForResponse((x) => (x.request().postDataJSON() as J | null)?.action === "admAsgSave"); free(); await r; await p.waitForTimeout(600); };
}
test("작업공간 B 공통과제: 떠난 뒤 다른 분이 먼저 고쳐 거절되면 그 자리에서 알리고, 돌아오면 다른 분의 과제", async ({ page: p }) => {
  const free = await asgLeave(p, "#/yonsei/students", true); await asgPut(YR, "가상 다른 분 과제"); await free(); await expect(toasts(p)).toContainText(/2028학년도.*먼저 고쳐 저장되지 않았습니다/); await shot(p, "공통과제_거절");
  await go(p, asgAt(YR)); await expect(asgBox(p)).toHaveValue("가상 다른 분 과제"); await expect(p.getByTestId("asg-msg")).toHaveCount(0);
});
test("작업공간 B 공통과제: 저장하다 학년도를 옮긴 뒤 거절되면, 앞 학년도의 일이라고 알리고 새 학년도 화면에는 적지 않음", async ({ page: p }) => {
  const free = await asgLeave(p, asgAt(YR + 1), true); await asgPut(YR, "가상 다른 분 과제"); await free(); await expect(toasts(p)).toContainText(/2028학년도.*먼저 고쳐 저장되지 않았습니다/); await expect(asgBox(p)).toHaveValue("가상 이듬해 과제"); await expect(p.getByTestId("asg-msg")).toHaveCount(0); await shot(p, "공통과제_학년도");
});
test("작업공간 B 공통과제: 떠난 뒤 저장이 되면, 돌아왔을 때 저장한 과제", async ({ page: p }) => {
  const free = await asgLeave(p, "#/yonsei/students", false); await free(); await go(p, asgAt(YR)); await expect(asgBox(p)).toHaveValue("가상 새 과제"); await expect(p.getByTestId("asg-msg")).toHaveCount(0);
});
