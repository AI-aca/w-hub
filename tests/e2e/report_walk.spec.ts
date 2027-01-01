// 실전특강 › 학생 리포트를 선생님 일 차례로 끝까지(PC 1707) — 앞 걷기(lecture_walk 23: 목록 · 보기 창 한 번)가 안 걸은 곳만:
//   반 · 리포트 기간(기간) 고르기 → 목록(모의 평균) → 학생 보기 창(첫 쪽 숫자 넷 · 반 평균) →
//   모의고사 흐름 그래프(학생 · 반 평균 · 1지망 안전선 점 값) → [뒤 학생 ▶] → [인쇄] 미리 보기(종이 3쪽 · PDF 쪽 수) →
//   차수 2차(기간 글 · 이번 기간 칸) → 두 학생 체크 [고른 학생 인쇄](8쪽).
// 총괄 결정 12-23: 1) 기간 끝 회에 결시해도 리포트가 나오고(그 회는 '결시'로 적음, 숫자는 본 회만) 2) 반 평균 두 가지에 이름(숫자 칸 '본 회차 반 평균' ·
//   강점 · 보완할 점 '반 평균' — 값은 그대로) 3) 흐름 그래프에서 결시 회는 학생 선을 끊고 그 자리에 '결시'. 보기 창 · 인쇄 종이 모두.
// 준비(다른 메뉴의 일)는 서버 기능으로: 과정 · 학기 · 과목 둘 · 반 · 수업 두 칸 · 학생 셋 · 모의고사 여섯 회(학기에 이음) · 1지망 · 커트라인.
// 모의고사 칸: 수학 한 문항(대수, 만점 40) · 과학 한 문항(물리, 만점 30). 환산 = 수학 × 3 + 과학 × 8/3(200점), 수학(100) = 수학 ÷ 40 × 100, 과학(100) = 과학 ÷ 30 × 100.
// 자료는 모두 가상(가명 학생 · 가명 강사 · 가명 센터 '달빛(지역)'). 사진은 작업공간 · 기관 이름을 가린다.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { expect as baseExpect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { seedTermMock } from "./term_mock_seed";
import { seedReport } from "./report_seed";
import { API, SIGN, WEB } from "./urls";
import { SHEET_RULES } from "./sheet_rules";

