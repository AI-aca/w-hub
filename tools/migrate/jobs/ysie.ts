// 옛 외고·국제고 사이트(옛 외고 저장소 · 옛 DB(과학고·외고) public) → W-HUB 입시(작업공간 B) — 7단계 7-C. 시험 DB 에서만 돌린다(실제 옮기기는 원장님 승인 뒤 총괄이).
// 원본(읽기만): public 17개 표 — students · personal_statements · teacher_feedbacks · ai_feedback_history · ps_annotations · interview_practice · iv_annotations ·
//   parsed_records · record_basis · settings · common_assignments_answers · interview_common_questions · interview_common_question_schools ·
//   mock_interview_days · mock_interview_slots · mock_interview_schools · school_questions(대응 표 없음 — 개수만) + storage.objects(옛 생기부·입학요강 저장소 목록 — 이름·크기만).
// 대상: people.students(작업공간 B)/student_aliases('ysie')/student_tracks('foreign')/student_access('essay') · admission.profiles(담당 선생님·학급·잠금)/targets/essays/
//   essay_feedback/ai_results/annotations/interview_annotations/interviews/interview_answers/record_files/diagnoses(engine 'foreign')/essay_schools·questions·details ·
//   0023 새 표 7개(assignments·assignment_answers·common_interview_questions·common_interview_flags·mock_interview_days·slots·schools) · ai.prompts(작업공간 B) ·
//   core.settings('admission_sms_notice_yonsei' — 작업공간 A 문자 문구 키를 덮지 않음) · admission.materials(작업공간 B 입학요강 — 7-C-2, 파일은 record_files_copy.ts --job=ysie).
// 기준: 문서 54·58·62·65, 7단계 준비 조사 3-3, 문서 p7c(물리 칸 전수 대조). 과학고(jobs/sci.ts)와 같은 틀·같은 공통 규칙(admission_common.ts — 학생 맞추기·따라잡기·되돌리기).
//   ① 학생: 이름·학교·센터 맞추기(D-18, 작업공간 B). 동명이인(옛 자료 안 같은 이름 둘)은 둘 다 넣지 않고 '확인 필요'(review_dup — E-14 merge_queue 대신 목록으로 멈춤. 사람이 정한 답은 --decide=<파일>).
//      옛 링크 9~15자(9자 링크 1명 실존)를 'ysie' 별칭으로. 옛 링크로 열리려면 W-HUB 서버 OLD_LINK_RE(지금 10~15자)도 9자로 넓혀야 한다(7-A 서버 몫 — 이 도구 밖).
//   ② 채점(E-21): 옛 총점 칸은 표시 글이라 숫자로 바꾸지 않고, 근거 JSON 을 W-HUB 160점 계산(admission_foreign.ts)으로 다시 계산해 total·tb_string·alert.
//      옛 표시 글(점수·🚨)과 다르면 목록(score_differs, 고치지 않음).
//   ③ 고아 줄(학생 없는 피드백·첨삭 등)은 넣지 않고 목록(orphan, 옛 번호만). 칸을 자르지 않는다(넘으면 그 줄을 넣지 않고 목록).
//   다시 돌려도 같은 결과 · 따라잡기(사람이 고친 줄은 덮지 않음) · 되돌리기(이 프로그램이 넣고 아무도 고치지 않은 줄만) — 과학고와 같은 규칙.
// 개인정보: 자료는 매개변수로만(lib.ts). 미리 보기·확인 목록·결과에는 개수와 옛 번호만.
import type { Job } from "../lib.ts";
import { CU_SUMMARY, DECIDE_BAD, FILL_REPORT, FP, KEEP_STUDENTS, MATCH_PLAN, ROWS, UNDO_FILL, UNDO_STATE, UNDO_STATE_PRE, UNDO_STATE_REPORT } from "./admission_common.ts";
import { deriveYsie } from "./ysie_derive.ts";
import { BY, extract, L_AI, L_ANN, L_BASIS, L_CIQ, L_FB, L_FLAG, L_IVN, L_MID, L_MIS, L_PARSED, L_PS, LIVE_OK, PROMPT_MAP, REF, SMS_KEY_B, SRC, WS_B } from "./ysie_src.ts";
import { CENTER_PLAN, CENTER_REPORT, CENTER_UNDO, CENTER_UNDO_REPORT } from "./ysie_center.ts";
import { CU, CU_KEY, IN_ACTS, LK, MATCH, PF_FIELDS, PV, RES, RES_FREE, ROWS_ANY, TS_SQL } from "./ysie_parts.ts";
import { PURGED } from "../purged.ts";
import { ESSAY_REMOVED_LIST } from "../removed.ts";
import { CU_X, CUR_X, FLAG_JOIN, J_CIQ, J_MID, J_MIS, OLD_GONE_X, UNDO_X, UNDO_X_REPORT } from "./ysie_extra.ts";
import { INROWS, load, TID } from "./ysie_load.ts";

