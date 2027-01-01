// 내신 점수 셈(홈 내신 판 · 카드, 성적 입력의 '점수 빈 줄' 띠가 같이 씀): 한 학년도의 응시 줄(n) · 점수 넣은 줄(scored) ·
//   점수를 넣어야 하는 줄(need) · 그 가운데 점수가 빈 줄(blank) · 빈 줄이 하나라도 있는 학생 수(kids) · 빈 줄이 있는 시험 목록(exams — 많은 것부터).
//   명단에서 뺀 학생의 빈 줄도 need · blank · kids · exams 에서 뺀다(더 넣을 일이 없음 — 총괄 결정 01-01). 이미 넣은 점수는 그대로 센다.
//   미응시 · 휴회로 표시한 줄은 점수를 넣을 것이 아니라서 need · blank · kids · exams 에서 뺀다(n · scored 는 모든 줄 — 카드의 응시 줄 수). 사용 중인 과목 시험만(화면에서 고를 수 있는 것).
//   화면 시험 목록(naesinExams)의 rows · scored 합과 같은 조건을 한 번의 집계로(시험마다 따로 묻지 않음 — 홈 0.5초).
import type { Tx } from "./db.ts";

export interface BlankExam { center_id: number; center: string; subject: string; semester: number; period: string; n: number }
export interface NaesinCount { year: number; n: number; scored: number; need: number; blank: number; kids: number; exams: BlankExam[] }

export async function naesinCount(tx: Tx, ws: string, ids: number[], year: number): Promise<NaesinCount> {
  // 명부에 이어지지 않은 옛 줄은 이름 · 번호 · 학교로 한 사람을 가린다
  const rows = await tx`select grouping(x.id) = 1 as whole, x.center_id::int as center_id, c.name as center, x.subject, x.semester, x.period,
      count(a.id)::int as n, count(a.score)::int as scored, count(a.id) filter (where a.need)::int as need, count(a.id) filter (where a.need and a.score is null)::int as blank,
      count(distinct coalesce(a.student_id::text, concat_ws('|', a.taker_name, a.taker_no, a.school_id))) filter (where a.need and a.score is null)::int as kids
    from assess.assessments x
    join org.centers c on c.id = x.center_id
    left join (select t.*, coalesce(t.status, '') not in ('미응시', '휴회') and not (t.score is null and coalesce(p.status, 'active') <> 'active') as need
               from assess.attempts t left join people.students p on p.id = t.student_id) a on a.assessment_id = x.id and a.kind = 'naesin' and a.deleted_at is null
    where x.workspace_id = ${ws} and x.kind = 'naesin' and x.status = 'active' and x.center_id = any(${ids}::bigint[]) and x.school_year = ${year}
      and exists (select 1 from exam_analysis.subjects s where s.workspace_id = ${ws} and s.active and s.center_id = x.center_id and s.name = x.subject)
    group by grouping sets ((), (x.id, x.center_id, c.name, c.sort, x.subject, x.semester, x.period))
    order by count(a.id) filter (where a.need and a.score is null) desc, x.semester desc, (x.period = '기말') desc, c.sort, x.subject`;
  const all = rows.find((r) => r.whole);
  const exams = rows.filter((r) => !r.whole && r.blank > 0).map((r) => ({ center_id: r.center_id, center: r.center, subject: r.subject, semester: r.semester, period: r.period, n: r.blank } as BlankExam));
  return { year, n: Number(all?.n ?? 0), scored: Number(all?.scored ?? 0), need: Number(all?.need ?? 0), blank: Number(all?.blank ?? 0), kids: Number(all?.kids ?? 0), exams };
}
