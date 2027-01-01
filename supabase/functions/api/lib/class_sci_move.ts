// 과학 반 바꾸기(0060, 짜임 문서 13절). 과학 반이 바뀌는 길은 모두 여기를 지난다: 반 옮기기(areas/class/moves.ts) · 반편성 표(roster.ts) · 새학기 적용(next.ts).
//   과학 반 칸(enrollments.sci_class_id)과 과학 반 이력(class_moves.track = '과학')이 어긋나지 않게 늘 함께 쓴다.
//   수학 반과 같으면 칸을 비운다. 비울 때도 줄 하나(to_class 빈 값)를 남겨 그날부터 지금 반을 따르게 한다.
import type { Tx } from "./db.ts";
import { lastTurn, liveMoves, type MoveRow } from "./class_on.ts";
import { addMove, moveDateOk, type MoveKind, movesOf } from "./class_move.ts";
import { classNameOf, enrollLog } from "./class_log.ts";
import { mustOwnMove, mustOwnTo, type TeacherScope } from "./class_change.ts";
import { refsOf } from "./scope.ts";
import { SAME_AS_MATH } from "./class_sci.ts";
import { fail } from "./util.ts";

export const NO_MATH = "수학 반이 없는 학생입니다. 수학 반을 먼저 정하세요.";
export const NOT_SPLIT = "이 과정은 수학 반과 과학 반을 따로 두지 않습니다. 설정의 과정에서 켤 수 있습니다.";
const lastDay = (moves: MoveRow[]) => moves.reduce((d, m) => (m.on_date > d ? m.on_date : d), "");

export interface SciAt { course_id: number; student_id: string; on_date: string; kind: MoveKind; note: string }
/** 과학 반을 to 로(비면 '수학 반과 같음'): 칸 + 이력 한 줄. 이미 그 값이면 아무것도 하지 않는다(null). 줄 번호(ver)는 부른 쪽이 올린다.
 *  수학 반을 옮기며 따라 적는 줄은 과학 반의 마지막 이력보다 앞설 수 없어 그 날짜로 맞춘다(바로잡아 없던 것이 된 줄은 세지 않는다 — 바로잡은 날부터 옮겨지던 것) */
export async function putSci(tx: Tx, email: string, at: SciAt, from: number | null, to: number | null): Promise<MoveRow | null> {
  if (from === to) return null;
  const last = lastDay(liveMoves(await movesOf(tx, at.course_id, at.student_id, true)));
  const row = await addMove(tx, email, { ...at, on_date: last > at.on_date ? last : at.on_date, from_class: from, to_class: to }, true);
  await tx`update class.enrollments set sci_class_id = ${to} where course_id = ${at.course_id} and student_id = ${at.student_id}`;
  return row;
}
/** 수학 반이 math 로 바뀐 뒤의 과학 반: 값이 있으면 그대로, 수학 반과 같아졌거나 반이 없어졌으면 비움 */
export const sciAfter = (math: number | null, sci: number | null): number | null => (math == null || sci === math ? null : sci);

/** 수학 반만 옮길 때 그날부터의 과학 반을 옛 반(old)에 붙들어 둔다. 과학 반이 수학 반을 따르던 동안(이력이 없거나 비운 줄)마다 그 첫 날에 '옛 반' 줄을 적는다 —
 *  과학 반을 이미 옮긴 학생의 수학 반을 더 앞 날짜로 옮겨도 그 사이 과학 수업이 새 수학 반으로 넘어가지 않게. 적은 줄들을 돌려준다. 칸(enrollments)은 부른 쪽이 고친다 */
export async function keepSci(tx: Tx, email: string, at: SciAt, old: number): Promise<MoveRow[]> {
  const rows = await movesOf(tx, at.course_id, at.student_id, true), live = liveMoves(rows), out: MoveRow[] = [];
  const free = (d: string) => (live.filter((m) => m.on_date <= d).at(-1)?.to_class ?? null) == null;
  for (const d of new Set([at.on_date, ...live.filter((m) => m.to_class == null && m.on_date > at.on_date).map((m) => m.on_date)])) {
    if (!free(d)) continue;
    out.push(await addMove(tx, email, { ...at, on_date: d, from_class: null, to_class: old }, true));
    // 바로 뒤 줄의 '옛 과학 반'도 맞춘다(그 줄을 바로잡으면 이 반으로 돌아가게)
    const next = rows.find((m) => m.on_date > d);
    if (next && next.from_class == null) await tx`update class.class_moves set from_class = ${old}, ver = ver + 1 where id = ${next.id}`;
  }
  return out;
}

