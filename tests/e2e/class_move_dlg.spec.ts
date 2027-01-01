// 반 옮기기 · 휴회 창(shell/classmove.ts, 총괄 12-23 1 · 2): 실전특강 › 학생·반편성의 [반 · 휴회] · 반 고르기 · 학생 한 명 › [실전특강] 탭이 같은 창 하나를 연다.
//   휴회: 시작 날 · 복귀 날(비우면 휴회 중) 넣기 → 고치기 → 거두기 · 복귀 날 [복귀]. 넣을 때마다 평가 학생 상세 회차 표 · 학생 리포트 2차의
//   '휴회(셈에서 뺌)' / '안 봄(결시 — 셈에서 뺌)'이 그 날짜대로 바뀌는지 손 계산과 견준다(최종 점수는 두 경우 모두 셈에서 빼므로 그대로).
//   반 옮기기: 반 고르기 → 같은 창(고른 반이 채워짐 · 날짜 기본 오늘 · 까닭은 꼭 고름) → 옮김 · 학생 탭에서 [바로잡기].
// 자료는 모두 가상(가명 학생 · 가명 강사 · 가명 센터 '달빛(지역)'). 사진은 작업공간 이름을 가린다(PC 1707).
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect as baseExpect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { seedTermMock } from "./term_mock_seed";
import { seedReport } from "./report_seed";
import { API, SIGN, WEB } from "./urls";
import { failShown } from "./toast_kit";
import { SHEET_RULES } from "./sheet_rules";

