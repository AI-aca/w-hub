// 학생 여럿 등록에서 '동명이인으로 새로'로 넣은 두 학생(이름 · 학교 · 센터가 모두 같음 — 명부에 번호 0 · 1 로 남는다)이 실전특강 화면마다 (1) · (2) 로 갈리는지(총괄 12-28).
//   한 명을 그만둠으로 바꿔도 남은 학생의 번호는 그대로. 학부모께 가는 안내장은 이름만. 자료는 모두 가상.
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { call, type J, OWNER, seedBase, seedNormal } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { seedReport } from "./report_seed";

const expect = baseExpect.configure({ timeout: 45_000 });
const S: J = {};
const NAME = "가상쌍둥";
const c = (page: Page, action: string, body: J = {}) => call(page.request, S.owner, action, body, S.wsA);

test.describe.configure({ mode: "serial" });
test.beforeEach(({ page }) => { test.setTimeout(300_000); page.setDefaultTimeout(45_000); });
test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me), { owner });
});

const shot = async (page: Page, n: string) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `test-results/shots/same_name_bulk/${n}_1707.png` });
};

test("동명이인으로 새로 넣은 두 학생: 주간 기록 · 평가 · 합친 석차 · 리포트 목록 · 학생·반편성에서 (1) · (2) 로 갈림 · 화면의 이름을 복사해 붙여넣기", async ({ page }) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.email);
  // 1. 학생 여럿 등록: 같은 줄 둘 → 둘째는 '동명이인으로 새로'
  await page.goto(`/#/${S.wsA}/students/new/many`);
  const form = page.getByLabel("여러 명 등록"), reg = page.getByRole("dialog", { name: "학생 등록" }).locator(".df").getByRole("button", { name: "등록", exact: true });
  await form.getByLabel("모두 이 센터로").selectOption({ index: 2 });
  for (const i of [1, 2]) {
    await form.getByLabel(`${i}번째 줄 이름`, { exact: true }).fill(NAME);
    await form.getByLabel(`${i}번째 줄 학교`, { exact: true }).fill("가상쌍둥중학교");
  }
  await reg.click();
  await form.getByLabel(/^이름이 같은 다른 학생으로 새로/).check();
  await reg.click();
  await expect(page.locator("#toasts")).toContainText("1명을 등록했습니다.");
  const two = ((await c(page, "studentList")).rows as J[]).filter((r) => r.name === NAME).sort((a, b) => a.name_no - b.name_no);
  expect(two.map((r) => r.name_no), "명부에 남는 번호").toEqual([0, 1]);
  // 2. 과정에 넣고 가1반 · 점수(첫째 41 · 둘째 72)
  const m = await c(page, "classMeta"), course = m.courses[0].id, term = m.terms.find((t: J) => t.name === "가상 학기").id, cls = m.classes[0].id;
  const alg = m.subjects.find((x: J) => x.name === "대수").id, t = await c(page, "classTerm", { term_id: term });
  const s1 = t.sessions.find((x: J) => x.cells.some((y: J) => y.class_id === cls && y.subject_id === alg));
  for (const [i, st] of two.entries()) {
    await c(page, "rosterAdd", { course_id: course, student_ids: [st.id] });
    const r = (await c(page, "rosterList", { course_id: course })).rows.find((x: J) => x.student_id === st.id);
    await c(page, "rosterSave", { course_id: course, student_id: st.id, ver: r.ver, class_id: cls });
    await c(page, "recordsPaste", { session_id: s1.id, class_id: cls, field: "att", rows: [{ student_id: st.id, value: "출석" }] });
    await c(page, "recordsPaste", { session_id: s1.id, class_id: cls, field: "test", rows: [{ student_id: st.id, value: [41, 72][i] }] });
  }
  // 3. 화면마다: 두 학생이 (1) · (2) 로 갈리고, 어느 화면에서나 같은 학생이 같은 번호
  const main = page.locator("main"), week = t.weeks.find((x: J) => x.label === "1주" && x.category === "수학").id, base = `/#/${S.wsA}/class/${term}`;
  const see = async (n: string, path: string) => {
    await page.goto(`${base}/${path}`);
    await page.reload();
    const rows = main.locator("tr", { hasText: NAME });
    await expect(rows.first()).toBeVisible();
    await rows.first().scrollIntoViewIfNeeded();
    await shot(page, n);
    await expect.soft(rows, n).toHaveCount(2);
    await expect.soft(main.locator("tr", { hasText: `${NAME} (1)` }), `${n}: (1)`).toHaveCount(1);
    await expect.soft(main.locator("tr", { hasText: `${NAME} (2)` }), `${n}: (2)`).toHaveCount(1);
  };
  await see("1_주간기록", `week/now/${cls}/${alg}/${week}`);
  await expect.soft(page.getByLabel(`${NAME} (1) 테스트`, { exact: true }), "첫째 점수").toHaveValue("41");
  await expect.soft(page.getByLabel(`${NAME} (2) 테스트`, { exact: true }), "둘째 점수").toHaveValue("72");
  // 엑셀에서 붙여넣기: 번호 없이 친 같은 이름 · 없는 번호는 넣지 않고 알림 · 차례대로 넣을 때 미리 보기의 두 학생도 갈림
  await page.getByRole("button", { name: "엑셀에서 붙여넣기" }).click();
  const pd = page.getByRole("dialog", { name: "엑셀에서 붙여넣기" }), pv = pd.getByRole("table", { name: "넣기 전 미리 보기" });
  for (const text of [`${NAME} (3) A`, `${NAME} A`, `${NAME}\tA`]) {
    await pd.getByLabel("붙여넣을 내용").fill(text);
    await expect.soft(pv, text).toContainText("학생을 하나로 찾지 못했습니다");
    await pd.getByRole("button", { name: "넣기", exact: true }).click();
    await expect.soft(pd, text).toContainText("아무것도 넣지 않았습니다");
  }
  await pd.getByLabel("붙여넣을 내용").fill("A\nA\nA\nA\nA");
  await expect.soft(pv).toContainText(`${NAME} (1)`);
  await expect.soft(pv).toContainText(`${NAME} (2)`);
  // 화면의 이름을 그대로 복사해 붙여넣으면 제 학생에게(둘째 A · 첫째 C — 차례를 뒤집어)
  await pd.getByLabel("붙여넣을 내용").fill(`${(await main.locator("tr", { hasText: `${NAME} (2)` }).locator("td.fx").innerText()).trim()}\tA\n${(await main.locator("tr", { hasText: `${NAME} (1)` }).locator("td.fx").innerText()).trim()}\tC`);
  await pd.getByRole("button", { name: "넣기", exact: true }).click();
  await expect(pd).toContainText("2명에게 넣었습니다(이름으로 맞춤)");
  await pd.locator(".df").getByRole("button", { name: "닫기", exact: true }).click();
  await expect(page.getByLabel(`${NAME} (1) 과제`, { exact: true })).toHaveValue("C");
  await expect(page.getByLabel(`${NAME} (2) 과제`, { exact: true })).toHaveValue("A");
  await see("2_평가", `dash/${cls}`);
  await see("3_합친석차", `rank/${cls}`);
  const no = await seedReport((a, b) => c(page, a, b), term, { rounds: [] });
  await see("4_리포트목록", `report/${cls}/${no}`);
  await see("5_학생반편성", "roster");
  await expect.soft(page.getByLabel(`${NAME} (1) 반`, { exact: true })).toHaveCount(1);
  // 정렬을 바꿔도 같은 학생이 같은 번호(칸 이름과 줄의 학생이 그대로)
  const homeOf = async (no: number) => await main.locator("tr", { hasText: `${NAME} (${no})` }).locator("a.stu-name").getAttribute("data-sheet");
  const before = [await homeOf(1), await homeOf(2)];
  expect.soft(before, "번호는 명부에 넣은 차례").toEqual(two.map((x) => x.id));
  await main.locator("th.sort", { hasText: /^학생\s*[▲▼]?$/ }).click();
  await main.locator("th.sort", { hasText: /^학생\s*[▲▼]?$/ }).click();
  expect.soft([await homeOf(1), await homeOf(2)], "정렬을 바꾼 뒤").toEqual(before);
  Object.assign(S, { two, course, base });
});

