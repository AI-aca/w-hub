// 온라인 진단 셋째 길: 문항 관리 · 응시 관리 · 응시 기록 · 점수 직접 넣기에서 창이나 칸을 열어 둔 사이 다른 분(또는 학생)이 줄을 넣거나 빼거나 고침.
//   한 일은 내가 누른 그 줄에 · 보고 누른 뜻대로 되고, 그럴 수 없으면 까닭을 알리며, 쓴 글은 말없이 사라지지 않아야 한다. 자료는 모두 지어낸 가상 자료.
import { expect, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagIssue, diagPaper, diagTake, examCall, WS } from "./diag_kit";
import { resetDb } from "./fixtures";
import { heard, listen, quiet } from "./slow_kit";

test.describe.configure({ mode: "default", timeout: 150_000 });
const S: J = {}, LOAD = { timeout: 30_000 }, OWNER = "owner@test.kr", shot = shooter("diag_third_way");
let call: (a: string, b?: J) => Promise<J>, exam: (a: string, b: J) => Promise<J>, give: (nm: string) => Promise<{ id: number; code: string }>, n = 0, one: { pid: number; q: number[] };
const ck = () => `e2e${Date.now()}tw${n++}`;
test.beforeAll(async ({ playwright }) => { resetDb(); const rq = await playwright.request.newContext(); S.T = await diagAccounts(rq, "tw"); await rq.dispose(); });
/** 걸음마다 새 시험지(문항 넷: 듣기 · 문법 · 독해 · 작문) — 앞 걸음이 다음 걸음의 자료를 바꾸지 않게 */
test.beforeEach(async ({ request, page }, info) => {
  call = (a, b = {}) => apiCall(request, a, b, S.T.owner, WS); exam = (a, b) => examCall(request, a, b); give = (nm) => diagIssue(request, S.T.de, one.pid, nm);
  one = await diagPaper(request, S.T.owner, `가상 셋째${info.title.split(" ")[0]}`, 40); await page.setViewportSize({ width: 1707, height: 897 });
});
const enter = async (p: Page, scr: string) => { await openAs(p, OWNER, `/#/${WS}/diag/${scr}?p=${one.pid}`, 45_000); await expect(p.locator(".loading")).toHaveCount(0, LOAD); await listen(p); };
const dlg = (p: Page, name: string | RegExp) => p.getByRole("dialog", { name, exact: true });
const parts = async (): Promise<J> => await call("bankQuestions", { paper_id: one.pid });
const plain = (t: string) => t.replace(/<[^>]*>/g, "").replace(/^가상 | 질문$/g, "");
const order = async () => ((await parts()).questions as J[]).sort((a, b) => a.no - b.no).map((q) => plain(q.title_html));
const qOf = async (t: string): Promise<J> => ((await parts()).questions as J[]).find((q) => plain(q.title_html) === t)!;
const qRows = (p: Page) => p.getByTestId("diag-questions").locator("tbody tr");
const del = async (t: string) => { const q = await qOf(t); await call("bankQuestionDelete", { id: q.id, ver: q.ver }); };
const add = async (t: string, v: J = {}) => await call("bankQuestionSave", { paper_id: one.pid, client_key: ck(), values: { section: "Reading", qtype: "주관형", difficulty: "중", score: 1, title_html: t, answer: "가상", ...v } });
const back = async () => { const t = ((await call("bankTrash", { paper_id: one.pid })).rows as J[])[0]; await call("bankTrashRestore", { id: t.id }); };
/** 창이나 글이 바뀐 화면은 두 너비로 찍는다 */
const both = async (p: Page, nm: string) => { await shot(p, nm); await p.setViewportSize({ width: 1280, height: 720 }); await p.waitForTimeout(300); await shot(p, `${nm}_1280`); await p.setViewportSize({ width: 1707, height: 897 }); };
const told = async (p: Page) => (await heard(p)).join(" | ");
/** 보고 누른 뜻대로 되었거나, 다른 분이 바꿔 그대로 둔 것을 알림 */
const meant = async (p: Page, ok: boolean, why: string) => { const h = await told(p); expect.soft(ok || /다른 분|그사이|바뀌/.test(h), `${why} — 알림: ${h}`).toBe(true); };

