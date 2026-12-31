// 일일보고 › 일별 보고 화면 시험(조각 D-3). 자료는 모두 지어낸 가상 자료(가상학생01 · 가상중 · 9A(1)화). 영역은 이 시험 DB 에서만 켠다.
// 차례: 꺼진 영역(메뉴 없음) → 작업공간 A 에는 메뉴 없음 → 켜기·계정 → 빈 날·시작 기준값 없음 → 줄 넣기·고치기·삭제·되살리기와 학생수 →
//       구분 바꾸기(금액을 함께 바꿔 한 번에 보냄) → 진단 유형 잠금 → 비용 줄 → 가등록(앞 날 막힘 · 등록으로 바꾸기 · 되돌리기 · 오지 않음) →
//       열람 잠김 → 마감된 달 → 101줄 날 → 엑셀 붙여넣기(전부 아니면 없음) → 연결 끊김 보관 → 두 사람 동시 고침 → 화면 사진.
// 화면마다 1440·390 너비에서 화면 기준 검사(가로 넘침·표 꺾임 포함) 0건. 사진은 SHOTS_DIR(없으면 test-results/shots) 아래 daily_day/.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { testDb } from "./test_db";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { conflictLook } from "./conflict_kit";
import { apiCall, type J, openAs, repCounts, shooter, token, widthsCheck } from "./daily_kit";
import { resetDb } from "./fixtures";
import { prShot } from "./pr_shot";
import { auditPrint, savedPdf } from "./print_audit";
import { audit } from "./uiux_audit";
import { API, WEB } from "./urls";
import { prPhoto } from "./pr_photo";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shot = shooter("daily_day");
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const db = testDb();
test.afterAll(() => db.end());
const S: J = {};
const WS = "yonsei";
// 날짜는 모두 지난 날(2026년 3월 · 2월)로 고정 — 오늘이 언제든 앞날 막기에 걸리지 않는다
const EMPTY = "2026-03-09", DAY = "2026-03-10", NEXT = "2026-03-11", BIG = "2026-03-12", CLOSED = "2026-02-20";
// 검수(#138) 시험용 날: WAIT = 진단 → 신규에서 유형을 안 고른 줄 · HOLD = 끊겨 보관 중인 새 줄
const WAIT = "2026-03-05", HOLD = "2026-03-03";

const call = (rq: APIRequestContext, action: string, body: J = {}, tk = S.owner, ws = WS): Promise<J> => apiCall(rq, action, body, tk, ws);
/** 두 너비(1440·390)에서 화면 기준 검사 0건 + 사진(그날 줄 표가 보이게 굴린 사진도) */
const widths = (page: Page, where: string, name: string) => widthsCheck(page, where, name, shot, "table.daily-g");
const open = openAs;
const dayUrl = (d: string, ws = WS) => `/#/${ws}/daily/day?d=${d}`;
const cell = (page: Page, n: number, f: string) => page.getByLabel(`${n}번째 줄 ${f}`, { exact: true });
const rep = (page: Page, label: string) => page.getByRole("table", { name: label });
/** 당일 학생수 표의 정규·특강·별도·계 */
const curCounts = (page: Page) => repCounts(page, "당일 학생수");
const dbRows = async (day: string) => await db`select id::int as id, kind, sub, course, student_name, amount, memo, grade, deleted_at is not null as deleted, ver from daily.entries where workspace_id = ${WS} and day = ${day}::date order by id`;
const toasts = (page: Page) => page.locator("#toasts .toast");
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });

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
  if (title === "일별 보고") await prPhoto(page, 852, "daily");
  await pv.getByRole("button", { name: "닫기", exact: true }).click();
  await expect(pv).toHaveCount(0);
}

test("꺼진 영역: 0024 는 영역을 꺼 둔 채로 만들고, 꺼져 있으면 원장에게도 위 메뉴에 일일보고가 없다", async ({ page, request }) => {
  const [a] = await db`select ready from core.workspace_areas where workspace_id = ${WS} and area = 'daily'`;
  expect(a.ready, "migration 이 영역을 켜지 않음").toBe(false);
  S.owner = await token(request, "owner@test.kr", "원장");
  await open(page, "owner@test.kr", `/#/${WS}/home`);
  await expect(page.locator("nav.menu")).toBeVisible();
  await expect(page.locator("nav.menu").getByRole("link", { name: "일일보고" })).toHaveCount(0);
  await page.goto(dayUrl(DAY));
  await expect(page.getByTestId("denied")).toHaveAttribute("data-kind", "soon");
});

test("작업공간 A 에는 일일보고 메뉴가 없고 주소로 열어도 '이 화면이 없습니다'", async ({ page, request }) => {
  sql(`update core.workspace_areas set ready = true where area = 'daily' and workspace_id = '${WS}'`);
  const m = (area: string, role: string, ws = WS) => ({ workspace_id: ws, area, role, center_ids: null });
  for (const [k, e, ms] of [
    ["vw", "dd-vw@test.kr", [m("daily", "viewer")]], ["ed", "dd-ed@test.kr", [m("daily", "editor")]], ["ad", "dd-ad@test.kr", [m("daily", "admin")]],
    ["wz", "dd-wz@test.kr", [m("students", "admin", "weiz")]],
  ] as [string, string, J[]][]) {
    await token(request, e, `가상${k}`);
    await call(request, "userSave", { email: e, name: `가상${k}`, status: "approved", memberships: ms });
    S[k] = await token(request, e, `가상${k}`);
  }
  await open(page, "owner@test.kr", `/#/weiz/home`);
  await expect(page.locator("nav.menu").getByRole("link", { name: "일일보고" })).toHaveCount(0);
  await page.goto(dayUrl(DAY, "weiz"));
  await expect(page.getByTestId("denied")).toHaveAttribute("data-kind", "missing");
  await page.goto(`/#/${WS}/home`);
  const links = await page.locator("nav.menu a").allInnerTexts();
  expect(links.indexOf("일일보고"), `작업공간 B 위 띠(내신 뒤 · 관리 앞): ${links.join(" · ")}`).toBeGreaterThan(Math.max(links.indexOf("내신"), links.indexOf("학생")));
  expect(links.indexOf("관리")).toBeGreaterThan(links.indexOf("일일보고"));
});

