// 학생 메뉴 걷기 — 다른 걸음 시험이 한 작업공간으로만 보았거나 단추까지 누르지 않은 일. 자료는 모두 가상.
//   작업공간 B: 연도 고르기 · 학교로 찾기 · 뺀 학생도 보기 · 한 명 등록(긴 메모 · 전화 · 같은 이름) · 여러 명 등록(+ 1줄 · + 5줄 · 줄마다 결과) ·
//     이름 · 학년 고치기 · 다른 학년도 입시 등록 · 내신 탭의 점수 · 평균
//   작업공간 A: 다른 학년도 입시 등록 · '입시 관리' 체크칸 끄고 켜기 · 여러 명 등록 [+ 1줄] · 실전특강 탭에서 휴회 넣기
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { gradeYear } from "../../web/src/shared/core/grade";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { calYear } from "./naesin_year";

test.describe.configure({ mode: "default", timeout: 120_000 });
const OWNER = "owner@test.kr", A = "weiz", B = "yonsei", shot = shooter("students_gap"), S: J = {};
const Y = calYear, AY = Y + 1; // 고를 수 있는 학년도는 네 해(1 · 2월에는 지난해부터) — AY + 1 까지 늘 들어 있게
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
let on: (ws: string, a: string, b?: J) => Promise<J>;
const list = async (ws: string, name: string) => ((await on(ws, "studentList", { q: name })).rows as J[]).filter((r) => r.name === name);
const one = async (ws: string, id: string) => (await on(ws, "studentGet", { id })) as J;
const rowsOf = (page: Page) => page.locator(".main table tbody tr");
const toast = (page: Page) => page.locator("#toasts");
const reg = (page: Page) => page.getByRole("dialog", { name: "학생 등록" });
const table = (page: Page) => page.getByRole("table", { name: "등록할 학생" });
const LONG = `${"긴 메모 줄입니다. ".repeat(40)}끝`;

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(120_000); // 준비에도 걸음과 같은 시간(가상 자료를 하나씩 저장함)
  await resetDb();
  sql("update core.workspace_areas set ready = true where area in ('admission', 'scores_naesin', 'class', 'scores_weekly')");
  const rq = await playwright.request.newContext(), tk = await token(rq, OWNER, "원장");
  on = (ws, a, b = {}) => apiCall(rq, a, b, tk, ws);
  const cs = (await on(A, "me")).centers as J[];
  for (const ws of [A, B]) S[ws] = cs.find((c) => c.workspace_id === ws)!.id;
  const add = async (ws: string, name: string, school: string, more: J = {}) => { S[name] = (await on(ws, "studentSave", { name, center_id: S[ws], school_name: school, ...more })).id; };
  await add(B, "가상내신이", "가람중", { entry_year: gradeYear() - 1 });
  await add(B, "가상입시이", "누리중");
  await add(B, "가상자료없이", "누리중");
  await add(B, "가상뺀이", "다솜중");
  await add(A, "가상입시갑", "가람중");
  await add(A, "가상쉬는갑", "가람중");
  await on(B, "studentTrackSave", { student_id: S.가상입시이, school_year: AY });
  await on(A, "studentTrackSave", { student_id: S.가상입시갑, school_year: AY, adm_work: "manage" });
  const gone = (await one(B, S.가상뺀이)).student;
  await on(B, "studentArchive", { id: gone.id, ver: gone.ver, archived: true });
  // 작업공간 B 내신: 두 해 · 두 과목(수학 80 → 95 · 영어 미응시)
  for (const name of ["수학", "영어"]) await on(B, "naesinSubjectSave", { center_id: S[B], name, layout: "basic" });
  sql(`insert into org.schools (workspace_id, center_id, name, level, sort) values ('${B}', ${S[B]}, '가람중', '중', 1) on conflict do nothing`);
  for (const [y, sem, per, sj, score, st] of [[Y - 2, 1, "중간", "수학", 80, "정상"], [Y - 1, 1, "중간", "수학", 95.5, "정상"], [Y - 1, 1, "중간", "영어", null, "미응시"]] as const) {
    const ex = (await on(B, "naesinExamEnsure", { center_id: S[B], school_year: y, semester: sem, period: per, subject: sj })).id;
    sql(`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status) values (${ex}, '${S.가상내신이}', ${S[B]}, (select id from org.schools where workspace_id = '${B}' and name = '가람중' limit 1), '중1', ${score ?? "null"}, '${st}')`);
  }
  // 작업공간 A 실전특강: 과정 · 학기 · 반 하나 · 학생 하나
  await on(A, "classSetup", { kind: "course", name: "가상과정" });
  S.course = ((await on(A, "classMeta")).courses as J[]).find((c) => c.name === "가상과정")!.id;
  await on(A, "classSetup", { kind: "term", course_id: S.course, name: "가상학기", starts_on: `${Y - 1}-12-01`, ends_on: `${Y}-12-31` });
  await on(A, "classSetup", { kind: "class", course_id: S.course, name: "가상1반" });
  S.cls = ((await on(A, "classMeta")).classes as J[]).find((c) => c.name === "가상1반")!.id;
  await on(A, "rosterAdd", { course_id: S.course, student_ids: [S.가상쉬는갑] });
  const r = ((await on(A, "rosterList", { course_id: S.course })).rows as J[]).find((x) => x.student_id === S.가상쉬는갑)!;
  await on(A, "rosterSave", { course_id: S.course, student_id: S.가상쉬는갑, ver: r.ver, class_id: S.cls });
});
test.afterAll(() => sql(`update core.workspace_areas set ready = false where area = 'admission'`));

