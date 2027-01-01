// 화면에 숫자로 보이는 셈 값 = 가상 자료로 손셈한 값(총괄 과제 12-24). 기대 값은 모두 손으로 셈해 숫자 그대로 적는다(계산 파일을 부르지 않음).
//   이미 다른 시험이 보는 값(원본 대조 mock_compare · naesin_compare, 리포트 숫자 넷 report_walk, 카드 = 화면 조회 home_test)은 여기서 다시 하지 않는다.
//   보는 것: ① 모의고사 종합성적 · 순위별 정리 · 성적표 — 동점 · 안 본 과목 · 0점 · 환산 비율을 바꾼 뒤  ② 내신 통계 · 학교별 점수 변화 · 우수자 명단 — 평균 .x5 · 빈 점수 · 0명 · 거르기
//   ③ 실전특강 평가 · 학생 리포트 — 태도 = 100 − 지적 × 3, 빈 칸 100, 동점 석차, 기록 없음  ④ 홈 진행 판 비율 · 재원 학생 수.
// 자료는 모두 지어낸 것(가명 학생 · 학교).
import { execFileSync } from "node:child_process";
import { expect as baseExpect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { SHEET_RULES } from "./sheet_rules";
import { seedTermMock } from "./term_mock_seed";
import { seedReport } from "./report_seed";
import { API, SIGN, WEB } from "./urls";
import { calYear } from "./naesin_year";

const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const CTR = "달빛(지역)"; // 가명 센터
const year = calYear;

async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function login(page: Page): Promise<void> {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
}
/** 표에서 그 이름 줄의 칸 글자 */
const cells = async (t: Locator, name: string): Promise<string[]> => {
  const tr = t.locator("tbody tr").filter({ has: t.page().getByText(name, { exact: true }) });
  await expect(tr).toHaveCount(1);
  return (await tr.locator("td").allInnerTexts()).map((x) => x.replace(/\s+/g, " ").trim());
};

/** 모의고사: [이름, 수학(만점 50), 과학(만점 60)] — null = 안 봄 */
const MOCK: [string, number | null, number | null][] = [["손셈가", 40, 30], ["손셈나", 35, 39], ["손셈다", null, 45], ["손셈라", 45, null], ["손셈마", 0, 0], ["손셈바", null, null]];
/** 실전특강: [이름, 모의 수학(만점 40), 과학(만점 30), 대수 태도 지적 횟수]. 환산 = 수학 × 3 + 과학 × 8/3 */
const LEC: [string, number | null, number | null, number][] = [["손셈가", 30, 22.5, 0], ["손셈나", 38, 13.5, 0], ["손셈다", 30, 22.5, 2], ["손셈라", 0, 0, 0], ["손셈마", null, null, 0]];

test("준비: 가상 학생 · 모의고사 한 회 · 실전특강 반 · 내신 여섯 줄", async ({ request }) => {
  test.setTimeout(120_000);
  const cred = await (await request.get(`${SIGN}?email=${encodeURIComponent("owner@test.kr")}&name=${encodeURIComponent("원장")}`)).text();
  S.owner = (await (await request.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly', 'scores_mock', 'scores_naesin')`);
  S.cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz" && c.name === CTR)!.id;
  S.before = (await call(request, "homeData")).roster.n; // 씨앗에 이미 있던 재원 학생
  S.stu = {};
  for (const [n] of MOCK) S.stu[n] = (await call(request, "studentSave", { name: n, center_id: S.cid, school_name: "가상손셈중학교" })).id;

  // ① 모의고사: 환산 비율 1.2 · 2/3
  S.mock = (await call(request, "mockCreate", { school_year: 2029, round: 1, title: "가상 손셈 모의" })).id;
  let g = await call(request, "mockGet", { id: S.mock });
  S.cfg = { id: S.mock, school_year: 2029, round: 1, title: g.exam.title, date: "", memo: "", areas: g.exam.areas, in_mock_total: true, class_session_id: null,
    items: { math: [{ id: null, no: "1", area: "대수", max: 50 }], sci: [{ id: null, no: "1", area: "물리", max: 60 }] }, cutoffs: [] };
  await call(request, "mockConfigSave", { ...S.cfg, ver: g.exam.ver, revs: g.exam.revs, conv: { math: "1.2", sci: "2/3" } });
  g = await call(request, "mockTakerAdd", { id: S.mock, student_ids: MOCK.map(([n]) => S.stu[n]) });
  const put: J[] = [];
  for (const t of g.takers as J[]) {
    const [, m, s] = MOCK.find(([n]) => S.stu[n] === t.student_id)!;
    if (m != null) put.push({ attempt_id: t.id, item_id: g.items.math[0].id, value: m, from: null });
    if (s != null) put.push({ attempt_id: t.id, item_id: g.items.sci[0].id, value: s, from: null });
  }
  await call(request, "mockPaste", { id: S.mock, cells: put });

  // ② 내신: 가상중 중2 73.3 · 68.6 / 가상고 고1 100 · 89.9 · 빈 점수 · 특강신청 95(뺌)
  await call(request, "naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic" });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '손셈가상중', '중'), ('weiz', ${S.cid}, '손셈가상고', '고')`);
  const ex = (await call(request, "naesinExamEnsure", { center_id: S.cid, school_year: year, semester: 1, period: "중간", subject: "수학" })).id;
  const row = (n: string, sch: string, gr: string, sc: number | null, st = "정상") =>
    `(${ex}, '${S.stu[n]}', ${S.cid}, (select id from org.schools where name = '${sch}'), '${gr}', ${sc}, '${st}', '')`;
  sql(`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status, teacher_name) values ${[
    row("손셈가", "손셈가상중", "중2", 73.3), row("손셈나", "손셈가상중", "중2", 68.6), row("손셈다", "손셈가상고", "고1", 100), row("손셈라", "손셈가상고", "고1", 89.9),
    row("손셈마", "손셈가상고", "고1", null), row("손셈바", "손셈가상고", "고1", 95, "특강신청")].join(", ")}`);

  // ③ 실전특강: 과목 둘(대수 · 물리) · 반 하나 · 학생 다섯 · 모의고사 세 회(같은 점수). 기록은 '손셈다'의 대수 태도 지적 2회뿐(나머지는 빈 칸)
  await call(request, "staffSave", { name: "가상손셈강사" });
  await call(request, "classSetup", { kind: "course", name: "가상 손셈과정" });
  let m = await call(request, "classMeta");
  const course = m.courses.find((c: J) => c.name === "가상 손셈과정").id;
  await call(request, "rulesSave", { course_id: course, ...SHEET_RULES }); // 엑셀 방식 과정(손 계산 기준)
  await call(request, "classSetup", { kind: "term", course_id: course, name: "가상 손셈학기", starts_on: "2026-03-01", ends_on: "2026-12-31" });
  await call(request, "classSetup", { kind: "subject", course_id: course, name: "대수", category: "수학" });
  await call(request, "classSetup", { kind: "subject", course_id: course, name: "물리", category: "과학" });
  await call(request, "classSetup", { kind: "class", course_id: course, name: "가상손셈반" });
  m = await call(request, "classMeta");
  S.term = m.terms.find((t: J) => t.name === "가상 손셈학기").id;
  S.cls = m.classes.find((c: J) => c.name === "가상손셈반").id;
  const sj = (n: string) => m.subjects.find((x: J) => x.name === n && x.course_id === course).id, tch = m.staff.find((x: J) => x.name === "가상손셈강사").id;
  for (const [t, e, n] of [["10:00", "12:00", "대수"], ["13:00", "15:00", "물리"]]) {
    await call(request, "sessionSave", { term_id: S.term, on_date: "2026-03-07", start_t: t, end_t: e, week_label: "1주", mock: true, cells: [{ class_id: S.cls, subject_id: sj(n), staff_id: tch }] });
  }
  for (const [n] of LEC) {
    await call(request, "rosterAdd", { course_id: course, student_ids: [S.stu[n]] });
    const r = (await call(request, "rosterList", { course_id: course })).rows.find((x: J) => x.student_id === S.stu[n]);
    await call(request, "rosterSave", { course_id: course, student_id: S.stu[n], ver: r.ver, class_id: S.cls });
  }
  // 리포트는 세 회가 있어야 나온다 — 세 회 모두 같은 점수라 평균은 한 회 값과 같음
  for (const [i, date] of ["2026-03-07", "2026-03-14", "2026-03-21"].entries()) await seedTermMock((a, b) => call(request, a, b), { term_id: S.term, school_year: 2026, round: i + 1, date, mathMax: 40, sciMax: 30, title: `가상 손셈 실전 ${i + 1}회`,
    rows: LEC.filter(([, a]) => a != null).map(([n, a, b]) => ({ student_id: S.stu[n], m: a, s: b })) });
  const alg = ((await call(request, "classTerm", { term_id: S.term })).sessions as J[]).find((x) => String(x.start_t).startsWith("10:00"))!.id;
  await call(request, "recordSave", { session_id: alg, class_id: S.cls, student_id: S.stu["손셈다"], field: "beh", value: 2 });
});

test("모의고사: 종합성적 · 순위별 정리 · 성적표 — 동점 · 안 본 과목 · 0점, 환산 비율을 바꾼 뒤에도 손셈과 같음", async ({ page, request }) => {
  test.setTimeout(150_000);
  await login(page);
  /** 종합성적 줄의 끝 6칸 = 총점 · 석차 · 백분위 · 환산 · 석차 · 백분위 */
  const totals = async (want: Record<string, string[]>) => {
    await page.goto(`/#/weiz/mock/${S.mock}/total`);
    const t = page.getByRole("table", { name: "종합성적" });
    await expect(t.locator("tbody tr")).toHaveCount(6);
    for (const [n, w] of Object.entries(want)) await expect.poll(async () => (await cells(t, n)).slice(-6), { message: `종합성적 ${n}` }).toEqual(w);
    return t;
  };
  /** 순위별 정리(환산 기준): [기준 순위, 이름, 환산 점수] 차례대로 */
  const ranks = async (want: string[][]) => {
    await page.goto(`/#/weiz/mock/${S.mock}/rank`);
    const t = page.getByRole("table", { name: "순위별 정리" });
    await expect.poll(async () => { const o: string[][] = []; for (const tr of await t.locator("tbody tr").all()) { const c = (await tr.locator("td").allInnerTexts()).map((x) => x.trim()); o.push([c[0], c[2], c[15]]); } return o; }, { message: "순위별 정리" }).toEqual(want);
  };
  // 가 40×1.2 + 30×2/3 = 68 · 나 42 + 26 = 68(동점) · 다 과학만 30 · 라 수학만 54 · 마 0점(본 것) · 바 안 봄(응시자 5명에 안 들어감)
  const t = await totals({
    손셈가: ["70.0", "2", "40.0%", "68.0", "1", "20.0%"], 손셈나: ["74.0", "1", "20.0%", "68.0", "1", "20.0%"], 손셈다: ["45.0", "3", "60.0%", "30.0", "4", "80.0%"],
    손셈라: ["45.0", "3", "60.0%", "54.0", "3", "60.0%"], 손셈마: ["0.0", "5", "100.0%", "0.0", "5", "100.0%"], 손셈바: ["-", "미응시", "미응시", "-", "미응시", "미응시"],
  });
  /** 머리 아래 만점 · 평균 줄에서 끝 네 묶음 가운데 그 항목의 [만점, 평균](과목 이름 줄의 차례 = 세 칸씩) */
  const sums = async (b: typeof t, l: string) => {
    const at = (await b.locator("thead tr.r2 th").allInnerTexts()).map((x) => x.trim()).indexOf(l);
    return Promise.all(["mx", "av"].map(async (c) => (await b.locator(`thead tr.${c} th`).nth(6 + at * 3).innerText()).trim()));
  };
  expect(await sums(t, "수학 합계")).toEqual(["50", "30.0"]); // (40 + 35 + 45 + 0) ÷ 4
  expect(await sums(t, "과학 합계")).toEqual(["60", "28.5"]); // (30 + 39 + 45 + 0) ÷ 4
  expect(await sums(t, "환산 총점")).toEqual(["100", "55.0"]); // 30 × 1.2 + 28.5 × 2/3
  await ranks([["1", "손셈가", "68.0"], ["1", "손셈나", "68.0"], ["3", "손셈라", "54.0"], ["4", "손셈다", "30.0"], ["5", "손셈마", "0.0"]]);
  const paper = async (n: string) => {
    await page.goto(`/#/weiz/mock/${S.mock}/report`);
    await page.locator(".mk-rp-list").getByRole("button", { name: `${n} 성적표 보기`, exact: true }).click();
    const p = page.locator("dialog.pv .mrp").first();
    await expect(p.locator(".who .v").first()).toHaveText(n);
    const x = (await p.innerText()).replace(/\s+/g, " ");
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog.pv")).toHaveCount(0);
    return x;
  };
  expect(await paper("손셈나"), "성적표 나: 환산 68.0").toContain("68.0");

  // 환산 비율을 1 · 1/3 로: 가 40 + 10 = 50 · 나 35 + 13 = 48 · 다 15 · 라 45 · 마 0. 총점 · 총점 석차는 그대로
  const g = await call(request, "mockGet", { id: S.mock });
  await call(request, "mockConfigSave", { ...S.cfg, items: { math: g.items.math, sci: g.items.sci }, ver: g.exam.ver, revs: g.exam.revs, conv: { math: "1", sci: "1/3" } });
  await page.reload();
  const t2 = await totals({
    손셈가: ["70.0", "2", "40.0%", "50.0", "1", "20.0%"], 손셈나: ["74.0", "1", "20.0%", "48.0", "2", "40.0%"], 손셈다: ["45.0", "3", "60.0%", "15.0", "4", "80.0%"],
    손셈라: ["45.0", "3", "60.0%", "45.0", "3", "60.0%"], 손셈마: ["0.0", "5", "100.0%", "0.0", "5", "100.0%"],
  });
  expect(await sums(t2, "환산 총점")).toEqual(["70", "39.5"]); // 50 + 20 · 30 + 28.5 ÷ 3
  await ranks([["1", "손셈가", "50.0"], ["2", "손셈나", "48.0"], ["3", "손셈라", "45.0"], ["4", "손셈다", "15.0"], ["5", "손셈마", "0.0"]]);
  const p2 = await paper("손셈나");
  expect(p2, "성적표 나: 바꾼 비율의 환산 48.0").toContain("48.0");
  expect(p2, "성적표 나: 옛 환산 68.0 은 없음").not.toContain("68.0");
});

