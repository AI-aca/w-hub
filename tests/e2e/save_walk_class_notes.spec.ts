// 저장 걷기 — 실전특강 특이사항·요청: 특이사항 쓰기·고치기·확인(incidentSave · incidentCheck) · 요청 쓰기·고치기·답글(requestSave · requestAnswer).
//   동작마다: 넣기 → 새로 고침 → 그대로 · 두 창(늦은 쪽은 덮지 않고 안내) · 서버 오류·끊김 때 거짓 성공 없음 + 쓴 것 남음 · 답이 끊긴 뒤 다시 눌러도 하나.
//   자료는 모두 지어낸 가상 자료.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { failAction, lostReply, noFalseSaved, oneNotice, secondWindow, sent, shot, shotNames } from "./save_walk_kit";
import { API } from "./urls";

test.describe.configure({ mode: "serial", timeout: 120_000 });
test.beforeAll(async () => { await resetDb(); shotNames(); });
const S: J = {};
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const notes = (rq: APIRequestContext) => call(rq, "notesList", { course_id: S.course });
const url = (scr: string) => `/#/weiz/class/${S.term}/${scr}`;
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const rows = (page: Page) => page.locator("main table.t tbody tr");

test("준비: 가상 과정·학기·반(API)", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  await call(request, "classSetup", { kind: "course", name: "가상 보고 걷기" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "[시험] 보고 걷기", starts_on: "2026-03-01", ends_on: "2026-06-30" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상보고반" });
  S.term = (await call(request, "classMeta")).terms[0].id;
});

test("특이사항 쓰기: 서버 오류·끊김이면 창과 쓴 글이 남고 '특이사항을 올렸습니다' 없음 → 답이 끊긴 뒤 다시 눌러도 하나 · 새로 고쳐도 그대로", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", url("incidents"));
  await page.getByRole("button", { name: "+ 특이사항 쓰기" }).click();
  const d = dlg(page, "특이사항 쓰기"), add = d.getByRole("button", { name: "특이사항 쓰기" });
  await d.getByLabel("내용").fill("가상 특이사항 하나");
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "incidentSave", how);
    await add.click();
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    f.off();
    await noFalseSaved(page, /특이사항을 올렸습니다/);
    await expect(d.getByLabel("내용"), `${how}: 쓴 글 남음`).toHaveValue("가상 특이사항 하나");
    await expect(add).toBeEnabled();
  }
  expect((await notes(request)).incidents).toHaveLength(0);
  const lost = await lostReply(page, "incidentSave");
  await add.click();
  await expect.poll(() => lost.n, { timeout: 30_000 }).toBe(1);
  await expect(add).toBeEnabled({ timeout: 15_000 });
  await noFalseSaved(page, /특이사항을 올렸습니다/);
  await sent(page, "incidentSave", () => add.click());
  await expect(d).toHaveCount(0);
  expect((await notes(request)).incidents, "다시 눌러도 하나").toHaveLength(1);
  await page.reload();
  await expect(rows(page).filter({ hasText: "가상 특이사항 하나" }), "새로 고쳐도 그대로").toHaveCount(1, { timeout: 45_000 });
});

