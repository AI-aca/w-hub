// 실전특강 › 성적 › 학생 리포트: 학생 종류 × 경우의 표(총괄 과제 12-24). 앞 시험이 덮는 칸(결시 · 휴회 · 3회 미만 · 동점 · 작은 반)은 여기서 다시 하지 않는다.
//   학생 종류: 다 넣은 학생 · 주간 기록이 일부만 · 모의고사를 안 봄 · 반을 옮김(1반 → 2반) · 반마다 과목이 다름(1반 대수·물리, 2반 대수·기하·화학) · 관리 대상(8명 반의 하위 5) · 학기 첫 주.
//   보는 것: 리포트가 열림 · 첫 쪽 숫자 넷 · 평가 표의 석차와 과목 종합 · 태도 100 − 3n · 모의 몫(환산 ÷ 2 의 평균) · 흐름 그래프 점 · 인쇄 3쪽(넘침 없음).
// 손셈은 아래 REC · MOCK 표에서 따로 낸다(셈 파일을 부르지 않음). 자료는 모두 가상(가명 학생 · 가명 강사 · 가명 센터).
import { execFileSync } from "node:child_process";
import { expect as baseExpect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { seedTermMock } from "./term_mock_seed";
import { seedReport } from "./report_seed";
import { SHEET_RULES } from "./sheet_rules";

const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 20_000 });
const shot = shooter("report_matrix");
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const S: J = {};
const call = (rq: APIRequestContext, a: string, b: J = {}) => apiCall(rq, a, b, S.owner, "weiz");