test("내신: 성적 통계 · 학교별 점수 변화 · 우수자 명단 — 평균 .x5 올림 · 빈 점수 · 특강신청 · 거르기 · 0명", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page);
  await page.goto("/#/weiz/naesin/stats");
  await page.getByLabel("센터").selectOption({ label: CTR });
  const main = page.locator(".main"), kpi = main.locator(".kpi-strip"), bySch = main.locator(".card", { hasText: "학교·학년별" }).locator("tbody tr");
  const see = async (l: Locator) => (await l.innerText()).replace(/\s+/g, "");
  // (73.3 + 68.6 + 100 + 89.9) ÷ 4 = 82.95 → 83 · 입력 6줄 중 빈 점수 · 특강신청 2줄 뺌
  await expect.poll(() => see(kpi)).toBe("응시4명빼고셈한학생2명(미응시·휴회등)평균83점최고100·최저68.6만점1명응시한학생의25%90점이상1명응시한학생의25%");
  const rows = async () => { const o: string[][] = []; for (const tr of await bySch.all()) o.push((await tr.locator("td").allInnerTexts()).map((x) => x.trim())); return o; };
  // 고 (100 + 89.9) ÷ 2 = 94.95 → 95 · 중 (73.3 + 68.6) ÷ 2 = 70.95 → 71
  expect(await rows()).toEqual([["손셈가상고", "1", "2", "95", "1", "1", "50%"], ["손셈가상중", "2", "2", "71", "0", "0", "0%"]]);
  // 거르기: 중학교만 → 2명 · 71
  await page.getByLabel("학교급").selectOption({ label: "중학교" });
  await expect.poll(() => see(kpi)).toBe("응시2명빼고셈한학생0명(미응시·휴회등)평균71점최고73.3·최저68.6만점0명응시한학생의0%90점이상0명응시한학생의0%");
  await expect(bySch).toHaveCount(1);
  // 중3 = 0명: 평균 · 비율은 '-'
  await page.getByLabel("학년", { exact: true }).selectOption({ label: "3학년" });
  await expect.poll(() => see(kpi)).toBe("응시0명빼고셈한학생0명(미응시·휴회등)평균-점최고-·최저-만점0명-90점이상0명-");

  await page.goto("/#/weiz/naesin/school");
  await page.reload();
  const tr = main.locator(".card", { hasText: "시험별 표" }).locator("tbody tr");
  await page.getByLabel("학년", { exact: true }).selectOption({ index: 0 });
  await page.getByLabel("학교급").selectOption({ index: 0 });
  await expect(tr).toHaveCount(1);
  await expect.poll(async () => (await tr.locator("td").allInnerTexts()).slice(1).map((x) => x.trim())).toEqual(["4", "83", "1", "1", "25%", "100", "68.6"]);

  await page.goto("/#/weiz/naesin/honor");
  const foot = main.getByRole("table", { name: "학교별 우수자 수" }).locator("tfoot td").last(), cut = main.getByLabel("기준 점수");
  await expect(foot).toHaveText("1"); // 90점 이상: 100(89.9 · 특강신청 95 는 빠짐)
  for (const [c, n] of [["89.9", "2"], ["70", "3"], ["0", "4"]]) { await cut.fill(c); await cut.press("Tab"); await expect(foot, `기준 ${c}`).toHaveText(n); }
});

