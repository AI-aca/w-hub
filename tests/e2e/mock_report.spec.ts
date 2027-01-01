// 4-C 화면 시험: 성적 › 모의고사 — 성적표(2쪽 글자·표가 원본과 같음, 평균 칩, 인쇄, PDF, ZIP) · 성적 추이(학생 표가 원본과 같음, 반·센터, 새 입력 안내) ·
// 시험 목록·가져오기(내보낸 엑셀로 새 차수 가져오기 → 덮어쓰기 → 만점 초과 파일은 막힘, 입력 계정은 가져오기 없음).
// 학생 24명(소라 12·다래 8·달빛(지역) 4, 중1 12명 = 학년 평균이 나오는 10명 이상) + 과거 자료용 센터 보존용 기록 2줄. 점수는 씨앗 있는 무작위.
// 원본과의 비교는 같은 자료로 원본 함수(tests/server/wmock/report_original.js)를 Node 에서 돌린 결과와 화면 HTML 을 같은 규칙(mock_tokens.ts)으로 잘라 본다.
import { execFileSync } from "node:child_process";
import { deflateSync } from "node:zlib";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import * as O0 from "../server/wmock/report_original.js";
import { calc, cutGap, f1, pairCalc, upDown } from "../../web/src/shared/core/mock_calc";
import { parseTool, toolSheets } from "../../web/src/areas/scores/tool";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";
import { xlsxBytes } from "../../web/src/shared/core/xlsx";
import { loginAs, prepare, resetDb } from "./fixtures";
import { auditPrint } from "./print_audit";
import { prPhoto } from "./pr_photo";
import { linesOf, sameLines, takeSaved, watchSaved } from "./saved_lines";
import { orgFree, perSubject, reportOff, tableTokens, tokens, trendOff } from "./mock_tokens";
import { API, SIGN, WEB } from "./urls";
import { whubTmp } from "../../tools/tmp.mjs";

// deno-lint-ignore no-explicit-any
const O: any = O0;
// deno-lint-ignore no-explicit-any
type J = any;
test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const PRINT_OUT = `${shots ?? `${import.meta.dirname}/../../test-results/shots`}/print_all`;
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
const labelOf = (t: J) => [t.name, t.tag].filter(Boolean).join(" ");
/** 서버 시험 한 장 → 원본 함수가 받는 시험(이름 = 화면에 보이는 이름) */
const origExam = (g: J) => ({ year: g.exam.school_year, round: g.exam.round,
  config: { title: g.exam.title, math: { areas: g.exam.areas.math, items: g.items.math }, sci: { areas: g.exam.areas.sci, items: g.items.sci }, conv: g.exam.conv, cutoffs: g.cutoffs.map((c: J) => ({ name: c.name, math: c.math, sci: c.sci })) },
  students: g.takers.map((t: J) => ({ name: labelOf(t), center: t.center, grade: t.grade, m: t.m, s: t.s })) });
/** 성적표 대조용: 일부러 다름(총괄 결정 12-22 판단 5) — W-HUB 성적표는 값이 하나도 없는 커트라인 줄을 싣지 않으므로 원본에도 그 줄을 뺀 시험을 준다(값 있는 줄은 그대로 대조) */
const forReport = (ex: J) => ({ ...ex, config: { ...ex.config, cutoffs: ex.config.cutoffs.filter((c: J) => c.math != null || c.sci != null) } });
/** 화면 HTML → 비교 조각(성적표 쪽 맞춤 class g1·g2·f1~f3 은 화면 크기에 따라 붙으므로 뺀다) */
const domTokens = (h: string) => orgFree(tokens(h).map((t) => (t.startsWith("<div.mrp") ? t.replace(/\.(g1|g2|f1|f2|f3|fz)\b/g, "") : t)));
/** 성적표 목록에서 학생 이름을 눌러 보기 창을 연다(창 안 성적표 2쪽까지) */
async function openRp(page: Page, name: string): Promise<void> {
  await page.locator(".mk-rp-list").getByRole("button", { name: `${name} 성적표 보기`, exact: true }).click(); // 이름은 학생 링크, 성적표는 [보기] 칸(항목 117 짜임 글 10)
  await expect(page.locator("dialog.pv .mrp")).toHaveCount(2);
  await expect(page.locator("dialog.pv .mrp .who .v").first()).toHaveText(name);
  await page.waitForFunction(() => !document.querySelector("dialog.pv")?.getAnimations().length); // 여는 움직임 끝(사진용)
}
const closeRp = async (page: Page) => { await page.locator("dialog.pv").getByRole("button", { name: "닫기", exact: true }).click(); await expect(page.locator("dialog.pv")).toHaveCount(0); };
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
  await expect(page.locator(".mk-rp-list tbody tr")).toHaveCount(24);
  const g = await call(request, S.owner, "mockGet", { id: S.e1 });
  const ex = forReport(origExam(g)), k = O.calc(ex);
  O.S.avgMode = "default"; O.S.avgSel = [];
  for (const n of [NAMES[0], NAMES[13], NAMES[23]]) {
    const i = g.takers.findIndex((t: J) => labelOf(t) === n);
    await openRp(page, n);
    expect(domTokens(await page.locator("dialog.pv .mrp-wrap").innerHTML()), `${n} 성적표`).toEqual(reportOff(orgFree(tokens(O.reportHtml(ex, k, i), true)), ex.config));
    await closeRp(page);
  }
  // 중1 학생(10명 이상 학년) 기본값 = 중1 평균 + 중2 평균
  const i0 = g.takers.findIndex((t: J) => labelOf(t) === NAMES[0]);
  await openRp(page, NAMES[0]);
  await shot(page, "53_모의_성적표_1쪽");
  await page.locator("dialog.pv .mrp").nth(1).scrollIntoViewIfNeeded();
  await shot(page, "54_모의_성적표_2쪽");
  if (shots) { await page.locator("dialog.pv .mrp").nth(0).screenshot({ path: `${shots}/53b_모의_성적표_1쪽_전체.png` }); await page.locator("dialog.pv .mrp").nth(1).screenshot({ path: `${shots}/54b_모의_성적표_2쪽_전체.png` }); }
  await closeRp(page);
  await expect(page.locator(".avgbar")).toContainText("기본값: 이 학생(중1)은 중1 평균만 반영합니다.");
  await expect(page.locator(".avgbar label.chip", { hasText: "중2 평균" })).toHaveClass(/off/); // 중2 는 6명(10명 미만) → 끔
  // 평균 직접 고르기: 전체 평균 칩 → 확인 → 고른 평균(중1 + 전체)이 들어감
  await page.locator(".avgbar label.chip", { hasText: "전체 평균" }).locator("input").click();
  await page.locator("dialog").getByRole("button", { name: "직접 고르기" }).click();
  await expect(page.locator(".avgbar")).toContainText("직접 선택:");
  O.S.avgMode = "custom"; O.S.avgSel = ["all", "중1"];
  await openRp(page, NAMES[0]);
  expect(domTokens(await page.locator("dialog.pv .mrp-wrap").innerHTML()), "직접 고른 평균").toEqual(reportOff(orgFree(tokens(O.reportHtml(ex, k, i0), true)), ex.config));
  await closeRp(page);
  O.S.stu = i0;
  expect(tokens(await page.locator(".avgbar").evaluate((e) => e.outerHTML)), "평균 칩").toEqual(tokens(O.avgBarOrig(ex, k)));
  await page.locator(".avgbar label.chip.def input").click();
  await expect(page.locator(".avgbar")).toContainText("기본값: 이 학생(중1)은");
  // 인쇄 모양(보기 창 [인쇄] → 인쇄 전용 자리 #paper-print + 인쇄 매체): 왼쪽 메뉴·목록·창 없이 성적표 2쪽만
  await openRp(page, NAMES[0]);
  await page.evaluate(() => { window.print = () => {}; });
  await page.locator("dialog.pv").getByRole("button", { name: "인쇄", exact: true }).click();
  await expect(page.locator("#paper-print .mrp")).toHaveCount(2);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".side")).toBeHidden();
  await expect(page.locator(".mk-pbar")).toBeHidden();
  await expect(page.locator("dialog.pv")).toBeHidden();
  await expect(page.locator("#paper-print .mrp").first()).toBeVisible();
  await shot(page, "55_모의_성적표_인쇄");
  await auditPrint(page, PRINT_OUT, "A_모의고사_성적표", { allowPages: 2 }); // 인쇄물 점검(A4 미리보기)
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => dispatchEvent(new Event("afterprint")));
  await expect(page.locator("#paper-print")).toHaveCount(0);
  await closeRp(page);
});

