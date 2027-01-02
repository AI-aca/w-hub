// 시험지 사진·PDF 올려 분석 — 내신 분석 보기 권한(편집 아님)의 읽기 전용 가드(권한·UX 교차 점검 꼭 고칠 것 1 · 보완 1).
//   원문 창(ai_text): 보기 권한이면 제목 '시험지 원문 보기' · 칸 모두 잠김 · [AI 원본으로]·[이 쪽 원문 저장]·[이 판 불러오기] 없음 · 저장(anaAiPageEdit) 안 부름.
//   편집 권한: 칸을 치면 [이 쪽 원문 저장]이 켜지고(커서 그대로) 저장을 부름. [고친 기록]은 창을 겹치지 않고 같은 창 안에서 원문과 바꿔 보임(console.error 0건). 미스매칭 창(ai_meta): 진행 확인(tick)이 meta 를 봐도 보기 권한이면 띄우지 않고, openMeta 도 열지 않는다.
//   서버 응답은 모두 가짜(page.route) — 실서버·실자료 없음. 화면 모듈은 시험 화면 서버(vite)에서 바로 불러, 내신 분석 권한만 다른 가짜 App 으로 연다.
import { expect, test, type Page } from "@playwright/test";
import { openAs, shooter } from "./daily_kit";
import { resetDb } from "./fixtures";
import { naesinYear as year } from "./naesin_year";
import { call, hash, S, setup, sql } from "./naesin_ways_kit";
import { API } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shot = shooter("naesin_ai_viewer");
const TX = {
  kind: "문항", review: [],
  shared: [{ applies_to: "1", blocks: [{ type: "text", text: "가상 공통 자료" }] }],
  questions: [{ number: "1", points: "3", continued: false, blocks: [{ type: "text", text: "가상 문제 글" }, { type: "choices", labels: ["①", "②"], items: ["가상 하나", "가상 둘"] }, { type: "box", title: "가상 보기 제목", lines: ["가상 보기 줄"] }] }],
};
const PAGE = { page_key: "f1p1", seq: 1, status: "read", transcript: TX, transcript_edit: { ...TX, questions: [{ ...TX.questions[0], points: "4" }] }, edited_by: "가상 선생님", edited_at: "2026-12-01T00:00:00Z", ea: "가상-때" };
type W = { fakeApp: (role: string) => never };

/** 가짜 서버: 분석 상태(anaAiGet — 검수 review 또는 미스매칭 meta, 원문 한 쪽)·쪽 그림·고친 기록. 저장(anaAiPageEdit)은 부른 쪽만 적는다 */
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

/** 화면의 console.error 모으기 — 원문 창 위에 [고친 기록] 창을 겹쳐 열면 공용 창이 console.error 를 낸다(이제 같은 창 안에서 바꿔 보이므로 0건) */
const errors = (page: Page): string[] => {
  const out: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") out.push(m.text()); });
  return out;
};

test("보기 권한: 원문 창은 '시험지 원문 보기' — 칸 모두 잠김 · 고치기 단추 없음 · 고친 기록은 같은 창에서 보기만 · 저장 안 부름", async ({ page }) => {
  const errs = errors(page);
  const saves = await start(page);
  await openTx(page, "viewer");
  const d = page.getByRole("dialog", { name: "시험지 원문 보기", exact: true });
  await expect(d).toBeVisible();
  const fields = d.locator("textarea, input");
  await expect(fields.first()).toBeVisible();
  const n = await fields.count();
  expect(n, "공통 자료 적용 · 글 · 문항 번호 · 배점 · 이어짐 · 글 · 선지 · 보기").toBe(8);
  for (let i = 0; i < n; i++) await expect(fields.nth(i)).toBeDisabled();
  await expect(d.getByLabel("원문 쪽")).toBeEnabled(); // 쪽 넘기기는 보기에도 필요
  await expect(d.getByRole("button", { name: "AI 원본으로" })).toHaveCount(0);
  await expect(d.getByRole("button", { name: "이 쪽 원문 저장" })).toHaveCount(0);
  await expect(d.getByTestId("tx-readonly")).toBeVisible();
  await shot(page, "viewer_transcript");
  await d.getByRole("button", { name: "고친 기록" }).click();
  await expect(d.getByRole("table", { name: "원문 고친 기록" })).toContainText("가상 선생님");
  await expect(d.getByRole("button", { name: "이 판 불러오기" })).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(1); // 창을 겹치지 않음
  await shot(page, "viewer_history");
  await d.getByRole("button", { name: "돌아가기" }).click();
  await expect(d.getByRole("table", { name: "원문 고친 기록" })).toHaveCount(0);
  await expect(d.getByLabel("1번 문항 1번째 글")).toBeDisabled();
  expect(saves).toEqual([]);
  expect(errs, "console.error 0건").toEqual([]);
});

