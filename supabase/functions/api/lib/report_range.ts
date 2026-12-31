// 고른 범위로 만드는 학생 리포트(원장님 12-29 "어디부터 어디까지의 기록으로 나갈지", 0052 class.report_sets)의 자료 모으기. 셈은 평가와 같은 함수(weekly/dashboard.ts evalData)가 한다.
//   범위 = 한 과정 안의 시작 주 ~ 끝 주(학기를 넘어도 됨). 기준(비율 · 감점) · 반 · 저장 자리 = 끝 주가 있는 학기.
//   날짜가 없는 자료(옮겨 온 횟수 · 수업 날을 모르는 복습 테스트)는 그 학기의 기록이 모두 범위 안일 때만 넣는다(일부만 고르면 언제 것인지 알 수 없음 — 뺀 학생에게 한 줄로 알림).
//   넣은 모의고사 = 고른 것 그대로(시험 날이 범위 밖이어도 · 평가에 넣지 않은 시험이어도).
import type { Tx } from "./db.ts";
import { type MockData, mocksLoad, type TermMock } from "./class_mock.ts";
import { type Session, weeksOf } from "./weekly_eval.ts";
import { kstToday } from "./week_score.ts";
import { classOn, keepOf, lostKid, membersOf } from "./class_on.ts";
import { trackOf } from "./class_track.ts";
import { fail } from "./util.ts";

export interface RSet {
  term_id: number; no: number; name: string; mocks_only: boolean; from_term_id: number | null; from_on: string | null; to_on: string | null; mock_ids: number[];
  /** 시작 주 · 끝 주의 이름(0062). from_on · to_on 은 읽을 때 그 주의 지금 첫 수업 날 · 마지막 수업 날로 맞춘 것 */ from_week: string | null; to_week: string | null; /** 그 주가 시간표에 없음 — 저장된 날짜로 본다 */ from_gone?: boolean; to_gone?: boolean;
  target: "all" | "class" | "student"; class_ids: number[]; student_ids: string[]; /** 명단(student_ids)과 반을 정한 날(0053). 없으면 대상 · 끝 주로 본다 */ class_on: string | null; ver: number;
}
export interface TermWeeks { id: number; name: string; starts_on: string | null; ends_on: string | null; weeks: { label: string; from: string; to: string; /** 기록이 있음 */ rec: boolean }[] }

/** 과정의 학기(시작일 차례)마다 수업 주. 주 = 같은 주차 이름의 수업(평가와 같은 weeksOf) */
export async function courseWeeks(tx: Tx, courseId: number): Promise<TermWeeks[]> {
  const terms = await tx`select id::int as id, name, starts_on::text as starts_on, ends_on::text as ends_on from class.terms where course_id = ${courseId} order by starts_on nulls last, id`;
  const ss = await tx`select s.term_id::int as term_id, s.id::int as id, s.on_date::text as on_date, s.start_t, s.week_label, exists (select 1 from class.records r where r.session_id = s.id) as rec
                      from class.sessions s join class.terms t on t.id = s.term_id where t.course_id = ${courseId} and s.kind = 'class' order by s.on_date, s.start_t, s.id`;
  return terms.map((t) => {
    const L = ss.filter((x) => x.term_id === t.id), { weeks, weekOf } = weeksOf(L as unknown as Session[]);
    const has = new Set(L.filter((x) => x.rec).map((x) => weekOf.get(x.id as number)));
    return { id: t.id as number, name: t.name as string, starts_on: t.starts_on as string | null, ends_on: t.ends_on as string | null, weeks: weeks.map((w) => ({ label: w.label, from: w.from, to: w.to, rec: has.has(w.no) })) };
  });
}

