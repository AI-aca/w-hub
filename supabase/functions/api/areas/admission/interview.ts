// 입시 › 예상질문(선생님 화면) — 6-10. 원본(옛 과학고 저장소 eb11e38): 예상 면접 질문 연습 탭(목록 '생기부 기반 연습'·'자소서 기반 연습' 칸)·[생성]·답변 확인·전체 초기화.
//   규칙은 lib/admission_interview.ts 한 곳(학생 링크 화면 6-11 이 답 저장 규칙을 그대로 씀). 대조표 52번 3-5, 일부러 다른 곳은 4-10.
//   - 권한(원본과 같게): 보기·답 보기 = 열람 이상, 만들기·초기화 = 관리(원본 관리자만). 학생 답은 선생님 화면에서 읽기만.
//   - 예상질문·답은 그 해 입시 등록 줄(track_id)에 붙는다. 다른 등록 줄(학년도) 것은 읽지도 쓰지도 않는다.
//   - 학생 답 첨삭(색·메모, 6-14)은 iq_annots.ts(달기·고치기·지우기 = 입력 이상). 보기는 admIqGet 의 annotations.
import { defineAction } from "../../lib/registry.ts";
import type { Tx } from "../../lib/db.ts";
import { fail, numOpt, str } from "../../lib/util.ts";
import { AREA, centerIds, onlyStudent, trackOfWs } from "../../lib/admission_scope.ts";
import { blockUndecided } from "../../lib/admission_essaysave.ts";
import { aiReady, missingPrompts, promptsOf } from "../../lib/admission_ai.ts";
import { basisOf, IQ_JOB, iqBases, type IqQuestion, iqJob, iqReady, iqRows, type IqStart, kindOf, questionTitle, resetIq, runIq, startIq } from "../../lib/admission_interview.ts";
import { STEP_LIMIT_MIN } from "../../lib/admission_job.ts";
import { ctxOf } from "./essay.ts";
import annots, { iqAnnots } from "./iq_annots.ts";
import { mustManage } from "../../lib/admission_work.ts";
import { doneTracks } from "../../lib/admission_done.ts";
import { withSame } from "../../lib/same_tag.ts";

/** 면접 답 확인 대기(항목 117 뼈대 5, 총괄 결정 1 · #179 검수 중간 1·2): 묶음(kind·basis)마다 학생의 마지막 답(지금 질문에 달린, 빈 답 빼고) 뒤에
 *  그 묶음에 남긴 선생님 첨삭(interview_annotations)이 없으면 그 묶음은 대기. 한 묶음이라도 대기면 그 등록 줄은 대기. 시각 비교는 SQL 안에서.
 *  질문 펼치기는 한 번(등록 줄마다 두 번 펼치지 않음). 목록(admIqList review_wait)과 홈('면접 · 답 확인 대기', core/home.ts)이 같이 쓴다 — 돌려주는 것 = 대기인 등록 줄 번호 */
export async function iqReviewWait(tx: Tx, tids: number[]): Promise<Set<number>> {
  if (!tids.length) return new Set();
  // 등록 줄 거르기는 unnest 와 잇기(큰 번호 목록을 줄마다 any 로 견주지 않음) · 답은 지금 질문 제목으로 (등록 줄·종류·기준·제목) 열쇠를 바로 찾는다
  const rows = await tx`with q as (select i.track_id, i.kind, i.basis, left('📝 Q' || coalesce(nullif(q->>'qNum', ''), '?') || '. [' || coalesce(nullif(q->>'mainCategory', ''), '대분류 없음') || ' - '
           || coalesce(nullif(q->>'subCategory', ''), '중분류 없음') || '] ' || coalesce(nullif(q->>'subTitle', ''), '소제목 없음'), 1000) as title
          from unnest(${tids}::bigint[]) t(id) join admission.interviews i on i.track_id = t.id cross join jsonb_array_elements(i.questions_json) q),
        a as (select q.track_id, q.kind, q.basis, max(x.updated_at) as at
          from q join admission.interview_answers x on x.track_id = q.track_id and x.kind = q.kind and x.basis = q.basis and x.question_title = q.title
          where trim(x.answer) <> '' group by 1, 2, 3),
        n as (select x.track_id, x.kind, x.basis, max(x.updated_at) as at from unnest(${tids}::bigint[]) t(id) join admission.interview_annotations x on x.track_id = t.id group by 1, 2, 3)
    select distinct a.track_id::int as track_id from a left join n using (track_id, kind, basis) where n.at is null or n.at < a.at`;
  return new Set(rows.map((r) => r.track_id as number));
}

