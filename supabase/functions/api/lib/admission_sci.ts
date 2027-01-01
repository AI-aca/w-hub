// 영재학교·과학고 입시 — 과학고 사이트(옛 과학고 저장소 eb11e38)에서 옮긴 이름·규칙(순수, DB 없음). 화면과 서버가 같이 쓴다(web/src/areas/admission/sciwords.ts). 6-8.
//   학생 링크 주소 규칙(52번 D-20 B안) · 배포용 문자 문구 · 입학요강·기출 파일의 학교·연도 찾기 · 합불 값.

/** 합불 값(원본 '합'·'불'·'대기', 빈 값 = 아직 안 정함) */
export const PASS_VALUES = ["", "대기", "합", "불"] as const;
/** 저장된 합불 값(합 · 불 · 대기)을 화면 · 백업 엑셀에 보이는 글로. 값은 그대로 두고 보일 때만 바꾼다. 빈 값은 빈 채로 */
export const passWord = (v: string): string => ({ 합: "합격", 불: "불합격", 대기: "발표 전" })[v] ?? v;
/** 합불 칸: 영재학교 1차·2차·최종(0017) · 과학고 1차·2차·최종(0015). 영재학교가 먼저(시험이 먼저, 떨어지면 과학고에 지원 — 원장님 12-08) */
export const PASS_KEYS = ["gifted_1st", "gifted_2nd", "gifted_final", "result_1st", "result_2nd", "result_final"] as const;
export const PASS_KO: Record<typeof PASS_KEYS[number], string> = {
  gifted_1st: "영재학교 1차 합불", gifted_2nd: "영재학교 2차 합불", gifted_final: "영재학교 최종 합불",
  result_1st: "과학고 1차 합불", result_2nd: "과학고 2차 합불", result_final: "과학고 최종 합불",
};
/** 학교 구분(화면에서 고르는 것). 칸 이름 앞부분: 영재학교 = gifted_, 과학고 = result_ */
export type SciKind = "gifted" | "sci";
export const KIND_KO: Record<SciKind, string> = { gifted: "영재학교", sci: "과학고" };
export const kindKeys = (k: SciKind) => (k === "gifted" ? ["gifted_1st", "gifted_2nd", "gifted_final"] as const : ["result_1st", "result_2nd", "result_final"] as const);
export const kindOf = (key: typeof PASS_KEYS[number]): SciKind => (key.startsWith("gifted_") ? "gifted" : "sci");
/** 영재학교 최종 합격이면 과학고에는 지원하지 않는다(원장님 12-08). 과학고 합불은 고칠 수 없고, 통계에서 과학고 지원·불합격에 넣지 않는다.
 *  이미 들어 있는 과학고 값은 지우지 않는다(사람이 넣은 값) — 화면이 눈에 띄게 표시한다. 영재학교 최종을 다른 값으로 바꾸면 다시 고칠 수 있다. */
export const giftedPassed = (r: { gifted_final?: string | null }) => r.gifted_final === "합";
export const SCI_SKIPPED = "영재학교 합격 — 과학고 지원 안 함";

/** 합불 줄(작업공간 A 의 두 구분 · 작업공간 B 는 result_* 만). 빈 값 = 화면의 '대기' */
export type PassRow = { gifted_school?: string | null; gifted_1st?: string | null; gifted_2nd?: string | null; gifted_final?: string | null;
  result_1st?: string | null; result_2nd?: string | null; result_final?: string | null };
/** 한 구분의 최종 합불이 아직 정해지지 않았는지: 최종이 합·불이 아니고 앞 단계 '불'로 잠기지 않음(화면 scilist·foreign_pass 의 잠금과 같음).
 *  '대기'도 아직 안 정함 — 1차를 '합'으로 넣으면 서버가 최종에 '대기'를 적는다(passCascade). 빈 칸만 세면 1차 합격 학생이 할 일에서 빠졌다(총괄 결정 12-24) */
