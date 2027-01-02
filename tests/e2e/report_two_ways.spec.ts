// 학생 리포트를 두 길로 걸음 — '거른 채로 함' · '답이 오기 전에 다음 일을 함'.
//   반 · 학기를 잇달아 바꿈, 보낸 때 것을 잇달아 엶, 총평 · 실행 계획 · 보낸 날의 저장 답이 늦은 사이 다른 학생 · 다른 반 · 다른 학기로, 삭제 답이 늦은 사이 다른 학기로, 학생을 이름 · 반으로 추린 채 리포트를 만듦. 자료는 모두 가상.
import { expect as base, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdNext } from "./hold_kit";
import { API } from "./urls";

const expect = base.configure({ timeout: 20_000 }), OWNER = "owner@test.kr", S: J = {}, shot = shooter("report_two_ways"), KIDS = ["가상길갑", "가상길을", "가상길병", "가상길정"]; // 앞 둘 = 가반, 뒤 둘 = 나반
const call = (rq: APIRequestContext, a: string, b: J = {}) => apiCall(rq, a, b, S.owner, "weiz");
test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(180_000); resetDb(); const rq = S.rq = await playwright.request.newContext();
  S.owner = await token(rq, OWNER, "원장");
  await call(rq, "classSetup", { kind: "course", name: "가상 두길과정" }); S.course = (await call(rq, "classMeta")).courses[0].id;
  for (const [name, a, b] of [["1차", "2026-03-01", "2026-03-31"], ["2차", "2026-04-01", "2026-04-30"]]) await call(rq, "classSetup", { kind: "term", course_id: S.course, name, starts_on: a, ends_on: b });
  await call(rq, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  for (const name of ["가상가반", "가상나반"]) await call(rq, "classSetup", { kind: "class", course_id: S.course, name });
  const m = await call(rq, "classMeta"), id = (L: J[], n: string) => L.find((x) => x.name === n)!.id as number;
  S.t1 = id(m.terms, "1차"); S.t2 = id(m.terms, "2차"); S.cls = [id(m.classes, "가상가반"), id(m.classes, "가상나반")]; S.stu = [];
  for (const [i, name] of KIDS.entries()) {
    const s = await call(rq, "studentSave", { name }); S.stu.push(s.id); await call(rq, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
    const r = ((await call(rq, "rosterList", { course_id: S.course })).rows as J[]).find((x) => x.student_id === s.id)!; await call(rq, "rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: S.cls[i < 2 ? 0 : 1] });
  }
  for (const [t, d] of [["t1", "2026-03-07"], ["t2", "2026-04-04"]] as const) {
    const x = await call(rq, "sessionSave", { term_id: S[t], on_date: d, start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: (S.cls as number[]).map((class_id) => ({ class_id, subject_id: id(m.subjects, "대수"), staff_id: null, note: "" })) });
    S[`${t} ses`] = (x.sessions as J[]).find((y) => y.on_date === d)!.id;
    for (const i of KIDS.keys()) for (const [field, v] of [["att", "출석"], ["hw", "D"]]) await mark(i, field, v, t);
    await make(t, `${t} 가상 리포트`);
  }
});
test.afterAll(() => S.rq?.dispose());
const mark = (i: number, field: string, value: string, t = "t1") => call(S.rq, "recordsPaste", { session_id: S[`${t} ses`], class_id: S.cls[i < 2 ? 0 : 1], field, rows: [{ student_id: S.stu[i], value }] });
const make = (t: string, name: string) => { const on = t === "t1" ? "2026-03-07" : "2026-04-04"; return call(S.rq, "reportSetSave", { term_id: S[t], name, mocks_only: false, from: { term_id: S[t], on }, to: { term_id: S[t], on }, mock_ids: [], target: "all", class_ids: [], student_ids: [] }); };
const sets = async (t: string) => ((await call(S.rq, "reportSets", { term_id: S[t] })).sets as J[]).filter((s) => s.term_id === S[t]);

const at = (t: string, c = 0, menu = "report", q = "") => `#/weiz/class/${S[t]}/${menu}/${S.cls[c]}/1${q}`, go = (p: Page, h: string) => p.evaluate((x) => { location.hash = x; }, h), late = (p: Page) => p.waitForTimeout(1200);
const list = (p: Page) => p.getByRole("table", { name: "학생 리포트 목록" }), row = (p: Page, i: number) => p.locator(`tr[data-stu="${S.stu[i]}"]`), toasts = (p: Page) => p.locator("#toasts"), was = (p: Page) => p.getByRole("dialog", { name: "보낸 때의 학생 리포트" });
/** pred 에 맞는 action 의 첫 답을 붙잡음(got = 그 action 으로 보낸 것 모두) */
async function hold(p: Page, action: string, pred: (b: J) => boolean = () => true, fake?: { status: number; json: J }) {
  let free = () => {}, n = 0; const gate = new Promise<void>((ok) => { free = ok; }), got: J[] = [];
  await p.route(API, async (r) => {
    const b = r.request().postDataJSON() as J | null; if (b?.action !== action) return r.fallback();
    got.push(b); if (n || !pred(b)) return r.fallback(); n++;
    if (fake) { await gate; return r.fulfill(fake); } const res = await r.fetch(); await gate; return r.fulfill({ response: res });
  });
  return { free: () => free(), sent: () => n, got };
}
const open = (p: Page, h: string) => openAs(p, OWNER, `/${h}`, 60_000);

test("반을 잇달아 바꿈(앞 반의 답이 늦음): 나중에 고른 반의 학생 · 인쇄도 그 반", async ({ page: p }) => {
  await open(p, "#/weiz/home"); const h = await hold(p, "reportData", (b) => b.class_id === S.cls[0]);
  await go(p, at("t1", 0)); await expect.poll(h.sent).toBe(1); await go(p, at("t1", 1)); await expect(row(p, 2)).toBeVisible(); h.free(); await late(p); await shot(p, "1_반_잇달아");
  await expect(row(p, 2)).toBeVisible(); await expect(row(p, 0)).toHaveCount(0);
  await p.evaluate(() => { window.print = () => {}; }); await p.getByRole("button", { name: /^반 전체 인쇄 \(2명\)/ }).click(); const paper = p.locator("#paper-print"); await expect(paper.locator(".rp-page").first()).toBeAttached();
  const t = await paper.innerText(); expect([t.includes(KIDS[2]), t.includes(KIDS[0])]).toEqual([true, false]);
});
test("고른 학생이 있는 채 다른 반 · 다른 학기로: 고른 것이 따라가지 않음 · 차례를 바꿔도 고른 학생만 인쇄", async ({ page: p }) => {
  await open(p, at("t1", 0)); await row(p, 1).getByRole("checkbox").check(); await expect(p.getByRole("button", { name: "고른 학생 인쇄 (1명)" })).toBeEnabled();
  await list(p).locator("th").filter({ hasText: "학생" }).first().click(); await p.evaluate(() => { window.print = () => {}; }); await p.getByRole("button", { name: "고른 학생 인쇄 (1명)" }).click();
  const paper = p.locator("#paper-print"); await expect(paper.locator(".rp-page").first()).toBeAttached(); const t = await paper.innerText(); expect([t.includes(KIDS[1]), t.includes(KIDS[0])]).toEqual([true, false]); await p.evaluate(() => dispatchEvent(new Event("afterprint")));
  for (const h of [at("t1", 1), at("t2", 0), at("t1", 0)]) { await go(p, h); await expect(list(p).locator("tbody tr").first()).toBeVisible(); await expect(p.getByRole("button", { name: /^고른 학생 인쇄/ })).toBeDisabled(); }
});
test("보낸 때 것을 잇달아 엶(앞 학생의 답이 늦음): 나중에 연 학생의 것이 보이고, 그 학생의 것이 인쇄됨", async ({ page: p }) => {
  for (const i of [0, 1]) { await call(S.rq, "sendSave", { term_id: S.t1, student_id: S.stu[i], kind: "report", k: 1, field: "sent_on", value: "2026-03-28", from: "" }); await mark(i, "hw", "A"); }
  await open(p, at("t1", 0)); await expect(row(p, 1).getByRole("button", { name: "보낸 때 것 보기" })).toBeVisible();
  const h = await hold(p, "reportSentPaper", (b) => b.student_id === S.stu[0]); await row(p, 0).getByRole("button", { name: "보낸 때 것 보기" }).click(); await expect.poll(h.sent).toBe(1);
  await p.goBack(); await expect(was(p)).toHaveCount(0); await row(p, 1).getByRole("button", { name: "보낸 때 것 보기" }).click(); await expect(was(p).getByTestId("rp-was")).toBeVisible(); h.free(); await late(p); await shot(p, "3_보낸때것_잇달아");
  await expect(was(p)).toContainText(KIDS[1]); await expect(was(p)).not.toContainText(KIDS[0]);
  await p.evaluate(() => { window.print = () => {}; }); await was(p).getByRole("button", { name: "인쇄", exact: true }).click(); const paper = p.locator("#paper-print");
  await expect(paper.locator(".rp-page").first(), "누르면 인쇄됨").toBeAttached(); expect(await paper.innerText()).toContain(KIDS[1]);
});
const pen = (p: Page, i: number) => row(p, i).getByRole("button", { name: /총평|쓰기/ }).last(), sheet = (p: Page, i: number) => p.getByRole("dialog").filter({ hasText: KIDS[i] });
for (const [what, act, label] of [["총평", "reportTextSave", "총평"], ["실행 계획", "reportPlanSave", "실행 계획 1 제목"]] as const)
  test(`${what} 저장 답이 오기 전에 다른 학생의 창을 열어 글을 침: 그 글이 그대로 있고, 저마다 누른 학생에게 저장됨`, async ({ page: p }) => {
    await open(p, at("t1", 0)); await pen(p, 0).click(); const a = sheet(p, 0), b = sheet(p, 1); await expect(a.getByLabel(label, { exact: true })).toBeVisible();
    const h = await hold(p, act, (x) => x.student_id === S.stu[0]); await a.getByLabel(label, { exact: true }).fill(`갑의 가상 ${what}`); await a.getByLabel(label, { exact: true }).blur(); await expect.poll(h.sent).toBe(1);
    await a.getByRole("button", { name: "닫기", exact: true }).first().click(); await expect(a).toHaveCount(0); await pen(p, 1).click(); await b.getByLabel(label, { exact: true }).fill(`을에게 치던 ${what}`); h.free(); await late(p); await shot(p, `4_${what.replace(" ", "")}_다른학생`);
    await expect(b.getByLabel(label, { exact: true })).toHaveValue(`을에게 치던 ${what}`); await b.getByLabel(label, { exact: true }).blur(); await expect.poll(() => h.got.length).toBe(2); await late(p);
    expect(h.got.map((x) => [x.student_id, x.body ?? x.value, x.term_id])).toEqual([[S.stu[0], `갑의 가상 ${what}`, S.t1], [S.stu[1], `을에게 치던 ${what}`, S.t1]]);
    await p.reload(); for (const i of [0, 1]) { await pen(p, i).click(); await expect(sheet(p, i).getByLabel(label, { exact: true })).toHaveValue(i ? `을에게 치던 ${what}` : `갑의 가상 ${what}`); await sheet(p, i).getByRole("button", { name: "닫기", exact: true }).first().click(); }
  });
test("실행 계획 저장 답이 오기 전에 다른 학기의 같은 학생 창을 엶: 그 학기의 계획은 그대로", async ({ page: p }) => {
  const label = "실행 계획 2 제목"; await open(p, at("t1", 0)); await pen(p, 0).click(); const a = sheet(p, 0); const h = await hold(p, "reportPlanSave");
  await a.getByLabel(label, { exact: true }).fill("1차에만 적은 가상 계획"); await a.getByLabel(label, { exact: true }).blur(); await expect.poll(h.sent).toBe(1); await a.getByRole("button", { name: "닫기", exact: true }).first().click();
  await go(p, at("t2", 0)); await expect(list(p)).toBeVisible(); await pen(p, 0).click(); await expect(a.getByLabel(label, { exact: true })).toHaveValue(""); h.free(); await late(p); await shot(p, "5_계획_다른학기"); await expect(a.getByLabel(label, { exact: true })).toHaveValue("");
  const plans = async (t: string) => ((await call(S.rq, "reportExtra", { term_id: S[t], k: 1 })).plans as J[]).filter((x) => x.line === 2).map((x) => x.title); expect([await plans("t1"), await plans("t2")]).toEqual([["1차에만 적은 가상 계획"], []]);
});
test("보낸 날 저장 답이 오기 전에 다른 반 · 다른 학기의 발송 기록으로: 그쪽 칸은 비어 있고, 돌아오면 넣은 날", async ({ page: p }) => {
  await open(p, at("t2", 0, "reportsend")); const day = (i: number) => p.getByLabel(`${KIDS[i]} 보낸 날`, { exact: true }); await expect(day(0)).toHaveValue(""); const h = await hold(p, "sendSave");
  await day(0).fill("2026-04-20"); await expect.poll(h.sent).toBe(1); await go(p, at("t2", 1, "reportsend")); await expect(day(2)).toHaveValue(""); h.free(); await late(p); await shot(p, "6_보낸날_다른반"); await expect(day(2)).toHaveValue(""); await expect(day(3)).toHaveValue("");
  await go(p, at("t2", 0, "reportsend")); await expect(day(0)).toHaveValue("2026-04-20"); await expect(day(1)).toHaveValue("");
  const sent = ((await call(S.rq, "reportExtra", { term_id: S.t2, k: 1 })).sends as J[]).filter((x) => x.sent_on); expect(sent.map((x) => [x.student_id, x.sent_on])).toEqual([[S.stu[0], "2026-04-20"]]);
});
test("리포트 삭제 답이 오기 전에 다른 학기의 목록으로: 누른 것만 삭제되고, 두 학기의 목록이 저마다 맞음", async ({ page: p }) => {
  await make("t1", "지울 가상 리포트"); await open(p, `#/weiz/class/${S.t1}/report`); const made = p.getByRole("table", { name: "만든 리포트 목록" }); const h = await hold(p, "reportSetDelete");
  await p.getByRole("button", { name: "지울 가상 리포트 삭제" }).click(); await p.getByRole("dialog", { name: "리포트를 삭제할까요?" }).getByRole("button", { name: "삭제", exact: true }).click(); await expect.poll(h.sent).toBe(1);
  await go(p, `#/weiz/class/${S.t2}/report`); await expect(made).toContainText("t2 가상 리포트"); h.free(); await expect(toasts(p)).toContainText("삭제했습니다"); await late(p); await shot(p, "7_삭제_다른학기"); await expect(made).toContainText("t2 가상 리포트"); await expect(made, "목록은 이 과정의 모든 학기 것").toContainText("t1 가상 리포트"); await expect(made).not.toContainText("지울 가상 리포트");
  await go(p, `#/weiz/class/${S.t1}/report`); await expect(made).toContainText("t1 가상 리포트"); await expect(made).not.toContainText("지울 가상 리포트"); expect([(await sets("t1")).length, (await sets("t2")).length]).toEqual([1, 1]);
});
test("한 학기의 목록을 못 받은 채 다른 학기로: 앞 학기의 오류가 남지 않고 그 학기의 목록이 보임", async ({ page: p }) => {
  await open(p, "#/weiz/home"); const h = await hold(p, "reportSets", (b) => b.term_id === S.t2, { status: 500, json: { ok: false, error: "가상 서버 오류" } }); h.free();
  await go(p, `#/weiz/class/${S.t2}/report`); await expect(p.locator(".content")).toContainText("가상 서버 오류"); await go(p, `#/weiz/class/${S.t1}/report`); await late(p); await shot(p, "8_오류뒤_다른학기");
  await expect(p.getByRole("table", { name: "만든 리포트 목록" })).toContainText("t1 가상 리포트"); await expect(p.locator(".content")).not.toContainText("가상 서버 오류");
});
test("학생을 반 · 이름으로 추린 채 골라 리포트를 만듦: 창에 적힌 수 = 고른 수(안 보이는 학생 포함) = 만든 명단", async ({ page: p }) => {
  await open(p, `#/weiz/class/${S.t1}/report`); await p.getByRole("button", { name: "리포트 만들기" }).click(); const d = p.getByRole("dialog", { name: "리포트 만들기" }), ok = d.getByRole("button", { name: "만들기", exact: true });
  await d.getByLabel("리포트 이름").fill("추려 만든 가상 리포트"); await d.getByRole("radio", { name: "학생" }).check(); await d.getByLabel("학생 이름 검색").fill(KIDS[0]); await expect(d.locator(".picks.kids label")).toHaveCount(1); await d.locator(".picks.kids input").check();
  await d.getByLabel("학생 이름 검색").fill(""); await d.getByLabel("반으로 추리기").selectOption({ label: "가상나반" }); await expect(d.locator(".picks.kids label"), "이미 고른 학생은 추려도 맨 위에 남음").toHaveCount(3); await d.locator(".picks.kids input").nth(1).check();
  await shot(p, "9_추린채_만들기"); await expect(d.locator("fieldset").filter({ hasText: "누구 것" }).locator("legend")).toContainText("2명");
  const h = await hold(p, "reportSetSave"); await ok.click(); await expect.poll(h.sent).toBe(1); await expect(d.getByRole("button", { name: "취소" }), "저장 중에는 닫지 못함").toBeVisible(); h.free(); await expect(d).toHaveCount(0);
  const made = ((await call(S.rq, "reportSets", { term_id: S.t1 })).sets as J[]).find((s) => s.name === "추려 만든 가상 리포트")!; expect([made.n, (made.student_ids as string[]).length]).toEqual([2, 2]); expect(made.student_ids).toContain(S.stu[0]);
});

// 목록 121번: 저장한 바로 뒤(목록이 새로 오기 전) 같은 리포트를 다시 엶
test("리포트 범위를 고쳐 저장한 바로 뒤 다시 [범위 고치기]: 방금 저장한 이름으로 열리고 이어 저장됨", async ({ page: p }) => {
  await make("t1", "다시 열 가상 리포트"); await open(p, `#/weiz/class/${S.t1}/report`); const d = p.getByRole("dialog", { name: "리포트 범위 고치기" }), name = d.getByLabel("리포트 이름"), put = () => d.getByRole("button", { name: "저장", exact: true }).click();
  await p.getByRole("button", { name: "다시 열 가상 리포트 범위 고치기" }).click(); await name.fill("방금 고친 가상 리포트"); const h = await holdNext(p, "reportSets"); await put(); await expect(d).toHaveCount(0); await expect.poll(h.held).toBe(true);
  await p.getByRole("button", { name: /^(다시 열|방금 고친) 가상 리포트 범위 고치기$/ }).click(); await shot(p, "121_범위_다시_열기"); await expect.soft(name).toHaveValue("방금 고친 가상 리포트"); await name.fill("두 번 고친 가상 리포트"); await put(); await expect(d).toHaveCount(0); h.free(); await late(p);
  await expect(toasts(p), "내 앞 저장을 다른 분 것으로 알리지 않음").not.toContainText("다른 분"); const all = ((await call(S.rq, "reportSets", { term_id: S.t1 })).sets as J[]).map((s) => s.name); expect(all).toContain("두 번 고친 가상 리포트"); expect(all).not.toContain("방금 고친 가상 리포트");
});

// 할 일 목록 116 · 118번과 같은 꼴: 다른 메뉴에 다녀와도 만든 리포트 목록을 새로 받지 않던 것
test("만든 리포트 목록을 두고 다른 메뉴에 다녀옴: 그사이 다른 분이 만든 리포트가 보이고, 받는 동안 보이던 목록이 비지 않음", async ({ page: p }) => {
  const tbl = p.getByRole("table", { name: "만든 리포트 목록" }); await open(p, `#/weiz/class/${S.t1}/report`); await expect(tbl).toContainText("t1 가상 리포트"); await go(p, "#/weiz/students"); await expect(p.locator("main.main")).toContainText(KIDS[0]);
  await make("t1", "다른 분이 만든 가상 리포트"); const h = await holdNext(p, "reportSets"); await go(p, `#/weiz/class/${S.t1}/report`); await expect(tbl).toContainText("t1 가상 리포트"); await shot(p, "116_목록_받는중"); h.free();
  await expect(tbl).toContainText("다른 분이 만든 가상 리포트"); await shot(p, "116_목록_받은뒤"); expect(h.held(), "돌아와서 새로 받음").toBe(true);
});

// 할 일 목록 127번: 석차 · 관리 대상도 같은 꼴(같은 주소로 돌아오면 이 창에서 저장했을 때만 새로 받음)
for (const [name, menu, read] of [["석차", "rank", "evalResult"], ["관리 대상", "care", "focusData"]]) test(`${name}를 두고 다른 메뉴에 다녀옴: 그사이 다른 분이 넣은 숙제 점수가 보이고, 받는 동안 보이던 표가 비지 않음`, async ({ page: p }) => {
  const at = `#/weiz/class/${S.t1}/${menu}`, tbl = p.locator("main.main .content table").first(), text = () => tbl.evaluate((t) => [...t.querySelectorAll("tr")].map((r) => [...r.children].map((c) => c.textContent?.trim()).join(" ")).join("\n"));
  for (const i of KIDS.keys()) await mark(i, "hw", "D");
  await open(p, at); await expect(tbl).toContainText(KIDS[0]); await p.waitForTimeout(600); const was = await text(), here = await p.evaluate(() => location.hash);
  await go(p, "#/weiz/students"); await expect(p.getByRole("navigation", { name: "메뉴" }).getByRole("link", { name: "학생", exact: true })).toHaveAttribute("aria-current", "page"); await expect(p.locator("main.main")).toContainText(KIDS[0]);
  await mark(0, "hw", "A+"); const h = await holdNext(p, read); await go(p, here); await expect.poll(text, "받는 동안 보이던 표").toBe(was); await shot(p, `127_${menu}_받는중`); h.free();
  await expect.poll(text, "다른 분이 넣은 점수").not.toBe(was); await shot(p, `127_${menu}_받은뒤`); expect(h.held(), "돌아와서 새로 받음").toBe(true);
});
