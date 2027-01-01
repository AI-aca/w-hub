// 막힌 저장의 붉은 알림이, 같은 것을 다시 저장해 되면 걷히는가 — 실전특강 세 자리와 [메뉴 켜기·끄기]를 화면에서 끝까지 눌러 봄(글과 대상 칸만 보는 시험은 toast_done_class.spec.ts).
//   자리마다: 다른 분이 먼저 바꿔 막힘 → 붉은 알림 → 다른 학생(메뉴)의 저장이 돼도 그대로 → 같은 것을 다시 저장하면 걷힘. 자료는 모두 가상.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API } from "./urls";

test.describe.configure({ mode: "default", timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const S: J = {}, LOAD = { timeout: 30_000 }, shot = shooter("toast_done_class"), A = "가상알림가", B = "가상알림나";
const day = (n: number) => new Date(Date.now() + 9 * 3600_000 + n * 864e5).toISOString().slice(0, 10);
let call: (action: string, body?: J) => Promise<J>;
const url = (p: string) => `/#/weiz/class/${S.term}/${p}`;
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const bad = (page: Page, text: string) => page.locator("#toasts > .toast.bad:not(.out)", { hasText: text });
const good = (page: Page, text: string | RegExp) => expect(page.locator("#toasts > .toast:not(.bad)", { hasText: text }).first()).toBeVisible(LOAD);
const enr = async (id: string) => ((await call("rosterList", { course_id: S.course })).rows as J[]).find((r) => r.student_id === id)!;
const pause = async (id: string, paused: boolean, on_date: string) => call("classPause", { course_id: S.course, student_id: id, paused, on_date, from_ver: (await enr(id)).ver });

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(120_000);
  await resetDb();
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", "update core.workspace_areas set ready = true where area in ('class', 'scores_weekly')"], { stdio: "inherit" });
  const rq = await playwright.request.newContext(), tk = await token(rq, "owner@test.kr", "원장");
  call = (a, b = {}) => apiCall(rq, a, b, tk, "weiz");
  await call("classSetup", { kind: "course", name: "가상 알림 과정" });
  S.course = (await call("classMeta")).courses[0].id;
  for (const [name, a, b] of [["가상 이번학기", day(-60), day(20)], ["가상 다음학기", day(30), day(90)]]) await call("classSetup", { kind: "term", course_id: S.course, name, starts_on: a, ends_on: b });
  for (const name of ["가상가반", "가상나반"]) await call("classSetup", { kind: "class", course_id: S.course, name });
  const m = await call("classMeta"), T = (n: string) => (m.terms as J[]).find((x) => x.name === n)!.id;
  S.term = T("가상 이번학기"); S.next = T("가상 다음학기"); S.cls = (m.classes as J[]).map((x) => x.id);
  for (const n of [A, B]) {
    S[n] = (await call("studentSave", { name: n })).id;
    await call("rosterAdd", { course_id: S.course, student_ids: [S[n]] });
    await call("rosterSave", { course_id: S.course, student_id: S[n], field: "class_id", value: S.cls[0] });
  }
});

