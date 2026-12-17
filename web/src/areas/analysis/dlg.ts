// 분석 화면 확인 창: 공용 ask() 와 같되 줄바꿈을 그대로 보인다(원본 확인 문구가 여러 줄). 공용 대화상자 모양(.db)은 다른 화면도 쓰므로 바꾸지 않는다.
import { html } from "lit-html";
import { openChoice } from "../../shared/ui/ui";

export function confirmP(title: string, msg: string, okLabel = "확인"): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    const fin = (v: boolean, close: () => void) => { if (!done) { done = true; close(); resolve(v); } };
    openChoice(title, (close) => html`<div class="db" style="white-space:pre-line;max-width:560px">${msg}</div>
      <div class="df"><button class="btn" @click=${() => fin(false, close)}>취소</button>
      <button class="btn pri" @click=${() => fin(true, close)}>${okLabel}</button></div>`, { leave: null });
  });
}
