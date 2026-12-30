// 기출 문항 입력: 아직 저장되지 않은 줄 · 빈 시험의 첫 줄에 붙여넣은 엑셀 표도 줄과 칸으로 나뉘어 들어감(틀121) ·
// 내신 설정: 앞 저장이 도는 동안 누른 다음 저장을 버리지 않고 차례로 보냄(틀122). 자료는 모두 지어낸 가상 자료. 사진은 SHOTS_DIR 아래 paste_and_turn/.
import { execFileSync } from "node:child_process";
import { expect as base, request as rqNew, test, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API } from "./urls";

const expect = base.configure({ timeout: 20_000 });
test.describe.configure({ timeout: 180_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 20_000 });
const OWNER = "owner@test.kr", S: J = {}, shot = shooter("paste_and_turn"), WS = ["weiz", "yonsei"] as const;
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (a: string, b: J = {}, ws = "weiz"): Promise<J> => apiCall(S.rq, a, b, S.T, ws);
const key = (ws: string, grade: number, period = "중간", semester = 1) => ({ school_id: S[`sc_${ws}`], school_year: year, subject: "수학", grade, semester, period });
const url = (ws: string, grade: number, e = "1-중간") => `/#/${ws}/naesin/qinput?c=${S[`c_${ws}`]}&y=${year}&s=${encodeURIComponent("수학")}&l=${encodeURIComponent("중")}&sc=${S[`sc_${ws}`]}&g=${grade}&e=${encodeURIComponent(e)}`;
/** 저장된 문항: 번호 · 세부 내용. 붙여넣기는 번호 칸부터 여섯 칸(번호 · 형태 · 유형 · 단원 · 난이도 · 세부 내용) 가운데 두 칸을 채운다 */
const rows = async (ws: string, grade: number) => ((await call("anaSheet", key(ws, grade), ws)).questions as J[]).map((q) => [q.no, q.content]);
const cell = (page: Page, i: number, f = "세부 내용") => page.getByLabel(`${i}번째 줄 ${f}`);
/** 엑셀에서 복사한 글을 그 칸에 붙여넣기. 화면이 막지 않으면 브라우저처럼 그 칸에 글 그대로 */
async function paste(page: Page, c: Locator, text: string, html = ""): Promise<void> {
  await c.focus();
  await page.evaluate(([t, h]) => {
    const dt = new DataTransfer(), el = document.activeElement!;
    dt.setData("text/plain", t); if (h) dt.setData("text/html", h);
    if (el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }))) document.execCommand("insertText", false, t);
  }, [text, html]);
}
const NO = "번호", line = (no: string, content: string) => `${no}\t\t\t\t\t${content}`;
const SIX = `${line("가1", "가상 문항 하나")}\r\n${line("가2", "가상 문항 둘")}\r\n${line("가3", "가상 문항 셋")}\r\n`;
const toasts = (page: Page) => page.locator("#toasts");

test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  sql("update core.workspace_areas set ready = true where area in ('analysis','scores_naesin')");
  S.rq = await rqNew.newContext();
  S.T = await token(S.rq, OWNER, "원장");
  const cs = (await call("me")).centers as J[];
  for (const ws of WS) {
    const c = S[`c_${ws}`] = cs.find((x) => x.workspace_id === ws)!.id;
    const has = ((await call("naesinPick", { area: "analysis" }, ws)).subjects as J[] ?? []).filter((x) => x.center_id === c).map((x) => x.name);
    for (const [n, sort] of [["수학", 10], ["과학", 20]] as const) if (!has.includes(n)) await call("naesinSubjectSave", { center_id: c, name: n, layout: "basic", sort }, ws);
    sql(`insert into org.schools (workspace_id, center_id, name, level) values ('${ws}', ${c}, '가상붙임중', '중')`);
    S[`sc_${ws}`] = ((await call("naesinPick", { area: "analysis" }, ws)).schools as J[]).find((x) => x.name === "가상붙임중")!.id;
  }
});
test.afterAll(() => S.rq?.dispose());