export { BY, LIVE_OK, REF, SMS_KEY_B, WS_B };
const PROMPT_VALUES = Object.entries(PROMPT_MAP).map(([o, n]) => `('${o}', '${n}')`).join(", ");

/** W-HUB 쪽 대조값: 넣은 줄(열쇠로 찾음) + 넣지 않은 줄(_res 가 in 이 아닌 원본 줄) */
const NOT_IN = (t: string) => String.raw`(select r.x as j from ${ROWS(t)} r join _res s on s.t = '${t}' and s.id = r.x->>'id' and s.oc <> 'in')`;
const IN_IDS = (t: string) => String.raw`(select id from _res where t = '${t}' and oc = 'in')`;
const checkTarget = String.raw`
with
wps as (select jsonb_build_object('id', e.lid, 'link', (select x->>'link' from ${ROWS("ps")} q where x->>'id' = e.lid),
          'q', e.question_label, 'v', e.school_name, 'content', e.content, 'at', to_jsonb(e.saved_at), 'writer', e.writer) as j
        from (select distinct on (1) split_part(substr(e.legacy_key, ${REF.ps.length + 1}), '@', 1) as lid, e.* from admission.essays e where e.legacy_key like '${REF.ps}%'
              order by 1, e.id desc) e
        where e.lid in ${IN_IDS("ps")} union all select j from ${NOT_IN("ps")} n),
wfb as (select jsonb_build_object('id', r.x->>'id', 'q', e.question_label, 'v', e.school_name, 'feedback', e.feedback, 'at', to_jsonb(e.updated_at)) as j
        from ${INROWS("fb")} r join admission.essay_feedback e on e.track_id = ${TID("r.okey")} and e.school_name = r.x->>'v' and e.question_label = r.x->>'q'
        union all select j from ${NOT_IN("fb")} n),
wai as (select jsonb_build_object('id', substr(a.legacy_key, ${REF.ai.length + 1}), 'kind', a.kind, 'school', a.school_name, 'label', a.question_label, 'body', a.body, 'at', to_jsonb(a.created_at)) as j
        from admission.ai_results a where a.legacy_key in (select '${REF.ai}' || id from _res where t = 'ai' and oc = 'in') union all select j from ${NOT_IN("ai")} n),
wan as (select jsonb_build_object('id', substr(a.legacy_key, ${REF.ann.length + 1}), 'q', a.question_label, 'v', a.school_name, 'quote', a.quote, 'occ', a.occurrence::text,
          'color', a.color, 'memo', a.memo) as j
        from admission.annotations a where a.legacy_key in (select '${REF.ann}' || id from _res where t = 'ann' and oc = 'in') union all select j from ${NOT_IN("ann")} n),
wiv as (select jsonb_build_object('id', substr(a.legacy_key, ${REF.ivn.length + 1}), 'kind', a.kind, 'title', a.question_title, 'quote', a.quote, 'occ', a.occurrence::text,
          'color', a.color, 'memo', a.memo) as j
        from admission.interview_annotations a where a.legacy_key in (select '${REF.ivn}' || id from _res where t = 'ivn' and oc = 'in') union all select j from ${NOT_IN("ivn")} n),
wpa as (select jsonb_build_object('id', r.x->>'id', 'content', f.parsed_text) as j from ${INROWS("parsed")} r join admission.record_files f on f.legacy_key = '${REF.rec}' || r.okey
        union all select j from ${NOT_IN("parsed")} n),
wba as (select jsonb_build_object('id', substr(g.legacy_key, ${REF.basis.length + 1}), 'report', g.report_md) as j
        from admission.diagnoses g where g.legacy_key in (select '${REF.basis}' || id from _res where t = 'basis' and oc = 'in') union all select j from ${NOT_IN("basis")} n),
wcq as (select ${J_CIQ("e", `substr(e.legacy_key, ${REF.ciq.length + 1})`)} as j from admission.common_interview_questions e
        where e.legacy_key in (select '${REF.ciq}' || id from ${IN_IDS("ciq")} i) union all select j from ${NOT_IN("ciq")} n),
wcf as (select jsonb_build_object('id', r.x->>'id', 'val', e.exclude_common::text) as j from ${INROWS("cif")} r join ${FLAG_JOIN("common_interview_flags", "r")}
        union all select j from ${NOT_IN("cif")} n),
wmd as (select ${J_MID("e", `substr(e.legacy_key, ${REF.mid.length + 1})`)} as j from admission.mock_interview_days e
        where e.legacy_key in (select '${REF.mid}' || id from ${IN_IDS("mid")} i) union all select j from ${NOT_IN("mid")} n),
wms as (select ${J_MIS("e", "r.x->>'id'", "r.x->>'link'")} as j from ${INROWS("mis")} r join admission.mock_interview_slots e on e.legacy_key = '${REF.mis}' || (r.x->>'id')
        union all select j from ${NOT_IN("mis")} n),
wss as (select jsonb_build_object('id', r.x->>'id', 'val', e.actual_date) as j from ${INROWS("mss")} r join ${FLAG_JOIN("mock_interview_schools", "r")}
        union all select j from ${NOT_IN("mss")} n)
select jsonb_build_object(
  'rows', (select count(*) from _in, jsonb_array_elements(d->'rows') as e(x)),
  'student', (select count(*) from _st s where s.act not in ${IN_ACTS} or exists (select 1 from people.student_aliases a where a.source = '${SRC}' and a.source_key = 'id:' || s.okey)),
  'ps', (select count(*) from wps), 'fb', (select count(*) from wfb), 'ai', (select count(*) from wai), 'ann', (select count(*) from wan), 'ivn', (select count(*) from wiv),
  'iq', (select count(*) from _res s where s.t = 'iq' and (s.oc <> 'in' or exists (select 1 from admission.interviews i where i.track_id = ${TID("s.okey")}))),
  'parsed', (select count(*) from wpa), 'basis', (select count(*) from wba),
  'set', (select count(*) from _res s where s.t = 'set' and (s.oc <> 'in' or (s.id = 'schools' and exists (select 1 from admission.essay_schools e where e.updated_by = '${BY}'))
            or (s.id = 'common_assignments' and exists (select 1 from admission.assignments e where e.workspace_id = '${WS_B}'))
            or (s.id = 'sms_notice' and exists (select 1 from core.settings c where c.key = '${SMS_KEY_B}'))
            or exists (select 1 from ai.prompts p where p.created_by = '${BY}' and p.key = (select k from (values ${PROMPT_VALUES}) m(o, k) where m.o = s.id)))),
  'obj', (select count(*) from _res s where s.t = 'obj' and (s.oc <> 'in' or exists (select 1 from admission.materials m where m.legacy_key = '${REF.mat}' || s.id))),
  'sq', (select count(*) from _res s where s.t = 'sq'),
  'asga', (select count(*) from _res s where s.t = 'asga' and (s.oc <> 'in' or exists (select 1 from admission.assignment_answers w where w.track_id = ${TID("s.okey")}))),
  'ciq', (select count(*) from wcq), 'cif', (select count(*) from wcf), 'mid', (select count(*) from wmd), 'mis', (select count(*) from wms), 'mss', (select count(*) from wss),
  'fp_ps', (select ${FP(L_PS("j"), "j->>'id'")} from wps), 'fp_fb', (select ${FP(L_FB("j"), "j->>'id'")} from wfb), 'fp_ai', (select ${FP(L_AI("j"), "j->>'id'")} from wai),
  'fp_ann', (select ${FP(L_ANN("j"), "j->>'id'")} from wan), 'fp_parsed', (select ${FP(L_PARSED("j"), "j->>'id'")} from wpa),
  'fp_basis', (select ${FP(L_BASIS("j"), "j->>'id'")} from wba), 'fp_ivn', (select ${FP(L_IVN("j"), "j->>'id'")} from wiv),
  'fp_ciq', (select ${FP(L_CIQ("j"), "j->>'id'")} from wcq), 'fp_cif', (select ${FP(L_FLAG("j"), "j->>'id'")} from wcf),
  'fp_mid', (select ${FP(L_MID("j"), "j->>'id'")} from wmd), 'fp_mis', (select ${FP(L_MIS("j"), "j->>'id'")} from wms), 'fp_mss', (select ${FP(L_FLAG("j"), "j->>'id'")} from wss))`;