test("실전특강: 평가 표 · 학생 상세 · 학생 리포트 — 태도 = 100 − 지적 2회 × 3, 빈 칸 100, 동점 석차, 0점, 기록 없음", async ({ page, request }) => {
  test.setTimeout(150_000);
  await login(page);
  await page.setViewportSize({ width: 1707, height: 960 });
  await page.goto(`/#/weiz/class/${S.term}/dash/${S.cls}`);
  const t = page.locator("table.t.ev");
  await expect(t.locator("tbody tr")).toHaveCount(5);
  // 과목 종합 = 출결 5 + 교재 5 + 태도 10 + 모의 35%(환산 150 ÷ 2 = 75 → 26.25) = 46.25 + 빈 과제 B(60점 × 15% = 9 — 석차에 드는 학생이면) = 55.25, 발표는 빈 항목 0.
  //   테스트는 아무도 안 봄 → 0점이 아니라 25% 를 빼고 ÷ 75 × 100(원장님 12-31) = 73.667
  //   가 · 나: 환산 90 + 60 · 114 + 36 = 150(동점) → 73.7 · 다: 대수 태도 94 → 54.65 ÷ 75 × 100 = 72.867, 최종 72.867 × 0.6 + 73.667 × 0.4 = 73.187 · 라: 모의 0점 → 29 ÷ 75 × 100 = 38.667 · 마: 기록 없음
  const heads = (await t.locator("thead th").allInnerTexts()).map((x) => x.replace(/[▲▼]/g, "").trim());
  const at = async (n: string, h: string) => (await cells(t, n))[heads.indexOf(h)];
  for (const [n, rank, alg, phy, fin] of [["손셈가", "1", "73.7", "73.7", "73.7"], ["손셈나", "1", "73.7", "73.7", "73.7"], ["손셈다", "3", "72.9", "73.7", "73.2"], ["손셈라", "4", "38.7", "38.7", "38.7"]]) {
    expect([await at(n, "석차"), await at(n, "대수"), await at(n, "물리"), await at(n, heads.find((h) => h.startsWith("총점"))!)], n).toEqual([rank, alg, phy, fin]);
  }
  expect(await at("손셈마", heads.find((h) => h.startsWith("총점"))!)).toBe("기록 없음");
  // 반 평균: 기록 있는 4명 (73.667 + 73.667 + 73.187 + 38.667) ÷ 4 = 64.797
  await expect(page.locator(".kpi").filter({ hasText: "총점 평균" }).locator(".v")).toHaveText("64.8");
  // 학생 상세 항목별 표: 대수 태도 94.0 · 물리 태도 100.0(빈 칸) · 모의 75.0 · 과목 종합
  await page.getByRole("link", { name: "손셈다 성적 자세히" }).click();
  const d = page.getByRole("dialog", { name: "학생 상세" }), it = d.locator("table").filter({ has: page.getByRole("columnheader", { name: /^태도 점수/ }) });
  expect((await cells(it, "대수")).slice(1, 8)).toEqual(["100.0", "100.0", "94.0", "0.0", "60.0", "-", "75.0"]);
  expect((await cells(it, "물리")).slice(1, 8)).toEqual(["100.0", "100.0", "100.0", "0.0", "60.0", "-", "75.0"]);
  expect((await cells(it, "대수")).slice(8, 11), "노트 미흡 횟수 · 노트 감점 · 과목 점수").toEqual(["0", "0", "72.9"]);
  await page.keyboard.press("Escape");
  await expect(d).toHaveCount(0);

  // 학생 리포트 첫 쪽: 환산 · 수학 · 과학 · 최종(값, 반 평균). 환산 반 평균 (150 + 150 + 150 + 0) ÷ 4 = 112.5
  const no = await seedReport((a, b) => call(request, a, b), S.term);
  await page.goto(`/#/weiz/class/${S.term}/report/${S.cls}/${no}`);
  const list = page.getByRole("table", { name: "학생 리포트 목록" });
  await list.locator("tbody tr").filter({ hasText: "손셈다" }).locator(".pv-open").click();
  const v = page.getByRole("dialog", { name: "학생 리포트" });
  await expect(v.locator(".rp-kpi")).toBeVisible();
  const b = await v.locator(".rp-kpi > div > b").allInnerTexts(), c = await v.locator(".rp-kpi > div > small").allInnerTexts();
  // 수학 30 ÷ 40 = 75(반 (75 + 95 + 75 + 0) ÷ 4 = 61.25) · 과학 22.5 ÷ 30 = 75(반 (75 + 45 + 75 + 0) ÷ 4 = 48.75)
  expect(b.map((x, i) => [x.trim(), c[i].trim().split(" ").at(-1)])).toEqual([["150.0", "112.5"], ["75.0", "61.3"], ["75.0", "48.8"], ["73.2", "64.8"]]);
});

