// 주간 기록 '엑셀에서 붙여넣기' 두 창 시험(가짜 자료): 창을 연 뒤 다른 분이 고친 칸은 그 칸만 막고 나머지는 저장 · 막힌 칸 표시 · 알림 하나
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { okIfAsked } from "./ask_ok";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
type J = Record<string, any>;
const S: J = {};
const LOAD = { timeout: 15_000 };
const NAMES = ["가상하나", "가상두리", "가상세찬"];

async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const records = async (rq: APIRequestContext): Promise<J[]> => (await call(rq, "weeklySheet", { session_id: S.s, class_id: S.A })).records;
const hw = async (rq: APIRequestContext) => { const m = new Map((await records(rq)).map((r) => [r.student_id, r.hw])); return S.st.map((id: string) => m.get(id) ?? null); };
/** 다른 분이 다른 창에서 한 칸을 고침 */
async function other(rq: APIRequestContext, i: number, value: string) {
  const r = (await records(rq)).find((x) => x.student_id === S.st[i]);
  await call(rq, "recordSave", { session_id: S.s, class_id: S.A, student_id: S.st[i], field: "hw", value, from: r?.hw ?? null, ver: r?.ver ?? 0 });
}
const cell = (page: Page, i: number) => page.getByLabel(`${NAMES[i]} 과제`, { exact: true }).first();
const dlg = (page: Page) => page.getByRole("dialog", { name: "엑셀에서 붙여넣기" });
async function open(page: Page) {
  await page.getByRole("button", { name: "엑셀에서 붙여넣기" }).click();
  await expect(dlg(page)).toBeVisible();
}
async function paste(page: Page, text: string) {
  await dlg(page).getByLabel("붙여넣을 내용").fill(text);
  await dlg(page).getByRole("button", { name: "넣기", exact: true }).click();
  await okIfAsked(page, "이미 값이 있는 칸을 바꿉니다", "계속", 2000); // 값이 있던 칸이면 확인 창(총괄 12-27)
}

test("준비: 반 하나 · 주차 하나 · 학생 셋", async ({ request }) => {
  const cred = await (await request.get(`${SIGN}?email=owner@test.kr&name=${encodeURIComponent("가상원장")}`)).text();
  S.owner = (await (await request.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
  await call(request, "classSetup", { kind: "course", name: "가상 붙여넣기과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "[시험] 붙여넣기" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상가반" });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id; S.A = m.classes[0].id; S.alg = m.subjects[0].id;
  await call(request, "sessionSave", { term_id: S.term, on_date: "2026-11-07", start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [{ class_id: S.A, subject_id: S.alg }] });
  await call(request, "weekSave", { term_id: S.term, category: "수학", label: "1주차" });
  S.s = (await call(request, "classTerm", { term_id: S.term })).sessions[0].id;
  S.st = [];
  for (const name of NAMES) {
    const st = await call(request, "studentSave", { name });
    S.st.push(st.id);
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [st.id] });
    const r = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === st.id);
    await call(request, "rosterSave", { course_id: S.course, student_id: st.id, ver: r.ver, class_id: S.A });
  }
});

test("두 창: 그사이 다른 분이 고친 칸만 막고 나머지는 저장 · 표시 · 알림 하나, 값을 본 뒤 다시 붙여넣으면 들어감", async ({ page, request }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "가상원장");
  await page.goto(`/#/weiz/class/${S.term}/input/${S.s}/${S.A}`);
  await expect(cell(page, 0)).toBeVisible(LOAD);
  // 방금 내가 저장한 칸은 다른 분이 고친 칸으로 보지 않는다
  await cell(page, 0).selectOption("D");
  await expect.poll(() => hw(request)).toEqual(["D", null, null]);
  await open(page);
  await other(request, 1, "C");
  await paste(page, `${NAMES[0]} A\n${NAMES[1]} B\n${NAMES[2]} A`);
  await expect.poll(async () => (await hw(request))[2], LOAD).toBe("A");
  expect(await hw(request), "다른 분이 고친 가상두리 칸만 그대로").toEqual(["A", "C", "A"]);
  await expect(dlg(page)).toBeHidden();
  const toast = page.getByText("1칸은 그사이 다른 분이 고쳐 붙여넣지 않았습니다");
  await expect(toast).toHaveCount(1);
  await expect(cell(page, 1)).toHaveValue("C");
  await expect(cell(page, 1)).toHaveAttribute("aria-invalid", "true");
  await expect(cell(page, 1)).toHaveAttribute("title", "그사이 다른 분이 고친 칸 — 붙여넣지 않았습니다");
  await expect(cell(page, 0)).toHaveValue("A");
  await expect(cell(page, 0)).toHaveAttribute("aria-invalid", "false");
  await expect(cell(page, 2)).toHaveAttribute("aria-invalid", "false");
  // 지금 값을 보고 다시 붙여넣으면 들어가고 표시가 사라진다
  await open(page);
  await paste(page, `${NAMES[1]} B`);
  await expect(dlg(page).getByText("1명에게 넣었습니다(이름으로 맞춤).")).toBeVisible();
  expect(await hw(request)).toEqual(["A", "B", "A"]);
  await dlg(page).getByRole("button", { name: "닫기" }).last().click();
  await expect(cell(page, 1)).toHaveAttribute("aria-invalid", "false");
});

