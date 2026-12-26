// 시험 서버에는 홈페이지 보내기 설정이 없어 [홈페이지로 보내기]가 꺼진다(naesinPick 의 push_ready = false, 까닭은 화면에 글로 — why_shown.spec.ts).
//   단추를 눌러 그다음 일(확인 창 · 흉내 낸 응답 · 503 안내)을 보는 시험은 이 함수로 '설정 있음' 답을 받게 한다. 나머지 답은 시험 서버 것 그대로.
import type { Page, Route } from "@playwright/test";
import { API } from "./urls";

export async function homepageOn(page: Page): Promise<void> {
  await page.route(API, async (r: Route) => {
    const b = r.request().method() === "POST" ? r.request().postDataJSON() as { action?: string } | null : null;
    if (b?.action !== "naesinPick") return r.fallback();
    const res = await r.fetch();
    await r.fulfill({ response: res, json: { ...await res.json(), push_ready: true } });
  });
}