test("성적표: PDF로 저장(A4 2쪽) · 일괄 PDF ZIP(고른 센터 전원, 파일 이름) · 보존용 기록은 '과거 자료 보기'일 때만 · 저장한 것의 줄 꺾임 = 화면", async ({ page }) => {
  test.setTimeout(120_000);
  await watchSaved(page);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/weiz/mock/${S.e1}/report`);
  await expect(page.locator(".mk-rp-list tbody tr")).toHaveCount(24);
  await expect(page.locator(".mk-rp-list tbody tr", { hasText: "옛응시가" })).toHaveCount(0);
  await openRp(page, NAMES[1]);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.locator("dialog.pv").getByRole("button", { name: "PDF로 저장" }).click()]);
  expect(dl.suggestedFilename()).toBe(`가상 11.07 모의고사 [1차] 결과표 [송도] ${NAMES[1]}.pdf`);
  // 줄 꺾임: 보기 창의 종이 = PDF 에 담긴 그림 = [이미지로 저장]의 그림
  await page.locator("dialog.pv .pv-pages").evaluate((e: HTMLElement) => e.style.setProperty("zoom", "")); // 보기 창은 종이를 창 폭에 맞춰 키워 보인다 — 저장한 것과는 종이(A4) 크기로 견줌(daily_image.spec.ts 와 같게)
  const inPdf = await takeSaved(page), see = (await linesOf(page, "dialog.pv .mrp")).map((x) => x[0]);
  expect(inPdf.length, "PDF 2쪽").toBe(2);
  expect(inPdf[0].live.map((x) => x[0]), "보기 창 1쪽의 줄 = 저장하는 종이의 줄").toEqual(see);
  await sameLines(page, inPdf, "성적표 PDF");
  await Promise.all([page.waitForEvent("download"), page.locator("dialog.pv").getByRole("button", { name: "이미지로 저장" }).click()]);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __saved: unknown[] }).__saved.length)).toBe(2);
  await sameLines(page, await takeSaved(page), "성적표 그림");
  const pdf = readFileSync((await dl.path())!);
  expect(pdf.subarray(0, 8).toString("latin1")).toBe("%PDF-1.4");
  expect(pdf.toString("latin1")).toContain("/Count 2");
  const at = pdf.indexOf("stream\n", pdf.indexOf("/Subtype /Image")) + 7, end = pdf.indexOf("\nendstream", at);
  expect(pdf[at] === 0xff && pdf[at + 1] === 0xd8, "1쪽 그림이 JPEG").toBeTruthy();
  if (shots) writeFileSync(`${shots}/56_모의_성적표_PDF_1쪽.jpg`, pdf.subarray(at, end));
  await closeRp(page);
  // 일괄 PDF: 다래 8명 → ZIP 안 PDF 8개
  await page.getByLabel("센터", { exact: true }).selectOption("청라");
  await page.getByRole("button", { name: "모두 PDF로 받기" }).click();
  await expect(page.locator("dialog")).toContainText("청라 학생 8명의 성적표 PDF");
  const [zd] = await Promise.all([page.waitForEvent("download", { timeout: 90_000 }), page.locator("dialog").getByRole("button", { name: "만들기" }).click()]);
  expect(zd.suggestedFilename()).toBe("2028학년도 1차 성적표_청라_8명.zip");
  const z = readFileSync((await zd.path())!);
  const names: string[] = [];
  for (let p = z.indexOf(Buffer.from([0x50, 0x4b, 1, 2])); p >= 0; p = z.indexOf(Buffer.from([0x50, 0x4b, 1, 2]), p + 4)) names.push(z.subarray(p + 46, p + 46 + z.readUInt16LE(p + 28)).toString("utf8"));
  expect(names.length).toBe(8);
  expect(names.every((n) => n.startsWith("가상 11.07 모의고사 [1차] 결과표 [청라] ") && n.endsWith(".pdf"))).toBeTruthy();
  await expect(page.locator("#toasts")).toContainText("8명 성적표를 내려받았습니다");
  // 만드는 중에 닫으면 '만들기를 멈출까요?'(항목 117 leave 꼭 받기 — 총괄 결정): [계속 만들기]면 그대로 · [멈추고 닫기]면 멈추고 내려받지 않음
  await page.getByLabel("센터", { exact: true }).selectOption("");
  await page.getByRole("button", { name: "모두 PDF로 받기" }).click();
  let got = 0;
  page.on("download", () => { got++; });
  await page.locator("dialog").getByRole("button", { name: "만들기" }).click();
  const prog = page.getByRole("dialog", { name: "성적표 만드는 중" });
  await expect(prog).toBeVisible();
  await page.keyboard.press("Escape");
  const stopAsk = page.getByRole("dialog", { name: "닫을까요?" });
  await expect(stopAsk).toContainText("만들기를 멈출까요?");
  await stopAsk.getByRole("button", { name: "계속 만들기", exact: true }).click();
  await expect(prog, "[계속 만들기]면 진행 창 그대로").toBeVisible();
  await page.keyboard.press("Escape");
  await stopAsk.getByRole("button", { name: "멈추고 닫기", exact: true }).click();
  await expect(prog).toHaveCount(0);
  await expect(page.locator("#toasts")).toContainText("성적표 만들기를 멈췄습니다");
  await page.waitForTimeout(1500);
  expect(got, "멈추면 내려받지 않음").toBe(0);
  // 과거 자료용 센터 보기를 켜면 보존용 기록도 고를 수 있음
  await page.getByLabel("센터", { exact: true }).selectOption("");
  await page.getByRole("checkbox", { name: "과거 자료 보기" }).click();
  await page.locator(".mk-rp-list").getByRole("button", { name: "옛응시가 성적표 보기", exact: true }).click();
  await expect(page.locator("dialog.pv .mrp .who .c").first()).toHaveText("대치 센터");
  await closeRp(page);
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
  await openRp(page, NAMES[0]);
  await expect(page.locator("dialog.pv .mrp").nth(1)).toHaveClass(/fz/);
  const fit = await page.locator("dialog.pv .mrp").nth(1).evaluate((e) => [e.scrollHeight, e.clientHeight]);
  expect(fit[0], `2쪽 내용 높이 ${fit[0]} ≤ 쪽 높이 ${fit[1]}`).toBeLessThanOrEqual(fit[1] + 1);
  const g2 = await call(request, S.owner, "mockGet", { id });
  const ex = forReport(origExam(g2)), i = g2.takers.findIndex((t: J) => labelOf(t) === NAMES[0]);
  O.S.avgMode = "default"; O.S.avgSel = [];
  expect(domTokens(await page.locator("dialog.pv .mrp-wrap").innerHTML()), "문항 많은 성적표도 글자·표는 원본과 같음").toEqual(reportOff(orgFree(tokens(O.reportHtml(ex, O.calc(ex), i), true)), ex.config));
  if (shots) await page.locator("dialog.pv .mrp").nth(1).screenshot({ path: `${shots}/54c_모의_성적표_2쪽_문항80.png` });
  const [dl] = await Promise.all([page.waitForEvent("download"), page.locator("dialog.pv").getByRole("button", { name: "PDF로 저장" }).click()]);
  const pdf = readFileSync((await dl.path())!);
  const jpgs: number[] = [];
  for (let p = pdf.indexOf("/Subtype /Image"); p >= 0; p = pdf.indexOf("/Subtype /Image", p + 1)) jpgs.push(pdf.indexOf("stream\n", p) + 7);
  expect(jpgs.length).toBe(2);
  if (shots) writeFileSync(`${shots}/56c_모의_성적표_PDF_2쪽_문항80.jpg`, pdf.subarray(jpgs[1], pdf.indexOf("\nendstream", jpgs[1])));
  // 인쇄물 점검: 문항 80 개 성적표도 인쇄 2쪽 안(잘림 · 넘침 없음)
  await page.evaluate(() => { window.print = () => {}; });
  await page.locator("dialog.pv").getByRole("button", { name: "인쇄", exact: true }).click();
  await auditPrint(page, PRINT_OUT, "A_모의고사_성적표_문항80", { allowPages: 2 });
  await page.evaluate(() => dispatchEvent(new Event("afterprint")));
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
  const data = tr.exams.map((g: J) => { const ex = origExam(g); return { round: g.exam.round, ex, k: perSubject(O.calc(ex)) }; });
  for (const n of [NAMES[3], NAMES[23]]) {
    const st = tr.students.find((s: J) => labelOf(s) === n);
    await page.getByLabel("학생", { exact: true }).selectOption({ label: `${n} (${st.center})` });
    const o = O.trendOrig(data, `${n}\u0001${st.center}`);
    expect(tableTokens(await page.locator(".mtrend table.mk-tr").first().evaluate((e) => e.outerHTML)), `${n} 추이 표`).toEqual(trendOff(tableTokens(o.table), data.filter((d: J) => d.ex.students.some((s: J) => s.name === n && s.center === st.center)).map((d: J) => d.ex.config)));
  }
  // 회차가 셋보다 적으면 그래프 없이 표와 안내 한 줄(내신 추이와 같은 규칙 — 원장님 결정 12-22 8번): 1회 · 2회 학생은 표만, 3회 학생은 그래프
  const rowsOf = (n: string) => data.filter((d: J) => d.ex.students.some((s: J) => s.name === n)).length;
  expect([rowsOf(NAMES[23]), rowsOf(NAMES[3]), rowsOf(NAMES[0])], "가상 자료의 회차 수").toEqual([1, 2, 3]);
  const pickStu = async (n: string) => page.getByLabel("학생", { exact: true }).selectOption({ label: `${n} (${tr.students.find((s: J) => labelOf(s) === n).center})` });
  for (const [n, k] of [[NAMES[23], 1], [NAMES[3], 2]] as const) {
    await pickStu(n);
    await expect(page.getByTestId("mk-few")).toHaveText(`회차가 3개 이상이면 그래프가 함께 나옵니다(지금 ${k}회).`);
    await expect(page.locator(".mtrend .trc")).toHaveCount(0);
  }
  await pickStu(NAMES[0]);
  await expect(page.locator(".mtrend .trc")).toHaveCount(12);
  await expect(page.getByTestId("mk-few")).toHaveCount(0);
  await shot(page, "57_모의_성적추이_학생");
  // 반: W1반(앞 10명) 환산 평균 = 그 반 학생만으로 다시 계산한 평균
  await page.getByRole("tab", { name: "반", exact: true }).click();
  await expect(page).toHaveURL(/[?&]m=class/);
  await expect(page.locator(".mtrend thead")).toContainText("W1반");
  const e1 = data[0].ex, w1 = new Set(NAMES.slice(0, 10));
  const sub = calc({ ...e1, students: e1.students.filter((s: J) => w1.has(s.name)) });
  const row1 = page.locator(".mtrend table.mk-tr tbody tr").first();
  await expect(row1.locator("td").nth(3)).toHaveText((Math.round(sub.A.ct! * 10 + 1e-9) / 10).toFixed(1));
  await expect(row1.locator("td").nth(4)).toHaveText(`${sub.cols.tot.n}명`);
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

/** 화면 state.ts toCalc 와 같은 모양(시험 한 장 → 계산 입력) */
const toCalc = (g: J) => ({ config: { math: { areas: g.exam.areas.math, items: g.items.math }, sci: { areas: g.exam.areas.sci, items: g.items.sci }, conv: g.exam.conv,
  cutoffs: g.cutoffs.map((c: J) => ({ name: c.name, math: c.math, sci: c.sci })) }, students: g.takers.map((t: J) => ({ name: `#${t.id}`, center: t.center, grade: t.grade, m: t.m, s: t.s })) });
// 두 시험 합산 · 비교(종합성적 머리 탭, 총괄 결정 msg_401469450000): 견줄 시험 기본 = 바로 앞 차수 · 합계 석차·합계·변화·컷 대비가 계산 파일(pairCalc)과 같음 · 센터를 골라도 석차는 그대로
test("종합성적 › 두 시험 합산 · 비교: 1차 + 2차 합계 석차 · 변화 · 컷 대비가 계산 파일과 같음 · 한 시험만 본 학생·보존용 기록은 빠짐 + 캡처", async ({ page, request }) => {
  test.setTimeout(90_000);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "rp-vw@test.kr", "열람선생");
  await page.goto(`/#/weiz/mock/${S.e2}/total`);
  await expect(page.locator("table[aria-label=\"종합성적\"]")).toBeVisible();
  await page.getByRole("tab", { name: "두 시험 합산 · 비교", exact: true }).click();
  await expect(page).toHaveURL(/[?&]w=sum/);
  const tb = page.locator("table[aria-label=\"두 시험 합산 · 비교\"]");
  await expect(tb).toBeVisible();
  await expect(page.getByLabel("함께 볼 시험", { exact: true })).toHaveValue(String(S.e1)); // 바로 앞 차수
  const tr = await call(request, S.owner, "mockTrend", { school_year: 2028 });
  const [a, b] = [S.e1, S.e2].map((id: number) => tr.exams.find((g: J) => g.exam.id === id));
  const k = pairCalc(calc(toCalc(a)), calc(toCalc(b)), a.takers.map((t: J) => t.student_id), b.takers.map((t: J) => t.student_id));
  expect(k.N, "두 시험 다 본 학생(2차는 18명, 한 과목도 안 본 학생 빼고)").toBeGreaterThan(10);
  await expect(tb.locator("tbody tr")).toHaveCount(k.N);
  await expect(tb.locator("thead")).toContainText("1차 (앞)");
  await expect(tb.locator("thead")).toContainText("2차 (뒤)");
  await expect(tb.locator("thead tr.mx th").first()).toHaveText("만점");
  await expect(tb.locator("thead tr.mx th").nth(11), "합계 칸 아래 만점").toHaveText(String(Math.round(k.max * 10) / 10));
  expect(k.cuts.map((c) => c.name), "두 시험에 다 값이 있는 컷 둘").toEqual(["서울, 경기, KSA", "인천, 대구, 대전"]);
  for (const [n, r] of k.rows.slice(0, 5).entries()) {
    const cells = tb.locator("tbody tr").nth(n).locator("td");
    const t = b.takers[r.ib];
    await expect(cells.nth(0)).toHaveText(String(r.rk));
    await expect(cells.nth(1)).toHaveText(labelOf(t));
    await expect(cells.nth(7)).toHaveText(f1(r.a));
    await expect(cells.nth(10)).toHaveText(f1(r.b));
    await expect(cells.nth(11)).toHaveText(f1(r.sum));
    await expect(cells.nth(12)).toHaveText(r.diff == null ? "-" : upDown(r.diff)); // 두 시험의 환산 만점이 다르면 '-'
    await expect(cells.nth(13)).toHaveText(cutGap(r.avg - k.cuts[0].tot));
  }
  await expect(page.locator(".kpis")).toContainText(`${k.N}명`);
  await expect(page.locator(".kpis .kpi").filter({ hasText: "오른 학생" })).toContainText(k.even ? `${k.up}명` : "-");
  await expect(page.locator(".kpis .kpi").filter({ hasText: "내린 학생" })).toContainText(k.even ? `${k.down}명` : "-");
  await expect(page.locator(".content")).toContainText(`1차만 ${k.onlyA}명`);
  await expect(tb).not.toContainText("옛응시"); // 보존용 기록(명부 학생 아님)은 잇지 못해 빠짐
  await shot(page, "56a_모의_시험둘합계");
  // 센터를 고르면 그 센터 줄만, 석차는 전체 기준 그대로
  const cen = b.takers[k.rows[k.rows.length - 1].ib].center, inCen = k.rows.filter((r) => b.takers[r.ib].center === cen); // 꼴찌 학생의 센터(첫 줄 석차가 1이 아닐 수 있게)
  await page.getByLabel("센터", { exact: true }).selectOption(cen);
  await expect(tb.locator("tbody tr")).toHaveCount(inCen.length);
  await expect(tb.locator("tbody tr").first().locator("td").first()).toHaveText(String(inCen[0].rk));
  await page.getByLabel("센터", { exact: true }).selectOption("");
  // 이 시험 탭으로 돌아오면 종합성적 그대로
  await page.getByRole("tab", { name: "이 시험", exact: true }).click();
  await expect(page.locator("table[aria-label=\"종합성적\"]")).toBeVisible();
  await expect(page).not.toHaveURL(/[?&]w=sum/);
});

// 원장 계정 1707 · 1440 · 390 사진(총괄 msg_51e70bd50811 · 390 은 msg_4d54a2e12db3): 견줄 시험은 탭 줄 오른쪽 끝(390 은 탭 아래 줄), 숫자 카드 값은 한 줄(넓은 폭)
test("종합성적 › 두 시험 합산 · 비교: 원장 1707 · 1440 · 390 — 견줄 시험은 탭 줄 오른쪽 끝 · 숫자 카드 값 한 줄 + 캡처", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  for (const w of [1707, 1440, 390]) {
    await page.setViewportSize({ width: w, height: w < 768 ? 844 : 1000 });
    await page.goto(`/#/weiz/mock/${S.e2}/total?w=sum`);
    await expect(page.locator("table[aria-label=\"두 시험 합산 · 비교\"]")).toBeVisible();
    await expect(page.locator(".head .tabend").getByLabel("함께 볼 시험", { exact: true })).toBeVisible();
    if (w >= 768) for (const v of await page.locator(".kpis .kpi .v").all()) expect((await v.boundingBox())!.height, `숫자 카드 값 한 줄(${w})`).toBeLessThan(60);
    await shot(page, `56b_모의_시험둘합계_원장_${w}`);
  }
  await page.setViewportSize({ width: 1360, height: 860 });
});

