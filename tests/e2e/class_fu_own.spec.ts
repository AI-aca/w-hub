// 실전특강 › 평가 기록 대시보드 › 관리 대상 › [조치 기록 쓰기] 창: 저장 중에 닫고 같은 줄을 다시 연 창이 앞 창의 글 · 앞 저장의 답에 물들지 않는지(할 일 목록 164번). 자료는 모두 가상.
//   반대쪽: 닫은 뒤에 저장이 실패한 글은 그 줄을 다시 열면 그대로이고, 다시 저장해도 기록이 하나인지.
import { expect as base, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdNext } from "./hold_kit";
import { testDb } from "./test_db";
import { API } from "./urls";

const expect = base.configure({ timeout: 20_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("class_fu_own"), KIDS = ["가상조치갑", "가상조치을"];
const call = (rq: APIRequestContext, a: string, b: J = {}) => apiCall(rq, a, b, S.owner, "weiz");
test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

test.beforeAll(async ({ playwright }) => { // 두 주 이어 과제 D → 관리 대상
  test.setTimeout(180_000); resetDb(); const rq = S.rq = await playwright.request.newContext(); S.owner = await token(rq, OWNER, "원장");
  await call(rq, "classSetup", { kind: "course", name: "가상 조치과정" }); S.course = (await call(rq, "classMeta")).courses[0].id;
  await call(rq, "classSetup", { kind: "term", course_id: S.course, name: "1차", starts_on: "2026-03-01", ends_on: "2026-03-31" }); await call(rq, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" }); await call(rq, "classSetup", { kind: "class", course_id: S.course, name: "가상가반" });
  const m = await call(rq, "classMeta"), subject_id = (m.subjects as J[])[0].id, class_id = (m.classes as J[])[0].id; S.term = (m.terms as J[])[0].id; S.stu = [];
  for (const name of KIDS) {
    const s = await call(rq, "studentSave", { name }); S.stu.push(s.id); await call(rq, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
    const r = ((await call(rq, "rosterList", { course_id: S.course })).rows as J[]).find((x) => x.student_id === s.id)!; await call(rq, "rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id });
  }
  for (const [on, week_label] of [["2026-03-07", "1주차"], ["2026-03-14", "2주차"]]) {
    const x = await call(rq, "sessionSave", { term_id: S.term, on_date: on, start_t: "10:00", end_t: "12:00", week_label, cells: [{ class_id, subject_id, staff_id: null, note: "" }] }), ses = (x.sessions as J[]).find((y) => y.on_date === on)!.id;
    for (const student_id of S.stu) for (const [field, value] of [["att", "출석"], ["hw", "D"]]) await call(rq, "recordsPaste", { session_id: ses, class_id, field, rows: [{ student_id, value }] });
  }
});
test.beforeEach(async () => { await db`delete from class.followups`; });
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });

const pen = (p: Page, i: number) => p.getByRole("table", { name: "관리 대상" }).locator(`tbody tr[data-sid="${S.stu[i]}"]`).getByRole("button", { name: "조치 기록 쓰기" }).first();
const box = (p: Page, i = 0) => p.getByRole("dialog", { name: `조치 기록 — ${KIDS[i]}` }), cell = (p: Page, i = 0) => box(p, i).locator(".fu-body"), save = (p: Page, i = 0) => box(p, i).getByRole("button", { name: "저장", exact: true }).click();
const asked = (p: Page) => p.getByRole("dialog", { name: "닫을까요?" }), late = (p: Page) => p.waitForTimeout(1200), logs = async () => (await db`select body from class.followups order by id`).map((x) => x.body as string);
const A = "가상 전화 상담함", B = "가상 보충수업 잡음";
const care = (p: Page) => openAs(p, OWNER, `/#/weiz/class/${S.term}/care/class/all?f=all`, 60_000); // 전체: 기록한 줄도 목록에 남음
/** 갑의 창에 글을 쓰고 [저장] → 답이 오기 전에 닫음. fail = 그 저장이 서버에서 막힘 · lost = 서버에는 들어갔는데 답이 없어짐 */
async function shutWhileSaving(p: Page, how: "ok" | "fail" | "lost" = "ok") {
  await care(p); await pen(p, 0).click(); await cell(p).fill(A);
  let free = () => {}, n = 0, cut = false; const gate = new Promise<void>((ok) => { free = ok; });
  await p.route(API, async (r) => {
    if ((r.request().postDataJSON() as J | null)?.action !== "followupSave" || n && !(how === "lost" && !cut)) return r.fallback();
    n++; if (how === "fail") { await gate; return r.fulfill({ status: 400, json: { ok: false, error: "가상 까닭으로 저장하지 못했습니다." } }); }
    const res = await r.fetch(); await gate; return how === "lost" ? r.abort() : r.fulfill({ response: res });
  });
  await save(p); await expect.poll(() => n).toBe(1); if (how !== "fail") await expect.poll(logs).toEqual([A]);
  await box(p).getByRole("button", { name: "취소" }).click(); await asked(p).locator(".df").getByRole("button", { name: "닫기", exact: true }).click(); await expect(box(p)).toHaveCount(0);
  return { free: async () => { free(); await late(p); }, back: () => { cut = true; } };
}

test("저장 중에 닫고 같은 줄을 다시 열어 씀: 새 창은 비어 있고, 앞 저장의 답이 와도 닫을 때 묻고, 저장하면 기록이 저마다 하나", async ({ page: p }) => {
  const h = await shutWhileSaving(p); await pen(p, 0).click(); await shot(p, "1_다시연창"); expect.soft(await cell(p).inputValue(), "보낸 글이 새 창에 들어 있지 않음").toBe("");
  await cell(p).fill(B); await h.free(); await shot(p, "2_답이온뒤"); await expect(box(p), "새 창이 그대로").toBeVisible(); expect(await cell(p).inputValue()).toBe(B);
  await p.keyboard.press("Escape"); await expect(asked(p), "쓴 글이 있으면 닫을 때 물음").toBeVisible(); await asked(p).getByRole("button", { name: "취소" }).click();
  await save(p); await expect(box(p)).toHaveCount(0); expect(await logs()).toEqual([A, B]);
});
test("저장 중에 닫고 같은 줄을 다시 열어 그대로 둠: 답이 온 뒤 묻지 않고 닫히고 기록은 하나", async ({ page: p }) => {
  const h = await shutWhileSaving(p); await pen(p, 0).click(); await h.free(); expect.soft(await cell(p).inputValue(), "보낸 글이 새 창에 들어 있지 않음").toBe("");
  await p.keyboard.press("Escape"); await expect(box(p)).toHaveCount(0); await pen(p, 0).click(); expect(await cell(p).inputValue()).toBe(""); expect(await logs()).toEqual([A]);
});
test("반대쪽: 닫은 뒤에 저장이 막힌 글은 다시 열면 그대로 · 묻지 않고 닫았다 열어도 그대로 · 저장하면 하나", async ({ page: p }) => {
  const h = await shutWhileSaving(p, "fail"); await h.free(); await expect(p.locator("#toasts")).toContainText("가상 까닭으로"); await shot(p, "3_막힘알림");
  for (let i = 0; i < 2; i++) { await pen(p, 0).click(); expect(await cell(p).inputValue(), "남긴 글").toBe(A); await p.keyboard.press("Escape"); await expect(box(p)).toHaveCount(0); }
  await pen(p, 0).click(); await shot(p, "4_남긴글"); await save(p); await expect(box(p)).toHaveCount(0); expect(await logs()).toEqual([A]);
  await expect(p.getByRole("table", { name: "관리 대상" }).locator(`tbody tr[data-sid="${S.stu[0]}"]`, { hasText: "기록 1건 보기" }).first(), "저장한 것이 든 새 목록").toBeVisible(); // 새 목록이 오면 줄 차례가 바뀐다 — 그 순간에 누르면 그 자리에 온 다른 학생의 창이 열린다
  await pen(p, 0).click(); expect(await cell(p).inputValue(), "저장한 뒤에는 빈 창").toBe("");
});
test("닫은 뒤에 저장이 막힌 글: 그사이 다른 학생의 기록을 써도 남아 있음 · 알림에 누구 것인지", async ({ page: p }) => {
  const h = await shutWhileSaving(p, "fail"); await pen(p, 1).click(); await cell(p, 1).fill(B); await h.free(); await shot(p, "5_다른학생창");
  await expect(p.locator("#toasts"), "누구 것인지").toContainText(KIDS[0]); await expect(box(p, 1).locator(".dlg-err"), "을의 창이 실패한 것처럼 보이지 않음").toBeHidden();
  await save(p, 1); await expect(box(p, 1)).toHaveCount(0); expect(await logs()).toEqual([B]);
  await pen(p, 0).click(); expect(await cell(p).inputValue(), "갑에게 쓴 글이 남음").toBe(A); await save(p); await expect(box(p)).toHaveCount(0); expect(await logs()).toEqual([B, A]);
});
test("닫은 뒤에 답만 없어진 글을 다시 열어 고쳐 저장: 기록이 둘이 되지 않음", async ({ page: p }) => {
  const h = await shutWhileSaving(p, "lost"); await h.free(); await expect(p.getByText("서버에 연결하지 못했습니다").first()).toBeVisible({ timeout: 60_000 }); h.back();
  await pen(p, 0).click(); expect(await cell(p).inputValue(), "남긴 글").toBe(A); await cell(p).fill(`${A} 고침`); await save(p); await expect(box(p)).toHaveCount(0); expect(await logs()).toEqual([`${A} 고침`]);
});
test("막혀서 남긴 글을 다시 보내는 중에 또 닫고 엶: 보낸 글이 새 창에 들어 있지 않고 기록은 하나", async ({ page: p }) => {
  const h = await shutWhileSaving(p, "fail"); await h.free(); await pen(p, 0).click(); expect(await cell(p).inputValue()).toBe(A);
  const again = await holdNext(p, "followupSave"); await save(p); await expect.poll(again.held).toBe(true); await box(p).getByRole("button", { name: "취소" }).click(); await asked(p).locator(".df").getByRole("button", { name: "닫기", exact: true }).click(); await expect(box(p)).toHaveCount(0);
  await pen(p, 0).click(); expect(await cell(p).inputValue(), "보낸 글이 새 창에 들어 있지 않음").toBe(""); again.free(); await late(p); await p.keyboard.press("Escape"); await expect(box(p)).toHaveCount(0); expect(await logs()).toEqual([A]);
});
test("반대쪽: 쓰던 글을 [버리고 닫기]로 닫으면 다시 연 창은 비어 있음", async ({ page: p }) => {
  await care(p); await pen(p, 0).click(); await cell(p).fill(A); await p.keyboard.press("Escape"); await asked(p).getByRole("button", { name: "버리고 닫기" }).click(); await expect(box(p)).toHaveCount(0);
  await pen(p, 0).click(); expect(await cell(p).inputValue()).toBe(""); expect(await logs()).toEqual([]);
});
