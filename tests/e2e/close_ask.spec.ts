// 고친 채로 창 아래 [닫기]를 누르면(고칠 것 틀51 · 646 뒤, 12-28): ✕ · Esc 와 같이 먼저 묻고, [취소]면 쓴 글이 그대로, 고친 것이 없으면 묻지 않고 닫힘.
//   [저장]을 누르고 답이 오는 동안 더 고친 것이 남은 때도 같음. 점수 직접 넣기의 [고치기 그만두기]와 성적표 코멘트(다음 학생 · 닫기)도 같이 본다.
//   자료는 모두 지어낸 가상 자료(시험 DB). 입시 · 온라인 진단 영역은 이 시험 DB 에서만 켠다.
import { execFileSync } from "node:child_process";
import { expect as base, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, openAs as open, shooter } from "./daily_kit";
import { diagAccounts, diagPaper, diagTake, WS } from "./diag_kit";
import { resetDb } from "./fixtures";
import { lateAnswer, MORE } from "./more_kit";
import { testDb } from "./test_db";

test.describe.configure({ timeout: 300_000 });
const expect = base.configure({ timeout: 30_000 });
const db = testDb();
test.afterAll(() => db.end());
const S: J = {}, OWNER = "owner@test.kr";
const shot = shooter("close_ask");
const openAs = async (page: Page, path: string) => { await page.setViewportSize({ width: 1707, height: 897 }); await open(page, OWNER, path, 90_000); };
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const call = (rq: APIRequestContext, action: string, body: J = {}, ws = "weiz") => apiCall(rq, action, body, S.T.owner, ws);

test.beforeAll(async ({ request }) => {
  test.setTimeout(300_000);
  resetDb();
  S.T = await diagAccounts(request, "ca");
  S.p = await diagPaper(request, S.T.owner, "가상 닫기 진단", 40);
  for (const n of ["가상닫기하나", "가상닫기두리"]) await diagTake(request, S.T.de, S.p.pid, n, { [S.p.q[0]]: "2" });
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", "update core.workspace_areas set ready = true where area = 'admission' and workspace_id in ('weiz', 'yonsei')"], { stdio: "inherit" });
  const cs = (await call(request, "me")).centers as J[];
  for (const ws of ["weiz", "yonsei"]) {
    const id = (await call(request, "studentSave", { name: "가상닫기", center_id: cs.find((c) => c.workspace_id === ws)!.id, school_name: "가상중학교" }, ws)).id;
    await call(request, "studentTrackSave", { student_id: id, school_year: 2028 }, ws);
  }
  await db`insert into admission.materials (workspace_id, kind, school_name, file_name, storage_bucket, storage_path, file_size, created_by) values ('weiz', 'guide', '', '가상 요강.pdf', 'materials', 'weiz/close-1.pdf', 1000, ${OWNER})`;
  await call(request, "admMockDaySave", { school_year: 2028, kind: "gifted", day_date: "2027-07-10", category: "", start_time: "09:00", end_time: "10:00", slot_minutes: 30, breaks: [], interviewers: ["면접관 1"] });
});

const asks = (page: Page) => dlg(page, "닫을까요?");
const shutBtn = (box: Locator) => box.locator(".df").getByRole("button", { name: "닫기", exact: true });
/** 고친 칸이 남은 창: [닫기] → 물음 → [취소]면 그대로 → 다시 [닫기] → [버리고 닫기] */
async function keeps(page: Page, box: Locator, field: Locator, v: string, pic: string): Promise<void> {
  await shutBtn(box).click();
  await page.waitForTimeout(500);
  await shot(page, pic);
  await expect(asks(page), "고친 채로 [닫기]면 먼저 물음").toBeVisible({ timeout: 5_000 });
  await asks(page).getByRole("button", { name: "취소", exact: true }).click();
  await expect(asks(page)).toHaveCount(0);
  await expect(field, "[취소]면 쓴 것이 그대로").toHaveValue(v);
  await shutBtn(box).click();
  await asks(page).getByRole("button", { name: "버리고 닫기" }).click();
  await expect(box).toHaveCount(0);
}
/** 고친 것이 없으면 묻지 않고 바로 닫힘(원래 되던 길) */
async function plain(page: Page, box: Locator): Promise<void> {
  await expect(box).toBeVisible();
  await shutBtn(box).click();
  await expect(box, "고친 것이 없으면 바로 닫힘").toHaveCount(0);
  await expect(asks(page)).toHaveCount(0);
}

