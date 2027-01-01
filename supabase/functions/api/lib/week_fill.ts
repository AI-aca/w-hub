// 실전특강 수업 칸(회차 × 반)마다 '넣어야 할 학생 수'와 '넣은 학생 수' — 셈은 여기 하나(총괄 결정 12-26).
//   입력 현황(weekly/week.ts weekStatus)은 이 줄을 주차 × 반·과목으로 더해 보이고, 홈 '실전특강 성적 미입력'(core/home.ts)과 weeklyStatus 는 수업마다 그대로 쓴다.
//   total  = 그 수업 날 이 반 학생(반 이력 lib/class_on.ts) 가운데 그만둔 학생 · 그날 휴회인 학생을 뺀 수
//   filled = 그 가운데 성적 칸에 값을 하나라도 넣었거나, 이 수업에서 본 복습 테스트가 적힌(점수 또는 미응시·빼기) 학생 수
import type { Tx } from "./db.ts";
import { classFor, type Enr, type Member, type MoveRow, pausedOn } from "./class_on.ts";
import { ready0060, SCI } from "./class_sci.ts";
import { fail } from "./util.ts";

type Pick = { only?: number; except?: number[] };
/** 이 회차에 넣은 점수가 있는 반(없으면 null) — 회차 삭제 · 휴강으로 바꾸기 · 반 칸 비우기를 막을지 정한다. lib/week_has.ts FILLED 와 같은 조건 + 응시한 복습 점수. 다만 교재는 미지참일 때만(표시를 지우면 거짓으로 남아, 칸을 다 비워도 계속 막혔다).
 *  값을 모두 비운 기록 줄은 점수가 아니다(전에는 줄만 남아도 '성적을 먼저 비우세요'로 계속 막혔다). 이 수업에서 본 복습 테스트는 점수다(전에는 그냥 지워져 본 날이 사라졌다).
 *  pick: only = 그 반만, except = 그 반들은 빼고. 회차 줄을 잠근 뒤에 부른다.
 *  rev = 막는 글 뒤에 붙일 말(응시한 복습 점수가 들었을 때만, 아니면 빈 글): 주간 기록 칸은 다 비어 보여도 복습 때문에 막힌 것과 비울 자리를 알게 */
async function scoredIn(tx: Tx, sessionId: number, pick: Pick): Promise<{ name: string; rev: string } | null> {
  const [r] = await tx`select coalesce(k.name, '') as name from (
      select r.class_id from class.records r where r.session_id = ${sessionId} and (r.book or num_nonnulls(r.att, r.beh, r.nt, r.hw, r.act, r.act_g, r.test, r.mock) > 0)
      union select v.class_id from class.review_scores v where v.session_id = ${sessionId} and v.score is not null and v.state = '응시') x
    left join class.classes k on k.id = x.class_id
    where true ${pick.only != null ? tx`and x.class_id = ${pick.only}` : tx``} ${pick.except ? tx`and not (coalesce(x.class_id, 0) = any(${pick.except}))` : tx``} order by k.sort, k.id limit 1`;
  if (!r) return null;
  const rv = await tx`select s.name, v.no::int as no, count(*)::int as n from class.review_scores v join class.subjects s on s.id = v.subject_id
    where v.session_id = ${sessionId} and v.score is not null and v.state = '응시'
      ${pick.only != null ? tx`and v.class_id = ${pick.only}` : tx``} ${pick.except ? tx`and not (coalesce(v.class_id, 0) = any(${pick.except}))` : tx``}
    group by s.name, s.sort, s.id, v.no order by s.sort, s.id, v.no`;
  return { name: String(r.name), rev: rv.length ? ` 이 회차에 복습 테스트 점수가 들어 있습니다(${rv.map((x) => `${x.name} ${x.no}회 ${x.n}명`).join(", ")}). 주간 기록의 복습 테스트에서 그 점수를 비우세요.` : "" };
}

interface Mark { student: string; subject: number; class_id: number | null; no: number; state: string; score: number | null; name: string }
/** 이 회차의 복습 테스트 칸 가운데 전에 '미응시' · '빼기'로 둔 것(줄을 잠근다). 화면은 이제 점수 칸 하나라 점수 없이 표시만 남은 칸은 빈칸으로 보인다 —
 *  그래서 막을 때 누구의 칸인지 적고, 비우는 길(reviewUnmark)을 따로 둔다. who = 화면에 보인 그대로 되돌려 받아, 그사이 달라졌는지 본다 */
