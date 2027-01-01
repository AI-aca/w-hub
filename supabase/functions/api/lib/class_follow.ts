// 기록은 학생 · 수업 날 · 과목마다 하나(총괄 결정 12-31). 반이 바뀌면(지난 날짜로 옮김 · 바로잡음 · 늦은 [적용하기] · 과학 반만 옮김 · 되돌리기)
// '그날의 반'이 달라진 날의 기록을 새 반의 같은 날 같은 과목 칸으로 옮겨 적는다 — 새 반 장에 그대로 보이고, 다시 넣어 두 번 세는 일이 없게.
//   옮긴 날 앞의 기록은 그때 반에 남는다. 새 반에 그날 그 과목 수업이 없으면(요일이 다른 반) 옛 반에 두고, 옛 반 장이 '반 옮김' 줄로 보인다(weekly/week.ts).
//   옮길 칸에 이미 값이 있으면 새 반 값을 남기고 빈칸만 채운다. 부딪힌 옛 값은 바뀐 내역에 한 줄씩(그 줄을 되돌리면 옛 값으로).
// 회차의 날짜 · 반 칸이 바뀔 때(시간표 저장)도 그 날짜의 기록을 다시 맞춘다(followDays) — 옮긴 날을 넘어간 회차의 기록이 새 반을 따라가고, 앞 반에 남겨 둔 기록도 새 반에 짝이 되는 수업이 생기면 따라간다.
// 부르는 쪽은 수강 줄을 for update 로 잠근 채 부른다(followDays 는 holdCourse 뒤에). 기록을 쓰는 길(recordSave · recordsPaste · reviewSave · reviewPaste · classUndo)은 holdEnroll 로 같은 줄을 나눠 잠가
//   저장과 옮기기가 겹쳐도 옛 반에 새 줄이 생기지 않는다.
import type { Tx } from "./db.ts";
import { type Change, changeLogReady, logChanges, same } from "./class_change.ts";
import { movesOf } from "./class_move.ts";
import { classFor, type Enr, type Member, membersOf, stay } from "./class_on.ts";
import { sciSubjects, splitOn } from "./class_sci.ts";
import { RULES_DEF } from "./weekly_eval.ts";
import { type Field, FIELDS, recVal } from "./weekly_cell.ts";
import { actPoint } from "./week_score.ts";

/** moved = 새 반으로 따라간 기록 · kept = 새 반에 그날 그 과목 수업이 없어 옛 반에 둔 기록 · clash = 값이 부딪혀 새 반 것을 남긴 칸 */
export interface Follow { moved: number; kept: number; clash: number }
export const noFollow = (): Follow => ({ moved: 0, kept: 0, clash: 0 });
/** 답에 싣는 칸: 따라간 것도 남은 것도 없으면 싣지 않는다(전과 같은 답) */
export const followed = (f: Follow): { records?: Follow } => (f.moved || f.kept || f.clash ? { records: f } : {});

/** 기록을 쓰는 동안 이 학생들의 반이 바뀌지 않게(반을 옮기는 쪽은 for update). 명단을 읽기 전에 부른다. 번호 차례로 잠가 서로 기다리다 멈추지 않는다 */
export async function holdEnroll(tx: Tx, course: number, sids: string[]): Promise<void> {
  await tx`select 1 from class.enrollments where course_id = ${course} and student_id = any(${[...new Set(sids)]}::uuid[]) order by student_id for share`;
}

/** 시간표를 고치는 동안: 이 과정의 수강 줄 모두(반 옮기기와 겹치지 않게) + 과정마다 한 번에 하나. **회차 줄을 잠그기 전에** 부른다 — 반 옮기기가 수강 줄 → 회차 줄 차례로 잠그므로 */
export async function holdCourse(tx: Tx, course: number): Promise<void> {
  await tx`select pg_advisory_xact_lock(hashtext(${`class-follow|${course}`}))`;
  await tx`select 1 from class.enrollments where course_id = ${course} order by student_id for share`;
}

/** 학생 한 명의 수강 줄 + 반 이력(membersOf 의 한 줄과 같음) */
export async function memberOf(tx: Tx, course: number, sid: string): Promise<Member | null> {
  const [e] = await tx`select student_id::text as student_id, class_id::int as class_id, status from class.enrollments where course_id = ${course} and student_id = ${sid}`;
  if (!e) return null;
  return { e: e as unknown as Enr, moves: await movesOf(tx, course, sid), ...(await splitOn(tx, course) ? { sci: await movesOf(tx, course, sid, true) } : {}) };
}