export default [
  defineAction({
    // 목록의 [예상질문] 칸: 등록 줄마다 묶음별 질문 수·만든 때·답한 질문 수 · 만드는 중인지
    //   묶음 열쇠(항목 116 (나)): 'ps' · 'record'(작업공간 A 과학고용 · 작업공간 B) · 'record_gifted'(작업공간 A 영재학교용). 만드는 중도 'iq_record_gifted' 처럼
    //   만드는 중 = 소식이 STEP_LIMIT_MIN 안에 있었던 작업만(끊긴 작업은 탭을 열 때 실패로 바뀜 — 그 전에도 목록에 '만드는 중'으로 남지 않게)
    //   답한 질문 수 = 지금 질문에 달린 답만(탭과 같은 수 — 다시 만든 뒤 남은 옛 답은 세지 않음). 제목 글은 lib 의 questionTitle 과 같은 모양(시험이 대조)
    name: "admIqList", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      const track = trackOfWs(ws);
      const ids = centerIds(access!), withDone = b.include_done === true, only = onlyStudent(b);
      // 질문 제목(q)은 등록 줄마다 한 번만 펼친다 — 답 줄마다 그 묶음의 질문 전체를 다시 펼치면 답 수 × 질문 수로 늘어난다
      const rows = await tx`with t as (select t.id from people.student_tracks t join people.students s on s.id = t.student_id
          where s.workspace_id = ${ws} and t.track = ${track} and (${ids === null} or s.center_id = any(${ids ?? []}::int[]))
            and (${withDone} or (t.status = 'active' and s.status = 'active')) and (${only === null} or s.id = ${only}::uuid)),
        q as (select distinct i.track_id, i.kind, i.basis, left('📝 Q' || coalesce(nullif(q->>'qNum', ''), '?') || '. [' || coalesce(nullif(q->>'mainCategory', ''), '대분류 없음') || ' - '
            || coalesce(nullif(q->>'subCategory', ''), '중분류 없음') || '] ' || coalesce(nullif(q->>'subTitle', ''), '소제목 없음'), 1000) as title
          from t join admission.interviews i on i.track_id = t.id, jsonb_array_elements(i.questions_json) q),
        a as (select x.track_id, x.kind || case when x.basis = '' then '' else '_' || x.basis end as k, count(*)::int as n
          from q join admission.interview_answers x on x.track_id = q.track_id and x.kind = q.kind and x.basis = q.basis and x.question_title = q.title
          where trim(x.answer) <> '' group by 1, 2)
        select t.id::int as track_id,
          (select json_object_agg(i.kind || case when i.basis = '' then '' else '_' || i.basis end, json_build_object('count', jsonb_array_length(i.questions_json), 'at', i.created_at))
             from admission.interviews i where i.track_id = t.id) as sets,
          (select json_object_agg(a.k, a.n order by a.k) from a where a.track_id = t.id) as answered,
          (select json_agg(j.kind || case when coalesce(j.target->>'basis', '') = '' then '' else '_' || (j.target->>'basis') end) from core.jobs j
             where j.workspace_id = ${ws} and j.area = ${AREA} and j.kind in ('iq_ps', 'iq_record')
             and j.target->>'track_id' = t.id::text and j.status in ('queued', 'running')
             and coalesce(j.heartbeat_at, j.started_at, j.created_at) >= now() - make_interval(mins => ${STEP_LIMIT_MIN})) as running
        from t`;
      const tids = rows.map((r) => r.track_id as number), wait = await iqReviewWait(tx, tids), over = await doneTracks(tx, ws, tids); // 답 확인 대기(끝난 학생 빼고) — 홈 할 일과 같은 조건
      return { ok: true, rows: rows.map((r) => ({ ...r, review_wait: wait.has(r.track_id as number) && !over.has(r.track_id as number) })) };
    },
  }),

  defineAction({
    // 학생 한 명 › 예상질문 탭: 묶음(종류 × 기준)마다 질문(질문마다 답의 열쇠 = 제목) + 학생 답 + 만들 수 있는지 + 돌고 있는 작업
    //   bases(작업공간 A 만, 항목 116 (나)) = 생기부 기반 기준 고르기: 영재학교용(2학년 2학기까지 생기부) · 과학고용(3학년 1학기까지 생기부) — 지원했는지·만들 수 없으면 까닭
    name: "admIqGet", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      const c = await ctxOf(tx, ws, access!, b.track_id);
      const [s] = await tx`select s.id::text as id, s.name, s.name_no, s.school_name, s.center_id::int as center_id from people.students s where s.id = ${c.student_id}`;
      const { sets, answers } = await iqRows(tx, c.track_id);
      const jobs = await tx`select id::text as id, case kind when 'iq_ps' then 'ps' else 'record' end as kind, coalesce(target->>'basis', '') as basis from core.jobs
        where workspace_id = ${ws} and area = ${AREA} and kind in ('iq_ps', 'iq_record') and target->>'track_id' = ${String(c.track_id)} and status in ('queued', 'running')
        order by created_at desc`;
      const keys = [IQ_JOB.ps, IQ_JOB.record] as const;
      return {
        ok: true, student: (await withSame(tx, [s], "id"))[0], track_id: c.track_id, school_year: c.school_year, track_status: c.track_status, student_status: c.student_status, target: c.target,
        essay_status: c.profile.essay_status,
        sets: sets.map((x) => ({ ...x, questions: (Array.isArray(x.questions) ? x.questions as IqQuestion[] : []).map((q) => ({ ...q, title: questionTitle(q) })) })),
        answers, annotations: await iqAnnots(tx, c.track_id), jobs, ready: { ...await iqReady(tx, c, await basisOf(tx, c, "record", undefined)), ps: (await iqReady(tx, c, "")).ps }, bases: await iqBases(tx, c),
        ai_ready: await aiReady(tx), missing: missingPrompts(await promptsOf(tx, ws, keys), keys),
      };
    },
  }),

  defineAction({
    // 만들기(원본 [생성], 관리자만). req = 화면이 누를 때마다 만든 요청 번호(같은 요청이 두 번 와도 작업 하나). redo = '되돌릴 수 없음' 확인을 거친 다시 만들기
    //   owner = 원장 — 학생 답이 있는 묶음을 다시 만들 수 있는 유일한 권한(lib startIq, 총괄 msg_fea2cdb2e323)
    //   basis = 생기부 기반 기준('gifted' 영재학교용 · '' 과학고용, 작업공간 A 만 — 없으면 묶음이 하나뿐이면 그것, 아니면 지원학교로)
    name: "admIqAi", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const c = await ctxOf(tx, ws, access!, b.track_id);
      await mustManage(tx, c.track_id); // 입시 관리를 끈 학생(생기부 진단만)은 쓰기·AI 막음
      const kind = kindOf(b.kind);
      if (kind === "ps") blockUndecided(c, "iq_ps"); // 외고 지원학교 미정: 자소서 기반 예상질문 막음(생기부 기반은 됨, 54번 3-3)
      return await startIq(tx, c, me.email, { kind, basis: await basisOf(tx, c, kind, b.basis, true), req: str(b.req, 64), redo: b.redo === true, owner: access!.role === "owner" });
    },
    after: (s) => {
      const st = s as IqStart;
      void runIq(st);
      return Promise.resolve({ ok: true, job_id: st.id, again: !!st.again, running: !!st.running });
    },
  }),

  defineAction({
    // 진행 보기(화면이 몇 초마다)
    name: "admIqAiJob", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      const c = await ctxOf(tx, ws, access!, b.track_id);
      const id = str(b.job_id, 64);
      if (!id) fail("작업을 고르세요.");
      return { ok: true, job: await iqJob(tx, ws, c.track_id, id) };
    },
  }),

  defineAction({
    // 전체 초기화(원본 '○○ 예상질문 전체 초기화', 관리자만): 그 종류 질문 + 그 질문들에 쓴 학생 답을 지움. 화면이 지울 개수를 보여 주고 확인한 뒤에만 부른다
    //   학생 답이 있는 묶음은 원장만(owner — 다시 만들기와 같은 규칙, lib resetIq)
    //   answers = 확인 창이 말한 학생 답 수(보낸 때만 견줌). 지금 답이 더 많으면 409 answers_grew(지우지 않음)
    name: "admIqReset", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const c = await ctxOf(tx, ws, access!, b.track_id, true);
      await mustManage(tx, c.track_id); // 입시 관리를 끈 학생(생기부 진단만)은 쓰기·AI 막음
      const kind = kindOf(b.kind);
      return { ok: true, deleted: await resetIq(tx, c, me.email, kind, await basisOf(tx, c, kind, b.basis, true), access!.role === "owner", numOpt(b.answers, "학생 답 수", 0)) };
    },
  }),
  ...annots,
];
