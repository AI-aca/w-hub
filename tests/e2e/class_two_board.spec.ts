// 평가 기록 대시보드(반별 성적 · 여러 반 석차 · 관리 대상)를 첫째 · 둘째 길로 걸음: 답이 오기 전에 다음 일을 함 · 거르거나 줄을 세운 채로 함. 자료는 모두 가상.
import { readFileSync } from "node:fs";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";
import { expect as base, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API } from "./urls";

const expect = base.configure({ timeout: 20_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("class_two_board"), KIDS = ["가상둘갑", "가상둘을", "가상둘병", "가상둘정"]; // 앞 둘 = 가반, 뒤 둘 = 나반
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

const open = (p: Page, h: string) => openAs(p, OWNER, `/${h}`, 60_000), dash = (c: number | "all" = 0, t = "t1") => `#/weiz/class/${S[t]}/dash/${c === "all" ? c : S.cls[c]}`, rank = (c: number) => `#/weiz/class/${S.t1}/rank/${S.cls[c]}`, care = (t = "t1", q = "") => `#/weiz/class/${S[t]}/care/class/all${q}`;
const grid = (p: Page) => p.locator("table.t.ev"), fu = (p: Page) => p.getByRole("table", { name: "관리 대상" }), names = async (p: Page) => (await grid(p).locator("tbody tr").evaluateAll((L) => L.map((r) => (r as HTMLElement).dataset.sid))).map((x) => KIDS[(S.stu as string[]).indexOf(x!)]);
const OLD = "늦은앞답";
/** action 의 첫 답(pred 에 맞는 것)을 붙잡음. 그 답의 학생 이름은 '늦은앞답'으로 바꿔, 늦게 온 답이 화면에 들어오면 보이게 */
async function hold(p: Page, action: string, pred: (b: J) => boolean = () => true) {
  let free = () => {}, n = 0; const gate = new Promise<void>((ok) => { free = ok; });
  await p.route(API, async (r) => {
    const b = r.request().postDataJSON() as J | null; if (b?.action !== action || n || !pred(b)) return r.fallback();
    n++; const res = await r.fetch(); let t = await res.text(); for (const k of KIDS) t = t.replaceAll(`"${k}"`, `"${OLD}"`); await gate; return r.fulfill({ response: res, body: t });
  });
  return { free: () => free(), sent: () => n };
}
const clean = async (p: Page) => { await late(p); await expect(p.locator("main"), "늦게 온 앞 답이 화면에 없음").not.toContainText(OLD); };
/** 받은 엑셀의 이름 칸(차례대로) */
async function xlsx(p: Page): Promise<{ file: string; names: string[] }> {
  const [d] = await Promise.all([p.waitForEvent("download"), p.getByRole("button", { name: "엑셀로 내보내기", exact: true }).click()]), b = await readXlsx(new Uint8Array(readFileSync((await d.path())!))) as unknown as { rows: unknown[][] }[];
  const rows = b[0].rows.map((r) => r.map(String)); return { file: d.suggestedFilename(), names: rows.flatMap((r) => r.filter((c) => KIDS.includes(c) || c === OLD)) };
}
const logs = async () => (await db`select student_id::text as s, body from class.followups order by id`).map((x) => [KIDS[(S.stu as string[]).indexOf(x.s)], x.body]);

test.beforeAll(async () => { // 둘째 주에도 과제 D → 두 번 이어져 경보(관리 대상)
  for (const [t, on] of [["t1", "2026-03-14"], ["t2", "2026-04-11"]] as const) {
    const sub = ((await call(S.rq, "classMeta")).subjects as J[])[0].id, x = await call(S.rq, "sessionSave", { term_id: S[t], on_date: on, start_t: "10:00", end_t: "12:00", week_label: "2주차", cells: (S.cls as number[]).map((class_id) => ({ class_id, subject_id: sub, staff_id: null, note: "" })) });
    const ses = (x.sessions as J[]).find((y) => y.on_date === on)!.id;
    for (const i of KIDS.keys()) await call(S.rq, "recordsPaste", { session_id: ses, class_id: S.cls[i < 2 ? 0 : 1], field: "hw", rows: [{ student_id: S.stu[i], value: "D" }] });
  }
});
test.beforeEach(async () => { await db`delete from class.followups`; });

// ── 답이 오기 전에 다음 일을 함 ──
test("반별 성적: 반을 잇달아 바꿈(앞 답이 늦음): 나중에 고른 반의 학생만", async ({ page: p }) => {
  await open(p, `#/weiz/class/${S.t1}/report`); const h = await hold(p, "evalClass", (b) => b.class_id === S.cls[0]); await go(p, dash(0)); await expect.poll(h.sent).toBe(1); await go(p, dash(1)); await expect(grid(p)).toContainText(KIDS[2]); h.free(); await clean(p); await shot(p, "1_반"); expect((await names(p)).sort()).toEqual([KIDS[2], KIDS[3]].sort());
});
test("반별 성적: 학기를 바꿈(앞 학기 답이 늦음): 나중 학기의 표 · 그 표로 내보냄", async ({ page: p }) => {
  await open(p, `#/weiz/class/${S.t1}/report`); const h = await hold(p, "evalClass", (b) => b.term_id === S.t1); await go(p, dash(0)); await expect.poll(h.sent).toBe(1); await go(p, dash(0, "t2")); await expect(grid(p)).toContainText(KIDS[0]); h.free(); await clean(p); await shot(p, "2_학기"); expect((await xlsx(p)).names.sort()).toEqual([KIDS[0], KIDS[1]].sort());
});
test("반별 성적: 명단 기준일을 잇달아 고름(앞 답이 늦음): 나중에 고른 날 그대로", async ({ page: p }) => {
  await open(p, dash(0)); await expect(grid(p)).toContainText(KIDS[0]); const day = p.getByLabel("명단 기준일", { exact: true }), h = await hold(p, "evalClass"); const pick = async (v: string) => { await day.fill(v); await day.blur(); };
  await pick("2026-12-20"); await expect.poll(h.sent).toBe(1); await pick("2026-12-27"); await expect(grid(p)).toContainText(KIDS[0]); h.free(); await clean(p); await shot(p, "3_기준일"); await expect(day).toHaveValue("2026-12-27");
});
test("반별 성적 지망: 답이 오기 전에 [다음 학생]으로 가 고름: 저마다 그 학생에게(지망은 과정마다 하나라 다른 학기에도 같음)", async ({ page: p }) => {
  await open(p, dash(0)); await p.getByRole("link", { name: `${KIDS[0]} 성적 자세히` }).click(); const s = p.getByLabel("1지망", { exact: true }); await expect(s).toBeVisible(); const h = await hold(p, "hopeSave"), next = p.getByRole("button", { name: /다음 학생/ }), first = (await names(p))[0] === KIDS[0];
  await s.selectOption("서울과학고"); await expect.poll(h.sent).toBe(1); await (first ? next : p.getByRole("button", { name: /앞 학생/ })).click(); await expect(p.getByRole("dialog")).toContainText(KIDS[1]); await s.selectOption("경기과학고"); await late(p); h.free(); await late(p); await shot(p, "4_지망"); await expect(s).toHaveValue("경기과학고");
  const hope = async (t: string) => ((await call(S.rq, "evalClass", { term_id: S[t], class_id: S.cls[0] })).rows as J[]).map((r) => [r.name, r.hope1 ?? ""]).sort(); for (const t of ["t1", "t2"]) expect(await hope(t)).toEqual([[KIDS[0], "서울과학고"], [KIDS[1], "경기과학고"]].sort());
});
test("여러 반 석차: 묶음을 잇달아 바꿈(앞 답이 늦음): 나중에 고른 묶음 · 파일의 이름과 내용이 그 반", async ({ page: p }) => {
  await open(p, `#/weiz/class/${S.t1}/report`); const h = await hold(p, "evalResult"); await go(p, rank(0)); await expect.poll(h.sent).toBe(1); await go(p, rank(1)); const t = p.locator("main table.t"); await expect(t).toContainText(KIDS[2]); h.free(); await clean(p); await shot(p, "5_석차"); await expect(t).not.toContainText(KIDS[0]);
  const x = await xlsx(p); expect([x.file.includes("나반"), x.names.sort()]).toEqual([true, [KIDS[2], KIDS[3]].sort()]);
});
test("관리 대상: 학기를 바꿈(앞 학기 답이 늦음): 나중 학기의 줄 · 복사한 글도 그 학기", async ({ page: p }) => {
  await open(p, `#/weiz/class/${S.t1}/report`); await p.evaluate(() => { const w = window as unknown as { __cp: string[] }; w.__cp = []; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t: string) => { w.__cp.push(t); } } }); });
  const h = await hold(p, "alertsTerm", (b) => b.term_id === S.t1); await go(p, care("t1")); await expect.poll(h.sent).toBeGreaterThan(0); await go(p, care("t2")); await expect(fu(p)).toContainText(KIDS[0]); h.free(); await clean(p); await shot(p, "6_관리대상"); await expect(fu(p)).toContainText("04-11"); await expect(fu(p)).not.toContainText("03-14");
  await p.getByRole("button", { name: "처리할 것 복사" }).click(); await expect(p.locator("#toasts")).toContainText("복사했습니다"); const t = (await p.evaluate(() => (window as unknown as { __cp: string[] }).__cp)).join("\n"); expect([t.includes(KIDS[0]), t.includes(OLD), /3\/14|03-14/.test(t)]).toEqual([true, false, false]);
});
const frow = (p: Page, i: number) => fu(p).locator(`tbody tr[data-sid="${S.stu[i]}"]`), pen = (p: Page, i: number) => frow(p, i).getByRole("button", { name: "조치 기록 쓰기" }).first(), box = (p: Page, i: number) => p.getByRole("dialog", { name: `조치 기록 — ${KIDS[i]}` });
test("조치 기록: 저장 답이 오기 전에 창을 닫고 다른 학생 것을 씀: 저마다 그 학생에게 · 친 글이 남고, 닫을 때 물음", async ({ page: p }) => {
  await open(p, care()); await pen(p, 0).click(); const h = await hold(p, "followupSave"); await box(p, 0).locator(".fu-body").fill("갑에게 한 가상 조치"); await box(p, 0).getByRole("button", { name: "저장", exact: true }).click(); await expect.poll(h.sent).toBe(1);
  await box(p, 0).getByRole("button", { name: "취소" }).click(); await p.getByRole("dialog").last().getByRole("button", { name: /^닫기$|닫고/ }).last().click(); await expect(box(p, 0)).toHaveCount(0);
  await pen(p, 1).click(); await box(p, 1).locator(".fu-body").fill("을에게 쓰던 가상 조치"); h.free(); await late(p); await shot(p, "7_조치기록"); await expect(box(p, 1), "을의 창이 그대로").toBeVisible(); await expect(box(p, 1).locator(".fu-body")).toHaveValue("을에게 쓰던 가상 조치"); expect(await logs()).toEqual([[KIDS[0], "갑에게 한 가상 조치"]]);
  await p.keyboard.press("Escape"); await expect(p.getByRole("dialog").filter({ hasText: "고친 내용" }), "친 글이 있으면 닫을 때 물음").toBeVisible(); await p.getByRole("dialog").filter({ hasText: "고친 내용" }).getByRole("button", { name: /^취소|계속/ }).first().click();
  await box(p, 1).getByRole("button", { name: "저장", exact: true }).click(); await expect(box(p, 1)).toHaveCount(0); expect(await logs()).toEqual([[KIDS[0], "갑에게 한 가상 조치"], [KIDS[1], "을에게 쓰던 가상 조치"]]);
});

