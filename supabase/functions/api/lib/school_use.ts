// 그 학교를 쓰는 자료 세기(관리 › 학교 [삭제] 전 — 옛 내신 saveSchools 는 시험 기록이 있는 학교를 지우지 못하게 막았다). 하나라도 있으면 지우지 않는다.
//   번호(school_id)로 묶인 표 넷: 내신 성적 · 기출 분석 · 기출 분석 이전 버전 · 기출 AI 분석(모두 외래 키 — DB 도 막는다).
//   이름 글자로만 적힌 표: 학생 · 일일보고 · 입시(지원학교 · 자소서 문항 · 자소서 · 첨삭 · 예상질문 · 모의면접 · 자료실 · 합격 사례).
//   같은 이름의 학교가 또 있으면 이름만 적힌 자료는 남는 학교의 것이다 — 학생은 센터로 가르고(school_rename.ts 와 같은 셈), 센터가 없는 나머지는 세지 않는다(둘로 들어간 학교의 하나는 지울 수 있게).
import { schoolName } from "./contact.ts";
import type { Tx } from "./db.ts";

interface School { id: number; name: string; center_id: number | null }
export interface SchoolUse { what: string; n: number; unit: string }

export async function schoolUse(tx: Tx, ws: string, s: School): Promise<SchoolUse[]> {
  const out: SchoolUse[] = [], put = (what: string, n: number, unit = "건") => { if (n > 0) out.push({ what, n, unit }); };
  const name = schoolName(s.name);
  const twins = (await tx`select name, center_id::int as c from org.schools where workspace_id = ${ws} and id <> ${s.id}`).filter((x) => schoolName(x.name) === name).map((x) => x.c as number | null);
  const mine = (c: number | null) => !twins.length || c === s.center_id || (s.center_id == null && !twins.includes(c));
  const kids = (await tx`select school_name, center_id::int as c, status, count(*)::int as n from people.students where workspace_id = ${ws} and school_name <> '' group by 1, 2, 3`)
    .filter((x) => schoolName(x.school_name) === name && mine(x.c as number | null)), sum = (L: { n?: unknown }[]) => L.reduce((a, x) => a + Number(x.n), 0);
  put("학생", sum(kids.filter((x) => x.status === "active")), "명"); put("명단에서 뺀 학생", sum(kids.filter((x) => x.status !== "active")), "명");
  const [n] = await tx`select
    (select count(*)::int from assess.attempts where school_id = ${s.id} and deleted_at is null) as rows,
    (select count(*)::int from assess.attempts where school_id = ${s.id} and deleted_at is not null) as gone,
    (select count(*)::int from exam_analysis.papers where school_id = ${s.id}) as papers,
    (select count(*)::int from exam_analysis.paper_backups where school_id = ${s.id}) as backups,
    (select count(*)::int from exam_analysis.ai_runs where school_id = ${s.id}) as runs`;
  put("내신 성적", n.rows); put("삭제한 내신 성적", n.gone); put("기출 분석", n.papers); put("기출 분석 이전 버전", n.backups); put("기출 AI 분석", n.runs);
  if (twins.length) return out;
  const of = tx`(select t.id from people.student_tracks t join people.students k on k.id = t.student_id where k.workspace_id = ${ws})`;
  const named = await tx`
    select 1 as o, '일일보고' as what, school_name as name, count(*)::int as n from daily.entries where workspace_id = ${ws} group by 3
    union all select 2, '지원학교', school_name, count(*)::int from admission.targets where track_id in ${of} group by 3
    union all select 2, '지원학교', gifted_school, count(*)::int from admission.profiles where track_id in ${of} group by 3
    union all select 3, '학교별 자소서 문항', school_name, count(*)::int from admission.essay_schools where workspace_id = ${ws} group by 3
    union all select 4, '자소서', school_name, count(*)::int from admission.essays where track_id in ${of} group by 3
    union all select 5, '자소서 첨삭 · AI 기록', school_name, count(*)::int from admission.essay_feedback where track_id in ${of} group by 3
    union all select 5, '자소서 첨삭 · AI 기록', school_name, count(*)::int from admission.annotations where track_id in ${of} group by 3
    union all select 5, '자소서 첨삭 · AI 기록', school_name, count(*)::int from admission.ai_results where track_id in ${of} group by 3
    union all select 6, '공통 예상질문', school_name, count(*)::int from admission.common_interview_questions where workspace_id = ${ws} group by 3
    union all select 6, '공통 예상질문', school_name, count(*)::int from admission.common_interview_flags where workspace_id = ${ws} group by 3
    union all select 7, '모의면접 학교', school_name, count(*)::int from admission.mock_interview_schools where workspace_id = ${ws} group by 3
    union all select 8, '입시 자료실', school_name, count(*)::int from admission.materials where workspace_id = ${ws} group by 3
    union all select 9, '합격 사례', school_name, count(*)::int from admission.exemplar_files where workspace_id = ${ws} group by 3
    order by 1`;
  const by = new Map<string, number>();
  for (const r of named) if (schoolName(r.name) === name) by.set(r.what as string, (by.get(r.what as string) ?? 0) + Number(r.n));
  for (const [what, k] of by) put(what, k);
  return out;
}
/** '학생 12명 · 내신 성적 30건' */
export const useText = (L: SchoolUse[]): string => L.map((x) => `${x.what} ${x.n}${x.unit}`).join(" · ");
