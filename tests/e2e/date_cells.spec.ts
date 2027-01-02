// 날짜 칸 모두 쳐 보기(shared/ui/dateguard.ts, 총괄 2027-01-01). 자료는 모두 지어낸 가상 자료.
//   앞 넷 = 두 작업공간의 날짜 칸을 하나씩 열어 이어 치기 · 지우고 다시 · 구획마다 치기 · 덜 채움 · 두 자리 해 · 붙여넣기 · 달력에서 고르기 · 비우기.
//     그때 화면이 받는 change 를 세어 본 뒤 막는다(저장 · 불러오기는 가지 않음) — 칸마다 같은 약속인지 보는 걸음이라 자료가 바뀌면 안 된다.
//   뒤 넷 = 치는 도중에 바로 저장하거나 불러오던 칸(일일보고 날짜 · 명단 기준일 · 보낸 날 · 기준값 날짜)과 저장 단추가 있는 창을 진짜로 저장해 본다.
import { expect, type Locator, type Page, test } from "@playwright/test";
import { call, type J, OWNER, seedBase, seedNormal } from "./click_audit_seed";
import { openAs } from "./daily_kit";
import { diagPaper } from "./diag_kit";
import { resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { failShown } from "./toast_kit";
import { API } from "./urls";

const PR = 994, LOAD = { timeout: 45_000 }, S: J = {};
const day = (n: number) => new Date(Date.now() + 9 * 3600e3 + n * 864e5).toISOString().slice(0, 10), dig = (d: string) => d.replaceAll("-", "");
test.use({ viewport: { width: 1707, height: 897 } });
/** 날짜 칸의 차례는 브라우저 말을 따른다(한국어 = 연월일, GitHub 검사의 영어 = 월일연). 빈 칸에 쳐 보고 알아낸 뒤 그 차례로 친다 */
let YMD = true;
const typed = (d: string) => (YMD ? dig(d) : dig(d).slice(4) + dig(d).slice(0, 4));
const toYear = async (p: Page) => { if (!YMD) { await p.keyboard.press("ArrowRight"); await p.keyboard.press("ArrowRight"); } };
test.beforeEach(async ({ page: p }) => {
  await p.setContent('<input type="date" max="9999-12-31">'); const i = p.locator("input"); await i.focus(); await p.keyboard.type("20261112");
  YMD = (await i.inputValue()) === "2026-11-12"; await p.goto("about:blank");
});

test.beforeAll(async ({ request: rq }) => {
  test.setTimeout(300_000);
  resetDb();
  const { owner, me } = await seedBase(rq);
  Object.assign(S, await seedNormal(rq, owner, me), { owner });
  const A = (a: string, b: J = {}) => call(rq, owner, a, b, S.wsA), B = (a: string, b: J = {}) => call(rq, owner, a, b, S.wsB);
  const m = await A("classMeta");
  S.term = (m.terms as J[]).find((t) => t.name === "가상 학기")!.id; S.cls = (m.classes as J[])[0].id; S.course = (m.courses as J[])[0].id;
  // 학생 하나씩: 휴회 중(첫째) · 끝난 휴회(둘째) · 그만둠(셋째) · 반 없음(새 학생)
  const row = async (id: string) => ((await A("rosterList", { course_id: S.course })).rows as J[]).find((r) => r.student_id === id)!;
  for (const [i, start, end] of [[0, day(-3), null], [1, day(-6), day(-4)]] as [number, string, string | null][]) await A("classPauseSet", { course_id: S.course, student_id: S.ids[i], start, end, note: "", from_ver: (await row(S.ids[i])).ver });
  await A("rosterSave", { course_id: S.course, student_id: S.ids[2], field: "status", value: "left", from: "active", status_on: day(-2) });
  const late = (await A("studentSave", { name: "가상늦은이", center_id: S.cA })).id; await A("rosterAdd", { course_id: S.course, student_ids: [late] });
  await A("eventSave", { term_id: S.term, on_date: day(0), title: "가상 일정", client_key: "date-cells-ev-1" });
  for (const [d, regular] of [[day(-40), 100], [day(-3), 101]] as [string, number][]) await B("dailyBaselineSave", { day: d, regular, special: 10, separate: 5, memo: "가상" });
  S.paper = (await diagPaper(rq, owner, "가상 날짜 시험지", 40)).pid;
  await B("diagManualSave", { paper_id: S.paper, client_key: "date-cells-man-1", values: { taker_name: "가상응시", grade: "중3", class_name: "", test_date: day(0), mode: "sections", items: {}, sections: { Reading: 1 } } });
});

/** 날짜 칸 하나: 여는 걸음과 그 칸 */
interface Cell { what: string; path: string; open?: (p: Page) => Promise<unknown>; at: (p: Page) => Locator }
const dlg = (p: Page) => p.locator("dialog[open]").last();
const press = (name: string | RegExp) => (p: Page) => p.getByRole("button", { name, ...(typeof name === "string" ? { exact: true } : {}) }).first().click(LOAD);
const inDlg = (label: string | RegExp) => (p: Page) => dlg(p).getByLabel(label, typeof label === "string" ? { exact: true } : {}).and(p.locator('input[type="date"]')).first();
const tab = (name: string) => (p: Page) => dlg(p).getByRole("tab", { name }).click(LOAD);
const steps = (...f: ((p: Page) => Promise<unknown>)[]) => async (p: Page) => { for (const x of f) await x(p); };
const leftToo = (p: Page) => p.getByLabel("그만둔 학생도 보기").check(LOAD);
const failed = (p: Page, text: string) => failShown(p).filter({ hasText: text }).first();

/** 화면이 받을 change 를 적고 거기서 막는다(지킴이는 이보다 먼저 받는다). 떠날 때 저장하는 칸(실제 면접일)의 blur 도 막는다 */
const arm = (p: Page) => p.addInitScript(() => {
  const w = window as unknown as { __chg: string[] }; w.__chg = [];
  const isDate = (e: Event) => e.target instanceof HTMLInputElement && e.target.type === "date";
  document.addEventListener("change", (e) => { if (isDate(e)) { w.__chg.push((e.target as HTMLInputElement).value); e.stopImmediatePropagation(); } }, true);
  document.addEventListener("blur", (e) => { if (isDate(e)) e.stopImmediatePropagation(); }, true);
});
const sent = (p: Page) => p.evaluate(() => (window as unknown as { __chg: string[] }).__chg.splice(0));
const enter = (el: Locator) => el.evaluate((e: HTMLInputElement) => { e.blur(); e.focus(); });
const leave = (el: Locator) => el.evaluate((e: HTMLInputElement) => e.blur());
/** 연 · 월 · 일을 모두 지우고 첫 구획으로 */
async function wipe(p: Page) {
  const k = p.keyboard;
  await k.press("Backspace"); await k.press("ArrowRight"); await k.press("Backspace"); await k.press("ArrowRight"); await k.press("Backspace"); await k.press("ArrowLeft"); await k.press("ArrowLeft");
}
const paste = (el: Locator, text: string) => el.evaluate((e, t) => { const d = new DataTransfer(); d.setData("text", t); e.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); }, text);

