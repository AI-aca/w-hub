// 주간 기록 [엑셀에서 붙여넣기]: 답을 기다리는 사이 창을 닫고 다른 반의 창을 열어 붙여넣었을 때(할 일 161번). 창마다 제 글만 제 반에 들어가야 한다.
//   전에는 붙여넣은 글 · 항목 · 알림이 하나뿐이라, 앞 창이 기다렸다가 새 창의 글을 앞 반에 보내거나 앞 창의 답이 새 창의 글을 지우고 '넣었습니다'라고 했다. 자료는 모두 지어낸 가상 자료.
import { expect, type Page, test } from "@playwright/test";
import { type Call, caller, day, seedCourse, WS as A } from "./class_walk_kit";
import { type J, openAs, shooter } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdNext } from "./hold_kit";
import { SHEET_RULES } from "./sheet_rules";

test.describe.configure({ mode: "default", timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 20_000 });
const LOAD = { timeout: 30_000 }, S: J = {}, shot = shooter("week_paste_own"), KIDS = { 가상가반: ["가상가하나", "가상가두리"], 가상나반: ["가상나하나", "가상나두리"] };
type K = keyof typeof KIDS;
let wk: Call, no = 0;
test.beforeAll(async ({ playwright }) => {
  test.setTimeout(120_000); resetDb(); wk = await caller(playwright);
  S.w = await seedCourse(wk, { name: "가상 붙임과정", term: [day(-60), day(60)], classes: Object.keys(KIDS), subjects: [["가상기하", "수학"]], students: (Object.keys(KIDS) as K[]).flatMap((k) => KIDS[k].map((n): [string, string] => [n, k])) });
  await wk("rulesSave", { course_id: S.w.course, term_id: S.w.term, ...SHEET_RULES });
});
/** 걸음마다 새 주(빈 표) */
test.beforeEach(async () => {
  const label = `${++no}주차`; await wk("sessionSave", { term_id: S.w.term, on_date: day(-40 + no * 7), start_t: "10:00", end_t: "12:00", week_label: label, cells: Object.keys(KIDS).map((k) => ({ class_id: S.w.cls[k], subject_id: S.w.sub.가상기하 })) });
  S.week = ((await wk("classTerm", { term_id: S.w.term })).weeks as J[]).find((x) => x.label === label)!.id;
});
const url = (k: K) => `#/${A}/class/${S.w.term}/week/now/${S.w.cls[k]}/${S.w.sub.가상기하}/${S.week}`;
const dlg = (p: Page, name = "엑셀에서 붙여넣기") => p.getByRole("dialog", { name, exact: true }), text = (p: Page) => dlg(p).getByLabel("붙여넣을 내용"), put = (p: Page) => dlg(p).getByRole("button", { name: "넣기", exact: true }), cell = (p: Page, f: string, i = 0) => p.locator(`main [data-f="${f}"]`).nth(i);
/** 그 반 두 학생의 칸(반 명단의 차례 = 표의 차례) */
const got = async (k: K, f = "test") => { const r = (await wk("weekSheet", { term_id: S.w.term, class_id: S.w.cls[k], subject_id: S.w.sub.가상기하, week_id: S.week })).rows as J[]; return r.slice().sort((a, b) => String(a.student.name).localeCompare(String(b.student.name), "ko")).map((x) => x[f]); };
const enter = async (p: Page, k: K) => { await p.evaluate((h) => { location.hash = h; }, url(k)); await expect(p.locator("main table tbody")).toContainText(KIDS[k][0], LOAD); };
const openPaste = async (p: Page, item: string | null, t?: string) => { await p.getByRole("button", { name: "엑셀에서 붙여넣기", exact: true }).click(); if (item) await dlg(p).getByLabel("붙여넣을 항목").selectOption(item); if (t) await text(p).fill(t); };
/** 답을 기다리는 창을 닫음: "닫아도 저장은 끝까지 됩니다" */
const shut = async (p: Page) => { await p.keyboard.press("Escape"); await dlg(p, "닫을까요?").getByRole("button", { name: "닫기", exact: true }).last().click(); await expect(p.getByRole("dialog")).toHaveCount(0); };
const both = async (p: Page, name: string) => { await shot(p, name); await p.setViewportSize({ width: 1280, height: 800 }); await shot(p, `${name}_1280`); await p.setViewportSize({ width: 1707, height: 897 }); };
/** 가반에서 앞 칸(태도) 저장의 답을 붙잡아 둔 채 점수를 붙여넣고 [넣기] → 기다리는 창을 닫음 */
const waitCell = async (p: Page, t = "80\n81") => {
  await openAs(p, "owner@test.kr", `/${url("가상가반")}`, 45_000); await expect(cell(p, "beh")).toBeVisible(LOAD);
  const h = await holdNext(p, "recordSave"); await cell(p, "beh").fill("1"); await cell(p, "beh").press("Tab"); await expect.poll(h.held, LOAD).toBe(true); await openPaste(p, "test", t); await put(p).click(); await expect(put(p)).toBeDisabled(); await shut(p); return h;
};
/** 이름으로 붙여 표의 차례와 상관없이 견줌 */
const named = (k: K, a: number, b: number) => `${KIDS[k][0]}\t${a}\n${KIDS[k][1]}\t${b}`, sorted = (k: K, a: number, b: number) => KIDS[k].map((n, i) => [n, i ? b : a] as const).sort((x, y) => x[0].localeCompare(y[0], "ko")).map((x) => x[1]);

