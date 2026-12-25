// 시험지 AI 분석이 실패한 채 남았는가 — 홈 '실패한 AI 작업'(lib/home_aifail.ts)과 문항 입력(anaAiCheck sum_run)이 같은 조건을 쓴다.
import type { Tx } from "./db.ts";
import { STEP_LIMIT_MIN } from "./exam_ai_job.ts";

/** 실패한 채 남은 시험지 분석의 조건(별칭 r = ai_runs · j = 그 분석의 지금 작업 · p = 확정한 시험): 확정 전은 작업 실패·쪽 실패(분석 줄의 error)·끊김,
 *  확정 뒤는 총평 작업 실패(그사이 선생님이 총평을 직접 썼으면 뺌) */
export const runStuck = (tx: Tx) => tx`((r.status not in ('confirmed', 'cancelled', 'failed')
      and (j.status = 'failed' or (r.error <> '' and j.status not in ('queued', 'running'))
        or (j.status in ('queued', 'running') and coalesce(j.heartbeat_at, j.started_at, j.created_at) < now() - make_interval(mins => ${STEP_LIMIT_MIN}))))
    or (r.status = 'confirmed' and p.id is not null and (p.comment = '' or p.comment = r.summary) and j.result->'plan'->>0 = 'summary'
      and (j.status = 'failed' or (j.status in ('queued', 'running') and coalesce(j.heartbeat_at, j.started_at, j.created_at) < now() - make_interval(mins => ${STEP_LIMIT_MIN})))
      and not exists (select 1 from exam_analysis.ai_runs n where n.paper_id = r.paper_id and n.status = 'confirmed' and n.id > r.id)))`;