const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000 });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/report_walk`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
type J = Record<string, any>; // deno-lint-ignore no-explicit-any
const S: J = {};
const C1 = "달빛(지역)", COURSE = "가상 리포과정", TERM = "가상 리포학기", CLS = "가상리포반";
const DATES = ["2026-03-07", "2026-03-14", "2026-03-21", "2026-03-28", "2026-04-04", "2026-04-11"];
type Sc = [number, number] | null;
/** [이름, 1~6회(대수 · 물리) — null = 안 봄]. 을은 3회를 안 봐 1차 리포트가 없고, 병은 5회를 안 봄 */
const STU: [string, Sc[]][] = [
  ["가상리포갑", [[40, 15], [20, 15], [30, 30], [40, 30], [20, 0], [30, 15]]],
  ["가상리포을", [[30, 30], [30, 30], null, [10, 15], [40, 30], [40, 30]]],
  ["가상리포병", [[10, 0], [40, 30], [20, 15], [20, 15], null, [10, 0]]],
];
const HOPE = "경기과학고", CUT = [150, 150, 160, 160, 170, 170]; // 갑의 1지망 · 회차별 모의고사 커트라인 줄 '경기'(환산 눈금, 수학 칸에 합계)

// ---- 손 계산(1차 리포트 = 1~3회 · 2차 리포트 = 1~6회를 넣음) ----
const comp = ([m, s]: [number, number]) => m * 3 + s * 8 / 3;
const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const f1 = (x: number | null) => (x == null ? "-" : (Math.round(x * 10 + 1e-9) / 10).toFixed(1));
function hand(k: number) {
  const upto = 3 * k, R = Array.from({ length: upto }, (_, j) => j + 1); // 회 번호(1부터)
  const took = (sc: Sc[], m: number) => sc[m - 1];
  const rAvg = (m: number, f: (x: [number, number]) => number) => mean(STU.map(([, sc]) => took(sc, m)).filter((x): x is [number, number] => !!x).map(f));
  const finalOf = (sc: Sc[]) => { const c = sc.slice(0, upto).filter((x): x is [number, number] => !!x).map(comp); const mk = c.length ? mean(c)! / 2 : 0; return (20 + 9 + 0.35 * mk) / 0.75; }; // 기록 없음: 출결 · 교재 · 태도 20 + 넣지 않은 과제 B 60 × 0.15, 한 번도 안 본 테스트 25% 는 뺌
  const finals = STU.map(([, sc]) => finalOf(sc));
  return Object.fromEntries(STU.map(([nm, sc], i) => {
    const mine = R.filter((m) => took(sc, m));
    const pm = (f: (x: [number, number]) => number) => mean(mine.map((m) => f(took(sc, m)!)));
    const pc = (f: (x: [number, number]) => number) => mean(mine.map((m) => rAvg(m, f)!));
    const sciAvg = (x: Sc[]) => mean(x.slice(0, upto).filter((y): y is [number, number] => !!y).map(([, sv]) => sv / 30 * 100));
    return [nm, {
      has: mine.length > 0, // 기간 안에 본 회가 하나라도 있으면 리포트(끝 회 결시도)
      gap: Array.from({ length: upto }, (_, j) => j + 1).filter((m) => !took(sc, m)), // 결시 회(1 ~ 기간 끝)
      sciMine: sciAvg(sc), sciStu: mean(STU.map(([, x]) => sciAvg(x)!)), // 강점 · 보완할 점의 과학: 학기 첫 회 ~ 기간 끝, 학생 평균의 반 평균
      kpi: [[pm(comp), pc(comp)], [pm(([m]) => m / 40 * 100), pc(([m]) => m / 40 * 100)], [pm(([, s]) => s / 30 * 100), pc(([, s]) => s / 30 * 100)], [finals[i], mean(finals)]],
      me: Array.from({ length: upto }, (_, j) => j + 1).filter((m) => took(sc, m)).map((m) => [m, comp(took(sc, m)!)] as const),
      avg: Array.from({ length: upto }, (_, j) => j + 1).map((m) => [m, rAvg(m, comp)!] as const),
    }];
  }));
}

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}

// ---- 걸음 기록 ----
interface Step { step: string; clicks: number; kept: string; note: string; ms: number }
const steps: Step[] = [];
let clicks = 0, tStep = Date.now();
const press = async (l: Locator) => { clicks++; await l.click(); };
const done = (step: string, kept = "-", note = "") => {
  steps.push({ step, clicks, kept, note, ms: Date.now() - tStep });
  console.log(`[걸음] ${step} | ${clicks} | ${kept} | ${note}`);
  clicks = 0; tStep = Date.now();
};
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 30_000 });
const MASK = ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}"
  + ".top .chip.wsname{font-size:0 !important}.top .chip.wsname::after{content:'작업공간 A';font-size:12px !important}"
  + ".paper-org,.paper-f span:last-child{font-size:0 !important}.paper-org::after,.paper-f span:last-child::after{content:'작업공간 A';font-size:11px !important}";
let n = 0;
async function shot(page: Page, name: string) {
  mkdirSync(OUT, { recursive: true });
  n++;
  await page.addStyleTag({ content: MASK });
  await page.mouse.move(1, 1);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/${String(n).padStart(2, "0")}_${name}.png` });
}
const side = (page: Page, name: string) => page.getByRole("navigation", { name: "실전특강 화면" }).getByRole("link", { name, exact: true });
/** 보기 창(출력물 보기) */
const viewer = (page: Page) => page.getByRole("dialog", { name: "학생 리포트" });
/** 첫 쪽 숫자 넷: [값, 반 평균] */
async function kpis(v: Locator): Promise<[string, string][]> {
  const b = await v.locator(".rp-kpi > div > b").allInnerTexts(), c = await v.locator(".rp-kpi > div > small").allInnerTexts();
  return b.map((x, i) => [x.trim(), c[i].trim().split(" ").at(-1)!]);
}
/** 흐름 그래프의 점 값(마우스를 올리면 보이는 글): '이름 n회 v점' */
const trend = (v: Locator) => v.getByRole("img", { name: "모의고사 종합 추이(200점)" });
const marks = (v: Locator) => trend(v).locator("title").allTextContents();
/** 학생 선 조각 수(학생 색 --chart-1 선). 결시 회에서 끊기면 조각이 늘어난다 */
const stuRuns = (c: Locator) => c.locator('polyline[style*="--chart-1)"]').count();
/** 인쇄: window.print 를 바꿔 둔 뒤 단추 → 종이(#paper-print) 쪽 수 · 문서 제목 · PDF 쪽 수 → afterprint 로 치움 */
async function printed(page: Page, go: () => Promise<void>, name: string, check?: (root: Locator) => Promise<void>): Promise<{ pages: number; pdf: number; title: string }> {
  await page.evaluate(() => { const w = window as unknown as { __pt: string[] }; w.__pt = []; window.print = () => { w.__pt.push(document.title); }; });
  await go();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __pt: string[] }).__pt.length)).toBe(1);
  const root = page.locator("#paper-print");
  const pages = await root.locator(".rp-page").count();
  const title = await page.evaluate(() => (window as unknown as { __pt: string[] }).__pt[0]);
  await check?.(root);
  await page.emulateMedia({ media: "print" });
  await shot(page, name);
  const pdf = (await page.pdf({ format: "A4", preferCSSPageSize: true })).toString("latin1").match(/\/Type\s*\/Page[^s]/g)?.length ?? 0;
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => dispatchEvent(new Event("afterprint")));
  await expect(root).toHaveCount(0);
  return { pages, pdf, title };
}