test("안내장은 이름만 · 학생 넣기의 이름 붙여넣기는 화면 번호까지 맞을 때만 저절로 고름 · 한 명이 그만둬도 번호 그대로", async ({ page }) => {
  const two = S.two as J[], course = S.course as number, base = S.base as string, main = page.locator("main");
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.email);
  // 4. 안내장(학부모께): 받는 분 고르기는 갈리고, 종이의 이름은 이름만
  await page.goto(`${base}/letter`);
  const to = main.locator("select", { has: page.locator("option", { hasText: NAME }) }).first();
  await expect.soft(to.locator("option", { hasText: `${NAME} (2)` })).toHaveCount(1);
  await to.selectOption(two[1].id);
  await expect(page.getByTestId("letter-to")).toContainText(`${NAME} 학생 학부모님께`);
  // 학생 넣기 창: 셋째(저장된 번호 2 = 화면의 (3))만 후보일 때 '이름 (2)' 를 붙여넣어도 셋째를 저절로 고르지 않는다
  const third = (await c(page, "studentSave", { name: NAME, name_no: 2, center_id: two[0].center_id, school_name: two[0].school_name })).id;
  await page.goto(`${base}/roster`);
  await page.getByRole("button", { name: "+ 학생 넣기" }).click();
  const add = page.getByRole("dialog", { name: "학생 넣기" });
  const find = async (text: string) => { await add.getByLabel("이름 붙여넣기").fill(text); await add.getByRole("button", { name: "명부에서 찾아 고르기" }).click(); };
  await find(`${NAME} (2)`);
  await expect(add.getByTestId("paste-sum")).toHaveText("1명 중 0명 골랐습니다 · 같은 이름 1개는 아래에서 고르세요");
  await expect(add.locator("label.item", { hasText: `${NAME} (3)` }).locator("input")).not.toBeChecked();
  await find(`${NAME} (3)`);
  await expect(add.getByTestId("paste-sum")).toHaveText("1명 중 1명 골랐습니다");
  expect(third).toBeTruthy();
  // 5. 첫째가 그만둬도 둘째는 (2) 그대로
  const r1 = (await c(page, "rosterList", { course_id: course })).rows.find((x: J) => x.student_id === two[0].id);
  await c(page, "rosterSave", { course_id: course, student_id: two[0].id, ver: r1.ver, status: "left" });
  await page.goto(`${base}/roster`);
  await page.reload();
  await expect(main.locator("tr", { hasText: NAME })).toHaveCount(1);
  await expect(main.locator("tr", { hasText: NAME })).toContainText(`${NAME} (2)`);
});
