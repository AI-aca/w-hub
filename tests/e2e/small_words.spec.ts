// 작은 글 둘: 모의고사 [엑셀 가져오기]의 글에 구글 시트 말이 없음 · 지원·합격 › 합격·링크의 빈 센터 칸은 "-"(다른 화면의 빈 값과 같게). 자료는 모두 가상.
//   사진은 확인 앞에서 찍는다 — 같은 시험을 고치기 전 코드로 돌리면 고치기 전 모습이 남는다.
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";

const OWNER = "owner@test.kr", shot = shooter("small_words");
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
let exam = 0;
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeEach(() => { test.setTimeout(120_000); });
test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  sql("update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('admission', 'scores_mock', 'scores_naesin', 'analysis')");
  const tk = await token(request, OWNER), cid = ((await apiCall(request, "me", {}, tk, "weiz")).centers as J[]).find((c) => c.workspace_id === "weiz" && c.name === "달빛(지역)")!.id;
  const r = await apiCall(request, "studentBulkSave", { sci: true, school_year: 2027, adm_work: "manage", rows: ["가상센터있음", "가상센터없음"].map((name, i) => ({ key: `${i}`, name, school_name: "가상중", center_id: cid, adm: { target_school: "가상과고" } })) }, tk, "weiz");
  expect((r.results as J[]).map((x) => x.result)).toEqual(["saved", "saved"]);
  exam = (await apiCall(request, "mockCreate", { school_year: 2028, round: 1, title: "가상 모의고사" }, tk, "weiz")).id;
  sql("update people.students set center_id = null where name = '가상센터없음'");
});

test("모의고사 › 엑셀 가져오기: 구글 시트 말이 없음 · 엑셀이 아닌 파일의 안내도", async ({ page }) => {
  await openAs(page, OWNER, `/#/weiz/mock/${exam}/manage`, 30_000);
  const card = page.locator(".card.mk-imp");
  await expect(card).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  const tip = card.locator(".qtip").first();
  await tip.locator("button, summary").first().click();
  await shot(page, "1_엑셀가져오기");
  await expect.soft(card).toContainText("엑셀(.xlsx) 파일을 여러 개 고릅니다");
  await expect.soft(page.locator("body")).toContainText("성적을 넣어 둔 엑셀(.xlsx) 파일을 여러 개 한꺼번에 고르세요.");
  await card.locator("input[type=file]").setInputFiles({ name: "가상.xlsx", mimeType: "application/octet-stream", buffer: Buffer.from("가상 글") });
  await expect(page.locator("body")).toContainText("엑셀(.xlsx) 파일이 아닙니다");
  await expect(page.locator("body")).not.toContainText(/구글 ?시트/);
});

test("지원·합격 › 지원 결과: 센터가 없는 학생의 센터 칸은 -", async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/apply?y=2027", 30_000);
  const t = page.locator(".content table.t").first();
  await expect(t.locator("tbody tr")).toHaveCount(2);
  await shot(page, "2_합격링크_빈센터");
  const i = (await t.locator("thead th").allInnerTexts()).findIndex((x) => x.trim().startsWith("센터"));
  expect(i).toBeGreaterThan(0);
  await expect(t.locator("tbody tr", { hasText: "가상센터없음" }).locator("td").nth(i)).toHaveText("-");
  await expect(t.locator("tbody tr", { hasText: "가상센터있음" }).locator("td").nth(i)).toHaveText("달빛(지역)");
});

test("기출 분석 설정 › 기록 가져오기: 구글 시트 말이 없음", async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/naesin/qsettings", 30_000);
  const card = page.locator(".card").filter({ has: page.getByRole("heading", { name: "기록 가져오기" }) });
  await expect(card).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  await shot(page, "3_기출분석_기록가져오기");
  await expect(card).toContainText("엑셀(.xlsx)·CSV 파일 여러 개");
  await expect(card).not.toContainText(/구글 ?시트/);
});

test("학생 목록 · 학생 요약 · 생기부 · 자소서 · 면접 목록: 센터가 없는 학생의 센터 칸은 -(긴 줄표 없음)", async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/students", 30_000);
  for (const [n, path] of [["학생", "students"], ["생기부", "record?y=2027"], ["자소서", "essay?y=2027"], ["면접", "interview?y=2027"]]) {
    await page.goto(`/#/weiz/${path}`);
    const t = page.locator(".content table.t").first(), row = t.locator("tbody tr", { hasText: "가상센터없음" });
    await expect(row, n).toHaveCount(1, { timeout: 30_000 });
    await shot(page, `4_${n}_빈센터`);
    const i = (await t.locator("thead th").allInnerTexts()).findIndex((x) => x.trim().startsWith("센터"));
    expect(i, `${n} 센터 칸`).toBeGreaterThan(0);
    await expect.soft(row.locator("td").nth(i), n).toHaveText("-");
    await expect.soft(row, n).not.toContainText("—");
    if (n === "학생") { // 중1 입학 연도를 모르는 학생도 다른 칸처럼 -
      const k = (await t.locator("thead th").allInnerTexts()).findIndex((x) => x.trim().startsWith("중1 입학"));
      await expect.soft(row.locator("td").nth(k), "중1 입학").toHaveText("-");
    }
  }
});
