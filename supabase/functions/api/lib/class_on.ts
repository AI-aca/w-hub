// 날짜별 반·휴회(실전특강 다시 짜기, 짜임 문서 6절 · 0038 class.class_moves).
// enrollments.class_id 는 늘 '지금 반'. 반 이력(class_moves)이 날짜마다의 반을 정한다 — 순수 함수 + 읽기 하나.
//   반이 바뀌는 줄: 입반·승급·하락·기타·새학기(to_class = 그날부터의 반). 휴회·복귀 줄은 반을 바꾸지 않고 휴회 여부만 바꾼다.
//   그날까지 반이 바뀐 줄이 없으면: 이력이 있으면 첫 줄의 from_class(입반이면 null = 아직 반에 없음), 이력이 없으면 지금 반.
//   그만둠(left)은 어느 날에도 반 명단에 넣지 않는다(지금과 같음).
//   바로잡음(0040): 바로 앞 반 바뀜 줄이 잘못이었다는 줄. 그 줄과 바로잡음 줄을 둘 다 없던 것으로 본다(잘못 옮긴 동안에도 옛 반) — liveMoves.
import type { Tx } from "./db.ts";

export interface Enr { student_id: string; class_id: number | null; status: string }
export interface MoveRow { id: number; student_id: string; on_date: string; from_class: number | null; to_class: number | null; kind: string; note: string; by: string; at: string; ver: number }
export const MOVE_KINDS = ["입반", "승급", "하락", "기타", "휴회", "복귀", "새학기", "바로잡음"] as const;
const PAUSE = new Set(["휴회", "복귀"]);
const byDate = (a: MoveRow, b: MoveRow) => a.on_date.localeCompare(b.on_date) || a.id - b.id;

/** 바로잡음 줄 번호 → 그 줄이 바로잡은(바로 앞 반 바뀜) 줄 번호 */
export function fixesOf(moves: MoveRow[]): Map<number, number> {
  const out = new Map<number, number>();
  let prev: MoveRow | null = null;
  for (const m of moves.filter((x) => !PAUSE.has(x.kind)).sort(byDate)) {
    if (m.kind === "바로잡음" && prev) out.set(m.id, prev.id);
    prev = m;
  }
  return out;
}
/** 바로잡음 줄과 그 줄이 바로잡은 줄을 뺀 이력(날짜별 반·옮겨 온 표시·지나간 반 셈에 씀) */
export function liveMoves(moves: MoveRow[]): MoveRow[] {
  const f = fixesOf(moves), gone = new Set([...f.keys(), ...f.values()]);
  return gone.size ? moves.filter((m) => !gone.has(m.id)) : moves;
}

/** 그날의 반(없으면 null). moves = 그 학생 줄(차례 상관없음) */
export function classOn(e: Enr, moves: MoveRow[], date: string): number | null {
  if (e.status === "left") return null;
  const cm = liveMoves(moves).filter((m) => !PAUSE.has(m.kind)).sort(byDate);
  if (!cm.length) return e.class_id;
  let cur: number | null = cm[0].from_class;
  for (const m of cm) { if (m.on_date > date) break; cur = m.to_class; }
  return cur;
}

/** 그날 휴회인가. 휴회·복귀 줄이 없으면 지금 상태(paused)로 본다 */
export function pausedOn(e: Enr, moves: MoveRow[], date: string): boolean {
  const pm = moves.filter((m) => PAUSE.has(m.kind)).sort(byDate);
  if (!pm.length) return e.status === "paused";
  let p = false;
  for (const m of pm) { if (m.on_date > date) break; p = m.kind === "휴회"; }
  return p;
}

/** 그 반에 처음 들어온 날(그날 반 기준, 마지막으로 이 반이 된 반 바뀜 줄). 학기 처음부터면 null */
export function joinedOn(moves: MoveRow[], classId: number, date: string): MoveRow | null {
  const cm = liveMoves(moves).filter((m) => !PAUSE.has(m.kind) && m.on_date <= date).sort(byDate);
  const last = cm.at(-1);
  return last && last.to_class === classId && last.from_class != null && last.from_class !== classId && last.kind !== "입반" ? last : null;
}

/** 그만둔 학생을 그만두기 전처럼 본다(만든 리포트의 명단에 든 학생 — 다시 인쇄해도 사람이 달라지지 않게) */
export const stay = (e: Enr): Enr => (e.status === "left" ? { ...e, status: "active" } : e);

export interface Member { e: Enr; moves: MoveRow[] }
/** 과정의 수강생(그만둠 포함) + 반 이력. 학생 번호 → 묶음 */
export async function membersOf(tx: Tx, courseId: number): Promise<Map<string, Member>> {
  const es = await tx`select student_id::text as student_id, class_id::int as class_id, status from class.enrollments where course_id = ${courseId}`;
  const ms = await tx`select m.id::int as id, m.student_id::text as student_id, m.on_date::text as on_date, m.from_class::int as from_class, m.to_class::int as to_class,
                             m.kind, m.note, coalesce(u.name, '') as by, m.updated_at::text as at, m.ver
                      from class.class_moves m left join core.users u on u.email = m.updated_by where m.course_id = ${courseId} order by m.on_date, m.id`;
  const out = new Map<string, Member>();
  for (const e of es) out.set(String(e.student_id), { e: e as unknown as Enr, moves: [] });
  for (const m of ms) out.get(String(m.student_id))?.moves.push(m as unknown as MoveRow);
  return out;
}

/** 그날 그 반에 있는 학생 번호(그만둠 빼고, 휴회 포함) */
export function rosterOn(members: Map<string, Member>, classId: number, date: string): string[] {
  return [...members].filter(([, m]) => m.e.status !== "left" && classOn(m.e, m.moves, date) === classId).map(([id]) => id);
}
