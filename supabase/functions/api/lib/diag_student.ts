// 학생 한 명의 온라인 진단 응시(관리 › 같은 학생 확인에서 이은 것만). 학생 화면 [온라인 진단] 탭(areas/students/records.ts)과 탭 상태 줄(lib/student_summary.ts)이 같은 줄을 센다.
//   제출한 응시만, 삭제 표시한 응시는 뺀다(진단 화면의 성적표 목록과 같은 줄). 볼 수 있는지는 부르는 쪽이 areaOpen 'scores_diag' 로 본다.
import type { Tx } from "./db.ts";

export interface DiagRow { id: number; paper_id: number; paper: string; date: string; grade: string; class_name: string; total: number | null; max: number | null; grade_status: string }
export async function diagRowsOf(tx: Tx, ws: string, sid: string): Promise<DiagRow[]> {
  return (await tx`select a.id::int as id, p.id::int as paper_id, p.name as paper, coalesce(to_char(a.test_date, 'YYYY-MM-DD'), '') as date, coalesce(a.grade_at, '') as grade, a.class_name,
      a.total_score::float8 as total, a.max_score::float8 as max, a.grade_status
    from assess.attempts a join assess.assessments x on x.id = a.assessment_id join bank.papers p on p.assessment_id = x.id
    where a.student_id = ${sid} and a.kind = 'diag' and a.status = 'submitted' and a.deleted_at is null and x.workspace_id = ${ws}
    order by a.test_date desc nulls last, a.id desc`) as unknown as DiagRow[];
}
