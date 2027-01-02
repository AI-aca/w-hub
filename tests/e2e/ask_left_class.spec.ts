// 저장을 누르고 서버의 답을 기다리는 사이 화면을 옮겼을 때(할 일 142번 · 실전특강과 관리):
//   넣은 값을 두고 묻는 창과 못 한 까닭을 알리는 창은 옮긴 화면에서도 뜨고 무엇의 것인지 적혀 있다(막으면 넣은 값이 말없이 버려진다). 다시 누르면 되는 일의 창(반 옮기기 · 새 학기 반 적용)은 뜨지 않고 그렇다고 알린다. 자료는 모두 지어낸 가상 자료.
import { expect as base, type Page, test } from "@playwright/test";
import { type Base, type Call, caller, day, OWNER, seedCourse, WS } from "./class_walk_kit";
import { type J, openAs, shooter } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdNext } from "./hold_kit";
import { testDb } from "./test_db";

const expect = base.configure({ timeout: 30_000 }), snap = shooter("ask_left_class", false), TOLD = "화면을 옮기셔서 묻지 않았습니다. 하려던 일은 하지 않았습니다.", OUT = "#/weiz/students";
let call: Call, S: Base, ses = 0, next = 0;
test.describe.configure({ timeout: 150_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 30_000 });
test.beforeEach(async ({ playwright }) => {
  await resetDb(); call = await caller(playwright);
  S = await seedCourse(call, { name: "가상 떠남과정", term: [day(-30), day(20)], classes: ["가상가반", "가상나반", "가상다반"], subjects: [["가상기하", "수학"], ["가상대수", "수학"]], students: [["가상떠남일", "가상가반"], ["가상떠남이", null]] });
  await call("classSetup", { kind: "term", course_id: S.course, name: "가상다음학기", starts_on: day(30), ends_on: day(90) }); next = ((await call("classMeta")).terms as J[]).find((t) => t.name === "가상다음학기")!.id;
  ses = (await call("sessionSave", { term_id: S.term, on_date: day(0), start_t: "18:00", end_t: "20:00", week_label: "1주차", cells: [{ class_id: S.cls["가상가반"], subject_id: S.sub["가상기하"], staff_id: null, note: "" }] })).sessions[0].id;
});
const shot = async (p: Page, n: string) => { for (const w of [1280, 1707]) { await p.setViewportSize({ width: w, height: 897 }); await snap(p, `${n}_${w}`); } };
const dlg = (p: Page, name?: string) => name ? p.getByRole("dialog", { name }) : p.locator("dialog[open]").last(), said = (p: Page) => p.locator("#toasts");
const field = (p: Page, name: string) => dlg(p).locator("label.fld", { hasText: name }).locator("select, input").first();
const press = (p: Page, name: string) => dlg(p).getByRole("button", { name, exact: true }).click();
const meta = async (kind: string, id: number) => ((await call("classMeta"))[kind] as J[]).find((x) => x.id === id)!;
const score = () => call("recordSave", { session_id: ses, class_id: S.cls["가상가반"], student_id: S.stu["가상떠남일"], field: "test", value: 80 });
const cell = async () => ((await call("classTerm", { term_id: S.term })).sessions as J[])[0]!.cells[0] as J | undefined;
/** 답을 붙잡아 둔 채 누르고, 학생 메뉴로 옮긴 뒤 답을 놓음. 창에서 저장하는 중이면 "옮겨도 저장은 끝까지 됩니다"에 [옮기기] */
async function leave(p: Page, action: string, go: () => Promise<void>): Promise<void> {
  const h = await holdNext(p, action); await go(); await expect.poll(h.held).toBe(true);
  const box = await p.locator("dialog[open]").count();
  await p.evaluate((x) => { location.hash = x; }, OUT); if (box) { await expect(dlg(p)).toContainText("옮겨도 저장은 끝까지 됩니다"); await press(p, "옮기기"); } await expect(p).toHaveURL(/#\/weiz\/students/); await expect(p.locator("dialog[open]")).toHaveCount(0); await expect(p.getByLabel("학생 검색").or(p.locator("main .head")).first()).toBeVisible(); h.free();
}
const quiet = async (p: Page) => { await expect(said(p)).toContainText(TOLD); await p.waitForTimeout(1000); await expect(p.locator("dialog[open]")).toHaveCount(0); };

test("과목의 구분: 점수가 든 과목이면 옮긴 화면에서도 과목 이름을 적어 묻고, [구분 바꾸기]를 누르면 저장됨", async ({ page: p }) => {
  await score(); await openAs(p, OWNER, `/#/${WS}/class/${S.term}/setup`, 45_000); await p.getByRole("button", { name: "가상기하 고치기" }).click(); await field(p, "구분").selectOption("과학");
  await leave(p, "setupCell", () => press(p, "저장"));
  await expect(dlg(p, "점수가 든 과목의 구분")).toContainText("가상기하에 학생 1명의 점수"); await expect(said(p)).not.toContainText(TOLD); await shot(p, "1_구분"); await press(p, "구분 바꾸기");
  await expect.poll(async () => (await meta("subjects", S.sub["가상기하"]!)).category).toBe("과학");
});
test("날짜별 수업의 과목: 점수가 든 수업이면 옮긴 화면에서도 어느 날 어느 반인지 적어 묻고, [과목 바꾸기]를 누르면 과목과 메모가 저장됨", async ({ page: p }) => {
  await score(); await openAs(p, OWNER, `/#/${WS}/class/${S.term}/detail`, 45_000); await p.getByRole("button", { name: /18:00 가상가반 칸 고치기$/ }).click(); await field(p, "과목").selectOption({ label: "가상대수" }); await field(p, "메모").fill("가상 메모");
  await leave(p, "sessionCellSave", () => press(p, "저장"));
  await expect(dlg(p, "점수가 든 수업의 과목")).toContainText(/18:00 가상가반: 이 수업에 학생 1명의 점수/); await expect(said(p)).not.toContainText(TOLD); await shot(p, "2_과목"); await press(p, "과목 바꾸기");
  await expect.poll(async () => { const c = await cell(); return [c?.subject_id, c?.note]; }).toEqual([S.sub["가상대수"], "가상 메모"]);
});
test("반 '목록에 보이기' 끄기: 수강 중인 학생이 있어 못 숨긴 까닭을 옮긴 화면에서도 반 이름과 함께 알림. 먼저 들어간 이름을 두고 '하지 않았습니다'라고 하지 않음", async ({ page: p }) => {
  await openAs(p, OWNER, `/#/${WS}/class/${S.term}/setup`, 45_000); await p.getByRole("button", { name: "가상가반 고치기" }).click(); await field(p, "이름").fill("가상가반새"); await dlg(p).getByText("목록에 보이기", { exact: true }).click();
  await leave(p, "setupCell", () => press(p, "저장"));
  await expect(dlg(p, "반 숨기기 전에")).toContainText("가상가반: 이 반에 수강 중인 학생 1명이 있습니다."); await expect(said(p)).not.toContainText(TOLD); await shot(p, "3_숨기기"); await press(p, "취소");
  const k = await meta("classes", S.cls["가상가반"]!); expect([k.name, k.active]).toEqual(["가상가반새", true]);
});
test("칸 비우기: 전에 둔 표시가 막으면 옮긴 화면에서도 누구의 칸인지 알리고, [닫기]면 그대로", async ({ page: p }) => {
  const db = testDb(); try { await db`insert into class.review_scores (term_id, subject_id, student_id, no, score, state, class_id, session_id) values (${S.term}, ${S.sub["가상기하"]!}, ${S.stu["가상떠남일"]!}, 1, null, '미응시', ${S.cls["가상가반"]!}, ${ses})`; } finally { await db.end(); }
  await openAs(p, OWNER, `/#/${WS}/class/${S.term}/detail`, 45_000); await p.getByRole("button", { name: /18:00 가상가반 칸 고치기$/ }).click();
  await leave(p, "sessionCellSave", () => press(p, "칸 비우기"));
  await expect(dlg(p, "전에 둔 표시가 남아 있습니다")).toContainText("가상가반 칸을 비울 수 없습니다. 학생 1명(가상떠남일)"); await expect(said(p)).not.toContainText(TOLD); await shot(p, "4_표시"); await dlg(p).getByRole("button", { name: "닫기", exact: true }).last().click(); expect((await cell())?.subject_id).toBe(S.sub["가상기하"]);
});
test("관리 › 학교 이름: 그 이름으로 적힌 학생이 있으면 옮긴 화면에서도 학교 이름을 적어 묻고, [함께 바꾸기]를 누르면 저장됨", async ({ page: p }) => {
  await call("schoolSave", { name: "가상옛길중", level: "중", center_id: S.cen }); await call("studentSave", { name: "가상학교생", center_id: S.cen, school_name: "가상옛길중" });
  await openAs(p, OWNER, `/#/${WS}/admin/org`, 45_000); await p.locator("[data-org=school]").getByRole("button", { name: "가상옛길중 고치기" }).click(); await dlg(p).getByLabel("이름 (40자까지)").fill("가상새길중");
  await leave(p, "schoolSave", () => press(p, "저장"));
  await expect(dlg(p, "학생의 학교도 함께 바꿀까요?")).toContainText("학교가 '가상옛길중'으로 적힌 학생이 1명"); await expect(said(p)).not.toContainText(TOLD); await shot(p, "5_학교"); await press(p, "함께 바꾸기");
  await expect.poll(async () => ((await call("orgList")).schools as J[]).map((x) => x.name)).toContain("가상새길중");
});
test("새 학기에 넣기: 미리 보기를 기다리는 사이 옮기면 적용 창이 뜨지 않고 알림", async ({ page: p }) => {
  await openAs(p, OWNER, `/#/${WS}/class/${S.term}/roster/next/${next}`, 45_000);
  await leave(p, "nextPreview", () => p.getByRole("button", { name: "새 학기에 넣기", exact: true }).click()); await quiet(p); await shot(p, "6_새학기");
});
test("반 고르기: 첫 반의 저장이 도는 사이 다른 반을 고르고 옮기면 반 옮기기 창이 뜨지 않고 알림. 그대로 있으면 저장 뒤 창이 뜸", async ({ page: p }) => {
  await call("sessionDelete", { term_id: S.term, session_id: ses }).catch(() => null); // 지난 수업이 없어야 첫 반이 칸 저장으로 들어간다
  const box = p.getByLabel("가상떠남이 반", { exact: true }), at = async () => ((await call("rosterList", { course_id: S.course })).rows as J[]).find((r) => r.student_id === S.stu["가상떠남이"])!.class_id;
  const two = async (a: string, b: string) => { await box.selectOption(String(S.cls[a])); await box.selectOption(String(S.cls[b])); };
  await openAs(p, OWNER, `/#/${WS}/class/${S.term}/roster`, 45_000); await expect(box).toBeVisible(); await leave(p, "rosterSave", () => two("가상가반", "가상나반")); await quiet(p); await shot(p, "7_반고르기"); expect(await at()).toBe(S.cls["가상가반"]);
  await p.unrouteAll({ behavior: "ignoreErrors" }); await call("rosterSave", { course_id: S.course, student_id: S.stu["가상떠남이"], field: "class_id", value: null }); await p.evaluate((h) => { location.hash = h; }, `#/${WS}/class/${S.term}/roster`); await p.reload(); await expect(box).toHaveValue("");
  const h = await holdNext(p, "rosterSave"); await two("가상가반", "가상나반"); await expect.poll(h.held).toBe(true); await p.waitForTimeout(500); await expect(p.locator("dialog[open]")).toHaveCount(0); h.free(); await expect(dlg(p, "반 옮기기 · 휴회")).toBeVisible(); await expect(said(p)).not.toContainText(TOLD);
});
/** 다른 창에서 바꾼다: 저장하면 '다른 창에서 바뀜'으로 거절되게 */
const other = {
  학교: async (n: number) => { const x = ((await call("orgList")).schools as J[]).find((y) => y.name === "가상겹침중")!; await call("schoolSave", { ...x, level: ["고", "초", "중"][n] }); },
  계정: async (n: number) => { const x = ((await call("userList")).users as J[]).find((y) => y.email === "left-u@test.kr")!; await call("userSave", { ...x, name: "가상다른분" + n }); },
};
for (const [what, screen, list, row, now] of [["학교", "org", "orgList", /가상겹침중/, "중"], ["계정", "users", "userList", /left-u@test.kr/, "가상다른분2"]] as const) test(`관리 › ${what}: 다른 창에서 바뀌어 [다시 불러오기]를 누르고 기다리는 사이 옮기거나 [취소]하면 고치기 창이 다시 열리지 않음. 기다리면 새 값으로 다시 열림`, async ({ page: p }) => {
  if (what === "학교") await call("schoolSave", { name: "가상겹침중", level: "중", center_id: S.cen }); else await call("userSave", { email: "left-u@test.kr", name: "가상계정", status: "approved", memberships: [] });
  const at = "#/" + WS + "/admin/" + screen, d = dlg(p, what + " 고치기"), again = d.getByRole("button", { name: "다시 불러오기" }); await openAs(p, OWNER, "/" + at, 45_000);
  for (const [n, way] of ["옮김", "취소", "기다림"].entries()) {
    await p.getByRole("row", { name: row }).getByRole("button", { name: /고치기$/ }).click(); await expect(d).toBeVisible(); await other[what](n); await press(p, "저장"); await expect(again).toBeVisible();
    const h = await holdNext(p, list); await again.click(); await expect.poll(h.held).toBe(true);
    if (way === "옮김") { await p.evaluate((x) => { location.hash = x; }, OUT); await expect(p).toHaveURL(/#\/weiz\/students/); } else if (way === "취소") await press(p, "취소");
    if (way !== "기다림") await expect(p.locator("dialog[open]")).toHaveCount(0);
    h.free(); await p.waitForTimeout(1500);
    if (way !== "기다림") { await expect(p.locator("dialog[open]"), way + " 뒤에는 다시 열리지 않음").toHaveCount(0); await shot(p, "8_" + what + "_" + way); }
    else { await expect(d).toBeVisible(); await expect(again).toHaveCount(0); if (what === "학교") await expect(d.locator("select").first()).toHaveValue(now); else await expect(d.getByLabel(/^이름/).first()).toHaveValue(now); }
    await p.unrouteAll({ behavior: "ignoreErrors" }); if (way === "옮김") { await p.evaluate((x) => { location.hash = x; }, at); await expect(p.getByRole("row", { name: row })).toBeVisible(); }
  }
});
