// 표 칸 폭 다시 맞춤(shell/layout.ts watchMore · table_fit.ts changedBoxes): 글이 바뀐 표와 새로 생긴 표만 맞춘다.
//   전에는 알림 글 하나만 바뀌어도 보이는 표를 모두 맞춰, 학생이 많은 표 위에 옆 창을 여는 동안 화면이 멎었다. 자료는 모두 가상.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const WS = "weiz";

async function seed(rq: APIRequestContext): Promise<void> {
  const cred = await (await rq.get(`${SIGN}?email=owner@test.kr&name=${encodeURIComponent("원장")}`)).text();
  const post = async (body: J): Promise<J> => (await rq.post(API, { headers: { origin: WEB }, data: body })).json();
  const token = (await post({ action: "login", credential: cred })).token;
  const c = ((await post({ action: "me", token, ws: WS })).centers as J[]).find((x) => x.workspace_id === WS)!.id;
  for (const n of ["맞춤가", "맞춤나", "맞춤다"]) expect((await post({ action: "studentSave", token, ws: WS, name: n, center_id: c, school_name: "가상맞춤중학교" })).ok).not.toBe(false);
}
/** 첫 표 칸들의 양옆 여백(맞춘 결과) */
const pads = (page: Page) => page.locator(".main .tbox").first().evaluate((b) => [...b.querySelectorAll<HTMLElement>("th, td")].map((c) => `${c.style.paddingLeft} ${c.style.paddingRight}`));
/** 한 일 동안 첫 표의 칸 여백이 다시 쓰인 횟수 */
const writes = (page: Page, what: "밖" | "안") => page.evaluate(async (w) => {
  const box = document.querySelector<HTMLElement>(".main .tbox")!;
  let n = 0;
  const see = new MutationObserver((rs) => { n += rs.length; });
  see.observe(box, { attributes: true, attributeFilter: ["style"], subtree: true });
  if (w === "밖") document.querySelector("#toasts")!.append(Object.assign(document.createElement("p"), { textContent: "가상 알림" }));
  else { const t = document.createTreeWalker(box.querySelector("tbody td:nth-child(2)")!, NodeFilter.SHOW_TEXT); let x = t.nextNode() as Text; while (!x.data.trim()) x = t.nextNode() as Text; x.data = `${x.data} 길게 늘인 가상 글`; }
  await new Promise<void>((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok())));
  n += see.takeRecords().length; see.disconnect();
  return n;
}, what);

test("표 밖의 글이 바뀌면 표를 다시 맞추지 않음 · 표 안의 글이 바뀌면 맞추고, 그 결과는 모두 다시 맞춘 것과 같음", async ({ page, request }) => {
  await seed(request);
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr");
  await page.goto(`/#/${WS}/students?k=all`);
  await expect(page.locator(".main .tbox").first()).toContainText("맞춤다");
  await expect(page.locator(".main .loading")).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  const first = await pads(page);
  expect(first.some((p) => p.includes("calc(")), "처음 그린 표는 남는 폭을 나눔").toBe(true);
  expect(await writes(page, "밖"), "알림 글이 바뀔 때").toBe(0);
  expect(await writes(page, "안"), "칸 글이 바뀔 때").toBeGreaterThan(0);
  const after = await pads(page);
  expect(after, "긴 글에 맞춰 칸 사이를 다시 나눔").not.toEqual(first);
  await page.evaluate(() => { document.fonts.dispatchEvent(new Event("loadingdone")); }); // 글꼴이 늦게 온 때 = 보이는 표를 모두 다시 맞춤
  expect(await pads(page)).toEqual(after);
});