const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000 });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/class_move_dlg`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
type J = Record<string, any>; // deno-lint-ignore no-explicit-any
const S: J = {};
const C1 = "달빛(지역)", COURSE = "가상 옮김과정", TERM = "가상 옮김학기", CLS = ["가상옮김1반", "가상옮김2반"];
const DATES = ["2026-03-07", "2026-03-14", "2026-03-21", "2026-03-28", "2026-04-04", "2026-04-11"];
const TODAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
type Sc = [number, number] | null;
/** [이름, 1~6회(대수 만점 40 · 물리 만점 30) — null = 안 봄]. 정은 4 · 5회를 안 봄(휴회인지 결시인지는 휴회 기간이 정한다) */
const STU: [string, Sc[]][] = [
  ["가상옮김병", [[20, 15], [20, 15], [20, 15], [20, 15], [20, 15], [20, 15]]],
  ["가상옮김정", [[30, 30], [10, 15], [20, 15], null, null, [40, 30]]],
];
const JEONG = "가상옮김정", BYEONG = "가상옮김병";

// ---- 손 계산 ----
const comp = ([m, s]: [number, number]) => m * 3 + s * 8 / 3;
const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const f1 = (x: number | null) => (x == null ? "-" : (Math.round(x * 10) / 10).toFixed(1));
/** 최종(기록 없음): (20 + 넣지 않은 과제 B 60 × 0.15 + 0.35 × (본 회 환산 평균 ÷ 2)) ÷ 0.75(한 번도 안 본 테스트 25% 를 뺌) — 휴회 · 결시 회는 모두 셈에서 뺌 */
const finalOf = (sc: Sc[]) => { const c = sc.filter((x): x is [number, number] => !!x).map(comp); return (20 + 9 + 0.35 * (c.length ? mean(c)! / 2 : 0)) / 0.75; };
/** 안 본 회의 글: 시험 날이 휴회 기간(시작 날 ≤ 날 < 복귀 날, 복귀 날이 없으면 끝없음) 안이면 휴회, 아니면 결시 */
type Per = { start: string; end: string | null };
const whyOf = (m: number, ps: Per[]) => (ps.some((p) => p.start <= DATES[m - 1] && (p.end == null || DATES[m - 1] < p.end)) ? "휴회" : "미응시");
const LABEL = { 휴회: "휴회(계산에서 뺌)", 미응시: "안 봄(계산에서 뺌)" } as const;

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
  + ".top .chip.wsname{font-size:0 !important}.top .chip.wsname::after{content:'작업공간 A';font-size:12px !important}";
let n = 0;
async function shot(page: Page, name: string) {
  mkdirSync(OUT, { recursive: true });
  n++;
  await page.addStyleTag({ content: MASK });
  await page.mouse.move(1, 1);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/${String(n).padStart(2, "0")}_${name}.png` });
}
const dlg = (page: Page) => page.getByRole("dialog", { name: "반 옮기기 · 휴회" });
const toasts = (page: Page) => page.locator("#toasts");
async function start(page: Page) {
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 960 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
}
async function roster(page: Page) {
  await page.goto(`/#/weiz/class/${S.term}/roster`);
  await idle(page);
  await expect(page.getByRole("button", { name: `반 옮기기·쉬기: ${JEONG}` })).toBeVisible();
}
/** 명단 줄의 [반 · 휴회] → 창 → [휴회 · 복귀] 탭 */
async function pauseTab(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: `반 옮기기·쉬기: ${JEONG}` }).click();
  const d = dlg(page);
  await expect(d.getByTestId("move-now")).toBeVisible();
  await d.getByRole("tab", { name: "휴회 · 복귀" }).click();
  return d;
}
/** 평가 학생 상세(정) 회차 표 4 · 5회의 글 = 손 계산, 최종 = 손 계산(휴회 · 결시 모두 뺌) · 리포트 2차 빈 회 글 = 손 계산 */
async function checkEval(page: Page, ps: Per[], tag: string) {
  await page.goto(`/#/weiz/class/${S.term}/dash/${S.cls[0]}`);
  await idle(page);
  const ev = page.locator("table.ev");
  await expect(ev.locator("tbody tr")).toHaveCount(2);
  const hd = (await ev.locator("thead th").allInnerTexts()).map((t) => t.replace(/[▲▼]/g, "").trim());
  for (const [nm, sc] of STU) {
    const got = Number((await ev.locator("tbody tr").filter({ hasText: nm }).locator("td").allInnerTexts())[hd.indexOf("총점")]);
    expect(Math.abs(got - finalOf(sc)) <= 0.05 + 1e-9, `${tag} ${nm} 최종 ${got} / 손 ${f1(finalOf(sc))}`).toBe(true);
  }
  await page.getByRole("link", { name: `${JEONG} 성적 자세히` }).click();
  const sh = page.locator(".sheet, [role=dialog]").filter({ hasText: "항목별 점수" }).last();
  const tbl = sh.getByRole("table", { name: `${JEONG} 모의고사 회차` });
  for (const m of [1, 2, 3, 6]) await expect(tbl.locator(`tr[data-round="${m}"]`)).toContainText("넣음");
  for (const m of [4, 5]) await expect(tbl.locator(`tr[data-round="${m}"]`), `${tag} 정 ${m}회 = ${whyOf(m, ps)}`).toContainText(LABEL[whyOf(m, ps)]);
  await tbl.scrollIntoViewIfNeeded();
  await shot(page, `${tag}_평가_정_회차표`);
  await page.keyboard.press("Escape");
  // 학생 리포트 2차(1~6회): 빈 회 글 = 손 계산
  await page.goto(`/#/weiz/class/${S.term}/report/${S.cls[0]}/2`);
  await idle(page);
  await page.getByRole("table", { name: "학생 리포트 목록" }).locator("tbody tr").filter({ hasText: JEONG }).locator(".pv-open").click();
  const v = page.getByRole("dialog", { name: "학생 리포트" });
  await expect(v.locator(".rp-id .namebox")).toHaveText(JEONG);
  await expect(v.locator(".rp-gap b"), `${tag} 리포트 2차 4 · 5회`).toHaveText([whyOf(4, ps), whyOf(5, ps)]);
  await v.locator(".rp-gap").first().scrollIntoViewIfNeeded();
  await shot(page, `${tag}_리포트2차_정`);
  await page.keyboard.press("Escape");
  await expect(v).toHaveCount(0);
}

test.beforeAll(() => { resetDb(); });

