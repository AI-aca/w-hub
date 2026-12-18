// 화면 점수표 측정(항목 117): 고른 화면을 폭 1707 · 390 에서 열어 그려진 화면의 계산된 값을 모은다(ui_probe.ts). 점수는 tools/ui-score.mjs 가 매긴다.
//   UI_SCORE_OUT 이 있을 때만 돈다(npm run ui-score 가 넣음). 화면 = UI_SCORE_SCREENS '이름=작업공간열쇠/주소꼬리' 쉼표 목록 · 폭 = UI_SCORE_WIDTHS.
//   가상 자료는 frame_seed(FRAME_SEED · FRAME_ADM)와 같다. 계정 = 원장(가상). UI_SCORE_ONE=1 이면 센터 하나만 맡은 가상 계정.
import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { loginAs, prepare } from "./fixtures";
import { OWNER } from "./click_audit_seed";
import { frameWs, oneCenter } from "./frame_seed";
import { uiProbe } from "./ui_probe";

const OUT = process.env.UI_SCORE_OUT ?? "";
test.skip(!OUT, "UI_SCORE_OUT 이 있을 때만(npm run ui-score)");
test.setTimeout(20 * 60_000);
const WIDTHS = (process.env.UI_SCORE_WIDTHS ?? "1707,390").split(",").map(Number);
const H: Record<number, number> = { 1707: 960, 390: 844, 1920: 1080, 1440: 900 };
const SCREENS = (process.env.UI_SCORE_SCREENS ?? "home=A/home,record=A/record,naesin=A/naesin/input").split(",").map((s) => s.split("="));

test("화면 점수표 측정", async ({ page, request }) => {
  mkdirSync(OUT, { recursive: true });
  const ws = await frameWs(request, OUT);
  const who = process.env.UI_SCORE_ONE ? await oneCenter(request, ws.A as string) : OWNER;
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, who.email, who.name);
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  const raw: Record<string, unknown> = {};
  for (const w of WIDTHS) {
    await page.setViewportSize({ width: w, height: H[w] ?? 900 });
    for (const [name, tail] of SCREENS) {
      const [k, ...rest] = tail.split("/");
      await page.goto(`/#/${ws[k]}/${rest.join("/")}`);
      await expect(page.locator("main.main .loading, main.main[aria-busy=true]")).toHaveCount(0, { timeout: 20_000 }).catch(() => {});
      await page.waitForTimeout(700);
      mkdirSync(`${OUT}/shots`, { recursive: true });
      const shot = `${OUT}/shots/${name}-${w}.png`;
      await page.screenshot({ path: shot });
      const probe = await page.evaluate(uiProbe);
      // 안내류 단추(안내·도움·사용법)가 여는 것: 눌러서 열린 창의 제목(또는 바뀐 주소)을 적고 닫는다 — 글자만 다른 같은 기능을 찾음(B)
      const helps: { zone: string; text: string; opens: string }[] = [];
      const hs = page.locator("header.top :is(a,button), aside.side :is(a,button), main .head :is(a,button)").filter({ hasText: /안내|도움|사용법/ });
      for (let i = 0; i < await hs.count(); i++) {
        const b = hs.nth(i);
        if (!(await b.isVisible())) continue;
        const text = (await b.innerText()).trim(), zone = await b.evaluate((e) => e.closest("header.top") ? "top" : e.closest("aside.side") ? "side" : "head");
        const before = page.url();
        await b.click();
        await page.waitForTimeout(400);
        const dlg = page.locator("dialog[open]").last();
        const opens = await dlg.count() ? (await dlg.locator("h1,h2,h3,.dh,.dt").first().innerText().catch(() => "창")).trim() : page.url() !== before ? page.url() : "";
        helps.push({ zone, text, opens });
        await page.keyboard.press("Escape");
        await page.waitForTimeout(200);
        if (page.url() !== before) { await page.goto(before); await page.waitForTimeout(700); }
      }
      raw[`${name}@${w}`] = { ...probe, helps, shot };
    }
  }
  writeFileSync(`${OUT}/raw.json`, JSON.stringify(raw, null, 1));
});
