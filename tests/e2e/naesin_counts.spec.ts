// 내신 › 성적: 학교 고르기에 그 학년도 · 과목의 점수 수(옛 화면과 같음). 넣기 → 저장 → 새로 고침 → 다른 화면 → 고치기까지 수가 맞는지.
// 자료는 모두 가상. 고르기 칸은 펼친 목록이 사진에 찍히지 않아, 사진을 찍을 때만 칸을 펼친 꼴(size)로 둔다. 사진은 SHOTS_DIR 아래 naesin_counts/.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(resetDb);
const shot = shooter("naesin_counts"), S: J = {}, OWNER = "owner@test.kr", LOAD = { timeout: 20_000 }, year = 2026;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const url = (screen: string, y = year) => `/#/weiz/naesin${screen ? `/${screen}` : ""}?c=${S.cid}&y=${y}&s=${encodeURIComponent("수학")}&e=${encodeURIComponent("1-중간")}`;
const school = (p: Page) => p.locator(".cond").getByLabel("학교", { exact: true });
/** 고르기의 학교 줄(맨 위 [전체] 빼고, 이름 차례로 — 서버의 한글 차례는 시험 컴퓨터마다 다를 수 있음) */
const names = async (p: Page) => (await school(p).locator("option").allTextContents()).slice(1).map((t) => t.trim()).sort();
async function open(page: Page, name: string): Promise<void> {
  await school(page).evaluate((e) => { (e as HTMLSelectElement).size = 5; (e as HTMLElement).style.height = "auto"; });
  await shot(page, name);
  await school(page).evaluate((e) => { (e as HTMLSelectElement).removeAttribute("size"); (e as HTMLElement).style.height = ""; });
}

test("준비: 학교 셋(가상하나중 2 · 가상두리중 1 · 가상빈중 0) · 다른 학기 · 다른 학년도 · 점수 없는 줄", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('scores_naesin', 'analysis')`);
  S.T = await token(request, OWNER, "원장");
  const call = (a: string, b: J = {}) => apiCall(request, a, b, S.T, "weiz");
  S.cid = ((await call("me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  await call("naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 10 });
  const sc: J = {};
  for (const n of ["가상하나중", "가상두리중", "가상빈중"]) sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '${n}', '중')`);
  for (const s of (await call("naesinPick", { area: "scores_naesin" })).schools as J[]) sc[s.name] = s.id;
  const exam = async (y: number, semester: number) => (await call("naesinExamEnsure", { center_id: S.cid, school_year: y, semester, period: "중간", subject: "수학" })).id;
  const add = async (id: number, y: number, s: string, name: string, score: string) => {
    const st = (await call("naesinStudentAdd", { center_id: S.cid, school_year: y, school_id: sc[s], grade_at: "중2", name })).student.id;
    await call("naesinRowAdd", { id, school_id: sc[s], grade_at: "중2", student_id: st, score });
  };
  const e1 = await exam(year, 1), e2 = await exam(year, 2), old = await exam(year - 1, 1);
  await add(e1, year, "가상하나중", "가상일번", "80"); await add(e2, year, "가상하나중", "가상이번", "90"); await add(e1, year, "가상하나중", "가상빈칸", "");
  await add(e1, year, "가상두리중", "가상삼번", "70"); await add(old, year - 1, "가상두리중", "가상작년", "60");
});

test("상태가 정상이 아닌 점수는 세지 않음: 미응시 → 줄어듦 · 다른 시험 · 새로 고침 · 정상 → 다시 늘어남", async ({ page }) => {
  await openAs(page, OWNER, url(""), 90_000);
  const st = page.getByLabel("가상하나중 중2 가상일번 상태"), one = async () => (await names(page))[2];
  await expect(st).toBeVisible(LOAD);
  await expect.poll(one, LOAD).toBe("가상하나중 · 2건");
  await st.focus(); await st.selectOption("미응시"); // 보기는 칸에 들어갈 때 채워짐(lazy_opts)
  await expect.poll(one, LOAD).toBe("가상하나중 · 1건");
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  await open(page, "3_미응시로_바꾼_뒤");
  const slot = (n: string) => page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: n });
  await slot("2학기 중간").click();
  await expect(page.getByLabel("가상하나중 중2 가상이번 점수")).toHaveValue("90", LOAD);
  await expect.poll(one, LOAD).toBe("가상하나중 · 1건");
  await page.reload();
  await expect(page.getByLabel("가상하나중 중2 가상이번 점수")).toHaveValue("90", LOAD);
  await expect.poll(one, LOAD).toBe("가상하나중 · 1건");
  await slot("1학기 중간").click();
  await expect(st).toHaveValue("미응시", LOAD);
  await expect(page.getByLabel("가상하나중 중2 가상일번 점수"), "점수는 그대로").toHaveValue("80");
  await st.focus(); await st.selectOption("정상"); // 보기는 칸에 들어갈 때 채워짐(lazy_opts)
  await expect.poll(one, LOAD).toBe("가상하나중 · 2건");
  await slot("2학기 중간").click();
  await expect(page.getByLabel("가상하나중 중2 가상이번 점수")).toHaveValue("90", LOAD);
  await expect.poll(one, LOAD).toBe("가상하나중 · 2건");
});

