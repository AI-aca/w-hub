// 일일보고 › 주별·월별 보고 · 엑셀로 내보내기 화면 시험(조각 D-4). 자료는 모두 지어낸 가상 자료. 영역은 이 시험 DB 에서만 켠다.
// 차례: 켜기·계정 → 시작 기준값 없는 주·달 안내 → 가상 자료(한 달) → 주별(세 덩어리·요일별·일요일 열·◀ ▶·요일 → 일별) →
//       월별(세 덩어리·숫자 카드·수강료 가감액·날짜별·이 달 모든 줄 거르기·줄 → 일별) → 엑셀 파일을 열어 화면과 대조 →
//       일별에서 넣은 줄이 월별에 바로 보임 → 달 마감·풀기(관리자) · 열람 → 달 넘김(말일)·오늘 뒤 막힘 → 사진.
// 기대 숫자는 화면 시험이 손으로 셈한 값과 서버 응답 둘 다와 맞춘다(화면은 서버 값을 그대로 보이므로 셋이 같아야 함).
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";
import { apiCall, type J, openAs, repCounts, shooter, token, widthsCheck } from "./daily_kit";
import { resetDb } from "./fixtures";
import { auditPrint, savedPdf } from "./print_audit";
import { WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shot = shooter("daily_range");
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const S: J = {};
const WS = "yonsei";
// 날짜는 지난 날(2026년 2~3월)로 고정. 주 = 2026-03-09(월) ~ 03-15(일), 달 = 2026년 3월, 시작 기준값 = 2026-02-27 끝
const BASE = "2026-02-27", WEEK = "2026-03-11", MON = "2026-03-09", SUN = "2026-03-15";
const call = (rq: APIRequestContext, action: string, body: J = {}, tk = S.owner): Promise<J> => apiCall(rq, action, body, tk, WS);
const url = (scr: string, d: string) => `/#/${WS}/daily/${scr}?d=${d}`;
const date = (page: Page) => page.getByLabel("날짜", { exact: true });
const tbl = (page: Page, name: string) => page.getByRole("table", { name, exact: true });
/** 보고 표에서 '구분' 이름이 label 인 줄의 칸들(첫 칸 빼고) */
async function rowOf(page: Page, table: string, label: string, nth = 0): Promise<string[]> {
  const tr = tbl(page, table).locator("tbody tr").filter({ has: page.locator("td:first-child", { hasText: new RegExp(`^${label}`) }) }).nth(nth);
  return (await tr.locator("td").allInnerTexts()).slice(1).map((s) => s.trim());
}

/** 공용 틀(paper-rest-117): [보기·인쇄] → 보기 창 종이(쪽 수 = pages) · 종이 안 표 글자 = 화면 카드 표 글자 그대로 · 잘린 쪽 없음 · [인쇄] = 종이만 인쇄 자리로 */
async function paperSame(page: import("@playwright/test").Page, src: string, title: string, pages: number): Promise<void> {
  const txt = (sel: string) => page.locator(sel).evaluateAll((ts) => ts.map((t) => [...t.querySelectorAll("tr")].map((tr) => [...tr.querySelectorAll("th,td")].map((c) => (c.textContent ?? "").replace(/\s+/g, " ").trim()))));
  const screen = await txt(`${src} table`);
  await page.getByRole("button", { name: "보기·인쇄" }).click();
  const pv = page.locator("dialog.pv");
  await expect(pv.locator(".paper")).toHaveCount(pages);
  await expect(pv.locator(".paper-title").first()).toHaveText(title);
  await expect(pv.locator(".paper-pg").last(), "이어지는 종이는 꼬리에 쪽 번호를 적지 않음(인쇄 때 쪽마다 찍음 — 둘러보기 12-17 결정 1)").toHaveText("");
  expect(await txt("dialog.pv .paper table")).toEqual(screen);
  await expect(pv.locator(".paper.over")).toHaveCount(0);
  expect(await pv.locator(".paper .paper-b").evaluateAll((bs) => bs.filter((b) => b.scrollWidth > b.clientWidth + 1).length), "종이 옆으로 넘친 것 없음").toBe(0);
  expect(await pv.locator(".paper table").evaluateAll((ts) => ts.filter((t) => { const p = t.parentElement!, cs = getComputedStyle(p); return (t as HTMLElement).offsetWidth < p.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 1; }).length), "종이 안 표는 담은 상자 폭을 채움(공용 paper.css)").toBe(0);
  // 옮겨 담은 카드는 inert(눌러도 아무 일 없는 단추가 눌리는 것처럼 보이지 않게) · 단추·링크는 글자 모양 · 초점도 가지 않음
  await expect(pv.locator(".daily-paper")).toHaveAttribute("inert", "");
  expect(await pv.locator(".daily-paper :is(a,button)").evaluateAll((es) => es.filter((e) => { const c = getComputedStyle(e); return parseFloat(c.borderTopWidth) > 0 || c.backgroundColor !== "rgba(0, 0, 0, 0)" || c.textDecorationLine !== "none" || c.cursor === "pointer"; }).length), "종이 안 단추·링크는 글자 모양").toBe(0);
  expect(await pv.locator(".daily-paper :is(a,button)").evaluateAll((es) => es.filter((e) => { (e as HTMLElement).focus(); return document.activeElement === e; }).length), "종이 안 단추·링크에 초점이 가지 않음").toBe(0);
  if (process.env.SHOTS_DIR) await pv.screenshot({ path: `${process.env.SHOTS_DIR}/paper_${title.replace(/\s/g, "")}.png` }); // 종이 모양 사진(보고용)
  await expect(pv.getByRole("button", { name: "이미지로 저장" })).toBeVisible(); // 그림 저장은 그대로(창 안에도)
  // 출력물 둘러보기(12-17): 화면에서 누르는 안내는 종이에 없음(있되 숨김) · 학생수 세 표는 종이 폭에서도 한 줄 · 인쇄 창의 파일 이름 = 보고 이름과 기간(끝나면 되돌림)
  expect(await pv.locator(".daily-paper .noprint").evaluateAll((es) => es.length > 0 && es.every((e) => (e as HTMLElement).offsetParent === null)), "누르는 안내 숨김").toBe(true);
  expect(await pv.locator(".daily-paper .daily-rep").evaluateAll((rs) => rs.filter((r) => new Set([...r.querySelectorAll(":scope > .tbox")].map((t) => Math.round(t.getBoundingClientRect().top))).size > 1).length), "세 표 한 줄").toBe(0);
  const t0 = await page.title();
  await page.evaluate(() => { window.print = () => { (window as unknown as { __pt: string }).__pt = document.title; }; });
  await pv.getByRole("button", { name: "인쇄", exact: true }).click();
  await expect(page.locator("#paper-print .paper")).toHaveCount(pages);
  // 인쇄 쪽 꾸밈(paper.ts flowPages): 종이마다 이름 붙은 쪽 · 둘째 쪽부터 짧은 머리 · 모든 쪽 아래 만든 날 · n / 전체 · 작업공간 — 인쇄가 끝나면 지움
  await expect.poll(() => page.locator("#paper-print .paper.flow").first().evaluate((e) => (e as HTMLElement).style.getPropertyValue("page"))).toBe("paper-flow-0"); // 종이를 그린 다음 틀에 붙음(기다림)
  const pageCss = () => page.evaluate(() => [...document.querySelectorAll("head style")].map((x) => x.textContent ?? "").filter((t) => t.includes("@page paper-flow-0")).join(""));
  const css = await pageCss();
  expect(css).toContain(`@top-left{content:"${title} · `);
  expect(css).toContain("counter(page) \" / \" counter(pages)");
  expect(css).toContain("@page paper-flow-0:first{@top-left{content:none}}");
  await expect.poll(() => page.evaluate(() => (window as unknown as { __pt?: string }).__pt ?? "")).toMatch(new RegExp(`^${title} 20\\d\\d`));
  await auditPrint(page, `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/print_all`, `B_일일보고_${title.replace(/\s+/g, "")}`); // 인쇄물 점검(A4 미리보기)
  await page.evaluate(() => { if (document.getElementById("paper-print")) dispatchEvent(new Event("afterprint")); });
  await expect(page).toHaveTitle(t0);
  expect(await pageCss(), "인쇄 뒤 쪽 꾸밈 지움").toBe("");
  await savedPdf(page, pv.getByRole("button", { name: "PDF로 저장" }), `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/print_all`, `B_일일보고_${title.replace(/\s+/g, "")}`, new RegExp(`^${title} .*20\\d\\d.*\\.pdf$`), { photo: `852/saved-${{ "일별 보고": "day", "주별 보고": "week", "월별 보고": "month" }[title] ?? "daily"}` });
  await pv.getByRole("button", { name: "닫기", exact: true }).click();
  await expect(pv).toHaveCount(0);
}

test("켜기·계정 + 시작 기준값이 없으면 주별·월별도 숫자 대신 같은 안내 · 왼쪽 화면 목록 셋", async ({ page, request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  sql(`update core.workspace_areas set ready = true where area = 'daily' and workspace_id = '${WS}'`);
  const m = (role: string) => [{ workspace_id: WS, area: "daily", role, center_ids: null }];
  for (const [k, e, ms] of [["vw", "dr-vw@test.kr", m("viewer")], ["ed", "dr-ed@test.kr", m("editor")], ["ad", "dr-ad@test.kr", m("admin")]] as [string, string, J[]][]) {
    await token(request, e, `가상${k}`);
    await call(request, "userSave", { email: e, name: `가상${k}`, status: "approved", memberships: ms });
    S[k] = await token(request, e, `가상${k}`);
  }
  await openAs(page, "dr-ed@test.kr", url("week", WEEK));
  await expect(page.locator(".side").getByRole("link")).toHaveText(["일별 보고", "주별 보고", "월별 보고"]);
  await expect(page.locator("h1.title")).toHaveText("주별 보고");
  await expect(page.getByText("시작 기준값이 아직 없습니다. 일일보고 설정에서 한 번 넣으면 학생수가 나옵니다(관리 권한).")).toBeVisible();
  await page.locator(".side").getByRole("link", { name: "월별 보고" }).click();
  await expect(page).toHaveURL(new RegExp(`/daily/month\\?d=${WEEK}`));
  await expect(page.locator("h1.title")).toHaveText("월별 보고");
  await expect(page.getByText("시작 기준값이 아직 없습니다. 일일보고 설정에서 한 번 넣으면 학생수가 나옵니다(관리 권한).")).toBeVisible();
});

test("가상 자료 한 달: 시작 기준값 02-27 끝 100·10·5 + 3월 줄", async ({ request }) => {
  await call(request, "dailyBaselineSave", { day: BASE, regular: 100, special: 10, separate: 5, memo: "가상 시작" }, S.ad);
  const e = (day: string, values: J) => call(request, "dailyEntrySave", { day, values }, S.ed);
  await e("2026-03-02", { type: "new", course: "regular", student_name: "가상학생01", amount: 200000 });
  await e(MON, { type: "new", course: "regular", student_name: "가상학생02", school_name: "가상중", grade: 2, amount: 200000 });
  await e(MON, { type: "re", course: "special", student_name: "가상학생03", amount: 150000 });
  await e(MON, { type: "quit", course: "regular", student_name: "가상학생04", amount: 180000 });
  await e("2026-03-10", { type: "diag", student_name: "가상진단01", amount: 20000 });
  await e("2026-03-10", { type: "diag", student_name: "가상진단02", amount: 0, memo: "가상 무료" });
  await e("2026-03-10", { type: "pre", course: "regular", student_name: "가상가등록01" });
  await e(WEEK, { type: "pause", course: "separate", student_name: "가상학생05", amount: 100000 });
  await call(request, "dailyExpenseSave", { day: "2026-03-12", values: { method: "법인카드", amount: 50000, note: "가상 비품" } }, S.ed);
  await e(SUN, { type: "new", course: "separate", student_name: "가상학생06", amount: 120000 });
  await e("2026-03-20", { type: "quit", course: "special", student_name: "가상학생07", amount: 90000 });
});

test("주별: 세 덩어리(주 시작 전 · 이번 주 변화 · 주 끝) · 요일별(월~토 + 기록 있는 일요일) · 서버 값과 같음 · ◀ ▶ 한 주 · 요일 → 일별", async ({ page, request }) => {
  await openAs(page, "dr-vw@test.kr", url("week", WEEK));
  await expect(page.getByTestId("daily-period")).toHaveText("이 주 03-09 (월) ~ 03-15 (일)");
  // 손으로 셈: 주 시작 전 = 기준값 + 03-02 신규 정규 1 → 101·10·5 / 변화 신규 및 재등록 1·1·1, 퇴원 및 휴원 1·0·1 / 주 끝 101·11·5
  await expect.poll(() => repCounts(page, "주 시작 전 학생수")).toEqual([101, 10, 5, 116]);
  await expect.poll(() => repCounts(page, "주 끝 학생수")).toEqual([101, 11, 5, 117]);
  expect(await rowOf(page, "이번 주 변화", "계")).toEqual(["3", "2", "1"]);
  await expect(page.getByTestId("daily-sum")).toHaveText("진단 2건 · 진단비 20,000원 · 가등록 1명 · 비용 지출 50,000원");
  await paperSame(page, "#daily-week", "주별 보고", 1);
  const w = await call(request, "dailyWeek", { day: WEEK }, S.vw);
  expect([w.report.prev.total, w.report.inc.total, w.report.dec.total, w.report.cur.total]).toEqual([116, 3, 2, 117]);
  // 요일별: 머리 = 구분 · 월~토 · 일(기록 있음) · 계
  const heads = (await tbl(page, "요일별").locator("thead th").allInnerTexts()).map((s) => s.trim());
  expect(heads).toEqual(["구분", "03-09 (월)", "03-10 (화)", "03-11 (수)", "03-12 (목)", "03-13 (금)", "03-14 (토)", "03-15 (일)", "계"]);
  expect(await rowOf(page, "요일별", "정규", 0), "신규 및 재등록 정규").toEqual(["1", "0", "0", "0", "0", "0", "0", "1"]);
  expect(await rowOf(page, "요일별", "별도", 0), "신규 및 재등록 별도").toEqual(["0", "0", "0", "0", "0", "0", "1", "1"]);
  expect(await rowOf(page, "요일별", "별도", 1), "퇴원 및 휴원 별도").toEqual(["0", "0", "1", "0", "0", "0", "0", "1"]);
  expect(await rowOf(page, "요일별", "진단")).toEqual(["0", "2", "0", "0", "0", "0", "0", "2"]);
  expect(await rowOf(page, "요일별", "비용 지출")).toEqual(["0", "0", "0", "50,000", "0", "0", "0", "50,000"]);
  await widthsCheck(page, "주별 보고", "week", shot, "table.daily-wk");
  // 좁은 화면(390)에서도 묶음 이름(신규 및 재등록 등)이 구분 칸에 보인다(가로로 굴리지 않아도)
  await page.setViewportSize({ width: 390, height: 844 });
  const g = page.locator("table.daily-wk tr.grp td").first();
  await g.scrollIntoViewIfNeeded();
  await expect(g).toHaveText("신규 및 재등록");
  expect((await g.boundingBox())?.x ?? 999, "묶음 이름 칸 왼쪽").toBeLessThan(80);
  expect(await g.evaluate((el) => el.getBoundingClientRect().right), "묶음 이름 칸 오른쪽").toBeLessThan(390);
  await page.setViewportSize({ width: 1360, height: 860 });
  // ◀ 한 주: 그 주(03-02~03-08)에는 일요일 기록이 없어 일 열이 없다
  await page.getByRole("button", { name: "지난주" }).click();
  await expect(page).toHaveURL(/d=2026-03-04/);
  await expect(page.getByTestId("daily-period")).toHaveText("이 주 03-02 (월) ~ 03-08 (일)");
  await expect(tbl(page, "요일별").locator("thead th")).toHaveCount(8);
  await page.getByRole("button", { name: "다음 주" }).click();
  await expect(date(page)).toHaveValue(WEEK);
  // 요일 머리 → 그 날 일별 보고(같은 날짜를 이어 씀)
  await tbl(page, "요일별").getByRole("link", { name: "03-09 (월)" }).click();
  await expect(page).toHaveURL(new RegExp(`/daily/day\\?d=${MON}`));
  await expect(page.locator("h1.title")).toHaveText("일별 보고");
  await expect(date(page)).toHaveValue(MON);
});

test("월별: 세 덩어리(전월 말일 · 당월 변화 · 당월) · 숫자 카드 · 수강료 가감액 · 날짜별 · 이 달 모든 줄 거르기 · 줄 → 일별", async ({ page, request }) => {
  await openAs(page, "dr-vw@test.kr", url("month", WEEK));
  await expect(page.getByTestId("daily-period")).toHaveText("이 달 2026년 3월");
  await expect.poll(() => repCounts(page, "전월 말일 학생수")).toEqual([100, 10, 5, 115]);
  expect(await rowOf(page, "당월 변화", "계")).toEqual(["4", "3", "1"]);
  await expect.poll(() => repCounts(page, "당월 학생수")).toEqual([101, 10, 5, 116]);
  await expect(page.getByTestId("daily-kpis")).toHaveText(/진단 수\s*2건\s*진단비\s*20,000원\s*가등록 수\s*1명\s*비용 지출\s*50,000원/);
  // 수강료 가감액: 신규 및 재등록 정규 40만·특강 15만·별도 12만 / 퇴원 및 휴원 정규 18만·특강 9만·별도 10만
  expect(await rowOf(page, "월별 수강료 가감액", "정규")).toEqual(["400,000", "180,000", "220,000"]);
  expect(await rowOf(page, "월별 수강료 가감액", "계")).toEqual(["670,000", "370,000", "300,000"]);
  const mres = await call(request, "dailyMonth", { day: WEEK }, S.vw);
  expect([mres.report.feeIn.total, mres.report.feeOut.total, mres.report.feeNet.total]).toEqual([670000, 370000, 300000]);
  // 날짜별: 넣은 줄이 있는 7일 + 계
  const days = tbl(page, "날짜별").locator("tbody tr");
  await expect(days).toHaveCount(8);
  expect((await days.last().locator("td").allInnerTexts()).map((s) => s.trim())).toEqual(["계", "115", "4", "3", "116", "2", "1", "50,000"]);
  await paperSame(page, "#daily-month", "월별 보고", 1);
  // 이 달 모든 줄: 전체 10 → 퇴원·휴원 3 → 날짜 링크로 그 날 일별 보고(줄 누르기는 없앰 — 항목 117)
  const card = page.getByTestId("daily-month-rows");
  await expect(card.getByRole("tab", { name: "전체 10" })).toHaveAttribute("aria-selected", "true");
  await expect(card.locator("tbody tr")).toHaveCount(10);
  await card.getByRole("tab", { name: "퇴원·휴원 3" }).click();
  await expect(card.locator("tbody tr")).toHaveCount(3);
  await expect(card.locator("tbody")).toContainText("가상학생07");
  await expect(card.locator("tbody")).not.toContainText("가상학생02");
  await widthsCheck(page, "월별 보고", "month", shot, "[data-testid=daily-month-rows]");
  await card.locator("tbody tr").filter({ hasText: "가상학생07" }).getByRole("link").click();
  await expect(page).toHaveURL(/\/daily\/day\?d=2026-03-20/);
  await expect(page.getByLabel("1번째 줄 학생", { exact: true })).toHaveValue("가상학생07");
});

test("엑셀로 내보내기: 한 파일에 총계·날짜별·모든 줄·비용 지출 — 파일을 열어 화면 숫자와 같음", async ({ page, request }) => {
  await openAs(page, "dr-vw@test.kr", url("month", WEEK));
  const [dl] = await Promise.all([page.waitForEvent("download"), page.locator(".head").getByRole("button", { name: "엑셀로 내보내기" }).click()]);
  expect(dl.suggestedFilename()).toBe("월별 보고_2026-03.xlsx");
  const said = page.getByText("고른 구분과 상관없이 이 달 모든 줄이 들어갑니다"); await expect(said, "구분을 거르지 않았으면 알리지 않음").toHaveCount(0);
  const sheets = await readXlsx(new Uint8Array(readFileSync(await dl.path())));
  expect(sheets.map((x) => x.name)).toEqual(["총계", "날짜별", "모든 줄", "비용 지출"]);
  const total = sheets[0].rows;
  // 읽은 시트는 줄마다 가장 긴 줄 길이까지 빈칸이 채워져 오므로 끝의 빈칸을 떼고 본다
  const trim = (r: (string | number | boolean)[]) => { const x = [...r]; while (x.length && x[x.length - 1] === "") x.pop(); return x; };
  const row = (rows: (string | number | boolean)[][], first: string, nth = 0) => trim(rows.filter((r) => r[0] === first)[nth]);
  expect(row(total, "계", 0), "학생수 계: 전월 말일 · 신규 및 재등록 · 퇴원 및 휴원 · 계 · 당월").toEqual(["계", 115, 4, 3, 1, 116]);
  expect(row(total, "진단비")).toEqual(["진단비", 20000]);
  expect(row(total, "계", 1), "수강료 가감액 계").toEqual(["계", 670000, 370000, 300000]);
  // 날짜별: 머리 · 손으로 센 한 줄(03-09: 전일 116 · 신규 및 재등록 2 · 퇴원 및 휴원 1 · 당일 117) · 모든 줄이 화면 날짜별 표와 칸마다 같음(칸이 밀리면 잡힘)
  const byDay = sheets[1].rows;
  expect(trim(byDay[0])).toEqual(["날짜", "요일", "전일 학생수", "신규 및 재등록", "퇴원 및 휴원", "당일 학생수", "진단", "진단비", "가등록", "비용 지출", "기준값"]);
  expect(byDay.length, "날짜별: 머리 + 7일").toBe(8);
  expect(row(byDay, MON)).toEqual([MON, "월", 116, 2, 1, 117, 0, 0, 0, 0]);
  expect(row(byDay, "2026-03-12")).toEqual(["2026-03-12", "목", 116, 0, 0, 116, 0, 0, 0, 50000]);
  const screen = (await tbl(page, "날짜별").locator("tbody tr").evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll("td")].map((td) => (td as HTMLElement).innerText.trim())))).slice(0, -1);
  const n = (v: string | number | boolean) => (typeof v === "number" ? v.toLocaleString() : String(v));
  expect(byDay.slice(1).map((r) => [String(r[0]).slice(5), ...[2, 3, 4, 5, 6, 8, 9].map((i) => n(r[i]))]), "날짜별 시트 = 화면 날짜별 표(날짜·전일·신규 및 재등록·퇴원 및 휴원·당일·진단·가등록·비용 지출)")
    .toEqual(screen.map((c) => [c[0].slice(0, 5), ...c.slice(1)]));
  // 모든 줄: 머리 · 손으로 적은 한 줄 · 모든 줄이 서버 응답과 칸마다 같음
  const all = sheets[2].rows;
  expect(trim(all[0])).toEqual(["날짜", "구분", "유형", "학생", "학교", "학년", "학급", "금액", "기록"]);
  expect(all.length, "모든 줄: 머리 + 10줄").toBe(11);
  expect(trim(all.find((r) => r[3] === "가상학생02")!)).toEqual([MON, "신규", "정규", "가상학생02", "가상중", 2, "", 200000]);
  const m = await call(request, "dailyMonth", { day: WEEK }, S.vw);
  const KO: J = { new: "신규", re: "재등록", quit: "퇴원", pause: "휴원", diag: "진단", pre: "가등록" }, CO: J = { regular: "정규", special: "특강", separate: "별도" };
  expect(all.slice(1), "모든 줄 시트 = 서버 줄(날짜·구분·유형·학생·학교·학년·학급·금액·기록)")
    .toEqual(m.rows.map((e: J) => [e.day, KO[e.type], e.course ? CO[e.course] : "", e.student_name, e.school_name, e.grade ?? "", e.class_name, e.amount ?? "", e.memo]));
  expect(sheets[3].rows.map(trim)).toEqual([["날짜", "구분", "금액", "내용"], ["2026-03-12", "법인카드", 50000, "가상 비품"]]);
  // 구분을 거른 채: 파일은 그대로 모든 줄이고, 그렇다고 알림
  const card = page.getByTestId("daily-month-rows"); await card.getByRole("tab", { name: "퇴원·휴원 3" }).click(); await expect(card.locator("tbody tr")).toHaveCount(3);
  const [cut] = await Promise.all([page.waitForEvent("download"), page.locator(".head").getByRole("button", { name: "엑셀로 내보내기" }).click()]);
  await expect(said).toBeVisible();
  expect((await readXlsx(new Uint8Array(readFileSync(await cut.path()))))[2].rows, "거른 채 내보내도 같은 줄").toEqual(all);
});

