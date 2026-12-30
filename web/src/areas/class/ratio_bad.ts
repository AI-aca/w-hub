// 실전특강 평가 · 학생 리포트: 환산 비율이 잘못 저장된 모의고사(0 · 글 등) 알림. 그런 회는 서버가 환산 점수 · 석차를 내지 않고 뺀다 — 까닭을 여기서 보인다.
import { html, nothing, type TemplateResult } from "lit-html";
import { EV } from "../../shared/core/class_words";

/** 환산 칸에 숫자 대신 적는 글 */
export const RATIO_BAD = "비율 오류";
export interface BadRound { name: string; bad: string[] }
export function ratioBanner(xs: BadRound[] | undefined): TemplateResult | typeof nothing {
  if (!xs?.length) return nothing;
  return html`<div class="callout al-in" role="alert" data-testid="ratio-bad" style="margin-bottom:12px"><b>${RATIO_BAD}</b> — ${EV} ${xs.map((x) => `${x.name}(${x.bad.join(" · ")})`).join(", ")}의 환산 비율이 잘못돼 있어 그 회의 환산 점수 · 석차를 내지 않고 환산 평균과 지원 판단에서 뺐습니다(미응시가 아닙니다). [모의고사 설정]에서 1.2 나 2/3 처럼 0 보다 큰 수로 고치면 들어갑니다.</div>`;
}
