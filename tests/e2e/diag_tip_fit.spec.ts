// 온라인 진단 성적표(세로 인쇄): 짧은 학습 TIP 이 낱말째 두 쪽으로 쪼개지지 않고, 첫 쪽에 들 것이 다음 쪽으로 밀리지 않는다(목록 113번).
//   전: 영역 점수만 넣은 네 영역 시험지에 한 줄을 쓰면 첫 쪽에 첫 낱말만 남고 균형도가 2쪽, 나머지 글이 3쪽으로 갔다. 실제 A4 PDF 의 글로 본다. 자료는 모두 지어낸 가상 자료.
import { expect, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagPaper, diagTake, WS } from "./diag_kit";
import { resetDb } from "./fixtures";

test.describe.configure({ mode: "default", timeout: 120_000 });
const S: J = {}, LOAD = { timeout: 30_000 }, shot = shooter("diag_tip_fit");
let call: (a: string, b?: J) => Promise<J>, n = 0;
test.beforeAll(async ({ playwright }) => { resetDb(); const rq = await playwright.request.newContext(); S.T = await diagAccounts(rq, "tf"); S.p = await diagPaper(rq, S.T.owner, "가상 쪽시험", 40); await rq.dispose(); });
test.beforeEach(async ({ request, page }) => { call = (a, b = {}) => apiCall(request, a, b, S.T.owner, WS); await page.setViewportSize({ width: 1707, height: 897 }); });
const LINE = "가상 학생은 글의 흐름을 잘 잡습니다. ", tip = async (id: number, body: string) => { await call("diagCommentSave", { attempt_id: id, kind: "overall", section: "", body, ver: 0 }); return id; };
/** 영역 점수만 넣은 기록 */
const byHand = async (name: string, body: string) => tip((await call("diagManualSave", { client_key: `e2e${Date.now()}tf${n++}`, paper_id: S.p.pid, values: { taker_name: name, grade: "중2", class_name: "가상A반", test_date: "2026-03-02", mode: "sections", items: {}, sections: { Listening: 2, Reading: 1 } } })).id as number, body);
/** 창에서 [인쇄]를 눌러 나가는 종이를 실제 A4 PDF 로 → 쪽마다 글(띄어쓰기 없이) */
const pages = async (p: Page, name: string, land = false, pid = S.p.pid): Promise<string[]> => {
  await openAs(p, "tf-de@test.kr", `/#/${WS}/diag/report?p=${pid}`, 45_000); await p.getByTestId("diag-report-recent").uncheck(); await p.evaluate(() => { window.print = () => {}; }); await p.getByTestId("diag-report-list").locator("tr", { hasText: name }).getByRole("button", { name: "보기" }).click();
  const v = p.getByRole("dialog", { name: "진단 성적표" }); await expect(v.locator(".pv-pages")).toContainText(name, LOAD); await v.getByRole("button", { name: land ? "가로" : "세로", exact: true }).click(); await v.getByRole("button", { name: "인쇄", exact: true }).click(); await expect(p.locator("body")).toHaveClass(/pr-paper/, LOAD);
  await p.emulateMedia({ media: "print" }); await expect(p.locator("#paper-print .paper.has-bn"), "배너").toHaveCount(pid === S.p.pid ? 0 : 1); await shot(p, `${name}${land ? "_가로" : ""}`); const buf = await p.pdf({ preferCSSPageSize: true, printBackground: true });
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs"), d = await pdfjs.getDocument({ data: new Uint8Array(buf), verbosity: 0 }).promise, out: string[] = [];
  for (let i = 1; i <= d.numPages; i++) out.push((await (await d.getPage(i)).getTextContent()).items.map((t) => ("str" in t ? t.str : "")).join("").replace(/\s+/g, "")); return out;
};
const bare = (s: string) => s.replace(/\s+/g, "");
const whole = (got: string[], body: string) => { expect.soft(got.length, "쪽수").toBe(2); expect.soft(got[0], "학습 TIP 이 첫 쪽에 통째로").toContain(bare(body)); expect.soft(got.join(""), "이어 붙인 쪽 없음").not.toContain("다음쪽에이어집니다"); expect.soft(got[0], "균형도도 첫 쪽에").toContain("영역별균형도"); };

