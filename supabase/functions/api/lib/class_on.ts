// 날짜별 반·휴회(실전특강 다시 짜기, 짜임 문서 6절 · 0038 class.class_moves).
// enrollments.class_id 는 늘 '지금 반'. 반 이력(class_moves)이 날짜마다의 반을 정한다 — 순수 함수 + 읽기 하나.
//   반이 바뀌는 줄: 입반·승급·하락·기타·새학기(to_class = 그날부터의 반). 휴회·복귀 줄은 반을 바꾸지 않고 휴회 여부만 바꾼다.
//   그날까지 반이 바뀐 줄이 없으면: 이력이 있으면 첫 줄의 from_class(입반이면 null = 아직 반에 없음), 이력이 없으면 지금 반.
//   그만둠(left)은 이력의 '그만둠' 줄(0061, lib/class_quit.ts) 날짜부터 반이 없다 — 그 전 날은 그대로. 그 줄이 없는 앞선 그만둠은 어느 날에도 반 명단에 넣지 않는다.
//   바로잡음(0040): 바로 앞 반 바뀜 줄이 잘못이었다는 줄. 그 줄과 바로잡음 줄을 둘 다 없던 것으로 본다(잘못 옮긴 동안에도 옛 반) — liveMoves.
//   과학 반(0060, 짜임 문서 13절): 켠 과정에서만 Member.sci(과학 반 이력)가 있다. 그날의 과학 반 = sciOn, 과목이 있는 값은 classFor · joinedFor 로 본다.
import type { Tx } from "./db.ts";
import { ready0060, SCI, splitOn } from "./class_sci.ts";

export interface Enr { student_id: string; class_id: number | null; status: string; /** 그만둔 줄을 보지 않는다(keepOf) */ keep?: boolean }
export interface MoveRow { id: number; student_id: string; on_date: string; from_class: number | null; to_class: number | null; kind: string; note: string; by: string; at: string; ver: number }
export const MOVE_KINDS = ["입반", "승급", "하락", "기타", "휴회", "복귀", "새학기", "바로잡음", "그만둠"] as const;
export const QUIT = "그만둠";
const PAUSE = new Set(["휴회", "복귀"]);
const byDate = (a: MoveRow, b: MoveRow) => a.on_date.localeCompare(b.on_date) || a.id - b.id;

/** 바로잡음 줄 번호 → 그 줄이 바로잡은(바로 앞 반 바뀜) 줄 번호. 바로 앞 = 바로잡음을 적던 때에 살아 있던 마지막 줄(번호가 작고 아직 바로잡지 않은 줄 가운데 날짜 차례 끝) —
 *  바로잡은 뒤 그보다 앞 날짜로 다시 옮긴 줄이 사이에 끼어도 짝이 바뀌지 않고, 그 줄도 다시 바로잡을 수 있게(짝이 바뀌면 잘못 옮겼던 반이 되살아남) */
export function fixesOf(moves: MoveRow[]): Map<number, number> {
  const out = new Map<number, number>();
  const cm = moves.filter((x) => !PAUSE.has(x.kind)).sort(byDate);
  const gone = new Set<number>();
  for (const m of cm.filter((x) => x.kind === "바로잡음").sort((a, b) => a.id - b.id)) {
    const prev = cm.filter((x) => x.id < m.id && x.kind !== "바로잡음" && !gone.has(x.id)).at(-1);
    if (prev) { out.set(m.id, prev.id); gone.add(prev.id); }
  }
  return out;
}
/** 지금 [바로잡기]로 되돌릴 줄: 살아 있는 반 바뀜 줄 가운데 마지막(화면이 단추를 보이는 줄과 같음 — 하나를 바로잡은 뒤 그 앞 줄도 이어서 바로잡을 수 있음) */
export const lastTurn = (moves: MoveRow[]): MoveRow | null => liveMoves(moves).filter((m) => !PAUSE.has(m.kind)).sort(byDate).at(-1) ?? null;
/** 바로잡음 줄과 그 줄이 바로잡은 줄을 뺀 이력(날짜별 반·옮겨 온 표시·지나간 반 셈에 씀) */
export function liveMoves(moves: MoveRow[]): MoveRow[] {
  const f = fixesOf(moves), gone = new Set([...f.keys(), ...f.values()]);
  return gone.size ? moves.filter((m) => !gone.has(m.id)) : moves;
}

/** 셈에 드는 반 바뀜 줄(그만둠 포함), 날짜 · 번호 차례 */
export const turnsOf = (moves: MoveRow[]): MoveRow[] => liveMoves(moves).filter((m) => !PAUSE.has(m.kind)).sort(byDate);
/** 지금 그만둔 채인 '그만둠' 줄(마지막 반 바뀜 줄일 때만). 다시 수강했거나 날짜 없이 그만둔 학생은 null */
export const quitOf = (moves: MoveRow[]): MoveRow | null => { const l = turnsOf(moves).at(-1); return l?.kind === QUIT ? l : null; };
/** 날짜 없이 그만둔 학생(어느 날 명단에도 넣지 않음) */
export const lostKid = (m: Member): boolean => m.e.status === "left" && !quitOf(m.moves);

