// 내신: 이름이 같은 학생을 화면마다 같은 글로 가른다(첫째도 '(1)'). 이름 칸은 같은 이름이 여럿이면 센터 · 학교를 보이고 Enter 로 저절로 넣지 않는다. 이름 찾기는 새 꼴 · 옛 꼴 · 이름만 모두.
//   자료는 모두 지어낸 가상 자료. 사진은 SHOTS_DIR 아래 naesin_same_name/.
import { execFileSync } from "node:child_process";
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";

const expect = base.configure({ timeout: 25_000 });
test.describe.configure({ mode: "serial", timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 20_000 });
const S: J = {}, shot = shooter("naesin_same_name"), OWNER = "owner@test.kr";
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const call = (a: string, b: J = {}): Promise<J> => apiCall(S.rq, a, b, S.owner, "weiz");
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const shown = ["쌍둥이 (1)", "쌍둥이 (2)", "쌍둥이 (3)", "학교쌍 (가상가중)", "학교쌍 (가상나중)", "홀로가상"];
const url = (tab: string) => `/#/weiz/naesin/${tab}?c=${S.c}&y=${year}&s=${encodeURIComponent("수학")}&l=${encodeURIComponent("중")}&sc=${S.sc}&g=2&e=${encodeURIComponent("1-중간")}`;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  resetDb();
  sql("update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('scores_naesin','students')");
  S.rq = await rqNew.newContext();
  S.owner = await token(S.rq, OWNER, "원장");
  S.c = ((await call("me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  if (!((await call("naesinPick", { area: "scores_naesin" })).subjects as J[]).some((x) => x.center_id === S.c && x.name === "수학")) await call("naesinSubjectSave", { center_id: S.c, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.c}, '가상가중', '중')`);
  S.sc = ((await call("naesinPick", { area: "scores_naesin" })).schools as J[]).find((x) => x.name === "가상가중")!.id;
  S.ids = [];
  for (const [name, name_no, school_name] of [["쌍둥이", 0, "가상가중"], ["쌍둥이", 1, "가상가중"], ["쌍둥이", 2, "가상가중"], ["학교쌍", 0, "가상가중"], ["학교쌍", 1, "가상나중"], ["홀로가상", 0, "가상가중"]] as const) {
    S.ids.push((await call("studentSave", { name, name_no, school_name, center_id: S.c })).id);
  }
  const key = { center_id: S.c, school_year: year, semester: 1, period: "중간", subject: "수학" };
  S.e = (await call("naesinExamEnsure", key)).id;
  for (const [i, id] of (S.ids as string[]).entries()) await call("naesinRowAdd", { id: S.e, school_id: S.sc, grade_at: "중2", student_id: id, score: String(95 - i) });
});
test.afterAll(() => S.rq?.dispose());

test("성적 입력 표: 첫째도 (1), 학교가 다르면 학교 · 바뀐 내역도 같은 글", async ({ page }) => {
  await openAs(page, OWNER, url("input"), 60_000);
  for (const [i, n] of shown.entries()) await expect(page.getByLabel(`가상가중 중2 ${n} 점수`)).toHaveValue(String(95 - i), { timeout: 60_000 });
  await expect(page.getByLabel("가상가중 중2 쌍둥이 (1) 이름")).toHaveValue("쌍둥이 (1)");
  // 이름 칸에 보이는 글: 학교 칸과 같은 학교는 붙이지 않음. 지금 명부의 학교가 줄의 학교와 다른 학생만 남음
  await expect(page.getByLabel("가상가중 중2 학교쌍 (가상가중) 이름")).toHaveValue("학교쌍");
  await expect(page.getByLabel("가상가중 중2 학교쌍 (가상나중) 이름")).toHaveValue("학교쌍 (가상나중)");
  { // 칸을 눌렀다가 그냥 나와도 그대로(찾는 글은 학교까지라 지금 학생 한 명)
    const c = page.getByLabel("가상가중 중2 학교쌍 (가상가중) 이름"), list = page.getByRole("listbox", { name: "명부 학생" });
    await c.click(); await expect(list.getByRole("option")).toHaveCount(2); await expect(list).toContainText("학교쌍 (가상가중)");
    await c.press("Escape"); await c.blur(); await expect(c).toHaveValue("학교쌍"); await expect(c).toHaveAttribute("aria-invalid", "false");
  }
  await shot(page, "1_성적입력"); await prPhoto(page, 891, "naesin-input"); await prPhoto(page, 891, "naesin-input-1280", 1280); await prPhoto(page, 944, "naesin-card"); await prPhoto(page, 944, "naesin-card-1280", 1280);
  const was = page.viewportSize()!; // 학교는 학교 칸에만 있으므로 좁은 창에서도 그 칸이 줄어 이름이 잘리지 않아야 한다
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(async () => (await page.locator(".main td", { has: page.locator('select[aria-label$=" 학교"]') }).first().boundingBox())!.width, { message: "1280 의 학교 칸 폭" }).toBeGreaterThanOrEqual(115);
  // 학교 칸을 지키느라 표가 상자를 넘으면 [삭제]가 화면 밖으로 나간다(891 검수: 58px 넘침)
  const fit = await page.getByRole("table", { name: /^내신 성적/ }).evaluate((t) => {
    const b = t.closest(".gridwrap")!, B = b.getBoundingClientRect(), del = [...t.querySelectorAll("tbody tr:first-child button")].find((x) => x.textContent!.trim() === "삭제")!;
    return { over: b.scrollWidth - b.clientWidth, del: del.getBoundingClientRect().right <= B.right, cut: [...t.querySelectorAll<HTMLInputElement>('input[aria-label$=" 이름"]')].filter((x) => { // 칸보다 긴 글은 … 로 줄어 scrollWidth 로는 안 잡힌다 — 글 폭을 직접 잰다
      const c = getComputedStyle(x), g = document.createElement("canvas").getContext("2d")!; g.font = c.font; g.letterSpacing = c.letterSpacing;
      return g.measureText(x.value).width > x.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight);
    }).map((x) => x.value) };
  });
  expect(fit, "1280 에서 표가 상자에 딱 맞고 이름이 잘리지 않음").toEqual({ over: 0, del: true, cut: [] });
  await page.setViewportSize(was);
  await page.getByRole("button", { name: "바뀐 내역" }).click();
  const d = page.getByRole("dialog"); for (const n of shown) await expect(d).toContainText(`가상가중 중2 ${n}`);
});