async function walk(p: Page, c: Cell) {
  await p.goto(c.path); await expect(p.locator(".loading")).toHaveCount(0, LOAD);
  await c.open?.(p);
  const el = c.at(p), k = p.keyboard, is = (v: string, why: string) => expect(el, `${c.what}: ${why}`).toHaveValue(v);
  await expect(el, c.what).toBeVisible(LOAD); await p.waitForLoadState("networkidle"); await sent(p);
  await p.evaluate(() => document.querySelectorAll("#toasts .toast").forEach((x) => x.remove())); // 앞 칸의 알림을 이 칸의 것으로 세지 않게
  await el.evaluate((e: HTMLInputElement) => { e.blur(); if (e.min > "2026-03-15") e.min = "2025-12-31"; }); // 오늘 둘레 날짜로 만든 자료라 칸의 앞 제한(그만둔 날 등)이 치는 날짜보다 뒤면 막는 것이 맞다 → 제한을 앞으로 당긴다. 먼저 떠남: 창이 열리며 커서가 든 칸은 지킴이가 제한을 떼어 두었다가 떠날 때 도로 붙인다
  await enter(el); await k.type(typed("2026-03-15"), { delay: 20 });
  await is("2026-03-15", "이어 치기"); expect(await el.evaluate((e) => document.activeElement === e), `${c.what}: 치는 동안 커서가 그 칸에`).toBe(true);
  expect(await sent(p), `${c.what}: 치는 동안에는 보내지 않음`).toEqual([]);
  await leave(el); expect(await sent(p), `${c.what}: 떠날 때 한 번`).toEqual(["2026-03-15"]);
  await enter(el); await wipe(p); await is("", "지움"); await k.type(typed("2026-04-20"), { delay: 20 }); await leave(el);
  expect(await sent(p), `${c.what}: 지우고 다시`).toEqual(["2026-04-20"]);
  await enter(el); for (const x of YMD ? ["2026", "5", "7"] : ["5", "7", "2026"]) await k.type(x, { delay: 20 }); await is("2026-05-07", "구획마다 치기"); await leave(el);
  expect(await sent(p), `${c.what}: 구획마다 치기`).toEqual(["2026-05-07"]);
  await enter(el); await toYear(p); await k.press("Backspace"); await is("", "해만 지움"); await leave(el);
  await is("2026-05-07", "덜 채운 채 떠나면 있던 날짜"); await expect(failed(p, "다 채우지 않아"), c.what).toBeVisible(); expect(await sent(p), `${c.what}: 덜 채운 것은 안 보냄`).toEqual([]);
  await enter(el); await toYear(p); await k.type("27"); await k.press("ArrowRight"); await leave(el);
  await is("2026-05-07", "두 자리 해"); await expect(failed(p, "27년은 넣을 수 없습니다"), c.what).toBeVisible(); expect(await sent(p), `${c.what}: 0027년은 안 보냄`).toEqual([]);
  await enter(el); await paste(el, " 2026. 6. 8.(월) "); expect(await sent(p), `${c.what}: 붙여넣기는 바로`).toEqual(["2026-06-08"]);
  await paste(el, "가나다"); await is("2026-06-08", "읽을 수 없는 붙여넣기"); await expect(failed(p, "날짜로 읽을 수 없어"), c.what).toBeVisible(); expect(await sent(p)).toEqual([]);
  // 달력에서 고르기: 달력 그림을 누르고 고르면 브라우저가 값을 넣고 input · change 를 보낸다
  await el.evaluate((e: HTMLInputElement) => { e.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); e.value = "2026-07-09"; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(await sent(p), `${c.what}: 달력에서 고르면 바로`).toEqual(["2026-07-09"]);
  await enter(el); await wipe(p); await leave(el); await is("", "정말 비움"); expect(await sent(p), `${c.what}: 비우기는 그대로 됨`).toEqual([""]);
  for (let i = 0; i < 4 && await p.locator("dialog[open]").count(); i++) {
    const drop = p.getByRole("button", { name: /^버리고/ }).last();
    if (await drop.isVisible()) await drop.click(); else await k.press("Escape");
    await p.waitForTimeout(250);
  }
  // 쓰다 만 것을 버리고 다음 칸으로(창이 아닌 화면은 옮길 때 묻는다 — 답하지 않으면 다음 칸의 화면이 열리지 않음)
  await p.goto("/#/"); await p.waitForTimeout(250);
  const drop = p.getByRole("button", { name: /^버리고/ }).last();
  if (await drop.isVisible()) await drop.click();
}
function walks(title: string, cells: () => Cell[]) {
  test(title, async ({ page: p }) => {
    test.setTimeout(300_000); p.setDefaultTimeout(45_000);
    await arm(p); await openAs(p, OWNER.email, "/#/", 45_000);
    const bad: string[] = []; // 한 칸이 틀려도 나머지 칸을 끝까지 보고 한꺼번에 알린다
    for (const c of cells()) await test.step(c.what, async () => { try { await walk(p, c); } catch (e) { bad.push(`${c.what}: ${(e as Error).message.slice(0, 400)}`); await p.goto("about:blank"); } });
    expect(bad).toEqual([]);
  });
}
const cl = (s: string) => `/#/${S.wsA}/class/${S.term}/${s}`, kid = (i: number) => `가상학생${[11, 12, 13][i]}`;
walks("작업공간 A 시간표 · 일정 · 설정의 날짜 칸", () => [
  { what: "휴강 추가", path: cl("detail"), open: press("+ 휴강 추가"), at: inDlg("날짜") },
  { what: "회차 추가", path: cl("detail"), open: press("+ 회차 추가"), at: inDlg("날짜") },
  { what: "해설 날", path: cl("detail"), open: steps((p) => p.getByLabel("지난 회차 숨기기").uncheck(LOAD), press(/해설 날 바꾸기$/)), at: inDlg("해설 날") },
  { what: "여러 주 만들기", path: cl("summary"), open: press("여러 주 수업 한꺼번에 만들기"), at: inDlg("토요일 날짜") },
  { what: "일정 추가", path: cl("calendar"), open: press("+ 일정 추가"), at: inDlg("일정 날짜") },
  { what: "일정 고치기", path: cl("calendar"), open: press(/일정 가상 일정 고치기$/), at: inDlg("일정 날짜") },
  { what: "학기 시작일", path: cl("setup"), open: press("+ 학기 추가"), at: inDlg("시작일") },
  { what: "학기 끝나는 날", path: cl("setup"), open: press("+ 학기 추가"), at: inDlg("끝나는 날") },
]);
walks("작업공간 A 학생 · 반편성의 날짜 칸", () => [
  { what: "옮긴 날", path: cl("roster"), open: press(`반 옮기기·쉬기: ${kid(1)}`), at: inDlg("옮긴 날") },
  { what: "휴회 시작 날", path: cl("roster"), open: steps(press(`반 옮기기·쉬기: ${kid(1)}`), tab("휴회 · 복귀")), at: inDlg("휴회 시작 날") },
  { what: "휴회 복귀 날", path: cl("roster"), open: steps(press(`반 옮기기·쉬기: ${kid(1)}`), tab("휴회 · 복귀")), at: inDlg("휴회 복귀 날") },
  { what: "고칠 휴회 시작 날", path: cl("roster"), open: steps(press(`반 옮기기·쉬기: ${kid(1)}`), tab("휴회 · 복귀"), press(/휴회 고치기$/)), at: inDlg("고칠 휴회 시작 날") },
  { what: "고칠 복귀 날", path: cl("roster"), open: steps(press(`반 옮기기·쉬기: ${kid(1)}`), tab("휴회 · 복귀"), press(/휴회 고치기$/)), at: inDlg("고칠 복귀 날") },
  { what: "휴회 중인 학생의 복귀 날", path: cl("roster"), open: steps(press(`반 옮기기·쉬기: ${kid(0)}`), tab("휴회 · 복귀")), at: inDlg("복귀 날") },
  { what: "그만둔 날", path: cl("roster"), open: press(`${kid(1)} 그만둠`), at: inDlg("그만둔 날") },
  { what: "다시 듣는 날", path: cl("roster"), open: steps(leftToo, press(`${kid(2)} 다시 수강`)), at: inDlg("다시 듣는 날") },
  { what: "다시 듣는 날(앞뒤 제한이 같은 해)", path: cl("roster"), open: steps(leftToo, press(`${kid(2)} 다시 수강`), (p) => inDlg("다시 듣는 날")(p).evaluate((e: HTMLInputElement) => { e.blur(); e.min = "2026-01-01"; e.max = "2026-12-31"; })), at: inDlg("다시 듣는 날") },
  { what: "들어온 날", path: cl("roster"), open: (p) => p.locator("main table").getByLabel("가상늦은이 반", { exact: true }).selectOption({ index: 1 }), at: inDlg("들어온 날") },
]);
walks("작업공간 A 평가 · 리포트 · 특이사항 · 모의면접 · 모의고사 · 바뀐 내역의 날짜 칸", () => [
  { what: "명단 기준일", path: cl("dash"), at: (p) => p.getByLabel("명단 기준일", { exact: true }) },
  { what: "조치 기록 날짜", path: cl("care"), open: press("조치 기록 쓰기"), at: inDlg("날짜") },
  { what: "안내장 보낸 날", path: cl(`reportsend/${S.cls}/1`), at: (p) => p.getByLabel(/ 보낸 날$/).first() },
  { what: "특이사항 날짜", path: cl("incidents"), open: press("+ 특이사항 쓰기"), at: inDlg("날짜") },
  { what: "요청 날짜", path: cl("requests"), open: press("+ 요청 쓰기"), at: inDlg("날짜") },
  { what: "모의면접 날짜(영재학교)", path: `/#/${S.wsA}/interview/mock`, open: press("+ 날짜 추가"), at: inDlg("날짜") },
  { what: "모의면접 날짜(과학고)", path: `/#/${S.wsA}/interview/mock?kind=sci`, open: press("+ 날짜 추가"), at: inDlg("날짜") },
  { what: "실제 면접일", path: `/#/${S.wsA}/interview/mock?kind=sci`, at: (p) => p.getByLabel(/ 실제 면접일$/).first() },
  { what: "모의고사 시행일", path: `/#/${S.wsA}/mock/${S.mock}/settings`, at: (p) => p.getByLabel("시행일", { exact: true }) },
  { what: "바뀐 내역 시작 날짜", path: `/#/${S.wsA}/admin/logs`, at: (p) => p.getByLabel("시작 날짜", { exact: true }) },
  { what: "바뀐 내역 끝 날짜", path: `/#/${S.wsA}/admin/logs`, at: (p) => p.getByLabel("끝 날짜", { exact: true }) },
]);
walks("작업공간 B 일일보고 · 진단 · 모의면접의 날짜 칸", () => [
  { what: "일일보고 날짜", path: `/#/${S.wsB}/daily/day`, at: (p) => p.getByLabel("날짜", { exact: true }) },
  { what: "월별 보고 날짜", path: `/#/${S.wsB}/daily/month`, at: (p) => p.getByLabel("날짜", { exact: true }) },
  { what: "학생수 보정 날짜", path: `/#/${S.wsB}/daily/settings`, at: (p) => p.getByLabel("학생수 보정 날짜", { exact: true }) },
  { what: "학생수 보정 넣기", path: `/#/${S.wsB}/daily/settings`, open: press("+ 학생수 보정"), at: inDlg(/날짜\(그 날 끝\)$/) },
  { what: "점수 직접 넣기 응시일", path: `/#/${S.wsB}/diag/manual?p=${S.paper}`, at: (p) => p.getByLabel("응시일", { exact: true }) },
  { what: "응시 기록 고치기 응시일", path: `/#/${S.wsB}/diag/attempts?p=${S.paper}`, open: press("가상응시 고치기"), at: inDlg("응시일") },
  { what: "모의면접 날짜(작업공간 B)", path: `/#/${S.wsB}/interview/mock`, open: press("+ 날짜 추가"), at: inDlg("날짜") },
]);

/** 그동안 간 요청 가운데 날짜가 든 것(동작 이름과 날짜들) */
function dated(p: Page): string[] {
  const out: string[] = [];
  p.on("request", (r) => { const t = r.postData() ?? "", a = /"action":"(\w+)"/.exec(t)?.[1], d = t.match(/\d{1,6}-\d\d-\d\d/g); if (a && d) out.push(`${a} ${[...new Set(d)].join(",")}`); });
  return out;
}
test("일일보고 날짜를 손으로 침: 그 날로 옮기고 앞 해를 부르지 않음 · 명단 기준일: 0202년 명단이 남지 않음", async ({ page: p }) => {
  test.setTimeout(150_000); await openAs(p, OWNER.email, `/#/${S.wsB}/daily/day?d=${day(-1)}`, 45_000);
  const reqs = dated(p), d = p.getByLabel("날짜", { exact: true }), to = day(-11);
  await expect(d).toHaveValue(day(-1), LOAD); await enter(d); await p.keyboard.type(typed(to), { delay: 60 });
  await d.press("Enter"); await expect.poll(() => p.evaluate(() => location.hash)).toContain(`d=${to}`); await expect(d).toHaveValue(to); await expect(p.locator(".loading")).toHaveCount(0, LOAD);
  await expect(p.getByRole("group", { name: "조건" }), "요일도 그 날의 것").toContainText(`(${"일월화수목금토"[new Date(`${to}T00:00:00Z`).getUTCDay()]})`);
  await prPhoto(p, PR, "daily-date"); await prPhoto(p, PR, "daily-date-1280", 1280);
  expect(reqs.filter((x) => /\b0\d{3}-/.test(x)), "0002년을 부르지 않음").toEqual([]);
  await p.goto(cl("dash")); const o = p.getByLabel("명단 기준일", { exact: true }); await expect(o).toBeVisible(LOAD); reqs.length = 0;
  // 앞서 고른 날의 명단이 치는 도중에 늦게 와 화면이 다시 그려져도, 치던 날짜가 앞 날짜로 덮이지 않는다
  let go = () => {}; const gate = new Promise<void>((ok) => { go = ok; }), old = (t: string | null) => !!t?.includes('"evalClass"') && t.includes(day(-1));
  await p.route((u) => u.href === API, async (r) => { if (old(r.request().postData())) await gate; await r.continue(); });
  await o.fill(day(-1)); await expect.poll(() => p.evaluate(() => location.hash)).toContain(`on=${day(-1)}`); await expect.poll(() => reqs).toContain(`evalClass ${day(-1)}`); reqs.length = 0;
  await enter(o); await p.keyboard.type(typed(to).slice(0, 5), { delay: 60 });
  { const came = p.waitForResponse((r) => old(r.request().postData())); go(); await (await came).finished(); await p.waitForTimeout(300); }
  await p.keyboard.type(typed(to).slice(5), { delay: 60 }); expect(reqs, "치는 동안 명단을 부르지 않음").toEqual([]);
  await o.press("Enter"); await expect.poll(() => reqs.filter((x) => x.startsWith("evalClass"))).toEqual([`evalClass ${to}`]); await expect(o).toHaveValue(to);
  await expect(p.locator(".loading")).toHaveCount(0, LOAD); await prPhoto(p, PR, "roster-date"); await prPhoto(p, PR, "roster-date-1280", 1280);
});
test("안내장 보낸 날: 있던 날짜를 이어 쳐 고치면 저장은 한 번 · 덜 채우고 떠나면 그대로(지워지지 않음)", async ({ page: p }) => {
  test.setTimeout(150_000); await openAs(p, OWNER.email, cl(`reportsend/${S.cls}/1`), 45_000);
  const c = p.getByLabel(/ 보낸 날$/).first(), saved = () => p.waitForResponse((r) => (r.request().postData() ?? "").includes('"sendSave"'));
  await expect(c).toBeVisible(LOAD); { const w = saved(); await c.fill(day(-5)); await w; }
  const reqs = dated(p); await enter(c); await p.keyboard.type(typed(day(-1)), { delay: 60 }); { const w = saved(); await p.keyboard.press("Enter"); await w; }
  expect(reqs.filter((x) => x.startsWith("sendSave")).map((x) => x.split(" ")[1].split(",")[0])).toEqual([day(-1)]);
  // 다 친 뒤 Tab 한 번(커서는 칸 안 달력 그림으로 감)에도 저장이 간다
  reqs.length = 0; await enter(c); await p.keyboard.type(typed(day(-2)), { delay: 60 }); { const w = saved(); await p.keyboard.press("Tab"); await w; }
  expect(reqs.filter((x) => x.startsWith("sendSave")).map((x) => x.split(" ")[1].split(",")[0])).toEqual([day(-2)]);
  // 덜 친 채 새로 고치면 묻는다. 그대로 둔 칸은 묻지 않는다
  const asks = () => p.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
  await p.locator(".main h1, .main h2").first().click(); await expect.poll(asks, LOAD).toBe(false);
  await enter(c); expect(await asks()).toBe(false); await p.keyboard.press("Backspace"); expect(await asks()).toBe(true); await p.locator(".main h1, .main h2").first().click();
  await expect(failed(p, "다 채우지 않아")).toBeVisible(); await prPhoto(p, PR, "half-date"); await prPhoto(p, PR, "half-date-1280", 1280);
  await p.reload(); await expect(c).toHaveValue(day(-2), LOAD);
});
test("기준값 날짜: 다 친 뒤에 한 번만 물음 · 취소하면 있던 날짜", async ({ page: p }) => {
  test.setTimeout(120_000); await openAs(p, OWNER.email, `/#/${S.wsB}/daily/settings`, 45_000);
  const c = p.getByLabel("학생수 보정 날짜", { exact: true }), was = day(-3), ask = p.getByRole("dialog", { name: "지난 날 학생수가 바뀝니다" });
  await expect(c).toHaveValue(was, LOAD); await enter(c); await p.keyboard.type(typed(day(-5)), { delay: 60 }); await expect(ask, "치는 동안에는 묻지 않음").toHaveCount(0);
  await leave(c); await expect(ask).toHaveCount(1, LOAD); await ask.getByRole("button", { name: "취소" }).click(); await expect(c).toHaveValue(was);
});
test("창의 저장 단추: 덜 채운 채 누르면 저장하지 않고 알림 → 다시 이어 쳐 저장 · 그 날짜로 들어감", async ({ page: p, request: rq }) => {
  test.setTimeout(120_000); await openAs(p, OWNER.email, cl("incidents"), 45_000); await press("+ 특이사항 쓰기")(p);
  const c = inDlg("날짜")(p), reqs = dated(p), save = dlg(p).getByRole("button", { name: "특이사항 쓰기" }), saves = () => reqs.filter((x) => x.startsWith("incidentSave")), now = await c.inputValue();
  await dlg(p).getByLabel("내용").fill("가상 날짜 칸 시험"); await enter(c); await p.keyboard.type("2026"); await p.keyboard.press("Backspace"); await save.click();
  await expect(failed(p, "다 채우지 않아")).toBeVisible(); await expect(c).toHaveValue(now); expect(saves()).toEqual([]);
  await enter(c); await p.keyboard.type(typed(day(-9)), { delay: 30 }); await prPhoto(p, PR, "no-end-date"); await prPhoto(p, PR, "no-end-date-1280", 1280);
  await save.click(); await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD); expect(saves()).toEqual([`incidentSave ${day(-9)}`]);
  void rq;
});
