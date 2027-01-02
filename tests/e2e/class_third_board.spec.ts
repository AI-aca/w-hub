// 평가 기록 대시보드 · 학생 리포트을(를) 셋째 길로 걸음(목록 94번): 화면을 열어 둔 사이 다른 선생님(또는 학생)이 줄을 넣거나 빼거나 같은 줄을 고친 뒤, 이어 치거나 누름.
//   값이 누른 그 줄에 들어가는지 · 다른 분 값을 말없이 덮지 않는지 · 까닭을 알리는지를 화면과 DB 로 본다. '다른 분'은 서버에 바로 보낸 저장이다. 자료는 모두 가상.
import { readFileSync } from "node:fs";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";
import { expect as base, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API } from "./urls";

const expect = base.configure({ timeout: 20_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("class_third_board"), KIDS = ["가상셋갑", "가상셋을", "가상셋병", "가상셋정"]; // 앞 둘 = 가반, 뒤 둘 = 나반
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
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });
const mark = (i: number, field: string, value: string, t = "t1") => call(S.rq, "recordsPaste", { session_id: S[`${t} ses`], class_id: S.cls[i < 2 ? 0 : 1], field, rows: [{ student_id: S.stu[i], value }] });
const make = (t: string, name: string) => { const on = t === "t1" ? "2026-03-07" : "2026-04-04"; return call(S.rq, "reportSetSave", { term_id: S[t], name, mocks_only: false, from: { term_id: S[t], on }, to: { term_id: S[t], on }, mock_ids: [], target: "all", class_ids: [], student_ids: [] }); };
const sets = async (t: string) => ((await call(S.rq, "reportSets", { term_id: S[t] })).sets as J[]).filter((s) => s.term_id === S[t]);

const at = (t: string, c = 0, menu = "report", q = "") => `#/weiz/class/${S[t]}/${menu}/${S.cls[c]}/1${q}`, go = (p: Page, h: string) => p.evaluate((x) => { location.hash = x; }, h), late = (p: Page) => p.waitForTimeout(1200);
const list = (p: Page) => p.getByRole("table", { name: "학생 리포트 목록" }), row = (p: Page, i: number) => p.locator(`tr[data-stu="${S.stu[i]}"]`), toasts = (p: Page) => p.locator("#toasts");

