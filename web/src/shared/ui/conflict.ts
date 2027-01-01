// 충돌 창 한 가지(총괄 12-25): 내가 고치는 사이 다른 분이 같은 곳을 먼저 바꿨을 때 — 덮지 않고 두 값을 보여 고르게 한다. 모든 화면이 이것만 쓴다.
//   주된 단추 = [그대로 두기](맨 오른쪽 — docs/화면_기준.md 창 짜임): 다른 분 값을 덮지 않는 안전한 쪽. ✕ · Esc · 화면 옮김도 그대로 두기. [내 값으로 바꾸기]는 보통 단추.
//   알림(toast)은 함께 띄우지 않는다 — 이 창이 알린다. 겹치면 앞 창에 답한 뒤 차례로 하나씩 뜬다.
import { josa } from "../core/josa";
import { html, type TemplateResult } from "lit-html";
import { openChoice } from "./dialog";

let chain: Promise<unknown> = Promise.resolve(), open = 0;
/** 묻는 창이 떠 있음(고르기 전) — 내 값은 아직 저장되지 않았으므로 머리의 저장 표시는 '저장 안 됨'(save_state.ts), 뒤에서 새로 받은 알림은 띄우지 않는다 */
export const asking = (): boolean => open > 0;
/** true = 내 값으로 바꾸기, false = 그대로 두기 */
export function askConflict(body: TemplateResult | string, o: { mine?: string; keep?: string; testid?: string } = {}): Promise<boolean> {
  open++;
  const p = chain.then(() => new Promise<boolean>((ok) => {
    openChoice("다른 분이 먼저 바꿨습니다", (close) => html`<div class="db" data-testid=${o.testid ?? "conflict"}>${typeof body === "string" ? html`<p style="margin:0;white-space:pre-line">${body}</p>` : body}</div>
      <div class="df df-pick"><button class="btn" @click=${() => { ok(true); close(); }}>${o.mine ?? "내 값으로 바꾸기"}</button>
        <button class="btn pri" @click=${() => close()}>${o.keep ?? "그대로 두기"}</button></div>`, { leave: null, onClose: () => ok(false) });
  })).finally(() => { open--; });
  chain = p;
  return p;
}

const SHORT = 12, HEAD = 60; // 단추에 넣는 값 · 본문에 보이는 글의 길이(글자)
const clip = (t: string): string => { const x = t.replace(/\s+/g, " ").trim(); return x.length > HEAD ? `${x.slice(0, HEAD)}…` : x || "빈칸"; };
/** 칸 하나가 겹침: 어느 화면이든 같은 글(총괄 12-28) — 누가 어느 칸을 · 다른 분이 넣은 값 · 내가 넣은 값 · 단추에도 값. 긴 글(12자 넘음)은 단추에 넣지 않고 본문에 앞머리만 */
export function askCell(o: { what: string; theirs: string; mine: string; who?: string; testid?: string }): Promise<boolean> {
  const a = clip(o.theirs), b = clip(o.mine), short = a.length <= SHORT && b.length <= SHORT;
  return askConflict(html`<p style="margin:0 0 8px"><b>${o.what}</b> 칸을 내가 고치는 사이에 ${josa(o.who || "다른 분", "이")} 먼저 바꿨습니다. 어느 값으로 둘지 골라 주세요.</p>
    <p style="margin:0">다른 분이 넣은 값: <b>${a}</b><br>내가 넣은 값: <b>${b}</b></p>`,
    { mine: short ? `내 값(${b})으로 바꾸기` : "내 값으로 바꾸기", keep: short ? `다른 분 값(${a}) 그대로 두기` : "다른 분 값 그대로 두기", testid: o.testid });
}
