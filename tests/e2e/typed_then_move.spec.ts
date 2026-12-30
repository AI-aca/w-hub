// 칸에 쓰다가 칸을 떠나지 않은 채 바로 그 줄의 [위로] · [아래로] · [삭제]를 누를 때(틀89): 방금 쓴 글이 옮긴 줄에 보이고, 혼자인데 '다른 분이 먼저 바꿨습니다'가 뜨지 않는다.
//   전에는 옮기기를 시작할 때 잡아 둔 옛 줄을 저장 답 뒤에 도로 넣어 쓰기 전 글이 보였고, 그 칸을 다시 고치면 거짓 충돌 창이 떴다.
//   새 줄을 서버에 넣는 동안의 [위로] · [삭제], 모의고사 커트라인 [삭제]도 같이 본다. 저장 답은 늦춘다. 자료는 모두 지어낸 가상 자료. 사진은 SHOTS_DIR 아래 typed_move/.
import { execFileSync } from "node:child_process";
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API } from "./urls";

const expect = base.configure({ timeout: 30_000 });
test.describe.configure({ timeout: 180_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const OWNER = "owner@test.kr", S: J = {}, YEAR = 2026;
const shot = shooter("typed_move");
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (p: Page, a: string, b: J, ws = "weiz") => apiCall(p.request, a, b, S.T, ws);
const cell = (p: Page, i: number) => p.locator(".main").getByLabel(`${i}번째 줄 세부 내용`);
const clash = (p: Page) => p.getByRole("dialog", { name: "다른 분이 먼저 바꿨습니다" });
const savest = (p: Page) => p.locator(".hsave .savest");
const PAPERS = [["move", 1, "중간"], ["mine", 1, "기말"], ["blank", 2, "중간"]] as const; // 시험마다 따로 써서 차례에 기대지 않는다
const key = (ws: string, n: string) => { const [, sem, period] = PAPERS.find(([x]) => x === n)!; return { school_id: S[ws].school, school_year: YEAR, subject: "수학", grade: 2, semester: sem, period }; };
const saved = async (p: Page, ws: string, n: string) => ((await call(p, "anaSheet", key(ws, n), ws)).questions as J[]).map((q) => q.content);
const shown = (p: Page) => p.locator(".main").getByLabel(/^\d+번째 줄 세부 내용$/).evaluateAll((es) => es.map((e) => (e as HTMLTextAreaElement).value).filter(Boolean));
/** 이 동작들의 답을 ms 늦춘다(서버는 바로 처리) */
async function slow(p: Page, actions: string[], ms: number): Promise<void> {
  await p.route(API, async (r) => {
    const a = /"action":"([^"]+)"/.exec(r.request().postData() ?? "")?.[1] ?? "";
    if (!actions.includes(a)) return r.fallback();
    const res = await r.fetch(); await new Promise((ok) => setTimeout(ok, ms)); await r.fulfill({ response: res });
  });
}
async function open(p: Page, ws: string, n: string): Promise<void> {
  const k = key(ws, n);
  await openAs(p, OWNER, `/#/${ws}/naesin/qinput?c=${S[ws].cid}&y=${YEAR}&s=${encodeURIComponent("수학")}&l=${encodeURIComponent("중")}&sc=${k.school_id}&g=2&e=${encodeURIComponent(`${k.semester}-${k.period}`)}`, 60_000);
  await expect(cell(p, 1)).toBeVisible();
}

test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  sql(`update core.workspace_areas set ready = true where area in ('scores_mock', 'scores_naesin', 'analysis')`);
  const rq = await rqNew.newContext();
  S.T = await token(rq, OWNER, "원장");
  await Promise.all(["weiz", "yonsei"].map(async (ws) => {
    const c = (a: string, b: J = {}) => apiCall(rq, a, b, S.T, ws), ct = ((await c("me")).centers as J[]).find((x) => x.workspace_id === ws)!;
    S[ws] = { cid: ct.id };
    await c("naesinSubjectSave", { center_id: ct.id, name: "수학", layout: "basic", sort: 10 });
    sql(`insert into org.schools (workspace_id, center_id, name, level) values ('${ws}', ${ct.id}, '가상옮김중', '중')`);
    S[ws].school = ((await c("naesinPick", { area: "analysis" })).schools as J[]).find((s) => s.name === "가상옮김중")!.id;
    for (const [n] of PAPERS) {
      const id = (await c("anaEnsure", key(ws, n))).id;
      for (const i of [1, 2, 3]) await c("anaRowAdd", { id, values: { no: String(i), content: `가상 문항 ${i}` }, client_key: `tm-${ws}-${n}-${i}` });
    }
  }));
  const m = (a: string, b: J) => apiCall(rq, a, b, S.T, "weiz");
  S.mock = (await m("mockCreate", { school_year: 2028, round: 1, title: "가상 옮김 모의" })).id;
  await rq.dispose();
});