test("특이사항 고치기 · 확인: 두 창 — 늦은 창은 덮지 않음 · 쓴 글은 남음 / 확인은 서버 오류면 '확인 전' 그대로 → 확인 · 새로 고쳐도 그대로", async ({ page, browser, request }) => {
  await openAs(page, "owner@test.kr", url("incidents"));
  const b = await secondWindow(browser, "owner@test.kr", url("incidents"));
  for (const p of [page, b]) await rows(p).first().getByRole("button", { name: /고치기$/ }).click();
  const da = dlg(page, "특이사항 고치기"), db = dlg(b, "특이사항 고치기");
  await da.getByLabel("내용").fill("먼저 창이 고친 글");
  await da.getByLabel("중요도").selectOption("urgent");
  await sent(page, "incidentSave", () => da.getByRole("button", { name: "저장" }).click());
  await expect(da).toHaveCount(0);
  await db.getByLabel("내용").fill("늦은 창이 고친 글");
  await sent(b, "incidentSave", () => db.getByRole("button", { name: "저장" }).click());
  await noFalseSaved(b, /고쳤습니다/);
  await expect(db.getByLabel("내용"), "늦은 창의 쓴 글 남음").toHaveValue("늦은 창이 고친 글");
  expect((await notes(request)).incidents[0].body, "서버 = 먼저 것").toBe("먼저 창이 고친 글");
  await expect(db.getByTestId("tt-clash"), "창 안에 지금 값").toContainText("먼저 창이 고친 글", { timeout: 15_000 });
  await oneNotice(b, "tt-clash");
  await expect(db.getByLabel("중요도"), "손대지 않은 칸은 지금 값").toHaveValue("urgent");
  await shot(b, "걷기_특이사항_두창_안내");
  await sent(b, "incidentSave", () => db.getByRole("button", { name: "저장" }).click());
  await expect(db, "확인한 뒤 다시 저장하면 들어감").toHaveCount(0);
  expect((await notes(request)).incidents.map((x: J) => [x.body, x.level]), "내가 고친 칸만 얹음").toEqual([["늦은 창이 고친 글", "urgent"]]);
  await page.reload();
  await expect(rows(page).first()).toContainText("늦은 창이 고친 글", { timeout: 45_000 });
  await b.context().close();
  const ck = rows(page).first().getByRole("button", { name: /확인$/ });
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "incidentCheck", how);
    await ck.click();
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    f.off();
    await noFalseSaved(page, /확인했습니다/);
    await expect(rows(page).first()).toContainText("확인 전");
  }
  // 목록을 띄워 둔 사이 다른 창(쓴 분)이 글을 고침 → 안 읽은 글이 '확인함'이 되지 않고, 새 글을 보인 뒤 다시 누르면 확인
  const w = await secondWindow(browser, "owner@test.kr", url("incidents"));
  await rows(w).first().getByRole("button", { name: /고치기$/ }).click();
  const dw = dlg(w, "특이사항 고치기");
  await dw.getByLabel("내용").fill("늦은 창이 고친 글 — 다시 고침");
  await sent(w, "incidentSave", () => dw.getByRole("button", { name: "저장" }).click());
  await expect(dw).toHaveCount(0);
  await w.context().close();
  await sent(page, "incidentCheck", () => ck.click());
  await noFalseSaved(page, /확인했습니다/);
  await expect(page.locator("#toasts .toast.bad").filter({ hasText: "그사이 글이 바뀌어 확인하지 않았습니다" })).toBeVisible();
  await expect(rows(page).first(), "바뀐 글이 보임").toContainText("다시 고침", { timeout: 15_000 });
  await expect(rows(page).first()).toContainText("확인 전");
  expect((await notes(request)).incidents[0].checked_at).toBeNull();
  await sent(page, "incidentCheck", () => ck.click());
  await expect(rows(page).first()).toContainText("확인함");
  await page.reload();
  await expect(rows(page).first(), "새로 고쳐도 확인함").toContainText("확인함", { timeout: 45_000 });
  await expect(rows(page).first()).toContainText("늦은 창이 고친 글");
});

test("확인한 특이사항을 고치기: 글이나 중요도가 바뀌면 저장 전에 묻고 '확인 전'으로 · 취소하면 저장하지 않음 · 분류만이면 안 묻고 확인 그대로 · 변경 기록에 남음", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", url("incidents"));
  const row = rows(page).first(), d = dlg(page, "특이사항 고치기"), q = dlg(page, "확인을 풀고 저장할까요?"), save = () => d.getByRole("button", { name: "저장", exact: true }).click();
  const at = async () => { const i = (await notes(request)).incidents[0]; return [i.kind, i.level, i.body, !!i.checked_at]; };
  await expect(row).toContainText("확인함", { timeout: 45_000 }); const [, , body0] = await at();
  await row.getByRole("button", { name: /고치기$/ }).click(); await d.getByLabel("분류").selectOption("기타"); await save();
  await expect(d).toHaveCount(0); await expect(q).toHaveCount(0); expect(await at()).toEqual(["기타", "urgent", body0, true]);
  await row.getByRole("button", { name: /고치기$/ }).click(); await d.getByLabel("내용").fill("가상 확인 뒤 고친 글"); await save();
  await expect(q).toContainText("'확인 전'으로 돌아가"); await shot(page, "class_notes_확인풀기_묻기_1707");
  if (process.env.SHOTS_DIR) { await page.setViewportSize({ width: 1280, height: 800 }); await page.screenshot({ path: `${process.env.SHOTS_DIR}/class_notes_확인풀기_묻기_1280.png` }); }
  await q.getByRole("button", { name: "취소" }).click(); await expect(q).toHaveCount(0); await expect(d.getByLabel("내용")).toHaveValue("가상 확인 뒤 고친 글"); expect((await at())[3], "취소하면 그대로").toBe(true);
  await save(); await q.getByRole("button", { name: "저장" }).click(); await expect(d).toHaveCount(0);
  await expect(row).toContainText("확인 전"); expect(await at()).toEqual(["기타", "urgent", "가상 확인 뒤 고친 글", false]);
  await page.goto("/#/weiz/admin/logs"); await expect(page.locator("main")).toContainText("확인을 풀었음", { timeout: 45_000 });
});