test("채점 창: 저장하는 동안 더 고친 점수가 남은 채 [닫기]", async ({ page }) => {
  await openAs(page, `/#/${WS}/diag/grading?p=${S.p.pid}`);
  const go = () => page.getByTestId("diag-grading").locator("tr", { hasText: "가상닫기하나" }).getByRole("button", { name: "채점하기" }).click();
  const box = page.getByRole("dialog").filter({ has: page.getByTestId("diag-grade-dlg") }), at = (n: number) => page.getByTestId(`diag-score-${n}`), save = page.getByTestId("diag-grade-save");
  await go(); await plain(page, box);
  // 저장한 뒤에는 묻지 않음
  await go(); await at(3).fill("1"); await save.click(); await expect(page.locator("#toasts")).toContainText("저장했습니다."); await expect(save).toBeDisabled(); await plain(page, box);
  // 저장하는 동안 더 고침
  await expect(page.locator("#toasts .toast"), "앞 알림이 사라진 뒤에 봄").toHaveCount(0);
  await go(); await at(3).fill("2");
  await lateAnswer(page, "diagGradeSave", () => true, 1500);
  const back = page.waitForResponse((q) => (q.request().postData() ?? "").includes('"diagGradeSave"'));
  await save.click(); await at(4).fill("3"); await back;
  await expect(page.getByTestId("typed-more")).toContainText(MORE);
  await expect(page.locator("#toasts .toast.warn")).toContainText(MORE); await expect(page.locator("#toasts .toast.ok"), "남은 것이 있으면 초록 알림 없음").toHaveCount(0);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await keeps(page, box, at(4), "3", "채점_닫기");
});

test("점수 직접 넣기: 넣는 동안 친 다음 학생이 남은 채 다른 화면 · 고치는 중에 [고치기 그만두기]", async ({ page }) => {
  await openAs(page, `/#/${WS}/diag/manual?p=${S.p.pid}`);
  const name = page.getByTestId("diag-man-name"), put = page.getByTestId("diag-man-save"), gram = page.getByTestId("diag-man-sec").getByLabel("문법 점수");
  await page.getByTestId("diag-man-sections").click();
  await name.fill("가상수동하나"); await gram.fill("1");
  await lateAnswer(page, "diagManualSave", () => true, 1500);
  const back = page.waitForResponse((q) => (q.request().postData() ?? "").includes('"diagManualSave"'));
  await put.click(); await name.fill("가상수동두리"); await back;
  await expect(page.getByText("그사이 새로 친 것은 칸에 남겨 두었습니다")).toBeVisible();
  await page.unrouteAll({ behavior: "ignoreErrors" });
  // 다른 화면으로: 물음 → 머무르면 그대로
  await page.evaluate((h) => { location.hash = h; }, `#/${WS}/diag/grading?p=${S.p.pid}`);
  const q = page.getByRole("dialog").filter({ hasText: "직접 넣던 점수를 아직 저장하지 않았습니다" });
  await expect(q).toBeVisible();
  await shot(page, "수동입력_다른화면");
  await q.locator(".df button").first().click();
  await expect(name).toHaveValue("가상수동두리");
  // 고치기: 고친 것이 없으면 바로 그만두고, 있으면 묻는다
  await name.fill("");
  const row = page.getByTestId("diag-man-list").locator("tr", { hasText: "가상수동하나" }).getByRole("button", { name: "고치기" }), stop = page.getByRole("button", { name: "고치기 그만두기" });
  await row.click(); await expect(name).toHaveValue("가상수동하나");
  await stop.click(); await expect(name).toHaveValue(""); await expect(stop).toHaveCount(0);
  await row.click(); await expect(name).toHaveValue("가상수동하나"); await name.fill("가상수동하나고침");
  await stop.click();
  await page.waitForTimeout(500);
  await shot(page, "수동입력_그만두기");
  const d = dlg(page, "고치기 그만두기");
  await expect(d, "고친 채로 그만두면 먼저 물음").toBeVisible({ timeout: 5_000 });
  await d.getByRole("button", { name: "계속 고치기" }).click();
  await expect(name).toHaveValue("가상수동하나고침");
  await stop.click(); await d.getByRole("button", { name: "버리고 그만두기" }).click();
  await expect(name).toHaveValue(""); await expect(stop).toHaveCount(0);
});