/** 옛 쪽에서 지워진 줄(W-HUB 에 옮긴 줄은 있는데 옛 자료에 그 번호가 없음) — 지우지 않고 개수만 */
const OLD_GONE = String.raw`jsonb_build_object(
    'ps', (select count(distinct split_part(substr(legacy_key, ${REF.ps.length + 1}), '@', 1)) from admission.essays where legacy_key like '${REF.ps}%'
      and split_part(substr(legacy_key, ${REF.ps.length + 1}), '@', 1) not in (select x->>'id' from ${ROWS("ps")} q)),
    'ai', (select count(*) from admission.ai_results where legacy_key like '${REF.ai}%' and substr(legacy_key, ${REF.ai.length + 1}) not in (select x->>'id' from ${ROWS("ai")} q)),
    'ann', (select count(*) from admission.annotations where legacy_key like '${REF.ann}%' and substr(legacy_key, ${REF.ann.length + 1}) not in (select x->>'id' from ${ROWS("ann")} q)),
    'basis', (select count(*) from admission.diagnoses where legacy_key like '${REF.basis}%' and substr(legacy_key, ${REF.basis.length + 1}) not in (select x->>'id' from ${ROWS("basis")} q)),
    'mat', (select count(*) from admission.materials where legacy_key like '${REF.mat}%' and substr(legacy_key, ${REF.mat.length + 1}) not in (select x->>'id' from ${ROWS("obj")} q)),
    'students', (select count(*) from people.student_aliases where source = '${SRC}' and source_key like 'id:%' and substr(source_key, 4) not in (select x->>'id' from ${ROWS("student")} q)),
    ${OLD_GONE_X})`;
