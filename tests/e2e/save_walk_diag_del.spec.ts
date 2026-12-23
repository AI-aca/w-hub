// 저장 걷기 — 진단 지우기(작업공간 B): 묶음 삭제(bankBundleDelete) · 시험지 비우기(bankPaperClear) · 묶음 고치기의 묶을 문항(bankBundleSave).
//   동작마다: 확인 창 · 서버 오류·끊김이면 그대로 + 거짓 성공 없음 · 두 창(그사이 다른 분이 고쳤으면 말없이 지우거나 되돌리지 않음) · 새로 고쳐도 그대로.
//   자료는 모두 지어낸 가상 자료. 다른 창의 고침은 API 로 만든다.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs } from "./daily_kit";
import { diagAccounts, diagPaper, WS } from "./diag_kit";
import { resetDb } from "./fixtures";
import { between, failAction, lastToast, noFalseSaved, sent } from "./save_walk_kit";

test.describe.configure({ mode: "serial", timeout: 120_000 });
test.beforeAll(resetDb);
const S: J = {};
let n = 0;
const key = () => `swd${Date.now()}k${n++}abc`;
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.T.owner, WS);
const url = (scr: string) => `/#/${WS}/diag/${scr}?p=${S.pid}`;
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const parts = (rq: APIRequestContext) => call(rq, "bankQuestions", { paper_id: S.pid });
const bundleOf = async (rq: APIRequestContext, title: string) => ((await parts(rq)).bundles as J[]).find((b) => b.title === title);
/** 누르기 → 실패 두 가지: 창에 까닭(끊김이면 공용 띠 "저장됐는지 알 수 없습니다"가 잠시 뒤 따로 뜨므로 창의 글만 본다) · 성공 알림 없음 */
async function fails(page: Page, action: string, press: () => Promise<void>, ok: RegExp, box: ReturnType<typeof dlg>) {
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, action, how);
    await press();
    await expect.poll(() => f.hit.length, `${how}: 보냄`, { timeout: 15_000 }).toBeGreaterThan(0);
    f.off();
    await expect(box.locator(".diag-err"), `${how}: 창 안 실패 글`).toBeVisible();
    await noFalseSaved(page, ok);
  }
}

test("준비: 계정 · 가상 시험지(문항 넷) · 묶음 둘", async ({ request }) => {
  S.T = await diagAccounts(request, "swd");
  const p = await diagPaper(request, S.T.owner, "가상 지움 시험지", 30);
  S.pid = p.pid;
  S.q = p.q;
  for (const [title, ids] of [["가상 묶음 가", [p.q[0], p.q[1]]], ["가상 묶음 나", [p.q[2]]]] as const) {
    await call(request, "bankBundleSave", { paper_id: S.pid, client_key: key(), values: { title, question_ids: ids, audio_max_play: 1 } });
  }
});

test("묶음 고치기: 창을 연 사이 다른 분이 문항을 다른 묶음으로 옮겼으면, 묶을 문항을 안 바꾼 저장이 도로 가져오지 않음", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", url("questions"));
  await page.getByRole("button", { name: "묶음 1 고치기" }).click();
  const d = dlg(page, "묶음 1 고치기");
  await expect(d).toBeVisible();
  const b = await bundleOf(request, "가상 묶음 나");
  await call(request, "bankBundleSave", { id: b!.id, ver: b!.ver, values: { title: b!.title, question_ids: [S.q[1], S.q[2]], audio_max_play: 1 } });
  await d.getByTestId("diag-b-title").fill("가상 묶음 가 고침");
  await d.getByTestId("diag-b-save").click();
  await expect(lastToast(page)).toContainText("저장했습니다", { timeout: 15_000 });
  const r = await parts(request);
  expect((r.questions as J[]).find((q) => q.id === S.q[1])!.bundle_id, "다른 분이 옮긴 묶음 그대로").toBe(b!.id);
  expect((r.questions as J[]).find((q) => q.id === S.q[0])!.bundle_id, "안 옮긴 문항도 그대로").toBe((await bundleOf(request, "가상 묶음 가 고침"))!.id);
  await page.reload();
  await expect(page.getByTestId("diag-bundles")).toContainText("가상 묶음 가 고침", { timeout: 45_000 });
});

test("묶음 고치기: 창을 연 사이 다른 분이 이 묶음에 문항을 넣었으면, 내가 다른 문항을 끈 저장이 그 문항을 풀지 않음", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", url("questions"));
  await page.getByRole("button", { name: "묶음 1 고치기" }).click();
  const d = dlg(page, "묶음 1 고치기"), mine = await bundleOf(request, "가상 묶음 가 고침");
  await expect(d).toBeVisible();
  const at = async (id: number) => ((await parts(request)).questions as J[]).find((q) => q.id === id)!;
  const q = await at(S.q[3]);
  await call(request, "bankQuestionSave", { id: q.id, ver: q.ver, values: { ...q, bundle_id: mine!.id } }); // 문항 창에서 묶음을 고름(묶음의 판은 그대로)
  await d.getByLabel("1번 묶기").uncheck();
  await d.getByTestId("diag-b-save").click();
  await expect(lastToast(page)).toContainText("저장했습니다", { timeout: 15_000 });
  expect((await at(S.q[3])).bundle_id, "다른 분이 넣은 문항 그대로").toBe(mine!.id);
  expect((await at(S.q[0])).bundle_id, "내가 끈 문항은 풀림").toBeNull();
  await page.reload();
  await expect(page.getByTestId("diag-bundles")).toContainText("가상 묶음 가 고침", { timeout: 45_000 });
});

