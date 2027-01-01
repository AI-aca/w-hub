// 휴회한 학생의 휴회 기간 회차(총괄 12-23 2): 리포트 · 흐름 그래프 · 성적표 · 평가(학생 상세 회차 표)에 '결시'가 아니라 '휴회'로 적는다.
//   셈은 지금 규칙 그대로(휴회 회 · 결시 회 모두 셈에서 뺌). 같은 회에 그냥 안 본 학생은 '결시'로 남는다. 손 계산과 대조(PC 1707).
// 휴회 = 실전특강 › 학생·반편성의 휴회 · 복귀(classPause). 시험 날 휴회 중이고 점수가 없으면 그 회는 휴회.
// 자료는 모두 가상(가명 학생 · 가명 강사 · 가명 센터 '달빛(지역)'). 사진은 작업공간 · 기관 이름을 가린다. SHOT_TAG=전 이면 사진만 찍는다(고치기 전 화면).
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect as baseExpect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { seedTermMock } from "./term_mock_seed";
import { seedReport } from "./report_seed";
import { API, SIGN, WEB } from "./urls";
import { SHEET_RULES } from "./sheet_rules";

const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000 });
const TAG = process.env.SHOT_TAG ?? "후";
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/pause_walk`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
type J = Record<string, any>; // deno-lint-ignore no-explicit-any
const S: J = {};
const C1 = "달빛(지역)", COURSE = "가상 휴회과정", TERM = "가상 휴회학기", CLS = "가상휴회반";
const DATES = ["2026-03-07", "2026-03-14", "2026-03-21", "2026-03-28", "2026-04-04", "2026-04-11"];
const PAUSE = ["2026-03-25", "2026-04-08"]; // 정: 3-25 휴회 → 4-08 복귀 = 4회(3-28) · 5회(4-04) 휴회
type Sc = [number, number] | null;
/** [이름, 1~6회(대수 만점 40 · 물리 만점 30) — null = 안 봄]. 갑은 5회 그냥 결시, 정은 4 · 5회 휴회, 병은 모두 봄 */
const STU: [string, Sc[]][] = [
  ["가상휴회갑", [[40, 15], [20, 15], [30, 30], [40, 30], null, [30, 15]]],
  ["가상휴회병", [[20, 15], [20, 15], [20, 15], [20, 15], [20, 15], [20, 15]]],
  ["가상휴회정", [[30, 30], [10, 15], [20, 15], null, null, [40, 30]]],
];
const WHY: Record<string, Record<number, string>> = { 가상휴회갑: { 5: "미응시" }, 가상휴회병: {}, 가상휴회정: { 4: "휴회", 5: "휴회" } };

// ---- 손 계산: 환산 = 수학 × 3 + 과학 × 8/3. 기록 없음 → 과목 = (20 + 넣지 않은 과제 B 60 × 0.15 + 0.35 × (본 회 환산 평균 ÷ 2)) ÷ 0.75(한 번도 안 본 테스트 25% 를 뺌), 최종 = 과목(대수 0.6 + 물리 0.4). 휴회 · 결시 회는 셈에서 뺌 ----
const comp = ([m, s]: [number, number]) => m * 3 + s * 8 / 3;
const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const f1 = (x: number | null) => (x == null ? "-" : (Math.round(x * 10) / 10).toFixed(1));
const took = (sc: Sc[], m: number) => sc[m - 1];
const finalOf = (sc: Sc[], upto: number) => { const c = sc.slice(0, upto).filter((x): x is [number, number] => !!x).map(comp); return (20 + 9 + 0.35 * (c.length ? mean(c)! / 2 : 0)) / 0.75; };
const rAvg = (m: number) => mean(STU.map(([, sc]) => took(sc, m)).filter((x): x is [number, number] => !!x).map(comp))!;
/** 2차(1~6회를 넣은 리포트) 첫 쪽 환산 칸: 학생 본 회 평균 · 본 회차 반 평균 */
const k2 = (sc: Sc[]) => { const R = [1, 2, 3, 4, 5, 6].filter((m) => took(sc, m)); return [mean(R.map((m) => comp(took(sc, m)!))), mean(R.map(rAvg))]; };

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 30_000 });
const MASK = ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}"
  + ".top .chip.wsname{font-size:0 !important}.top .chip.wsname::after{content:'작업공간 A';font-size:12px !important}"
  + ".paper-org,.paper-f span:last-child{font-size:0 !important}.paper-org::after,.paper-f span:last-child::after{content:'작업공간 A';font-size:11px !important}";
let n = 0;
async function shot(page: Page, name: string, at?: Locator) {
  mkdirSync(OUT, { recursive: true });
  n++;
  await page.addStyleTag({ content: MASK });
  await page.mouse.move(1, 1);
  await at?.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/${TAG}_${String(n).padStart(2, "0")}_${name}.png` });
}
const trend = (v: Locator) => v.getByRole("img", { name: "모의고사 종합 추이(200점)" });