test("그만둠: 막힌 알림이 다른 학생을 저장해도 남고, 같은 학생을 날짜를 고쳐 다시 저장하면 걷힘", async ({ page }) => {
  const MSG = "그사이 다른 분이 이 학생의 수강 상태를 바꿨습니다.";
  const btn = (who: string, what: string) => page.locator("main").getByRole("button", { name: `${who} ${what}`, exact: true });
  await openAs(page, "owner@test.kr", url("roster"), 45_000);
  await page.getByLabel("그만둔 학생도 보기").check(LOAD);
  await btn(A, "그만둠").click(LOAD);
  await call("rosterSave", { course_id: S.course, student_id: S[A], field: "status", value: "left", status_on: day(-1) });
  await dlg(page, "그만둠").getByRole("button", { name: "그만둠", exact: true }).click();
  await expect(bad(page, MSG)).toHaveCount(1, LOAD);
  await shot(page, "그만둠_1_막힘");
  await btn(B, "그만둠").click(LOAD);
  await dlg(page, "그만둠").getByLabel("그만둔 날").fill(day(-3));
  await dlg(page, "그만둠").getByRole("button", { name: "그만둠", exact: true }).click();
  await good(page, B);
  await expect(bad(page, MSG), "다른 학생의 저장으로는 걷히지 않음").toHaveCount(1);
  await btn(A, "그만둔 날 고치기").click(LOAD);
  await dlg(page, "그만둔 날 고치기").getByLabel("그만둔 날").fill(day(-5));
  await dlg(page, "그만둔 날 고치기").getByRole("button", { name: "저장", exact: true }).click();
  await expect(bad(page, MSG), "같은 학생을 다시 저장해 됨").toHaveCount(0, LOAD);
  expect((await enr(S[A])).left_on).toBe(day(-5));
  await shot(page, "그만둠_2_다시저장");
  for (const n of [A, B]) await call("rosterSave", { course_id: S.course, student_id: S[n], field: "status", value: "active", status_on: (await enr(S[n])).left_on });
});

test("휴회 고치기: 창이 열려 있으면 창 안의 붉은 줄, 기다리지 않고 닫았으면 오른쪽 아래 붉은 알림 — 둘 다 그 휴회를 값을 고쳐 다시 저장하면 걷힘", async ({ page }) => {
  const MSG = "그사이 다른 분이 이 학생의 반이나 휴회를 바꿨습니다.", d = page.getByRole("dialog", { name: /반 옮기기/ }), ed = d.getByTestId("pause-edit"), line = d.getByRole("alert").filter({ hasText: MSG });
  await pause(S[A], true, day(-20)); await pause(S[A], false, day(-10));
  const other = async (to: number) => { const r = await enr(S[A]); await call("rosterSave", { course_id: S.course, student_id: S[A], ver: r.ver, class_id: S.cls[to] }); }; // 다른 분이 그사이 반을 바꿈
  const open = async () => { await page.getByRole("button", { name: new RegExp(`반 옮기기·쉬기: ${A}`) }).click(LOAD); await d.getByRole("tab", { name: "휴회 · 복귀" }).click(LOAD); };
  const edit = async (note: string) => { await d.getByRole("button", { name: `${day(-20)} 휴회 고치기` }).click(LOAD); await d.getByLabel("고칠 휴회 메모").fill(note); };
  const save = () => ed.getByRole("button", { name: "저장", exact: true }).click();
  await openAs(page, "owner@test.kr", url("roster"), 45_000);
  await open(); await edit("가상 메모 하나"); await other(1); await save();
  await expect(line).toBeVisible(LOAD); await expect(bad(page, MSG), "창 안에 보였으면 오른쪽 아래에는 없음").toHaveCount(0);
  await shot(page, "휴회_1_창안_막힘");
  await d.getByLabel("고칠 휴회 메모").fill("가상 메모 둘"); await save();
  await expect(d.getByTestId("pause-row")).toContainText("가상 메모 둘", LOAD); await expect(line).toHaveCount(0);
  let free!: () => void, got!: () => void, once = true;
  const go = new Promise<void>((f) => { free = f; }), sent = new Promise<void>((f) => { got = f; });
  await page.route(API, async (r) => { if (!once || !(r.request().postData() ?? "").includes('"action":"classPauseSet"')) return r.fallback(); once = false; got(); await go; return r.continue(); });
  await edit("가상 메모 셋"); await save(); await sent;
  await d.getByRole("button", { name: "닫기", exact: true }).last().click();
  await dlg(page, "닫을까요?").getByRole("button", { name: "닫기", exact: true }).last().click(LOAD); await expect(d).toHaveCount(0);
  await other(0); free();
  await expect(bad(page, MSG)).toHaveCount(1, LOAD);
  await shot(page, "휴회_2_닫은뒤_막힘");
  await open(); await edit("가상 메모 넷"); await save();
  await expect(d.getByTestId("pause-row")).toContainText("가상 메모 넷", LOAD);
  await expect(bad(page, MSG)).toHaveCount(0, LOAD);
  await shot(page, "휴회_3_다시저장");
});

