// 모의고사 › 종합성적 · 두 시험 합산 · 비교: 칸 머리를 누르면 그 칸으로 정렬(총괄 12-30, 성적표 · 순위별 정리와 같은 규칙). 자료는 모두 가상.
//   점수는 큰 것부터 · 나머지는 작은 것부터, 다시 누르면 거꾸로, 빈 값은 어느 쪽이든 맨 아래, 같은 값은 처음 차례 그대로, 엑셀도 보이는 차례, 정렬해도 칸 너비 그대로.
import { readFileSync } from "node:fs";
import { expect as baseExpect, test, type Locator, type Page } from "@playwright/test";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";
import { call, type J, OWNER, seedBase, seedNormal } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";

const expect = baseExpect.configure({ timeout: 45_000 });
const S: J = {};
type Got = [number | null, number | null];
// [이름 끝 글자, 학년, 앞 시험 얻은 비율(수학 · 과학), 뒤 시험 얻은 비율]. null = 안 봄
const KIDS: [string, string, Got, Got][] = [["가", "중3", [0.5, 0.5], [1, 1]], ["나", "중1", [0.8, 0.8], [0.8, 0.8]], ["다", "초6", [1, 1], [0.5, 0.5]], ["라", "중2", [0.8, 0.8], [0.2, 0.2]], ["마", "", [null, null], [0.5, 0.5]], ["바", "중1", [0.2, 0.2], [null, 0.5]]];

test.beforeEach(({ page }) => { test.setTimeout(240_000); page.setDefaultTimeout(45_000); });
test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me));
  const c = (action: string, body: J = {}) => call(request, owner, action, body, S.wsA);
  const cen = me.centers.find((x: J) => x.workspace_id === S.wsA).id, ids: string[] = [];
  for (const [n] of KIDS) ids.push((await c("studentSave", { name: `가상정렬${n}`, center_id: cen, school_name: "가상중학교", entry_year: 2025 })).id);
  S.ex = [];
  for (const [year, round, math] of [[2033, 1, ["대수", "기하"]], [2033, 2, ["대수", "기하"]], [2034, 1, ["조합", "대수"]]] as const) { // 셋째 시험은 대수가 둘째 칸
    const id = (await c("mockCreate", { school_year: year, round, title: `가상 정렬 모의 ${round}` })).id;
    let g = await c("mockGet", { id });
    const it = (a: string[]) => a.map((area, i) => ({ id: null, no: String(i + 1), area, max: 10 }));
    g = await c("mockConfigSave", { id, ver: g.exam.ver, revs: g.exam.revs, school_year: year, round, title: g.exam.title, date: "", conv: g.exam.conv, memo: "", areas: { math: [...math], sci: g.exam.areas.sci }, in_mock_total: true, class_session_id: null,
      items: { math: it([...math]), sci: it(["물리", "화학"]) }, cutoffs: [{ name: "가상 컷", math: 10, sci: 10, grp: null }] });
    g = await c("mockTakerAdd", { id, student_ids: ids });
    const kid = (t: J) => KIDS[ids.indexOf(t.student_id)], cells: J[] = [];
    for (const t of g.takers) {
      await c("mockTakerSave", { id, attempt_id: t.id, ver: t.ver, grade: kid(t)[1] });
      for (const [i, s] of (["math", "sci"] as const).entries()) { const r = kid(t)[round + 1] as Got; if (r[i] != null) for (const x of g.items[s]) cells.push({ attempt_id: t.id, item_id: x.id, value: 10 * r[i]!, from: null }); }
    }
    await c("mockPaste", { id, cells });
    S.ex.push(id);
  }
});