test("특이사항을 거르면 모두 몇 건 가운데 몇 건인지 적힘 · 거르지 않으면 없음", async ({ page, request }) => {
  await call(request, "incidentSave", { on_date: "2026-04-10", course_id: S.course, kind: "기타", level: "normal", body: "가상 거름용 특이사항" });
  const one = ((await notes(request)).incidents as J[]).find((x) => !x.checked_at)!;
  await call(request, "incidentCheck", { id: one.id, ver: one.ver });
  const L = (await notes(request)).incidents as J[], open = L.filter((x) => !x.checked_at).length;
  expect([open > 0, open < L.length], "확인 전과 확인함이 섞여 있음").toEqual([true, true]);
  await openAs(page, "owner@test.kr", url("incidents"));
  const st = page.locator("main").getByLabel("상태", { exact: true }), line = page.getByTestId("notes-shown");
  await st.selectOption("all");
  await expect(rows(page)).toHaveCount(L.length, { timeout: 30_000 });
  await expect(line).toHaveCount(0);
  await st.selectOption("open");
  await expect(rows(page)).toHaveCount(open);
  await expect(line).toContainText(`모두 ${L.length}건 중 고른 조건에 맞는 ${open}건만 보입니다`);
});

test("요청 쓰기 · 고치기: 답이 끊긴 뒤 다시 눌러도 하나 · 두 창 — 늦은 창은 덮지 않음 · 새로 고쳐도 그대로", async ({ page, browser, request }) => {
  await openAs(page, "owner@test.kr", url("requests"));
  await page.getByRole("button", { name: "+ 요청 쓰기" }).click();
  const d = dlg(page, "요청·건의 쓰기"), add = d.getByRole("button", { name: "요청 쓰기" });
  await d.getByLabel("제목").fill("가상 요청 하나");
  await d.getByLabel("내용").fill("가상 내용");
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "requestSave", how);
    await add.click();
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    f.off();
    await noFalseSaved(page, /등록했습니다/);
    await expect(d.getByLabel("제목"), `${how}: 쓴 제목 남음`).toHaveValue("가상 요청 하나");
    await expect(add).toBeEnabled();
  }
  const lost = await lostReply(page, "requestSave");
  await add.click();
  await expect.poll(() => lost.n, { timeout: 30_000 }).toBe(1);
  await expect(add).toBeEnabled({ timeout: 15_000 });
  await sent(page, "requestSave", () => add.click());
  await expect(d).toHaveCount(0);
  expect((await notes(request)).requests, "다시 눌러도 하나").toHaveLength(1);
  const b = await secondWindow(browser, "owner@test.kr", url("requests"));
  for (const p of [page, b]) {
    await p.getByRole("link", { name: "가상 요청 하나" }).click();
    await dlg(p, "요청·건의").getByRole("button", { name: "고치기" }).click();
  }
  const da = dlg(page, "요청 고치기"), db = dlg(b, "요청 고치기");
  await da.getByLabel("내용").fill("먼저 고친 내용");
  // 고치기의 답만 끊김 → 서버에는 들어감. 다시 누르면 '다른 분이 먼저 고쳤습니다'가 아니라 저장된 것으로
  const cut = await lostReply(page, "requestSave");
  await da.getByRole("button", { name: "저장" }).click();
  await expect.poll(() => cut.n, { timeout: 30_000 }).toBe(1);
  await expect(da.getByRole("button", { name: "저장" })).toBeEnabled({ timeout: 15_000 });
  await da.getByRole("button", { name: "저장" }).click();
  await expect(da, "내 저장이 이미 들어가 있음").toHaveCount(0, { timeout: 15_000 });
  await db.getByLabel("제목").fill("늦게 고친 제목");
  await sent(b, "requestSave", () => db.getByRole("button", { name: "저장" }).click());
  await noFalseSaved(b, /고쳤습니다/);
  await expect(db.getByLabel("제목"), "늦은 창의 쓴 제목 남음").toHaveValue("늦게 고친 제목");
  expect((await notes(request)).requests.map((x: J) => [x.title, x.body]), "서버 = 먼저 것").toEqual([["가상 요청 하나", "먼저 고친 내용"]]);
  await expect(db.getByTestId("tt-clash"), "창 안에 지금 값").toContainText("먼저 고친 내용", { timeout: 15_000 });
  await oneNotice(b, "tt-clash");
  await shot(b, "걷기_요청_두창_안내");
  await expect(db.getByLabel("내용"), "손대지 않은 칸은 지금 값").toHaveValue("먼저 고친 내용");
  await sent(b, "requestSave", () => db.getByRole("button", { name: "저장" }).click());
  await expect(db).toHaveCount(0);
  expect((await notes(request)).requests.map((x: J) => [x.title, x.body]), "둘 다 살아 있음").toEqual([["늦게 고친 제목", "먼저 고친 내용"]]);
  await b.context().close();
  await page.reload();
  await expect(page.getByRole("link", { name: "늦게 고친 제목" }), "새로 고쳐도 그대로").toBeVisible({ timeout: 45_000 });
});

