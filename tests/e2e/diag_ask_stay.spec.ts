// 단추를 누르고 답을 기다리는 사이 다른 화면으로 옮겼을 때(할 일 142번): 온라인 진단 · 일일보고 · 주간 기록. 자료는 모두 지어낸 가상 자료.
//   ① 보기만 하는 창과 하려던 일을 묻는 창은 옮겨 간 화면 위에 뜨지 않는다  ② 칸에 넣은 것을 저장하다가 묻는 것은 그대로 묻는다("옮겨도 저장은 끝까지 됩니다"라고 했으므로 — 막으면 넣은 것이 버려진다)
import { execFileSync } from "node:child_process";
import { expect, type Page, test } from "@playwright/test";
import { type Call, caller, day, seedCourse, WS as A } from "./class_walk_kit";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagIssue, diagPaper, diagTake, examCall, WS as B } from "./diag_kit";
import { resetDb } from "./fixtures";
import { holdNext } from "./hold_kit";
import { SHEET_RULES } from "./sheet_rules";
import { testDb } from "./test_db";
import { API } from "./urls";

test.describe.configure({ mode: "default", timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 20_000 });
const LOAD = { timeout: 30_000 }, OWNER = "owner@test.kr", TOLD = "화면을 옮기셔서 묻지 않았습니다", S: J = {}, shot = shooter("diag_ask_stay"), db = testDb();
let di: Call, wk: Call;
test.beforeAll(async ({ playwright }) => {
  test.setTimeout(120_000); resetDb(); wk = await caller(playwright); const rq = await playwright.request.newContext(); S.T = await diagAccounts(rq, "as");
  di = (a, b = {}) => apiCall(rq, a, b, S.T.owner, B); S.p = await diagPaper(rq, S.T.owner, "가상 묻는시험", 40);
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", `update core.workspace_areas set ready = true where area = 'daily' and workspace_id = '${B}'`], { stdio: "inherit" });
  await di("diagClassesSave", { grade: "중2", stamp: "0", rows: [{ name: "가상갑반", is_below: false }] });
  await diagTake(rq, S.T.de, S.p.pid, "가상하늘", { [S.p.q[0]]: "1" }, "가상갑반");
  const c = await diagIssue(rq, S.T.de, S.p.pid, "가상푸는중"); expect((await examCall(rq, "diagStart", { code: c.code, name: "가상푸는중" })).ok).toBe(true);
  S.w = await seedCourse(wk, { name: "가상 묻는과정", term: [day(-60), day(60)], classes: ["가상가반"], subjects: [["가상기하", "수학"]], students: [["가상하나", "가상가반"], ["가상두리", "가상가반"]] });
  await wk("rulesSave", { course_id: S.w.course, term_id: S.w.term, ...SHEET_RULES });
  await wk("sessionSave", { term_id: S.w.term, on_date: day(-3), start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [{ class_id: S.w.cls.가상가반, subject_id: S.w.sub.가상기하 }] });
});
test.afterAll(() => db.end());

const box = (p: Page, id: string) => p.getByTestId(id), dlg = (p: Page, name: string) => p.getByRole("dialog", { name }), said = (p: Page) => p.locator("#toasts");
const open = (p: Page, at: string) => openAs(p, OWNER, `/#/${B}/${at}`, 45_000);
const leave = (p: Page, ws = B) => p.evaluate((h) => { location.hash = h; }, `#/${ws}/students`), there = (p: Page) => expect(p.locator("nav.menu a.on").filter({ hasText: "학생" })).toHaveCount(1, LOAD);
const both = async (p: Page, name: string) => { await shot(p, name); await p.setViewportSize({ width: 1280, height: 800 }); await shot(p, `${name}_1280`); await p.setViewportSize({ width: 1707, height: 897 }); };
/** 옮긴 뒤 답이 와도 창이 없음. told = 하지 않았다는 알림이 있는가 */
const quiet = async (p: Page, told: boolean) => { await p.waitForTimeout(1500); await expect(p.locator("dialog[open]")).toHaveCount(0); if (told) await expect(said(p)).toContainText(TOLD); else await expect(said(p)).not.toContainText(TOLD); await there(p); };
/** 저장 중인 창에서 옮기기: "옮겨도 저장은 끝까지 됩니다" */
const moveOn = async (p: Page, ws = B) => { await leave(p, ws); const d = dlg(p, "화면을 옮길까요?"); await expect(d).toContainText("옮겨도 저장은 끝까지 됩니다", LOAD); await d.getByRole("button", { name: "옮기기", exact: true }).click(); await there(p); };
const row = (name: string) => di("diagAttempts", { paper_id: S.p.pid }).then((r) => (r.rows as J[]).filter((x) => x.taker_name === name));

