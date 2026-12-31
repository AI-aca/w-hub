// 시행일을 고치면 저절로 채워진 학년도 새 시행일의 학교 학년으로 바꾼다(원장님 2026-12-30 "시험 본 날의 학교 학년" · 총괄 2027-01-01). 사람이 고친 학년과 옮겨 온 값은 그대로 둔다.
//   가르는 법(DB 칸을 더하지 않음): 응시 줄마다 학년을 마지막으로 정한 기록을 바뀐 내역(assess.attempt_log)에서 본다. 아래만 '저절로'이고, 그 기록의 학년이 지금 학년과 같을 때만이다.
//     ① 응시자 넣기(taker_add)가 채운 학년 — [점수 되돌리기]가 되살린 줄(back)은 앞서 사람이 고친 학년일 수 있어 뺀다. ② 시행일을 넣어 채운 'grade' 기록(action = 'auto').
//     action 을 적기 전의 ②는 같은 저장(같은 시각)의 시행일 기록으로 안다. ③ 엑셀로 넣은 줄은 가져오기 기록(exam_import)의 grades.
//   어느 것도 아니면(기록 없음 — 옮겨 온 시험 등) 가를 수 없는 것으로 보고 바꾸지 않는다.
import type { Tx } from "./db.ts";
import { gradeOnDay } from "./mock_grade.ts";
import { examTags } from "./mock_data.ts";
import { tagged } from "./same_name.ts";

export const AUTO = "auto";
export interface Regrade { a: number; sid: string; name: string; was: string; to: string }
/** 시행일을 day 로 바꾸면 학년이 바뀌는 줄. 시행일을 지울 때는 셈할 날이 없어 바꾸지 않는다. 시험 줄을 잠근 뒤에 부른다 */
export async function regradeRows(tx: Tx, examId: number, day: string): Promise<Regrade[]> {
  if (!day) return [];
  const rows = await tx`
    select a.id::int as a, a.student_id::text as sid, s.name, s.entry_year::int as entry, a.grade_at as was
    from assess.attempts a join people.students s on s.id = a.student_id
      left join lateral (select l.field, l.action, l.after, l.at, l.email from assess.attempt_log l
                         where l.assessment_id = a.assessment_id and l.attempt_id = a.id and l.field in ('grade', 'taker_add') order by l.id desc limit 1) w on true
    where a.assessment_id = ${examId} and coalesce(a.grade_at, '') <> '' and case w.field
      when 'taker_add' then w.after ->> 'grade' = a.grade_at and w.after -> 'back' is null
      when 'grade' then w.after #>> '{}' = a.grade_at and (w.action = ${AUTO} or exists (select 1 from assess.attempt_log d
        where d.assessment_id = a.assessment_id and d.attempt_id is null and d.field in ('exam.date', 'config_save') and d.at = w.at and d.email = w.email))
      else exists (select 1 from assess.attempt_log d where d.assessment_id = a.assessment_id and d.field = 'exam_import' and d.after -> 'grades' ->> a.id::text = a.grade_at) end
    order by s.name, a.id for update of a`;
  return rows.flatMap((r) => {
    const to = gradeOnDay(r.entry as number | null, day) ?? "";
    return r.entry == null || to === r.was ? [] : [{ a: r.a as number, sid: r.sid as string, name: r.name as string, was: r.was as string, to }];
  });
}
/** 물음 창에 보일 것: 몇 명 · 누가 어느 학년에서 어느 학년으로(20명까지) */
export async function regradeAsk(tx: Tx, examId: number, l: Regrade[]) {
  const tags = await examTags(tx, examId, l.map((x) => x.sid));
  return { n: l.length, list: l.slice(0, 20).map((x) => ({ who: tagged(tags, x.sid, x.name), was: x.was, to: x.to })) };
}
/** 학년을 바꾸고 줄마다 바뀐 내역에 앞 학년 → 새 학년을 남긴다 */
export async function regrade(tx: Tx, examId: number, l: Regrade[], by: string): Promise<void> {
  if (!l.length) return;
  const ids = l.map((x) => x.a), to = l.map((x) => x.to), was = l.map((x) => x.was);
  await tx`update assess.attempts a set grade_at = nullif(x.g, ''), ver = a.ver + 1, updated_at = now(), updated_by = ${by} from unnest(${ids}::bigint[], ${to}::text[]) as x(id, g) where a.id = x.id`;
  await tx`insert into assess.attempt_log (assessment_id, attempt_id, field, action, before, after, email)
           select ${examId}, x.id, 'grade', ${AUTO}, to_jsonb(x.b), to_jsonb(x.g), ${by} from unnest(${ids}::bigint[], ${was}::text[], ${to}::text[]) with ordinality as x(id, b, g, ord) order by x.ord`;
}