for (const ws of ["weiz", "yonsei"]) {
  const nm = ws === "weiz" ? "A" : "B";
  test(`문항 입력(작업공간 ${nm}): 이어 쓰다가 바로 [위로] · [아래로] → 쓴 글이 옮긴 줄에 보임 · 다시 고쳐도 충돌 창 없음 · 새로 고쳐도 그대로`, async ({ page }) => {
    await open(page, ws, "move");
    await slow(page, ["anaCell", "anaRowMove"], 400);
    await cell(page, 2).click(); await page.keyboard.press("End"); await page.keyboard.type(" 이어 쓴 글", { delay: 30 });
    await page.getByRole("button", { name: "2번째 줄 위로" }).click();
    await expect.poll(() => saved(page, ws, "move")).toEqual(["가상 문항 2 이어 쓴 글", "가상 문항 1", "가상 문항 3"]);
    await expect(savest(page)).toHaveText("저장됨"); await page.waitForTimeout(800);
    await shot(page, `위로_${nm}`);
    expect.soft(await shown(page), "위로: 화면 = 저장된 것").toEqual(["가상 문항 2 이어 쓴 글", "가상 문항 1", "가상 문항 3"]);
    // 다시 고쳐도 혼자이므로 묻지 않음
    await cell(page, 1).fill("가상 문항 2 이어 쓴 글 더"); await cell(page, 1).press("Tab");
    await page.waitForTimeout(1500);
    await shot(page, `위로_다시고침_${nm}`);
    expect.soft(await clash(page).count(), "혼자인데 충돌 창").toBe(0);
    if (await clash(page).count()) await page.keyboard.press("Escape");
    await expect.poll(async () => (await saved(page, ws, "move"))[0]).toBe("가상 문항 2 이어 쓴 글 더");
    // 아래로
    await cell(page, 2).click(); await page.keyboard.press("End"); await page.keyboard.type(" 아래로 쓴 글", { delay: 30 });
    await page.getByRole("button", { name: "2번째 줄 아래로" }).click();
    const end = ["가상 문항 2 이어 쓴 글 더", "가상 문항 3", "가상 문항 1 아래로 쓴 글"];
    await expect.poll(() => saved(page, ws, "move")).toEqual(end);
    await expect(savest(page)).toHaveText("저장됨"); await page.waitForTimeout(800);
    await shot(page, `아래로_${nm}`);
    expect(await shown(page), "아래로: 화면 = 저장된 것").toEqual(end);
    await page.reload(); await expect(cell(page, 1)).toHaveValue(end[0]); expect(await shown(page)).toEqual(end);
  });
}

test("문항 입력: 옮긴 뒤 다른 분이 정말 바꿨을 때 [내 값으로 바꾸기]는 화면에 보이던 글(앞서 쓴 글)에 이어 쓴 내 글을 넣음", async ({ page }) => {
  await open(page, "weiz", "mine");
  await slow(page, ["anaCell", "anaRowMove"], 400);
  await cell(page, 2).click(); await page.keyboard.press("End"); await page.keyboard.type(" 앞서 쓴 글", { delay: 30 });
  await page.getByRole("button", { name: "2번째 줄 위로" }).click();
  await expect(cell(page, 1)).toHaveValue("가상 문항 2 앞서 쓴 글");
  await expect(savest(page)).toHaveText("저장됨");
  const q = ((await call(page, "anaSheet", key("weiz", "mine"))).questions as J[])[0], id = (await call(page, "anaSheet", key("weiz", "mine"))).paper.id;
  await call(page, "anaCell", { id, q_id: q.id, field: "content", value: "다른 분 글", from: "가상 문항 2 앞서 쓴 글" });
  await cell(page, 1).click(); await page.keyboard.press("End"); await page.keyboard.type(" 그리고 더", { delay: 30 }); await page.keyboard.press("Tab");
  await expect(clash(page)).toContainText("다른 분 글"); await expect(clash(page)).toContainText("가상 문항 2 앞서 쓴 글 그리고 더");
  await shot(page, "내값으로_창");
  await clash(page).getByRole("button", { name: /^내 값/ }).click();
  await expect.poll(async () => (await saved(page, "weiz", "mine"))[0]).toBe("가상 문항 2 앞서 쓴 글 그리고 더");
  await expect(cell(page, 1)).toHaveValue("가상 문항 2 앞서 쓴 글 그리고 더");
});

