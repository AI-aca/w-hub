// '답이 오기 전에 다음 일을 함' 화면 시험이 같이 쓰는 도움 함수: 고른 요청 하나의 답을 붙들어 두었다가 나중에 보낸다.
import type { Page, Route } from "@playwright/test";
import type { J } from "./click_audit_seed";
import { API } from "./urls";

export interface Held {
  /** 붙든 요청의 답을 서버에서 받아 둔 때(그 뒤에 한 저장은 이 답에 없다) */
  ready: Promise<void>;
  /** 붙든 답을 화면에 보내고, 화면이 그것을 다 쓸 때까지 */
  late: () => Promise<void>;
}
/** action 가운데 n 번째(1부터) 요청의 답을 붙든다. 나머지는 그대로 지나간다 */
export async function hold(page: Page, action: string, n = 1): Promise<Held> {
  let free = () => {}, got = () => {}, sent = () => {}, seen = 0;
  const go = new Promise<void>((ok) => { free = ok; }), ready = new Promise<void>((ok) => { got = ok; }), done = new Promise<void>((ok) => { sent = ok; });
  await page.route(API, async (r: Route) => {
    const b = JSON.parse(r.request().postData() || "{}") as J;
    if (b.action !== action || ++seen !== n) return r.fallback();
    const x = await r.fetch();
    got(); await go;
    await r.fulfill({ response: x }); sent();
  });
  return { ready, late: async () => { free(); await done; await page.waitForTimeout(400); } };
}
