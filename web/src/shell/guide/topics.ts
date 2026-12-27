// 사용 안내 창 '규칙 · 셈 설명'의 글 모양 하나(고칠 것 17번, 12-27): 주제마다 카드 한 장. 설명은 문장마다 한 줄, 셈 규칙은 표(항목 · 셈 · 기본값 · 바꾸는 곳).
//   글은 메뉴마다 그 영역 파일에 둔다(areas/*/guide_text.ts · help.ts · admission/guide.ts). 새 글도 이 부품만 쓴다.
import { html, nothing, type TemplateResult } from "lit-html";

export type Line = TemplateResult | string;
/** 주제 하나 = 카드 한 장 = 왼쪽 주제 목록의 한 줄. group = 왼쪽 목록의 묶음 이름(앞 주제와 다르면 새 묶음) */
export interface Topic { title: string; body: TemplateResult; group?: string }

/** 설명: 문장마다 한 줄 */
export const lines = (...xs: Line[]): TemplateResult => html`<ul class="gd-ul">${xs.map((x) => html`<li>${x}</li>`)}</ul>`;
/** 바꿀 수 없는 셈의 '바꾸는 곳' */
export const FIXED = "없음(정해진 셈)";
/** 셈 규칙 표: [항목, 셈, 기본값, 바꾸는 곳] */
export const calc = (name: string, rows: [Line, Line, Line, Line][]): TemplateResult => html`<div class="tbox gd-calc"><table class="t" aria-label=${name}>
  <thead><tr><th>항목</th><th>셈</th><th>기본값</th><th>바꾸는 곳</th></tr></thead>
  <tbody>${rows.map((r) => html`<tr>${r.map((x, i) => (i ? html`<td data-wrap>${x}</td>` : html`<th scope="row">${x}</th>`))}</tr>`)}</tbody></table></div>`;

/** 주제 카드들(id = gd-r-<차례>) */
export const topicCards = (ts: Topic[]): TemplateResult => html`${ts.map((t, i) => html`<section class="card gd-topic" id=${`gd-r-${i}`} tabindex="-1" aria-labelledby=${`gd-rh-${i}`}>
  <div class="ch"><h3 id=${`gd-rh-${i}`}>${t.title}</h3>${t.group ? html`<span class="note">${t.group}</span>` : nothing}</div><div class="cb">${t.body}</div></section>`)}`;
