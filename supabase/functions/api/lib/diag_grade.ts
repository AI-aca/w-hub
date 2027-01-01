// 온라인 진단 채점 공용(8-B): 응시 시작 때 문항 줄 맞추기 · 1단계 자동 채점(객관형·주관형 키워드, lib/diag_calc.ts gradeStep1) · 합계 다시 쓰기.
//   원본: runAIGradeAndVerify(1단계) · submitExam(만점) · confirmAIGrade(합계 저장). 대조표 55번 C-07~C-12.
//   채점 상태(attempts.grade_status): ungraded = 점수 빈 문항이 있음(AI 대기·AI 실패) · graded = 모두 점수 있음(확정 전) · confirmed = 선생님 확정.
import type { Tx } from "./db.ts";
import { lockItems } from "./diag_locks.ts";
import { QUESTION, snapPaper } from "./diag_paper.ts";
import { DEFAULT_PROPER_NOUNS, gradeStep1, pnPairs, SECTIONS, sumScores } from "./diag_calc.ts";

/** 시험지 문항 → 진단 시험의 문항 줄(assess.items). 같은 문항·번호·배점·영역·난이도에 내용(한 벌, lib/diag_paper.ts)까지 같은 줄이 있으면 그 줄, 없으면 새 줄(지난 응시의 줄은 그대로) */
export async function syncItems(tx: Tx, assessmentId: number, paperId: number): Promise<{ item_id: number; question_id: number }[]> {
  await lockItems(tx, assessmentId);
  await tx`insert into assess.sections (assessment_id, key, name) values (${assessmentId}, 'diag', '진단') on conflict (assessment_id, key) do nothing`;
  const [sec] = await tx`select id::int as id from assess.sections where assessment_id = ${assessmentId} and key = 'diag'`;
  // 문항 줄에 외래 키 잠금(FOR KEY SHARE)을 번호 차례로 미리 건다 — 문항을 넣을 때마다 하나씩 걸면 시험지 비우기(번호 차례로 지움)와 엇갈려 교착(lib/diag_locks.ts 8)
  await tx`select id from bank.questions where paper_id = ${paperId} order by no, id for key share`;
  const qs = await snapPaper(tx, assessmentId, paperId);
  const out: { item_id: number; question_id: number }[] = [];
  for (const q of qs) {
    const [had] = await tx`select id::int as id from assess.items where assessment_id = ${assessmentId} and bank_question_id = ${q.id}
      and no = ${String(q.no)} and area = ${q.section} and difficulty = ${q.difficulty} and max = ${q.score}
      and snap_id = ${q.snap_id} and bundle_snap_id is not distinct from ${q.bundle_snap_id} order by id desc limit 1`;
    const id = had ? had.id as number : (await tx`insert into assess.items (assessment_id, section_id, no, area, max, sort, bank_question_id, difficulty, snap_id, bundle_snap_id)
      values (${assessmentId}, ${sec.id}, ${String(q.no)}, ${q.section}, ${q.score}, ${q.no}, ${q.id}, ${q.difficulty}, ${q.snap_id}, ${q.bundle_snap_id}) returning id::int as id`)[0].id as number;
    out.push({ item_id: id, question_id: q.id });
  }
  return out;
}

/** 작업공간의 고유명사 바꾸기 짝(설정이 없으면 원본 기본값) */
export async function pairsOf(tx: Tx, ws: string): Promise<[string, string][]> {
  const [s] = await tx`select proper_nouns from bank.settings where workspace_id = ${ws}`;
  const g = Array.isArray(s?.proper_nouns) && s.proper_nouns.length ? s.proper_nouns as string[][] : DEFAULT_PROPER_NOUNS;
  return pnPairs(g);
}

/** 1단계 자동 채점(정답 = 시작할 때의 것): 점수가 아직 없는(사람·AI 가 매기지 않은) 문항만. 돌려주는 값 = AI 로 넘길 문항 수 */
export async function gradeStep1All(tx: Tx, ws: string, attemptId: number): Promise<number> {
  const pairs = await pairsOf(tx, ws);
  const rows = await tx`select s.item_id::int as item_id, s.answer, i.max::float8 as max, q.qtype, q.answer as key
    from assess.item_scores s join assess.items i on i.id = s.item_id ${QUESTION(tx)}
    where s.attempt_id = ${attemptId} and s.score is null and not s.ai_graded`;
  let needAi = 0;
  for (const r of rows) {
    // 한 벌이 없는 옛 응시에서 문제은행 문항이 지워진 문항은 정답을 알 수 없어 0점(채점 관리에서 고칠 수 있음)
    const g = r.qtype == null ? { score: 0, correct: false, graded: true, needAi: false }
      : gradeStep1({ qtype: r.qtype as string, answer: r.key as string, student: r.answer as string | null, max: r.max as number }, pairs);
    if (g.needAi) { needAi++; continue; }
    await tx`update assess.item_scores set score = ${g.score}, correct = ${g.correct}, ai_failed = false, ver = ver + 1, updated_at = now(), updated_by = 'auto'
             where attempt_id = ${attemptId} and item_id = ${r.item_id}`;
  }
  await resum(tx, attemptId);
  return needAi;
}

/** 합계(총점·만점·영역 5·난이도 5)와 채점 상태를 문항 점수에서 다시 쓴다. 영역별만 직접 넣은 점수(문항 줄 없음)는 그 값 그대로 */
export const resum = (tx: Tx, attemptId: number): Promise<void> => resumMany(tx, [attemptId]);
/** 위와 같은 일을 응시 여럿에 한꺼번에(다시 채점) */
export async function resumMany(tx: Tx, attemptIds: number[]): Promise<void> {
  const lines = await tx`select s.attempt_id::int as a, i.area as section, i.difficulty, s.score::float8 as score, i.max::float8 as max
    from assess.item_scores s join assess.items i on i.id = s.item_id where s.attempt_id = any(${attemptIds}::bigint[])`;
  const by = new Map<number, typeof lines[number][]>();
  for (const l of lines) by.set(l.a as number, [...(by.get(l.a as number) ?? []), l]);
  if (!by.size) return;
  const v = [...by].map(([id, ls]) => {
    const sum = sumScores(ls.map((l) => ({ section: l.section as string, difficulty: l.difficulty as string, score: l.score as number | null, max: l.max as number })));
    return { id, t: sum.total, m: sum.max, b: { sections: sum.sections, difficulties: sum.difficulties, mode: "items" }, p: ls.some((l) => l.score == null) };
  });
  await tx`update assess.attempts a set total_score = v.t, max_score = v.m, score_breakdown = v.b,
      grade_status = case when v.p then 'ungraded' when a.grade_status = 'confirmed' then 'confirmed' else 'graded' end,
      ver = a.ver + 1, updated_at = now()
    from jsonb_to_recordset(${tx.json(v as never)}) as v(id bigint, t numeric, m numeric, b jsonb, p boolean) where a.id = v.id`;
}

/** 응시 한 건의 영역별 점수(성적표·통계·학급 평균 계산의 기록 한 줄) */
export function sectionScores(breakdown: unknown): Partial<Record<(typeof SECTIONS)[number], number | null>> {
  const s = (breakdown as { sections?: Record<string, { s: number }> } | null)?.sections ?? {};
  return Object.fromEntries(SECTIONS.map((k) => [k, s[k] ? Number(s[k].s) : null]));
}
