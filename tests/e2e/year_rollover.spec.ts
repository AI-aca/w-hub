// 해가 바뀐 직후 빈 화면이 되지 않는지(총괄 결정 12-23 — 1월 1일에 기본 연도가 새 해로 넘어가 모의고사 · 내신 · 기출 분석이 비던 것).
//   규칙(shared/core/year_pick.ts = 서버 lib/year_pick.ts): 올해 자료가 있으면 올해, 없으면 자료가 있는 가장 최근 해. 학생 목록은 처음에 전체 연도.
//   모의고사의 '올해'는 모의고사 학년도(N학년도 = N−2년 9월 ~ N−1년 7월, 원장님 2026-12-30 — 서버 lib/year_pick.ts mockSchoolYear). 1월 · 3월에는 그 해 + 1.
//   새 자료를 넣는 길(새 시험 만들기)은 지금 학년도가 기본이고, 만든 뒤에는 그 학년도가 보인다.
//   자료는 누름 점검 가상 자료(click_audit_seed — 모의고사 · 내신 · 기출 분석 모두 올해 Y). 브라우저 시계만 Y+1년 1월 1일 · 3월 2일로 돌린다(서버 시계는 그대로).
//   실서버에 아무것도 보내지 않는다.
import { expect, type Page, test } from "@playwright/test";
import { naesinYear } from "./naesin_year";
import { loginAs, prepare, resetDb } from "./fixtures";
import { call, type J, OWNER, seedBase, seedNormal, sql } from "./click_audit_seed";

test.describe.configure({ mode: "serial" });
const S: J = {};
const shots = process.env.SHOTS_DIR;
test.use({ viewport: { width: 1707, height: 960 } });
/** 사진: 작업공간 · 씨앗 센터 이름(시험 DB 값 — 실제처럼 보일 수 있음)이 든 칸은 칠해서 가린다 */
const shot = async (page: Page, name: string) => {
  await expect(page.locator(".loading"), "다 그린 뒤(불러오는 중이 아님)").toHaveCount(0, { timeout: 20_000 });
  if (!shots) return;
  const hide = (S.hide ?? []) as string[];
  const mask = [page.locator(".top .ws-switch"), ...hide.map((n) => page.locator("th, td, button, b, h3, h4, span, option, .note, label, select").filter({ hasText: n }))];
  await page.screenshot({ path: `${shots}/${name}.png`, mask, maskColor: "#c9d1dd" });
};
/** 올해(한국 시간) — 시험 자료의 해. 시계를 돌린 '새 해'는 Y+1 */
const Y = naesinYear;
const DAYS = [`${Y + 1}-01-01`, `${Y + 1}-03-02`];

test("준비: 모의고사 · 내신 · 기출 분석 자료(모두 올해)", async ({ request }) => {
  test.setTimeout(300_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  const N = await seedNormal(request, owner, me);
  S.cA = N.cA; S.stu = N.ids[0];
  S.owner = owner;
  S.ws = (me.workspaces as J[])[0].id as string;
  S.hide = [...(me.workspaces as J[]).map((w) => String(w.name)), ...(me.centers as J[]).map((c) => String(c.name))];
});

for (const day of DAYS) {
  test(`시계 ${day}: 모의고사 · 내신 · 기출 분석은 자료가 있는 ${Y}년, 학생은 전체 연도 — 빈 화면 없음`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.clock.setFixedTime(new Date(`${day}T09:00:00+09:00`));
    await prepare(page);
    await page.goto("/");
    await loginAs(page, OWNER.email, OWNER.name);
    const cond = page.locator(".cond");
    // 모의고사: 새 해에 시험이 없어도 앞 해(자료가 있는 가장 최근 해) 시험이 보인다
    await page.goto(`/#/${S.ws}/mock`);
    await expect(cond.getByLabel("학년도", { exact: true })).toHaveValue(String(Y), { timeout: 20_000 });
    await expect(page.locator(".main")).not.toContainText("학년도 시험이 없습니다");
    await shot(page, `91_새해_${day}_모의고사`);
    // 내신: 성적 통계
    await page.goto(`/#/${S.ws}/naesin/stats`);
    await expect(cond.getByLabel("학년도", { exact: true })).toHaveValue(String(Y), { timeout: 20_000 });
    await shot(page, `92_새해_${day}_내신`);
    // 기출 분석
    await page.goto(`/#/${S.ws}/analysis`);
    await expect(cond.getByLabel("학년도", { exact: true })).toHaveValue(String(Y), { timeout: 20_000 });
    await shot(page, `93_새해_${day}_기출분석`);
    // 학생: 처음은 전체 연도(새 해 칸은 고를 때만 — 자료에 입시 학년도 Y+2 학생이 있어 새 해에도 몇 명은 있음)
    await page.goto(`/#/${S.ws}/students`);
    await expect(page.getByRole("combobox", { name: "연도" })).toHaveValue("all", { timeout: 20_000 });
    await expect(page.getByRole("combobox", { name: "연도" }).locator(`option[value="${Y + 1}"]`)).toContainText(`${Y + 1}년(올해)`);
    await expect(page.locator(".main table tbody tr").first()).toBeVisible();
    await shot(page, `94_새해_${day}_학생`);
  });
}

