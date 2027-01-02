// 담당 선생님이 맡지 않은 반에 학생을 넣거나 옮기기(원장님 결정 12-29): 막지 않고, 넣기 전에 알림 창을 한 번 띄운다 — [넣기]면 들어가고 [취소]면 아무것도 바뀌지 않는다.
//   길: 새 학생의 반 고르기 · 반 옮기기 창(반편성 표에서 · 학생 화면에서) · [바로잡기] · [되돌리기] · 이름 붙여넣기로 여럿 넣기(반은 정하지 않으므로 알림 없음) · 새 학기 반 나누기(관리 권한만).
//   맡은 반이거나 관리 계정이면 묻지 않는다. 다른 선생님 반의 학생을 데려오는 것은 전처럼 막고 까닭을 알린다. 자료는 모두 가상.
import { expect, request as http, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API } from "./urls";

test.describe.configure({ mode: "serial", timeout: 240_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const long = { timeout: 30_000 }, TEACHER = "unown1@test.kr", S: J = {};
const shot = shooter("class_unassigned_own");
const pickOf = (p: Page, kid: string) => p.locator(".main").getByLabel(`${kid} 반`, { exact: true });
const asked = (p: Page) => p.getByRole("dialog", { name: "맡지 않은 반입니다" });
const moveDlg = (p: Page) => p.getByRole("dialog", { name: "반 옮기기 · 휴회" });
const classAt = async (kid: string) => ((await S.call("rosterList", { course_id: S.course })).rows as J[]).find((r) => r.name === kid)?.class_id ?? null;
/** 반을 바꾸는 요청을 센다(취소하면 하나도 없어야 함) */
function writes(p: Page): string[] {
  const L: string[] = [];
  p.on("request", (r) => { if (r.url() === API && r.method() === "POST") { const a = (r.postDataJSON() as J | null)?.action; if (["rosterSave", "classMove", "classUndo"].includes(a)) L.push(a); } });
  return L;
}
const roster = (p: Page, who = TEACHER) => openAs(p, who, `/#/weiz/class/${S.term}/roster`, 60_000);

test.afterAll(async () => { await S.http?.dispose(); });
test.beforeAll(async () => {
  test.setTimeout(240_000); // 준비는 서버 저장이 스무 번 넘어 느린 PC 에서 30초를 넘는다
  resetDb();
  const request = S.http = await http.newContext(); // 시험마다 서버의 지금 반을 물으므로 준비부터 끝까지 하나로
  const owner = await token(request, "owner@test.kr", "원장");
  const call = S.call = (action: string, body: J = {}) => apiCall(request, action, body, owner, "weiz");
  await token(request, TEACHER, "가상강사하나");
  await call("userSave", { email: TEACHER, name: "가상강사하나", status: "approved", memberships: ["class", "scores_weekly", "students"].map((area) => ({ workspace_id: "weiz", area, role: "editor" })) });
  await call("staffSave", { name: "가상강사하나", email: TEACHER });
  await call("staffSave", { name: "가상강사둘" });
  await call("classSetup", { kind: "course", name: "가상 새학생 과정" });
  const course = S.course = (await call("classMeta")).courses[0].id;
  await call("classSetup", { kind: "term", course_id: course, name: "가상 새학생 학기", starts_on: "2026-03-01", ends_on: "2026-06-30" });
  await call("classSetup", { kind: "term", course_id: course, name: "가상 다음 학기", starts_on: "2026-07-01", ends_on: "2026-12-31" });
  await call("classSetup", { kind: "subject", course_id: course, name: "가상대수", category: "수학" });
  for (const n of ["가반", "나반"]) await call("classSetup", { kind: "class", course_id: course, name: n });
  const m = await call("classMeta"), id = (a: string, n: string) => (m[a] as J[]).find((x) => x.name === n)!.id;
  Object.assign(S, { term: id("terms", "가상 새학생 학기"), ga: id("classes", "가반"), na: id("classes", "나반"), kid: {} });
  const cells = [["가반", "가상강사하나"], ["나반", "가상강사둘"]].map(([k, s]) => ({ class_id: id("classes", k), subject_id: m.subjects[0].id, staff_id: id("staff", s) }));
  await call("sessionSave", { term_id: S.term, on_date: "2026-03-18", start_t: "10:00", end_t: "12:00", week_label: "1주", cells });
  for (const n of ["가상새학생", "가상내반", "가상남의반", "가상관리용", "가상여럿하나", "가상여럿둘"]) S.kid[n] = (await call("studentSave", { name: n })).id;
  await call("rosterAdd", { course_id: course, student_ids: ["가상내반", "가상남의반", "가상관리용"].map((n) => S.kid[n]) });
  for (const [n, c] of [["가상내반", S.ga], ["가상남의반", S.na]]) await call("rosterSave", { course_id: course, student_id: S.kid[n], field: "class_id", value: c, from: null });
});

test("새 학생: 맡지 않은 반이면 알림 → [취소]면 그대로 · [넣기]면 들어가고 누가 했는지 남음 → [되돌리기] · 맡은 반은 묻지 않음", async ({ page }) => {
  const KID = "가상새학생";
  await roster(page);
  await page.getByRole("button", { name: "+ 학생 넣기" }).first().click(long);
  const dlg = page.locator("dialog[open]");
  await dlg.getByLabel("학생 검색").fill(KID);
  await dlg.getByRole("button", { name: "검색", exact: true }).click();
  await dlg.getByText(KID).first().click(long);
  await dlg.locator(".btn.pri").click();
  await expect(dlg).toHaveCount(0, long);
  const pick = pickOf(page, KID), saved = page.locator(".main .hsave .savest"), sent = writes(page);
  await expect(pick).toHaveValue("", long);

  // 취소: 보내지 않고 미배정 그대로
  await pick.selectOption({ label: "나반" });
  await expect(asked(page)).toContainText(`나반은 선생님이 맡은 반이 아닙니다. ${KID} 학생을 나반에 넣을까요?`, long);
  await expect(pick).toHaveValue("");
  await shot(page, "1_ask");
  await asked(page).getByRole("button", { name: "취소", exact: true }).click();
  await expect(asked(page)).toHaveCount(0);
  await expect(pick).toHaveValue("");
  expect(sent).toEqual([]);
  expect(await classAt(KID)).toBeNull();

  // 넣기
  await pick.selectOption({ label: "나반" });
  await asked(page).getByRole("button", { name: "넣기", exact: true }).click(long);
  await expect(saved).toContainText("저장됨", long);
  await expect(pick).toHaveValue(String(S.na));
  expect(await classAt(KID)).toBe(S.na);
  await shot(page, "2_put");

  // 바뀐 내역: 누가 · 무엇을. 미배정으로 되돌릴 때는 알림 글 없음, 다시 나반으로 되돌릴 때는 있음
  await page.getByRole("button", { name: "바뀐 내역" }).first().click();
  const log = page.locator("dialog.sheet"), top = log.locator("tr, li, .hrow").filter({ hasText: KID }).filter({ hasText: "나반" }).first();
  await expect(top).toContainText("빈칸 → 나반", long);
  await expect(log).toContainText("가상강사하나");
  await shot(page, "3_log");
  const back = page.getByRole("dialog", { name: "되돌리기", exact: true });
  await log.getByRole("button", { name: "되돌리기" }).first().click();
  await expect(back).toContainText("빈칸 → 나반", long);
  await expect(back).not.toContainText("맡은 반이 아닙니다");
  await back.getByRole("button", { name: "되돌리기", exact: true }).click();
  await expect.poll(() => classAt(KID), long).toBeNull();
  await expect(log).toContainText("나반 → 빈칸", long);
  await log.getByRole("button", { name: "되돌리기" }).first().click();
  await expect(back).toContainText("나반은 선생님이 맡은 반이 아닙니다.", long);
  await shot(page, "4_undo_ask");
  await back.getByRole("button", { name: "취소", exact: true }).click();
  expect(await classAt(KID)).toBeNull();
  await page.keyboard.press("Escape");
  await expect(log).toHaveCount(0, long);

  // 맡은 반: 묻지 않고 바로
  await expect(pick).toHaveValue("", long);
  await pick.selectOption({ label: "가반" });
  await expect.poll(() => classAt(KID), long).toBe(S.ga);
  await expect(asked(page)).toHaveCount(0);
  await page.reload();
  await expect(pick).toHaveValue(String(S.ga), long);
});

test("반 옮기기 창(표 · 학생 화면): 맡지 않은 반이면 알림 → [취소]면 창과 반이 그대로 · [넣기]면 옮김 → 맡은 반으로 [바로잡기]는 알림 글 없음", async ({ page }) => {
  const KID = "가상내반";
  await roster(page);
  const sent = writes(page), dlg = moveDlg(page);
  await pickOf(page, KID).selectOption({ label: "나반" });
  await dlg.getByRole("radio", { name: "기타" }).check(long);
  await dlg.getByRole("button", { name: "옮기기", exact: true }).last().click();
  await expect(asked(page)).toContainText(`나반은 선생님이 맡은 반이 아닙니다. ${KID} 학생을 나반에 넣을까요?`, long);
  await shot(page, "5_move_ask");
  await asked(page).getByRole("button", { name: "취소", exact: true }).click();
  await expect(dlg.getByLabel("옮길 반")).toHaveValue(String(S.na));
  await expect(dlg.getByRole("radio", { name: "기타" })).toBeChecked();
  expect(sent).toEqual([]);
  expect(await classAt(KID)).toBe(S.ga);
  await dlg.locator(".df .btn.pri").click();
  await asked(page).getByRole("button", { name: "넣기", exact: true }).click(long);
  await expect(dlg).toHaveCount(0, long);
  expect(await classAt(KID)).toBe(S.na);
  // 자기가 옮긴 것이라 지금 다른 선생님 반이어도 바로잡을 수 있다
  await expect(pickOf(page, KID)).toHaveValue(String(S.na), long);
  await page.getByRole("button", { name: `반 옮기기·쉬기: ${KID}` }).click();
  await dlg.getByRole("button", { name: "바로잡기" }).click(long);
  const fix = page.getByRole("dialog", { name: "반 이동 바로잡기" });
  await expect(fix).toContainText("가반 → 나반", long);
  await expect(fix).not.toContainText("맡은 반이 아닙니다");
  await fix.getByRole("button", { name: "바로잡기", exact: true }).click();
  await expect.poll(() => classAt(KID), long).toBe(S.ga);
  await expect(dlg.locator(".df .btn.pri"), "창의 저장이 끝남(저장 중에는 다른 화면으로 옮기지 못함)").toBeEnabled(long);

  // 학생 화면의 같은 창
  await page.goto(`/#/weiz/students/${S.kid[KID]}/class`);
  await page.getByTestId("stu-course").getByRole("button", { name: "반 옮기기·쉬기" }).click(long);
  await dlg.getByLabel("옮길 반").selectOption({ label: "나반" }, long);
  await dlg.getByRole("radio", { name: "기타" }).check();
  await dlg.locator(".df .btn.pri").click();
  await expect(asked(page)).toContainText("나반은 선생님이 맡은 반이 아닙니다.", long);
  await asked(page).getByRole("button", { name: "취소", exact: true }).click();
  expect(await classAt(KID)).toBe(S.ga);
});

test("다른 선생님 반의 학생을 데려오기는 막고 까닭을 알림 · 이름 붙여넣기로 여럿 넣기는 반이 미배정이라 알림 없음 · 새 학기 반 나누기는 고칠 수 없음", async ({ page }) => {
  await roster(page);
  const dlg = moveDlg(page);
  await pickOf(page, "가상남의반").selectOption({ label: "가반" });
  await dlg.getByRole("radio", { name: "기타" }).check(long);
  await dlg.locator(".df .btn.pri").click();
  await expect(page.getByRole("alert").filter({ hasText: "나반은 선생님이 맡은 반이 아니어서 이 학생을 옮길 수 없습니다. 나반 담당 선생님이나 실전특강 관리 선생님께 요청하세요." }).first()).toBeVisible(long);
  await expect(asked(page)).toHaveCount(0);
  await shot(page, "6_take_blocked");
  expect(await classAt("가상남의반")).toBe(S.na);
  await page.reload();
  await expect(pickOf(page, "가상남의반")).toHaveValue(String(S.na), long);

  // [바로잡기]: 원장이 나반에서 가반으로 옮긴 학생을 담당 선생님이 맡지 않은 나반으로 바로잡을 때는 확인 창에 알림 글이 들어간다
  const h = await S.call("classHistory", { course_id: S.course, student_id: S.kid["가상남의반"] });
  await S.call("classMove", { course_id: S.course, student_id: S.kid["가상남의반"], to_class: S.ga, kind: "기타", from_ver: h.ver });
  await page.reload();
  await expect(pickOf(page, "가상남의반")).toHaveValue(String(S.ga), long);
  await page.getByRole("button", { name: "반 옮기기·쉬기: 가상남의반" }).click();
  await dlg.getByRole("button", { name: "바로잡기" }).click(long);
  const fix = page.getByRole("dialog", { name: "반 이동 바로잡기" });
  await expect(fix).toContainText("나반은 선생님이 맡은 반이 아닙니다.", long);
  await expect(fix).toContainText("나반 → 가반");
  await shot(page, "7_fix_ask");
  await fix.getByRole("button", { name: "취소", exact: true }).click();
  expect(await classAt("가상남의반")).toBe(S.ga);
  await dlg.getByRole("button", { name: "바로잡기" }).click();
  await fix.getByRole("button", { name: "바로잡기", exact: true }).click();
  await expect.poll(() => classAt("가상남의반"), long).toBe(S.na);
  await page.reload();
  await expect(pickOf(page, "가상남의반")).toHaveValue(String(S.na), long);

  await page.getByRole("button", { name: "+ 학생 넣기" }).first().click(long);
  const add = page.getByRole("dialog", { name: "학생 넣기" });
  await add.getByLabel("이름 붙여넣기").fill("가상여럿하나\n가상여럿둘");
  await add.getByRole("button", { name: "명부에서 찾아 고르기" }).click();
  await expect(add.getByTestId("paste-sum")).toContainText("2명 중 2명 골랐습니다", long);
  await add.locator(".df .btn.pri").click();
  await expect(add).toHaveCount(0, long);
  await expect(asked(page)).toHaveCount(0);
  for (const n of ["가상여럿하나", "가상여럿둘"]) await expect(pickOf(page, n)).toHaveValue("", long);

  await page.goto(`/#/weiz/class/${S.term}/roster/next`);
  await expect(page.locator(".main")).toContainText("보기 전용입니다. 배정은 수업 관리 권한이 있는 분이 합니다.", long);
  await expect(page.getByLabel("가상내반 새 학기 반", { exact: true })).toBeDisabled();
  await expect(page.locator(".main").getByRole("button", { name: /^(저장|적용하기)$/ })).toHaveCount(0);
});

test("시간표: 담당 선생님이 빈칸에 넣으려 하면 막고 누가 넣는지 알림 · 창과 넣던 값은 그대로 · 다른 선생님 칸은 전과 같은 글", async ({ page }) => {
  const m = await S.call("classMeta"), staff = (n: string) => (m.staff as J[]).find((x) => x.name === n)!.id;
  await S.call("slotSave", { term_id: S.term, weekday: 3, start_t: "10:00", end_t: "12:00", cells: [{ class_id: S.na, subject_id: m.subjects[0].id, staff_id: staff("가상강사둘") }] });
  await openAs(page, TEACHER, `/#/weiz/class/${S.term}/summary`, 60_000);
  const cell = (k: string) => page.getByRole("button", { name: `수 10:00 ${k} 칸 고치기` }), dlg = page.getByRole("dialog", { name: /^수 10:00 · / }), alert = page.getByRole("alert");
  await cell("가반").click(long);
  await dlg.getByLabel("메모").fill("가상 메모");
  await dlg.getByRole("button", { name: "저장", exact: true }).click();
  await expect(alert.filter({ hasText: "담당하신 반·과목의 칸만 고칠 수 있습니다. 이 칸은 관리 권한이 넣습니다. 실전특강 관리 선생님께 요청하세요." }).first()).toBeVisible(long);
  await expect(alert.filter({ hasText: "칸만" }), "같은 까닭을 두 군데에 띄우지 않음").toHaveCount(1, long);
  await expect(dlg.getByLabel("메모")).toHaveValue("가상 메모");
  await shot(page, "8_empty_cell_blocked");
  await page.reload();
  await cell("나반").click(long);
  await dlg.getByLabel("메모").fill("가상 메모");
  await dlg.getByRole("button", { name: "저장", exact: true }).click();
  await expect(alert.filter({ hasText: "담당하신 반·과목의 칸만 고칠 수 있습니다. 다른 반 칸은 그 반 담당 선생님이나 실전특강 관리 선생님께 요청하세요." }).first()).toBeVisible(long);
  const slots = (await S.call("classTerm", { term_id: S.term })).slots as J[];
  expect(slots.flatMap((s) => (s.cells as J[]).map((c) => [c.class_id, c.note ?? ""]))).toEqual([[S.na, ""]]);
});

test("관리 계정은 전처럼 묻지 않음: 새 학생 넣기 · 반 옮기기", async ({ page }) => {
  const KID = "가상관리용";
  await roster(page, "owner@test.kr");
  await pickOf(page, KID).selectOption({ label: "나반" });
  await expect.poll(() => classAt(KID), long).toBe(S.na);
  await expect(asked(page)).toHaveCount(0);
  const dlg = moveDlg(page);
  await pickOf(page, KID).selectOption({ label: "가반" });
  await dlg.getByRole("radio", { name: "기타" }).check(long);
  await dlg.locator(".df .btn.pri").click();
  await expect(dlg).toHaveCount(0, long);
  await expect(asked(page)).toHaveCount(0);
  expect(await classAt(KID)).toBe(S.ga);
});