test("시험 목록·가져오기: 내보낸 엑셀로 새 차수 가져오기 → 덮어쓰기(바뀐 칸 1) → 음수가 있는 파일은 실행 막힘(만점 넘는 점수는 만점으로 맞춘다고 알림), 입력 계정은 가져오기 없음 + 캡처", async ({ page, request }) => {
  test.setTimeout(120_000);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/weiz/mock/${S.e1}/manage`);
  const row = page.locator("tr", { hasText: "가상 11.07 모의고사" });
  const [dl] = await Promise.all([page.waitForEvent("download"), row.getByRole("button", { name: "점수 엑셀 받기" }).click()]);
  expect(dl.suggestedFilename()).toBe("2028학년도 1차 가상 11.07 모의고사.xlsx");
  const p = parseTool(await readXlsx(new Uint8Array(readFileSync((await dl.path())!))), dl.suggestedFilename());
  const g1 = await call(request, S.owner, "mockGet", { id: S.e1 });
  expect(p.students.length, "보존용 기록은 '과거 자료 보기'를 켰을 때만 들어감").toBe(24);
  expect(p.students.find((s) => s.name === NAMES[5])!.m).toEqual(g1.takers.find((t: J) => labelOf(t) === NAMES[5]).m);
  // 3차로 바꿔 가져오기(새로 추가)
  const dir = whubTmp("imp"); // 임시 자리 공용 규칙(tools/tmp.mjs)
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
  // 덮어쓰기: 한 칸만 바꾼 파일 → 바뀌는 점수 1
  await page.getByRole("button", { name: "목록 비우기" }).click();
  await input.setInputFiles(file("3차 고침.xlsx", 3, (rows) => { rows.find((r) => r.name === NAMES[2])!.m[0] = rows.find((r) => r.name === NAMES[2])!.m[0] === 3 ? 4 : 3; }));
  const imp2 = page.locator(".mk-imp tbody tr", { hasText: "3차 고침.xlsx" });
  await expect(imp2).toContainText("덮어쓰기");
  await expect(imp2).toContainText("바뀌는 점수 1");
  await page.getByRole("button", { name: "가져오기 실행" }).click();
  await page.locator("dialog").getByRole("button", { name: "가져오기" }).click();
  await expect(imp2).toContainText("넣음: 바뀐 칸 1개");
  const log = (await call(request, S.owner, "mockLog", { id: e3.id })).rows;
  expect(log[0].field).toBe("import");
  // 음수가 있는 파일: 미리보기에 목록, 실행 단추 막힘(아무것도 안 넣음). 만점 넘는 점수는 막지 않고 몇 개를 만점으로 맞추는지 알린다(옛 사이트와 같음)
  await page.getByRole("button", { name: "목록 비우기" }).click();
  await input.setInputFiles(file("4차 음수.xlsx", 4, (rows) => { rows[0].m[0] = -1; rows[1].m[0] = 11; }));
  const imp3 = page.locator(".mk-imp tbody tr", { hasText: "4차 음수.xlsx" });
  await expect(imp3).toContainText("틀린 점수 칸 1개");
  await expect(imp3).toContainText("음수입니다");
  await expect(imp3).toContainText("문항 만점을 넘는 점수 1개는 문항 만점으로 맞춰 가져옵니다.");
  await expect(imp3.locator(".chip.bad")).toHaveText("가져올 수 없음"); // 그림 글자(✕) 대신 글(원장님 12-18)
  await expect(imp3).not.toContainText("✕");
  await expect(page.getByRole("button", { name: "가져오기 실행" })).toBeDisabled();
  await shot(page, "61_모의_가져오기_막힘");
  await page.setViewportSize({ width: 1280, height: 800 }); // 사진 크기로 먼저 줄인 뒤 그 줄을 가운데로(줄이면 자리가 밀려 사진에 안 찍힘)
  await imp3.evaluate((e) => e.scrollIntoView({ block: "center" }));
  await prPhoto(page, 910, "mock-import-blocked", 1280);
  expect((await call(request, S.owner, "mockList")).rows.some((e: J) => e.round === 4)).toBeFalsy();
});

test("입력 계정: 시험 목록·내보내기는 보이고 가져오기·삭제는 없음(서버도 거절은 mock_import_test)", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "rp-ed@test.kr", "입력선생");
  await page.goto(`/#/weiz/mock/${S.e1}/manage`);
  await expect(page.locator(".main")).toContainText("시험 목록");
  await expect(page.getByRole("button", { name: "점수 엑셀 받기" }).first()).toBeVisible();
  await expect(page.getByLabel("가져올 엑셀 파일")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "삭제" })).toHaveCount(0);
});

