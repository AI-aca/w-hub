// 누름이 버려지지 않음(web/src/shared/ui/net.ts 의 바쁜 단추 막기) — 항목 117 찾기 시험 '첫 누름이 먹히지 않음'의 까닭 하나.
// 누르고(pointerdown) 떼는(click) 사이에 누름과 상관없는 읽기가 시작하면 net.ts 는 그 읽기를 방금 누른 단추의 것으로 묶는다(1초 안).
// 전에는 그 단추가 '바쁨 · 다시 누름 막기'가 되어 떼는 순간의 첫 click 이 버려졌다. 저장 단추 두 번 누름 막기는 net_state.spec.ts 가 지킨다.
// 자료는 모두 가상(누름 점검과 같은 씨앗 click_audit_seed.ts). 작업공간은 DB 에서 받은 id 로만 쓴다.
import { expect, test, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API } from "./urls";
import { type J, OWNER, seedBase, seedNormal } from "./click_audit_seed";

test.describe.configure({ mode: "serial" });
let N: J = {};
test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  N = await seedNormal(request, owner, me);
});

test("느린 읽기가 끝나며 이어 부른 읽기가 누르는 사이에 시작해도 그 누름(내 계정)이 먹힘", async ({ page }) => {
  await prepare(page);
  // 내신 화면 처음 받기(naesinPick)를 붙잡아 두었다가, 단추를 누른 채로 풀어 준다 → 이어 부르는 읽기(naesinExamList)가 누르는 사이에 시작
  let release!: () => void;
  const gate = new Promise<void>((ok) => { release = ok; });
  let held = false;
  await page.route(API, async (r: Route) => {
    let a = "";
    try { a = String((JSON.parse(r.request().postData() ?? "{}") as J).action ?? ""); } catch { /* 글이 아님 */ }
    if (a === "naesinPick" && !held) { held = true; await gate; }
    await r.fallback();
  });
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  await page.waitForLoadState("networkidle");
  await page.evaluate((x) => { location.hash = x; }, `#/${N.wsA}/naesin`);
  await expect.poll(() => held).toBe(true);
  const me = page.getByRole("button", { name: "내 계정" });
  const b = (await me.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  const chained = page.waitForRequest((q) => (q.postData() ?? "").includes("\"naesinExamList\""));
  release();
  await chained; // 누르고 있는 동안 상관없는 읽기가 시작함(net.ts 는 이 읽기를 누른 단추에 묶는다)
  await page.mouse.up();
  await expect(page.getByRole("button", { name: "로그아웃" })).toBeVisible(); // 첫 누름에 내 계정 창이 열림
});
