// 저장 걷기 — 입시 지우기(작업공간 A): 첨삭(admAnnotDelete) · 자소서 AI 결과 초기화(admEssayAiReset) · 학교별 자소서 문항(admEssaySchoolDelete) · 모의면접 날짜(admMockDayDelete).
//   동작마다: 확인 창 · 서버 오류·끊김이면 그대로 + 거짓 성공 없음 · 두 창(그사이 다른 분이 고쳤으면 말없이 지우지 않음) · 새로 고쳐도 그대로.
//   이미 다른 시험이 보는 것: 입학요강 올리기 다시 보내기(admission_sci N7). 자료는 모두 지어낸 가상 자료. 입시 영역은 이 시험 DB 에서만 켠다. AI 는 부르지 않는다.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { between, failAction, lastToast, noFalseSaved, sent, shot, shotNames } from "./save_walk_kit";
import { testDb } from "./test_db";
import { API } from "./urls";

test.describe.configure({ mode: "serial", timeout: 120_000 });
test.beforeAll(resetDb);
const db = testDb();
test.afterAll(() => db.end());
const S: J = {};
const SCH = "가상지움과고", Q1 = "가상 동기", TXT = "가상 학생이 쓴 지어낸 자기소개서입니다. 탐구를 좋아해서 가상 실험을 했습니다.";
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const essay = () => `/#/weiz/essay/${S.sid}/${S.tid}`;
/** 확인 창까지 누르기 → 실패 두 가지: 성공 알림 없음 */
async function fails(page: Page, action: string, press: () => Promise<void>, ok: RegExp) {
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, action, how);
    await press();
    await expect.poll(() => f.hit.length, `${how}: 보냄`).toBeGreaterThan(0);
    f.off();
    await noFalseSaved(page, ok);
  }
}

test("준비: 입시 영역 켜기 · 가상 학생 셋 · 문항 · 글 · 첨삭 · AI 결과 · 모의면접 날짜(API · 시험 DB)", async ({ request }) => {
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", `update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`], { stdio: "inherit" });
  shotNames();
  S.owner = await token(request, "owner@test.kr", "원장");
  const cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz").id;
  for (const [k, n] of [["sid", "가상지움갑"], ["sid2", "가상지움을"], ["sid3", "가상지움병"]] as const) {
    S[k] = (await call(request, "studentSave", { name: n, center_id: cid, school_name: "가상중학교" })).id;
    await call(request, "studentTrackSave", { student_id: S[k], school_year: 2028 });
  }
  await call(request, "admEssaySchoolSave", { school_name: SCH, school_year: null, include_spaces: true, questions: [{ label: Q1, content: "가상 지원 동기를 쓰세요.", limit_chars: 300, details: [] }] });
  S.tid = ((await call(request, "admList")).rows as J[]).find((r) => r.student_id === S.sid).track_id;
  await call(request, "admProfileSave", { track_id: S.tid, ver: 0, target_school: SCH });
  const g = await call(request, "admEssayGet", { track_id: S.tid });
  await call(request, "admEssaySave", { track_id: S.tid, base: g.base, items: [{ school: SCH, label: Q1, content: TXT }] });
  await call(request, "admAnnotSave", { track_id: S.tid, school: SCH, label: Q1, quote: "탐구를 좋아해서", occurrence: 0, color: "red", memo: "가상 첨삭 하나" });
  await db`insert into admission.ai_results (track_id, kind, school_name, question_label, body, model) values (${S.tid}, 'help', ${SCH}, ${Q1}, '가상 AI 결과 하나', 'test-model')`;
  await call(request, "admMockDaySave", { school_year: 2028, kind: "gifted", day_date: "2027-07-10", category: "", start_time: "09:00", end_time: "10:00", slot_minutes: 30, breaks: [], interviewers: ["면접관 1"] });
});

test("첨삭 삭제: 묻기 · 서버 오류·끊김이면 남음 · 그사이 다른 창이 고친 첨삭이면 지우지 않고 새로 받아 보임 → 삭제 · 새로 고쳐도 없음", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", essay());
  const tab = () => page.getByRole("tab", { name: /문장 표시/ }).click();
  await tab();
  const card = page.locator(".ps-side"), del = card.getByRole("button", { name: "삭제", exact: true }), ask = dlg(page, "첨삭 삭제"), yes = ask.getByRole("button", { name: "삭제", exact: true });
  const press = async () => { await del.click(); await yes.click(); };
  await expect(card).toContainText("가상 첨삭 하나");
  await fails(page, "admAnnotDelete", press, /삭제했습니다/);
  await expect(del).toBeEnabled({ timeout: 15_000 });
  const a = (await call(request, "admEssayGet", { track_id: S.tid })).annotations[0];
  await call(request, "admAnnotSave", { track_id: S.tid, id: a.id, base_at: a.base_at, color: a.color, memo: "다른 창이 고친 첨삭" });
  await sent(page, "admAnnotDelete", press);
  await noFalseSaved(page, /삭제했습니다/);
  await expect(card, "지금 첨삭을 받아 보임").toContainText("다른 창이 고친 첨삭", { timeout: 15_000 });
  await press();
  await expect(lastToast(page)).toContainText("첨삭을 삭제했습니다", { timeout: 15_000 });
  await page.reload();
  await tab();
  await expect(page.locator(".ps-side")).toBeVisible({ timeout: 45_000 });
  await expect(page.locator(".ps-side"), "새로 고쳐도 없음").not.toContainText("다른 창이 고친 첨삭");
  expect((await call(request, "admEssayGet", { track_id: S.tid })).annotations).toEqual([]);
});