test("1 문항 [위로] · [아래로]: 다른 분이 앞 문항을 빼거나 되살림 → 보던 이웃과 자리를 바꾸거나 알림(두 칸 가거나 말없이 그대로 아님)", async ({ page }) => {
  await enter(page, "questions"); await expect(qRows(page)).toHaveCount(4, LOAD); await del("듣기");
  await page.getByRole("button", { name: "2번 아래로" }).click(); await expect(qRows(page)).toHaveCount(3, LOAD); await page.waitForTimeout(500); await shot(page, "1_아래로");
  const a = await order(); console.log("1 아래로", a); await meant(page, a.join() === ["독해", "문법", "작문"].join(), `문법을 독해 바로 아래로(된 것 ${a})`);
  const m = await qOf("문법"); await call("bankQuestionMove", { id: m.id, ver: m.ver, to: 1 }); await page.reload(); await listen(page); await expect(qRows(page)).toHaveCount(3, LOAD); await back();
  await page.getByRole("button", { name: "2번 위로" }).click(); await expect(qRows(page)).toHaveCount(4, LOAD); await page.waitForTimeout(500); await shot(page, "1_위로");
  const was = ["듣기", "문법", "독해", "작문"], b = await order(); console.log("1 위로", b); await meant(page, b.join() !== was.join() && b.indexOf("독해") < b.indexOf("문법"), `독해를 문법 위로(된 것 ${b})`);
});

test("2 문항 창: 글을 쓰는 사이 다른 분이 그 문항의 차례만 바꿈 → 쓴 글이 저장됨(아무도 이 문항의 글을 고치지 않았음)", async ({ page }) => {
  await enter(page, "questions"); await page.getByRole("button", { name: "3번 고치기" }).click(); const d = dlg(page, "3번 문항 고치기"); await d.getByTestId("diag-q-title").fill("가상으로 길게 고쳐 쓴 독해");
  const q = await qOf("독해"); await call("bankQuestionMove", { id: q.id, ver: q.ver, to: 1 }); await d.getByTestId("diag-q-save").click(); await page.waitForTimeout(2500); await shot(page, "2_차례만바뀜");
  const now = await order(); expect.soft(now, `쓴 글이 저장되고 바꾼 차례도 그대로 — 창: ${await d.count() ? await d.locator("[role=alert]").allInnerTexts() : "닫힘"}`).toEqual(["으로 길게 고쳐 쓴 독해", "듣기", "문법", "작문"].map((x) => x === "으로 길게 고쳐 쓴 독해" ? "가상으로 길게 고쳐 쓴 독해" : x));
});

test("3 문항 창: 쓰는 사이 다른 분이 같은 문항의 글을 고침 → 덮지 않고 알림 · 쓴 글은 창에 · 다른 분이 삭제함 → 까닭과 쓴 글", async ({ page }) => {
  await enter(page, "questions"); await page.getByRole("button", { name: "2번 고치기" }).click(); let d = dlg(page, "2번 문항 고치기"); await d.getByTestId("diag-q-title").fill("가상 내가 쓴 문법");
  const q = await qOf("문법"); await call("bankQuestionSave", { id: q.id, ver: q.ver, values: { ...q, title_html: "가상 다른 분 문법" } }); await d.getByTestId("diag-q-save").click();
  await expect(d.locator("[role=alert]")).toContainText("그사이 다른 분이 이 문항을 고쳤습니다", LOAD); await expect.soft(d.getByTestId("diag-q-title")).toHaveText("가상 내가 쓴 문법"); await expect.soft(qRows(page).nth(1)).toContainText("가상 다른 분 문법"); await shot(page, "3_부딪힘");
  expect.soft((await parts()).questions.map((x: J) => x.title_html)).toContain("가상 다른 분 문법"); await d.getByRole("button", { name: "취소" }).click(); const ask = page.locator("dialog.confirm"); if (await ask.count()) await ask.locator(".btn.pri, .btn.bad").last().click();
  await page.getByRole("button", { name: "4번 고치기" }).click(); d = dlg(page, "4번 문항 고치기"); await d.getByTestId("diag-q-title").fill("가상 내가 쓴 작문"); await del("작문"); await d.getByTestId("diag-q-save").click();
  await expect(d.locator("[role=alert]")).toBeVisible(LOAD); await expect.soft(d.getByTestId("diag-q-title")).toHaveText("가상 내가 쓴 작문"); await shot(page, "3_삭제됨"); console.log("3 삭제된 문항", await d.locator("[role=alert]").innerText()); expect.soft((await order()).length).toBe(3);
});