test("빈 날: 시작 기준값이 없으면 숫자 대신 안내, 줄이 없으면 '+ 그날 줄' 안내 · 기준값을 넣으면 학생수가 나옴", async ({ page, request }) => {
  await open(page, "dd-ed@test.kr", dayUrl(EMPTY));
  await expect(page.locator("h1.title")).toHaveText("일별 보고");
  await expect(page.locator(".side").getByRole("link")).toHaveText(["일별 보고", "주별 보고", "월별 보고"]);
  await expect(page.getByText("시작 기준값이 아직 없습니다. 일일보고 설정에서 한 번 넣으면 학생수가 나옵니다(관리 권한).")).toBeVisible();
  await expect(page.getByText("이 날 넣은 줄이 없습니다. + 그날 줄을 눌러 넣으세요.")).toBeVisible();
  await expect(page.getByLabel("날짜", { exact: true })).toHaveValue(EMPTY);
  await call(request, "dailyBaselineSave", { day: "2026-03-01", regular: 100, special: 10, separate: 5, memo: "가상 시작" }, S.ad);
  await page.reload();
  await expect(rep(page, "당일 학생수")).toBeVisible();
  await expect.poll(() => curCounts(page)).toEqual([100, 10, 5, 115]);
  // 보고 표는 머리·칸 모두 가운데 정렬(공용 table.t.rep)
  const aligns = await page.locator("table.t.rep").first().locator("th, td").evaluateAll((els) => [...new Set(els.map((e) => getComputedStyle(e).textAlign))]);
  expect(aligns).toEqual(["center"]);
  await widths(page, "빈 날", "empty_day");
  // 390 에서 빈 안내 글이 표 상자 밖(오른쪽)으로 밀려 안 보이면 안 된다 — 글 전체가 표 상자 안
  await page.setViewportSize({ width: 390, height: 844 });
  // 날짜가 이 화면의 조건 전부(첫째 조건) — 390 에서도 접지 않고 바로 보임, [바꾸기] 없음(덧붙임 9-10)
  await expect(page.getByLabel("날짜", { exact: true })).toBeVisible();
  await expect(page.locator(".cond").getByRole("button", { name: /바꾸기/ })).toHaveCount(0);
  // 너비를 바꾼 직후에는 왼쪽 칸이 접히는 중일 수 있어 자리가 잡힐 때까지 다시 잰다
  await expect.poll(async () => await page.locator("td.daily-empty").evaluateAll((els) => els.map((el) => {
    const rg = document.createRange(); rg.selectNodeContents(el); const t = rg.getBoundingClientRect();
    const b = el.closest(".tbox")!.getBoundingClientRect();
    const tw = el.closest("table")!.getBoundingClientRect().width; // 글꼴과 상관없이: 빈 날 표 자체가 상자보다 넓지 않아야 글도 상자 안(리눅스 글꼴에서 표가 밀렸다)
    if (tw > b.width + 1) return `빈 날 표(${Math.round(tw)})가 표 상자(${Math.round(b.width)})보다 넓음`;
    return t.left >= b.left - 1 && t.right <= b.right + 1 ? "안" : `빈 안내 글(${Math.round(t.left)}~${Math.round(t.right)})이 표 상자(${Math.round(b.left)}~${Math.round(b.right)}) 밖`;
  })), { message: "390 에서 빈 안내 글이 표 상자 안" }).toEqual(["안", "안"]);
  await page.setViewportSize({ width: 1360, height: 860 });
  // 날짜 옮기기: ▶ 는 하루 뒤, 주소에 남음
  await page.getByRole("button", { name: "다음 날" }).click();
  await expect(page).toHaveURL(new RegExp(`d=${DAY}`));
  await expect(page.getByLabel("날짜", { exact: true })).toHaveValue(DAY);
});

