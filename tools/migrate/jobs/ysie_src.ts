// 외고·국제고 옮기기(7-C) — 원본 읽기(extract)와 줄 지문 식. 옮기기·대조·시험이 같이 쓴다. 원본은 읽기만 한다.
// 원본: 옛 DB(과학고·외고) public 스키마 17개 표(문서 p7c 2절) + storage.objects(옛 생기부 저장소 student_records · 입학요강 저장소 school_materials 의 파일 목록 — 이름·크기만).
//   app_secrets(비밀번호·키)는 읽지 않는다. 12-01 뒤에 생긴 표(답 첨삭·공통면접질문·모의면접·공통과제 답·옛 문항 표)는 없으면 0줄로 읽는다(OPT_ROWS — 없는 표를
//   이름으로 부르면 읽기 전체가 멈추므로 글자로 된 질의를 query_to_xml 로 돌리고, 줄 글은 base64 로 감싸 XML 이 글자를 바꾸지 않게 한다).
// 옛 칸이 없으면 빈 값으로 읽는다(to_jsonb). 줄 종류(t): student·ps·fb·ai·ann·ivn·iq·parsed·basis·set·obj(과학고와 같은 뜻) +
//   asga(공통과제 답)·ciq(공통면접질문)·cif(공통면접 학교 표시)·mid(모의면접 날짜)·mis(모의면접 칸)·mss(모의면접 학교)·sq(옛 문항 표 — 대응 표가 없어 옮기지 않음, 개수만).
import { FP, MD } from "./admission_common.ts";
import { L_AI, L_ANN, L_BASIS, L_FB, L_IVN, L_PARSED, L_PS } from "./sci.ts";
import { OLD_MAT_BUCKET, OLD_REC_BUCKET } from "./ysie_derive.ts";

export { L_AI, L_ANN, L_BASIS, L_FB, L_IVN, L_PARSED, L_PS };
export const WS_B = "yonsei";
export const BY = "migrate:ysie";
export const SRC = "ysie";
/** 실서버로 보이는 곳에 넣기·되돌리기를 할 때 함께 넘겨야 하는 확인 글자(실수 막기 — 원장님 승인을 대신하지 않음) */
export const LIVE_OK = "원장님-승인-외고-옮기기";
/** W-HUB 에 옮긴 줄의 옛 번호 열쇠(legacy_key) 앞머리 */
export const REF = { ps: "ysie.ps:", ai: "ysie.ai:", ann: "ysie.ann:", ivn: "ysie.ivn:", rec: "ysie.rec:", basis: "ysie.basis:",
  asg: "ysie.asg:", asga: "ysie.asga:", ciq: "ysie.ciq:", mid: "ysie.mid:", mis: "ysie.mis:", mat: "ysie.mat:" };
/** 작업공간 B 문자 문구 키 — 작업공간 A 의 'admission_sms_notice' 를 덮지 않게 따로 둔다(문서 p7c 4-4) */
export const SMS_KEY_B = "admission_sms_notice_yonsei";
/** 옛 지시문 키 → W-HUB 키(나머지 pdf·evaluate_common·evaluate_area1 은 옛 코드 안 글과 이어 붙여야 해서 ysie_prompts.ts 가 따로 옮김 — evaluate_area2·3 은 옛 채점도 쓰지 않음) */
export const PROMPT_MAP: Record<string, string> = { prompt_checklist: "essay_check", prompt_feedback: "essay_help", prompt_q_jasoso: "iq_ps", prompt_q_senggibu: "iq_record" };
export const SET_KEYS = ["schools", "common_assignments", "sms_notice", ...Object.keys(PROMPT_MAP)];

const O = (c: string) => `to_jsonb(o)->'${c}'`, OS = (c: string) => `to_jsonb(o)->>'${c}'`;
const YR = (c: string) => String.raw`substring(coalesce(${OS(c)}, '') from '20[0-9]{2}')`;
/** 있으면 그 표의 줄(jsonb o), 없으면 0줄 */
const OPT_ROWS = (tbl: string) => String.raw`(select convert_from(decode(x::text, 'base64'), 'UTF8')::jsonb as o
  from unnest(xpath('/table/row/j/text()', query_to_xml(case when to_regclass('${tbl}') is null then 'select null::text as j where false'
    else 'select encode(convert_to(to_jsonb(o)::text, ''UTF8''), ''base64'') as j from ${tbl} o' end, false, false, ''))) x) z`;