const COURSE = "가상 표과정", K1 = "가상일반", K2 = "가상이반";
/** 수업 넷(주마다 하루): 앞의 셋은 1차 기간 끝(3-21) 안, 넷째는 2차 기간 */
const WEEKS = ["2026-03-07", "2026-03-14", "2026-03-21", "2026-04-04"], MOVE = "2026-03-25", LATE = "2026-04-08"; // LATE = 마지막 수업(4-04) 뒤 — 새 반 수업을 아직 한 번도 안 들음
const MOCK_ON = ["2026-03-07", "2026-03-14", "2026-03-21", "2026-03-28", "2026-04-04", "2026-04-11"];
const SUBS: Record<string, string[]> = { [K1]: ["대수", "물리"], [K2]: ["대수", "기하", "화학"] };
const CAT: Record<string, "m" | "s"> = { 대수: "m", 기하: "m", 물리: "s", 화학: "s" };
/** 주간 기록 한 칸: 출결 · 교재 미지참 · 태도 지적 횟수 · 과제 · 적극성 */
interface C { att?: "출석" | "지각" | "결석"; book?: boolean; beh?: number; hw?: "A" | "B" | "C" | "D"; act_g?: "A" | "B" | "C" }
interface Stu { n: string; cls: (d: string) => string; rec: Record<string, (C | null)[]>; rev: Record<string, number>; mock: ([number, number] | null)[] }
const one = (k: string) => () => k;
const ok: C = { att: "출석", hw: "A", act_g: "A" };
const STU: Stu[] = [
  { n: "가상표다넣음", cls: one(K1), rec: { 대수: [ok, ok, ok, ok], 물리: [ok, { att: "지각", hw: "B", act_g: "B" }, ok, ok] }, rev: { 대수: 90, 물리: 80 }, mock: [[36, 27], [32, 24], [40, 30], [36, 24], [38, 27], [40, 27]] },
  // 일부만: 둘째 주 대수 한 줄(지적 4회 · 과제 C)과 셋째 주 물리 출결뿐, 복습 테스트 없음
  { n: "가상표일부", cls: one(K1), rec: { 대수: [null, { beh: 4, hw: "C" }, null, null], 물리: [null, null, { att: "결석" }, null] }, rev: {}, mock: [[20, 15], null, [24, 12], null, [22, 15], null] },
  // 모의고사를 한 번도 안 봄(주간 기록 · 복습은 다 있음)
  { n: "가상표모의없음", cls: one(K1), rec: { 대수: [ok, ok, ok, ok], 물리: [ok, ok, ok, ok] }, rev: { 대수: 70, 물리: 60 }, mock: [null, null, null, null, null, null] },
  // 옮김: 3-25 부터 2반
  { n: "가상표옮김", cls: (d) => d < MOVE ? K1 : K2, rec: { 대수: [ok, { beh: 1, hw: "B", act_g: "A" }, ok, { hw: "A", beh: 2, act_g: "B" }], 물리: [ok, ok, { hw: "B" }, null], 기하: [null, null, null, { hw: "B", act_g: "B" }], 화학: [null, null, null, { hw: "A", att: "지각" }] },
    rev: { 대수: 88, 물리: 76 }, mock: [[30, 21], [32, 18], [34, 24], [30, 27], [36, 24], [32, 21]] },
  // 막 옮김: 4-08 부터 2반. 새 반 수업이 아직 없어 기하 · 화학은 세지 않음(원장님 답 12-24, 항목 185)
  { n: "가상표막옮김", cls: (d) => d < LATE ? K1 : K2, rec: { 대수: [ok, ok, ok, ok], 물리: [ok, ok, ok, ok] }, rev: { 대수: 80, 물리: 80 }, mock: [[30, 15], [30, 15], [30, 15], [30, 15], [30, 15], [30, 15]] },
  { n: "가상표하위가", cls: one(K1), rec: { 대수: [{ beh: 3, hw: "D" }, null, { book: true }, null], 물리: [{ hw: "C" }, null, null, null] }, rev: { 대수: 30, 물리: 20 }, mock: [[10, 6], [12, 9], [8, 6], [10, 9], [12, 6], [10, 6]] },
  { n: "가상표하위나", cls: one(K1), rec: { 대수: [{ hw: "C", act_g: "C" }, null, null, null], 물리: [{ att: "결석" }, { att: "결석" }, null, null] }, rev: { 대수: 45 }, mock: [[14, 9], [16, 12], [18, 9], [16, 9], [14, 12], [18, 9]] },
  { n: "가상표하위다", cls: one(K1), rec: { 대수: [{ hw: "B", act_g: "B" }, null, null, null], 물리: [{ hw: "B" }, null, null, null] }, rev: { 대수: 60, 물리: 50 }, mock: [[24, 18], [22, 15], [26, 18], [24, 15], [26, 21], [24, 18]] },
  { n: "가상표이반갑", cls: one(K2), rec: { 대수: [ok, ok, ok, ok], 기하: [ok, { hw: "B", act_g: "A" }, ok, ok], 화학: [ok, ok, { beh: 1, hw: "A" }, ok] }, rev: { 대수: 95, 기하: 85, 화학: 90 }, mock: [[38, 24], [36, 27], [34, 27], [38, 27], [36, 30], [38, 24]] },
  { n: "가상표이반을", cls: one(K2), rec: { 대수: [{ hw: "B" }, null, null, null], 기하: [{ hw: "C", act_g: "B" }, null, null, null], 화학: [{ hw: "B", beh: 2 }, null, null, null] }, rev: { 대수: 55, 기하: 40 }, mock: [[20, 12], [22, 15], [24, 18], [20, 15], [18, 12], [22, 15]] },
];

