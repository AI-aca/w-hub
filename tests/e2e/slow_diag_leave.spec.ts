// 온라인 진단에서 [넣기] · [저장]을 보내고 답이 오기 전에 시험지 · 학생을 옮길 때: 이미 보낸 것을 '저장하지 않았습니다 · 없어집니다'라고 묻지 않고, 제 시험지 · 제 학생에게 하나씩 들어간다.
//   자료는 모두 지어낸 가상 자료.
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagPaper, diagTake, WS } from "./diag_kit";
import { resetDb } from "./fixtures";
import { holdAnswers, listen } from "./slow_kit";
import { API } from "./urls";

test.describe.configure({ mode: "default", timeout: 150_000 });
const S: J = {}, LOAD = { timeout: 30_000 }, shot = shooter("slow_diag_leave");
let call: (a: string, b?: J) => Promise<J>, n = 0;
const ck = () => `e2e${Date.now()}sl${n++}`;
test.beforeAll(async ({ playwright }) => {
  resetDb();
  const rq = await playwright.request.newContext(), c = (a: string, b: J = {}) => apiCall(rq, a, b, S.T.owner, WS);
  S.T = await diagAccounts(rq, "sl");
  S.p = await diagPaper(rq, S.T.owner, "가상 늦은시험 하나", 40); S.p2 = await diagPaper(rq, S.T.owner, "가상 늦은시험 둘", 40);
  for (const g of ["중2", "중3"]) await c("diagClassesSave", { grade: g, stamp: "0", rows: [{ name: `가상${g}A반`, is_below: false }, { name: `가상${g}B반`, is_below: false }] });
  const q = S.p.q as number[], all = { [q[0]]: "2", [q[1]]: "1,3" };
  for (const nm of ["가상하나", "가상두리", "가상세찬", "가상네모"]) await diagTake(rq, S.T.de, S.p.pid, nm, { ...all, [q[3]]: "가상 작문 답" }, "가상중2A반"); // 서술형 답 → AI 키 없음 → 빈 점수
  for (const nm of ["가상다섯", "가상여섯"]) await diagTake(rq, S.T.de, S.p2.pid, nm, {}, "가상중2B반");
  for (const nm of ["가상지난하나", "가상지난두리", "가상지난세찬"]) await c("diagManualSave", { paper_id: S.p.pid, client_key: ck(), values: { taker_name: nm, grade: "중3", class_name: "가상중3A반", test_date: "2025-03-02", mode: "sections", items: {}, sections: { Reading: 1 } } });
  await rq.dispose();
});
test.beforeEach(async ({ request, page }) => { call = (a, b = {}) => apiCall(request, a, b, S.T.owner, WS); await page.setViewportSize({ width: 1707, height: 897 }); });

const url = (scr: string, p?: number, q = "") => `/#/${WS}/diag/${scr}${p || q ? `?${[p ? `p=${p}` : "", q].filter(Boolean).join("&")}` : ""}`;
const enter = async (p: Page, scr: string, pid?: number, q = "") => { await openAs(p, "sl-dm@test.kr", url(scr, pid, q), 45_000); await expect(p.locator(".loading")).toHaveCount(0, LOAD); await listen(p); };
const dlg = (p: Page, name: string) => p.getByRole("dialog", { name, exact: true });
const paper = (p: Page, pid: number) => p.getByTestId("diag-paper-pick").selectOption(String(pid));
/** 계산 값이 바뀐다고 묻는 창이 뜨면 그대로 함(자료에 따라 안 뜨기도 함) */
const agree = async (p: Page) => { const d = p.locator("dialog.confirm"); if (await d.waitFor({ state: "visible", timeout: 1500 }).then(() => true, () => false)) await d.locator(".btn.pri").click(); };
const toasts = (p: Page) => p.locator("#toasts");
const recs = async (pid: number, deleted = false) => ((await call("diagAttempts", { paper_id: pid, deleted })).rows as J[]);
const nameOf = (r: J[]) => r.map((x) => x.taker_name).sort();
const byName = async (pid: number, nm: string) => (await recs(pid)).find((r) => r.taker_name === nm)!;

