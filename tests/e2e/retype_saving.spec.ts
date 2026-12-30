// 저장이 끝나기 전에 원래 값으로 되돌려 치면 되돌린 값이 남는다(틀129 — 전에는 '바뀐 것 없음'으로 보고 보내지 않아, 화면도 서버도 앞에 친 값으로 끝났다).
//   내신 성적 입력(두 작업공간) · 모의고사 점수 · 모의고사 시험 설정 · 기출 문항 칸 · 기출 총평(새 시험을 만드는 중 포함). 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { retype, slow, SPEEDS } from "./retype_kit";

const expect = base.configure({ timeout: 25_000 }), OPEN = { timeout: 60_000 };
test.describe.configure({ timeout: 180_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 20_000 });
const OWNER = "owner@test.kr", S: J = {}, SUBJ = encodeURIComponent("수학"), EXAM = encodeURIComponent("1-중간");
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (a: string, b: J = {}, ws = "weiz"): Promise<J> => apiCall(S.rq, a, b, S.T, ws);
const paper = (grade: number) => ({ school_id: S.sc_weiz, school_year: year, subject: "수학", grade, semester: 1, period: "중간" });
const sheet = (grade: number) => call("anaSheet", paper(grade));
const mock = async (): Promise<J> => await call("mockGet", { id: S.e });

test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  sql("update core.workspace_areas set ready = true where area in ('scores_mock', 'scores_naesin', 'analysis')");
  S.rq = await rqNew.newContext();
  S.T = await token(S.rq, OWNER, "원장");
  const cs = (await call("me")).centers as J[];
  for (const ws of ["weiz", "yonsei"]) {
    const c = S[`c_${ws}`] = cs.find((x) => x.workspace_id === ws)!.id;
    const has = ((await call("naesinPick", { area: "scores_naesin" }, ws)).subjects as J[] ?? []).some((x) => x.center_id === c && x.name === "수학");
    if (!has) await call("naesinSubjectSave", { center_id: c, name: "수학", layout: "basic", sort: 10 }, ws);
    sql(`insert into org.schools (workspace_id, center_id, name, level) values ('${ws}', ${c}, '가상되돌중', '중')`);
    const school = S[`sc_${ws}`] = ((await call("naesinPick", { area: "scores_naesin" }, ws)).schools as J[]).find((x) => x.name === "가상되돌중")!.id;
    S[`nx_${ws}`] = (await call("naesinExamEnsure", { center_id: c, school_year: year, semester: 1, period: "중간", subject: "수학" }, ws)).id;
    for (const n of ["되돌가", "되돌나"]) {
      const st = (await call("naesinStudentAdd", { center_id: c, school_year: year, school_id: school, grade_at: "중2", name: n }, ws)).student.id;
      await call("naesinRowAdd", { id: S[`nx_${ws}`], school_id: school, grade_at: "중2", student_id: st, score: "82" }, ws);
    }
  }
  const ids: string[] = [];
  for (const n of ["가상하나", "가상두리"]) ids.push((await call("studentSave", { name: n })).id);
  S.e = (await call("mockCreate", { school_year: 2026, round: 1, title: "가상 되돌 모의" })).id;
  const area = (await mock()).exam.areas.math[0];
  await call("mockItemAdd", { id: S.e, subject: "math", items: [1, 2].map((n) => ({ no: String(n), area, max: 10 })) });
  await call("mockTakerAdd", { id: S.e, student_ids: ids });
  const g = await mock();
  for (const t of g.takers as J[]) await call("mockCell", { id: S.e, attempt_id: t.id, item_id: g.items.math[0].id, value: 2, from: null });
  for (const grade of [1, 2]) {
    const id = (await call("anaEnsure", paper(grade))).id;
    await call("anaRowAdd", { id, values: { no: "1", content: "앞 문항" }, client_key: `retype-${grade}` });
    await call("anaCell", { id, field: "comment", value: "앞 총평", from: "" });
  }
});
test.afterAll(() => S.rq?.dispose());
/** 새로 연 화면 */
const again = async (page: Page) => { await page.unrouteAll({ behavior: "wait" }); await page.reload(); };