// 총괄 결정 D3(12-17): 주별에도 엑셀로 내보내기 — 파일에는 화면에 보이는 그 주의 값만(서버 값 그대로)
test("주별 엑셀로 내보내기: 총계·요일별 두 시트 — 파일을 열어 화면 숫자 · 서버 값과 같음", async ({ page, request }) => {
  await openAs(page, "dr-vw@test.kr", url("week", WEEK));
  await expect.poll(() => repCounts(page, "주 끝 학생수")).toEqual([101, 11, 5, 117]);
  await expect(page.locator(".head").getByRole("button", { name: "엑셀로 내보내기" })).not.toHaveClass(/pri/); // 다른 화면의 엑셀 단추처럼 보통 단추(월별과 같음)
  const [dl] = await Promise.all([page.waitForEvent("download"), page.locator(".head").getByRole("button", { name: "엑셀로 내보내기" }).click()]);
  expect(dl.suggestedFilename()).toBe(`주별 보고_${MON}.xlsx`);
  const sheets = await readXlsx(new Uint8Array(readFileSync(await dl.path())));
  expect(sheets.map((x) => x.name)).toEqual(["총계", "요일별"]);
  const trim = (r: (string | number | boolean)[]) => { const x = [...r]; while (x.length && x[x.length - 1] === "") x.pop(); return x; };
  const total = sheets[0].rows.map(trim);
  expect(total[0]).toEqual(["주별 보고", `${MON} ~ ${SUN}`]);
  const w = await call(request, "dailyWeek", { day: WEEK }, S.vw);
  const r = w.report;
  const K = ["regular", "special", "separate", "total"];
  expect(total.slice(4, 8), "학생수: 주 시작 전 · 신규 및 재등록 · 퇴원 및 휴원 · 계 · 주 끝 = 서버").toEqual(
    ["정규", "특강", "별도", "계"].map((l, i) => [l, r.prev[K[i]], r.inc[K[i]], r.dec[K[i]], r.change[K[i]], r.cur[K[i]]]));
  expect(total.find((x) => x[0] === "계"), "손으로 셈한 계").toEqual(["계", 116, 3, 2, 1, 117]);
  expect(total.filter((x) => ["진단 수", "진단비", "가등록 수", "비용 지출"].includes(String(x[0])))).toEqual([["진단 수", 2], ["진단비", 20000], ["가등록 수", 1], ["비용 지출", 50000]]);
  // 요일별: 머리(요일 = 화면 요일 열) · 숫자 칸이 화면 요일별 표와 칸마다 같음
  const byDay = sheets[1].rows.map(trim);
  const heads = (await tbl(page, "요일별").locator("thead th").allInnerTexts()).map((s) => s.trim());
  expect(byDay[0].slice(2, -1).map((h) => String(h).slice(5)), "요일 열 = 화면").toEqual(heads.slice(1, -1));
  const screen = await tbl(page, "요일별").locator("tbody tr:not(.grp)").evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll("td")].slice(1).map((td) => (td as HTMLElement).innerText.trim())));
  expect(byDay.slice(1).map((x) => x.slice(2).map((v) => (typeof v === "number" ? v.toLocaleString() : String(v)))), "요일별 시트 숫자 = 화면 요일별 표").toEqual(screen);
  expect(byDay.find((x) => x[0] === "신규 및 재등록" && x[1] === "계")).toEqual(["신규 및 재등록", "계", 2, 0, 0, 0, 0, 0, 1, 3]); // 월: 신규 정규 + 재등록 특강 · 일: 신규 별도
});