test.beforeAll(() => { resetDb(); });

test("준비: 과정 · 학기 · 과목 둘 · 반 · 학생 셋 · 모의고사 여섯 회 · 정 휴회(3-25) · 복귀(4-08)", async ({ request }) => {
  test.setTimeout(150_000);
  S.owner = await token(request, "owner@test.kr", "원장");
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly', 'scores_mock')`);
  S.cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz" && c.name === C1)!.id;
  await call(request, "staffSave", { name: "가상휴회강사" });
  await call(request, "classSetup", { kind: "course", name: COURSE });
  let m = await call(request, "classMeta");
  S.course = m.courses.find((c: J) => c.name === COURSE).id;
  await call(request, "rulesSave", { course_id: S.course, ...SHEET_RULES }); // 엑셀 방식 과정(손 계산 기준)
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: TERM, starts_on: "2026-03-01", ends_on: "2026-12-31" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "물리", category: "과학" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: CLS });
  m = await call(request, "classMeta");
  S.term = m.terms.find((t: J) => t.name === TERM).id;
  S.cls = m.classes.find((c: J) => c.name === CLS).id;
  const sj = (nm: string) => m.subjects.find((x: J) => x.name === nm && x.course_id === S.course).id;
  const tch = m.staff.find((x: J) => x.name === "가상휴회강사").id;
  for (const [t, nm] of [["10:00", "대수"], ["13:00", "물리"]]) {
    await call(request, "sessionSave", { term_id: S.term, on_date: DATES[0], start_t: t, end_t: `${Number(t.slice(0, 2)) + 2}:00`, week_label: "1주", mock: true,
      cells: [{ class_id: S.cls, subject_id: sj(nm), staff_id: tch }] });
  }
  S.stu = {};
  for (const [nm] of STU) {
    const s = await call(request, "studentSave", { name: nm, center_id: S.cid, school_name: "가상휴회중학교" });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
    const r = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === s.id);
    await call(request, "rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: S.cls });
    S.stu[nm] = s.id;
  }
  for (const [k, d] of DATES.entries()) {
    const rows = STU.filter(([, sc]) => sc[k]).map(([nm, sc]) => ({ student_id: S.stu[nm], m: sc[k]![0], s: sc[k]![1] }));
    await seedTermMock((a, b) => call(request, a, b), { term_id: S.term, school_year: 2026, round: k + 1, date: d, mathMax: 40, sciMax: 30, rows, title: `가상 휴회모의 ${k + 1}회` });
  }
  await seedReport((a, b) => call(request, a, b), S.term);
  await seedReport((a, b) => call(request, a, b), S.term, { name: "2차", rounds: [1, 2, 3, 4, 5, 6] });
  const ver = async () => (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === S.stu["가상휴회정"]).ver;
  await call(request, "classPause", { course_id: S.course, student_id: S.stu["가상휴회정"], paused: true, on_date: PAUSE[0], note: "가상 휴회", from_ver: await ver() });
  await call(request, "classPause", { course_id: S.course, student_id: S.stu["가상휴회정"], paused: false, on_date: PAUSE[1], note: "가상 복귀", from_ver: await ver() });
});

