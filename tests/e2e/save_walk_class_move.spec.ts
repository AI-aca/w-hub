// 저장 걷기 — 실전특강 반 옮기기 · 휴회(학생·반편성 [반 · 휴회] 창 — classMove · classPauseSet).
//   동작마다: 넣기 → 새로 고침 → 그대로 · 두 창(늦은 쪽은 덮지 않고 안내) · 서버 오류·끊김 때 거짓 성공 없음 + 쓴 것 남음
//   · 서버는 넣었는데 답이 끊긴 뒤 다시 눌러도 두 번 들어가지 않음 · 빠르게 두 번 눌러 한 번.
//   이미 다른 시험이 보는 것: 휴회 넣기·고치기·거두기·복귀 · 겹치는 기간 막힘 · 반 옮기기·바로잡기(class_move_dlg).
//   자료는 모두 지어낸 가상 자료.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { countSent, failAction, lastToast, lostReply, noFalseSaved, secondWindow, sent } from "./save_walk_kit";
import { failShown } from "./toast_kit";

test.describe.configure({ mode: "serial", timeout: 120_000 });
test.beforeAll(resetDb);
const S: J = {};
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const CLS = ["가상걷기1반", "가상걷기2반"], NM = "가상걷기옮김";
const dlg = (page: Page) => page.getByRole("dialog", { name: "반 옮기기 · 휴회" });
const hist = async (rq: APIRequestContext) => await call(rq, "classHistory", { course_id: S.course, student_id: S.stu });
async function openDlg(page: Page, tab: "move" | "pause"): Promise<void> {
  await expect(page.getByRole("button", { name: `반 옮기기·쉬기: ${NM}` })).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: `반 옮기기·쉬기: ${NM}` }).click();
  await expect(dlg(page).getByTestId("move-now")).toBeVisible({ timeout: 45_000 });
  if (tab === "pause") await dlg(page).getByRole("tab", { name: "휴회 · 복귀" }).click();
}
const roster = () => `/#/weiz/class/${S.term}/roster`;

test("준비: 과정 · 학기 · 반 둘 · 학생 하나(1반)(API)", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly')`);
  await call(request, "classSetup", { kind: "course", name: "가상 옮김 걷기" });
  let m = await call(request, "classMeta");
  S.course = m.courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "[시험] 옮김 걷기", starts_on: "2026-03-01", ends_on: "2026-12-31" });
  for (const c of CLS) await call(request, "classSetup", { kind: "class", course_id: S.course, name: c });
  m = await call(request, "classMeta");
  S.term = m.terms[0].id;
  S.cls = CLS.map((c) => (m.classes as J[]).find((x) => x.name === c).id);
  const cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz").id;
  S.stu = (await call(request, "studentSave", { name: NM, center_id: cid, school_name: "가상중" })).id;
  await call(request, "rosterAdd", { course_id: S.course, student_ids: [S.stu] });
  const r = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === S.stu);
  await call(request, "rosterSave", { course_id: S.course, student_id: S.stu, ver: r.ver, class_id: S.cls[0] });
});

