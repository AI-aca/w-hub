// 창 폭이나 브라우저 확대를 바꿔도 표의 오른쪽 끝 칸까지 볼 수 있다. 전에는 넓은 창에서 표가 다 들어가 옆 굴림을 끈 뒤(row_stop.ts), 창이 1600 아래로 줄어 표가 다시 펴져도(table_fit.ts) 굴림이 꺼진 채 남아
//   오른쪽 칸을 볼 길이 없었다. 옆으로 밀리는 넓은 표(.tbox-wide)가 있는 모의고사 세 화면. 자료는 모두 지어낸 가상 자료. 사진은 SHOTS_DIR 아래 side_roll/.
import { execFileSync } from "node:child_process";
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";

const expect = base.configure({ timeout: 25_000 }), OPEN = { timeout: 60_000 };
test.describe.configure({ timeout: 150_000 });

test.use({ viewport: { width: 1707, height: 760 }, actionTimeout: 20_000 });
const S: J = {}, OWNER = "owner@test.kr", shot = shooter("side_roll");
const testSql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (a: string, b: J = {}): Promise<J> => apiCall(S.rq, a, b, S.T, "weiz");

test.beforeAll(async () => {
  test.setTimeout(150_000);
  resetDb();
  testSql("update core.workspace_areas set ready = true where area = 'scores_mock'");
  S.rq = await rqNew.newContext();
  S.T = await token(S.rq, OWNER, "원장");
  const ids: string[] = [];
  for (const n of ["가상굴림하나", "가상굴림두리", "가상굴림세리"]) ids.push((await call("studentSave", { name: n, school_name: "가상중학교" })).id);
  for (const round of [1, 2]) {
    const id = S.e = (await call("mockCreate", { school_year: 2031, round, title: `가상 모의고사 ${round}` })).id;
    let g = await call("mockGet", { id });
    const items = (s: "math" | "sci") => (g.exam.areas[s] as string[]).map((area, i) => ({ id: null, no: String(i + 1), area, max: 100 }));
    await call("mockConfigSave", { id, ver: g.exam.ver, revs: g.exam.revs, school_year: 2031, round, title: g.exam.title, date: "", conv: { math: "1", sci: "1" }, memo: "", areas: g.exam.areas, in_mock_total: true, class_session_id: null,
      items: { math: items("math"), sci: items("sci") }, cutoffs: [{ name: "가상 커트라인", math: 50 + round, sci: 50, grp: null }] }); // 커트라인 = 컷 대비 칸이 생겨 표가 넓어짐
    await call("mockTakerAdd", { id, student_ids: ids });
    g = await call("mockGet", { id });
    await call("mockPaste", { id, cells: (g.takers as J[]).flatMap((t, k) => [...g.items.math, ...g.items.sci].map((x: J, i) => ({ attempt_id: t.id, item_id: x.id, value: 90 - k * 7 - i * round, from: null }))) });
  }
});
test.afterAll(async () => { await S.rq?.dispose(); });