test("1 영역 점수만 넣은 네 영역: 학습 TIP 한 줄 · 두 줄 → 첫 쪽에 통째로, 모두 2쪽", async ({ page, browser }) => {
  for (const [name, body] of [["가상한줄", "가상나눔 짧은 글입니다"], ["가상두줄", LINE.repeat(3).trim()]]) { await byHand(name, body); const c = name === "가상한줄" ? null : await browser.newContext(), p = c ? await c.newPage() : page; whole(await pages(p, name), body); await c?.close(); }
});
test("2 문항까지 있는 네 영역(난이도별 막대가 높음): 학습 TIP 한 줄 → 첫 쪽에 통째로, 난이도별도 첫 쪽", async ({ page, request }) => {
  await diagTake(request, S.T.de, S.p.pid, "가상문항", {}, "가상A반"); const id = ((await call("diagAttempts", { paper_id: S.p.pid })).rows as J[]).find((r) => r.taker_name === "가상문항")!.id as number; await tip(id, LINE.trim()); const got = await pages(page, "가상문항"); whole(got, LINE); expect.soft(got[0]).toContain("난이도별");
});
test("3 긴 학습 TIP: 전처럼 첫 쪽을 채우고 둘째 쪽에 이어짐 · 한 글자도 빠지지 않음 · 첫 쪽에 두 줄 넘게 남음", async ({ page }) => {
  const body = Array.from({ length: 60 }, (_, i) => `가상 글 ${i + 1}번째 문장입니다.`).join(" "); await byHand("가상긴글", body); const got = await pages(page, "가상긴글"), all = got.join(""); expect.soft(got.length).toBeLessThanOrEqual(3); expect.soft(got[0]).toContain("다음쪽에이어집니다"); expect.soft(got[0]).toContain("가상글10번째문장입니다."); for (let i = 1; i <= 60; i++) expect.soft(all, `${i}번째 문장`).toContain(`글${i}번째문장입니다.`);
});
test("4 가로 인쇄: 한 줄은 첫 쪽에 통째로", async ({ page }) => { await byHand("가상가로", "가상가로 짧은 글입니다"); const got = await pages(page, "가상가로", true); expect.soft(got[0]).toContain("가상가로짧은글입니다"); expect.soft(got.join("")).not.toContain("다음쪽에이어집니다"); });
test("5 가로 인쇄 · 배너 · 난이도 다섯 단계: 균형도와 난이도별이 첫 쪽에, 학습 TIP 한 줄도 통째로", async ({ page, request }) => {
  const q = await diagPaper(request, S.T.owner, "가상 다섯난이도", 40); await call("bankQuestionSave", { paper_id: q.pid, client_key: `e2e${Date.now()}tfq`, values: { section: "Listening", qtype: "객관형", difficulty: "기초", score: 2, title_html: "가상 기초 질문", choices: ["가상 하나", "가상 둘"], answer: "1" } });
  await page.goto("about:blank"); const data = await page.evaluate(() => { const c = document.createElement("canvas"); c.width = 900; c.height = 150; const g = c.getContext("2d")!; g.fillStyle = "#c0307a"; g.fillRect(0, 0, 900, 150); return c.toDataURL("image/png"); }); await call("brandSave", { ws: WS, slot: "banner", data });
  await diagTake(request, S.T.de, q.pid, "가상배너", {}, "가상A반"); await tip(((await call("diagAttempts", { paper_id: q.pid })).rows as J[]).find((r) => r.taker_name === "가상배너")!.id as number, LINE.trim());
  const got = await pages(page, "가상배너", true, q.pid); for (const w of ["영역별균형도", "난이도별", "기초", bare(LINE)]) expect.soft(got[0], `첫 쪽에 ${w}`).toContain(w); expect.soft(got.length).toBe(2);
});