// 총괄 결정 D2(12-17): 휴대폰(390)에서 일별 보고를 열면 스크롤 한 번 안에 [+ 그날 줄]과 그날 첫 줄 — 그리는 차례를 바꿔 Tab 차례도 같음. 넓은 화면은 그대로
test("휴대폰 일별: 그날 줄·비용 지출이 학생수 표보다 먼저(그리는 차례 = Tab 차례) · 넓은 화면은 학생수 먼저 · 학생수 표 셋은 아래에 그대로", async ({ page }) => {
  const before = (a: string, b: string) => page.evaluate(([x, y]) => {
    const ea = document.querySelector(x), eb = document.querySelector(y);
    return !!ea && !!eb && !!(ea.compareDocumentPosition(eb) & Node.DOCUMENT_POSITION_FOLLOWING);
  }, [a, b]);
  await page.setViewportSize({ width: 390, height: 844 });
  await openAs(page, "dr-ed@test.kr", url("day", MON));
  const first = page.getByLabel("1번째 줄 구분", { exact: true });
  await expect(first).toBeVisible();
  await shot(page, "day_phone_rows_first_390");
  expect(await before("[data-testid=daily-rows-card]", "#daily-count"), "390: 그날 줄 카드가 학생수 카드보다 앞").toBe(true);
  await expect(page.locator("#daily-count table")).toHaveCount(3); // 학생수 표 셋은 접지 않고 그대로
  // 스크롤 한 번 안: 맨 위에서 [+ 그날 줄]은 첫 화면에, 그날 첫 줄은 두 화면 높이(한 번 굴림) 안에
  const add = page.locator(".head").getByRole("button", { name: "+ 그날 줄" });
  const y = async (l: typeof first) => (await l.boundingBox())!.y;
  expect(await y(add), "[+ 그날 줄] 첫 화면").toBeLessThan(844);
  expect(await y(first), "그날 첫 줄 — 한 번 굴림 안").toBeLessThan(844 * 2);
  // Tab 차례: 그리는 차례 자체를 바꿨으므로 그날 줄 마지막 칸에서 Tab 하면 학생수 카드가 아니라 비용 지출 쪽으로 간다
  await page.getByLabel("3번째 줄 기록", { exact: true }).focus();
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => !!document.activeElement?.closest("[data-testid=daily-rows-card]") || !document.activeElement?.closest("#daily-count")), "Tab 이 학생수 카드로 뛰지 않음").toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(() => before("#daily-count", "[data-testid=daily-rows-card]"), { message: "1440: 학생수 카드가 앞(그대로)" }).toBe(true);
});

