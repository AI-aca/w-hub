// 보던 리포트 · 반이 새로 받은 목록에서 빠지거나 차례가 바뀜(할 일 목록 143번): 다른 메뉴에 다녀오는 사이 다른 분이 리포트를 만들거나 삭제하거나 받을 반을 바꿨을 때,
//   화면이 말없이 다른 리포트 · 다른 반으로 넘어가 거기에 보낸 날이나 총평을 적게 되지 않는지. '다른 분'은 서버에 바로 보낸 저장이다. 자료는 모두 가상.
import { expect as base, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdNext } from "./hold_kit";

const expect = base.configure({ timeout: 20_000 }), OWNER = "owner@test.kr", S: J = {}, shot = shooter("report_gone"), KIDS = ["가상남길갑", "가상남길을"]; // 앞 = 가반, 뒤 = 나반
const call = (a: string, b: J = {}) => apiCall(S.rq, a, b, S.owner, "weiz"), ON = "2026-03-07";
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));
test.afterAll(() => S.rq?.dispose());
test.beforeAll(async ({ playwright }) => {
  test.setTimeout(180_000); resetDb(); S.rq = await playwright.request.newContext(); S.owner = await token(S.rq, OWNER, "원장");
  await call("classSetup", { kind: "course", name: "가상 남길과정" }); S.course = (await call("classMeta")).courses[0].id;
  await call("classSetup", { kind: "term", course_id: S.course, name: "1차", starts_on: "2026-03-01", ends_on: "2026-03-31" }); await call("classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  for (const name of ["가상가반", "가상나반"]) await call("classSetup", { kind: "class", course_id: S.course, name });
  const m = await call("classMeta"), id = (L: J[], n: string) => L.find((x) => x.name === n)!.id as number; S.t = id(m.terms, "1차"); S.cls = [id(m.classes, "가상가반"), id(m.classes, "가상나반")]; S.stu = [];
  for (const [i, name] of KIDS.entries()) {
    const s = await call("studentSave", { name }); S.stu.push(s.id); await call("rosterAdd", { course_id: S.course, student_ids: [s.id] });
    const r = ((await call("rosterList", { course_id: S.course })).rows as J[]).find((x) => x.student_id === s.id)!; await call("rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: S.cls[i] });
  }
  const x = await call("sessionSave", { term_id: S.t, on_date: ON, start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: (S.cls as number[]).map((class_id) => ({ class_id, subject_id: id(m.subjects, "대수"), staff_id: null, note: "" })) });
  const ses = (x.sessions as J[]).find((y) => y.on_date === ON)!.id; for (const i of [0, 1]) for (const [field, value] of [["att", "출석"], ["hw", "D"]]) await call("recordsPaste", { session_id: ses, class_id: S.cls[i], field, rows: [{ student_id: S.stu[i], value }] });
});

const sets = async () => (await call("reportSets", { term_id: S.t })).sets as J[];
/** 리포트 만들기(old = 그 리포트의 받을 반 고치기). cls 없으면 전체 */
const save = (name: string, cls: number[] = [], old?: J) => call("reportSetSave", { term_id: S.t, ...(old ? { no: old.no, ver: old.ver } : {}), name, mocks_only: false, from: { term_id: S.t, on: ON }, to: { term_id: S.t, on: ON }, mock_ids: [], target: cls.length ? "class" : "all", class_ids: cls, student_ids: [] });
const named = async (name: string) => (await sets()).find((s) => s.name === name)!;
const go = (p: Page, h: string) => p.evaluate((x) => { location.hash = x; }, h), main = (p: Page) => p.locator("main.main"), pick = (p: Page, n: string) => p.getByRole("combobox", { name: n, exact: true }).locator("option:checked");
/** 다른 메뉴에 다녀오는 사이 다른 분이 바꿈. 새 목록은 붙잡아 두었다가 놓는다(보던 것이 그려진 뒤 바뀌는 것을 봄) */
async function back(p: Page, at: string, change: () => Promise<unknown>): Promise<void> {
  await go(p, "#/weiz/students"); await expect(main(p)).toContainText(KIDS[0]); await change(); const h = await holdNext(p, "reportSets"); await go(p, at); await expect.poll(h.held, "돌아와서 새로 받음").toBe(true); h.free(); await p.waitForTimeout(1500);
}

test("보낸 날 적기(주소에 리포트 번호 없음): 다른 분이 리포트를 새로 만들어도 보던 리포트 그대로이고, 적은 날이 그 리포트에 들어감", async ({ page: p }) => {
  await save("가상 첫 리포트"); const first = await named("가상 첫 리포트"), at = `#/weiz/class/${S.t}/reportsend`, day = (n: string) => p.getByLabel(`${n} 보낸 날`, { exact: true });
  await openAs(p, OWNER, `/${at}`, 60_000); await expect(pick(p, "리포트")).toContainText("가상 첫 리포트"); await expect(day(KIDS[0])).toBeVisible();
  await back(p, at, () => save("가상 나중 리포트", [S.cls[0]])); await shot(p, "1_새로만듦"); await expect(pick(p, "리포트"), "보던 리포트 그대로").toContainText("가상 첫 리포트");
  await day(KIDS[0]).fill("2026-03-28"); await day(KIDS[0]).press("Enter"); await expect.poll(async () => ((await call("reportExtra", { term_id: S.t, k: first.no })).sends as J[]).find((x) => x.student_id === S.stu[0])?.sent_on ?? "", "보던 리포트에 적힘").toBe("2026-03-28");
});
test("보낸 날 적기(주소에 리포트 번호 없음): 보던 리포트를 다른 분이 삭제하면 다른 리포트로 넘어가지 않고 없다고 알림", async ({ page: p }) => {
  await save("가상 남을 리포트"); await save("가상 삭제할 리포트", [S.cls[0]]); const at = `#/weiz/class/${S.t}/reportsend`;
  await openAs(p, OWNER, `/${at}`, 60_000); await expect(pick(p, "리포트")).toContainText("가상 삭제할 리포트"); await expect(p.getByLabel(`${KIDS[0]} 보낸 날`, { exact: true })).toBeVisible();
  await back(p, at, async () => { const s = await named("가상 삭제할 리포트"); await call("reportSetDelete", { term_id: S.t, no: s.no, ver: s.ver }); }); await shot(p, "2_삭제됨");
  await expect(p.getByTestId("rp-gone")).toBeVisible(); await expect(p.getByLabel(/ 보낸 날$/), "적는 칸이 없음").toHaveCount(0); await expect(pick(p, "리포트"), "다른 리포트 이름이 보이지 않음").toHaveText("없는 리포트");
  // 위에서 다른 리포트를 고르면 그 리포트
  await p.getByRole("combobox", { name: "리포트", exact: true }).selectOption({ label: await p.getByRole("combobox", { name: "리포트", exact: true }).locator("option", { hasText: "가상 남을 리포트" }).innerText() }); await expect(p.getByLabel(/ 보낸 날$/).first()).toBeVisible();
});
for (const [menu, what] of [["report", "학생 리포트"], ["reportsend", "보낸 날 적기"]] as const) test(`${what}: 보던 반이 그 리포트에서 빠지면 다른 반으로 넘어가지 않고 알림`, async ({ page: p }) => {
  const name = `가상 반 바꿀 리포트 ${menu}`; await save(name, S.cls); const s = await named(name), at = `#/weiz/class/${S.t}/${menu}/${S.cls[1]}/${s.no}`;
  await openAs(p, OWNER, `/${at}`, 60_000); await expect(main(p)).toContainText(KIDS[1]); await expect(pick(p, "반")).toHaveText("가상나반");
  await back(p, at, async () => save(name, [S.cls[0]], await named(name))); await shot(p, `3_반빠짐_${menu}`);
  await expect(p.getByTestId("rp-nocls")).toBeVisible(); await expect(pick(p, "반"), "보던 반 그대로").toContainText("가상나반"); await expect(main(p), "다른 반 학생이 보이지 않음").not.toContainText(KIDS[0]);
  await p.getByRole("combobox", { name: "반", exact: true }).selectOption({ label: "가상가반" }); await expect(main(p)).toContainText(KIDS[0]); await expect(p.getByTestId("rp-nocls")).toHaveCount(0);
});

// 반이 꺼지거나 석차 묶음이 바뀜: 반 목록은 새로 고침할 때와 엑셀로 내보낼 때 새로 받는다
const klass = (name: string, more: J = {}) => call("classSetup", { kind: "class", course_id: S.course, name, ...more }), clsId = async (name: string) => ((await call("classMeta")).classes as J[]).find((x) => x.name === name)!.id as number;
for (const [menu, label, what] of [["dash", "반", "평가 기록 대시보드"], ["rank", "같이 석차 낼 반", "여러 반 석차"]] as const) test(`${what}: 보던 반을 다른 분이 끄면 첫 반으로 넘어가지 않고 알림`, async ({ page: p }) => {
  const name = `가상끌반${menu}`; await klass(name); const id = await clsId(name);
  await openAs(p, OWNER, `/#/weiz/class/${S.t}/${menu}/${id}`, 60_000); await expect(pick(p, label)).toContainText(name);
  await klass(name, { id, active: false }); await p.reload(); await expect(main(p).getByRole("combobox", { name: label, exact: true })).toBeVisible({ timeout: 60_000 }); await p.waitForTimeout(1500); await shot(p, `4_반꺼짐_${menu}`);
  await expect(p.getByTestId("rp-nocls")).toHaveText(`보던 반(${name})이 삭제되었거나 꺼졌습니다. 다시 골라 주세요.`); await expect(main(p), "다른 반 학생이 보이지 않음").not.toContainText(KIDS[0]);
  await p.getByRole("combobox", { name: label, exact: true }).selectOption({ label: menu === "dash" ? "가상가반" : "가상가반 (이 반만)" }); await expect(main(p)).toContainText(KIDS[0]); await expect(p.getByTestId("rp-nocls")).toHaveCount(0);
});
test("여러 반 석차(주소에 묶음 없음): 보던 묶음을 다른 분이 풀면 내보내기를 눌러도 다른 반 석차로 넘어가지 않고 알림", async ({ page: p }) => {
  const both = (rank_grp: string) => Promise.all([0, 1].map((i) => klass(["가상가반", "가상나반"][i], { id: S.cls[i], rank_grp }))), sel = p.getByRole("combobox", { name: "같이 석차 낼 반", exact: true });
  await both("가상묶음"); try {
    await openAs(p, OWNER, `/#/weiz/class/${S.t}/rank`, 60_000); await expect(pick(p, "같이 석차 낼 반")).toContainText("가상묶음"); await expect(main(p)).toContainText(KIDS[1]); let files = 0; p.on("download", () => { files++; });
    await both(""); await p.getByRole("button", { name: "엑셀로 내보내기", exact: true }).click(); await p.waitForTimeout(3000); await shot(p, "5_묶음풀림");
    await expect(p.getByTestId("rp-nocls")).toHaveText("보던 '같이 석차 낼 반'(가상묶음)이 삭제되었거나 바뀌었습니다. 다시 골라 주세요."); await expect(pick(p, "같이 석차 낼 반")).toHaveText("가상묶음"); expect(files, "없는 묶음의 엑셀이 나오지 않음").toBe(0); await expect(p.getByText("불러오지 못했습니다"), "알림 하나만").toHaveCount(0);
    await sel.selectOption({ label: "가상나반 (이 반만)" }); await expect(main(p)).toContainText(KIDS[1]); await expect(p.getByTestId("rp-nocls")).toHaveCount(0);
  } finally { await both(""); }
});