test("4 문항 창: 고른 묶음을 다른 분이 삭제함 → 까닭 · 쓴 글이 남고 [묶지 않음]으로 바꿔 이어 저장 · 새 문항은 다른 분이 더한 것 뒤에", async ({ page }) => {
  const b = (await call("bankBundleSave", { paper_id: one.pid, client_key: ck(), values: { title: "가상 없어질 묶음", question_ids: [one.q[0]], audio_max_play: 1 } })).bundles[0]; await enter(page, "questions");
  await page.getByTestId("diag-q-new").click(); const d = dlg(page, "새 문항"); await d.getByTestId("diag-q-title").fill("가상 새로 쓴 문항"); await d.getByLabel("유형", { exact: true }).selectOption("주관형"); await d.getByTestId("diag-q-answer").fill("가상"); await d.getByLabel("묶음", { exact: true }).selectOption(String(b.id));
  await add("가상 다른 분 문항"); await call("bankBundleDelete", { id: b.id, ver: b.ver }); await d.getByTestId("diag-q-save").click(); await page.waitForTimeout(2500); await shot(page, "4_없어진_묶음");
  const why = await d.count() ? (await d.locator("[role=alert]").allInnerTexts()).join() : ""; console.log("4 까닭", why); expect.soft(why, "묶음이 없어진 까닭").toContain("묶음"); await expect(d.getByTestId("diag-q-title")).toHaveText("가상 새로 쓴 문항");
  await d.getByLabel("묶음", { exact: true }).selectOption(""); await d.getByTestId("diag-q-save").click(); await expect(d).toHaveCount(0, LOAD);
  expect.soft(await order()).toEqual(["듣기", "문법", "독해", "작문", "다른 분 문항", "새로 쓴 문항"]); await expect.soft(qRows(page)).toHaveCount(6);
});

test("5 문항 삭제를 묻는 사이 다른 분이 앞에 문항을 되살려 번호가 밀림 → 누른 문항만 삭제", async ({ page }) => {
  await del("듣기"); await enter(page, "questions"); await expect(qRows(page)).toHaveCount(3, LOAD);
  await page.getByRole("button", { name: "2번 고치기" }).click(); await dlg(page, "2번 문항 고치기").getByRole("button", { name: "삭제", exact: true }).click(); await back(); await dlg(page, "문항 삭제").getByRole("button", { name: "삭제", exact: true }).click();
  await expect(qRows(page)).toHaveCount(3, LOAD); await shot(page, "5_삭제뒤"); expect.soft(await order(), "독해만 빠짐").toEqual(["듣기", "문법", "작문"]);
});

test("6 묶음 창: 묶으려고 켠 문항을 다른 분이 삭제함 → 까닭이나 나머지만 묶임 · 쓴 지문이 남음", async ({ page }) => {
  await enter(page, "questions"); await page.getByTestId("diag-b-new").click(); const d = dlg(page, "새 묶음"); await d.getByTestId("diag-b-title").fill("가상 길게 쓴 묶음 질문"); await d.getByLabel("2번 묶기").check(); await d.getByLabel("3번 묶기").check(); await del("문법");
  await d.getByTestId("diag-b-save").click(); await page.waitForTimeout(2500); await shot(page, "6_묶음"); const open = await d.count(), b = (await parts()).bundles as J[];
  console.log("6 창", open ? await d.locator("[role=alert]").allInnerTexts() : "닫힘", "묶음", b.map((x) => [x.title, x.linked_nos]), "목록", await qRows(page).count());
  if (open) { await expect.soft(d.locator("[role=alert]")).toContainText("문항"); await expect.soft(d.getByTestId("diag-b-title")).toHaveText("가상 길게 쓴 묶음 질문"); await expect.soft(d.getByLabel("2번 묶기"), "없어진 문항의 칸이 남아 계속 막히지 않음 — 끄고 저장할 수 있음").toBeVisible(); await d.getByLabel("2번 묶기").uncheck(); await d.getByTestId("diag-b-save").click(); await expect(d).toHaveCount(0, LOAD); }
  expect.soft(((await parts()).bundles as J[]).map((x) => x.linked_nos)).toEqual(["2"]);
});

