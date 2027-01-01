// 같은 알림은 한 화면에 하나(화면_기준 4-6, 총괄 12-24): 창 안에 이미 보인 실패를 오른쪽 아래 빨간 알림 · 실패 띠로 또 띄우지 않는다.
//   그러면서 아무 데도 안 보이는 일은 없게: 창이 곧바로 닫히면 · 확인 창이면 · 본문 알림이 굴려서 안 보이면 다른 자리에 뜬다. 자료는 모두 지어낸 가상 자료.
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { failAction, sent, shot, shotNames } from "./save_walk_kit";
import { API } from "./urls";

test.describe.configure({ mode: "serial", timeout: 120_000 });
test.beforeAll(async () => { await resetDb(); shotNames(); });
const S: J = {};
const setup = () => `/#/weiz/class/${S.term}/setup`;
const card = (page: Page, h: string) => page.locator(".card", { has: page.getByRole("heading", { name: h, exact: true }) });
const toasts = (page: Page) => page.locator("#toasts .toast:not(.out)");
const row = (page: Page) => page.locator("dialog[open] > .dlg-err");
/** 화면이 쓰는 것과 같은 toast()(개발 서버의 같은 모듈) */
const bad = (page: Page, m: string) => page.evaluate((m) => import("/src/shared/ui/ui.ts").then((u) => u.toast(m, "bad")), m);

test("준비: 가상 과정 · 학기(시간표 회차 하나가 묶임) · 과목(API)", async ({ request }) => {
  const tk = await token(request, "owner@test.kr", "원장"), call = (a: string, b: J = {}) => apiCall(request, a, b, tk, "weiz");
  await call("classSetup", { kind: "course", name: "가상 알림 과정" });
  const course = (await call("classMeta")).courses[0].id;
  await call("classSetup", { kind: "term", course_id: course, name: "[시험] 가상 알림 학기", starts_on: "2026-03-01", ends_on: "2026-06-30" });
  await call("classSetup", { kind: "class", course_id: course, name: "가상알림반" });
  await call("classSetup", { kind: "subject", course_id: course, name: "가상대수", category: "수학" });
  const m = await call("classMeta");
  S.term = m.terms[0].id;
  await call("sessionSave", { term_id: S.term, on_date: "2026-03-18", start_t: "10:00", end_t: "12:00", week_label: "가상 1주", cells: [{ class_id: m.classes[0].id, subject_id: m.subjects[0].id, staff_id: null, note: "" }] });
});

test("학기 고치기 › 삭제가 막힘: 창 안 빨간 줄 하나 · 오른쪽 아래 알림 없음 · 다시 눌러도 하나", async ({ page }) => {
  await openAs(page, "owner@test.kr", setup());
  await page.setViewportSize({ width: 1707, height: 897 });
  await card(page, "학기").getByRole("button", { name: /고치기$/ }).first().click();
  const d = page.getByRole("dialog", { name: "학기 고치기", exact: true });
  for (let i = 0; i < 2; i++) {
    await d.getByRole("button", { name: "삭제", exact: true }).click();
    await expect(row(page)).toContainText("묶인 자료가 있어 삭제할 수 없습니다");
    await expect(row(page)).toHaveAttribute("role", "alert");
    await page.waitForTimeout(500); // 실패 띠는 0.3초 뒤에 뜬다(net.ts)
    await expect(toasts(page), "같은 글의 알림 없음").toHaveCount(0);
    await expect(page.locator("#net .net-band")).toHaveCount(0);
  }
  await shot(page, "학기_삭제_막힘");
});

test("서버가 거절한 저장(500): 창 안 빨간 줄 하나 — 알림 · 실패 띠 없음", async ({ page }) => {
  await openAs(page, "owner@test.kr", setup());
  await card(page, "과정").getByRole("button", { name: "+ 과정 추가" }).click();
  await page.locator("dialog[open]").getByLabel("이름").fill("가상 거절 과정");
  const f = await failAction(page, "classSetup", "500");
  await sent(page, "classSetup", () => page.locator("dialog[open]").getByRole("button", { name: "저장", exact: true }).click());
  await expect(row(page)).toHaveText("가상 서버 오류");
  await page.waitForTimeout(500);
  f.off();
  await expect(toasts(page)).toHaveCount(0);
  await expect(page.locator("#net .net-band")).toHaveCount(0);
});

test("저장이 끊김: 저장됐는지 모른다는 실패 띠 하나 — 창 안 오류 줄 · 알림은 거둠 · 쓴 것 남음", async ({ page }) => {
  await openAs(page, "owner@test.kr", setup());
  await card(page, "과정").getByRole("button", { name: "+ 과정 추가" }).click();
  const d = page.locator("dialog[open]");
  await d.getByLabel("이름").fill("가상 끊긴 과정");
  const f = await failAction(page, "classSetup", "cut");
  await d.getByRole("button", { name: "저장", exact: true }).click();
  const band = page.locator("#net .net-band");
  await expect(band).toContainText("저장됐는지 알 수 없습니다", { timeout: 15_000 });
  await expect(band, "잃을 글이 있으면 다시 불러오라고 하지 않음").toContainText("쓴 글은 이 화면에 남아 있습니다. 같은 화면의 저장을 다시 눌러 주세요.");
  await expect(band).not.toContainText("저장됐는지 확인하려면");
  await expect(band.getByRole("button", { name: "다시 불러오기" })).toBeVisible();
  f.off();
  await expect(row(page)).toBeHidden();
  await expect(toasts(page)).toHaveCount(0);
  await expect(d.getByLabel("이름")).toHaveValue("가상 끊긴 과정");
  await prPhoto(page, 0, "band-kept"); await prPhoto(page, 0, "band-kept-1280", 1280);
  await shot(page, "창_저장_끊김");
});

