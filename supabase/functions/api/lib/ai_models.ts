// AI 기능별 모델(총괄 결정 12-27 — 옛 사이트는 기능마다 모델이 달랐다): 기능 목록 · 옛 사이트 값 · 설정 읽기.
//   설정 = core.settings 'gemini_models_<기능>' 한 줄: { models: ["첫 모델", "막히면 다음", …], no_temp: true|false }. 관리 › 관리 설정에서 원장님이 넣는다(areas/admin/ai_models.ts).
//   줄이 없거나 models 가 비면 지금처럼 gemini_model(· gemini_models)로 돈다 — 옛 값(old)은 화면에 나란히 보이는 참고 값일 뿐 저절로 쓰이지 않는다.
//   no_temp = 온도를 요청에서 아예 뺌(모델 기본값), 기본은 꺼짐. 온라인 진단은 옛 사이트가 온도를 보내지 않았지만 여기서는 0 을 보낸다(일부러 다름 —
//     같은 답안의 점수가 돌릴 때마다 달라지지 않게, 총괄 결정 12-27).
//   기록: 기능 이름이 붙은 호출마다 실제로 답한 모델을 core.audit_log 'AI 호출'에 남긴다(lib/admission_ai.ts tracked). 새 표 · 새 칸 없음.

export interface AiFeature { id: AiFeat; group: string; name: string; old: readonly string[]; temp: number; src?: string }
const PRO = "gemini-3.1-pro-preview";
const HELP = ["gemini-3.7-flash", "gemini-3.6-flash"] as const;
const PARSE = ["gemini-3.8-flash", "gemini-3.7-flash"] as const;
const DIAG = ["gemini-3.5-flash", "gemini-3-flash-preview", "gemini-3.1-flash-lite-preview", "gemini-2.5-flash", "gemini-2.5-flash-lite"] as const;
export const AI_FEATS = ["pdf", "score", "advice", "pdf_f", "score_f", "report_f", "ex_pdf", "ex_score", "ex_keep", "essay_help", "essay_check", "iq",
  "diag_grade", "diag_comment", "diag_item", "spell", "exam_orient", "exam_read", "exam_analyze", "exam_summary"] as const;
export type AiFeat = typeof AI_FEATS[number];
const SCI = "입시 · 영재학교·과학고", FO = "입시 · 외고·국제고", ADM = "입시 · 함께", DG = "온라인 진단", NS = "내신";
/** 화면에 보이는 차례 그대로. temp = 요청에 넣는 온도 · src = 옛 값을 직접 연 원본 파일과 줄(2026-12-28 확인) */
export const AI_FEATURES: readonly AiFeature[] = [
  { id: "pdf", group: SCI, name: "생기부 PDF 글자 바꾸기", old: PARSE, temp: 0, src: "생기부분석 서버 33판 index.ts 32줄" },
  { id: "score", group: SCI, name: "생기부 채점(근거 뽑기)", old: [PRO], temp: 0, src: "생기부분석 서버 33판 index.ts 32줄" },
  { id: "advice", group: SCI, name: "생기부 조언", old: [PRO], temp: 0, src: "생기부분석 서버 33판 index.ts 32줄" },
  { id: "ex_pdf", group: SCI, name: "합격생 생기부 PDF 를 글자로 바꾸기", old: PARSE, temp: 0, src: "생기부분석 서버 33판 index.ts 32줄" },
  { id: "ex_score", group: SCI, name: "합격생 문장 모으기", old: [PRO], temp: 0, src: "생기부분석 서버 33판 index.ts 32 · 37줄" },
  { id: "ex_keep", group: SCI, name: "합격생 문장 고르기", old: PARSE, temp: 0, src: "생기부분석 서버 33판 index.ts 32 · 40줄" },
  { id: "pdf_f", group: FO, name: "생기부 PDF 글자 바꾸기", old: HELP, temp: 0, src: "외고 backend_logic.js 800줄" },
  { id: "score_f", group: FO, name: "생기부 채점", old: [PRO], temp: 0, src: "외고 backend_logic.js 494줄" },
  { id: "report_f", group: FO, name: "생기부 채점 총평", old: [PRO], temp: 0, src: "외고 backend_logic.js 494줄" },
  { id: "essay_help", group: ADM, name: "자소서 AI 의견 받기", old: HELP, temp: 0.2, src: "과학고 backend_logic.js 249줄 · 외고 259줄" },
  { id: "essay_check", group: ADM, name: "자소서 빠진 것 점검", old: HELP, temp: 0.2, src: "과학고 backend_logic.js 173줄 · 외고 183줄" },
  { id: "iq", group: ADM, name: "면접 예상질문", old: [PRO, "gemini-3.7-flash"], temp: 0.2, src: "과학고 backend_logic.js 54 · 377줄 · 외고 64 · 387줄" },
  { id: "diag_grade", group: DG, name: "주관형 채점", old: DIAG, temp: 0, src: "온라인 진단 API script.gs 1221~1227줄" },
  { id: "diag_comment", group: DG, name: "성적표 코멘트", old: DIAG, temp: 0, src: "온라인 진단 API script.gs 1221~1227줄" },
  { id: "diag_item", group: DG, name: "문항 창 AI 도움", old: DIAG, temp: 0, src: "온라인 진단 API script.gs 1221~1227줄" },
  { id: "spell", group: NS, name: "존칭 · 오타 점검", old: ["gemini-3.8-flash"], temp: 0, src: "내신 서버 12판 index.ts 217줄" },
  { id: "exam_orient", group: NS, name: "시험지 AI 분석: 쪽 방향", old: [], temp: 0 },
  { id: "exam_read", group: NS, name: "시험지 AI 분석: 글자 읽기", old: [], temp: 0 },
  { id: "exam_analyze", group: NS, name: "시험지 AI 분석: 문항 분석", old: [], temp: 0 },
  { id: "exam_summary", group: NS, name: "시험지 AI 분석: 총평", old: [], temp: 0 },
];
export const featureOf = (id: AiFeat): AiFeature => AI_FEATURES.find((f) => f.id === id)!;
export const settingKey = (id: AiFeat) => `gemini_models_${id}`;
/** 부를 때마다 남기는 기록의 이름(변경 기록 목록에는 넣지 않음 — areas/admin/actions.ts logList) */
export const AI_CALL = "AI 호출";

/** 저장된 줄 → 차례 · 온도 빼기. 줄이 없거나 모양이 다르면 빈 차례(= gemini_model) */
export function rowOf(v: unknown): { models: string[]; no_temp: boolean } {
  const o = v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
  return { models: (Array.isArray(o.models) ? o.models : []).map((x) => String(x ?? "").trim()).filter(Boolean), no_temp: o.no_temp === true };
}