// ---- 손셈: 1차 = 1~3회 · 3-21 까지, 2차 = 4~6회 · 4-11 까지 ----
const mean = (a: number[]) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
const comp = ([m, s]: [number, number]) => m * 3 + s * 8 / 3; // 만점 40 · 30 → 120 + 80
const f1 = (x: number | null) => x == null ? "-" : (Math.round(x * 10 + 1e-9) / 10).toFixed(1);
const END = { 1: "2026-03-21", 2: "2026-04-11" } as const;
type K = 1 | 2;
/** 그 기간 끝까지 그 학생이 있었던 반의 과목(그날 반의 시간표) + 기록이 있는 과목 */
const subsOf = (s: Stu, k: K) => [...new Set(WEEKS.filter((d) => d <= END[k]).flatMap((d) => SUBS[s.cls(d)]))];
/** 과제 등급(원장님 답 12-31): 그날 그 반 · 과목 수업에 기록이 하나라도 있으면 빈 칸은 B, 결석이면 D. 아무도 안 넣은 수업은 세지 않음 */
const hwOf = (s: Stu, n: string, wk: number) => WEEKS.slice(0, wk).flatMap((d, i) => {
  const cls = s.cls(d);
  if (!SUBS[cls].includes(n) || !STU.some((x) => x.cls(d) === cls && x.rec[n]?.[i])) return [];
  const c = s.rec[n]?.[i];
  return [c?.att === "결석" ? "D" : c?.hw ?? "B"];
});
function hand(s: Stu, k: K) {
  const wk = WEEKS.filter((d) => d <= END[k]).length;
  const seen = s.mock.slice(0, 3 * k).filter((x): x is [number, number] => !!x);
  const mk = mean(seen.map((x) => comp(x) / 2));
  const sub: J = {};
  for (const n of subsOf(s, k)) {
    const L = (s.rec[n] ?? []).slice(0, wk).filter((x): x is C => !!x), cnt = (f: (c: C) => boolean) => L.filter(f).length;
    const c = {
      att: 100 - 5 * cnt((x) => x.att === "결석") - 2 * cnt((x) => x.att === "지각"), book: 100 - 5 * cnt((x) => !!x.book), beh: 100 - 3 * L.reduce((a, x) => a + (x.beh ?? 0), 0),
      hw: mean(hwOf(s, n, wk).map((x) => ({ A: 100, B: 60, C: 20, D: 0 })[x]!)), act: mean(L.filter((x) => x.act_g).map((x) => ({ A: 100, B: 60, C: 20 })[x.act_g!])),
      test: s.rev[n] as number | undefined, mock: mk,
    };
    const rest = c.att * .05 + c.book * .05 + c.beh * .1 + c.hw * .15 + c.act * .05 + c.mock * .35;
    sub[n] = { ...c, total: c.test == null ? rest / .75 : rest + c.test * .25 }; // 복습 테스트를 하나도 안 본 과목은 그 몫(25)을 빼고 남은 75 로(원장님 12-31)
  }
  const cat = (x: "m" | "s") => mean(Object.keys(sub).filter((n) => CAT[n] === x).map((n) => sub[n].total));
  return { sub, mk, final: cat("m") * .6 + cat("s") * .4 };
}
/** 리포트의 반 = 끝 주의 반(2차의 끝 주 = 마지막 수업 4-04, 그 뒤 4-08 에 옮긴 학생은 앞 반). 평가 화면의 반 = 지금 반 */
const LAST = { 1: "2026-03-21", 2: "2026-04-04" } as const;
const inClass = (cls: string, k: K) => STU.filter((s) => s.cls(LAST[k]) === cls), nowClass = (cls: string) => STU.filter((s) => s.cls(END[2]) === cls);
const rankIn = (cls: string, k: K, s: Stu, L = inClass(cls, k)) => 1 + L.filter((x) => hand(x, k).final > hand(s, k).final + 1e-9).length;
/** 첫 쪽 숫자 넷(값 · 반 평균, 1차 = 1~3회 · 2차 = 1~6회를 넣은 리포트): 환산 · 수학 · 과학 = 넣은 회 가운데 본 회 평균, 반 평균 = 본 회마다 그 반이 본 학생 평균을 다시 평균 */
function kpi(cls: string, k: K, s: Stu): [string, string][] {
  const mine = Array.from({ length: 3 * k }, (_, i) => i).filter((i) => s.mock[i]);
  const col = (f: (x: [number, number]) => number): [string, string] =>
    [f1(mean(mine.map((i) => f(s.mock[i]!)))), f1(mean(mine.map((i) => mean(inClass(cls, k).filter((x) => x.mock[i]).map((x) => f(x.mock[i]!))))))];
  return [col(comp), col(([m]) => m / 40 * 100), col(([, p]) => p / 30 * 100), [f1(hand(s, k).final), f1(mean(inClass(cls, k).map((x) => hand(x, k).final)))]];
}

async function kpis(v: Locator): Promise<[string, string][]> {
  const b = await v.locator(".rp-kpi > div > b").allInnerTexts(), c = await v.locator(".rp-kpi > div > small").allInnerTexts();
  return b.map((x, i) => [x.trim(), c[i].trim().split(" ").at(-1)!]);
}
/** 인쇄: 종이 · PDF 모두 n쪽(모의고사 네 회까지 3쪽, 다섯 회부터 성적표를 이은 4쪽) · 어느 쪽도 종이 밖으로 넘치지 않음(글이 잘리지 않음) */
async function printOk(page: Page, v: Locator, name: string, n = 3) {
  await page.evaluate(() => { const w = window as unknown as { __pt: number }; w.__pt = 0; window.print = () => { w.__pt++; }; });
  await v.getByRole("button", { name: "인쇄", exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __pt: number }).__pt)).toBe(1);
  await page.emulateMedia({ media: "print" });
  const over = await page.locator("#paper-print .rp-page").evaluateAll((L) => L.map((p) => {
    const b = p.getBoundingClientRect();
    return [...p.querySelectorAll("*")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (r.right > b.right + 1 || r.bottom > b.bottom + 1 || r.left < b.left - 1); }).map((e) => `${e.tagName}.${e.getAttribute("class") ?? ""}`);
  }));
  const pdf = (await page.pdf({ format: "A4", preferCSSPageSize: true })).toString("latin1").match(/\/Type\s*\/Page[^s]/g)?.length ?? 0;
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => dispatchEvent(new Event("afterprint")));
  expect({ pages: over.length, pdf, over: over.flat() }, `${name}: 종이 ${n}쪽 · 넘침 없음`).toEqual({ pages: n, pdf: n, over: [] });
}