test("준비: 과정 · 학기 · 과목 둘 · 반 둘 · 학생 둘(1반) · 모의고사 여섯 회(정은 4 · 5회 안 봄)", async ({ request }) => {
  test.setTimeout(150_000);
  S.owner = await token(request, "owner@test.kr", "원장");
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly', 'scores_mock')`);
  S.cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz" && c.name === C1)!.id;
  await call(request, "staffSave", { name: "가상옮김강사" });
  await call(request, "classSetup", { kind: "course", name: COURSE });
  let m = await call(request, "classMeta");
  S.course = m.courses.find((c: J) => c.name === COURSE).id;
  await call(request, "rulesSave", { course_id: S.course, ...SHEET_RULES }); // 엑셀 방식 과정(손 계산 기준)
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: TERM, starts_on: "2026-03-01", ends_on: "2026-12-31" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "물리", category: "과학" });
  for (const c of CLS) await call(request, "classSetup", { kind: "class", course_id: S.course, name: c });
  m = await call(request, "classMeta");
  S.term = m.terms.find((t: J) => t.name === TERM).id;
  S.cls = CLS.map((c) => m.classes.find((x: J) => x.name === c).id);
  const sj = (nm: string) => m.subjects.find((x: J) => x.name === nm && x.course_id === S.course).id;
  const tch = m.staff.find((x: J) => x.name === "가상옮김강사").id;
  for (const [t, nm] of [["10:00", "대수"], ["13:00", "물리"]]) {
    await call(request, "sessionSave", { term_id: S.term, on_date: DATES[0], start_t: t, end_t: `${Number(t.slice(0, 2)) + 2}:00`, week_label: "1주", mock: true,
      cells: [{ class_id: S.cls[0], subject_id: sj(nm), staff_id: tch }] });
  }
  S.stu = {};
  for (const [nm] of STU) {
    const s = await call(request, "studentSave", { name: nm, center_id: S.cid, school_name: "가상옮김중학교" });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
    const r = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === s.id);
    await call(request, "rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: S.cls[0] });
    S.stu[nm] = s.id;
  }
  for (const [k, d] of DATES.entries()) {
    const rows = STU.filter(([, sc]) => sc[k]).map(([nm, sc]) => ({ student_id: S.stu[nm], m: sc[k]![0], s: sc[k]![1] }));
    await seedTermMock((a, b) => call(request, a, b), { term_id: S.term, school_year: 2026, round: k + 1, date: d, mathMax: 40, sciMax: 30, rows, title: `가상 옮김모의 ${k + 1}회` });
  }
  await seedReport((a, b) => call(request, a, b), S.term);
  await seedReport((a, b) => call(request, a, b), S.term, { name: "2차", rounds: [1, 2, 3, 4, 5, 6] });
});

test("휴회 없음: 정 4 · 5회 = 결시(손 계산)", async ({ page }) => {
  test.setTimeout(240_000);
  await start(page);
  await checkEval(page, [], "0휴회없음");
});

test("휴회 넣기(학생·반편성 [반 · 휴회]): 3-25 ~ 4-08 복귀 → 4 · 5회 휴회 · 명단 칩 휴회 아님(복귀함) · 겹치는 기간은 막힘", async ({ page }) => {
  test.setTimeout(300_000);
  await start(page);
  await roster(page);
  let d = await pauseTab(page);
  await expect(d.getByText("휴회한 적이 없습니다.")).toBeVisible();
  await d.getByLabel("휴회 시작 날").fill("2026-03-25");
  await d.getByLabel("휴회 복귀 날").fill("2026-04-08");
  await d.getByLabel("휴회 메모").fill("가상 휴회");
  await shot(page, "1넣기_창_채움");
  await d.getByRole("button", { name: "휴회 넣기" }).click();
  await expect(toasts(page)).toContainText("휴회를 넣었습니다.");
  await expect(d.getByTestId("pause-row")).toHaveCount(1);
  await expect(d.getByTestId("pause-row")).toContainText("2026-03-25");
  await expect(d.getByTestId("pause-row")).toContainText("2026-04-08");
  await expect(d.getByTestId("move-now-status")).toHaveText("수강 중");
  // 겹치는 기간(4-05 ~ 4-10)은 서버가 막음 — 기간은 그대로 하나
  await d.getByLabel("휴회 시작 날").fill("2026-04-05");
  await d.getByLabel("휴회 복귀 날").fill("2026-04-10");
  await d.getByRole("button", { name: "휴회 넣기" }).click();
  await expect(failShown(page)).toContainText("다른 휴회 기간(");
  await expect(d.getByTestId("pause-row")).toHaveCount(1);
  await shot(page, "1넣기_뒤_겹침막힘");
  await d.locator(".df").getByRole("button", { name: "닫기" }).click();
  // 넣지 못한 휴회가 칸에 남아 있으므로 먼저 묻는다 · [취소]면 그대로(12-28)
  const q = page.getByRole("dialog", { name: "닫을까요?" });
  await q.getByRole("button", { name: "취소", exact: true }).click();
  await expect(d.getByLabel("휴회 복귀 날")).toHaveValue("2026-04-10");
  await d.locator(".df").getByRole("button", { name: "닫기" }).click();
  await q.getByRole("button", { name: "버리고 닫기" }).click();
  await expect(d).toHaveCount(0);
  await checkEval(page, [{ start: "2026-03-25", end: "2026-04-08" }], "1넣음");
});