test("휴대폰 주별·월별: 보는 기간(이 주 … · 이 달 …)이 날짜 칸 아래 줄로, 화면 밖으로 잘리지 않음", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openAs(page, "dr-vw@test.kr", url("week", WEEK));
  for (const [scr, txt] of [["week", "이 주 03-09 (월) ~ 03-15 (일)"], ["month", "이 달 2026년 3월"]]) {
    await page.goto(url(scr, WEEK)); // 이미 로그인한 화면 — 주소만 옮김
    const p = page.getByTestId("daily-period");
    await expect(p).toHaveText(txt);
    const b = (await p.boundingBox())!;
    expect(b.x + b.width, `${scr}: 기간 글 오른쪽 끝이 화면 안`).toBeLessThanOrEqual(390);
    expect(b.y, `${scr}: 날짜 칸 아래 줄`).toBeGreaterThan((await date(page).boundingBox())!.y + 10);
    await shot(page, `${scr}_period_390`);
  }
  await page.setViewportSize({ width: 1360, height: 860 });
});

test("일별에서 넣은 줄이 주별·월별로 옮기면 바로 보임(다시 받음)", async ({ page, request }) => {
  await openAs(page, "dr-ed@test.kr", url("month", WEEK));
  expect(await rowOf(page, "당월 변화", "계")).toEqual(["4", "3", "1"]);
  await page.locator(".side").getByRole("link", { name: "일별 보고" }).click();
  await expect(page.locator("h1.title")).toHaveText("일별 보고");
  await call(request, "dailyEntrySave", { day: WEEK, values: { type: "new", course: "regular", student_name: "가상학생08", amount: 200000 } }, S.ed);
  await page.locator(".side").getByRole("link", { name: "월별 보고" }).click();
  await expect.poll(async () => await rowOf(page, "당월 변화", "계")).toEqual(["5", "3", "2"]);
  await page.locator(".side").getByRole("link", { name: "주별 보고" }).click();
  await expect.poll(async () => await rowOf(page, "이번 주 변화", "계")).toEqual(["4", "2", "2"]);
});

