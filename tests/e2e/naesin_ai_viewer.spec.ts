// 시험지로 AI 분석 — 내신 분석 보기 권한(편집 아님)의 읽기 전용 가드(권한·UX 교차 점검 꼭 고칠 것 1 · 보완 1).
//   원문 창(ai_text): 보기 권한이면 제목 '시험지 원문 보기' · 칸 모두 잠김 · [AI 원본으로]·[이 쪽 원문 저장]·[이 판 불러오기] 없음 · 저장(anaAiPageEdit) 안 부름.
//   편집 권한은 그대로(대조: 고치고 저장하면 저장을 부름). 미스매칭 창(ai_meta): 진행 확인(tick)이 meta 를 봐도 보기 권한이면 띄우지 않고, openMeta 도 열지 않는다.
//   서버 응답은 모두 가짜(page.route) — 실서버·실자료 없음. 화면 모듈은 시험 화면 서버(vite)에서 바로 불러, 내신 분석 권한만 다른 가짜 App 으로 연다.
import { expect, test, type Page } from "@playwright/test";
import { openAs, shooter } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shot = shooter("naesin_ai_viewer");
const TX = {
  kind: "문항", review: [],
  shared: [{ applies_to: "1", blocks: [{ type: "text", text: "가상 공통 자료" }] }],
  questions: [{ number: "1", points: "3", continued: false, blocks: [{ type: "text", text: "가상 문제 글" }, { type: "choices", labels: ["①", "②"], items: ["가상 하나", "가상 둘"] }] }],
};
const PAGE = { page_key: "f1p1", seq: 1, status: "read", transcript: TX, transcript_edit: { ...TX, questions: [{ ...TX.questions[0], points: "4" }] }, edited_by: "가상 선생님", edited_at: "2026-12-01T00:00:00Z", ea: "가상-때" };
type W = { fakeApp: (role: string) => never };

/** 가짜 서버: 분석 상태(anaAiGet — 검수 review 또는 미스매칭 meta, 원문 한 쪽)·쪽 그림·고친 이력. 저장(anaAiPageEdit)은 부른 쪽만 적는다 */
async function start(page: Page, status = "review"): Promise<string[]> {
  await page.addInitScript(() => {
    (window as unknown as W).fakeApp = (role: string) => ({ me: { access: { w1: { analysis: { role, center_ids: null } } }, workspaces: [], centers: [] }, ws: "w1", route: { parts: [], q: {} }, redraw() {}, async reloadMe() {} }) as never;
  });
  await openAs(page, "owner@test.kr", "/");
  const saves: string[] = [];
  await page.route((u) => u.href === API, async (r) => {
    const b = JSON.parse(r.request().postData() ?? "{}");
    if (b.action === "anaAiGet") return r.fulfill({ json: { run: { id: 9, status, draft: null, draft_ver: 0, meta_check: { fields: {}, blocked: false } }, job: null, pages: [PAGE], up_stalled: false } });
    if (b.action === "anaAiImage") return r.fulfill({ json: { url: "about:blank", pdf: true } });
    if (b.action === "anaAiPageEdits") return r.fulfill({ json: { edits: [{ id: 1, at: "2026-12-01T00:00:00Z", by: "가상 선생님", reset: false, transcript: TX }] } });
    if (b.action === "anaAiPageEdit") { saves.push(String(b.page_key)); return r.fulfill({ json: {} }); }
    return r.fallback();
  });
  return saves;
}
/** 원문 창 열기(그 권한의 가짜 App) */
const openTx = (page: Page, role: string) => page.evaluate((role) => Promise.all([import("/src/areas/analysis/ai_state.ts"), import("/src/areas/analysis/ai_text.ts")]).then(([s, t]) => {
  s.AIS.runId = 9;
  void t.openTranscript((window as unknown as W).fakeApp(role));
}), role);