test("편집 권한: 칸에 글을 치면 [이 쪽 원문 저장]이 켜지고(커서 그대로) 저장을 부름 · 고친 기록·[이 판 불러오기]도 같은 창에서 · console.error 0건", async ({ page }) => {
  const errs = errors(page);
  const saves = await start(page);
  await openTx(page, "editor");
  const d = page.getByRole("dialog", { name: "시험지 원문 보기·고치기" });
  await expect(d.getByRole("button", { name: "AI 원본으로" })).toBeVisible();
  await expect(d.getByTestId("tx-readonly")).toHaveCount(0);
  const btn = d.getByRole("button", { name: "이 쪽 원문 저장" });
  await expect(btn).toBeDisabled();
  // 한 자씩 치는 동안 다시 그려져도 커서가 튀지 않아 친 차례대로 들어간다
  const txt = d.getByLabel("1번 문항 1번째 글");
  await txt.click();
  await page.keyboard.press("End");
  await txt.pressSequentially(" 더함");
  await expect(txt).toHaveValue("가상 문제 글 더함");
  await expect(txt).toBeFocused();
  await expect(btn).toBeEnabled();
  const pts = d.getByLabel("1번째 문항 배점");
  await pts.click();
  await page.keyboard.press("End");
  await pts.pressSequentially("5");
  await expect(pts).toHaveValue("45");
  await shot(page, "editor_typed");
  await btn.click();
  await expect(page.locator("#toasts .toast").last()).toContainText("원문을 저장했습니다.");
  expect(saves).toEqual(["f1p1"]);
  // 고친 기록: 같은 창 안에서 열고 [돌아가기] · 다시 열어 [이 판 불러오기] → 원문으로 돌아와 저장 단추가 켜짐
  await d.getByRole("button", { name: "고친 기록" }).click();
  await expect(d.getByRole("table", { name: "원문 고친 기록" })).toContainText("가상 선생님");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await d.getByRole("button", { name: "돌아가기" }).click();
  await expect(d.getByRole("table", { name: "원문 고친 기록" })).toHaveCount(0);
  await d.getByRole("button", { name: "고친 기록" }).click();
  await d.getByRole("button", { name: "이 판 불러오기" }).click();
  await expect(d.getByRole("table", { name: "원문 고친 기록" })).toHaveCount(0);
  await expect(d.getByLabel("1번째 문항 배점")).toHaveValue("3");
  await expect(btn).toBeEnabled();
  await btn.click();
  await expect.poll(() => saves.length).toBe(2);
  expect(errs, "console.error 0건").toEqual([]);
});

test("편집 권한: 보기 상자 둘째 줄을 처음 고칠 때 첫 글자가 사라지지 않고 커서도 그 자리 · 저장 단추 켜짐(검수 Rv296 꼭 1)", async ({ page }) => {
  await start(page);
  await openTx(page, "editor");
  const d = page.getByRole("dialog", { name: "시험지 원문 보기·고치기" });
  const btn = d.getByRole("button", { name: "이 쪽 원문 저장" });
  await expect(btn).toBeDisabled(); // 아직 고치지 않음
  const box = d.getByLabel("1번 문항 3번째 보기");
  await expect(box).toHaveValue("가상 보기 제목\n가상 보기 줄");
  await box.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Home"); // 둘째 줄 맨 앞 — 커서가 끝으로 튀면 뒤 글자가 줄 끝에 붙는다
  await box.pressSequentially("새 ");
  await expect(box).toHaveValue("가상 보기 제목\n새 가상 보기 줄");
  await expect(box).toBeFocused();
  await expect(btn).toBeEnabled();
});

