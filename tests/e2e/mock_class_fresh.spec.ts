// 종합성적 · 성적 추이(반 탭)를 연 사이 다른 분이 학생의 실전특강 반을 옮김: 표와 엑셀의 반 칸, 고른 반의 줄 · 응시 수 · 평균이 새 반으로 바뀐다(석차는 늘 시험 전체 기준이라 그대로).
//   전에는 들어올 때 한 번만 받아, 그 화면을 떠날 때까지 옛 반으로 보이고 엑셀에도 옛 반이 나갔다. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { mockSchoolYear } from "../../web/src/shared/core/year_pick";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";

test.describe.configure({ mode: "default", timeout: 120_000 });
const WS = "weiz", S: J = {}, LOAD = { timeout: 30_000 }, SOON = { timeout: 15_000 }, OWNER = "owner@test.kr", Y = mockSchoolYear(), K1 = "가상일반", K2 = "가상이반", A = "가상반옮김", B = "가상반그대로", C = "가상반이반", snap = shooter("mock_class_fresh");
const shot = async (p: Page, n: string) => { await snap(p, `${n}_1707`); await p.setViewportSize({ width: 1280, height: 720 }); await snap(p, `${n}_1280`); await p.setViewportSize({ width: 1707, height: 897 }); };
let call: (a: string, b?: J) => Promise<J>;
/** 다른 분이 명단에서 반을 고침 */
const put = async (n: string, k: string) => { const r = ((await call("rosterList", { course_id: S.co })).rows as J[]).find((x) => x.student_id === S[n])!; await call("rosterSave", { course_id: S.co, student_id: S[n], ver: r.ver, class_id: S[k] }); };
test.beforeEach(async ({ request, page }) => {
  resetDb(); execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", "update core.workspace_areas set ready = true"], { stdio: "inherit" });
  const tk = await token(request, OWNER, "가상원장"); call = (a, b = {}) => apiCall(request, a, b, tk, WS);
  const ce = ((await call("me")).centers as J[]).find((x) => x.workspace_id === WS)!;
  await call("classSetup", { kind: "course", name: "가상 반과정" }); S.co = ((await call("classMeta")).courses as J[]).find((c) => c.name === "가상 반과정")!.id;
  for (const name of [K1, K2]) await call("classSetup", { kind: "class", course_id: S.co, name });
  for (const c of (await call("classMeta")).classes as J[]) if (c.course_id === S.co) S[c.name] = c.id;
  for (const [n, k] of [[A, K1], [B, K1], [C, K2]]) { S[n] = (await call("studentSave", { name: n, center_id: ce.id, school_name: "가상갑중" })).id; await call("rosterAdd", { course_id: S.co, student_ids: [S[n]] }); await put(n, k); }
  // 수학 한 문항(만점 10, 환산 × 1.2): 옮김 10 · 그대로 8 · 이반 5 → 환산 12 · 9.6 · 6
  S.e = []; for (const r of [1, 2]) {
    const id = (await call("mockCreate", { school_year: Y, round: r, title: `가상 반 시험 ${r}` })).id; S.e.push(id);
    await call("mockItemAdd", { id, subject: "math", items: [{ no: "1", area: "대수", max: 10 }] }); await call("mockTakerAdd", { id, student_ids: [S[A], S[B], S[C]] });
    const g = await call("mockGet", { id }); for (const t of g.takers as J[]) await call("mockCell", { id, attempt_id: t.id, item_id: g.items.math[0].id, value: t.name === A ? "10" : t.name === B ? "8" : "5", from: null });
  }
  await page.setViewportSize({ width: 1707, height: 897 });
});
const pick = (p: Page) => p.getByLabel("반(지금 반 기준)"), line = (p: Page, n: string) => p.locator(".content tbody tr", { hasText: n }), avg = (p: Page) => p.getByTestId("cls-avg");
async function excel(p: Page): Promise<string[][]> {
  const [dl] = await Promise.all([p.waitForEvent("download"), p.getByRole("button", { name: "엑셀로 내보내기" }).click()]);
  const rows = (await readXlsx(new Uint8Array(readFileSync(await dl.path()))))[0].rows.map((r) => r.map(String)), nm = rows[0].indexOf("이름"), at = rows[0].indexOf("반(지금)");
  return rows.slice(1).map((r) => [r[nm], r[at]]);
}