test("보기 권한: 원문 창은 '시험지 원문 보기' — 칸 모두 잠김 · 고치기 단추 없음 · 고친 이력은 보기만 · 저장 안 부름", async ({ page }) => {
  const saves = await start(page);
  await openTx(page, "viewer");
  const d = page.getByRole("dialog", { name: "시험지 원문 보기", exact: true });
  await expect(d).toBeVisible();
  const fields = d.locator("textarea, input");
  await expect(fields.first()).toBeVisible();
  const n = await fields.count();
  expect(n, "공통 자료 적용 · 글 · 문항 번호 · 배점 · 이어짐 · 글 · 선지").toBe(7);
  for (let i = 0; i < n; i++) await expect(fields.nth(i)).toBeDisabled();
  await expect(d.getByLabel("원문 쪽")).toBeEnabled(); // 쪽 넘기기는 보기에도 필요
  await expect(d.getByRole("button", { name: "AI 원본으로" })).toHaveCount(0);
  await expect(d.getByRole("button", { name: "이 쪽 원문 저장" })).toHaveCount(0);
  await expect(d.getByTestId("tx-readonly")).toBeVisible();
  await shot(page, "viewer_transcript");
  await d.getByRole("button", { name: "고친 이력" }).click();
  const h = page.getByRole("dialog", { name: "1쪽 원문 고친 이력" });
  await expect(h.getByRole("table", { name: "원문 고친 이력" })).toContainText("가상 선생님");
  await expect(h.getByRole("button", { name: "이 판 불러오기" })).toHaveCount(0);
  expect(saves).toEqual([]);
});

test("편집 권한(대조): 원문 창은 '시험지 원문 보기·고치기' — 칸이 열림 · 고친 이력 [이 판 불러오기] → [이 쪽 원문 저장]이 저장을 부름", async ({ page }) => {
  const saves = await start(page);
  await openTx(page, "editor");
  const d = page.getByRole("dialog", { name: "시험지 원문 보기·고치기" });
  await expect(d.getByRole("button", { name: "AI 원본으로" })).toBeVisible();
  await expect(d.getByTestId("tx-readonly")).toHaveCount(0);
  await expect(d.getByLabel("1번째 문항 배점")).toBeEnabled();
  await expect(d.getByRole("button", { name: "이 쪽 원문 저장" })).toBeDisabled();
  await d.getByRole("button", { name: "고친 이력" }).click();
  const h = page.getByRole("dialog", { name: "1쪽 원문 고친 이력" });
  await h.getByRole("button", { name: "이 판 불러오기" }).click();
  await expect(h).toHaveCount(0);
  await d.getByRole("button", { name: "이 쪽 원문 저장" }).click();
  await expect(page.locator("#toasts .toast").last()).toContainText("원문을 저장했습니다.");
  expect(saves).toEqual(["f1p1"]);
});

test("보기 권한: 진행 확인이 미스매칭(meta)을 봐도 창을 띄우지 않음 · openMeta 도 열지 않음 — 편집 권한은 띄움(대조)", async ({ page }) => {
  await start(page, "meta");
  const calls = await page.evaluate(() => Promise.all([import("/src/areas/analysis/ai_state.ts"), import("/src/areas/analysis/ai_meta.ts")]).then(async ([s, m]) => {
    const fake = (window as unknown as W).fakeApp;
    let n = 0;
    s.AIS.onMeta = () => { n++; };
    s.AIS.runId = 9;
    await s.tick(fake("viewer"));
    const viewer = n;
    await s.tick(fake("editor"));
    m.openMeta(fake("viewer"));
    return [viewer, n];
  }));
  expect(calls, "보기 0번 · 편집 1번").toEqual([0, 1]);
  const meta = page.getByRole("dialog", { name: "시험 정보가 다릅니다" });
  await expect(meta).toHaveCount(0);
  await page.evaluate(() => import("/src/areas/analysis/ai_meta.ts").then((m) => m.openMeta((window as unknown as W).fakeApp("editor"))));
  await expect(meta).toBeVisible();
});
