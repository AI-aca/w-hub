// 온라인 진단 › 채점 관리(성적·온라인 진단 편집): 제출한 응시의 채점 상태 · 문항별 답·정답·AI 판정 · 점수 고치기·확정 · AI 채점 다시 하기.
//   원본: 채점 창(runAIGradeAndVerify → confirmAIGrade). 원본은 채점 결과가 브라우저에만 있다가 확인 때 저장 — W-HUB 는 제출 즉시 1단계 자동 채점,
//   AI 대상은 AI 가 매기고(실패는 ai_failed), 선생님이 고친 뒤 [확정]. 확정 전 값도 성적표에 보이되 상태를 함께 보인다.
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail, numOpt } from "../../lib/util.ts";
import { verIn } from "../../lib/bank_data.ts";
import { cut, sinceIn, wantIn } from "../../lib/diag_more.ts";
import { resum, resumMany } from "../../lib/diag_grade.ts";
import { lockAttempts, lockPaper } from "../../lib/diag_locks.ts";
import { regradePlan, regradeWrite } from "../../lib/diag_regrade.ts";
import { afterAi, aiGradeAttempt, diagAiOff } from "../../lib/diag_ai.ts";
import { QUESTION } from "../../lib/diag_paper.ts";
import { attemptOf, DIAG, paperAssessment, scoreIn } from "../../lib/diag_data.ts";

