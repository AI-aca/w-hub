// 저장 걷기 — 온라인 진단(작업공간 B): 점수 직접 넣기 · 채점 고치기 · 성적표 코멘트.
//   동작마다: 넣기 → 새로 고침 → 그대로 · 두 창에서 같은 기록을 고침(늦은 쪽은 덮지 않고 충돌 안내) · 서버 오류·끊김 때 거짓 저장됨 없음 + 쓴 것 남음.
//   자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs } from "./daily_kit";
import { diagAccounts, diagPaper, diagTake, WS } from "./diag_kit";
import { resetDb } from "./fixtures";
import { failAction, lastToast, noFalseSaved, secondWindow, sent, shot, shotNames } from "./save_walk_kit";
import { failShown } from "./toast_kit";

test.describe.configure({ mode: "serial", timeout: 120_000 }); // 실패 두 번(500·끊김) + 다시 저장 + 새로 고침을 한 시험에서 하므로 기본 30초로는 모자람
test.beforeAll(resetDb);
const S: J = {};
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const url = (scr: string) => `/#/${WS}/diag/${scr}?p=${S.p.pid}`;
let n = 0;
const ck = () => `e2e${Date.now()}sw${n++}`;
const manualRow = (page: Page, name: string) => page.getByTestId("diag-man-list").locator("tr", { hasText: name });

test("준비: 계정 · 시험지 · 학급 · 제출한 응시 둘 · 수동 기록 하나(API)", async ({ request }) => {
  shotNames();
  S.T = await diagAccounts(request, "sw");
  S.p = await diagPaper(request, S.T.owner, "가상 저장 걷기 진단", 40);
  await apiCall(request, "diagClassesSave", { grade: "중2", stamp: "0", rows: [{ name: "가상A반", is_below: false }, { name: "가상B반", is_below: false }] }, S.T.owner, WS);
  const q = S.p.q as number[];
  S.a1 = await diagTake(request, S.T.de, S.p.pid, "가상걷기가", { [q[0]]: "2", [q[3]]: "가상 작문 답" }, "가상A반"); // 서술형 → 빈 점수(손으로 매김)
  // [AI 로 다시 만들기]는 키 · 지시문이 있어야 켜짐 — 시험 DB 에만 가짜 값(AI 응답은 failAction 이 막음)
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
  for (const [key, content] of [["overall", "<<OVERALL>> comment"], ["section", "<<SECTION>> comments"]]) await apiCall(request, "diagPromptSave", { key, content, base: 0 }, S.T.owner, WS);
  S.m1 = (await apiCall(request, "diagManualSave", { paper_id: S.p.pid, client_key: ck(),
    values: { taker_name: "가상수동둘", grade: "중2", class_name: "가상A반", test_date: "2026-03-02", mode: "sections", items: {}, sections: { Reading: 1 } } }, S.T.owner, WS)).id;
});

test("점수 직접 넣기 넣기: 서버 오류·끊김이면 '넣었습니다' 없이 쓴 이름·점수가 남고, 다시 누르면 하나만 들어감 · 새로 고쳐도 목록에 그대로", async ({ page, request }) => {
  await openAs(page, "sw-de@test.kr", url("manual"));
  await expect(page.locator("select[data-testid=diag-man-grade]"), "등록 학급을 받은 뒤 학년 칸이 고르기 칸이 됨").toBeVisible({ timeout: 15_000 });
  await page.getByTestId("diag-man-grade").selectOption("중2");
  await page.getByTestId("diag-man-name").fill("가상걷기수동");
  await page.getByTestId("diag-man-sections").click();
  await page.getByLabel("듣기 점수").fill("2");
  await page.getByLabel("독해 점수").fill("3");
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "diagManualSave", how);
    await page.getByTestId("diag-man-save").click();
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    await expect(page.locator(".diag-err[role=alert]"), `${how}: 실패 글`).toBeVisible();
    await noFalseSaved(page, /넣었습니다/);
    await expect(page.getByTestId("diag-man-name"), `${how}: 이름 남음`).toHaveValue("가상걷기수동");
    await expect(page.getByLabel("독해 점수"), `${how}: 점수 남음`).toHaveValue("3");
    f.off();
  }
  await sent(page, "diagManualSave", () => page.getByTestId("diag-man-save").click());
  await expect(lastToast(page)).toContainText(/넣었습니다|앞서 넣은 기록이 있습니다/);
  await page.reload();
  await expect(manualRow(page, "가상걷기수동")).toHaveCount(1, { timeout: 15_000 });
  const rows = (await apiCall(request, "diagAttempts", { paper_id: S.p.pid }, S.T.dv, WS)).rows.filter((r: J) => r.taker_name === "가상걷기수동");
  expect(rows.map((r: J) => r.total), "실패 뒤 다시 눌러도 한 줄 · 점수 그대로").toEqual([5]);
});