test("7 되살리기 상자 · 붙여 넣어 추가: 다른 분이 먼저 되살리거나 문항을 더함 → 하나만 · 붙여 넣은 것은 뒤에 차례대로", async ({ page }) => {
  await del("문법"); await enter(page, "questions"); await page.getByTestId("diag-q-trash").click(); const t = page.getByTestId("diag-trash"); await expect(t.getByTestId("diag-trash-restore")).toHaveCount(1, LOAD); await back(); await t.getByTestId("diag-trash-restore").click();
  await expect(t).toContainText("되살릴 것이 없습니다.", LOAD); expect.soft(await told(page)).toContain("이미 되살린 항목입니다"); expect.soft(await order()).toEqual(["듣기", "문법", "독해", "작문"]); await page.keyboard.press("Escape"); await expect(t).toHaveCount(0);
  await page.getByTestId("diag-paste-new").click(); await page.getByTestId("diag-paste-text").fill("1. 가상 붙인 하나\n정답: 가\n2. 가상 붙인 둘\n정답: 나"); await add("가상 다른 분 문항"); await page.getByTestId("diag-paste-save").click(); await expect(qRows(page)).toHaveCount(7, LOAD); await shot(page, "7_붙인뒤");
  expect.soft(await order()).toEqual(["듣기", "문법", "독해", "작문", "다른 분 문항", "붙인 하나", "붙인 둘"]);
});

test("8 응시 관리 [못 쓰게 하기]: 목록에는 '코드 줌'인데 그사이 학생이 시작함 → 시험 중인 것을 알리지 않고 끊지 않음", async ({ page }) => {
  const c = await give("가상시작하나"); await enter(page, "sessions"); const tr = page.getByTestId("diag-sessions").locator("tr", { hasText: "가상시작하나" }); await expect(tr).toContainText("코드 줌", LOAD);
  const s = await exam("diagStart", { code: c.code, name: "가상시작하나" }); await exam("diagSave", { session: s.session, answers: { [one.q[2]]: "가상 쓰던 답" } });
  await page.getByRole("button", { name: "가상시작하나 코드 못 쓰게 하기" }).click(); const d = dlg(page, "코드 못 쓰게 하기"), warned = (await d.innerText()).includes("응시 중"); await d.getByRole("button", { name: "못 쓰게 하기", exact: true }).click(); await page.waitForTimeout(2000); await both(page, "8_누른뒤");
  const st = ((await call("diagSessions", { paper_id: one.pid, want: 200 })).rows as J[])[0].status; console.log("8 상태", st, "물음에 응시 중", warned); expect.soft(warned || st !== "revoked", "시험 중인 것을 모른 채 끊지 않음").toBe(true);
  await expect(page.getByTestId("diag-sess-now")).toContainText("지금은 ‘응시 중’입니다.", LOAD); await expect.soft(d).toContainText("학생이 응시 중입니다"); await expect.soft(tr, "창 뒤 목록도 새로").toContainText("응시 중");
  const on = await exam("diagSave", { session: s.session, answers: { [one.q[2]]: "가상 이어 쓴 답" } }); expect.soft(on.error, "학생은 그대로 풀고 있음").toBeUndefined();
  await d.getByRole("button", { name: "못 쓰게 하기", exact: true }).click(); await expect(tr).toContainText("못 쓰게 함(선생님)", LOAD); await expect.soft(d).toHaveCount(0); expect.soft(await told(page)).toContain("코드를 못 쓰게 했습니다.");
});