for (const ws of WS) test(`빈 시험의 첫 줄에 세 줄 × 두 칸: 줄과 칸으로 나뉘어 저장(작업공간 ${ws === "weiz" ? "A" : "B"})`, async ({ page }) => {
  await openAs(page, OWNER, url(ws, 1), 60_000);
  await paste(page, cell(page, 1, NO), SIX);
  await expect(toasts(page)).toContainText("6칸을 붙여넣어 저장했습니다(새 줄 3개)."); // 알림은 2.5초 뒤 사라지므로 붙인 바로 뒤에 본다
  await shot(page, `1_빈시험_첫줄_${ws}`);
  await cell(page, 1).blur(); await page.waitForTimeout(3000); await expect(page.getByText("저장 중…")).toHaveCount(0);
  for (const [i, n] of [[1, "하나"], [2, "둘"], [3, "셋"]] as const) { await expect(cell(page, i)).toHaveValue(`가상 문항 ${n}`); await expect(cell(page, i, NO)).toHaveValue(`가${i}`); }
  const want = [["가1", "가상 문항 하나"], ["가2", "가상 문항 둘"], ["가3", "가상 문항 셋"]];
  await expect.poll(() => rows(ws, 1)).toEqual(want);
  await page.reload(); await expect(cell(page, 3)).toHaveValue("가상 문항 셋", { timeout: 60_000 });
  expect(await rows(ws, 1)).toEqual(want);
});

test("저장된 줄에서 시작해 새 줄 · 모자란 줄까지: 차례 그대로, 표 밖 칸은 무엇인지 알림", async ({ page }) => {
  const id = (await call("anaEnsure", key("weiz", 2))).id;
  for (const i of [1, 2]) await call("anaRowAdd", { id, values: { no: String(i), content: `앞 문항 ${i}` }, client_key: `turn-${i}` });
  await openAs(page, OWNER, url("weiz", 2), 60_000);
  await expect(cell(page, 2)).toHaveValue("앞 문항 2");
  await page.getByRole("button", { name: "+ 1문항" }).click(); await expect(cell(page, 3)).toBeVisible(); // 저장 안 된 새 줄 하나, 넷째 · 다섯째 줄은 없음
  await paste(page, cell(page, 2, NO), `${line("나2", "새 글 2")}\t넘친 글\n${line("나3", "새 글 3")}\n\t\n${line("나5", "새 글 5")}\n`);
  await expect(toasts(page)).toContainText("10칸을 붙여넣어 저장했습니다(바뀐 칸 2 · 새 줄 2개).");
  await expect(toasts(page)).toContainText("표 밖으로 넘친 1칸은 넣지 않았습니다: 2번째 줄 ‘넘친 글’");
  await expect.poll(() => rows("weiz", 2)).toEqual([["1", "앞 문항 1"], ["나2", "새 글 2"], ["나3", "새 글 3"], ["나5", "새 글 5"]]);
  await expect(cell(page, 5)).toHaveValue("새 글 5");
  // 새 줄에서 시작해도 같다
  await page.getByRole("button", { name: "+ 1문항" }).click();
  await paste(page, cell(page, 6, NO), `${line("다6", "새 글 6")}\n${line("다7", "새 글 7")}`);
  await expect.poll(async () => (await rows("weiz", 2)).slice(4)).toEqual([["다6", "새 글 6"], ["다7", "새 글 7"]]);
  // 저장된 줄 안에서만 붙이면 원래대로
  await paste(page, cell(page, 1, NO), `${line("라1", "고친 1")}\n${line("라2", "고친 2")}`);
  await expect(toasts(page)).toContainText("12칸을 붙여넣어 저장했습니다(바뀐 칸 4).");
  await expect.poll(async () => (await rows("weiz", 2)).slice(0, 2)).toEqual([["라1", "고친 1"], ["라2", "고친 2"]]);
});

test("한 칸짜리 여러 줄 글: 엑셀의 한 칸 · 문서에서 복사한 글은 나누지 않고 그 칸에", async ({ page }) => {
  await openAs(page, OWNER, url("weiz", 3), 60_000);
  await paste(page, cell(page, 1), "다음을 읽고\n물음에 답하시오", "<p>다음을 읽고</p><p>물음에 답하시오</p>"); await cell(page, 1).blur();
  await expect.poll(async () => (await rows("weiz", 3)).length).toBe(1);
  await paste(page, cell(page, 2, NO), line("나2", "\"둘째 문항\n이어지는 줄\"")); // 줄바꿈이 든 칸 + 옆 칸
  await expect.poll(async () => (await rows("weiz", 3)).slice(1)).toEqual([["나2", "둘째 문항 이어지는 줄"]]);
  await paste(page, cell(page, 3), "한 줄 글"); await cell(page, 3).blur();
  await expect.poll(async () => (await rows("weiz", 3)).slice(2)).toEqual([["3", "한 줄 글"]]);
  expect((await rows("weiz", 3))[0][1].replace(/\s+/g, " ")).toBe("다음을 읽고 물음에 답하시오");
});