test("1 점수 직접 넣기: 넣는 답을 붙든 채 다음 학생을 치고, 답이 온 뒤 넣고 시험지를 바꿔 또 넣음 → 제 시험지에 하나씩", async ({ page }) => {
  await enter(page, "manual", S.p2.pid);
  const nm = page.getByTestId("diag-man-name"), go = page.getByTestId("diag-man-save");
  const pt = page.getByLabel("듣기 점수", { exact: true });
  await page.getByTestId("diag-man-sections").click();
  await nm.fill("가상직접하나"); await pt.fill("2");
  const h = await holdAnswers(page, ["diagManualSave"]);
  await go.click(); await agree(page); await h.wait(1);
  await nm.fill("가상직접두리"); await pt.fill("1");
  await h.free(); await expect(toasts(page)).toContainText("넣었습니다.", LOAD);
  await expect.soft(nm, "기다리는 동안 친 다음 학생").toHaveValue("가상직접두리"); await expect.soft(pt).toHaveValue("1");
  const g = await holdAnswers(page, ["diagManualSave"]);
  await go.click(); await agree(page); await g.wait(1);
  await paper(page, S.p.pid); await page.waitForTimeout(500); await shot(page, "1_답전에시험지");
  const asked = page.getByRole("dialog", { name: "시험지를 바꿀까요?" }), was = await asked.count();
  console.log("1 넣는 답을 기다리는 동안 시험지를 바꾸면 물음:", was ? (await asked.innerText()).replace(/\s+/g, " ") : "없음");
  await expect.soft(asked, "이미 보낸 기록을 '저장하지 않았습니다 · 없어집니다'라고 묻지 않음").toHaveCount(0);
  if (was) await asked.getByRole("button", { name: /버리|옮기/ }).first().click();
  await g.free(); await expect(page.getByTestId("diag-paper-pick")).toHaveValue(String(S.p.pid), LOAD); await page.waitForTimeout(800);
  await expect.soft(nm, "바꾼 시험지의 칸은 비어 있음").toHaveValue("");
  await expect.soft(page.getByTestId("diag-man-list"), "바꾼 시험지에 앞 기록이 보이지 않음").not.toContainText("가상직접");
  const mine = (r: J[]) => nameOf(r).filter((x) => x.startsWith("가상직접"));
  expect.soft([mine(await recs(S.p2.pid)), mine(await recs(S.p.pid))]).toEqual([["가상직접두리", "가상직접하나"], []]);
});

test("2 성적표: 학급 · 코멘트 저장 답을 붙든 채 다음 학생으로 옮김 → 누른 학생에게만 · 옮겨 간 학생의 칸은 비어 있음", async ({ page }) => {
  await enter(page, "report", S.p.pid);
  const list = page.getByTestId("diag-report-list"); await list.locator("tbody tr").first().getByRole("button", { name: "보기" }).click();
  const v = dlg(page, "진단 성적표"), sel = v.getByTestId("diag-report-class"), next = v.getByRole("button", { name: "다음 학생 ▶" }), note = v.getByTestId("diag-comment-note");
  const who = async () => (await v.locator(".pv-pages").innerText()).match(/가상(?:지난)?(?:하나|두리|세찬|네모)/)?.[0] ?? "";
  await expect(sel).toBeVisible(LOAD); const a = await who(), pid = S.p.pid;
  const h = await holdAnswers(page, ["diagAttemptSave", "diagCommentSave"]);
  const to = (await sel.inputValue()) === "가상중2B반" ? "가상중2A반" : "가상중2B반";
  await sel.selectOption(to); await agree(page); await expect(v.getByTestId("diag-report-class-save")).toBeEnabled(LOAD); await v.getByTestId("diag-report-class-save").click(); await h.wait(1);
  await next.click(); await expect.poll(who, LOAD).not.toBe(a); const b = await who(), was = (await byName(pid, b)).class_name;
  await h.free(); await expect(toasts(page)).toContainText("저장했습니다.", LOAD); await page.waitForTimeout(500);
  expect.soft([await who(), (await byName(pid, a)).class_name, (await byName(pid, b)).class_name], "누른 학생의 학급만").toEqual([b, to, was]);
  await expect.soft(list.locator("tr", { hasText: a })).toContainText(to);
  const g = await holdAnswers(page, ["diagCommentSave"]);
  await note.fill("가상 한마디"); await v.locator(".dr-edit", { has: page.getByTestId("diag-comment-note") }).getByRole("button", { name: "저장", exact: true }).click(); await g.wait(1);
  await v.getByRole("button", { name: "◀ 앞 학생" }).click(); await page.waitForTimeout(500);
  const ask = dlg(page, "옮길까요?"), n1 = await ask.count(); console.log("2 저장 답을 기다리는 동안 옮기면 물음:", n1 ? (await ask.innerText()).replace(/\s+/g, " ") : "없음");
  await shot(page, "2_답전에옮김"); await expect.soft(ask, "이미 보낸 글을 '저장되지 않았습니다 · 없어집니다'라고 묻지 않음").toHaveCount(0);
  if (n1) await ask.getByRole("button", { name: "버리고 옮기기" }).click();
  await expect.poll(who, LOAD).toBe(a); await g.free(); await page.waitForTimeout(1000);
  await expect.soft(note, "옮겨 간 학생의 칸은 비어 있음").toHaveValue("");
  const notes = async (nm: string) => ((await call("diagReport", { attempt_id: (await byName(pid, nm)).id })).comments as J[]).filter((c) => c.kind === "note").map((c) => c.body);
  expect.soft([await notes(a), await notes(b)]).toEqual([[], ["가상 한마디"]]);
});