const finalOpen = (a?: string | null, b?: string | null, c?: string | null) => c !== "합" && c !== "불" && a !== "불" && b !== "불";
/** 영재학교 쪽 최종이 아직 안 정해졌는지(영재학교 지원학교가 있을 때만) */
export const giftedOpen = (r: PassRow): boolean => !!(r.gifted_school ?? "").trim() && finalOpen(r.gifted_1st, r.gifted_2nd, r.gifted_final);
/** 합불 미입력(홈 '지원·합격 · 합불 미입력' 할 일과 지원·합격 목록 '합불 미입력' 칩이 같이 쓴다, 항목 117 뼈대 5).
 *  target = 정해진 (과학고·외고·국제고) 지원학교(미정이면 '') · fo = 작업공간 B.
 *  A = 영재학교 지원학교가 있고 그 최종이 합·불이 아니거나, 과학고 지원학교가 있고(영재학교 최종 합격 아님) 그 최종이 합·불이 아님. B = 지원학교가 있고 최종이 합·불이 아님 */
export function passOpen(r: PassRow, target: string, fo: boolean): boolean {
  const sci = !!target.trim() && finalOpen(r.result_1st, r.result_2nd, r.result_final);
  if (fo) return sci;
  return giftedOpen(r) || (!giftedPassed(r) && sci);
}
/** 결과가 아직 안 정해진 줄(처음 여는 입시 학년도 고르기 yearpick.ts): 합불 미입력(passOpen) + 지원학교를 아직 안 정해 최종도 없는 학생 */
export const yearOpen = (r: PassRow, target: string, fo: boolean): boolean =>
  passOpen(r, target, fo) || (!target.trim() && (fo || !giftedPassed(r)) && finalOpen(r.result_1st, r.result_2nd, r.result_final));
/** 최종 결과가 정해진 줄 = yearOpen 이 아님. 할 일(홈 네 묶음 · 목록의 '첨삭 대기' · '답 확인 대기' · '진단 전' 칩)에서 뺀다(총괄 결정 12-25).
 *  영재학교에서 떨어지고 과학고를 아직 안 정한 학생은 끝난 것이 아니다 */
export const resultDone = (r: PassRow, target: string, fo: boolean): boolean => !yearOpen(r, target, fo);

/** 학생 링크 주소(52번 D-20 B안): 옛 과학고 사이트와 같은 모양 '<사이트 주소>?student=<값>'.
 *  새 링크 값은 24자(영문·숫자·-·_), 옛 링크(영문 대소문자·숫자 10~15자)와 겹치지 않는다 — 학생용 화면(6-11)이 둘 다 받는다(옛 값은 student_aliases 'sci').
 *  siteBase = 학생용 화면 주소(쿼리·# 없이). */
export const LINK_PARAM = "student";
export const NEW_LINK_RE = /^[A-Za-z0-9_-]{24}$/;
/** 옛 링크로 받는 모양: 영문 대문자·소문자·숫자만으로 된 10~15자(대소문자 구별). 52번 L-5.
 *  근거는 원본 코드가 아니라 옛 DB 의 실제 값 모양(총괄 12-08 조회: 옛 링크 44개 모두 이 범위, 기호·한글 0).
 *  원본에는 만드는 방식이 둘이었다 — ① 지금 코드 `Math.random().toString(36).substring(2, 14)`(옛 과학고 저장소 eb11e38 backend_logic.js registerStudent·PDF 올리기)
 *  = 소문자·숫자 10~12자(9자 이하 0.8%), ② 대소문자·숫자가 섞인 12~15자(조회 11개) — ②를 만든 코드는 GitHub 에 없다(GAS 시절 Code.gs, 이력 삭제).
 *  모양은 미리 거르는 것일 뿐이고, 열리는지는 옮겨진 옛 값(student_aliases 'sci')과 글자 그대로 같은지로 정해진다.
 *  이 모양이 아닌 옛 값은 6-12 에서 옮기지 않고 목록으로 낸다(새 링크를 보냄) — 6-12 도 이 정규식을 쓴다.
 *  7단계(작업공간 B): 옛 외고 DB 의 실제 링크 52개 중 1개가 9자(나머지 10~12자, 모두 영숫자 — 문서 54 3-0·7-C 물리 스키마 조사)라 하한을 9자로 넓혔다.
 *  과학고 옛 값(student_aliases 'sci')은 그대로 10~15자만 연다(SCI_OLD_LINK_RE — 학생 링크 확인이 별칭 출처마다 따로 본다). */