test("줄 넣기·고치기·삭제·되살리기: 넣는 대로 학생수가 바뀌고 서버 계산과 같음 · 지난 날 고침 안내", async ({ page, request }) => {
  await open(page, "dd-ed@test.kr", dayUrl(DAY));
  await page.locator(".head").getByRole("button", { name: "+ 그날 줄" }).click();
  await cell(page, 1, "유형").selectOption("regular");
  await cell(page, 1, "학생").fill("가상학생01");
  await cell(page, 1, "학생").press("Tab");
  await expect.poll(async () => (await dbRows(DAY)).length).toBe(1);
  await expect(page.locator(".savest.ok")).toHaveText("저장됨");
  await expect(page.getByText("이 날 뒤의 학생수가 함께 바뀝니다")).toBeVisible();
  await expect.poll(() => curCounts(page)).toEqual([101, 10, 5, 116]);
  await expect(cell(page, 1, "수강료")).toHaveAttribute("placeholder", "수강료 필요");
  // 안내 글이 칸 폭 안에 다 보임(옛 '수강료를 넣으세요'는 '넣으세'에서 잘렸음 — 걷기 (바))
  const fit = await cell(page, 1, "수강료").evaluate((el: HTMLInputElement) => {
    const cs = getComputedStyle(el), c = document.createElement("canvas").getContext("2d")!;
    c.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    return { text: Math.ceil(c.measureText(el.placeholder).width), box: el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) };
  });
  expect(fit.text, `안내 글 ${fit.text}px · 칸 ${fit.box}px`).toBeLessThanOrEqual(fit.box);
  // 1280: 표를 옆으로 밀지 않아도 끝의 [삭제]까지 보이고, 줄인 칸의 글(고르기 · 안내 글 · 넣은 값)이 잘리지 않음
  const was = page.viewportSize()!;
  await page.setViewportSize({ width: 1280, height: 800 });
  const ent = page.locator("table.daily-ent");
  await expect.poll(() => ent.evaluate((t) => { const b = t.parentElement!; return b.scrollWidth - b.clientWidth; }), { message: "1280 에서 표가 넘친 폭(px)" }).toBeLessThanOrEqual(0);
  await expect(page.getByRole("button", { name: "1번째 줄 삭제" })).toBeInViewport({ ratio: 1 });
  expect(await ent.locator("select, input").evaluateAll((els) => els.flatMap((x) => {
    const el = x as HTMLSelectElement & HTMLInputElement, cs = getComputedStyle(el), c = document.createElement("canvas").getContext("2d")!;
    c.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const texts = el.tagName === "SELECT" ? [...el.options].map((o) => o.text) : [el.value || el.placeholder];
    const text = Math.ceil(Math.max(...texts.map((t) => c.measureText(t).width))), box = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    return text > box ? [`${el.getAttribute("aria-label")}: 글 ${text} · 칸 ${box}`] : [];
  })), "1280 에서 잘린 글").toEqual([]);
  await prShot(page, 911, "day-rows-1280", 1280);
  await page.setViewportSize(was);
  await cell(page, 1, "수강료").fill("250,000");
  await cell(page, 1, "수강료").press("Tab");
  await cell(page, 1, "학년").selectOption("2");
  await cell(page, 1, "학교").fill("가상중");
  await cell(page, 1, "학교").press("Tab");
  await expect.poll(async () => { const [r] = await dbRows(DAY); return [r.amount, r.grade, r.course, r.sub]; }).toEqual([250000, 2, "regular", "new"]);
  // 퇴원 줄 하나 더 → 정규 101 − 1 = 100
  await page.locator(".head").getByRole("button", { name: "+ 그날 줄" }).click();
  await cell(page, 2, "구분").selectOption("quit");
  await cell(page, 2, "유형").selectOption("regular");
  await cell(page, 2, "학생").fill("가상학생02");
  await cell(page, 2, "학생").press("Tab");
  await expect.poll(() => curCounts(page)).toEqual([100, 10, 5, 115]);
  const srv = await call(request, "dailyDay", { day: DAY }, S.owner);
  await expect.poll(() => curCounts(page)).toEqual(["regular", "special", "separate", "total"].map((k) => srv.report.cur[k]));
  // 삭제 → 확인 창 → 빠짐, 되살리기 → 돌아옴
  await page.getByRole("button", { name: "2번째 줄 삭제" }).click();
  await dlg(page, "줄 삭제").getByRole("button", { name: "삭제" }).click();
  await expect.poll(() => curCounts(page)).toEqual([101, 10, 5, 116]);
  await page.getByRole("button", { name: "펼치기" }).click();
  await page.getByRole("button", { name: "가상학생02 되살리기" }).click();
  await expect.poll(() => curCounts(page)).toEqual([100, 10, 5, 115]);
  // 이미지로 저장(공용 부품): 학생수 카드가 PNG 로 내려받아짐 · 그림은 [보기·인쇄]의 그 종이(A4 한 장 이상 — 모양 견줌은 daily_image.spec.ts)
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "이미지로 저장" }).click();
  const png = await dl;
  expect(png.suggestedFilename()).toMatch(/^일별 보고_2026-03-10_흰배경\.png$/);
  const ph = readFileSync(await png.path()).readUInt32BE(20) / 2; // PNG 높이(2배로 그림)
  expect(ph, "종이 한 장").toBeGreaterThanOrEqual(1123);
  await expect(page.locator(".daily-img-hold"), "화면 밖 사본은 저장 뒤 지움").toHaveCount(0);
  await paperSame(page, "#daily-count", "일별 보고", 1);
});

test("구분 바꾸기: 신규 → 진단은 유형 비움·진단비 기본 금액, 진단 → 신규는 수강료 비움 + 유형을 고르면 함께 저장(서버 오류 글 없음)", async ({ page }) => {
  await open(page, "dd-ed@test.kr", dayUrl(DAY));
  await cell(page, 1, "구분").selectOption("diag");
  await expect(cell(page, 1, "진단비")).toHaveValue("20,000");
  await expect(page.locator("table.daily-g tbody tr").first().getByText("없음(진단)")).toBeVisible();
  await expect(cell(page, 1, "유형")).toHaveCount(0);
  await expect.poll(async () => { const [r] = await dbRows(DAY); return [r.kind, r.course, r.amount]; }).toEqual(["diag", null, 20000]);
  await cell(page, 1, "구분").selectOption("new");
  await expect(cell(page, 1, "수강료")).toHaveValue("");
  await expect(cell(page, 1, "수강료")).toHaveAttribute("placeholder", "수강료 필요");
  await expect(page.locator("td.need").first()).toBeVisible();
  await cell(page, 1, "유형").selectOption("special");
  await expect.poll(async () => { const [r] = await dbRows(DAY); return [r.kind, r.sub, r.course, r.amount]; }).toEqual(["in", "new", "special", null]);
  await expect(toasts(page).filter({ hasText: "함께 넣으세요" })).toHaveCount(0);
  await expect(toasts(page).filter({ hasText: "골라야 합니다" })).toHaveCount(0);
  // 새 줄을 진단으로: 유형 없이 이름만 넣어도 저장, 진단비 기본 금액
  await page.locator(".head").getByRole("button", { name: "+ 그날 줄" }).click();
  await cell(page, 3, "구분").selectOption("diag");
  await cell(page, 3, "학생").fill("가상학생03");
  await cell(page, 3, "학생").press("Tab");
  await expect.poll(async () => (await dbRows(DAY)).filter((r) => r.kind === "diag").map((r) => [r.student_name, r.course, r.amount])).toEqual([["가상학생03", null, 20000]]);
  await expect(page.getByTestId("daily-sum")).toContainText("진단 1건 · 진단비 20,000원");
});

