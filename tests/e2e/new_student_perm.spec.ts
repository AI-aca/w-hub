// 입력 권한 하나만 있는 선생님도 그 영역의 넣는 길에서 명부에 없는 새 학생을 넣는다(원장님 결정 2026-12-28).
//   길 넷: 내신 이름 칸 · 입시 [+ 학생 등록] · 모의고사 [학생 넣기] · 실전특강 반편성 [학생 넣기]. 넣기 → 새로 고침 → 학생 명단 · 학생 한 명 화면 → 같은 이름 또 넣기.
// 자료는 모두 지어낸 가상 자료. 영역은 이 시험 DB 에서만 켠다. 사진은 SHOTS_DIR 아래 nsp_*.
import { execFileSync } from "node:child_process";
import { expect as base, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { shot, shotNames } from "./save_walk_kit";

const expect = base.configure({ timeout: 30_000 });
test.describe.configure({ mode: "serial", timeout: 180_000 });
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(resetDb);
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const S: J = {}, YEAR = 2026;
const call = (rq: APIRequestContext, action: string, body: J = {}, tk = S.owner) => apiCall(rq, action, body, tk, "weiz");
const found = async (rq: APIRequestContext, name: string) => ((await call(rq, "studentList")).rows as J[]).filter((r) => r.name === name);
const naesin = () => `/#/weiz/naesin?c=${S.cid}&y=${YEAR}&s=${encodeURIComponent("수학")}&e=${encodeURIComponent("1-중간")}`;
const reg = (page: Page) => page.getByRole("dialog", { name: "학생 등록" });
/** [학생 등록] 창에서 한 명 */
async function register(page: Page, name: string): Promise<void> {
  await reg(page).getByLabel("1번째 줄 이름").fill(name);
  await reg(page).getByLabel("1번째 줄 학교").fill("가상넣중");
  await reg(page).getByLabel("1번째 줄 학년").selectOption({ label: "중2" });
  await reg(page).getByRole("button", { name: "등록", exact: true }).click();
}

test("준비: 영역 켜기 · 입력 권한 하나만 있는 선생님 넷 · 내신 시험 · 모의고사 · 실전특강 과정", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('students', 'scores_naesin', 'scores_mock', 'admission', 'class')`);
  shotNames();
  S.owner = await token(request, "owner@test.kr", "원장");
  S.cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  for (const [k, area, center] of [["nsn", "scores_naesin", true], ["adm", "admission", true], ["mock", "scores_mock", false], ["cls", "class", false]] as [string, string, boolean][]) {
    await call(request, "userSave", { email: `np-${k}@test.kr`, name: "가상입력샘", status: "approved", memberships: [{ workspace_id: "weiz", area, role: "editor", ...(center ? { center_ids: [S.cid] } : {}) }] });
  }
  await call(request, "naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '가상넣중', '중')`);
  await call(request, "naesinExamEnsure", { center_id: S.cid, school_year: YEAR, semester: 1, period: "중간", subject: "수학" });
  S.mock = (await call(request, "mockCreate", { school_year: 2051, round: 1, title: "가상 넣기 1차" })).id;
  const [area] = (await call(request, "mockGet", { id: S.mock })).exam.areas.math;
  S.item = (await call(request, "mockItemAdd", { id: S.mock, subject: "math", items: [{ no: "1", area, max: 10 }] })).items[0].id;
  await call(request, "classSetup", { kind: "course", name: "가상 넣기과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "가상 넣기학기", starts_on: "2026-12-01", ends_on: "2027-02-28" });
  S.term = (await call(request, "classMeta")).terms[0].id;
});

test("내신 입력만: 이름 칸에서 새 학생을 만들고 그 줄이 저장됨 · 새로 고쳐도 그대로", async ({ page, request }) => {
  await openAs(page, "np-nsn@test.kr", naesin(), 60_000);
  await page.getByRole("button", { name: "+ 줄 추가" }).click();
  await page.getByRole("menuitem", { name: "1줄" }).click();
  await page.getByLabel("새 줄 학교").first().selectOption({ label: "가상넣중" }); await page.getByLabel("새 줄 학년").first().selectOption("2");
  await page.getByLabel("새 줄 이름").first().click();
  await page.keyboard.type("넣기가", { delay: 60 });
  await expect(page.getByText("명부에 '넣기가' 학생이 없습니다.")).toBeVisible();
  await shot(page, "nsp_1_naesin");
  // 앞 사진 끝
  await page.getByRole("option", { name: /명부에 새 학생으로 만들기/ }).click();
  await page.getByRole("dialog", { name: "명부에 새 학생 만들기" }).getByRole("button", { name: "만들고 고르기" }).click();
  await expect(page.getByLabel("가상넣중 중2 넣기가 점수", { exact: true })).toBeVisible();
  await page.getByLabel("가상넣중 중2 넣기가 점수", { exact: true }).fill("100"); await page.keyboard.press("Tab");
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨");
  await page.reload();
  await expect(page.getByLabel("가상넣중 중2 넣기가 점수", { exact: true })).toHaveValue("100");
  expect((await found(request, "넣기가")).length).toBe(1);
});

test("입시 입력만: [+ 학생 등록]으로 새 학생을 입시 명단까지 · 새로 고쳐도 그대로", async ({ page, request }) => {
  await openAs(page, "np-adm@test.kr", "/#/weiz/record?y=", 60_000);
  await expect(page.locator("main .empty, main td.empty").first()).toBeVisible();
  await shot(page, "nsp_2_admission");
  // 앞 사진 끝
  await page.locator(".head").getByRole("button", { name: "+ 학생 등록" }).click();
  await expect(reg(page).getByLabel("영재학교·과학고 입시 등록까지 함께")).toBeChecked();
  await expect(reg(page).getByRole("tab", { name: "입시 명단에 넣기" })).toBeVisible(); // 원장님 결정 12-28: 입시 입력 권한만 있어도 맡은 센터 학생은 넣음
  await shot(page, "nsp_2_admission_dialog");
  await register(page, "넣기나");
  await expect(page.locator("#toasts")).toContainText("1명을 등록했습니다.");
  const line = page.locator("main table.t tbody tr", { hasText: "넣기나" });
  await expect(line).toBeVisible();
  await page.reload();
  await expect(line).toBeVisible();
  expect((await found(request, "넣기나")).length).toBe(1);
});

test("입시 입력만: 이미 명부에 있는 학생을 골라 입시 명단에 · 맡은 센터 학생만 보임 · 같은 이름을 새로 쓰면 이미 있는 학생으로 고를 수 있음", async ({ page, request }) => {
  const cs = ((await call(request, "me")).centers as J[]).filter((c) => c.workspace_id === "weiz"), other = cs.find((c) => c.id !== S.cid)!.id;
  for (const [name, c] of [["있던가", S.cid], ["있던나", S.cid], ["있던먼", other]] as [string, number][]) await call(request, "studentSave", { name, school_name: "가상넣중", center_id: c, entry_year: YEAR - 1 });
  await openAs(page, "np-adm@test.kr", "/#/weiz/record?y=", 60_000);
  await page.locator(".head").getByRole("button", { name: "+ 학생 등록" }).click();
  await expect(reg(page).getByLabel("1번째 줄 이름")).toBeVisible();
  await shot(page, "exs_1_window");
  // 앞 사진 끝(이미 있는 학생)
  await reg(page).getByRole("tab", { name: "입시 명단에 넣기" }).click();
  await reg(page).getByLabel("학생 검색").fill("있던");
  await expect(reg(page).getByRole("radio", { name: /있던가/ })).toBeVisible();
  await expect(reg(page).getByRole("radio", { name: /있던먼/ }), "맡지 않은 센터 학생은 보이지 않음").toHaveCount(0);
  await reg(page).getByRole("radio", { name: /있던가/ }).check();
  await shot(page, "exs_2_pick");
  await reg(page).locator('[data-act="reg-pick-save"]').click();
  await expect(reg(page)).toHaveCount(0);
  const line = (n: string) => page.locator("main table.t tbody tr", { hasText: n });
  await expect(line("있던가")).toBeVisible();
  await shot(page, "exs_3_list");
  // 같은 이름을 새 학생으로 쓰면 묻고, '이미 있는 학생으로'를 고르면 새로 만들지 않고 명단에 넣음
  await page.locator(".head").getByRole("button", { name: "+ 학생 등록" }).click();
  await register(page, "있던나");
  await expect(reg(page)).toContainText("같은 학생으로 보입니다");
  await reg(page).getByRole("radio", { name: /이미 있는 학생으로/ }).check();
  await shot(page, "exs_4_same");
  await reg(page).getByRole("button", { name: "등록", exact: true }).click();
  await expect(line("있던나")).toBeVisible();
  await page.reload();
  for (const n of ["있던가", "있던나"]) { await expect(line(n)).toBeVisible(); expect((await found(request, n)).length, `${n} 은 한 명 그대로`).toBe(1); }
});

test("모의고사 입력만: [학생 넣기] 창에서 등록하면 그 창에 골라진 채로 돌아와 바로 응시자로 넣음", async ({ page, request }) => {
  await openAs(page, "np-mock@test.kr", `/#/weiz/mock/${S.mock}/input`, 60_000);
  await page.getByRole("button", { name: "+ 학생 넣기" }).first().click();
  const dlg = page.getByRole("dialog", { name: "학생 넣기" });
  await dlg.getByLabel("이름 검색").fill("넣기다"); await dlg.getByRole("button", { name: "검색" }).click();
  await expect(dlg).toContainText("넣을 학생이 없습니다");
  await shot(page, "nsp_3_mock");
  // 앞 사진 끝
  await dlg.getByRole("button", { name: "명부에 새 학생 등록" }).click();
  await register(page, "넣기다");
  await expect(reg(page)).toHaveCount(0);
  await expect(dlg.locator("label.item", { hasText: "넣기다" }).getByRole("checkbox")).toBeChecked();
  await shot(page, "nsp_3_mock_picked");
  await dlg.getByRole("button", { name: "1명 넣기" }).click();
  await expect(page.locator("main")).toContainText("넣기다");
  await page.reload();
  await expect(page.locator("main")).toContainText("넣기다");
  expect((await found(request, "넣기다")).length).toBe(1);
  // 같은 이름을 또: 묻고, '이미 있는 학생으로'를 고르면 새로 만들지 않음
  await page.getByRole("button", { name: "+ 학생 넣기" }).first().click();
  await dlg.getByRole("button", { name: "명부에 새 학생 등록" }).click();
  await register(page, "넣기다");
  await expect(reg(page)).toContainText("같은 학생으로 보입니다");
  await shot(page, "nsp_3_mock_same");
  await reg(page).getByRole("radio", { name: /이미 있는 학생으로/ }).check();
  await reg(page).getByRole("button", { name: "등록", exact: true }).click();
  await expect(reg(page)).toHaveCount(0);
  expect((await found(request, "넣기다")).length).toBe(1);
});

test("실전특강 입력만: 반편성 [학생 넣기] 창에서 등록하면 골라진 채로 돌아와 바로 수강생으로 넣음", async ({ page, request }) => {
  await openAs(page, "np-cls@test.kr", `/#/weiz/class/${S.term}/roster`, 60_000);
  await page.getByRole("button", { name: "+ 학생 넣기" }).click();
  const dlg = page.getByRole("dialog", { name: "학생 넣기" });
  await dlg.getByLabel("학생 검색").fill("넣기라"); await dlg.getByRole("button", { name: "검색" }).click();
  await expect(dlg).toContainText("명부에 없으면");
  await shot(page, "nsp_4_class");
  // 앞 사진 끝
  await dlg.getByRole("button", { name: "명부에 새 학생 등록" }).click();
  await register(page, "넣기라");
  await expect(reg(page)).toHaveCount(0);
  await expect(dlg.locator("label.item", { hasText: "넣기라" }).getByRole("checkbox")).toBeChecked();
  await shot(page, "nsp_4_class_picked");
  await dlg.getByRole("button", { name: "넣기", exact: true }).click();
  await expect(page.locator("main")).toContainText("넣기라");
  await page.reload();
  await expect(page.locator("main")).toContainText("넣기라");
  expect((await found(request, "넣기라")).length).toBe(1);
});

test("원장: 네 길로 넣은 학생이 학생 명단과 학생 한 명 화면에 같은 학생으로 보임 · 만든 분과 화면이 변경 기록에", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", "/#/weiz/students?y=all&k=all", 60_000);
  for (const n of ["넣기가", "넣기나", "넣기다", "넣기라"]) await expect(page.locator("main table tbody tr", { hasText: n })).toHaveCount(1);
  await shot(page, "nsp_5_students");
  // 앞 사진 끝
  const [a] = await found(request, "넣기가");
  await page.goto(`/#/weiz/students/${a.id}/scores`);
  await expect(page.locator("main")).toContainText("넣기가");
  const g = await call(request, "studentGet", { id: a.id });
  expect([g.student.school_name, g.student.entry_year]).toEqual(["가상넣중", YEAR - 1]);
  // 통계에도 같은 학생
  await page.goto("/#/weiz/naesin/stats");
  await page.getByLabel("센터").selectOption({ value: String(S.cid) });
  await expect(page.locator(".main .card", { hasText: "학교·학년별" }).locator("tbody tr", { hasText: "가상넣중" })).toContainText("100");
  const taker = ((await call(request, "mockGet", { id: S.mock })).takers as J[]).find((t) => t.name === "넣기다")!;
  await call(request, "mockCell", { id: S.mock, attempt_id: taker.id, item_id: S.item, value: 7, from: null });
  await page.goto(`/#/weiz/mock/${S.mock}/total`);
  await expect(page.getByRole("table", { name: "종합성적" }).locator("tbody tr", { hasText: "넣기다" })).toHaveCount(1);
  await shot(page, "nsp_6_mock_total");
});