const BROKEN = String.raw`jsonb_build_object('iq_questions', (select count(*) from ${ROWS("iq")} q where (x->>'ps_bad')::boolean or (x->>'rec_bad')::boolean),
    'iq_answers', (select count(*) from ${ROWS("iq")} q where (x->>'ans_bad')::boolean), 'iq_answer_no_question', (select coalesce(sum((x->>'ans_orphan')::int), 0) from ${ROWS("iq")} q),
    'basis_details', (select count(*) from ${ROWS("basis")} q where (x->>'details_bad')::boolean), 'basis_not_scored', (select count(*) from ${ROWS("basis")} q where not (x->>'scored')::boolean),
    'schools', (select coalesce(sum((x->>'schools_bad')::int), 0) from ${ROWS("set")} q where x->>'id' = 'schools'),
    'assignments', (select coalesce(sum((x->>'asg_bad')::int), 0) from ${ROWS("set")} q where x->>'id' = 'common_assignments'))`;

/** 미리 보기(쓰지 않음) */
const plan = String.raw`with st as (${MATCH}), lk as (${LK}), res as (${RES("st", "lk")} union all ${RES_FREE}),
  st2 as (select s.*, (select t.id from people.student_tracks t where t.student_id = s.sid and t.track = 'foreign' and t.school_year = s.yr) as tid from st s),
  pv as (${PV("st2")}), cu as (${CU("st2", "res", "pv")} union all ${CU_X("st2", "res")})
select jsonb_build_object(
  'center_alias', ${CENTER_PLAN}, 'catchup', ${CU_SUMMARY("cu")}, 'old_gone', ${OLD_GONE}, 'removed_essay_schools', ${ESSAY_REMOVED_LIST(WS_B, ROWS("set"))},
  'students', (select jsonb_object_agg(act, n) from (select act, count(*) as n from st group by 1) q),
  'school_years', coalesce((select d->'opts'->'school_years' from _in), '"모두(미리 보기만 — 넣기는 --school-years 가 꼭 있어야 함)"'::jsonb),
  'by_year', (select jsonb_object_agg(coalesce(yr::text, '-'), n) from (select yr, count(*) as n from st group by 1) q),
  'tracks_done', (select count(*) from st where act in ${IN_ACTS} and ((x->>'hidden')::boolean or make_timestamptz(yr, 3, 1, 0, 0, 0, 'Asia/Seoul') <= now())),
  'hidden_in_student_list', (select count(*) from st where act = 'new' and (x->>'hidden')::boolean),
  'value_changed', coalesce((select jsonb_object_agg(c, n) from (select c, count(*) as n from st, jsonb_array_elements_text(coalesce(x->'changed_fields', '[]')) c
    where act in ${IN_ACTS} group by 1) q), '{}'::jsonb),
  'long_fields', coalesce((select jsonb_object_agg(c, n) from (select c, count(*) as n from st, jsonb_array_elements_text(x->'long_fields') c where act = 'review_long' group by 1) q), '{}'::jsonb),
  'rows', (select jsonb_object_agg(t, o) from (select t, jsonb_object_agg(oc, n) as o from (select t, oc, count(*) as n from res group by 1, 2) a group by 1) b),
  'links', jsonb_build_object('ok', (select count(*) from st where act in ${IN_ACTS} and (x->>'link_ok')::boolean),
    'nine', (select count(*) from st where act in ${IN_ACTS} and (x->>'link9')::boolean),
    'bad_shape', (select count(*) from st where act in ${IN_ACTS} and x->>'link' <> '' and not (x->>'link_ok')::boolean),
    'empty', (select count(*) from st where act in ${IN_ACTS} and x->>'link' = '')),
  'record_pdf', jsonb_build_object('linked', (select count(*) from st where act in ${IN_ACTS} and x->>'rpath' is not null),
    'purged', (select count(*) from st where act in ${IN_ACTS} and ${PURGED(`'${REF.rec}' || okey`)}),
    'not_in_old_store', (select count(*) from st where act in ${IN_ACTS} and x->>'rpath' is not null and not (x->>'robj')::boolean),
    'bytes', (select coalesce(sum((x->>'rsize')::bigint), 0) from st where act in ${IN_ACTS})),
  'materials', (select jsonb_build_object('in', count(*), 'bytes', coalesce(sum((q.x->>'size')::bigint), 0), 'no_school', count(*) filter (where q.x->>'school' = ''),
    'name_latin', count(*) filter (where (q.x->>'name_latin')::boolean)) from ${ROWS("obj")} q join res s on s.t = 'obj' and s.id = q.x->>'id' and s.oc = 'in'),
  'score', jsonb_build_object('scored', (select count(*) from ${ROWS("basis")} q where (x->>'scored')::boolean),
    'alert', (select count(*) from ${ROWS("basis")} q where (x->>'alert')::boolean), 'differs', (select count(*) from ${ROWS("basis")} q where (x->>'score_differs')::boolean),
    'missing', (select jsonb_build_object('by_details', count(*) filter (where x->>'missing_by' = 'details'), 'by_details_missing', count(*) filter (where x->>'missing_by' = 'details' and (x->>'missing')::boolean),
      'by_report', count(*) filter (where x->>'missing_by' = 'report'), 'by_report_missing', count(*) filter (where x->>'missing_by' = 'report' and (x->>'missing')::boolean)) from ${ROWS("basis")} q)),
  'broken', ${BROKEN},
  'match', ${MATCH_PLAN("st")}, 'decide_bad', ${DECIDE_BAD("st", IN_ACTS)},
  'review', coalesce((select jsonb_agg(v order by v->>'kind', v->>'reason', v->>'old_id') from (
      select jsonb_strip_nulls(jsonb_build_object('kind', 'student', 'old_id', okey, 'reason', act, 'same_name', nc, 'same_name_old', on_,
        'fields', case when act = 'review_long' then x->'long_fields' end)) as v from st where act like 'review%' or act = 'bad_decide'
      union all select jsonb_build_object('kind', 'student', 'old_id', okey, 'reason', 'value_changed', 'fields', x->'changed_fields') from st
        where act in ${IN_ACTS} and jsonb_array_length(coalesce(x->'changed_fields', '[]')) > 0
      union all select jsonb_build_object('kind', 'link', 'old_id', okey, 'reason', 'link_bad_shape') from st where act in ${IN_ACTS} and x->>'link' <> '' and not (x->>'link_ok')::boolean
      union all select jsonb_build_object('kind', 'basis', 'old_id', x->>'id', 'reason', 'score_differs') from ${ROWS("basis")} q where (x->>'score_differs')::boolean
      union all select jsonb_build_object('kind', 'basis', 'old_id', x->>'id', 'reason', 'target_differs') from ${ROWS("basis")} q where (x->>'target_differs')::boolean
      union all select jsonb_build_object('kind', 'set', 'old_id', 'common_assignments', 'reason', 'assignment_bad', 'n', (x->>'asg_bad')::int) from ${ROWS("set")} q
        where x->>'id' = 'common_assignments' and (x->>'asg_bad')::int > 0
      union all select jsonb_build_object('kind', 'obj', 'old_id', s.id, 'reason', 'name_latin') from res s join ${ROWS("obj")} q on q.x->>'id' = s.id
        where s.t = 'obj' and s.oc = 'in' and (q.x->>'name_latin')::boolean
      union all select jsonb_build_object('kind', t, 'old_id', id, 'reason', oc) from res where oc not in ('in', 'ref', 'not_moved', 'empty', 'skip_range') and oc not like 'review%') q), '[]'::jsonb),
  'review_how', '옛 번호(old_id)·칸 이름만. 학생 review_dup = 옛 자료 안 같은 이름 둘(동명이인 — 둘 다 넣지 않음, 원장님께 같은 사람인지 여쭌 뒤 --decide 로 정함), review_long = W-HUB 칸 길이를 넘는 칸(fields, 자르지 않음). orphan = 학생 없는 줄(넣지 않음). link_bad_shape = 옛 링크 모양 밖(새 링크를 보냄). 채점 score_differs = 근거 JSON 으로 다시 계산한 160점 칸이 옛 표시 글과 다름(알림 — 다시 계산한 값을 넣음). 모의면접 칸 no_day = 그 날짜를 넣지 못함, exists = 같은 칸이 W-HUB 에 이미 있음. 공통과제 답 year_differs = 답의 학년도가 학생 학년도와 다름. 입학요강 파일(obj): name_latin = 이름에 영문 줄임이 남음(옮긴 뒤 W-HUB 에서 이름·학교를 고침), not_guide·kind_unknown·in_folder·not_pdf = 옛 입학요강 목록에 보이지 않던 파일(옮기지 않음).'
) as plan`;