test("점수 직접 넣기 고치기: 두 창에서 같은 기록 — 늦게 저장한 창은 덮지 않고 안내, 그 창의 고친 값은 칸에 남음", async ({ page, browser, request }) => {
  await openAs(page, "sw-de@test.kr", url("manual"));
  const b = await secondWindow(browser, "owner@test.kr", url("manual"));
  for (const p of [page, b]) {
    await manualRow(p, "가상수동둘").getByRole("button", { name: "고치기" }).click();
    await expect(p.getByTestId("diag-man-name")).toHaveValue("가상수동둘");
  }
  await page.getByLabel("독해 점수").fill("2");
  await sent(page, "diagManualSave", () => page.getByTestId("diag-man-save").click());
  await expect(lastToast(page)).toContainText("저장했습니다.");
  await b.getByLabel("독해 점수").fill("4");
  await sent(b, "diagManualSave", () => b.getByTestId("diag-man-save").click());
  await expect(failShown(b).last()).toContainText("그사이 다른 분이 이 기록을 고쳤습니다");
  await expect(b.getByLabel("독해 점수"), "늦은 창의 고친 값은 칸에 남음").toHaveValue("4");
  const row = (await apiCall(request, "diagAttempts", { paper_id: S.p.pid }, S.T.dv, WS)).rows.find((r: J) => r.id === S.m1);
  expect(row.total, "먼저 저장한 값이 남음(덮이지 않음)").toBe(2);
  await b.context().close();
});

/** 채점 관리 › 그 응시의 [채점하기] 창 */
async function gradeSheet(page: Page, name: string) {
  const list = page.getByTestId("diag-grading");
  await page.getByTestId("diag-grade-recent").uncheck();
  const sheet = page.getByTestId("diag-grade-dlg");
  // [최근만] 끄기로 목록을 다시 받는 사이 누르면 그려지기 전 줄을 눌러 창이 안 열릴 수 있다(느린 PC) — 창이 열릴 때까지 다시 누름
  await expect(async () => {
    if (!(await sheet.isVisible())) await list.locator("tr", { hasText: name }).getByRole("button", { name: "채점하기" }).click({ timeout: 5_000 });
    await expect(sheet).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 40_000 });
  return sheet;
}
const score4 = async (request: import("@playwright/test").APIRequestContext) =>
  ((await apiCall(request, "diagGradeGet", { attempt_id: S.a1 }, S.T.de, WS)).items as J[]).find((it) => String(it.no) === "4")?.score ?? null;

test("채점 고치기: 서버 오류·끊김이면 창에 실패 글 · 고친 점수 남음 · 성공 알림 없음 → 다시 저장 · 새로 열어도 그대로", async ({ page, request }) => {
  await openAs(page, "sw-de@test.kr", url("grading"));
  let sheet = await gradeSheet(page, "가상걷기가");
  await page.getByTestId("diag-score-4").fill("3");
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "diagGradeSave", how);
    await page.getByTestId("diag-grade-save").click();
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    await expect(sheet.locator(".diag-err[role=alert]"), `${how}: 실패 글`).toBeVisible();
    await noFalseSaved(page, /^저장했습니다/);
    await expect(page.getByTestId("diag-score-4"), `${how}: 고친 점수 남음`).toHaveValue("3");
    f.off();
  }
  expect(await score4(request), "실패하는 동안 서버는 그대로").toBeNull();
  await sent(page, "diagGradeSave", () => page.getByTestId("diag-grade-save").click());
  await expect(lastToast(page)).toContainText("저장했습니다.");
  expect(await score4(request)).toBe(3);
  await page.reload();
  sheet = await gradeSheet(page, "가상걷기가");
  await expect(page.getByTestId("diag-score-4")).toHaveValue("3");
});

