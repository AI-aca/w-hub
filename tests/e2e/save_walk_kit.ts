// 저장 걷기(영역마다 save_walk_<영역>.spec.ts)가 같이 쓰는 도구. 자료는 모두 지어낸 가상 자료.
//   한 저장 동작마다 세 가지를 본다: 넣기 → 새로 고침 → 그대로 · 두 창에서 같은 것을 고침(늦은 쪽이 말없이 덮지 않음) ·
//   서버 오류(500)·끊김(요청 끊음)을 넣었을 때 거짓 '저장됨'이 없고 쓴 것이 남음.
import { expect, type Browser, type Page } from "@playwright/test";
import { openAs } from "./daily_kit";
import { API } from "./urls";

export type Fail = "500" | "cut";

/** 이름이 actions 중 하나인 서버 동작에 오류를 넣는다. 돌려줌: 막은 동작 이름 목록 · off() = 그만 막기 */
export async function failAction(page: Page, actions: string | string[], how: Fail = "500"): Promise<{ hit: string[]; off: () => void }> {
  const want = new Set(Array.isArray(actions) ? actions : [actions]), hit: string[] = [];
  let on = true;
  await page.route(API, async (r) => {
    const a = /"action":"(\w+)"/.exec(r.request().postData() ?? "")?.[1] ?? "";
    if (!on || !want.has(a)) return r.fallback();
    hit.push(a);
    if (how === "cut") return r.abort("internetdisconnected");
    return r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ ok: false, error: "가상 서버 오류", code: "server" }) });
  });
  return { hit, off: () => { on = false; } };
}

/** 같은 사람(또는 다른 사람)의 두 번째 창 — 새 브라우저 문맥(따로 로그인) */
export async function secondWindow(browser: Browser, email: string, path: string): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 1707, height: 960 }, locale: "ko-KR", timezoneId: "Asia/Seoul" });
  const p = await ctx.newPage();
  await openAs(p, email, path);
  return p;
}

/** 이 동작의 응답을 기다리며 누른다 */
export async function sent(page: Page, action: string, click: () => Promise<void>): Promise<void> {
  await Promise.all([page.waitForResponse((r) => r.url() === API && (r.request().postData() ?? "").includes(`"action":"${action}"`)), click()]);
}

/** 마지막 알림 글 */
export const lastToast = (page: Page) => page.locator("#toasts .toast").last();

/** 거짓 '저장됨'이 없는지: 머리 저장 표시가 있으면 '저장됨'이 아니고, 성공 알림(ok)이 새로 뜨지 않았는지 */
export async function noFalseSaved(page: Page, okText: RegExp): Promise<void> {
  await expect(page.locator("#toasts .toast.ok").filter({ hasText: okText }), "실패했는데 성공 알림이 뜸").toHaveCount(0);
  const st = page.locator(".hsave .savest");
  if (await st.count()) await expect(st, "실패했는데 머리 표시가 '저장됨'").not.toHaveText("저장됨");
}