test.beforeAll(() => { resetDb(); });

test("준비(다른 메뉴의 일): 과정 · 학기 · 과목 둘 · 반 · 수업 두 칸 · 학생 셋 · 모의고사 여섯 회 · 1지망(커트라인은 모의고사 줄)", async ({ request }) => {
  test.setTimeout(150_000);
  S.owner = await token(request, "owner@test.kr", "원장");
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly', 'scores_mock')`);
  S.cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz" && c.name === C1)!.id;
  await call(request, "staffSave", { name: "가상리포강사" });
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
  const tch = m.staff.find((x: J) => x.name === "가상리포강사").id;
  for (const [t, nm] of [["10:00", "대수"], ["13:00", "물리"]]) {
    await call(request, "sessionSave", { term_id: S.term, on_date: DATES[0], start_t: t, end_t: `${Number(t.slice(0, 2)) + 2}:00`, week_label: "1주", mock: true,
      cells: [{ class_id: S.cls, subject_id: sj(nm), staff_id: tch }] });
  }
  S.stu = {};
  for (const [nm] of STU) {
    const s = await call(request, "studentSave", { name: nm, center_id: S.cid, school_name: "가상리포중학교" });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
    const r = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === s.id);
    await call(request, "rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: S.cls });
    S.stu[nm] = s.id;
  }
  for (const [k, d] of DATES.entries()) {
    const rows = STU.filter(([, sc]) => sc[k]).map(([nm, sc]) => ({ student_id: S.stu[nm], m: sc[k]![0], s: sc[k]![1] }));
    await seedTermMock((a, b) => call(request, a, b), { term_id: S.term, school_year: 2026, round: k + 1, date: d, mathMax: 40, sciMax: 30, rows, title: `가상 리포모의 ${k + 1}회`,
      cutoffs: [{ name: "경기", math: CUT[k], sci: null }] });
  }
  await seedReport((a, b) => call(request, a, b), S.term);
  await seedReport((a, b) => call(request, a, b), S.term, { name: "2차", rounds: [1, 2, 3, 4, 5, 6] });
  await call(request, "hopeSave", { term_id: S.term, student_id: S.stu["가상리포갑"], field: "hope1", value: HOPE, from: "" });
});

