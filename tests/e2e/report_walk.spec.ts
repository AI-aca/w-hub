// 실전특강 › 학생 리포트를 선생님 일 차례로 끝까지(PC 1707) — 앞 걷기(lecture_walk 23: 목록 · 보기 창 한 번)가 안 걸은 곳만:
//   반 · 리포트 차수(기간) 고르기 → 목록(모의 평균 · 마지막 회 안 본 학생은 리포트 없음) → 학생 보기 창(첫 쪽 숫자 넷 · 반 평균) →
//   모의고사 흐름 그래프(학생 · 반 평균 · 1지망 안전선 점 값) → [뒤 학생 ▶] → [인쇄] 미리 보기(종이 3쪽 · PDF 쪽 수) →
//   차수 2차(기간 글 · 이번 기간 칸) → 두 학생 체크 [고른 학생 인쇄](6쪽).
// 준비(다른 메뉴의 일)는 서버 기능으로: 과정 · 학기 · 과목 둘 · 반 · 수업 두 칸 · 학생 셋 · 모의고사 여섯 회(학기에 이음) · 1지망 · 커트라인.
// 모의고사 칸: 수학 한 문항(대수, 만점 40) · 과학 한 문항(물리, 만점 30). 환산 = 수학 × 3 + 과학 × 8/3(200점), 수학(100) = 수학 ÷ 40 × 100, 과학(100) = 과학 ÷ 30 × 100.
// 자료는 모두 가상(가명 학생 · 가명 강사 · 가명 센터 '달빛(지역)'). 사진은 작업공간 · 기관 이름을 가린다.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { expect as baseExpect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { seedTermMock } from "./term_mock_seed";
import { API, SIGN, WEB } from "./urls";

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