test("① 채점 창: 답을 기다리는 사이 옮기면 뜨지 않음. 옮기지 않으면 뜸", async ({ page: p }) => {
  await open(p, `diag/grading?p=${S.p.pid}`); const b = p.getByRole("button", { name: "가상하늘 채점하기" }), h = await holdNext(p, "diagGradeGet"); await b.click(LOAD); await expect.poll(h.held, LOAD).toBe(true);
  await leave(p); await there(p); h.free(); await quiet(p, false); await p.unrouteAll({ behavior: "ignoreErrors" });
  await p.goBack(); const g = await holdNext(p, "diagGradeGet"); await b.click(LOAD); await expect.poll(g.held, LOAD).toBe(true); await p.waitForTimeout(600); g.free(); await expect(box(p, "diag-grade-dlg")).toBeVisible(LOAD);
});
test("① 다시 채점 창: 답을 기다리는 사이 옮기면 뜨지 않음. 옮기지 않으면 뜸", async ({ page: p }) => {
  await open(p, `diag/grading?p=${S.p.pid}`); const h = await holdNext(p, "diagRegrade"); await box(p, "diag-regrade-open").click(LOAD); await expect.poll(h.held, LOAD).toBe(true);
  await leave(p); await there(p); h.free(); await quiet(p, false); await p.unrouteAll({ behavior: "ignoreErrors" });
  await p.goBack(); await box(p, "diag-regrade-open").click(LOAD); await expect(dlg(p, "다시 채점")).toBeVisible(LOAD);
});
test("① 응시의 배정 반 창(학급 이름을 고쳐 저장): 고친 것을 버리고 옮기면 묻지 않고 알림, 학급 이름은 그대로. 옮기지 않으면 물음", async ({ page: p }) => {
  const names = async () => ((await di("diagClasses")).grades as J[]).find((x) => x.grade === "중2")!.rows.map((x: J) => x.name), name = p.getByLabel("1번째 학급 이름"), d = dlg(p, "응시의 배정 반");
  const go = async () => { await expect(name).toHaveValue("가상갑반", LOAD); await name.fill("가상을반"); const h = await holdNext(p, "diagClassesSave"); await box(p, "diag-classes-save").click(); const y = dlg(p, "학급 목록 바꾸기"); await y.getByRole("button", { name: "저장" }).click(LOAD); await expect.poll(h.held, LOAD).toBe(true); return h; };
  await open(p, "diag/settings"); const h = await go(); await leave(p); await dlg(p, "화면을 옮길까요?").getByRole("button", { name: "버리고 옮기기" }).click(LOAD); await there(p); h.free(); await quiet(p, true); expect(await names()).toEqual(["가상갑반"]); await both(p, "1_배정반_옮김");
  await p.unrouteAll({ behavior: "ignoreErrors" }); await p.goBack(); const g = await go(); g.free(); await expect(d).toBeVisible(LOAD); await box(p, "diag-took-cancel").click(); expect(await names()).toEqual(["가상갑반"]);
});
test("① 응시의 배정 반 창: 고친 것을 버리고 옆 탭 [학급 평균]으로 옮겨도 묻지 않고 저장하지 않았다고 알림, 학급 이름은 그대로", async ({ page: p }) => {
  const names = async () => ((await di("diagClasses")).grades as J[]).find((x) => x.grade === "중2")!.rows.map((x: J) => x.name), name = p.getByLabel("1번째 학급 이름"), tab = p.getByRole("tab", { name: "학급 평균" });
  await open(p, "diag/settings"); await expect(name).toHaveValue("가상갑반", LOAD); await name.fill("가상병반"); const h = await holdNext(p, "diagClassesSave"); await box(p, "diag-classes-save").click(); await dlg(p, "학급 목록 바꾸기").getByRole("button", { name: "저장" }).click(LOAD); await expect.poll(h.held, LOAD).toBe(true);
  await tab.click(); await dlg(p, "화면을 옮길까요?").getByRole("button", { name: "버리고 옮기기" }).click(LOAD); await expect(tab).toHaveAttribute("aria-selected", "true", LOAD); h.free();
  await p.waitForTimeout(1500); await expect(p.locator("dialog[open]"), "옆 탭 위에 묻지 않음").toHaveCount(0); await expect(said(p)).toContainText("고친 학급 목록은 저장하지 않았습니다."); expect(await names()).toEqual(["가상갑반"]); await both(p, "1_배정반_옆탭");
});
test("① 아직 끝나지 않은 달의 [이 달 마감]: 답을 기다리는 사이 옮기면 묻지 않고 알림, 마감하지 않음. 옮기지 않으면 물음", async ({ page: p }) => {
  const shut = async () => ((await di("dailySettingsGet")).closed as J[]).length, b = p.locator(".head").getByRole("button", { name: "이 달 마감" }), was = await shut();
  await open(p, `daily/month?d=${day(0)}`); await expect(b).toBeEnabled(LOAD); const h = await holdNext(p, "dailySettingsGet"); await b.click(); await expect.poll(h.held, LOAD).toBe(true);
  await leave(p); await there(p); h.free(); await quiet(p, true); expect(await shut()).toBe(was); await both(p, "2_마감_옮김");
  await p.unrouteAll({ behavior: "ignoreErrors" }); await p.goBack(); await b.click(LOAD); await expect(dlg(p, "이 달 마감")).toBeVisible(LOAD); await dlg(p, "이 달 마감").getByRole("button", { name: "취소" }).click(); expect(await shut()).toBe(was);
});

