// 충돌 창 한 가지(총괄 12-25): 내가 고치는 사이 다른 분이 같은 곳을 먼저 바꿨을 때 — 덮지 않고 두 값을 보여 고르게 한다. 모든 화면이 이것만 쓴다.
//   주된 단추 = [그대로 두기](맨 오른쪽 — docs/화면_기준.md 창 짜임): 다른 분 값을 덮지 않는 안전한 쪽. ✕ · Esc · 화면 옮김도 그대로 두기. [내 값으로 바꾸기]는 보통 단추.
//   알림(toast)은 함께 띄우지 않는다 — 이 창이 알린다. 겹치면 앞 창에 답한 뒤 차례로 하나씩 뜬다.
import { html, type TemplateResult } from "lit-html";
import { openChoice } from "./dialog";

let chain: Promise<unknown> = Promise.resolve();
/** true = 내 값으로 바꾸기, false = 그대로 두기 */
export function askConflict(body: TemplateResult | string, o: { mine?: string; keep?: string; testid?: string } = {}): Promise<boolean> {
  const p = chain.then(() => new Promise<boolean>((ok) => {
    openChoice("다른 분이 먼저 바꿨습니다", (close) => html`<div class="db" data-testid=${o.testid ?? "conflict"}>${typeof body === "string" ? html`<p style="margin:0;white-space:pre-line">${body}</p>` : body}</div>
      <div class="df"><button class="btn" @click=${() => { ok(true); close(); }}>${o.mine ?? "내 값으로 바꾸기"}</button>
        <button class="btn pri" @click=${() => close()}>${o.keep ?? "그대로 두기"}</button></div>`, { leave: null, onClose: () => ok(false) });
  }));
  chain = p;
  return p;
}
