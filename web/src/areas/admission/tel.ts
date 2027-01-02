// 점수 근거에 적는 학생 연락처 한 줄(옛 과학고 script.js 3763 · 옛 외고 script.js 4043 '연락처:'). 두 작업공간이 같이 쓴다.
//   서버가 [연락처] 표를 볼 수 있는 권한(입력 이상)에게만 보낸다 — 안 오면(undefined) 줄이 없다. 화면에만: 종이 · 저장한 PDF 는 학부모께 갈 수 있어 뺀다(iq.css .bs-tel)
import { html, nothing, type TemplateResult } from "lit-html";
import "./iq.css";

export const telLine = (phone: string | undefined): TemplateResult | typeof nothing =>
  phone === undefined ? nothing : html`<div><span class="note bs-tel" data-act="basis-tel">연락처: ${phone || "없음"}</span></div>`;
