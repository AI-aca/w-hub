// 학생에 새 자료를 잇기 전에(반 배정·입시 등록·성적 잇기·면접 칸 등): 보관하지 않은 학생인지 보고 그 줄을 FOR SHARE 로 잠근다.
//   보관하는 쪽(같은 학생 확인 되돌리기 — lib/merge_apply.ts)은 같은 줄을 FOR UPDATE 로 잠근 뒤 달린 자료를 센다. 두 잠금이 부딪혀 차례가 정해지므로
//   ① 잇기가 먼저면 보관하는 쪽이 그 자료를 세어 보관을 막고 ② 보관이 먼저면 잇기가 기다린 뒤 다시 읽어 '보관한 학생'으로 막힌다.
//   (외래 키 검사가 잡는 KEY SHARE 잠금은 status 만 바꾸는 update 와 부딪히지 않아 이 차례를 만들지 못한다.)
//   잠금 차례는 id 순(여럿을 함께 잠글 때 교착 피함).
import type { Tx } from "./db.ts";
import { fail } from "./util.ts";

export const ARCHIVED = "명단에서 뺀 학생입니다. 학생 화면에서 [명단에 다시 넣기]를 누른 뒤 하세요.";

/** ids 가 모두 이 작업공간의 보관 안 한 학생인지(아니면 실패). 그 줄들을 FOR SHARE 로 잠근다 */
export async function liveStudents(tx: Tx, ws: string, ids: string[]): Promise<void> {
  const want = [...new Set(ids)];
  if (!want.length) return;
  const rows = await tx`select id::text as id, status from people.students where id = any(${want}::uuid[]) and workspace_id = ${ws} order by id for share`;
  if (rows.length !== want.length) fail("이 작업공간의 학생이 아닌 것이 있습니다.");
  if (rows.some((r) => r.status !== "active")) fail(ARCHIVED, 409, "archived");
}