test.beforeAll(() => { resetDb(); });

test("준비: 과정 · 반 둘(과목이 다름) · 학생 열 · 주간 기록 · 복습 테스트 · 모의고사 여섯 회 · 두 명은 3-25 · 4-08 에 반을 옮김", async ({ request }) => {
  test.setTimeout(240_000);
  S.owner = await token(request, "owner@test.kr", "원장");
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly', 'scores_mock')`);
  const cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  await call(request, "staffSave", { name: "가상표강사" });
  await call(request, "classSetup", { kind: "course", name: COURSE });
  const course = S.course = (await call(request, "classMeta")).courses.find((c: J) => c.name === COURSE).id;
  await call(request, "rulesSave", { course_id: course, ...SHEET_RULES }); // 엑셀 방식 과정(손 계산 기준)
  await call(request, "classSetup", { kind: "term", course_id: course, name: "가상 표학기", starts_on: "2026-03-01", ends_on: "2026-08-31" });
  await call(request, "classSetup", { kind: "term", course_id: course, name: "가상 새학기", starts_on: "2026-09-01", ends_on: "2026-12-31" });
  for (const [n, c] of Object.entries(CAT)) await call(request, "classSetup", { kind: "subject", course_id: course, name: n, category: c === "m" ? "수학" : "과학" });
  for (const n of [K1, K2]) await call(request, "classSetup", { kind: "class", course_id: course, name: n });
  const m = await call(request, "classMeta");
  S.term = m.terms.find((t: J) => t.name === "가상 표학기").id; S.term2 = m.terms.find((t: J) => t.name === "가상 새학기").id;
  S.cls = Object.fromEntries([K1, K2].map((n) => [n, m.classes.find((c: J) => c.name === n).id]));
  S.sub = Object.fromEntries(Object.keys(CAT).map((n) => [n, m.subjects.find((x: J) => x.name === n && x.course_id === course).id]));
  const tch = m.staff.find((x: J) => x.name === "가상표강사").id;
  const ses: Record<string, number> = {}; // `${날짜}|${반}|${과목}` → 회차
  const day = async (term: number, d: string, w: string) => {
    for (const [i, slot] of [0, 1, 2].entries()) {
      const cells = [K1, K2].filter((k) => SUBS[k][slot]).map((k) => ({ class_id: S.cls[k], subject_id: S.sub[SUBS[k][slot]], staff_id: tch }));
      const st = `${10 + i * 3}:00`;
      await call(request, "sessionSave", { term_id: term, on_date: d, start_t: st, end_t: `${12 + i * 3}:00`, week_label: w, cells });
      const id = ((await call(request, "classTerm", { term_id: term })).sessions as J[]).find((x) => x.on_date === d && String(x.start_t).startsWith(st))!.id;
      for (const k of [K1, K2]) if (SUBS[k][slot]) ses[`${d}|${k}|${SUBS[k][slot]}`] = id;
    }
  };
  for (const [i, d] of WEEKS.entries()) await day(S.term, d, `${i + 1}주`);
  await day(S.term2, "2026-09-05", "1주");
  S.stu = {};
  for (const s of STU) {
    const id = S.stu[s.n] = (await call(request, "studentSave", { name: s.n, center_id: cid, school_name: "가상표중학교" })).id;
    await call(request, "rosterAdd", { course_id: course, student_ids: [id] });
    const r = ((await call(request, "rosterList", { course_id: course })).rows as J[]).find((x) => x.student_id === id)!;
    await call(request, "rosterSave", { course_id: course, student_id: id, ver: r.ver, class_id: S.cls[s.cls(WEEKS[0])] });
  }
  const put = async (s: Stu, i: number) => {
    for (const [n, L] of Object.entries(s.rec)) for (const [field, value] of Object.entries(L[i] ?? {}))
      await call(request, "recordSave", { session_id: ses[`${WEEKS[i]}|${s.cls(WEEKS[i])}|${n}`], class_id: S.cls[s.cls(WEEKS[i])], student_id: S.stu[s.n], field, value });
  };
  for (const s of STU) for (const i of [0, 1, 2]) await put(s, i);
  for (const s of STU) for (const [n, score] of Object.entries(s.rev)) await call(request, "reviewSave", { term_id: S.term, subject_id: S.sub[n], student_id: S.stu[s.n], no: 1, score, session_id: ses[`${WEEKS[1]}|${s.cls(WEEKS[1])}|${n}`] });
  for (const [i, date] of MOCK_ON.entries()) await seedTermMock((a, b) => call(request, a, b), { term_id: S.term, school_year: 2026, round: i + 1, date, mathMax: 40, sciMax: 30, title: `가상 표모의 ${i + 1}회`,
    rows: STU.filter((s) => s.mock[i]).map((s) => ({ student_id: S.stu[s.n], m: s.mock[i]![0], s: s.mock[i]![1] })), cutoffs: [{ name: "경기", math: 150, sci: null }] });
  S.before = (await call(request, "reportData", { term_id: S.term, class_id: S.cls[K1], k: 1 })).reports.map((r: J) => [r.name, f1(r.kpi[3].v), r.rank]); // 옮기기 전 1차
  for (const [n, on_date] of [["가상표옮김", MOVE], ["가상표막옮김", LATE]]) {
    const mv = ((await call(request, "rosterList", { course_id: course })).rows as J[]).find((x) => x.student_id === S.stu[n])!;
    await call(request, "classMove", { course_id: course, student_id: S.stu[n], to_class: S.cls[K2], on_date, kind: "승급", note: "", from_ver: mv.ver });
  }
  for (const s of STU) await put(s, 3);
  await seedReport((a, b) => call(request, a, b), S.term);
  await seedReport((a, b) => call(request, a, b), S.term, { name: "2차", rounds: [1, 2, 3, 4, 5, 6] });
});

