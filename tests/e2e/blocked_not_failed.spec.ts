// 막힌 삭제 · 되돌리기 · 켜고 끄기(쓴 값이 없는 일)는 저장할 것이 남지 않는다 → 머리에 '저장 안 됨'을 남기지 않는다(까닭은 알림). 서버 오류 · 끊김은 그대로 '저장 안 됨'.
//   일일보고 줄 삭제(마감한 달) · 실전특강 학기 삭제(묶인 자료) · 내신 과목 삭제(이미 없음) · AI 지시문 되돌리기 · 입시 관리 켜기 · 예상질문 첨삭 삭제 · 학생 최종 제출(선생님 잠금).
//   같은 규칙의 시간표 삭제는 save_walk_class_tt, 모의면접 날짜는 save_walk_adm_del. 막는 것은 모두 진짜 서버다(누른 뒤 서버에 닿기 직전에 다른 분이 고침). 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { addPromptsSql } from "./ai_prompts";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { prepare, resetDb } from "./fixtures";
import { between, failAction, sent, shot, shotNames } from "./save_walk_kit";
import { testDb } from "./test_db";

test.describe.configure({ mode: "serial", timeout: 120_000 });
test.beforeAll(resetDb);
const db = testDb();
test.afterAll(() => db.end());
const S: J = {};
const OWNER = "owner@test.kr", DAY = "2026-04-14", SCH = "가상막힘과고", Q1 = "가상 동기", T1 = "📝 Q1. [가상 대분류 - 가상 중분류] 가상 소제목";
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (rq: APIRequestContext, action: string, body: J = {}, ws = "weiz") => apiCall(rq, action, body, S.owner, ws);
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const unsaved = (page: Page) => page.locator(".savest").filter({ hasText: "저장 안 됨" });

/** 서버에 닿기 직전에 other(다른 분의 고침) → 누름 → 막은 까닭이 보이고, 다 그린 뒤에도 '저장 안 됨'이 없음 */
async function blocked(page: Page, action: string, other: () => Promise<unknown>, press: () => Promise<void>, why: string): Promise<void> {
  await between(page, action, other);
  await sent(page, action, press);
  await expect(page.locator("#toasts .toast.bad, dialog[open] [role=alert]").filter({ hasText: why }).first(), "막은 까닭을 알림").toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(700); // 표시를 다시 그린 뒤
  await expect(page.locator(".savest").filter({ hasText: "저장 중" })).toHaveCount(0, { timeout: 15_000 });
  await expect(unsaved(page), "저장할 것이 없으므로 '저장 안 됨'이 남지 않음").toHaveCount(0);
  await expect(page.locator("#toasts .toast.bad:not(.out), dialog[open] [role=alert]:not(#toasts *):visible"), "알림 하나(오른쪽 아래든 창 안이든)").toHaveCount(1);
  await expect(page.locator(".net-band:visible"), "실패 띠 없음").toHaveCount(0);
}

