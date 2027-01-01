// 실전특강에서 밖으로 나가는 종이 · 파일에 방금 친 값이 들어 있는지: 평가 기록 대시보드 · 여러 반 석차 · 학기 기록 전체의 엑셀, 학생 리포트의 인쇄(반 전체 · 리포트 전체) · PDF, 관리 대상의 처리할 것 복사.
//   값을 친 뒤 답이 오기 전에 · 저장은 됐는데 새 자료를 받는 중에 · 보내지 못해 보관 중에 · 기다리는 사이 다른 반으로 옮겨서 · 새 자료를 받지 못한 채로 누른다. 자료는 모두 가상.
import { readFileSync } from "node:fs";
import { expect as base, test, type APIRequestContext, type Page } from "@playwright/test";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API } from "./urls";

const expect = base.configure({ timeout: 20_000 }), OWNER = "owner@test.kr", S: J = {}, shot = shooter("class_out_fresh"), KIDS = ["가상새값갑", "가상새값을"]; // 갑 = 가반, 을 = 나반
const call = (rq: APIRequestContext, a: string, b: J = {}) => apiCall(rq, a, b, S.owner, "weiz");
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

type Kind = "dash" | "rank" | "backup" | "class" | "all" | "care";
/** at = 그 화면의 주소(반 차례), btn = 누르는 단추, read = 그 화면이 값을 받는 곳, said = 알림 · 물음의 말 */
const OUT: Record<Kind, { name: string; at: (c: number) => string; btn: string | RegExp; read: string; said: string }> = {
  dash: { name: "평가 기록 대시보드 엑셀", at: (c) => `#/weiz/class/${S.t}/dash/${S.cls[c]}`, btn: "엑셀로 내보내기", read: "evalClass", said: "내보내" },
  rank: { name: "여러 반 석차 엑셀", at: (c) => `#/weiz/class/${S.t}/rank/${S.cls[c]}`, btn: "엑셀로 내보내기", read: "evalResult", said: "내보내" },
  backup: { name: "학기 기록 전체 엑셀", at: (c) => `#/weiz/class/${S.t}/week/fill/${S.cls[c]}/${S.sub}`, btn: "학기 기록 전체 엑셀로 내보내기", read: "weeklyBackup", said: "내보내" },
  class: { name: "학생 리포트 반 전체 인쇄", at: (c) => `#/weiz/class/${S.t}/report/${S.cls[c]}/1`, btn: /^반 전체 인쇄/, read: "reportData", said: "인쇄" },
  all: { name: "학생 리포트 전체 인쇄", at: (c) => `#/weiz/class/${S.t}/report/${S.cls[c]}/1`, btn: /^리포트 전체 인쇄/, read: "reportData", said: "인쇄" },
  care: { name: "관리 대상 처리할 것 복사", at: (c) => `#/weiz/class/${S.t}/care/class/${S.cls[c]}`, btn: "처리할 것 복사", read: "alertsTerm", said: "복사" },
};
const KINDS = ["dash", "rank", "backup", "class", "all"] as const, SEEN = ["dash", "rank", "class"] as const; // SEEN = 화면이 받아 둔 자료로 만드는 것(나머지 둘은 누를 때 받음)

