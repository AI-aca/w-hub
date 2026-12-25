// 할 일에서 빼는 등록 줄(총괄 결정 12-25): 끝낸 등록 · 보관한 학생 · 최종 결과가 정해진 학생(lib/admission_sci.ts resultDone).
//   목록 동작(admEssayList · admIqList)의 review_wait 가 쓴다 — 홈(core/home.ts)은 이미 읽은 줄에 같은 resultDone 을 건다. 학생 한 명 화면은 쓰지 않는다(그대로 보임).
import type { Tx } from "./db.ts";
import { isForeign } from "./admission_scope.ts";
import { UNASSIGNED } from "./admission_essaysave.ts";
import { type PassRow, resultDone } from "./admission_sci.ts";

export async function doneTracks(tx: Tx, ws: string, tids: number[]): Promise<Set<number>> {
  if (!tids.length) return new Set();
  const rows = await tx`select t.id::int as id, (t.status <> 'active' or s.status <> 'active') as closed, p.result_1st, p.result_2nd, p.result_final,
      p.gifted_school, p.gifted_1st, p.gifted_2nd, p.gifted_final,
      coalesce((select x.school_name from admission.targets x where x.track_id = t.id order by x.sort, x.id limit 1), '') as target
    from people.student_tracks t join people.students s on s.id = t.student_id left join admission.profiles p on p.track_id = t.id
    where t.id = any(${tids}::bigint[])`;
  const fo = isForeign(ws);
  return new Set(rows.filter((r) => r.closed || resultDone(r as PassRow, r.target === UNASSIGNED ? "" : String(r.target), fo)).map((r) => r.id as number));
}
