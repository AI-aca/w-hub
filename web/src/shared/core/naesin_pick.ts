// 내신 조건 줄 공용 타입·기록 점 판정(docs/내신화면_서버.md naesinPick).
// 성적(scores_naesin)과 기출 분석(analysis) 두 영역이 서로 import 하지 않고 같은 모양을 쓴다.
export interface PickCenter { id: number; name: string; display_name: string }
export interface PickSubject { id: number; center_id: number; name: string; layout: string; sort: number; active: boolean }
export interface PickSchool { id: number; center_id: number; name: string; level: string; sort: number; active: boolean }
export interface ScoreMark { semester: number; period: string; school_id: number; grade_at: string; rows: number; scored: number }
export interface PaperMark { id: number; semester: number; period: string; school_id: number; grade: number; n: number; has_comment: boolean }
export interface NaesinMarks { scores: ScoreMark[] | null; papers: PaperMark[] | null }
export interface NaesinPickRes {
  centers: PickCenter[];
  subjects: PickSubject[];
  schools: PickSchool[];
  years: number[];
  marks: NaesinMarks | null;
  /** 홈페이지 보내기 설정이 서버에 있는지(옛 서버는 없음 = 잠그지 않음) */
  push_ready?: boolean;
}

/** 성적 기록 점(학교·학년·학교급에 맞는 줄 합계). null = 성적 권한/영역 없음 */
export function scoreMark(marks: NaesinMarks | null, f: { sem: number; period: string; school?: number; grade?: number; level?: string }): number | null {
  if (!marks || marks.scores === null) return null;
  let total = 0;
  for (const m of marks.scores) {
    if (m.semester !== f.sem || m.period !== f.period) continue;
    if (f.school && m.school_id !== f.school) continue;
    if (f.level && !m.grade_at.startsWith(f.level)) continue;
    if (f.grade && Number(m.grade_at.slice(1)) !== f.grade) continue;
    total += m.rows;
  }
  return total;
}

/** 문항 기록 점(특정 학교·학년 또는 조건 범위). null = 분석 권한/영역 없음 */
export function paperMark(marks: NaesinMarks | null, f: { sem: number; period: string; school?: number; grade?: number; exact?: boolean }): PaperMark | null | undefined {
  if (!marks || marks.papers === null) return null;
  if (f.exact) {
    if (!f.school || !f.grade) return undefined;
    return marks.papers.find((p) => p.semester === f.sem && p.period === f.period && p.school_id === f.school && p.grade === f.grade);
  }
  return marks.papers.find((p) => p.semester === f.sem && p.period === f.period && (!f.school || p.school_id === f.school) && (!f.grade || p.grade === f.grade));
}
