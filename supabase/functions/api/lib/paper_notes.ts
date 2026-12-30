// 문항의 옛 비고(paper_questions.note)를 세부 내용의 '[메모]' 줄로 — 0054 를 돌린 뒤 옛 서버에서 새로 적힌 비고까지(원장님 12-29, 총괄 12-30).
//   0054 가 옮긴 비고는 exam_analysis.question_note_moves 에 (줄 번호, 비고)로 남는다. 기록에 없는 비고 = 아직 안 옮긴 것 → 읽을 때 메모로 함께 읽고, 쓰기 앞에서 0054 와 같은 규칙으로 옮겨 적는다.
//   기록을 보는 까닭: 비고 값은 지우지 않으므로, 기록이 없으면 선생님이 지운 메모가 읽을 때마다 되살아난다.
import type { Tx } from "./db.ts";
import { PAPER_LIMIT, POINTS_ONLY, withNote } from "./paper_calc.ts";

/** 아직 옮기지 않은 비고(옮겼거나 비었으면 ''). paper_questions 를 별명 없이 읽는 select 안에서 쓴다 */
export const noteLeft = (tx: Tx) => tx`case when paper_questions.note ~ '\\S' and not exists (select 1 from exam_analysis.question_note_moves m
  where m.q_id = paper_questions.id and m.note = paper_questions.note) then paper_questions.note else '' end`;

/** 읽은 줄: 안 옮긴 비고는 세부 내용 아래 메모로(배점뿐이면 버림), 비고는 늘 빈 값. 합친 글이 한도를 넘어도 자르지 않고 그대로 보인다(저장할 때 알림) */
export const readNote = <T extends { content: string; note: string }>(q: T): T => ({ ...q, content: withNote(q.content, q.note), note: "" });

/** 쓰기 앞(시험을 잠근 뒤): 안 옮긴 비고를 세부 내용에 적고 기록한다 — 두 번째 0054 가 하는 일과 같음. 합치면 한도를 넘는 줄은 그대로 둔다(readNote 가 계속 보여 줌) */
export async function settleNotes(tx: Tx, paperId: number): Promise<void> {
  const rows = await tx`select id::int as id, content, ${noteLeft(tx)} as note from exam_analysis.paper_questions where paper_id = ${paperId} and note <> '' order by id`;
  for (const r of rows as unknown as { id: number; content: string; note: string }[]) {
    if (!r.note || POINTS_ONLY.test(r.note.trim())) continue;
    const after = withNote(r.content, r.note);
    if (after.length > PAPER_LIMIT.content) continue;
    await tx`insert into exam_analysis.question_note_moves (q_id, paper_id, before, note, after) values (${r.id}, ${paperId}, ${r.content}, ${r.note}, ${after})`;
    if (after !== r.content) await tx`update exam_analysis.paper_questions set content = ${after} where id = ${r.id}`;
  }
}

/** 통째로 다시 써 줄 번호가 바뀐 뒤: 이어 둔 비고 원본(notes)은 이미 본 것이라고 새 번호로 기록한다(지운 메모가 되살아나지 않게) */
export async function carryNotes(tx: Tx, paperId: number, notes: string[]): Promise<void> {
  if (!notes.length) return;
  await tx`insert into exam_analysis.question_note_moves (q_id, paper_id, before, note, after)
           select id, paper_id, content, note, content from exam_analysis.paper_questions where paper_id = ${paperId} and note ~ '\\S' and note = any(${notes}::text[])`;
}

/** 선생님이 세부 내용을 저장한 줄: 합치면 한도를 넘어 settleNotes 가 못 옮긴 비고도 이제 본 것이다 — 기록을 남겨, 지운 메모가 다시 읽을 때 붙지 않게 한다 */
export async function seenNotes(tx: Tx, ids: number[]): Promise<void> {
  if (!ids.length) return;
  await tx`insert into exam_analysis.question_note_moves (q_id, paper_id, before, note, after)
           select q.id, q.paper_id, q.content, q.note, q.content from exam_analysis.paper_questions q where q.id = any(${ids}::bigint[]) and q.note ~ '\\S'
             and not exists (select 1 from exam_analysis.question_note_moves m where m.q_id = q.id and m.note = q.note)`;
}