/** 그날의 반(없으면 null). moves = 그 학생 줄(차례 상관없음) */
export function classOn(e: Enr, moves: MoveRow[], date: string): number | null {
  const cm = turnsOf(moves);
  if (e.status === "left" && cm.at(-1)?.kind !== QUIT) return null;
  if (!cm.length) return e.class_id;
  let cur: number | null = cm[0].from_class;
  for (const m of cm) { if (m.on_date > date) break; if (!(e.keep && m.kind === QUIT)) cur = m.to_class; }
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

/** 그날의 과학 반: 그날까지의 마지막 과학 반 이력이 가리키는 반. 이력이 없거나 · 첫 줄 앞 날이거나 · 비운 줄(to_class 빈 값)이면 그날의 지금 반.
 *  지금 반이 없던 날은 과학 반도 없다 */
export function sciOn(e: Enr, moves: MoveRow[], sci: MoveRow[], date: string): number | null {
  const base = classOn(e, moves, date);
  if (base == null || !sci.length) return base;
  return liveMoves(sci).filter((m) => m.on_date <= date).sort(byDate).at(-1)?.to_class ?? base;
}
/** 그날 이 학생의 반: 과학 과목이면(sci) 과학 반, 아니면 지금 반 */
export const classFor = (m: Member, date: string, sci: boolean): number | null => (sci && m.sci?.length ? sciOn(m.e, m.moves, m.sci, date) : classOn(m.e, m.moves, date));
/** joinedOn 의 과학 과목 판: 그 반이 이 학생의 과학 반이 된 날(지금 반이 바뀌어 따라온 것도). 학기 처음부터면 null */
export function joinedFor(m: Member, classId: number, date: string, sci: boolean): { on_date: string; from_class: number | null } | null {
  if (!sci || !m.sci?.length) return joinedOn(m.moves, classId, date);
  const days = [...new Set([...liveMoves(m.moves), ...liveMoves(m.sci)].filter((x) => !PAUSE.has(x.kind) && x.on_date <= date).map((x) => x.on_date))].sort().reverse();
  for (const d of days) {
    const was = classFor(m, new Date(Date.parse(`${d}T00:00:00Z`) - 864e5).toISOString().slice(0, 10), true), now = classFor(m, d, true);
    if (now !== was) return now === classId && was != null ? { on_date: d, from_class: was } : null;
  }
  return null;
}

/** 날짜 없이 그만둔 학생을 그만두기 전처럼 본다(지난 칸 고치기 · 기록 옮기기). 날짜가 있으면 그 날짜대로(그만둔 날부터 반 없음) */
export const stay = (e: Enr): Enr => (e.status === "left" ? { ...e, status: "active" } : e);
/** 그만둠을 아예 없던 것처럼 본다(만든 리포트의 명단에 든 학생 — 나중에 그만두거나 그만둔 날을 앞으로 적어도, 다시 인쇄할 때 사람이 달라지지 않게) */
export const keepOf = (e: Enr): Enr => ({ ...stay(e), keep: true });

export interface Member { e: Enr; /** 지금 반(수학 반)의 이력과 휴회 */ moves: MoveRow[]; /** 과학 반 이력 — 수학 반과 과학 반을 따로 두는 과정에서만 */ sci?: MoveRow[] }
/** 과정의 수강생(그만둠 포함) + 반 이력. 학생 번호 → 묶음 */
export async function membersOf(tx: Tx, courseId: number): Promise<Map<string, Member>> {
  const r60 = await ready0060(tx), split = await splitOn(tx, courseId);
  const es = await tx`select student_id::text as student_id, class_id::int as class_id, status from class.enrollments where course_id = ${courseId}`;
  const ms = await tx`select m.id::int as id, m.student_id::text as student_id, m.on_date::text as on_date, m.from_class::int as from_class, m.to_class::int as to_class,
                             m.kind, m.note, coalesce(u.name, '') as by, m.updated_at::text as at, m.ver${split ? tx`, m.track` : tx``}
                      from class.class_moves m left join core.users u on u.email = m.updated_by where m.course_id = ${courseId} ${r60 && !split ? tx`and m.track is null` : tx``} order by m.on_date, m.id`;
  const out = new Map<string, Member>();
  for (const e of es) out.set(String(e.student_id), { e: e as unknown as Enr, moves: [], ...(split ? { sci: [] } : {}) });
  for (const { track, ...m } of ms) { const x = out.get(String(m.student_id)); (track === SCI ? x?.sci : x?.moves)?.push(m as unknown as MoveRow); }
  return out;
}

/** 그날 그 반에 있는 학생 번호(그만둔 날부터는 빼고, 휴회 포함). sci = 과학 과목의 명단 */
export function rosterOn(members: Map<string, Member>, classId: number, date: string, sci = false): string[] {
  return [...members].filter(([, m]) => classFor(m, date, sci) === classId).map(([id]) => id);
}
