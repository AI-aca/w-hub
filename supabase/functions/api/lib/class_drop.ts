// 새 학기에서 빠진 학생(원장님 결정 12-31: 1차에는 있고 2차 반 예정이 없는 학생은 2차를 듣지 않는 학생).
//   빠짐 = 다음 학기 시작일 날짜로 반을 비움: 반 이력 '새학기' 줄(지금 반 → 빈 반) + enrollments.class_id null. 상태 값(수강 중 · 휴회)은 그대로 둔다 —
//   그만둠(left)은 날짜가 없어 앞 학기의 명단 · 주간 기록 · 평가 · 리포트에서도 사라지기 때문이다(lib/class_on.ts classOn). 반을 비우면 앞 학기는 그대로, 새 학기부터만 안 나온다.
//   표시는 이력만 보고 정한다(새 칸 없음). 다시 반을 넣으면 마지막 줄이 달라져 저절로 사라진다.
import type { Tx } from "./db.ts";
import { classNameOf, enrollLog } from "./class_log.ts";
import { addMove, ready0038 } from "./class_move.ts";
import { ready0060, splitOn } from "./class_sci.ts";
import { putSci } from "./class_sci_move.ts";
import { termOf } from "./scope.ts";

/** 새 학기에서 빠진 학생 → 읽는 글. 예 "2차에서 빠짐 (1차까지 수강)"(학기 이름 = 빠진 날에 시작한 학기와 그 앞 학기). studentId 를 주면 그 학생만 */
export async function dropTexts(tx: Tx, courseId: number, studentId: string | null = null): Promise<Map<string, { on: string; text: string }>> {
  const out = new Map<string, { on: string; text: string }>();
  if (!await ready0038(tx)) return out;
  const rows = await tx`select e.student_id::text as sid, m.on_date::text as on_date from class.enrollments e
    join lateral (select x.on_date, x.kind, x.to_class from class.class_moves x where x.course_id = e.course_id and x.student_id = e.student_id and x.kind not in ('휴회', '복귀') ${await ready0060(tx) ? tx`and x.track is null` : tx``}
                  order by x.on_date desc, x.id desc limit 1) m on true
    where e.course_id = ${courseId} and (${studentId}::uuid is null or e.student_id = ${studentId}::uuid) and e.class_id is null and e.status <> 'left' and m.kind = '새학기' and m.to_class is null`;
  if (!rows.length) return out;
  const terms = await tx`select name, starts_on::text as s from class.terms where course_id = ${courseId} and starts_on is not null order by starts_on desc, id desc`;
  for (const r of rows) {
    const on = r.on_date as string, i = terms.findIndex((t) => (t.s as string) <= on), now = i < 0 ? null : terms[i], before = i < 0 ? null : terms[i + 1];
    out.set(r.sid as string, { on, text: `${now ? now.name : "새 학기"}에서 빠짐${before ? ` (${before.name}까지 수강)` : ""}` });
  }
  return out;
}

/** 고른 학기에서 빠져 있는 학생: 빠진 날이 그 학기 시작일과 같거나 앞. 학기를 고르지 않았거나 시작일이 없으면 아무도 없음 */
export async function droppedIn(tx: Tx, courseId: number, term: number | undefined): Promise<Set<string>> {
  const [t] = term == null ? [] : await tx`select starts_on::text as s from class.terms where id = ${term} and course_id = ${courseId}`;
  if (!t?.s) return new Set();
  return new Set([...await dropTexts(tx, courseId)].filter(([, x]) => x.on <= (t.s as string)).map(([sid]) => sid));
}

/** 다음 학기 반 예정이 없는 학생 한 명. what = drop 적용하면 다음 학기에서 빠짐(반을 비움) · keep 지금 그대로 둠 · out 다른 과정이라 바꾸는 것 없이 다음 학기에 안 나옴.
 *  has = 빠지는데 다음 학기에 이미 적힌 주간 기록이나 복습 점수가 있음(빼면 DB 에는 남지만 화면에 안 나온다 — 창이 이름 옆에 알림. 막지는 않는다. 총괄 12-31). 없으면 안 실음
 *  sci_class_id = 과학 반이 수학 반과 다른 학생만(두 반을 따로 두는 과정). 같으면 안 실음 */
