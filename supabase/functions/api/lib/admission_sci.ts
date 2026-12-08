// 영재학교·과학고 입시 — 과학고 사이트(2027SCI eb11e38)에서 옮긴 이름·규칙(순수, DB 없음). 화면과 서버가 같이 쓴다(web/src/areas/admission/sciwords.ts). 6-8.
//   학생 링크 주소 규칙(52번 D-20 B안) · 배포용 문자 문구 · 입학요강·기출 파일의 학교·연도 찾기 · 합불 값.

/** 합불 값(원본 '합'·'불'·'대기', 빈 값 = 아직 안 정함) */
export const PASS_VALUES = ["", "대기", "합", "불"] as const;
export const PASS_KEYS = ["result_1st", "result_2nd", "result_final", "result_gifted"] as const;
export const PASS_KO: Record<typeof PASS_KEYS[number], string> = { result_1st: "1차 합불", result_2nd: "2차 합불", result_final: "최종 합불", result_gifted: "영재학교 합불" };

/** 학생 링크 주소(52번 D-20 B안): 옛 과학고 사이트와 같은 모양 '<사이트 주소>?student=<값>'.
 *  새 링크 값은 24자(영문·숫자·-·_), 옛 링크(영문 대소문자·숫자 10~15자)와 겹치지 않는다 — 학생용 화면(6-11)이 둘 다 받는다(옛 값은 student_aliases 'sci').
 *  siteBase = 학생용 화면 주소(쿼리·# 없이). */
export const LINK_PARAM = "student";
export const NEW_LINK_RE = /^[A-Za-z0-9_-]{24}$/;
/** 옛 링크로 받는 모양: 영문 대문자·소문자·숫자만으로 된 10~15자(대소문자 구별). 52번 L-5.
 *  근거는 원본 코드가 아니라 옛 DB 의 실제 값 모양(총괄 12-08 조회: 옛 링크 44개 모두 이 범위, 기호·한글 0).
 *  원본에는 만드는 방식이 둘이었다 — ① 지금 코드 `Math.random().toString(36).substring(2, 14)`(2027SCI eb11e38 backend_logic.js registerStudent·PDF 올리기)
 *  = 소문자·숫자 10~12자(9자 이하 0.8%), ② 대소문자·숫자가 섞인 12~15자(조회 11개) — ②를 만든 코드는 GitHub 에 없다(GAS 시절 Code.gs, 이력 삭제).
 *  모양은 미리 거르는 것일 뿐이고, 열리는지는 옮겨진 옛 값(student_aliases 'sci')과 글자 그대로 같은지로 정해진다.
 *  이 모양이 아닌 옛 값은 6-12 에서 옮기지 않고 목록으로 낸다(새 링크를 보냄) — 6-12 도 이 정규식을 쓴다. */
export const OLD_LINK_RE = /^[A-Za-z0-9]{10,15}$/;
export function essayLink(siteBase: string, token: string): string {
  const base = siteBase.replace(/[?#].*$/, "");
  return `${base}?${LINK_PARAM}=${encodeURIComponent(token)}`;
}

/** 배포용 문자 문구(원본 copySmsTemplate 그대로: 센터 이름·안내·설정의 '문자 추가 안내'(비면 생략)·크롬 권장·학생 이름·링크·유출 금지) */
export function smsText(center: string, name: string, url: string, notice: string): string {
  const n = String(notice ?? "").replace(/\r\n/g, "\n").trim();
  return `[와이즈만 ${center}]

과학고 합격을 위한 개별 관리 링크를 보내드립니다.
이 링크를 통해 자소서 작성 및 예상질문 답변을 작성해 주세요.
${n ? n + "\n" : ""}* 모바일이 아닌 PC나 노트북 환경의 크롬 브라우저를 권장 드립니다.

${name} 학생의 링크

링크 주소 - ${url}
*개인 정보 및 합격 전략 노출을 방지하기 위해 링크를 외부 유출하지 말아주세요.`;
}
export const SMS_NOTICE_MAX = 1000;

/** 입학요강·기출 — 원본 학교 거르기 목록(SCIENCE_SCHOOLS 21개, 줄인 이름) */
export const MAT_SCHOOLS = ["서울과고", "한성과고", "세종과고", "경기북과고", "인천과고", "인천진산과고", "대전동신과고", "대구일과고", "부산과고", "부산일과고", "경남과고",
  "창원과고", "울산과고", "경북과고", "경산과고", "전북과고", "전남과고", "제주과고", "충북과고", "충남과고", "강원과고"] as const;
export const MAT_KIND_KO = { guide: "입학요강", exam: "기출문제" } as const;
export type MatKind = keyof typeof MAT_KIND_KO;
/** 파일 이름에서 학교 찾기: 원본은 줄인 이름('인천과고')이 그대로 든 파일만 찾았다. W-HUB 는 '과학고'를 '과고'로 줄여서도 찾는다(52번 4-8 S-7).
 *  '인천진산과고'가 '인천과고'보다 먼저 맞도록 긴 이름부터. 못 찾으면 '' */
export function matSchoolOf(fileName: string): string {
  const n = String(fileName ?? "").replace(/\s+/g, "").replace(/과학고등학교|과학고/g, "과고");
  return [...MAT_SCHOOLS].sort((a, b) => b.length - a.length).find((s) => n.includes(s)) ?? "";
}
/** 파일 이름의 연도(원본: 처음 나오는 20xx) */
export const matYearOf = (fileName: string): string => String(fileName ?? "").match(/(20\d{2})/)?.[1] ?? "";
