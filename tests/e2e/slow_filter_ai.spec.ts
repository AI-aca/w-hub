// 온라인 진단에서 AI 를 쓰는 곳을 답이 늦은 채 걷는다: 채점 창 [AI 채점 다시 하기] · 성적표 코멘트 · 문항 창 AI 도움 · AI 지시문.
//   실제 AI 는 부르지 않는다: AI 로 가는 동작은 모두 브라우저에서 가로채 가짜 답을 준다(저장되는 것은 시험 DB 에 저장 동작으로 넣음). 키는 시험 DB 에만 든 가짜 글. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagPaper, diagTake, WS } from "./diag_kit";
import { resetDb } from "./fixtures";
import { holdAnswers, listen, quiet } from "./slow_kit";
import { API } from "./urls";

test.describe.configure({ mode: "default", timeout: 150_000 });
const S: J = {}, LOAD = { timeout: 30_000 }, OWNER = "owner@test.kr", shot = shooter("slow_filter_ai"), AI = ["diagGradeAi", "diagCommentAi", "bankQuestionAi"];
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
let call: (a: string, b?: J) => Promise<J>, leaked: string[] = [];
test.beforeAll(async ({ playwright }) => {
  resetDb();
  const rq = await playwright.request.newContext();
  S.T = await diagAccounts(rq, "sa"); S.p = await diagPaper(rq, S.T.owner, "가상 늦은AI 시험", 40);
  const q = S.p.q as number[]; S.ids = {};
  for (const n of ["가상에이하나", "가상에이두리", "가상에이세찬"]) S.ids[n] = await diagTake(rq, S.T.de, S.p.pid, n, { [q[0]]: "2", [q[3]]: `${n} 작문 답` }, "가상A반"); // 키를 넣기 앞(제출할 때 AI 채점이 돌지 않게)
  sql("insert into core.settings (key, value) values ('gemini_key', '\"e2e-fake\"'::jsonb), ('gemini_model', '\"e2e-fake-model\"'::jsonb) on conflict (key) do update set value = excluded.value");
  for (const r of (await apiCall(rq, "diagPrompts", {}, S.T.owner, WS)).prompts as J[]) await apiCall(rq, "diagPromptSave", { key: r.key, base: r.version, note: "", content: "가상 지시 {\"score\": 0, \"feedback\": \"\", \"comment\": \"\", \"comments\": {}, \"Listening\": \"\", \"Reading\": \"\", \"Writing\": \"\", \"Vocabulary\": \"\", \"Grammar\": \"\", \"difficulty\": \"\", \"sub_type\": \"\", \"keywords\": [], \"answer\": \"\", \"wrong\": [], \"text\": \"\", \"tip\": \"\", \"body\": \"\", \"overall\": \"\"}" }, S.T.owner, WS);
  await rq.dispose();
});
test.afterAll(() => sql("delete from core.settings where key in ('gemini_key', 'gemini_model')"));
test.beforeEach(async ({ request, page }) => {
  call = (a, b = {}) => apiCall(request, a, b, S.T.owner, WS); leaked = []; await page.setViewportSize({ width: 1707, height: 897 });
  // 가로채지 않은 AI 부름은 서버로 보내지 않는다(실제 AI 로 나가지 않게)
  await page.route(`${API}**`, (r) => { const a = (r.request().postDataJSON?.() as J | null)?.action; if (!AI.includes(a)) return r.fallback(); leaked.push(a); return r.abort(); });
});
test.afterEach(() => expect(leaked, "가짜 답 없이 나간 AI 부름 없음").toEqual([]));

/** AI 부름을 가로채 free() 때 make 의 답을 준다 */
async function fakeAi(p: Page, action: string, make: (b: J) => Promise<J>): Promise<{ hit: J[]; wait(): Promise<void>; free(): void }> {
  const hit: J[] = []; let go: () => void = () => {}; const gate = new Promise<void>((ok) => { go = ok; });
  await p.route(`${API}**`, async (r) => { const b = r.request().postDataJSON?.() as J | null; if (b?.action !== action) return r.fallback(); hit.push(b); const out = await make(b); await gate; await r.fulfill({ json: { ok: true, ...out } }).catch(() => undefined); });
  return { hit, wait: () => expect.poll(() => hit.length, LOAD).toBeGreaterThan(0), free: () => go() };
}
const url = (scr: string, q = "") => `/#/${WS}/diag/${scr}?p=${S.p.pid}${q}`;
const enter = async (p: Page, scr: string, q = "") => { await openAs(p, OWNER, url(scr, q), 45_000); await expect(p.locator(".loading")).toHaveCount(0, LOAD); await listen(p); };
const dlg = (p: Page, name: string | RegExp) => p.getByRole("dialog", { name, exact: true }), toasts = (p: Page) => p.locator("#toasts");
const shut = async (p: Page) => { await p.keyboard.press("Escape"); const d = dlg(p, "닫을까요?"); await expect(d).toBeVisible({ timeout: 5_000 }); console.log("닫을 때 물음:", (await d.innerText()).replace(/\s+/g, " ")); await d.getByRole("button", { name: "닫기", exact: true }).last().click(); await expect(p.getByRole("dialog")).toHaveCount(0, { timeout: 5_000 }); };
const grade = async (n: string) => { const o = await call("diagGradeGet", { attempt_id: S.ids[n] }); return [(o.items as J[]).map((i) => i.score), o.attempt.grade_status]; };