test("연 채로 반 칸과 엑셀이 새 반으로. 점수 안내는 뜨지 않음", async ({ page: p }) => {
  await openAs(p, OWNER, `/#/${WS}/mock/${S.e[1]}/total`, 45_000); await expect(line(p, A)).toContainText(K1, LOAD); await put(A, K2);
  await expect(line(p, A)).toContainText(K2, SOON); await expect(line(p, A)).not.toContainText(K1); await expect(line(p, B)).toContainText(K1); await expect(p.getByText("다른 분이 입력한 내용을 반영했습니다")).toHaveCount(0);
  expect(await excel(p)).toEqual([[A, K2], [B, K1], [C, K2]]);
});

test("반을 고른 채: 줄 · 응시 수 · 평균 · 엑셀이 새 반의 것으로, 고른 반은 그대로", async ({ page: p }) => {
  await openAs(p, OWNER, `/#/${WS}/mock/${S.e[1]}/total`, 45_000); await expect(pick(p)).toBeEnabled(LOAD); await pick(p).selectOption(K2); await expect(avg(p)).toContainText(`${K2} 응시 1명 · 환산 총점 평균 6.0`);
  await put(A, K2); await expect(avg(p)).toContainText(`${K2} 응시 2명 · 환산 총점 평균 9.0`, SOON); await expect(pick(p)).toHaveValue(K2); await expect(p.locator(".content tbody tr")).toHaveCount(2); await shot(p, "1_고른반");
  expect(await excel(p)).toEqual([[A, K2], [C, K2]]);
});

test("두 시험 합산에서 반을 고른 채: 줄이 새 반의 것으로", async ({ page: p }) => {
  await openAs(p, OWNER, `/#/${WS}/mock/${S.e[1]}/total?w=sum&b=${S.e[0]}`, 45_000); await expect(pick(p)).toBeEnabled(LOAD); await pick(p).selectOption(K2); await expect(line(p, C)).toHaveCount(1, LOAD); await expect(line(p, A)).toHaveCount(0);
  await put(A, K2); await expect(line(p, A)).toHaveCount(1, SOON); await expect(line(p, B)).toHaveCount(0);
});

test("새 반을 한 번 못 받아도 보이던 반은 그대로이고, 다음 확인 때 바뀜", async ({ page: p }) => {
  await openAs(p, OWNER, `/#/${WS}/mock/${S.e[1]}/total`, 45_000); await expect(line(p, A)).toContainText(K1, LOAD); let n = 0;
  await p.route("**/api", (r) => ((r.request().postDataJSON() as J | null)?.action === "mockTrend" && n++ === 0 ? r.fulfill({ status: 500, json: { ok: false, error: "가상 실패" } }) : r.fallback()));
  await put(A, K2); await expect.poll(() => n, SOON).toBeGreaterThan(0); await expect(line(p, B)).toContainText(K1); await expect(line(p, A)).toContainText(K2, SOON);
});

test("성적 추이의 반 탭: 연 채로 반마다의 평균 · 인원이 새 반으로. 점수 안내는 뜨지 않음", async ({ page: p }) => {
  await openAs(p, OWNER, `/#/${WS}/mock/${S.e[1]}/trend?m=class`, 45_000); const t = p.getByRole("table", { name: "반 평균 추이" }), row = () => t.locator("tbody tr").last().locator("td").allInnerTexts();
  // 차수 · 전체 · 가상이반 · 가상일반(환산 총점 평균과 인원)
  await expect(t).toBeVisible(LOAD); expect(await row()).toEqual(["2차", "9.2", "3명", "6.0", "1명", "10.8", "2명"]); await put(A, K2);
  await expect.poll(row, LOAD).toEqual(["2차", "9.2", "3명", "9.0", "2명", "9.6", "1명"]); await expect(p.getByText("다른 분이 새로 입력한 점수가 있습니다")).toHaveCount(0); await shot(p, "2_추이반");
});