const report = String.raw`select jsonb_build_object(
  'center_alias', ${CENTER_REPORT},
  'students', (select jsonb_object_agg(act, n) from (select act, count(*) as n from _st group by 1) q),
  'students_new', (select count(*) from people.students where created_by = '${BY}'), 'tracks_new', (select count(*) from people.student_tracks where created_by = '${BY}'),
  'tracks_done', (select count(*) from people.student_tracks where created_by = '${BY}' and status = 'done'),
  'rows', (select jsonb_object_agg(t, o) from (select t, jsonb_object_agg(oc, n) as o from (select t, oc, count(*) as n from _res group by 1, 2) a group by 1) b),
  'essays', (select count(*) from admission.essays where legacy_key like '${REF.ps}%'), 'record_files', (select count(*) from admission.record_files where legacy_key like '${REF.rec}%'),
  'diags', (select count(*) from admission.diagnoses where legacy_key like '${REF.basis}%'), 'interviews', (select count(*) from admission.interviews where created_by = '${BY}'),
  'schools', (select count(*) from admission.essay_schools where updated_by = '${BY}'), 'access_rows', (select count(*) from people.student_access where created_by = '${BY}'),
  'assignments', (select count(*) from admission.assignments where legacy_key like '${REF.asg}%'),
  'assignment_answers', (select count(*) from admission.assignment_answers where legacy_key like '${REF.asga}%'),
  'common_questions', (select count(*) from admission.common_interview_questions where legacy_key like '${REF.ciq}%'),
  'mock_days', (select count(*) from admission.mock_interview_days where legacy_key like '${REF.mid}%'),
  'mock_slots', (select count(*) from admission.mock_interview_slots where legacy_key like '${REF.mis}%'),
  'iv_annotations', (select count(*) from admission.interview_annotations where legacy_key like '${REF.ivn}%'),
  'materials', (select count(*) from admission.materials where legacy_key like '${REF.mat}%'),
  'school_filled', ${FILL_REPORT},
  'sms_value', (select to_jsonb(x->>'value') from ${INROWS("set")} r where r.x->>'key' = 'sms_notice' and exists (select 1 from _res s where s.t = 'set' and s.id = 'sms_notice' and s.oc = 'in')),
  'catchup', ${CU_SUMMARY("_cu")}, 'old_gone', ${OLD_GONE})`;