test("진단 → 신규에서 유형을 안 고르면: 저장됨이 아니라 저장 안 됨 + 그 줄에 까닭 · 날짜를 옮기려 하면 물음 · 옮겨 갔다 와도 바꾼 구분이 남음", async ({ page, request }) => {
  await call(request, "dailyEntrySave", { day: WAIT, values: { type: "diag", student_name: "가상진단01" } }, S.ed);
  await open(page, "dd-ed@test.kr", dayUrl(WAIT));
  await cell(page, 1, "기록").fill("가상 진단 기록");
  await cell(page, 1, "기록").press("Tab");
  await expect(page.locator(".savest.ok")).toHaveText("저장됨");
  await cell(page, 1, "구분").selectOption("new");
  await expect(page.locator(".savest.ok")).toHaveCount(0);
  await expect(page.locator(".savest.bad")).toHaveText("저장 안 됨");
  await expect(page.getByTestId("daily-wait")).toHaveText("1번째 줄은 아직 저장되지 않았습니다. 진단이 아닌 줄은 유형(정규·특강·별도)을 골라야 저장됩니다.");
  await widths(page, "유형을 고르기 전 줄", "wait_row");
  // ▶ 로 옮기려 하면 묻는다 — 취소하면 그대로
  const date = page.getByLabel("날짜", { exact: true });
  await page.getByRole("button", { name: "다음 날" }).click();
  await dlg(page, "저장 안 된 줄").getByRole("button", { name: "취소" }).click();
  await expect(date).toHaveValue(WAIT);
  // 날짜 칸으로 옮기려 해도 묻는다 — 취소하면 날짜 칸도 제자리
  await date.fill("2026-03-02");
  await dlg(page, "저장 안 된 줄").getByRole("button", { name: "취소" }).click();
  await expect(date).toHaveValue(WAIT);
  // 옮기기를 고르면 옮기고, 돌아오면 바꾼 구분과 까닭이 그대로(조용히 사라지지 않음)
  await page.getByRole("button", { name: "다음 날" }).click();
  await dlg(page, "저장 안 된 줄").getByRole("button", { name: "옮기기" }).click();
  await expect(date).toHaveValue("2026-03-06");
  await expect(page.getByTestId("daily-wait-other")).toContainText("03-05 (목)");
  await expect(page.locator(".savest.bad")).toHaveText("저장 안 됨");
  await page.getByRole("button", { name: "전날" }).click();
  await expect(date).toHaveValue(WAIT);
  await expect(cell(page, 1, "구분")).toHaveValue("new");
  await expect(page.getByTestId("daily-wait")).toBeVisible();
  expect((await dbRows(WAIT))[0].kind, "유형을 고르기 전에는 서버에 보내지 않음").toBe("diag");
  await cell(page, 1, "유형").selectOption("regular");
  await expect.poll(async () => { const [r] = await dbRows(WAIT); return [r.kind, r.sub, r.course, r.amount]; }).toEqual(["in", "new", "regular", null]);
  await expect(page.locator(".savest.ok")).toHaveText("저장됨");
  await expect(page.getByTestId("daily-wait")).toHaveCount(0);
});

test("비용 줄: 구분(설정 목록)·금액·내용 → 합계 한 줄에 들어감", async ({ page }) => {
  await open(page, "dd-ed@test.kr", dayUrl(DAY));
  await page.locator(".card").filter({ has: page.getByRole("heading", { name: "비용 지출" }) }).getByRole("button", { name: "+ 지출 줄" }).click();
  await page.getByLabel("비용 1번째 줄 금액").fill("105000");
  await page.getByLabel("비용 1번째 줄 금액").press("Tab");
  await page.getByLabel("비용 1번째 줄 내용").fill("가상 비품");
  await page.getByLabel("비용 1번째 줄 내용").press("Tab");
  await expect.poll(async () => (await db`select method, amount, note from daily.expenses where day = ${DAY}::date and deleted_at is null`).map((x) => [x.method, x.amount, x.note])).toEqual([["법인카드", 105000, "가상 비품"]]);
  await expect(page.getByTestId("daily-sum")).toContainText("비용 지출 105,000원");
});