/** 이 과목 수업 칸(날짜 → 회차 × 반, 시작 차례) — 남은 기록인지 가리는 데 쓴다 */
export type SubDays = Map<string, { session_id: number; class_id: number }[]>;
export async function subjectDays(tx: Tx, term: number, sub: number | null, day: string | null = null): Promise<SubDays> {
  const out: SubDays = new Map();
  for (const r of await tx`select s.on_date::text as d, s.id::int as session_id, c.class_id::int as class_id from class.sessions s join class.session_cells c on c.session_id = s.id
                             where s.term_id = ${term} and c.subject_id = ${sub} and s.kind = 'class' and (${day}::date is null or s.on_date = ${day}::date) order by s.on_date, s.start_t, s.id`) {
    out.set(r.d as string, [...(out.get(r.d as string) ?? []), { session_id: r.session_id as number, class_id: r.class_id as number }]);
  }
  return out;
}
/** 이 칸(회차 × 반)의 과목 수업이 그날 어느 회차 · 반에 있는가 */
export async function cellDays(tx: Tx, c: { session_id: number; class_id: number }, day: string): Promise<SubDays> {
  const [x] = await tx`select s.term_id::int as t, k.subject_id::int as b from class.session_cells k join class.sessions s on s.id = k.session_id where k.session_id = ${c.session_id} and k.class_id = ${c.class_id}`;
  return x ? await subjectDays(tx, x.t as number, x.b as number | null, day) : new Map();
}
/** 반을 옮겼지만 이 칸(회차 × cls)에 남은 기록의 학생인가: 그날 다른 반이고, 그 반에 짝이 되는 수업이 없다(있으면 그 반 장에서 넣는다 — followRecords 와 같은 짝) */
export function stayed(m: Member | undefined, cls: number, day: string, sci: boolean, days: SubDays, session: number): boolean {
  const k = m ? classFor(m, day, sci) : null, L = days.get(day) ?? [];
  return k != null && k !== cls && !pairs(L.filter((x) => x.class_id === cls), L.filter((x) => x.class_id === k)).has(session);
}

type Cell = { session_id: number; class_id: number; subject_id: number | null; on_date: string; term_id: number; mock: boolean; cls: string; sub: string };
/** 옛 반 칸 → 새 반 칸(같은 날 · 같은 과목). 같은 회차끼리 먼저, 나머지는 시작 차례대로 — 거꾸로 옮겨도 같은 짝이 된다 */
function pairs<C extends { session_id: number }>(from: C[], to: C[]): Map<number, C> {
  const out = new Map<number, C>();
  for (const a of from) { const b = to.find((x) => x.session_id === a.session_id); if (b) out.set(a.session_id, b); }
  const used = new Set([...out.values()].map((x) => x.session_id)), rest = to.filter((x) => !used.has(x.session_id));
  from.filter((x) => !out.has(x.session_id)).forEach((a, i) => { if (rest[i]) out.set(a.session_id, rest[i]); });
  return out;
}

/** 회차의 날짜가 바뀌었거나 회차 · 반 칸이 새로 생긴 뒤 부른다(holdCourse 를 잡은 채). 그 날짜들의 기록 가운데 적힌 반이 그날의 반과 다른 줄을 그날의 반으로 옮긴다. ses = 날짜를 고친 회차(옮기지 못해 남은 기록은 이 회차 것만 센다) */
export async function followDays(tx: Tx, ws: string, email: string, course: number, days: string[], ses: number | null = null): Promise<Follow> {
  const f = noFollow();
  if (!days.length || !(await tx`select 1 from class.records r join class.sessions s on s.id = r.session_id join class.terms t on t.id = s.term_id where t.course_id = ${course} and s.on_date = any(${days}::date[])
                                 union all select 1 from class.review_scores v join class.sessions s on s.id = v.session_id join class.terms t on t.id = s.term_id where t.course_id = ${course} and s.on_date = any(${days}::date[]) limit 1`).length) return f;
  const mem = await membersOf(tx, course), sci = await sciSubjects(tx, course);
  return await carry(tx, ws, email, course, { days }, (sid, d, sub) => { const m = mem.get(sid); return m ? classFor({ ...m, e: stay(m.e) }, d, sub != null && sci.has(sub)) : null; }, f, ses);
}