const go = async (page: Page, to: string, aria: string, n: number): Promise<Locator> => {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.email);
  await page.goto(`/#/${S.wsA}/mock/${to}`);
  const tb = page.getByRole("table", { name: aria, exact: true });
  await expect(tb.locator("tbody tr")).toHaveCount(n);
  return tb;
};
const order = async (tb: Locator) => (await tb.locator("tbody td.stk").allInnerTexts()).map((x) => /가상정렬(.)/.exec(x)?.[1] ?? "?").join("");
const shot = async (page: Page, n: string) => { await page.mouse.move(1, 1); await page.waitForTimeout(500); await page.screenshot({ path: `test-results/shots/mock_table_sort/${n}.png` }); };
/** 표 너비와 칸마다의 너비(0.5px 단위) */
const widths = (tb: Locator) => tb.evaluate((t) => [t, ...(t as HTMLTableElement).tHead!.querySelectorAll("th"), ...(t as HTMLTableElement).tBodies[0].rows[0].cells].map((c) => Math.round(c.getBoundingClientRect().width * 2) / 2));
/** 값마다 손으로 정한 차례: 같은 값은 처음 차례(first) 그대로, 없는 값은 끝 */
const want = (first: string, v: Record<string, number | null>, asc: boolean) => [...first].filter((x) => v[x] != null).sort((a, b) => (asc ? 1 : -1) * (v[a]! - v[b]!)).concat([...first].filter((x) => v[x] == null)).join("");
/** 한 번 · 두 번 눌러 차례 · 화살표 · 너비를 본다 */
async function twice(page: Page, tb: Locator, head: Locator, what: string, first: string, v: Record<string, number | null>, big: boolean): Promise<void> {
  const w = await widths(tb);
  for (const asc of [!big, big]) {
    await head.click();
    await expect.poll(() => order(tb), `${what} ${asc ? "작은 것부터" : "큰 것부터"}`).toBe(want(first, v, asc));
    await expect(head).toHaveAttribute("aria-sort", asc ? "ascending" : "descending");
    await expect(head.locator(".sort-ar")).toHaveText(asc ? "▲" : "▼");
    await expect(tb.locator(".sort-ar"), "화살표는 하나").toHaveCount(1);
    await page.waitForTimeout(300); // 표 폭 맞춤(table_fit.ts)이 끝난 뒤에 잰다
    expect(await widths(tb), `${what}: 정렬해도 표 · 칸 너비 그대로`).toEqual(w);
  }
}
const of = (f: (k: (typeof KIDS)[number]) => number | null): Record<string, number | null> => Object.fromEntries(KIDS.map((k) => [k[0], f(k)]));
const GR = ["초6", "중1", "중2", "중3"], gradeV = of((k) => (k[1] ? GR.indexOf(k[1]) : null)), nameV = of((k) => "가나다라마바".indexOf(k[0]));
async function excel(page: Page): Promise<string[][]> {
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "엑셀로 내보내기" }).click()]);
  return (await readXlsx(new Uint8Array(readFileSync(await dl.path()))))[0].rows.slice(1).map((r) => r.map(String));
}

test("종합성적: 과목마다 점수 · 석차 · 상위 % 와 이름 · 학년으로 정렬 · 빈 값은 맨 아래 · 너비 그대로 · 엑셀도 그 차례 · 처음 차례로", async ({ page }) => {
  const tb = await go(page, `${S.ex[1]}/total`, "종합성적", 6), first = await order(tb);
  await shot(page, "1_종합성적_처음");
  const r3 = tb.locator("thead tr.r3 th"), n = await r3.count(); // 과목 여섯(대수 · 기하 · 합계 · 물리 …)마다 셋, 끝 셋 = 환산 총점
  const conv = of((k) => (k[3][0] ?? 0) * 1.2 + (k[3][1] ?? 0) * 2 / 3), math = of((k) => k[3][0]), up = (v: Record<string, number | null>) => Object.fromEntries(Object.entries(v).map(([a, x]) => [a, x == null ? null : -x]));
  await r3.nth(n - 3).click();
  await shot(page, "2_종합성적_환산총점");
  await prPhoto(page, 849, "total-sorted");
  await prPhoto(page, 849, "total-sorted-1280", 1280);
  await page.getByRole("button", { name: "처음 차례로" }).click();
  await expect.poll(() => order(tb), "처음 차례로").toBe(first);
  await expect(page.getByRole("button", { name: "처음 차례로" })).toHaveCount(0);
  await twice(page, tb, r3.nth(n - 3), "환산 총점 점수", first, conv, true);
  await twice(page, tb, r3.nth(n - 2), "환산 총점 석차", first, up(conv), false);
  await twice(page, tb, r3.nth(n - 1), "환산 총점 상위 %", first, up(conv), false);
  await twice(page, tb, r3.nth(0), "첫 수학 과목 점수(수학을 안 본 학생은 맨 아래)", first, math, true);
  const top = tb.locator("thead tr").first();
  await twice(page, tb, top.getByRole("columnheader", { name: "이름" }), "이름", first, nameV, false);
  await twice(page, tb, top.getByRole("columnheader", { name: "학년" }), "학년", first, gradeV, false);
  // 번호는 보이는 차례로 1부터, 엑셀도 같은 차례
  await expect(tb.locator("tbody td:first-child")).toHaveText(["1", "2", "3", "4", "5", "6"]);
  const now = await order(tb), x = await excel(page);
  expect(x.map((r) => /가상정렬(.)/.exec(r[1])?.[1]).join(""), "엑셀 차례").toBe(now);
  expect(x.map((r) => r[0]), "엑셀 번호").toEqual(["1", "2", "3", "4", "5", "6"]);
  // 1280: 옆으로 미는 폭에서도 너비 그대로. 다른 화면에 갔다 와도 그대로, 새로 고치면 처음
  await page.setViewportSize({ width: 1280, height: 897 });
  await page.waitForTimeout(500);
  await twice(page, tb, r3.nth(n - 3), "환산 총점 점수 1280", first, conv, true);
  await shot(page, "3_종합성적_1280");
  await page.goto(`/#/${S.wsA}/mock/${S.ex[1]}/rank`);
  await expect(page.getByRole("table", { name: "순위별 정리" })).toBeVisible();
  await page.goto(`/#/${S.wsA}/mock/${S.ex[1]}/total`);
  await expect.poll(() => order(tb), "다른 화면에 갔다 옴").toBe(want(first, conv, true));
  await page.reload();
  await expect.poll(() => order(tb), "새로 고침").toBe(first);
});