test("보기 권한: 진행 확인이 미스매칭(meta)을 봐도 창을 띄우지 않음 · openMeta 도 열지 않음 — 편집 권한은 띄움(대조)", async ({ page }) => {
  await start(page, "meta");
  const calls = await page.evaluate(() => Promise.all([import("/src/areas/analysis/ai_state.ts"), import("/src/areas/analysis/ai_meta.ts")]).then(async ([s, m]) => {
    const fake = (window as unknown as W).fakeApp;
    let n = 0;
    s.AIS.onMeta = () => { n++; };
    s.AIS.runId = 9;
    await s.tick(fake("editor")); // 홈을 보는 중 — 옮긴 화면 위에는 띄우지 않는다(할 일 142번)
    const other = n;
    history.replaceState(null, "", "#/w1/naesin/qinput"); // 주소만 문항 입력으로(화면은 다시 그리지 않음)
    await s.tick(fake("viewer"));
    const viewer = n;
    await s.tick(fake("editor"));
    m.openMeta(fake("viewer"));
    return [other, viewer, n];
  }));
  expect(calls, "다른 화면 0번 · 문항 입력에서 보기 0번 · 편집 1번").toEqual([0, 0, 1]);
  const meta = page.getByRole("dialog", { name: "시험 정보가 다릅니다" });
  await expect(meta).toHaveCount(0);
  await page.evaluate(() => import("/src/areas/analysis/ai_meta.ts").then((m) => m.openMeta((window as unknown as W).fakeApp("editor"))));
  await expect(meta).toBeVisible();
});

test("진짜 화면: 홈에 있는 동안은 '시험 정보가 다릅니다' 창이 뜨지 않고, 그 시험의 문항 입력에 들어가면 저절로 뜨며, 닫아도 진행 카드에 [시험 정보 확인]이 보인다(할 일 142번)", async ({ page }) => {
  test.setTimeout(180_000); await setup(); await call("naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 10 });
  const sch = S.sch["가상길중"], fld = (cur: string, sheet = cur) => ({ cur, sheet, text: sheet, state: cur === sheet ? "match" : "mismatch" });
  const meta = JSON.stringify({ fields: { school: fld("가상길중"), year: fld(String(year)), grade: fld("2"), semester: fld("1", "2"), period: fld("중간"), subject: fld("수학") }, mismatch: true, blocked: false, unknown: [] });
  const exam = `/#/weiz/naesin/qinput?${new URLSearchParams({ c: String(S.cid), y: String(year), s: "수학", l: "중", sc: String(sch), g: "2", e: "1-중간" })}`;
  sql(`delete from exam_analysis.ai_runs; insert into exam_analysis.ai_runs (workspace_id, school_id, school_year, subject, grade, semester, period, picked, status, mode, draft_ver) values ('weiz', ${sch}, ${year}, '수학', 2, 1, '중간', '{}'::jsonb, 'reading', 'full', 1)`);
  await openAs(page, "owner@test.kr", exam, 30_000);
  const card = page.getByRole("region", { name: "AI 분석 진행" }), d = page.getByRole("dialog", { name: "시험 정보가 다릅니다", exact: true }), look = card.getByRole("button", { name: "시험 정보 확인" });
  await expect(card).toBeVisible(); await expect(d).toHaveCount(0);
  await hash(page, "/#/weiz/home"); await expect(page.locator("main .home")).toBeVisible();
  let seen = 0; // 홈에 있는 동안에도 진행 확인은 돌아, 시험 정보가 다르다는 답을 받는다
  await page.route((u) => u.href === API, async (r) => {
    if (JSON.parse(r.request().postData() ?? "{}").action !== "anaAiGet") return r.fallback();
    const res = await r.fetch(); if ((await res.json()).run?.status === "meta") seen++;
    return r.fulfill({ response: res }).catch(() => {});
  });
  sql(`update exam_analysis.ai_runs set status = 'meta', meta_check = '${meta}'::jsonb`);
  await expect.poll(() => seen, { timeout: 15_000 }).toBeGreaterThan(0); await page.waitForTimeout(1200);
  await expect(page.locator("dialog[open]"), "홈 위에는 창이 없음").toHaveCount(0); await expect(page.locator("main .home")).toBeVisible();
  await hash(page, exam); await expect(d, "그 시험에 들어가면 저절로 뜸").toBeVisible({ timeout: 15_000 });
  await d.getByRole("button", { name: "닫기", exact: true }).last().click(); await expect(d).toHaveCount(0); await expect(look, "닫아도 여는 단추가 있음").toBeVisible();
  await look.click(); await expect(d).toBeVisible(); await expect(d.getByRole("button", { name: "시험지 정보로 바꾸기" })).toBeEnabled();
  await page.unrouteAll({ behavior: "ignoreErrors" }); await S.rq?.dispose();
});