// ── 거르거나 줄을 세운 채로 함 ──
test("반별 성적: 이름으로 줄 세운 채 [자세히] · [다음 학생] · 내보내기: 누른 줄의 학생, 다음은 표의 다음 줄, 파일도 같은 차례", async ({ page: p }) => {
  await open(p, dash("all")); const hd = grid(p).locator("thead th").filter({ hasText: "이름" }).first(); await expect(grid(p)).toContainText(KIDS[2]); await hd.click(); await late(p); const a = await names(p); await hd.click(); await late(p); const b = await names(p); expect(b, "누르면 차례가 뒤집힘").toEqual([...a].reverse());
  expect((await xlsx(p)).names).toEqual(b); await grid(p).locator("tbody tr").nth(1).getByRole("link", { name: /성적 자세히$/ }).click(); const d = p.getByRole("dialog"); await expect(d).toContainText(b[1]); await d.getByRole("button", { name: /다음 학생/ }).click(); await expect(d).toContainText(b[2]); await shot(p, "8_줄세운채");
});
test("반별 성적: 1지망으로 줄 세운 채 지망을 고쳐 자리가 바뀜: 고친 학생만 바뀌고, 다시 연 첫 줄은 지금 첫 줄의 학생", async ({ page: p }) => {
  for (const r of (await call(S.rq, "evalClass", { term_id: S.t1, class_id: S.cls[0] })).rows as J[]) if (r.hope1) await call(S.rq, "hopeSave", { term_id: S.t1, student_id: r.student_id, field: "hope1", value: "", from: r.hope1 }); await open(p, dash(0)); await grid(p).locator("thead th").filter({ hasText: "1지망" }).first().click(); await late(p); const line = (i: number) => grid(p).locator("tbody tr").nth(i), before = await names(p);
  await line(0).getByRole("link", { name: /성적 자세히$/ }).click(); const d = p.getByRole("dialog"); await expect(d).toContainText(before[0]); await d.getByLabel("1지망", { exact: true }).selectOption("한국과학영재학교"); await late(p); await d.getByRole("button", { name: "닫기" }).first().click(); await late(p); const after = await names(p); await shot(p, "9_지망차례");
  await line(0).getByRole("link", { name: /성적 자세히$/ }).click(); await expect(d).toContainText(after[0]); const rows = (await call(S.rq, "evalClass", { term_id: S.t1, class_id: S.cls[0] })).rows as J[]; expect(rows.filter((r) => r.hope1 === "한국과학영재학교").map((r) => r.name)).toEqual([before[0]]);
});
test("관리 대상: '처리할 것'만 보는 채 첫 줄에 조치 기록을 씀 → 올라온 줄에 이어 씀: 저마다 그 줄의 학생에게", async ({ page: p }) => {
  await open(p, care("t1", "?f=open")); const first = () => fu(p).locator("tbody tr").first(), who = async () => KIDS[(S.stu as string[]).indexOf((await first().getAttribute("data-sid"))!)]; await expect(first()).toBeVisible(); const did: string[][] = [];
  for (const t of ["첫째 가상 조치", "둘째 가상 조치"]) { const n = await who(), c = await fu(p).locator("tbody tr").count(); await first().getByRole("button", { name: "조치 기록 쓰기" }).click(); const d = p.getByRole("dialog", { name: `조치 기록 — ${n}` }); await d.locator(".fu-body").fill(t); await d.getByRole("button", { name: "저장", exact: true }).click(); await expect(d).toHaveCount(0); await expect(fu(p).locator("tbody tr")).toHaveCount(c - 1); did.push([n, t]); }
  await shot(p, "10_처리할것"); expect(await logs()).toEqual(did);
});
test("관리 대상: 반 하나만 보는 채 [처리할 것 복사]: 그 반 학생만 · 한 학생만 보는 채 상태를 바꿔도 그 학생만", async ({ page: p }) => {
  await open(p, `#/weiz/class/${S.t1}/care/class/${S.cls[1]}`); await expect(fu(p)).toContainText(KIDS[2]); await p.evaluate(() => { const w = window as unknown as { __cp: string[] }; w.__cp = []; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t: string) => { w.__cp.push(t); } } }); });
  await p.getByRole("button", { name: "처리할 것 복사" }).click(); await expect(p.locator("#toasts")).toContainText("복사했습니다"); const t = (await p.evaluate(() => (window as unknown as { __cp: string[] }).__cp)).join("\n"); expect(KIDS.map((k) => t.includes(k))).toEqual([false, false, true, true]);
  await go(p, care("t1", `?f=open&s=${S.stu[1]}`)); await expect(p.getByTestId("care-one")).toContainText(KIDS[1]); await p.getByLabel("상태", { exact: true }).selectOption("all"); await late(p); await shot(p, "11_한학생"); expect(new Set(await fu(p).locator("tbody tr").evaluateAll((L) => L.map((r) => (r as HTMLElement).dataset.sid)))).toEqual(new Set([S.stu[1]]));
});
