// 합격 사례(6-6) — 서버와 화면이 같이 쓰는 이름·분류·글자 정리(순수 함수, DB·Deno 없음). 화면은 web/src/areas/admission/exwords.ts 로 가져다 쓴다.
// 원본: 생기부분석 화면(7f88baf index.html 925~)의 OUT_KO·CAT_KO·CAT_TEXT·CAT_NAME·exN·exPerson, 서버(v33)의 EX_OUT·EX_TEXT·EX_NAME·exNorm. 52번 4-3.
// 화면 고르기 목록(CAT_TEXT 17 + CAT_NAME 6)은 원본 화면 그대로. 서버가 받는 분류는 원본 서버처럼 옛 분류(seteuk_deep 등)도 받는다(옛 자료 옮기기·수정 때).

/** 합격 구분(원본 OUT_KO) */
export const OUT_KO: Record<string, string> = { sci_doc: "과학고 서류 합격", sci_final: "과학고 최종 합격", gifted_doc: "영재학교 서류 합격", gifted_final: "영재학교 최종 합격" };
export const OUTCOMES = Object.keys(OUT_KO);

/** 분류 이름(원본 CAT_KO, 28종) */
export const CAT_KO: Record<string, string> = {
  seteuk_math: "수학 세특", seteuk_sci: "과학 세특", rec_math: "수학 교사 추천", rec_sci: "과학 교사 추천", rec_info: "정보·기타 교사 추천",
  group_project: "협업·공동체", debate: "의사소통·토론", leadership: "리더십 역량", officer_roles: "학생회·임원", sci_research: "과학 탐구 주제",
  math_research: "수학 탐구 주제", seteuk_deep: "(이전) 세특 탐구 깊이", behavior_gifted: "행동특성 종합의견", interest_activity: "진로·체험 활동",
  group_debate: "(이전) 협업·토론", leadership_roles: "(이전) 리더십·임원", teacher_top_rec: "(이전) 교사 추천 표현", clubs: "동아리 이름",
  sci_awards: "수상·대회 이름", books_mathsci: "수학·과학 도서", books_general: "인문·일반 도서", career: "진로 희망", help_share: "나눔·배려",
  rule_comply: "규칙 준수·성실", peer_good: "교우관계 우수", study_proactive: "주도적 탐구태도", arts_sports: "예체능 활동", all_awards: "수상 이름(전체)",
};
/** 화면에서 고를 수 있는 문장형(원본 CAT_TEXT 17) · 이름형(CAT_NAME 6) */
export const CAT_TEXT = ["sci_research", "math_research", "seteuk_math", "seteuk_sci", "behavior_gifted", "interest_activity", "rec_math", "rec_sci", "rec_info",
  "study_proactive", "group_project", "debate", "help_share", "leadership", "rule_comply", "officer_roles", "peer_good"];
export const CAT_NAME = ["clubs", "sci_awards", "books_mathsci", "books_general", "career", "all_awards"];
/** 서버가 받는 분류(원본 서버 EX_TEXT 21 · EX_NAME 6 — 옛 문장형 4종 포함. arts_sports 는 원본 서버도 받지 않음) */
const SERVER_TEXT = [...CAT_TEXT, "seteuk_deep", "group_debate", "leadership_roles", "teacher_top_rec"];
/** 분류 → 문장형(text)·이름형(name). 받지 않는 분류면 "" */
export const kindOf = (cat: string): "text" | "name" | "" => (SERVER_TEXT.includes(cat) ? "text" : CAT_NAME.includes(cat) ? "name" : "");

/** 빈칸 정리(원본 exNorm·exN) */
export const exNorm = (s: unknown): string => String(s ?? "").replace(/\s+/g, " ").trim();
/** 사례 한 줄 길이(원본 서버 2~800자) */
export const EX_MIN = 2, EX_MAX = 800;

/** 파일 이름 → 합격자 이름(원본 exPerson): .pdf 빼기 → 앞의 [..] 표지 빼기 → 첫 괄호부터 끝까지 빼기 → 남은 글자(비면 원래 이름) */
export function exPerson(fileName: string): string {
  const raw = String(fileName ?? "").replace(/\.pdf$/i, "");
  const n = raw.replace(/^(\s*\[[^\]]*\])+\s*/, "").replace(/[（(].*$/, "").trim();
  return n || raw.trim();
}
/** 학교 짧은 이름: 끝의 '중학교' → '중'(원본 sch), 40자까지 */
export const schShort = (v: unknown): string => exNorm(v).replace(/중학교$/, "중").slice(0, 40);
/** 보관 이름(원본 exemplarRename 규칙): '합격자 이름 학교 합격 구분', 파일 이름에 못 쓰는 글자 빼고 200자까지 */
export const exDisplayName = (person: string, school: string, outcome: string): string =>
  exNorm([exNorm(person), schShort(school), OUT_KO[outcome] ?? ""].filter(Boolean).join(" ")).replace(/[\\/:*?"<>|]/g, "").slice(0, 200);

/** 생기부 앞부분(4,000자)에서 학교 이름 찾기 — 'OO중학교' 중 가장 많이 나온 것(같으면 먼저 나온 것). 못 찾으면 "".
 *  원본은 AI 에게 물었다(서버 exemplarSchool). W-HUB 는 AI 를 부르지 않고 글자에서 찾는다(52번 4-7 X-3). 못 찾으면 원본처럼 직접 넣는다 */
export function findSchool(text: string): string {
  const head = String(text ?? "").slice(0, 4000);
  const n = new Map<string, number>();
  for (const m of head.matchAll(/([가-힣A-Za-z0-9]{1,20}?(?:부설|사범대학부속|대학교부설)?중학교)/g)) {
    const k = m[1].replace(/^(?:학교명|학교|출신)/, "");
    if (k.length >= 4) n.set(k, (n.get(k) ?? 0) + 1);
  }
  let best = "", most = 0;
  for (const [k, c] of n) if (c > most) { best = k; most = c; }
  return schShort(best);
}