// ── 출력물 보기 창(덧붙임 8-2, 화면_기준 4-8) ─────────────────────────────────────────
const pvPos = (page: Page) => page.locator("dialog.pv .pv-pos");
const pvName = (page: Page) => page.locator("dialog.pv .mrp .who .v").first();

test("보기 창: 앞·뒤 = 목록 차례·거른 그대로(끝에서 못 누름·n번째) · ← → Esc · 주소(열기 = 기록 하나 · 뒤로 = 닫기 · 새로 고침·공유 = 같은 창) · 닫으면 같은 줄", async ({ page, context }) => {
  test.setTimeout(90_000);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/weiz/mock/${S.e1}/report`);
  await page.getByLabel("센터", { exact: true }).selectOption({ index: 2 }); // 센터 하나로 거름(목록 차례·거른 그대로 옮겨야 함)
  const rows = page.locator(".mk-rp-list tbody tr");
  const n = await rows.count();
  expect(n).toBeGreaterThan(2);
  const names = (await rows.locator("td:nth-child(2)").allTextContents()).map((x) => x.trim());
  await rows.nth(1).getByRole("button", { name: `${names[1]} 성적표 보기`, exact: true }).click();
  await expect(pvName(page)).toHaveText(names[1]);
  await expect(pvPos(page)).toHaveText(`2번째 / 모두 ${n}명`);
  await expect(page).toHaveURL(/[?&]o=1(&|$)/);
  const dlg = page.locator("dialog.pv");
  await page.keyboard.press("ArrowLeft");
  await expect(pvName(page)).toHaveText(names[0]);
  await expect(dlg.getByRole("button", { name: "◀ 앞 학생" })).toBeDisabled();
  await page.keyboard.press("ArrowLeft"); // 끝에서는 그대로
  await expect(pvPos(page)).toHaveText(`1번째 / 모두 ${n}명`);
  for (let i = 1; i < n; i++) await dlg.getByRole("button", { name: "다음 학생 ▶" }).click();
  await expect(pvName(page)).toHaveText(names[n - 1]);
  await expect(pvPos(page)).toHaveText(`${n}번째 / 모두 ${n}명`);
  await expect(dlg.getByRole("button", { name: "다음 학생 ▶" })).toBeDisabled();
  await page.keyboard.press("ArrowLeft");
  await expect(pvName(page)).toHaveText(names[n - 2]);
  if (shots) await shot(page, "pv01_보기창_1440_앞뒤");
  // 새로 고침 = 같은 창(같은 학생)
  await page.reload();
  await expect(pvName(page)).toHaveText(names[n - 2]);
  await expect(pvPos(page)).toHaveText(`${n - 1}번째 / 모두 ${n}명`);
  // 주소 공유 = 새 창에서도 같은 창(같은 계정)
  const url = page.url();
  // 새 창도 다른 창과 같이 준비한다(prepare: 구글 로그인 스크립트·글꼴 CDN 을 시험 안에서 대신 줌 — 밖 인터넷에 기대지 않게, 화면 오류는 기록에).
  //   새 창은 앱을 처음부터 다시 띄운다. 이 PC 에서 처음 띄우기가 가끔 10초쯤 멈춘 것을 쟀다(20번 중 4번, 항목 117 흔들림 보고) — 그래서 창 안 성적표 2쪽이
  //   그려질 때까지 30초까지 기다리고(그 모양이 되면 바로 넘어감 — 고정 시간 기다림 아님), 이름 단언은 그대로 한다.
  const p2 = await context.newPage();
  await prepare(p2);
  await p2.goto(url);
  await expect(p2.locator("dialog.pv .mrp"), "공유 주소로 연 새 창도 보기 창(성적표 2쪽)").toHaveCount(2, { timeout: 30_000 });
  await expect(p2.locator("dialog.pv .mrp .who .v").first()).toHaveText(names[n - 2]);
  await p2.close();
  // 뒤로 가기 = 닫기(주소에서 o 가 빠짐) · 목록은 마지막에 본 학생 줄
  await page.locator(".mk-rp-list").getByRole("button", { name: `${names[0]} 성적표 보기`, exact: true }).count(); // 목록이 그려져 있음(창 뒤)
  await page.keyboard.press("Escape");
  await expect(dlg).toHaveCount(0);
  await expect(page).not.toHaveURL(/[?&]o=1/);
  await expect(page.locator(".mk-rp-list tr.pick")).toContainText(names[n - 2]);
  await expect(page.locator(".mk-rp-list tr.pick button.pv-open")).toBeFocused();
  await page.locator(".mk-rp-list").getByRole("button", { name: `${names[0]} 성적표 보기`, exact: true }).click();
  await expect(pvName(page)).toHaveText(names[0]);
  await page.goBack();
  await expect(dlg).toHaveCount(0);
  await expect(page).not.toHaveURL(/[?&]o=1/);
  await expect(page.locator(".mk-rp-list tbody tr")).toHaveCount(n); // 거른 목록 그대로
  // 390: 창이 화면 가득, 종이는 폭에 맞춰 줄임
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator(".mk-rp-list button.pv-open").first().click();
  await expect.poll(async () => (await page.locator("dialog.pv .mrp").first().boundingBox())?.width ?? 999).toBeLessThanOrEqual(390);
  await page.waitForFunction(() => !document.querySelector("dialog.pv")?.getAnimations().length);
  if (shots) await shot(page, "pv02_보기창_390");
  // 화면 검수 낮음 4: [글자 크게] = 원래 크기(794)로 보고 창 안에서 옆으로 밀어 읽음 · 페이지는 옆으로 밀리지 않음 · 다시 누르면 폭에 맞춤
  const zoom = page.locator("dialog.pv").getByRole("button", { name: "글자 크게" });
  await zoom.click();
  await expect.poll(async () => Math.round((await page.locator("dialog.pv .mrp").first().boundingBox())?.width ?? 0)).toBe(794);
  expect(await page.locator("dialog.pv .pv-db").evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  if (shots) await shot(page, "pv02b_보기창_390_글자크게");
  await page.locator("dialog.pv").getByRole("button", { name: "폭에 맞추기" }).click();
  await expect.poll(async () => (await page.locator("dialog.pv .mrp").first().boundingBox())?.width ?? 999).toBeLessThanOrEqual(390);
  await page.locator("dialog.pv").getByRole("button", { name: "다음 학생 ▶" }).click();
  await expect(pvName(page)).toHaveText(names[1]);
  if (shots) await shot(page, "pv03_보기창_390_뒤학생");
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("보기 창: 늦게 온 옛 응답은 지금 학생을 덮지 않음 · 새 종이가 올 때까지 옛 종이를 그대로(깜빡임 없음)", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  // 보기 창 부품을 직접 연다: 학생 '나'는 0.9초 늦게, '다'는 바로 오게
  // (글로 넘긴다 — 시험 파일 변환이 import() 를 바꾸지 않게)
  await page.evaluate(`(async () => {
    const m = await import("/src/shared/ui/paper_viewer.ts");
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const list = [{ key: "a", label: "가" }, { key: "b", label: "나" }, { key: "c", label: "다" }];
    m.openViewer({ title: "시험 창", list: () => list, load: async (k) => { await wait(k === "b" ? 900 : 30); return "종이 " + k; },
      print: () => {}, pdf: () => {}, moved: () => {}, onClose: () => {} }, "a");
  })()`);
  const pages = page.locator("dialog.pv .pv-pages");
  await expect(pages).toHaveText("종이 a");
  await page.keyboard.press("ArrowRight"); // 나(느림)
  await expect(page.locator("dialog.pv .pv-pos")).toHaveText("2번째 / 모두 3명");
  await expect(pages).toHaveText("종이 a"); // 새 종이가 오기 전에는 옛 종이 그대로
  await expect(pages).toHaveClass(/stale/);
  await page.keyboard.press("ArrowRight"); // 다(빠름)
  await expect(pages).toHaveText("종이 c");
  await page.waitForTimeout(1200); // 나의 늦은 응답이 온 뒤에도
  await expect(pages).toHaveText("종이 c");
  await expect(page.locator("dialog.pv .pv-pos")).toHaveText("3번째 / 모두 3명");
  await expect(pages).not.toHaveClass(/stale/);
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog.pv")).toHaveCount(0);
});

test("고른 학생 인쇄: 체크한 학생만 · 학생마다 새 쪽(성적표 2쪽씩) · 흑백 그래프(막대마다 값·범례 차례) + 캡처", async ({ page }) => {
  test.setTimeout(90_000);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/weiz/mock/${S.e1}/report`);
  const rows = page.locator(".mk-rp-list tbody tr");
  await expect(rows).toHaveCount(24);
  await expect(page.getByRole("button", { name: /^고른 학생 인쇄/ })).toBeDisabled();
  for (const i of [0, 3, 5]) await rows.nth(i).locator("input[type=checkbox]").check();
  await expect(page.getByRole("button", { name: "고른 학생 인쇄 (3명)" })).toBeEnabled();
  await page.evaluate(() => { window.print = () => {}; });
  await page.getByRole("button", { name: "고른 학생 인쇄 (3명)" }).click();
  await expect(page.locator("#paper-print .mrp")).toHaveCount(6);
  await expect(page, "인쇄 창 PDF 파일 이름 = 시험·학생 수(둘러보기 12-17)").toHaveTitle(/ 결과표 3명$/);
  // 흑백: 인쇄 종이 그래프를 흑백으로 찍어 막대 값·범례 차례로 갈래가 갈리는지 눈으로(사진)
  if (shots) {
    await page.locator("#paper-print").evaluate((e) => { e.style.cssText = "position:absolute;left:0;top:0;z-index:9999;filter:grayscale(1);background:#fff"; });
    await page.locator("#paper-print .mrp .chartbox").first().screenshot({ path: `${shots}/pv05_그래프_흑백.png` });
    await page.locator("#paper-print").evaluate((e) => { e.style.filter = ""; });
    await page.locator("#paper-print .mrp .chartbox").first().screenshot({ path: `${shots}/pv05b_그래프_색.png` });
    await page.locator("#paper-print").evaluate((e) => { e.style.cssText = ""; });
  }
  await page.emulateMedia({ media: "print" });
  const breaks = await page.locator("#paper-print .mrp").evaluateAll((l) => l.map((e) => getComputedStyle(e).breakAfter));
  expect(breaks).toEqual(["page", "page", "page", "page", "page", "auto"]);
  const pdf = await page.pdf({ preferCSSPageSize: true, path: shots ? `${shots}/pv04_고른학생_3명_인쇄.pdf` : undefined }); // 인쇄가 끝나면(afterprint) 인쇄 자리는 치워진다
  expect((pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length).toBe(6);
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => { if (document.getElementById("paper-print")) dispatchEvent(new Event("afterprint")); });
  await expect(page.locator("#paper-print")).toHaveCount(0);
});