test("가등록: 앞 날짜에서는 '등록으로 바꾸기'가 막히고 까닭이 보임 · 바꾸기 → 되돌리기 · 오지 않음 → 되돌리기", async ({ page, request }) => {
  const p = (await call(request, "dailyEntrySave", { day: DAY, values: { type: "pre", course: "regular", student_name: "가상학생04", school_name: "가상초", grade: 5, class_name: "5B화" } }, S.ed)).row;
  await open(page, "dd-ed@test.kr", dayUrl(EMPTY));
  const conv = page.getByRole("button", { name: "가상학생04 등록으로 바꾸기" });
  await expect(conv).toBeDisabled();
  await expect(page.getByRole("note").filter({ hasText: "‘등록으로 바꾸기’가 꺼진 학생은 가등록한 날이 지금 보는 날짜(03-09 (월))보다 뒤입니다" })).toBeVisible();
  await expect(conv).toHaveAttribute("title", "가등록한 날(03-10 (화))이 지금 보는 날짜보다 뒤라 바꿀 수 없습니다");
  await page.getByRole("button", { name: "다음 날" }).click();
  await page.getByRole("button", { name: "다음 날" }).click();
  await expect(page.getByLabel("날짜", { exact: true })).toHaveValue(NEXT);
  const card = page.locator(".card").filter({ has: page.getByRole("heading", { name: "등록 대기(가등록)" }) });
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    await expect.poll(async () => (await audit(page)).findings.map((x) => `${x.rule} ${x.sig} ${x.sample}`)).toEqual([]);
    await card.scrollIntoViewIfNeeded();
    await expect(card).toBeInViewport();
    // 단추는 표 상자를 옆으로 밀지 않아도 보여야 한다(휴대폰에서 등록 처리)
    const box = (await page.getByRole("table", { name: "등록 대기" }).locator("xpath=..").boundingBox())!;
    for (const name of ["가상학생04 등록으로 바꾸기", "가상학생04 오지 않음"]) {
      const b = (await page.getByRole("button", { name }).boundingBox())!;
      expect(b.x + b.width, `${w}: ${name} 단추가 표 상자 안`).toBeLessThanOrEqual(box.x + box.width + 1);
    }
    await shot(page, `pending_${w}`);
    await page.evaluate(() => { for (let el: Element | null = document.querySelector("table.daily-g"); el; el = el.parentElement) el.scrollTop = 0; scrollTo(0, 0); });
  }
  await page.setViewportSize({ width: 1360, height: 860 });
  await page.getByRole("button", { name: "가상학생04 등록으로 바꾸기" }).click();
  await expect(cell(page, 1, "학생")).toHaveValue("가상학생04");
  await expect(cell(page, 1, "학급")).toHaveValue("5B화");
  await expect(page.getByRole("button", { name: "가상학생04 등록으로 바꾸기" })).toHaveCount(0);
  const made = (await dbRows(NEXT))[0];
  expect([made.kind, made.sub, made.course]).toEqual(["in", "new", "regular"]);
  expect((await db`select pre_id::int as p from daily.entries where id = ${made.id}`)[0].p).toBe(p.id);
  await page.locator(".daily-undo").getByRole("button", { name: "되돌리기" }).click();
  await expect(page.getByRole("button", { name: "가상학생04 등록으로 바꾸기" })).toBeEnabled();
  expect((await dbRows(NEXT))[0].deleted, "되돌리기 = 만든 등록 줄 삭제").toBe(true);
  await page.getByRole("button", { name: "가상학생04 오지 않음" }).click();
  await dlg(page, "오지 않음").getByRole("button", { name: "오지 않음" }).click();
  await expect(page.getByRole("button", { name: "가상학생04 오지 않음" })).toHaveCount(0);
  expect((await db`select pre_closed from daily.entries where id = ${p.id}`)[0].pre_closed).toBe(true);
  await page.locator(".daily-undo").getByRole("button", { name: "되돌리기" }).click();
  await expect(page.getByRole("button", { name: "가상학생04 오지 않음" })).toBeVisible();
  expect((await db`select pre_closed from daily.entries where id = ${p.id}`)[0].pre_closed).toBe(false);
});

test("열람: 입력 칸·단추가 잠기고 까닭이 보임", async ({ page }) => {
  await open(page, "dd-vw@test.kr", dayUrl(DAY));
  await expect(page.getByTestId("daily-lock")).toContainText("보기만 할 수 있는 권한(열람)입니다");
  await expect(page.locator(".head").getByRole("button", { name: "+ 그날 줄" })).toHaveCount(0);
  await expect(page.locator(".head .btn.pri"), "넣는 단추가 없는 계정은 [보기·인쇄]가 주 단추").toHaveText(["보기·인쇄"]);
  await expect(cell(page, 1, "학생")).toBeDisabled();
  await expect(page.getByRole("button", { name: "1번째 줄 삭제" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /등록으로 바꾸기/ })).toHaveCount(0);
  await widths(page, "열람", "viewer");
});

test("마감된 달: 머리에 '마감된 달' 칩·칸 잠김(입력자) · 관리자는 '마감 풀기' 뒤 고칠 수 있음", async ({ page, request, browser }) => {
  await call(request, "dailyEntrySave", { day: CLOSED, values: { type: "new", course: "regular", student_name: "가상학생05", amount: 300000 } }, S.ed);
  await call(request, "dailyMonthClose", { month: "2026-02" }, S.ad);
  await open(page, "dd-ed@test.kr", dayUrl(CLOSED));
  await expect(page.getByTestId("daily-closed")).toHaveText("마감된 달");
  await expect(page.getByTestId("daily-lock")).toContainText("마감된 달이라 고칠 수 없습니다");
  await expect(cell(page, 1, "학생")).toBeDisabled();
  await widths(page, "마감된 달", "closed");
  const ad = await (await browser.newContext({ baseURL: `${WEB}/`, locale: "ko-KR" })).newPage();
  await open(ad, "dd-ad@test.kr", dayUrl(CLOSED));
  await expect(ad.getByTestId("daily-lock")).toContainText("머리의 ‘마감 풀기’를 먼저 누르세요");
  await ad.getByRole("button", { name: "마감 풀기" }).click();
  await dlg(ad, "마감 풀기").getByRole("button", { name: "마감 풀기" }).click();
  await expect(ad.getByTestId("daily-closed")).toHaveCount(0);
  await expect(cell(ad, 1, "학생")).toBeEnabled();
  await ad.context().close();
});