test("손셈 견줌값: 표에서 낸 셈이 손으로 적은 숫자와 같음(다 넣은 학생 · 일부만 · 모의고사 안 봄)", () => {
  // 다 넣음 1차: 환산 (108 + 72) · (96 + 64) · (120 + 80) = 180 · 160 · 200 → 모의 몫 90. 대수 5 + 5 + 10 + 15 + 5 + 22.5 + 31.5 = 94,
  //   물리(지각 1 · 과제 A·B·A 86.667 · 적극성 86.667 · 복습 80) 4.9 + 5 + 10 + 13 + 4.3333 + 20 + 31.5 = 88.7333 → 94 × 0.6 + 88.7333 × 0.4 = 91.8933
  // 일부만 1차: 환산 100 · 104 → 51. 대수 지적 4회 88 · 과제 B · C · B 46.667 → (5 + 5 + 8.8 + 7 + 17.85) ÷ 0.75 = 58.2(복습 테스트를 안 봐 그 몫 25 를 뺌), 물리 결석 1 · 과제 B · B · D 40 → (4.75 + 5 + 10 + 6 + 17.85) ÷ 0.75 = 58.1333 → 58.1733
  // 모의고사 안 봄 1차: 모의 몫 0. 대수 5 + 5 + 10 + 15 + 5 + 17.5 = 57.5, 물리 55 → 56.5
  const h = Object.fromEntries(STU.map((s) => [s.n, hand(s, 1)]));
  expect([f1(h["가상표다넣음"].final), f1(h["가상표일부"].final), h["가상표일부"].sub["대수"].beh, f1(h["가상표모의없음"].final), h["가상표모의없음"].mk]).toEqual(["91.9", "58.2", 88, "56.5", 0]);
});