test("18 · 19 · 20 작업공간 B 목록: 연도를 고르면 그 해 학생만 · 학교로 찾기는 연도와 상관없이 · 뺀 학생도 보기", async ({ page }) => {
  await openAs(page, OWNER, `/#/${B}/students`);
  const year = page.getByLabel("연도", { exact: true }), names = async () => (await rowsOf(page).allInnerTexts()).map((t) => /가상\S+이/.exec(t)?.[0] ?? t).sort();
  await expect.poll(names).toEqual(["가상내신이", "가상입시이", "가상자료없이"]);
  console.log("[연도]", JSON.stringify(await year.locator("option").allInnerTexts()));
  await expect(page.getByRole("combobox", { name: /구분/ }), "작업공간 B 에는 구분이 없음").toHaveCount(0);
  await year.selectOption(String(Y - 2));
  await expect.poll(names).toEqual(["가상내신이"]);
  // 입시 학년도 S 로 등록한 학생은 준비하는 해(S − 2)와 치르는 해(S − 1) 두 해에 든다(lib/student_tracks.ts yearsOf)
  await year.selectOption(String(Y - 1));
  await expect.poll(names).toEqual(["가상내신이", "가상입시이"]);
  await expect(page).toHaveURL(new RegExp(`y=${Y - 1}`));
  await year.selectOption(String(Y));
  await expect.poll(names).toEqual(["가상입시이"]);
  await year.selectOption("none");
  await expect.poll(names).toEqual(["가상자료없이"]);
  await shot(page, "18_자료없음");
  // 찾기: 자료 없음을 고른 채로도 모든 학생에서 학교로 찾음
  const q = page.getByLabel("학생 검색");
  await q.fill("가람");
  await expect.poll(names).toEqual(["가상내신이"]);
  await expect(page.locator(".main")).toContainText("검색 결과 1명");
  await q.fill("누리중");
  await expect.poll(names).toEqual(["가상입시이", "가상자료없이"]);
  await q.fill("뺀이");
  await expect(page.locator(".main")).toContainText("학생이 없습니다.");
  await q.fill("");
  await year.selectOption("all");
  // 뺀 학생도 보기 → 새로 고침해도 그대로 → 끄면 다시 빠짐
  const box = page.getByLabel("명단에서 뺀 학생도 보기");
  await box.check();
  await expect.poll(names).toEqual(["가상내신이", "가상뺀이", "가상입시이", "가상자료없이"]);
  await shot(page, "20_뺀학생도");
  await page.reload();
  await expect(box).toBeChecked();
  await expect.poll(names).toEqual(["가상내신이", "가상뺀이", "가상입시이", "가상자료없이"]);
  await box.uncheck();
  await expect.poll(names).toEqual(["가상내신이", "가상입시이", "가상자료없이"]);
});

