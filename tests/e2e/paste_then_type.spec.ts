// 틀130: 붙여넣기의 답이 오기 전에 친 칸은 붙여넣기가 끝난 뒤에 저장된다 — 붙여넣은 값이 모두 들어가고, 그 위에 내가 친 칸이 남는다.
//   전에는 친 칸이 먼저 저장돼 붙여넣기 전체가 '다른 분이 바꾼 칸'으로 거절되거나(요청이 늦을 때), 내가 붙여넣은 값을 다른 분의 값으로 보고 물었다(답이 늦을 때).
//   화면 둘(모의고사 · 내신 성적 입력) × 늦는 곳 둘. 정말 다른 분이 바꾼 칸은 전처럼 거절된다. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect as base, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API } from "./urls";

const expect = base.configure({ timeout: 30_000 }), OPEN = { timeout: 60_000 };
test.describe.configure({ timeout: 180_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 20_000 });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const S: J = {}, YEAR = 2026, OWNER = "owner@test.kr", NAMES = ["붙다가", "붙다나", "붙다다"];
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const paste = (page: Page, text: string) => page.evaluate((t) => { const dt = new DataTransfer(); dt.setData("text/plain", t); document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); }, text);
/** 붙여넣기만 4초 늦춘다. ask = 서버에 늦게 닿음 · answer = 서버는 바로 저장하고 답만 늦음. on = 붙여넣기를 보냄 */
async function late(page: Page, action: string, where: "ask" | "answer"): Promise<{ on: boolean; done: boolean; acts: string[] }> {
  const h = { on: false, done: false, acts: [] as string[] }, wait = () => new Promise((ok) => setTimeout(ok, 4000));
  await page.route(API, async (r) => {
    const a = (r.request().postDataJSON() as J | null)?.action as string;
    if (a !== action) { if (/Cell$/.test(a ?? "")) h.acts.push(h.done ? "칸(뒤)" : "칸(앞)"); return r.fallback(); }
    h.on = true;
    if (where === "ask") await wait();
    const x = await r.fetch({ timeout: 60_000 });
    if (where === "answer") await wait();
    h.done = true; await r.fulfill({ response: x });
  });
  return h;
}

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(180_000);
  resetDb();
  sql("update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('scores_naesin', 'scores_mock')");
  const rq = await playwright.request.newContext();
  S.owner = await token(rq, OWNER, "원장");
  S.cid = ((await call(rq, "me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  await call(rq, "naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '붙다중', '중')`);
  const school = ((await call(rq, "naesinPick", { area: "scores_naesin" })).schools as J[]).find((s) => s.name === "붙다중")!.id;
  const ids: string[] = [];
  for (const [k, period] of [["ask", "중간"], ["answer", "기말"]] as const) {
    S[`n_${k}`] = (await call(rq, "naesinExamEnsure", { center_id: S.cid, school_year: YEAR, semester: 1, period, subject: "수학" })).id;
    for (const [i, n] of NAMES.entries()) {
      if (k === "ask") ids.push((await call(rq, "naesinStudentAdd", { center_id: S.cid, school_year: YEAR, school_id: school, grade_at: "중2", name: n })).student.id);
      await call(rq, "naesinRowAdd", { id: S[`n_${k}`], school_id: school, grade_at: "중2", student_id: ids[i], score: "" });
    }
  }
  for (const [i, k] of ["ask", "answer", "other"].entries()) {
    const id = S[`m_${k}`] = (await call(rq, "mockCreate", { school_year: 2052, round: i + 1, title: `가상 붙다 ${i + 1}차` })).id;
    const area = (await call(rq, "mockGet", { id })).exam.areas.math[0];
    await call(rq, "mockItemAdd", { id, subject: "math", items: [{ no: "1", area, max: 5 }, { no: "2", area, max: 5 }], client_key: `pt-${k}` });
    await call(rq, "mockTakerAdd", { id, student_ids: ids });
  }
  await rq.dispose();
});
/** 끝난 뒤: 붙여넣었다는 알림 · 거절도 물음도 없음 · 머리는 '저장됨' */
async function fine(page: Page, n: number): Promise<void> {
  await expect(page.locator("#toasts")).toContainText(/칸을 붙여넣어 저장했습니다|아무것도 넣지 않았습니다/);
  await expect(page.locator("#toasts")).toContainText(`${n}칸을 붙여넣어 저장했습니다`);
  await expect(page.locator(".savest").first()).toHaveText("저장됨");
  await expect(page.getByRole("dialog"), "혼자 고쳤는데 '다른 분이 바꿨습니다'를 묻지 않음").toHaveCount(0);
  await expect(page.locator("#toasts")).not.toContainText("다른 분");
}

for (const [where, how] of [["ask", "요청이 4초 늦음"], ["answer", "답이 4초 늦음"]] as const) {
  test(`모의고사 성적 입력: 여섯 칸을 붙여넣는 동안 두 칸을 침 — ${how}`, async ({ page, request }) => {
    const c = (n: string, no: number) => page.getByLabel(new RegExp(`^${n}\\S* 수학 ${no}번$`));
    await openAs(page, OWNER, `/#/weiz/mock/${S[`m_${where}`]}`, 60_000);
    await expect(c(NAMES[0], 1)).toBeVisible(OPEN);
    const h = await late(page, "mockPaste", where);
    await c(NAMES[0], 1).focus(); await paste(page, "1\t2\n1\t2\n1\t2\n");
    await expect.poll(() => h.on).toBe(true);
    await c(NAMES[1], 1).fill("4"); await c(NAMES[1], 1).press("Tab"); // 붙여넣은 칸 위에
    await c(NAMES[2], 2).fill("3"); // 붙여넣기가 끝난 뒤에야 칸을 떠남
    expect(h.done, "아직 붙여넣는 중에 침").toBe(false);
    await expect.poll(() => h.done).toBe(true);
    await expect(c(NAMES[0], 1)).toHaveValue("1");
    await expect(c(NAMES[1], 1)).toHaveValue("4"); await expect(c(NAMES[2], 2)).toHaveValue("3");
    await c(NAMES[2], 2).press("Tab");
    await fine(page, 6);
    expect(h.acts, "친 칸은 붙여넣기가 끝난 뒤에 나감").toEqual(["칸(뒤)", "칸(뒤)"]);
    const want = [[1, 2], [4, 2], [1, 3]];
    await expect.poll(async () => ((await call(request, "mockGet", { id: S[`m_${where}`] })).takers as J[]).sort((a, b) => a.name.localeCompare(b.name)).map((t) => t.m)).toEqual(want);
    await page.unrouteAll({ behavior: "wait" }); await page.reload();
    for (const [i, n] of NAMES.entries()) for (const no of [1, 2]) await expect(c(n, no)).toHaveValue(String(want[i][no - 1]), OPEN);
  });

  test(`내신 성적 입력: 세 칸을 붙여넣는 동안 한 칸을 침 — ${how}`, async ({ page, request }) => {
    const c = (n: string) => page.getByLabel(`붙다중 중2 ${n} 점수`, { exact: true });
    await openAs(page, OWNER, `/#/weiz/naesin?c=${S.cid}&y=${YEAR}&s=${encodeURIComponent("수학")}&e=${encodeURIComponent(where === "ask" ? "1-중간" : "1-기말")}`, 60_000);
    await expect(c(NAMES[0])).toBeVisible(OPEN);
    const h = await late(page, "naesinPaste", where);
    await c(NAMES[0]).focus(); await paste(page, "91\n82\n73\n");
    await expect.poll(() => h.on).toBe(true);
    await c(NAMES[1]).fill("55"); await c(NAMES[1]).press("Tab");
    expect(h.done, "아직 붙여넣는 중에 침").toBe(false);
    await fine(page, 3);
    expect(h.acts, "친 칸은 붙여넣기가 끝난 뒤에 나감").toEqual(["칸(뒤)"]);
    await expect.poll(async () => ((await call(request, "naesinExamGet", { id: S[`n_${where}`] })).rows as J[]).map((r) => [r.name, r.score]).sort()).toEqual([[NAMES[0], 91], [NAMES[1], 55], [NAMES[2], 73]]);
    await page.unrouteAll({ behavior: "wait" }); await page.reload();
    for (const [i, v] of ["91", "55", "73"].entries()) await expect(c(NAMES[i])).toHaveValue(v, OPEN);
  });
}

