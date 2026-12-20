// 목록의 학생 이름(항목 117 공용 틀 기준 — 총괄 승인 msg_29167e16f833): 이름 자체가 글 링크 a.stu-name 하나(모양은 .lnk 와 같음, app.css).
//   같은 곳으로 가는 두 번째 링크('보기' · 기호 단추)는 두지 않는다. 링크를 못 두면(권한 밖 · 명부와 안 이은 이름) 보통 글씨(굵게 아님).
//   sheet = 다른 메뉴 목록에서 보통으로 누르면 학생 요약 옆 창(a[data-sheet] — main.ts 가 가로챔). 학생 목록처럼 학생 화면으로 가는 곳은 sheet 없이.
import { html, nothing, type TemplateResult } from "lit-html";

export function stuName(name: string | TemplateResult, to: string | null | undefined, opt: { sheet?: string; label?: string } = {}): TemplateResult | string {
  if (!to) return typeof name === "string" ? name : html`${name}`;
  return html`<a class="stu-name" href=${to} data-sheet=${opt.sheet ?? nothing} aria-label=${opt.label ?? nothing}>${name}</a>`;
}