test("22 작업공간 B 한 명 등록: 긴 메모 · 전화 두 개 그대로 저장 · 같은 이름은 묻고 새 학생이면 이름 뒤 번호", async ({ page }) => {
  await openAs(page, OWNER, `/#/${B}/students`);
  const open = async (school: string) => {
    await page.getByRole("button", { name: "+ 학생 등록" }).first().click();
    await expect(reg(page)).toBeVisible();
    await reg(page).getByLabel("1번째 줄 이름").fill("가상한명이");
    await reg(page).getByLabel("1번째 줄 학교").fill(school);
  };
  await open("가람중");
  await reg(page).getByLabel("1번째 줄 학년").selectOption({ label: "중2" });
  await reg(page).getByLabel("학생 연락처").fill("010-0000-1111");
  await reg(page).getByLabel("학부모 연락처").fill("010-0000-2222");
  await reg(page).getByLabel("메모").fill(LONG);
  await shot(page, "22_한명_긴메모");
  await reg(page).getByRole("button", { name: "등록", exact: true }).click();
  await expect(toast(page)).toContainText("등록했습니다");
  await expect.poll(async () => (await list(B, "가상한명이")).length).toBe(1);
  const s = (await one(B, (await list(B, "가상한명이"))[0].id)).student;
  expect([s.school_name, s.student_phone, s.parent_phone, s.entry_year, s.memo]).toEqual(["가람중", "010-0000-1111", "010-0000-2222", gradeYear() - 1, LONG]);
  await page.goto(`/#/${B}/students`);
  await expect(reg(page)).toHaveCount(0);
  await open("가람중");
  await reg(page).getByRole("button", { name: "등록", exact: true }).click();
  await expect(reg(page)).toContainText("같은 학생으로 보입니다: 가상한명이");
  expect((await list(B, "가상한명이")).length, "고르기 전에는 만들지 않음").toBe(1);
  await reg(page).getByLabel(/이름이 같은 다른 학생으로 새로/).check();
  await shot(page, "22_같은이름_고르기");
  await reg(page).getByRole("button", { name: "등록", exact: true }).click();
  await expect.poll(async () => (await list(B, "가상한명이")).map((r) => r.name_no).sort()).toEqual([0, 1]);
});

for (const ws of [B, A]) {
  test(`23 ${ws === A ? "작업공간 A" : "작업공간 B"} 여러 명 등록: + 1줄 · + 5줄 · 이름 없는 줄만 남고 까닭이 보임 · 채워 다시`, async ({ page }) => {
    await openAs(page, OWNER, `/#/${ws}/students/new/many`);
    const f = reg(page), t = table(page), nm = (i: number, k: string) => f.getByLabel(`${i}번째 줄 ${k}`, { exact: true });
    await expect(t.getByRole("row")).toHaveCount(3);
    await f.getByRole("button", { name: "+ 1줄", exact: true }).click();
    await expect(t.getByRole("row")).toHaveCount(4);
    await f.getByRole("button", { name: "+ 5줄", exact: true }).click();
    await expect(t.getByRole("row")).toHaveCount(9);
    if (ws === A) await f.getByLabel("모두 이 센터로").selectOption(String(S[A]));
    await nm(1, "이름").fill("가상여럿일");
    await nm(1, "학년").selectOption({ label: "중1" });
    await nm(4, "이름").fill("가상여럿이"); // [+ 1줄]로 더한 줄
    await nm(4, "학교").fill("누리중");
    await nm(9, "학교").fill("다솜중"); // [+ 5줄]로 더한 줄 · 이름 없음
    await f.getByRole("button", { name: "등록", exact: true }).click();
    await expect(f).toContainText("2명을 등록했습니다. 표에 남은 1줄은 등록되지 않았습니다");
    await expect(t.getByRole("row")).toHaveCount(1);
    await expect(t.getByRole("row")).toContainText("이름 비어 있음");
    await expect(nm(1, "학교")).toHaveValue("다솜중");
    await shot(page, `23_${ws === A ? "A" : "B"}_남은줄`);
    const [one1] = await list(ws, "가상여럿일"), [two] = await list(ws, "가상여럿이");
    expect([one1.entry_year, one1.center_id, two.school_name, two.center_id]).toEqual([gradeYear(), S[ws], "누리중", S[ws]]);
    await nm(1, "이름").fill("가상여럿삼");
    await f.getByRole("button", { name: "등록", exact: true }).click();
    await expect.poll(async () => (await list(ws, "가상여럿삼")).length).toBe(1);
    expect((await list(ws, "가상여럿일")).length, "앞 두 명은 다시 만들지 않음").toBe(1);
  });
}