test("답글 · 상태: 서버 오류·끊김이면 쓴 답글이 남음 → 답이 끊긴 뒤 다시 눌러도 답글 하나 · 두 창 — 늦은 창이 상태를 말없이 되돌리지 않음 · 새로 고쳐도 그대로", async ({ page, browser, request }) => {
  const id = (await notes(request)).requests[0].id;
  const replies = async () => ((await call(request, "requestGet", { id })).replies as J[]).map((r) => r.body);
  await openAs(page, "owner@test.kr", url("requests"));
  const b = await secondWindow(browser, "owner@test.kr", url("requests"));
  const s = dlg(page, "요청·건의"), sb = dlg(b, "요청·건의");
  for (const p of [page, b]) await p.getByRole("link", { name: "늦게 고친 제목" }).click();
  await expect(sb.getByLabel("답글")).toBeVisible();
  await s.getByLabel("상태").selectOption("review");
  await s.getByLabel("답글").fill("가상 답글 하나");
  const save = s.getByRole("button", { name: "저장" });
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "requestAnswer", how);
    await save.click();
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    f.off();
    await noFalseSaved(page, /저장했습니다/);
    await expect(s.getByLabel("답글"), `${how}: 쓴 답글 남음`).toHaveValue("가상 답글 하나");
    await expect(s.getByLabel("상태"), `${how}: 고른 상태 남음`).toHaveValue("review");
    await expect(save).toBeEnabled();
  }
  expect(await replies()).toEqual([]);
  // 서버는 넣었는데 답이 끊김 → 다시 눌러도 답글 하나
  const before = await call(request, "requestGet", { id });
  const lost = await lostReply(page, "requestAnswer");
  await save.click();
  await expect.poll(() => lost.n, { timeout: 30_000 }).toBe(1);
  await expect(save).toBeEnabled({ timeout: 15_000 });
  // 다시 누를 때 앞 저장이 아직 안 끝나 새로 받은 것에도 안 보이는 때 → 다시 보내기 열쇠로 서버가 막음
  let stale = 1;
  await page.route((u) => u.href.endsWith("/api"), async (r) => ((r.request().postData() ?? "").includes('"action":"requestGet"') && stale-- > 0 ? r.fulfill({ json: before }) : r.fallback()));
  if (await s.getByLabel("답글").inputValue()) await save.click();
  await expect(s.getByLabel("답글"), "저장이 끝나면 답글 칸이 빔").toHaveValue("", { timeout: 15_000 });
  expect(await replies(), "답글 하나").toEqual(["가상 답글 하나"]);
  // 늦은 창('접수'로 보고 있음)이 상태를 고름 → 저장하지 않고 창 안 안내 · 고른 것 · 쓴 글 남음 → 다시 저장하면 들어감
  const bs = sb.getByRole("button", { name: "저장" }), now = async () => (await call(request, "requestGet", { id })).request.status;
  await sb.getByLabel("상태").selectOption("done");
  await sb.getByLabel("답글").fill("늦은 창 답글");
  await bs.click();
  await expect(sb.getByTestId("req-clash")).toContainText("보는 중", { timeout: 15_000 });
  await oneNotice(b, "req-clash");
  await shot(b, "걷기_답글_두창_안내");
  await noFalseSaved(b, /저장했습니다/);
  expect([await now(), await replies()], "서버 = 먼저 것").toEqual(["review", ["가상 답글 하나"]]);
  await expect(sb.getByLabel("답글"), "쓴 답글 남음").toHaveValue("늦은 창 답글");
  await expect(sb.getByLabel("상태"), "고른 상태 남음").toHaveValue("done");
  await sent(b, "requestAnswer", () => bs.click());
  await expect(sb.getByLabel("답글")).toHaveValue("", { timeout: 15_000 });
  expect([await now(), await replies()]).toEqual(["done", ["가상 답글 하나", "늦은 창 답글"]]);
  // 먼저 창('검토 중'으로 보고 있음)이 답글만 씀 → 상태를 말없이 되돌리지 않고 답글만 들어감
  await s.getByLabel("답글").fill("답글만 씀");
  await sent(page, "requestAnswer", () => save.click());
  await expect(s.getByLabel("답글")).toHaveValue("", { timeout: 15_000 });
  expect([await now(), await replies()], "상태 그대로").toEqual(["done", ["가상 답글 하나", "늦은 창 답글", "답글만 씀"]]);
  await b.context().close();
  await page.reload();
  await expect(rows(page).first(), "새로 고쳐도 끝남").toContainText("끝남", { timeout: 45_000 });
});