test("종합성적: 다른 시험으로 옮기면 정렬이 칸 차례가 아니라 같은 영역을 따라감 · 그 영역이 없으면 처음 차례", async ({ page }) => {
  let tb = await go(page, `${S.ex[1]}/total`, "종합성적", 6);
  const r3 = () => tb.locator("thead tr.r3 th");
  const move = async (id: number) => { await page.goto(`/#/${S.wsA}/mock/${id}/total`); tb = page.getByRole("table", { name: "종합성적", exact: true }); await expect(tb.locator("thead")).toContainText(id === S.ex[2] ? "조합" : "기하"); };
  await r3().nth(0).click(); // 대수 점수
  await expect(r3().nth(0)).toHaveAttribute("aria-sort", "descending");
  await move(S.ex[2]);
  await expect(r3().nth(3), "셋째 시험의 대수 = 둘째 영역").toHaveAttribute("aria-sort", "descending");
  await expect(r3().nth(0), "첫 칸(조합)을 따라가지 않음").toHaveAttribute("aria-sort", "none");
  await move(S.ex[1]);
  await r3().nth(3).click(); // 기하 점수: 셋째 시험에는 없음
  await move(S.ex[2]);
  await expect(tb.locator(".sort-ar")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "처음 차례로" })).toHaveCount(0);
});

test("순위별 정리: 정렬 셈을 같이 쓴 뒤에도 점수 · 석차 · 상위 % 가 전과 같이 정렬 · 너비 그대로", async ({ page }) => {
  const tb = await go(page, `${S.ex[1]}/rank`, "순위별 정리", 6), first = await order(tb), r2 = tb.locator("thead tr.r2 th"), math = of((k) => k[3][0]);
  await twice(page, tb, r2.nth(0), "수학 점수", first, math, true);
  await twice(page, tb, r2.nth(1), "수학 석차", first, of((k) => (k[3][0] == null ? null : -k[3][0])), false);
  await page.getByRole("button", { name: "석차순으로" }).click();
  await expect.poll(() => order(tb)).toBe(first);
});

test("두 시험 합산 · 비교: 합계 · 앞 시험보다 · 커트라인 차이 · 한쪽 과목 · 이름으로 정렬 · 빈 값은 맨 아래 · 너비 그대로 · 엑셀도 그 차례", async ({ page }) => {
  const tb = await go(page, `${S.ex[1]}/total?w=sum`, "두 시험 합산 · 비교", 5), first = await order(tb); // 마는 앞 시험을 안 봄
  await shot(page, "4_두시험_처음");
  const cv = (g: Got) => (g[0] ?? 0) * 1.2 + (g[1] ?? 0) * 2 / 3, ok = (f: (k: (typeof KIDS)[number]) => number | null) => of((k) => (k[0] === "마" ? null : f(k)));
  const sum = ok((k) => Math.round((cv(k[2]) + cv(k[3])) * 1e6)), diff = ok((k) => Math.round((cv(k[3]) - cv(k[2])) * 1e6));
  const r2 = tb.locator("thead tr.r2 th"), top = tb.locator("thead tr").first();
  await r2.nth(7).click();
  await shot(page, "5_두시험_앞시험보다");
  await prPhoto(page, 849, "pair-sorted");
  await prPhoto(page, 849, "pair-sorted-1280", 1280);
  await page.getByRole("button", { name: "석차순으로" }).click();
  await expect.poll(() => order(tb), "석차순으로").toBe(first);
  await twice(page, tb, r2.nth(3), "뒤 시험 수학 환산(안 본 학생은 맨 아래)", first, ok((k) => k[3][0]), true);
  await twice(page, tb, r2.nth(6), "합계", first, sum, true);
  await twice(page, tb, r2.nth(7), "앞 시험보다", first, diff, true);
  await twice(page, tb, r2.nth(8), "가상 컷", first, sum, true);
  await twice(page, tb, top.getByRole("columnheader", { name: "이름" }), "이름", first, ok((k) => nameV[k[0]]), false);
  await twice(page, tb, top.getByRole("columnheader", { name: "학년" }), "학년", first, ok((k) => gradeV[k[0]]), false);
  const now = await order(tb), x = await excel(page);
  expect(x.map((r) => /가상정렬(.)/.exec(r[1])?.[1]).join(""), "엑셀 차례").toBe(now);
  await twice(page, tb, top.getByRole("columnheader", { name: "합계 석차" }), "합계 석차", first, ok((k) => -sum[k[0]]!), false);
  await page.setViewportSize({ width: 1280, height: 897 });
  await page.waitForTimeout(500);
  await twice(page, tb, r2.nth(7), "앞 시험보다 1280", first, diff, true);
  await shot(page, "6_두시험_1280");
});