test("준비: 영역 켜기 · 일일보고 줄 · 학기 · 내신 과목 · 지시문 두 판 · 입시 학생 · 예상질문 첨삭(API · 시험 DB)", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where (workspace_id = 'yonsei' and area = 'daily') or (workspace_id = 'weiz' and area in ('admission', 'analysis', 'scores_naesin'))`);
  shotNames();
  S.owner = await token(request, OWNER, "원장");
  await call(request, "dailyBaselineSave", { day: "2026-04-01", regular: 100, special: 10, separate: 5, memo: "가상 시작" }, "yonsei");
  await call(request, "dailyExpenseSave", { day: DAY, values: { method: "법인카드", amount: 11000, note: "가상 비품" } }, "yonsei");
  await call(request, "classSetup", { kind: "course", name: "가상 막힘과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  for (const name of ["[시험] 남길 학기", "[시험] 지울 학기"]) await call(request, "classSetup", { kind: "term", course_id: S.course, name, starts_on: "2026-03-01", ends_on: "2026-06-30" });
  const terms = (await call(request, "classMeta")).terms as J[];
  S.keep = terms.find((t) => t.name.includes("남길")).id; S.gone = terms.find((t) => t.name.includes("지울")).id;
  S.cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  await call(request, "naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 5 }); // 쓰는 과목이 하나는 남아야 지울 수 있음
  S.subs = (await call(request, "naesinSubjectSave", { center_id: S.cid, name: "국어", layout: "basic", sort: 10 })).subjects;
  sql(addPromptsSql("weiz", ["common"]));
  await call(request, "admPromptSave", { key: "common", content: "가상 공통 지시 둘째", note: "", base: 1 });
  S.sid = (await call(request, "studentSave", { name: "가상막힘갑", center_id: S.cid, school_name: "가상중학교" })).id;
  await call(request, "studentTrackSave", { student_id: S.sid, school_year: 2028 });
  await call(request, "admEssaySchoolSave", { school_name: SCH, school_year: null, include_spaces: true, questions: [{ label: Q1, content: "가상 문항", limit_chars: 300, details: [] }] });
  S.tid = ((await call(request, "admList")).rows as J[]).find((r) => r.student_id === S.sid).track_id;
  await call(request, "admProfileSave", { track_id: S.tid, ver: 0, target_school: SCH });
  const g = await call(request, "admEssayGet", { track_id: S.tid });
  await call(request, "admEssaySave", { track_id: S.tid, base: g.base, items: [{ school: SCH, label: Q1, content: "가상 학생이 쓴 지어낸 자기소개서입니다." }] });
  S.link = (await call(request, "admLink", { track_id: S.tid })).token;
  await db`insert into admission.interviews (track_id, kind, questions_json, base_version, model, created_by) values (${S.tid}, 'ps', ${db.json([{ qNum: "1", mainCategory: "가상 대분류", subCategory: "가상 중분류", subTitle: "가상 소제목", intention: "가상 의도", mainQuestion: "가상 질문입니까?", tailQuestions: [] }])}, '자소서 최신버전', 'test-model', ${OWNER})`;
  await db`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${S.tid}, 'ps', ${T1}, '가상 학생이 쓴 지어낸 답입니다.')`;
  await call(request, "admIqAnnotSave", { track_id: S.tid, kind: "ps", basis: "", question_title: T1, quote: "지어낸 답", occurrence: 0, color: "red", memo: "가상 메모" });
});

test("일일보고 비용 줄 삭제: 서버 오류는 '저장 안 됨' 그대로 · 새로 고친 뒤 그사이 마감한 달이라 막히면 남지 않음", async ({ page, request }) => {
  await openAs(page, OWNER, `/#/yonsei/daily/day?d=${DAY}`);
  const del = page.getByRole("button", { name: "비용 1번째 줄 삭제" });
  const press = async () => { await del.click(); await dlg(page, "비용 줄 삭제").getByRole("button", { name: "삭제", exact: true }).click(); };
  const f = await failAction(page, "dailyExpenseDelete", "500");
  await press();
  await expect(unsaved(page), "서버 오류는 저장 실패").toHaveCount(1, { timeout: 15_000 });
  f.off();
  await page.reload();
  await expect(del).toBeEnabled({ timeout: 45_000 });
  await blocked(page, "dailyExpenseDelete", () => call(request, "dailyMonthClose", { month: "2026-04" }, "yonsei"), press, "마감한 달입니다");
  await shot(page, "막힘_일일보고삭제");
});

test("실전특강 학기 삭제: 그사이 자료가 묶여 막히면 '저장 안 됨'이 남지 않음", async ({ page, request }) => {
  await openAs(page, OWNER, `/#/weiz/class/${S.keep}/setup`);
  await page.getByRole("button", { name: "[시험] 지울 학기 고치기" }).click();
  await blocked(page, "classSetup", () => call(request, "slotSave", { term_id: S.gone, weekday: 6, start_t: "10:00", end_t: "12:00", cells: [] }), async () => {
    await dlg(page, "학기 고치기").getByRole("button", { name: "삭제", exact: true }).click();
    await dlg(page, "학기 삭제").getByRole("button", { name: "삭제", exact: true }).click();
  }, "묶인 자료가 있어 삭제할 수 없습니다: 시간표 시간대 1.");
  await dlg(page, "학기 고치기").getByRole("button", { name: "취소" }).click();
  await shot(page, "막힘_학기삭제");
});

test("내신 과목 삭제: 그사이 다른 창이 지워 막히면 '저장 안 됨'이 남지 않음", async ({ page, request }) => {
  await openAs(page, OWNER, `/#/weiz/naesin/qsettings?c=${S.cid}`);
  const del = page.getByRole("button", { name: "국어 삭제", exact: true });
  await expect(del).toBeEnabled({ timeout: 45_000 });
  const id = (S.subs as J[]).find((x) => x.name === "국어")!.id;
  await blocked(page, "naesinSubjectSave", () => call(request, "naesinSubjectSave", { center_id: S.cid, id, sort: 10, active: true, delete: true }), async () => {
    await del.click();
    await dlg(page, "과목 삭제").getByRole("button", { name: "삭제", exact: true }).click();
  }, "없는 과목입니다");
  await shot(page, "막힘_과목삭제");
});