/** 지문 줄 m 이 가리키는 W-HUB 값의 지금 지문(없으면 null) — 되돌리기가 자기가 지운 줄의 지문만 지우게(공통 UNDO_STATE) */
const PF_CUR = String.raw`(select md5(case split_part(m.key, ':', 3) ${PF_FIELDS.map(([n, , c]) => `when '${n}' then ${c.replace("TS_P", TS_SQL("p.essay_locked_at")).replace(/v\.tid/g, "p.track_id")}`).join(" ")} end)
  from admission.profiles p where p.track_id = m.wid)`;
const ROW_CUR = (q: string) => String.raw`case when exists (${q}) then md5('1') end`;
const CUR = String.raw`case split_part(m.key, ':', 1)
  when 'ps' then ${ROW_CUR(String.raw`select 1 from admission.essays e where e.legacy_key = '${REF.ps}' || substr(m.key, 4) or e.legacy_key like '${REF.ps}' || substr(m.key, 4) || '@%'`)}
  when 'fb' then ${ROW_CUR("select 1 from admission.essay_feedback e where e.id = m.wid")}
  when 'ai' then ${ROW_CUR(String.raw`select 1 from admission.ai_results e where e.legacy_key = '${REF.ai}' || substr(m.key, 4)`)}
  when 'ann' then ${ROW_CUR(String.raw`select 1 from admission.annotations e where e.legacy_key = '${REF.ann}' || substr(m.key, 5)`)}
  when 'ivn' then ${ROW_CUR(String.raw`select 1 from admission.interview_annotations e where e.legacy_key = '${REF.ivn}' || substr(m.key, 5)`)}
  when 'parsed' then ${ROW_CUR(String.raw`select 1 from admission.record_files e where e.legacy_key = '${REF.rec}' || substr(m.key, 8)`)}
  when 'basis' then ${ROW_CUR(String.raw`select 1 from admission.diagnoses e where e.legacy_key = '${REF.basis}' || substr(m.key, 7)`)}
  when 'pf' then ${PF_CUR}
  when 'iq' then ${ROW_CUR("select 1 from admission.interviews i where i.track_id = m.wid and i.kind = split_part(m.key, ':', 3)")}
  when 'ia' then ${ROW_CUR(String.raw`select 1 from admission.interview_answers a where a.track_id = m.wid and a.kind = split_part(m.key, ':', 3)
    and md5(a.question_title) = split_part(m.key, ':', 4)`)}
  ${CUR_X(ROW_CUR)} end`;