/** 서버가 낸 리포트 · 평가의 숫자(글자로)와 손셈 */
async function server(rq: APIRequestContext, cls: string, k: K) {
  const d = await call(rq, "reportData", { term_id: S.term, class_id: S.cls[cls], k });
  return Object.fromEntries((d.students as J[]).map((s) => { const r = (d.reports as J[]).find((x) => x.student_id === s.student_id);
    return [s.name, r ? { kpi: r.kpi.map((x: J) => [f1(x.v), f1(x.c)]), rank: r.rank, bars: r.bars.map((b: J) => [b.name, f1(b.v)]), me: r.chart.me.map((x: J) => [x.round, f1(x.comp)]) } : null]; }));
}
const want = (cls: string, k: K) => Object.fromEntries(inClass(cls, k).map((s) => [s.n, s.mock.slice(0, 3 * k).some(Boolean) ? {
  kpi: kpi(cls, k, s), rank: rankIn(cls, k, s), bars: Object.keys(CAT).filter((n) => hand(s, k).sub[n]).map((n) => [n, f1(hand(s, k).sub[n].total)]),
  me: s.mock.slice(0, 3 * k).flatMap((x, i) => x ? [[i + 1, f1(comp(x))]] : []) } : null]));

for (const [cls, k] of [[K1, 1], [K1, 2], [K2, 1], [K2, 2]] as [string, K][]) {
  test(`서버 숫자 = 손셈: ${cls} ${k}차 — 첫 쪽 숫자 넷 · 석차 · 과목 종합 · 흐름`, async ({ request }) => {
    const got = await server(request, cls, k);
    for (const [n, w] of Object.entries(want(cls, k))) expect.soft(got[n], `${cls} ${k}차 ${n}`).toEqual(w);
    expect(Object.keys(got).sort()).toEqual(Object.keys(want(cls, k)).sort());
  });
}

test("반을 옮긴 학생: 이미 끝난 1차 리포트의 숫자와 석차는 옮긴 뒤에도 그대로", async ({ request }) => {
  const after = (await call(request, "reportData", { term_id: S.term, class_id: S.cls[K1], k: 1 })).reports.map((r: J) => [r.name, f1(r.kpi[3].v), r.rank]);
  expect(after).toEqual(S.before);
});

test("막 옮긴 학생(새 반 수업이 아직 없음): 새 반 과목은 평가 점수에 들어가지 않음 — 수업을 한 번 들은 학생은 들어감", async ({ request }) => {
  // 모의 몫 (90 + 40) ÷ 2 = 65. 대수 = 물리 = 5 + 5 + 10 + 15 + 5 + 80 × 0.25 + 65 × 0.35 = 82.75. 기하 · 화학(빈 과목 42.75 ÷ 0.75 = 57)을 넣으면 69.875 로 내려감
  const d = await call(request, "evalClass", { term_id: S.term, class_id: S.cls[K2] });
  const of = (n: string) => { const r = (d.rows as J[]).find((x) => x.name === n)!; return [Object.keys(CAT).filter((k) => r.sub[S.sub[k]] != null), f1(r.final)]; };
  expect([of("가상표막옮김"), of("가상표옮김")]).toEqual([[["대수", "물리"], "82.8"], [["대수", "기하", "물리", "화학"], f1(hand(STU.find((s) => s.n === "가상표옮김")!, 2).final)]]);
});

/** 평가 › 반 명단 표: 학생 → 칸 이름 → 글자 */
async function evalTable(page: Page): Promise<Record<string, Record<string, string>>> {
  const t = page.locator("table.t.ev");
  const heads = (await t.locator("thead th").allInnerTexts()).map((x) => x.replace(/[▲▼]/g, "").trim());
  const out: Record<string, Record<string, string>> = {};
  for (const tr of await t.locator("tbody tr").all()) { const c = (await tr.locator("td").allInnerTexts()).map((x) => x.trim()); out[c[heads.indexOf("이름")]] = Object.fromEntries(heads.map((h, i) => [h, c[i]])); }
  return out;
}