test("자소서 AI 결과 초기화: 묻기 · 서버 오류·끊김이면 남음 · 그사이 새 결과가 나왔으면 지우지 않고 보임 → 초기화 · 새로 고쳐도 없음", async ({ page }) => {
  await openAs(page, "owner@test.kr", essay());
  const tab = () => page.getByRole("tab", { name: /AI 의견/ }).click();
  await tab();
  const card = page.locator(".ps-side"), del = card.getByRole("button", { name: "결과 삭제", exact: true }), ask = dlg(page, "AI 의견 받기 결과 삭제"), yes = ask.getByRole("button", { name: "삭제", exact: true });
  const press = async () => { await expect(del).toBeEnabled({ timeout: 15_000 }); await del.click(); await yes.click(); };
  const n = async () => (await db`select 1 from admission.ai_results where track_id = ${S.tid}`).length;
  await expect(card).toContainText("가상 AI 결과 하나");
  await fails(page, "admEssayAiReset", press, /삭제했습니다/);
  expect(await n(), "실패하는 동안 그대로").toBe(1);
  await db`insert into admission.ai_results (track_id, kind, school_name, question_label, body, model, created_at) values (${S.tid}, 'help', ${SCH}, ${Q1}, '가상 AI 결과 둘', 'test-model', now() + interval '1 minute')`;
  await press();
  await expect(card, "새 결과를 보임").toContainText("가상 AI 결과 둘", { timeout: 15_000 });
  await noFalseSaved(page, /^삭제했습니다/);
  expect(await n(), "못 본 결과가 있으면 지우지 않음").toBe(2);
  // 다시 받은 뒤 지우기가 닿기 직전에 새 결과 → 서버가 지우지 않음
  await between(page, "admEssayAiReset", () => db`insert into admission.ai_results (track_id, kind, school_name, question_label, body, model, created_at) values (${S.tid}, 'help', ${SCH}, ${Q1}, '가상 AI 결과 셋', 'test-model', now() + interval '2 minutes')`);
  await press();
  await expect(card, "틈에 나온 결과를 보임").toContainText("가상 AI 결과 셋", { timeout: 15_000 });
  await noFalseSaved(page, /^삭제했습니다/);
  expect(await n(), "틈에 나온 결과가 있으면 지우지 않음").toBe(3);
  await press();
  await expect(lastToast(page)).toContainText("삭제했습니다", { timeout: 15_000 });
  expect(await n()).toBe(0);
  await page.reload();
  await tab();
  await expect(page.locator(".ps-side"), "새로 고쳐도 없음").toContainText("아직 받은 결과가 없습니다", { timeout: 45_000 });
});

test("학교별 자소서 문항 삭제: 묻기 · 서버 오류·끊김이면 남음 · 그사이 다른 창이 고쳤으면 지우지 않음 → 새로 고치지 않아도 다시 누르면 삭제 · 새로 고쳐도 없음", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", "/#/weiz/essay/settings");
  const del = page.getByRole("button", { name: `${SCH} 기본 삭제` }), ask = dlg(page, "문항 삭제"), yes = ask.getByRole("button", { name: "삭제", exact: true });
  const press = async () => { await expect(del).toBeEnabled({ timeout: 15_000 }); await del.click(); await yes.click(); };
  const mine = async () => ((await call(request, "admSciSettings")).schools as J[]).find((x) => x.school_name === SCH);
  await expect(del).toBeVisible({ timeout: 15_000 });
  await fails(page, "admEssaySchoolDelete", press, /삭제했습니다/);
  const s = (await mine())!;
  await call(request, "admEssaySchoolSave", { id: s.id, ver: s.ver, school_name: SCH, school_year: null, include_spaces: false, questions: s.questions });
  await sent(page, "admEssaySchoolDelete", press);
  await noFalseSaved(page, /^삭제했습니다/);
  expect(await mine(), "못 본 고침이 있으면 지우지 않음").toBeTruthy();
  await expect(page.locator("tr", { has: del }), "지금 값을 받아 보임").toContainText("제외", { timeout: 15_000 });
  await press();
  await expect(lastToast(page)).toContainText("삭제했습니다", { timeout: 15_000 });
  expect(await mine()).toBeUndefined();
  await page.reload();
  await expect(page.getByRole("heading", { name: "자소서 설정" })).toBeVisible({ timeout: 45_000 });
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 45_000 });
  await expect(del, "새로 고쳐도 없음").toHaveCount(0);
});

