// 모의고사 이름이 한도(100자)까지 길어도 제목 옆 이름표와 시험 고르기 칸이 화면 밖으로 넘치지 않는다: … 로 줄고 전체 이름은 title. 짧은 이름은 줄지 않는다(이름표도, 고르기 칸도).
//   자료는 모두 지어낸 가상 자료. 사진은 SHOTS_DIR 아래 long_title/.
import { execFileSync } from "node:child_process";
import { expect as base, request as rqNew, test, type Locator } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";

const expect = base.configure({ timeout: 30_000 });
test.describe.configure({ timeout: 300_000 });
const OWNER = "owner@test.kr", S: J = {}, shot = shooter("long_title");
const LONG = `${"가상긴글".repeat(25).slice(0, 98)}끝!`, SHORT = "가상 짧은 모의";

test.beforeAll(async () => {
  resetDb();
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", "update core.workspace_areas set ready = true where area = 'scores_mock'"], { stdio: "inherit" });
  const rq = await rqNew.newContext(), T = await token(rq, OWNER, "원장");
  S.short = (await apiCall(rq, "mockCreate", { school_year: 2028, round: 1, title: SHORT }, T, "weiz")).id;
  S.long = (await apiCall(rq, "mockCreate", { school_year: 2028, round: 2, title: LONG }, T, "weiz")).id;
  S.only = (await apiCall(rq, "mockCreate", { school_year: 2027, round: 1, title: SHORT }, T, "weiz")).id; // 이 학년도에는 짧은 이름뿐 — 고르기 칸이 긴 이름 덕에 넓어지지 않는다
  await rq.dispose();
});

for (const w of [1707, 1280]) test(`긴 모의고사 이름 ${w}: 이름표 · 시험 고르기가 화면 안 · … · 전체 이름은 title · 단추는 제목 줄 그대로`, async ({ page }) => {
  await page.setViewportSize({ width: w, height: 897 });
  await openAs(page, OWNER, `/#/weiz/mock/${S.long}/settings`, 60_000);
  const chip = page.getByTestId("setup-exam"), sel = page.getByLabel("시험", { exact: true }), log = page.locator("main .head").getByRole("button", { name: "바뀐 내역", exact: true });
  await expect(chip).toContainText(LONG); await expect(sel).toBeVisible(); await expect(log).toBeVisible(); await page.waitForTimeout(400); await shot(page, `설정_긴이름_${w}`);
  const box = () => page.evaluate(() => {
    const r = (q: string) => document.querySelector(q)!.getBoundingClientRect(), t = r("main .head .title"), c = r("[data-testid=setup-exam]"), s = r("select.mk-exam"), head = r("main .head .hrow"), cond = r("main .head .cond"), mid = (x: DOMRect) => x.top + x.height / 2;
    const log = [...document.querySelectorAll<HTMLElement>("main .head .hrow button")].find((b) => b.textContent!.trim() === "바뀐 내역")!.getBoundingClientRect(), e = document.querySelector<HTMLElement>("[data-testid=setup-exam]")!;
    return { chipIn: c.right <= head.right + 1, selIn: s.right <= cond.right + 1, chipRow: Math.abs(mid(c) - mid(t)) < 8, logRow: Math.abs(mid(log) - mid(t)) < 8, cut: e.scrollWidth > e.clientWidth, dots: [e, document.querySelector("select.mk-exam")!].map((x) => getComputedStyle(x).textOverflow) };
  });
  expect.soft(await box()).toEqual({ chipIn: true, selIn: true, chipRow: true, logRow: true, cut: true, dots: ["ellipsis", "ellipsis"] });
  await expect.soft(chip).toHaveAttribute("title", `2028학년도 2차 · ${LONG}`, { timeout: 2_000 });
  await expect.soft(sel).toHaveAttribute("title", `2차 · ${LONG} · 0명`, { timeout: 2_000 });
  await page.goto(`/#/weiz/mock/${S.long}/input`); await expect(sel).toBeVisible(); await expect(page.locator("main .head .title")).toHaveText("성적 입력"); await page.waitForTimeout(400); await shot(page, `입력_긴이름_${w}`);
  expect.soft(await page.evaluate(() => document.querySelector("select.mk-exam")!.getBoundingClientRect().right <= document.querySelector("main .head .cond")!.getBoundingClientRect().right + 1), "성적 입력의 시험 고르기도 화면 안").toBe(true);
  // 짧은 이름은 줄지 않음
  await page.goto(`/#/weiz/mock/${S.short}/settings`); await expect(chip).toHaveText(`2028학년도 1차 · ${SHORT}`); await expect(log).toBeVisible(); await page.waitForTimeout(400); await shot(page, `설정_짧은이름_${w}`);
  const b = await box(); expect.soft({ cut: b.cut, chipRow: b.chipRow, logRow: b.logRow }).toEqual({ cut: false, chipRow: true, logRow: true });
});

/** 고르기 칸의 글이 … 로 줄었나: 보이는 글의 폭이 글 자리보다 넓으면 줄어든 것 */
const cutSel = (sel: Locator): Promise<boolean> => sel.evaluate((e: HTMLSelectElement) => {
  const c = getComputedStyle(e), t = document.createElement("span"), px = (v: string) => Number.parseFloat(v) || 0;
  t.style.cssText = "position:absolute;visibility:hidden;white-space:pre"; t.style.font = c.font; t.style.letterSpacing = c.letterSpacing; t.textContent = e.selectedOptions[0].text;
  document.body.append(t); const need = t.getBoundingClientRect().width; t.remove();
  return need > e.getBoundingClientRect().width - px(c.paddingLeft) - px(c.paddingRight) - px(c.borderLeftWidth) - px(c.borderRightWidth) + 0.1;
});
for (const w of [1707, 1280]) test(`시험 고르기 칸 ${w}: 짧은 이름은 응시 인원까지 다 보이고 긴 이름만 …`, async ({ page }) => {
  await page.setViewportSize({ width: w, height: 897 });
  const sel = page.getByLabel("시험", { exact: true });
  await openAs(page, OWNER, `/#/weiz/mock/${S.only}/settings`, 60_000);
  for (const [tab, name] of [["settings", "설정"], ["input", "입력"], ["total", "종합"]]) {
    await page.goto(`/#/weiz/mock/${S.only}/${tab}`);
    await expect(sel).toHaveAttribute("title", `1차 · ${SHORT} · 0명`); await page.waitForTimeout(400); await shot(page, `고르기_짧은이름_${name}_${w}`);
    expect.soft(await cutSel(sel), `${name}: 짧은 이름은 줄지 않음`).toBe(false);
  }
  await page.goto(`/#/weiz/mock/${S.long}/settings`);
  await expect(sel).toHaveAttribute("title", `2차 · ${LONG} · 0명`); await page.waitForTimeout(400); await shot(page, `고르기_긴이름_${w}`);
  expect.soft(await cutSel(sel), "긴 이름은 … 로 줄어듦").toBe(true);
});
