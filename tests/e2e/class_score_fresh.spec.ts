// 석차 · 관리 대상(할 일 목록 127번): 같은 주소로 돌아오면 이 창에서 저장했을 때만 새로 받아, 그사이 다른 분이 넣은 점수가 빠진 옛 숫자가 아무 표시 없이 남았다.
//   '다른 분' = 화면 밖에서 바로 부른 저장. 자료는 모두 가상.
import { expect as base, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdNext } from "./hold_kit";

const expect = base.configure({ timeout: 20_000 }), OWNER = "owner@test.kr", S: J = {}, shot = shooter("class_score_fresh"), KIDS = ["가상길갑", "가상길을", "가상길병", "가상길정"]; // 앞 둘 = 가반, 뒤 둘 = 나반
const call = (a: string, b: J = {}) => apiCall(S.rq, a, b, S.owner, "weiz");
test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(180_000); resetDb(); S.rq = await playwright.request.newContext(); S.owner = await token(S.rq, OWNER, "원장");
  const meta = () => call("classMeta"), id = (L: J[], n: string) => L.find((x) => x.name === n)!.id as number;
  await call("classSetup", { kind: "course", name: "가상 석차과정" }); S.course = (await meta()).courses[0].id;
  await call("classSetup", { kind: "term", course_id: S.course, name: "1차", starts_on: "2026-03-01", ends_on: "2026-03-31" });
  await call("classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  for (const name of ["가상가반", "가상나반"]) await call("classSetup", { kind: "class", course_id: S.course, name });
  const m = await meta(); S.term = id(m.terms, "1차"); S.cls = [id(m.classes, "가상가반"), id(m.classes, "가상나반")]; S.stu = [];
  for (const [i, name] of KIDS.entries()) {
    const s = await call("studentSave", { name }); S.stu.push(s.id); await call("rosterAdd", { course_id: S.course, student_ids: [s.id] });
    const r = ((await call("rosterList", { course_id: S.course })).rows as J[]).find((x) => x.student_id === s.id)!;
    await call("rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: S.cls[i < 2 ? 0 : 1] });
  }
  const x = await call("sessionSave", { term_id: S.term, on_date: "2026-03-07", start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: (S.cls as number[]).map((class_id) => ({ class_id, subject_id: id(m.subjects, "대수"), staff_id: null, note: "" })) });
  S.ses = (x.sessions as J[]).find((y) => y.on_date === "2026-03-07")!.id;
  for (const i of KIDS.keys()) await mark(i, "att", "출석");
});
test.afterAll(() => S.rq?.dispose());
const mark = (i: number, field: string, value: string) => call("recordsPaste", { session_id: S.ses, class_id: S.cls[i < 2 ? 0 : 1], field, rows: [{ student_id: S.stu[i], value }] });

for (const [name, menu, read] of [["석차", "rank", "evalResult"], ["관리 대상", "care", "focusData"]]) test(`${name}: 화면을 두고 다른 메뉴에 다녀옴: 그사이 다른 분이 넣은 숙제 점수가 보이고, 받는 동안 보이던 표가 비지 않음`, async ({ page: p }) => {
  const tbl = p.locator("main.main .content table").first(), text = () => tbl.evaluate((t) => [...t.querySelectorAll("tr")].map((r) => [...r.children].map((c) => c.textContent?.trim()).join(" ")).join("\n"));
  const go = (h: string) => p.evaluate((x) => { location.hash = x; }, h);
  for (const i of KIDS.keys()) await mark(i, "hw", i % 2 ? "D" : "A"); // 반마다 둘째가 반 평균 아래 = 관리 대상
  await openAs(p, OWNER, `/#/weiz/class/${S.term}/${menu}`, 60_000); await expect(tbl).toContainText(KIDS[1]); await p.waitForTimeout(600);
  const was = await text(), here = await p.evaluate(() => location.hash);
  await go("#/weiz/students"); await expect(p.getByRole("navigation", { name: "메뉴" }).getByRole("link", { name: "학생", exact: true })).toHaveAttribute("aria-current", "page"); await expect(p.locator("main.main")).toContainText(KIDS[0]);
  await mark(0, "hw", "D"); await mark(1, "hw", "A"); const h = await holdNext(p, read); await go(here);
  await expect.poll(text, "받는 동안 보이던 표").toBe(was); await expect.poll(h.held, "돌아와서 새로 받음").toBe(true); await shot(p, `${menu}_받는중`); h.free();
  await expect.poll(text, "다른 분이 넣은 점수").not.toBe(was); if (menu === "care") { await expect(tbl).toContainText(KIDS[0]); await expect(tbl, "점수가 오른 학생은 빠짐").not.toContainText(KIDS[1]); } await shot(p, `${menu}_받은뒤`);
});
