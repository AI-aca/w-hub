// 실전특강 과정의 학년도와 그 학년도 모의고사 목록(원장님 12-29: "같은 학년도면 1회부터 다 보여야지"). 읽기만 — 평가 · 리포트의 셈은 전처럼 학기에 넣은 시험(class.term_mocks)만 쓴다.
import type { Tx } from "./db.ts";
import { mocksLoad, type TermMock } from "./class_mock.ts";

/** 과정의 학년도(저장된 칸은 없음): 그 과정의 학기들에 넣어 둔 모의고사의 학년도(섞여 있으면 가장 많은 것) → 없으면 과정 이름 앞의 네 자리 숫자 → 없으면 null */
export async function courseYear(tx: Tx, courseId: number): Promise<number | null> {
  const [m] = await tx`select a.school_year::int as y from class.term_mocks m join class.terms t on t.id = m.term_id
    join assess.assessments a on a.id = m.assessment_id and a.kind = 'mock' and a.status = 'active'
    where t.course_id = ${courseId} group by a.school_year order by count(distinct a.id) desc, a.school_year desc limit 1`;
  if (m) return m.y as number;
  const [c] = await tx`select name from class.courses where id = ${courseId}`;
  const y = /^\s*(20\d{2})(?!\d)/.exec(String(c?.name ?? ""))?.[1];
  return y ? Number(y) : null;
}

/** 그 학년도의 모의고사 전부 + 이 학기 평가에 넣은 시험(다른 학년도여도 빠지지 않게). rounds = 이 학기 회차(no · 시험 날 · 점수 유무는 그 값 그대로).
 *  no = 이 학기 평가의 회차 번호(넣지 않은 시험은 null) · takers = 명부 학생 응시 수 · has = 점수가 하나라도 있음(학기 회차와 같은 규칙) */
export async function yearMocks(tx: Tx, ws: string, year: number | null, rounds: { no: number; assessment_id: number; on_date: string | null; has: boolean }[]) {
  const inTerm = new Map(rounds.map((x) => [x.assessment_id, x]));
  const rows = await tx`select a.id::int as id, a.school_year::int as school_year, a.round::int as round, a.title, a.date::text as date,
      (select count(*)::int from assess.attempts t where t.assessment_id = a.id and t.kind = 'mock' and t.student_id is not null) as takers
    from assess.assessments a where a.workspace_id = ${ws} and a.kind = 'mock' and a.status = 'active'
      and (a.school_year = ${year ?? -1} or a.id = any(${[...inTerm.keys()]}::bigint[])) order by a.school_year, a.round, a.id`;
  const rest = rows.filter((x) => !inTerm.has(x.id as number)).map((x) => ({ id: x.id, no: 0, assessment_id: x.id, title: x.title, school_year: x.school_year, round: x.round,
    date: x.date, mock_date: x.date, on_date: null, rank_basis: "course", ver: 0 }) as TermMock);
  const has = new Map((await mocksLoad(tx, rest)).map((x) => [x.m.assessment_id, x.scores.some((s) => s.score != null)]));
  return rows.map((x) => { const t = inTerm.get(x.id as number); return { assessment_id: x.id as number, school_year: x.school_year as number, mock_round: x.round as number, name: x.title as string,
    on_date: t ? t.on_date : x.date as string | null, takers: x.takers as number, has: t ? t.has : has.get(x.id as number) ?? false, no: t?.no ?? null }; });
}