test("101줄 날: 모두 보이고 학생수가 서버 계산과 같음", async ({ page, request }) => {
  test.setTimeout(90_000);
  const types = ["new", "re", "quit", "pause", "diag", "pre"], courses = ["regular", "special", "separate"];
  const rows = Array.from({ length: 101 }, (_, i) => {
    const t = types[i % 6];
    return { type: t, course: t === "diag" ? null : courses[i % 3], student_name: `가상학생${String(100 + i)}`, school_name: "가상중", grade: (i % 6) + 1, class_name: "9A(1)화",
      amount: t === "pre" ? null : t === "diag" ? 20000 : 300000, memo: "" };
  });
  expect((await call(request, "dailyEntryPaste", { day: BIG, rows }, S.ed)).added).toBe(101);
  const t0 = Date.now();
  await open(page, "dd-ed@test.kr", dayUrl(BIG));
  await expect(page.locator("table.daily-g").first().locator("tbody tr")).toHaveCount(101);
  console.log(`101줄 날 열기: ${Date.now() - t0}ms`);
  const srv = await call(request, "dailyDay", { day: BIG }, S.owner);
  await expect.poll(() => curCounts(page)).toEqual(["regular", "special", "separate", "total"].map((k) => srv.report.cur[k]));
  await widths(page, "101줄 날", "day101");
});

test("엑셀에서 붙여넣기: 한 줄이라도 틀리면 하나도 넣지 않고 몇 번째 줄이 왜 틀렸는지 · 고치면 모두 들어감", async ({ page }) => {
  await open(page, "dd-ed@test.kr", dayUrl(NEXT));
  const before = (await dbRows(NEXT)).length;
  await page.getByRole("button", { name: "엑셀에서 붙여넣기" }).click();
  const box = dlg(page, "엑셀에서 붙여넣기");
  const good = "신규\t정규\t가상학생20\t가상중\t2학년\t9A(1)화\t300,000\t가상 기록";
  await box.getByLabel("붙여 넣을 줄").fill([good, "신규\t없는유형\t가상학생21\t가상중\t2\t9A\t300000\t", "진단\t\t가상학생22\t가상초\t5\t\t\t"].join("\n"));
  await box.getByRole("button", { name: "넣기" }).click();
  await expect(box.getByRole("alert")).toContainText("2번째 줄 유형");
  expect((await dbRows(NEXT)).length, "전부 아니면 없음").toBe(before);
  await box.getByLabel("붙여 넣을 줄").fill([good, "재등록\t특강\t가상학생21\t가상중\t2\t9A\t300000\t", "진단\t\t가상학생22\t가상초\t5\t\t\t"].join("\n"));
  await box.getByRole("button", { name: "넣기" }).click();
  await expect(box).toHaveCount(0);
  await expect.poll(async () => (await dbRows(NEXT)).filter((r) => !r.deleted).map((r) => r.student_name)).toEqual(expect.arrayContaining(["가상학생20", "가상학생21", "가상학생22"]));
  await expect(cell(page, 1, "학생")).toBeVisible();
});

test("저장 실패·연결 끊김: 쓴 값은 화면에 남고 '저장 안 됨' · 연결되면 저절로 다시 보냄", async ({ page }) => {
  test.setTimeout(60_000);
  await open(page, "dd-ed@test.kr", dayUrl(DAY));
  let down = true;
  await page.route(API, (r) => (down && r.request().postDataJSON()?.action === "dailyEntrySave" ? r.abort() : r.continue()));
  await cell(page, 1, "기록").fill("가상 끊김 기록");
  await cell(page, 1, "기록").press("Tab");
  await expect(page.locator(".daily-lock.bad")).toContainText("저장하지 못한 줄 1개");
  await expect(toasts(page), "같은 말을 알림으로 겹치지 않음").toHaveCount(0);
  await expect(page.locator(".savest.bad")).toHaveText("저장 안 됨");
  await expect(page.locator(".daily-lock.bad")).toContainText("저장하지 못한 줄 1개");
  await expect(cell(page, 1, "기록")).toHaveValue("가상 끊김 기록");
  down = false;
  await expect.poll(async () => (await dbRows(DAY))[0].memo, { timeout: 20_000 }).toBe("가상 끊김 기록");
  await expect(page.locator(".savest.ok")).toHaveText("저장됨", { timeout: 10_000 });
});

test("끊겨 보관 중인 새 줄: 날짜를 옮기려 하면 묻고, 갔다 와도 그 줄이 보이며 연결되면 한 번만 들어감", async ({ page }) => {
  test.setTimeout(60_000);
  await open(page, "dd-ed@test.kr", dayUrl(HOLD));
  let down = true;
  await page.route(API, (r) => (down && r.request().postDataJSON()?.action === "dailyEntrySave" ? r.abort() : r.continue()));
  await page.locator(".head").getByRole("button", { name: "+ 그날 줄" }).click();
  await cell(page, 1, "유형").selectOption("regular");
  // 새 줄을 칸 차례대로 넣는 중(이름 전)은 오류가 아니다: 머리에 빨간 '저장 안 됨' 없이 그 줄 아래 회색 안내만(확인 검수 #138 낮음)
  await expect(page.getByTestId("daily-wait")).toHaveText("1번째 줄은 학생 이름을 넣으면 저장됩니다.");
  await expect(page.getByTestId("daily-wait")).toHaveClass(/soft/);
  await expect(page.locator(".savest.bad")).toHaveCount(0);
  // 머리는 '저장됨'이 아니라 경고색 '저장 안 된 줄 1개' — 누르면 그 줄의 빈 칸(학생)으로(항목 117 총괄 msg_841188919ae7)
  await expect(page.locator(".savest.ok")).toHaveCount(0);
  await expect(page.getByTestId("daily-unsaved")).toHaveText("저장 안 된 줄 1개");
  await expect(page.getByTestId("daily-unsaved")).toHaveClass(/warn/);
  await page.getByTestId("daily-unsaved").click();
  await expect(cell(page, 1, "학생")).toBeFocused();
  await cell(page, 1, "학생").fill("가상끊김01");
  await cell(page, 1, "학생").press("Tab");
  await expect(page.locator(".daily-lock.bad")).toContainText("저장하지 못한 줄 1개");
  await page.getByRole("button", { name: "다음 날" }).click();
  await dlg(page, "저장 안 된 줄").getByRole("button", { name: "옮기기" }).click();
  await expect(page.getByLabel("날짜", { exact: true })).toHaveValue("2026-03-04");
  await expect(cell(page, 1, "학생")).toHaveCount(0);
  await page.getByRole("button", { name: "전날" }).click();
  await expect(page.getByLabel("날짜", { exact: true })).toHaveValue(HOLD);
  await expect(cell(page, 1, "학생")).toHaveValue("가상끊김01");
  down = false;
  await expect.poll(async () => (await dbRows(HOLD)).map((r) => r.student_name), { timeout: 20_000 }).toEqual(["가상끊김01"]);
  await expect(page.locator(".savest.ok")).toHaveText("저장됨", { timeout: 10_000 });
  await expect(page.locator("table.daily-g").first().locator("tbody tr[data-row]")).toHaveCount(1);
});

