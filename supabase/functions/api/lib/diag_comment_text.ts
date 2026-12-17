// 온라인 진단 AI 코멘트 글 다듬기 — 원본 글자 규칙 그대로(문서 55 C-18, Q-12 '후처리 글자는 원문 그대로').
//   aiClean = 옛 진단 서버(API script.gs 1266~1295, CALL_GEMINI 의 [후처리]): 소개 문장 빼기 · '-시-' 존칭 바꾸기 · 백분위 잘못 쓴 말 바꾸기.
//     원본은 AI 답 글 전체에 한 번 걸었다. W-HUB 는 답(JSON)에서 꺼낸 코멘트 한 칸마다 건다(소개 문장 규칙은 /m 한 번 — 칸마다 첫 소개 줄 하나).
//   spacing = 옛 진단 화면 cleanCommentSpacing(script.js 4876): '…단계에 해당합니다' 줄이기 · 문장부호(. ! ?) 뒤 붙은 글자 앞에 띄어쓰기.
//     원본은 성적표에 보일 때와 저장할 때(saveReportData 9446 — 종합·영역 코멘트, 기타사항은 빼고) 걸었다. W-HUB 는 저장할 때 한 번(AI 글·선생님 글 모두).

/** API script.gs 1269~1293 그대로 */
export function aiClean(raw: string): string {
  if (!raw) return raw;
  let t = raw.replace(/^[^\n]*(?:피드백입니다|코멘트입니다|결과입니다|분석입니다|평가입니다|평가\s*결과입니다)[^\n]*\n?/m, "");
  t = t
    .replace(/보여주셨습니다/g, "보여줍니다")
    .replace(/받으셨습니다/g, "받았습니다")
    .replace(/획득하셨습니다/g, "획득했습니다")
    .replace(/기록하셨습니다/g, "기록했습니다")
    .replace(/보이셨습니다/g, "보입니다")
    .replace(/하셨습니다/g, "했습니다")
    .replace(/이셨습니다/g, "였습니다")
    .replace(/주셨습니다/g, "줍니다")
    .replace(/셨습니다/g, "했습니다");
  t = t
    .replace(/에 해당되는 높은 백분위/g, "에 해당하는 백분위")
    .replace(/에 해당하는 높은 백분위/g, "에 해당하는 백분위")
    .replace(/높은 백분위를 기록/g, "백분위를 기록")
    .replace(/높은 백분위를 보유/g, "백분위를 보유")
    .replace(/상위 약 (\d+)%에 해당되는/g, (_: string, n: string) => (parseInt(n) > 55 ? "백분위 약 " + n + "%에 해당하는(하위권)" : "상위 약 " + n + "%에 해당하는"));
  return t.trimStart();
}

/** script.js 4876 cleanCommentSpacing 그대로 */
export function spacing(text: string): string {
  if (!text || typeof text !== "string") return text;
  const t = text.replace(/하는 단계에 해당(합니다|됩니다)/g, "합니다")
    .replace(/한 단계에 해당(합니다|됩니다)/g, "합니다")
    .replace(/인 단계에 해당(합니다|됩니다)/g, "입니다")
    .replace(/단계에 해당(합니다|됩니다)/g, "수준입니다")
    .replace(/하는 단계입니다/g, "합니다")
    .replace(/한 단계입니다/g, "합니다")
    .replace(/인 단계입니다/g, "입니다");
  return t.replace(/([.!?])([가-힣a-zA-Z])/g, "$1 $2");
}

/** AI 가 만든 코멘트 한 칸: 서버 후처리 → 화면 띄어쓰기(원본에서 AI 글이 저장될 때 거치던 두 단계) */
export const aiText = (raw: string): string => spacing(aiClean(raw));
