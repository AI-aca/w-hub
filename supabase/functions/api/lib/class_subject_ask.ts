// 점수 · 기록이 든 수업의 과목, 또는 그런 과목의 구분(수학 · 과학 · 기타)을 바꿀 때 한 번 묻기(총괄 결정 12-31).
// 막는 것이 아니다: 아무것도 쓰지 않고 409 ask_records 와 물을 글을 준다. 화면이 그 글로 묻고, 바꾸겠다고 하면 with_records: true 를 붙여 다시 보낸다.
//   기록(class.records)은 회차 · 반에 달려 칸의 과목을 바꾸면 새 과목 것이 된다. 복습 테스트(class.review_scores)는 과목이 따로 적혀 있어 앞 과목에 남는다.
import type { Tx } from "./db.ts";
import { josa } from "./josa.ts";
import { fail } from "./util.ts";

const filled = (tx: Tx) => tx`num_nonnulls(r.att, r.book, r.beh, r.nt, r.hw, r.act, r.act_g, r.test, r.mock) > 0`;
const marked = (tx: Tx) => tx`(v.score is not null or v.state <> '응시')`;

/** 날짜별 수업의 반 칸: 과목을 to 로 바꾸기 전에(null = 비움) */
export async function askCellSubject(tx: Tx, sessionId: number, classId: number, from: { id: number; name: string } | null, to: number | null, body: Record<string, unknown>): Promise<void> {
  if (body.with_records === true) return;
  const [x] = await tx`select (select count(*)::int from class.records r where r.session_id = ${sessionId} and r.class_id = ${classId} and ${filled(tx)}) as n,
      (select count(distinct v.student_id)::int from class.review_scores v where v.session_id = ${sessionId} and v.class_id = ${classId} and v.subject_id = ${from?.id ?? null} and ${marked(tx)}) as rev,
      (select name from class.subjects where id = ${to}) as name`;
  if (!x.n) return;
  fail(`이 수업에 학생 ${x.n}명의 점수 · 기록이 있습니다. ${to == null ? "과목을 비우면 이 점수 · 기록은 어느 과목에도 들어가지 않습니다."
    : `과목을 바꾸면 이 점수 · 기록이 모두 ${josa(String(x.name), "으로")} 옮겨 갑니다.`}${x.rev && from ? ` 이 수업에서 본 복습 테스트 점수는 ${from.name}에 그대로 남습니다.` : ""}`, 409, "ask_records");
}

/** 설정 › 과목의 구분을 to 로 바꾸기 전에 */
export async function askSubjectCategory(tx: Tx, subjectId: number, name: string, from: string, to: string, body: Record<string, unknown>): Promise<void> {
  if (body.with_records === true) return;
  const [x] = await tx`select count(*)::int as n from (
      select r.student_id from class.records r join class.session_cells c on c.session_id = r.session_id and c.class_id = r.class_id where c.subject_id = ${subjectId} and ${filled(tx)}
      union select v.student_id from class.review_scores v where v.subject_id = ${subjectId} and ${marked(tx)}) q`;
  if (x.n) fail(`${name}에 학생 ${x.n}명의 점수 · 기록이 있습니다. 구분을 바꾸면 ${josa(from, "이")} 아니라 ${josa(to, "으로")} 셈해 총점과 석차가 달라질 수 있습니다.`, 409, "ask_records");
}