/** 학기의 한 주: 이름으로 찾고, 이름을 모르면(0062 전에 만든 리포트) 그 날이 든 주 */
export const weekAt = (terms: TermWeeks[], termId: number | null, label: string | null | undefined, on: string | null) => {
  const L = terms.find((t) => t.id === termId)?.weeks ?? [];
  return label ? L.find((w) => w.label === label) : on ? L.find((w) => w.from <= on && on <= w.to) : undefined;
};
/** 저장된 주를 지금 시간표에서 찾아 그 주의 수업 날 전부를 범위로 맞춘다(만든 뒤 수업 날을 더하거나 옮겨도 그 주의 기록이 빠지지 않게). 없어진 주는 저장된 날짜 그대로 */
function nowRange<S extends RSet>(terms: TermWeeks[], s: S): S {
  if (s.mocks_only || !s.from_on || !s.to_on) return s;
  const a = weekAt(terms, s.from_term_id, s.from_week, s.from_on), b = weekAt(terms, s.term_id, s.to_week, s.to_on);
  const from = a?.from ?? s.from_on, to = b?.to ?? s.to_on;
  // 끝 주가 시작 주 앞으로 옮겨졌으면 두 주가 모두 들게
  return { ...s, from_on: from <= to ? from : b?.from ?? to, to_on: from <= to ? to : a?.to ?? from, from_week: a?.label ?? s.from_week, to_week: b?.label ?? s.to_week, from_gone: !a, to_gone: !b };
}

/** 범위 글: '1차 3주차 ~ 2차 2주차'(같은 학기면 '3주차 ~ 5주차'). 그 주가 시간표에서 없어졌으면 날짜로. s = setsOf 가 돌려준 것 */
export function rangeLabel(terms: TermWeeks[], s: Pick<RSet, "term_id" | "from_term_id" | "from_on" | "to_on" | "from_week" | "to_week">): string {
  const wk = (tid: number | null, d: string, label: string | null) => ({ t: terms.find((x) => x.id === tid)?.name ?? "", w: weekAt(terms, tid, label, d)?.label ?? `${d.slice(5)} (${"일월화수목금토"[new Date(d).getUTCDay()]})` });
  if (!s.from_on || !s.to_on) return "";
  const a = wk(s.from_term_id, s.from_on, s.from_week), b = wk(s.term_id, s.to_on, s.to_week);
  if (s.from_term_id !== s.term_id) return `${a.t} ${a.w} ~ ${b.t} ${b.w}`.trim();
  return a.w === b.w ? a.w : `${a.w} ~ ${b.w}`;
}

/** 리포트의 반을 보는 날: 만들 때 정한 날(class_on). 아직 정하지 않았으면 끝 주(아직 안 왔으면 오늘). 모의고사만이면 오늘(학기 밖이면 학기 첫날 · 끝 날) */
export function dayOf(s: Pick<RSet, "mocks_only" | "to_on"> & { class_on?: string | null }, term: { starts_on: string | null; ends_on: string | null }): string {
  if (s.class_on) return s.class_on;
  const today = kstToday();
  if (!s.mocks_only && s.to_on) return s.to_on < today ? s.to_on : today;
  return term.starts_on && today < term.starts_on ? term.starts_on : term.ends_on && term.ends_on < today ? term.ends_on : today;
}