export type Unplanned = { student_id: string; name: string; what: "drop" | "keep" | "out"; class_id: number | null; sci_class_id?: number; has?: true };
type NT = { id: number; course_id: number; starts_on: string };

/** 그 학기에 적힌 주간 기록(값이 하나라도 있는 줄)이나 복습 점수가 있는 학생 */
export async function hasRecs(tx: Tx, termId: number, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  return new Set((await tx`
      select r.student_id::text as sid from class.records r join class.sessions s on s.id = r.session_id
      where s.term_id = ${termId} and r.student_id = any(${ids}::uuid[]) and num_nonnulls(r.att, r.book, r.beh, r.nt, r.hw, r.act, r.act_g, r.test, r.mock) > 0
      union
      select v.student_id::text from class.review_scores v where v.term_id = ${termId} and v.student_id = any(${ids}::uuid[]) and (v.score is not null or v.state <> '응시')`).map((r) => r.sid as string));
}

/** 예정이 없는 학생. 이번 학기는 body.term_id, 안 보냈으면 예정을 넣을 때의 학기들. 예정이 한 줄도 없으면 아무도 빼지 않는다(빈 목록 — 예정을 아직 안 넣은 것이지 모두 빠진 것이 아님).
 *  같은 과정: 수강생 모두(1차에 반이 없던 학생 · 휴회 중인 학생도) drop. 다만 아래는 keep —
 *    · 시작일 또는 그 뒤에 반을 옮기거나 정한 학생(다시 듣게 된 학생 · 새 학기에 넣은 학생)
 *    · 이번 학기가 끝난 뒤 새로 등록한 학생(새 학기에만 온 학생)
 *  이미 앞서 빠진 학생은 싣지 않는다(두 번 처리하지 않음).
 *  다른 과정: 그 과정에 이미 등록돼 있으면 keep, 아니면(이번 학기에 반이 있던 학생만) out */
export async function unplannedOf(tx: Tx, ws: string, nt: NT, termId: unknown): Promise<Unplanned[]> {
  const src = termId == null || termId === "" ? await tx`select distinct t.id::int as id, t.course_id::int as c from class.next_places p join class.terms t on t.id = p.from_term_id where p.term_id = ${nt.id}`
    : [await termOf(tx, ws, termId)].map((t) => ({ id: t.id, c: t.course_id }));
  const [any] = await tx`select 1 from class.next_places where term_id = ${nt.id} limit 1`;
  if (!any || !src.length) return [];
  const courses = [...new Set(src.map((s) => s.c as number))], same = courses.includes(nt.course_id);
  const split = await splitOn(tx, nt.course_id);
  const rows = await tx`select s.id::text as student_id, s.name, x.student_id is not null as here, x.class_id::int as class_id${split ? tx`, x.sci_class_id::int as sci` : tx``}
                        from people.students s left join class.enrollments x on x.course_id = ${nt.course_id} and x.student_id = s.id and x.status <> 'left'
                        where s.id in (select e.student_id from class.enrollments e where e.course_id = any(${courses}::bigint[]) and e.status <> 'left' and (e.class_id is not null or e.course_id = ${nt.course_id}))
                          and not exists (select 1 from class.next_places p where p.term_id = ${nt.id} and p.student_id = s.id)
                        order by s.name, s.name_no, s.id`;
  if (!rows.length) return [];
  const cls = (r: Record<string, unknown>) => ({ class_id: r.class_id as number | null, ...(r.sci != null && r.sci !== r.class_id ? { sci_class_id: r.sci as number } : {}) });
  if (!same) return rows.map((r) => ({ student_id: r.student_id, name: r.name, what: r.here ? "keep" : "out", ...cls(r) }));
  const ids = rows.map((r) => r.student_id as string), gone = await dropTexts(tx, nt.course_id);
  const late = new Set((await tx`
      select m.student_id::text as sid from class.class_moves m where m.course_id = ${nt.course_id} and m.student_id = any(${ids}::uuid[]) and m.kind not in ('휴회', '복귀') and m.on_date >= ${nt.starts_on}::date
      union
      select l.student_id::text from class.change_log l where l.workspace_id = ${ws} and l.course_id = ${nt.course_id} and l.student_id = any(${ids}::uuid[]) and l.target = 'roster'
        and ((l.kind = 'add' and (l.at at time zone 'Asia/Seoul')::date > least((select max(t.ends_on) from class.terms t where t.id = any(${src.map((s) => s.id as number)}::bigint[]) and t.course_id = ${nt.course_id}), ${nt.starts_on}::date - 1))
          or (l.field in ('class_id', 'status') and (l.at at time zone 'Asia/Seoul')::date >= ${nt.starts_on}::date))`).map((r) => r.sid as string));
  const has = await hasRecs(tx, nt.id, ids);
  return rows.filter((r) => !gone.has(r.student_id as string)).map((r) => {
    const sid = r.student_id as string, what = !r.here ? "out" : late.has(sid) ? "keep" : "drop";
    return { student_id: sid, name: r.name as string, what, ...cls(r), ...(what === "drop" && has.has(sid) ? { has: true as const } : {}) };
  });
}