test("새 학기 반 임시 저장: 기다리지 않고 떠난 뒤 막힌 알림이, 돌아와 같은 배정을 다시 저장하면 걷힘", async ({ page }) => {
  const MSG = "다른 분이 먼저 저장해 새 학기 반 배정이 저장되지 않았습니다.", pick = page.getByLabel(`${A} 새 학기 반`);
  await openAs(page, "owner@test.kr", url(`roster/next/${S.next}`), 60_000);
  await pick.selectOption(String(S.cls[0]), LOAD);
  let free!: () => void, got!: () => void;
  const go = new Promise<void>((f) => { free = f; }), sent = new Promise<void>((f) => { got = f; });
  let once = true;
  await page.route(API, async (r) => { // 첫 저장의 답만 '다른 분이 먼저 저장함'으로
    if (!once || !(r.request().postData() ?? "").includes(`"action":"nextPlace"`)) return r.fallback();
    once = false; got(); await go;
    return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, conflict: true }) });
  });
  await page.getByRole("button", { name: "임시 저장 (1명)" }).click(LOAD); await sent;
  await page.getByLabel("실전특강 화면").getByRole("link", { name: "시간표" }).first().click();
  await dlg(page, "화면을 옮길까요?").getByRole("button", { name: "그래도 옮기기" }).click(LOAD);
  await expect(page).not.toHaveURL(/roster\/next/, LOAD);
  free();
  await expect(bad(page, MSG)).toHaveCount(1, LOAD);
  await shot(page, "새학기_1_막힘");
  await page.evaluate((h) => { location.hash = h; }, url(`roster/next/${S.next}`).slice(2));
  await pick.selectOption(String(S.cls[0]), LOAD);
  await expect(bad(page, MSG), "돌아와도 아직 남아 있음").toHaveCount(1);
  await page.getByRole("button", { name: "임시 저장 (1명)" }).click(LOAD);
  await expect(bad(page, MSG)).toHaveCount(0, LOAD);
  await shot(page, "새학기_2_다시저장");
});

test("메뉴 켜기·끄기: 막힌 알림이 다른 메뉴를 바꿔도 남고, 그 메뉴를 다시 누르면 걷힘", async ({ page }) => {
  const MSG = "다른 창에서 먼저 바꿨습니다.";
  const row = (name: RegExp) => page.locator(".area-card").first().locator("tbody tr").filter({ has: page.locator("td", { hasText: name }) });
  const ONE = /^실전특강 · 수업$/, TWO = /^실전특강 · 점수$/;
  const open = async (name: RegExp, on: boolean) => { await row(name).getByRole("button", { name: on ? /이 메뉴 켜기$/ : /이 메뉴 끄기$/ }).click(LOAD); return dlg(page, on ? "이 메뉴를 켤까요?" : "이 메뉴를 끌까요?").getByRole("button", { name: on ? "이 메뉴 켜기" : "이 메뉴 끄기", exact: true }); };
  await openAs(page, "owner@test.kr", "/#/weiz/admin/areas", 45_000);
  const ok1 = await open(ONE, false);
  await call("areaReadySet", { workspace_id: "weiz", area: "class", ready: false, from: true }); // 다른 창이 먼저 끔
  await ok1.click();
  await expect(bad(page, MSG)).toHaveCount(1, LOAD);
  await shot(page, "메뉴_1_막힘");
  await (await open(TWO, false)).click();
  await good(page, "메뉴를 껐습니다");
  await expect(bad(page, MSG), "다른 메뉴를 바꾼 것으로는 걷히지 않음").toHaveCount(1);
  await (await open(ONE, true)).click();
  await good(page, "메뉴를 켰습니다");
  await expect(bad(page, MSG), "그 메뉴를 다시 눌러 됨").toHaveCount(0, LOAD);
  await shot(page, "메뉴_2_다시누름");
});