test("AI 지시문 되돌리기: 그사이 다른 분이 고쳐 막히면 까닭은 창 안에 · '저장 안 됨'이 남지 않음", async ({ page, request }) => {
  await openAs(page, OWNER, "/#/weiz/record/settings");
  await page.getByRole("button", { name: "공통 지침 고치기" }).click();
  await blocked(page, "admPromptRestore", () => call(request, "admPromptSave", { key: "common", content: "가상 다른 분 지시", note: "", base: 2 }), async () => {
    await page.getByRole("button", { name: "이전 버전으로 되돌리기" }).click();
    await dlg(page, "지시문 되돌리기").getByRole("button", { name: "되돌리기", exact: true }).click();
  }, "그사이 다른 분이 이 지시문을 고쳤습니다");
});

test("입시 관리 끄기: 그사이 다른 분이 입시 정보를 고쳐 막히면 '저장 안 됨'이 남지 않고, 새로 고치지 않아도 다시 누르면 꺼짐", async ({ page, request }) => {
  await openAs(page, OWNER, `/#/weiz/record/${S.sid}`);
  const box = page.getByRole("button", { name: /자소서 · 면접도 쓰기|생기부 진단만 하기/ });
  const press = async () => { await box.click(); await dlg(page, "입시 관리 끄기").getByRole("button", { name: "생기부 진단만으로" }).click(); };
  await expect(box).toHaveText("생기부 진단만 하기", { timeout: 15_000 });
  const ver = async () => (await db`select ver from admission.profiles where track_id = ${S.tid}`)[0].ver;
  await blocked(page, "admProfileSave", async () => call(request, "admProfileSave", { track_id: S.tid, ver: await ver(), target_school: "" }), press, "다른");
  await shot(page, "막힘_입시관리끄기");
  await expect(box, "서버 값 그대로").toHaveText("생기부 진단만 하기");
  await press();
  await expect(box, "새로 받은 값으로 다시 누르면 됨").toHaveText("자소서 · 면접도 쓰기", { timeout: 15_000 });
  await expect.poll(async () => (await db`select work_manage from admission.profiles where track_id = ${S.tid}`)[0].work_manage, { timeout: 15_000 }).toBe(false);
  await call(request, "admProfileSave", { track_id: S.tid, ver: await ver(), work_manage: true });
  await call(request, "admProfileSave", { track_id: S.tid, ver: await ver(), target_school: SCH });
});

test("예상질문 첨삭 삭제: 그사이 다른 분이 고쳐 막히면 '저장 안 됨'이 남지 않고 고친 첨삭이 보임", async ({ page }) => {
  await openAs(page, OWNER, `/#/weiz/interview/${S.sid}/${S.tid}`);
  const li = page.locator(".ps-alist li").first();
  await blocked(page, "admIqAnnotDelete", () => db`update admission.interview_annotations set ver = ver + 1, memo = '가상 다른 분 메모' where track_id = ${S.tid}`, async () => {
    await li.getByRole("button", { name: "삭제" }).click();
    await dlg(page, "첨삭 삭제").getByRole("button", { name: "삭제", exact: true }).click();
  }, "먼저 고쳤습니다");
  await expect(li).toContainText("가상 다른 분 메모");
  await shot(page, "막힘_첨삭삭제");
});

test("학생 최종 제출: 고친 글 없이 제출만 막히면(선생님 잠금) '저장 안 됨'이 남지 않음", async ({ page, request }) => {
  await prepare(page);
  await page.goto(`/?student=${encodeURIComponent(S.link)}`);
  await page.getByRole("button", { name: "본인 자소서 쓰기" }).click();
  // 막힌 뒤 새로 받기가 느려도(0.3초 넘음) 실패 띠가 같은 일을 또 알리지 않음
  await page.route((u) => u.href.endsWith("/api"), async (r) => { if ((r.request().postData() ?? "").includes('"action":"stuEssayGet"')) await new Promise((ok) => setTimeout(ok, 1500)); await r.fallback(); });
  await blocked(page, "stuEssaySubmit", () => call(request, "admEssayLock", { track_id: S.tid, lock: true }), async () => {
    await page.getByRole("button", { name: "모든 문항을 최종본으로 제출하기" }).click();
    await page.getByRole("dialog", { name: "최종 제출 — 1차 경고" }).getByRole("button", { name: "진행" }).click();
    await page.getByRole("dialog", { name: "최종 제출 — 최종 경고" }).getByRole("button", { name: "최종 제출" }).click();
  }, "[지금은 못 고침]");
});

test("끝: 시험 DB 영역 다시 끄기", () => {
  sql(`update core.workspace_areas set ready = false where (workspace_id = 'yonsei' and area = 'daily') or (workspace_id = 'weiz' and area in ('admission', 'analysis', 'scores_naesin'))`);
});