test("26 작업공간 B 정보 고치기: 이름 · 학년 → 새로 고쳐도 그대로 · 바뀐 내역", async ({ page }) => {
  const id = S.가상자료없이;
  await openAs(page, OWNER, `/#/${B}/students/${id}`);
  await page.locator(".head").getByRole("button", { name: "정보 고치기" }).click();
  const d = page.getByRole("dialog", { name: "학생 정보 고치기" });
  await expect(d.getByLabel("센터", { exact: true }), "센터가 하나인 작업공간은 고르지 않음").toBeDisabled();
  await d.locator('input[name="name"]').fill("가상새이름이");
  await d.getByLabel("학년", { exact: true }).selectOption({ label: "중3" });
  await d.getByRole("button", { name: "저장", exact: true }).click();
  await expect(d).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "가상새이름이" })).toBeVisible();
  await expect(page.getByTestId("stu-info")).toContainText(String(gradeYear() - 2));
  await shot(page, "26_고친뒤");
  const g = await one(B, id);
  expect([g.student.name, g.student.entry_year, g.student.school_name]).toEqual(["가상새이름이", gradeYear() - 2, "누리중"]);
});

test("31 작업공간 B 다른 학년도 입시 등록: 학년도 · 지원학교 · 담당까지 저장 · 앞 등록은 그대로", async ({ page }) => {
  const id = S.가상입시이;
  await openAs(page, OWNER, `/#/${B}/students/${id}`);
  const card = page.getByTestId("stu-foreign-reg"), d = page.getByRole("dialog", { name: "입시 등록" });
  await expect(card).toContainText(`입시 ${AY}학년도`);
  await card.getByRole("button", { name: "다른 학년도 입시 등록" }).click();
  await d.getByLabel("외고·국제고 입시 학년도").selectOption(String(AY + 1));
  await d.getByLabel("지원학교", { exact: true }).fill("가상외고");
  await d.getByLabel("담당 선생님").fill("가상담당");
  await d.getByRole("button", { name: "입시 등록", exact: true }).click();
  await expect(d).toHaveCount(0);
  await expect(card).toContainText(`입시 ${AY + 1}학년도`);
  await expect(card.locator(".chip", { hasText: "관리 중" })).toHaveCount(2);
  await page.reload();
  await expect(card.locator(".chip", { hasText: "관리 중" })).toHaveCount(2);
  await shot(page, "31_두학년도");
  expect(((await one(B, id)).adm_regs as J[]).map((r) => [r.school_year, r.status]).sort()).toEqual([[AY, "active"], [AY + 1, "active"]]);
  await page.goto(`/#/${B}/apply?ay=${AY + 1}`);
  const y = page.locator(".head").getByRole("combobox", { name: "입시 학년도" });
  if (await y.inputValue() !== String(AY + 1)) await y.selectOption(String(AY + 1));
  const row = rowsOf(page).filter({ hasText: "가상입시이" });
  await expect(row).toContainText("가상외고");
  await expect(row).toContainText("가상담당");
});

test("34 작업공간 B 내신 탭: 본 시험 · 평균 · 최근 시험 · 과목별 추이 · 표(미응시는 셈에서 뺌) · 시험 이름을 누르면 그 시험", async ({ page }) => {
  await openAs(page, OWNER, `/#/${B}/students/${S.가상내신이}/naesin`);
  const c = page.getByTestId("stu-naesin");
  await expect(c).toContainText("3번"); // 시험은 과목마다 하나씩 셈
  await expect(c).toContainText("점수 넣은 시험 2번");
  await expect(c).toContainText("87.8"); // (80 + 95.5) ÷ 2 = 87.75
  await expect(c).toContainText("95.5");
  await expect(c.locator(".stu-trends li", { hasText: "수학" })).toContainText("80 → ", { useInnerText: true });
  await expect(c.locator("tbody tr")).toHaveCount(3);
  await expect(c.locator("tbody tr", { hasText: "영어" })).toContainText("미응시");
  console.log("[내신]", JSON.stringify(await c.innerText()));
  await shot(page, "34_내신탭");
  await c.locator("tbody tr", { hasText: "95.5" }).locator("a").first().click();
  await expect(page).toHaveURL(new RegExp(`#/${B}/naesin/input\\?.*y=${Y - 1}`));
  await expect(page.locator(".main").getByRole("textbox", { name: /가상내신이 점수$/ })).toHaveValue("95.5"); // 이름은 글 칸 안에 있음
});