test("아무 데도 안 보이는 일은 없음: 창이 곧바로 닫히면 알림으로 · 확인 창 위에서는 알림으로 · 한꺼번에 난 두 실패는 두 줄", async ({ page }) => {
  await openAs(page, "owner@test.kr", setup());
  const add = card(page, "과정").getByRole("button", { name: "+ 과정 추가" });
  await add.click();
  await page.evaluate(() => import("/src/shared/ui/ui.ts").then((u) => { u.toast("가상 실패 하나", "bad"); u.toast("가상 실패 둘", "bad"); }));
  await expect(row(page)).toHaveText("가상 실패 하나\n가상 실패 둘", { useInnerText: true });
  await expect(toasts(page)).toHaveCount(0);
  // 읽을 틈(1초) 뒤에 닫으면 읽은 것으로 친다
  await page.waitForTimeout(1100);
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(toasts(page)).toHaveCount(0);
  // 실패를 알리자마자 창이 닫힘 → 알림으로 옮김
  await page.evaluate(async () => {
    const u = await import("/src/shared/ui/ui.ts"), l = await import("/@id/lit-html");
    const h = u.openDialog("가상 창", () => l.html`<div class="db">가상</div>`, { leave: null });
    u.toast("가상 닫히는 창의 실패", "bad"); h.close();
  });
  await expect(toasts(page)).toHaveText(["가상 닫히는 창의 실패"]);
  await toasts(page).getByRole("button", { name: "알림 닫기" }).click();
  // 확인 창(답하면 곧 닫힘)이 맨 위면 알림 상자에
  await page.evaluate(() => { void import("/src/shared/ui/ui.ts").then((u) => u.ask("가상 확인", "가상 물음")); });
  await expect(page.getByRole("dialog", { name: "가상 확인" })).toBeVisible();
  await bad(page, "가상 확인 창 위의 실패");
  await expect(toasts(page)).toHaveText(["가상 확인 창 위의 실패"]);
  await expect(row(page)).toBeHidden();
});

test("칸을 치는 중에 온 실패는 다음 글자에 곧바로 지워지지 않음(3초쯤 뒤 지움)", async ({ page }) => {
  await openAs(page, "owner@test.kr", setup());
  await card(page, "과정").getByRole("button", { name: "+ 과정 추가" }).click();
  const n = page.locator("dialog[open]").getByLabel("이름");
  await n.fill("가");
  await bad(page, "가상 자동 저장 실패");
  await n.pressSequentially("나다");
  await expect(row(page), "치는 중에도 보임").toBeVisible();
  await expect(row(page), "읽을 틈 뒤에는 지움").toBeHidden({ timeout: 8_000 });
});

test("화면 본문: 같은 글을 이미 보이는 본문 알림이 있으면 오른쪽 아래에 또 띄우지 않음 · 굴려서 안 보이면 띄움", async ({ page }) => {
  await openAs(page, "owner@test.kr", setup());
  await page.locator("main .content").first().evaluate((c) => { const x = document.createElement("div"); x.id = "zz-al"; x.setAttribute("role", "alert"); x.textContent = "가상 본문 안내: 가상 같은 글입니다."; c.prepend(x); });
  await bad(page, "가상 같은 글입니다.");
  await page.waitForTimeout(300);
  await expect(toasts(page)).toHaveCount(0);
  await page.evaluate(() => { const x = document.getElementById("zz-al")!; x.style.cssText = "position:absolute;top:-400px"; });
  await bad(page, "가상 같은 글입니다.");
  await expect(toasts(page)).toHaveText(["가상 같은 글입니다."]);
});

test("성공 알림은 겹쳐 쌓지 않음: 8초 넘게 걸린 저장이 끝나면 화면의 '저장했습니다' 하나만 · 단추가 있는 성공 알림은 남음", async ({ page }) => {
  await openAs(page, "owner@test.kr", setup());
  await page.route(API, async (r) => { if ((r.request().postData() ?? "").includes('"action":"classSetup"')) await new Promise((f) => setTimeout(f, 9_500)); await r.continue(); });
  await card(page, "과정").getByRole("button", { name: "+ 과정 추가" }).click();
  const d = page.locator("dialog[open]");
  await d.getByLabel("이름").fill("가상 늦은 과정");
  await d.getByRole("button", { name: "저장", exact: true }).click();
  await expect(toasts(page).first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(300);
  await expect(toasts(page), "초록 알림 하나").toHaveCount(1);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await page.evaluate(() => import("/src/shared/ui/ui.ts").then((u) => { u.toast("가상 되돌릴 것", "ok", { act: { label: "가상 되돌리기", run: () => {} } }); u.toast("가상 성공 하나", "ok"); u.toast("가상 성공 둘", "ok"); }));
  await expect(toasts(page)).toHaveText([/가상 되돌릴 것/, "가상 성공 둘"]);
});
