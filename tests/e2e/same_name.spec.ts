// 이름이 같은 학생 둘을 화면마다 번호로 가를 수 있는지 실제로 눌러 본다(틀24). 자료는 모두 가상.
//   사진은 확인 앞에서 찍는다 — 같은 시험을 고치기 전 코드로 돌리면 고치기 전 모습이 남는다.
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { call, type J, OWNER, seedBase, seedNormal } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";

const expect = baseExpect.configure({ timeout: 45_000 });
const S: J = {};
/** 고치기 전 사진(BEFORE=1)에서는 틀린 곳마다 오래 기다리지 않는다 */
const SOFT = { timeout: process.env.BEFORE ? 1_000 : 45_000 };
const c = (page: Page, action: string, body: J = {}) => call(page.request, S.owner, action, body, S.wsA);

test.beforeEach(({ page }) => { test.setTimeout(300_000); page.setDefaultTimeout(45_000); });
test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me), { owner });
  const q = (action: string, body: J = {}) => call(request, owner, action, body, S.wsA);
  const m = await q("classMeta");
  S.course = m.courses[0].id;
  S.term = m.terms.find((t: J) => t.name === "가상 학기").id; S.past = m.terms.find((t: J) => t.name === "가상 지난 학기2");
  [S.c1, S.c2] = m.classes.map((k: J) => k.id); S.alg = m.subjects.find((x: J) => x.name === "대수").id;
  // 같은 이름 두 쌍(가1반) — 가상동명 = 학교 · 센터까지 같음(번호로만 갈림), 가상한이름 = 학교가 다름(번호 없음). 점수는 낮게(관리 대상에 오르게)
  S.twin = [];
  const t = await q("classTerm", { term_id: S.term });
  const s1 = t.sessions.filter((x: J) => x.cells.some((y: J) => y.class_id === S.c1 && y.subject_id === S.alg))[0];
  for (const [no, body] of [[1, { name: "가상동명", name_no: 1 }], [2, { name: "가상동명", name_no: 2 }], [3, { name: "가상한이름", school_name: "가상갑중학교" }], [4, { name: "가상한이름", school_name: "가상을중학교" }]] as [number, J][]) {
    const id = (await q("studentSave", body)).id;
    await q("rosterAdd", { course_id: S.course, student_ids: [id] });
    const r = (await q("rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === id);
    await q("rosterSave", { course_id: S.course, student_id: id, ver: r.ver, class_id: S.c1 });
    await q("recordsPaste", { session_id: s1.id, class_id: S.c1, field: "test", rows: [{ student_id: id, value: no }] });
    await q("recordsPaste", { session_id: s1.id, class_id: S.c1, field: "att", rows: [{ student_id: id, value: "출석" }] });
    S.twin.push(id);
  }
});

async function open(page: Page, path: string, email = OWNER.email): Promise<void> {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(`/#/${S.wsA}/${path}`);
  await expect(page.locator(".main h1, .main h2").first()).toBeVisible();
}
const shot = async (page: Page, n: string) => {
  for (const w of [1280, 1707]) {
    await page.setViewportSize({ width: w, height: 897 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `test-results/shots/same_name/${n}_${w}.png` });
  }
};
const dlg = (page: Page) => page.locator("dialog[open]").last();

/** 구별돼 보여야 하는 글: [둘째 번호, 학교 갑, 학교 을, 첫째 번호(첫째에도 붙인다 — 총괄 12-28)] */
// 학교 이름은 서버가 저장할 때 줄인다(가상갑중학교 → 가상갑중)
const WANT = ["가상동명 (2)", "가상한이름 (가상갑중)", "가상한이름 (가상을중)", "가상동명 (1)"];

