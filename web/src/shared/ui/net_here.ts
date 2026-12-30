// 화면 안 그 자리의 실패 표시(docs/화면_기준.md 4-10). 화면 맨 위 실패 띠는 net.ts. 부르는 곳은 net.ts 의 failHere 를 그대로 쓴다.
import { html, type TemplateResult } from "lit-html";
import { ref } from "lit-html/directives/ref.js";
import { topDialog } from "./dialog";
import { after } from "./ui";

/** 화면 안 표시가 보이기 시작하면 부를 것(net.ts 가 같은 까닭의 위 띠를 거둔다) */
let heard: (msg: string) => void = () => {};
export const onHere = (f: (msg: string) => void): void => { heard = f; };
/** 그려진 표시가 정말 보이는가 — 위에 창이 열려 가려졌으면 위 띠를 그대로 둔다 */
function said(el: Element, msg: string): void {
  const d = topDialog();
  if (el.isConnected && el.getClientRects().length > 0 && (!d || d.contains(el))) heard(msg);
}

/** 화면 안 그 자리의 실패 표시(목록·표·탭이 자료를 못 받았을 때) — 무엇이 안 됐는지 + 까닭 한 줄 + [다시 시도](그 자리만 다시 부름). 실패 띠와 같은 모양.
 *  old = 앞 자료를 그대로 보이는 중(그 위에 놓을 때).
 *  이 표시가 그려지기 전에 같은 까닭의 실패 띠가 맨 위에 먼저 떴으면 그 띠는 거둔다 — 같은 실패를 둘이 말하고, 여기서 다시 받아도 위 띠가 남았다(틀138) */
export function failHere(msg: string, retry: () => void, old = false): TemplateResult {
  return html`<div class="net-band net-here" role="alert" ${ref((el) => { if (el) after(0, () => said(el, msg)); })}><span>${old ? "새로 불러오지 못했습니다(앞 자료를 보고 있습니다)" : "불러오지 못했습니다"}: ${msg}</span><button type="button" class="btn sm" @click=${retry}>다시 시도</button></div>`;
}