test("휴회 고치기: 시작 날 4-01 로 → 4회(3-28)는 결시 · 5회(4-04)는 휴회", async ({ page }) => {
  test.setTimeout(300_000);
  await start(page);
  await roster(page);
  const d = await pauseTab(page);
  await d.getByRole("button", { name: "2026-03-25 휴회 고치기" }).click();
  const ed = d.getByTestId("pause-edit");
  await ed.getByLabel("고칠 휴회 시작 날").fill("2026-04-01");
  await shot(page, "2고치기_칸");
  await ed.getByRole("button", { name: "저장" }).click();
  await expect(toasts(page)).toContainText("휴회를 고쳤습니다.");
  await expect(d.getByTestId("pause-row")).toContainText("2026-04-01");
  await d.locator(".df").getByRole("button", { name: "닫기" }).click();
  await checkEval(page, [{ start: "2026-04-01", end: "2026-04-08" }], "2고침");
});

test("휴회 거두기: 4 · 5회 모두 결시로 돌아감 · 바뀐 내역에 '휴회 거둠'", async ({ page }) => {
  test.setTimeout(300_000);
  await start(page);
  await roster(page);
  const d = await pauseTab(page);
  await d.getByRole("button", { name: "2026-04-01 휴회 거두기" }).click();
  const a = page.getByRole("dialog", { name: "휴회 거두기" });
  await expect(a).toContainText("미응시로 셉니다");
  await a.getByRole("button", { name: "거두기" }).click();
  await expect(toasts(page)).toContainText("휴회를 거뒀습니다.");
  await expect(d.getByText("휴회한 적이 없습니다.")).toBeVisible();
  await shot(page, "3거둔뒤_창");
  await d.locator(".df").getByRole("button", { name: "닫기" }).click();
  await checkEval(page, [], "3거둠");
  // 학생 한 명 › 바뀐 내역: 휴회 · 휴회 고침 · 휴회 거둠 세 줄(휴회 기간 전 → 후)
  const hist = await call(page.request, "studentGet", { id: S.stu[JEONG] });
  const acts = (hist.history as J[]).filter((h) => h.area === "class").map((h) => h.action);
  for (const w of ["휴회", "휴회 고침", "휴회 거둠"]) expect(acts, `바뀐 내역 ${w}`).toContain(w);
});