export const OLD_LINK_RE = /^[A-Za-z0-9]{9,15}$/;
/** 과학고 옛 링크(별칭 출처 'sci')의 모양: 10~15자(6단계 그대로) */
export const SCI_OLD_LINK_RE = /^[A-Za-z0-9]{10,15}$/;
export function essayLink(siteBase: string, token: string): string {
  const base = siteBase.replace(/[?#].*$/, "");
  return `${base}?${LINK_PARAM}=${encodeURIComponent(token)}`;
}

/** 배포용 문자 문구(원본 copySmsTemplate 그대로: 센터 이름·안내·설정의 '문자 추가 안내'(비면 생략)·크롬 권장·학생 이름·링크·유출 금지)
 *  foreign = 작업공간 B(외고·국제고): 머리말은 코드에 적지 않고 설정(core.settings, 54번 E-8 ②)에서 받은 글자 head 를 그대로 쓴다(비면 머리말 줄 없음) · 학교 낱말은 '외고·국제고'.
 *  org = 작업공간 A 머리말의 작업공간 이름(화면이 DB 에서 받은 이름을 넘긴다 — 코드에 기관 이름을 적지 않음). 비면 머리말은 [센터] 만. */
export function smsText(center: string, name: string, url: string, notice: string, foreign?: { head: string }, org = ""): string {
  const n = String(notice ?? "").replace(/\r\n/g, "\n").trim();
  const o = String(org ?? "").trim();
  const head = foreign ? (foreign.head.trim() ? `[${foreign.head.trim()}]\n\n` : "") : `[${o ? `${o} ` : ""}${center}]\n\n`;
  return `${head}${foreign ? "외고·국제고" : "과학고"} 합격을 위한 개별 관리 링크를 보내드립니다.
이 링크를 통해 자소서 작성 및 예상질문 답을 작성해 주세요.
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
 *  '인천진산과고'가 '인천과고'보다 먼저 맞도록 긴 이름부터. 못 찾으면 ''
 *  schools = 작업공간 B(외고·국제고)의 학교 목록 — 코드에 학교 이름을 적지 않고 DB(admission.essay_schools)에서 읽어 넘긴다(서버 admMatList 가 보냄).
 *  주면 그 이름(띄어쓰기 뺀 것)이 파일 이름에 든 것 중 긴 이름부터 찾는다(과학고 줄임 규칙은 쓰지 않음). */
export function matSchoolOf(fileName: string, schools?: readonly string[], gifted?: readonly string[]): string {
  const byName = (list: readonly string[]) => {
    const n = String(fileName ?? "").replace(/\s+/g, "");
    return [...list].filter((s) => s.trim()).sort((a, b) => b.length - a.length).find((s) => n.includes(s.replace(/\s+/g, ""))) ?? "";
  };
  if (schools) return byName(schools);
  // 작업공간 A 영재학교(gifted — 서버 admMatList 가 학생 입시 정보에서 읽어 보냄): 온 이름 그대로 먼저 찾고, 없으면 과학고 줄임 규칙
  const g = gifted?.length ? byName(gifted) : "";
  if (g) return g;
  const n = String(fileName ?? "").replace(/\s+/g, "").replace(/과학고등학교|과학고/g, "과고");
  return [...MAT_SCHOOLS].sort((a, b) => b.length - a.length).find((s) => n.includes(s)) ?? "";
}
/** 파일 이름의 연도(원본: 처음 나오는 20xx) */
export const matYearOf = (fileName: string): string => String(fileName ?? "").match(/(20\d{2})/)?.[1] ?? "";