test("3 한마디 저장을 보내고 옮겼다가 돌아옴 → 쓴 글이 보이고 · 다시 저장해도 하나", async ({ page }) => {
  await enter(page, "report", S.p.pid);
  const list = page.getByTestId("diag-report-list"); await list.locator("tbody tr").first().getByRole("button", { name: "보기" }).click();
  const v = dlg(page, "진단 성적표"), next = v.getByRole("button", { name: "다음 학생 ▶" }), note = v.getByTestId("diag-comment-note"), save = v.locator(".dr-edit", { has: page.getByTestId("diag-comment-note") }).getByRole("button", { name: "저장", exact: true });
  const who = async () => (await v.locator(".pv-pages").innerText()).match(/가상(?:지난)?(?:하나|두리|세찬|네모)/)?.[0] ?? "", ask = dlg(page, "옮길까요?");
  await expect(note).toBeVisible(LOAD); const a = await who(), h = await holdAnswers(page, ["diagCommentSave"]);
  await note.fill("가상 다시 쓴 한마디"); await save.click(); await h.wait(1); await next.click(); await page.waitForTimeout(500); if (await ask.count()) await ask.getByRole("button", { name: "버리고 옮기기" }).click();
  await expect.poll(who, LOAD).not.toBe(a); await h.free(); await page.waitForTimeout(700);
  await v.getByRole("button", { name: "◀ 앞 학생" }).click(); await expect.poll(who, LOAD).toBe(a); await page.waitForTimeout(500); console.log("3 돌아왔을 때 칸:", await note.inputValue());
  await note.fill("가상 다시 쓴 한마디"); if (await save.isEnabled()) { await save.click(); await page.waitForTimeout(1000); } else console.log("3 같은 글이라 [저장]이 잠김"); await shot(page, "3_다시저장한뒤");
  const c = ((await call("diagReport", { attempt_id: (await byName(S.p.pid, a)).id })).comments as J[]).filter((x) => x.kind === "note").map((x) => x.body); console.log("3 다시 저장한 뒤 한마디:", c); expect.soft(c).toEqual(["가상 다시 쓴 한마디"]);
});