test("① 앞 칸 저장을 기다리는 사이 닫고 다른 반 창에 점수만 붙여넣음 → 앞 반에는 앞 글, 새 창의 글은 그대로 남아 새 반에", async ({ page: p }) => {
  const h = await waitCell(p); await enter(p, "가상나반"); await openPaste(p, "test", "10\n11"); h.free();
  await expect.poll(async () => (await got("가상가반")).slice().sort(), LOAD).toEqual([80, 81]); expect(await got("가상나반"), "새 반은 아직").toEqual([null, null]); await p.waitForTimeout(800);
  await both(p, "1_새창의글"); await expect(text(p), "새 창의 글").toHaveValue("10\n11"); await expect(dlg(p)).not.toContainText("넣었습니다"); await put(p).click(); await expect(dlg(p)).toContainText("2명에게 넣었습니다", LOAD); expect((await got("가상나반")).slice().sort()).toEqual([10, 11]); expect((await got("가상가반")).slice().sort()).toEqual([80, 81]);
});
test("① 새 창에 아직 붙여넣지 않았으면 앞 글이 말없이 버려지지 않고 앞 반에 들어감", async ({ page: p }) => {
  const h = await waitCell(p); await enter(p, "가상나반"); await openPaste(p, null); h.free(); await expect.poll(async () => (await got("가상가반")).slice().sort(), LOAD).toEqual([80, 81]); await p.waitForTimeout(800); await expect(text(p)).toHaveValue(""); await expect(dlg(p)).not.toContainText("넣었습니다"); await expect(dlg(p)).not.toContainText("읽을 수 있는 값이 없습니다"); expect(await got("가상나반")).toEqual([null, null]);
});
test("① 새 창에서 다른 항목을 골라도 앞 글은 누른 때의 항목으로 들어감", async ({ page: p }) => {
  const h = await waitCell(p); await enter(p, "가상나반"); await openPaste(p, "nt"); h.free(); await expect.poll(async () => (await got("가상가반")).slice().sort(), LOAD).toEqual([80, 81]); expect(await got("가상가반", "nt")).toEqual([null, null]);
});
test("② 보낸 뒤 답을 기다리는 사이 닫고 다른 반 창에 붙여넣음 → 새 창의 글이 지워지지 않고 '넣었습니다'가 나오지 않음", async ({ page: p }) => {
  await openAs(p, "owner@test.kr", `/${url("가상가반")}`, 45_000); await expect(cell(p, "test")).toBeVisible(LOAD); await openPaste(p, "test", named("가상가반", 80, 81)); const h = await holdNext(p, "recordsPaste"); await put(p).click(); await expect.poll(h.held, LOAD).toBe(true); await shut(p);
  await enter(p, "가상나반"); await openPaste(p, "test", named("가상나반", 10, 11)); h.free(); await p.waitForTimeout(1500); await both(p, "2_새창의글"); await expect(text(p), "새 창의 글").toHaveValue(named("가상나반", 10, 11)); await expect(dlg(p)).not.toContainText("넣었습니다"); expect(await got("가상나반")).toEqual([null, null]); expect(await got("가상가반")).toEqual(sorted("가상가반", 80, 81));
  await put(p).click(); await expect(dlg(p)).toContainText("2명에게 넣었습니다", LOAD); expect(await got("가상나반")).toEqual(sorted("가상나반", 10, 11));
});
test("닫은 창의 글을 넣지 못했으면 어느 반인지와 까닭을 알림으로 알림", async ({ page: p }) => {
  const h = await waitCell(p, "80\n81\n82"); await enter(p, "가상나반"); await openPaste(p, "test", "10\n11"); h.free(); await expect(p.locator("#toasts")).toContainText("아무것도 넣지 않았습니다.", LOAD); await both(p, "3_닫은창의까닭"); await expect(p.locator("#toasts")).toContainText("가상가반 가상기하 붙여넣기: 줄 수(3)가 학생 수(2)보다 많습니다."); await expect(dlg(p).locator(".note b"), "새 창에는 앞 창의 까닭이 없음").toHaveCount(0); await expect(text(p)).toHaveValue("10\n11"); expect(await got("가상가반")).toEqual([null, null]);
});
test("반대쪽 · 창 하나에서는 전처럼: 넣으면 글이 비고 몇 명인지 보임 · 이어서 붙여넣음 · 마지막에 고른 항목은 다음에 열 때 그대로", async ({ page: p }) => {
  await openAs(p, "owner@test.kr", `/${url("가상가반")}`, 45_000); await expect(cell(p, "test")).toBeVisible(LOAD); await openPaste(p, "nt", named("가상가반", 1, 2)); await put(p).click(); await expect(dlg(p)).toContainText("2명에게 넣었습니다(이름으로 맞춤).", LOAD); await expect(text(p)).toHaveValue(""); expect(await got("가상가반", "nt")).toEqual(sorted("가상가반", 1, 2));
  await text(p).fill(named("가상가반", 3, 4)); await expect(dlg(p)).not.toContainText("넣었습니다"); await put(p).click(); await dlg(p, "이미 값이 있는 칸을 바꿉니다").getByRole("button", { name: "계속" }).click(); await expect(dlg(p)).toContainText("2명에게 넣었습니다", LOAD); expect(await got("가상가반", "nt")).toEqual(sorted("가상가반", 3, 4)); await dlg(p).locator(".df").getByRole("button", { name: "닫기", exact: true }).click(); await expect(p.getByRole("dialog")).toHaveCount(0);
  await enter(p, "가상나반"); await openPaste(p, null); await expect(dlg(p).getByLabel("붙여넣을 항목"), "마지막에 고른 항목").toHaveValue("nt"); await expect(text(p)).toHaveValue(""); await expect(dlg(p)).not.toContainText("넣었습니다");
});
