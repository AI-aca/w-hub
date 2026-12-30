// 저장 걷기 — 입시(작업공간 A): 선생님 자소서 편집 · 첨삭 달기.
//   동작마다: 넣기 → 새로 고침 → 그대로 · 두 창에서 같은 글을 고침(늦은 쪽은 말없이 덮지 않고 경고) · 서버 오류·끊김 때 거짓 저장됨 없음 + 쓴 것 남음.
//   이미 다른 시험이 보는 것(여기서 다시 하지 않음): 생기부 올리기 등록 실패(admission.spec) · 합불 실패·충돌(admission_sci) ·
//   첨삭 동시 고침(admission_essay) · 학생 자소서 끊김·덮어쓰기 경고 · 예상질문 답 409(admission_student).
//   자료는 모두 지어낸 가상 자료. 입시 영역은 이 시험 DB 에서만 켠다.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { failAction, lastToast, noFalseSaved, secondWindow } from "./save_walk_kit";
import { failShown } from "./toast_kit";
import { testDb } from "./test_db";

test.describe.configure({ mode: "serial", timeout: 120_000 }); // 실패 두 번(500·끊김) + 다시 저장 + 새로 고침을 한 시험에서 하므로 기본 30초로는 모자람
test.beforeAll(resetDb);
const db = testDb();
test.afterAll(() => db.end());
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const S: J = {};
const SCH = "가상걷기과고", Q1 = "가상 동기";
const TXT = "가상 학생이 쓴 지어낸 자기소개서입니다. 탐구를 좋아해서 가상 실험을 했습니다.";
const edUrl = () => `/#/weiz/essay/${S.sid}/${S.tid}`;
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });
const latest = async () => (await db`select content from admission.essays where track_id = ${S.tid} and question_label = ${Q1} order by id desc limit 1`)[0]?.content;

