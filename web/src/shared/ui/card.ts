// 공용 카드 한 장: 머리(제목 + 흐린 안내) + 몸. 설정 화면들이 같은 모양(.card .ch/.cb, app.css)을 쓰게 한다.
import { html, nothing, type TemplateResult } from "lit-html";

export function card(title: string, body: TemplateResult, note?: string | TemplateResult): TemplateResult {
  return html`<div class="card"><div class="ch"><h3>${title}</h3>${note ? html`<span class="note">${note}</span>` : nothing}</div><div class="cb">${body}</div></div>`;
}