test(`시계 ${DAYS[1]}: 앞 학년도 시험을 보고 있어도 새 시험은 지금 모의고사 학년도(${Y + 2})가 기본, 만든 뒤에는 그 학년도가 보임`, async ({ page }) => {
  test.setTimeout(180_000);
  await page.clock.setFixedTime(new Date(`${DAYS[1]}T09:00:00+09:00`));
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  await page.goto(`/#/${S.ws}/mock`);
  const cond = page.locator(".cond");
  await expect(cond.getByLabel("학년도", { exact: true })).toHaveValue(String(Y), { timeout: 20_000 });
  await page.getByRole("navigation", { name: "모의고사 화면" }).getByRole("link", { name: "시험 목록", exact: true }).click();
  await page.getByRole("button", { name: "+ 새 시험 만들기" }).click();
  const dlg = page.locator("dialog");
  await expect(dlg.getByLabel("학년도")).toHaveValue(String(Y + 2));
  await expect(dlg.getByLabel("차수")).toHaveValue("1");
  await dlg.getByLabel("시험 이름").fill("가상 새해 모의고사");
  await shot(page, "95_새해_새시험_올해기본");
  await dlg.getByRole("button", { name: "만들기", exact: true }).click();
  await expect(page.getByTestId("setup-exam")).toContainText(`${Y + 2}학년도 1차 · 가상 새해 모의고사`);
  await expect(cond.getByLabel("학년도", { exact: true })).toHaveValue(String(Y + 2));
  await shot(page, "96_새해_새시험_만든뒤");
});

test(`시계 ${Y + 1}-01-02: ${Y + 1} · ${Y + 2}학년도 시험이 다 있으면 모의고사는 ${Y + 2}학년도로 열림`, async ({ page, request }) => {
  test.setTimeout(180_000);
  await call(request, S.owner, "mockCreate", { school_year: Y + 1, round: 1, title: "가상 지난 학년도 모의고사" }, S.ws); // ${Y + 2}학년도 1차는 바로 앞 시험이 만들었음
  await page.clock.setFixedTime(new Date(`${Y + 1}-01-02T09:00:00+09:00`));
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  await page.goto(`/#/${S.ws}/mock`);
  const year = page.locator(".cond").getByLabel("학년도", { exact: true });
  await expect(year).toHaveValue(String(Y + 2), { timeout: 20_000 });
  await expect(year.locator(`option[value="${Y + 1}"]`)).toHaveText(`${Y + 1}학년도 (시험 1개)`);
  await shot(page, "97_새해_모의고사_학년도_둘");
});

test(`준비: ${Y + 1}학년도 내신에 점수 한 줄(빈 시험만 있으면 화면이 앞 학년도로 물러나므로)`, async ({ request }) => {
  const id = (await call(request, S.owner, "naesinExamEnsure", { center_id: S.cA, school_year: Y + 1, semester: 1, period: "중간", subject: "수학" }, S.ws)).id;
  sql(`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status, teacher_name, updated_by)
    values (${id}, '${S.stu}', ${S.cA}, (select id from org.schools where name = '가상중' and workspace_id = '${S.ws}'), '중3', 88, '정상', '담당A', 'owner@test.kr')`);
});

for (const [day, want] of [[`${Y + 1}-01-02`, Y], [`${Y + 1}-03-02`, Y + 1]] as [string, number][]) {
  test(`내신의 올해는 3월에 넘어감: 두 학년도 성적이 다 있을 때 ${day} 에는 ${want}학년도로 열림`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.clock.setFixedTime(new Date(`${day}T09:00:00+09:00`));
    await prepare(page);
    await page.goto("/");
    await loginAs(page, OWNER.email, OWNER.name);
    await page.goto(`/#/${S.ws}/naesin/input`);
    await expect(page.locator(".cond").getByLabel("학년도", { exact: true })).toHaveValue(String(want), { timeout: 20_000 });
    await shot(page, `98_새해_내신_${day}`);
  });
}
