// 실전특강 과정의 학년도와 그 학년도 모의고사 목록(원장님 12-29: "같은 학년도면 1회부터 다 보여야지"). 읽기만 — 평가 · 리포트의 셈은 이 가운데 과정 학생의 점수가 있는 시험을 학기마다 추린 것(class.term_rounds, 0064)을 쓴다.
import type { Tx } from "./db.ts";
import { fail, numOpt } from "./util.ts";

/** 학년도 칸 값(비우면 null = 과정 이름 앞 네 자리로 찾음) */
export function yearIn(v: unknown): number | null {
  const y = numOpt(v, "학년도");
  if (y != null && (!Number.isInteger(y) || y < 2000 || y > 2100)) fail("학년도는 2000~2100 사이 네 자리 숫자로 넣으세요.");
  return y;
}

/** 과정의 학년도: 정한 값(courses.school_year) → 전에 학기에 넣은 모의고사의 학년도 → 과정 이름 앞의 네 자리 숫자 → 없으면 null (DB 함수 class.course_year 하나로 셈) */
export async function courseYear(tx: Tx, courseId: number): Promise<number | null> {
  return ((await tx`select class.course_year(${courseId}) as y`)[0]?.y as number | null) ?? null;
}

/** 그 학년도의 모의고사 + 이 학기에 이은 시험(다른 학년도여도 빠지지 않게). rounds = 이 학기 회차(no · 시험 날은 그 값 그대로).
 *  on = 모의고사 설정의 '모의 종합 반영'(끈 시험은 total_off — 평가에 안 듦) · has = 이 과정에 등록한 학생 가운데 한 명이라도 점수가 있음(평가 · 리포트에 드는 조건, 0064) · none = 아직 아무도 점수가 없음(앞으로 볼 시험)
 *  has 도 none 도 아니면 과정 밖 학생만 본 시험 — 부르는 쪽이 어디에도 보이지 않게 뺀다 · ver = 그 줄의 판 번호(없으면 0) · no = 이 학기 평가의 회차 번호(안 들어가면 null) · takers = 명부 학생 응시 수(특강 밖까지)
 *  몇 명 가운데 몇 명: of = 지금 수강생(그만둔 학생 빼고) · took = 그 가운데 응시 줄이 있는 학생 · scored = 그 가운데 점수가 하나라도 있는 학생 */
//  점수가 있는지는 응시 한 줄마다 점수 하나만 찾는다(0064 와 같은 꼴 — item_scores 를 join 하면 점수 표를 처음부터 훑어 느려진다)
export async function yearMocks(tx: Tx, ws: string, t: { course_id: number }, year: number | null, rounds: { no: number; assessment_id: number; on_date: string | null }[]) {
  const inTerm = new Map(rounds.map((x) => [x.assessment_id, x]));
  const rows = await tx`select a.id::int as id, a.school_year::int as school_year, a.round::int as round, a.title, a.date::text as date, a.in_mock_total as on, coalesce(cm.ver, 0)::int as ver, coalesce(cm.rank_basis, 'course') as rank_basis, cm.on_date::text as own_date,
      (select count(*)::int from assess.attempts t where t.assessment_id = a.id and t.kind = 'mock' and t.student_id is not null) as takers,
      (select count(*)::int from class.enrollments e where e.course_id = ${t.course_id} and e.status <> 'left') as of, n.took, n.scored,
      exists (select 1 from assess.attempts x join class.enrollments e on e.course_id = ${t.course_id} and e.student_id = x.student_id where x.assessment_id = a.id and x.kind = 'mock' and (select true from assess.item_scores s where s.attempt_id = x.id and s.score is not null limit 1)) as has,
      not exists (select 1 from assess.attempts x where x.assessment_id = a.id and x.kind = 'mock' and (select true from assess.item_scores s where s.attempt_id = x.id and s.score is not null limit 1)) as none
    from assess.assessments a left join class.course_mocks cm on cm.course_id = ${t.course_id} and cm.assessment_id = a.id
      cross join lateral (select count(*)::int as took, count(*) filter (where (select true from assess.item_scores s where s.attempt_id = x.id and s.score is not null limit 1))::int as scored
        from assess.attempts x join class.enrollments e on e.course_id = ${t.course_id} and e.student_id = x.student_id and e.status <> 'left' where x.assessment_id = a.id and x.kind = 'mock') n
    where a.workspace_id = ${ws} and a.kind = 'mock' and a.status = 'active'
      and (a.school_year = ${year ?? -1} or a.id = any(${[...inTerm.keys()]}::bigint[])
        or exists (select 1 from class.term_mocks l join class.terms n on n.id = l.term_id where n.course_id = ${t.course_id} and l.assessment_id = a.id)) order by a.school_year, a.round, a.id`;
  return rows.map((x) => { const r = inTerm.get(x.id as number); return { assessment_id: x.id as number, school_year: x.school_year as number, mock_round: x.round as number, name: x.title as string,
    on_date: (r ? r.on_date : x.date ?? x.own_date) as string | null, takers: x.takers as number, of: x.of as number, took: x.took as number, scored: x.scored as number, has: x.has as boolean, none: x.none as boolean, no: r?.no ?? null,
    on: x.on as boolean, ver: x.ver as number, ...(x.on ? {} : { total_off: true }), rank_basis: x.rank_basis as string, mock_date: x.date as string | null, own_date: x.own_date as string | null }; });
}

/** 이 학기 기간 밖에 본 시험(원장님 12-31 — 평가의 모의고사는 그 학기 기간 안에 본 것만) → 끝난 뒤면 late { ends_on }, 시작 전이면 early { starts_on }. next = 그 시험이 들어가는 학기 이름(같은 과정에서 그날이 기간 안인 학기, 여럿이면 먼저 끝나는 것, 아직 없으면 null). class.term_rounds 와 같은 규칙이고 읽기만 한다.
 *  전에 이 학기에 손으로 이은 시험(term_mocks)도 날짜가 기간 밖이면 여기에 든다. 날짜가 없는 시험을 이은 것만 이 학기에 들어가므로 뺀다(0064) */
export interface OutMock { late: { ends_on: string; next: string | null } | null; early: { starts_on: string; next: string | null } | null }
export async function outMocks(tx: Tx, termId: number, ids: number[]): Promise<Map<number, OutMock>> {
  const rows = await tx`select a.id::int as id, t.starts_on::text as starts_on, t.ends_on::text as ends_on, coalesce(a.date, cm.on_date) < t.starts_on as early,
      (select n.name from class.terms n where n.course_id = t.course_id and (coalesce(a.date, cm.on_date) between coalesce(n.starts_on, '-infinity'::date) and coalesce(n.ends_on, 'infinity'::date)
          or (a.date is null and exists (select 1 from class.term_mocks l where l.term_id = n.id and l.assessment_id = a.id))) order by n.ends_on nulls last, n.id limit 1) as next
    from class.terms t join assess.assessments a on a.id = any(${ids}::bigint[])
      left join class.course_mocks cm on cm.course_id = t.course_id and cm.assessment_id = a.id
    where t.id = ${termId} and (coalesce(a.date, cm.on_date) > t.ends_on or coalesce(a.date, cm.on_date) < t.starts_on)
      and not (a.date is null and exists (select 1 from class.term_mocks l where l.term_id = t.id and l.assessment_id = a.id))`;
  return new Map(rows.map((x) => { const next = x.next as string | null; return [x.id as number, x.early ? { late: null, early: { starts_on: x.starts_on as string, next } } : { late: { ends_on: x.ends_on as string, next }, early: null }]; }));
}
