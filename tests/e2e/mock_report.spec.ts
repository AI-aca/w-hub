// 4-C 화면 시험: 성적 › 모의고사 — 성적표(2쪽 글자·표가 원본과 같음, 평균 칩, 인쇄, PDF, ZIP) · 성적 추이(학생 표가 원본과 같음, 반·센터, 새 입력 안내) ·
// 시험 목록·가져오기(내보낸 엑셀로 새 차수 가져오기 → 덮어쓰기 → 만점 초과 파일은 막힘, 입력 계정은 가져오기 없음).
// 학생 24명(소라 12·다래 8·달빛(지역) 4, 중1 12명 = 학년 평균이 나오는 10명 이상) + 과거 자료용 센터 보존용 기록 2줄. 점수는 씨앗 있는 무작위.
// 원본과의 비교는 같은 자료로 원본 함수(tests/server/wmock/report_original.js)를 Node 에서 돌린 결과와 화면 HTML 을 같은 규칙(mock_tokens.ts)으로 잘라 본다.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import * as O0 from "../server/wmock/report_original.js";
import { calc } from "../../web/src/shared/core/mock_calc";
import { parseTool, toolSheets } from "../../web/src/areas/scores/tool";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";
import { xlsxBytes } from "../../web/src/shared/core/xlsx";
import { loginAs, prepare, resetDb } from "./fixtures";
import { tableTokens, tokens } from "./mock_tokens";
import { API, SIGN, WEB } from "./urls";

// deno-lint-ignore no-explicit-any
const O: any = O0;
// deno-lint-ignore no-explicit-any
type J = any;
test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: false }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const S: J = {};
async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, tk: string, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const labelOf = (t: J) => t.name + (t.name_no > 0 ? String(t.name_no) : "");
/** 서버 시험 한 장 → 원본 함수가 받는 시험(이름 = 화면에 보이는 이름) */
const origExam = (g: J) => ({ year: g.exam.school_year, round: g.exam.round,
  config: { title: g.exam.title, math: { areas: g.exam.areas.math, items: g.items.math }, sci: { areas: g.exam.areas.sci, items: g.items.sci }, conv: g.exam.conv, cutoffs: g.cutoffs.map((c: J) => ({ name: c.name, math: c.math, sci: c.sci })) },
  students: g.takers.map((t: J) => ({ name: labelOf(t), center: t.center, grade: t.grade, m: t.m, s: t.s })) });
/** 화면 HTML → 비교 조각(성적표 쪽 맞춤 class g1·g2·f1~f3 은 화면 크기에 따라 붙으므로 뺀다) */
const domTokens = (h: string) => tokens(h).map((t) => (t.startsWith("<div.mrp") ? t.replace(/\.(g1|g2|f1|f2|f3|fz)\b/g, "") : t));
const NAMES = Array.from({ length: 24 }, (_, i) => `모의${String(i).padStart(2, "0")}`);