/** 시험 안에서 만든 뜻 없는 모양 PNG(줄무늬, 기본 가로로 긴 5:1) — 실제 로고 파일은 쓰지 않는다 */
function fakeLogo(w = 600, h = 120): string {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t: string, d: Buffer) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set((x >> 5) % 2 ? [30, 60, 120, 255] : [220, 170, 40, 255], y * (w * 4 + 1) + 1 + x * 4);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]).toString("base64");
}

test("로고(덧붙임 8-3): 출력물 머리·사용 안내 창 머리 = 그 작업공간 출력물 로고(있을 때) · 지우면 원래대로 + 캡처", async ({ page, request }) => {
  test.setTimeout(90_000);
  const b64 = fakeLogo();
  await call(request, S.owner, "brandSave", { slot: "doc", data: b64 });
  try {
    await prepare(page);
    await page.goto("/");
    await loginAs(page, "owner@test.kr", "원장");
    await page.goto(`/#/weiz/mock/${S.e1}/report`);
    await page.locator(".mk-rp-list button.pv-open").first().click();
    const img = page.locator("dialog.pv .mrp .hd img").first();
    await expect(img).toHaveAttribute("src", `data:image/png;base64,${b64}`);
    await page.waitForFunction(() => !document.querySelector("dialog.pv")?.getAnimations().length);
    if (shots) await page.locator("dialog.pv .mrp .hd").first().screenshot({ path: `${shots}/pv06_출력물머리_로고있음.png` });
    await page.locator("dialog.pv").getByRole("button", { name: "닫기", exact: true }).click();
    await page.locator("header.top").getByRole("button", { name: "사용 안내" }).click(); // 사용 안내 창(공용 큰 창 = 머리에 로고)
    await expect(page.locator("dialog[open] .dh img.dlg-logo")).toHaveAttribute("src", `data:image/png;base64,${b64}`);
    if (shots) await page.locator("dialog[open] .dh").screenshot({ path: `${shots}/pv07_사용안내_로고있음.png` });
    await page.keyboard.press("Escape");
  } finally {
    await call(request, S.owner, "brandClear", { slot: "doc" });
  }
  await page.reload();
  await page.locator(".mk-rp-list button.pv-open").first().click();
  // 로고가 없으면 코드 안 그림이 아니라 글자 표시(W 상자) — 읽기 이름은 작업공간 이름(서버 값)
  await expect(page.locator("dialog.pv .mrp .hd img")).toHaveCount(0);
  const mark = page.locator("dialog.pv .mrp .hd .wmark").first();
  await expect(mark).toHaveText("W");
  expect(await mark.getAttribute("aria-label")).toBeTruthy();
  if (shots) await page.locator("dialog.pv .mrp .hd").first().screenshot({ path: `${shots}/pv08_출력물머리_로고없음.png` });
  await page.locator("dialog.pv").getByRole("button", { name: "닫기", exact: true }).click();
  await page.locator("header.top").getByRole("button", { name: "사용 안내" }).click(); // 사용 안내 창(공용 큰 창 = 머리에 로고)
  await expect(page.locator("dialog[open] .dh img.dlg-logo")).toHaveCount(0);
  await page.keyboard.press("Escape");
});

