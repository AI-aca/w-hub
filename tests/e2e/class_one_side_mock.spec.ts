// 모의고사를 한쪽만 본 학생(수학만 · 과학만): 셈 방식 둘(과목마다 · 회 환산 평균) 모두에서
//   평가 상세의 회차 줄 = 본 쪽 백분율 × 2 와 '수학만' · '과학만' 표시, 학생 리포트도 같은 값 · 안 본 쪽은 '기록 없음'(0.0 이나 보완할 점으로 나오지 않음) · 과학만 본 학생의 리포트도 나옴 · 둘 다 본 학생은 144.0 그대로.
// 자료는 모두 가상: ㄱ 수학 80 · 과학 60(144) / ㄴ 수학 80 만(160) / ㄷ 과학 75 만(150)
import { execFileSync } from "node:child_process";
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { SHEET_RULES } from "./sheet_rules";
import { seedTermMock } from "./term_mock_seed";

const expect = baseExpect.configure({ timeout: 30_000 });
test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 30_000, viewport: { width: 1707, height: 897 } });
const shot = shooter("class_one_side_mock");
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const S: J = {};
const C1 = "달빛(지역)", COURSE = "가상 회차과정", TERM = "가상 회차학기", CLS = "가상회차반";
const STU: [string, [number | null, number | null]][] = [["가상학생ㄱ", [80, 60]], ["가상학생ㄴ", [80, null]], ["가상학생ㄷ", [null, 75]]];
type RQ = Parameters<typeof token>[0];
const call = (rq: RQ, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");

test.beforeAll(() => { resetDb(); });

test("준비(다른 메뉴의 일): 과정 · 학기 · 과목 둘 · 반 · 수업 두 칸 · 학생 셋 · 모의고사 두 회(학기에 이음)", async ({ request }) => {
  test.setTimeout(600_000);
  S.owner = await token(request, "owner@test.kr", "원장");
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly', 'scores_mock')`);
  S.cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz" && c.name === C1)!.id;
  await call(request, "staffSave", { name: "가상회차강사" });
  await call(request, "classSetup", { kind: "course", name: COURSE });
  let m = await call(request, "classMeta");
  S.course = m.courses.find((c: J) => c.name === COURSE).id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: TERM, starts_on: "2026-03-01", ends_on: "2026-12-31" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "물리", category: "과학" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: CLS });
  m = await call(request, "classMeta");
  S.term = m.terms.find((t: J) => t.name === TERM).id;
  S.cls = m.classes.find((c: J) => c.name === CLS).id;
  const sj = (nm: string) => m.subjects.find((x: J) => x.name === nm && x.course_id === S.course).id;
  const tch = m.staff.find((x: J) => x.name === "가상회차강사").id;
  for (const [t, nm] of [["10:00", "대수"], ["13:00", "물리"]]) {
    await call(request, "sessionSave", { term_id: S.term, on_date: "2026-03-07", start_t: t, end_t: `${Number(t.slice(0, 2)) + 2}:00`, week_label: "1주", mock: true,
      cells: [{ class_id: S.cls, subject_id: sj(nm), staff_id: tch }] });
  }
  S.stu = {};
  for (const [nm] of STU) {
    const s = await call(request, "studentSave", { name: nm, center_id: S.cid, school_name: "가상회차중학교" });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
    const r = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === s.id);
    await call(request, "rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: S.cls });
    S.stu[nm] = s.id;
  }
  await seedTermMock((a, b) => call(request, a, b), { term_id: S.term, school_year: 2026, round: 1, date: "2026-03-07", mathMax: 100, sciMax: 100, title: "가상 모의 1회",
    rows: STU.map(([n, [m, s]]) => ({ student_id: S.stu[n], m, s })) }).then((x) => { S.aid = x.aid; });
});

const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 60_000 });
/** [학생, 환산, 표시(없으면 null), 리포트의 수학 칸, 과학 칸] */
const WANT: [string, string, string | null, string, string][] = [["가상학생ㄱ", "144.0", null, "80.0", "60.0"], ["가상학생ㄴ", "160.0", "수학만", "80.0", "기록 없음"], ["가상학생ㄷ", "150.0", "과학만", "기록 없음", "75.0"]];

for (const [mode, ko] of [["subject", "과목마다"], ["avg", "회 환산 평균"]] as const) test(`셈 방식 '${ko}': 평가 상세 · 학생 리포트가 본 쪽 백분율 × 2 로 같은 값`, async ({ page, request }) => {
  test.setTimeout(400_000);
  if (mode === "avg") await call(request, "rulesSave", { course_id: S.course, ...SHEET_RULES });
  await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/dash/${S.cls}`, 60_000);
  for (const [nm, conv, tag] of WANT) {
    await page.getByRole("link", { name: `${nm} 평가 상세 보기` }).click();
    const sh = page.locator("dialog[open]").last(), row = sh.getByRole("table", { name: `${nm} 모의고사 회차` }).locator("tbody tr[data-round='1']");
    await expect(row).toContainText(conv);
    if (tag) { await expect(row.locator(".chip")).toHaveText(tag); await expect(row).toContainText(`${tag === "수학만" ? "물리" : "대수"} 안 봄 · 본 과목만으로 셈`); }
    else await expect(row).not.toContainText("본 과목만으로");
    await row.scrollIntoViewIfNeeded();
    await shot(page, `${mode}_상세_${nm}`);
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
  }
  await page.goto(`/#/weiz/class/${S.term}/report/${S.cls}`);
  await idle(page);
  const make = page.locator(".main").getByRole("button", { name: "지금까지로 리포트 만들기" }), list = page.locator(".rp-list");
  await expect(make.or(list).first()).toBeVisible();
  if (await make.count()) { await make.click(); await page.locator("dialog[open] .btn.pri").click(); await expect(page.locator("dialog[open]")).toHaveCount(0); }
  for (const [nm, conv, tag, m, s] of WANT) {
    await list.getByRole("button", { name: nm, exact: true }).click();
    const d = page.locator("dialog[open]").last(), kpi = (l: string) => d.locator(".rp-kpi > *").filter({ hasText: l }).first();
    await expect(d).toContainText(nm);
    await expect(kpi("모의고사 환산 총점")).toContainText(conv);
    await expect(kpi("모의고사 수학")).toContainText(m);
    await expect(kpi("모의고사 과학")).toContainText(s);
    if (tag) {
      await expect(kpi("모의고사 환산 총점").locator(".chip")).toHaveText(tag);
      const off = tag === "수학만" ? "과학" : "수학";
      await expect(d).toContainText("빼고 본 과목만으로 합계·환산 총점을 냈습니다(수학이나 과학만 봤으면 그 백분율 × 2)");
      await expect(d, "안 본 쪽을 0점으로 보고 보완할 점에 적지 않음").not.toContainText(new RegExp(`모의고사 ${off}( 평균 0\\.0|\\([−-])`));
    } else await expect(d).not.toContainText("본 과목만으로 합계·환산 총점을 냈습니다");
    await shot(page, `${mode}_리포트_${nm}`);
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
  }
});