test("준비: 영역 켜기(시험에서만)·학생 24명·실전특강 반·시험 2개(점수 무작위)·과거 자료용 센터 보존용 기록", async ({ request }) => {
  test.setTimeout(120_000);
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock'`);
  sql(`insert into org.centers (workspace_id, name, kind) values ('weiz', '대치', 'past') on conflict (workspace_id, name) do nothing`);
  S.owner = await token(request, "owner@test.kr");
  for (const [e, role] of [["rp-ed@test.kr", "editor"], ["rp-vw@test.kr", "viewer"]]) {
    await token(request, e);
    await call(request, S.owner, "userSave", { email: e, status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_mock", role }] });
  }
  const centers = (await call(request, S.owner, "me")).centers as J[];
  const cid = (n: string) => centers.find((c) => c.name === n).id;
  S.ids = [];
  for (const [i, n] of NAMES.entries()) S.ids.push((await call(request, S.owner, "studentSave", { name: n, center_id: cid(i < 12 ? "송도" : i < 20 ? "청라" : "달빛(지역)") })).id);
  // 실전특강 반 두 개(W1반 = 앞 10명, W2반 = 다음 8명)
  await call(request, S.owner, "classSetup", { kind: "course", name: "2028 영재학교반" });
  const course = (await call(request, S.owner, "classMeta")).courses[0].id;
  for (const c of ["W1반", "W2반"]) await call(request, S.owner, "classSetup", { kind: "class", course_id: course, name: c });
  const cls = (await call(request, S.owner, "classMeta")).classes;
  await call(request, S.owner, "rosterAdd", { course_id: course, student_ids: S.ids.slice(0, 18) });
  const roster = (await call(request, S.owner, "rosterList", { course_id: course })).rows;
  for (const [i, id] of S.ids.slice(0, 18).entries()) {
    const r = roster.find((x: J) => x.student_id === id);
    await call(request, S.owner, "rosterSave", { course_id: course, student_id: id, ver: r.ver, class_id: cls.find((c: J) => c.name === (i < 10 ? "W1반" : "W2반")).id });
  }
  const r = rng(20261130);
  for (const round of [1, 2]) {
    const id = (await call(request, S.owner, "mockCreate", { school_year: 2028, round, title: round === 1 ? "가상 11.07 모의고사" : "가상 11.21 모의고사" })).id;
    S[`e${round}`] = id;
    let g = await call(request, S.owner, "mockGet", { id });
    const items = { math: [["1", "대수", 10], ["2", "대수", 10], ["3", "기하", 5], ["4", "조합", 7.5], ["5", "기하", 5], ["6", "조합", 2.5]], sci: [["1", "물리", 10], ["2", "화학", 10], ["3", "생명과학", 5], ["1-1", "지구과학", 5], ["5", "물리", 4.5], ["6", "화학", 3]] };
    const it = (a: (string | number)[][]) => a.map(([no, area, max]) => ({ id: null, no, area, max }));
    g = await call(request, S.owner, "mockConfigSave", { id, ver: g.exam.ver, revs: g.exam.revs, school_year: 2028, round, title: g.exam.title, date: "", conv: g.exam.conv, memo: "",
      areas: g.exam.areas, in_mock_total: true, class_session_id: null, items: { math: it(items.math), sci: it(items.sci) },
      cutoffs: [{ name: "서울, 경기, KSA", math: 40, sci: 25, grp: null }, { name: "인천, 대구, 대전", math: 35, sci: null, grp: null }, { name: "광주, 세종", math: null, sci: null, grp: null }] });
    const take = round === 1 ? S.ids : S.ids.filter((_: string, i: number) => i % 4 !== 3);
    g = await call(request, S.owner, "mockTakerAdd", { id, student_ids: take });
    for (const t of g.takers) {
      const i = S.ids.indexOf(t.student_id), grade = i < 12 ? "중1" : i < 18 ? "중2" : i < 21 ? "초6" : "";
      if (grade) await call(request, S.owner, "mockTakerSave", { id, attempt_id: t.id, ver: t.ver, grade });
    }
    const cells: J[] = [];
    for (const t of g.takers) for (const s of ["math", "sci"]) g.items[s].forEach((x: J, j: number) => {
      const v = r() < 0.08 ? null : r() < 0.1 ? 0 : Math.round(r() * x.max * 2) / 2;
      if (v != null && !(s === "sci" && labelOf(t) === NAMES[23])) cells.push({ attempt_id: t.id, item_id: x.id, value: v, from: null });
    });
    await call(request, S.owner, "mockPaste", { id, cells });
  }
  // 보존용 기록 2줄(과거 자료용 센터 '대치'): 가져오기로 넣는다
  const g1 = await call(request, S.owner, "mockGet", { id: S.e1 });
  const body = { file: "보존.xlsx", school_year: 2028, round: 1, title: g1.exam.title, items: { math: g1.items.math.map((x: J) => ({ no: x.no, area: x.area, max: x.max })), sci: g1.items.sci.map((x: J) => ({ no: x.no, area: x.area, max: x.max })) },
    cutoffs: [], rows: [{ name: "옛응시가", center: "대치", m: [10, 10, 5, 7.5, 5, 2.5], s: [10, 10, 5, 5, 4.5, 3] }, { name: "옛응시나", center: "대치", m: [1, 2, 0, 0, 1, 0], s: [0, 1, 2, 3, 1, 0] }] };
  const c = await call(request, S.owner, "mockImportCheck", body);
  expect(c.errors).toEqual([]);
  await call(request, S.owner, "mockImport", { ...body, expect: { exists: c.exists, exam_id: c.exam_id, ver: c.ver, revs: c.revs } });
});

test("성적표: 2쪽 글자·표가 원본과 같음(기본 평균·직접 고른 평균) + 캡처 + 인쇄 모양", async ({ page, request }) => {
  test.setTimeout(90_000);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/weiz/mock/${S.e1}/report`);
  await expect(page.locator(".mrp")).toHaveCount(2);
  const g = await call(request, S.owner, "mockGet", { id: S.e1 });
  const ex = origExam(g), k = O.calc(ex);
  O.S.avgMode = "default"; O.S.avgSel = [];
  for (const n of [NAMES[0], NAMES[13], NAMES[23]]) {
    const i = g.takers.findIndex((t: J) => labelOf(t) === n);
    await page.getByLabel("학생", { exact: true }).selectOption({ label: `${n} (${g.takers[i].center})` });
    await expect(page.locator(".mrp .who .v").first()).toHaveText(n);
    expect(domTokens(await page.locator(".mrp-wrap").innerHTML()), `${n} 성적표`).toEqual(tokens(O.reportHtml(ex, k, i), true));
  }
  // 중1 학생(10명 이상 학년) 기본값 = 중1 평균 + 중2 평균
  const i0 = g.takers.findIndex((t: J) => labelOf(t) === NAMES[0]);
  await page.getByLabel("학생", { exact: true }).selectOption({ label: `${NAMES[0]} (송도)` });
  await expect(page.locator(".avgbar")).toContainText("기본값: 이 학생(중1)은 중1 평균만 반영합니다.");
  await expect(page.locator(".avgbar label.chip", { hasText: "중2 평균" })).toHaveClass(/off/); // 중2 는 6명(10명 미만) → 끔
  await shot(page, "53_모의_성적표_1쪽");
  await page.locator(".mrp").nth(1).scrollIntoViewIfNeeded();
  await shot(page, "54_모의_성적표_2쪽");
  if (shots) { await page.locator(".mrp").nth(0).screenshot({ path: `${shots}/53b_모의_성적표_1쪽_전체.png` }); await page.locator(".mrp").nth(1).screenshot({ path: `${shots}/54b_모의_성적표_2쪽_전체.png` }); }
  // 평균 직접 고르기: 전체 평균 칩 → 확인 → 고른 평균(중1 + 전체)이 들어감
  await page.locator(".avgbar label.chip", { hasText: "전체 평균" }).locator("input").click();
  await page.locator("dialog").getByRole("button", { name: "직접 고르기" }).click();
  await expect(page.locator(".avgbar")).toContainText("직접 선택:");
  O.S.avgMode = "custom"; O.S.avgSel = ["all", "중1"];
  expect(domTokens(await page.locator(".mrp-wrap").innerHTML()), "직접 고른 평균").toEqual(tokens(O.reportHtml(ex, k, i0), true));
  O.S.stu = i0;
  expect(tokens(await page.locator(".avgbar").evaluate((e) => e.outerHTML)), "평균 칩").toEqual(tokens(O.avgBarOrig(ex, k)));
  await page.locator(".avgbar label.chip.def input").click();
  await expect(page.locator(".avgbar")).toContainText("기본값: 이 학생(중1)은");
  // 인쇄 모양(body.pr-mock + 인쇄 매체): 왼쪽 메뉴·고르기 줄 없이 성적표만
  await page.evaluate(() => document.body.classList.add("pr-mock"));
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".side")).toBeHidden();
  await expect(page.locator(".mk-pbar")).toBeHidden();
  await shot(page, "55_모의_성적표_인쇄");
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => document.body.classList.remove("pr-mock"));
});

test("성적표: PDF로 저장(A4 2쪽) · 일괄 PDF ZIP(고른 센터 전원, 파일 이름) · 보존용 기록은 '과거 자료 보기'일 때만", async ({ page }) => {
  test.setTimeout(120_000);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/weiz/mock/${S.e1}/report`);
  await expect(page.locator(".mrp")).toHaveCount(2);
  await expect(page.getByLabel("학생", { exact: true }).locator("option", { hasText: "옛응시가" })).toHaveCount(0);
  await page.getByLabel("학생", { exact: true }).selectOption({ label: `${NAMES[1]} (송도)` });
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "PDF로 저장" }).click()]);
  expect(dl.suggestedFilename()).toBe(`가상 11.07 모의고사 [1차] 결과표 [송도] ${NAMES[1]}.pdf`);
  const pdf = readFileSync((await dl.path())!);
  expect(pdf.subarray(0, 8).toString("latin1")).toBe("%PDF-1.4");
  expect(pdf.toString("latin1")).toContain("/Count 2");
  const at = pdf.indexOf("stream\n", pdf.indexOf("/Subtype /Image")) + 7, end = pdf.indexOf("\nendstream", at);
  expect(pdf[at] === 0xff && pdf[at + 1] === 0xd8, "1쪽 그림이 JPEG").toBeTruthy();
  if (shots) writeFileSync(`${shots}/56_모의_성적표_PDF_1쪽.jpg`, pdf.subarray(at, end));
  // 일괄 PDF: 다래 8명 → ZIP 안 PDF 8개
  await page.getByLabel("센터", { exact: true }).selectOption("청라");
  await page.getByRole("button", { name: "일괄 PDF (ZIP)" }).click();
  await expect(page.locator("dialog")).toContainText("청라 학생 8명의 성적표 PDF");
  const [zd] = await Promise.all([page.waitForEvent("download", { timeout: 90_000 }), page.locator("dialog").getByRole("button", { name: "만들기" }).click()]);
  expect(zd.suggestedFilename()).toBe("2028학년도 1차 성적표_청라_8명.zip");
  const z = readFileSync((await zd.path())!);
  const names: string[] = [];
  for (let p = z.indexOf(Buffer.from([0x50, 0x4b, 1, 2])); p >= 0; p = z.indexOf(Buffer.from([0x50, 0x4b, 1, 2]), p + 4)) names.push(z.subarray(p + 46, p + 46 + z.readUInt16LE(p + 28)).toString("utf8"));
  expect(names.length).toBe(8);
  expect(names.every((n) => n.startsWith("가상 11.07 모의고사 [1차] 결과표 [청라] ") && n.endsWith(".pdf"))).toBeTruthy();
  await expect(page.locator("#toasts")).toContainText("8명 성적표를 내려받았습니다");
  // 과거 자료용 센터 보기를 켜면 보존용 기록도 고를 수 있음
  await page.getByLabel("센터", { exact: true }).selectOption("");
  await page.getByRole("checkbox", { name: "과거 자료 보기" }).click();
  await page.getByLabel("학생", { exact: true }).selectOption({ label: "옛응시가 (대치)" });
  await expect(page.locator(".mrp .who .c").first()).toHaveText("대치 센터");
  await page.getByRole("checkbox", { name: "과거 자료 보기" }).click();
});