export async function markedIn(tx: Tx, sessionId: number, pick: Pick = {}): Promise<{ rows: Mark[]; kids: number; scores: number; who: string } | null> {
  const rows = await tx`select v.student_id::text as student, v.subject_id::int as subject, v.class_id::int as class_id, v.no::int as no, v.state, v.score::float as score, s.name || case when s.name_no > 0 then s.name_no::text else '' end as name
    from class.review_scores v join people.students s on s.id = v.student_id
    where v.session_id = ${sessionId} and v.state <> '응시' ${pick.only != null ? tx`and v.class_id = ${pick.only}` : tx``} ${pick.except ? tx`and not (coalesce(v.class_id, 0) = any(${pick.except}))` : tx``}
    order by s.name, s.name_no, v.student_id, v.subject_id, v.no for update of v` as unknown as Mark[];
  if (!rows.length) return null;
  const names = [...new Map(rows.map((x) => [x.student, x.name])).values()], scores = rows.filter((x) => x.score != null).length;
  return { rows, kids: names.length, scores,
    who: `학생 ${names.length}명(${names.slice(0, 20).join(" · ")}${names.length > 20 ? " 외" : ""})의 복습 테스트 ${rows.length}칸 · 빼기 칸에 남은 점수 ${scores}개` };
}

/** 점수가 든 회차 · 반 칸이면 멈춘다. 막는 것이 옛 표시뿐이면 학생 이름과 까닭을 알린다(400 old_marks — 화면이 [표시 비우기]를 준다). what = "회차를 삭제할" 처럼 못 하는 일 */
export async function stopScored(tx: Tx, sessionId: number, pick: Pick, what: string, say: (cls: string) => string, code?: string): Promise<void> {
  const hit = await scoredIn(tx, sessionId, pick);
  if (hit) fail(say(hit.name) + hit.rev, 400, code);
  const old = await markedIn(tx, sessionId, pick);
  if (old) fail(`전에 미응시 · 빼기로 둔 복습 테스트 칸이 남아 있어 ${what} 수 없습니다. ${old.who}.`, 400, "old_marks");
}

export interface FillRow {
  session_id: number; on_date: string; start_t: string; week_label: string; week_id: number | null;
  class_id: number; subject_id: number | null; staff_id: string | null; active: boolean; total: number; filled: number;
}
/** 입력 현황 표에 보이는 칸인가: 주차에 이어지고 과목을 정했고 숨기지 않은 반(표는 숨긴 반의 열을 그리지 않는다 — web class/week_more.ts fillView) */
export const onGrid = (r: FillRow) => r.week_id != null && r.subject_id != null && r.active;

