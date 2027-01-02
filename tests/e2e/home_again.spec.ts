// 홈이 떠 있을 때 위 띠의 [홈]을 다시 누르면 수를 다시 읽는다(주소가 그대로라 아무 일도 없던 것 2027-01-01). 읽는 동안에는 앞 수가 그대로 보인다. 두 작업공간에서 돈다. 자료는 모두 가상
import { mkdirSync } from "node:fs";
import { type APIRequestContext, expect, type Page, type Route, test } from "@playwright/test";
import { call, type J, OWNER, seedBase } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API } from "./urls";

test.beforeEach(resetDb);
test.describe.configure({ timeout: 120_000 });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/home_again`;

for (const WS of ["weiz", "yonsei"]) test.describe(`작업공간 ${WS === "weiz" ? "A" : "B"}`, () => {
  /** 센터 둘에 학생 하나씩 넣고 홈을 연다 */
  async function open(page: Page, request: APIRequestContext) {
    const { owner, me } = await seedBase(request), of = (x: J) => (x.centers as J[]).filter((c) => c.workspace_id === WS);
    if (of(me).length < 2) await call(request, owner, "centerSave", { name: "가상둘째센터", sort: 90, active: true }, WS); // 작업공간 B 는 센터가 하나 — 고를 것을 하나 더
    const [c1, c2] = of(await call(request, owner, "me"));
    const add = (name: string, c: J) => call(request, owner, "studentSave", { name, center_id: c.id, school_name: "가상중" }, WS);
    await add("가상하나", c1); await add("가상둘", c2);
    await prepare(page); await page.goto("/"); await loginAs(page, OWNER.email, OWNER.name); await page.goto(`/#/${WS}/home`);
    const n = page.locator(".roster .pg-v b"), top = page.locator("header.top");
    await expect(n).toHaveText("2", { timeout: 60_000 });
    return { add, c1, n, top };
  }

  test("홈에서 [홈]을 다시 누름: 앞 수를 둔 채 한 번만 다시 읽어 새 수로", async ({ page, request }) => {
    const { add, c1, n, top } = await open(page, request);
    await add("가상셋", c1);
    // 답을 붙들어 둔 동안: 앞 수가 그대로 보이고 '불러오는 중'으로 비지 않음
    let asked = 0, free = () => {};
    const held = new Promise<void>((f) => { free = f; });
    await page.route(API, async (r: Route) => { if ((r.request().postDataJSON() as J | null)?.action === "homeData") { asked++; await held; } return r.fallback(); });
    await top.getByRole("link", { name: "홈", exact: true }).click();
    await expect.poll(() => asked).toBe(1);
    await expect(n).toHaveText("2");
    await expect(page.locator(".main .loading")).toHaveCount(0);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width: 1707, height: 897 }); await page.screenshot({ path: `${OUT}/${WS}_읽는_동안_1707.png` });
    free();
    await expect(n).toHaveText("3");
    expect(asked, "한 번만 다시 읽음").toBe(1);
    for (const [w, h] of [[1707, 897], [1280, 800]]) { await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/${WS}_다시_읽은_뒤_${w}.png` }); }
  });

  test("센터를 고른 채 로고를 누름: 그 센터 것으로 다시 읽고 고른 센터는 그대로", async ({ page, request }) => {
    const { add, c1, n, top } = await open(page, request), pick = page.getByRole("combobox", { name: "센터", exact: true });
    await pick.selectOption(String(c1.id));
    await expect(n).toHaveText("1");
    await add("가상넷", c1);
    const asked = page.waitForRequest((r) => (r.postData() ?? "").includes('"homeData"'), { timeout: 15_000 });
    await top.locator("a.logo").click();
    expect((await asked).postDataJSON().center, "고른 센터로 다시 물음").toBe(Number(c1.id));
    await expect(n).toHaveText("2", { timeout: 30_000 });
    await expect(pick).toHaveValue(String(c1.id));
  });
});
