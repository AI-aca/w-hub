// 위쪽 띠(.top)·카드 머리(.ch) — 좁은 화면(390px)에서 로고·작업 공간 단추·사용자 이름이 한 줄에 들어가고 띠 밖으로 넘치지 않는지,
// 메뉴를 옆으로 밀 수 있다는 표시(끝 흐림)가 보이는지, 넓은 화면(1360px)은 그대로인지(품질 3차). 560px 아래는 메뉴가 둘째 줄로 내려가 밀지 않아도 다 보이는지(남은 화면 일).
// 영역 5개(메뉴 순서대로) × 1360·700·390 사진과 측정값, 모든 영역을 켠 메뉴 8개 × 360~1360(검수 F9O3). 자료는 시험 DB 의 지어낸 자료. 사진은 SHOTS_DIR(없으면 test-results/shots) 아래 top_narrow/.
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
    const me = document.querySelector(".top .me button"), menu = document.querySelector(".top .menu .mlist") as HTMLElement; // 밀리는 메뉴 줄(관리는 그 밖 오른쪽 끝)
    const line = (el: Element | null) => (el ? Math.round(r(el)!.height) : 0);
    const kids = [...top.children].map((c) => r(c)!);
    const ch = document.querySelector(".content .card .ch");
    return {
      top_h: Math.round(r(top)!.height),
      logo_h: line(logo), ws_h: line(ws), me_h: line(me),
      // 띠 밖으로 넘친 것: 띠 아래로 내려가거나 화면 오른쪽 밖
      out: kids.filter((k) => k.bottom > r(top)!.bottom + 1 || k.right > innerWidth + 1).length,
      menu_scroll: menu.scrollWidth > menu.clientWidth + 1,
      // 끝 흐림이 실제로 보이는지: 밀기 그림을 쓰는 브라우저는 흐림 넓이(--mfl·--mfr)가 0 이 아닐 때만(넘치지 않으면 0 — 검수 F9O3), 못 쓰면 흐림 그림이 있으면
      menu_fade: (() => {
        const s = getComputedStyle(menu);
        if (s.maskImage === "none" && s.webkitMaskImage === "none") return false;
        if (!CSS.supports("animation-timeline", "scroll()")) return true;
        return ["--mfl", "--mfr"].some((p) => s.getPropertyValue(p).trim() !== "0px");
      })(),
      // 밀지 않으면 안 보이는 메뉴(메뉴 칸 밖으로 나간 것) — 남은 화면 일: 390 에서 '입시·관리'가 숨어 있던 것
      menu_hidden: [...menu.querySelectorAll("a")].filter((a) => (a as HTMLElement).offsetParent !== null).filter((a) => { const b = r(a)!, m = r(menu)!; return b.right > m.right + 1 || b.left < m.left - 1; }).map((a) => a.textContent),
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
  // 입시는 위 띠에서 네 메뉴(생기부·자소서·면접·지원·합격)를 한 상자로 묶어 보인다. 767 아래도 접지 않고 같은 상자(원장님 12-19 '입시 안눌렀으면' — 메뉴 줄은 옆으로 밀어 봄, 항목 117 공용 틀)
  const names = await page.locator(".top .menu a:visible").allTextContents();
  expect(names.length).toBe(8);
  const rows: Record<string, unknown>[] = [];
  // 넓은 화면 한 바퀴, 그다음 좁은 화면 한 바퀴(크기를 오가면 왼쪽 메뉴가 접히고 펴지는 중에 찍히므로)
  for (const w of [1360, 700, 390]) {
    await page.setViewportSize({ width: w, height: w === 390 ? 844 : 860 });
    await page.waitForTimeout(250);
    const here = await page.locator(".top .menu a:visible").allTextContents();
    expect(here.length, `${w}: 보이는 메뉴 수`).toBe(8);
    for (const [i, name] of here.entries()) {
      await page.locator(".top .menu a:visible").nth(i).click();
      await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
      await expect(page.getByText("불러오는 중")).toHaveCount(0, { timeout: 15_000 });
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(400);
      await expect(page.getByText("불러오는 중")).toHaveCount(0, { timeout: 15_000 });
      await page.mouse.move(1, 1);
      const m = await measure(page);
      rows.push({ area: name, w, ...m });
      await page.screenshot({ path: `${OUT}/${TAG}_${i + 1}_${name.replace(/[·\s]/g, "")}_${w}.png` });
      if (w === 700) {
        expect.soft(m.menu_hidden, `${name} ${w}: 메뉴가 밀지 않아도 모두 보임`).toEqual([]);
      }
      if (w !== 1360) expect.soft(m.body_gap, `${name} ${w}: 본문이 띠 바로 아래에서 시작`).toBe(0);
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
  const menu = page.locator(".top .menu"); // 767 아래는 메뉴 칸 전체가 한 줄로 밀리고 끝 흐림도 메뉴 칸에(총괄 12-19 M1 — frame.css)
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

// 위쪽 메뉴는 7개(홈·학생·모의고사·내신·실전특강·입시·관리, docs/화면_기준.md 1-2). 검수 F9O3(중간 3): 영역을 모두 켜 메뉴가 8개면 768~950px 에서 로고·작업 공간·'원장'이 두 줄로 꺾이고 '일정·관리'가 흐림 없이 잘렸다(메뉴 5개만 보는 위 시험은 못 잡음).
// 넓이마다: 로고·작업 공간·사용자 한 줄 · 띠 밖으로 넘침 없음 · 화면 옆 밀림 없음 · 본문이 띠 바로 아래 · 메뉴가 숨으면 반드시 끝 흐림 ·
// 561px 이상(둘째 줄 메뉴 561~767 · 한 줄 768 이상)은 8개 모두 밀지 않아도 보임 · 1100 이상은 로고 글자·사용자 이름까지 그대로(56px).
// 검수 J6n9: 560 은 다 보이는데 600 은 2개가 숨던 역전(중간 6) · 680 에서 다 보이는데 끝이 흐리던 것(중간 6) — 둘째 줄 기준을 767 로.
test("위쪽 띠: 메뉴 7개(모든 영역 켬) × 360~1360 — 한 줄·넘침 없음, 숨은 메뉴는 끝 흐림, 561 이상은 7개 다 보임", async ({ page }) => {
  test.setTimeout(120_000);
  mkdirSync(OUT, { recursive: true });
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz'`); // 시험 DB 만. 끝에 처음 상태로 되돌림
  await prepare(page);
  await page.setViewportSize({ width: 1360, height: 860 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/students");
  // 메뉴 7개 = 홈·학생·모의고사·내신·실전특강·입시(넓으면 네 메뉴 상자, 767 아래는 한 칸)·관리
  await expect(page.locator(".top .menu a:visible")).toHaveCount(10, { timeout: 15_000 });
  const rows: Record<string, unknown>[] = [];
  for (const w of [1360, 1100, 1099, 1024, 950, 900, 800, 768, 767, 700, 680, 600, 561, 560, 390, 360]) {
    await page.setViewportSize({ width: w, height: 800 });
    await page.waitForTimeout(250);
    await page.mouse.move(1, 1);
    const m = await measure(page);
    rows.push({ menus: 7, w, ...m });
    if ([1360, 1024, 900, 768, 360].includes(w)) await page.screenshot({ path: `${OUT}/${TAG}_menu8_${w}.png` });
    expect.soft([m.logo_h, m.ws_h, m.me_h].every((h) => h <= 40), `메뉴 7개 ${w}: 로고·작업 공간·사용자가 한 줄(${JSON.stringify(m)})`).toBe(true);
    expect.soft([m.out, m.page_wide, m.body_gap], `메뉴 7개 ${w}: 띠 밖 넘침·화면 옆 밀림 없음, 본문이 띠 바로 아래`).toEqual([0, false, 0]);
    if (m.menu_hidden.length || m.menu_scroll) expect.soft(m.menu_fade, `메뉴 7개 ${w}: 숨은 메뉴(${m.menu_hidden})가 있거나 밀 수 있으면 끝이 흐림`).toBe(true);
    else expect.soft(m.menu_fade, `메뉴 7개 ${w}: 밀 것이 없으면 흐림 없음`).toBe(false);
    if (w >= 561) expect.soft([m.menu_hidden, m.menu_scroll], `메뉴 7개 ${w}: 밀지 않아도 모두 보임 · 밀 것이 없음(끝 흐림 없음)`).toEqual([[], false]);
    if (w >= 1100) {
      const full = await page.evaluate(() => [".top .logo", ".top .me button"].map((s) => getComputedStyle(document.querySelector(s)!).fontSize !== "0px"));
      expect.soft([m.top_h, ...full], `메뉴 7개 ${w}: 줄이지 않은 띠(56px, 로고 글자·사용자 이름 보임)`).toEqual([56, true, true]);
    }
  }
  writeFileSync(`${OUT}/${TAG}_menu8_measure.json`, JSON.stringify(rows, null, 1));
});

// 검수 J6n9 높음 1: 줄인 띠(1099 이하)에서 '사용자 동그라미만' 규칙이 내 계정 창 안의 [로그아웃]까지 글자 0·높이 0 으로 만들었다.
// 중간 3: 둘째 줄 띠(92px)에서 알림(토스트)이 68px 에 떠 메뉴 줄을 덮었다. 넓이마다 내 계정 창을 열어 [로그아웃]을 실제로 누를 수 있는지·이름이 보이는지,
// 알림이 띠 아래에 뜨는지 본다.
test("내 계정 창 [로그아웃]·알림 위치: 360~1360 모든 넓이에서 로그아웃을 누를 수 있고, 알림은 띠(메뉴 줄)를 덮지 않음", async ({ page }) => {
  test.setTimeout(120_000);
  await prepare(page);
  await page.setViewportSize({ width: 1360, height: 860 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/students");
  for (const w of [1360, 1280, 1100, 1099, 1024, 768, 767, 600, 560, 390, 360]) {
    await page.setViewportSize({ width: w, height: 800 });
    await page.waitForTimeout(200);
    await page.getByRole("button", { name: "내 계정" }).click();
    const out = page.locator(".top .me .pop").getByRole("button", { name: "로그아웃" });
    await expect(out, `${w}: 로그아웃 보임`).toBeVisible();
    const box = (await out.boundingBox())!;
    expect.soft([box.height >= 32, box.width >= 120, box.x >= 0, box.x + box.width <= w], `${w}: 로그아웃 단추 크기·화면 안(${JSON.stringify(box)})`).toEqual([true, true, true, true]);
    await expect.soft(page.locator(".top .me .pop"), `${w}: 내 계정 창에 이름`).toContainText("원장");
    if (w === 390) await page.screenshot({ path: `${OUT}/${TAG}_mepop_${w}.png` });
    await page.getByRole("button", { name: "내 계정" }).click(); // 닫기
    await expect(page.locator(".top .me .pop")).toHaveCount(0);
    // 알림: 띠 바로 아래에 뜬다(띠·메뉴 줄을 덮지 않음)
    const t = await page.evaluate(() => {
      const box = document.getElementById("toasts")!, el = document.createElement("div");
      el.className = "toast ok"; el.textContent = "저장했습니다."; box.appendChild(el);
      const r = [el.getBoundingClientRect().top, document.querySelector(".top")!.getBoundingClientRect().bottom];
      el.remove();
      return r;
    });
    expect.soft(t[0], `${w}: 알림(${t[0]})이 띠 아래(${t[1]})`).toBeGreaterThanOrEqual(t[1]);
  }
  // 실제로 눌러 로그아웃까지(1024: 고치기 전에는 단추 높이가 0 이라 못 누름)
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.getByRole("button", { name: "내 계정" }).click();
  await page.locator(".top .me .pop").getByRole("button", { name: "로그아웃" }).click();
  await expect(page.getByRole("button", { name: "Google 계정으로 로그인" })).toBeVisible();
});

test("끝: 시험 DB 영역 다시 처음 상태로", () => {
  resetDb();
});