for (const [ms, how] of SPEEDS) {
  const who = ms ? "되돌가" : "되돌나", kid = ms ? "가상하나" : "가상두리", grade = ms ? 1 : 2;

  for (const ws of ["weiz", "yonsei"]) test(`내신 성적 입력(작업공간 ${ws === "weiz" ? "A" : "B"}): 점수 82 → 84 → 82 · 상태를 바꿨다가 되돌림 — ${how}`, async ({ page }) => {
    await openAs(page, OWNER, `/#/${ws}/naesin?c=${S[`c_${ws}`]}&y=${year}&s=${SUBJ}&e=${EXAM}`, 60_000);
    const c = page.getByLabel(`가상되돌중 중2 ${who} 점수`), st = page.getByLabel(`가상되돌중 중2 ${who} 상태`);
    await expect(c).toBeVisible(OPEN);
    const h = await slow(page, ["naesinCell"], ms);
    await retype(page, c, "84", "82", h);
    h.n = 0; await retype(page, st, "미응시", "정상", h);
    const row = ((await call("naesinExamGet", { id: S[`nx_${ws}`] }, ws)).rows as J[]).find((x) => x.name === who)!;
    expect([Number(row.score), row.status]).toEqual([82, "정상"]);
    await again(page); await expect(c).toHaveValue("82", OPEN); await expect(st).toHaveValue("정상");
  });

  test(`모의고사 점수: 2 → 4 → 2 · 빈칸 → 3 → 빈칸 — ${how}`, async ({ page }) => {
    await openAs(page, OWNER, `/#/weiz/mock/${S.e}/input`, 60_000);
    const c = (no: number) => page.getByLabel(`${kid} 수학 ${no}번`);
    await expect(c(1)).toBeVisible(OPEN);
    const h = await slow(page, ["mockCell"], ms);
    await retype(page, c(1), "4", "2", h);
    h.n = 0; await retype(page, c(2), "3", "", h);
    expect(((await mock()).takers as J[]).find((t) => t.name === kid)!.m).toEqual([2, null]);
    await again(page); await expect(c(1)).toHaveValue("2", OPEN); await expect(c(2)).toHaveValue("");
  });

  test(`모의고사 시험 설정: 메모 · 배점 · 모의 종합 반영을 고쳤다가 되돌림 — ${how}`, async ({ page }) => {
    await openAs(page, OWNER, `/#/weiz/mock/${S.e}/settings`, 60_000);
    const memo = page.getByRole("textbox", { name: "메모", exact: true }), max = page.getByLabel("수학 2번 배점"), total = page.getByLabel("모의 종합에 반영", { exact: false });
    await expect(memo).toBeVisible(OPEN);
    const was = (await mock()).exam, on = await total.isChecked();
    const h = await slow(page, ["mockExamCell", "mockItemCell"], ms);
    await retype(page, memo, "고친 메모", "", h);
    h.n = 0; await retype(page, max, "20", "10", h);
    await total.click(); await total.click();
    await expect.poll(() => h.open === 0 && Date.now() - h.at > 1000, { timeout: 60_000 }).toBe(true);
    expect(await total.isChecked()).toBe(on);
    const g = await mock();
    expect([g.exam.memo ?? "", g.items.math[1].max, g.exam.in_mock_total]).toEqual([was.memo ?? "", 10, was.in_mock_total]);
    await again(page); await expect(max).toHaveValue("10", OPEN); await expect(memo).toHaveValue(""); expect(await total.isChecked()).toBe(on);
  });

  test(`기출: 문항 내용 · 총평을 고쳤다가 되돌림 · 새 시험을 만드는 중에 총평을 지움 — ${how}`, async ({ page }) => {
    const url = (g: number) => `/#/weiz/naesin/qinput?c=${S.c_weiz}&y=${year}&s=${SUBJ}&l=${encodeURIComponent("중")}&sc=${S.sc_weiz}&g=${g}&e=${EXAM}`;
    await openAs(page, OWNER, url(grade), 60_000);
    const c = page.getByLabel("1번째 줄 세부 내용"), sum = page.getByLabel("문항 분석 총평"), by = page.getByLabel("총평 작성자");
    await expect(c).toHaveValue("앞 문항", OPEN);
    const h = await slow(page, ["anaCell", "anaEnsure"], ms);
    await retype(page, c, "고친 문항", "앞 문항", h);
    h.n = 0; await retype(page, sum, "고친 총평", "앞 총평", h);
    const g = await sheet(grade);
    expect([g.questions[0].content, g.paper.comment]).toEqual(["앞 문항", "앞 총평"]);
    await again(page); await expect(c).toHaveValue("앞 문항", OPEN); await expect(sum).toHaveValue("앞 총평");
    if (!ms) return; // 아래는 시험 번호를 받기 전에 되돌리는 것이라 늦춘 때만
    await page.goto(url(3)); await expect(page.locator(".loading")).toHaveCount(0, OPEN); await expect(sum).toHaveValue("");
    const h3 = await slow(page, ["anaCell", "anaEnsure"], ms);
    await retype(page, sum, "새 총평", "", h3);
    // 시험을 만드는 동안 다른 칸에 쓰던 글이 번호를 받을 때 빈칸이 되지 않는다
    expect(h3.bodies.filter((b) => b.action === "anaEnsure")).toHaveLength(1);
    expect((await sheet(3)).paper.comment ?? "").toBe("");
    await again(page); await expect(sum).toHaveValue("", OPEN); await expect(by).toHaveValue("");
  });
}

// 같은 칸을 두 번 고친 직후(첫 값을 보내는 중) 옮기면 둘째 값이 말없이 사라졌다: 묻지 않고 답을 기다린 뒤 옮긴다
for (const how of ["작업공간 옮기기", "로그아웃"]) test(`모의고사 점수: 한 칸을 두 번 고친 직후 ${how} — 둘째 값까지 저장된 뒤 옮김`, async ({ page }) => {
  const kid = "가상두리", to = how === "로그아웃" ? 7 : 6;
  await openAs(page, OWNER, `/#/weiz/mock/${S.e}/input`, 60_000);
  const c = page.getByLabel(`${kid} 수학 1번`);
  await expect(c).toBeVisible(OPEN);
  const h = await slow(page, ["mockCell"], 2000);
  await c.fill("5"); await c.press("Tab"); await expect.poll(() => h.n).toBe(1);
  await c.fill(String(to)); await c.press("Tab");
  if (how === "로그아웃") { await page.getByRole("button", { name: "내 계정" }).click(); await page.getByRole("button", { name: "로그아웃" }).click(); }
  else await page.evaluate(() => { location.hash = "#/yonsei/home"; });
  await expect(page.getByRole("dialog", { name: "저장하는 중입니다…" })).toBeVisible();
  await expect(c).toHaveCount(0);
  expect(h.bodies.map((b) => Number(b.value))).toEqual([5, to]);
  expect(((await mock()).takers as J[]).find((t) => t.name === kid)!.m[0]).toBe(to);
});