test("홈: 재원 학생 수 · 진행 판 수와 비율 — 다 끝났을 때만 100%, 하나라도 했으면 0% 아님, 전체 0이면 비율 없음", async ({ page, request }) => {
  test.setTimeout(180_000);
  await login(page);
  const box = page.locator(".hm-prog .pg.roster .pg-v b"), nae = page.locator('.hm-prog .pg[data-key="naesin"] .pg-v');
  await expect(box).toHaveText(String(S.before + 6)); // 씨앗 + 넣은 6명
  await expect(nae).toHaveText(/^5\s*\/ 6과목\s*83%$/); // 점수를 넣은 5줄 ÷ 응시 6줄 = 83.3
  // 비율 경계: 진짜 응답의 내신 판 수만 바꿔 화면 글자를 본다
  let done = 0, total = 0;
  await page.route((u) => u.href === API, async (r) => {
    if (!/"action":"homeData"/.test(r.request().postData() ?? "")) return r.fallback();
    const res = await r.fetch(), j = await res.json();
    for (const p of j.progress ?? []) if (p.key === "naesin") { p.done = done; p.total = total; }
    await r.fulfill({ response: res, json: j });
  });
  for (const [a, b, want] of [[199, 200, "99%"], [200, 200, "100%"], [1, 300, "1%"], [0, 300, "0%"], [1, 8, "13%"], [0, 0, null]] as [number, number, string | null][]) {
    done = a; total = b;
    await page.reload();
    await expect(nae.locator("b")).toHaveText(String(a));
    if (want) { await expect(nae.locator("small")).toHaveText(`/ ${b}과목`); await expect(nae.locator("em"), `${a}/${b}`).toHaveText(want); }
    else await expect(nae.locator("em"), "전체 0").toHaveCount(0);
  }
  expect((await call(request, "homeData")).roster.n).toBe(S.before + 6);
});
