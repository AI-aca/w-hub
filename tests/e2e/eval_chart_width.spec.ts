// 평가 › 학생 자세히의 두 그림(점수 변화 · 과목 점수): 칸이 좁아도 그림을 줄여 보이지 않고 칸 폭으로 그려 글자가 9px 아래로 내려가지 않음(폭 1280 에서 7.1px 이던 것).
//   학생 리포트 종이는 같은 그림 코드를 쓰지만 늘 폭 560 그대로. 자료는 모두 지어낸 가상 자료.
import { expect, test, type Page } from "@playwright/test";
import { call, type J, OWNER, seedBase, seedNormal } from "./click_audit_seed";
import { shooter } from "./daily_kit";
import { loginAs, prepare, resetDb } from "./fixtures";

const S: J = {}, shot = shooter("eval_chart_width"), BOX = ".two svg[role=img]";
test.describe.configure({ mode: "serial", timeout: 120_000 });

test("준비: 실전특강 한 학기 · 모의고사 세 회", async ({ request }) => {
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me));
  S.cls = (await call(request, owner, "classMeta", {}, S.wsA)).classes[0].id;
});

/** 그림마다: 그린 폭 · 보이는 가장 작은 글자(px) · 그림 밖으로 나간 글자 · 서로 겹친 글자 */
const read = (page: Page) => page.locator(BOX).evaluateAll((svgs) => svgs.map((s) => {
  const b = s.getBoundingClientRect(), vb = (s as SVGSVGElement).viewBox.baseVal, k = b.width / vb.width;
  const t = [...s.querySelectorAll("text")].filter((x) => x.textContent?.trim()).map((x) => { const r = x.getBoundingClientRect(), c = r.height * 0.2; return { s: x.textContent!.trim(), px: Number(x.getAttribute("font-size")) * k, l: r.left, r: r.right, t: r.top + c, b: r.bottom - c }; });
  return { w: vb.width, box: Math.round(b.width), min: Math.round(Math.min(...t.map((x) => x.px)) * 10) / 10,
    out: t.filter((x) => x.l < b.left - 1 || x.r > b.right + 1).map((x) => x.s),
    hit: t.flatMap((a, i) => t.slice(i + 1).filter((c) => a.l < c.r - 1 && c.l < a.r - 1 && a.t < c.b - 1 && c.t < a.b - 1).map((c) => `${a.s} ↔ ${c.s}`)) };
}));

test("학생 자세히의 두 그림: 폭 1707 · 1280 · 390 에서 글자 9px 이상 · 잘리거나 겹친 글자 없음 · 창 폭을 바꾸면 새로 그림", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  await page.goto(`/#/${S.wsA}/class/${S.term}/dash/${S.cls}/${S.ids[0]}`);
  await expect(page.locator(BOX)).toHaveCount(2, { timeout: 45_000 });
  for (const [w, h] of [[1707, 897], [1280, 800], [390, 844], [1280, 800]]) {
    await page.setViewportSize({ width: w, height: h });
    await expect.poll(async () => (await read(page)).every((x) => Math.abs(x.w - Math.min(560, x.box)) <= 1), { message: `${w}: 칸 폭으로 그림` }).toBe(true);
    const got = await read(page);
    console.log(w, JSON.stringify(got));
    for (const g of got) { expect.soft(g.min, `${w} 가장 작은 글자`).toBeGreaterThanOrEqual(9); expect.soft(g.out, `${w} 그림 밖`).toEqual([]); expect.soft(g.hit, `${w} 겹침`).toEqual([]); }
    await page.locator(BOX).first().scrollIntoViewIfNeeded();
    await shot(page, `평가자세히_${w}`);
  }
});