test("채점 고치기: 두 창 — 늦게 저장한 창은 덮지 않고 '그사이 다른 분이' 안내(서버 값은 먼저 저장한 것)", async ({ page, browser, request }) => {
  await openAs(page, "sw-de@test.kr", url("grading"));
  const b = await secondWindow(browser, "owner@test.kr", url("grading"));
  await gradeSheet(page, "가상걷기가");
  await gradeSheet(b, "가상걷기가");
  await page.getByTestId("diag-score-4").fill("2");
  await sent(page, "diagGradeSave", () => page.getByTestId("diag-grade-save").click());
  await expect(lastToast(page)).toContainText("저장했습니다.");
  await b.getByTestId("diag-score-4").fill("4");
  await sent(b, "diagGradeSave", () => b.getByTestId("diag-grade-save").click());
  await expect(failShown(b).last()).toContainText("그사이 다른 분이 이 채점을 고쳤습니다");
  await expect(b.getByTestId("diag-score-4"), "늦은 창은 새로 불러온 값(먼저 저장한 2)을 보여 줌").toHaveValue("2");
  expect(await score4(request), "덮이지 않음").toBe(2);
  await b.context().close();
});

/** 성적표 › 그 응시 [보기] */
async function report(page: Page, name: string) {
  await page.getByTestId("diag-report-list").locator("tr", { hasText: name }).getByRole("button", { name: "보기" }).click();
  const v = page.getByRole("dialog", { name: "진단 성적표" });
  await expect(v.locator(".pv-pages")).toContainText(name);
  return v;
}
const noteSave = (v: import("@playwright/test").Locator) => v.locator(".dr-edit:has([data-testid=diag-comment-note])").getByRole("button", { name: "저장", exact: true });
const noteOf = async (request: import("@playwright/test").APIRequestContext) =>
  ((await apiCall(request, "diagReport", { attempt_id: S.a1 }, S.T.de, WS)).comments as J[]).find((c) => c.kind === "note")?.body ?? "";

test("코멘트(기타사항): 서버 오류·끊김이면 그 칸 [저장] 아래에 까닭(빨강 알림이 [저장]을 덮지 않음) · 글 남음 → 다시 저장 · 새로 열어도 그대로", async ({ page, request }) => {
  await openAs(page, "sw-de@test.kr", url("report"));
  let v = await report(page, "가상걷기가");
  const note = v.getByTestId("diag-comment-note"), why = v.getByTestId("diag-comment-err-note");
  await note.fill("가상 기타사항 걷기 글");
  for (const [how, text] of [["500", "가상 서버 오류"], ["cut", "서버에 연결하지 못했습니다"]] as const) {
    const f = await failAction(page, "diagCommentSave", how);
    await noteSave(v).click();
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    await expect(why, `${how}: 그 칸 아래 까닭`).toContainText(text);
    await expect(page.locator("#toasts .toast.bad").filter({ hasText: text }), `${how}: 같은 글의 빨강 알림 없음`).toHaveCount(0);
    await page.waitForTimeout(500); // 공용 연결 띠는 실패 300ms 뒤에 뜬다(net.ts fail) — 뜰 틈을 준 뒤 없음을 봄
    await expect(page.locator("#net .net-band"), `${how}: 맨 위 빨간 띠 없음(칸 아래 글 하나만)`).toHaveCount(0);
    await noFalseSaved(page, /^저장했습니다/);
    await expect(note, `${how}: 쓴 글 남음`).toHaveValue("가상 기타사항 걷기 글");
    await expect(noteSave(v), `${how}: 다시 저장할 수 있음`).toBeEnabled();
    if (how === "cut") { await noteSave(v).scrollIntoViewIfNeeded(); await shot(page, "sw_diag_comment_err"); }
    f.off();
  }
  expect(await noteOf(request)).toBe("");
  // 다시 누를 [저장]이 무엇에도 가리지 않음(전에는 창 아래 오른쪽 빨강 알림이 덮어 누름이 먹히지 않았다 — CI 3/3)
  await noteSave(v).scrollIntoViewIfNeeded();
  const at = await noteSave(v).evaluate((el) => {
    const r = el.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return { hit: !!t && (el === t || el.contains(t)), by: `${t?.tagName}.${(t as HTMLElement | null)?.className ?? ""}` };
  });
  expect(at.hit, `다시 저장 단추가 가려짐: ${at.by}`).toBe(true);
  await sent(page, "diagCommentSave", () => noteSave(v).click());
  await expect(lastToast(page)).toContainText("저장했습니다.");
  await expect(why, "저장되면 까닭 글은 사라짐").toHaveCount(0);
  await page.reload();
  v = await report(page, "가상걷기가");
  await expect(v.getByTestId("diag-comment-note")).toHaveValue("가상 기타사항 걷기 글");
});

