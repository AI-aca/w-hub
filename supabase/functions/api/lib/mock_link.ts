// 실전특강 '모의' 회차 ↔ 모의고사 시험 연결(Q-01, 51번 X-01~X-05). 이중 입력을 막는다.
// 연결된 회차(assess.assessments.class_session_id)의 실전특강 쪽 모의 값은 class.records.mock·class.mock_max 대신 모의고사에서 읽는다:
//   과목 원점수 = 그 학생의 모의고사 '영역' 점수 — 실전특강 과목 이름과 같은 이름의 영역(수학 과목 → 수학 영역, 과학 과목 → 과학 영역)
//   만점      = 그 영역의 만점(문항 배점 합)
//   영역 점수·만점은 모의 계산 파일(mock_calc.ts calc)의 결과를 그대로 쓴다(원본 C-01·C-06). 같은 이름 영역이 없으면 빈 값.
// 커트라인(X-04, Q-10): 연결된 회차는 모의고사 커트라인 줄 중 그룹 번호(grp)가 있는 줄의 총점을 그 모의 회차의 그룹 안전선으로 쓴다.
// 연결 안 된 회차는 지금처럼(class.records.mock · class.mock_max/mock_default · class.cutlines). 실전특강 계산(weekly_eval·weekly_admit)은 그대로.
import type { Tx } from "./db.ts";
import { calc, type Num } from "./mock_calc.ts";
import { areasOf, type Exam, loadSheet, toCalc } from "./mock_data.ts";

/** 연결된 회차의 학생 한 명 × 과목 모의 값(수강 중인 반의 그 회차 칸 과목) */
export interface LinkCell { session_id: number; class_id: number; student_id: string; subject_id: number; mock: Num }
export interface Link {
  /** 회차 id → 연결된 시험 {id, 학년도, 차수, 제목} */
  sessions: Map<number, { id: number; school_year: number; round: number; title: string }>;
  cells: LinkCell[];
  /** `${회차}:${과목}` → 만점(같은 이름 영역이 없으면 null) */
  max: Map<string, Num>;
  /** 회차 id → 그룹 번호 → 안전선(총점) */
  cut: Map<number, Record<number, number | null>>;
}

export async function linkOf(tx: Tx, termId: number): Promise<Link> {
  const out: Link = { sessions: new Map(), cells: [], max: new Map(), cut: new Map() };
  const exams = await tx`select a.id::int as id, a.school_year, a.round, a.title, a.config, a.class_session_id::int as session_id, t.course_id::int as course_id
                         from assess.assessments a join class.sessions s on s.id = a.class_session_id join class.terms t on t.id = s.term_id
                         where s.term_id = ${termId} and s.mock and a.status = 'active' and a.kind = 'mock'`;
  for (const x of exams) {
    const sid = x.session_id as number;
    out.sessions.set(sid, { id: x.id as number, school_year: x.school_year as number, round: x.round as number, title: x.title as string });
    const sh = await loadSheet(tx, x.id as number);
    const k = calc(toCalc(x as unknown as Pick<Exam, "config">, sh));
    const byStudent = new Map<string, number>();
    sh.takers.forEach((t, i) => { if (t.student_id) byStudent.set(t.student_id, i); });
    const areas = { 수학: areasOf(x as unknown as Pick<Exam, "config">, "math"), 과학: areasOf(x as unknown as Pick<Exam, "config">, "sci") };
    const cells = await tx`select c.class_id::int as class_id, c.subject_id::int as subject_id, b.name, b.category
                           from class.session_cells c join class.subjects b on b.id = c.subject_id where c.session_id = ${sid}`;
    const enr = await tx`select student_id::text as student_id, class_id::int as class_id from class.enrollments
                         where course_id = ${x.course_id} and status = 'active' and class_id is not null`;
    for (const c of cells) {
      const cat = c.category as "수학" | "과학" | "기타";
      const ai = cat === "기타" ? -1 : areas[cat].indexOf(c.name as string);
      out.max.set(`${sid}:${c.subject_id}`, ai < 0 ? null : cat === "수학" ? k.max.m[ai] : k.max.s[ai]);
      for (const e of enr.filter((y) => y.class_id === c.class_id)) {
        const ri = byStudent.get(e.student_id as string);
        const row = ri == null ? null : k.rows[ri];
        const v = ai < 0 || !row ? null : cat === "수학" ? row.m[ai] : row.s[ai];
        out.cells.push({ session_id: sid, class_id: c.class_id as number, student_id: e.student_id as string, subject_id: c.subject_id as number, mock: v });
      }
    }
    const g: Record<number, number | null> = {};
    for (const c of sh.cutoffs) if (c.grp != null) g[c.grp] = c.total;
    if (Object.keys(g).length) out.cut.set(sid, g);
  }
  return out;
}

/** 실전특강 기록 목록에 연결 값을 덮는다: 연결된 회차의 class.records.mock 은 버리고 모의고사 값으로. 기록 줄이 없던 학생은 make 로 새 줄. */
export function withLink<T extends { session_id: number; student_id: string; mock: Num }>(recs: T[], link: Link, make: (c: LinkCell) => T, only?: Set<string>): T[] {
  if (!link.sessions.size) return recs;
  const out = recs.map((r) => (link.sessions.has(r.session_id) ? { ...r, mock: null } : r));
  for (const c of link.cells) {
    if (c.mock == null || (only && !only.has(c.student_id))) continue;
    const hit = out.find((r) => r.session_id === c.session_id && r.student_id === c.student_id);
    if (hit) hit.mock = c.mock; else out.push(make(c));
  }
  return out;
}

/** 모의 만점: 연결된 회차는 모의고사 영역 만점, 아니면 기존 규칙(fallback) */
export const maxWith = (link: Link, fallback: (sid: number, sub: number) => number | null) => (sid: number, sub: number): number | null =>
  link.sessions.has(sid) ? link.max.get(`${sid}:${sub}`) ?? null : fallback(sid, sub);

/** 연결 안내 한 줄(화면 표시용) */
export const linkLabel = (x: { school_year: number; round: number; title: string }) => `${x.school_year}학년도 ${x.round}차 ${x.title}`.trim();