test("9 응시 관리: 학생이 그사이 제출함 · 다른 분이 그사이 이어하기 코드를 줌 → 못 하는 까닭 · 목록이 새로 맞고 · 학생의 시험은 그대로", async ({ page }) => {
  const a = await give("가상제출하나"), b = await give("가상이어둘"), sa = await exam("diagStart", { code: a.code, name: "가상제출하나" }), sb = await exam("diagStart", { code: b.code, name: "가상이어둘" }); await exam("diagSave", { session: sb.session, answers: { [one.q[2]]: "가상 답" } }); await call("diagSessionRevoke", { id: b.id });
  await enter(page, "sessions"); const row = (nm: string) => page.getByTestId("diag-sessions").locator("tr", { hasText: nm }); await expect(row("가상제출하나")).toContainText("응시 중", LOAD); await exam("diagSubmit", { session: sa.session, answers: {} });
  await page.getByRole("button", { name: "가상제출하나 코드 못 쓰게 하기" }).click(); await dlg(page, "코드 못 쓰게 하기").getByRole("button", { name: "못 쓰게 하기", exact: true }).click(); await expect(row("가상제출하나")).toContainText("제출함", LOAD); expect.soft(await told(page)).toContain("이미 제출한 응시");
  await expect(row("가상이어둘"), "새로 받은 목록").toContainText("못 쓰게 함", LOAD); const r = await call("diagSessionResume", { id: b.id });
  await page.getByRole("button", { name: "가상이어둘 선생님이 제출시키기" }).click(); await dlg(page, "선생님이 제출시키기").getByRole("button", { name: "제출시키기", exact: true }).click(); await expect(row("가상이어둘")).toContainText("이어하기 코드 줌", LOAD); await shot(page, "9_목록"); console.log("9 알림", await told(page));
  expect.soft((await exam("diagStart", { code: r.code, name: "가상이어둘" })).session, "다른 분이 준 코드로 이어짐").toBeTruthy();
});

test("10 응시 관리 [이어하기 코드]: 다른 분이 방금 준 것을 모르고 또 줌 → 앞 코드가 못 쓰게 된다고 알림", async ({ page }) => {
  const b = await give("가상겹침하나"), s = await exam("diagStart", { code: b.code, name: "가상겹침하나" }); expect(s.session).toBeTruthy(); await enter(page, "sessions"); const first = await call("diagSessionResume", { id: b.id });
  await page.getByRole("button", { name: "가상겹침하나 이어하기 코드" }).click(); const d = dlg(page, "이어하기 코드"), asked = await d.innerText(); await d.getByRole("button", { name: "새 코드 받기" }).click(); await page.waitForTimeout(1500); await both(page, "10_둘째코드");
  const now = await d.innerText(); expect.soft(/앞(서|에)? .*코드|앞 코드|다른 분/.test(`${asked} ${now} ${await told(page)}`), "앞서 준 코드가 못 쓰게 된 것을 알림").toBe(true);
  await expect(page.getByTestId("diag-sess-now")).toContainText("지금은 ‘이어하기 코드 줌’입니다.", LOAD); await expect.soft(d).toContainText("앞서 준 이어하기 코드는 못 쓰게 됩니다."); await expect.soft(page.getByTestId("diag-code")).toHaveCount(0);
  await d.getByRole("button", { name: "취소" }).click(); expect.soft((await exam("diagStart", { code: first.code, name: "가상겹침하나" })).session, "그만두면 다른 분이 준 코드로 이어짐").toBeTruthy();
  // 그 학생이 이어서 보는 중인데 다시 누름 → 응시 중이라고 되물음 → 그래도 받으면 새 코드
  await page.getByRole("button", { name: "가상겹침하나 이어하기 코드" }).click(); await expect.soft(d).toContainText("앞서 준 이어하기 코드는 못 쓰게 됩니다."); await d.getByRole("button", { name: "새 코드 받기" }).click(); await expect(page.getByTestId("diag-sess-now")).toContainText("지금은 ‘응시 중’입니다.", LOAD);
  await d.getByRole("button", { name: "새 코드 받기" }).click(); await expect(page.getByTestId("diag-code")).toBeVisible(LOAD); const code = (await page.getByTestId("diag-code").innerText()).replace(/\s/g, ""); expect.soft((await exam("diagStart", { code, name: "가상겹침하나" })).session, "새 코드로 이어짐").toBeTruthy();
});