test("코멘트(기타사항): 두 창 — 늦게 저장한 창은 덮지 않고 안내, 그 창의 쓴 글은 칸에 남음", async ({ page, browser, request }) => {
  await openAs(page, "sw-de@test.kr", url("report"));
  const b = await secondWindow(browser, "owner@test.kr", url("report"));
  const va = await report(page, "가상걷기가"), vb = await report(b, "가상걷기가");
  await va.getByTestId("diag-comment-note").fill("가상 먼저 쓴 글");
  await sent(page, "diagCommentSave", () => noteSave(va).click());
  await expect(lastToast(page)).toContainText("저장했습니다.");
  await vb.getByTestId("diag-comment-note").fill("가상 늦게 쓴 글");
  await sent(b, "diagCommentSave", () => noteSave(vb).click());
  await expect(vb.getByTestId("diag-comment-err-note"), "늦은 창은 그 칸 아래에 안내").toContainText("그사이 다른 분이 이 코멘트를 고쳤습니다");
  await expect(vb.getByTestId("diag-comment-note"), "늦은 창의 글은 칸에 남음").toHaveValue("가상 늦게 쓴 글");
  expect(await noteOf(request), "덮이지 않음").toBe("가상 먼저 쓴 글");
  await b.context().close();
});

test("코멘트 칸 단추: 글 칸 아래 한 줄에 [AI 로 다시 만들기] · [바뀐 내역] · [저장](주된 단추 하나) — 한 열에 세로로 쌓지 않음", async ({ page }) => {
  await openAs(page, "sw-de@test.kr", url("report"));
  const v = await report(page, "가상걷기가");
  const row = v.locator(".dr-edit", { has: page.getByTestId("diag-comment-overall") });
  await row.scrollIntoViewIfNeeded();
  await shot(page, "sw_diag_comment_row"); // 재기 전에 찍음(고치기 전 모습도 같은 자리에서 찍게)
  const box = async (name: string) => (await row.getByRole("button", { name, exact: true }).boundingBox())!;
  const [ai, hist, save, ta] = [await box("AI 로 다시 만들기"), await box("바뀐 내역"), await box("저장"), (await page.getByTestId("diag-comment-overall").boundingBox())!];
  const mid = (b: { y: number; height: number }) => b.y + b.height / 2;
  expect(Math.abs(mid(ai) - mid(save)), "AI 단추와 저장이 한 줄").toBeLessThan(4);
  expect(Math.abs(mid(hist) - mid(save)), "바뀐 내역과 저장이 한 줄").toBeLessThan(4);
  expect(ai.x + ai.width <= hist.x && hist.x + hist.width <= save.x, "왼쪽부터 AI · 바뀐 내역 · 저장(저장이 오른쪽 끝)").toBe(true);
  expect(save.y, "단추 줄은 글 칸 아래").toBeGreaterThanOrEqual(ta.y + ta.height - 1);
  await expect(row.locator(".btn.pri"), "주된 단추는 [저장] 하나").toHaveText("저장");
  await expect(row.locator(".dr-acts .btn:not(.pri)"), "나머지는 글 단추").toHaveCount(0);
});

test("AI 로 다시 만들기: 실패하면 그 칸 아래 까닭 하나(빨강 알림 · 맨 위 띠 없음) · 모두 만들기 실패는 그 단추 아래", async ({ page }) => {
  await openAs(page, "sw-de@test.kr", url("report"));
  const v = await report(page, "가상걷기가");
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "diagCommentAi", how);
    await v.getByTestId("diag-comment-ai-overall").click();
    await page.getByRole("dialog", { name: "AI 코멘트 만들기" }).getByRole("button", { name: "만들기" }).click();
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    await expect(v.getByTestId("diag-comment-err-overall"), `${how}: 그 칸 아래 까닭`).toBeVisible();
    await v.getByTestId("diag-comment-ai").click();
    await page.getByRole("dialog", { name: "AI 코멘트 만들기" }).getByRole("button", { name: "만들기" }).click();
    await expect(v.getByTestId("diag-comment-err-all"), `${how}: 모두 만들기 단추 아래 까닭`).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.locator("#toasts .toast.bad"), `${how}: 빨강 알림 없음`).toHaveCount(0);
    await expect(page.locator("#net .net-band"), `${how}: 맨 위 빨간 띠 없음`).toHaveCount(0);
    await expect(v.getByTestId("diag-comment-ai"), `${how}: 다시 누를 수 있음`).toBeEnabled();
    f.off();
  }
});