test("4 한마디 저장을 보내고 옮긴 뒤 그 저장이 거절됨 → 누구의 글인지 알리고 · 그 학생을 다시 열면 쓴 글이 남아 있음 · 보낸 뒤 더 쓴 글은 전처럼 물음", async ({ page }) => {
  await enter(page, "report", S.p.pid);
  const list = page.getByTestId("diag-report-list"); await list.locator("tbody tr").first().getByRole("button", { name: "보기" }).click();
  const v = dlg(page, "진단 성적표"), next = v.getByRole("button", { name: "다음 학생 ▶" }), note = v.getByTestId("diag-comment-note"), save = v.locator(".dr-edit", { has: page.getByTestId("diag-comment-note") }).getByRole("button", { name: "저장", exact: true }), ask = dlg(page, "옮길까요?");
  const who = async () => (await v.locator(".pv-pages").innerText()).match(/가상(?:지난)?(?:하나|두리|세찬|네모)/)?.[0] ?? "", notes = async (nm: string) => ((await call("diagReport", { attempt_id: (await byName(S.p.pid, nm)).id })).comments as J[]).filter((c) => c.kind === "note").map((c) => c.body);
  await expect(note).toBeVisible(LOAD); const a = await who(), was = await notes(a);
  let held = 0, go: () => void = () => {}; const gate = new Promise<void>((ok) => { go = ok; });
  await page.route(`${API}**`, async (r) => { if (held || (r.request().postDataJSON() as J | null)?.action !== "diagCommentSave") return r.fallback(); held++; await gate; await r.fulfill({ status: 500, json: { ok: false, error: "가상 서버 오류", code: "server" } }).catch(() => undefined); });
  await note.fill("가상 거절될 한마디"); await save.click(); await expect.poll(() => held, LOAD).toBe(1);
  await next.click(); await expect.poll(who, LOAD).not.toBe(a); await expect.soft(ask, "이미 보낸 글은 묻지 않음").toHaveCount(0); const b = await who();
  await expect.soft(note, "옮겨 간 학생의 칸에 앞 학생의 글이 없음").not.toHaveValue("가상 거절될 한마디");
  go(); await expect(page.getByText(`‘${a}’ 코멘트가 저장되지 않았습니다`).first()).toBeVisible(LOAD); await shot(page, "4_거절된뒤");
  await v.getByRole("button", { name: "◀ 앞 학생" }).click(); await expect.poll(who, LOAD).toBe(a); await expect.soft(note, "쓴 글이 남아 있음").toHaveValue("가상 거절될 한마디"); expect.soft(await notes(a), "서버에는 들어가지 않음").toEqual(was);
  const h = await holdAnswers(page, ["diagCommentSave"]); await save.click(); await h.wait(1); await note.fill("가상 거절될 한마디에 더 씀"); await next.click(); await expect(ask, "보낸 뒤 더 쓴 글은 전처럼 물음").toBeVisible(LOAD); await ask.getByRole("button", { name: "버리고 옮기기" }).click();
  await expect.poll(who, LOAD).toBe(b); await h.free(); await page.waitForTimeout(700); expect.soft(await notes(a), "보낸 것까지 들어감").toEqual(["가상 거절될 한마디"]);
});

test("5 점수를 보내고 다음 학생을 친 채 시험지를 바꿈 → 저장이 끝난 뒤 남은 다음 학생만 물음 · 머무르면 친 것 그대로", async ({ page }) => {
  await enter(page, "manual", S.p2.pid);
  const nm = page.getByTestId("diag-man-name"), pt = page.getByLabel("듣기 점수", { exact: true }), asked = page.getByRole("dialog", { name: "시험지를 바꿀까요?" });
  await page.getByTestId("diag-man-sections").click(); await nm.fill("가상이어하나"); await pt.fill("2");
  const h = await holdAnswers(page, ["diagManualSave"]); await page.getByTestId("diag-man-save").click(); await agree(page); await h.wait(1); await nm.fill("가상이어두리");
  await paper(page, S.p.pid); await expect(page.getByRole("dialog", { name: "저장하는 중입니다…" })).toBeVisible(LOAD); await shot(page, "5_저장을기다림"); await h.free();
  await expect(asked).toBeVisible(LOAD); await asked.getByRole("button", { name: "머무르기" }).click(); await expect.soft(page.getByTestId("diag-paper-pick")).toHaveValue(String(S.p2.pid)); await expect.soft(nm).toHaveValue("가상이어두리");
  expect.soft((await recs(S.p2.pid)).filter((r) => r.taker_name.startsWith("가상이어")).map((r) => r.taker_name)).toEqual(["가상이어하나"]);
});
