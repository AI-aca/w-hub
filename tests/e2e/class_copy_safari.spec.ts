// 누를 때 새로 받아 복사하는 단추 셋 — 관리 대상 [처리할 것 복사] · 보낸 날 적기 [번호 복사] · [글 복사] — 이 사파리에서도 되는가(목록 139번).
//   사파리는 누른 그 순간에 시작하지 않은 복사를 막는다. 이 시험의 브라우저는 크롬이라 그 규칙을 흉내 낸다: 누른 그 자리가 아니면 복사를 물리치고, 그 자리에서 시작한 것만 글이 오면 담는다(진짜 사파리로 본 것이 아님).
//   크롬(진짜 클립보드)에서도 되는지, 새로 받지 못하면 복사하지 않고 알리는지도 함께 본다. 자료는 모두 가상.
import { expect as base, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdNext } from "./hold_kit";
import { API } from "./urls";

const expect = base.configure({ timeout: 20_000 }), OWNER = "owner@test.kr", S: J = {}, A = "가상복사갑", CLS = "가상복사반", TEL = ["010-0000-3333", "010-0000-4444"], BEFORE = "(복사 전)", shot = shooter("class_copy_safari");
let rq: APIRequestContext;
const call = (a: string, b: J = {}) => apiCall(rq, a, b, S.owner, "weiz");
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, permissions: ["clipboard-read", "clipboard-write"] });
const tel = async (parent_phone: string) => { await call("studentSave", { ...(await call("studentGet", { id: S.stu })).student, parent_phone }); };

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(120_000); resetDb(); rq = await playwright.request.newContext();
  S.owner = await token(rq, OWNER, "가상원장");
  await call("classSetup", { kind: "course", name: "가상 복사과정" }); const course_id = (await call("classMeta")).courses[0].id;
  await call("classSetup", { kind: "term", course_id, name: "1차", starts_on: "2026-03-01", ends_on: "2026-03-31" });
  await call("classSetup", { kind: "subject", course_id, name: "대수", category: "수학" });
  await call("classSetup", { kind: "class", course_id, name: CLS });
  const m = await call("classMeta"); S.t = m.terms[0].id; S.cls = m.classes[0].id;
  S.stu = (await call("studentSave", { name: A, school_name: "가상중" })).id;
  await call("rosterAdd", { course_id, student_ids: [S.stu] });
  await call("rosterSave", { course_id, term_id: S.t, student_id: S.stu, field: "class_id", value: S.cls });
  for (const [on_date, week_label] of [["2026-03-07", "1주차"], ["2026-03-14", "2주차"]]) {
    const x = await call("sessionSave", { term_id: S.t, on_date, start_t: "10:00", end_t: "12:00", week_label, cells: [{ class_id: S.cls, subject_id: m.subjects[0].id, staff_id: null, note: "" }] });
    const session_id = (x.sessions as J[]).find((y) => y.on_date === on_date)!.id;
    for (const [field, value] of [["att", "출석"], ["hw", "D"]]) await call("recordsPaste", { session_id, class_id: S.cls, field, rows: [{ student_id: S.stu, value }] });
  }
  const at = (on: string) => ({ term_id: S.t, on });
  await call("reportSetSave", { term_id: S.t, name: "가상 리포트", mocks_only: false, from: at("2026-03-07"), to: at("2026-03-14"), mock_ids: [], target: "all", class_ids: [], student_ids: [] });
});
test.beforeEach(() => tel(TEL[0]));
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));
test.afterAll(() => rq?.dispose());

/** 사파리의 규칙: 누른 그 자리에서 부른 것만 받는다(그 자리에서 시작했으면 글은 나중에 와도 된다). 글이 오지 않으면 담지 않는다 */
const safari = (p: Page) => p.addInitScript((before) => {
  const w = window as unknown as { __clip: string }; w.__clip = before; let hot = false;
  addEventListener("click", () => { hot = true; setTimeout(() => { hot = false; }, 0); }, true);
  const no = () => Promise.reject(new DOMException("누른 그 자리가 아님", "NotAllowedError"));
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
    writeText: (t: string) => (hot ? Promise.resolve().then(() => { w.__clip = t; }) : no()),
    write: (L: ClipboardItem[]) => (hot ? L[0].getType("text/plain").then((b) => b.text()).then((t) => { w.__clip = t; }) : no()), readText: () => Promise.resolve(w.__clip) } });
}, BEFORE);
const clip = async (p: Page) => (await p.evaluate(() => navigator.clipboard.readText())).replace(/\r/g, "");
const toasts = (p: Page) => p.locator("#toasts");

interface Btn { name: string; at: () => string; btn: string; /** 누를 때 부르는 것 */ act: string; has: string; ok: string }
const BTNS: Btn[] = [
  { name: "처리할 것 복사", at: () => `care/class/${S.cls}`, btn: "처리할 것 복사", act: "classTerm", has: `${CLS} ${A}`, ok: "처리할 것을 복사했습니다" },
  { name: "번호 복사", at: () => `reportsend/${S.cls}/1`, btn: `${A} 학부모 연락처 번호 복사`, act: "studentPhones", has: TEL[1], ok: "그사이 바뀐 연락처를 복사했습니다" },
  { name: "글 복사", at: () => `reportsend/${S.cls}/1`, btn: `${A} 안내 문구 글 복사`, act: "reportData", has: A, ok: "안내 문구를 복사했습니다" },
];
for (const [i, b] of BTNS.entries()) for (const way of ["사파리 흉내", "크롬"] as const) {
  const open = async (p: Page) => {
    if (way !== "크롬") await safari(p);
    await openAs(p, OWNER, `/#/weiz/class/${S.t}/${b.at()}`, 60_000); await expect(p.locator("main")).toContainText(b.name === "처리할 것 복사" ? A : TEL[0]);
    if (way === "크롬") await p.evaluate((t) => navigator.clipboard.writeText(t), BEFORE);
    await tel(TEL[1]); return p.getByRole("button", { name: b.btn, exact: true });
  };
  test(`[${b.name}] ${way}: 답이 3초 늦게 와도 새로 받은 글이 복사되고, 그 전에는 앞서 복사한 것이 그대로`, async ({ page: p }) => {
    const x = await open(p), h = await holdNext(p, b.act);
    await x.click(); await expect.poll(h.held).toBe(true); await p.waitForTimeout(3000); expect(await clip(p), "답이 오기 전").toBe(BEFORE);
    h.free(); await expect(toasts(p)).toContainText(b.ok); expect(await clip(p)).toContain(b.has); await shot(p, `${i + 1}_${way === "크롬" ? "크롬" : "사파리"}`);
  });
  test(`[${b.name}] ${way}: 새로 받지 못하면 복사하지 않고 알림 · 다시 누르면 복사됨`, async ({ page: p }) => {
    const x = await open(p);
    await p.route(API, (r) => ((r.request().postDataJSON() as J | null)?.action === b.act ? r.fulfill({ status: 400, json: { ok: false, error: "가상으로 거절함" } }) : r.fallback()));
    await x.click(); await expect(toasts(p)).toContainText("새 값을 받지 못해 복사하지 않았습니다"); await p.waitForTimeout(700); expect(await clip(p)).toBe(BEFORE); await expect(toasts(p)).not.toContainText("브라우저 권한");
    await p.unrouteAll({ behavior: "ignoreErrors" }); await x.click(); await expect(toasts(p)).toContainText(b.ok); expect(await clip(p)).toContain(b.has);
  });
}
