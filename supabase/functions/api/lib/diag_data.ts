// 온라인 진단 평가·채점 서버 공용(8-B): 응시 줄 찾기·잠금 · 학급 계산 자료(ClassCtx) · 성적표 자료 만들기(성적표 화면·AI 코멘트가 같이 씀).
//   계산은 모두 lib/diag_calc.ts(원본 함수 대조 시험 통과본). 모집단 = 그 시험지의 제출한 응시(지운 것 빼고, 채점이 끝난 것) — 통계(areas/diag/stats.ts)와 같다.
//     원본과 일부러 다름: 원본은 채점 전 응시도 총점 0 으로 평균에 넣었다. 점수 빈 문항이 남은 응시의 부분 점수가 평균을 끌어내려 뺀다.
import type { Tx } from "./db.ts";
import { fail, numIn } from "./util.ts";
import { yearOk } from "./scope.ts";
import { isDay } from "./daily_calc.ts";
import {
  allAvg, AVG_KEY, type ClassCtx, classAvg, type DiagClass, DIFFS, levelOf, lowestClassAvg, normGrade, pctLabel, recommendClass, SECTION_KO, SECTIONS, shifts, upperPct,
} from "./diag_calc.ts";
import { sectionScores } from "./diag_grade.ts";
import { QUESTION } from "./diag_paper.ts";

export const DIAG = "scores_diag";

export interface AttemptRow {
  id: number; assessment_id: number; paper_id: number | null; paper_title: string; taker_name: string; grade_at: string | null; class_name: string;
  status: string; grade_status: string; ver: number; deleted_at: string | null; source: string; total_score: number | null; max_score: number | null;
}
/** 이 작업공간의 진단 응시 한 줄(없으면 404). lock 이면 거래 끝까지 잠금 */
export async function attemptOf(tx: Tx, ws: string, id: unknown, lock = false, live = true): Promise<AttemptRow> {
  const aid = numIn(id, "응시 번호");
  const [r] = await tx`select a.id::int as id, a.assessment_id::int as assessment_id, p.id::int as paper_id, coalesce(p.name, s.title) as paper_title, a.taker_name, a.grade_at,
      a.class_name, a.status, a.grade_status, a.ver, a.deleted_at, a.source, a.total_score::float8 as total_score, a.max_score::float8 as max_score
    from assess.attempts a join assess.assessments s on s.id = a.assessment_id left join bank.papers p on p.assessment_id = s.id
    where a.id = ${aid} and s.workspace_id = ${ws} and s.kind = 'diag' ${lock ? tx`for update of a` : tx``}`;
  if (!r || (live && r.deleted_at)) fail("없는 응시 기록입니다. 목록을 다시 불러온 뒤 해 주세요.", 404, "not_found");
  return r as unknown as AttemptRow;
}
/** 이 작업공간의 시험지 → 진단 시험 번호(지운 시험지도 기록은 보임) */
export async function paperAssessment(tx: Tx, ws: string, paperId: unknown): Promise<{ id: number; assessment_id: number; name: string }> {
  const pid = numIn(paperId, "시험지 번호");
  const [p] = await tx`select id::int as id, assessment_id::int as assessment_id, name from bank.papers where id = ${pid} and workspace_id = ${ws}`;
  if (!p || !p.assessment_id) fail("없는 시험지입니다. 목록을 다시 불러온 뒤 해 주세요.", 404, "not_found");
  return p as { id: number; assessment_id: number; name: string };
}

/** 응시일 칸: 빈 값은 null. 달력에 없는 날(2월 30일)은 거절한다 — 그냥 두면 3월 2일로 바뀌어 저장된다 */
export function testDateIn(v: unknown): string | null {
  if (v == null || v === "") return null;
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) fail("응시일은 2026-12-17 꼴로 넣으세요.");
  if (!isDay(v)) fail(`달력에 없는 응시일입니다: ${v}`);
  return yearOk(v as string);
}

/** 점수 칸(0.5 단위, 0~만점). 빈 값은 null. what 은 '점수'로 끝나게 준다(예: '4번 점수' — 뒤에 는 · 가 를 붙임) */
export function scoreIn(v: unknown, max: number, what: string): number | null {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : typeof v === "string" && /^\s*\d+(\.\d+)?\s*$/.test(v) ? Number(v) : NaN;
  if (!Number.isFinite(n) || n < 0 || Math.round(n * 2) !== n * 2) fail(`${what}는 0 이상 0.5 단위로 넣으세요.`);
  if (n > max) fail(`${what}가 만점 ${max}점보다 큽니다.`);
  return n;
}