// 화면 검수(Rv158Sc7) 중간 1: 아주 넓은 로고(40:1)가 머리 그림을 2160px 로 키워 제목이 종이 밖으로 밀리던 것 → 모든 출력물 같은 상한(print.css --p-logo-*)
test("로고 크기 상한: 아주 넓은 것(40:1)·아주 높은 것(1:40)·없음 — 머리 그림은 220px 안, 제목은 종이 안", async ({ page, request }) => {
  test.setTimeout(90_000);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  const head = async () => page.evaluate(() => {
    const p = document.querySelector("dialog.pv .mrp")!.getBoundingClientRect(), t = document.querySelector("dialog.pv .mrp .hd .tt")!.getBoundingClientRect();
    const i = document.querySelector("dialog.pv .mrp .hd img, dialog.pv .mrp .hd .wmark")!.getBoundingClientRect();
    const z = Number(document.querySelector<HTMLElement>("dialog.pv .pv-pages")!.style.getPropertyValue("zoom")) || 1; // 보기 창은 종이를 키워 보인다 — 상한은 종이(A4) 크기로 잰다
    return { iw: Math.round(i.width / z), ih: Math.round(i.height / z), title_in: t.right <= p.right + 0.5 && t.left >= p.left - 0.5 && t.width > 100 };
  });
  for (const [name, w, h] of [["넓은", 2000, 50], ["높은", 40, 1600], ["없음", 0, 0]] as const) {
    if (w) await call(request, S.owner, "brandSave", { slot: "doc", data: fakeLogo(w, h) });
    try {
      await page.goto(`/#/weiz/mock/${S.e1}/report`);
      await page.reload();
      await page.locator(".mk-rp-list button.pv-open").first().click();
      await expect(page.locator("dialog.pv .mrp .hd").first()).toBeVisible();
      await page.waitForFunction(() => !document.querySelector("dialog.pv")?.getAnimations().length);
      const m = await head();
      expect(m.iw, `${name}: 머리 그림 폭`).toBeLessThanOrEqual(220);
      expect(m.ih, `${name}: 머리 그림 높이`).toBeLessThanOrEqual(54);
      expect(m.title_in, `${name}: 제목이 종이 안(${JSON.stringify(m)})`).toBe(true);
      if (shots) await page.locator("dialog.pv .mrp .hd").first().screenshot({ path: `${shots}/pv09_로고상한_${name}.png` });
      await page.locator("dialog.pv").getByRole("button", { name: "닫기", exact: true }).click();
    } finally {
      if (w) await call(request, S.owner, "brandClear", { slot: "doc" });
    }
  }
});

