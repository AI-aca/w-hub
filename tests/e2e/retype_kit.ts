// 저장이 끝나기 전에 앞 값으로 되돌려 치기 · 다시 고르기(틀129) 시험이 같이 쓰는 도움 함수(retype_saving · repick_saving).
import { expect, type Locator, type Page } from "@playwright/test";
import type { J } from "./daily_kit";
import { API } from "./urls";

/** 저장을 늦추는 두 가지: 3초 늦춤 · 늦추지 않음 */
export const SPEEDS = [[3000, "저장을 3초 늦춤"], [0, "늦추지 않음"]] as const;
export interface Sends { n: number; open: number; at: number; bodies: J[] }
/** 이 동작(들)의 요청을 ms 만큼 늦게 서버로 보낸다. n = 보낸 수 · open = 답을 기다리는 수 */
export async function slow(page: Page, actions: string[], ms: number): Promise<Sends> {
  const h: Sends = { n: 0, open: 0, at: Date.now(), bodies: [] };
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON() as J | null;
    if (!b || !actions.includes(b.action)) return r.fallback();
    h.n++; h.open++; h.at = Date.now(); h.bodies.push(b);
    try {
      if (ms) await new Promise((f) => setTimeout(f, ms));
      await r.fulfill({ response: await r.fetch({ timeout: 60_000 }) });
    } finally { h.open--; h.at = Date.now(); }
  });
  return h;
}
/** 저장이 모두 끝날 때까지(끝난 뒤 1초 동안 새 저장이 없음) 그 칸에 보인 값들을 모은다 */
async function watch(h: Sends, read: () => Promise<string>): Promise<string[]> {
  const seen: string[] = [], end = Date.now() + 60_000;
  while (Date.now() < end && (h.open || !h.n || Date.now() - h.at < 1000)) {
    const v = await read();
    if (seen.at(-1) !== v) seen.push(v);
    await new Promise((f) => setTimeout(f, 40));
  }
  return seen;
}
const put = async (c: Locator, v: string): Promise<void> => {
  if (await c.evaluate((e) => e.tagName === "SELECT")) await c.selectOption(v);
  else { await c.fill(v); await c.press("Tab"); }
};
/** 그 칸을 first 로 고치고, 그 저장이 끝나기 전에 앞 값 back 으로 되돌린다. 되돌린 뒤 끝날 때까지 칸에는 되돌린 값만 보여야 한다. 끝나면 머리 글은 '저장됨' */
export async function retype(page: Page, c: Locator, first: string, back: string, h: Sends): Promise<void> {
  await expect(c).toHaveValue(back);
  await put(c, first);
  await expect(c, "보내는 동안에도 친 값이 보임").toHaveValue(first);
  await put(c, back);
  const seen = await watch(h, () => c.inputValue());
  expect(seen, "되돌린 뒤로는 되돌린 값만 보임(앞 저장의 답이 와도)").toEqual([back]);
  await expect(page.locator(".savest").first()).toHaveText("저장됨");
  await expect(page.getByRole("dialog"), "혼자 고쳤는데 '다른 분이 바꿨습니다'를 묻지 않음").toHaveCount(0);
}