/** gone = true 면 삭제한(감춘, 0058) 리포트에서 찾는다 */
export async function setOf(tx: Tx, termId: number, no: number, gone = false): Promise<RSet | null> {
  return (await setsOf(tx, [termId], gone)).find((s) => s.no === no) ?? null;
}
export type SetRow = RSet & { made_on: string; by_name: string; deleted_on: string | null; deleted_name: string };
/** 만든 리포트(삭제한 것은 빼고). gone = true 면 삭제한 것만 — 나중에 삭제한 것 먼저. 범위의 날짜는 지금 시간표에 맞춘 것(nowRange). weeks = 이미 읽은 과정의 주(없으면 읽는다). termIds 는 한 과정의 학기 */
export async function setsOf(tx: Tx, termIds: number[], gone = false, weeks?: TermWeeks[]): Promise<SetRow[]> {
  const rows = await tx`select s.term_id::int as term_id, s.no::int as no, s.name, s.mocks_only, s.from_term_id::int as from_term_id, s.from_on::text as from_on, s.to_on::text as to_on, s.from_week, s.to_week, s.mock_ids::bigint[] as mock_ids,
      s.target, s.class_ids::bigint[] as class_ids, s.student_ids::text[] as student_ids, s.class_on::text as class_on, s.ver::int as ver, to_char(s.created_at at time zone 'Asia/Seoul', 'YYYY-MM-DD') as made_on, coalesce(u.name, '') as by_name,
      to_char(s.deleted_at at time zone 'Asia/Seoul', 'YYYY-MM-DD') as deleted_on, coalesce(d.name, '') as deleted_name
    from class.report_sets s left join core.users u on u.email = s.created_by left join core.users d on d.email = nullif(s.deleted_by, '')
    where s.term_id = any(${termIds}::bigint[]) and (s.deleted_at is not null) = ${gone} order by s.deleted_at desc nulls last, s.created_at desc, s.term_id, s.no desc`;
  const need = !weeks && rows.some((r) => !r.mocks_only) ? (await tx`select course_id::int as id from class.terms where id = ${rows[0].term_id}`)[0].id as number : null;
  const terms = weeks ?? (need != null ? await courseWeeks(tx, need) : []);
  return (rows.map((r) => ({ ...r, mock_ids: ((r.mock_ids ?? []) as unknown[]).map(Number), class_ids: ((r.class_ids ?? []) as unknown[]).map(Number), student_ids: (r.student_ids ?? []) as string[] })) as unknown as SetRow[]).map((s) => nowRange(terms, s));
}
/** 이 리포트를 받는 학생인가(cls = 보는 날의 반). 만들 때 정한 명단이 있으면 대상이 전체 · 반이어도 그 명단만 */
export const inTarget = (s: RSet, sid: string, cls: number | null): boolean => cls != null && (s.class_on ? s.student_ids.includes(sid) : s.target === "all" || (s.target === "class" ? s.class_ids.includes(cls) : s.student_ids.includes(sid)));

/** 리포트를 받는 학생과 그 날의 반. on = 그 날 수강 중 · 휴회인 학생 모두(만들 때 고르는 자리 — 그 날 뒤에 그만둔 학생도), of = 만든 리포트 하나의 학생(만든 뒤 그만둔 학생도 남는다) */
export async function kidsOf(tx: Tx, courseId: number) {
  const mem = await membersOf(tx, courseId), tr = trackOf(mem);
  const on = [...mem].filter(([, m]) => !lostKid(m)).map(([sid]) => sid);
  const at = (day: string) => on.map((sid) => ({ sid, cls: tr.classOn(sid, day) }));
  const was = (sid: string, day: string) => { const m = mem.get(sid); return m ? classOn(keepOf(m.e), m.moves, day) : null; };
  return { on: at, of: (s: RSet, day: string) => (s.class_on ? s.student_ids.map((sid) => ({ sid, cls: was(sid, day) })) : at(day)).filter((x) => inTarget(s, x.sid, x.cls)) };
}

/** 이 학생의 총평 · 실행 계획을 고칠 수 있는 반 = 그 리포트에 보이는 반(만들 때 정한 날의 반). 리포트에 없는 학생 · 전에 저장한 기간 · 지망(no 0)이면 지금 반(now).
 *  지금 반이 비어 있으면 그 학기 끝 날짜의 반 — 새 학기에서 빠진 학생(class_drop.ts)의 앞 학기 글을 앞 학기 선생님이 계속 고친다(총괄 결정 12-31) */
export async function reportClass(tx: Tx, t: { id: number; course_id: number }, no: number, sid: string, now: number | null): Promise<number | null> {
  const s = no > 0 ? await setOf(tx, t.id, no) : null;
  if (!s && now != null) return now;
  const [term] = await tx`select starts_on::text as starts_on, ends_on::text as ends_on from class.terms where id = ${t.id}` as unknown as { starts_on: string | null; ends_on: string | null }[];
  const seen = s ? (await kidsOf(tx, t.course_id)).of(s, dayOf(s, term)).find((x) => x.sid === sid)?.cls ?? now : null;
  if (seen != null || !term.ends_on) return seen;
  const m = (await membersOf(tx, t.course_id)).get(sid);
  return m ? classOn(m.e, m.moves, term.ends_on) : null;
}