test("모의고사 성적 입력: 붙여넣는 동안 정말 다른 분이 바꾼 칸이 있으면 전처럼 아무것도 넣지 않고, 그동안 친 칸은 저장된다", async ({ page, request }) => {
  const c = (n: string, no: number) => page.getByLabel(new RegExp(`^${n}\\S* 수학 ${no}번$`)), id = S.m_other;
  const sheet = async () => (await call(request, "mockGet", { id })), by = (t: J[]) => [...t].sort((a, b) => a.name.localeCompare(b.name));
  await openAs(page, OWNER, `/#/weiz/mock/${id}`, 60_000);
  await expect(c(NAMES[0], 1)).toBeVisible(OPEN);
  const h = await late(page, "mockPaste", "ask"), s = await sheet();
  await c(NAMES[0], 1).focus(); await paste(page, "1\t2\n1\t2\n1\t2\n");
  await expect.poll(() => h.on).toBe(true);
  await call(request, "mockCell", { id, attempt_id: by(s.takers)[0].id, item_id: s.items.math[0].id, value: "5", from: null }); // 다른 분
  await c(NAMES[1], 1).fill("4"); await c(NAMES[1], 1).press("Tab");
  await expect(page.locator("#toasts")).toContainText("다른 분이 바꾼 칸이 1개 있어 아무것도 넣지 않았습니다");
  await expect.poll(async () => by((await sheet()).takers).map((t) => t.m)).toEqual([[5, null], [4, null], [null, null]]);
});
