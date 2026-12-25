// 진단 결과표 네 탭(학부모용 · 선생님용 · 관리자용 · 점수 근거)이 같이 쓰는 틀 조각: 제목 줄(제목 + 센터 출력물 로고) · 이름 상자(이름 + 작은 알약들).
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
/** 그림 글자(🔥 🚨 🔍 ⚠️ 같은 이모지) 지우기 — 결과표 네 탭은 옛 겉모습을 물려받지 않는다(총괄 msg_fde3e0e6c212 2).
 *  서버·저장된 글(옛 결과 포함)에 섞여 오므로 받은 자료 전체를 한 번 거른다. 화살표(↔)·숫자처럼 글자로도 쓰는 기호는 남긴다(이모지 표시 글자만) */
const PIC = /(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F|\u26A0)(?:\uFE0F|\u200D\p{Extended_Pictographic}\uFE0F?)*[ \t]?/gu;
export const noPic = (s: string): string => s.replace(PIC, "");
export function noPicDeep<T>(v: T): T {
  if (typeof v === "string") return noPic(v) as T;
  if (Array.isArray(v)) return v.map(noPicDeep) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, noPicDeep(x)])) as T;
  return v;
}
/** 채워 넣은 점검 문장(서버 admission_advice.ts FINAL_CHECKS_FILL) 가운데 남은 학기가 있어야 맞는 둘 — 3-1까지 진단에는 실행 계획도 남은 학기도 없어 내지 않는다(이미 저장된 조언도, 총괄 12-25) */
export const TERM_CHECKS = ["위 실행 계획을 권장 학기에 맞춰 실행하고 교사와 기록 협의를 진행하십시오.", "남은 학기 전 과목 A를 유지하고 있는지 확인하십시오."];
