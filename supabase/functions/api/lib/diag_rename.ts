// 명부 학생과 이은 진단 응시의 이름을 고칠 때: 다른 사람이면 이음도 풀어야 앞 학생 화면에 그 점수가 남지 않는다.
//   오타를 고치는 때도 있으므로 저절로 풀지 않고 묻는다(풀기 cut · 그대로 두기 keep · 취소 = 저장하지 않음).
//   이은 학생의 이름과 같아지는 고침(띄어쓰기만 다른 것 포함)은 묻지 않는다. 학년 · 학급 · 응시일만 고칠 때도 묻지 않는다.
import type { Tx } from "./db.ts";
import { log } from "./audit.ts";
import { DIAG } from "./diag_data.ts";
import { dropFromDecision, lockDiagLinks, nameOf } from "./merge_diag.ts";
import { fail } from "./util.ts";

export type LinkAsk = { name: string; name_no: number };

/** 응시 줄을 잠그기 전에: 이음을 풀 때만 같은 학생 확인의 잠금을 먼저 잡는다(잇기 · 되돌리기와 같은 차례) */
export async function lockForRename(tx: Tx, ws: string, link: unknown): Promise<void> {
  if (link === "cut") await lockDiagLinks(tx, ws);
}

/** 응시 줄을 잠근 뒤, 이름을 쓰기 전에. 물어야 하면 이은 학생을 돌려준다(이때 아무것도 쓰지 않는다). 풀기면 여기서 푼다 */
export async function renameLink(tx: Tx, o: { ws: string; id: number; was: string; now: string; link: unknown; by: string }): Promise<LinkAsk | null> {
  if (nameOf(o.was) === nameOf(o.now)) return null;
  const [s] = await tx`select s.id::text as id, s.name, s.name_no::int as name_no from assess.attempts a join people.students s on s.id = a.student_id where a.id = ${o.id}`;
  if (!s || nameOf(s.name as string) === nameOf(o.now) || o.link === "keep") return null;
  if (o.link === "ask") return { name: s.name as string, name_no: s.name_no as number };
  // 물을 줄 모르는 옛 화면: 모르는 사이에 앞 학생에게 남기지 않도록 막는다
  if (o.link !== "cut") fail("명부 학생과 이은 응시입니다. 화면을 새로 고침한 뒤 이름을 고쳐 주세요.", 409, "linked");
  await tx`update assess.attempts set student_id = null where id = ${o.id}`;
  await dropFromDecision(tx, o.ws, o.id);
  await log(tx, o.by, "진단 응시 이음 풀기", { id: o.id, was: s.id }, o.ws, DIAG);
  return null;
}