test("달 마감: 관리자 '이 달 마감' → 마감된 달 칩·안내, 입력자는 그 달 일별에서 잠김 → '마감 풀기' · 열람·입력자에게는 마감 단추 없음", async ({ page, browser }) => {
  await openAs(page, "dr-ed@test.kr", url("month", WEEK));
  await expect(page.locator(".head").getByRole("button", { name: "이 달 마감" })).toHaveCount(0);
  const admin = await (await browser.newContext({ baseURL: `${WEB}/`, locale: "ko-KR" })).newPage();
  await openAs(admin, "dr-ad@test.kr", url("month", WEEK));
  await admin.locator(".head").getByRole("button", { name: "이 달 마감" }).click();
  await admin.getByRole("dialog", { name: "이 달 마감" }).getByRole("button", { name: "마감" }).click();
  await expect(admin.getByTestId("daily-closed")).toHaveText("마감된 달");
  await expect(admin.locator(".content")).toContainText("2026년 3월은 마감된 달입니다.");
  await page.goto(url("day", WEEK));
  await expect(page.getByTestId("daily-lock")).toContainText("마감된 달이라 고칠 수 없습니다");
  await admin.locator(".head").getByRole("button", { name: "마감 풀기" }).click();
  await admin.getByRole("dialog", { name: "마감 풀기" }).getByRole("button", { name: "마감 풀기" }).click();
  await expect(admin.getByTestId("daily-closed")).toHaveCount(0);
  await expect(admin.locator(".head").getByRole("button", { name: "이 달 마감" })).toBeVisible();
  await admin.context().close();
});

