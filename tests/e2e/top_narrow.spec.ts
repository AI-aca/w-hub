// 위쪽 띠(.top)·카드 머리(.ch) — 좁은 화면(390px)에서 로고·작업 공간 단추·사용자 이름이 한 줄에 들어가고 띠 밖으로 넘치지 않는지,
// 메뉴를 옆으로 밀 수 있다는 표시(끝 흐림)가 보이는지, 넓은 화면(1360px)은 그대로인지(품질 3차). 560px 아래는 메뉴가 둘째 줄로 내려가 밀지 않아도 다 보이는지(남은 화면 일).
// 영역 5개(메뉴 순서대로) × 1360·700·390 사진과 측정값. 자료는 시험 DB 의 지어낸 자료. 사진은 SHOTS_DIR(없으면 test-results/shots) 아래 top_narrow/.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/top_narrow`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const TAG = process.env.TOP_SHOT_TAG ?? "now";

/** 위쪽 띠·카드 머리 측정(px) */
async function measure(page: Page) {
  return await page.evaluate(() => {
    const r = (el: Element | null) => (el ? el.getBoundingClientRect() : null);
    const top = document.querySelector(".top")!, logo = document.querySelector(".top .logo"), ws = document.querySelector(".top .ws-switch, .top .chip");
    const me = document.querySelector(".top .me button"), menu = document.querySelector(".top .menu") as HTMLElement;
    const line = (el: Element | null) => (el ? Math.round(r(el)!.height) : 0);
    const kids = [...top.children].map((c) => r(c)!);
    const ch = document.querySelector(".content .card .ch");
    return {
      top_h: Math.round(r(top)!.height),
      logo_h: line(logo), ws_h: line(ws), me_h: line(me),
      // 띠 밖으로 넘친 것: 띠 아래로 내려가거나 화면 오른쪽 밖
      out: kids.filter((k) => k.bottom > r(top)!.bottom + 1 || k.right > innerWidth + 1).length,
      menu_scroll: menu.scrollWidth > menu.clientWidth + 1,
      menu_fade: getComputedStyle(menu).maskImage !== "none" || getComputedStyle(menu).webkitMaskImage !== "none",
      // 밀지 않으면 안 보이는 메뉴(메뉴 칸 밖으로 나간 것) — 남은 화면 일: 390 에서 '입시·관리'가 숨어 있던 것
      menu_hidden: [...menu.querySelectorAll("a")].filter((a) => { const b = r(a)!, m = r(menu)!; return b.right > m.right + 1 || b.left < m.left - 1; }).map((a) => a.textContent),
      // 몸통이 띠 바로 아래에서 시작(띠가 두 줄이 되어도 본문을 가리지 않음)
      body_gap: Math.round(r(document.querySelector(".body"))!.top - r(top)!.bottom),
      page_wide: document.documentElement.scrollWidth > innerWidth + 1,
      ch_h: line(ch),
      // 카드 머리 제목 중 가장 높은 것(한 줄이면 약 20px, 세로로 쌓이면 훨씬 큼)
      ch_title_max: Math.max(0, ...[...document.querySelectorAll(".ch > h2, .ch > h3")].map(line)),
    };
  });
}