test("답만 끊긴 붙여넣기(틀193): 저장됐는지 알 수 없다고 알리고, 고쳐 다시 넣으면 들어감 · 그사이 다른 분이 고친 칸은 막음", async ({ page, request }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "가상원장");
  await page.goto(`/#/weiz/class/${S.term}/input/${S.s}/${S.A}`);
  await expect(cell(page, 0)).toHaveValue("A", LOAD);
  await open(page);
  // 서버에는 들어갔는데 답만 못 받음(한 번)
  let cut = 0;
  await page.route(API, async (r) => {
    if (cut || !(r.request().postData() ?? "").includes('"recordsPaste"')) return r.fallback();
    cut++; await r.fetch(); await r.abort();
  });
  await paste(page, `${NAMES[0]} B\n${NAMES[1]} C\n${NAMES[2]} C`);
  await expect(dlg(page)).toContainText("저장됐는지 알 수 없습니다", LOAD);
  await expect(dlg(page)).not.toContainText("아무것도 넣지 않았습니다.");
  expect([cut, await hw(request)]).toEqual([1, ["B", "C", "C"]]);
  await other(request, 1, "A");
  await paste(page, `${NAMES[0]} D\n${NAMES[1]} D\n${NAMES[2]} C`);
  await expect(page.getByText("1칸은 그사이 다른 분이 고쳐 붙여넣지 않았습니다")).toHaveCount(1, LOAD);
  expect(await hw(request), "내가 앞서 보낸 칸은 고친 값으로 · 다른 분이 고친 가상두리 칸만 그대로").toEqual(["D", "A", "C"]);
});

test("보던 값을 보내지 않는 옛 화면의 붙여넣기는 지금처럼 모두 넣는다", async ({ request }) => {
  await other(request, 0, "D");
  const r = await call(request, "recordsPaste", { session_id: S.s, class_id: S.A, field: "hw", rows: S.st.map((id: string) => ({ student_id: id, value: "B" })) });
  expect(r.blocked).toBeUndefined();
  expect(await hw(request)).toEqual(["B", "B", "B"]);
});

test("붙여넣은 글을 넣지 않은 채 [닫기] → 먼저 묻고, 넣은 뒤에는 묻지 않음", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "가상원장");
  await page.goto(`/#/weiz/class/${S.term}/input/${S.s}/${S.A}`);
  await expect(cell(page, 0)).toBeVisible(LOAD);
  const box = dlg(page).getByLabel("붙여넣을 내용"), shut = dlg(page).locator(".df").getByRole("button", { name: "닫기", exact: true }), q = page.getByRole("dialog", { name: "닫을까요?" });
  await open(page); await shut.click(); await expect(dlg(page)).toHaveCount(0);
  await open(page); await box.fill("A\nB\nC"); await shut.click();
  await q.getByRole("button", { name: "취소", exact: true }).click();
  await expect(box).toHaveValue("A\nB\nC");
  await dlg(page).getByRole("button", { name: "넣기", exact: true }).click();
  await okIfAsked(page, "이미 값이 있는 칸을 바꿉니다", "계속", 2000);
  await expect(dlg(page).getByText("3명에게 넣었습니다")).toBeVisible(LOAD);
  await shut.click(); await expect(dlg(page)).toHaveCount(0); await expect(q).toHaveCount(0);
});