test("평가 학생 상세 회차 표 · 학생 리포트 2차(그래프 · 설명 글 · 성적표 · 인쇄): 휴회 회는 '휴회', 그냥 안 본 회는 '결시', 셈은 본 회만", async ({ page }) => {
  test.setTimeout(300_000);
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 960 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");

  // 1. 평가: 반 명단 최종(손 계산) → 정 학생 상세 회차 표 4 · 5회 = 휴회, 갑 5회 = 결시
  await page.goto(`/#/weiz/class/${S.term}/dash/${S.cls}`);
  await idle(page);
  const ev = page.locator("table.ev");
  await expect(ev.locator("tbody tr")).toHaveCount(3);
  const detail = async (nm: string) => {
    await page.getByRole("link", { name: `${nm} 성적 자세히` }).click();
    const sh = page.locator(".sheet, [role=dialog]").filter({ hasText: "항목별 점수" }).last();
    await expect(sh.locator(".dh")).toContainText(nm);
    return sh;
  };
  let sh = await detail("가상휴회정");
  const tbl = sh.getByRole("table", { name: "가상휴회정 모의고사 회차" });
  await shot(page, "평가_학생상세_정_회차표", tbl);
  if (TAG === "전") {
    await page.keyboard.press("Escape");
  } else {
    const hd = (await ev.locator("thead th").allInnerTexts()).map((t) => t.replace(/[▲▼]/g, "").trim());
    for (const [nm, sc] of STU) {
      const got = Number((await ev.locator("tbody tr").filter({ hasText: nm }).locator("td").allInnerTexts())[hd.indexOf("총점")]);
      expect(Math.abs(got - finalOf(sc, 6)) <= 0.05 + 1e-9, `${nm} 최종 ${got} / 손 ${f1(finalOf(sc, 6))}(휴회 · 결시 회 뺌)`).toBe(true);
    }
    for (const m of [1, 2, 3, 6]) await expect(tbl.locator(`tr[data-round="${m}"]`)).toContainText("넣음");
    for (const m of [4, 5]) await expect(tbl.locator(`tr[data-round="${m}"]`), `정 ${m}회`).toContainText("휴회(계산에서 뺌)");
    await expect(tbl).not.toContainText("미응시");
    await page.keyboard.press("Escape");
    sh = await detail("가상휴회갑");
    const tg = sh.getByRole("table", { name: "가상휴회갑 모의고사 회차" });
    await expect(tg.locator('tr[data-round="5"]'), "갑 5회 = 그냥 결시").toContainText("안 봄(계산에서 뺌)");
    await expect(tg).not.toContainText("휴회(");
    await page.keyboard.press("Escape");
  }

  // 2. 학생 리포트 2차(1~6회): 정 — 숫자는 본 회만, 그래프 4 · 5회 자리 '휴회' · 선 끊김, 설명 글 · 성적표 칸 '휴회'
  await page.goto(`/#/weiz/class/${S.term}/report/${S.cls}/2`);
  await idle(page);
  const list = page.getByRole("table", { name: "학생 리포트 목록" });
  await list.locator("tbody tr").filter({ hasText: "가상휴회정" }).locator(".pv-open").click();
  const v = page.getByRole("dialog", { name: "학생 리포트" });
  await expect(v.locator(".rp-id .namebox")).toHaveText("가상휴회정");
  await expect(v.locator(".rp-kpi")).toBeVisible();
  await shot(page, "리포트_정_2차_그래프");
  await v.locator(".rp-t.rk").first().scrollIntoViewIfNeeded();
  await shot(page, "리포트_정_2차_성적표");
  if (TAG === "전") return;
  const [pm, pc] = k2(STU[2][1]);
  const k0 = await v.locator(".rp-kpi > div").first();
  await expect(k0.locator("b")).toHaveText(f1(pm));
  await expect(k0.locator("small")).toHaveText(`본 회차 반 평균 ${f1(pc)}`);
  const gapIs = async (c: Locator, nm: string, want: Record<number, string>) => {
    await expect(c.locator(".tr-gap"), `${nm} 빈 회 글자 수`).toHaveCount(Object.keys(want).length);
    for (const [m, t] of Object.entries(want)) await expect(c.locator(".tr-gap title").filter({ hasText: new RegExp(`^${t}: ${nm} ${m}회\\(점수 없음\\)$`) }), `${nm} ${m}회 ${t}`).toHaveCount(1);
  };
  await gapIs(trend(v), "가상휴회정", WHY["가상휴회정"]);
  expect(await trend(v).locator('polyline[style*="--chart-1)"]').count(), "정 학생 선: 1~3회 · 6회 두 조각").toBe(2);
  await expect(v.locator(".rp-call")).toContainText("4회는 휴회, 5회는 휴회(점수 없음)이라 기간 평균은 본 회차만으로 냈습니다.");
  await expect(v.locator(".rp-gap")).toHaveCount(2);
  for (const g of await v.locator(".rp-gap b").allInnerTexts()) expect(g).toBe("휴회");
  // 3. 인쇄 종이도 같음 · 갑(5회 결시)은 '결시'
  await page.evaluate(() => { const w = window as unknown as { __pt: number }; w.__pt = 0; window.print = () => { w.__pt++; }; });
  await v.getByRole("button", { name: "인쇄", exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __pt: number }).__pt)).toBe(1);
  const root = page.locator("#paper-print");
  await gapIs(trend(root), "가상휴회정", WHY["가상휴회정"]);
  await expect(root.locator(".rp-gap b")).toHaveText(["휴회", "휴회"]);
  await page.evaluate(() => dispatchEvent(new Event("afterprint")));
  await expect(root).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(v).toHaveCount(0);
  await list.locator("tbody tr").filter({ hasText: "가상휴회갑" }).locator(".pv-open").click();
  await expect(v.locator(".rp-id .namebox")).toHaveText("가상휴회갑");
  await gapIs(trend(v), "가상휴회갑", WHY["가상휴회갑"]);
  await expect(v.locator(".rp-gap b")).toHaveText(["미응시"]);
  const [gm, gc] = k2(STU[0][1]);
  await expect(v.locator(".rp-kpi > div").first().locator("b")).toHaveText(f1(gm));
  await expect(v.locator(".rp-kpi > div").first().locator("small")).toHaveText(`본 회차 반 평균 ${f1(gc)}`);
  await shot(page, "리포트_갑_2차_결시");
});
