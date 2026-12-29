// 모의고사를 한쪽만 본 학생: 안 본 과목은 0점으로 셈(원장님 결정 12-29). 셈 방식 둘(과목마다 · 회 환산 평균) 모두에서
//   평가 상세 · 학생 리포트 · 합친 석차 · 관리 대상 · 엑셀 백업이 같은 환산 값이고, 최종과 석차가 둘 다 본 학생 아래. 과학만 본 학생도 환산과 리포트가 나옴. '일부 과목' 표시는 남음.
// 자료는 모두 가상: ㄱ 수학 80 · 과학 60(144) / ㄴ 수학 80 만(96) / ㄷ 과학 75 만(60)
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
/** [학생, 환산, 안 본 과목(없으면 null), 리포트의 수학 칸, 과학 칸] */
const WANT: [string, number, string | null, string, string][] = [["가상학생ㄱ", 144, null, "80.0", "60.0"], ["가상학생ㄴ", 96, "물리", "80.0", "0.0"], ["가상학생ㄷ", 60, "대수", "0.0", "75.0"]];
const near = (a: unknown, b: number, m: string) => expect(Math.abs(Number(a) - b), `${m}: ${a} ≠ ${b}`).toBeLessThan(0.06);

for (const [mode, ko] of [["subject", "과목마다"], ["avg", "회 환산 평균"]] as const) {
  test(`셈 방식 '${ko}': 평가 · 합친 석차 · 관리 대상 · 엑셀이 같은 값(리포트는 다음 시험)`, async ({ request }) => {
    test.setTimeout(120_000);
    if (mode === "avg") await call(request, "rulesSave", { course_id: S.course, ...SHEET_RULES });
    const ev = (await call(request, "evalClass", { term_id: S.term, class_id: S.cls })).rows as J[];
    const group = (await call(request, "evalResult", { term_id: S.term, view: "group", class_id: S.cls })).rows as J[];
    const mock = (await call(request, "evalResult", { term_id: S.term, view: "mock" })).rows as J[];
    const focus = ((await call(request, "focusData", { term_id: S.term })).classes as J[]).find((c) => c.id === S.cls)!.focus as J[];
    const xl = ((await call(request, "weeklyBackup", { term_id: S.term })).sheets as J[]).find((x) => x.rows[0].includes("환산 총점"))!.rows as unknown[][];
    const of = (L: J[], n: string) => L.find((r) => (r.student_id ?? r.student?.student_id) === S.stu[n])!;
    for (const [k, [n, conv, off]] of WANT.entries()) {
      const e = of(ev, n), x = xl.find((r) => r.includes(n))!, h = xl[0] as string[];
      near(e.trend[0].comp, conv, `${n} 평가`); near(of(mock, n).by[1].conv, conv, `${n} 모의 환산석차`);
      near(x[h.indexOf("환산 총점")], conv, `${n} 엑셀`);
      near(of(group, n).final, e.final, `${n} 합친 석차의 최종`);
      expect([e.rank, of(group, n).rank, of(mock, n).by[1].rank], `${n} 석차`).toEqual([k + 1, k + 1, k + 1]);
      expect(e.trend[0].part ?? null, `${n} 일부 과목`).toEqual(off ? [off] : null);
      if (off) expect(x[h.indexOf(off)], "안 본 과목의 원점수 칸은 빈칸(0점과 가름)").toBe("");
    }
    // 관리 대상: 5명 이하인 반은 반 평균보다 낮은 학생만, 최종이 낮은 차례
    const mean = ev.reduce((a, r) => a + r.final, 0) / ev.length, low = ev.filter((r) => r.final < mean).sort((a, b) => a.final - b.final);
    expect(focus.map((r) => r.name), "관리 대상").toEqual(low.map((r) => r.name));
    expect(focus.map((r) => r.name)).toContain("가상학생ㄷ"); expect(focus.map((r) => r.name)).not.toContain("가상학생ㄱ");
    for (const r of focus) near(r.score, ev.find((x) => x.student_id === r.student_id)!.final, `${r.name} 관리 대상의 최종`);
    S.final = Object.fromEntries(ev.map((r) => [r.student_id, Number(r.final).toFixed(1)]));
    const S1 = (n: string) => of(ev, n).final as number;
    console.log(`[값 ${ko}] ${WANT.map(([n]) => `${n} 환산 ${of(ev, n).trend[0].comp} 최종 ${S1(n).toFixed(2)} 석차 ${of(ev, n).rank}`).join(" / ")}`);
    expect(S1("가상학생ㄴ")).toBeLessThan(S1("가상학생ㄱ")); expect(S1("가상학생ㄷ")).toBeLessThan(S1("가상학생ㄱ"));
  });

  test(`셈 방식 '${ko}': 평가 상세 · 학생 리포트 화면 — 안 본 과목은 0점 · '일부 과목'`, async ({ page }) => {
    test.setTimeout(400_000);
    await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/dash/${S.cls}`, 60_000);
    await shot(page, `${mode}_반명단`);
    for (const [nm, conv, off] of WANT) {
      await page.getByRole("link", { name: `${nm} 성적 자세히` }).click();
      const sh = page.locator("dialog[open]").last(), row = sh.getByRole("table", { name: `${nm} 모의고사 회차` }).locator("tbody tr[data-round='1']");
      await expect(row).toContainText(conv.toFixed(1));
      if (off) await expect(sh).toContainText(`1회 ${off} 안 봄)가 있어 안 본 과목은 0점으로 계산했습니다`); else await expect(sh).not.toContainText("안 본 과목");
      await shot(page, `${mode}_상세_${nm}`);
      await page.keyboard.press("Escape");
      await expect(page.locator("dialog[open]")).toHaveCount(0);
    }
    await page.goto(`/#/weiz/class/${S.term}/report/${S.cls}`);
    await idle(page);
    const make = page.locator(".main").getByRole("button", { name: "지금까지 본 시험으로 리포트 만들기" }), list = page.locator(".rp-list");
    await expect(make.or(list).first()).toBeVisible();
    if (await make.count()) { await make.click(); await page.locator("dialog[open] .btn.pri").click(); await expect(page.locator("dialog[open]")).toHaveCount(0); }
    for (const [nm, conv, off, m, s] of WANT) {
      await list.getByRole("button", { name: `${nm} 리포트 보기`, exact: true }).click();
      const d = page.locator("dialog[open]").last(), kpi = (l: string) => d.locator(".rp-kpi > *").filter({ hasText: l }).first();
      await expect(d).toContainText(nm);
      await expect(kpi("모의고사 환산 총점").locator("b")).toHaveText(conv.toFixed(1));
      await expect(kpi("최종 종합점수").locator("b")).toHaveText(S.final[S.stu[nm]]); // 평가의 최종과 같은 값
      await expect(kpi("모의고사 수학").locator("b")).toHaveText(m);
      await expect(kpi("모의고사 과학").locator("b")).toHaveText(s);
      await expect(d).not.toContainText("본 과목만으로");
      if (off) {
        await expect(kpi("모의고사 환산 총점").locator(".chip")).toHaveText("일부 과목");
        await expect(d).toContainText(`안 본 과목(1회 ${off})은 0점으로 셈했습니다`);
        await expect(d.locator(".rk tbody tr").filter({ hasText: off }).first().locator("td").nth(1)).toHaveText(/^0/);
      } else await expect(d).not.toContainText("일부 과목");
      await shot(page, `${mode}_리포트_${nm}`);
      await page.keyboard.press("Escape");
      await expect(page.locator("dialog[open]")).toHaveCount(0);
    }
  });
}