test("준비: 입시 영역 켜기 · 가상 학생 · 지원학교 문항 · 선생님이 저장한 글(API)", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`);
  S.owner = await token(request, "owner@test.kr", "원장");
  const centers = (await apiCall(request, "me", {}, S.owner, "weiz")).centers as J[];
  const cid = centers.find((c) => c.workspace_id === "weiz").id; // 센터 1 = 작업공간 A 의 첫째(이름은 적지 않음)
  S.sid = (await apiCall(request, "studentSave", { name: "가상걷기갑", center_id: cid, school_name: "가상중학교" }, S.owner, "weiz")).id;
  await apiCall(request, "studentTrackSave", { student_id: S.sid, school_year: 2028 }, S.owner, "weiz");
  await apiCall(request, "admEssaySchoolSave", { school_name: SCH, school_year: null, include_spaces: true,
    questions: [{ label: Q1, content: "가상 지원 동기를 쓰세요.", limit_chars: 300, details: [] }] }, S.owner, "weiz");
  S.tid = ((await apiCall(request, "admList", {}, S.owner, "weiz")).rows as J[]).find((r) => r.student_id === S.sid).track_id;
  await apiCall(request, "admProfileSave", { track_id: S.tid, ver: 0, target_school: SCH }, S.owner, "weiz");
  const g = await apiCall(request, "admEssayGet", { track_id: S.tid }, S.owner, "weiz");
  await apiCall(request, "admEssaySave", { track_id: S.tid, base: g.base, items: [{ school: SCH, label: Q1, content: TXT }] }, S.owner, "weiz");
});

/** [저장하기] → 확인 창 [저장] */
async function saveEssay(page: Page) {
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await dlg(page, "자소서 저장").getByRole("button", { name: "저장", exact: true }).click();
}

test("자소서 편집: 서버 오류·끊김이면 '저장했습니다' 없이 쓴 글이 남고 머리 '저장 안 됨' → 다시 저장 · 새로 고쳐도 그대로", async ({ page }) => {
  await openAs(page, "owner@test.kr", edUrl());
  const ta = page.getByRole("textbox", { name: "자소서 글" });
  await expect(ta).toHaveValue(TXT, { timeout: 15_000 });
  const mine = `${TXT} 가상 선생님 걷기 고침.`;
  await ta.fill(mine);
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "admEssaySave", how);
    await saveEssay(page);
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    await expect(page.locator(".head .savest"), `${how}: 머리 표시`).toHaveText("저장 안 됨");
    await noFalseSaved(page, /^저장했습니다/);
    await expect(ta, `${how}: 쓴 글 남음`).toHaveValue(mine);
    f.off();
  }
  expect(await latest(), "실패하는 동안 서버는 그대로").toBe(TXT);
  await saveEssay(page);
  await expect(lastToast(page)).toContainText("저장했습니다.");
  await expect(page.locator(".head .savest")).toHaveText("저장됨");
  await page.reload();
  await expect(page.getByRole("textbox", { name: "자소서 글" })).toHaveValue(mine, { timeout: 15_000 });
  S.now = mine;
});

test("자소서 편집: 두 창 — 늦게 저장한 창은 '먼저 저장했습니다' 경고(말없이 덮지 않음) · [취소]면 서버는 먼저 것 · 내 글은 칸에", async ({ page, browser }) => {
  await openAs(page, "owner@test.kr", edUrl());
  const b = await secondWindow(browser, "owner@test.kr", edUrl());
  const ta = page.getByRole("textbox", { name: "자소서 글" }), tb = b.getByRole("textbox", { name: "자소서 글" });
  await expect(ta).toHaveValue(S.now, { timeout: 15_000 });
  await expect(tb).toHaveValue(S.now, { timeout: 15_000 });
  await ta.fill(`${S.now} 가상 먼저 창.`);
  await saveEssay(page);
  await expect(lastToast(page)).toContainText("저장했습니다.");
  await tb.fill(`${S.now} 가상 늦은 창.`);
  await saveEssay(b);
  const w = dlg(b, "다른 분이 먼저 저장했습니다");
  await expect(w, "늦은 창에는 경고").toBeVisible();
  await w.getByRole("button", { name: "취소" }).click();
  expect(await latest(), "덮이지 않음").toBe(`${S.now} 가상 먼저 창.`);
  await expect(tb, "늦은 창의 글은 칸에 남음").toHaveValue(`${S.now} 가상 늦은 창.`);
  await b.context().close();
});

test("자소서 편집: 쓰는 중에 화면이 저절로 다시 불러와도(잠금 · AI 결과 뒤) 그사이 다른 분이 저장한 글 · 피드백은 말없이 덮지 않고 묻는다", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", edUrl());
  const ta = page.getByRole("textbox", { name: "자소서 글" }), save = (b: J) => apiCall(request, "admEssaySave", { track_id: S.tid, ...b }, S.owner, "weiz");
  const get = () => apiCall(request, "admEssayGet", { track_id: S.tid }, S.owner, "weiz");
  const was = await latest();
  await expect(ta).toHaveValue(was, { timeout: 15_000 });
  const lock = async (on: boolean) => {
    const back = page.waitForResponse((r) => (r.request().postData() ?? "").includes('"admEssayGet"'));
    await page.getByRole("button", { name: on ? "학생이 못 고치게 하기" : "다시 고치게 하기" }).first().click();
    await page.getByRole("dialog").getByRole("button", { name: on ? "못 고치게 하기" : "다시 고치게 하기" }).click();
    await (await back).finished();
  };
  // 글: 쓰는 중 → 다른 분이 저장 → 잠금(다시 불러옴) → 저장하면 묻는다
  await ta.fill(`${was} 가상 쓰던 글.`);
  await save({ base: (await get()).base, items: [{ school: SCH, label: Q1, content: `${was} 가상 그사이 글.` }] });
  await lock(true);
  await expect(ta, "쓰던 글은 그대로").toHaveValue(`${was} 가상 쓰던 글.`);
  await saveEssay(page);
  const w = dlg(page, "다른 분이 먼저 저장했습니다");
  await expect(w).toBeVisible();
  await w.getByRole("button", { name: "취소" }).click();
  expect(await latest(), "덮이지 않음").toBe(`${was} 가상 그사이 글.`);
  // [그래도 저장] 뒤에는 새 판을 본 것이라 다시 묻지 않는다
  await saveEssay(page);
  await w.getByRole("button", { name: "그래도 저장" }).click();
  await expect.poll(latest).toBe(`${was} 가상 쓰던 글.`);
  await expect(page.locator(".head .savest")).toHaveText("저장됨");
  // 피드백도 같음
  const fb = page.getByRole("textbox", { name: /선생님 의견/ }).first(), fbNow = async () => (await db`select feedback from admission.essay_feedback where track_id = ${S.tid} and question_label = ${Q1}`)[0]?.feedback;
  await fb.fill("가상 쓰던 피드백");
  await save({ base: (await get()).base, items: [], feedback: [{ school: SCH, label: Q1, feedback: "가상 그사이 피드백", ver: 0 }] });
  await lock(false);
  await expect(fb).toHaveValue("가상 쓰던 피드백");
  await saveEssay(page);
  await expect(w).toContainText("같은 문항의 의견을 먼저 저장했습니다");
  await w.getByRole("button", { name: "취소" }).click();
  expect(await fbNow(), "피드백도 덮이지 않음").toBe("가상 그사이 피드백");
});

test("첨삭 달기: 서버 오류·끊김이면 창이 열린 채 메모가 남고 '첨삭을 달았습니다' 없음 → 다시 저장 · 새로 고쳐도 색·메모 그대로", async ({ page }) => {
  await openAs(page, "owner@test.kr", edUrl());
  const ta = page.getByRole("textbox", { name: "자소서 글" });
  await expect(ta).not.toHaveValue("", { timeout: 15_000 });
  await page.getByRole("tab", { name: /문장 표시/ }).click();
  await ta.evaluate((el: HTMLTextAreaElement) => { const s = el.value.indexOf("가상 실험"); el.focus(); el.setSelectionRange(s, s + 5); el.dispatchEvent(new Event("mouseup", { bubbles: true })); });
  await page.getByRole("button", { name: "색·메모 달기" }).click();
  const ad = dlg(page, "첨삭 달기");
  await ad.getByLabel("메모(2,000자까지)").fill("가상 걷기 첨삭 메모");
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "admAnnotSave", how);
    await ad.getByRole("button", { name: "저장" }).click();
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    await expect(failShown(page).first(), `${how}: 실패 알림`).toBeVisible();
    await noFalseSaved(page, /첨삭을 달았습니다/);
    await expect(ad, `${how}: 창이 열린 채`).toBeVisible();
    await expect(ad.getByLabel("메모(2,000자까지)"), `${how}: 메모 남음`).toHaveValue("가상 걷기 첨삭 메모");
    f.off();
  }
  expect((await db`select count(*)::int as n from admission.annotations where track_id = ${S.tid}`)[0].n, "실패하는 동안 첨삭 없음").toBe(0);
  await ad.getByRole("button", { name: "저장" }).click();
  await expect(lastToast(page)).toContainText("첨삭을 달았습니다.");
  await page.reload();
  await page.getByRole("tab", { name: /문장 표시/ }).click();
  await expect(page.locator(".ps-alist li")).toContainText(["가상 걷기 첨삭 메모"], { timeout: 15_000 });
  await expect(page.locator("mark.ps-mk")).toContainText("가상 실험");
});

test("끝: 시험 DB 영역 다시 끄기", async () => {
  sql(`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'admission'`);
});