test("24 같은 이름: 주간 기록 · 합친 석차 · 반 명단 · 관리 대상 · 리포트 목록 · 발송 기록 · 보고 쓰기에서 학교나 번호로 갈림", async ({ page }) => {
  const main = page.locator("main");
  let LOOK = "";
  const see = async (name: string, ready: ReturnType<Page["locator"]>, box = main) => {
    await expect(ready.first()).toBeVisible();
    await shot(page, name);
    for (const w of WANT) await expect.soft(box, `${name}: ${w}`).toContainText(w, SOFT);
    // 구별 글의 꼴은 화면마다 하나(주간 기록과 같게): 이름 링크 밖 · 작은 회색 보통 글
    if (process.env.BEFORE) return;
    const tags = await box.locator("[data-name-tag]:visible").evaluateAll((l) => l.map((x) => { const v = getComputedStyle(x); return { t: x.textContent!.trim(), look: `${v.color} ${v.fontWeight} ${v.fontSize}`, link: !!x.closest("a") }; }));
    for (const t of ["(1)", "(2)", "(가상갑중)", "(가상을중)"]) expect.soft(tags.map((x) => x.t), `${name}: 구별 글 ${t}`).toContain(t);
    LOOK ||= tags[0]?.look ?? "";
    expect.soft(tags.filter((x) => x.link || x.look !== LOOK), `${name}: 주간 기록과 같은 꼴(${LOOK})`).toEqual([]);
  };
  const w = (await c(page, "classTerm", { term_id: S.term })).weeks.find((x: J) => x.label === "1주" && x.category === "수학");
  await open(page, `class/${S.term}/week/now/${S.c1}/${S.alg}/${w.id}`);
  await see("1_주간기록", main.locator("tr", { hasText: "가상한이름" }));
  // 점수 칸의 이름(읽어 주는 이름)도 갈림 — 다른 학생 줄에 넣지 않게
  for (const x of WANT) await expect.soft(page.getByLabel(`${x} 출결`, { exact: true })).toHaveCount(1, SOFT);
  await page.goto(`/#/${S.wsA}/class/${S.term}/rank/${S.c1}`);
  await see("2_합친석차", main.locator("tr", { hasText: "가상한이름" }));
  await page.goto(`/#/${S.wsA}/class/${S.term}/dash/${S.c1}`);
  await see("3_반명단", main.getByText(/^가상한이름/));
  await page.goto(`/#/${S.wsA}/class/${S.term}/care/class/${S.c1}`);
  await see("4_관리대상", main.locator(`tr[data-sid="${S.twin[1]}"]`));
  await page.goto(`/#/${S.wsA}/class/${S.term}/report/${S.c1}`);
  await see("5_리포트목록", main.locator(`tr[data-stu="${S.twin[1]}"]`));
  await expect.soft(main.locator(`tr[data-stu="${S.twin[0]}"]`), "첫째").toContainText("가상동명 (1)", SOFT);
  await page.goto(`/#/${S.wsA}/class/${S.term}/roster`);
  await see("5_1_학생반편성", main.locator("tr", { hasText: "가상한이름" }));
  // 발송 기록: 표의 이름 · 보낸 날 칸은 갈리고, 학부모께 가는 안내 문구에는 이름만
  await page.goto(`/#/${S.wsA}/class/${S.term}/reportsend/${S.c1}`);
  await see("5_2_발송기록", main.locator("tr", { hasText: "가상한이름" }));
  for (const x of WANT) await expect.soft(page.getByLabel(`${x} 보낸 날`, { exact: true })).toHaveCount(1, SOFT);
  await expect.soft(main.locator(".snd-guide textarea").first()).toHaveValue(/가상/, SOFT);
  for (const t of await main.locator(".snd-guide textarea").evaluateAll((l) => l.map((e) => (e as HTMLTextAreaElement).value))) expect.soft(t, "안내 문구에는 구별 글이 없음").not.toMatch(/가상동명 \(|가상한이름 \(/);
  await page.goto(`/#/${S.wsA}/class/${S.term}/incidents`);
  await page.getByRole("button", { name: /보고 쓰기/ }).first().click();
  const pick = dlg(page).locator("label.fld").filter({ has: page.getByText("학생", { exact: true }) }).locator("select");
  await expect(pick.locator("option", { hasText: "가상한이름" })).toHaveCount(2);
  for (const x of WANT) await expect.soft(pick.locator("option", { hasText: x })).toHaveCount(1, SOFT);
  await pick.selectOption(S.twin[3]);
  await dlg(page).getByLabel("내용", { exact: true }).fill("가상 특이사항");
  await shot(page, "6_보고쓰기");
  await dlg(page).getByRole("button", { name: "보고 쓰기", exact: true }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await page.reload();
  await expect(main.locator("tr", { hasText: "가상한이름" })).toBeVisible();
  await shot(page, "7_특이사항");
  await expect(main.locator("tr", { hasText: WANT[2] })).toBeVisible();
  await expect(main.locator("[data-name-tag]")).toHaveText(["(가상을중)"]);
});
