// 실전특강 › 시간표의 낱말 · 표시(총괄 결정 2026-12-29): 요일별 시간표 · 날짜별 수업 · 모의고사 칸과 해설 칸 · 보통 주 · 수업 시각 · 선생님별 시간과 날짜.
//   자료는 모두 가상. 사진은 확인 앞에서 찍는다 — 같은 시험을 고치기 전 코드로 돌리면 고치기 전 모습이 남는다.
import { execFileSync } from "node:child_process";
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { call, type J, OWNER, seedBase, seedNormal } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";

const expect = baseExpect.configure({ timeout: 45_000 });
const S: J = {};
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
test.beforeEach(({ page }) => { test.setTimeout(300_000); page.setDefaultTimeout(45_000); });
test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me), { owner });
  const m = await call(request, owner, "classMeta", {}, S.wsA);
  S.term = m.terms.find((t: J) => t.name === "가상 학기").id; S.cls = m.classes[0].id; S.sub = m.subjects.find((x: J) => x.name === "대수").id;
});
async function open(page: Page, path: string): Promise<void> {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  await go(page, path);
}
const go = async (page: Page, path: string) => {
  await page.goto(`/#/${S.wsA}/class/${S.term}/${path}`);
  await expect(page.locator(".main h1, .main h2").first()).toBeVisible();
  await expect(page.locator(".main .loading")).toHaveCount(0);
};
const shot = async (page: Page, n: string) => { await page.waitForTimeout(500); await page.screenshot({ path: `test-results/shots/tt_words/${n}.png` }); };

test("요일별 시간표: 탭 이름 · [시간 고치기] · 수업 시각 · 보통 주", async ({ page }) => {
  await open(page, "summary");
  await expect(page.getByTestId("tt-periods")).toBeVisible();
  await shot(page, "1_요일별시간표");
  await page.getByTestId("tt-weekkinds").scrollIntoViewIfNeeded();
  await shot(page, "2_요일별시간표_아래");
  await expect(page.getByRole("tab", { name: "요일별 시간표", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("table.tt").getByRole("button", { name: /시간 고치기$/ }).first()).toHaveText("시간 고치기");
  await expect(page.getByTestId("tt-periods").locator("h3")).toHaveText("수업 시각");
  await expect(page.getByTestId("tt-weekkinds")).toContainText("모의고사 보는 주 시간표");
  const tea = page.getByTestId("tt-teachers");
  await expect(tea.locator("thead th"), "한 칸에 값 하나").toHaveText(["반", "과목", "선생님", "맡은 수업"]);
  await expect(tea.locator("tbody tr").first().locator("td").last()).toHaveText(/^\d+번$/);
  await expect(page.locator(".main")).not.toContainText(/요일 틀|날짜별 회차|정상주|교시 구성|주차 한꺼번에/);
});

test("날짜별 수업: 모의고사 칸과 해설 칸 · 시험 안 정함 · 바뀐 내역이 단추 줄 맨 앞", async ({ page }) => {
  const t = await call(page.request, S.owner, "classTerm", { term_id: S.term }, S.wsA), x = t.sessions.find((y: J) => !y.mock && y.kind === "class");
  await call(page.request, S.owner, "sessionSave", { term_id: S.term, id: x.id, ver: x.ver, on_date: x.on_date, start_t: x.start_t, end_t: x.end_t, week_label: x.week_label, mock: true, cells: x.cells }, S.wsA);
  await open(page, "detail");
  await expect(page.locator("table.tt")).toBeVisible();
  await page.getByLabel(/^지난 .* 숨기기$/).uncheck();
  await shot(page, "3_날짜별수업");
  const heads = (await page.locator("table.tt thead th").allInnerTexts()).map((h) => h.trim());
  expect(heads.slice(-3), "시험 칸과 해설 칸은 따로 · '중요' 회차가 없으면 빈 구분 칸도 없음").toEqual(["모의고사", "해설 수업 날", "날짜·시간 고치기"]);
  const body = page.locator("table.tt tbody");
  await expect(body).toContainText("모의고사 1회 시험");
  await expect(page.locator(`tr[data-ses="${x.id}"]`)).toContainText("모의고사(시험 안 정함)");
  sql(`update class.sessions set important = true where id = ${x.id}`);
  await page.reload();
  await expect(page.locator("table.tt thead th").nth(-2)).toHaveText("구분");
  await expect(page.locator(`tr[data-ses="${x.id}"] td`).nth(-2)).toHaveText("중요");
  await expect(page.locator(".head button").filter({ hasText: /바뀐 내역|한꺼번에|휴강 추가|회차 추가/ }).first()).toHaveText("바뀐 내역");
  await body.getByRole("button", { name: /날짜·시간 고치기$/ }).first().click();
  await expect(page.getByLabel("모의고사 보는 날", { exact: true })).toBeVisible();
  await shot(page, "4_수업_고치기_창");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "여러 주 수업 한꺼번에 만들기", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "여러 주 수업 한꺼번에 만들기" })).toBeVisible();
});

test("선생님별: 맡은 시간은 '시간'으로 · 표 머리는 날짜", async ({ page }) => {
  await open(page, "byteacher");
  await expect(page.locator(".kpis")).toBeVisible();
  await shot(page, "5_선생님별");
  await expect(page.locator(".kpi", { hasText: "맡은 시간" }).locator(".v")).toHaveText(/^\d+시간( \d+분)?$/);
  await expect(page.locator(".kpi", { hasText: "맡은 수업" })).toContainText(/반마다 세면 \d+번/);
  await expect(page.getByRole("table", { name: "날짜별로 맡은 과목" }).locator("thead th").nth(1)).toHaveText(/^\d+\/\d+$/);
});
