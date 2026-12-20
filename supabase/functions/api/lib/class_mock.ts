// 실전특강의 시험 = 모의고사(원장님 확정 2026-12-19 — "모의고사 하나뿐이에요"). 점수는 모의고사 영역(assess.*)에만 있고 실전특강 쪽에는 없다.
// 이 파일은 학기에 이은 모의고사 회차(class.term_mocks)를 읽어 시험 계산(lib/exam_calc.ts examStats)이 받는 칸·점수 모양으로 바꾼다.
//   읽기는 모의고사 영역의 lib(lib/mock_data.ts loadSheet·toCalc, lib/mock_calc.ts calc)를 그대로 부른다 — 권한 검사가 없는 함수라
//   수업 권한만 있는 분의 평가 셈에도 모의 몫(35)이 들어간다. 모의고사 영역의 액션·응답은 바꾸지 않는다.
//   칸 = 모의고사 과목 칸(수학: 대수·기하·조합 …, 과학: 물리·화학·생명과학·지구과학 …), 칸 만점 = 그 칸 문항 배점 합, 칸 점수 = 그 칸 문항 점수 합(다 비면 빈칸).
//   환산 = 모의고사 설정 config.conv(수학 1.2 · 과학 2/3) × 만점 → 수학 120 · 과학 80(기록표 '수학/100×120 + 과학/120×80' 과 같은 꼴로 셈, exam_calc).
//   빼기(그 회를 그 학생 셈에서 뺌) = class.mock_skips. 모의고사 영역의 응시 줄(attempts.status)은 쓰지 않는다.
//   보존용 기록(명부 학생이 아닌 응시 줄)은 학생 번호가 없어 실전특강 셈·석차에 넣지 않는다.
import type { Tx } from "./db.ts";
import { calc, type MockExam } from "./mock_calc.ts";
import { loadSheet, toCalc } from "./mock_data.ts";
import type { EPart, EScore } from "./exam_calc.ts";

/** 학기의 n회 = 모의고사 하나 */
export interface TermMock {
  id: number; no: number; assessment_id: number; title: string; school_year: number; round: number;
  /** 모의고사 날짜(비면 이 학기 칸 on_date) — 시험 날의 반을 찾는 날 */
  date: string | null; mock_date: string | null; on_date: string | null; rank_basis: string; ver: number;
}

/** 모의고사 한 회(계산 파일 입력 모양)를 칸·점수로. idBase: 칸 번호 시작(회차마다 겹치지 않게). sids: 응시 줄 차례의 학생 번호(보존용 기록 = null) */
export function mockParts(me: MockExam, sids: (string | null)[], idBase: number) {
  const k = calc({ ...me, students: me.students.map((s, i) => ({ ...s, name: s.name || `#${i}` })) });
  const parts: EPart[] = [];
  const at: { cat: "m" | "s"; i: number; id: number }[] = [];
  const add = (cat: "m" | "s", areas: string[], max: number[]) => areas.forEach((label, i) => {
    if (!(max[i] > 0)) return; // 문항이 없는 칸은 셈에 넣지 않는다(만점 0)
    const id = idBase + parts.length + 1;
    parts.push({ id, key: 0, label, category: cat === "m" ? "수학" : "과학", max: max[i], sort: parts.length });
    at.push({ cat, i, id });
  });
  add("m", k.mA, k.max.m);
  add("s", k.sA, k.max.s);
  const scores: EScore[] = [];
  k.rows.forEach((r, j) => {
    const sid = sids[j];
    if (!sid) return;
    for (const a of at) {
      const v = a.cat === "m" ? r.m[a.i] : r.s[a.i];
      if (v != null) scores.push({ part_id: a.id, student_id: sid, score: v, state: "응시", class_id: null });
    }
  });
  return { parts, scores, conv: { km: k.km, ks: k.ks } };
}

/** 학기에 이은 모의고사 회차(지운 모의고사는 빠짐) */
export async function termMocks(tx: Tx, termId: number): Promise<TermMock[]> {
  return (await tx`select m.id::int as id, m.no::int as no, m.assessment_id::int as assessment_id, a.title, a.school_year::int as school_year, a.round::int as round,
                          coalesce(a.date, m.on_date)::text as date, a.date::text as mock_date, m.on_date::text as on_date, m.rank_basis, m.ver::int as ver
                   from class.term_mocks m join assess.assessments a on a.id = m.assessment_id and a.kind = 'mock' and a.status = 'active'
                   where m.term_id = ${termId} order by m.no`) as unknown as TermMock[];
}

/** 모의고사 회차 목록의 칸·점수·환산 비율(빼기 없음). 학기 회차(termMockData)와 11월 진단(학기에 잇지 않은 시험, areas/class/report_nov.ts)이 같이 쓴다 */
export async function mocksLoad(tx: Tx, list: TermMock[]) {
  return await Promise.all(list.map(async (m) => {
    const [e] = await tx`select config from assess.assessments where id = ${m.assessment_id}`;
    const sh = await loadSheet(tx, m.assessment_id);
    return { m, ...mockParts(toCalc({ config: (e?.config ?? {}) as never }, sh), sh.takers.map((t) => t.student_id), m.id * 1000) };
  }));
}
export type MockData = (Awaited<ReturnType<typeof mocksLoad>>[number] & { skip: Set<string> })[];

/** 학기 모의고사 회차마다 칸·점수·환산 비율·빼기 학생을 읽는다 */
export async function termMockData(tx: Tx, termId: number) {
  const list = await termMocks(tx, termId);
  const [loaded, skips] = await Promise.all([
    mocksLoad(tx, list),
    tx`select s.mock_id::int as mock_id, s.student_id::text as student_id from class.mock_skips s join class.term_mocks m on m.id = s.mock_id where m.term_id = ${termId}`,
  ]);
  const skip = new Map<number, Set<string>>();
  for (const x of skips) { const s = skip.get(x.mock_id as number) ?? new Set<string>(); s.add(x.student_id as string); skip.set(x.mock_id as number, s); }
  return loaded.map((x) => ({ ...x, skip: skip.get(x.m.id) ?? new Set<string>() }));
}