/** 학급 계산 자료: 등록 학급(지운 것 빼고) · 학급 평균 설정 · 그 시험지 기록 */
export async function classCtx(tx: Tx, ws: string, assessmentId: number | null): Promise<ClassCtx> {
  const classes = (await tx`select id::int as id, grade, name, sort, is_below from assess.diag_classes where workspace_id = ${ws} and deleted_at is null`) as unknown as DiagClass[];
  const avgs = (await tx`select grade, class_name, listening::float8 as listening, reading::float8 as reading, writing::float8 as writing, vocab::float8 as vocab,
      grammar::float8 as grammar, total::float8 as total from assess.diag_class_avg where workspace_id = ${ws}`).map((r) => ({ ...r })) as unknown as ClassCtx["avgs"];
  const recs = assessmentId == null ? [] : await tx`select grade_at, class_name, total_score::float8 as total, score_breakdown from assess.attempts
    where assessment_id = ${assessmentId} and status = 'submitted' and grade_status <> 'ungraded' and deleted_at is null and total_score is not null order by legacy_row nulls last, submitted_at, id`;
  return { classes, avgs, records: recs.map((r) => ({ grade: r.grade_at as string | null, class_name: r.class_name as string, total: r.total as number, scores: sectionScores(r.score_breakdown) })) };
}

/** 전체 평균(그 시험지 제출 기록 전체 — 원본 loadStudentReport 의 averages, 학급 평균 설정과 무관) — 영역 이름 열쇠로 */
const allOf = (ctx: ClassCtx) => { const a = allAvg(ctx); return { total: a.total, ...Object.fromEntries(SECTIONS.map((k) => [k, a[AVG_KEY[k]]])) }; };

/** 성적표 자료 한 벌(점수·백분위·단계·학급 추천·학급 평균·편차·문항). chosen = 화면에서 고른 학급(없으면 등록 학급, 그것도 없으면 추천 학급) */
export async function reportOf(tx: Tx, ws: string, a: AttemptRow, chosen = "", lowest = false) {
  const ctx = await classCtx(tx, ws, a.assessment_id);
  const [x] = await tx`select score_breakdown, test_date, submitted_at, is_overtime from assess.attempts where id = ${a.id}`;
  const bd = (x.score_breakdown ?? {}) as { sections?: Record<string, { s: number; m: number }>; difficulties?: Record<string, { s: number; m: number }> };
  const mine = sectionScores(x.score_breakdown);
  const pop = ctx.records;
  const pct = upperPct(pop.map((r) => r.total), a.total_score);
  const sections = SECTIONS.map((k) => {
    const s = bd.sections?.[k] ?? { s: 0, m: 0 };
    const p = upperPct(pop.map((r) => r.scores?.[k] ?? null), mine[k] ?? null);
    return { key: k, ko: SECTION_KO[k], s: s.s, m: s.m, pct: p, level: levelOf(p) };
  });
  const difficulties = DIFFS.map((k) => ({ key: k, ...(bd.difficulties?.[k] ?? { s: 0, m: 0 }) }));
  const grade = normGrade(a.grade_at);
  const recommend = recommendClass(ctx, a.total_score, grade || null);
  const cls = chosen || a.class_name || recommend || "";
  const items = await tx`select i.no, i.area as section, i.difficulty, s.score::float8 as score, i.max::float8 as max, s.correct, q.qtype, coalesce(n.sub_type, q.sub_type) as sub_type
    from assess.item_scores s join assess.items i on i.id = s.item_id ${QUESTION(tx)} left join bank.questions n on n.id = i.bank_question_id
    where s.attempt_id = ${a.id} order by i.sort, i.id`;
  const comments = await tx`select kind, section, body, source, ver from assess.attempt_comments where attempt_id = ${a.id} order by kind, section`;
  const classes = ctx.classes.filter((c) => normGrade(c.grade) === grade).sort((p, q) => p.sort - q.sort).map((c) => c.name);
  return {
    attempt: { id: a.id, paper_title: a.paper_title, taker_name: a.taker_name, grade: a.grade_at ?? "", class_name: a.class_name, grade_status: a.grade_status,
      total: a.total_score, max: a.max_score, test_date: x.test_date, submitted_at: x.submitted_at, is_overtime: x.is_overtime, ver: a.ver },
    overall: { pct, level: levelOf(pct), label: pctLabel(pct), population: pop.length },
    sections, difficulties, recommend, chosen: cls, classes, all_avg: allOf(ctx),
    class_avg: lowest ? lowestClassAvg(ctx, grade || null) : classAvg(ctx, cls || null, grade || null),
    shifts: shifts(ctx, { grade: grade || null, class_name: a.class_name || null }, cls), lowest,
    items: items.map((i) => ({ ...i })), comments: comments.map((c) => ({ ...c })),
  };
}
