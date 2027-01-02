// 실전특강 › 평가 › 여러 반 석차의 [엑셀로 내보내기]: 받은 파일을 열어 화면 표와 칸마다 견준다(정렬을 바꾸면 파일도 그 차례 · 같은 점수 · 이름이 같은 두 학생 · 한 반만 고른 때) ·
//   관리 권한이 없으면 단추가 없음. 자료는 모두 가상.
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";

test.describe.configure({ mode: "serial", timeout: 120_000 });
test.beforeAll(resetDb);
const S: J = {}, shot = shooter("class_rank_xlsx"), LOAD = { timeout: 20_000 };
const day = (n: number) => new Date(Date.now() + 9 * 36e5 + n * 864e5).toISOString().slice(0, 10);

test("준비: 묶은 반 둘 · 따로인 반 하나 · 학생 여섯(같은 점수 둘 · 같은 이름 둘)", async ({ request }) => {
  const tk = await token(request, "owner@test.kr", "원장"), call = (a: string, b: J = {}) => apiCall(request, a, b, tk, "weiz");
  await token(request, "rx@test.kr", "가상보기샘");
  await call("userSave", { email: "rx@test.kr", name: "가상보기샘", status: "approved", memberships: [{ workspace_id: "weiz", area: "class", role: "editor", center_ids: null }, { workspace_id: "weiz", area: "scores_weekly", role: "editor", center_ids: null }] });
  await call("classSetup", { kind: "course", name: "가상 석차과정" });
  const course_id = (await call("classMeta")).courses[0].id;
  await call("classSetup", { kind: "term", course_id, name: "가상학기", starts_on: day(-40), ends_on: day(40) });
  await call("classSetup", { kind: "subject", course_id, name: "대수", category: "수학" });
  for (const name of ["가1반", "가2반", "가3반"]) await call("classSetup", { kind: "class", course_id, name, ...(name === "가3반" ? {} : { rank_grp: "가묶음" }) });
  const m = await call("classMeta");
  S.term = m.terms[0].id;
  const ks = m.classes.map((c: J) => c.id), ss = await call("sessionSave", { term_id: S.term, on_date: day(-10), start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: ks.map((class_id: number) => ({ class_id, subject_id: m.subjects[0].id, staff_id: null })) });
  for (const [i, [name, school, score]] of ([["가상하나", "가상일중", 70], ["가상둘", "가상일중", 92.5], ["가상쌍둥", "가상일중", 92.5], ["가상쌍둥", "가상일중", 50], ["가상다섯", "", 80], ["가상여섯", "가상이중", 60]] as const).entries()) {
    const id = (await call("studentSave", { name, school_name: school, ...(i === 3 ? { name_no: 1 } : {}) })).id, class_id = ks[i >> 1];
    await call("rosterAdd", { course_id, student_ids: [id] });
    const r = (await call("rosterList", { course_id })).rows.find((x: J) => x.student_id === id);
    await call("rosterSave", { course_id, student_id: id, ver: r.ver, class_id });
    await call("recordSave", { session_id: ss.sessions[0].id, class_id, student_id: id, field: "test", value: score });
  }
});

const table = (page: Page) => page.locator('table[aria-label$="석차"]');
/** 화면 표의 글(머리의 정렬 화살표를 빼고) */
const shown = (page: Page) => table(page).evaluate((t) => [...(t as HTMLTableElement).rows].map((r) => [...r.cells].map((c) => { const x = c.cloneNode(true) as HTMLElement; x.querySelectorAll(".sort-ar").forEach((e) => e.remove()); return x.textContent!.replace(/\s+/g, " ").trim(); })));
async function file(page: Page): Promise<{ name: string; rows: (string | number | boolean)[][] }> {
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "엑셀로 내보내기", exact: true }).click()]);
  return { name: dl.suggestedFilename(), rows: (await readXlsx(new Uint8Array(readFileSync(await dl.path()))))[0].rows };
}
/** 화면 표와 파일이 칸마다 같은가(빈 값: 화면 '-' · 파일 빈칸, 숫자는 값으로) */
function same(ui: string[][], rows: (string | number | boolean)[][], where: string): void {
  expect(rows.length, `${where}: 줄 수`).toBe(ui.length);
  const norm = (v: unknown) => { const t = String(v ?? "").trim(); return t === "-" || t === "" ? "" : /^-?\d+(\.\d+)?$/.test(t) ? String(Math.round(Number(t) * 10) / 10) : t; };
  ui.forEach((r, i) => expect(r.map((_, j) => norm(rows[i][j])), `${where} ${i}째 줄`).toEqual(r.map(norm)));
}

test("묶은 두 반: 파일 = 화면 표 · 정렬을 바꾸면 파일도 그 차례 · 한 반만 고르면 그 반만", async ({ page }) => {
  await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/rank`);
  await page.setViewportSize({ width: 1707, height: 897 });
  await expect(table(page).locator("tbody tr")).toHaveCount(4, LOAD);
  let ui = await shown(page), f = await file(page);
  console.log("[화면]", JSON.stringify(ui), "\n[파일]", f.name, JSON.stringify(f.rows));
  await shot(page, "1_두반석차");
  expect(f.name).toMatch(/^실전특강_석차_가묶음_\d{8}\.xlsx$/);
  expect.soft(ui.slice(1).map((r) => r[0]), "같은 점수는 같은 석차").toEqual(["1", "1", "3", "4"]);
  same(ui, f.rows, "처음 차례");
  await table(page).locator("th", { hasText: "이름" }).click();
  ui = await shown(page); f = await file(page);
  same(ui, f.rows, "이름 차례");
  await page.getByLabel("같이 석차 낼 반").selectOption({ label: "가3반 (이 반만)" });
  await expect(page.locator('table[aria-label="가3반 석차"] tbody tr')).toHaveCount(2, LOAD);
  ui = await shown(page); f = await file(page);
  expect(f.name).toContain("_가3반_");
  same(ui, f.rows, "한 반");
});

test("성적 관리 권한이 아니면 내보내기 단추가 없음", async ({ page }) => {
  await openAs(page, "rx@test.kr", `/#/weiz/class/${S.term}/rank`);
  await expect(table(page).locator("tbody tr")).toHaveCount(4, LOAD);
  await expect(page.getByRole("button", { name: "엑셀로 내보내기", exact: true })).toHaveCount(0);
});
