// 틀130 과 같은 꼴(모의고사 설정의 문항 · 커트라인 표, 기출 문항 표): 붙여넣기의 답이 오기 전에 친 칸은 붙여넣기가 끝난 뒤에 저장된다 — 붙여넣은 값이 모두 들어가고, 그 위에 내가 친 칸이 남는다.
//   전에는 친 칸이 먼저 저장돼 붙여넣기 전체가 '다른 분이 바꾼 칸'으로 거절되거나(요청이 늦을 때), 내가 붙여넣은 값을 다른 분의 값으로 보고 물었다(답이 늦을 때).
//   정말 다른 분이 바꾼 칸은 전처럼 거절된다. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect as base, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API } from "./urls";

const expect = base.configure({ timeout: 30_000 }), OPEN = { timeout: 60_000 }, shot = shooter("paste_type_more");
test.describe.configure({ timeout: 180_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 20_000 });
const S: J = {}, OWNER = "owner@test.kr", SUBJ = "수학";
const YEAR = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const paste = async (page: Page, c: Locator, text: string) => {
  await c.focus();
  await page.evaluate((t) => { const dt = new DataTransfer(); dt.setData("text/plain", t); document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); }, text);
};
/** 붙여넣기만 4초 늦춘다. ask = 서버에 늦게 닿음 · answer = 서버는 바로 저장하고 답만 늦음. on = 붙여넣기를 보냄 */
async function late(page: Page, action: string, where: "ask" | "answer"): Promise<{ on: boolean; done: boolean }> {
  const h = { on: false, done: false }, wait = () => new Promise((ok) => setTimeout(ok, 4000));
  await page.route(API, async (r) => {
    if ((r.request().postDataJSON() as J | null)?.action !== action) return r.fallback();
    h.on = true;
    if (where === "ask") await wait();
    const x = await r.fetch({ timeout: 60_000 });
    if (where === "answer") await wait();
    h.done = true; await r.fulfill({ response: x });
  });
  return h;
}
const anaKey = (grade: number): J => ({ school_id: S.school, school_year: YEAR, subject: SUBJ, grade, semester: 1, period: "중간" });
const anaUrl = (grade: number) => `/#/weiz/naesin/qinput?c=${S.cid}&y=${YEAR}&s=${encodeURIComponent(SUBJ)}&l=${encodeURIComponent("중")}&sc=${S.school}&g=${grade}&e=${encodeURIComponent("1-중간")}`;