test("휴회 중(복귀 날 비움) → 명단에 남고 칩 '휴회' → 학생 탭에서 [복귀] 4-08 → 4 · 5회 휴회", async ({ page }) => {
  test.setTimeout(300_000);
  await start(page);
  await roster(page);
  const d = await pauseTab(page);
  await d.getByLabel("휴회 시작 날").fill("2026-03-25");
  await d.getByRole("button", { name: "휴회 넣기" }).click();
  await expect(toasts(page)).toContainText("휴회를 넣었습니다.");
  await expect(d.getByTestId("move-now-status")).toHaveText("휴회 중 (2026-03-25부터)");
  await expect(d.getByTestId("pause-back")).toBeVisible();
  await d.locator(".df").getByRole("button", { name: "닫기" }).click();
  // 명단: 휴회 학생도 줄에 남고 상태 칩 = 휴회
  const row = page.locator("tr").filter({ has: page.getByRole("button", { name: `반 옮기기·쉬기: ${JEONG}` }) });
  await expect(row.locator(".chip[data-st]")).toHaveText("휴회");
  await shot(page, "4휴회중_명단");
  // 학생 한 명 › [실전특강] 탭: 칩 휴회 · [반 · 휴회] → 같은 창 → 복귀 날 4-08 [복귀]
  await page.goto(`/#/weiz/students/${S.stu[JEONG]}/class`);
  await idle(page);
  const card = page.getByTestId("stu-course").filter({ hasText: COURSE });
  await expect(card.locator(".chip.warn")).toHaveText("휴회");
  await card.getByRole("button", { name: "반 옮기기·쉬기" }).click();
  const d2 = dlg(page);
  await d2.getByRole("tab", { name: "휴회 · 복귀" }).click();
  await d2.getByTestId("pause-back").getByLabel("복귀 날").fill("2026-04-08");
  await shot(page, "4학생탭_복귀_창");
  await d2.getByRole("button", { name: "복귀", exact: true }).click();
  await expect(toasts(page)).toContainText("2026-04-08부터 복귀했습니다.");
  await expect(d2.getByTestId("move-now-status")).toHaveText("수강 중");
  await d2.locator(".df").getByRole("button", { name: "닫기" }).click();
  await expect(card.locator(".chip.ok")).toHaveText("수강 중");
  await checkEval(page, [{ start: "2026-03-25", end: "2026-04-08" }], "4복귀");
});

test("반 옮기기: 명단 반 고르기 → 같은 창(고른 반 · 오늘 · 까닭은 꼭) → 2반 · 학생 탭 [바로잡기] → 1반", async ({ page }) => {
  test.setTimeout(240_000);
  await start(page);
  await roster(page);
  const sel = page.getByRole("combobox", { name: `${BYEONG} 반` });
  await sel.selectOption({ label: CLS[1] });
  const d = dlg(page);
  await expect(d.getByLabel("옮길 반")).toHaveValue(String(S.cls[1]));
  await expect(d.getByLabel("옮긴 날")).toHaveValue(TODAY);
  await expect(sel, "창에서 옮기기 전에는 표의 반이 그대로").toHaveValue(String(S.cls[0]));
  await d.getByRole("button", { name: "옮기기", exact: true }).click();
  await expect(failShown(page)).toContainText("까닭(승급 · 하락 · 기타)을 고르세요.");
  await d.getByRole("radiogroup", { name: "까닭" }).getByLabel("승급").check();
  await d.getByLabel("옮기기 메모").fill("가상 승급");
  await shot(page, "5옮기기_창");
  await d.getByRole("button", { name: "옮기기", exact: true }).click();
  await expect(toasts(page)).toContainText(`${CLS[1]}으로 옮겼습니다.`);
  await expect(d).toHaveCount(0);
  await expect(sel).toHaveValue(String(S.cls[1]));
  await shot(page, "5옮긴뒤_명단");
  // 학생 한 명 › [실전특강] 탭: 반 = 2반 → [반 · 휴회] → 반 이력 → [바로잡기] → 1반
  await page.goto(`/#/weiz/students/${S.stu[BYEONG]}/class`);
  await idle(page);
  const card = page.getByTestId("stu-course").filter({ hasText: COURSE });
  await expect(card).toContainText(`반: ${CLS[1]}`);
  await card.getByRole("button", { name: "반 옮기기·쉬기" }).click();
  const d2 = dlg(page);
  await expect(d2.getByTestId("move-now-class")).toHaveText(CLS[1]);
  await d2.locator("summary").click();
  await expect(d2.getByTestId("move-history")).toContainText(`${TODAY} ${CLS[0]} → ${CLS[1]} 승급 (가상 승급)`);
  await shot(page, "6학생탭_창_이력");
  await d2.getByRole("button", { name: "바로잡기" }).click();
  await page.getByRole("dialog", { name: "반 이동 바로잡기" }).getByRole("button", { name: "바로잡기" }).click();
  await expect(toasts(page)).toContainText("바로잡았습니다.");
  await expect(d2.getByTestId("move-now-class")).toHaveText(CLS[0]);
  await d2.locator(".df").getByRole("button", { name: "닫기" }).click();
  await expect(card).toContainText(`반: ${CLS[0]}`);
  await shot(page, "6바로잡은뒤_학생탭");
});