test("묶음 삭제: 묻기 · 서버 오류·끊김이면 남음 · 다른 분이 먼저 고쳤으면 지우지 않고 창을 닫아 새 내용을 보임 → 다시 열어 삭제 · 문항은 남음", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", url("questions"));
  const list = page.getByTestId("diag-bundles"), d = dlg(page, "묶음 2 고치기"), ask = dlg(page, "묶음 삭제");
  const open = () => page.getByRole("button", { name: "묶음 2 고치기" }).click();
  const press = async () => { await d.getByRole("button", { name: "삭제", exact: true }).click(); await ask.getByRole("button", { name: "삭제", exact: true }).click(); };
  await open();
  await d.getByRole("button", { name: "삭제", exact: true }).click();
  await ask.getByRole("button", { name: "취소" }).click();
  expect(await bundleOf(request, "가상 묶음 나"), "취소하면 그대로").toBeTruthy();
  await fails(page, "bankBundleDelete", press, /삭제했습니다/, d);
  const b = await bundleOf(request, "가상 묶음 나");
  await call(request, "bankBundleSave", { id: b!.id, ver: b!.ver, values: { title: "다른 분이 고친 묶음", audio_max_play: 1 } });
  await sent(page, "bankBundleDelete", press);
  await expect(d, "옛 내용의 창은 닫힘").toBeHidden({ timeout: 15_000 });
  await expect(list, "새 내용을 보임").toContainText("다른 분이 고친 묶음");
  await noFalseSaved(page, /묶음을 삭제했습니다/);
  expect(await bundleOf(request, "다른 분이 고친 묶음"), "지우지 않음").toBeTruthy();
  await open();
  await press();
  await expect(lastToast(page)).toContainText("묶음을 삭제했습니다", { timeout: 15_000 });
  await page.reload();
  await expect(list).toContainText("가상 묶음 가 고침", { timeout: 45_000 });
  await expect(list, "새로 고쳐도 없음").not.toContainText("다른 분이 고친 묶음");
  expect((await parts(request)).questions.length, "문항은 남음").toBe(4);
});

test("시험지 비우기: 묻기 · 서버 오류·끊김이면 남음 · 그사이 문항이 늘었으면 지우지 않고 새 수로 다시 물음 → 비우기 · 새로 고쳐도 빈 시험지", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", url("papers"));
  const cell = page.getByRole("button", { name: "가상 지움 시험지 설정" });
  await cell.click();
  const d = dlg(page, "시험지 고치기"), ask = dlg(page, "시험지 비우기"), yes = ask.getByRole("button", { name: "비우기", exact: true });
  const press = async () => { await d.getByRole("button", { name: "비우기", exact: true }).click(); await yes.click(); };
  await fails(page, "bankPaperClear", press, /비웠습니다/, d);
  expect((await parts(request)).questions.length, "실패하는 동안 그대로").toBe(4);
  await d.getByRole("button", { name: "비우기", exact: true }).click();
  await expect(ask).toContainText("문항 4개와 묶음");
  await call(request, "bankQuestionSave", { paper_id: S.pid, client_key: key(), values: { section: "Reading", qtype: "주관형", difficulty: "중", score: 2, title_html: "다른 분이 더한 가상 문항", answer: "a" } });
  await yes.click();
  await expect(ask, "새 수로 다시 물음").toContainText("문항 5개와 묶음", { timeout: 15_000 });
  await ask.getByRole("button", { name: "취소" }).click();
  expect((await parts(request)).questions.length, "못 본 문항이 있으면 지우지 않음").toBe(5);
  await expect(d.getByRole("button", { name: "비우기", exact: true }), "취소한 뒤 단추가 살아 있음").toBeEnabled();
  await d.getByRole("button", { name: "취소" }).click();
  // 다시 받은 뒤 비우기가 닿기 직전에 또 문항이 늘어남 → 서버가 비우지 않음
  await cell.click();
  await between(page, "bankPaperClear", () => call(request, "bankQuestionSave", { paper_id: S.pid, client_key: key(), values: { section: "Reading", qtype: "주관형", difficulty: "중", score: 2, title_html: "틈에 더한 가상 문항", answer: "a" } }));
  await press();
  await expect(lastToast(page)).toContainText("그사이 다른 분이 이 시험지를 고쳤습니다", { timeout: 15_000 });
  await noFalseSaved(page, /비웠습니다/);
  expect((await parts(request)).questions.length, "틈에 늘었으면 비우지 않음").toBe(6);
  await cell.click();
  await press();
  await expect(lastToast(page)).toContainText("시험지를 비웠습니다", { timeout: 15_000 });
  await page.reload();
  await expect(cell).toBeVisible({ timeout: 45_000 });
  const r = await parts(request);
  expect([r.questions.length, r.bundles.length]).toEqual([0, 0]);
});