test("검수 L-4: 문항이 아주 많아(과목당 80) 2쪽이 넘쳐도 잘리지 않음(f3 뒤 내용 줄이기 fz) · 글자·표는 원본과 같음 + 캡처", async ({ page, request }) => {
  test.setTimeout(90_000);
  const id = (await call(request, S.owner, "mockCreate", { school_year: 2028, round: 5, title: "문항 많은 시험" })).id;
  let g = await call(request, S.owner, "mockGet", { id });
  const it = (area: string) => Array.from({ length: 80 }, (_, i) => ({ id: null, no: String(i + 1), area, max: 2 }));
  g = await call(request, S.owner, "mockConfigSave", { id, ver: g.exam.ver, revs: g.exam.revs, school_year: 2028, round: 5, title: g.exam.title, date: "", conv: g.exam.conv, memo: "",
    areas: g.exam.areas, in_mock_total: true, class_session_id: null, items: { math: it("대수"), sci: it("물리") }, cutoffs: [] });
  g = await call(request, S.owner, "mockTakerAdd", { id, student_ids: S.ids.slice(0, 12) });
  for (const t of g.takers) await call(request, S.owner, "mockTakerSave", { id, attempt_id: t.id, ver: t.ver, grade: "중1" });
  g = await call(request, S.owner, "mockGet", { id });
  const cells = g.takers.flatMap((t: J, k: number) => [...g.items.math, ...g.items.sci].map((x: J, j: number) => ({ attempt_id: t.id, item_id: x.id, value: (k + j) % 3, from: null })));
  await call(request, S.owner, "mockPaste", { id, cells });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/weiz/mock/${id}/report`);
  await expect(page.locator(".mrp")).toHaveCount(2);
  await expect(page.locator(".mrp").nth(1)).toHaveClass(/fz/);
  const fit = await page.locator(".mrp").nth(1).evaluate((e) => [e.scrollHeight, e.clientHeight]);
  expect(fit[0], `2쪽 내용 높이 ${fit[0]} ≤ 쪽 높이 ${fit[1]}`).toBeLessThanOrEqual(fit[1] + 1);
  const g2 = await call(request, S.owner, "mockGet", { id });
  const ex = origExam(g2), i = g2.takers.findIndex((t: J) => labelOf(t) === NAMES[0]);
  O.S.avgMode = "default"; O.S.avgSel = [];
  await page.getByLabel("학생", { exact: true }).selectOption({ label: `${NAMES[0]} (송도)` });
  expect(domTokens(await page.locator(".mrp-wrap").innerHTML()), "문항 많은 성적표도 글자·표는 원본과 같음").toEqual(tokens(O.reportHtml(ex, O.calc(ex), i), true));
  if (shots) await page.locator(".mrp").nth(1).screenshot({ path: `${shots}/54c_모의_성적표_2쪽_문항80.png` });
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "PDF로 저장" }).click()]);
  const pdf = readFileSync((await dl.path())!);
  const jpgs: number[] = [];
  for (let p = pdf.indexOf("/Subtype /Image"); p >= 0; p = pdf.indexOf("/Subtype /Image", p + 1)) jpgs.push(pdf.indexOf("stream\n", p) + 7);
  expect(jpgs.length).toBe(2);
  if (shots) writeFileSync(`${shots}/56c_모의_성적표_PDF_2쪽_문항80.jpg`, pdf.subarray(jpgs[1], pdf.indexOf("\nendstream", jpgs[1])));
});

test("성적 추이: 학생 표가 원본과 같음 + 반·센터 평균(머리 탭) + 다른 분 입력 안내 [다시 불러오기] + 캡처", async ({ page, request }) => {
  test.setTimeout(90_000);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "rp-vw@test.kr", "열람선생");
  await page.goto(`/#/weiz/mock/${S.e1}/trend`);
  await expect(page.locator(".mtrend table.mk-tr")).toBeVisible();
  await expect(page.getByLabel("시험", { exact: true })).toHaveCount(0); // 성적 추이는 학년도 전체 — 조건 줄에 시험 칸 없음
  const tr = await call(request, S.owner, "mockTrend", { school_year: 2028 });
  const data = tr.exams.map((g: J) => { const ex = origExam(g); return { round: g.exam.round, ex, k: O.calc(ex) }; });
  for (const n of [NAMES[3], NAMES[23]]) {
    const st = tr.students.find((s: J) => labelOf(s) === n);
    await page.getByLabel("학생", { exact: true }).selectOption({ label: `${n} (${st.center})` });
    const o = O.trendOrig(data, `${n}\u0001${st.center}`);
    expect(tableTokens(await page.locator(".mtrend table.mk-tr").first().evaluate((e) => e.outerHTML)), `${n} 추이 표`).toEqual(tableTokens(o.table));
  }
  await expect(page.locator(".mtrend .trc")).toHaveCount(12);
  await page.getByLabel("학생", { exact: true }).selectOption({ label: `${NAMES[3]} (송도)` });
  await shot(page, "57_모의_성적추이_학생");
  // 반: W1반(앞 10명) 환산 평균 = 그 반 학생만으로 다시 계산한 평균
  await page.getByRole("tab", { name: "반", exact: true }).click();
  await expect(page).toHaveURL(/[?&]m=class/);
  await expect(page.locator(".mtrend thead")).toContainText("W1반");
  const e1 = data[0].ex, w1 = new Set(NAMES.slice(0, 10));
  const sub = calc({ ...e1, students: e1.students.filter((s: J) => w1.has(s.name)) });
  const row1 = page.locator(".mtrend table.mk-tr tbody tr").first();
  await expect(row1.locator("td").nth(3)).toHaveText((Math.round(sub.A.ct! * 10 + 1e-9) / 10).toFixed(1));
  await expect(row1.locator("td").nth(4)).toHaveText(`${sub.N}명`);
  await shot(page, "58_모의_성적추이_반");
  await page.getByRole("tab", { name: "센터", exact: true }).click();
  await expect(page.locator(".mtrend thead")).toContainText("달빛(지역)");
  await expect(page.locator(".mtrend thead")).not.toContainText("대치"); // 과거 자료용 센터는 센터 추이에 없음
  await shot(page, "59_모의_성적추이_센터");
  // 다른 분이 점수를 넣으면 안내만(자동으로 다시 그리지 않음) → [다시 불러오기]
  const g = await call(request, S.owner, "mockGet", { id: S.e2 });
  const t = g.takers[0], it = g.items.math[0];
  await call(request, S.owner, "mockCell", { id: S.e2, attempt_id: t.id, item_id: it.id, value: t.m[0] === 1 ? 2 : 1, from: t.m[0] });
  await expect(page.locator(".mk-fresh")).toContainText("다른 분이 새로 입력한 점수가 있습니다", { timeout: 25_000 });
  await page.locator(".mk-fresh").getByRole("button", { name: "다시 불러오기" }).click();
  await expect(page.locator(".mk-fresh")).toHaveCount(0);
});