test("학생 리포트: 반 · 차수 → 목록 → 보기 창(숫자 · 흐름 그래프) → 뒤 학생 → 인쇄 미리 보기 → 2차 → 고른 학생 인쇄", async ({ page }) => {
  test.setTimeout(300_000);
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 960 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/weiz/class/${S.term}/dash`);
  await idle(page);

  // 1. 학생 리포트 → 반 · 차수(1차 = 1~3회, 기간 = 3회 날 ~ 6회 날)
  await press(side(page, "학생 리포트"));
  await idle(page);
  // 만든 리포트 목록이 먼저(나중에 만든 것이 위) → 1차를 누름
  const made = page.getByRole("table", { name: "만든 리포트 목록" });
  await expect(made.locator("tbody tr")).toHaveCount(2);
  await expect(made.locator("tbody tr").first()).toContainText("2차");
  await press(made.getByRole("link", { name: "1차", exact: true }));
  await idle(page);
  await expect(page.getByLabel("반", { exact: true })).toHaveValue(String(S.cls));
  await expect(page.locator(".hfacts")).toContainText("리포트 1차");
  const H1 = hand(1);
  const list = page.getByRole("table", { name: "학생 리포트 목록" });
  const row = (nm: string) => list.locator("tbody tr").filter({ hasText: nm });
  await expect(list.locator("tbody tr")).toHaveCount(3);
  for (const [nm, h] of Object.entries(H1)) await expect(row(nm).locator("td").nth(4), `${nm} 모의 평균`).toHaveText(h.has ? f1(h.kpi[0][0]) : "모의고사 점수 없음");
  expect(Object.values(H1).every((h) => h.has), "1차: 을(3회 결시)도 리포트가 있음").toBe(true);
  await shot(page, "리포트_목록_1차");
  done("1. 학생 리포트 · 반 · 차수 1차 · 목록", "-", `모의 평균 갑 ${f1(H1["가상리포갑"].kpi[0][0])} · 병 ${f1(H1["가상리포병"].kpi[0][0])} · 을 ${f1(H1["가상리포을"].kpi[0][0])}(3회 결시 — 1 · 2회만)`);

  // 2. 갑 보기 창: 첫 쪽 숫자 넷(환산 · 수학 · 과학 · 최종)과 반 평균, 흐름 그래프 점 값(학생 · 반 평균) · 안전선 끝 글
  await press(row("가상리포갑").locator(".pv-open"));
  let v = viewer(page);
  await expect(v.locator(".rp-kpi")).toBeVisible();
  const want = (h: (typeof H1)[string]) => h.kpi.map(([a, b]) => [f1(a), f1(b)]);
  expect(await kpis(v), "갑 1차 숫자 넷 · 반 평균").toEqual(want(H1["가상리포갑"]));
  // 반 평균 이름: 모의고사 숫자 셋 = '본 회차 반 평균', 최종 = '반 평균', 아래 한 줄 풀이
  await expect(v.getByTestId("rp-upto"), "최종 종합 아래: 어느 날까지 셈했는지 한 줄").toHaveText("1주 기록으로 계산");
  expect((await v.locator(".rp-kpi > div > small:not([data-testid])").allInnerTexts()).map((t) => t.replace(/ [\d.-]+$/, "")), "숫자 칸 반 평균 이름").toEqual(["본 회차 반 평균", "본 회차 반 평균", "본 회차 반 평균", "반 평균"]);
  await expect(v.locator(".rp-avg")).toContainText("본 회차 반 평균(위 숫자 칸) = 이번 기간에 이 학생이 본 회차마다의 반 평균을 다시 평균한 값");
  const mk = await marks(v);
  for (const [m, c] of H1["가상리포갑"].me) expect(mk, `학생 ${m}회`).toContain(`가상리포갑 ${m}회 ${f1(c)}점`);
  for (const [m, c] of H1["가상리포갑"].avg) expect(mk, `반 평균 ${m}회`).toContain(`반 평균 ${m}회 ${f1(c)}점`);
  await expect(v.getByRole("img", { name: "모의고사 종합 추이(200점)" })).toContainText(`안전선 ${f1(CUT[2])}`);
  await expect(v.getByRole("img", { name: "모의고사 종합 추이(200점)" })).toContainText(`학생 ${f1(H1["가상리포갑"].me.at(-1)![1])}`);
  await shot(page, "보기창_갑_1차_흐름그래프");
  done("2. 보기 창(갑 1차): 숫자 넷 · 흐름 그래프", "-", `환산 ${f1(H1["가상리포갑"].kpi[0][0])}(반 ${f1(H1["가상리포갑"].kpi[0][1])}) · 최종 ${f1(H1["가상리포갑"].kpi[3][0])} · 안전선 ${CUT[2]}`);

  // 3. [뒤 학생 ▶] → 병(1차도 셋 모두 리포트), 1지망이 없어 안전선 없음. 과학 반 평균 두 가지: 숫자 칸(본 회) · 보완할 점(학생 평균)
  await expect(v.locator(".pv-pos")).toHaveText("1번째 / 모두 3명");
  await press(v.getByRole("button", { name: /다음 학생/ }));
  await expect(v.locator(".pv-pos")).toHaveText("2번째 / 모두 3명");
  await expect(v.locator(".rp-id .namebox")).toHaveText("가상리포병");
  expect(await kpis(v), "병 1차 숫자 넷").toEqual(want(H1["가상리포병"]));
  await expect(v.getByRole("img", { name: "모의고사 종합 추이(200점)" })).not.toContainText("안전선");
  const hb = H1["가상리포병"];
  await expect(v.locator(".rp-box.b")).toContainText(`모의고사 과학 평균 ${f1(hb.sciMine)}점, 반 평균 ${f1(hb.sciStu)}보다`);
  expect(f1(hb.kpi[2][1]) !== f1(hb.sciStu), "과학 반 평균이 두 가지(본 회 · 학생 평균)").toBe(true);
  done("3. [뒤 학생 ▶] → 병", "-", `과학 본 회차 반 평균 ${f1(hb.kpi[2][1])} · 보완할 점 반 평균 ${f1(hb.sciStu)}(이름으로 구별)`);

  // 4. [인쇄] 미리 보기: 한 학생 = 종이 3쪽 · PDF 3쪽 · 문서 제목(파일 이름)
  const p1 = await printed(page, () => press(v.getByRole("button", { name: "인쇄", exact: true })), "인쇄미리보기_병_1차",
    async (root) => { await expect(root.locator(".rp-avg")).toHaveCount(1); await expect(root.locator(".rp-kpi small").first()).toContainText("본 회차 반 평균"); });
  expect([p1.pages, p1.pdf], "한 학생 = 3쪽(종이 · PDF)").toEqual([3, 3]);
  expect(p1.title).toContain("[학습 성취 분석 리포트] 가상리포병(가상리포반)");
  done("4. [인쇄] 미리 보기(병 1차)", "-", `종이 ${p1.pages}쪽 · PDF ${p1.pdf}쪽 · 제목 '${p1.title}'`);

  // 4-2. 인쇄 바로 뒤 [뒤 학생 ▶] → 을(1차 끝 3회 결시): 숫자는 1 · 2회만, 그래프 3회 자리 '결시', 설명 글 · 성적표에 결시 — 보기 창 · 인쇄 종이 모두
  //   (인쇄 직후 이 누름이 가끔 버려지던 것은 고침 — tests/e2e/print_next.spec.ts)
  await press(v.getByRole("button", { name: /다음 학생/ }));
  await expect(v.locator(".pv-pos")).toHaveText("3번째 / 모두 3명");
  await expect(v.locator(".rp-id .namebox")).toHaveText("가상리포을");
  const he = H1["가상리포을"];
  expect(he.gap, "을 1차 빈 회").toEqual([3]);
  expect(await kpis(v), "을 1차 숫자 넷(1 · 2회만)").toEqual(want(he));
  const gapIs = async (c: Locator, m: number[]) => {
    await expect(c.locator(".tr-gap"), "그래프 빈 회 글자").toHaveCount(m.length);
    for (const x of m) await expect(c.locator(".tr-gap title").filter({ hasText: new RegExp(`^미응시: .+ ${x}회\\(점수 없음\\)$`) }), `${x}회 결시`).toHaveCount(1);
  };
  await gapIs(trend(v), [3]);
  expect((await marks(v)).filter((t) => t.startsWith("가상리포을 ")).length, "을 점 = 본 회 1 · 2회").toBe(2);
  await expect(v.locator(".rp-call")).toContainText("3회는 미응시(점수 없음)이라 기간 평균은 본 회차만으로 냈습니다.");
  await expect(v.locator(".rp-gap"), "성적표 3회 칸 = 결시").toHaveText(/미응시/);
  await expect(v.locator(".rp-t.rk thead th").filter({ hasText: "3회" })).toHaveCount(1);
  await shot(page, "보기창_을_1차_끝회결시");
  await v.locator(".rp-gap").scrollIntoViewIfNeeded();
  await shot(page, "보기창_을_1차_성적표_결시");
  const p1e = await printed(page, () => press(v.getByRole("button", { name: "인쇄", exact: true })), "인쇄미리보기_을_1차_결시", async (root) => {
    await gapIs(root.getByRole("img", { name: "모의고사 종합 추이(200점)" }), [3]);
    await expect(root.locator(".rp-gap")).toHaveCount(1);
    await expect(root.locator(".rp-call")).toContainText("3회는 미응시");
  });
  expect([p1e.pages, p1e.pdf], "을 1차도 3쪽").toEqual([3, 3]);
  await page.keyboard.press("Escape");
  await expect(viewer(page)).toHaveCount(0);
  done("4-2. [뒤 학생 ▶] → 을(끝 회 결시) · 인쇄", "-", `을 1차 환산 ${f1(he.kpi[0][0])}(반 ${f1(he.kpi[0][1])}) · 최종 ${f1(he.kpi[3][0])} · 3회 결시 · 종이 ${p1e.pages}쪽 · PDF ${p1e.pdf}쪽`);

  // 5. 2차 리포트(1~6회를 넣음): 세 명 모두 리포트, 숫자 · 그래프(1~6회)
  await press(page.getByRole("link", { name: "만든 리포트 목록", exact: true }));
  await idle(page);
  await press(made.getByRole("link", { name: "2차", exact: true }));
  await idle(page);
  await expect(page.locator(".hfacts")).toContainText("리포트 2차");
  const H2 = hand(2);
  for (const [nm, h] of Object.entries(H2)) await expect(row(nm).locator("td").nth(4), `${nm} 2차 모의 평균`).toHaveText(f1(h.kpi[0][0]));
  await press(row("가상리포을").locator(".pv-open"));
  v = viewer(page);
  await expect(v.locator(".rp-id .namebox")).toHaveText("가상리포을");
  expect(await kpis(v), "을 2차 숫자 넷").toEqual(want(H2["가상리포을"]));
  const mk2 = await marks(v);
  for (const [m, c] of H2["가상리포을"].me) expect(mk2, `을 ${m}회`).toContain(`가상리포을 ${m}회 ${f1(c)}점`);
  expect(mk2.some((t) => t.startsWith("가상리포을 3회")), "을은 3회를 안 봐 점 없음").toBe(false);
  await gapIs(trend(v), H2["가상리포을"].gap);
  expect(await stuRuns(trend(v)), "학생 선이 3회에서 끊김(1~2회 · 4~6회 두 조각)").toBe(2);
  await expect(v.getByRole("img", { name: "모의고사 종합 추이(200점)" }).locator("rect").first(), "넣은 회차 칸").toBeVisible();
  await shot(page, "보기창_을_2차_흐름그래프");
  await page.keyboard.press("Escape");
  done("5. 차수 2차 · 을 보기 창", "-", `을 2차 환산 ${f1(H2["가상리포을"].kpi[0][0])} · 최종 ${f1(H2["가상리포을"].kpi[3][0])}`);

  // 6. 두 학생 체크 → [고른 학생 인쇄 (2명)] → 종이 8쪽 · PDF 8쪽(여섯 회라 성적표가 다음 쪽으로 이어져 한 명 4쪽)
  await press(row("가상리포갑").getByRole("checkbox"));
  await press(row("가상리포병").getByRole("checkbox"));
  const pb = page.getByRole("button", { name: "고른 학생 인쇄 (2명)" });
  const p2 = await printed(page, () => press(pb), "인쇄미리보기_고른학생_2명", async (root) => {
    // 갑은 빈 회 없음, 병은 5회 결시 → 그래프 · 성적표에 결시 하나, 병 학생 선은 1~4회 · 6회 두 조각
    expect([H2["가상리포갑"].gap, H2["가상리포병"].gap]).toEqual([[], [5]]);
    const ch = root.getByRole("img", { name: "모의고사 종합 추이(200점)" });
    await gapIs(ch.nth(1), [5]);
    await expect(ch.nth(0).locator(".tr-gap")).toHaveCount(0);
    expect([await stuRuns(ch.nth(0)), await stuRuns(ch.nth(1))], "학생 선 조각: 갑 1 · 병 2").toEqual([1, 2]);
    await expect(root.locator(".rp-gap")).toHaveCount(1);
  });
  expect([p2.pages, p2.pdf], "두 학생 = 8쪽").toEqual([8, 8]);
  expect(p2.title).toContain("가상리포반 2명");
  await shot(page, "목록_2차_고른학생");
  done("6. 두 학생 체크 · [고른 학생 인쇄]", "-", `종이 ${p2.pages}쪽 · PDF ${p2.pdf}쪽`);
});

test("걸음 표 출력", () => {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/steps.json`, JSON.stringify(steps, null, 1));
  console.log(["| 걸음 | 누름 | 메모 |", "|---|---|---|", ...steps.map((s) => `| ${s.step} | ${s.clicks} | ${s.note} |`)].join("\n"));
});
