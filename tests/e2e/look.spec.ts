// 화면 모양 비교 캡처: 같은 가짜 자료로 주요 화면을 한 장씩 찍는다(색·디자인을 바꿀 때 '전/후'를 나란히 보려고).
// 포인트 색 안은 E2E_ACCENT=a|b 로 고른다(아래 시험이 html data-accent 를 바꾼다. 없으면 index.html 기본값). 캡처 폴더는 SHOTS_DIR.
// 날짜는 오늘 기준으로 만든다(대시보드의 '다가오는 수업'·'남은 휴강'이 비지 않게). 자료는 정해진 가짜 자료, 실제 학생 아님.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb, showPast } from "./fixtures";
import { API, SIGN, WEB } from "./urls";
import { seedTermMock } from "./term_mock_seed";
import { seedReport } from "./report_seed";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const tag = process.env.E2E_ACCENT ? `_${process.env.E2E_ACCENT}` : "";
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/80_모양_${name}${tag}.png` }); };
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};

async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const ymd = (t: Date) => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
/** 오늘에서 n 주 뒤(음수면 앞) 토요일 */
const sat = (n: number) => { const t = new Date(); t.setHours(0, 0, 0, 0); t.setDate(t.getDate() + ((6 - t.getDay() + 7) % 7) + n * 7); return t; };
const plus = (t: Date, d: number) => { const x = new Date(t); x.setDate(x.getDate() + d); return x; };

test("준비: 오늘 기준 학기·시간표·성적·업무를 서버 기능으로 넣기", async ({ request }) => {
  const cred = await (await request.get(`${SIGN}?email=owner@test.kr&name=${encodeURIComponent("원장")}`)).text();
  S.owner = (await (await request.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
  for (const n of ["김수학", "박기하", "이과학", "최화학"]) await call(request, "staffSave", { name: n });
  await call(request, "classSetup", { kind: "course", name: "2028 영재학교반" });
  const c = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: c, name: "[1차] 시험 학기", starts_on: ymd(sat(-6)), ends_on: ymd(sat(10)) });
  for (const [name, category] of [["대수", "수학"], ["기하", "수학"], ["조합", "수학"], ["물리", "과학"], ["화학", "과학"]]) await call(request, "classSetup", { kind: "subject", course_id: c, name, category });
  for (const [i, name] of ["W1반", "W2반", "W3반", "W4반"].entries()) await call(request, "classSetup", { kind: "class", course_id: c, name, short: name.slice(0, 2), sort: i + 1 });
  const m = await call(request, "classMeta");
  const term = m.terms[0].id;
  const cls: number[] = m.classes.map((k: J) => k.id);
  const sub = (x: string) => m.subjects.find((s: J) => s.name === x).id;
  const stf = (x: string) => m.staff.find((s: J) => s.name === x).id;
  await call(request, "rulesSave", { course_id: c, weights: { att: 5, book: 5, beh: 5, act: 5, hw: 10, test: 20, mock: 50 }, hw_scale: { A: 100, B: 60, C: 20, D: 0 },
    note_penalty: 2, alert: { drop: 15, gap: 20, rep: 2, days: 7 }, mock_default: { [sub("대수")]: 40, [sub("물리")]: 30 } });
  const satCells = cls.map((k, i) => ({ class_id: k, subject_id: sub(["대수", "기하", "조합", "대수"][i]), staff_id: stf(["김수학", "박기하", "김수학", "박기하"][i]) }));
  const sunCells = cls.map((k, i) => ({ class_id: k, subject_id: sub(["물리", "화학", "물리", "화학"][i]), staff_id: stf(["이과학", "최화학", "이과학", "최화학"][i]) }));
  await call(request, "slotSave", { term_id: term, weekday: 6, start_t: "18:30", end_t: "21:30", cells: satCells });
  await call(request, "slotSave", { term_id: term, weekday: 0, start_t: "10:00", end_t: "13:00", cells: sunCells });
  const past: J[] = [];
  for (let w = -3; w <= 3; w++) {
    const d = sat(w), label = `${w + 4}주`;
    if (w === 2) { await call(request, "sessionSave", { term_id: term, kind: "holiday", on_date: ymd(d), note: "학교 시험 휴강" }); continue; }
    const a = await call(request, "sessionSave", { term_id: term, on_date: ymd(d), start_t: "18:30", end_t: "21:30", week_label: label, mock: w < 0, cells: satCells });
    const b = await call(request, "sessionSave", { term_id: term, on_date: ymd(plus(d, 1)), start_t: "10:00", end_t: "13:00", week_label: label, mock: w < 0, cells: sunCells });
    if (w < 0) past.push({ date: ymd(d), math: a.sessions.find((x: J) => x.on_date === ymd(d)).id, sci: b.sessions.find((x: J) => x.on_date === ymd(plus(d, 1))).id });
  }
  const wk = (await call(request, "weekSave", { term_id: term, category: "수학" })).weeks.find((w: J) => w.category === "수학").id;
  for (const [i, k] of cls.entries()) await call(request, "currSave", { week_id: wk, subject_id: sub("대수"), class_id: k, content: ["S-Core 1 (Sec.1 Challenge)", "S-Core 1 (Sec.2)", "기본 개념 복습", "S-Core 1 (Sec.1)"][i], ver: 0 });
  const FAM = ["김", "이", "박", "최", "정", "강", "조", "윤", "장", "임", "한", "오"];
  const stu: Record<number, string[]> = {};
  for (const [ci, k] of cls.entries()) {
    stu[k] = [];
    for (let j = 0; j < 3; j++) {
      const s = await call(request, "studentSave", { name: `${FAM[ci * 3 + j]}학생${ci + 1}${j + 1}` });
      await call(request, "rosterAdd", { course_id: c, student_ids: [s.id] });
      const r = (await call(request, "rosterList", { course_id: c })).rows.find((x: J) => x.student_id === s.id);
      await call(request, "rosterSave", { course_id: c, student_id: s.id, ver: r.ver, class_id: k });
      stu[k].push(s.id);
    }
  }
  for (const [w, x] of past.entries()) for (const [ci, k] of cls.entries()) {
    const pct = (j: number) => Math.max(25, 92 - ci * 7 - j * 14 - (j === 2 ? w * 6 : 0));
    await call(request, "recordsPaste", { session_id: x.math, class_id: k, field: "mock", rows: stu[k].map((sid, j) => ({ student_id: sid, value: Math.round(40 * pct(j) / 100) })) });
    await call(request, "recordsPaste", { session_id: x.sci, class_id: k, field: "mock", rows: stu[k].map((sid, j) => ({ student_id: sid, value: Math.round(30 * pct(j) / 100) })) });
    await call(request, "recordsPaste", { session_id: x.math, class_id: k, field: "test", rows: stu[k].map((sid, j) => ({ student_id: sid, value: pct(j) })) });
  }
  // 같은 모의 점수를 학기 모의고사로도(평가·리포트·커트라인은 학기에 이은 모의고사를 읽는다 — 실전특강 시험 = 모의고사, 총괄 결정 12-19)
  for (const [w, x] of past.entries()) {
    const pct = (ci: number, j: number) => Math.max(25, 92 - ci * 7 - j * 14 - (j === 2 ? w * 6 : 0));
    await seedTermMock((a, b) => call(request, a, b), { term_id: term, school_year: 2097, round: w + 1, date: x.date, mathMax: 100, sciMax: 120,
      rows: cls.flatMap((k, ci) => stu[k].map((sid, j) => ({ student_id: sid, m: Math.round(40 * pct(ci, j) / 100) * 2.5, s: Math.round(30 * pct(ci, j) / 100) * 4 }))) });
  }
  for (const [d, title, status, important] of [[0, "2차 학부모 상담 일정 안내", "todo", true], [3, "모의고사 4회 문제 검토", "todo", false], [-7, "3회 성적표 발송", "done", false]] as [number, string, string, boolean][])
    await call(request, "eventSave", { term_id: term, on_date: ymd(plus(sat(0), d)), title, status, important });
  S.term = term; S.cls = cls[0];
  S.rep = await seedReport((a, b) => call(request, a, b), term);
});

const at = async (page: Page, path: string, heading: string) => {
  await page.goto(path);
  await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
  await expect(page.locator(".loading")).toHaveCount(0);
};

test("주요 화면을 같은 자료로 캡처", async ({ page }) => {
  const errs: string[] = [];
  page.on("pageerror", (e) => errs.push(String(e)));
  await prepare(page);
  const acc = process.env.E2E_ACCENT;
  if (acc) await page.addInitScript((v) => document.addEventListener("DOMContentLoaded", () => { document.documentElement.dataset.accent = v; }), acc);
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Google 계정으로 로그인" })).toBeVisible();
  if (acc) expect(await page.evaluate(() => document.documentElement.dataset.accent)).toBe(acc);
  await shot(page, "01_로그인");
  await loginAs(page, "owner@test.kr", "원장");
  const T = `/#/weiz/class/${S.term}`;
  await at(page, `${T}/overview`, "수업 현황");
  await expect(page.locator(".card", { hasText: "다가오는 수업" }).locator("tbody tr")).toHaveCount(4);
  await shot(page, "02_수업_대시보드");
  await at(page, `${T}/summary`, "시간표"); await shot(page, "03_시간표_요약");
  await at(page, `${T}/detail`, "시간표"); await shot(page, "04_시간표_상세");
  await showPast(page);
  // 과목 칩(B)이 줄 높이를 늘리지 않음: 같은 화면을 A(칩 없음)로 바꿔 줄 높이를 비교
  const rowH = () => page.locator("table.tt tbody tr").evaluateAll((rs) => rs.map((r) => Math.round(r.getBoundingClientRect().height)));
  const hB = await rowH();
  const prevAcc = await page.evaluate(() => { const p = document.documentElement.dataset.accent; document.documentElement.dataset.accent = "a"; return p; });
  const hA = await rowH();
  await page.evaluate((p) => { document.documentElement.dataset.accent = p; }, prevAcc);
  expect(hB, "과목 칩 때문에 시간표 상세 줄 높이가 바뀌면 안 됨").toEqual(hA);
  // 지난 회차 줄의 과목 칩은 다른 글자처럼 흐린 색
  if (prevAcc === "b") {
    const past = page.locator("table.tt tr.past .sj").first();
    expect(await past.evaluate((e) => getComputedStyle(e).color)).toBe(await page.locator("table.tt tr.past td").first().evaluate((e) => getComputedStyle(e).color));
  }
  await at(page, `${T}/math`, "진도·계획"); await shot(page, "05_진도_수학");
  await at(page, `${T}/input`, "주간 기록"); await shot(page, "07_성적_입력"); // 옛 성적 입력 주소 = 주간 기록
  await at(page, `${T}/dash`, "평가 기록 대시보드");
  await expect(page.locator(".kpis .kpi")).toHaveCount(5);
  await shot(page, "08_평가_대시보드");
  await at(page, `${T}/roster`, "학생·반편성"); await shot(page, "09_학생_반편성");
  await at(page, `${T}/setup`, "실전특강 설정"); await shot(page, "10_수업_설정");
  await page.goto("/#/weiz/students");
  await expect(page.locator("table.t tbody tr").first()).toBeVisible();
  await shot(page, "11_학생_목록");
  await page.goto("/#/weiz/home");
  await expect(page.locator(".ws-switch")).toBeVisible();
  await shot(page, "12_홈");
  // 좁은 화면(1366·768): 숫자 칸 제목이 줄바뀌지 않고, 과목 칩은 글자마다 줄바뀌지 않음
  for (const w of [1366, 768]) {
    await page.setViewportSize({ width: w, height: 860 });
    for (const [path, heading, nm] of [["overview", "수업 현황", "수업_대시보드"], ["dash", "평가 기록 대시보드", "평가_대시보드"], ["detail", "시간표", "시간표_상세"]]) {
      await at(page, `${T}/${path}`, heading);
      // 숫자 칸 제목: B 의 표식 때문에 줄바뀜이 더 생기지 않음(A 로 바꿔 높이 비교 — 768px 의 긴 제목은 A 에서도 두 줄)
      const kh = () => page.locator(".kpi .k").evaluateAll((ks) => ks.map((k) => Math.round(k.getBoundingClientRect().height)));
      const kB = await kh();
      const pa = await page.evaluate(() => { const p = document.documentElement.dataset.accent; document.documentElement.dataset.accent = "a"; return p; });
      const kA = await kh();
      await page.evaluate((p) => { document.documentElement.dataset.accent = p; }, pa);
      expect(kB, `${w}px ${heading}: 숫자 칸 제목 줄 수`).toEqual(kA);
      const tall = await page.locator(".sj").evaluateAll((ss) => ss.filter((s) => s.getClientRects().length > 1).length);
      expect(tall, `${w}px ${heading}: 과목 칩 줄바뀜`).toBe(0);
      await shot(page, `20_${w}_${nm}`);
    }
  }
  await page.setViewportSize({ width: 1360, height: 860 });
  // 작업공간 B 작업공간(수업 외 화면)
  await page.goto("/#/yonsei/home");
  await expect(page.locator("body.yonsei")).toHaveCount(1);
  await expect(page.locator(".head .title")).toBeVisible();
  await shot(page, "13_작업공간 B_홈");
  await page.goto("/#/yonsei/students");
  await expect(page.locator(".head .title")).toBeVisible();
  await expect(page.locator(".loading")).toHaveCount(0);
  await shot(page, "14_작업공간 B_학생");
  // 학생 리포트: 목록 → 보기 창 1장 + 창의 [인쇄]와 같은 인쇄(#paper-print) PDF — 인쇄 모양 비교용
  await at(page, `${T}/report/${S.cls}/${S.rep}`, "학생 리포트");
  await page.locator(".rp-list button.pv-open").first().click();
  await expect(page.locator("dialog.pv .rp-page")).toHaveCount(3);
  await page.waitForFunction(() => !document.querySelector("dialog.pv")?.getAnimations().length);
  await shot(page, "15_리포트_화면");
  await page.setViewportSize({ width: 1360, height: 1500 }); // 리포트 쪽만 따로(화면 머리·메뉴 빼고 비교용)
  for (const i of [0, 1, 2]) await page.locator("dialog.pv .rp-page").nth(i).screenshot({ path: shots ? `${shots}/80_모양_15_리포트_${i + 1}쪽${tag}.png` : undefined });
  await page.setViewportSize({ width: 1360, height: 860 });
  await page.evaluate(() => { window.print = () => {}; });
  await page.locator("dialog.pv").getByRole("button", { name: "인쇄", exact: true }).click();
  await expect(page.locator("#paper-print .rp-page")).toHaveCount(3);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".top")).toBeHidden();
  const pdf = await page.pdf({ preferCSSPageSize: true, path: shots ? `${shots}/80_모양_16_리포트_인쇄${tag}.pdf` : undefined });
  expect((pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length).toBe(3);
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => dispatchEvent(new Event("afterprint")));
  await page.locator("dialog.pv").getByRole("button", { name: "닫기", exact: true }).click();
  expect(errs).toEqual([]);
});