// 줄 지문(원본 extract 와 W-HUB checkTarget 이 같은 식): 옛 번호 + 옮기는 값
export const L_MID = (j: string) => String.raw`(${j}->>'id') || ':' || coalesce(${j}->>'yr', '-') || ':' || coalesce(${j}->>'day_date', '-') || ':' || md5(coalesce(${j}->>'category', ''))
  || ':' || coalesce(${j}->>'start_time', '-') || ':' || coalesce(${j}->>'end_time', '-') || ':' || coalesce(${j}->>'slot_minutes', '-')
  || ':' || md5(coalesce(${j}->'breaks', '[]')::text) || ':' || md5(coalesce(${j}->'interviewers', '[]')::text)`;
export const L_MIS = (j: string) => String.raw`(${j}->>'id') || ':' || coalesce(${j}->>'day_id', '-') || ':' || coalesce(${j}->>'slot_time', '-') || ':' || ${MD(`${j}->>'interviewer'`)}
  || ':' || coalesce(${j}->>'link', '-') || ':' || coalesce(${j}->>'round', '-')`;
export const L_CIQ = (j: string) => String.raw`(${j}->>'id') || ':' || coalesce(${j}->>'yr', '-') || ':' || ${MD(`${j}->>'school'`)} || ':' || coalesce(${j}->>'sort', '0')
  || ':' || ${MD(`${j}->>'question'`)}`;
export const L_FLAG = (j: string) => String.raw`(${j}->>'id') || ':' || coalesce(${j}->>'val', '-')`;

export const TYPES = ["student", "ps", "fb", "ai", "ann", "ivn", "iq", "parsed", "basis", "set", "obj", "asga", "ciq", "cif", "mid", "mis", "mss", "sq"];
export const FPS: [string, string, (j: string) => string][] = [["fp_ps", "ps", L_PS], ["fp_fb", "fb", L_FB], ["fp_ai", "ai", L_AI], ["fp_ann", "ann", L_ANN],
  ["fp_ivn", "ivn", L_IVN], ["fp_parsed", "parsed", L_PARSED], ["fp_basis", "basis", L_BASIS], ["fp_ciq", "ciq", L_CIQ], ["fp_cif", "cif", L_FLAG],
  ["fp_mid", "mid", L_MID], ["fp_mis", "mis", L_MIS], ["fp_mss", "mss", L_FLAG]];
const SRC_CHECK = (r: string) => String.raw`select jsonb_build_object(${TYPES.map((t) => `'${t}', count(*) filter (where j->>'t' = '${t}')`).join(", ")},
  ${FPS.map(([k, t, L]) => `'${k}', (select ${FP(L("j"), "j->>'id'")} from ${r} where j->>'t' = '${t}')`).join(",\n  ")}) from ${r}`;

