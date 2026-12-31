// 반 이력 쓰기(실전특강 다시 짜기, 짜임 문서 5·6절 · 부록 A6 · 0038 class.class_moves). 읽기 규칙은 lib/class_on.ts.
// 반이 바뀌는 길은 셋: classMove(날짜·종류·메모) · classPause(휴회·복귀) · 옛 반편성 표의 반 칸(rosterSave — 오늘 날짜 '기타' 한 줄).
// 이력이 '지금 반'(enrollments.class_id)과 어긋나지 않게: 새 줄은 그 학생의 마지막 같은 갈래 줄(반 바뀜 / 휴회·복귀) 날짜보다 앞설 수 없고, 오늘보다 뒤일 수 없다.
//   (가운데에 끼우면 뒤 줄의 '옛 반'이 틀린 말이 되고, 앞날 줄이면 지금 반이 아직 오지 않은 반이 된다)
import type { Tx } from "./db.ts";
import { liveMoves, type MoveRow, MOVE_KINDS } from "./class_on.ts";
import { ready0060, SCI } from "./class_sci.ts";
import { kstToday } from "./week_score.ts";
import { fail } from "./util.ts";

export type MoveKind = typeof MOVE_KINDS[number];
const PAUSE = new Set<string>(["휴회", "복귀"]);

/** 학생 한 명의 반 이력(날짜·번호 차례). by = 계정 이름(이메일은 보내지 않음). sci = 과학 반 이력(0060)만, 아니면 지금 반 이력만 */
export async function movesOf(tx: Tx, courseId: number, studentId: string, sci = false): Promise<MoveRow[]> {
  const r60 = await ready0060(tx);
  if (sci && !r60) return [];
  return (await tx`select m.id::int as id, m.student_id::text as student_id, m.on_date::text as on_date, m.from_class::int as from_class, m.to_class::int as to_class,
                          m.kind, m.note, coalesce(u.name, '') as by, m.updated_at::text as at, m.ver
                   from class.class_moves m left join core.users u on u.email = m.updated_by
                   where m.course_id = ${courseId} and m.student_id = ${studentId} ${!r60 ? tx`` : sci ? tx`and m.track = ${SCI}` : tx`and m.track is null`} order by m.on_date, m.id`) as unknown as MoveRow[];
}

/** 새 줄의 날짜 검사: 오늘 뒤 금지 · 같은 갈래 마지막 줄보다 앞 금지(같은 날은 됨 — 번호 차례) */
export function moveDateOk(moves: MoveRow[], kind: MoveKind, date: string, today = kstToday()): void {
  if (date > today) fail("오늘 뒤 날짜로는 적을 수 없습니다. 그날이 되면 적으세요.");
  const pause = PAUSE.has(kind);
  // 반 바뀜 줄은 바로잡음으로 없던 것이 된 두 줄을 빼고 본다(liveMoves) — 잘못 옮긴 줄을 바로잡은 뒤 옮긴 날짜를 지난 날짜로 다시 적을 수 있게(총괄 결정 msg_1c12b0de1a7e)
  const last = (pause ? moves : liveMoves(moves)).filter((m) => PAUSE.has(m.kind) === pause).at(-1);
  if (last && date < last.on_date) {
    fail(`이 학생의 마지막 ${pause ? "휴회·복귀" : "반 이동"}(${last.on_date}) 전 날짜로는 적을 수 없습니다.`, 400, "move_order");
  }
}

let has0038 = false;
/** 반 이력 표(0038)가 있는 DB 인가 — 배포 순서가 어긋나 표가 아직 없어도 명단이 돌게. 있다고 본 뒤에는 다시 묻지 않는다 */
export async function ready0038(tx: Tx): Promise<boolean> {
  if (!has0038) has0038 = (await tx`select to_regclass('class.class_moves') is not null as ok`)[0].ok === true;
  return has0038;
}

/** 들어온 날을 물을 학기의 시작일(총괄 결정 12-31): 오늘이 든 학기에 오늘보다 앞선 수업 날이 하나라도 있으면 그 학기 시작일, 없으면 null(학기 전 · 첫 수업 전 · 학기 없음 — 묻지 않음).
 *  학기 중에 들어온 학생을 학기 처음부터 그 반이던 것으로 보면 들어오기 전 주까지 셈에 든다 */
export async function joinFrom(tx: Tx, courseId: number, today = kstToday()): Promise<string | null> {
  if (!await ready0038(tx)) return null; // 적을 표가 없으면 묻지 않는다
  const [t] = await tx`select t.starts_on::text as d from class.terms t where t.course_id = ${courseId} and t.starts_on <= ${today}::date and (t.ends_on is null or t.ends_on >= ${today}::date)
    and exists (select 1 from class.sessions s where s.term_id = t.id and s.kind = 'class' and s.on_date < ${today}::date) order by t.starts_on desc, t.id desc limit 1`;
  return (t?.d ?? null) as string | null;
}
/** 들어온 날 검사: 그 학기 시작일보다 앞설 수 없다(오늘 뒤 · 마지막 반 이동 앞은 moveDateOk) */
export function joinDateOk(from: string | null, moves: MoveRow[], date: string): void {
  if (from && date < from) fail(`들어온 날은 이 학기 시작일(${from})보다 앞설 수 없습니다.`);
  moveDateOk(moves, "입반", date);
}

/** 이력 한 줄 넣기 → 넣은 줄(화면에 그대로 보냄). sci = 과학 반 이력 */
export async function addMove(tx: Tx, email: string, m: { course_id: number; student_id: string; on_date: string; from_class: number | null; to_class: number | null; kind: MoveKind; note: string }, sci = false): Promise<MoveRow> {
  const [r] = await tx`insert into class.class_moves (course_id, student_id, on_date, from_class, to_class, kind, note, updated_by${sci ? tx`, track` : tx``})
                       values (${m.course_id}, ${m.student_id}, ${m.on_date}, ${m.from_class}, ${m.to_class}, ${m.kind}, ${m.note}, ${email}${sci ? tx`, ${SCI}` : tx``})
                       returning id::int as id`;
  return (await movesOf(tx, m.course_id, m.student_id, sci)).find((x) => x.id === r.id)!;
}

/** 휴회 기간 하나: 휴회 줄(id · start) + 그 뒤 첫 복귀 줄(endId · end — 없으면 아직 휴회 중). 휴회 기간 = start 부터 end 전날까지(lib/class_on.ts pausedOn) */
export interface PausePeriod { id: number; start: string; end: string | null; endId: number | null; note: string; by: string; at: string }
/** 학생 한 명의 휴회·복귀 줄을 기간으로 묶는다(날짜·번호 차례). 앞선 휴회 없이 온 복귀 줄 · 이어 온 휴회 줄은 앞 기간에 붙이지 않고 건너뛴다(옛 자료가 어긋나도 읽히게) */
export function pausePeriods(moves: MoveRow[]): PausePeriod[] {
  const out: PausePeriod[] = [];
  let open: PausePeriod | null = null;
  for (const m of [...moves].filter((x) => PAUSE.has(x.kind)).sort((a, b) => a.on_date.localeCompare(b.on_date) || a.id - b.id)) {
    if (m.kind === "휴회") { if (!open) { open = { id: m.id, start: m.on_date, end: null, endId: null, note: m.note, by: m.by, at: m.at }; out.push(open); } }
    else if (open) { open.end = m.on_date; open.endId = m.id; open = null; }
  }
  return out;
}
