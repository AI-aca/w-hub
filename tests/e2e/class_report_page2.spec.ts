// 학생 리포트 종이(1~3쪽 · 11월 진단 두 쪽)가 저마다 한 쪽에 들어감: 과목 일곱 · 모의고사 세 회 · 커트라인이 여덟 학교 모두에 있을 때(총괄 12-29 — 2쪽 아래가 잘리던 것). 화면 · 인쇄 · PDF 를 따로 본다. 자료는 모두 가상.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect as baseExpect, test, type Locator, type Page } from "@playwright/test";
import { SCHOOL_NAMES } from "../../supabase/functions/api/lib/weekly_admit";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { savedPdf } from "./print_audit";
import { seedPaper, sheets } from "./report_page_kit";
import { seedReport } from "./report_seed";

const expect = baseExpect.configure({ timeout: 45_000 });
test.describe.configure({ mode: "serial", timeout: 240_000 });
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(resetDb);
const S: J = {}, shot = shooter("class_report_page2"), OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/class_report_page2`;
mkdirSync(OUT, { recursive: true });
const MATH = ["대수", "기하", "조합"], SCI = ["물리", "화학", "생명과학", "지구과학"];
const KID = { rec: "가상다넣음", none: "가상기록없음" };

test("준비: 과목 일곱 · 모의고사 세 회(여덟 학교 커트라인) · 한 명은 주간 기록까지", async ({ request }) => {
  const owner = await token(request, "owner@test.kr", "원장"), call = (a: string, b: J = {}) => apiCall(request, a, b, owner, "weiz");
  Object.assign(S, await seedPaper(call, MATH, SCI, KID));
  await seedReport(call, S.term);
});

/** PDF 를 만들어 저장하고 쪽마다 그림으로(브라우저 안 pdf.js) */
async function pdfShots(page: Page, name: string): Promise<number> {
  const pdf = await page.pdf({ format: "A4", preferCSSPageSize: true }), lib = `${import.meta.dirname}/../../node_modules/pdfjs-dist/legacy/build`;
  writeFileSync(`${OUT}/${name}.pdf`, pdf);
  const p = await page.context().newPage();
  await p.route("http://pdf.test/**", (r) => { const f = new URL(r.request().url()).pathname.slice(1); return f ? r.fulfill({ contentType: "text/javascript", body: readFileSync(`${lib}/${f}`, "utf8") }) : r.fulfill({ contentType: "text/html", body: "<body style='margin:0'></body>" }); });
  await p.goto("http://pdf.test/");
  const n = await p.evaluate(async (b64) => {
    const at = "http://pdf.test/pdf.min.mjs", lib = await import(at);
    lib.GlobalWorkerOptions.workerSrc = "http://pdf.test/pdf.worker.min.mjs";
    const doc = await lib.getDocument({ data: Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)) }).promise;
    for (let i = 1; i <= doc.numPages; i++) { const pg = await doc.getPage(i), v = pg.getViewport({ scale: 1.5 }), c = document.createElement("canvas"); c.width = v.width; c.height = v.height; c.style.display = "block"; document.body.append(c); await pg.render({ canvas: c, viewport: v }).promise; }
    return doc.numPages as number;
  }, pdf.toString("base64"));
  for (let i = 0; i < n; i++) await p.locator("canvas").nth(i).screenshot({ path: `${OUT}/${name}_PDF_${i + 1}쪽.png` });
  await p.close();
  return n;
}
async function look(page: Page, path: string, name: string, tag: string, pages: number, more?: (print: Locator) => Promise<void>, first?: (view: Locator) => Promise<void>) {
  await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/report/${S.cls}/${path}`, 60_000);
  await page.getByRole("table", { name: "학생 리포트 목록" }).getByRole("button", { name: `${name} 리포트 보기`, exact: true }).click();
  const v = page.getByRole("dialog", { name: "학생 리포트" });
  await expect(v.locator(".rp-kpi")).toBeVisible();
  await page.waitForTimeout(500);
  const scr = await sheets(v), over = await v.locator(".rp-page.over").count();
  console.log(tag, "화면", JSON.stringify(scr), "잘림 표시", over);
  await v.locator(".rp-h", { hasText: "지원 가능 영재학교" }).scrollIntoViewIfNeeded();
  await shot(page, `${tag}_화면`);
  for (let i = 0; i < pages; i++) await v.locator(".rp-page").nth(i).screenshot({ path: `${OUT}/${tag}_종이_${i + 1}쪽.png` });
  const zero = (L: { spill: number; foot: number }[]) => L.map((x) => [x.spill, x.foot >= 0]), ok = Array.from({ length: pages }, () => [0, true]);
  expect.soft([zero(scr), over], "화면: 쪽마다 넘친 높이 0 · 꼬리와 겹치지 않음 · 잘림 표시 없음").toEqual([ok, 0]);
  const small = await v.locator(".rp-page :is(td, th, p, li)").evaluateAll((L) => Math.min(...L.filter((e) => (e as HTMLElement).innerText?.trim()).map((e) => parseFloat(getComputedStyle(e).fontSize))));
  expect.soft(small, "표 · 본문의 가장 작은 글자").toBeGreaterThanOrEqual(10);
  await first?.(v); // 인쇄 모양으로 바꾸면 창이 숨으므로 먼저
  await page.evaluate(() => { window.print = () => {}; });
  await v.getByRole("button", { name: "인쇄", exact: true }).click();
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("#paper-print .rp-page")).toHaveCount(pages);
  await expect(page.locator("body")).toHaveClass(/pr-paper/); // 종이는 한 프레임 먼저 붙는다 — 인쇄 모양을 입기 전에 PDF 를 만들면 화면이 찍혀 1쪽이 된다
  const pr = await sheets(page.locator("#paper-print"));
  console.log(tag, "인쇄", JSON.stringify(pr));
  expect.soft(zero(pr), "인쇄: 쪽마다 넘친 높이 0").toEqual(ok);
  await more?.(page.locator("#paper-print")); // 새 창(PDF 그림)을 열면 인쇄 자리가 비므로 먼저
  expect.soft(await pdfShots(page, tag), "PDF 쪽 수").toBe(pages);
}
for (const [who, name] of Object.entries(KID)) {
  test(`${name}: 리포트 세 쪽이 저마다 한 쪽에 들어감(화면 · 인쇄 · PDF)`, async ({ page }) => {
    await look(page, "1", name, name, 3, async (print) => {
      const p2 = print.locator(".rp-page").nth(1);
      expect.soft([await p2.locator("table.rk tbody tr").count(), await p2.locator("table", { hasText: "안전선 평균" }).locator("tbody tr").count()], "줄을 빼지 않음: 과목 일곱과 합계 넷 · 여덟 학교").toEqual([11, 8]);
      if (who !== "rec") return;
      const names = await p2.locator("table.rk tbody tr:not(.sumr) td:first-child").allInnerTexts(), drawn = (await p2.locator(".rp-card.fill svg text").allTextContents()).map((x) => x.trim()).filter((x) => names.includes(x));
      expect.soft([names.length, drawn], "과목별 성취 그림의 차례 = 성적표의 과목 차례").toEqual([7, names]);
      const g = await p2.locator(".rp-card.fill svg").evaluate((e) => e.getBoundingClientRect().height);
      console.log("과목별 성취 그림 높이", Math.round(g));
      expect.soft(g, "과목별 성취 그림이 읽힐 높이").toBeGreaterThanOrEqual(120);
    }, (v) => savedPdf(page, v.getByRole("button", { name: "PDF로 저장" }), OUT, name, `[학습 성취 분석 리포트] ${name}(가상쪽반).pdf`, { minPages: 3, maxPages: 3 })); // 인쇄 창 없이 바로 파일로
  });
}
test("11월 진단 두 쪽도 저마다 한 쪽에 들어감", async ({ page, request }) => {
  const owner = await token(request, "owner@test.kr", "원장"), call = (a: string, b: J = {}) => apiCall(request, a, b, owner, "weiz");
  await call("setupCell", { kind: "course", id: S.course, field: "school_year", value: 2098, from: null }); // 학년도를 정해야 그 학년도 모의고사를 고를 수 있음
  S.novNo = await seedReport(call, S.term, { name: "11월 진단", only: S.nov });
  await look(page, String(S.novNo), KID.rec, "11월진단", 2);
});
test("모의고사 다섯 회: 성적표는 네 회까지 한 표 · 다섯째부터 다음 쪽 표로 이어짐 · 옆으로 잘리지 않음(화면 · 인쇄 · PDF)", async ({ page, request }) => {
  const owner = await token(request, "owner@test.kr", "원장"), call = (a: string, b: J = {}) => apiCall(request, a, b, owner, "weiz");
  const no = await seedReport(call, S.term, { name: "가상 다섯 회", rounds: [1, 2, 3, 4, 5] });
  await look(page, String(no), KID.rec, "다섯회", 4, async (print) => {
    const T = print.locator("table.rk"), heads = (i: number) => T.nth(i).locator("thead tr").first().locator("th").allInnerTexts();
    expect.soft([(await heads(0)).length, (await heads(1)).length], "과목 칸 + 네 회 · 과목 칸 + 한 회").toEqual([5, 2]);
    expect.soft((await heads(1))[1]).toContain("5회");
    expect.soft(await print.locator(".rp-page").evaluateAll((L) => L.map((p) => { const b = p.querySelector(".paper-b")!.getBoundingClientRect().right; return Math.max(0, ...[...p.querySelectorAll("table")].map((t) => Math.round(t.getBoundingClientRect().right - b))); })), "표가 종이 옆으로 나간 길이").toEqual([0, 0, 0, 0]);
  });
});
// 틀128: 커트라인 줄은 있는데 이름이 영재학교와 하나도 안 이어지면 '커트라인 없음'이 아니라 학기 리포트와 같은 '해당 학교 없음'
for (const [cut, head, line] of [["가상이름", /우리 판단 해당 학교 없음$/, /^해당 학교 없음 — 고른 모의고사 커트라인 가운데 이름이 맞는 영재학교가 없습니다\.$/], [null, /모의고사$/, /^커트라인 없음 — 고른 모의고사에 커트라인이 없어 지원 가능 판단을 하지 않았습니다\.$/]] as [string | null, RegExp, RegExp][]) {
  test(`11월 진단 2쪽: ${cut ? "커트라인 줄은 있으나 이어지는 학교가 없으면 '해당 학교 없음'" : "커트라인 줄이 아예 없으면 '커트라인 없음'"}(화면 · 인쇄)`, async ({ page, request }) => {
    const owner = await token(request, "owner@test.kr", "원장"), call = (a: string, b: J = {}) => apiCall(request, a, b, owner, "weiz");
    for (const id of S.nov as string[]) {
      const g = await call("mockGet", { id }), e = g.exam;
      await call("mockConfigSave", { id, ver: e.ver, revs: e.revs, school_year: e.school_year, round: e.round, title: e.title, date: e.date, conv: e.conv, memo: "", areas: e.areas, in_mock_total: true, class_session_id: null,
        items: { math: g.items.math, sci: g.items.sci }, cutoffs: cut ? [{ name: cut, math: 90, sci: 60, grp: null }] : [] });
    }
    const read = async (root: Locator) => { const p2 = root.locator(".rp-page").nth(1), t = (x: string) => x.replace(/\s+/g, " ").trim();
      return { head: t(await p2.locator(".rp-h", { hasText: "지원 가능 영재학교" }).innerText()), lines: (await p2.locator("p.note").allInnerTexts()).map(t).filter((x) => /^(커트라인|해당 학교)/.test(x)), tables: await p2.locator("table", { hasText: "안전선 평균" }).count() }; };
    let seen: unknown;
    await look(page, String(S.novNo), KID.rec, cut ? "11월진단_이어지는학교없음" : "11월진단_커트라인없음", 2, async (print) => {
      const got = await read(print);
      expect.soft(got.head, "인쇄 제목").toMatch(head);
      expect.soft([got.lines.length, got.tables], JSON.stringify(got)).toEqual([1, 0]);
      expect.soft(got.lines[0] ?? "", "인쇄 한 줄").toMatch(line);
      expect.soft(seen, "화면 = 인쇄").toEqual(got);
    }, async (view) => { seen = await read(view); });
  });
}
