// 실전특강의 시험 = 모의고사(원장님 확정 2026-12-19 — "모의고사 하나뿐이에요"). 점수는 모의고사 영역(assess.*)에만 있고 실전특강 쪽에는 없다.
// 이 파일은 학기 평가에 들어가는 모의고사 회차(보기 class.term_rounds, 0052)를 읽어 시험 계산(lib/exam_calc.ts examStats)이 받는 칸·점수 모양으로 바꾼다.
//   읽기는 모의고사 영역의 lib(lib/mock_data.ts loadSheet·toCalc, lib/mock_calc.ts calc)를 그대로 부른다 — 권한 검사가 없는 함수라
//   수업 권한만 있는 분의 평가 셈에도 모의 몫(35)이 들어간다. 모의고사 영역의 액션·응답은 바꾸지 않는다.
//   칸 = 모의고사 과목 칸(수학: 대수·기하·조합 …, 과학: 물리·화학·생명과학·지구과학 …), 칸 만점 = 그 칸 문항 배점 합, 칸 점수 = 그 칸 문항 점수 합(다 비면 빈칸).
//   환산 = 모의고사 설정 config.conv(수학 1.2 · 과학 2/3) × 만점 → 수학 120 · 과학 80(기록표 '수학/100×120 + 과학/120×80' 과 같은 꼴로 셈, exam_calc).
//   빼기(그 회를 그 학생 셈에서 뺌) = class.course_mock_skips(과정 × 시험 × 학생). 모의고사 영역의 응시 줄(attempts.status)은 쓰지 않는다.
//   보존용 기록(명부 학생이 아닌 응시 줄)은 학생 번호가 없어 실전특강 셈·석차에 넣지 않는다.
import type { Tx } from "./db.ts";
import { areasOf, convOf, loadSheets, toCalc } from "./mock_data.ts";
import { badConv, mockParts } from "./mock_parts.ts";
import { parseRatio } from "./mock_calc.ts";
import { FULL, fullOf } from "./mock_full.ts";
export { mockParts };
import { EV } from "./class_words.ts";

/** 학기의 n회 = 모의고사 하나 */
export interface TermMock {
  id: number; no: number; assessment_id: number; title: string; school_year: number; round: number;
  /** 모의고사 날짜(비면 이 학기 칸 on_date) — 시험 날의 반을 찾는 날 */
  date: string | null; mock_date: string | null; on_date: string | null; rank_basis: string; ver: number;
}

/** 학기 평가에 들어가는 모의고사 회차: 그 학년도 시험 가운데 그 학기 기간 안에 봤고 과정 학생이 한 명이라도 점수가 있는 것(0064, 지운 모의고사는 빠짐) */
export async function termMocks(tx: Tx, termId: number): Promise<TermMock[]> {
  return (await tx`select m.id::int as id, m.no::int as no, m.assessment_id::int as assessment_id, a.title, a.school_year::int as school_year, a.round::int as round,
                          coalesce(a.date, m.on_date)::text as date, a.date::text as mock_date, m.on_date::text as on_date, m.rank_basis, m.ver::int as ver
                   from class.term_rounds m join assess.assessments a on a.id = m.assessment_id
                   where m.term_id = ${termId} order by m.no`) as unknown as TermMock[];
}

/** 모의고사 회차 목록의 칸·점수·환산 비율(빼기 없음). 학기 회차(termMockData)와 11월 진단(학기에 잇지 않은 시험, areas/class/report_nov.ts)이 같이 쓴다 */
export async function mocksLoad(tx: Tx, list: TermMock[]) {
  // 회차마다 따로 읽지 않고 한 번에(질의 6번 — 회차 수와 상관없이, loadSheets). 값은 회차마다 읽던 것과 같다
  const aids = list.map((m) => m.assessment_id);
  const cfg = new Map<number, unknown>();
  if (aids.length) for (const e of await tx`select id::int as id, config from assess.assessments where id = any(${aids}::bigint[])`) cfg.set(e.id as number, e.config);
  const sheets = await loadSheets(tx, aids);
  return list.map((m) => {
    const sh = sheets.get(m.assessment_id)!;
    return { m, ...mockParts(toCalc({ config: (cfg.get(m.assessment_id) ?? {}) as never }, sh), sh.takers.map((t) => t.student_id), m.id * 1000) };
  });
}
export type MockData = (Awaited<ReturnType<typeof mocksLoad>>[number] & { skip: Set<string> })[];