/** 이 동작들의 답을 ms 만큼 늦추고, 보낸 것을 차례로 모은다 */
async function slow(page: Page, ms: number, ...actions: string[]): Promise<J[]> {
  const sent: J[] = [];
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON() as J;
    if (!actions.includes(b?.action)) return r.fallback();
    sent.push(b); await new Promise((f) => setTimeout(f, ms));
    return r.fallback();
  });
  return sent;
}
const active = async (ws: string, name: string): Promise<boolean> => ((await call("naesinPick", { area: "analysis" }, ws)).subjects as J[]).find((x) => x.center_id === S[`c_${ws}`] && x.name === name)!.active;
const use = (page: Page, n: string) => page.getByRole("checkbox", { name: `${n} 사용`, exact: true });
const codes = async (ws: string): Promise<string[]> => ((await call("anaCodes", {}, ws)).codes as J[]).filter((c) => c.subject === "수학" && c.level === "중" && c.kind === "form").map((c) => c.name);
async function settings(page: Page, ws: string): Promise<Locator> {
  await openAs(page, OWNER, `/#/${ws}/naesin/qsettings?c=${S[`c_${ws}`]}`, 60_000);
  const card = page.locator(".card").filter({ has: page.getByLabel("선택 목록", { exact: true }) });
  await card.locator("label", { hasText: /^과목/ }).locator("select").selectOption("수학");
  await expect(use(page, "과학")).toBeVisible();
  return card.getByLabel("선택 목록", { exact: true });
}

for (const ws of WS) test(`선택 목록을 고치고 바로 [사용]을 끄면 둘 다 저장(작업공간 ${ws === "weiz" ? "A" : "B"})`, async ({ page }) => {
  const list = await settings(page, ws), before = await codes(ws);
  await list.fill([...before, "가상형"].join("\n"));
  await use(page, "과학").click();
  await page.waitForTimeout(3000);
  await use(page, "과학").scrollIntoViewIfNeeded(); await shot(page, `2_목록_바로_사용_${ws}`);
  await expect(use(page, "과학")).not.toBeChecked();
  await expect.poll(() => active(ws, "과학")).toBe(false);
  await expect.poll(() => codes(ws)).toEqual([...before, "가상형"]);
  await page.reload(); await expect(use(page, "과학")).not.toBeChecked({ timeout: 60_000 });
  await use(page, "과학").click(); await expect.poll(() => active(ws, "과학")).toBe(true);
});