// #181 검수 7·1: 성적표 머리 = 그 학생 센터 로고(없으면 공통) · 고른 학생 인쇄(공용 printPapers)도 로고 받기를 기다린 뒤 그린다
test("센터 로고: 성적표 머리는 그 학생의 센터 로고 · 고른 학생 인쇄도 로고를 받은 뒤 그림", async ({ page, request }) => {
  test.setTimeout(120_000);
  const centers = ((await call(request, S.owner, "me")).centers as J[]).filter((c) => c.workspace_id === "weiz");
  const byC = new Map(centers.map((c, i) => [c.id as number, fakeLogo(500 + i * 10, 100)]));
  const common = fakeLogo(640, 128);
  await call(request, S.owner, "brandSave", { slot: "doc", data: common });
  for (const [id, b] of byC) await call(request, S.owner, "brandSave", { slot: "doc", center: id, data: b });
  try {
    await prepare(page);
    await page.goto("/");
    await loginAs(page, "owner@test.kr", "원장");
    await page.goto(`/#/weiz/mock/${S.e1}/report`);
    const rows = page.locator(".mk-rp-list tbody tr");
    await expect(rows).toHaveCount(24);
    const want = async (i: number) => { const t = await rows.nth(i).innerText(); const c = centers.find((x) => t.includes(x.name)); expect(c, `줄 ${i} 센터`).toBeTruthy(); return byC.get(c.id)!; };
    for (const i of [0, 12]) { // 앞 12명과 다음 8명은 센터가 다름(준비)
      const w = await want(i);
      await rows.nth(i).locator("button.pv-open").click();
      await expect(page.locator("dialog.pv .mrp .hd img").first()).toHaveAttribute("src", `data:image/png;base64,${w}`);
      await page.locator("dialog.pv").getByRole("button", { name: "닫기", exact: true }).click();
      await expect(page.locator("dialog.pv")).toHaveCount(0);
    }
    expect(await want(0)).not.toBe(await want(12));
    // 고른 학생 인쇄: 기억한 로고를 지우고 brandGet 을 늦춘 채 다시 연다 → 받기 전에 [고른 학생 인쇄] → 인쇄 순간 머리 = 그 학생 센터 로고
    const w0 = await want(0);
    await page.evaluate(() => localStorage.removeItem("whub_brand"));
    const order: string[] = [];
    await page.route(API, async (r) => {
      if ((r.request().postData() ?? "").includes('"brandGet"')) { await new Promise((ok) => setTimeout(ok, 8000)); order.push("brand"); }
      return r.continue();
    });
    await page.addInitScript(() => {
      const w = window as unknown as J;
      w.__printed = [];
      window.print = () => { w.__printed.push(document.querySelector("#paper-print .mrp .hd img")?.getAttribute("src") ?? "글자 상자"); };
    });
    await page.reload();
    await expect(rows).toHaveCount(24, { timeout: 15_000 });
    expect(order, "아직 받는 중").toEqual([]);
    await rows.nth(0).locator("input[type=checkbox]").check();
    await page.getByRole("button", { name: "고른 학생 인쇄 (1명)" }).click();
    order.push("click");
    await expect.poll(() => page.evaluate(() => (window as unknown as J).__printed), { timeout: 30_000 }).toEqual([`data:image/png;base64,${w0}`]);
    expect(order.indexOf("click"), JSON.stringify(order)).toBeLessThan(order.lastIndexOf("brand"));
    await page.evaluate(() => { if (document.getElementById("paper-print")) dispatchEvent(new Event("afterprint")); });
    await page.unroute(API);
  } finally {
    for (const id of byC.keys()) await call(request, S.owner, "brandClear", { slot: "doc", center: id });
    await call(request, S.owner, "brandClear", { slot: "doc" });
  }
});

