// 학생 리포트와 보낸 날 적기에 다시 들어올 때 새로 받는 것 둘이 두 화면 모두에 살아 있는가. 두 고침이 report.ts 의 같은 두 줄에 놓여, 한쪽만 남겨도 타입 검사는 통과한다.
//   ① 만든 리포트 목록(setsBack): 그사이 다른 분이 리포트 이름을 바꾸거나 다른 반 학생을 넣음  ② 이름 옆 구별 글(tagDirty): 학기 자료의 답이 리포트보다 늦게 와도 옛 글이 떨어짐. 자료는 모두 가상.
import { expect as base, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdNext } from "./hold_kit";

const expect = base.configure({ timeout: 20_000 }), OWNER = "owner@test.kr", S: J = {}, [A, B] = ["가상둘다갑", "가상둘다을"], C = "가상둘다병", [K1, K2] = ["가상앞반", "가상뒷반"], [N1, N2] = ["처음 가상 리포트", "바꾼 가상 리포트"];
let rq: APIRequestContext;
const call = (a: string, b: J = {}) => apiCall(rq, a, b, S.owner, "weiz");
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const edit = async (id: string, v: J) => { await call("studentSave", { ...(await call("studentGet", { id })).student, ...v }); };
const sets = async (): Promise<J> => ((await call("reportSets", { term_id: S.t })).sets as J[]).find((s) => s.term_id === S.t)!;
// 범위 · 대상이 그대로인 저장은 만든 때의 명단을 그대로 두므로(서버 reportSetSave) 대상을 앞반에서 전체로 바꿔 다른 반 학생이 들게 한다
const save = async (name: string, class_ids: number[] = []) => { const s = await sets().catch(() => null), at = (on: string) => ({ term_id: S.t, on });
  await call("reportSetSave", { term_id: S.t, ...(s ? { no: s.no, ver: s.ver } : {}), name, mocks_only: false, from: at("2026-03-07"), to: at("2026-03-07"), mock_ids: [], target: class_ids.length ? "class" : "all", class_ids, student_ids: [] }); };
/** 학생 하나를 반에 넣고 그 반의 1주차 기록을 적음 */
const join = async (name: string, class_id: number): Promise<string> => {
  const id = (await call("studentSave", { name, school_name: "가상중" })).id as string; await call("rosterAdd", { course_id: S.course, student_ids: [id] });
  await call("rosterSave", { course_id: S.course, term_id: S.t, student_id: id, field: "class_id", value: class_id });
  for (const [field, value] of [["att", "출석"], ["hw", "B"]]) await call("recordsPaste", { session_id: S.ses, class_id, field, rows: [{ student_id: id, value }] });
  return id;
};

test.beforeEach(async ({ playwright }) => {
  test.setTimeout(120_000); await resetDb(); rq = await playwright.request.newContext(); S.owner = await token(rq, OWNER, "가상원장");
  await call("classSetup", { kind: "course", name: "가상 둘다과정" }); S.course = (await call("classMeta")).courses[0].id;
  await call("classSetup", { kind: "term", course_id: S.course, name: "1차", starts_on: "2026-03-01", ends_on: "2026-03-31" });
  await call("classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  for (const name of [K1, K2]) await call("classSetup", { kind: "class", course_id: S.course, name });
  const m = await call("classMeta"); S.t = m.terms[0].id; [S.k1, S.k2] = [K1, K2].map((n) => (m.classes as J[]).find((c) => c.name === n)!.id);
  S.ses = ((await call("sessionSave", { term_id: S.t, on_date: "2026-03-07", start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [S.k1, S.k2].map((class_id) => ({ class_id, subject_id: m.subjects[0].id, staff_id: null, note: "" })) })).sessions as J[])[0].id;
  S.a = await join(A, S.k1); S.b = await join(B, S.k1); await save(N1, [S.k1]);
});
test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: "ignoreErrors" }); await rq.dispose(); });
const go = (p: Page, h: string) => p.evaluate((x) => { location.hash = x; }, h);

for (const [name, part] of [["학생 리포트", "report"], ["보낸 날 적기", "reportsend"]] as const) {
  const at = () => `#/weiz/class/${S.t}/${part}/${S.k1}/1`, main = (p: Page) => p.locator("main.main");
  const away = async (p: Page, seen = B) => { await openAs(p, OWNER, `/${at()}`, 60_000); await expect(main(p)).toContainText(seen); await go(p, "#/weiz/students"); await expect(main(p)).toContainText(A); };

  test(`${name}: 다녀오는 사이 다른 분이 리포트 이름을 바꾸고 다른 반 학생을 넣으면, 반 고르기와 리포트 이름이 새것`, async ({ page: p }) => {
    await away(p); await join(C, S.k2); await save(N2); await go(p, at());
    await expect(main(p).locator("select option", { hasText: K2 }), "새로 든 반을 고를 수 있음").toHaveCount(1);
    await expect(main(p)).toContainText(N2); await expect(main(p)).not.toContainText(N1);
  });
  // 글이 붙는 것은 그릴 때도 되므로(kid_name.ts) 받은 이름에 굳은 글이 떨어지는 쪽을 본다 — 리포트를 다시 받아야만 떨어진다
  test(`${name}: 다녀오는 사이 이름이 같던 학생의 이름이 바뀌고 학기 자료의 답이 늦게 와도, 옛 구별 글이 이름에 남지 않음`, async ({ page: p }) => {
    await edit(S.b, { name: A, name_no: 2 }); const same = (await call("classTerm", { term_id: S.t })).same as J, [ta, tb] = [same[S.a], same[S.b]] as string[]; expect(ta && tb).toBeTruthy();
    await away(p, tb); await edit(S.b, { name: B, name_no: 1 });
    // 구별 글은 학기 자료와 학생 명단(보낸 날 적기만 받음) 두 길로 온다 — 둘 다 붙잡음
    const hs = [await holdNext(p, "classTerm"), ...(part === "reportsend" ? [await holdNext(p, "rosterList")] : [])]; await go(p, at()); await expect.poll(() => hs.every((h) => h.held())).toBe(true);
    await expect(main(p), "리포트가 먼저 옴").toContainText(B); await expect(main(p), "아직 옛 글").toContainText(ta); hs.forEach((h) => h.free());
    await expect(main(p)).not.toContainText(ta); await expect(main(p)).not.toContainText(tb); await expect(main(p)).toContainText(A);
  });
}
