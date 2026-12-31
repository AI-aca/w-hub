// 실전특강 과정의 학년도와 그 학년도 모의고사 목록(원장님 12-29: "같은 학년도면 1회부터 다 보여야지"). 읽기만 — 평가 · 리포트의 셈은 이 가운데 넣기로 둔 시험을 학기마다 추린 것(class.term_rounds)을 쓴다.
import type { Tx } from "./db.ts";
import { fail, numOpt } from "./util.ts";
import { mocksLoad, type TermMock } from "./class_mock.ts";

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

/** 그 학년도의 모의고사 전부 + 이 학기 평가에 넣은 시험(다른 학년도여도 빠지지 않게). rounds = 이 학기 회차(no · 시험 날 · 점수 유무는 그 값 그대로).
 *  on = 평가 · 리포트에 넣기 체크(손대지 않은 시험은 모의고사 설정의 '모의 종합 반영' 값 — 보기 class.term_rounds 와 같은 규칙, 0055) · total_off = 반영을 끈 시험에만 · ver = 그 줄의 판 번호(없으면 0) · no = 이 학기 평가의 회차 번호(이 학기 평가에 들어가지 않는 시험은 null — 뺐거나 이 학기가 끝난 뒤에 봄 · 날짜 없음) · takers = 명부 학생 응시 수 · has = 점수가 하나라도 있음(학기 회차와 같은 규칙) */
export async function yearMocks(tx: Tx, ws: string, t: { course_id: number }, year: number | null, rounds: { no: number; assessment_id: number; on_date: string | null; has: boolean }[]) {
  const inTerm = new Map(rounds.map((x) => [x.assessment_id, x]));
  const rows = await tx`select a.id::int as id, a.school_year::int as school_year, a.round::int as round, a.title, a.date::text as date, coalesce(cm.included, a.in_mock_total) as included, a.in_mock_total as in_total, coalesce(cm.ver, 0)::int as ver, coalesce(cm.rank_basis, 'course') as rank_basis, cm.on_date::text as own_date,
      (select count(*)::int from assess.attempts t where t.assessment_id = a.id and t.kind = 'mock' and t.student_id is not null) as takers
    from assess.assessments a left join class.course_mocks cm on cm.course_id = ${t.course_id} and cm.assessment_id = a.id
    where a.workspace_id = ${ws} and a.kind = 'mock' and a.status = 'active'
      and (a.school_year = ${year ?? -1} or cm.course_id is not null or a.id = any(${[...inTerm.keys()]}::bigint[])) order by a.school_year, a.round, a.id`;
  const rest = rows.filter((x) => !inTerm.has(x.id as number)).map((x) => ({ id: x.id, no: 0, assessment_id: x.id, title: x.title, school_year: x.school_year, round: x.round,
    date: x.date, mock_date: x.date, on_date: null, rank_basis: "course", ver: 0 }) as TermMock);
  const has = new Map((await mocksLoad(tx, rest)).map((x) => [x.m.assessment_id, x.scores.some((s) => s.score != null)]));
  return rows.map((x) => { const r = inTerm.get(x.id as number); return { assessment_id: x.id as number, school_year: x.school_year as number, mock_round: x.round as number, name: x.title as string,
    on_date: r ? r.on_date : (x.date ?? x.own_date) as string | null, takers: x.takers as number, has: r ? r.has : has.get(x.id as number) ?? false, no: r?.no ?? null,
    on: x.included as boolean, ver: x.ver as number, ...(x.in_total ? {} : { total_off: true }), rank_basis: x.rank_basis as string, mock_date: x.date as string | null, own_date: x.own_date as string | null }; });
}

/** 이 학기 기간 밖에 본 시험(원장님 12-31 — 평가의 모의고사는 그 학기 기간 안에 본 것만) → 끝난 뒤면 late { ends_on }, 시작 전이면 early { starts_on }. next = 그 시험이 들어가는 학기 이름(같은 과정에서 그날이 기간 안인 학기, 여럿이면 먼저 끝나는 것, 아직 없으면 null). class.term_rounds 와 같은 규칙이고 읽기만 한다.
 *  전에 이 학기에 손으로 넣어 둔 시험(term_mocks)은 끝난 뒤에 봤어도 이 학기에 들어가므로 넣지 않는다 */
export interface OutMock { late: { ends_on: string; next: string | null } | null; early: { starts_on: string; next: string | null } | null }
export async function outMocks(tx: Tx, termId: number, ids: number[]): Promise<Map<number, OutMock>> {
  const rows = await tx`select a.id::int as id, t.starts_on::text as starts_on, t.ends_on::text as ends_on, coalesce(a.date, cm.on_date) < t.starts_on as early,
      (select n.name from class.terms n where n.course_id = t.course_id and (coalesce(a.date, cm.on_date) between coalesce(n.starts_on, '-infinity'::date) and coalesce(n.ends_on, 'infinity'::date)
          or exists (select 1 from class.term_mocks l where l.term_id = n.id and l.assessment_id = a.id)) order by n.ends_on nulls last, n.id limit 1) as next
    from class.terms t join assess.assessments a on a.id = any(${ids}::bigint[])
      left join class.course_mocks cm on cm.course_id = t.course_id and cm.assessment_id = a.id
    where t.id = ${termId} and (coalesce(a.date, cm.on_date) > t.ends_on or coalesce(a.date, cm.on_date) < t.starts_on)
      and not exists (select 1 from class.term_mocks l where l.term_id = t.id and l.assessment_id = a.id)`;
  return new Map(rows.map((x) => { const next = x.next as string | null; return [x.id as number, x.early ? { late: null, early: { starts_on: x.starts_on as string, next } } : { late: { ends_on: x.ends_on as string, next }, early: null }]; }));
}