/** 환산 만점이 200 이 아닌 시험만: 시험 → 환산 만점. 점수를 읽지 않고 배점 합과 비율로만 센다([리포트 만들기]의 시험 고르기 — 아직 점수가 없는 시험도) */
export async function oddFulls(tx: Tx, ids: number[]): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  if (!ids.length) return out;
  const [exams, sums] = await Promise.all([tx`select id::int as id, config from assess.assessments where id = any(${ids}::bigint[])`,
    tx`select i.assessment_id::int as id, c.key, i.area, sum(i.max)::float8 as max from assess.items i join assess.sections c on c.id = i.section_id
       where i.assessment_id = any(${ids}::bigint[]) group by i.assessment_id, c.key, i.area`]);
  for (const x of exams) {
    const e = { config: (x.config ?? {}) as never }, c = convOf(e);
    if (badConv(c).length) continue; // 비율 오류는 따로 알린다
    const sum = (s: "math" | "sci") => { const on = areasOf(e, s); return sums.filter((y) => y.id === x.id && y.key === s && on.includes(y.area as string)).reduce((a, y) => a + Number(y.max), 0); };
    const full = fullOf(sum("math"), sum("sci"), { km: parseRatio(c.math), ks: parseRatio(c.sci) });
    if (full !== FULL) out.set(x.id as number, full);
  }
  return out;
}

/** 학기 모의고사 회차마다 칸·점수·환산 비율·빼기 학생을 읽는다 */
export async function termMockData(tx: Tx, termId: number) {
  const list = await termMocks(tx, termId);
  const [loaded, skips] = await Promise.all([
    mocksLoad(tx, list),
    tx`select m.id::int as mock_id, s.student_id::text as student_id from class.course_mock_skips s join class.terms t on t.course_id = s.course_id
       join class.term_rounds m on m.term_id = t.id and m.assessment_id = s.assessment_id where t.id = ${termId}`,
  ]);
  const skip = new Map<number, Set<string>>();
  for (const x of skips) { const s = skip.get(x.mock_id as number) ?? new Set<string>(); s.add(x.student_id as string); skip.set(x.mock_id as number, s); }
  return loaded.map((x) => ({ ...x, skip: skip.get(x.m.id) ?? new Set<string>() }));
}

/** 빼기 기록 이름(core.audit_log action) · 까닭 길이(한 줄). 빼기 저장(weekly/exam.ts mockSkipSave)·평가(evalClass skips)·바뀐 내역(class/log.ts)이 같이 쓴다 */
export const SKIP_ACTION = `${EV} 빼기`;
export const SKIP_WHY_MAX = 100;
export interface SkipNote { mock_id: number; student_id: string; reason: string; at: string; by_name: string }

/** 학생들의 빼기(class.course_mock_skips)와 까닭. 까닭은 칸이 따로 없어(migration 없이 — 총괄 결정 12-22) 그 학생 · 회의 마지막 빼기 기록(audit_log detail.reason)에서 읽는다.
 *  옛 기록(detail 에 학생 · 회차 id 가 없음)이나 기록이 없으면 까닭 "" — detail 모양이 달라도 깨지지 않게 글자(->>)로만 맞춘다.
 *  at · by_name = 빼기 줄의 updated_at · updated_by(계정 이름, 이메일은 보내지 않음) */
export async function skipNotes(tx: Tx, ws: string, termId: number, sids: string[]): Promise<SkipNote[]> {
  if (!sids.length) return [];
  const rows = await tx`select m.id::int as mock_id, m.assessment_id::int as assessment_id, s.student_id::text as student_id, s.updated_at as at, coalesce(u.name, '') as by_name
    from class.course_mock_skips s join class.terms t on t.course_id = s.course_id join class.term_rounds m on m.term_id = t.id and m.assessment_id = s.assessment_id
    left join core.users u on u.email = s.updated_by
    where t.id = ${termId} and s.student_id = any(${sids}::uuid[]) order by m.id, s.student_id`;
  if (!rows.length) return [];
  const logs = await tx`select coalesce(a.detail->>'assessment_id', (select m.assessment_id::text from class.term_mocks m where m.id::text = a.detail->>'mock_id')) as aid, a.detail->>'student_id' as student_id, a.detail->>'reason' as reason
    from core.audit_log a
    where a.workspace_id = ${ws} and a.area = 'scores_weekly' and a.action = ${SKIP_ACTION} and jsonb_typeof(a.detail) = 'object'
      and a.detail->>'term' in (select x.id::text from class.terms x where x.course_id = (select y.course_id from class.terms y where y.id = ${termId})) and a.detail->>'skip' = 'true' and a.detail->>'student_id' = any(${rows.map((r) => r.student_id as string)})
    order by a.at desc, a.id desc`;
  const why = new Map<string, string>();
  for (const l of logs) { const k = `${l.aid}|${l.student_id}`; if (!why.has(k)) why.set(k, typeof l.reason === "string" ? l.reason : ""); }
  return rows.map((r) => ({ mock_id: r.mock_id as number, student_id: r.student_id as string, reason: why.get(`${r.assessment_id}|${r.student_id}`) ?? "",
    at: r.at instanceof Date ? r.at.toISOString() : String(r.at), by_name: String(r.by_name ?? "") }));
}