test("1 AI 채점 다시 하기: 답이 늦은 사이 같은 창에서 점수를 침 · 닫고 다음 학생의 채점에서 침 → 친 점수는 남고 · AI 점수는 누른 학생에게만", async ({ page }) => {
  await enter(page, "grading"); const list = page.getByTestId("diag-grading"), box = page.getByTestId("diag-grade-dlg"), sc = (n: number) => page.getByTestId(`diag-score-${n}`), open = async (n: string) => { await list.locator("tr", { hasText: n }).getByRole("button", { name: /채점/ }).first().click(); await expect(box).toContainText(n, LOAD); };
  const make = async (b: J) => { const o = await call("diagGradeGet", { attempt_id: b.attempt_id }), it = (o.items as J[]).find((i) => i.score == null)!; const r = await call("diagGradeSave", { attempt_id: b.attempt_id, ver: o.attempt.ver, scores: { [it.item_id]: 1 }, confirm: false }); return { ...r, graded: 1, failed: 0 }; };
  const yr = page.getByTestId("diag-grade-year"); await yr.selectOption({ index: (await yr.locator("option").count()) - 1 }); await page.getByTestId("diag-grade-recent").check(); await expect(list).toContainText("가상에이하나", LOAD); const kept = await yr.inputValue(); // 응시 연도 · 최근 하나로 거른 채
  await open("가상에이하나"); const was = await sc(1).inputValue(); await expect(sc(4)).toHaveValue("");
  let h = await fakeAi(page, "diagGradeAi", make); await page.getByRole("button", { name: "AI 채점 다시 하기" }).click(); await h.wait();
  await sc(2).fill("0.5"); await shot(page, "1_기다리는중"); h.free(); await expect(sc(4)).toHaveValue("1", LOAD); await expect.soft(sc(2), "기다리는 동안 친 점수가 남음").toHaveValue("0.5"); await expect.soft(sc(1)).toHaveValue(was);
  await page.getByTestId("diag-grade-save").click(); await expect.poll(async () => (await grade("가상에이하나"))[0][1], LOAD).toBe(0.5); await page.keyboard.press("Escape"); await expect(box).toHaveCount(0, LOAD);
  await open("가상에이두리"); h = await fakeAi(page, "diagGradeAi", make); await page.getByRole("button", { name: "AI 채점 다시 하기" }).click(); await h.wait(); await shut(page);
  await open("가상에이세찬"); await sc(4).fill("0.5"); h.free(); await expect(toasts(page)).toContainText("AI 채점: 1문항 매김", LOAD); await page.waitForTimeout(800);
  await expect.soft(box, "열어 둔 학생이 바뀌지 않음").toContainText("가상에이세찬"); await expect.soft(sc(4), "치던 점수").toHaveValue("0.5"); await shot(page, "1_다음학생"); await page.getByTestId("diag-grade-save").click();
  await expect.poll(async () => (await grade("가상에이세찬"))[0][3], LOAD).toBe(0.5); expect.soft((await grade("가상에이두리"))[0][3]).toBe(1);
  expect.soft(await yr.inputValue(), "거른 것은 그대로").toBe(kept); await expect.soft(page.getByTestId("diag-grade-recent")).toBeChecked();
  await quiet(page, "부딪힘 · 실패 글 없음");
});