for (const cls of [K1, K2]) {
  test(`평가 화면(${cls}): 석차 · 최종 · 집중 표시 = 손셈, 학생마다 상세의 태도 100 − 3n · 모의 몫 · 과목 종합 · 추이 점`, async ({ page }) => {
    test.setTimeout(240_000);
    await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/dash/${S.cls[cls]}`, 60_000);
    await expect(page.locator("table.t.ev tbody tr")).toHaveCount(nowClass(cls).length);
    const got = await evalTable(page), L = nowClass(cls);
    // 관리 대상: 6명 이상 = 낮은 5명, 5명 이하 = 반 평균 아래만
    const avg = mean(L.map((x) => hand(x, 2).final));
    const low = new Set((L.length > 5 ? [...L].sort((a, b) => hand(a, 2).final - hand(b, 2).final).slice(0, 5) : L.filter((x) => hand(x, 2).final < avg - 1e-9)).map((x) => x.n));
    for (const s of L) expect.soft([got[s.n]?.["석차"], got[s.n]?.["총점"], Object.values(got[s.n] ?? {}).includes(L.length > 5 ? "반에서 아래 5명" : "반 평균보다 낮음")], s.n).toEqual([String(rankIn(cls, 2, s, L)), f1(hand(s, 2).final), low.has(s.n)]);
    for (const s of L) {
      await page.goto(`/#/weiz/class/${S.term}/dash/${S.cls[cls]}/${S.stu[s.n]}`);
      const d = page.getByRole("dialog", { name: "학생 상세" }), h = hand(s, 2);
      const it = d.locator("table").filter({ has: page.getByRole("columnheader", { name: /^태도 점수/ }) });
      await expect(it.locator("tbody tr")).toHaveCount(Object.keys(h.sub).length);
      const rows = Object.fromEntries((await it.locator("tbody tr").all()).length ? await Promise.all((await it.locator("tbody tr").all()).map(async (r) => { const c = (await r.locator("td").allInnerTexts()).map((x) => x.trim()); return [c[0], [...c.slice(1, 8), c[9]]]; })) : []);
      for (const [n, c] of Object.entries(h.sub) as [string, J][]) expect.soft(rows[n], `${s.n} ${n}`).toEqual([c.att, c.book, c.beh, c.act, c.hw, c.test, c.mock, c.total].map(f1));
      const dots = await d.getByRole("img", { name: "모의고사 종합 추이(200점)" }).locator("title").allTextContents().catch(() => [] as string[]);
      expect.soft(dots.filter((t) => t.startsWith(`${s.n} `)), `${s.n} 추이`).toEqual(s.mock.flatMap((x, i) => x ? [`${s.n} ${i + 1}회 ${f1(comp(x))}점`] : []));
      await page.keyboard.press("Escape");
      await expect(d).toHaveCount(0);
    }
  });
}

test("관리 대상 화면: 1차 — 8명 반의 하위 5명(손셈 차례) · 옮긴 학생은 1차에 옛 반", async ({ request }) => {
  const d = await call(request, "focusData", { term_id: S.term, k: 1 });
  const L = inClass(K1, 1);
  expect(L.length).toBe(8);
  expect((d.classes as J[]).find((c) => c.name === K1)!.focus.map((x: J) => [x.name, f1(x.score)])).toEqual([...L].sort((a, b) => hand(a, 1).final - hand(b, 1).final).slice(0, 5).map((x) => [x.n, f1(hand(x, 1).final)]));
});

test("리포트를 고르지 않고 열면 만든 리포트 목록(나중에 만든 것이 위) → 이름을 누르면 그 리포트", async ({ page }) => {
  await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/report/${S.cls[K1]}`, 60_000);
  const made = page.getByRole("table", { name: "만든 리포트 목록" });
  await expect(made.locator("tbody tr")).toHaveText([/^\s*2차/, /^\s*1차/]);
  await shot(page, "만든_리포트_목록");
  await made.getByRole("link", { name: "2차", exact: true }).click();
  await expect(page.locator(".hfacts")).toContainText("리포트 2차");
});

for (const [cls, k] of [[K1, 1], [K2, 2]] as [string, K][]) {
  test(`리포트 화면 · 인쇄: ${cls} ${k}차 — 학생마다 열림 · 숫자 넷 · 흐름 점 · 태도 · 과제 칸 · 종이 ${k === 1 ? 3 : 4}쪽(넘침 없음)`, async ({ page }) => {
    test.setTimeout(240_000);
    await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/report/${S.cls[cls]}/${k}`, 60_000);
    const list = page.getByRole("table", { name: "학생 리포트 목록" }), L = inClass(cls, k);
    await expect(list.locator("tbody tr")).toHaveCount(L.length);
    await shot(page, `목록_${cls}_${k}차`);
    for (const s of L) {
      const row = list.locator("tbody tr").filter({ hasText: s.n });
      if (!s.mock.slice(0, 3 * k).some(Boolean)) { // 모의고사를 하나도 안 본 기간: 리포트를 내지 않고 까닭을 적음(총괄 결정 12-23 1)
        await expect(row).toContainText("모의고사 점수 없음");
        await expect(row.locator(".pv-open")).toHaveCount(0);
        continue;
      }
      await row.locator(".pv-open").click();
      const v = page.getByRole("dialog", { name: "학생 리포트" });
      await expect(v.locator(".rp-id .namebox")).toHaveText(s.n);
      expect.soft(await kpis(v), s.n).toEqual(kpi(cls, k, s));
      const dots = (await v.getByRole("img", { name: "모의고사 종합 추이(200점)" }).locator("title").allTextContents()).filter((t) => t.startsWith(`${s.n} `));
      expect.soft(dots, `${s.n} 흐름`).toEqual(s.mock.slice(0, 3 * k).flatMap((x, i) => x ? [`${s.n} ${i + 1}회 ${f1(comp(x))}점`] : []));
      // 학습 태도 · 과제: 출결 점수 · 발표 점수 = 과목마다 낸 점수의 평균(횟수가 아님)
      const h = hand(s, k), td = (await v.locator(".rp-page").last().locator("table").first().locator("tbody td").allInnerTexts()).map((x) => x.trim().split(/\s/)[0]);
      expect.soft([td[0], td[2]], `${s.n} 출결 · 발표 점수`).toEqual([f1(mean(Object.values(h.sub).map((c: J) => c.att))), f1(mean(Object.values(h.sub).map((c: J) => c.act)))]);
      await printOk(page, v, s.n, k === 1 ? 3 : 4);
      if (s.n === "가상표옮김" || s.n === "가상표일부") { await v.locator(".rp-page").last().scrollIntoViewIfNeeded(); await shot(page, `보기_${s.n}_${k}차`); }
      await page.keyboard.press("Escape");
      await expect(v).toHaveCount(0);
    }
  });
}