/** 고른 모의고사의 칸 · 점수 · 빼기. 회차 번호 = 끝 학기 평가의 번호 → 과정에서 정한 번호 → 학년도 회차 번호.
 *  그 번호가 겹치거나 시험 본 차례와 다르면(학기마다 1회부터 센 두 학기) 모두 학년도 회차 번호로, 그것도 겹치면 시험 날 차례로 1회부터 — 종이의 그래프 · '몇 점 올랐다' 글이 시험 본 차례대로 나오게 */
export async function pickedMocks(tx: Tx, ws: string, t: { id: number; course_id: number }, ids: number[]): Promise<MockData> {
  const rows = ids.length ? await tx`select a.id::int as aid, a.title, a.school_year::int as school_year, a.round::int as round, coalesce(a.date, m.on_date, cm.on_date)::text as date, a.date::text as mock_date,
        coalesce(m.on_date, cm.on_date)::text as on_date, m.id::int as id, m.no::int as no, cm.no::int as own_no, coalesce(m.rank_basis, cm.rank_basis, 'course') as rank_basis, coalesce(m.ver, cm.ver, 0)::int as ver
      from assess.assessments a left join class.term_rounds m on m.term_id = ${t.id} and m.assessment_id = a.id left join class.course_mocks cm on cm.course_id = ${t.course_id} and cm.assessment_id = a.id
      where a.id = any(${ids}::bigint[]) and a.workspace_id = ${ws} and a.kind = 'mock' and a.status = 'active' order by m.no nulls last, a.round, a.id` : [];
  const list: TermMock[] = [], uniq = (L: number[]) => new Set(L).size === L.length, want = rows.map((r) => (r.no ?? r.own_no ?? r.round) as number), years = rows.map((r) => r.round as number);
  const day = (i: number) => String(rows[i].date ?? "9"), byDay = rows.map((_, i) => i).sort((i, j) => day(i).localeCompare(day(j)) || (rows[i].aid as number) - (rows[j].aid as number)); // 시험 본 차례
  const nos = byDay.every((i, k) => !k || want[byDay[k - 1]] < want[i]) ? want : uniq(years) ? years : rows.map((_, i) => byDay.indexOf(i) + 1);
  for (const [i, r] of rows.entries()) {
    const no = nos[i];
    list.push({ id: (r.id as number | null) ?? 10_000_000 + (r.aid as number), no, assessment_id: r.aid as number, title: r.title as string, school_year: r.school_year as number, round: r.round as number,
      date: r.date as string | null, mock_date: r.mock_date as string | null, on_date: r.on_date as string | null, rank_basis: r.rank_basis as string, ver: r.ver as number });
  }
  list.sort((a, b) => a.no - b.no);
  const loaded = await mocksLoad(tx, list);
  const skips = ids.length ? await tx`select assessment_id::int as aid, student_id::text as sid from class.course_mock_skips where course_id = ${t.course_id} and assessment_id = any(${ids}::bigint[])` : [];
  return loaded.map((x) => ({ ...x, skip: new Set(skips.filter((s) => s.aid === x.m.assessment_id).map((s) => s.sid as string)) }));
}

/** 이 번호의 리포트(만든 리포트 · 전에 저장한 기간)가 있는지 보고 그 줄을 잡아 둔다. 없으면 총평 · 실행 계획을 저장하지 않는다(지운 리포트에 글이 남지 않게) */
export async function mustReport(tx: Tx, termId: number, no: number): Promise<void> {
  if ((await tx`select 1 from class.report_sets where term_id = ${termId} and no = ${no} and deleted_at is null for share`).length) return;
  if (!(await tx`select 1 from class.report_periods where term_id = ${termId} and no = ${no} for share`).length) fail("이 리포트는 지워졌거나 바뀌었습니다. 저장하지 않았습니다. 쓴 글은 칸에 그대로 있으니 복사해 두세요.");
}
