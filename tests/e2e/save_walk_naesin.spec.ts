// 저장 걷기 — 내신 성적 입력: 점수 칸 서버 오류 · 붙여넣기 오류·끊김 · 새 줄 추가 오류.
//   동작마다: 넣기 → 새로 고침 → 그대로 · 서버 오류·끊김 때 거짓 저장됨 없음 + 쓴 것 남음.
//   이미 다른 시험이 보는 것: 칸 끊김 보관·다시 보냄(naesin_input F) · 두 화면 충돌(naesin_two_browsers ①) · 붙여넣기 틀린 칸(naesin_input).
//   붙여넣기는 실패하면 보관하지 않고 알림만 — 다시 붙여넣는다(모의고사 붙여넣기와 같음, 보고서 표).
//   scores_naesin 영역은 이 시험에서만 켜고 끝에서 끈다. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { okIfAsked } from "./ask_ok";
import { resetDb } from "./fixtures";
import { failAction, lastToast, noFalseSaved, retryFits, shot, shotNames } from "./save_walk_kit";
import { failShown } from "./toast_kit";

test.describe.configure({ mode: "serial", timeout: 120_000 }); // 실패 두 번(500·끊김) + 다시 저장 + 새로 고침을 한 시험에서 하므로 기본 30초로는 모자람
test.beforeAll(resetDb);
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const S: J = {};
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const rows = async (rq: APIRequestContext) => (await call(rq, "naesinExamGet", { id: S.exam })).rows as J[];
const scoreOf = async (rq: APIRequestContext, name: string) => (await rows(rq)).find((r) => r.name === name)?.score ?? null;
const cell = (page: Page, name: string) => page.getByLabel(`걷기중 중2 ${name} 점수`);
async function open(page: Page) {
  await openAs(page, "owner@test.kr", `/#/weiz/naesin?c=${S.cid}&y=${year}&s=${encodeURIComponent("수학")}&e=${encodeURIComponent("1-중간")}`);
  await expect(page.locator(".main h1")).toHaveText("성적 입력", { timeout: 15_000 });
  await expect(cell(page, "걷기가")).toBeVisible();
}
async function pasteAt(page: Page, label: string, text: string) {
  await page.getByLabel(label).focus();
  await page.evaluate((t) => {
    const dt = new DataTransfer(); dt.setData("text/plain", t);
    document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, text);
  await okIfAsked(page, "이미 값이 있는 칸을 바꿉니다", "계속", 2000); // 값이 있던 칸이면 확인 창(총괄 12-27)
}

test("준비: 내신 켜기 · 학교 · 학생 셋(줄은 둘) · 시험(API·SQL)", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_naesin'`);
  shotNames();
  S.owner = await token(request, "owner@test.kr", "원장");
  S.cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  await call(request, "naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '걷기중', '중')`);
  S.school = ((await call(request, "naesinPick", { area: "scores_naesin" })).schools as J[]).find((s) => s.name === "걷기중")!.id;
  S.exam = (await call(request, "naesinExamEnsure", { center_id: S.cid, school_year: year, semester: 1, period: "중간", subject: "수학" })).id;
  for (const n of ["걷기가", "걷기나", "걷기다"]) {
    const st = (await call(request, "naesinStudentAdd", { center_id: S.cid, school_year: year, school_id: S.school, grade_at: "중2", name: n })).student.id;
    if (n !== "걷기다") await call(request, "naesinRowAdd", { id: S.exam, school_id: S.school, grade_at: "중2", student_id: st, score: "88" });
  }
});

test("점수 칸: 서버 오류면 [저장 안 됨] · 쓴 점수가 칸에 남음 · 서버 그대로 → 눌러 다시 보내면 저장됨 · 새로 고쳐도 그대로", async ({ page, request }) => {
  await open(page);
  const f = await failAction(page, "naesinCell", "500");
  await cell(page, "걷기가").fill("71");
  await cell(page, "걷기가").blur();
  await expect.poll(() => f.hit.length).toBeGreaterThan(0);
  await expect(page.locator(".hsave .savest")).toContainText("저장 안 됨", { timeout: 30_000 });
  await shot(page, "sw_naesin_retry");
  await retryFits(page); // 머리 [저장 안 됨] 글자가 테두리에 잘리지 않음(총괄 사진 지적)
  await noFalseSaved(page, /저장했습니다/);
  await expect(cell(page, "걷기가"), "쓴 점수 남음").toHaveValue("71");
  expect(await scoreOf(request, "걷기가")).toBe(88);
  f.off();
  await page.locator(".hsave button.savest").click();
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨");
  await expect.poll(() => scoreOf(request, "걷기가")).toBe(71);
  await page.reload();
  await expect(cell(page, "걷기가")).toHaveValue("71", { timeout: 15_000 });
});

test("붙여넣기: 서버 오류·끊김이면 실패 알림 · 저장됨 아님 · 서버 그대로(칸은 서버 값) → 다시 붙여넣으면 저장 · 새로 고쳐도 그대로", async ({ page, request }) => {
  await open(page);
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "naesinPaste", how);
    await pasteAt(page, "걷기중 중2 걷기가 점수", "61\n62\n");
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    await expect(failShown(page).first(), `${how}: 실패 알림`).toBeVisible();
    await noFalseSaved(page, /붙여넣어 저장했습니다/);
    expect([await scoreOf(request, "걷기가"), await scoreOf(request, "걷기나")], `${how}: 서버 그대로`).toEqual([71, 88]);
    f.off();
  }
  await pasteAt(page, "걷기중 중2 걷기가 점수", "61\n62\n");
  await expect(lastToast(page)).toContainText("2칸을 붙여넣어 저장했습니다");
  await page.reload();
  await expect(cell(page, "걷기나")).toHaveValue("62", { timeout: 15_000 });
  await expect(cell(page, "걷기가")).toHaveValue("61");
});

test("새 줄: 서버 오류·끊김이면 실패 알림 · 새 줄에 고른 학교·쓴 점수가 남음 · 줄 안 생김 → 다시 고르면 저장 · 새로 고쳐도 그대로", async ({ page, request }) => {
  await open(page);
  await page.getByRole("button", { name: "+ 줄 추가" }).click();
  await page.getByRole("menuitem", { name: "1줄" }).click();
  const nr = { school: page.getByLabel("새 줄 학교").first(), grade: page.getByLabel("새 줄 학년").first(), score: page.getByLabel("새 줄 점수").first(), name: page.getByLabel("새 줄 이름").first() };
  await nr.school.selectOption({ label: "걷기중" });
  await nr.grade.selectOption("2");
  await nr.score.fill("77");
  const pick = async () => { await nr.name.fill("걷기다"); await page.getByRole("option", { name: /^걷기다/ }).first().click(); };
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "naesinRowAdd", how);
    await pick();
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    await expect(failShown(page).first(), `${how}: 실패 알림`).toBeVisible();
    await noFalseSaved(page, /저장했습니다/);
    await expect(nr.score, `${how}: 쓴 점수 남음`).toHaveValue("77");
    await expect(cell(page, "걷기다"), `${how}: 줄 안 생김`).toHaveCount(0);
    expect((await rows(request)).length).toBe(2);
    f.off();
  }
  await pick();
  await expect(cell(page, "걷기다")).toHaveValue("77");
  await expect.poll(() => scoreOf(request, "걷기다")).toBe(77);
  await page.reload();
  await expect(cell(page, "걷기다")).toHaveValue("77", { timeout: 15_000 });
});

test("끝: 내신 영역 다시 끄기", () => {
  sql(`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'scores_naesin'`);
});