test("학기 첫 주: 모의고사 한 회뿐(주간 기록은 아직 없음) — 목록에는 앞 학기 리포트만 있고, 만들면 한 회로 열림 · 숫자 = 손셈 · 종이 3쪽", async ({ page, request }) => {
  test.setTimeout(180_000);
  const s = STU[0], sid = S.stu[s.n];
  // 같은 과정의 앞 학기 시험은 새 학기에도 누적으로 들어온다 → 체크를 풀어 '한 회뿐'인 학기로 만든다(마지막 시험이라 앞 학기 값은 더 보지 않음)
  for (const x of ((await call(request, "evalRounds", { term_id: S.term2 })).year_mocks as J[]).filter((y) => y.on)) await call(request, "termMockDelete", { term_id: S.term2, assessment_id: x.assessment_id, ver: x.ver });
  await seedTermMock((a, b) => call(request, a, b), { term_id: S.term2, school_year: 2027, round: 1, date: "2026-09-05", mathMax: 40, sciMax: 30, title: "가상 첫 주 모의", rows: [{ student_id: sid, m: 30, s: 18 }] });
  await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term2}/report/${S.cls[K1]}`, 60_000);
  // 만든 리포트 목록은 과정의 모든 학기 것을 함께 보인다(범위에 학기 이름이 붙음) — 새 학기 것은 아직 없음
  const made = page.getByRole("table", { name: "만든 리포트 목록" });
  await expect(made.locator("tbody tr")).toHaveText([/2차\s*가상 표학기/, /1차\s*가상 표학기/]);
  await shot(page, "첫주_앞학기_리포트만");
  const no = await seedReport((a, b) => call(request, a, b), S.term2, { name: "첫 주", rounds: [1] });
  await page.goto(`/#/weiz/class/${S.term2}/report/${S.cls[K1]}/${no}`);
  await page.getByRole("table", { name: "학생 리포트 목록" }).locator("tbody tr").filter({ hasText: s.n }).locator(".pv-open").click();
  const v = page.getByRole("dialog", { name: "학생 리포트" });
  await expect(v.locator(".rp-kpi")).toBeVisible();
  // 환산 90 + 48 = 138 → 모의 몫 69. 기록이 없어 적극성 0 · 과제는 석차에 드는 학생이라 B(60점 × 0.15 = 9), 복습은 본 것이 없어 그 몫 25 를 뺌: (5 + 5 + 10 + 9 + 24.15) ÷ 0.75 = 70.8667(대수 · 물리 같음)
  expect(await kpis(v)).toEqual([["138.0", "138.0"], ["75.0", "75.0"], ["60.0", "60.0"], ["70.9", "70.9"]]);
  await printOk(page, v, "첫 주");
  await shot(page, "첫주_보기");
});