test("학교 고르기의 점수 수: 처음 · 점수를 넣은 뒤 · 새로 고침 · 다른 화면 · 다른 학년도 · 지운 뒤", async ({ page }) => {
  await openAs(page, OWNER, url(""), 90_000);
  await expect(school(page)).toBeVisible(LOAD);
  await page.waitForTimeout(800);
  await open(page, "1_학교고르기");
  await expect.poll(() => names(page), LOAD).toEqual(["가상두리중 · 1건", "가상빈중 · 0건", "가상하나중 · 2건"]);
  // 점수가 없던 줄에 점수를 넣으면 한 건 늘고, 새로 고쳐도 같음
  const cell = page.getByLabel("가상하나중 중2 가상빈칸 점수");
  await cell.fill("77"); await cell.blur();
  await expect.poll(async () => (await names(page))[2], LOAD).toBe("가상하나중 · 3건");
  await page.reload();
  await expect(cell).toHaveValue("77", LOAD);
  await expect.poll(async () => (await names(page))[2], LOAD).toBe("가상하나중 · 3건");
  // 학교를 고르면 그 학교 줄만(원래 되던 길), 결과 화면에서도 같은 수
  await school(page).selectOption((await school(page).locator("option", { hasText: "가상하나중" }).getAttribute("value"))!);
  await expect(page.getByLabel("가상두리중 중2 가상삼번 점수")).toHaveCount(0);
  await expect(cell).toHaveValue("77");
  await open(page, "2_점수_넣은_뒤");
  await page.getByRole("navigation", { name: "내신 화면" }).getByRole("link", { name: "성적 통계", exact: true }).click();
  await expect(page.locator(".main h1")).toHaveText("성적 통계", LOAD);
  await expect.poll(async () => await names(page), LOAD).toEqual(["가상두리중 · 1건", "가상빈중 · 0건", "가상하나중 · 3건"]);
  // 지난 학년도는 그 학년도 수
  await page.goto(url("", year - 1));
  await expect.poll(async () => await names(page), LOAD).toEqual(["가상두리중 · 1건", "가상빈중 · 0건", "가상하나중 · 0건"]);
  // 점수를 비우면 한 건 줄어듦
  await page.goto(url(""));
  await expect(cell).toHaveValue("77", LOAD);
  await cell.fill(""); await cell.blur();
  await expect.poll(async () => (await names(page))[2], LOAD).toBe("가상하나중 · 2건");
  // 문항 화면(기출)과 여러 학년도를 보는 추이 화면은 이름만
  await page.goto(url("school"));
  await expect(page.locator(".main h1")).toHaveText("학교별 점수 변화", LOAD);
  await expect.poll(async () => await names(page), LOAD).toEqual(["가상두리중", "가상빈중", "가상하나중"]);
});

test("고른 학년의 점수 수만: 2학년 · 3학년 · 전체 학년 · 새로 고침 · 다른 시험 · 그 학년 점수를 넣으면 바로(원장님 12-29)", async ({ page, request }) => {
  const call = (a: string, b: J = {}) => apiCall(request, a, b, S.T, "weiz");
  const sid = ((await call("naesinPick", { area: "scores_naesin" })).schools as J[]).find((s) => s.name === "가상하나중")!.id;
  for (const [semester, name, score] of [[1, "가상셋하나", "65"], [2, "가상셋둘", "75"], [1, "가상셋빈칸", ""]] as [number, string, string][]) {
    const id = (await call("naesinExamEnsure", { center_id: S.cid, school_year: year, semester, period: "중간", subject: "수학" })).id;
    const st = (await call("naesinStudentAdd", { center_id: S.cid, school_year: year, school_id: sid, grade_at: "중3", name })).student.id;
    await call("naesinRowAdd", { id, school_id: sid, grade_at: "중3", student_id: st, score });
  }
  await openAs(page, OWNER, url(""), 90_000);
  const grade = page.locator(".cond").getByLabel("학년", { exact: true }), one = async () => (await names(page))[2];
  await expect.poll(one, LOAD).toBe("가상하나중 · 4건"); // 전체 학년: 중2 둘 + 중3 둘
  await grade.selectOption("2");
  await expect.poll(() => names(page), LOAD).toEqual(["가상두리중 · 1건", "가상빈중 · 0건", "가상하나중 · 2건"]);
  await open(page, "4_2학년만");
  await grade.selectOption("3");
  await expect.poll(() => names(page), LOAD).toEqual(["가상두리중 · 0건", "가상빈중 · 0건", "가상하나중 · 2건"]);
  const cell = page.getByLabel("가상하나중 중3 가상셋빈칸 점수");
  await cell.fill("88"); await cell.blur();
  await expect.poll(one, LOAD).toBe("가상하나중 · 3건");
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  await page.reload();
  await expect(cell).toHaveValue("88", LOAD);
  await expect.poll(one, LOAD).toBe("가상하나중 · 3건");
  await page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "2학기 중간" }).click();
  await expect(page.getByLabel("가상하나중 중3 가상셋둘 점수")).toHaveValue("75", LOAD);
  await expect.poll(one, LOAD).toBe("가상하나중 · 3건");
  await grade.selectOption("0");
  await expect.poll(one, LOAD).toBe("가상하나중 · 5건");
});
