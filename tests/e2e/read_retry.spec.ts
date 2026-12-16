// 실전특강·내신 기출 분석 읽기 실패 자리(항목 117 누름 점검 class 메뉴 그 밖 '다시 시도 없음'): 화면 자료를 받지 못하면 그 자리에 까닭 + [다시 시도](공용 failHere),
//   [다시 시도]로 다시 받으면 내용. 누름 점검에서 잡힌 곳(집중관리 focusData · 실전특강 설정 classUsage)과 같은 꼴(과목 경보 · 학생 리포트 · 모의고사 시트 · 커트라인).
// 집중관리 교사 표의 고른 줄을 다시 누르면 그대로인 것이 맞다(누름 점검 '무반응' 2건 — 도구 헛짚음, 도구 쪽에서 셈하지 않게 고침).
// 자료는 모두 가상(누름 점검과 같은 씨앗 click_audit_seed.ts). 작업공간은 DB 에서 받은 id 로만 쓴다(이름을 코드에 적지 않음).
import { expect, test, type Page, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API } from "./urls";
import { type J, OWNER, seedBase, seedNormal } from "./click_audit_seed";
import { shooter } from "./daily_kit";

test.describe.configure({ mode: "serial" });
const shot = shooter("read_retry");
let N: J = {};

test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  N = await seedNormal(request, owner, me);
});

/** failOnce = 다음 한 번만 500 */
async function open(page: Page): Promise<{ failOnce: Set<string> }> {
  const h = { failOnce: new Set<string>() };
  await prepare(page);
  await page.route(API, async (r: Route) => {
    let a = "";
    try { a = String((JSON.parse(r.request().postData() ?? "{}") as J).action ?? ""); } catch { /* 글이 아님 */ }
    if (h.failOnce.delete(a)) { await r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ ok: false, error: "가상 서버 오류(시험)" }) }).catch(() => {}); return; }
    await r.continue().catch(() => { /* 화면이 이미 떠남 */ });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  return h;
}

const CASES = () => [
  { key: "focus", hash: `#/${N.wsA}/class/${N.term}/focus`, action: "focusData", where: "main" },
  { key: "setup", hash: `#/${N.wsA}/class/${N.term}/setup`, action: "classUsage", where: "main .card" },
  { key: "alerts", hash: `#/${N.wsA}/class/${N.term}/alerts`, action: "alertsTerm", where: "main" },
  { key: "report", hash: `#/${N.wsA}/class/${N.term}/report`, action: "reportData", where: "main" },
  { key: "mock", hash: `#/${N.wsA}/class/${N.term}/mock`, action: "mockSheet", where: "main" },
  { key: "rules_cut", hash: `#/${N.wsA}/class/${N.term}/rules`, action: "evalClass", where: "main .card" },
  // 내신 실행에서 같은 꼴: 기출 분석 시작 자료(naesinPick — 글만 보이고 다시 받을 길이 없었다) · 출제 통계
  { key: "naesin_boot", hash: `#/${N.wsA}/naesin/qinput`, action: "naesinPick", where: "main" },
  { key: "naesin_stats", hash: `#/${N.wsA}/naesin/qstats`, action: "anaStats", where: "main" },
];

test("읽기 실패: 그 자리에 까닭 + [다시 시도] → 누르면 다시 받아 내용(실전특강 6곳 · 내신 기출 분석 2곳)", async ({ page }) => {
  test.setTimeout(180_000);
  const h = await open(page);
  const miss: string[] = [];
  for (const c of CASES()) {
    await page.goto(`/#/${N.wsA}/home`);
    await expect(page.locator("main .head")).toBeVisible();
    await page.reload(); // 화면 상태(받아 둔 자료)를 비우고 처음부터
    await expect(page.locator("header.top")).toBeVisible();
    h.failOnce.add(c.action);
    await page.goto(`/${c.hash}`);
    const here = page.locator(`${c.where} .net-here`).first();
    if (!(await here.waitFor({ state: "visible", timeout: 10_000 }).then(() => true, () => false))) { miss.push(c.key); h.failOnce.clear(); continue; }
    await expect(here).toContainText("가상 서버 오류(시험)");
    if (c.key === "focus" || c.key === "setup") await shot(page, `${c.key}_fail_1440`);
    await here.getByRole("button", { name: "다시 시도" }).click();
    await expect(page.locator("main .net-here"), `${c.key}: 다시 시도 뒤`).toHaveCount(0, { timeout: 10_000 });
  }
  expect(miss, "실패 자리에 까닭 + [다시 시도]가 없던 곳").toEqual([]);
});

test("집중관리 교사 표: 고른 줄을 다시 누르면 그대로 · 다른 줄을 누르면 그 교사의 대상", async ({ page }) => {
  await open(page);
  await page.goto(`/#/${N.wsA}/class/${N.term}/focus/teacher`);
  const rows = page.locator("main table tbody tr.click");
  await expect(rows.first()).toBeVisible();
  expect(await rows.count()).toBeGreaterThanOrEqual(2);
  const picked = page.locator("main table tbody tr.click.pick");
  await expect(picked).toHaveCount(1);
  const name = (await picked.locator("td").first().innerText()).trim();
  const before = await page.locator("main").innerText();
  await picked.click();
  await expect(picked.locator("td").first()).toHaveText(name);
  expect(await page.locator("main").innerText()).toBe(before);
  const other = page.locator("main table tbody tr.click:not(.pick)").first();
  const otherName = (await other.locator("td").first().innerText()).trim();
  await other.click();
  await expect(page.locator("main table tbody tr.click.pick td").first()).toHaveText(otherName);
});