test("이름 칸: 같은 이름이 여럿이면 모두 보이고 Enter 로 넣지 않음 → 아래 화살표로 고르면 들어감 · 새 꼴로 적으면 한 명", async ({ page }) => {
  await openAs(page, OWNER, url("input"), 60_000);
  const c = page.getByLabel("가상가중 중2 홀로가상 이름"), list = page.getByRole("listbox", { name: "명부 학생" });
  const now = async () => ((await call("naesinExamGet", { id: S.e })).rows as J[]).find((r) => Number(r.score) === 90)!.student_id;
  await expect(c).toHaveValue("홀로가상", { timeout: 60_000 });
  await c.click(); await c.fill("쌍둥이");
  await expect(list).toContainText("같은 이름이 3명입니다"); for (const n of shown.slice(0, 3)) await expect(list).toContainText(n);
  await shot(page, "2_이름칸_여럿");
  await c.press("Enter"); await page.waitForTimeout(800);
  await expect(list).toBeVisible(); expect(await now(), "아무도 들어가지 않음").toBe(S.ids[5]);
  await c.fill("쌍둥이 (2)"); await expect(list.getByRole("option")).toHaveCount(2); // 그 학생 하나 + 새로 만들기
  await expect(list).toContainText("쌍둥이 (2)"); await expect(list).toContainText("이 시험에 있음");
  await c.press("Escape");
});

test("학생별 점수 변화의 이름 찾기: 새 꼴 · 옛 꼴로 한 명 · 여럿이면 고르지 않고 알림", async ({ page }) => {
  await openAs(page, OWNER, url("student"), 60_000);
  const box = page.getByLabel("학생 이름 검색"), now = page.getByLabel("학생", { exact: true });
  const go = async (q: string) => { await box.fill(q); await box.press("Enter"); await box.blur(); };
  await go("쌍둥이 (2)"); await expect(now).toHaveValue(S.ids[1]);
  await go("쌍둥이2"); await expect(now).toHaveValue(S.ids[2]); // 옛 꼴 = 저장된 번호 2 = 셋째
  await go("학교쌍(가상나중)"); await expect(now).toHaveValue(S.ids[4]);
  await go("쌍둥이"); await expect(page.locator("#toasts")).toContainText("쌍둥이 학생이 3명입니다"); await expect(now).toHaveValue(S.ids[4]);
  await shot(page, "3_학생별추이");
});

test("우수자 명단(실제 이름 확인): 학교 칸이 따로 있어 이름에는 번호만", async ({ page }) => {
  await openAs(page, OWNER, url("honor"), 60_000);
  await page.getByLabel("이름 다 보기").check();
  const t = page.getByRole("table", { name: "우수자 명단" }); await expect(t.locator("tbody tr")).toHaveCount(6);
  expect((await t.locator("tbody tr td:first-child").allInnerTexts()).map((x) => x.trim()).sort()).toEqual(shown.map((n) => (n === "학교쌍 (가상가중)" ? "학교쌍" : n)).sort());
  await shot(page, "4_우수자명단"); await prPhoto(page, 891, "honor");
});