test("30 · 33 작업공간 A: 다른 학년도 입시 등록 · '입시 관리' 체크칸을 끄면 지원·합격 목록에서 빠지고 켜면 다시 나옴", async ({ page }) => {
  const id = S.가상입시갑, regs = async () => ((await one(A, id)).tracks.sci_regs as J[]).map((r) => [r.school_year, r.status, r.work_manage !== false]).sort();
  await openAs(page, OWNER, `/#/${A}/students/${id}`);
  const card = page.locator(".stu-tracks"), d = page.getByRole("dialog", { name: "입시 등록" });
  await card.getByRole("button", { name: "다른 학년도 입시 등록" }).click();
  await d.getByLabel("영재학교·과학고 입시 학년도").selectOption(String(AY + 1));
  await d.getByLabel("입시 구분").selectOption("record");
  await d.getByRole("button", { name: "입시 등록", exact: true }).click();
  await expect(d).toHaveCount(0);
  await expect(card).toContainText(`입시 ${AY + 1}학년도`);
  await expect.poll(regs).toEqual([[AY, "active", true], [AY + 1, "active", false]]);
  await shot(page, "30_두학년도");
  const box = card.getByRole("checkbox", { name: new RegExp(`입시 ${AY}학년도 입시 관리`) }), ask = page.getByRole("dialog", { name: "입시 관리 끄기" });
  await expect(box).toBeChecked();
  await box.click();
  await ask.getByRole("button", { name: "취소", exact: true }).click();
  await expect(box, "취소하면 켜진 채").toBeChecked();
  expect((await regs())[0][2]).toBe(true);
  await box.click();
  console.log("[끄기 물음]", JSON.stringify(await ask.innerText()));
  await ask.locator(".df button").last().click();
  await expect.poll(async () => (await regs())[0][2]).toBe(false);
  await expect(box).not.toBeChecked();
  await shot(page, "33_끔");
  const inApply = async (n: number) => {
    await page.goto(`/#/${A}/apply?y=${AY}`);
    const y = page.locator(".head").getByRole("combobox", { name: "입시 학년도" });
    if (await y.inputValue() !== String(AY)) await y.selectOption(String(AY));
    await expect(page.locator(".loading")).toHaveCount(0);
    await expect(rowsOf(page).filter({ hasText: "가상입시갑" })).toHaveCount(n);
  };
  await inApply(0);
  await page.goto(`/#/${A}/students/${id}`);
  await box.click();
  await expect.poll(async () => (await regs())[0][2]).toBe(true);
  await page.reload();
  await expect(box).toBeChecked();
  await inApply(1);
});

test("38 작업공간 A 학생 화면 실전특강 탭: [반 옮기기·쉬기]에서 휴회 넣기 → 칩 '휴회' · 새로 고쳐도 그대로", async ({ page }) => {
  await openAs(page, OWNER, `/#/${A}/students/${S.가상쉬는갑}/class`);
  const c = page.getByTestId("stu-course"), d = page.getByRole("dialog", { name: "반 옮기기 · 휴회" }), day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
  await expect(c).toContainText("수강 중");
  await c.getByRole("button", { name: "반 옮기기·쉬기" }).click();
  await d.getByRole("tab", { name: /휴회/ }).click();
  await d.getByLabel("휴회 시작 날").fill(day);
  await d.getByRole("button", { name: "휴회 넣기" }).click();
  await expect(d.getByTestId("pause-row")).toContainText(day);
  await shot(page, "38_휴회창");
  await d.locator(".df").getByRole("button", { name: "닫기" }).click();
  await expect(c.locator(".chip", { hasText: "휴회" })).toBeVisible();
  await page.reload();
  await expect(c.locator(".chip", { hasText: "휴회" })).toBeVisible();
  await shot(page, "38_탭");
  expect(((await on(A, "rosterList", { course_id: S.course })).rows as J[])[0].status).toBe("paused");
});
