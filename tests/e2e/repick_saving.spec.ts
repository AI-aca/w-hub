// 저장이 끝나기 전에 앞 값을 다시 골라도 그 값이 남는다(틀129). 전에는 저장하는 동안 고르기 칸이 앞 값으로 돌아가 보여, 이미 골라진 앞 값을 다시 고를 수 없었다.
//   입시 합불(두 작업공간) · 실전특강 반편성의 반 · 담임 · 발송 기록의 보낸 날 · 일일보고 설정의 비용 구분 이름(친 값을 목록과만 견주던 곳). 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { retype, slow, SPEEDS } from "./retype_kit";
import { seedTermMock } from "./term_mock_seed";
import { seedReport } from "./report_seed";
import { testDb } from "./test_db";

const expect = base.configure({ timeout: 25_000 }), OPEN = { timeout: 60_000 };
test.describe.configure({ timeout: 180_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 20_000 });
const OWNER = "owner@test.kr", S: J = {}, YR = 2028, db = testDb({ max: 1 });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (a: string, b: J = {}, ws = "weiz"): Promise<J> => apiCall(S.rq, a, b, S.T, ws);

test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  sql("update core.workspace_areas set ready = true where area in ('admission', 'daily', 'class', 'scores_weekly', 'students')");
  S.rq = await rqNew.newContext();
  S.T = await token(S.rq, OWNER, "원장");
  for (const ws of ["weiz", "yonsei"]) for (const n of ["가상칸갑", "가상칸을"]) {
    const id = (await call("studentSave", { name: n, school_name: "가상중학교" }, ws)).id;
    await call("studentTrackSave", { student_id: id, school_year: YR }, ws);
    const t = (await db`select id::int as id from people.student_tracks where student_id = ${id}`)[0].id;
    await db`insert into admission.profiles (track_id) values (${t}) on conflict (track_id) do nothing`;
    await db`insert into admission.targets (track_id, school_name) values (${t}, ${ws === "weiz" ? "가상칸과학고" : "가상칸국제고"})`;
  }
  await call("staffSave", { name: "가상강사갑" }); await call("staffSave", { name: "가상강사을" });
  await call("classSetup", { kind: "course", name: "가상 다시고름 과정" });
  S.course = (await call("classMeta")).courses[0].id;
  await call("classSetup", { kind: "term", course_id: S.course, name: "가상 학기", starts_on: "2026-03-01", ends_on: "2026-06-30" });
  await call("classSetup", { kind: "subject", course_id: S.course, name: "가상대수", category: "수학" });
  for (const n of ["가반", "나반"]) await call("classSetup", { kind: "class", course_id: S.course, name: n });
  const m = await call("classMeta");
  S.term = m.terms[0].id; S.ga = m.classes[0].id; S.na = m.classes[1].id;
  S.t = Object.fromEntries((m.staff as J[]).map((x) => [x.name, x.id]));
  for (const n of ["가상수강갑", "가상수강을", "가상새내갑", "가상새내을", "가상창갑", "가상창을"]) {
    const s = S[n] = (await call("studentSave", { name: n })).id;
    await call("rosterAdd", { course_id: S.course, student_ids: [s] });
    if (n.startsWith("가상새내") || n === "가상창을") continue; // 아직 반이 없는 학생
    await call("rosterSave", { course_id: S.course, student_id: s, field: "class_id", value: S.ga });
    await call("rosterSave", { course_id: S.course, student_id: s, field: "homeroom_staff_id", value: S.t["가상강사갑"] });
  }
  // 1차 리포트에 넣을 모의고사 세 회
  const rows = ["가상수강갑", "가상수강을"].map((n) => ({ student_id: S[n], m: 30, s: 20 }));
  for (const [i, date] of ["2026-03-07", "2026-03-14", "2026-03-21"].entries()) await seedTermMock((a, b) => call(a, b), { term_id: S.term, school_year: 2098, round: i + 1, date, mathMax: 40, sciMax: 30, rows });
  await seedReport((a, b) => call(a, b), S.term);
});
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });
const again = async (page: Page) => { await page.unrouteAll({ behavior: "wait" }); await page.reload(); };
const kid = async (n: string) => ((await call("rosterList", { course_id: S.course, term_id: S.term })).rows as J[]).find((r) => r.name === n)!;