test("위쪽 띠: 영역 5개 × 1360·700·390 — 메뉴가 밀지 않아도 다 보임 · 한 줄 · 띠 밖으로 넘치지 않음 · 메뉴를 밀 수 있으면 끝이 흐림 · 1360 은 그대로", async ({ page }) => {
  test.setTimeout(120_000);
  mkdirSync(OUT, { recursive: true });
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`); // 입시 영역 켜기(시험 DB 만)
  await prepare(page);
  await page.setViewportSize({ width: 1360, height: 860 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  const names = await page.locator(".top .menu a").allTextContents();
  expect(names.length).toBe(5);
  const rows: Record<string, unknown>[] = [];
  // 넓은 화면 한 바퀴, 그다음 좁은 화면 한 바퀴(크기를 오가면 왼쪽 메뉴가 접히고 펴지는 중에 찍히므로)
  for (const w of [1360, 700, 390]) {
    await page.setViewportSize({ width: w, height: w === 390 ? 844 : 860 });
    for (const [i, name] of names.entries()) {
      await page.locator(".top .menu a").nth(i).click();
      await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
      await expect(page.getByText("불러오는 중")).toHaveCount(0, { timeout: 15_000 });
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(400);
      await expect(page.getByText("불러오는 중")).toHaveCount(0, { timeout: 15_000 });
      await page.mouse.move(1, 1);
      const m = await measure(page);
      rows.push({ area: name, w, ...m });
      await page.screenshot({ path: `${OUT}/${TAG}_${i + 1}_${name.replace(/[·\s]/g, "")}_${w}.png` });
      if (w !== 1360) {
        expect.soft(m.menu_hidden, `${name} ${w}: 메뉴 5개가 밀지 않아도 모두 보임`).toEqual([]);
        expect.soft(m.body_gap, `${name} ${w}: 본문이 띠 바로 아래에서 시작`).toBe(0);
      }
      if (w === 390) {
        expect.soft([m.logo_h, m.ws_h, m.me_h].every((h) => h <= 40), `${name} 390: 로고·작업 공간·사용자 이름이 한 줄(${JSON.stringify(m)})`).toBe(true);
        expect.soft(m.out, `${name} 390: 띠 밖으로 넘친 것 없음`).toBe(0);
        expect.soft(m.page_wide, `${name} 390: 화면이 옆으로 밀리지 않음`).toBe(false);
        expect.soft(m.ch_title_max, `${name} 390: 카드 제목이 한 줄`).toBeLessThanOrEqual(26);
        if (m.menu_scroll) expect.soft(m.menu_fade, `${name} 390: 메뉴를 밀 수 있으면 끝이 흐림`).toBe(true);
      } else if (w === 1360) {
        expect.soft([m.top_h, m.out, m.menu_scroll, m.menu_fade], `${name} 1360: 그대로`).toEqual([56, 0, false, false]);
      }
    }
  }
  // 390 에서 메뉴를 처음·가운데·끝까지 밀며 흐림(검수 12-08): 처음엔 오른쪽만, 가운데는 양쪽, 끝에선 왼쪽만.
  // 지금 메뉴 5개는 아래 줄에 다 들어가므로, 메뉴가 더 많아 넘칠 때를 흉내 내려고 이 시험에서만 메뉴 글자 칸을 넓힌다.
  await page.addStyleTag({ content: ".top .menu a{padding:0 40px!important}" });
  const menu = page.locator(".top .menu");
  expect(await menu.evaluate((el) => el.scrollWidth > el.clientWidth + 1), "흉내: 메뉴가 넘침").toBe(true);
  const fades: Record<string, string[]> = {};
  for (const [at, x] of [["처음", 0], ["가운데", 0.5], ["끝", 1]] as [string, number][]) {
    await menu.evaluate((el, x) => { el.scrollLeft = (el.scrollWidth - el.clientWidth) * x; }, x);
    await page.waitForTimeout(200);
    fades[at] = await menu.evaluate((el) => ["--mfl", "--mfr"].map((p) => getComputedStyle(el).getPropertyValue(p).trim()));
    await page.screenshot({ path: `${OUT}/${TAG}_menu_${at}_390.png`, clip: { x: 0, y: 0, width: 390, height: 92 } });
  }
  rows.push({ menu_fade_left_right: fades });
  expect.soft(fades, "390 메뉴 흐림: 처음 오른쪽만 · 가운데 양쪽 · 끝 왼쪽만").toEqual({ 처음: ["0px", "26px"], 가운데: ["26px", "26px"], 끝: ["26px", "0px"] });
  writeFileSync(`${OUT}/${TAG}_measure.json`, JSON.stringify(rows, null, 1));
});

test("끝: 시험 DB 입시 영역 다시 끄기", () => {
  sql(`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'admission'`);
});
