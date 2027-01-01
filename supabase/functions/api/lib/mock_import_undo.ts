// 모의고사 엑셀 가져오기의 '답만 잃은 뒤'(틀191). 가져오기는 여러 줄을 한 번에 넣으므로, 고친 엑셀을 다시 올려도 어느 줄이 어느 줄인지 알아서 고치지 않고 사람에게 묻는다:
//   앞 것을 이 파일로 바꾸기(swap) = 앞 가져오기가 넣은 것만 되돌린 뒤 이 파일을 넣음 · 앞 것은 그대로 두고 넣기(keep) = 전처럼 넣음.
//   어느 가져오기였는지는 다시 보내기 열쇠(core.resends)에 남긴 바뀐 내역 번호(exam_import 한 줄)로 찾는다. 그 가져오기가 바꾼 칸은 같은 때(at)에 남은 'import' 기록이 모두 갖고 있다.
//   그 뒤에 누가 그 시험을 조금이라도 바꿨으면(바뀐 내역에 더 새 줄이 있거나 실전특강이 그 시험을 쓰기 시작함) 바꾸지 않는다(touched).
import type { Tx } from "./db.ts";
import type { Me } from "./auth.ts";
import { log } from "./audit.ts";
import { clearOldLink, examOf, SUBJ, type Subj } from "./mock_data.ts";
import { bumpExam, itemRows, setLog } from "./mock_setup.ts";

export interface SentImport { log_id: number; exam_id: number; school_year: number; round: number; title: string; file: string; new_exam: boolean; set_items: Subj[]; changed: number; rows: number; touched: boolean }

/** 바뀐 내역 번호 → 그 가져오기(그 시험이 그사이 삭제됐으면 null) */
export async function sentImport(tx: Tx, ws: string, logId: number): Promise<SentImport | null> {
  const [r] = await tx`select l.after, e.id::int as exam_id, e.school_year, e.round, e.title,
                              exists (select 1 from assess.attempt_log n where n.assessment_id = e.id and n.id > l.id) or exists (select 1 from class.term_mocks m where m.assessment_id = e.id)
                                or exists (select 1 from class.course_mocks m where m.assessment_id = e.id) as touched
                       from assess.attempt_log l join assess.assessments e on e.id = l.assessment_id
                       where l.id = ${logId} and l.field = 'exam_import' and e.workspace_id = ${ws} and e.kind = 'mock' and e.status = 'active'`;
  if (!r) return null;
  const a = (r.after ?? {}) as Record<string, unknown>, fresh = a.new_exam === true;
  return { log_id: logId, exam_id: r.exam_id, school_year: r.school_year, round: r.round, title: r.title, file: String(a.file ?? ""), new_exam: fresh,
    set_items: SUBJ.filter((s) => !fresh && Array.isArray(a.set_items) && a.set_items.includes(s)), changed: Number(a.changed ?? 0), rows: Number(a.rows ?? 0), touched: r.touched };
}

/** 앞 가져오기를 되돌린다(부르기 전에 그 시험 줄을 잠그고 touched 를 다시 본다). 새로 만든 시험은 삭제(표시만 — mockDelete 와 같음),
 *  이미 있던 시험은 그 가져오기가 바꾼 점수를 앞 값으로 · 그때 새로 들어온 응시자를 삭제 · 비어 있던 자리에 넣은 문항을 삭제. 모두 바뀐 내역에 남는다 */
export async function undoImport(tx: Tx, ws: string, s: SentImport, me: Me): Promise<void> {
  const id = s.exam_id;
  if (s.new_exam) {
    await clearOldLink(tx, id);
    await tx`update assess.assessments set status = 'deleted', ver = ver + 1, updated_at = now(), updated_by = ${me.email} where id = ${id}`;
    await setLog(tx, id, "exam_delete", { school_year: s.school_year, round: s.round, title: s.title }, null, me.email);
  } else {
    // 그때 새로 들어온 응시자(그 가져오기와 같은 때에 만들어진 줄): 응시자 삭제와 같은 기록을 남기고 지운다
    const came = await tx`select a.id::int as id, a.student_id::text as student_id, coalesce(c.name, '') as center, coalesce(a.grade_at, '') as grade,
                                 (select count(*)::int from assess.item_scores x where x.attempt_id = a.id and x.score is not null) as n
                          from assess.attempts a left join org.centers c on c.id = a.center_id
                          where a.assessment_id = ${id} and a.created_at = (select at from assess.attempt_log where id = ${s.log_id}) order by a.id`;
    const ids = came.map((t) => t.id as number);
    for (const t of came) await setLog(tx, id, "taker_remove", { id: t.id, student_id: t.student_id, keep: !t.student_id, center: t.center, grade: t.grade, n: t.n }, null, me.email, { attempt_id: t.id });
    if (ids.length) {
      await tx`insert into assess.attempt_log (assessment_id, attempt_id, item_id, field, before, email)
               select ${id}, attempt_id, item_id, 'taker_delete', to_jsonb(score), ${me.email} from assess.item_scores where attempt_id = any(${ids}::bigint[]) and score is not null order by attempt_id, item_id`;
      await tx`delete from assess.attempts where id = any(${ids}::bigint[])`;
    }
    // 있던 응시자의 점수: 그 가져오기 바로 앞 값으로
    await tx`with c as (select l.attempt_id, l.item_id, l.before, l.after from assess.attempt_log l join assess.attempt_log i on i.id = ${s.log_id}
                        where l.assessment_id = ${id} and l.field = 'import' and l.at = i.at and l.email = i.email and l.attempt_id is not null and l.item_id is not null),
                  g as (insert into assess.attempt_log (assessment_id, attempt_id, item_id, field, before, after, email)
                        select ${id}, attempt_id, item_id, 'revert', after, before, ${me.email} from c),
                  d as (delete from assess.item_scores x using c where x.attempt_id = c.attempt_id and x.item_id = c.item_id and coalesce(c.before, 'null'::jsonb) = 'null'::jsonb)
             update assess.item_scores x set score = (c.before #>> '{}')::numeric, ver = x.ver + 1, updated_at = now(), updated_by = ${me.email}
             from c where x.attempt_id = c.attempt_id and x.item_id = c.item_id and coalesce(c.before, 'null'::jsonb) <> 'null'::jsonb`;
    for (const key of s.set_items) {
      const its = await itemRows(tx, id, key);
      for (const [i, it] of its.entries()) await setLog(tx, id, "item_delete", { s: key, no: it.no, area: it.area, max: it.max, after_no: i ? its[i - 1].no : "", scores: [], logs: [] }, null, me.email, { item_id: it.id });
      await tx`delete from assess.items where id = any(${its.map((x) => x.id)}::bigint[])`;
    }
    await bumpExam(tx, id, me.email, ["math", "sci"]);
  }
  await log(tx, me.email, "모의고사 가져오기 되돌림", { id, school_year: s.school_year, round: s.round, new_exam: s.new_exam, file: s.file, changed: s.changed }, ws, "scores_mock");
}

/** 바꾸기 직전: 그 시험 줄을 잠그고 다시 본다. 그사이 바뀌었으면 null */
export async function holdSent(tx: Tx, ws: string, s: SentImport): Promise<SentImport | null> {
  await examOf(tx, ws, s.exam_id, true);
  const now = await sentImport(tx, ws, s.log_id);
  return now && !now.touched ? now : null;
}
