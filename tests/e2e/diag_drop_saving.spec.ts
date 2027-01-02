// 온라인 진단 설정: 저장의 답이 오기 전에 고친 것을 버렸을 때(할 일 154번). 저장은 이미 나갔으므로 답이 오면 저장된 값이 보여야 한다.
//   전에는 버린 뒤의 옛 글을 '저장하는 동안 더 고친 것'으로 보아, [저장]을 한 번 더 누르면 방금 저장한 값이 옛 것으로 되돌아갔다. 반대쪽(정말 더 고친 것은 남음)도 지킨다. 자료는 모두 지어낸 가상 자료.
import { expect, type Page, test } from "@playwright/test";
import { type Call } from "./class_walk_kit";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, WS as B } from "./diag_kit";
import { resetDb } from "./fixtures";
import { holdNext } from "./hold_kit";

test.describe.configure({ mode: "default", timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 20_000 });
const LOAD = { timeout: 30_000 }, MORE = "더 고친 내용은 아직 저장 전입니다", shot = shooter("diag_drop_saving");
let di: Call;
test.beforeAll(async ({ playwright }) => { test.setTimeout(120_000); resetDb(); const rq = await playwright.request.newContext(), T = await diagAccounts(rq, "ds"); di = (a, b = {}) => apiCall(rq, a, b, T.owner, B); });
/** 걸음마다 학급 둘 · 세부영역 한 줄 · 평균 한 줄에서 시작 */
const grade = async () => ((await di("diagClasses")).grades as J[]).find((x) => x.grade === "중2"), names = async () => (await grade())!.rows.map((x: J) => x.name);
test.beforeEach(async () => {
  const g = await grade(), put = { grade: "중2", stamp: g?.stamp ?? "0", rows: ["가상갑반", "가상을반"].map((name, i) => ({ ...(g?.rows[i] ? { id: g.rows[i].id } : {}), name, is_below: false })) }, r = await di("diagClassesSave", put); if (r.avg_ask?.length) await di("diagClassesSave", { ...put, avg_seen: r.avg_sig });
  const a = await di("diagClassAvg"); await di("diagClassAvgSave", { grade: "중2", stamp: a.stamps.중2 ?? "", rows: ["가상갑반", "가상을반"].map((class_name) => ({ class_name, listening: 1, reading: 1, writing: 1, vocab: 1, grammar: 1, total: 5 })) });
  const c = (await di("bankConfigGet")).config; await di("bankConfigSave", { ver: c.ver, sub_types: { ...c.sub_types, Grammar: ["가상시제"] }, proper_nouns: c.proper_nouns });
});
const box = (p: Page, id: string) => p.getByTestId(id), said = (p: Page) => p.locator("#toasts"), bad = (p: Page) => p.locator("main").getByText("저장 안 됨", { exact: true }), nth = (p: Page, n: number) => p.getByLabel(`${n}번째 학급 이름`), subs = (p: Page) => box(p, "diag-subs-Grammar"), cell = (p: Page, k: string) => p.getByLabel(`가상갑반 ${k}`, { exact: true });
const open = (p: Page, tab = "") => openAs(p, "owner@test.kr", `/#/${B}/diag/settings${tab ? `?t=${tab}` : ""}`, 45_000), tab = (p: Page, name: string | RegExp) => p.getByRole("tab", { name }).click();
/** 저장을 누르고 답을 붙잡아 둠 */
const hold = async (p: Page, act: string, btn: string) => { const h = await holdNext(p, act); await box(p, btn).click(); await expect.poll(h.held, LOAD).toBe(true); return h; };
/** 저장 알림이 뜨면 그 글을 바로 한 번만 읽는다(기다리며 보면 알림이 사라진 뒤 통과한다) */
const saved = async (p: Page) => { await expect(said(p)).toContainText("저장했습니다.", LOAD); expect(await said(p).textContent(), "더 고쳤다고 하지 않음").not.toContain(MORE); };
const drop = (p: Page) => p.getByRole("button", { name: "고친 것 버리기" }).click();
const both = async (p: Page, name: string) => { await shot(p, name); await p.setViewportSize({ width: 1280, height: 800 }); await shot(p, `${name}_1280`); await p.setViewportSize({ width: 1707, height: 897 }); };
const WORDS = /세부영역/;

