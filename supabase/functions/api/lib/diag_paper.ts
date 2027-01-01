// 온라인 진단: 시작할 때의 시험지(assess.snaps, 0066 — 총괄 결정 2027-01-01).
//   응시를 시작할 때 문항과 묶음의 내용을 한 벌 적어 두고, 시험지 열기 · 듣기 · 답 받기 · 채점 · 채점 관리가 그 한 벌을 읽는다 — 푸는 중에 선생님이 고치거나 삭제해도 학생이 본 것으로 채점된다.
//   같은 내용이면 응시 여럿이 한 벌을 같이 쓴다. 이어하기 코드로 다시 들어와도 같은 응시라 처음 시작한 때의 것이다.
//   한 벌이 없는 시험 문항(0066 앞에 시작한 응시 · 옮겨 온 응시)은 전처럼 지금 문제은행 것을 읽는다. 그 갈림은 아래 QUESTION · BUNDLE 두 곳에만 있다.
//   [지금 정답으로 다시 채점](lib/diag_regrade.ts)은 틀린 정답을 바로잡는 단추라 늘 지금 문항을 읽는다.
import type { Tx } from "./db.ts";

/** 시험 문항 i(assess.items) 하나의 문항 q(bank.questions 와 같은 칸). 둘 다 없으면(한 벌 없이 삭제된 문항) q 의 칸이 모두 빈 값 */
export const QUESTION = (tx: Tx) => tx`
  left join assess.snaps q_snap on q_snap.id = i.snap_id left join bank.questions q_live on q_live.id = i.bank_question_id and i.snap_id is null
  left join lateral jsonb_populate_record(null::bank.questions, coalesce(q_snap.body, to_jsonb(q_live))) q on true`;
/** 그 문항의 묶음 b(bank.bundles 와 같은 칸). QUESTION 뒤에 붙인다 */
export const BUNDLE = (tx: Tx) => tx`
  left join assess.snaps b_snap on b_snap.id = i.bundle_snap_id left join bank.bundles b_live on b_live.id = q.bundle_id and i.snap_id is null
  left join lateral jsonb_populate_record(null::bank.bundles, coalesce(b_snap.body, to_jsonb(b_live))) b on true`;

export interface PaperQuestion { id: number; no: number; section: string; difficulty: string; score: number; snap_id: number; bundle_snap_id: number | null }
/** 시험지의 지금 문항(번호 차례)과 그 한 벌. 없는 내용만 새로 적는다. lockItems(그 시험) 안에서 부른다.
 *  내용 · 배점을 한 문장에서 읽어, 읽는 사이에 선생님이 고친 것이 반만 섞이지 않는다. 문항 줄 잠금(FOR KEY SHARE · 번호 차례)은 부르는 쪽이 먼저 건다(lib/diag_locks.ts 8) */
export async function snapPaper(tx: Tx, assessmentId: number, paperId: number): Promise<PaperQuestion[]> {
  return await tx`with qs as materialized (
      select q.id, q.no, q.section, q.difficulty, q.score, q.bundle_id, jsonb_build_object('id', q.id, 'qtype', q.qtype, 'sub_type', q.sub_type, 'title_html', q.title_html, 'passage_html', q.passage_html,
          'choices', q.choices, 'label_type', q.label_type, 'answer', q.answer, 'model_answer', q.model_answer, 'image_media_id', q.image_media_id, 'bundle_id', q.bundle_id) as body
        from bank.questions q where q.paper_id = ${paperId}),
    bs as materialized (
      select b.id, jsonb_build_object('id', b.id, 'title', b.title, 'body_html', b.body_html, 'image_media_id', b.image_media_id, 'audio_media_id', b.audio_media_id,
          'audio_max_play', b.audio_max_play, 'sort', b.sort) as body
        from bank.bundles b where b.id in (select bundle_id from qs)),
    src as materialized (
      select x.*, encode(sha256(convert_to(x.body::text, 'UTF8')), 'hex') as hash from (select 'question' as kind, id, body from qs union all select 'bundle', id, body from bs) x),
    made as (
      insert into assess.snaps (assessment_id, kind, src_id, hash, body) select ${assessmentId}, kind, id, hash, body from src
      on conflict (assessment_id, kind, src_id, hash) do nothing returning id, kind, src_id),
    got as (
      select id, kind, src_id from made union all
      select s.id, s.kind, s.src_id from assess.snaps s join src on s.assessment_id = ${assessmentId} and s.kind = src.kind and s.src_id = src.id and s.hash = src.hash)
    select qs.id::int as id, qs.no, qs.section, qs.difficulty, qs.score::float8 as score, g.id::int as snap_id, h.id::int as bundle_snap_id
      from qs join got g on g.kind = 'question' and g.src_id = qs.id left join got h on h.kind = 'bundle' and h.src_id = qs.bundle_id order by qs.no, qs.id` as unknown as PaperQuestion[];
}
