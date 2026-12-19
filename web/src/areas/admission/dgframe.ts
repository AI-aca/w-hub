// 진단 결과표 네 탭(학부모용 · 교사용 · 관리자용 · 점수 근거)이 같이 쓰는 틀 조각: 제목 줄(제목 + 센터 출력물 로고) · 이름 상자(이름 + 작은 알약들).
//   색은 report.css 의 .dg-* (사이트 남색 — 총괄 msg_a65f99fe2c49). 결과표(report.ts)와 점수 근거(basis.ts)가 같은 조각을 써 탭을 바꿔도 머리 꼴이 같다.
import { html, type TemplateResult } from "lit-html";
import { paperLogo } from "../../shared/core/brand";
import { type App, wsName } from "../../shell/app";
import "./report.css";

/** 제목 줄: 그 학생 센터의 출력물 로고 → 작업공간 출력물 로고 → 글자 상자(W 는 CSS 글 — 원본 글자 대조에 끼지 않게, shared/core/brand.ts paperLogo) */
export function dgHead(app: App, title: string, centerId: number | null, center: string): TemplateResult {
  const lg = paperLogo(app.ws, centerId), alt = `${wsName(app)} ${center}`.trim();
  return html`<div class="dg-rh"><div class="dg-rhc">${title}</div>${lg ? html`<img class="dg-logo" src=${lg.url} alt=${alt}>` : html`<div class="dg-mark" role="img" aria-label=${alt}></div>`}</div>`;
}
/** 이름 상자: 큰 이름 + 학교 · 센터 · 반영 학기 같은 작은 알약(none = 흐린 알약) */
export const dgStu = (name: string, pills: [string, boolean?][]): TemplateResult =>
  html`<div class="dg-stu"><h2>${name}</h2><div class="dg-meta">${pills.map(([t, on]) => html`<span class=${on ? "dg-pill" : "dg-pill none"}>${t}</span>`)}</div></div>`;