test("학급 목록: 저장 중에 [고친 것 버리기] → 답이 오면 저장된 이름이 보이고 '저장 안 됨'이 없음", async ({ page: p }) => {
  await open(p); await expect(nth(p, 1)).toHaveValue("가상갑반", LOAD); await nth(p, 1).fill("가상병반"); const h = await hold(p, "diagClassesSave", "diag-classes-save"); await drop(p); await expect(nth(p, 1)).toHaveValue("가상갑반"); h.free();
  await saved(p); await both(p, "1_학급_버린뒤"); await expect(nth(p, 1)).toHaveValue("가상병반"); await expect(bad(p)).toHaveCount(0); expect(await names()).toEqual(["가상병반", "가상을반"]);
});
test("학급 목록: 버린 뒤 다른 줄을 고침 → 저장된 이름 · 새로 넣은 학급 위에 그 글만 얹히고, 다시 저장해도 되돌아가지 않음", async ({ page: p }) => {
  await open(p); await expect(nth(p, 1)).toHaveValue("가상갑반", LOAD); await nth(p, 1).fill("가상병반"); await p.getByRole("button", { name: "+ 1개 학급" }).click(); await nth(p, 3).fill("가상새반"); const h = await hold(p, "diagClassesSave", "diag-classes-save"); await drop(p); await nth(p, 2).fill("가상정반"); h.free();
  await expect(said(p)).toContainText(MORE, LOAD); await expect(bad(p)).toHaveCount(1); await expect(nth(p, 1)).toHaveValue("가상병반"); await expect(nth(p, 2)).toHaveValue("가상정반"); await expect(nth(p, 3)).toHaveValue("가상새반");
  await box(p, "diag-classes-save").click(); await expect.poll(names, LOAD).toEqual(["가상병반", "가상정반", "가상새반"]);
});
test("학급 목록: 버린 뒤 저장한 바로 그 이름을 다시 씀 → 나중에 쓴 이름이 남고, 다시 저장하면 들어감", async ({ page: p }) => {
  await open(p); await expect(nth(p, 1)).toHaveValue("가상갑반", LOAD); await nth(p, 1).fill("가상병반"); const h = await hold(p, "diagClassesSave", "diag-classes-save"); await drop(p); await nth(p, 1).fill("가상무반"); h.free();
  await expect(said(p)).toContainText(MORE, LOAD); await expect(nth(p, 1)).toHaveValue("가상무반"); await expect(bad(p)).toHaveCount(1); await box(p, "diag-classes-save").click(); await expect.poll(names, LOAD).toEqual(["가상무반", "가상을반"]);
});
test("학급 목록(반대쪽): 답을 기다리는 사이 더 고친 이름은 남고, 다시 저장하면 들어감", async ({ page: p }) => {
  await open(p); await expect(nth(p, 1)).toHaveValue("가상갑반", LOAD); await nth(p, 1).fill("가상병반"); const h = await hold(p, "diagClassesSave", "diag-classes-save"); await nth(p, 2).fill("가상정반"); await nth(p, 1).fill("가상갑반"); h.free();
  await expect(said(p)).toContainText(MORE, LOAD); await expect(nth(p, 1), "손으로 되돌린 이름도 내가 쓴 것").toHaveValue("가상갑반"); await expect(nth(p, 2)).toHaveValue("가상정반"); await box(p, "diag-classes-save").click(); await expect.poll(names, LOAD).toEqual(["가상갑반", "가상정반"]);
});