test("2 AI 코멘트: 답이 늦은 사이 그 칸에 이어 씀 · 다음 학생으로 옮겨 씀 → 쓴 글은 남고 · AI 글은 누른 학생에게만", async ({ page }) => {
  for (const n of Object.keys(S.ids)) { const o = await call("diagGradeGet", { attempt_id: S.ids[n] }); if (o.attempt.grade_status !== "confirmed") await call("diagGradeSave", { attempt_id: S.ids[n], ver: o.attempt.ver, scores: Object.fromEntries((o.items as J[]).filter((i) => i.score == null).map((i) => [i.item_id, 1])), confirm: true }); }
  await enter(page, "report"); const list = page.getByTestId("diag-report-list"); await list.locator("tbody tr").first().getByRole("button", { name: "보기" }).click();
  const v = dlg(page, "진단 성적표"), c = (k: string) => v.getByTestId(`diag-comment-${k}`), who = async () => (await v.locator(".pv-pages").innerText()).match(/가상에이(?:하나|두리|세찬)/)?.[0] ?? "";
  await expect(c("overall")).toBeVisible(LOAD); const a = await who();
  const make = async (b: J) => { let r: J = {}; for (const [kind, section] of b.only ? [["overall", ""]] : [["overall", ""], ["section", "Listening"]]) { const cur = ((await call("diagReport", { attempt_id: b.attempt_id })).comments as J[]).find((x) => x.kind === kind && (x.section ?? "") === section); r = await call("diagCommentSave", { attempt_id: b.attempt_id, kind, section, body: `가상 AI 글 ${kind}`, ver: cur?.ver ?? 0, from_ai: true }); } return { comments: r.comments, suggest: [] }; };
  const go = async (id: string) => { await v.getByTestId(id).click(); await dlg(page, "AI 코멘트 만들기").getByRole("button", { name: "만들기", exact: true }).click(); };
  let h = await fakeAi(page, "diagCommentAi", make); await go("diag-comment-ai-overall"); await h.wait(); await c("overall").fill("가상 선생님이 이어 쓴 글"); await c("note").fill("가상 한마디 쓰는 중"); h.free();
  await expect(toasts(page)).toContainText("AI 코멘트를 만들었습니다.", LOAD); await page.waitForTimeout(800); await expect.soft(c("overall"), "기다리는 동안 쓴 글이 남음").toHaveValue("가상 선생님이 이어 쓴 글"); await expect.soft(c("note")).toHaveValue("가상 한마디 쓰는 중");
  for (const k of ["overall", "note"]) { const b = v.locator(".dr-edit", { has: page.getByTestId(`diag-comment-${k}`) }).getByRole("button", { name: "저장", exact: true }); await b.click(); await expect(b).toBeDisabled(LOAD); await page.waitForTimeout(300); }
  const of = async (n: string) => ((await call("diagReport", { attempt_id: S.ids[n] })).comments as J[]).map((x) => `${x.kind}:${x.body}`).sort(); expect.soft(await of(a)).toEqual(["note:가상 한마디 쓰는 중", "overall:가상 선생님이 이어 쓴 글"]);
  await v.getByRole("button", { name: "다음 학생 ▶" }).click(); await expect.poll(who, LOAD).not.toBe(a); const b = await who();
  h = await fakeAi(page, "diagCommentAi", make); await go("diag-comment-ai"); await h.wait(); await v.getByRole("button", { name: "다음 학생 ▶" }).click(); const ask = dlg(page, "옮길까요?"); if (await ask.waitFor({ state: "visible", timeout: 1500 }).then(() => true, () => false)) { console.log("2 옮길 때 물음:", (await ask.innerText()).replace(/\s+/g, " ")); await ask.locator(".df .btn").last().click(); }
  await expect.poll(who, LOAD).not.toBe(b); const d = await who(); await c("overall").fill("가상 셋째 학생 글"); await shot(page, "2_옮긴뒤_기다리는중"); h.free(); await page.waitForTimeout(1500);
  await expect.soft(c("overall"), "옮겨 간 학생에게 쓰던 글 그대로").toHaveValue("가상 셋째 학생 글"); await expect.soft(c("section-Listening"), "앞 학생의 AI 글이 보이지 않음").toHaveValue(""); expect.soft(await who()).toBe(d);
  expect.soft([await of(b), await of(d)]).toEqual([["overall:가상 AI 글 overall", "section:가상 AI 글 section"], []]); await shot(page, "2_답이온뒤");
});