const mark = (v: string) => call(S.rq, "recordsPaste", { session_id: S.ses, class_id: S.cls[0], field: "hw", rows: [{ student_id: S.stu[0], value: v }] });
test.beforeAll(async ({ playwright }) => {
  test.setTimeout(180_000); resetDb(); const rq = S.rq = await playwright.request.newContext();
  S.owner = await token(rq, OWNER, "원장");
  await call(rq, "classSetup", { kind: "course", name: "가상 새값과정" }); S.course = (await call(rq, "classMeta")).courses[0].id;
  await call(rq, "classSetup", { kind: "term", course_id: S.course, name: "1차", starts_on: "2026-03-01", ends_on: "2026-03-31" });
  await call(rq, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  for (const name of ["가상가반", "가상나반"]) await call(rq, "classSetup", { kind: "class", course_id: S.course, name });
  const m = await call(rq, "classMeta"), id = (L: J[], n: string) => L.find((x) => x.name === n)!.id as number;
  S.t = id(m.terms, "1차"); S.sub = id(m.subjects, "대수"); S.cls = [id(m.classes, "가상가반"), id(m.classes, "가상나반")]; S.stu = [];
  for (const [i, name] of KIDS.entries()) {
    const s = await call(rq, "studentSave", { name }); S.stu.push(s.id); await call(rq, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
    const r = ((await call(rq, "rosterList", { course_id: S.course })).rows as J[]).find((x) => x.student_id === s.id)!; await call(rq, "rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: S.cls[i] });
  }
  const on = "2026-03-07", x = await call(rq, "sessionSave", { term_id: S.t, on_date: on, start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: (S.cls as number[]).map((class_id) => ({ class_id, subject_id: S.sub, staff_id: null, note: "" })) });
  S.ses = (x.sessions as J[]).find((y) => y.on_date === on)!.id;
  for (const i of [0, 1]) for (const [field, v] of [["att", "출석"], ["hw", "C"]]) await call(rq, "recordsPaste", { session_id: S.ses, class_id: S.cls[i], field, rows: [{ student_id: S.stu[i], value: v }] });
  await call(rq, "reportSetSave", { term_id: S.t, name: "가상 리포트", mocks_only: false, from: { term_id: S.t, on }, to: { term_id: S.t, on }, mock_ids: [], target: "all", class_ids: [], student_ids: [] });
  // 갑의 과제가 D 일 때와 A 일 때의 총점(서버가 셈한 값)
  const final = async (v: string) => { await mark(v); return Number(((await call(rq, "evalClass", { term_id: S.t, class_id: S.cls[0] })).rows as J[]).find((r) => r.student_id === S.stu[0])!.final).toFixed(1); };
  S.A = await final("A"); S.D = await final("D"); expect(S.A, "두 값의 총점이 다름").not.toBe(S.D);
});
test.beforeEach(async () => { await mark("D"); });
test.afterAll(() => S.rq?.dispose());

const go = (p: Page, h: string) => p.evaluate((x) => { location.hash = x; }, h), toasts = (p: Page) => p.locator("#toasts"), btn = (p: Page, k: Kind) => p.getByRole("button", { name: OUT[k].btn, exact: typeof OUT[k].btn === "string" });
const ask = (p: Page) => p.locator("dialog[open]").filter({ hasText: "저장하지 못한" }), wait = (p: Page) => p.waitForTimeout(1500);
/** 나간 것마다 갑의 값이 새것(A) · 앞것(D) · 둘 다 아님 가운데 무엇인지 */
async function outs(p: Page): Promise<() => Promise<string[]>> {
  const files: Promise<string>[] = [];
  const say = (k: "file" | "backup" | "paper", t: string): string => { const [a, d] = k === "backup" ? [/(^|,)A(,|$)/m.test(t), /(^|,)D(,|$)/m.test(t)] : [S.A, S.D].map((v) => (t.match(/\d+(\.\d+)?/g) ?? []).some((n) => Number(n).toFixed(1) === v)); return a && !d ? "새 값" : d && !a ? "앞 값" : `모름: ${t.slice(0, 300)}`; };
  p.on("download", (d) => files.push((async () => {
    const b = await readXlsx(new Uint8Array(readFileSync((await d.path())!))) as unknown as { rows: unknown[][] }[];
    const rows = b.flatMap((s) => s.rows.map((r) => r.map((c) => String(c ?? "")))), kid = rows.filter((r) => r.includes(KIDS[0]));
    return d.suggestedFilename().includes("백업") ? say("backup", kid.map((r) => r.join(",")).join("\n")) : say("file", kid.map((r) => r[rows[0].findIndex((h) => ["총점", "최종"].includes(h))]).join("\n")); // 총점 칸만
  })()));
  await p.evaluate(() => { const w = window as unknown as { __pr: string[]; __cp: string[] }; w.__pr = []; w.__cp = []; window.print = () => { w.__pr.push([...document.querySelectorAll<HTMLElement>("#paper-print .rp-sheet")[0]?.querySelectorAll<HTMLElement>(".rp-kpi > div") ?? []].find((x) => x.innerText.includes("최종 종합점수"))?.innerText ?? ""); dispatchEvent(new Event("afterprint")); }; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (t: string) => { w.__cp.push(t); return Promise.resolve(); } } }); });
  return async () => [...await Promise.all(files), ...(await p.evaluate(() => (window as unknown as { __pr: string[] }).__pr)).map((t) => say("paper", t)),
    ...(await p.evaluate(() => (window as unknown as { __cp: string[] }).__cp)).map((t) => (!t.includes(KIDS[0]) ? `모름: ${t}` : t.includes("경보") ? "앞 값" : "새 값"))]; // 과제가 두 번 이어 D 면 경보 줄이 있고, 앞의 것을 A 로 고치면 없다
}
/** action 을 붙듦: 서버에 닿기 전부터 늦음(느린 연결). bad = 풀 때 보낼 잘못된 답, n = 몇 번째부터 */
async function hold(p: Page, action: string, bad?: { status: number; json: J }) {
  let free = () => {}, n = 0; const gate = new Promise<void>((ok) => { free = ok; });
  await p.route(API, async (r) => { if ((r.request().postDataJSON() as J | null)?.action !== action) return r.fallback(); n++; await gate; return bad ? r.fulfill(bad) : r.fallback(); });
  return { free: () => free(), sent: () => n };
}
/** 그 화면을 먼저 한 번 열어 둔 뒤(앞 값을 받아 둠) 주간 기록에서 갑의 과제를 A 로 고침 */
async function typed(p: Page, k: Kind): Promise<() => Promise<string[]>> {
  await openAs(p, OWNER, `/${OUT[k].at(0)}`, 60_000); await expect(btn(p, k)).toBeVisible(); const got = await outs(p);
  await go(p, `#/weiz/class/${S.t}/week/item/${S.cls[0]}/${S.sub}/hw`); const c = p.getByLabel(`${KIDS[0]} 1주차 과제`); await expect(c).toHaveValue("D"); await c.selectOption("A"); return got;
}
const back = async (p: Page, k: Kind, c = 0) => { await go(p, OUT[k].at(c)); await expect(btn(p, k)).toBeVisible(); };

