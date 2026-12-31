// 실전특강 평가 · 학생 리포트: 환산 비율이 잘못 저장된 모의고사(0 · 글 등) 알림. 그런 회는 서버가 환산 점수 · 석차를 내지 않고 뺀다 — 까닭을 여기서 보인다.
import { html, nothing, type TemplateResult } from "lit-html";
import { EV } from "../../shared/core/class_words";
import { FULL } from "../../shared/core/mock_full";
import { ask } from "../../shared/ui/ui";

/** 환산 칸에 숫자 대신 적는 글 */
export const RATIO_BAD = "비율 오류";
/** 환산 만점이 200 이 아닌 시험(선생님에게만 — 종이에는 넣지 않는다). 셈은 그대로 두고, 사실과 확인할 자리만 알린다 */
export interface OddRound { name: string; full: number }
export function oddBanner(xs: OddRound[] | undefined): TemplateResult | typeof nothing {
  if (!xs?.length) return nothing;
  return html`<div class="callout al-in" role="status" data-testid="full-odd" style="margin-bottom:12px"><b>환산 만점이 ${FULL}점이 아닌 ${EV}</b> ${xs.map((x) => `${x.name} ${x.full}점`).join(", ")}. 나머지 회는 ${FULL}점입니다. [모의고사 설정]에서 그 시험의 배점과 수학 · 과학 환산 비율이 맞는지 확인하세요. 커트라인을 이미 넣은 시험은 비율을 고치면 환산 점수만 바뀌어 커트라인과 눈금이 어긋날 수 있습니다.</div>`;
}
export interface BadRound { name: string; bad: string[] }
export function ratioBanner(xs: BadRound[] | undefined): TemplateResult | typeof nothing {
  if (!xs?.length) return nothing;
  return html`<div class="callout al-in" role="alert" data-testid="ratio-bad" style="margin-bottom:12px"><b>${RATIO_BAD}</b> ${EV} ${xs.map((x) => `${x.name}(${x.bad.join(" · ")})`).join(", ")}의 환산 비율이 잘못돼 있어 그 회의 환산 점수 · 석차를 내지 않고 환산 평균과 지원 판단에서 뺐습니다(미응시가 아닙니다). [모의고사 설정]에서 1.2 나 2/3 처럼 0 보다 큰 수로 고치면 들어갑니다.</div>`;
}
/** 인쇄 · PDF 저장 전에 한 번 알림(막지는 않음): 뽑을 리포트의 환산 총점 칸에 점수 대신 '비율 오류' 글이 찍히는 학생이 있으면 몇 명인지, 어느 시험인지. false = 취소 */
export async function askRatio(sets: { reports: { mock: { bad?: boolean; conv: { v: number | null } }[] }[]; bad?: BadRound[] }[], what: "인쇄" | "저장" = "인쇄"): Promise<boolean> {
  const hit = sets.map((x) => ({ n: x.reports.filter((r) => r.mock.some((m) => m.bad && m.conv.v == null)).length, bad: x.bad ?? [] })).filter((x) => x.n);
  if (!hit.length) return true;
  const n = hit.reduce((a, x) => a + x.n, 0), names = [...new Set(hit.flatMap((x) => x.bad.map((b) => b.name)))].join(", ");
  return await ask(`그대로 ${what}할까요?`, `학생 ${n}명의 리포트에 환산 총점 대신 '${RATIO_BAD}' 글이 그대로 찍힙니다. 환산 비율이 잘못된 시험: ${EV} ${names}. [모의고사 설정]에서 비율을 고친 뒤 ${what}하면 점수가 나옵니다.`, `그대로 ${what}`);
}