// ---- 손 계산(차수 k = 3k-2 ~ 3k 회, 그 기간 끝 회 날짜까지의 기록으로 셈) ----
const comp = ([m, s]: [number, number]) => m * 3 + s * 8 / 3;
const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const f1 = (x: number | null) => (x == null ? "-" : (Math.round(x * 10) / 10).toFixed(1));
function hand(k: number) {
  const R = [3 * k - 2, 3 * k - 1, 3 * k], upto = 3 * k; // 회 번호(1부터)
  const took = (sc: Sc[], m: number) => sc[m - 1];
  const rAvg = (m: number, f: (x: [number, number]) => number) => mean(STU.map(([, sc]) => took(sc, m)).filter((x): x is [number, number] => !!x).map(f));
  const finalOf = (sc: Sc[]) => { const c = sc.slice(0, upto).filter((x): x is [number, number] => !!x).map(comp); const mk = c.length ? mean(c)! / 2 : 0; return 20 + 0.35 * mk; };
  const finals = STU.map(([, sc]) => finalOf(sc));
  return Object.fromEntries(STU.map(([nm, sc], i) => {
    const mine = R.filter((m) => took(sc, m));
    const pm = (f: (x: [number, number]) => number) => mean(mine.map((m) => f(took(sc, m)!)));
    const pc = (f: (x: [number, number]) => number) => mean(mine.map((m) => rAvg(m, f)!));
    return [nm, {
      has: !!took(sc, upto), // 기간 끝 회를 봐야 리포트가 있음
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
  return b.map((x, i) => [x.trim(), c[i].replace("반 평균", "").trim()]);
}
/** 흐름 그래프의 점 값(마우스를 올리면 보이는 글): '이름 n회차 v점' */
const marks = (v: Locator) => v.getByRole("img", { name: "모의고사 종합 추이(200점)" }).locator("title").allTextContents();
/** 인쇄: window.print 를 바꿔 둔 뒤 단추 → 종이(#paper-print) 쪽 수 · 문서 제목 · PDF 쪽 수 → afterprint 로 치움 */
async function printed(page: Page, go: () => Promise<void>, name: string): Promise<{ pages: number; pdf: number; title: string }> {
  await page.evaluate(() => { const w = window as unknown as { __pt: string[] }; w.__pt = []; window.print = () => { w.__pt.push(document.title); }; });
  await go();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __pt: string[] }).__pt.length)).toBe(1);
  const root = page.locator("#paper-print");
  const pages = await root.locator(".rp-page").count();
  const title = await page.evaluate(() => (window as unknown as { __pt: string[] }).__pt[0]);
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
  await expect(page.getByLabel("반", { exact: true })).toHaveValue(String(S.cls));
  const ks = page.getByLabel("리포트 차수");
  await expect(ks.locator("option")).toHaveText([/1차 · 1~3회/, /2차 · 4~6회/]);
  await expect(page.locator(".hfacts")).toContainText("03-21");
  const H1 = hand(1);
  const list = page.getByRole("table", { name: "학생 리포트 목록" });
  const row = (nm: string) => list.locator("tbody tr").filter({ hasText: nm });
  await expect(list.locator("tbody tr")).toHaveCount(3);
  for (const [nm, h] of Object.entries(H1)) await expect(row(nm).locator("td").nth(3), `${nm} 모의 평균`).toHaveText(h.has ? f1(h.kpi[0][0]) : "모의고사 점수 없음");
  await shot(page, "리포트_목록_1차");
  done("1. 학생 리포트 · 반 · 차수 1차 · 목록", "-", `모의 평균 갑 ${f1(H1["가상리포갑"].kpi[0][0])} · 병 ${f1(H1["가상리포병"].kpi[0][0])} · 을은 3회 안 봄 → 리포트 없음`);

  // 2. 갑 보기 창: 첫 쪽 숫자 넷(환산 · 수학 · 과학 · 최종)과 반 평균, 흐름 그래프 점 값(학생 · 반 평균) · 안전선 끝 글
  await press(row("가상리포갑").locator(".pv-open"));
  let v = viewer(page);
  await expect(v.locator(".rp-kpi")).toBeVisible();
  const want = (h: (typeof H1)[string]) => h.kpi.map(([a, b]) => [f1(a), f1(b)]);
  expect(await kpis(v), "갑 1차 숫자 넷 · 반 평균").toEqual(want(H1["가상리포갑"]));
  const mk = await marks(v);
  for (const [m, c] of H1["가상리포갑"].me) expect(mk, `학생 ${m}회`).toContain(`가상리포갑 ${m}회차 ${f1(c)}점`);
  for (const [m, c] of H1["가상리포갑"].avg) expect(mk, `반 평균 ${m}회`).toContain(`반 평균 ${m}회차 ${f1(c)}점`);
  await expect(v.getByRole("img", { name: "모의고사 종합 추이(200점)" })).toContainText(`안전선 ${f1(CUT[2])}`);
  await expect(v.getByRole("img", { name: "모의고사 종합 추이(200점)" })).toContainText(`학생 ${f1(H1["가상리포갑"].me.at(-1)![1])}`);
  await shot(page, "보기창_갑_1차_흐름그래프");
  done("2. 보기 창(갑 1차): 숫자 넷 · 흐름 그래프", "-", `환산 ${f1(H1["가상리포갑"].kpi[0][0])}(반 ${f1(H1["가상리포갑"].kpi[0][1])}) · 최종 ${f1(H1["가상리포갑"].kpi[3][0])} · 안전선 ${CUT[2]}`);

  // 3. [뒤 학생 ▶] → 병(리포트 있는 학생만 넘김 — 1차는 을이 없어 모두 2명), 1지망이 없어 안전선 없음
  await expect(v.locator(".pv-pos")).toHaveText("1번째 / 모두 2명");
  await press(v.getByRole("button", { name: /뒤 학생/ }));
  await expect(v.locator(".pv-pos")).toHaveText("2번째 / 모두 2명");
  await expect(v.locator(".rp-id .namebox")).toHaveText("가상리포병");
  expect(await kpis(v), "병 1차 숫자 넷").toEqual(want(H1["가상리포병"]));
  await expect(v.getByRole("img", { name: "모의고사 종합 추이(200점)" })).not.toContainText("안전선");
  done("3. [뒤 학생 ▶] → 병", "-", "넘기는 목록 = 리포트 있는 학생 2명(을 없음)");

  // 4. [인쇄] 미리 보기: 한 학생 = 종이 3쪽 · PDF 3쪽 · 문서 제목(파일 이름)
  const p1 = await printed(page, () => press(v.getByRole("button", { name: "인쇄", exact: true })), "인쇄미리보기_병_1차");
  expect([p1.pages, p1.pdf], "한 학생 = 3쪽(종이 · PDF)").toEqual([3, 3]);
  expect(p1.title).toContain("[학습 성취 분석 리포트] 가상리포병(가상리포반)");
  await page.keyboard.press("Escape");
  await expect(viewer(page)).toHaveCount(0);
  done("4. [인쇄] 미리 보기(병 1차)", "-", `종이 ${p1.pages}쪽 · PDF ${p1.pdf}쪽 · 제목 '${p1.title}'`);

  // 5. 차수 2차(4~6회, 기간 = 6회 날 ~ 학기 끝): 세 명 모두 리포트, 숫자 · 그래프(1~6회, 이번 기간 칸)
  await ks.selectOption({ label: "리포트 2차 · 4~6회" }); clicks++;
  await idle(page);
  await expect(page.locator(".hfacts")).toContainText("04-11");
  const H2 = hand(2);
  for (const [nm, h] of Object.entries(H2)) await expect(row(nm).locator("td").nth(3), `${nm} 2차 모의 평균`).toHaveText(f1(h.kpi[0][0]));
  await press(row("가상리포을").locator(".pv-open"));
  v = viewer(page);
  await expect(v.locator(".rp-id .namebox")).toHaveText("가상리포을");
  expect(await kpis(v), "을 2차 숫자 넷").toEqual(want(H2["가상리포을"]));
  const mk2 = await marks(v);
  for (const [m, c] of H2["가상리포을"].me) expect(mk2, `을 ${m}회`).toContain(`가상리포을 ${m}회차 ${f1(c)}점`);
  expect(mk2.some((t) => t.startsWith("가상리포을 3회차")), "을은 3회를 안 봐 점 없음").toBe(false);
  await expect(v.getByRole("img", { name: "모의고사 종합 추이(200점)" }).locator("rect").first(), "이번 기간(4~6회) 칸").toBeVisible();
  await shot(page, "보기창_을_2차_흐름그래프");
  await page.keyboard.press("Escape");
  done("5. 차수 2차 · 을 보기 창", "-", `을 2차 환산 ${f1(H2["가상리포을"].kpi[0][0])} · 최종 ${f1(H2["가상리포을"].kpi[3][0])}`);

  // 6. 두 학생 체크 → [고른 학생 인쇄 (2명)] → 종이 6쪽 · PDF 6쪽
  await press(row("가상리포갑").getByRole("checkbox"));
  await press(row("가상리포병").getByRole("checkbox"));
  const pb = page.getByRole("button", { name: "고른 학생 인쇄 (2명)" });
  const p2 = await printed(page, () => press(pb), "인쇄미리보기_고른학생_2명");
  expect([p2.pages, p2.pdf], "두 학생 = 6쪽").toEqual([6, 6]);
  expect(p2.title).toContain("가상리포반 2명");
  await shot(page, "목록_2차_고른학생");
  done("6. 두 학생 체크 · [고른 학생 인쇄]", "-", `종이 ${p2.pages}쪽 · PDF ${p2.pdf}쪽`);
});

test("걸음 표 출력", () => {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/steps.json`, JSON.stringify(steps, null, 1));
  console.log(["| 걸음 | 누름 | 메모 |", "|---|---|---|", ...steps.map((s) => `| ${s.step} | ${s.clicks} | ${s.note} |`)].join("\n"));
});
