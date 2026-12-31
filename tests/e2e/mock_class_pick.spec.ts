// 모의고사 › 종합성적의 반(원장님 12-24): 조건 줄에서 반을 골라 그 반 학생만 보고, 표와 엑셀에 반 칸이 나온다.
//   반 = 지금 수강 중인 실전특강 반(시험 뒤에 반을 옮긴 학생은 옮긴 반). 석차 · 백분위는 반을 골라도 시험 전체 기준 그대로.
// 준비는 서버 기능으로: 과정 · 학기 · 반 둘 · 학생 다섯(한 명은 실전특강을 안 다님, 한 명은 시험 뒤 반을 옮김) · 모의고사 한 회.
// 자료는 모두 가상(가명 학생 · 가명 센터). 사진은 작업공간 이름을 가린다. SHOT_TAG=전 이면 '전' 사진만 찍는다(고치기 전 화면).
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { expect as baseExpect, test, type APIRequestContext, type Page } from "@playwright/test";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";
import { loginAs, prepare, resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { seedTermMock } from "./term_mock_seed";
import { API, SIGN, WEB } from "./urls";

const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000 });
const TAG = process.env.SHOT_TAG ?? "후";
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/mock_class_pick`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
type J = Record<string, any>; // deno-lint-ignore no-explicit-any
const S: J = { stu: {} };
const COURSE = "가상 반고르기과정", K1 = "가상일반", K2 = "가상이반";
/** [이름, 처음 반, 대수(만점 40) · 물리(만점 30)]. 환산 = 대수 × 3 + 물리 × 80/30 → 석차 갑 1 · 을 2 · 병 3 · 정 4 · 무 5 */
const STU: [string, string, number, number][] = [["가상반고갑", K1, 40, 30], ["가상반고을", K2, 36, 24], ["가상반고병", K1, 30, 21], ["가상반고정", K1, 20, 15], ["가상반고무", "", 10, 6]];
const RANK: Record<string, string> = { 가상반고갑: "1", 가상반고을: "2", 가상반고병: "3", 가상반고정: "4", 가상반고무: "5" };
/** 지금 반: 정은 시험 뒤에 이반으로 옮김, 무는 실전특강을 다니지 않음 */
const NOW: Record<string, string> = { 가상반고갑: K1, 가상반고을: K2, 가상반고병: K1, 가상반고정: K2, 가상반고무: "-" };

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const MASK = ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}"
  + ".top .chip.wsname{font-size:0 !important}.top .chip.wsname::after{content:'작업공간 A';font-size:12px !important}";
async function shot(page: Page, name: string) {
  mkdirSync(OUT, { recursive: true });
  await page.addStyleTag({ content: MASK });
  await page.mouse.move(1, 1);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/${TAG}_${name}.png` });
}
const table = (page: Page) => page.getByRole("table", { name: "종합성적" });
/** 표의 이름 → [반, 환산 석차](끝 두 번째 칸 = 환산 석차) */
async function rows(page: Page): Promise<Record<string, [string, string]>> {
  const out: Record<string, [string, string]> = {};
  for (const tr of await table(page).locator("tbody tr").all()) { const td = (await tr.locator("td").allInnerTexts()).map((x) => x.trim()); if (td.length > 6) out[td[1]] = [td[5], td[td.length - 2]]; }
  return out;
}
const want = (names: string[]) => Object.fromEntries(names.map((n) => [n, [NOW[n], RANK[n]]]));
const pick = (page: Page) => page.getByLabel("반(지금 반 기준)");
const excel = async (page: Page) => {
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "엑셀로 내보내기" }).click()]);
  return { name: dl.suggestedFilename(), rows: (await readXlsx(new Uint8Array(readFileSync((await dl.path())!))))[0].rows.map((r) => r.map(String)) };
};

test.beforeAll(() => { resetDb(); });

test("준비(다른 메뉴의 일): 과정 · 학기 · 반 둘 · 학생 다섯 · 모의고사 한 회 · 한 명은 시험 뒤 반을 옮김", async ({ request }) => {
  test.setTimeout(90_000);
  S.owner = await token(request, "owner@test.kr", "원장");
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly', 'scores_mock')`);
  const cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz" && c.name === "달빛(지역)")!.id;
  await call(request, "classSetup", { kind: "course", name: COURSE });
  const course = (await call(request, "classMeta")).courses.find((c: J) => c.name === COURSE).id;
  await call(request, "classSetup", { kind: "term", course_id: course, name: "가상 반고르기학기", starts_on: "2026-03-01", ends_on: "2026-12-31" });
  for (const name of [K1, K2]) await call(request, "classSetup", { kind: "class", course_id: course, name });
  const m = await call(request, "classMeta");
  const cls = (n: string) => m.classes.find((c: J) => c.name === n && c.course_id === course).id;
  const put = async (sid: string, k: string) => {
    const r = (await call(request, "rosterList", { course_id: course })).rows.find((x: J) => x.student_id === sid);
    await call(request, "rosterSave", { course_id: course, student_id: sid, ver: r.ver, class_id: cls(k) });
  };
  for (const [name, k] of STU) {
    const s = await call(request, "studentSave", { name, center_id: cid, school_name: "가상반고중학교" });
    S.stu[name] = s.id;
    if (k) { await call(request, "rosterAdd", { course_id: course, student_ids: [s.id] }); await put(s.id, k); }
  }
  S.mock = (await seedTermMock((a, b) => call(request, a, b), { term_id: m.terms.find((t: J) => t.course_id === course).id, school_year: 2026, round: 1, date: "2026-03-07",
    mathMax: 40, sciMax: 30, rows: STU.map(([n, , a, b]) => ({ student_id: S.stu[n], m: a, s: b })), title: "가상 반고르기 모의" })).aid;
  await put(S.stu["가상반고정"], K2);
});

