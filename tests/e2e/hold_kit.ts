// 화면 시험 도구: action 의 다음 답 하나를 붙잡아 둠(저장한 바로 뒤 목록이 새로 오기 전을 만들 때). held = 붙잡았는지, free() = 놓음
import type { Page } from "@playwright/test";
import { API } from "./urls";

export async function holdNext(p: Page, action: string): Promise<{ held: () => boolean; free: () => void }> {
  let free = () => {}, n = 0; const gate = new Promise<void>((ok) => { free = ok; });
  await p.route(API, async (r) => {
    if ((r.request().postDataJSON() as { action?: string } | null)?.action !== action || n) return r.fallback();
    n++; const res = await r.fetch(); await gate; return r.fulfill({ response: res });
  });
  return { held: () => n > 0, free: () => free() };
}