test("11 응시 기록: 여럿을 골라 삭제를 묻는 사이 다른 분이 하나를 고침 → 하나도 지우지 않고 알림 · 고치기 창은 다른 칸이면 둘 다", async ({ page, request }) => {
  for (const nm of ["가상골라하나", "가상골라둘"]) await diagTake(request, S.T.de, one.pid, nm, {}, ""); await enter(page, "attempts"); const box = page.getByTestId("diag-attempts"); await expect(box).toContainText("가상골라둘", LOAD);
  const recs = async () => (await call("diagAttempts", { paper_id: one.pid })).rows as J[], other = async (nm: string, v: J) => { const r = (await recs()).find((x) => x.taker_name === nm)!; await call("diagAttemptSave", { id: r.id, ver: r.ver, values: { taker_name: nm, grade: r.grade_at, class_name: r.class_name, test_date: "2026-03-02", ...v } }); };
  await page.getByTestId("diag-att-all").check(); await page.getByTestId("diag-att-bulk").click(); await expect(dlg(page, "고른 기록 삭제")).toBeVisible(); await other("가상골라둘", {}); await dlg(page, "고른 기록 삭제").getByRole("button", { name: "삭제", exact: true }).click();
  await expect.poll(() => told(page), LOAD).toContain("그사이 다른 분이 이 기록을 고쳤습니다"); expect.soft((await recs()).length).toBe(2); await expect.soft(page.getByTestId("diag-att-bar")).toHaveCount(0); await shot(page, "11_안지움");
  await page.getByRole("button", { name: "가상골라하나 고치기" }).click(); const d = dlg(page, "응시 기록 고치기"); await d.getByTestId("diag-att-name").fill("가상이름고침"); await other("가상골라하나", { test_date: "2026-03-05" }); await d.getByTestId("diag-att-save").click();
  await expect(d.locator("[role=alert]")).toContainText("그사이 다른 분이", LOAD); await expect.soft(d.getByTestId("diag-att-name")).toHaveValue("가상이름고침"); await expect.soft(d.getByLabel("응시일")).toHaveValue("2026-03-05"); await d.getByTestId("diag-att-save").click(); await expect(d).toHaveCount(0, LOAD);
  const r = (await recs()).find((x) => x.taker_name === "가상이름고침")!; expect.soft(String(r.test_date).slice(0, 10)).toBe("2026-03-05");
});

test("12 점수 직접 넣기(문항별): 점수를 치는 사이 다른 분이 문항을 더하거나 뺌 → 보지 못한 문항을 말없이 0점으로 넣거나 친 점수를 말없이 버리지 않음", async ({ page }) => {
  await enter(page, "manual"); const pt = (k: number) => page.getByLabel(`${k}번 점수`, { exact: true }), last = async () => ((await call("diagAttempts", { paper_id: one.pid })).rows as J[]).find((r) => r.taker_name === S.nm);
  const go = async (nm: string) => { S.nm = nm; await page.getByTestId("diag-man-save").click(); await expect.poll(async () => !!(await last()) || (await page.locator(".diag-err, .dialog-err, dialog[open]").count()) > 0, LOAD).toBe(true); await page.waitForTimeout(800); return await last(); };
  await expect(pt(4)).toBeVisible(LOAD); await page.getByTestId("diag-man-name").fill("가상더함하나"); for (const [k, v] of [[1, 2], [2, 1], [3, 3], [4, 4]]) await pt(k).fill(String(v)); await add("가상 다른 분이 더한 문항", { score: 5 });
  const a = await go("가상더함하나"); await both(page, "12_더한뒤"); console.log("12 더함", a?.total, a?.max, await told(page)); await meant(page, !a || (a.total === 10 && a.max === 10), `만점 10점인 시험지를 보고 다 맞은 점수를 넣음(된 것 ${a?.total} / ${a?.max})`);
  const err = page.locator(".diag-err"); await expect(err).toContainText("아직 넣지 않았습니다. 5번(독해, 5점) 문항이 더해졌습니다. 점수를 확인하고 [넣기]를 다시 눌러 주세요."); for (const [k, v] of [[1, "2"], [2, "1"], [3, "3"], [4, "4"], [5, ""]] as [number, string][]) await expect.soft(pt(k), `친 점수 ${k}번`).toHaveValue(v);
  await pt(5).fill("4"); await page.getByTestId("diag-man-save").click(); await expect.poll(async () => { const r = await last(); return [r?.total, r?.max]; }, LOAD).toEqual([14, 15]); await expect.soft(err).toHaveCount(0);
  await page.reload(); await listen(page); await expect(pt(5)).toBeVisible(LOAD); await page.getByTestId("diag-man-name").fill("가상뺌하나"); for (const [k, v] of [[1, 2], [4, 4]]) await pt(k).fill(String(v)); await del("작문");
  const b = await go("가상뺌하나"); await both(page, "12_뺀뒤"); console.log("12 뺌", b?.total, b?.max, await told(page)); await meant(page, !b || b.total === 6, `친 점수의 합 6점(된 것 ${b?.total} / ${b?.max})`);
  await expect(err).toContainText("보시던 4번(작문) 문항이 빠졌습니다(넣은 4점도 뺐습니다)."); await expect.soft(page.getByText("합계 2점")).toBeVisible(); await expect.soft(pt(1)).toHaveValue("2"); await expect.soft(pt(5), "네 문항만").toHaveCount(0);
  await page.getByTestId("diag-man-save").click(); await expect.poll(async () => { const r = await last(); return [r?.total, r?.max]; }, LOAD).toEqual([2, 11]);
});