test("저장이 느릴 때: [사용] 빠르게 두 번 · 두 과목 잇따라 · 같은 목록을 두 번 고침 · 단원 설명과 AI 대상 과목도 차례로 저장", async ({ page }) => {
  await call("naesinSubjectSave", { center_id: S.c_weiz, name: "가상국어", layout: "basic", sort: 30 }); // 사용 중인 과목은 하나 이상이어야 하므로(서버 규칙) 둘을 꺼도 하나가 남게
  await call("anaAiSubjectsSave", { subject: "가상국어", on: true, all: ["수학", "과학", "가상국어"] }); // AI 분석 대상 과목도 같은 규칙
  const list = await settings(page, "weiz"), sent = await slow(page, 1200, "naesinSubjectSave", "anaCodesSave", "anaCenterSave", "anaUnitNoteSave", "anaAiSubjectsSave");
  await use(page, "과학").click(); await use(page, "과학").click();
  await expect(use(page, "과학"), "누른 대로 보임").toBeChecked();
  await expect.poll(() => sent.map((b) => b.active)).toEqual([false, true]);
  await page.waitForTimeout(1800); await expect(use(page, "과학")).toBeChecked(); expect(await active("weiz", "과학")).toBe(true);
  await use(page, "수학").click(); await use(page, "과학").click();
  await expect(use(page, "수학")).not.toBeChecked(); await expect(use(page, "과학")).not.toBeChecked();
  await expect.poll(async () => [await active("weiz", "수학"), await active("weiz", "과학")]).toEqual([false, false]);
  await use(page, "과학").click(); await use(page, "수학").click();
  await expect.poll(async () => [await active("weiz", "수학"), await active("weiz", "과학")]).toEqual([true, true]);
  await page.waitForTimeout(1500);
  // 같은 목록을 앞 저장이 끝나기 전에 또 고침: 혼자인데 충돌 창이 뜨지 않고 마지막 글이 남는다
  const was = await codes("weiz");
  await list.fill([...was, "하나째"].join("\n")); await list.blur();
  await list.fill([...was, "하나째", "둘째"].join("\n")); await list.blur();
  const name = page.getByLabel("학원 표시 이름"); await name.fill("가상 이름"); await name.blur();
  await expect.poll(() => codes("weiz")).toEqual([...was, "하나째", "둘째"]);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(list).toHaveValue([...was, "하나째", "둘째"].join("\n"));
  await expect.poll(async () => ((await call("naesinPick", { area: "analysis" })).centers as J[]).find((c) => c.id === S.c_weiz)!.display_name).toBe("가상 이름");
  // AI 분석 대상 과목 둘을 잇따라
  const ai = (n: string) => page.getByRole("checkbox", { name: `${n} AI 분석 대상` }), a0 = await ai("수학").isChecked(), b0 = await ai("과학").isChecked();
  sent.length = 0;
  await ai("수학").click(); await ai("과학").click();
  await expect.poll(() => sent.filter((b) => b.action === "anaAiSubjectsSave").map((b) => [b.subject, b.on])).toEqual([["수학", !a0], ["과학", !b0]]);
  await page.waitForTimeout(2000);
  expect([await ai("수학").isChecked(), await ai("과학").isChecked()]).toEqual([!a0, !b0]);
});

test("기출 문항 입력: 30초 확인이 내 저장과 엇갈려도 '다른 분이 고친 내용' 글이 없음 · 정말 다른 곳에서 고치면 알리고 반영", async ({ page }) => {
  await call("anaEnsure", key("weiz", 1, "기말"));
  const at = key("weiz", 1, "기말"), SAID = "다른 분이 고친 내용을 반영했습니다", now = () => call("anaSheet", at);
  const id = (await now()).paper.id;
  await call("anaRowAdd", { id, values: { no: "1", content: "가상 처음", note: "" }, after_id: 0, client_key: "own-1" });
  await openAs(page, OWNER, url("weiz", 1, "1-기말"), 60_000);
  await expect(cell(page, 1)).toHaveValue("가상 처음", { timeout: 60_000 });
  // 확인의 답(내 저장 앞의 판)을 붙잡아 두고, 그사이 내 저장을 끝낸 뒤 놓는다
  let go = () => {}, held = 0; const gate = new Promise<void>((f) => { go = f; });
  await page.route(API, async (r) => { if ((r.request().postDataJSON() as J)?.action !== "anaStamp" || held++) return r.fallback(); const res = await r.fetch(); await gate; return r.fulfill({ response: res }); });
  await expect.poll(() => held, { timeout: 45_000 }).toBeGreaterThanOrEqual(1);
  await cell(page, 1).fill("내가 고친 글"); await cell(page, 1).blur();
  await expect.poll(async () => (await now()).questions[0].content).toBe("내가 고친 글");
  await expect(page.getByText("저장 중…")).toHaveCount(0);
  const again = page.waitForResponse((r) => (r.request().postDataJSON() as J)?.action === "anaSheet");
  go(); await again; await page.waitForTimeout(2000);
  await expect(toasts(page)).not.toContainText(SAID);
  await expect(cell(page, 1)).toHaveValue("내가 고친 글");
  await call("anaCell", { id, q_id: (await now()).questions[0].id, field: "content", value: "다른 곳에서 고침", from: "내가 고친 글" });
  await expect(cell(page, 1)).toHaveValue("다른 곳에서 고침", { timeout: 45_000 });
  await expect(toasts(page)).toContainText(SAID);
});