test("문항 입력: 쓰다가 바로 [삭제] → 거짓 '다른 분이 고쳤습니다' 없음 · 새 줄을 넣는 동안의 [위로] · [삭제]도 저장된 것과 같음", async ({ page }) => {
  await open(page, "weiz", "blank");
  await slow(page, ["anaCell", "anaRowMove", "anaRowAdd", "anaRowDelete"], 600);
  const ask = page.getByRole("dialog", { name: "줄 삭제" });
  await cell(page, 3).click(); await page.keyboard.press("End"); await page.keyboard.type(" 쓰고 바로 지움", { delay: 30 });
  await page.getByRole("button", { name: "3번째 줄 삭제" }).click();
  await ask.getByRole("button", { name: "삭제", exact: true }).click();
  await page.waitForTimeout(2_000);
  await shot(page, "삭제_묻는창");
  expect.soft(await ask.count(), "혼자인데 다시 물음").toBe(0);
  if (await ask.count()) await ask.getByRole("button", { name: "삭제", exact: true }).click();
  await expect.poll(() => saved(page, "weiz", "blank")).toEqual(["가상 문항 1", "가상 문항 2"]);
  // 새 줄에 쓰고 바로 위로
  await page.getByRole("button", { name: "+ 1문항" }).click();
  await cell(page, 3).fill("새 문항"); await page.getByRole("button", { name: "3번째 줄 위로" }).click();
  await expect.poll(() => shown(page)).toEqual(["가상 문항 1", "새 문항", "가상 문항 2"]);
  await expect(savest(page)).toHaveText("저장됨"); await page.waitForTimeout(1_500);
  expect.soft(await saved(page, "weiz", "blank"), "새 줄 위로: 저장된 차례 = 화면").toEqual(["가상 문항 1", "새 문항", "가상 문항 2"]);
  // 새 줄에 쓰고 바로 삭제
  await page.getByRole("button", { name: "+ 1문항" }).click();
  await cell(page, 4).fill("곧 지울 문항"); await page.getByRole("button", { name: "4번째 줄 삭제" }).click();
  await ask.getByRole("button", { name: "삭제", exact: true }).click(); // 넣기가 끝난 뒤에 묻는다(서버에 있는 줄이므로)
  await expect.poll(() => shown(page)).not.toContain("곧 지울 문항");
  await page.waitForTimeout(1_500);
  expect(await saved(page, "weiz", "blank"), "지운 새 줄이 서버에 남지 않음").not.toContain("곧 지울 문항");
});

test("모의고사 설정: 커트라인 이름을 고치다가 바로 [삭제] → 고친 이름으로 한 번만 묻고 지움", async ({ page }) => {
  const had = (await call(page, "mockGet", { id: S.mock })).cutoffs as J[];
  for (const c of had) await call(page, "mockCutoffDelete", { id: S.mock, cutoff_id: c.id, from: { name: c.name, math: c.math, sci: c.sci } });
  await call(page, "mockCutoffAdd", { id: S.mock, rows: [{ name: "가상고", math: 20, sci: 10 }], client_key: `tm-${Date.now()}` });
  await openAs(page, OWNER, `/#/weiz/mock/${S.mock}/settings`, 60_000);
  await slow(page, ["mockCutoffCell"], 800);
  const n = page.getByLabel("커트라인 1 이름", { exact: true }), ask = page.getByRole("dialog", { name: "커트라인 삭제" });
  await n.click(); await page.keyboard.press("End"); await page.keyboard.type(" 고침", { delay: 30 });
  await page.getByRole("button", { name: "커트라인 1 삭제" }).click();
  await expect(ask).toContainText("'가상고 고침'");
  await ask.getByRole("button", { name: "삭제", exact: true }).click();
  await expect.poll(async () => ((await call(page, "mockGet", { id: S.mock })).cutoffs as J[]).length).toBe(0);
  await expect(ask).toHaveCount(0);
});