test("모의면접 날짜 삭제: 묻기(배정 칸 수) · 서버 오류·끊김이면 남음 · 그사이 배정이 늘었으면 지우지 않고 새 수로 다시 묻기 · 새로 고쳐도 없음", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", "/#/weiz/interview/mock?kind=gifted");
  const ask = dlg(page, "모의면접 날짜 삭제"), yes = ask.getByRole("button", { name: "삭제", exact: true });
  const open = async () => { const b = page.locator('[data-act="mock-day-edit"]'); await expect(b).toBeEnabled({ timeout: 15_000 }); await b.click(); await page.locator('[data-act="mock-day-delete"]').click(); };
  const n = async () => (await db`select 1 from admission.mock_interview_days where day_date = '2027-07-10'`).length;
  await fails(page, "admMockDayDelete", async () => { await open(); await yes.click(); }, /삭제했습니다/);
  expect(await n()).toBe(1);
  await page.reload(); // 앞의 서버 오류 · 끊김이 남긴 알림 · 실패 띠를 비우고 막힌 삭제만 본다
  await open();
  await expect(ask).not.toContainText("함께 삭제됩니다");
  const d = (await call(request, "admMockGet", { school_year: 2028, kind: "gifted" })).days[0];
  await call(request, "admMockSlotSave", { day_id: d.id, slot_time: "09:00", interviewer: "면접관 1", slot_id: "", ver: 0, student_id: S.sid2 }); // 묻는 사이 다른 창이 학생을 배정
  await yes.click();
  await expect(ask, "새 수로 다시 물음").toContainText("학생 1명의 자리도 함께 삭제됩니다", { timeout: 15_000 });
  expect(await n(), "아직 지우지 않음").toBe(1);
  await ask.getByRole("button", { name: "취소" }).click();
  await expect(page.getByLabel(/ 09:00 면접관 1 학생$/), "새 배정이 보임").not.toHaveValue("", { timeout: 15_000 });
  // 칸 수는 같은데 학생만 바뀜 → 다시 물음
  const slot = async () => ((await call(request, "admMockGet", { school_year: 2028, kind: "gifted" })).slots as J[])[0];
  const put = async (student_id: string) => { const s = await slot(); await call(request, "admMockSlotSave", { day_id: d.id, slot_time: "09:00", interviewer: "면접관 1", slot_id: s.id, ver: s.ver, student_id }); };
  await open();
  await put(S.sid3);
  await yes.click();
  await expect(ask).toContainText("그사이 다른 분이 잡힌 학생을 바꿨습니다", { timeout: 15_000 });
  // 다시 받은 뒤 지우기가 서버에 닿기 전에 또 바뀜(화면이 못 막는 틈) → 서버가 지우지 않음
  await page.route(API, async (r) => { if ((r.request().postData() ?? "").includes('"action":"admMockDayDelete"')) await put(S.sid2); await r.fallback(); });
  await sent(page, "admMockDayDelete", () => yes.click());
  await noFalseSaved(page, /삭제했습니다/);
  await expect(page.locator("#toasts .toast.bad").filter({ hasText: "학생 배정을 바꿔 삭제하지 않았습니다" })).toBeVisible({ timeout: 15_000 });
  expect(await n(), "서버가 막음").toBe(1);
  await expect(page.getByLabel(/ 09:00 면접관 1 학생$/)).toBeEnabled({ timeout: 15_000 }); // 다시 받기까지 끝난 뒤
  await expect(page.locator(".hsave .savest").filter({ hasText: "저장 안 됨" }), "저장할 것이 없으므로 '저장 안 됨'이 남지 않음").toHaveCount(0);
  await page.waitForTimeout(600); // 맨 위 실패 띠는 0.3초 뒤에 뜬다
  await expect(page.locator("#toasts .toast.bad:not(.out)"), "알림 하나").toHaveCount(1);
  await expect(page.locator(".net-band:visible"), "실패 띠 없음").toHaveCount(0);
  await shot(page, "막힘_모의면접날짜삭제");
  await page.unrouteAll({ behavior: "wait" });
  const who = page.getByLabel(/ 09:00 면접관 1 학생$/);
  await expect(who, "새로 받은 배정이 보임").toHaveValue(String(S.sid2), { timeout: 15_000 });
  await open(); await yes.click();
  await expect.poll(n, { timeout: 15_000 }).toBe(0);
  await page.reload();
  await expect(page.locator(".content"), "새로 고쳐도 없음").toContainText("모의면접 날짜가 없습니다", { timeout: 45_000 });
});

test("끝: 시험 DB 영역 다시 끄기", async () => {
  await db`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'admission'`;
});