test("시험 목록·가져오기: 내보낸 엑셀로 새 차수 가져오기 → 덮어쓰기(바뀐 칸 1) → 만점 초과 파일은 실행 막힘, 입력 계정은 가져오기 없음 + 캡처", async ({ page, request }) => {
  test.setTimeout(120_000);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/weiz/mock/${S.e1}/manage`);
  const row = page.locator("tr", { hasText: "가상 11.07 모의고사" });
  const [dl] = await Promise.all([page.waitForEvent("download"), row.getByRole("button", { name: "입력 양식 내보내기" }).click()]);
  expect(dl.suggestedFilename()).toBe("2028학년도 1차 가상 11.07 모의고사.xlsx");
  const p = parseTool(await readXlsx(new Uint8Array(readFileSync((await dl.path())!))), dl.suggestedFilename());
  const g1 = await call(request, S.owner, "mockGet", { id: S.e1 });
  expect(p.students.length, "보존용 기록은 '과거 자료 보기'를 켰을 때만 들어감").toBe(24);
  expect(p.students.find((s) => s.name === NAMES[5])!.m).toEqual(g1.takers.find((t: J) => labelOf(t) === NAMES[5]).m);
  // 3차로 바꿔 가져오기(새로 추가)
  const dir = mkdtempSync(join(tmpdir(), "whub-imp-"));
  const file = (name: string, round: number, edit?: (rows: J[]) => void) => {
    const rows = p.students.map((s) => ({ ...s, m: [...s.m], s: [...s.s] }));
    edit?.(rows);
    const f = join(dir, name);
    writeFileSync(f, xlsxBytes(toolSheets({ year: 2028, round, title: "가상 12.05 모의고사", items: { math: p.config.math.items, sci: p.config.sci.items }, cutoffs: p.config.cutoffs, rows })));
    return f;
  };
  const input = page.getByLabel("가져올 엑셀 파일");
  await input.setInputFiles(file("3차.xlsx", 3));
  const imp = page.locator(".mk-imp tbody tr", { hasText: "3차.xlsx" });
  await expect(imp).toContainText("새로 추가");
  await expect(imp).toContainText("명부 학생 24명");
  await shot(page, "60_모의_가져오기_미리보기");
  await page.getByRole("button", { name: "가져오기 실행" }).click();
  await page.locator("dialog").getByRole("button", { name: "가져오기" }).click();
  await expect(page.locator("#toasts")).toContainText("1개 파일을 가져왔습니다");
  await expect(imp).toContainText("넣음");
  const e3 = (await call(request, S.owner, "mockList")).rows.find((e: J) => e.round === 3);
  const g3 = await call(request, S.owner, "mockGet", { id: e3.id });
  expect([e3.title, g3.takers.length, g3.items.math.length]).toEqual(["가상 12.05 모의고사", 24, 6]);
  expect(g3.takers.find((t: J) => labelOf(t) === NAMES[7]).s).toEqual(g1.takers.find((t: J) => labelOf(t) === NAMES[7]).s);
  // 덮어쓰기: 한 칸만 바꾼 파일 → 바뀌는 칸 1
  await page.getByRole("button", { name: "목록 비우기" }).click();
  await input.setInputFiles(file("3차 고침.xlsx", 3, (rows) => { rows.find((r) => r.name === NAMES[2])!.m[0] = rows.find((r) => r.name === NAMES[2])!.m[0] === 3 ? 4 : 3; }));
  const imp2 = page.locator(".mk-imp tbody tr", { hasText: "3차 고침.xlsx" });
  await expect(imp2).toContainText("덮어쓰기");
  await expect(imp2).toContainText("바뀌는 칸 1");
  await page.getByRole("button", { name: "가져오기 실행" }).click();
  await page.locator("dialog").getByRole("button", { name: "가져오기" }).click();
  await expect(imp2).toContainText("넣음: 바뀐 칸 1개");
  const log = (await call(request, S.owner, "mockLog", { id: e3.id })).rows;
  expect(log[0].field).toBe("import");
  // 만점 초과가 있는 파일: 미리보기에 목록, 실행 단추 막힘(아무것도 안 넣음)
  await page.getByRole("button", { name: "목록 비우기" }).click();
  await input.setInputFiles(file("4차 넘침.xlsx", 4, (rows) => { rows[0].m[0] = 11; }));
  const imp3 = page.locator(".mk-imp tbody tr", { hasText: "4차 넘침.xlsx" });
  await expect(imp3).toContainText("틀린 점수 칸 1개");
  await expect(imp3).toContainText("만점(10) 초과");
  await expect(page.getByRole("button", { name: "가져오기 실행" })).toBeDisabled();
  await shot(page, "61_모의_가져오기_만점초과");
  expect((await call(request, S.owner, "mockList")).rows.some((e: J) => e.round === 4)).toBeFalsy();
});

test("입력 계정: 시험 목록·내보내기는 보이고 가져오기·삭제는 없음(서버도 거절은 mock_import_test)", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "rp-ed@test.kr", "입력선생");
  await page.goto(`/#/weiz/mock/${S.e1}/manage`);
  await expect(page.locator(".main")).toContainText("시험 목록");
  await expect(page.getByRole("button", { name: "입력 양식 내보내기" }).first()).toBeVisible();
  await expect(page.getByLabel("가져올 엑셀 파일")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "삭제" })).toHaveCount(0);
});