test("결과 엑셀(종합성적 · 순위): 점수는 화면처럼 소수 한 자리(값은 그대로) · 백분위 0.0% · 머리 줄 굵게 · 고정 · 다시 읽어도 같은 칸", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  for (const [tab, sheet, scoreCol] of [["total", "종합성적", 6], ["rank", "석차", 6]] as const) {
    await page.goto(`/#/weiz/mock/${S.e1}/${tab}`);
    const b = page.getByRole("button", { name: "엑셀로 내보내기" });
    const [dl] = await Promise.all([page.waitForEvent("download"), b.click()]);
    const bytes = new Uint8Array(readFileSync(await dl.path())), raw = Buffer.from(bytes).toString("utf8");
    const [s] = await readXlsx(bytes);
    expect(s.name).toBe(sheet);
    expect(s.rows.length, `${sheet}: 머리 + 학생 줄`).toBeGreaterThan(2);
    expect(typeof s.rows[1][scoreCol], `${sheet}: 점수는 숫자 칸`).toBe("number");
    // 점수 칸 = 0.0 꼴, 백분위 칸 = 0.0% 꼴(styles.xml 의 표시 꼴)
    const fmts = new Map([...raw.matchAll(/<numFmt numFmtId="(\d+)" formatCode="([^"]*)"/g)].map((m) => [m[1], m[2]]));
    const xf = [...(/<cellXfs[^>]*>(.*?)<\/cellXfs>/.exec(raw)?.[1] ?? "").matchAll(/<xf [^>]*numFmtId="(\d+)"[^>]*>/g)].map((m) => fmts.get(m[1]) ?? "");
    const styleAt = (ref: string) => xf[Number(new RegExp(`<c r="${ref}" s="(\\d+)"`).exec(raw)?.[1] ?? 0)];
    const col = String.fromCharCode(65 + scoreCol);
    expect(styleAt(`${col}2`), `${sheet}: 점수 칸 꼴`).toBe("0.0");
    expect(styleAt(`${String.fromCharCode(65 + scoreCol + 2)}2`), `${sheet}: 백분위 칸 꼴`).toBe("0.0%");
    expect(/<pane ySplit="1" topLeftCell="A2"[^>]*state="frozen"/.test(raw), `${sheet}: 머리 줄 고정`).toBe(true);
    expect(/<c r="A1" s="\d+"/.test(raw), `${sheet}: 머리 칸 꾸밈`).toBe(true);
  }
});