// 항목 128(옛 운영 사이트에서 있었던 사고와 같은 원리): 서버는 새 줄을 넣었는데 화면은 응답을 못 받음(회선 바뀜).
// 화면은 '저장됨'을 띄우지 않고 쓴 값을 남긴 채 저절로 다시 보낸다 — 같은 열쇠라 서버는 한 줄만 두고, 응답을 못 받는 사이 더 고친 칸은 고침으로 이어 들어간다.
test("응답을 못 받은 새 줄(서버는 저장함): 성공 안내 없이 쓴 값이 남고, 다시 보내도 한 줄 · 그사이 고친 칸도 들어감", async ({ page }) => {
  test.setTimeout(60_000);
  const LOST = "2026-03-07";
  await open(page, "dd-ed@test.kr", dayUrl(LOST));
  let lose = true;
  const keys: string[] = [];
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON();
    if (b?.action !== "dailyEntrySave") return r.continue();
    if (b.id == null) keys.push(String(b.client_key ?? ""));
    if (!lose) return r.continue();
    await r.fetch(); // 서버까지는 가서 저장되고
    return r.abort(); // 응답만 화면에 오지 않음
  });
  await page.locator(".head").getByRole("button", { name: "+ 그날 줄" }).click();
  await cell(page, 1, "유형").selectOption("regular");
  await cell(page, 1, "학생").fill("가상응답잃음");
  await cell(page, 1, "학생").press("Tab");
  await expect(page.locator(".daily-lock.bad")).toContainText("저장하지 못한 줄 1개");
  await expect(toasts(page), "같은 말을 알림으로 겹치지 않음").toHaveCount(0);
  await expect(page.locator(".savest.bad")).toHaveText("저장 안 됨");
  await expect(page.locator(".savest.ok")).toHaveCount(0);
  await expect(cell(page, 1, "학생")).toHaveValue("가상응답잃음");
  await expect.poll(async () => (await dbRows(LOST)).length).toBe(1); // 서버에는 이미 한 줄
  await shot(page, "lost_response_held");
  // 응답을 못 받는 사이 기록 칸을 더 고침
  await cell(page, 1, "기록").fill("가상 그사이 기록");
  await cell(page, 1, "기록").press("Tab");
  await expect(cell(page, 1, "기록")).toHaveValue("가상 그사이 기록");
  await expect(page.locator(".savest.ok")).toHaveCount(0);
  lose = false;
  await expect.poll(async () => (await dbRows(LOST)).map((r) => [r.student_name, r.memo, r.deleted]), { timeout: 20_000 }).toEqual([["가상응답잃음", "가상 그사이 기록", false]]);
  await expect(page.locator(".savest.ok")).toHaveText("저장됨", { timeout: 10_000 });
  await expect(page.locator("table.daily-g").first().locator("tbody tr[data-row]")).toHaveCount(1);
  expect(keys.length).toBeGreaterThan(1);
  expect(new Set(keys).size, "다시 보낸 새 줄은 모두 같은 열쇠").toBe(1);
  expect(keys[0]).toMatch(/^[0-9a-f-]{36}$/);
  await page.unroute(API);
});

// 검수 지적 2: 응답을 못 받는 사이 다른 분이 그 새 줄의 같은 칸을 고침 → 다시 보낸 뒤 이어 보내는 내 고침은 처음 판(ver)으로 가서 충돌 창이 뜬다(조용히 덮지 않음)
test("응답을 못 받은 새 줄을 그사이 다른 분이 고침: 다시 보낸 뒤 덮지 않고 충돌 창", async ({ page, request }) => {
  test.setTimeout(60_000);
  const D2 = "2026-03-02";
  await open(page, "dd-ed@test.kr", dayUrl(D2));
  let lose = true;
  await page.route(API, async (r) => {
    if (r.request().postDataJSON()?.action !== "dailyEntrySave" || !lose) return r.continue();
    await r.fetch();
    return r.abort();
  });
  await page.locator(".head").getByRole("button", { name: "+ 그날 줄" }).click();
  await cell(page, 1, "유형").selectOption("regular");
  await cell(page, 1, "학생").fill("가상그사이");
  await cell(page, 1, "학생").press("Tab");
  await expect(page.locator(".savest.bad")).toHaveText("저장 안 됨");
  await expect.poll(async () => (await dbRows(D2)).length).toBe(1);
  const [r] = await dbRows(D2);
  await call(request, "dailyEntrySave", { id: r.id, ver: r.ver, values: { memo: "가상 다른 분 기록" } }, S.ad); // 다른 분이 먼저 고침
  await cell(page, 1, "기록").fill("가상 내 기록");
  await cell(page, 1, "기록").press("Tab");
  lose = false;
  const c = dlg(page, "다른 분이 먼저 바꿨습니다");
  await expect(c).toBeVisible({ timeout: 20_000 });
  await expect(c).toContainText("가상 다른 분 기록");
  await expect(c).toContainText("가상 내 기록");
  expect((await dbRows(D2)).map((x) => [x.student_name, x.memo])).toEqual([["가상그사이", "가상 다른 분 기록"]]); // 창이 뜬 동안 덮지 않음
  await c.getByRole("button", { name: "내 값으로 바꾸기" }).click();
  await expect.poll(async () => (await dbRows(D2)).map((x) => [x.student_name, x.memo])).toEqual([["가상그사이", "가상 내 기록"]]);
  await page.unroute(API);
});