export const extract = String.raw`
with xr as (
  select jsonb_build_object('t', 'student', 'id', ${OS("id")}, 'link', coalesce(${OS("student_link")}, ''), 'name', btrim(coalesce(${OS("student_name")}, '')),
    'school', btrim(coalesce(${OS("school")}, '')), 'center', btrim(replace(coalesce(${OS("center_name")}, ''), '센터', '')),
    'parent', coalesce(${OS("parent_contact")}, ''), 'phone', coalesce(${OS("student_contact")}, ''), 'year_raw', ${OS("admission_year")},
    'target', btrim(coalesce(${OS("target_school")}, '')), 'teacher', btrim(coalesce(${OS("teacher")}, '')), 'cls', btrim(coalesce(${OS("class_group")}, '')),
    'ref', coalesce(${OS("is_reference")} = 'true', false), 'hidden', coalesce(${OS("is_hidden")} = 'true', false),
    'r1', coalesce(${OS("result_1st")}, ''), 'r2', coalesce(${OS("result_2nd")}, ''), 'rf', coalesce(${OS("result_final")}, ''), 'status', coalesce(${OS("cover_letter_status")}, ''),
    'lock', coalesce(${OS("ps_teacher_lock")} = 'true', false), 'lock_note', coalesce(${OS("ps_teacher_lock_note")}, ''), 'locked_at', ${O("ps_teacher_locked_at")},
    'smemo', coalesce(${OS("student_memo")}, ''), 'rlink', ${OS("record_link")}, 'score_ai', coalesce(${OS("record_score_ai")}, '')) as j from public.students o
  union all
  select jsonb_build_object('t', 'ps', 'id', ${OS("id")}, 'link', ${OS("student_link")}, 'q', btrim(coalesce(${OS("question_no")}, '')), 'v', btrim(coalesce(${OS("version_label")}, '')),
    'content', ${OS("content")}, 'at', ${O("updated_at")}, 'writer', coalesce(${OS("writer")}, '')) from public.personal_statements o
  union all
  select jsonb_build_object('t', 'fb', 'id', ${OS("id")}, 'link', ${OS("student_link")},
    'q', btrim(coalesce(${OS("question_no")}, '')), 'v', btrim(coalesce(${OS("version_label")}, '')), 'feedback', coalesce(${OS("feedback")}, ''), 'at', ${O("updated_at")})
  from public.teacher_feedbacks o
  union all
  select jsonb_build_object('t', 'ai', 'id', ${OS("id")}, 'link', ${OS("student_link")},
    'kind', case m[2] when '도움받기' then 'help' when '체크리스트' then 'checklist' end,
    'school', case when position('|' in m[1]) > 0 then split_part(m[1], '|', 1) else '' end,
    'label', case when position('|' in m[1]) > 0 then substr(m[1], position('|' in m[1]) + 1) else m[1] end,
    'body', coalesce(${OS("feedback")}, ''), 'at', ${O("created_at")})
  from public.ai_feedback_history o, lateral (select regexp_match(coalesce(${OS("type")}, ''), '^문항\[(.*)\]_(도움받기|체크리스트)$') as m) mm
  union all
  select jsonb_build_object('t', 'ann', 'id', ${OS("id")}, 'link', ${OS("student_link")}, 'q', btrim(coalesce(${OS("question_no")}, '')), 'v', btrim(coalesce(${OS("version_label")}, '')),
    'quote', ${OS("quote")}, 'occ', coalesce(${OS("occurrence")}, '0'), 'color', coalesce(${OS("color")}, ''), 'memo', coalesce(${OS("memo")}, ''),
    'by', coalesce(${OS("created_by")}, ''), 'at', ${O("created_at")}, 'upd', ${O("updated_at")}) from public.ps_annotations o
  union all
  select jsonb_build_object('t', 'ivn', 'id', o->>'id', 'link', o->>'student_link',
    'kind', case btrim(coalesce(o->>'mode', '')) when '자소서' then 'ps' when '생기부' then 'record' end,
    'title', coalesce(o->>'question_key', ''), 'quote', o->>'quote', 'occ', coalesce(o->>'occurrence', '0'), 'color', coalesce(o->>'color', ''), 'memo', coalesce(o->>'memo', ''),
    'by', coalesce(o->>'created_by', ''), 'at', o->'created_at', 'upd', o->'updated_at') from ${OPT_ROWS("public.iv_annotations")}
  union all
  select jsonb_build_object('t', 'iq', 'id', ${OS("id")}, 'link', ${OS("student_link")}, 'ps_raw', ${OS("statement_questions_json")}, 'rec_raw', ${OS("record_questions_json")},
    'ans_raw', ${OS("answers_json")}, 'ps_base', coalesce(${OS("base_version")}, ''), 'rec_base', coalesce(${OS("base_version")}, ''), 'at', ${O("created_at")})
  from public.interview_practice o
  union all
  select jsonb_build_object('t', 'parsed', 'id', ${OS("id")}, 'link', ${OS("student_link")}, 'content', ${OS("parsed_content")}, 'at', ${O("created_at")}) from public.parsed_records o
  union all
  select jsonb_build_object('t', 'basis', 'id', ${OS("id")}, 'link', ${OS("student_link")}, 'total_raw', ${OS("total_score")}, 'report', ${OS("analysis_report")},
    'details_raw', ${O("score_details_json")}, 'at', ${O("created_at")}, 'target', btrim(coalesce(${OS("target_school")}, ''))) from public.record_basis o
  union all
  select jsonb_build_object('t', 'set', 'id', case when rn = 1 then k else k || '#' || coalesce(${OS("id")}, rn::text) end, 'key', k, 'value', ${OS("setting_value")},
    'at', ${O("updated_at")}, 'dup', rn > 1, 'tie', tie)
  from (select o, k, row_number() over (partition by k order by at desc nulls last, to_jsonb(o)->>'id' desc) as rn,
          count(*) over (partition by k) > 1 and (count(*) filter (where at is not distinct from mx) over (partition by k) > 1 or mx is null) as tie
        from (select o, to_jsonb(o)->>'setting_key' as k, (to_jsonb(o)->>'updated_at')::timestamptz as at,
                max((to_jsonb(o)->>'updated_at')::timestamptz) over (partition by to_jsonb(o)->>'setting_key') as mx from public.settings o) z0) z
  union all
  select jsonb_build_object('t', 'obj', 'id', md5(o->>'bucket_id' || '/' || (o->>'name')), 'bucket', o->>'bucket_id', 'name', o->>'name',
    'size', coalesce((o->'metadata'->>'size')::bigint, 0), 'at', o->'created_at')
  from ${OPT_ROWS("storage.objects")} where o->>'bucket_id' in ('${OLD_REC_BUCKET}', '${OLD_MAT_BUCKET}')
  union all
  select jsonb_build_object('t', 'asga', 'id', o->>'id', 'link', coalesce(o->>'student_id', ''), 'year_raw', o->>'admission_year', 'answer_raw', o->>'answer_text',
    'at', coalesce(o->'updated_at', o->'created_at')) from ${OPT_ROWS("public.common_assignments_answers")}
  union all
  select jsonb_build_object('t', 'ciq', 'id', o->>'id', 'year_raw', o->>'admission_year', 'yr', ${YR("admission_year").replace(/to_jsonb\(o\)/g, "o")},
    'school', coalesce(o->>'school', ''), 'sort', coalesce(o->>'sort_order', '0'), 'question', coalesce(o->>'question', ''), 'at', o->'created_at')
  from ${OPT_ROWS("public.interview_common_questions")}
  union all
  select jsonb_build_object('t', 'cif', 'id', md5(coalesce(o->>'admission_year', '') || '|' || coalesce(o->>'school', '')), 'year_raw', o->>'admission_year',
    'yr', ${YR("admission_year").replace(/to_jsonb\(o\)/g, "o")}, 'school', coalesce(o->>'school', ''), 'val', coalesce(o->>'exclude_common', 'false'), 'at', o->'updated_at')
  from ${OPT_ROWS("public.interview_common_question_schools")}
  union all
  select jsonb_build_object('t', 'mid', 'id', o->>'id', 'year_raw', o->>'admission_year', 'yr', ${YR("admission_year").replace(/to_jsonb\(o\)/g, "o")},
    'day_date', o->>'day_date', 'category', coalesce(o->>'category', ''), 'start_time', o->>'start_time', 'end_time', o->>'end_time', 'slot_minutes', o->>'slot_minutes',
    'breaks', case when jsonb_typeof(o->'breaks') = 'array' then o->'breaks' else '[]'::jsonb end,
    'interviewers', case when jsonb_typeof(o->'interviewers') = 'array' then o->'interviewers' else '[]'::jsonb end, 'at', o->'created_at', 'upd', o->'updated_at')
  from ${OPT_ROWS("public.mock_interview_days")}
  union all
  select jsonb_build_object('t', 'mis', 'id', o->>'id', 'day_id', o->>'day_id', 'slot_time', o->>'slot_time', 'interviewer', coalesce(o->>'interviewer', ''),
    'link', o->>'student_link', 'round', coalesce(o->>'round', '1'), 'at', o->'created_at', 'upd', o->'updated_at') from ${OPT_ROWS("public.mock_interview_slots")}
  union all
  select jsonb_build_object('t', 'mss', 'id', md5(coalesce(o->>'admission_year', '') || '|' || coalesce(o->>'school', '')), 'year_raw', o->>'admission_year',
    'yr', ${YR("admission_year").replace(/to_jsonb\(o\)/g, "o")}, 'school', coalesce(o->>'school', ''), 'actual_date', coalesce(o->>'actual_date', ''),
    'val', coalesce(o->>'actual_date', ''), 'at', o->'updated_at') from ${OPT_ROWS("public.mock_interview_schools")}
  union all
  select jsonb_build_object('t', 'sq', 'id', coalesce(o->>'id', md5(o::text))) from ${OPT_ROWS("public.school_questions")}
)
select jsonb_build_object(
  'rows', coalesce((select jsonb_agg(j order by j->>'t', j->>'id' collate "C") from xr), '[]'::jsonb),
  'check', jsonb_build_object('rows', (select count(*) from xr)) || (${SRC_CHECK("xr")})) as data`;
