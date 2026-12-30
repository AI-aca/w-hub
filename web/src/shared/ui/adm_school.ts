// 작업공간 A 입시 '지원학교' 한 칸(항목 116 마무리): 과학고 지원학교 + 영재학교 지원학교(앞에 '영재').
//   영재학교만 지원해도 '미정'이 아니라 '영재 ○○'. 둘 다 있으면 둘 다, 둘 다 없으면 '미정'.
//   자소서 목록(admission/essaylist.ts)이 먼저 쓰던 규칙을 점수 근거·면접 목록·학생 화면 [지원·합격] 탭이 같이 쓴다.
//   학생 영역과 입시 영역이 같이 쓰므로 영역 밖(shared)에 둔다(영역끼리 가져다 쓰지 않음).
import { html, nothing, type TemplateResult } from "lit-html";

/** 저장된 합불 값(합 · 불 · 대기)을 화면 글로. 값은 그대로 두고 보일 때만 바꾼다 */
export const passWord = (v: string): string => ({ 합: "합격", 불: "불합격", 대기: "발표 전" })[v] ?? v;

const t = (s: string | null | undefined) => (s ?? "").trim();
/** 두 학교가 다 비었는가 */
export const admSchoolNone = (sci: string | null | undefined, gifted: string | null | undefined): boolean => !t(sci) && !t(gifted);
/** 글자 한 줄: '○○과학고 · 영재 ○○' · '영재 ○○' · '○○과학고' · 둘 다 없으면 "" (부른 곳이 '미정'을 붙임) */
export const admSchoolText = (sci: string | null | undefined, gifted: string | null | undefined): string =>
  [t(sci), t(gifted) ? `영재 ${t(gifted)}` : ""].filter(Boolean).join(" · ");
/** 표 칸: 과학고 지원학교, 그 아래 줄에 흐린 '영재' + 영재학교 지원학교. 둘 다 없으면 흐린 '미정' */
export const admSchoolCell = (sci: string | null | undefined, gifted: string | null | undefined): TemplateResult => (admSchoolNone(sci, gifted)
  ? html`<span class="note">미정</span>`
  : html`${t(sci)}${t(sci) && t(gifted) ? html`<br>` : nothing}${t(gifted) ? html`<span class="note">영재 </span>${t(gifted)}` : nothing}`);