test("달 넘김: 말일에서 ◀ 는 앞 달 말일 · 시작 기준값이 든 달은 전월 말일 없음 · 그 앞 달은 안내 · 이번 달은 ▶ 꺼짐", async ({ page }) => {
  await openAs(page, "dr-vw@test.kr", url("month", "2026-03-31"));
  await page.getByRole("button", { name: "지난달" }).click();
  await expect(date(page)).toHaveValue("2026-02-28");
  await expect(page.getByText("전월 말일 학생수 없음(시작 기준값 2026-02-27)")).toBeVisible();
  await expect.poll(() => repCounts(page, "당월 학생수")).toEqual([100, 10, 5, 115]);
  await page.getByRole("button", { name: "지난달" }).click();
  await expect(date(page)).toHaveValue("2026-01-28");
  await expect(page.getByText("이 달은 시작 기준값(2026-02-27)보다 앞이라 학생수가 없습니다. 그 뒤 날짜를 고르세요.")).toBeVisible();
  await page.getByRole("button", { name: "오늘" }).click();
  await expect(page.getByRole("button", { name: "다음 달" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "다음 달" })).toHaveAttribute("title", "다음 달은 아직 오지 않았습니다");
  await widthsCheck(page, "이번 달(빈 달)", "month_empty", shot);
});

