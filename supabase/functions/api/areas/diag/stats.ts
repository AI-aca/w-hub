// 온라인 진단 › 통계(성적·온라인 진단 보기): 한 시험지의 제출한 응시(지운 것 빼고) — 응시 수 · 총점 평균·최고·최저 · 영역·난이도 평균 정답률 ·
//   점수 분포(만점 대비 10% 칸) · 문항별 정답률. 채점 중(점수 빈 문항이 있는) 응시는 수만 세고 평균에서 뺀다.
//   시험지 짜임(원본 문항 통계 calculateQuestionStats 10628 · renderStatsCharts 10658): 문항 수 · 총 배점 · 영역별 문항 수와 배점 · 유형별 · 난이도별 · 배점별 문항 수.
//   학생 통계(students — 원본 loadStudentStats 10278 · renderStudentStatsUI 10311): 제출·채점한 응시 한 줄씩(연도 · 학년 · 학급 · 총점 · 영역 점수와 만점). 묶고 나누는 셈은 화면(stats_students.ts).
import { defineAction } from "../../lib/registry.ts";
import { DIFFS, normGrade, SECTION_KO, SECTIONS } from "../../lib/diag_calc.ts";
import { DIAG, paperAssessment } from "../../lib/diag_data.ts";
import { pct1, round1 } from "../../lib/round1.ts";

const avg = (xs: number[]) => (xs.length ? round1(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
const rate = (s: number, m: number) => (m > 0 ? pct1(s, m) : null);

export default [
  /** 통계: { paper_id } */
  defineAction({
    name: "diagStats", who: { area: DIAG, need: "editor" },
    run: async ({ tx, ws, body }) => {
      const p = await paperAssessment(tx, ws, body.paper_id);
      const rows = await tx`select id::int as id, total_score::float8 as total, max_score::float8 as max, score_breakdown, grade_status, grade_at, class_name,
          to_char(coalesce(test_date, (submitted_at at time zone 'Asia/Seoul')::date), 'YYYY') as year
        from assess.attempts where assessment_id = ${p.assessment_id} and status = 'submitted' and deleted_at is null
        order by submitted_at desc nulls last, id desc`;
      const done = rows.filter((r) => r.grade_status !== "ungraded" && r.total != null);
      const totals = done.map((r) => r.total as number);
      const sum = (pick: (b: Record<string, Record<string, { s: number; m: number }>>) => Record<string, { s: number; m: number }> | undefined, keys: readonly string[]) =>
        keys.map((k) => {
          let s = 0, m = 0;
          for (const r of done) { const x = pick((r.score_breakdown ?? {}) as never)?.[k]; if (x) { s += Number(x.s); m += Number(x.m); } }
          return { key: k, rate: rate(s, m) };
        });
      const bins = Array.from({ length: 10 }, (_, i) => ({ from: i * 10, n: 0 }));
      for (const r of done) if ((r.max as number) > 0) bins[Math.min(9, Math.floor(((r.total as number) / (r.max as number)) * 10))].n++;
      // 문항별: 번호가 아니라 문제은행 문항으로 묶고 지금 번호로 보인다 — 순서를 바꾸거나 앞 문항을 지우면 다른 문항이 같은 번호가 되므로.
      //   지운 문항(gone)은 응시 때 번호 그대로, 응시 때 문항 줄마다 따로
      const qs = await tx`select no, section, difficulty, gone, count(score)::int as n, coalesce(sum(score), 0)::float8 as s, coalesce(sum(max) filter (where score is not null), 0)::float8 as m,
          count(*) filter (where correct)::int as correct
        from (select coalesce(q.id, -i.id) as k, q.id is null as gone, coalesce(q.no::text, i.no) as no, coalesce(q.no, i.sort) as ord, coalesce(q.section, i.area) as section,
            coalesce(q.difficulty, i.difficulty) as difficulty, i.max, s.score, s.correct
          from assess.item_scores s join assess.items i on i.id = s.item_id join assess.attempts a on a.id = s.attempt_id left join bank.questions q on q.id = i.bank_question_id
          where a.assessment_id = ${p.assessment_id} and a.status = 'submitted' and a.deleted_at is null) x
        group by k, gone, no, ord, section, difficulty order by ord, gone, k`;
      // 학생 통계(원본 loadStudentStats): 채점이 끝난 응시 한 줄씩 — 연도 · 학년 · 학급 · 총점 · 영역 점수와 만점
      const students = done.map((r) => {
        const sec = ((r.score_breakdown ?? {}) as { sections?: Record<string, { s: number; m: number }> }).sections ?? {};
        return { year: r.year ?? "", grade: normGrade(r.grade_at), class_name: r.class_name ?? "", total: r.total, max: r.max,
          sections: Object.fromEntries(SECTIONS.map((k) => [k, sec[k] ? { s: Number(sec[k].s), m: Number(sec[k].m) } : null])) };
      });
      const comp = await tx`select section, qtype, difficulty, score::float8 as score from bank.questions where paper_id = ${p.id} order by no, id`;
      // 만점 = 시험지의 지금 배점 합(문항이 없는 시험지는 가장 최근 응시의 만점). 배점을 고치기 전에 본 응시는 만점이 달라 그 수를 함께 준다
      const full = comp.length ? comp.reduce((s, q) => s + Number(q.score || 0), 0) : (done[0]?.max as number | undefined) ?? null;
      return {
        ok: true, composition: comp.map((q) => ({ ...q })), students, paper: { id: p.id, name: p.name }, count: rows.length, graded: done.length, ungraded: rows.length - done.length,
        total: { avg: avg(totals), top: totals.length ? Math.max(...totals) : null, low: totals.length ? Math.min(...totals) : null, max: full, other_max: done.filter((r) => r.max !== full).length },
        sections: sum((b) => b.sections, SECTIONS).map((x) => ({ ...x, ko: SECTION_KO[x.key as keyof typeof SECTION_KO] })),
        difficulties: sum((b) => b.difficulties, DIFFS), bins,
        questions: qs.map((q) => ({ no: q.no, gone: q.gone, section: q.section, difficulty: q.difficulty, n: q.n, rate: rate(q.s as number, q.m as number), correct: q.correct })),
      };
    },
  }),
];
