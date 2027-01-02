// 주간 기록 칸 저장을 서버가 막았을 때의 알림(할 일 167번): 어느 학생 · 어느 항목의 무슨 값이 안 들어갔는지 적는다.
//   전에는 서버 글("없는 회차 칸입니다.")만 나오고 표도 바뀌어, 친 점수가 누구의 것이었는지 어디에도 없었다. 자료는 모두 지어낸 가상 자료.
import { expect, type Page, test } from "@playwright/test";
import { type Call, caller, day, seedCourse, WS as A } from "./class_walk_kit";
import { type J, openAs, shooter } from "./daily_kit";
import { resetDb } from "./fixtures";
import { SHEET_RULES } from "./sheet_rules";

test.describe.configure({ mode: "default", timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 20_000 });
const LOAD = { timeout: 30_000 }, S: J = {}, shot = shooter("week_refused_named");
let wk: Call, no = 0;
test.beforeAll(async ({ playwright }) => {
  test.setTimeout(120_000); resetDb(); wk = await caller(playwright);
  S.w = await seedCourse(wk, { name: "가상 막힘과정", term: [day(-60), day(60)], classes: ["가상가반", "가상나반"], subjects: [["가상기하", "수학"]], students: [["가상가하나", "가상가반"], ["가상가두리", "가상가반"], ["가상나하나", "가상나반"]] });
  await wk("rulesSave", { course_id: S.w.course, term_id: S.w.term, ...SHEET_RULES });
});
const term = () => wk("classTerm", { term_id: S.w.term });
/** 걸음마다 새 주(빈 표) */
test.beforeEach(async () => {
  S.label = `${++no}주차`; S.on = day(-40 + no * 7);
  await wk("sessionSave", { term_id: S.w.term, on_date: S.on, start_t: "10:00", end_t: "12:00", week_label: S.label, cells: ["가상가반", "가상나반"].map((k) => ({ class_id: S.w.cls[k], subject_id: S.w.sub.가상기하 })) });
  S.week = ((await term()).weeks as J[]).find((x) => x.label === S.label)!.id;
});
const at = (view: string, x: number | string) => `/#/${A}/class/${S.w.term}/week/${view}/${S.w.cls.가상가반}/${S.w.sub.가상기하}/${x}`;
const said = (p: Page) => p.locator("#toasts .toast.bad"), cell = (p: Page, who: string, f: string) => p.locator("main table tbody tr").filter({ hasText: who }).locator(`[data-f="${f}"]`);
const type = async (p: Page, who: string, f: string, v: string) => { await cell(p, who, f).fill(v); await cell(p, who, f).press("Tab"); };
/** 같은 실패를 위쪽 붉은 띠로 또 알리지 않음(띠는 0.3초 뒤에 뜬다 — 그 뒤에 본다) · 사진 */
const both = async (p: Page, name: string) => { await p.waitForTimeout(700); expect(await p.locator("#net .net-band").count(), "위쪽 띠로 또 알리지 않음").toBe(0); await shot(p, name); await p.setViewportSize({ width: 1280, height: 800 }); await shot(p, `${name}_1280`); await p.setViewportSize({ width: 1707, height: 897 }); };
/** 다른 분이 이 걸음의 수업을 삭제함 */
const drop = async () => { const s = ((await term()).sessions as J[]).find((x) => x.on_date === S.on)!; await wk("sessionDelete", { term_id: S.w.term, id: s.id, ver: s.ver }); };
const GONE = "수업이 삭제됐거나 이 반이 수업에서 빠졌습니다.";

test("한 주씩 쓰기: 수업이 삭제된 뒤 넣은 점수 → 학생 · 항목 · 친 값을 적어 알림 · 둘을 잇달아 넣으면 둘 다", async ({ page: p }) => {
  await openAs(p, "owner@test.kr", at("now", S.week), 45_000); await expect(cell(p, "가상가하나", "test")).toBeVisible(LOAD); await drop();
  await p.route("**/*", async (r) => { if ((r.request().postData() ?? "").includes('"recordSave"')) await new Promise((ok) => setTimeout(ok, 800)); await r.fallback(); }); // 둘째를 칠 틈
  await type(p, "가상가하나", "test", "85"); await type(p, "가상가두리", "beh", "2");
  await expect(said(p).filter({ hasText: `가상가하나 테스트: 85를 저장하지 않았습니다. ${GONE}` })).toHaveCount(1, LOAD);
  await expect(said(p).filter({ hasText: `가상가두리 태도 지적: 2회를 저장하지 않았습니다. ${GONE}` })).toHaveCount(1, LOAD); await expect(said(p), "서버 글만 적힌 알림은 없음").toHaveCount(2);
  await expect(p.locator(".head")).not.toContainText("저장됨"); await both(p, "1_한주씩");
});
test("한 항목씩 쓰기: 수업이 삭제된 뒤 고른 출결 → 학생 · 주 · 항목 · 고른 값을 적어 알림", async ({ page: p }) => {
  await openAs(p, "owner@test.kr", at("item", "att"), 45_000); const c = p.getByLabel(`가상가하나 ${S.label} 출결`); await expect(c).toBeVisible(LOAD); await drop();
  await c.selectOption("지각"); await expect(said(p).filter({ hasText: `가상가하나 ${S.label} 출결: 지각을 저장하지 않았습니다. ${GONE}` })).toHaveCount(1, LOAD); await expect(said(p)).toHaveCount(1); await both(p, "2_한항목씩");
});
test("복습 테스트: 다른 분이 횟수를 줄인 뒤 넣은 점수 → 학생 · 회 · 점수와 까닭", async ({ page: p }) => {
  await openAs(p, "owner@test.kr", at("item", "review"), 45_000); const c = p.getByLabel(/가상가하나.*복습 2회 점수/); await expect(c).toBeVisible(LOAD);
  await wk("rulesSave", { course_id: S.w.course, term_id: S.w.term, ...SHEET_RULES, review_n: 1 });
  await c.fill("70"); await c.press("Tab"); await expect(said(p).filter({ hasText: "가상가하나 복습 2회: 70을 저장하지 않았습니다. 복습 테스트는 1~1회입니다(평가 설정에서 바꿈)." })).toHaveCount(1, LOAD); await expect(said(p)).toHaveCount(1); await both(p, "3_복습");
  await wk("rulesSave", { course_id: S.w.course, term_id: S.w.term, ...SHEET_RULES, review_n: 2 });
});
test("학생이 그사이 다른 반으로 옮겨짐 → 까닭(지금 반) 앞에 학생 · 항목 · 값 · 반대쪽: 남은 학생의 칸은 저장되고 알림 없음", async ({ page: p }) => {
  await openAs(p, "owner@test.kr", at("now", S.week), 45_000); await expect(cell(p, "가상가두리", "hw")).toBeVisible(LOAD);
  await type(p, "가상가하나", "test", "90"); await expect(p.locator(".head")).toContainText("저장됨", LOAD); await expect(said(p)).toHaveCount(0);
  const h = await wk("classHistory", { course_id: S.w.course, student_id: S.w.stu.가상가두리 }); await wk("classMove", { course_id: S.w.course, student_id: S.w.stu.가상가두리, to_class: S.w.cls.가상나반, on_date: S.on, kind: "기타", from_ver: h.ver });
  await cell(p, "가상가두리", "hw").selectOption("C"); await expect(said(p).filter({ hasText: /^가상가두리 과제: C를 저장하지 않았습니다\. 그날\(.*\)은 가상나반 학생입니다\./ })).toHaveCount(1, LOAD); await expect(said(p)).toHaveCount(1); await both(p, "4_옮긴학생");
});
