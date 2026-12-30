// 지원·합격 › 합격·링크(원장님 12-29): ① 표 고르기 [합격·링크 | 연락처·담당]와 학교 구분 [영재학교 | 과학고]가 한 줄 ② 다른 구분의 최종은 따로 칸
//   ('- 과학고 불'로 붙어 보이던 것) — 탭 오가기 · 값 바꾸기 · 정렬 · 새로 고침 · 열람 권한 · 연락처·담당 오가기. 자료는 모두 지어낸 가상 자료.
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { OWNER, seedBase, sql } from "./click_audit_seed";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";

test.describe.configure({ mode: "serial" });
const S: J = {}, YR = 2028, db = testDb({ max: 1 }), shot = shooter("adm_one_row"), VW = "one-vw@test.kr";
/** 이름 → [영재학교 지원, 영재학교 최종, 과학고 지원, 과학고 최종] */
const KIDS: Record<string, [string, string, string, string]> = {
  가상한줄가: ["", "", "가상과학고", "불"], 가상한줄나: ["가상영재학교", "합", "", "불"], 가상한줄다: ["가상영재학교", "불", "가상과학고", "합"], 가상한줄라: ["가상영재학교", "대기", "가상과학고", "대기"],
};
test.beforeAll(async ({ request }) => {
  test.setTimeout(120_000);
  resetDb();
  const { me } = await seedBase(request);
  S.ws = (me.workspaces as J[])[0].id;
  S.owner = await token(request, OWNER.email, OWNER.name);
  const cid = (me.centers as J[]).find((c) => c.workspace_id === S.ws)!.id;
  for (const [name, [g, gf, t, tf]] of Object.entries(KIDS)) {
    const id = (await apiCall(request, "studentSave", { name, center_id: cid, school_name: "가상중학교" }, S.owner, S.ws)).id;
    await apiCall(request, "studentTrackSave", { student_id: id, school_year: YR }, S.owner, S.ws);
    const [{ id: tr }] = await db`select id::int as id from people.student_tracks where student_id = ${id}`;
    await db`insert into admission.profiles (track_id, gifted_school, gifted_final, result_final) values (${tr}, ${g}, ${gf}, ${tf}) on conflict (track_id) do update set gifted_school = excluded.gifted_school, gifted_final = excluded.gifted_final, result_final = excluded.result_final`;
    if (t) await db`insert into admission.targets (track_id, school_name) values (${tr}, ${t})`;
  }
  await token(request, VW, "가상열람");
  await apiCall(request, "userSave", { email: VW, name: "가상열람", status: "approved", memberships: [{ workspace_id: S.ws, area: "admission", role: "viewer", center_ids: null }] }, S.owner, S.ws);
  sql("analyze");
});
test.afterAll(async () => { await db.end(); });
const list = (page: Page, n: string) => page.getByRole("tablist", { name: n });
const heads = async (page: Page) => (await page.locator(".content table.t thead th").allInnerTexts()).map((x) => x.replace(/[▲▼]/g, "").trim());
/** 그 이름의 칸 값: 학생 → 글 */
const col = async (page: Page, head: string): Promise<J> => {
  const i = (await heads(page)).indexOf(head);
  expect(i, `[${head}] 칸이 있음`).toBeGreaterThanOrEqual(0);
  return Object.fromEntries(await page.locator(".content table.t tbody tr").evaluateAll((rs, i) => rs.map((r) => [(r as HTMLTableRowElement).cells[0].innerText.trim().slice(0, 5), (r as HTMLTableRowElement).cells[i].innerText.trim()]), i));
};
const SCI = { 가상한줄가: "불합격", 가상한줄나: "-", 가상한줄다: "합격", 가상한줄라: "-" }; // 나 = 영재학교 합격이라 과학고 쪽은 보이지 않음
const GIFT = { 가상한줄가: "-", 가상한줄나: "합격", 가상한줄다: "불합격", 가상한줄라: "-" };