test("13 점수 직접 넣기: 고치는 사이 다른 분이 그 기록을 삭제함 · 만점이 줄어듦 → 까닭 · 친 점수가 칸에 남음 · 다른 분이 더한 기록은 넣은 뒤 목록에", async ({ page }) => {
  const put = async (nm: string) => (await call("diagManualSave", { paper_id: one.pid, client_key: ck(), values: { taker_name: nm, grade: "중2", class_name: "", test_date: "2026-03-02", mode: "sections", items: {}, sections: { Reading: 1 } } })).id as number;
  const id = await put("가상고치다"); await enter(page, "manual"); const list = page.getByTestId("diag-man-list"), rd = page.getByLabel("독해 점수", { exact: true }); await list.locator("tr", { hasText: "가상고치다" }).getByRole("button", { name: "고치기" }).click(); await expect(rd).toHaveValue("1", LOAD); await rd.fill("3");
  const r = ((await call("diagAttempts", { paper_id: one.pid })).rows as J[]).find((x) => x.id === id)!; await call("diagAttemptDelete", { id, ver: r.ver }); await page.getByTestId("diag-man-save").click(); await page.waitForTimeout(2500); await shot(page, "13_삭제된기록"); console.log("13 삭제된 기록", await told(page));
  await expect.soft(rd, "친 점수").toHaveValue("3"); expect.soft(await told(page), "까닭").not.toBe(""); expect.soft((await call("diagAttempts", { paper_id: one.pid })).rows.length, "지운 기록이 말없이 되살아나지 않음").toBe(0);
  await page.reload(); await listen(page); await page.getByTestId("diag-man-sections").click(); await page.getByTestId("diag-man-name").fill("가상만점줄어"); await rd.fill("3"); const q = await qOf("독해"); await call("bankQuestionSave", { id: q.id, ver: q.ver, values: { ...q, score: 2 } }); await put("가상다른분기록");
  await page.getByTestId("diag-man-save").click(); await expect(page.locator(".diag-err").first()).toBeVisible(LOAD); await shot(page, "13_만점"); await expect.soft(page.locator(".diag-err")).toContainText("독해 만점 3 → 2점."); await expect.soft(rd).toHaveValue("3"); await rd.fill("2"); await page.getByTestId("diag-man-save").click(); await expect(list).toContainText("가상만점줄어", LOAD); await expect.soft(list).toContainText("가상다른분기록");
});

test("14 혼자일 때: 문항을 잇달아 옮기고 고치고 삭제해도 다른 분이 바꿨다고 하지 않음", async ({ page }) => {
  await enter(page, "questions"); await page.getByRole("button", { name: "1번 아래로" }).click(); await expect(qRows(page).nth(1)).toContainText("듣기", LOAD); await page.getByRole("button", { name: "2번 아래로" }).click(); await expect(qRows(page).nth(2)).toContainText("듣기", LOAD);
  await page.getByRole("button", { name: "3번 고치기" }).click(); const d = dlg(page, "3번 문항 고치기"); await d.getByTestId("diag-q-title").fill("가상 혼자 고침"); await d.getByTestId("diag-q-save").click(); await expect(d).toHaveCount(0, LOAD);
  await page.getByRole("button", { name: "3번 고치기" }).click(); await d.getByRole("button", { name: "삭제", exact: true }).click(); await dlg(page, "문항 삭제").getByRole("button", { name: "삭제", exact: true }).click(); await expect(qRows(page)).toHaveCount(3, LOAD); expect.soft(await order()).toEqual(["문법", "독해", "작문"]); await quiet(page, "혼자");
});