test("② 문항 고치기(풀고 있는 시험지): 저장 중에 옮겨도 물음 → [그래도 저장]이면 쓴 것이 저장됨", async ({ page: p }) => {
  await open(p, `diag/questions?p=${S.p.pid}`); await p.getByRole("button", { name: "1번 고치기" }).click(LOAD); const q = dlg(p, "1번 문항 고치기"), ask = dlg(p, "풀고 있는 시험지"); await box(q as unknown as Page, "diag-q-title").fill("가상 새로 쓴 질문");
  const h = await holdNext(p, "bankQuestionSave"); await box(p, "diag-q-save").click(); await expect.poll(h.held, LOAD).toBe(true); await moveOn(p); h.free();
  await expect(ask, "쓴 문항이 버려지지 않게 물음").toBeVisible(LOAD); await expect(ask, "다른 화면 위라 어느 시험지인지 적음").toContainText("‘가상 묻는시험’ 시험지를 지금 풀고 있는 학생 1명이 있습니다."); await expect(said(p)).not.toContainText(TOLD); await both(p, "3_문항_물음"); await ask.getByRole("button", { name: "그래도 저장" }).click();
  await expect.poll(async () => ((await di("bankQuestions", { paper_id: S.p.pid })).questions as J[])[0].title_html, LOAD).toContain("가상 새로 쓴 질문");
});
test("② 문항 붙여넣기(풀고 있는 시험지): 저장 중에 옮겨도 물음 → [그래도 저장]이면 들어감", async ({ page: p }) => {
  const n = async () => ((await di("bankQuestions", { paper_id: S.p.pid })).questions as J[]).length, was = await n(), ask = dlg(p, "풀고 있는 시험지");
  await open(p, `diag/questions?p=${S.p.pid}`); await box(p, "diag-paste-new").click(LOAD); await dlg(p, "붙여 넣어 한꺼번에 추가").locator("textarea").first().fill("1. 가상 더한 질문\n① 하나\n② 둘\n정답: ②");
  const h = await holdNext(p, "bankQuestionBulk"); await box(p, "diag-paste-save").click(); await expect.poll(h.held, LOAD).toBe(true); await moveOn(p); h.free();
  await expect(ask, "붙여넣은 문항이 버려지지 않게 물음").toBeVisible(LOAD); await ask.getByRole("button", { name: "그래도 저장" }).click(); await expect.poll(n, LOAD).toBe(was + 1);
});
test("① 문항 삭제(풀고 있는 시험지): 쓴 것이 없는 일은 옮기면 묻지 않고 알림, 그대로", async ({ page: p }) => {
  const nos = async () => ((await di("bankQuestions", { paper_id: S.p.pid })).questions as J[]).map((x) => x.id).join(), was = await nos();
  await open(p, `diag/questions?p=${S.p.pid}`); await p.getByRole("button", { name: "2번 고치기" }).click(LOAD); const h = await holdNext(p, "bankQuestionDelete"); await dlg(p, "2번 문항 고치기").getByRole("button", { name: "삭제", exact: true }).click(); await dlg(p, "문항 삭제").getByRole("button", { name: "삭제", exact: true }).click(); await expect.poll(h.held, LOAD).toBe(true);
  await moveOn(p); h.free(); await quiet(p, true); expect(await nos()).toBe(was);
});
test("② 응시 기록 고치기(명부 학생과 이은 응시): 저장 중에 옮겨도 물음 → [그대로 두기]면 고친 이름이 저장됨", async ({ page: p }) => {
  const at = (await di("diagManualSave", { paper_id: S.p.pid, client_key: `as${Date.now()}a`, values: { taker_name: "가상이은", grade: "중2", class_name: "", test_date: "", mode: "sections", sections: { Reading: 1 }, items: {} } })).id as number;
  const [s] = await db`insert into people.students (workspace_id, name, center_id, school_name, entry_year, created_by, updated_by)
    values (${B}, '가상이은', (select id from org.centers where workspace_id = ${B} and kind = 'current' order by sort, id limit 1), '가상중', 2025, 'test', 'test') returning id::text as id`;
  await db`update assess.attempts set student_id = ${s.id}::uuid where id = ${at}`;
  await open(p, `diag/attempts?p=${S.p.pid}`); await p.getByRole("button", { name: "가상이은 고치기" }).click(LOAD); await box(p, "diag-att-name").fill("가상고친이름"); const h = await holdNext(p, "diagAttemptSave"); await box(p, "diag-att-save").click(); await expect.poll(h.held, LOAD).toBe(true);
  await moveOn(p); h.free(); await expect(dlg(p, "명부 학생과 이은 응시입니다"), "고친 이름이 버려지지 않게 물음").toBeVisible(LOAD); await box(p, "diag-link-keep").click(); await expect.poll(async () => (await row("가상고친이름")).length, LOAD).toBe(1);
});
test("② 점수 직접 넣기(같은 기록): 답이 늦어 [그래도 옮기기]로 옮겨도 물음 → [하나 더 넣기]면 들어감", async ({ page: p }) => {
  const put = { taker_name: "가상두번", grade: "중2", class_name: "가상갑반", test_date: "2026-03-02", mode: "sections", items: {}, sections: { Reading: 2 } }; await di("diagManualSave", { paper_id: S.p.pid, client_key: `as${Date.now()}b`, values: put });
  await open(p, `diag/manual?p=${S.p.pid}`); await box(p, "diag-man-sections").click(LOAD); await box(p, "diag-man-name").fill("가상두번"); await p.locator('.diag input[type="date"]').fill("2026-03-02"); await p.getByLabel("독해 점수", { exact: true }).fill("2");
  const h = await holdNext(p, "diagManualSave"); await box(p, "diag-man-save").click(); await expect.poll(h.held, LOAD).toBe(true); await leave(p); await p.getByRole("button", { name: "그래도 옮기기" }).click(LOAD); await there(p); h.free();
  const d = dlg(p, "같은 기록이 이미 있습니다"); await expect(d, "넣은 점수가 버려지지 않게 물음").toBeVisible(LOAD); await d.getByRole("button", { name: "하나 더 넣기" }).click(); await expect.poll(async () => (await row("가상두번")).length, LOAD).toBe(2);
});
test("② 점수 직접 넣기(그사이 문항이 바뀜): [그래도 옮기기]로 옮긴 뒤 넣지 않았다는 답이 오면 누구의 점수인지 알림이 남음", async ({ page: p }) => {
  const q = (((await di("bankQuestions", { paper_id: S.p.pid })).questions as J[]).filter((x) => x.section === "Reading"))[0];
  await open(p, `diag/manual?p=${S.p.pid}`); await box(p, "diag-man-sections").click(LOAD); await box(p, "diag-man-name").fill("가상못넣음"); await p.getByLabel("독해 점수", { exact: true }).fill("1");
  let go = () => {}, held = false; const gate = new Promise<void>((ok) => { go = ok; }); // 서버에 닿기 전에 붙잡는다(그사이 문항을 바꿈)
  await p.route(API, async (r) => { if ((r.request().postDataJSON() as J | null)?.action === "diagManualSave") { held = true; await gate; } return r.fallback(); });
  await box(p, "diag-man-save").click(); await expect.poll(() => held, LOAD).toBe(true); await di("bankQuestionSave", { id: q.id, ver: q.ver, taking: 99, values: { ...q, score: Number(q.score) + 1 } });
  await leave(p); await p.getByRole("button", { name: "그래도 옮기기" }).click(LOAD); await there(p); go();
  await expect(said(p), "들어간 줄 알지 않게").toContainText("‘가상못넣음’ 점수를 넣지 않았습니다. 그사이 ‘가상 묻는시험’ 시험지의 문항이 바뀌었습니다.", LOAD); expect(await row("가상못넣음")).toHaveLength(0); await both(p, "4_점수_못넣음");
});
test("② 주간 기록 붙여넣기: 내 칸 저장을 기다리는 사이 옮겨도 물음 → [계속]이면 들어감", async ({ page: p }) => {
  const w = ((await wk("classTerm", { term_id: S.w.term })).weeks as J[]).find((x) => x.label === "1주차")!.id, at = `class/${S.w.term}/week/now/${S.w.cls.가상가반}/${S.w.sub.가상기하}/${w}`;
  await openAs(p, OWNER, `/#/${A}/${at}`, 45_000); const c = p.locator('main [data-f="test"]'); await expect(c).toHaveCount(2, LOAD); await c.nth(0).fill("70"); await c.nth(0).press("Tab"); await c.nth(1).fill("71"); await c.nth(1).press("Tab"); await expect(p.locator(".head")).toContainText("저장됨", LOAD);
  const h = await holdNext(p, "recordSave"); await c.nth(0).fill("72"); await c.nth(0).press("Tab"); await expect.poll(h.held, LOAD).toBe(true);
  await p.getByRole("button", { name: "엑셀에서 붙여넣기", exact: true }).click(); const d = dlg(p, "엑셀에서 붙여넣기"); await d.getByLabel("붙여넣을 항목").selectOption("test"); await d.getByLabel("붙여넣을 내용").fill("80\n81"); await d.getByRole("button", { name: "넣기", exact: true }).click();
  await moveOn(p, A); h.free(); const y = dlg(p, "이미 값이 있는 칸을 바꿉니다"); await expect(y, "붙여넣은 값이 버려지지 않게 물음").toBeVisible(LOAD); await y.getByRole("button", { name: "계속" }).click();
  await p.goBack(); await expect.poll(async () => [await c.nth(0).inputValue(), await c.nth(1).inputValue()], LOAD).toEqual(["80", "81"]);
});