test("표 고르기와 학교 구분이 한 줄(1707 · 1280) · 표가 카드 안 · 연락처이면 학교 구분 없음", async ({ page }) => {
  await openAs(page, OWNER.email, `/#/${S.ws}/apply`);
  for (const w of [1707, 1280]) {
    await page.setViewportSize({ width: w, height: 897 });
    const [a, b] = [await list(page, "지원·합격 표").boundingBox(), await list(page, "학교 구분").boundingBox()];
    expect(Math.abs(a!.y - b!.y), `${w}: 같은 줄`).toBeLessThanOrEqual(1);
    expect(b!.x, `${w}: 학교 구분이 오른쪽`).toBeGreaterThan(a!.x + a!.width);
    await expect.poll(() => page.locator(".content .tbox").first().evaluate((x) => x.querySelector("table")!.getBoundingClientRect().right - x.closest(".card")!.getBoundingClientRect().right), `${w}: 표가 카드 안`).toBeLessThanOrEqual(1);
    await shot(page, `영재학교_${w}`);
  }
  await list(page, "지원·합격 표").getByRole("tab", { name: "연락처" }).click();
  await expect(list(page, "학교 구분")).toHaveCount(0);
  await list(page, "지원·합격 표").getByRole("tab", { name: "지원 결과" }).click();
  await expect(list(page, "학교 구분")).toBeVisible();
});

test("다른 구분의 최종은 따로 칸: 탭마다 값 · 최종 칸에는 붙지 않음 · 정렬 · 최종을 바꾸면 다른 탭에 · 새로 고침 뒤 그대로", async ({ page }) => {
  await openAs(page, OWNER.email, `/#/${S.ws}/apply`);
  await page.setViewportSize({ width: 1707, height: 897 });
  await list(page, "학교 구분").getByRole("tab", { name: "영재학교" }).click();
  expect(await col(page, "과학고 최종")).toEqual(SCI);
  expect((await col(page, "최종"))["가상한줄가"], "지원학교가 없으면 '-' 만").toBe("-");
  await page.locator(".content table.t thead th", { hasText: "과학고 최종" }).click();
  await expect(page.locator(".content table.t tbody tr").first()).toContainText("가상한줄가"); // 불 → 합 … 값 없음은 뒤
  await list(page, "학교 구분").getByRole("tab", { name: "과학고" }).click();
  expect(await heads(page)).not.toContain("과학고 최종");
  expect(await col(page, "영재학교 최종")).toEqual(GIFT);
  await shot(page, "과학고_1707");
  // 과학고 최종을 바꾸면 영재학교 탭의 '과학고 최종'에
  const r = page.waitForResponse((x) => (x.request().postData() ?? "").includes('"admPassSave"'));
  await page.getByLabel("가상한줄라 과학고 최종 합불").selectOption("합");
  expect((await r).status()).toBe(200);
  await list(page, "학교 구분").getByRole("tab", { name: "영재학교" }).click();
  await expect.poll(() => col(page, "과학고 최종")).toEqual({ ...SCI, 가상한줄라: "합격" });
  await page.reload();
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 20_000 });
  await list(page, "학교 구분").getByRole("tab", { name: "영재학교" }).click();
  await expect.poll(() => col(page, "과학고 최종"), "새로 고침 뒤").toEqual({ ...SCI, 가상한줄라: "합격" });
});

test("열람 계정: 표 고르기는 없고 학교 구분과 다른 구분의 최종 칸은 보임(고르는 칸 없음)", async ({ page }) => {
  await openAs(page, VW, `/#/${S.ws}/apply`);
  await expect(list(page, "지원·합격 표")).toHaveCount(0);
  await list(page, "학교 구분").getByRole("tab", { name: "영재학교" }).click();
  expect((await heads(page)).slice(-2)).toEqual(["최종", "과학고 최종"]);
  await expect(page.locator(".content table.t select")).toHaveCount(0);
});