const both = (k: Kind): void => {
  test(`${OUT[k].name}: 친 값의 답이 오기 전에 (두 번) 눌러도 친 값이 든 것 하나만 나감`, async ({ page: p }) => {
    const h = await hold(p, "recordSave"); const got = await typed(p, k); await expect.poll(h.sent).toBe(1);
    await back(p, k); await btn(p, k).click(); await wait(p); const first = await got(); await shot(p, `1_${k}_기다림`);
    if (await btn(p, k).count() && await btn(p, k).isEnabled()) await btn(p, k).click(); h.free(); // 모으는 동안 단추 이름이 '모으는 중…'으로 바뀌면 다시 못 누름
    await expect.poll(async () => (await got()).length).toBeGreaterThan(0); await wait(p);
    expect([first, await got()], "답이 오기 전 · 온 뒤에 나간 것").toEqual([[], ["새 값"]]);
  });
  test(`${OUT[k].name}: 보내지 못해 보관 중인 칸이 있으면 몇 칸이 빠지는지 묻고, [취소]면 나가지 않음`, async ({ page: p }) => {
    await p.route(API, (r) => ((r.request().postDataJSON() as J | null)?.action === "recordSave" ? r.abort() : r.fallback()));
    const got = await typed(p, k); await expect(p.locator(".savest")).toContainText("저장 안 됨"); await back(p, k); await btn(p, k).click(); await wait(p); await shot(p, `2_${k}_물음`);
    expect(await got(), "묻기 전에 나간 것").toEqual([]); await expect(ask(p)).toContainText("저장하지 못한 칸 1개"); await expect(ask(p)).toContainText(OUT[k].said);
    await ask(p).getByRole("button", { name: "취소" }).click(); await expect(ask(p)).toHaveCount(0); await wait(p); expect(await got(), "[취소] 뒤").toEqual([]);
    await btn(p, k).click(); await ask(p).getByRole("button", { name: /^그대로/ }).click(); await expect.poll(got).toEqual(["앞 값"]);
  });
  test(`${OUT[k].name}: 저장이 다 끝난 때에는 묻거나 알리지 않고 바로 나감`, async ({ page: p }) => {
    const got = await typed(p, k); await expect(p.locator(".savest")).toContainText("저장됨"); await back(p, k); await expect(p.locator(".progress,[role=progressbar]")).toHaveCount(0); await wait(p);
    await btn(p, k).click(); await expect.poll(got).toEqual(["새 값"]); await expect(ask(p)).toHaveCount(0); await expect(toasts(p)).not.toContainText("저장한 뒤");
  });
};
const seen = (k: Kind): void => {
  test(`${OUT[k].name}: 저장은 끝났는데 새 자료를 받는 중에 눌러도 친 값이 든 것이 나감`, async ({ page: p }) => {
    const s = await hold(p, "recordSave"); const got = await typed(p, k); await expect.poll(s.sent).toBe(1); await back(p, k); await expect(p.locator("[role=progressbar]")).toBeVisible(); await wait(p);
    const h = await hold(p, OUT[k].read); s.free(); await expect.poll(h.sent).toBeGreaterThan(0); await btn(p, k).click(); await wait(p); const first = await got(); h.free();
    await expect.poll(async () => (await got()).length).toBeGreaterThan(0); await wait(p); expect([first, await got()], "새 자료가 오기 전 · 온 뒤에 나간 것").toEqual([[], ["새 값"]]);
  });
  test(`${OUT[k].name}: 기다리는 사이 다른 반으로 옮기면 나가지 않고 까닭을 알림`, async ({ page: p }) => {
    const h = await hold(p, "recordSave"); const got = await typed(p, k); await expect.poll(h.sent).toBe(1);
    await back(p, k); await btn(p, k).click(); await back(p, k, 1); await expect(p.locator(".content")).toContainText(k === "care" ? "해당하는 학생이 없습니다" : KIDS[1]); h.free(); await expect(toasts(p)).toContainText("다른 화면으로 옮겨"); await wait(p); await shot(p, `3_${k}_옮김`); expect(await got()).toEqual([]);
  });
  test(`${OUT[k].name}: 새 자료를 받지 못하면 앞 값으로 나가지 않고 까닭을 알림`, async ({ page: p }) => {
    const s = await hold(p, "recordSave"); const got = await typed(p, k); await expect.poll(s.sent).toBe(1); await back(p, k); await wait(p);
    const h = await hold(p, OUT[k].read, { status: 500, json: { ok: false, error: "가상 서버 오류" } }); await btn(p, k).click(); s.free(); await expect.poll(h.sent).toBeGreaterThan(0); h.free();
    await expect(toasts(p)).toContainText("새 값을 받지 못해"); await wait(p); await shot(p, `4_${k}_못받음`); expect(await got()).toEqual([]);
    await p.unrouteAll({ behavior: "ignoreErrors" }); if (await btn(p, k).count()) await btn(p, k).click(); else { await p.getByRole("button", { name: "다시 시도" }).click(); await btn(p, k).click(); } await expect.poll(got, "다시 누르면 새 값").toEqual(["새 값"]);
  });
};
KINDS.forEach(both); SEEN.forEach(seen);
test("보기 창의 [PDF로 저장]도 친 값의 답을 기다렸다 받음", async ({ page: p }) => {
  const files: string[] = []; const h = await hold(p, "recordSave"); await typed(p, "class"); await expect.poll(h.sent).toBe(1); await back(p, "class");
  p.removeAllListeners("download"); p.on("download", (d) => files.push(d.suggestedFilename())); await p.getByRole("button", { name: `${KIDS[0]} 리포트 보기` }).click(); const v = p.getByRole("dialog", { name: "학생 리포트" });
  await v.getByRole("button", { name: "PDF로 저장", exact: true }).click(); await p.waitForTimeout(4000); const first = [...files]; await shot(p, "5_PDF_기다림"); h.free();
  await expect.poll(() => files.length).toBeGreaterThan(0); expect([first, files.length], "답이 오기 전 · 온 뒤에 받은 파일").toEqual([[], 1]); await expect(v.locator(".rp-sheet").first()).toContainText(S.A);
});
test.describe("관리 대상", () => {
  test.beforeAll(async () => { // 다음 주 과제도 D — 두 번 이어진 D 로 경보가 뜬다
    const on = "2026-03-14", x = await call(S.rq, "sessionSave", { term_id: S.t, on_date: on, start_t: "10:00", end_t: "12:00", week_label: "2주차", cells: [{ class_id: S.cls[0], subject_id: S.sub, staff_id: null, note: "" }] });
    await call(S.rq, "recordsPaste", { session_id: (x.sessions as J[]).find((y) => y.on_date === on)!.id, class_id: S.cls[0], field: "hw", rows: [{ student_id: S.stu[0], value: "D" }] });
    // 같은 반에 늘 A 인 학생 하나: 갑은 과제를 고친 뒤에도 반 평균보다 낮아 목록에 남는다(경보 줄만 빠짐)
    const s = await call(S.rq, "studentSave", { name: "가상새값병" }); await call(S.rq, "rosterAdd", { course_id: S.course, student_ids: [s.id] }); const r = ((await call(S.rq, "rosterList", { course_id: S.course })).rows as J[]).find((y) => y.student_id === s.id)!; await call(S.rq, "rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: S.cls[0] });
    for (const y of (x.sessions as J[]).filter((z) => ["2026-03-07", on].includes(z.on_date))) for (const [field, value] of [["att", "출석"], ["hw", "A"]]) await call(S.rq, "recordsPaste", { session_id: y.id, class_id: S.cls[0], field, rows: [{ student_id: s.id, value }] });
  });
  both("care"); seen("care");
  const counts = (p: Page): string[] => { // 나간 엑셀마다 갑의 '경보 건수'
    const L: string[] = []; p.on("download", async (d) => { const b = await readXlsx(new Uint8Array(readFileSync((await d.path())!))) as unknown as { rows: unknown[][] }[], [h, ...rows] = b[0].rows.map((r) => r.map((c) => String(c ?? ""))); L.push(rows.find((r) => r.includes(KIDS[0]))![h.indexOf("경보 건수")]); }); return L;
  };
  test("경보 건수 칸(반별 성적 엑셀): 총점은 받았고 경보를 다시 세는 중에 눌러도 친 값으로 센 수가 나감", async ({ page: p }) => {
    const s = await hold(p, "recordSave"); await typed(p, "dash"); const L = counts(p); await expect.poll(s.sent).toBe(1); await back(p, "dash"); await wait(p);
    const h = await hold(p, "alertsTerm"); s.free(); await expect.poll(h.sent).toBeGreaterThan(0); await wait(p); await btn(p, "dash").click(); await wait(p); const first = [...L]; await shot(p, "6_경보건수_기다림"); h.free();
    await expect.poll(() => L.length).toBe(1); await wait(p); expect([first, L], "다시 세기 전 · 센 뒤에 나간 건수").toEqual([[], ["0"]]);
  });
  test("경보 건수 칸(반별 성적 엑셀): 경보를 다시 세지 못하면 앞 수를 적지 않고 '확인 못 함'", async ({ page: p }) => {
    const s = await hold(p, "recordSave"); await typed(p, "dash"); const L = counts(p); await expect.poll(s.sent).toBe(1); await back(p, "dash"); await wait(p);
    const h = await hold(p, "alertsTerm", { status: 500, json: { ok: false, error: "가상 서버 오류" } }); s.free(); await expect.poll(h.sent).toBeGreaterThan(0); h.free(); await wait(p); await btn(p, "dash").click(); await expect.poll(() => L).toEqual(["확인 못 함"]);
  });
});