test("성적표 코멘트: 저장하는 동안 더 쓴 글이 남은 채 다음 학생 · 닫기", async ({ page }) => {
  await openAs(page, `/#/${WS}/diag/report?p=${S.p.pid}`);
  await page.getByTestId("diag-report-list").locator("tbody tr").first().getByRole("button", { name: "보기" }).click();
  const v = dlg(page, "진단 성적표"), f = v.getByTestId("diag-comment-overall"), save = v.locator(".dr-edit", { has: page.getByTestId("diag-comment-overall") }).getByRole("button", { name: "저장", exact: true });
  await f.fill("가상 코멘트");
  await lateAnswer(page, "diagCommentSave", () => true, 1500);
  const back = page.waitForResponse((q) => (q.request().postData() ?? "").includes('"diagCommentSave"'));
  await save.click(); await f.fill("가상 코멘트에 이어 쓴 글"); await back;
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await expect(v.getByText(MORE).first()).toBeVisible();
  for (const [btn, pic] of [[/다음 학생/, "코멘트_다음학생"], [/^닫기$/, "코멘트_닫기"]] as const) {
    await v.getByRole("button", { name: btn }).click();
    const q = page.getByRole("dialog").filter({ hasText: /저장(하지|되지)/ }).last();
    await expect(q.locator(".df button").first()).toBeVisible();
    await shot(page, pic);
    await q.locator(".df button").first().click();
    await expect(f, "머무르면 쓴 글이 그대로").toHaveValue("가상 코멘트에 이어 쓴 글");
  }
});

for (const [ws, lab] of [["weiz", "수학 선생님"], ["yonsei", "담당 선생님"]] as const) test(`입시 정보 창(${ws === "weiz" ? "작업공간 A" : "작업공간 B"})`, async ({ page }) => {
  await openAs(page, `/#/${ws}/apply?y=all`);
  const box = dlg(page, "지원학교 · 담당"), go = () => page.getByRole("button", { name: /지원학교 · 담당 고치기$/ }).click(), f = box.getByLabel(lab, { exact: true });
  await go(); await plain(page, box);
  await go(); await f.fill("가상 선생님"); await keeps(page, box, f, "가상 선생님", `입시정보_${ws === "weiz" ? "A" : "B"}`);
});

test("입학요강 파일 고치기 · 모의면접 날짜 고치기", async ({ page }) => {
  await openAs(page, "/#/weiz/apply/materials");
  let box = dlg(page, "파일 고치기"), f = box.getByLabel("파일 이름");
  const mat = () => page.getByRole("button", { name: /^가상 .*고치기$/ }).click();
  await mat(); await plain(page, box);
  await mat(); await f.fill("가상 요강 새 이름.pdf"); await keeps(page, box, f, "가상 요강 새 이름.pdf", "요강");
  await page.goto("/#/weiz/interview/mock?kind=gifted");
  box = dlg(page, "날짜 고치기"); f = box.getByLabel("면접관", { exact: true });
  const day = () => page.locator('[data-act="mock-day-edit"]').click();
  await day(); await plain(page, box);
  await day(); await f.fill("가상 면접관 갑, 가상 면접관 을"); await keeps(page, box, f, "가상 면접관 갑, 가상 면접관 을", "모의면접");
});

test("학생 등록 창: 등록하는 동안 칸이 잠겨 이어 쓴 글이 말없이 사라지지 않음 · 실패하면 쓴 글이 남고 다시 고칠 수 있음", async ({ page }) => {
  await openAs(page, "/#/weiz/students/new");
  const box = dlg(page, "학생 등록"), name = box.getByLabel("1번째 줄 이름"), memo = box.getByLabel("메모", { exact: true });
  await expect(name).toBeVisible();
  await name.fill("가상잠금이"); await memo.fill("처음 메모");
  const go = () => box.getByRole("button", { name: "등록", exact: true }).click();
  // 실패: 잠겼다가 풀리고 글은 그대로
  await page.route("**/api", async (r) => { if ((r.request().postData() ?? "").includes('"studentBulkSave"')) { await new Promise((f) => setTimeout(f, 800)); await r.abort(); } else await r.fallback(); });
  await go();
  await expect(box.locator(".db"), "등록하는 동안 잠김").toHaveAttribute("inert", "");
  await expect(box.locator(".db")).not.toHaveAttribute("inert", "");
  await expect(memo).toHaveValue("처음 메모");
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await memo.fill("고친 메모");
  // 됨: 답을 기다리는 동안 이어 칠 수 없음 → 저장된 글 = 화면에 보이던 글
  await lateAnswer(page, "studentBulkSave", () => true, 1500);
  await go();
  await expect(box.locator(".db")).toHaveAttribute("inert", "");
  await memo.focus(); await page.keyboard.type(" 이어 쓴 글");
  await shot(page, "학생등록_저장중");
  await expect(memo).toHaveValue("고친 메모");
  await expect(box).toHaveCount(0);
  const [st] = await db`select name from people.students where name = '가상잠금이'`;
  expect(st?.name).toBe("가상잠금이");
});