test("휴회 넣기: 서버 오류·끊김이면 창과 쓴 날이 남고 '넣었습니다' 없음 → 답이 끊긴 뒤 다시 눌러도 휴회 하나 · 새로 고쳐도 그대로", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", roster());
  await openDlg(page, "pause");
  const d = dlg(page);
  await d.getByLabel("휴회 시작 날").fill("2026-05-02");
  await d.getByLabel("휴회 복귀 날").fill("2026-05-16");
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "classPauseSet", how);
    await d.getByRole("button", { name: "휴회 넣기" }).click();
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    await noFalseSaved(page, /휴회를 넣었습니다/);
    await expect(d.getByLabel("휴회 시작 날"), `${how}: 쓴 날 남음`).toHaveValue("2026-05-02");
    await expect(d.getByRole("button", { name: "휴회 넣기" }), `${how}: 다시 누를 수 있음`).toBeEnabled();
    f.off();
  }
  expect((await hist(request)).periods).toHaveLength(0);
  const lost = await lostReply(page, "classPauseSet");
  await d.getByRole("button", { name: "휴회 넣기" }).click();
  await expect.poll(() => lost.n, { timeout: 90_000 }).toBe(1);
  await noFalseSaved(page, /휴회를 넣었습니다/);
  await expect(d.getByRole("button", { name: "휴회 넣기" })).toBeEnabled({ timeout: 15_000 });
  await d.getByRole("button", { name: "휴회 넣기" }).click();
  await expect(d.getByTestId("pause-row"), "다시 눌러도 휴회 하나").toHaveCount(1, { timeout: 15_000 });
  S.pauseRetryToast = await failShown(page).or(page.locator("#toasts .toast")).last().innerText();
  console.log(`[답 끊긴 뒤 다시 휴회 넣기] 알림: ${S.pauseRetryToast}`);
  expect((await hist(request)).periods, "서버도 하나").toHaveLength(1);
  await page.reload();
  await openDlg(page, "pause");
  await expect(dlg(page).getByTestId("pause-row"), "새로 고쳐도 그대로").toHaveCount(1);
});

test("반 옮기기: 서버 오류·끊김이면 창 남음 · 거짓 성공 없음 → [옮기기] 두 번 = 한 번 · 새로 고쳐도 2반", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", roster());
  await openDlg(page, "move");
  const d = dlg(page);
  await d.getByLabel("옮길 반").selectOption(String(S.cls[1]));
  await d.getByRole("radiogroup", { name: "까닭" }).getByLabel("승급").check();
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "classMove", how);
    await d.getByRole("button", { name: "옮기기", exact: true }).click();
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    await noFalseSaved(page, /옮겼습니다/);
    await expect(d, `${how}: 창 남음`).toBeVisible();
    await expect(d.getByLabel("옮길 반"), `${how}: 고른 반 남음`).toHaveValue(String(S.cls[1]));
    f.off();
  }
  expect((await hist(request)).class_id).toBe(S.cls[0]);
  const n = countSent(page, "classMove");
  await d.getByRole("button", { name: "옮기기", exact: true }).dblclick();
  await expect(lastToast(page)).toContainText("옮겼습니다");
  await page.waitForTimeout(500);
  expect(n.n, "보냄 한 번").toBe(1);
  expect((await hist(request)).class_id).toBe(S.cls[1]);
  await page.reload();
  await expect(page.getByRole("button", { name: `반 옮기기·쉬기: ${NM}` })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("combobox", { name: `${NM} 반` }), "새로 고쳐도 2반").toHaveValue(String(S.cls[1]), { timeout: 20_000 });
});

test("두 창: 한 창이 반을 옮긴 뒤 다른 창(옮기기 전 화면)이 휴회를 넣으면 넣지 않고 '그사이 다른 분이' 안내", async ({ page, browser, request }) => {
  await openAs(page, "owner@test.kr", roster());
  const b = await secondWindow(browser, "owner@test.kr", roster());
  await openDlg(page, "move");
  await openDlg(b, "pause");
  await dlg(page).getByLabel("옮길 반").selectOption(String(S.cls[0]));
  await dlg(page).getByRole("radiogroup", { name: "까닭" }).getByLabel("하락").check();
  await sent(page, "classMove", () => dlg(page).getByRole("button", { name: "옮기기", exact: true }).click());
  await expect(lastToast(page)).toContainText("옮겼습니다");
  const db = dlg(b);
  await db.getByLabel("휴회 시작 날").fill("2026-06-06");
  await sent(b, "classPauseSet", () => db.getByRole("button", { name: "휴회 넣기" }).click());
  await expect(failShown(b).last(), "늦은 창: 안내").toContainText("그사이 다른 분이");
  await noFalseSaved(b, /휴회를 넣었습니다/);
  const h = await hist(request);
  expect([h.class_id, h.periods.length], "서버 = 옮긴 반 · 휴회는 앞의 하나만").toEqual([S.cls[0], 1]);
  await b.context().close();
});

test("끝: 시험 DB 영역 다시 끄기", () => {
  sql(`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area in ('class', 'scores_weekly')`);
});
