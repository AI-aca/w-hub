// 고르기 창(단추 여러 개, 원본 rAsk — 내신 충돌 창과 같은 모양). btns = [값, 단추 글자, 주 단추?]
// 단추를 누르지 않고 닫으면(✕·Esc) '' 를 돌려준다(아무것도 바꾸지 않음 = 그대로 두기). 창이 여럿이면 위에 겹쳐 열리고 하나씩 답한다.
import { html } from "lit-html";
import { ref } from "lit-html/directives/ref.js";
import { openChoice } from "../../shared/ui/ui";

export function choose(title: string, msg: string, btns: [string, string, boolean?][]): Promise<string> {
  return new Promise<string>((ok) => {
    let done = false;
    const fin = (v: string) => { if (!done) { done = true; ok(v); } };
    const watchClose = (el?: Element) => el?.closest("dialog")?.addEventListener("close", () => fin(""), { once: true });
    openChoice(title, (close) => html`<div class="db" style="white-space:pre-line" ${ref(watchClose)}>${msg}</div>
      <div class="df">${btns.map(([v, l, pri]) => html`<button class=${pri ? "btn pri" : "btn"} @click=${() => { fin(v); close(); }}>${l}</button>`)}</div>`, { leave: null });
  });
}