/** 되돌리기: 이 프로그램이 넣은 줄만. 사람이 고친 줄·이어 쓴 줄은 남김. 작업공간 A 자료·다른 옮기기 자료는 건드리지 않는다 */
export const UNDO = String.raw`
${UNDO_STATE_PRE(SRC, CUR)}
create temp table _ud on commit drop as select g.id, (g.advice_json is null and g.status = 'active') as clean from admission.diagnoses g where g.legacy_key like '${REF.basis}%';
delete from admission.diagnoses where id in (select id from _ud where clean);
${UNDO_FILL(SRC, BY)}
-- 새 표 7개(칸 → 날짜 → 학교·표시 → 공통면접질문 → 공통과제 답 → 공통과제)
${UNDO_X}
create temp table _ua on commit drop as select a.id, (a.updated_at = i.created_at) as clean from admission.interview_answers a
  join admission.interviews i on i.track_id = a.track_id and i.kind = a.kind and i.created_by = '${BY}';
delete from admission.interview_answers where id in (select id from _ua where clean);
create temp table _ui on commit drop as select i.id, not exists (select 1 from admission.interview_answers a where a.track_id = i.track_id and a.kind = i.kind) as clean
  from admission.interviews i where i.created_by = '${BY}';
delete from admission.interviews where id in (select id from _ui where clean);
create temp table _ues on commit drop as select e.id, not exists (select 1 from admission.essays h where h.track_id = e.track_id and h.legacy_key is null) as clean
  from admission.essays e where e.legacy_key like '${REF.ps}%';
delete from admission.essays where id in (select id from _ues where clean);
create temp table _ufb on commit drop as select f.id, true as clean from admission.essay_feedback f where f.updated_by = '${BY}';
delete from admission.essay_feedback where id in (select id from _ufb where clean);
create temp table _uai on commit drop as select id from admission.ai_results where legacy_key like '${REF.ai}%';
delete from admission.ai_results where id in (select id from _uai);
create temp table _uan on commit drop as select id, (updated_at = created_at and created_by = '${BY}') as clean from admission.annotations where legacy_key like '${REF.ann}%';
delete from admission.annotations where id in (select id from _uan where clean);
create temp table _uiv on commit drop as select id, (updated_by = '${BY}') as clean from admission.interview_annotations where legacy_key like '${REF.ivn}%';
delete from admission.interview_annotations where id in (select id from _uiv where clean);
create temp table _urf on commit drop as select r.id, (r.status = 'active' and r.sha256 = '' and not exists (select 1 from admission.diagnoses g where g.record_file_id = r.id)) as clean
  from admission.record_files r where r.legacy_key like '${REF.rec}%';
delete from admission.record_files where id in (select id from _urf where clean);
create temp table _umt on commit drop as select id, (status = 'active') as clean from admission.materials where legacy_key like '${REF.mat}%';
delete from admission.materials where id in (select id from _umt where clean);
create temp table _usc on commit drop as select id, (ver = 1) as clean from admission.essay_schools where updated_by = '${BY}';
delete from admission.essay_schools where id in (select id from _usc where clean);
create temp table _usm on commit drop as select (select detail->'report'->'sms_value' from core.migration_runs where detail->>'job' = '${SRC}' and result = 'ok'
  and jsonb_typeof(detail->'report'->'sms_value') = 'string' order by id desc limit 1) as v;
select count(*) into v_n from core.settings s, _usm u where s.key = '${SMS_KEY_B}' and u.v is not null and s.value = u.v;
delete from core.settings s using _usm u where s.key = '${SMS_KEY_B}' and u.v is not null and s.value = u.v;
create temp table _up on commit drop as select p.id, not exists (select 1 from ai.prompts q where q.workspace_id = p.workspace_id and q.area = p.area and q.key = p.key
  and q.created_by <> '${BY}') as clean from ai.prompts p where p.created_by = '${BY}';
delete from ai.prompts where id in (select id from _up where clean);
delete from admission.targets where created_by = '${BY}' and track_id not in (select track_id from admission.essays);
${KEEP_STUDENTS({ by: BY, source: SRC, legacy: "ysie.", profileOurs: `x.updated_by = '${BY}' and x.created_by = '${BY}'` })}
create temp table _uac on commit drop as select id, (student_id not in (select sid from _keep) and expires_at > now()) as clean
  from people.student_access where created_by = '${BY}';
delete from people.student_access where id in (select id from _uac where clean);
create temp table _upr on commit drop as select p.track_id, (p.updated_by = '${BY}') as clean,
    (select t.student_id from people.student_tracks t where t.id = p.track_id) in (select sid from _keep) as kept
  from admission.profiles p where p.created_by = '${BY}';
delete from admission.profiles where track_id in (select track_id from _upr where clean and not kept);
create temp table _ut on commit drop as select t.id from people.student_tracks t where t.created_by = '${BY}' and t.ver = 1 and t.updated_by = '${BY}'
  and t.student_id not in (select sid from _keep);
select count(*) into v_m from people.student_tracks where created_by = '${BY}';
for v_rec in select c.conrelid::regclass::text as tbl, a.attname as col
             from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
             where c.contype = 'f' and c.confrelid = 'people.student_tracks'::regclass and cardinality(c.conkey) = 1 loop
  execute format('delete from _ut u where exists (select 1 from %s x where x.%I = u.id)', v_rec.tbl, v_rec.col);
end loop;
delete from people.student_tracks where id in (select id from _ut);
delete from people.student_aliases al where al.source = '${SRC}' and al.student_id not in (select sid from _keep)
  and not exists (select 1 from people.student_tracks t where t.student_id = al.student_id and t.created_by = '${BY}')
  and not exists (select 1 from admission.record_files r where r.student_id = al.student_id and r.legacy_key like '${REF.rec}%')
  and not exists (select 1 from admission.essays e join people.student_tracks t on t.id = e.track_id where t.student_id = al.student_id and e.legacy_key like '${REF.ps}%');
create temp table _ust on commit drop as select p.id from people.students p where p.workspace_id = '${WS_B}' and p.created_by = '${BY}' and p.ver = 1;
for v_rec in select c.conrelid::regclass::text as tbl, a.attname as col
             from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
             where c.contype = 'f' and c.confrelid = 'people.students'::regclass and cardinality(c.conkey) = 1 loop
  execute format('delete from _ust u where exists (select 1 from %s x where x.%I = u.id)', v_rec.tbl, v_rec.col);
end loop;
delete from people.students where id in (select id from _ust);
${CENTER_UNDO}
${UNDO_STATE(SRC, CUR)}
insert into _undo select jsonb_build_object(${CENTER_UNDO_REPORT},
  'diags_removed', (select count(*) from _ud where clean), 'diags_kept_by_people', (select count(*) from _ud where not clean), ${UNDO_STATE_REPORT}, ${UNDO_X_REPORT},
  'answers_removed', (select count(*) from _ua where clean), 'interviews_removed', (select count(*) from _ui where clean), 'interviews_kept', (select count(*) from _ui where not clean),
  'essays_removed', (select count(*) from _ues where clean), 'essays_kept_people_continued', (select count(*) from _ues where not clean),
  'feedback_removed', (select count(*) from _ufb where clean), 'ai_removed', (select count(*) from _uai),
  'annotations_removed', (select count(*) from _uan where clean), 'annotations_kept_by_people', (select count(*) from _uan where not clean),
  'iv_annotations_removed', (select count(*) from _uiv where clean), 'iv_annotations_kept_by_people', (select count(*) from _uiv where not clean),
  'record_files_removed', (select count(*) from _urf where clean), 'record_files_kept', (select count(*) from _urf where not clean),
  'materials_removed', (select count(*) from _umt where clean), 'materials_kept_by_people', (select count(*) from _umt where not clean),
  'schools_removed', (select count(*) from _usc where clean), 'schools_kept_by_people', (select count(*) from _usc where not clean), 'sms_removed', v_n,
  'prompts_removed', (select count(*) from _up where clean), 'prompts_kept_by_people', (select count(*) from _up where not clean),
  'access_rows_removed', (select count(*) from _uac where clean), 'access_rows_kept', (select count(*) from _uac where not clean),
  'profiles_removed', (select count(*) from _upr where clean and not kept), 'profiles_kept', (select count(*) from _upr where not clean or kept),
  'students_kept_whole', (select count(distinct sid) from _keep), 'tracks_removed', (select count(*) from _ut), 'tracks_kept', v_m - (select count(*) from _ut),
  'students_removed', (select count(*) from _ust), 'students_kept', (select count(*) from people.students where created_by = '${BY}'));`;

const job: Job = {
  id: SRC,
  source: "옛 DB(과학고·외고) public · 외고·국제고 17개 표(students·personal_statements·teacher_feedbacks·ai_feedback_history·ps_annotations·iv_annotations·interview_practice·" +
    "parsed_records·record_basis·settings·common_assignments_answers·interview_common_questions·interview_common_question_schools·mock_interview_days·slots·schools·school_questions)·저장소 목록(생기부·입학요강)",
  target: "org.centers.aliases(--center-alias) · people.students(작업공간 B)/aliases/tracks('foreign')/access · admission.profiles/targets/essays/essay_feedback/ai_results/annotations/interview_annotations/interviews/answers/" +
    "record_files/diagnoses('foreign')/materials('guide')/essay_schools/assignments/assignment_answers/common_interview_*/mock_interview_* · ai.prompts · core.settings",
  extract,
  load,
  plpgsql: true,
  checkTarget,
  plan,
  report,
  undo: UNDO,
  liveConfirm: LIVE_OK,
  derive: deriveYsie,
};
export default job;
export { CU_KEY, ROWS_ANY };