test("작업공간을 바꾸면 앞 작업공간의 주·달 숫자를 곧바로 비움 — 새 응답이 오기 전에도 보이지 않음(PR #144 검수 낮음 1)", async ({ page }) => {
  // 이 시험 DB 에서만 다른 작업공간(weiz)에도 일일보고를 켠다(기준값 없음 → 숫자 대신 안내)
  sql(`insert into core.workspace_areas (workspace_id, area, name, sort, ready, uses_centers) values ('weiz', 'daily', '일일보고서', 8, true, false) on conflict (workspace_id, area) do update set ready = true`);
  await openAs(page, "owner@test.kr", url("day", WEEK));
  for (const scr of ["week", "month"] as const) {
    const done = scr === "week" ? "주 끝 학생수" : "당월 학생수";
    await page.goto(url(scr, WEEK));
    await expect(page.getByRole("table", { name: done, exact: true }), `${scr}: 이 작업공간 숫자`).toBeVisible(); // 숫자는 앞 시험들이 더한 줄에 따라 다름
    // 다른 작업공간의 주·달 응답을 붙잡아 둔다(늦게 오는 응답)
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    await page.route("**/*", async (r) => {
      const b = r.request().postData() ?? "";
      if (/"action":"daily(Week|Month)"/.test(b) && b.includes('"ws":"weiz"')) await gate;
      await r.fallback();
    });
    await page.goto(`/#/weiz/daily/${scr}?d=${WEEK}`);
    await expect(page.locator(".loading"), `${scr}: 응답 전에는 불러오는 중`).toBeVisible();
    await expect(page.getByRole("table", { name: done, exact: true }), `${scr}: 앞 작업공간 숫자가 보이면 안 됨`).toHaveCount(0);
    release();
    await expect(page.getByText("시작 기준값이 아직 없습니다.", { exact: false })).toBeVisible();
    await page.unroute("**/*");
  }
  sql(`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'daily'`);
});
