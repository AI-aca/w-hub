// 외고·국제고(작업공간 B) 입시의 순수 계산(160점 글자·동점자 정렬·반별 인원·체크리스트 배제 사항·모의면접 칸 시각)은 서버와 한 파일을 같이 쓴다
// (supabase/functions/api/lib/admission_foreign.ts — 원본 대조 차이 0 시험이 지키는 곳). 화면은 여기서 가져다 쓴다. 7단계 PR 7-B.
export * from "../../../../supabase/functions/api/lib/admission_foreign";
/** 지원학교를 아직 정하지 않은 학생의 자소서 꼬리표(서버 lib/admission_essaysave.ts UNASSIGNED 와 같은 글자) */
export const UNASSIGNED = "지원학교 미정";
/** 작업공간 B(외고·국제고)인지 — 센터 고르기·영재학교 칸·400점 진단을 숨기는 갈림 */
export const isFo = (ws: string): boolean => ws === "yonsei";
/** 학급 고르기(원본 A반·B반·C반, 빈 값 = 미정) — 학생 등록 창과 같은 값(shared/core/adm_fields.ts) */
export { FO_CLASSES as CLASSES } from "../../shared/core/adm_fields";
/** 화면에 보이는 지원학교: 비었거나 '지원학교 미정' 꼬리표면 빈 값(→ 빨간 '미지정') */
export const foTarget = (t: string | null | undefined): string => (!t || t === UNASSIGNED ? "" : t);
/** 160점 글자('158.8점') · 점수가 같을 때 견주는 성적 네 개(3학년 2학기 국어 · 사회, 3학년 1학기 국어 · 사회) — 한 칸에 둘을 묶지 않고 따로 적는다 */
export const foPt = (total: number): string => `${total.toFixed(1).replace(".0", "")}점`;
export const foTie = (tb: string): string => tb.split("-").slice(0, 4).join("-");
export const TIE = "동점일 때 보는 성적";
/** 그 네 글자가 무엇인지(칸에 올렸을 때) */
export const tieTitle = (tb: string): string => { const g = tb.split("-"); return ["3학년 2학기 국어", "3학년 2학기 사회", "3학년 1학기 국어", "3학년 1학기 사회"].map((k, i) => `${k} ${g[i] || "미정"}`).join(" · "); };