/** 창 높이: 순위별 정리는 표 위가 짧아 더 낮은 창에서만 높이가 풀린다 */
const TABLES = [["두 시험 합산 · 비교", "total?w=sum", 760], ["종합성적", "total", 760], ["순위별 정리", "rank", 560]] as const;
const boxOf = (page: Page, name: string) => page.locator(".gridwrap", { has: page.locator(`table[aria-label="${name}"]`) });
/** 끝까지 밀어 마지막 칸의 오른쪽 끝이 상자 안에 오는가. 다 들어가는 표는 옆 굴림이 꺼져 있어야 한다(켜져 있으면 본문을 내릴 때 머리가 위에 붙지 않는다) */
async function reach(page: Page, name: string, what: string): Promise<string> {
  await expect(page.locator(".loading, main.main[aria-busy=true]")).toHaveCount(0, OPEN);
  await expect(boxOf(page, name)).toBeVisible();
  await page.waitForTimeout(700);
  const r = await boxOf(page, name).evaluate((b) => {
    const over = b.scrollWidth - b.clientWidth, more = (b as HTMLElement).dataset.more ?? "";
    b.scrollLeft = b.scrollWidth;
    const row = b.querySelector("table")!.tBodies[0].rows[0], last = row.cells[row.cells.length - 1].getBoundingClientRect().right, end = b.getBoundingClientRect().right;
    const o = { win: innerWidth, over, more, hidden: Math.round(last - end), roll: getComputedStyle(b).overflowX, bound: (b as HTMLElement).style.maxHeight !== "none" };
    b.scrollLeft = 0;
    return o;
  });
  expect(r.hidden, `${name} ${what}: 끝까지 밀어도 안 보이는 폭(표가 상자보다 ${r.over}px 넓음 · 굴림 ${r.roll})`).toBeLessThanOrEqual(1);
  if (r.over > 1) expect(r.more, `${name} ${what}: 오른쪽에 더 있다는 표시`).toBe("r");
  else if (!r.bound) expect(r.roll, `${name} ${what}: 다 들어가는 표는 머리가 본문 위에 붙게 굴림을 끔`).toBe("clip");
  return `${what} [${r.win}] +${r.over} ${r.roll}`;
}

for (const [name, path, H] of TABLES) {
  test(`${name}: 창 폭을 바꿔도 오른쪽 끝 칸까지 볼 수 있음`, async ({ page }) => {
    await page.setViewportSize({ width: 1707, height: H });
    await openAs(page, OWNER, `/#/weiz/mock/${S.e}/${path}`, 60_000);
    const seen = [await reach(page, name, "처음 1707")];
    for (const w of [1590, 1500]) { // 사진을 먼저 남기고 잰다
      await page.setViewportSize({ width: w, height: H });
      await page.waitForTimeout(700);
      await boxOf(page, name).evaluate((b) => { b.scrollLeft = b.scrollWidth; });
      await shot(page, `${name.replace(/ /g, "_")}_${w}_끝까지_민_모습`);
      await boxOf(page, name).evaluate((b) => { b.scrollLeft = 0; });
      seen.push(await reach(page, name, `1707 → ${w}`));
      await page.setViewportSize({ width: 1707, height: H });
      seen.push(await reach(page, name, `${w} → 1707`));
    }
    for (const w of [1366, 1590, 1280, 1552]) { await page.setViewportSize({ width: w, height: H }); seen.push(await reach(page, name, `이어서 ${w}`)); }
    test.info().annotations.push({ type: "넓은 폭", description: seen.join(" · ") });
  });

  test(`${name}: 처음부터 좁은 창 · 브라우저 확대를 바꿈`, async ({ page }) => {
    await page.setViewportSize({ width: 1590, height: H });
    await openAs(page, OWNER, `/#/weiz/mock/${S.e}/${path}`, 60_000);
    for (const w of [1590, 1500, 1366, 1280]) { await page.setViewportSize({ width: w, height: H }); await page.reload(); await reach(page, name, `처음부터 ${w}`); }
    // 확대 = 화면 폭(CSS px)이 줄고 배율이 커짐. 폭 2560 화면: 150% = 1707 · 175% = 1463 · 200% = 1280 · 160% 남짓 = 1590
    const seen: string[] = [], cdp = await page.context().newCDPSession(page);
    const zoom = (z: number) => cdp.send("Emulation.setDeviceMetricsOverride", { width: Math.round(2560 / z), height: H, deviceScaleFactor: z, mobile: false });
    for (const z of [1.5, 1.65, 1.5, 1.75, 1.5, 2, 1.61]) { await zoom(z); seen.push(await reach(page, name, `확대 ${Math.round(z * 100)}%`)); }
    test.info().annotations.push({ type: "넓은 폭", description: seen.join(" · ") });
  });
}