/** 수학 반 이동을 바로잡을 때: 그 이동을 따라 적은 과학 반 줄도 없던 것으로 한다('바로잡음'을 붙임) — 수학 반과 같아져 비운 줄이면 과학 반이 되살아나고,
 *  옛 반에 붙들어 둔 줄이면 다시 수학 반을 따른다(오늘 날짜로 비우면 그 앞 날에 옛 반이 남아, 뒤에 새 학기 반을 넣을 때 과학 반이 어긋난다). 따라 적은 줄이 없으면 null.
 *  move = 바로잡은 수학 반 줄 · math = 되돌아온 수학 반 */
export async function sciBack(tx: Tx, email: string, at: SciAt, move: { id: number; to_class: number | null }, math: number): Promise<MoveRow | null> {
  const last = lastTurn(await movesOf(tx, at.course_id, at.student_id, true));
  if (!last || last.id < move.id || last.from_class === last.to_class) return null;
  const freed = last.to_class == null && last.from_class === move.to_class && last.from_class !== math, held = last.from_class == null && last.to_class === math;
  if (!freed && !held) return null;
  const row = await addMove(tx, email, { ...at, kind: "바로잡음", from_class: last.to_class, to_class: last.from_class }, true);
  await tx`update class.enrollments set sci_class_id = ${last.from_class} where course_id = ${at.course_id} and student_id = ${at.student_id}`;
  return row;
}

/** 과학 반만 옮기기(classMove what = sci). to_class 가 비면 '수학 반과 같게'. 바로잡음 = 과학 반 이력의 바로 앞 줄을 되돌림.
 *  "다른 선생님 반" 막음은 지금 과학 반에 내 칸이 있는지로 본다 */
export async function moveSci(tx: Tx, ws: string, email: string, sc: TeacherScope | null, course: string,
  b: { cid: number; sid: string; date: string; note: string; cur: { class_id: number | null; sci_class_id: number | null } }, kind: MoveKind, toClass: unknown): Promise<{ sci: number | null; move: MoveRow & { fixes: number | null } }> {
  const { class_id: math, sci_class_id: cur } = b.cur;
  if (math == null) fail(NO_MATH, 400, "no_math");
  const moves = await movesOf(tx, b.cid, b.sid, true);
  let to: number | null, fixes: number | null = null, mine = false;
  if (kind === "바로잡음") {
    const last = lastTurn(moves);
    if (!last) return fail("바로잡을 과학 반 이동이 없습니다.", 400, "no_fix");
    if (last.to_class !== cur) fail("지금 과학 반이 마지막 과학 반 이동과 다릅니다. 다시 불러온 뒤 해 주세요.", 409, "conflict");
    to = last.from_class; fixes = last.id;
    mine = (await tx`select 1 from class.class_moves where id = ${fixes} and updated_by = ${email}`).length > 0;
  } else {
    to = (await refsOf(tx, ws, b.cid, { class_id: toClass })).class_id as number | null;
    if (to != null && to === math) { // 수학 반과 같은 반 = 칸을 비움. 수학 반을 그 뒤에 옮겼으면 그 사이 날은 옛 수학 반이 되므로('그날부터 이 반'이 아님) 막는다
      moveDateOk(await movesOf(tx, b.cid, b.sid), kind, b.date);
      to = null;
    }
    if (to === cur) fail(to == null ? "과학 반이 이미 수학 반과 같습니다." : "과학 반이 이미 그 반입니다.");
  }
  if (sc) { if (!mine) await mustOwnMove(tx, sc, cur ?? math); mustOwnTo(cur ?? math, to ?? math); }
  await openClass(tx, to);
  moveDateOk(moves, kind, b.date);
  const at = { course_id: b.cid, student_id: b.sid, on_date: b.date, note: b.note };
  const row = (await putSci(tx, email, { ...at, kind }, cur, to))!;
  // 되돌린 반이 지금 수학 반이면 칸을 비운다(그날부터 수학 반을 따름)
  const end = sciAfter(math, to);
  await putSci(tx, email, { ...at, kind: "기타", note: "수학 반과 같아 비움" }, to, end);
  await enrollLog(tx, email, ws, { what: "반 이동", course_id: b.cid, course, student_id: b.sid,
    changes: { "과학 반": [await sciName(tx, cur), await sciName(tx, end)], "날짜·종류": ["", `${b.date} ${kind}`] } });
  return { sci: end, move: { ...row, fixes } };
}
/** 바뀐 내역에 적는 과학 반 이름 */
export const sciName = async (tx: Tx, id: number | null): Promise<string> => (id == null ? SAME_AS_MATH : await classNameOf(tx, id));
/** 숨긴 반으로는 옮길 수 없다 */
export async function openClass(tx: Tx, id: number | null): Promise<void> {
  if (id != null && !(await tx`select active from class.classes where id = ${id}`)[0].active) fail("숨긴 반으로는 옮길 수 없습니다. 설정에서 반을 '목록에 보이기'로 되살리거나 다른 반을 고르세요.", 400, "class_hidden");
}