/** 반 예정이 있지만 그만둔 학생 번호: 다음 학기 과정에서 그만둠이거나, 그 과정에 아직 없고 예정을 넣은 이번 학기 과정에서 그만둠.
 *  [새 학기에 넣기]가 넣지 않고 이름을 알린다(총괄 12-31). 예정 줄은 지우지 않는다 — [다시 수강]을 누른 뒤 적용하면 들어간다. 반마다의 예정 인원 · 정원 넘침에도 세지 않는다 */
export async function quitPlans(tx: Tx, termId: number): Promise<Set<string>> {
  return new Set((await tx`select p.student_id::text as sid from class.next_places p join class.terms t on t.id = p.term_id
      left join class.enrollments e on e.course_id = t.course_id and e.student_id = p.student_id
      left join class.terms f on f.id = p.from_term_id left join class.enrollments o on o.course_id = f.course_id and o.student_id = p.student_id
    where p.term_id = ${termId} and (e.status = 'left' or (e.student_id is null and o.status = 'left'))`).map((r) => r.sid as string));
}

/** 빠짐 쓰기(nextApply 안에서만): 시작일 날짜로 반을 비운다 → 뺀 학생 수. 창을 연 뒤 반이 바뀌었으면 그 학생은 건너뛴다(줄을 잠그고 다시 봄) */
export async function dropKids(tx: Tx, email: string, ws: string, nt: NT, course: string, list: Unplanned[]): Promise<number> {
  let n = 0;
  const r60 = await ready0060(tx);
  for (const x of list) {
    if (x.what !== "drop") continue;
    const [e] = await tx`select class_id::int as class_id, status${r60 ? tx`, sci_class_id::int as sci` : tx``} from class.enrollments where course_id = ${nt.course_id} and student_id = ${x.student_id} for update`;
    if (!e || e.status === "left" || (e.class_id ?? null) !== (x.class_id ?? null)) continue;
    await addMove(tx, email, { course_id: nt.course_id, student_id: x.student_id, on_date: nt.starts_on, from_class: x.class_id, to_class: null, kind: "새학기", note: "새 학기 반 예정 없음" });
    await tx`update class.enrollments set class_id = null, ver = ver + 1, updated_at = now(), updated_by = ${email} where course_id = ${nt.course_id} and student_id = ${x.student_id}`;
    if (r60) await putSci(tx, email, { course_id: nt.course_id, student_id: x.student_id, on_date: nt.starts_on, kind: "새학기", note: "새 학기 반 예정 없음" }, e.sci ?? null, null); // 과학 반도 같이 비운다
    await enrollLog(tx, email, ws, { what: "반 이동", course_id: nt.course_id, course, student_id: x.student_id,
      changes: { ...(x.class_id == null ? {} : { 반: [await classNameOf(tx, x.class_id), ""] }), "날짜·종류": ["", `${nt.starts_on} 새학기(반 예정 없음 — 빠짐)`] } });
    n++;
  }
  return n;
}