for (const [ms, how] of SPEEDS) {
  const end = ms ? "갑" : "을";

  for (const [ws, lab] of [["weiz", "과학고 1차"], ["yonsei", "서류 전형"]] as const) test(`입시 합불(작업공간 ${ws === "weiz" ? "A" : "B"}): 대기 → 합 → 대기 — ${how}`, async ({ page }) => {
    await openAs(page, OWNER, `/#/${ws}/apply`, 60_000);
    if (ws === "weiz") await page.getByRole("tablist", { name: "학교 구분" }).getByRole("tab", { name: "과학고" }).click();
    const c = page.getByLabel(`가상칸${end} ${lab} 합불`);
    await expect(c).toBeVisible(OPEN);
    const h = await slow(page, ["admPassSave"], ms);
    await retype(page, c, "합", "대기", h);
    expect(h.bodies.map((b) => b.value)).toEqual(["합", "대기"]);
    await again(page); if (ws === "weiz") await page.getByRole("tablist", { name: "학교 구분" }).getByRole("tab", { name: "과학고" }).click();
    await expect(c).toHaveValue("대기", OPEN);
  });

  /** 반편성 표를 열고 그 칸을 본다 */
  const roster = async (page: Page, lab: string) => {
    await openAs(page, OWNER, `/#/weiz/class/${S.term}/roster`, 60_000);
    const c = page.getByLabel(lab, { exact: true });
    await expect(c).toBeVisible(OPEN);
    return { c, h: await slow(page, ["rosterSave"], ms) };
  };
  const dlg = (page: Page) => page.getByRole("dialog", { name: "반 옮기기 · 휴회" });

  test(`실전특강 반편성 담임: 다른 분을 골랐다가 되돌림 — ${how}`, async ({ page }) => {
    const { c, h } = await roster(page, `가상수강${end} 담임`);
    await retype(page, c, S.t["가상강사을"], S.t["가상강사갑"], h);
    expect((await kid(`가상수강${end}`)).homeroom_staff_id).toBe(S.t["가상강사갑"]);
    await again(page); await expect(c).toHaveValue(S.t["가상강사갑"], OPEN);
  });

  test(`실전특강 반편성 반: 가반 → 미배정 → 가반 — ${how}`, async ({ page }) => {
    const { c, h } = await roster(page, `가상수강${end} 반`);
    await retype(page, c, "", String(S.ga), h);
    expect(h.bodies.map((b) => b.value)).toEqual([null, S.ga]);
    expect((await kid(`가상수강${end}`)).class_id).toBe(S.ga);
    await again(page); await expect(c).toHaveValue(String(S.ga), OPEN);
  });

  test(`실전특강 반편성 반: 미배정 → 가반 → 미배정 — ${how}`, async ({ page }) => {
    const { c, h } = await roster(page, `가상새내${end} 반`);
    await retype(page, c, String(S.ga), "", h);
    expect((await kid(`가상새내${end}`)).class_id).toBe(null);
    await again(page); await expect(c).toHaveValue("", OPEN);
  });

  if (ms) for (const [n, what] of [["가상창갑", "미배정"], ["가상창을", "첫 반"]]) test(`실전특강 반편성 반: ${what}을 저장하는 사이 다른 반을 고르면 옮기기 창을 거침`, async ({ page }) => {
    const first = what === "첫 반" ? String(S.ga) : "", { c, h } = await roster(page, `${n} 반`);
    await c.selectOption(first); await expect(c).toHaveValue(first);
    await c.selectOption(String(S.na));
    await expect(dlg(page).getByTestId("move-now-class")).toHaveText(first ? "가반" : "반 없음");
    await expect(dlg(page).getByLabel("옮길 반")).toHaveValue(String(S.na));
    expect(h.n, "창에서 저장하기 전에는 다른 반을 보내지 않음").toBe(1);
    expect((await kid(n)).class_id).toBe(first ? S.ga : null);
  });

  test(`실전특강 발송 기록: 보낸 날을 바꿨다가 되돌림 — ${how}`, async ({ page }) => {
    await call("sendSave", { term_id: S.term, student_id: S[`가상수강${end}`], kind: "report", k: 1, field: "sent_on", value: "2026-03-10", from: "" });
    await openAs(page, OWNER, `/#/weiz/class/${S.term}/reportsend/${S.ga}/1`, 60_000);
    const day = page.getByLabel(`가상수강${end} 보낸 날`);
    await expect(day).toHaveValue("2026-03-10", OPEN);
    const h = await slow(page, ["sendSave"], ms);
    await retype(page, day, "2026-03-11", "2026-03-10", h);
    await again(page); await expect(day).toHaveValue("2026-03-10", OPEN);
  });

  test(`일일보고 설정: 비용 구분 이름을 바꿨다가 되돌림 · 이어서 다른 이름 — ${how}`, async ({ page }) => {
    const methods = async () => (await call("dailySettingsGet", {}, "yonsei")).settings.expense_methods as string[];
    const was = await methods(), one = page.getByLabel("비용 구분 1", { exact: true });
    await openAs(page, OWNER, "/#/yonsei/daily/settings", 60_000);
    await expect(one).toHaveValue(was[0], OPEN);
    const h = await slow(page, ["dailySettingsSave"], ms);
    await retype(page, one, "가상 다른 이름", was[0], h);
    expect(await methods()).toEqual(was);
    await one.fill("가상 이름 하나"); await one.press("Tab"); await one.fill("가상 이름 둘"); await one.press("Tab");
    await expect.poll(methods, { timeout: 40_000 }).toEqual(["가상 이름 둘", ...was.slice(1)]);
    await expect(one).toHaveValue("가상 이름 둘");
    await expect(page.locator(".savest").first()).toHaveText("저장됨");
    await one.fill(was[0]); await one.press("Tab"); await expect.poll(methods, { timeout: 40_000 }).toEqual(was);
    await again(page); await expect(one).toHaveValue(was[0], OPEN);
  });
}
