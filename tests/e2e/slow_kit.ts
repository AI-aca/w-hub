// 저장 답을 붙들어 둔 채 다음 일을 하는 화면 시험이 같이 쓰는 도구(slow_filter_week · slow_filter_daily · slow_filter_diag).
//   시간으로 늦추지 않고 놓을 때까지 붙든다: 늦은 PC 에서도 '답이 오기 전에 했다'가 늘 참이다.
import { expect, type Page, type Route } from "@playwright/test";
import type { J } from "./daily_kit";
import { API } from "./urls";

export interface Held {
  /** 그 동작으로 보낸 것(보낸 차례) */
  hit: J[];
  /** 붙들고 있는 답이 n 개가 될 때까지 */
  wait(n: number): Promise<void>;
  /** 붙든 답을 모두 보내고 더 붙들지 않음 */
  free(): Promise<void>;
}
/** actions 의 답을 free() 까지 붙든다. 서버는 받는 대로 바로 저장한다(답만 늦음). before = 서버에도 놓을 때 보낸다(느린 인터넷) */
export async function holdAnswers(p: Page, actions: string[], before = false): Promise<Held> {
  const hit: J[] = [];
  let held = 0, open = false, go: () => void = () => {};
  const gate = new Promise<void>((ok) => { go = ok; });
  const h = async (r: Route) => {
    const b = r.request().postDataJSON?.() as J | null;
    if (open || !b || !actions.includes(b.action)) return r.fallback();
    hit.push(b);
    if (before) { held++; await gate; return r.continue().catch(() => undefined); }
    const res = await r.fetch();
    held++;
    await gate;
    await r.fulfill({ response: res }).catch(() => undefined); // 화면을 떠나 요청이 거두어졌으면 보낼 곳이 없다
  };
  await p.route(`${API}**`, h);
  return {
    hit,
    wait: (n) => expect.poll(() => held, { message: `${actions.join(" · ")} 답을 ${n}개 붙듦`, timeout: 30_000 }).toBeGreaterThanOrEqual(n),
    free: async () => { open = true; go(); await p.unroute(`${API}**`, h); },
  };
}

/** 화면에 뜬 알림 글을 모은다(부딪힘 · 실패 글이 잠깐 떴다 사라져도 놓치지 않게). 화면을 연 뒤 한 번 */
export const listen = (p: Page) => p.evaluate(() => {
  const w = window as unknown as { __said?: string[] };
  if (w.__said) return;
  w.__said = [];
  new MutationObserver((ms) => {
    for (const m of ms) {
      for (const n of m.addedNodes) {
        const e = n instanceof Element ? n : n.parentElement, t = (n.textContent ?? "").trim();
        if (t && t.length < 400 && e?.closest("[role=alert],#toasts,.band")) w.__said!.push(t);
      }
    }
  }).observe(document.body, { childList: true, subtree: true });
});
export const heard = (p: Page) => p.evaluate(() => (window as unknown as { __said?: string[] }).__said ?? []);
/** 혼자 쓰는데 '다른 분이 고쳤다' · '저장하지 못했다'가 뜨면 안 됨 */
export const quiet = async (p: Page, why: string) => expect.soft((await heard(p)).filter((t) => /다른 분|저장하지 못|바뀌었습니다|넣지 않았|넣지 못/.test(t)), why).toEqual([]);