test("3 문항 창 AI 도움: 답이 늦은 사이 칸에 이어 씀 · 창을 닫고 다른 문항을 엶 → 제안은 누른 창에만 · 쓴 글은 남음", async ({ page }) => {
  await enter(page, "questions"); const q = (n: number) => dlg(page, `${n}번 문항 고치기`), open = async (n: number) => { await page.getByRole("button", { name: `${n}번 고치기`, exact: true }).click(); await expect(q(n)).toBeVisible(LOAD); };
  await open(4); let h = await fakeAi(page, "bankQuestionAi", async (b) => ({ kind: b.kind, suggest: { answer: "가상 모범답안 제안" } })); await q(4).getByTestId("diag-ai-q_model").click(); await h.wait();
  await q(4).getByTestId("diag-q-title").fill("가상 기다리며 고친 질문"); h.free(); await expect(q(4).getByTestId("diag-ai-result")).toContainText("가상 모범답안 제안", LOAD); await expect.soft(q(4).getByTestId("diag-q-title"), "기다리는 동안 쓴 글").toHaveText("가상 기다리며 고친 질문");
  await q(4).getByTestId("diag-ai-put").click(); await q(4).getByTestId("diag-q-save").click(); await expect(q(4)).toHaveCount(0, LOAD); const last = ((await call("bankQuestions", { paper_id: S.p.pid })).questions as J[]).sort((x, y) => x.no - y.no)[3]; expect.soft([last.title_html, last.model_answer]).toEqual([expect.stringContaining("가상 기다리며 고친 질문"), expect.stringContaining("가상 모범답안 제안")]);
  await open(1); h = await fakeAi(page, "bankQuestionAi", async (b) => ({ kind: b.kind, suggest: { difficulty: "상", sub_type: "가상 세부", sub_type_known: false, keywords: "가상" } })); await q(1).getByTestId("diag-ai-q_analyze").click(); await h.wait(); await page.keyboard.press("Escape"); await expect(q(1)).toHaveCount(0, { timeout: 5_000 });
  await open(2); h.free(); await page.waitForTimeout(1000); await expect.soft(q(2).getByTestId("diag-ai-result"), "앞 문항의 제안이 다른 문항 창에 뜨지 않음").toHaveCount(0); await expect.soft(q(2)).toBeVisible(); await expect.soft(q(2).getByTestId("diag-ai-q_analyze")).toBeEnabled(); await shot(page, "3_다른문항");
});

test("4 AI 지시문: 저장 · 되돌리는 답을 기다리다 닫고 다른 지시문을 열어 쓰는 중에 답이 옴 → 열어 둔 창과 쓰던 글 그대로", async ({ page }) => {
  await enter(page, "settings", "&t=ai"); const t = page.getByRole("table", { name: "AI 지시문 목록" }), text = page.getByTestId("ai-prompt-text"), ed = async (n: string) => { await t.getByRole("button", { name: `${n} 고치기`, exact: true }).click(); await expect(text).toHaveValue(/\{/, LOAD); };
  const row = (n: string) => t.locator("tbody tr", { hasText: n }), now = async (key: string) => { const o = await call("diagPromptGet", { key }); return [o.current, String(o.content).slice(0, 9)]; };
  await ed("공통 지침"); await text.fill("가상 새 공통 지침"); let h = await holdAnswers(page, ["diagPromptSave"]); await page.getByTestId("ai-prompt-save").click(); await h.wait(1); await shut(page);
  await ed("주관형 채점"); await text.fill("가상 쓰던 채점 지시 score feedback"); await h.free(); await page.waitForTimeout(1500); await shot(page, "4_저장답이온뒤");
  await expect.soft(text, "늦은 저장 답이 다른 지시문 창을 닫지 않음").toHaveValue("가상 쓰던 채점 지시 score feedback"); await expect.soft(row("공통 지침")).toContainText("2판"); expect.soft(await now("common")).toEqual([2, "가상 새 공통 지"]);
  await page.reload(); await expect(row("공통 지침")).toContainText("2판", LOAD); await listen(page);
  await t.getByRole("button", { name: "공통 지침 고치기", exact: true }).click(); await expect(text).toHaveValue("가상 새 공통 지침", LOAD); await page.getByLabel("되돌릴 버전").selectOption("1"); h = await holdAnswers(page, ["diagPromptRestore"]); await page.getByRole("button", { name: "이 버전으로 되돌리기" }).click(); await h.wait(1); await shut(page);
  await ed("주관형 채점"); await text.fill("가상 다시 쓰던 채점 지시 score feedback"); await h.free(); await page.waitForTimeout(1500); await expect.soft(text, "늦은 되돌리기 답이 다른 지시문 창을 닫지 않음").toHaveValue("가상 다시 쓰던 채점 지시 score feedback"); expect.soft((await now("common"))[0]).toBe(3);
});
