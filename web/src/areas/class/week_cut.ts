// 실전특강 › 주간 기록: 평균에서 뺀 복습 점수(전에 '빼기'로 둔 것)를 흐리게 보이고 '평균에서 뺌'이라고 적는다(총괄 결정 01-01). 이번 주 · 항목별 표가 같이 씀.
//   점수를 실제로 바꾸면 서버가 평균에 넣는다(supabase/functions/api/areas/weekly/review.ts). 같은 점수를 다시 저장하는 것으로는 풀리지 않는다.
import { html, nothing } from "lit-html";

/** 평균에서 뺀 복습 점수(전에 '빼기'로 둔 것)를 보이는 칸인가: 칸에 지금 보이는 값이 그 점수일 때만(다른 점수를 쓰는 동안과 저장한 뒤에는 보통 칸) */
export const cutOn = (cut: boolean | undefined, v: unknown, seen: string): boolean => cut === true && v != null && seen !== "" && Number(seen) === Number(v);
export const CUT_STYLE = "color:var(--ink2);background:var(--soft)";
export const cutNote = (on: boolean) => (on ? html`<div class="note" data-cut style="white-space:nowrap">평균에서 뺌</div>` : nothing);
export const CUT_HELP = "‘평균에서 뺌’은 전에 빼기로 둔 점수입니다. 다른 점수로 바꾸면 평균에 듭니다(같은 점수를 평균에 넣으려면 칸을 비운 뒤 다시 적습니다).";