test("두 사람이 같은 줄을 동시에 고침: 덮어쓰지 않고 충돌 창 → 내 값으로 바꾸기 / 그대로 두기", async ({ page, request }) => {
  await open(page, "dd-ed@test.kr", dayUrl(DAY));
  const [r] = await dbRows(DAY);
  await call(request, "dailyEntrySave", { id: r.id, ver: r.ver, values: { memo: "가상 다른 분 기록" } }, S.ad);
  await cell(page, 1, "기록").fill("가상 내 기록");
  await cell(page, 1, "기록").press("Tab");
  const c = dlg(page, "다른 분이 먼저 바꿨습니다");
  await expect(c).toContainText("가상 다른 분 기록");
  await expect(c).toContainText("가상 내 기록");
  await c.getByRole("button", { name: "내 값으로 바꾸기" }).click();
  await expect.poll(async () => (await dbRows(DAY))[0].memo).toBe("가상 내 기록");
  const [r2] = await dbRows(DAY);
  await call(request, "dailyEntrySave", { id: r2.id, ver: r2.ver, values: { memo: "가상 다른 분 둘째" } }, S.ad);
  await cell(page, 1, "기록").fill("가상 내 둘째");
  await cell(page, 1, "기록").press("Tab");
  await dlg(page, "다른 분이 먼저 바꿨습니다").getByRole("button", { name: "그대로 두기" }).click();
  await expect(cell(page, 1, "기록")).toHaveValue("가상 다른 분 둘째");
  expect((await dbRows(DAY))[0].memo).toBe("가상 다른 분 둘째");
});

test("두 줄이 함께 충돌: 창은 차례로 하나씩 · ✕ 로 닫으면 그 줄은 바로 풀리고 다음 창이 뜸 · 모두 닫은 뒤 고친 값이 저장됨", async ({ page, request }) => {
  test.setTimeout(60_000);
  const D3 = "2026-03-04";
  await call(request, "dailyEntryPaste", { day: D3, rows: [1, 2].map((i) => ({ type: "new", course: "regular", student_name: `가상겹침${i}`, school_name: "가상중", grade: 5, class_name: "", amount: 300000, memo: "" })) }, S.ad);
  await open(page, "dd-ed@test.kr", dayUrl(D3));
  await expect(cell(page, 2, "기록")).toBeVisible();
  for (const r of await dbRows(D3)) await call(request, "dailyEntrySave", { id: r.id, ver: r.ver, values: { memo: "가상 다른 분" } }, S.ad);
  let go = () => {}, sent = 0;
  const gate = new Promise<void>((ok) => { go = ok; });
  await page.route(API, async (r) => { if (r.request().postDataJSON()?.action === "dailyEntrySave") { sent++; await gate; } return r.continue(); });
  for (const n of [1, 2]) { await cell(page, n, "기록").fill(`가상 내 기록 ${n}`); await cell(page, n, "기록").press("Tab"); }
  await expect.poll(() => sent).toBe(2);
  go(); // 두 답이 함께 온다
  let first = 0;
  const c = page.locator("dialog[open]").filter({ has: page.getByTestId("daily-conflict") });
  for (const left of [2, 1]) {
    await expect(c, "한 번에 창 하나").toHaveCount(1);
    await expect(c).toContainText(left === 2 ? /가상겹침[12]/ : first === 1 ? "가상겹침2" : "가상겹침1");
    if (left === 2) first = (await c.textContent())!.includes("가상겹침1") ? 1 : 2;
    await conflictLook(page, c);
    await c.getByRole("button", { name: "닫기", exact: true }).click();
    if (left === 2) await expect(cell(page, first, "기록"), "다음 창이 열려 있어도 닫은 줄은 풀림").toHaveValue("가상 다른 분");
  }
  await expect(c).toHaveCount(0);
  for (const n of [1, 2]) await expect(cell(page, n, "기록")).toHaveValue("가상 다른 분");
  for (const n of [1, 2]) { await cell(page, n, "기록").fill(`가상 다시 ${n}`); await cell(page, n, "기록").press("Tab"); }
  await expect.poll(async () => (await dbRows(D3)).map((r) => r.memo).sort()).toEqual(["가상 다시 1", "가상 다시 2"]);
  await expect(page.locator(".savest.ok")).toHaveText("저장됨");
  await page.unroute(API);
});

test("보통 날 사진(1440·390) + 날짜 없는 주소는 오늘", async ({ page, browser }) => {
  await open(page, "dd-ed@test.kr", dayUrl(DAY));
  await expect(rep(page, "당일 변화")).toBeVisible();
  await widths(page, "보통 날", "normal_day");
  page = await (await browser.newContext({ baseURL: `${WEB}/`, locale: "ko-KR" })).newPage();
  await open(page, "dd-ed@test.kr", `/#/${WS}/daily`);
  const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
  await expect(page.getByLabel("날짜", { exact: true })).toHaveValue(today);
  await expect(page.getByRole("button", { name: "다음 날" })).toBeDisabled();
});