/** 반이 바뀐 뒤 부른다. was = 바뀌기 전 memberOf. '그날의 반'이 달라진 날의 기록 · 복습 점수만 새 반으로 옮긴다. f 에 더해서 돌려준다 */
export async function followRecords(tx: Tx, ws: string, email: string, course: number, sid: string, was: Member | null, f = noFollow()): Promise<Follow> {
  const now = await memberOf(tx, course, sid);
  if (!was || !now) return f;
  const [a0, b0] = [was, now].map((m) => ({ ...m, e: stay(m.e) })), sci = await sciSubjects(tx, course);
  // 그날의 반이 달라진 날의 새 반(비운 날의 기록은 그대로 둔다). 옛 자리는 기록이 적힌 칸으로 본다 — 반을 비웠다가 다른 반을 넣어도(새 학기에서 빠졌다가 다시 들음) 그 전에 적은 기록이 따라가게
  return await carry(tx, ws, email, course, { sid }, (_, d, sub) => {
    const by = sub != null && sci.has(sub), b = classFor(b0, d, by);
    return b != null && classFor(a0, d, by) !== b ? b : null;
  }, f, null);
}

/** 옮겨 적기: only 의 기록 · 복습 점수를 하나씩 보아 to(학생, 날, 과목) 가 준 반(null = 그대로 둠)의 같은 날 같은 과목 칸으로 */
async function carry(tx: Tx, ws: string, email: string, course: number, only: { sid: string } | { days: string[] }, turn: (sid: string, d: string, sub: number | null) => number | null, f: Follow, ses: number | null): Promise<Follow> {
  const mine = (id: ReturnType<Tx>) => "sid" in only ? tx`and ${id} = ${only.sid}` : tx`and s.on_date = any(${only.days}::date[])`;
  const go = (x: Record<string, unknown>): number | null => { const t = turn(x.student_id as string, x.on_date as string, x.subject_id as number | null); return x.class_id == null || t === x.class_id ? null : t; };
  const read = async () => ({
    recs: await tx`select r.student_id::text as student_id, r.session_id::int as session_id, r.class_id::int as class_id, r.att, r.book, r.beh, r.nt, r.hw, r.act, r.act_g, r.test::float as test, r.mock::float as mock,
                          c.subject_id::int as subject_id, s.on_date::text as on_date, s.term_id::int as term_id
                   from class.records r join class.sessions s on s.id = r.session_id join class.terms t on t.id = s.term_id join class.session_cells c on c.session_id = r.session_id and c.class_id = r.class_id
                   where t.course_id = ${course} ${mine(tx`r.student_id`)} order by s.on_date, s.start_t, s.id, r.class_id, r.student_id`,
    revs: await tx`select v.student_id::text as student_id, v.term_id::int as term_id, v.subject_id::int as subject_id, v.no::int as no, v.session_id::int as session_id, v.class_id::int as class_id, s.on_date::text as on_date
                   from class.review_scores v join class.sessions s on s.id = v.session_id join class.terms t on t.id = v.term_id
                   where t.course_id = ${course} ${mine(tx`v.student_id`)} order by v.term_id, v.subject_id, v.no, v.student_id`,
  });
  const first = await read();
  const days = [...new Set([...first.recs, ...first.revs].filter((x) => go(x) != null).map((x) => x.on_date as string))];
  if (!days.length) return f;
  // 회차 지우기 · 고치기(for update)와 겹치지 않게 그날 회차를 잠근 뒤 칸을 읽는다(weekly/actions.ts lockCell 과 같은 생각)
  await tx`select 1 from class.sessions s join class.terms t on t.id = s.term_id where t.course_id = ${course} and s.on_date = any(${days}::date[]) order by s.id for share of s`;
  const cells = await tx`select c.session_id::int as session_id, c.class_id::int as class_id, c.subject_id::int as subject_id, s.on_date::text as on_date, s.term_id::int as term_id, s.mock, k.name as cls, coalesce(b.name, '') as sub
                         from class.session_cells c join class.sessions s on s.id = c.session_id join class.terms t on t.id = s.term_id join class.classes k on k.id = c.class_id left join class.subjects b on b.id = c.subject_id
                         where t.course_id = ${course} and s.on_date = any(${days}::date[]) and s.kind = 'class' order by s.on_date, s.start_t, s.id` as unknown as Cell[];
  const { recs, revs } = await read();
  const at = (cls: number, x: Record<string, unknown>) => cells.filter((c) => c.class_id === cls && c.subject_id != null && c.subject_id === x.subject_id && c.on_date === x.on_date && c.term_id === x.term_id);
  const logs: Change[] = [], logOn = await changeLogReady(tx);
  // 발표를 0~5점으로 넣는 학기는 숫자(act)와 전에 든 글자(act_g)가 칸 하나다(weekly_cell.ts twin) — 새 반에 점수가 있으면 옛 반의 글자가 그 점수를 덮지 않게 한 칸으로 견준다
  const fives = new Set((await tx`select t.id::int as id from class.terms t left join class.term_rules o on o.term_id = t.id left join class.rules c on c.course_id = t.course_id
                                  where t.course_id = ${course} and coalesce(o.act_mode, c.act_mode, ${RULES_DEF.act_mode}) <> 'count'`).map((x) => x.id as number));
  const one = (x: Record<string, unknown>, five: boolean): Record<string, unknown> => (five ? { ...x, act: actPoint(x.act_g, x.act), act_g: null } : x);
  for (const r of recs) {
    const t = go(r), sid = r.student_id as string;
    if (t == null) continue;
    const old = { session_id: r.session_id as number, class_id: r.class_id as number }, to = pairs(at(old.class_id, r), at(t, r)).get(old.session_id);
    // 옛 평가 원점수(mock)는 평가 회차에서만 뜻이 있어, 평가 회차가 아닌 칸으로는 옮기지 않는다
    if (!to || (r.mock != null && !to.mock)) { if (ses == null || old.session_id === ses) f.kept++; continue; }
    const [cur] = await tx`select att, book, beh, nt, hw, act, act_g, test::float as test, mock::float as mock from class.records where session_id = ${to.session_id} and class_id = ${to.class_id} and student_id = ${sid} for update`;
    if (!cur) await tx`update class.records set session_id = ${to.session_id}, class_id = ${to.class_id}, ver = ver + 1 where session_id = ${old.session_id} and class_id = ${old.class_id} and student_id = ${sid}`;
    else {
      const five = fives.has(to.term_id), a = one(r, five), b = one(cur, five), has = FIELDS.filter((k) => a[k] != null), hit = has.filter((k) => b[k] != null && !same(recVal(k, a[k]), recVal(k, b[k])));
      const fill = has.filter((k) => b[k] == null).flatMap((k): Field[] => (five && k === "act" ? ["act", "act_g"] : [k])); // 칸 하나면 숫자 · 글자를 든 그대로 함께
      if (fill.length) await tx`update class.records set ${tx(Object.fromEntries(fill.map((k) => [k, r[k]])))}, ver = ver + 1 where session_id = ${to.session_id} and class_id = ${to.class_id} and student_id = ${sid}`;
      await tx`delete from class.records where session_id = ${old.session_id} and class_id = ${old.class_id} and student_id = ${sid}`;
      f.clash += hit.length;
      const from = cells.find((c) => c.session_id === old.session_id && c.class_id === old.class_id)!;
      for (const k of hit) logs.push({ course_id: course, term_id: to.term_id, target: "record", kind: "edit", field: k, session_id: to.session_id, class_id: to.class_id, subject_id: to.subject_id, student_id: sid,
        before: recVal(k, a[k]), after: recVal(k, b[k]), row_new: false, label: `${to.cls} ${to.on_date} ${to.sub} (${from.cls}에서 옮긴 값과 다름)` });
    }
    // 바뀐 내역의 줄도 새 칸을 가리키게(되돌리기가 옮겨 간 줄을 찾는다). 적힌 때의 반 이름(label)은 그대로
    if (logOn) await tx`update class.change_log set session_id = ${to.session_id}, class_id = ${to.class_id} where target = 'record' and student_id = ${sid} and session_id = ${old.session_id} and class_id = ${old.class_id}`;
    f.moved++;
  }
  if (logs.length && logOn) await logChanges(tx, ws, email, logs);
  // 복습 점수: 줄은 원래 하나(학기 · 과목 · 학생 · 차수). 본 날로 적힌 수업 칸만 새 반의 것으로
  for (const v of revs) {
    const t = go(v);
    if (t == null) continue;
    const to = pairs(at(v.class_id as number, v), at(t, v)).get(v.session_id as number);
    if (!to) { if (ses == null || v.session_id === ses) f.kept++; continue; }
    await tx`update class.review_scores set session_id = ${to.session_id}, class_id = ${to.class_id}, ver = ver + 1 where term_id = ${v.term_id} and subject_id = ${v.subject_id} and student_id = ${v.student_id} and no = ${v.no}`;
    if (logOn) await tx`update class.change_log set session_id = ${to.session_id}, class_id = ${to.class_id} where target = 'record' and field in ('test', ${`rv${v.no}`}) and student_id = ${v.student_id} and session_id = ${v.session_id} and class_id = ${v.class_id}`; // 내역도 새 칸으로(되돌리기)
    f.moved++;
  }
  return f;
}
