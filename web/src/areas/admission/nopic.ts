// 그림 글자(이모지) 떼기 — 화면에 그릴 때만. 저장된 글(옛 원본에서 옮긴 점수 글자·AI 가 만든 질문 제목)은 그대로 둔다(총괄 msg_94d32029c18d).
const PIC = /[\p{Extended_Pictographic}\uFE0F\u200D]/gu;

/** 그림 글자를 빼고 겹친 빈칸을 하나로 */
export const noPic = (s: string): string => s.replace(PIC, "").replace(/\s{2,}/g, " ").trim();