const open = (p: Page, h: string) => openAs(p, OWNER, `/${h}`, 60_000), pen = (p: Page, i: number) => row(p, i).getByRole("button", { name: /총평|쓰기/ }).last(), sheet = (p: Page, i: number) => p.getByRole("dialog").filter({ hasText: KIDS[i] }), clash = (p: Page) => p.getByTestId("class-conflict");
const text = async (i: number) => (await db`select body from class.reports where k = 1 and term_id = ${S.t1} and student_id = ${S.stu[i]}`)[0]?.body ?? "";
const final = async (i: number) => Number(((await call(S.rq, "evalClass", { term_id: S.t1, class_id: S.cls[i < 2 ? 0 : 1] })).rows as J[]).find((r) => r.student_id === S.stu[i])!.final).toFixed(1);
/** 다른 분이 가반에 새 학생을 넣음(이름이 맨 앞) */
async function join(name: string): Promise<string> {
  const s = await call(S.rq, "studentSave", { name }); await call(S.rq, "rosterAdd", { course_id: S.course, student_ids: [s.id] }); const r = ((await call(S.rq, "rosterList", { course_id: S.course })).rows as J[]).find((x) => x.student_id === s.id)!; await call(S.rq, "rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: S.cls[0] }); return s.id as string;
}

for (const [what, save, label, mine, body] of [["총평", "reportTextSave", "총평", "내가 쓴 가상 총평", (v: string, from: string) => ({ body: v, from })], ["실행 계획", "reportPlanSave", "실행 계획 1 제목", "내가 쓴 가상 계획", (v: string, from: string) => ({ line: 1, field: "title", value: v, from })]] as const)
  test(`학생 리포트 ${what}: 창을 연 사이 다른 분이 같은 칸을 씀 → 내가 씀: 덮지 않고 고르게 함 · [그대로 두기]면 다른 분 글`, async ({ page: p }) => {
    await open(p, at("t1", 0)); await pen(p, 0).click(); const a = sheet(p, 0), f = a.getByLabel(label, { exact: true }); await expect(f).toHaveValue(what === "총평" ? /최종 종합점수/ : ""); await call(S.rq, save, { term_id: S.t1, student_id: S.stu[0], k: 1, ...body("다른 분 가상 글", "") });
    await f.fill(mine); await f.blur(); await expect(clash(p)).toContainText("다른 분 가상 글"); await shot(p, `1_${what.replace(" ", "")}_충돌`); const seen = async () => `${await text(0)} ${JSON.stringify((await call(S.rq, "reportExtra", { term_id: S.t1, k: 1 })).plans)}`; expect(await seen(), "고르기 전").toContain("다른 분 가상 글"); expect(await seen()).not.toContain(mine);
    await p.getByRole("dialog", { name: "다른 분이 먼저 바꿨습니다" }).getByRole("button", { name: /그대로 두기$/ }).click(); await late(p); const t = await seen(); expect([t.includes("다른 분 가상 글"), t.includes(mine)]).toEqual([true, false]); await expect(f).toHaveValue("다른 분 가상 글");
  });

test("학생 리포트: 다른 분이 반에 학생을 넣어 줄이 끼어든 뒤 총평 · 보낸 날을 이어 씀: 저마다 누른 학생에게", async ({ page: p }) => {
  await open(p, at("t1", 0, "reportsend")); const day = (n: string) => p.getByLabel(`${n} 보낸 날`, { exact: true }); await expect(day(KIDS[1])).toHaveValue(""); const x = await join("가상가끼움");
  await day(KIDS[1]).fill("2026-03-25"); await late(p); await go(p, at("t1", 0)); await expect(row(p, 1)).toBeVisible(); await pen(p, 1).click(); const f = sheet(p, 1).getByLabel("총평", { exact: true }); await f.fill("을에게 쓴 가상 총평"); await f.blur(); await late(p); await shot(p, "2_끼어듦");
  expect([await text(1), await text(0) === "을에게 쓴 가상 총평"]).toEqual(["을에게 쓴 가상 총평", false]); const sent = ((await call(S.rq, "reportExtra", { term_id: S.t1, k: 1 })).sends as J[]).filter((s) => s.sent_on); expect(sent.map((s) => [s.student_id, s.sent_on])).toEqual([[S.stu[1], "2026-03-25"]]); expect(sent.some((s) => s.student_id === x)).toBe(false);
});

test("발송 기록의 보낸 날: 다른 분이 먼저 넣은 칸에 내가 다른 날을 넣음: 덮지 않고 고르게 함", async ({ page: p }) => {
  await open(p, at("t2", 0, "reportsend")); const day = p.getByLabel(`${KIDS[0]} 보낸 날`, { exact: true }); await expect(day).toHaveValue(""); await call(S.rq, "sendSave", { term_id: S.t2, student_id: S.stu[0], kind: "report", k: 1, field: "sent_on", value: "2026-04-11", from: "" });
  await day.fill("2026-04-20"); await day.blur(); await expect(clash(p)).toBeVisible(); await shot(p, "3_보낸날_충돌"); expect(((await call(S.rq, "reportExtra", { term_id: S.t2, k: 1 })).sends as J[]).map((s) => s.sent_on).filter(Boolean)).toEqual(["2026-04-11"]);
});

test("만든 리포트 목록: 다른 분이 리포트를 만들어 줄이 끼어든 뒤 둘째 것을 삭제함: 누른 그 리포트만", async ({ page: p }) => {
  await make("t1", "지울 가상 리포트"); await open(p, `#/weiz/class/${S.t1}/report`); const b = p.getByRole("button", { name: "지울 가상 리포트 삭제" }); await expect(b).toBeVisible(); await make("t1", "끼어든 가상 리포트"); await b.click(); await p.getByRole("dialog", { name: "리포트를 삭제할까요?" }).getByRole("button", { name: "삭제", exact: true }).click(); await expect(toasts(p)).toContainText("삭제했습니다"); await shot(p, "4_리포트_삭제");
  expect((await sets("t1")).map((s) => s.name).sort()).toEqual(["t1 가상 리포트", "끼어든 가상 리포트"].sort());
});

// ── 평가 기록 대시보드 ──
const dash = (c = 0) => `#/weiz/class/${S.t1}/dash/${S.cls[c]}`;
const openKid = async (p: Page, n: string) => { await p.getByRole("link", { name: `${n} 성적 자세히` }).first().click(); await expect(p.getByLabel("1지망", { exact: true })).toBeVisible(); };
const hope = async () => Object.fromEntries(((await call(S.rq, "evalClass", { term_id: S.t1, class_id: S.cls[0] })).rows as J[]).filter((r) => KIDS.includes(r.name)).map((r) => [r.name, r.hope1 ?? ""]));
const other = (i: number, value: string, from = "") => call(S.rq, "hopeSave", { term_id: S.t1, student_id: S.stu[i], field: "hope1", value, from });
test("평가 기록 대시보드 지망: 다른 분이 먼저 고른 칸에 내가 다른 학교를 고름: 덮지 않고 고르게 함", async ({ page: p }) => {
  for (const i of [0, 1]) await other(i, "", (await hope())[KIDS[i]]); await open(p, dash()); await openKid(p, KIDS[0]); const s = p.getByLabel("1지망", { exact: true }); await expect(s).toHaveValue(""); await other(0, "경기과학고"); await s.selectOption("서울과학고"); await expect(clash(p)).toContainText("경기과학고"); await shot(p, "5_지망_충돌");
  expect(await hope()).toEqual({ [KIDS[0]]: "경기과학고", [KIDS[1]]: "" });
});
test("평가 기록 대시보드 지망: 다른 분이 학생을 넣고 점수를 고쳐 차례가 바뀐 뒤 이어 고름: 연 그 학생에게", async ({ page: p }) => {
  for (const i of [0, 1]) await other(i, "", (await hope())[KIDS[i]]); await open(p, dash()); await openKid(p, KIDS[1]); await join("가상가또끼움"); await mark(1, "hw", "A"); await p.getByLabel("1지망", { exact: true }).selectOption("서울과학고"); await late(p); await late(p); await p.getByLabel("2지망", { exact: true }).selectOption("경기과학고"); await late(p); await shot(p, "6_지망_끼어듦");
  const r = ((await call(S.rq, "evalClass", { term_id: S.t1, class_id: S.cls[0] })).rows as J[]).filter((x) => x.hope1 || x.hope2).map((x) => [x.name, x.hope1, x.hope2]); expect(r).toEqual([[KIDS[1], "서울과학고", "경기과학고"]]);
});
test("평가 기록 대시보드 · 학생 리포트: 화면을 열어 둔 사이 다른 분이 점수를 고친 뒤 내보냄 · 인쇄함: 고친 값이 나가거나 앞 값이라고 알림", async ({ page: p }) => {
  await mark(0, "hw", "D"); const old = await final(0); await open(p, dash()); await expect(p.getByRole("button", { name: "엑셀로 내보내기", exact: true })).toBeVisible(); await mark(0, "hw", "A"); const fresh = await final(0); expect(fresh).not.toBe(old);
  const [d] = await Promise.all([p.waitForEvent("download"), p.getByRole("button", { name: "엑셀로 내보내기", exact: true }).click()]), b = await readXlsx(new Uint8Array(readFileSync((await d.path())!))) as unknown as { rows: unknown[][] }[], rows = b[0].rows.map((r) => r.map(String)), x = Number(rows.find((r) => r.includes(KIDS[0]))![rows[0].indexOf("총점")]).toFixed(1);
  await mark(0, "hw", "D"); await go(p, at("t1", 0)); await expect(row(p, 0)).toBeVisible(); await late(p); await mark(0, "hw", "A"); await p.evaluate(() => { window.print = () => {}; }); await p.getByRole("button", { name: /^반 전체 인쇄/ }).click(); const paper = p.locator("#paper-print .rp-sheet").filter({ hasText: KIDS[0] }).first(); await expect(paper).toBeAttached(); const t = (await paper.innerText()).match(/\d+(\.\d+)?/g)!.map((n) => Number(n).toFixed(1));
  console.log(`앞 값 ${old} · 고친 값 ${fresh} · 엑셀 ${x} · 종이 ${t.includes(fresh) ? "고친 값" : t.includes(old) ? "앞 값" : "모름"}`); await shot(p, "7_앞값"); expect([x, t.includes(fresh)]).toEqual([fresh, true]);
});

// ── 치는 사이 화면이 새 자료를 받음(늦게 끝난 저장 뒤 저절로 다시 받음): 그때도 '고치기 전 값'은 쓰기 시작할 때 보던 글이어야 한다 ──
/** action 의 첫 저장이 서버에 닿기 전에 붙잡음 */
async function slow(p: Page, action: string) { let free = () => {}, n = 0; const gate = new Promise<void>((ok) => { free = ok; }); await p.route(API, async (r) => { if ((r.request().postDataJSON() as J | null)?.action !== action || n) return r.fallback(); n++; await gate; return r.fallback(); }); return { free: () => free(), sent: () => n }; }
const memo = async (i: number) => ((await call(S.rq, "reportExtra", { term_id: S.t2, k: 1 })).sends as J[]).find((x) => x.student_id === S.stu[i])?.note ?? "", plan = async (i: number) => ((await call(S.rq, "reportExtra", { term_id: S.t2, k: 1 })).plans as J[]).find((x) => x.student_id === S.stu[i] && x.line === 1)?.title ?? "";
test("발송 기록의 메모: 내가 치는 사이 다른 분의 메모가 새로 받아짐 → 칸을 떠남: 묻지 않고 덮지 않음", async ({ page: p }) => {
  await open(p, at("t2", 0, "reportsend")); const m = (i: number) => p.getByLabel(`${KIDS[i]} 메모`, { exact: true }), h = await slow(p, "sendSave"); await m(1).fill("을의 가상 메모"); await m(1).blur(); await expect.poll(h.sent).toBe(1); await go(p, at("t1", 0, "reportsend")); await expect(m(0)).toBeVisible(); await late(p); await go(p, at("t2", 0, "reportsend")); await expect(m(0)).toHaveValue(""); await late(p); // 다른 학기에 갔다 옴 = 저장이 가는 사이 받은 자료 → 저장 뒤 저절로 다시 받음
  await m(0).pressSequentially("내가 치던 가상"); await call(S.rq, "sendSave", { term_id: S.t2, student_id: S.stu[0], kind: "report", k: 1, field: "note", value: "다른 분 가상 메모", from: "" }); const again = p.waitForResponse((r) => (r.request().postDataJSON() as J | null)?.action === "reportExtra", { timeout: 10_000 }); h.free(); await again; await late(p); await shot(p, "8_메모_새로받음");
  await expect(m(0), "치던 글은 그대로").toHaveValue("내가 치던 가상"); await m(0).pressSequentially(" 글"); await m(0).blur(); await late(p); expect(await memo(0), "고르기 전").toBe("다른 분 가상 메모"); await expect(clash(p)).toContainText("다른 분 가상 메모");
});
test("실행 계획: 내가 치는 사이 다른 분의 계획이 새로 받아짐 → 칸을 떠남: 묻지 않고 덮지 않음", async ({ page: p }) => {
  await open(p, at("t2", 0)); const f = (i: number) => sheet(p, i).getByLabel("실행 계획 1 제목", { exact: true }); await pen(p, 1).click(); const h = await slow(p, "reportPlanSave"); await f(1).fill("을의 가상 계획"); await f(1).blur(); await expect.poll(h.sent).toBe(1); await sheet(p, 1).getByRole("button", { name: "닫기", exact: true }).first().click();
  await go(p, at("t1", 0)); await expect(row(p, 0)).toBeVisible(); await late(p); await go(p, at("t2", 0)); await expect(row(p, 0)).toBeVisible(); await late(p); await pen(p, 0).click(); await expect(f(0)).toHaveValue(""); await f(0).pressSequentially("내가 치던 가상");
  await call(S.rq, "reportPlanSave", { term_id: S.t2, student_id: S.stu[0], k: 1, line: 1, field: "title", value: "다른 분 가상 계획", from: "" }); const again = p.waitForResponse((r) => (r.request().postDataJSON() as J | null)?.action === "reportExtra", { timeout: 10_000 }); h.free(); await again; await late(p); await shot(p, "9_계획_새로받음");
  await expect(f(0), "치던 글은 그대로").toHaveValue("내가 치던 가상"); await f(0).pressSequentially(" 계획"); await f(0).blur(); await late(p); expect(await plan(0), "고르기 전").toBe("다른 분 가상 계획"); await expect(clash(p)).toContainText("다른 분 가상 계획");
});
test("평가 기록 대시보드 지망: 고르기 칸을 펼쳐 둔 사이 다른 분이 고른 학교가 새로 받아짐 → 내가 다른 학교를 고름: 묻지 않고 덮지 않음", async ({ page: p }) => {
  for (const i of [0, 1]) await other(i, "", (await hope())[KIDS[i]]); await open(p, dash()); await openKid(p, KIDS[0]); const s = p.getByLabel("1지망", { exact: true }), h = await slow(p, "hopeSave"); await p.getByLabel("2지망", { exact: true }).selectOption("한국과학영재학교"); await expect.poll(h.sent).toBe(1);
  await s.focus(); await other(0, "경기과학고"); h.free(); await expect(s).toHaveValue("경기과학고"); await s.selectOption("서울과학고"); await late(p); await shot(p, "10_지망_펼친사이"); expect((await hope())[KIDS[0]], "다른 분이 고른 학교").toBe("경기과학고"); await expect(clash(p)).toContainText("경기과학고");
});