interface Case { name: string; action: string; path: (w: string) => string; cell: (p: Page, i: number) => Locator; vals: string[]; typed: string; now: (rq: APIRequestContext, w: string) => Promise<string[]> }
const sheet = (rq: APIRequestContext, w: string) => call(rq, "mockGet", { id: S[`m_${w}`] }), GRADE: Record<string, number> = { ask: 1, answer: 2, other: 3 };
const mock = (w: string) => `/#/weiz/mock/${S[`m_${w}`]}/settings`;
const CASES: Case[] = [
  { name: "모의고사 설정 문항 배점", action: "mockSetupPaste", path: mock, cell: (p, i) => p.getByLabel(`수학 ${i}번 배점`, { exact: true }), vals: ["6", "7", "8"], typed: "9",
    now: async (rq, w) => ((await sheet(rq, w)).items.math as J[]).map((x) => String(x.max)) },
  { name: "모의고사 설정 커트라인 점수", action: "mockSetupPaste", path: mock, cell: (p, i) => p.getByLabel(`커트라인 ${i} 수학`, { exact: true }), vals: ["31", "32", "33"], typed: "40",
    now: async (rq, w) => ((await sheet(rq, w)).cutoffs as J[]).slice(0, 3).map((x) => String(x.math)) },
  { name: "기출 문항 표 비고", action: "anaCells", path: (w) => anaUrl(GRADE[w]), cell: (p, i) => p.getByLabel(`${i}번째 줄 비고`), vals: ["붙인 하나", "붙인 둘", "붙인 셋"], typed: "친 글",
    now: async (rq, w) => ((await call(rq, "anaSheet", anaKey(GRADE[w]))).questions as J[]).map((q) => q.note) },
];

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(180_000);
  resetDb();
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", "update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('scores_mock', 'scores_naesin', 'analysis')"], { stdio: "inherit" });
  const rq = await playwright.request.newContext();
  S.owner = await token(rq, OWNER, "원장");
  S.cid = ((await call(rq, "me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  const has = ((await call(rq, "naesinPick", { area: "analysis" })).subjects as J[] ?? []).some((x) => x.center_id === S.cid && x.name === SUBJ);
  if (!has) await call(rq, "naesinSubjectSave", { center_id: S.cid, name: SUBJ, layout: "basic", sort: 10 });
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", `insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '가상붙다중', '중')`], { stdio: "inherit" });
  S.school = ((await call(rq, "naesinPick", { area: "analysis" })).schools as J[]).find((x) => x.name === "가상붙다중")!.id;
  for (const [i, w] of ["ask", "answer", "other"].entries()) {
    const id = S[`m_${w}`] = (await call(rq, "mockCreate", { school_year: 2052, round: i + 1, title: `가상 설정 ${i + 1}차` })).id;
    const area = (await call(rq, "mockGet", { id })).exam.areas.math[0];
    await call(rq, "mockItemAdd", { id, subject: "math", items: [1, 2, 3].map((n) => ({ no: String(n), area, max: 5 })), client_key: `ptm-i-${w}` });
    await call(rq, "mockCutoffAdd", { id, rows: ["가", "나", "다"].map((n) => ({ name: `가상${n}고`, math: 20, sci: 10 })), client_key: `ptm-c-${w}` });
    const paper = S[`a_${w}`] = (await call(rq, "anaEnsure", anaKey(GRADE[w]))).id;
    for (const n of [1, 2, 3]) await call(rq, "anaRowAdd", { id: paper, values: { no: String(n), content: `가상 문항 ${n}`, note: `앞 글 ${n}` }, client_key: `ptm-${w}-${n}` });
  }
  await rq.dispose();
});

for (const c of CASES) {
  for (const [where, how] of [["ask", "요청이 4초 늦음"], ["answer", "답이 4초 늦음"]] as const) {
    test(`${c.name}: 세 칸을 붙여넣는 동안 한 칸을 침 — ${how}`, async ({ page, request }) => {
      await openAs(page, OWNER, c.path(where), 60_000);
      await expect(c.cell(page, 3)).toBeVisible(OPEN);
      const h = await late(page, c.action, where), want = [c.vals[0], c.typed, c.vals[2]];
      await paste(page, c.cell(page, 1), `${c.vals.join("\n")}\n`);
      await expect.poll(() => h.on).toBe(true);
      await c.cell(page, 2).fill(c.typed); await c.cell(page, 2).press("Tab");
      expect(h.done, "아직 붙여넣는 중에 침").toBe(false);
      await expect(page.locator("#toasts")).toContainText(/칸을 붙여넣어 저장했습니다|아무것도 넣지 않았습니다/);
      await shot(page, `${c.name.replaceAll(" ", "_")}_${where}`);
      await expect(page.locator("#toasts")).toContainText("3칸을 붙여넣어 저장했습니다");
      await expect.poll(() => c.now(request, where)).toEqual(want);
      await expect(page.locator(".savest").first()).toHaveText("저장됨");
      await expect(page.getByRole("dialog"), "혼자 고쳤는데 '다른 분이 바꿨습니다'를 묻지 않음").toHaveCount(0);
      for (const i of [1, 2, 3]) await expect(c.cell(page, i)).toHaveValue(want[i - 1]);
      await page.unrouteAll({ behavior: "wait" }); await page.reload();
      for (const i of [1, 2, 3]) await expect(c.cell(page, i)).toHaveValue(want[i - 1], OPEN);
    });
  }
}

for (const c of [CASES[0], CASES[2]]) {
  test(`${c.name}: 붙여넣는 동안 정말 다른 분이 바꾼 칸이 있으면 전처럼 아무것도 넣지 않고, 그동안 친 칸은 저장된다`, async ({ page, request }) => {
    await openAs(page, OWNER, c.path("other"), 60_000);
    await expect(c.cell(page, 3)).toBeVisible(OPEN);
    const h = await late(page, c.action, "ask"), was = await c.now(request, "other"), theirs = c.action === "anaCells" ? "다른 분 글" : "2";
    await paste(page, c.cell(page, 1), `${c.vals.join("\n")}\n`);
    await expect.poll(() => h.on).toBe(true);
    if (c.action === "anaCells") await call(request, "anaCell", { id: S.a_other, q_id: ((await call(request, "anaSheet", anaKey(GRADE.other))).questions as J[])[0].id, field: "note", value: theirs, from: was[0] });
    else await call(request, "mockItemCell", { id: S.m_other, item_id: (await sheet(request, "other")).items.math[0].id, field: "max", value: 2, from: 5 });
    await c.cell(page, 2).fill(c.typed); await c.cell(page, 2).press("Tab");
    expect(h.done, "아직 붙여넣는 중에 침").toBe(false);
    await expect(page.locator("#toasts")).toContainText("다른 분이 바꾼 칸이 1개 있어 아무것도 넣지 않았습니다");
    await expect.poll(() => c.now(request, "other")).toEqual([theirs, c.typed, was[2]]);
    for (const [i, v] of [theirs, c.typed, was[2]].entries()) await expect(c.cell(page, i + 1)).toHaveValue(v);
  });
}

for (const [where, how] of [["ask", "요청이 4초 늦음"], ["answer", "답이 4초 늦음"]] as const) {
  test(`기출 문항 표: 붙여넣는 동안 아직 저장되지 않은 새 줄에 쓴 글도 화면과 서버에 남음 — ${how}`, async ({ page, request }) => {
    const id = (await call(request, "anaEnsure", { ...anaKey(where === "ask" ? 1 : 2), semester: 2 })).id, body = { ...anaKey(where === "ask" ? 1 : 2), semester: 2 };
    for (const n of [1, 2]) await call(request, "anaRowAdd", { id, values: { no: String(n), content: `가상 문항 ${n}`, note: `앞 글 ${n}` }, client_key: `ptm-new-${where}-${n}` });
    const cell = (i: number) => page.getByLabel(`${i}번째 줄 비고`), want = ["붙인 하나", "붙인 둘", "새 줄에 쓴 글"];
    await openAs(page, OWNER, anaUrl(where === "ask" ? 1 : 2).replace(/e=.*/, `e=${encodeURIComponent("2-중간")}`), 60_000);
    await expect(cell(2)).toHaveValue("앞 글 2", OPEN);
    await page.getByRole("button", { name: "+ 1문항" }).click(); await expect(cell(3)).toBeVisible();
    const h = await late(page, "anaCells", where);
    await paste(page, cell(1), "붙인 하나\n붙인 둘\n");
    await expect.poll(() => h.on).toBe(true);
    await cell(3).fill("새 줄에 쓴 글"); await cell(3).press("Tab");
    expect(h.done, "아직 붙여넣는 중에 씀").toBe(false);
    await expect(page.locator("#toasts")).toContainText("2칸을 붙여넣어 저장했습니다");
    await expect.poll(async () => ((await call(request, "anaSheet", body)).questions as J[]).map((q) => q.note)).toEqual(want);
    await expect(page.locator(".savest").first()).toHaveText("저장됨");
    for (const i of [1, 2, 3]) await expect(cell(i), "새로 고치지 않아도 보임").toHaveValue(want[i - 1], { timeout: 5_000 });
  });
}
