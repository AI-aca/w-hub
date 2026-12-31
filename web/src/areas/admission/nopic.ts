// 그림 글자(이모지) 떼기 — 화면에 그릴 때만. 저장된 글(옛 원본에서 옮긴 점수 글자·AI 가 만든 질문 제목)은 그대로 둔다(총괄 msg_94d32029c18d).
const PIC = /[\p{Extended_Pictographic}\uFE0F\u200D]/gu;

/** 그림 글자를 빼고 겹친 빈칸을 하나로 */
export const noPic = (s: string): string => s.replace(PIC, "").replace(/\s{2,}/g, " ").trim();

/** 여러 줄 글(마크다운)용: 그림 글자와 바로 뒤 빈칸 하나만 지운다(줄바꿈·들여쓰기는 그대로). 진단 총평(두 작업공간)·AI 자소서 결과가 같이 쓴다.
 *  네모 숫자(1️⃣)는 숫자만 남기고, 글자로 쓰는 ↔ © ® ™ 는 지우지 않는다 */
export const noPicText = (s: string): string => s.replace(/\uFE0F?\u20E3|([↔©®™])\uFE0F/gu, "$1")
  .replace(/(?:(?![↔©®™])[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\u200D])+ ?/gu, "");
/** 꼬리 질문 앞에 AI 가 적은 '<꼬리질문>' 표시를 화면 · 인쇄에서만 뗀다(저장된 질문은 그대로) */
export const tailText = (s: string): string => s.replace(/^\s*<\s*꼬리\s*질문\s*\d*\s*>\s*:?\s*/, "");