test("답글: 저장하는 동안 띄운 '닫을까요?'는 저장이 되면 거두고(창은 그대로) · 서버 오류면 쓴 글과 함께 남음", async ({ page }) => {
  await openAs(page, "owner@test.kr", url("requests"));
  await page.getByRole("link", { name: "늦게 고친 제목" }).click();
  const s = dlg(page, "요청·건의"), q = dlg(page, "닫을까요?"), save = s.getByRole("button", { name: "저장", exact: true });
  for (const ok of [false, true]) {
    let n = 0, release: () => void = () => {};
    const gate = new Promise<void>((go) => { release = go; });
    await page.route(API, async (r) => {
      if ((r.request().postDataJSON() as J | null)?.action !== "requestAnswer") return r.fallback();
      n++; await gate;
      await (ok ? r.fallback() : r.fulfill({ status: 500, json: { ok: false, error: "가상 서버 오류", code: "server" } }));
    });
    await s.getByLabel("답글").fill("가상 기다린 답글");
    await save.dblclick();
    await expect.poll(() => n, "저장을 보냄").toBe(1);
    await expect(q, "창 안을 두 번 눌러도 안 물음").toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(q).toContainText("저장하는 중입니다");
    release();
    if (ok) {
      await expect(q, "저장이 되면 물음을 거둠").toHaveCount(0);
      await expect(s.getByLabel("답글"), "창은 그대로, 답글 칸은 빔").toHaveValue("");
      await page.keyboard.press("Escape");
      await expect(s, "거둔 뒤에도 닫기는 전처럼 됨").toHaveCount(0);
      await expect(q).toHaveCount(0);
    } else {
      await expect(save, "실패가 온 뒤").toBeEnabled();
      await expect(q, "쓴 글이 남아 있어 물음도 그대로").toBeVisible();
      await q.getByRole("button", { name: "기다리기", exact: true }).click();
      await expect(s.getByLabel("답글")).toHaveValue("가상 기다린 답글");
    }
    await page.unroute(API);
  }
});