const sub = async () => (await di("bankConfigGet")).config.sub_types.Grammar as string[];
test("세부영역: 저장 중에 다른 탭으로 [버리고 옮기기] → 답이 온 뒤 돌아오면 저장된 글이 보이고 '저장 안 됨'이 없음", async ({ page: p }) => {
  await open(p); await tab(p, WORDS); await expect(subs(p)).toHaveValue("가상시제", LOAD); await subs(p).fill("가상시제\n가상관사"); const h = await hold(p, "bankConfigSave", "diag-words-save"); await tab(p, "학급 목록"); await p.getByRole("button", { name: "버리고 옮기기" }).click(); await expect(nth(p, 1)).toBeVisible(LOAD);
  await tab(p, WORDS); await expect(subs(p), "답이 오기 전").toHaveValue("가상시제"); h.free();
  await saved(p); await both(p, "2_세부영역_버린뒤"); await expect(subs(p)).toHaveValue("가상시제\n가상관사"); await expect(bad(p)).toHaveCount(0); expect(await sub()).toEqual(["가상시제", "가상관사"]);
});
test("세부영역: 버리고 돌아와 새로 쓴 줄 → 저장된 줄과 새 줄이 함께 남고, 다시 저장해도 저장된 줄이 빠지지 않음", async ({ page: p }) => {
  await open(p); await tab(p, WORDS); await expect(subs(p)).toHaveValue("가상시제", LOAD); await subs(p).fill("가상시제\n가상관사"); const h = await hold(p, "bankConfigSave", "diag-words-save"); await tab(p, "학급 목록"); await p.getByRole("button", { name: "버리고 옮기기" }).click(); await expect(nth(p, 1)).toBeVisible(LOAD);
  await tab(p, WORDS); await subs(p).fill("가상시제\n가상접속"); h.free(); await expect(said(p)).toContainText(MORE, LOAD); await expect(subs(p)).toHaveValue("가상시제\n가상관사\n가상접속"); await expect(bad(p)).toHaveCount(1); await box(p, "diag-words-save").click(); await expect.poll(sub, LOAD).toEqual(["가상시제", "가상관사", "가상접속"]);
});
test("세부영역(반대쪽): 답을 기다리는 사이 더 쓴 줄은 남고, 다시 저장하면 들어감", async ({ page: p }) => {
  await open(p); await tab(p, WORDS); await expect(subs(p)).toHaveValue("가상시제", LOAD); await subs(p).fill("가상관사"); const h = await hold(p, "bankConfigSave", "diag-words-save"); await subs(p).fill("가상시제\n가상접속"); h.free();
  await expect(said(p)).toContainText(MORE, LOAD); await expect(subs(p)).toHaveValue("가상시제\n가상접속"); await box(p, "diag-words-save").click(); await expect.poll(sub, LOAD).toEqual(["가상시제", "가상접속"]);
});

const avg = async () => { const a = ((await di("diagClassAvg")).avgs as J[]).find((x) => x.grade === "중2" && x.class_name === "가상갑반")!; return [a.listening, a.reading, a.total]; };
test("학급 평균: 저장 중에 [고친 것 버리기] → 저장된 값이 보이고, 더 고쳤다고 하지 않음", async ({ page: p }) => {
  await open(p, "avg"); await expect(cell(p, "Listening")).toHaveValue("1", LOAD); await cell(p, "Listening").fill("3"); const h = await hold(p, "diagClassAvgSave", "diag-avg-save"); await drop(p); await expect(cell(p, "Listening")).toHaveValue("1"); h.free();
  await saved(p); await both(p, "3_평균_버린뒤"); await expect(cell(p, "Listening")).toHaveValue("3"); await expect(bad(p)).toHaveCount(0);
});
test("학급 평균: 버린 뒤 같은 학급의 다른 칸을 고침 → 저장된 값 위에 그 칸만 얹히고, 다시 저장해도 되돌아가지 않음", async ({ page: p }) => {
  await open(p, "avg"); await expect(cell(p, "Listening")).toHaveValue("1", LOAD); await cell(p, "Listening").fill("3"); const h = await hold(p, "diagClassAvgSave", "diag-avg-save"); await drop(p); await cell(p, "Reading").fill("2"); h.free();
  await expect(said(p)).toContainText(MORE, LOAD); await expect(cell(p, "Listening")).toHaveValue("3"); await expect(cell(p, "Reading")).toHaveValue("2"); await expect(cell(p, "Total"), "섞인 값의 합").toHaveValue("8.0"); await box(p, "diag-avg-save").click(); await expect.poll(avg, LOAD).toEqual([3, 2, 8]);
});
test("학급 평균(반대쪽): 답을 기다리는 사이 더 친 칸은 남고, 다시 저장하면 들어감", async ({ page: p }) => {
  await open(p, "avg"); await expect(cell(p, "Listening")).toHaveValue("1", LOAD); await cell(p, "Listening").fill("3"); const h = await hold(p, "diagClassAvgSave", "diag-avg-save"); await cell(p, "Reading").fill("2"); h.free();
  await expect(said(p)).toContainText(MORE, LOAD); await expect(cell(p, "Reading")).toHaveValue("2"); await box(p, "diag-avg-save").click(); await expect.poll(avg, LOAD).toEqual([3, 2, 8]);
});