const plain = (h: unknown) => String(h ?? "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

/** 거르는 조건. since = 최근 1개월의 첫날(한국 날짜, 화면이 보냄) · auto = 그날 뒤 응시가 없고 앞 것만 있으면 기간을 안 거름(화면을 처음 열 때) */
interface Cond { paperId: number | null; status: string; year: string; since: string | null; auto: boolean; want: number }
/** 응시 날짜 = 응시일 → 제출 시각 → 시작 시각(한국 날짜). 화면 dates.ts 와 같은 규칙. 거른 뒤에 자르므로 오래된 해를 골라도 모두 나온다 */
async function list(tx: Tx, ws: string, c: Cond) {
  const [h] = await tx`select count(*)::int as n, count(*) filter (where d.day >= ${c.since}::date)::int as near,
      coalesce(array_agg(distinct to_char(d.day, 'YYYY')) filter (where d.day is not null), '{}') as years
    from assess.attempts a join assess.assessments x on x.id = a.assessment_id join bank.papers p on p.assessment_id = x.id
      cross join lateral (select coalesce(a.test_date, (coalesce(a.submitted_at, a.started_at) at time zone 'Asia/Seoul')::date) as day) d
    where x.workspace_id = ${ws} and x.kind = 'diag' and a.kind = 'diag' and a.status = 'submitted' and a.deleted_at is null
      and (${c.paperId}::bigint is null or p.id = ${c.paperId}) and (${c.status} = '' or a.grade_status = ${c.status})`;
  const recent = c.since !== null && !(c.auto && h.n > 0 && h.near === 0);
  const rows = await tx`select count(*) over()::int as n, a.id::int as id, p.id::int as paper_id, p.name as paper_title, a.taker_name, a.grade_at, a.class_name, a.submitted_at, a.test_date, a.is_overtime,
      a.total_score::float8 as total, a.max_score::float8 as max, a.grade_status, a.source, a.ver,
      (select count(*)::int from assess.item_scores s where s.attempt_id = a.id and s.score is null) as pending,
      (select count(*)::int from assess.item_scores s where s.attempt_id = a.id and s.score is null and s.ai_failed) as ai_failed,
      (select count(*)::int from assess.item_scores s where s.attempt_id = a.id and s.answer ~ '[^[:space:]]') as answered, (select count(*)::int from assess.item_scores s where s.attempt_id = a.id) as items
    from assess.attempts a join assess.assessments x on x.id = a.assessment_id join bank.papers p on p.assessment_id = x.id
      cross join lateral (select coalesce(a.test_date, (coalesce(a.submitted_at, a.started_at) at time zone 'Asia/Seoul')::date) as day) d
    where x.workspace_id = ${ws} and x.kind = 'diag' and a.kind = 'diag' and a.status = 'submitted' and a.deleted_at is null
      and (${c.paperId}::bigint is null or p.id = ${c.paperId}) and (${c.status} = '' or a.grade_status = ${c.status})
      and (${c.year} = '' or to_char(d.day, 'YYYY') = ${c.year}) and (not ${recent}::boolean or d.day >= ${c.since}::date)
    order by coalesce(a.submitted_at, a.test_date::timestamptz) desc nulls last, a.id desc limit ${c.want}`;
  return { ...cut(rows), years: (h.years as string[]).sort().reverse(), recent };
}
/** 문항마다 학생이 본 질문과 그때의 정답(시작할 때의 시험지). key_now = 뒤에 고친 지금 정답 — 그때와 다를 때만.
 *  ai_last = 지금 점수를 마지막으로 매긴 것이 AI(ai_graded 는 선생님이 고친 뒤에도 남는 '풀이가 있음' 표시) */
async function detail(tx: Tx, attemptId: number) {
  const rows = await tx`select s.item_id::int as item_id, i.bank_question_id::int as question_id, i.no, i.area as section, i.difficulty, i.max::float8 as max, s.answer, s.score::float8 as score, s.correct,
      s.ai_graded, s.ai_failed, (s.score is not null and s.updated_by = 'ai') as ai_last, s.feedback, q.qtype, q.title_html, q.answer as key, q.model_answer,
      case when n.qtype = q.qtype and btrim(n.answer) <> btrim(q.answer) then n.answer end as key_now
    from assess.item_scores s join assess.items i on i.id = s.item_id ${QUESTION(tx)} left join bank.questions n on n.id = i.bank_question_id
    where s.attempt_id = ${attemptId} order by i.sort, i.id`;
  return rows.map(({ title_html, ...r }) => ({ ...r, title: plain(title_html) }));
}

export default [
  /** 채점 목록: { paper_id?, status?('ungraded'|'graded'|'confirmed'), year?('2026'), since?(이날 뒤 응시만), auto?, want?(줄 수) }
   *  → rows(점수 빈 문항 수 · AI 실패 수 · 답을 쓴 문항 수 answered / 모든 문항 수 items) · total(조건에 맞는 전체 수 — rows 보다 많으면 잘린 것) · years(연도 · 기간을 거르기 전의 응시 연도들) · recent(기간을 걸렀는지) */
  defineAction({
    name: "diagGradeList", who: { area: DIAG, need: "editor" },
    run: async ({ tx, ws, body }) => {
      const st = typeof body.status === "string" && ["ungraded", "graded", "confirmed"].includes(body.status) ? body.status : "";
      const year = typeof body.year === "string" && /^\d{4}$/.test(body.year) ? body.year : "";
      const c = { paperId: numOpt(body.paper_id, "시험지 번호"), status: st, year, since: sinceIn(body.since), auto: body.auto === true, want: wantIn(body.want) };
      return { ok: true, ...(await list(tx, ws, c)), ai_off: await diagAiOff(tx, ws) };
    },
  }),

  /** 한 응시의 문항별 채점: { attempt_id } → { attempt, items }(학생 답·정답·모범답안·점수·AI 판정) */
  defineAction({
    name: "diagGradeGet", who: { area: DIAG, need: "editor" },
    run: async ({ tx, ws, body }) => {
      const a = await attemptOf(tx, ws, body.attempt_id);
      return { ok: true, attempt: a, items: await detail(tx, a.id), ai_off: await diagAiOff(tx, ws) };
    },
  }),

  /** 점수 고치기·확정: { attempt_id, ver, scores: { item_id: 점수|null }, confirm? } → { attempt, items } · 그사이 바뀜 { conflict } */
  defineAction({
    name: "diagGradeSave", who: { area: DIAG, need: "editor" },
    run: async ({ tx, ws, me, body }) => {
      const a = await attemptOf(tx, ws, body.attempt_id, true);
      if (a.status !== "submitted") fail("제출한 응시만 채점할 수 있습니다.", 409, "not_submitted");
      if (verIn(body.ver) !== a.ver) return { ok: true, conflict: true, attempt: await attemptOf(tx, ws, a.id), items: await detail(tx, a.id) };
      const sc = body.scores ?? {};
      if (typeof sc !== "object" || Array.isArray(sc)) fail("점수 형식이 올바르지 않습니다.");
      const maxOf = new Map((await tx`select s.item_id::int as id, i.max::float8 as max, i.no from assess.item_scores s join assess.items i on i.id = s.item_id
        where s.attempt_id = ${a.id}`).map((r) => [r.id as number, r]));
      let n = 0;
      for (const [k, v] of Object.entries(sc as Record<string, unknown>)) {
        const it = maxOf.get(Number(k));
        if (!it) fail("이 응시에 없는 문항이 있습니다. 다시 불러온 뒤 해 주세요.", 404, "not_found");
        const s = scoreIn(v, it!.max as number, `${it!.no}번 점수`);
        const u = await tx`update assess.item_scores set score = ${s}, correct = ${s == null ? null : s >= (it!.max as number)}, ai_failed = case when ${s == null} then ai_failed else false end,
            ver = ver + 1, updated_at = now(), updated_by = ${me.email} where attempt_id = ${a.id} and item_id = ${Number(k)} and score is distinct from ${s} returning item_id`;
        n += u.length;
      }
      await resum(tx, a.id);
      if (n === 0) await tx`update assess.attempts set ver = ver + 1, updated_at = now() where id = ${a.id}`;
      if (body.confirm === true) {
        const [p] = await tx`select count(*)::int as n from assess.item_scores where attempt_id = ${a.id} and score is null`;
        if (p.n > 0) fail(`점수가 빈 문항이 ${p.n}개 있어 확정할 수 없습니다. 점수를 넣은 뒤 확정하세요.`, 409, "pending");
        await tx`update assess.attempts set grade_status = 'confirmed', updated_by = ${me.email} where id = ${a.id}`;
      }
      await log(tx, me.email, body.confirm === true ? "진단 채점 확정" : "진단 채점 고치기", { id: a.id, changed: n }, ws, DIAG);
      return { ok: true, attempt: await attemptOf(tx, ws, a.id), items: await detail(tx, a.id) };
    },
  }),

  /** [다시 채점]: { paper_id } → 바뀌는 응시와 점수(앞 → 뒤)만 보임 · { paper_id, sig } → 보인 것과 같으면 그대로 바꿈 { done } · 그사이 달라졌으면 바꾸지 않고 새로 보임 { conflict }.
   *  객관식만, 손으로 고친 점수는 그대로(lib/diag_regrade.ts). 잠금 차례: 시험지(정답 고치기와 차례를 정함) → 응시 줄 */
  defineAction({
    name: "diagRegrade", who: { area: DIAG, need: "editor" },
    run: async ({ tx, ws, me, body }) => {
      const p = await paperAssessment(tx, ws, body.paper_id), go = typeof body.sig === "string" && body.sig !== "";
      if (go) await lockPaper(tx, p.id);
      let plan = await regradePlan(tx, p.assessment_id, p.id);
      if (go) {
        const locked = plan.rows.map((r) => r.id);
        await lockAttempts(tx, locked);
        plan = await regradePlan(tx, p.assessment_id, p.id); // 잠그는 사이에 고친 점수까지 다시 본다
        if (plan.rows.some((r) => !locked.includes(r.id))) plan.sig = ""; // 잠그지 못한 응시가 끼면 바꾸지 않고 새로 보인다
      }
      const out = { ok: true, paper: { id: p.id, name: p.name }, ...plan };
      if (!go) return out;
      if (plan.sig !== body.sig) return { ...out, sig: (await regradePlan(tx, p.assessment_id, p.id)).sig, conflict: true };
      if (!plan.rows.length) return { ...out, done: 0 };
      await regradeWrite(tx, plan);
      const ids = plan.rows.map((r) => r.id);
      await resumMany(tx, ids);
      await tx`update assess.attempts set updated_by = ${me.email} where id = any(${ids}::bigint[])`;
      await log(tx, me.email, "진단 다시 채점", { paper_id: p.id, attempts: ids.length, questions: plan.questions.map((q) => q.no), changed: plan.rows.map((r) => ({ id: r.id, from: r.from, to: r.to })) }, ws, DIAG);
      return { ...out, done: ids.length };
    },
  }),

  /** AI 채점 다시 하기: { attempt_id } → { graded, failed, attempt, items } — 점수가 빈 주관형(AI 실패 포함)만. AI 를 기다리는 동안 DB 연결을 잡지 않음 */
  defineAction({
    name: "diagGradeAi", who: { area: DIAG, need: "editor" },
    run: async ({ tx, ws, me, body }) => {
      const a = await attemptOf(tx, ws, body.attempt_id);
      if (a.status !== "submitted") fail("제출한 응시만 채점할 수 있습니다.", 409, "not_submitted");
      await log(tx, me.email, "진단 AI 채점 다시 하기", { id: a.id }, ws, DIAG);
      return { id: a.id };
    },
    after: async (prep, { ws }) => {
      const id = (prep as { id: number }).id;
      const r = await aiGradeAttempt(ws, id, Date.now() + 120_000);
      return await afterAi(async (tx) => ({ ok: true, ...r, attempt: await attemptOf(tx, ws, id), items: await detail(tx, id), ai_off: await diagAiOff(tx, ws) }));
    },
  }),
];