test("종합성적: 반 칸 · 반 고르기(지금 반) · 석차는 전체 기준 그대로 · 새로 고침 · 엑셀 · 못 받으면 다시 받기", async ({ page }) => {
  test.setTimeout(150_000);
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/weiz/mock/${S.mock}/total`);
  await expect(table(page).locator("tbody tr")).toHaveCount(5);
  if (TAG === "전") { await shot(page, "01_종합성적"); return; }
  // 이 시험이 보지 않는 과목(대수 · 물리만 문항이 있음)은 만점 · 평균 줄이 '-'
  const sum = async (c: string) => (await table(page).locator(`thead tr.${c} th`).allInnerTexts()).map((x) => x.trim()).filter(Boolean);
  await shot(page, "03_만점_평균_줄");
  await prPhoto(page, 827, "total-max");
  expect.soft(await sum("mx")).toEqual(["만점", "-", "-", "40", "40", "30", "-", "-", "-", "30", "70", "200"]);
  expect.soft((await sum("av")).map((x) => (x === "-" ? x : "값"))).toEqual(["값", "-", "-", "값", "값", "값", "-", "-", "-", "값", "값", "값"]);
  const all = STU.map(([n]) => n);
  // 1. 반 칸 = 지금 반(옮긴 학생은 옮긴 반, 안 다니는 학생은 '-') · '지금 반 기준' 글이 보임
  await expect(pick(page)).toBeEnabled();
  expect(await rows(page)).toEqual(want(all));
  await expect(page.locator(".content")).toContainText("반은 지금 수강 중인 실전특강 반 기준입니다");
  expect(await pick(page).locator("option").allInnerTexts()).toEqual(["전체 반(지금 반)", K2, K1]);
  await shot(page, "01_종합성적");
  // 2. 이반: 그 반 학생만, 석차는 시험 전체에서의 석차(2 · 4) 그대로
  await pick(page).selectOption(K2);
  await expect(table(page).locator("tbody tr")).toHaveCount(2);
  expect(await rows(page)).toEqual(want(["가상반고을", "가상반고정"]));
  // 응시 수 · 평균은 이반의 것: 환산 을 36×3+24×8/3 = 172, 정 20×3+15×8/3 = 100 → 136(전체 평균은 132.8), 대수 (36+20)÷2 = 28
  await expect(page.getByTestId("cls-avg")).toHaveText(`${K2} 응시 2명 · 환산 총점 평균 136.0 (만점 200)`);
  const avg = table(page).locator("thead tr.av th");
  await expect(avg.first()).toHaveText("평균");
  await expect(avg.nth(5), "평균 줄의 반 칸 = 고른 반").toHaveText(K2);
  await expect(avg.filter({ hasText: /^136\.0$/ })).toHaveCount(1);
  await expect(avg.filter({ hasText: /^28\.0$/ }).first()).toBeVisible();
  await shot(page, "02_반고름");
  // 3. 엑셀: 보이는 줄만, 반 칸 · 파일 이름에 반
  const x = await excel(page);
  expect(x.name).toContain(K2);
  expect(["기하", "대수", "화학"].map((l) => x.rows[1][x.rows[0].indexOf(l)] === "-"), "엑셀도 보지 않는 과목은 '-'").toEqual([true, false, true]);
  const at = x.rows[0].indexOf("반(지금)"), nm = x.rows[0].indexOf("이름"), rk = x.rows[0].indexOf("환산 총점 석차");
  expect(x.rows.slice(1).map((r) => [r[nm], r[at], r[rk]])).toEqual([["가상반고을", K2, "2"], ["가상반고정", K2, "4"]]);
  // 4. 새로 고쳐도 고른 반 그대로 · 전체로 되돌리면 다섯
  await page.reload();
  await expect(table(page).locator("tbody tr")).toHaveCount(2);
  await expect(pick(page)).toHaveValue(K2);
  await pick(page).selectOption("");
  await expect(table(page).locator("tbody tr")).toHaveCount(5);
  await expect(page.getByTestId("cls-avg")).toHaveCount(0);
  await expect(table(page).locator("thead tr.av")).toContainText("132.8");
  // 5. 반을 받지 못하면 점수 표는 그대로, 반 칸에 '받지 못함' · [반 다시 받기]로 다시
  await page.route(API, (r) => (r.request().postDataJSON() as J | null)?.action === "mockTrend" ? r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ ok: false, error: "가상 오류" }) }) : r.continue());
  await page.reload();
  await expect(page.getByRole("button", { name: "반 다시 받기" })).toBeVisible({ timeout: 40_000 });
  await expect(table(page).locator("tbody tr")).toHaveCount(5);
  expect((await rows(page))["가상반고갑"]).toEqual(["받지 못함", "1"]);
  await page.unroute(API);
  await page.getByRole("button", { name: "반 다시 받기" }).click();
  await expect(pick(page)).toBeEnabled();
  expect(await rows(page)).toEqual(want(all));
});