/** 학기의 수업 칸 모두(휴강 빼고, 날짜 · 시작 순). 주차에 이어지지 않은 수업은 week_id 가 null, 과목을 안 정한 칸은 subject_id 가 null */
export async function fillRows(tx: Tx, t: { id: number; course_id: number }): Promise<FillRow[]> {
  // 한 번에 받는다(홈 0.5초 — DB 를 오가는 횟수가 시간의 대부분). 반 이력은 classOn · pausedOn 이 보는 칸만(lib/class_on.ts membersOf 와 같은 줄)
  // 수학 반과 과학 반을 따로 두는 과정(0060)이면 과학 과목 번호(sci)와 이력의 구분(track)도 — 꺼진 과정은 sci 가 비고 과학 반 이력을 보지 않는다
  const r60 = await ready0060(tx);
  // 값이 있는 학생만 칸마다 묶는다(기록이 수만 줄이어도 칸 수만큼만). 조건 = lib/week_has.ts FILLED · REV_FILLED
  const [q] = await tx`select
    (select coalesce(json_agg(c order by c.on_date, c.start_t, c.session_id, c.class_id), '[]') from (
       select s.id as session_id, s.on_date::text as on_date, coalesce(s.start_t, '') as start_t, s.week_label, s.week_id, c.class_id, c.subject_id, c.staff_id, k.active
       from class.session_cells c join class.sessions s on s.id = c.session_id join class.classes k on k.id = c.class_id where s.term_id = ${t.id} and s.kind = 'class') c) as cells,
    (select coalesce(json_agg(e), '[]') from (select student_id, class_id, status from class.enrollments where course_id = ${t.course_id}) e) as enr,
    (select coalesce(json_agg(m), '[]') from (select id, student_id, on_date::text as on_date, from_class, to_class, kind${r60 ? tx`, track` : tx``} from class.class_moves where course_id = ${t.course_id}) m) as moves,
    (select coalesce(json_agg(r), '[]') from (select r.session_id as s, r.class_id as k, json_agg(r.student_id) as ids from class.records r join class.sessions x on x.id = r.session_id
       where x.term_id = ${t.id} and num_nonnulls(r.att, r.book, r.beh, r.nt, r.hw, r.act, r.act_g, r.test, r.mock) > 0 group by r.session_id, r.class_id) r) as recs,
    ${r60 ? tx`(select json_agg(b.id) from class.subjects b join class.courses c on c.id = b.course_id where c.id = ${t.course_id} and c.split_sci and b.category = '과학')` : tx`null`} as sci,
    (select coalesce(json_agg(v), '[]') from (select v.session_id as s, v.subject_id as k, json_agg(v.student_id) as ids from class.review_scores v
       where v.term_id = ${t.id} and v.session_id is not null and (v.score is not null or v.state <> '응시') group by v.session_id, v.subject_id) v) as revs`;
  const cells = q.cells as Omit<FillRow, "total" | "filled">[], sci = new Set((q.sci as number[] | null) ?? []);
  const mem = new Map<string, Member>((q.enr as Enr[]).map((e) => [e.student_id, { e, moves: [] }]));
  for (const m of q.moves as (MoveRow & { track?: string | null })[]) {
    const x = mem.get(m.student_id);
    if (!x || (m.track === SCI && !sci.size)) continue;
    if (m.track === SCI) (x.sci ??= []).push(m); else x.moves.push(m);
  }
  const setOf = (rows: { s: number; k: number; ids: string[] }[]) => new Map(rows.map((r) => [`${r.s}|${r.k}`, new Set(r.ids)]));
  const rec = setOf(q.recs), rev = setOf(q.revs);
  // 날짜마다 반 → 그날 있던 학생(휴회 뺌)을 한 번만 셈. 과학 과목은 과학 반으로 따로
  const days = new Map<string, Map<number, string[]>>();
  const rosterOf = (d: string, bySci: boolean) => {
    const key = bySci ? `${d}|sci` : d;
    let m = days.get(key);
    if (!m) {
      days.set(key, m = new Map());
      for (const [id, x] of mem) {
        const k = classFor(x, d, bySci);
        if (k != null && !pausedOn(x.e, x.moves, d)) m.set(k, [...(m.get(k) ?? []), id]);
      }
    }
    return m;
  };
  return cells.map((c) => {
    const ids = rosterOf(c.on_date, c.subject_id != null && sci.has(c.subject_id)).get(c.class_id) ?? [], a = rec.get(`${c.session_id}|${c.class_id}`), b = rev.get(`${c.session_id}|${c.subject_id}`);
    return { ...c, total: ids.length, filled: ids.filter((id) => a?.has(id) || b?.has(id)).length };
  });
}

export interface Pending { session_id: number; on_date: string; start_t: string; week_label: string; no_week: boolean; no_subject: string[] }
/** 정할 것이 남은 수업(회차, 휴강 빼고 날짜 순): 주차에 이어지지 않았거나 과목을 정하지 않은 반 칸이 있음. 숨긴 반의 칸은 보지 않고, 숨긴 반만 있는 수업은 뺀다.
 *  홈 할 일(home_board.ts classTodo)과 입력 현황 위 안내(weekStatus todo)가 같이 쓴다. 시간표 화면의 표시(web class/tt_todo.ts)도 같은 규칙 */
export async function pendingSessions(tx: Tx, termId: number): Promise<Pending[]> {
  return await tx`select * from (
      select s.id::int as session_id, s.on_date::text as on_date, coalesce(s.start_t, '') as start_t, s.week_label, s.week_id is null as no_week,
             coalesce(array_agg(k.name order by k.sort, k.name, k.id) filter (where k.active and c.subject_id is null), '{}') as no_subject
      from class.sessions s left join class.session_cells c on c.session_id = s.id left join class.classes k on k.id = c.class_id
      where s.term_id = ${termId} and s.kind = 'class' group by s.id having count(c.class_id) = 0 or bool_or(k.active)) x
    where x.no_week or cardinality(x.no_subject) > 0 order by x.on_date, x.start_t, x.session_id` as unknown as Pending[];
}

/** 시작한 수업인가(한국 시각). 시작 시각이 없는 수업은 그날부터 — 홈 '미입력'은 시작한 수업만 센다(총괄 결정 12-26: 토요일 18:30 수업이 아침부터 미입력이던 것) */
export function begun(on_date: string, start_t: string | null, now = Date.now()): boolean {
  const k = new Date(now + 9 * 3600e3).toISOString(), today = k.slice(0, 10);
  return on_date < today || (on_date === today && (!start_t || start_t <= k.slice(11, 16)));
}
