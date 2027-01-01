// 옛 과학고 사이트(옛 과학고 저장소 · 옛 DB(과학고·외고) `science`) → W-HUB 입시(작업공간 A) — 6단계 6-12. 시험 DB 에서만 돌린다(실제 옮기기는 원장님 승인 뒤 총괄이).
// 원본(읽기만): science.students · personal_statements · teacher_feedbacks · ai_feedback_history · ps_annotations · interview_practice · parsed_records · record_basis · settings,
//   storage.objects(옛 저장소 sci_student_records·sci_school_materials 의 파일 목록 — 이름·크기만). 옛 칸이 없으면 빈 값으로 읽는다(to_jsonb, 잠금 칸 3개는 59번 뒤에 생김).
// 대상: people.students/student_aliases('sci')/student_tracks('sci')/student_access('essay') · admission.profiles/targets/essays/essay_feedback/ai_results/annotations/
//   interviews/interview_answers/record_files/diagnoses(engine 'sci')/materials/essay_schools/essay_questions/essay_question_details · ai.prompts · core.settings.
// 기준: 52번 8-1·9-1·D-18·D-20·L-4·L-5, 작업 카드 6-12·6-D, 57번. 6-7(jobs/record.ts)과 같은 틀·같은 공통 규칙(admission_common.ts — 학생 맞추기·진단 되돌리기).
//
// 무엇을 하나
//  1) 학생: 공통 맞추기(D-18). 이미 옮긴 학생 = 'sci' 별칭 'id:<옛 번호>'. 6-7 로 먼저 들어온 같은 사람(이름 하나·학교·센터 같음)은 같은 학생·같은 그 해 등록 줄에 잇는다.
//     학년도 = 옛 admission_year 의 20xx(없으면 '학년도 확인 필요'). 옮길 학년도(--school-years) 밖이면 건너뜀(skip_range, 개수만). 프로그램이 범위를 정하지 않는다 — 넣기는 범위가 꼭 있어야 함.
//     등록 줄(student_tracks 'sci')은 없을 때만 만들고, 숨김이거나 그 해 3월 1일(한국 시간)이 지났으면 끝냄(done). 입시 칸(profiles)은 없을 때만(6-7 이 만든 빈 칸은 채움).
//  2) 옛 링크(L-4·L-5): 영문 대소문자·숫자 10~15자(W-HUB 서버와 같은 OLD_LINK_RE)만 'sci' 별칭으로. 아니면 옮기지 않고 목록. 옛 링크가 열리려면 그 학생의 살아 있는 essay 줄이 있어야 하므로
//     관리 중(끝내지 않은)·참고용 아닌 학생에게만, essay 줄이 하나도 없을 때 W-HUB 와 같은 방식(HMAC 열쇠 admission_link_key)으로 한 줄 만든다. 끝낸 학생은 만들지 않음 → 옛 링크 닫힘.
//  3) 자소서 저장 이력: 한 줄도 빠짐없이 시각·순서 그대로(legacy_key 'sci.ps:<옛 번호>'). 문항 꼬리표(version_label)=학교, question_no=문항 라벨.
//     값이 비었거나 모양이 깨진 줄(학생 없음·라벨 없음·시각 없음·쓴 사람 값 이상·너무 김)은 넣지 않고 목록(옛 번호·까닭).
//  4) 피드백(teacher_feedbacks) → essay_feedback(없을 때만, 사람이 쓴 것 덮지 않음) · AI 결과(ai_feedback_history: '문항[학교|라벨]_도움받기/체크리스트') → ai_results
//     · 첨삭(ps_annotations) → annotations · 예상질문(interview_practice) → interviews·interview_answers(질문 글은 W-HUB 와 같은 함수로 풀기, jobs/sci_derive.ts)
//     · 예상질문 답 첨삭(iv_annotations, 12-11 새 표 — 문서 65 4절·조각 6-14) → interview_annotations('sci.ivn:<옛 번호>'). 종류 '자소서'→ps·'생기부'→record, 질문 제목 글 그대로.
//       옛 표가 없으면(그 표를 만들기 전 DB) 0줄로 읽는다(to_regclass — 없는 표를 이름으로 부르면 읽기 전체가 멈춤). 옛 역할 글자(교사·관리자)는 W-HUB 표에 칸이 없어 옮기지 않음.
//       따라잡기: 손대지 않은 줄 = 고친 사람이 옮기기(화면에서 고치면 고친 사람이 바뀜), 고칠 때 ver 를 올림(열어 둔 화면의 옛 ver 저장을 막음). 되돌리기도 그 줄만 지움.
//  5) 생기부: 학생마다 옛 생기부 PDF(record_link → 옛 저장소 위치)와 글자(parsed_records 만든 시각이 가장 늦은 것)를 record_files 한 줄로('sci.rec:<옛 학생 번호>', 파일은 record_files_copy.ts --job=sci)
//     · 옛 채점 결과(record_basis) → diagnoses(engine 'sci', 근거 JSON·보고서 글 그대로, 총점 숫자, 🚨=missing_terms 는 학생 record_score_ai 에서 — 아래)
//  6) 학교별 문항 설정(settings 'schools') → essay_schools·questions·details(같은 학교×학년도가 있으면 넣지 않음) · 문자 문구(sms_notice) → core.settings 'admission_sms_notice'
//     · 지시문 4개(checklist→essay_check · feedback→essay_help · q_jasoso→iq_ps · q_senggibu→iq_record, W-HUB 에 없을 때만) · 입학요강·기출 파일 → materials
//  옮기지 않는 것: app_secrets(비밀번호·키) · settings 의 centers·나머지 지시문 5개(pdf·evaluate_area1~3·evaluate_common — W-HUB 는 생기부 진단 지시문을 씀)
//    · 학생 'AI 마지막 실행 시각' 표시 글(cover_letter_feedback_ai·expected_questions_ai_ps/_record — AI 결과·예상질문 줄에서 다시 나옴) · 학생 created_at(옛 번호는 별칭에)
//    · record_basis.target_school(원본이 학생 지원학교와 같게 맞춰 두는 사본 — 다르면 목록) · 옛 저장소에서 어느 줄에도 이어지지 않은 파일(건수만).
//  result_gifted(옛 영재학교 결과 한 칸, 원장님 결정 12-08): 넣기는 --gifted=column|skip 이 꼭 있어야 한다(조용히 빠지지 않게).
//    column = W-HUB 영재학교 칸(0017 gifted_school·gifted_1st·gifted_2nd·gifted_final)으로: '합'·'불' → 영재학교 최종, '대기'(옛 칸 기본값)·'-'·빈 값 → 영재학교 칸 모두 빈 값,
//    그 밖의 값은 넣지 않고 목록(gifted_bad). 영재학교 1차·2차·지원학교는 옛 자료에 없어 빈 값. 과학고 칸(1차·2차·최종·지원학교)은 지금 규칙 그대로.
//    skip = 옮기지 않음(개수만 gifted_not_moved). 사람이 먼저 만든 입시 칸(덮지 않는 칸)에도 영재학교 최종이 빈 값이면 그 칸만 채우고(ver 올림, 되돌리기에서 빈 값),
//    사람이 이미 값을 넣었으면 덮지 않고 목록(gifted_kept). 미리 보기에 옛 값별 학생 수(gifted.by_value)와 넣을 값별 수(gifted.to_final·to_empty·bad).
//  학생 잇기 옵션(공통 admission_common.ts): --same-center=link(이름·센터 같고 W-HUB 에 그 이름 한 명뿐이면 학교가 달라도 잇기) · --fill-school(그렇게 이은 학생의 빈 학교 채우기).
//  record_score_ai(학생 목록의 점수 글): 원본은 🚨(빠진 학기를 만점으로 본 점수)를 record_basis 가 아니라 이 칸에만 적었다 → 진단의 missing_terms 로.
//    점수가 record_basis 총점과 다르면 목록(score_ai_differs), 채점 줄 없이 점수만 있으면 목록(score_without_basis).
//  칸을 자르지 않는다: W-HUB 칸 길이를 넘는 값이 있는 줄은 넣지 않고 목록(학생은 '확인 필요' review_long + 칸 이름, 예상질문 기준판 이름·첨삭 쓴 사람은 too_long·bad_value,
//    20000자 넘는 학생 답·문항 글 3000자/세부 제목 200자 넘는 학교·200자 넘는 파일 이름도 넣지 않고 목록). 자소서·피드백 글은 원래부터 too_long 으로 목록.
//    합불이 '합·불·대기·빈 값' 밖이면 빈 값, 자소서 상태가 셋 밖이면 '작성전'으로 바꿔 넣고 미리 보기에 칸별 건수·옛 번호(value_changed).
//  옛 숨김 학생: 입시 등록 줄만 끝냄(done), W-HUB 학생 자체는 사용 중(카드 중복 정리 3 — 학생 보관은 입시가 정하지 않음). 미리 보기에 수(hidden_in_student_list).
//  되돌리기의 링크 줄: 남기는 학생(_keep)의 링크 줄은 지우지 않고, 사람이 손댄 줄(만료됨 — [새 링크 만들기]·끝냄으로 막힘)도 남긴다.
//    막힌 표시가 사라져 닫혀 있던 옛 링크가 다시 열리는 일이 없게(옛 링크는 '막힌 줄이 없을 때만' 열림).
//  settings: 같은 키가 두 줄이면 updated_at 이 가장 늦은 줄만 옮기고 나머지는 목록(dup_older), 가장 늦은 시각이 같으면 그 키는 옮기지 않고 모두 목록(dup_tie).
//  다시 돌려도 같은 결과: 옛 번호 열쇠(legacy_key·별칭)나 '없을 때만'으로 넣는다. 한 트랜잭션, 대조가 어긋나면 전부 되돌림.
//  다시 옮기기 '따라잡기'(원장님 결정 12-09 — 옛 사이트를 닫지 않음, 공통 admission_common.ts CLS · 지문 표 core.migration_rows 0018):
//    자소서 이력·피드백·AI 결과·첨삭·생기부 글자·채점 결과·예상질문(+학생 답)·입시 칸(칸마다)·지원학교를 줄마다 넣음·고침·부딪힘·그대로·W-HUB 에서 지움으로 나눈다.
//    사람이 손대지 않은 줄만 옛 새 값으로 고치고(자소서는 새 이력 줄 '<옛 번호>@<차례>'), 사람이 고친 줄은 덮지 않고 대조는 원본 값으로 센다(되돌려지지 않음).
//    옛 쪽에서 지워진 줄은 지우지 않고 개수만(old_gone). 학생 기본 칸·설정·지시문·문항 설정·입학요강 파일은 처음 넣을 때만.
//    같은 W-HUB 줄로 모이는 옛 피드백·예상질문은 가장 늦은 한 줄만(나머지 dup). 되돌리기는 자기가 지운 줄의 지문만 지운다(사람이 지운·비운 것은 되살아나지 않음 — 검수 #73 1~3번).
// 개인정보: 자료는 매개변수로만(lib.ts). 미리 보기·확인 목록·결과에는 개수와 옛 번호만.
import type { Job } from "../lib.ts";
import { ADV_REPORT, CLS, CU_SUMMARY, FILL_REPORT, FILL_SCHOOL, FP, KEEP_STUDENTS, MATCH_PLAN, matchSql, MD, ROWS, SAVE_STATE, STATE, UNDO_DIAGS, UNDO_FILL, UNDO_STATE, UNDO_STATE_PRE,
  UNDO_STATE_REPORT, WS }
  from "./admission_common.ts";
import { PURGED } from "../purged.ts";
import { ESSAY_REMOVED, ESSAY_REMOVED_LIST } from "../removed.ts";
import { deriveSci, OLD_MAT_BUCKET, OLD_REC_BUCKET } from "./sci_derive.ts";
import { BY as RECORD_BY } from "./record.ts";

export const BY = "migrate:sci";
/** 실서버로 보이는 곳에 넣기·되돌리기·파일 copy 를 할 때 함께 넘겨야 하는 확인 글자(실수 막기 — 원장님 승인을 대신하지 않음) */
export const LIVE_OK = "원장님-승인-과학고-옮기기";
export const REF = { ps: "sci.ps:", ai: "sci.ai:", ann: "sci.ann:", ivn: "sci.ivn:", rec: "sci.rec:", basis: "sci.basis:", mat: "sci.mat:" };
/** 옛 지시문 키 → W-HUB 키(나머지 pdf·evaluate_* 는 옮기지 않음) */
export const PROMPT_MAP: Record<string, string> = { prompt_checklist: "essay_check", prompt_feedback: "essay_help", prompt_q_jasoso: "iq_ps", prompt_q_senggibu: "iq_record" };
const IN_ACTS = "('new', 'link', 'link_alias')";
/** 옛 영재학교 결과를 옮기는가(--gifted=column) */
const GIFTED_COL = String.raw`coalesce((select d->'opts'->>'gifted' from _in) = 'column', false)`;
/**
 * 6-7 이 만들고 옮기기만 손댄 빈 입시 칸(p) — 과학고 칸을 통째로 채우는 대상(_pfill). 사람이 고치면 고친 사람(updated_by)이 사람으로 바뀐다(서버 입시 칸 저장 두 곳).
 * ver 는 보지 않는다: 6-7 따라잡기가 담당 교사 칸을 고치면 ver 만 오르고 고친 사람은 그대로(검수 #73 4번 — 그 뒤 과학고 첫 넣기도 채움)
 */
const PFILL_COND = (p: string) => String.raw`${p}.created_by = '${RECORD_BY}' and ${p}.updated_by = '${RECORD_BY}' and not ${p}.is_reference and ${p}.math_teacher = ''
    and ${p}.science_teacher = '' and ${p}.result_1st = '' and ${p}.result_2nd = '' and ${p}.result_final = '' and ${p}.gifted_school = '' and ${p}.gifted_1st = '' and ${p}.gifted_2nd = ''
    and ${p}.gifted_final = '' and ${p}.essay_status = '작성전'
    and ${p}.student_memo = '' and not ${p}.essay_teacher_lock`;
/** 옛 영재학교 결과 → W-HUB 영재학교 최종(gifted_final): '합'·'불'만, 나머지는 빈 값(sci_derive giftedOf 와 같음). x = 옛 학생 줄 */
const RG = String.raw`case when x->>'gifted' in ('합', '불') then x->>'gifted' else '' end`;
/** 넣지 않고 목록에 올리는 옛 값(sci_derive giftedBad) */
const GBAD = String.raw`(x->>'gifted_bad')::boolean`;
/**
 * 지난 넣기가 사람이 만든 입시 칸에 채우고 아직 되돌리지 않은 영재학교 결과(등록 줄 번호 → 넣은 값). 넣기는 이 칸을 다시 채우지 않고(사람이 비웠을 수 있음), 되돌리기는 이 칸만 비운다.
 * 되돌리기가 비운 칸은 실행 기록에 되돌리기 줄(result 빈 값, detail.undo, report.gifted_undone)로 남기고, 그 뒤 넣기가 없으면 여기서 뺀다 — 그래서 넣기 → 되돌리기 → 다시 넣기면 다시 채운다(검수 중간 12-08).
 */
const GFILLED = String.raw`(select g.tid, g.v from (select distinct on (f.key) f.key::bigint as tid, f.value as v, r.id as rid
    from core.migration_runs r, jsonb_each_text(case when jsonb_typeof(r.detail->'report'->'gifted_filled_existing') = 'object' then r.detail->'report'->'gifted_filled_existing' else '{}' end) f
    where r.detail->>'job' = 'sci' and r.result = 'ok' order by f.key, r.id desc) g
  where g.rid > coalesce((select max(u.id) from core.migration_runs u where u.detail->>'job' = 'sci' and u.detail->>'undo' = 'true'
    and u.detail->'report'->'gifted_undone'->>(g.tid::text) is not null), 0))`;
/** 학생 줄 x 의 바뀐 칸 목록(과학고 합불·자소서 상태) */
const CHANGED = String.raw`coalesce(x->'changed_fields', '[]'::jsonb)`;

// 시각은 UTC 마이크로초 글자로(두 DB 의 시간대·판과 상관없이 같게)
const TS = (x: string) => String.raw`coalesce(to_char((${x})::timestamptz at time zone 'UTC', 'YYYYMMDDHH24MISSUS'), '-')`;
export const L_PS = (j: string) => String.raw`(${j}->>'id') || ':' || coalesce(${j}->>'link', '-') || ':' || (${j}->>'q') || ':' || (${j}->>'v') || ':' || ${MD(`${j}->>'content'`)} || ':' || ${TS(`${j}->>'at'`)} || ':' || (${j}->>'writer')`;
export const L_FB = (j: string) => String.raw`(${j}->>'id') || ':' || (${j}->>'q') || ':' || (${j}->>'v') || ':' || md5(${j}->>'feedback') || ':' || ${TS(`${j}->>'at'`)}`;
export const L_AI = (j: string) => String.raw`(${j}->>'id') || ':' || coalesce(${j}->>'kind', '-') || ':' || coalesce(${j}->>'school', '-') || ':' || coalesce(${j}->>'label', '-') || ':' || md5(${j}->>'body') || ':' || ${TS(`${j}->>'at'`)}`;
export const L_ANN = (j: string) => String.raw`(${j}->>'id') || ':' || (${j}->>'q') || ':' || (${j}->>'v') || ':' || ${MD(`${j}->>'quote'`)} || ':' || (${j}->>'occ') || ':' || (${j}->>'color') || ':' || md5(${j}->>'memo')`;
export const L_IVN = (j: string) => String.raw`(${j}->>'id') || ':' || coalesce(${j}->>'kind', '-') || ':' || ${MD(`${j}->>'title'`)} || ':' || ${MD(`${j}->>'quote'`)} || ':' || (${j}->>'occ') || ':' || (${j}->>'color') || ':' || md5(${j}->>'memo')`;
export const L_PARSED = (j: string) => String.raw`(${j}->>'id') || ':' || ${MD(`${j}->>'content'`)}`;
export const L_BASIS = (j: string) => String.raw`(${j}->>'id') || ':' || ${MD(`${j}->>'report'`)}`;
const TYPES = ["student", "ps", "fb", "ai", "ann", "ivn", "iq", "parsed", "basis", "set", "obj"];
const FPS: [string, string, (j: string) => string][] = [["fp_ps", "ps", L_PS], ["fp_fb", "fb", L_FB], ["fp_ai", "ai", L_AI], ["fp_ann", "ann", L_ANN], ["fp_ivn", "ivn", L_IVN], ["fp_parsed", "parsed", L_PARSED], ["fp_basis", "basis", L_BASIS]];

const SRC_CHECK = (r: string) => String.raw`select jsonb_build_object(${TYPES.map((t) => `'${t}', count(*) filter (where j->>'t' = '${t}')`).join(", ")},
  ${FPS.map(([k, t, L]) => `'${k}', (select ${FP(L("j"), "j->>'id'")} from ${r} where j->>'t' = '${t}')`).join(",\n  ")}) from ${r}`;

const O = (c: string) => `to_jsonb(o)->'${c}'`, OS = (c: string) => `to_jsonb(o)->>'${c}'`;
/**
 * 옛 예상질문 답 첨삭 표(science.iv_annotations)의 줄(jsonb) — 표가 없으면 0줄. 없는 표를 이름으로 부르면 SQL 전체가 멈추므로 글자로 된 질의를 query_to_xml 로 돌린다.
 * 줄 글은 base64 로 감싸 XML 로 옮긴다(XML 이 글자를 &lt; 처럼 바꾸거나 못 담는 글자로 멈추지 않게). 읽기만 한다.
 */
const IV_ROWS = String.raw`(select convert_from(decode(x::text, 'base64'), 'UTF8')::jsonb as o
  from unnest(xpath('/table/row/j/text()', query_to_xml(case when to_regclass('science.iv_annotations') is null then 'select null::text as j where false'
    else 'select encode(convert_to(to_jsonb(o)::text, ''UTF8''), ''base64'') as j from science.iv_annotations o' end, false, false, ''))) x)`;
const extract = String.raw`
with xr as (
  select jsonb_build_object('t', 'student', 'id', ${OS("id")}, 'link', coalesce(${OS("student_link")}, ''), 'name', btrim(coalesce(${OS("student_name")}, '')),
    'school', btrim(coalesce(${OS("school")}, '')), 'center', btrim(replace(coalesce(${OS("center_name")}, ''), '센터', '')),
    'parent', coalesce(${OS("parent_contact")}, ''), 'phone', coalesce(${OS("student_contact")}, ''), 'year_raw', ${OS("admission_year")},
    'target', btrim(coalesce(${OS("target_school")}, '')), 'math', coalesce(${OS("math_teacher")}, ''), 'sci', coalesce(${OS("science_teacher")}, ''),
    'ref', coalesce(${OS("is_reference")} = 'true', false), 'hidden', coalesce(${OS("is_hidden")} = 'true', false),
    'r1', coalesce(${OS("result_1st")}, ''), 'r2', coalesce(${OS("result_2nd")}, ''), 'rf', coalesce(${OS("result_final")}, ''), 'status', coalesce(${OS("cover_letter_status")}, ''),
    'lock', coalesce(${OS("ps_teacher_lock")} = 'true', false), 'lock_note', coalesce(${OS("ps_teacher_lock_note")}, ''), 'locked_at', ${O("ps_teacher_locked_at")},
    'lock_col', to_jsonb(o) ? 'ps_teacher_lock', 'smemo', coalesce(${OS("student_memo")}, ''), 'rlink', ${OS("record_link")},
    'score_ai', coalesce(${OS("record_score_ai")}, ''), 'gifted', coalesce(${OS("result_gifted")}, '')) as j from science.students o
  union all
  select jsonb_build_object('t', 'ps', 'id', ${OS("id")}, 'link', ${OS("student_link")}, 'q', btrim(coalesce(${OS("question_no")}, '')), 'v', btrim(coalesce(${OS("version_label")}, '')),
    'content', ${OS("content")}, 'at', ${O("updated_at")}, 'writer', coalesce(${OS("writer")}, '')) from science.personal_statements o
  union all
  select jsonb_build_object('t', 'fb', 'id', ${OS("id")}, 'link', ${OS("student_link")},
    'q', btrim(coalesce(${OS("question_no")}, '')), 'v', btrim(coalesce(${OS("version_label")}, '')), 'feedback', coalesce(${OS("feedback")}, ''), 'at', ${O("updated_at")})
  from science.teacher_feedbacks o
  union all
  select jsonb_build_object('t', 'ai', 'id', ${OS("id")}, 'link', ${OS("student_link")},
    'kind', case m[2] when '도움받기' then 'help' when '체크리스트' then 'checklist' end,
    'school', case when position('|' in m[1]) > 0 then split_part(m[1], '|', 1) else '' end,
    'label', case when position('|' in m[1]) > 0 then substr(m[1], position('|' in m[1]) + 1) else m[1] end,
    'body', coalesce(${OS("feedback")}, ''), 'at', ${O("created_at")})
  from science.ai_feedback_history o, lateral (select regexp_match(coalesce(${OS("type")}, ''), '^문항\[(.*)\]_(도움받기|체크리스트)$') as m) mm
  union all
  select jsonb_build_object('t', 'ann', 'id', ${OS("id")}, 'link', ${OS("student_link")}, 'q', btrim(coalesce(${OS("question_no")}, '')), 'v', btrim(coalesce(${OS("version_label")}, '')),
    'quote', ${OS("quote")}, 'occ', coalesce(${OS("occurrence")}, '0'), 'color', coalesce(${OS("color")}, ''), 'memo', coalesce(${OS("memo")}, ''),
    'by', coalesce(${OS("created_by")}, ''), 'at', ${O("created_at")}, 'upd', ${O("updated_at")}) from science.ps_annotations o
  union all
  select jsonb_build_object('t', 'ivn', 'id', o->>'id', 'link', o->>'student_link',
    'kind', case btrim(coalesce(o->>'mode', '')) when '자소서' then 'ps' when '생기부' then 'record' end, 'mode', o->>'mode',
    'title', coalesce(o->>'question_key', ''), 'quote', o->>'quote', 'occ', coalesce(o->>'occurrence', '0'), 'color', coalesce(o->>'color', ''), 'memo', coalesce(o->>'memo', ''),
    'by', coalesce(o->>'created_by', ''), 'at', o->'created_at', 'upd', o->'updated_at') from ${IV_ROWS} iv
  union all
  select jsonb_build_object('t', 'iq', 'id', ${OS("id")}, 'link', ${OS("student_link")}, 'ps_raw', ${OS("statement_questions_json")}, 'rec_raw', ${OS("record_questions_json")},
    'ans_raw', ${OS("answers_json")}, 'ps_base', coalesce(${OS("base_version_ps")}, ''), 'rec_base', coalesce(${OS("base_version_record")}, ''), 'at', ${O("created_at")})
  from science.interview_practice o
  union all
  select jsonb_build_object('t', 'parsed', 'id', ${OS("id")}, 'link', ${OS("student_link")}, 'content', ${OS("parsed_content")}, 'at', ${O("created_at")}) from science.parsed_records o
  union all
  select jsonb_build_object('t', 'basis', 'id', ${OS("id")}, 'link', ${OS("student_link")}, 'total_raw', ${OS("total_score")}, 'report', ${OS("analysis_report")},
    'details_raw', ${O("score_details_json")}, 'at', ${O("created_at")}, 'target', btrim(coalesce(${OS("target_school")}, ''))) from science.record_basis o
  union all
  select jsonb_build_object('t', 'set', 'id', case when rn = 1 then k else k || '#' || coalesce(${OS("id")}, rn::text) end, 'key', k, 'value', ${OS("setting_value")},
    'at', ${O("updated_at")}, 'dup', rn > 1, 'tie', tie)
  from (select o, k, row_number() over (partition by k order by at desc nulls last, to_jsonb(o)->>'id' desc) as rn,
          count(*) over (partition by k) > 1 and (count(*) filter (where at is not distinct from mx) over (partition by k) > 1 or mx is null) as tie
        from (select o, to_jsonb(o)->>'setting_key' as k, (to_jsonb(o)->>'updated_at')::timestamptz as at,
                max((to_jsonb(o)->>'updated_at')::timestamptz) over (partition by to_jsonb(o)->>'setting_key') as mx from science.settings o) z0) z
  union all
  select jsonb_build_object('t', 'obj', 'id', md5(bucket_id || '/' || name), 'bucket', bucket_id, 'name', name, 'size', coalesce((metadata->>'size')::bigint, 0), 'at', to_jsonb(created_at))
  from storage.objects where bucket_id in ('${OLD_REC_BUCKET}', '${OLD_MAT_BUCKET}')
)
select jsonb_build_object(
  'rows', coalesce((select jsonb_agg(j order by j->>'t', j->>'id' collate "C") from xr), '[]'::jsonb),
  'check', jsonb_build_object('rows', (select count(*) from xr)) || (${SRC_CHECK("xr")})) as data`;

/** 옮길 학년도(없으면 null = 모두, 미리 보기만) */
const SY = String.raw`(select array(select jsonb_array_elements_text(d->'opts'->'school_years')::int) from _in where d->'opts' ? 'school_years')`;
/** 학생 맞추기(공통) + 범위 밖(skip_range) + 이름 모양(review_name) */
const MATCH = String.raw`select okey, x, case when yr is not null and ${SY} is not null and not (yr = any (coalesce(${SY}, array[]::int[]))) then 'skip_range'
    when act in ${IN_ACTS} and (x->>'name' = '' or length(x->>'name') > 40) then 'review_name'
    when act in ${IN_ACTS} and jsonb_array_length(coalesce(x->'long_fields', '[]')) > 0 then 'review_long' else act end as act, sid, cen, yr, nc, on_, how
  from (${matchSql({ source: "sci", aliasKey: String.raw`'id:' || (x->>'id')`, year: String.raw`(substring(x->>'year_raw' from '20[0-9]{2}'))::int` })}) m0`;

/** 옛 학생 링크 값(링크·번호) → 옛 학생 번호. 두 학생에 걸리면 null(목록) */
const LK = String.raw`select v, min(okey) as okey, count(distinct okey) as n from (
  select x->>'link' as v, x->>'id' as okey from ${ROWS("student")} s where x->>'link' <> '' union all select x->>'id', x->>'id' from ${ROWS("student")} s2) q group by v`;

/**
 * 줄마다 결과(t·id·okey·oc): in = 넣음, 그 밖 = 넣지 않은 까닭. st = 학생 맞추기 표, lk = 링크 표
 * 같은 W-HUB 줄로 모이는 옛 줄(검수 #73 2·3번): 피드백은 (학생·학년도·학교·문항), 예상질문은 (학생·학년도)마다 W-HUB 에 한 줄뿐이라
 *   넣을 수 있는 줄 가운데 가장 늦은 한 줄(시각, 같으면 옛 번호가 큰 줄)만 in, 나머지는 'dup'(넣지 않고 목록 — 옛 번호만, 대조는 원본 값으로 셈).
 */
const RES = (st: string, lk: string) => String.raw`select t, id, okey, case when oc = 'in' and g is not null and rn > 1 then 'dup' else oc end as oc
  from (select z.*, row_number() over (partition by t, oc = 'in', g order by at desc nulls last, pid desc) as rn from (${RES0(st, lk)}) z) z2`;
const RES0 = (st: string, lk: string) => qualify(String.raw`
select x->>'t' as t, x->>'id' as id, k.okey,
  case when x->>'t' = 'fb' then jsonb_build_array(coalesce(s.sid::text, k.okey), s.yr, x->>'v', x->>'q')::text
    when x->>'t' = 'iq' then jsonb_build_array(coalesce(s.sid::text, k.okey), s.yr)::text end as g,
  (x->>'at')::timestamptz as at, case when x->>'id' ~ '^[0-9]{1,19}$' then lpad(x->>'id', 20, '0') else x->>'id' end collate "C" as pid,
  case when k.okey is null then 'orphan' when s.act not in ${IN_ACTS} then s.act
    when x->>'t' = 'ps' then case when x->>'q' = '' or length(x->>'q') > 40 then 'bad_label' when length(x->>'v') > 60 then 'bad_school' when x->>'at' is null then 'no_time'
      when x->>'writer' not in ('', '학생', '선생님') then 'bad_writer' when length(x->>'content') > 100000 then 'too_long' else 'in' end
    when x->>'t' = 'fb' then case when x->>'q' = '' or length(x->>'q') > 40 then 'bad_label' when length(x->>'v') > 60 then 'bad_school' when x->>'at' is null then 'no_time'
      when length(x->>'feedback') > 20000 then 'too_long' else 'in' end
    when x->>'t' = 'ai' then case when x->>'kind' is null then 'bad_type' when x->>'label' = '' or length(x->>'label') > 40 then 'bad_label' when length(x->>'school') > 60 then 'bad_school'
      when x->>'at' is null then 'no_time' else 'in' end
    when x->>'t' = 'ann' then case when x->>'q' = '' or length(x->>'q') > 40 then 'bad_label' when length(x->>'v') > 60 then 'bad_school'
      when x->>'color' not in ('red', 'green', 'blue') then 'bad_color' when coalesce(x->>'quote', '') = '' or length(x->>'quote') > 5000 then 'bad_quote'
      when length(x->>'memo') > 2000 then 'too_long' when (x->>'occ') !~ '^[0-9]{1,9}$' or length(x->>'by') > 20 then 'bad_value' else 'in' end
    when x->>'t' = 'ivn' then case when x->>'kind' is null then 'bad_kind' when x->>'title' = '' or length(x->>'title') > 1000 then 'bad_label'
      when x->>'color' not in ('red', 'green', 'blue') then 'bad_color' when coalesce(x->>'quote', '') = '' or length(x->>'quote') > 5000 then 'bad_quote'
      when length(x->>'memo') > 2000 then 'too_long' when (x->>'occ') !~ '^[0-9]{1,9}$' then 'bad_value' else 'in' end
    when x->>'t' = 'iq' then case when length(x->>'ps_base') > 200 or length(x->>'rec_base') > 200 then 'too_long' when x->'ps' <> 'null'::jsonb or x->'rec' <> 'null'::jsonb then 'in' when (x->>'ps_bad')::boolean or (x->>'rec_bad')::boolean then 'broken' else 'empty' end
    when x->>'t' = 'parsed' then case when x->>'id' = (select p.x->>'id' from ${ROWS_ANY(["parsed"])} p, ${lk} k2 where k2.v = p.x->>'link' and k2.n = 1 and k2.okey = k.okey
      order by (p.x->>'at')::timestamptz desc nulls last, p.x->>'id' collate "C" desc limit 1) then case when ${PURGED(`'${REF.rec}' || k.okey`)} then 'purged' else 'in' end else 'dup' end
    else 'in' end as oc
from ${ROWS_ANY(["ps", "fb", "ai", "ann", "ivn", "iq", "parsed", "basis"])} r
  left join ${lk} k on k.v = r.x->>'link' and k.n = 1
  left join ${st} s on s.okey = k.okey`);
/** RES 안의 맨 x 는 원본 줄(r.x) — _st 에도 x 가 있어 이름이 겹치지 않게 */
function qualify(q: string) {
  return q.replace(/(?<![.w])x->/g, "r.x->");
}
function ROWS_ANY(ts: string[]) {
  return String.raw`(select x from _rows where t in ('${ts.join("','")}'))`;
}
/** 학생 없는 줄(설정·저장소 파일)의 결과 */
const RES_FREE = String.raw`
select x->>'t' as t, x->>'id' as id, null::text as okey,
  case when x->>'t' = 'set' then case when x->>'key' not in ('schools', 'sms_notice', '${Object.keys(PROMPT_MAP).join("','")}') then 'not_moved'
      when (x->>'tie')::boolean then 'dup_tie' when (x->>'dup')::boolean then 'dup_older'
      when x->>'key' = 'schools' then case when jsonb_array_length(coalesce(x->'schools', '[]')) > 0 then 'in' else 'broken' end
      when x->>'key' = 'sms_notice' then case when length(coalesce(x->>'value', '')) <= 1000 then 'in' else 'too_long' end
      when x->>'key' in ('${Object.keys(PROMPT_MAP).join("','")}') then case when coalesce(x->>'value', '') <> '' then 'in' else 'empty' end else 'not_moved' end
    when x->>'bucket' = '${OLD_MAT_BUCKET}' then case when not (x->>'pdf')::boolean then 'not_pdf' when x->>'kind' is null then 'kind_unknown' when length(x->>'dname') > 200 then 'too_long' when ${PURGED(`'${REF.mat}' || (x->>'id')`)} then 'purged' else 'in' end
    else 'ref' end as oc
from ${ROWS_ANY(["set", "obj"])} r`;

/** 입시 칸에 넣을 값(학생마다). st = 학생 맞추기 표(tid 칸 있음) */
const PV = (st: string) => String.raw`select okey, tid, (x->>'ref')::boolean as ref, x->>'math' as math, x->>'sci' as sci,
  case when x->>'r1' in ('', '합', '불', '대기') then x->>'r1' else '' end as r1, case when x->>'r2' in ('', '합', '불', '대기') then x->>'r2' else '' end as r2,
  case when x->>'rf' in ('', '합', '불', '대기') then x->>'rf' else '' end as rf,
  case when ${GIFTED_COL} then ${RG} else '' end as rg,
  case when x->>'status' in ('작성전', '작성중', '최종제출') then x->>'status' else '작성전' end as st, x->>'smemo' as smemo,
  (x->>'lock')::boolean as lock, x->>'lock_note' as note, case when (x->>'lock')::boolean then (x->>'locked_at')::timestamptz end as locked_at, x->>'target' as target
  from ${st} where act in ${IN_ACTS}`;

/** 따라잡기 줄 열쇠 앞머리(core.migration_rows key) */
export const CU_KEY = { ps: "ps:", fb: "fb:", ai: "ai:", ann: "ann:", ivn: "ivn:", parsed: "parsed:", basis: "basis:", pf: "pf:", iq: "iq:", ia: "ia:" };
/** 예상질문 종류: [W-HUB kind, 옛 줄 칸, 기준판 칸, 기준판 기본값] */
const IQ_KINDS = "(values ('ps', 'ps', 'ps_base', '자소서 최신버전'), ('record', 'rec', 'rec_base', '생기부 분석 기준')) k(kind, col, base, dflt)";
/** 옛 채점 결과 견줄 값: 보고서 + 총점 + 근거 JSON + 🚨(대조 지문 L_BASIS 는 보고서만) */
const V_BASIS = (j: string) => String.raw`(${j}->>'id') || ':' || ${MD(`${j}->>'report'`)} || ':' || coalesce((${j}->>'total')::numeric::text, '-') || ':' || md5(coalesce(${j}->'details', '{}')::text)
  || ':' || coalesce(${j}->>'missing', 'false')`;
/** 입시 칸 따라가는 칸: [이름, 옛 값(v = PV 줄), W-HUB 값(p = 입시 칸)]. lock = 잠금·메모·시각 한 묶음, target = 지원학교(첫 줄) */
const PF_FIELDS: [string, string, string][] = [
  ["is_reference", "v.ref::text", "p.is_reference::text"], ["math_teacher", "v.math", "p.math_teacher"], ["science_teacher", "v.sci", "p.science_teacher"],
  ["result_1st", "v.r1", "p.result_1st"], ["result_2nd", "v.r2", "p.result_2nd"], ["result_final", "v.rf", "p.result_final"], ["gifted_final", "v.rg", "p.gifted_final"],
  ["essay_status", "v.st", "p.essay_status"], ["student_memo", "v.smemo", "p.student_memo"],
  ["lock", String.raw`v.lock::text || ':' || v.note || ':' || ${"TS_V"}`, String.raw`p.essay_teacher_lock::text || ':' || p.essay_lock_note || ':' || ${"TS_P"}`],
  ["target", "v.target", "coalesce((select tg.school_name from admission.targets tg where tg.track_id = v.tid order by tg.sort, tg.id limit 1), '')"],
];
/**
 * 지원학교의 '손대지 않은 표시'(지문이 없을 때만 — 0018 이전에 넣은 줄): 옮기기가 넣은 지원학교 줄이 아직 있음, 또는 지원학교 줄이 하나도 없고 입시 칸을 옮기기만 고쳤음.
 *   사람이 화면에서 지원학교를 비우거나 바꾸면 입시 칸의 고친 사람도 사람으로 바뀐다(서버 admSciSave) → 부딪힘(검수 #73 1번 — 늘 참이던 조건을 바꿈)
 */
const TARGET_BASE = (tid: string, p: string) => String.raw`(exists (select 1 from admission.targets tg where tg.track_id = ${tid} and tg.created_by = '${BY}')
  or (not exists (select 1 from admission.targets tg where tg.track_id = ${tid}) and ${p}.updated_by in ('${BY}', '${RECORD_BY}')))`;
/**
 * 따라잡기 판단(쓰지 않는 SELECT — 넣기와 미리 보기가 같이 씀). 열: t·id(옛 번호)·okey(옛 학생)·k(지문 열쇠)·f(입시 칸 이름)·sfp(옛 값 지문)·cls(공통 CLS)
 *   st = 학생 맞추기 표(tid 칸 있음), res = 줄 결과 표(oc = 'in' 인 줄만 판단), pv = 입시 칸에 넣을 값(PV)
 *   손대지 않은 표시(지문이 없을 때, base) · 꼭 맞아야 하는 조건(unt):
 *     자소서 이력 = 고칠 수 없는 표 → '고침'은 새 이력 줄. 그 뒤에 사람이 같은 문항에 이어 쓴 글이 있으면 부딪힘(unt)
 *     피드백 = 고친 사람이 옮기기(unt) · AI 결과 = 사람이 고칠 수 없음(지우기만) · 첨삭 = 고친 시각 = 만든 시각(unt — 화면에서 고치면 바뀜)
 *     생기부 글자 = 다시 글자로 바꾸지 않음(sha256 빈 값, unt) · 채점 결과 = 처방이 없음(unt)
 *     입시 칸 = 칸마다 지문. 지문이 없으면 옮기기가 만들고 아무도 고치지 않음(updated_by·ver 1) 또는 6-7 이 만든 빈 칸(PFILL_COND).
 *       영재학교 최종은 사람이 만든 칸이라도 빈 값이면 채움(_gfill 과 같은 조건). 지원학교는 사람이 넣은 줄이 있으면 부딪힘(unt), 지문이 없을 때는 TARGET_BASE
 *     생기부 글자·채점 결과를 사람이 숨겼으면(status) 사람이 고친 것(unt — 검수 #73 8번)
 *   w = 지문이 가리키는 W-HUB 줄 번호(0018 wid — 입시 칸·예상질문·답은 등록 줄, 피드백은 피드백 줄. 되돌리기 CUR 가 씀)
 */
const CU = (st: string, res: string, pv: string) => {
  const src = (t: string) => String.raw`(select r.x, s.okey from ${ROWS(t)} r join ${res} s on s.t = '${t}' and s.id = r.x->>'id' and s.oc = 'in')`;
  const tid = (okey: string) => String.raw`(select st_.tid from ${st} st_ where st_.okey = ${okey})`;
  const row = (t: string, idCol: string, okeyCol: string, key: string, sfp: string, cls: { has: string; cfp: string; unt?: string; base?: string }, from: string, w = "null::bigint") =>
    String.raw`select '${t}'::text as t, ${idCol} as id, ${okeyCol} as okey, ${key} as k, null::text as f, ${sfp} as sfp,
    ${CLS({ ...cls, sfp, pfp: STATE("sci", key) })} as cls, ${w} as w from ${from}`;
  const id = "q.x->>'id'";
  const ps = row("ps", id, "q.okey", `'${CU_KEY.ps}' || (${id})`, `md5(${L_PS("q.x")})`, {
    has: "e.id is not null", cfp: `md5(${L_PS("(e.j || jsonb_build_object('id', q.x->'id', 'link', q.x->'link'))")})`,
    unt: String.raw`not exists (select 1 from admission.essays h where h.track_id = e.track_id and h.school_name = e.school_name and h.question_label = e.question_label
      and h.legacy_key is null and (h.saved_at, h.id) > (e.saved_at, e.id))`,
  }, String.raw`${src("ps")} q left join (select distinct on (1) split_part(substr(e.legacy_key, ${REF.ps.length + 1}), '@', 1) as lid, e.id, e.track_id, e.school_name,
      e.question_label, e.saved_at, jsonb_build_object('q', e.question_label, 'v', e.school_name, 'content', e.content, 'at', to_jsonb(e.saved_at), 'writer', e.writer) as j
    from admission.essays e where e.legacy_key like '${REF.ps}%' order by 1, e.id desc) e on e.lid = q.x->>'id'`);
  const fb = row("fb", id, "q.okey", `'${CU_KEY.fb}' || (${id})`, `md5(${L_FB("q.x")})`, {
    has: "e.id is not null", unt: `e.updated_by = '${BY}'`,
    cfp: `md5(${L_FB("jsonb_build_object('id', q.x->'id', 'q', e.question_label, 'v', e.school_name, 'feedback', e.feedback, 'at', to_jsonb(e.updated_at))")})`,
  }, `${src("fb")} q left join admission.essay_feedback e on e.track_id = ${tid("q.okey")} and e.school_name = q.x->>'v' and e.question_label = q.x->>'q'`, "e.id");
  const ai = row("ai", id, "q.okey", `'${CU_KEY.ai}' || (${id})`, `md5(${L_AI("q.x")})`, {
    has: "e.id is not null",
    cfp: `md5(${L_AI("jsonb_build_object('id', q.x->'id', 'kind', e.kind, 'school', e.school_name, 'label', e.question_label, 'body', e.body, 'at', to_jsonb(e.created_at))")})`,
  }, `${src("ai")} q left join admission.ai_results e on e.legacy_key = '${REF.ai}' || (q.x->>'id')`);
  const ann = row("ann", id, "q.okey", `'${CU_KEY.ann}' || (${id})`, `md5(${L_ANN("q.x")})`, {
    has: "e.id is not null", unt: "e.updated_at = e.created_at",
    cfp: `md5(${L_ANN("jsonb_build_object('id', q.x->'id', 'q', e.question_label, 'v', e.school_name, 'quote', e.quote, 'occ', e.occurrence::text, 'color', e.color, 'memo', e.memo)")})`,
  }, `${src("ann")} q left join admission.annotations e on e.legacy_key = '${REF.ann}' || (q.x->>'id')`);
  // 예상질문 답 첨삭: 손대지 않은 줄 = 고친 사람이 옮기기(화면에서 고치면 그 계정으로 바뀜, 서버 admIqAnnotSave)
  const ivn = row("ivn", id, "q.okey", `'${CU_KEY.ivn}' || (${id})`, `md5(${L_IVN("q.x")})`, {
    has: "e.id is not null", unt: `e.updated_by = '${BY}'`,
    cfp: `md5(${L_IVN("jsonb_build_object('id', q.x->'id', 'kind', e.kind, 'title', e.question_title, 'quote', e.quote, 'occ', e.occurrence::text, 'color', e.color, 'memo', e.memo)")})`,
  }, `${src("ivn")} q left join admission.interview_annotations e on e.legacy_key = '${REF.ivn}' || (q.x->>'id')`);
  const parsed = row("parsed", id, "q.okey", `'${CU_KEY.parsed}' || q.okey`, `md5(${MD("q.x->>'content'")})`, {
    has: "e.id is not null", unt: "e.sha256 = '' and e.status = 'active' and (q.x->>'content' is not null or e.storage_path is not null)", cfp: `md5(${MD("e.parsed_text")})`,
  }, `${src("parsed")} q left join admission.record_files e on e.legacy_key = '${REF.rec}' || q.okey`);
  const basis = row("basis", id, "q.okey", `'${CU_KEY.basis}' || (${id})`,
    `md5(${V_BASIS("jsonb_build_object('id', q.x->'id', 'report', q.x->'report', 'total', case when jsonb_typeof(q.x->'total') = 'number' then q.x->'total' end, 'details', coalesce(q.x->'details', '{}'), 'missing', coalesce((q.x->>'missing')::boolean, false))")})`, {
    has: "e.id is not null", unt: "e.advice_json is null and e.status = 'active'",
    cfp: `md5(${V_BASIS("jsonb_build_object('id', q.x->'id', 'report', e.report_md, 'total', e.total, 'details', e.extracted_json, 'missing', e.missing_terms)")})`,
  }, `${src("basis")} q left join admission.diagnoses e on e.legacy_key = '${REF.basis}' || (q.x->>'id')`);
  const ts = (c: string) => String.raw`coalesce(to_char(${c} at time zone 'UTC', 'YYYYMMDDHH24MISSUS'), '-')`;
  const vals = PF_FIELDS.map(([n, s, c]) => `('${n}', ${s.replace("TS_V", ts("v.locked_at"))}, ${c.replace("TS_P", ts("p.essay_locked_at"))})`).join(",\n      ");
  const pkey = `'${CU_KEY.pf}' || v.okey || ':' || f.n`;
  const pf = String.raw`select 'pf'::text as t, v.okey as id, v.okey, ${pkey} as k, f.n as f, md5(f.s) as sfp, ${CLS({
    has: "p.track_id is not null", sfp: "md5(f.s)", cfp: "md5(f.c)", pfp: STATE("sci", pkey),
    unt: `f.n <> 'target' or not exists (select 1 from admission.targets tg where tg.track_id = v.tid and tg.created_by <> '${BY}')`,
    base: String.raw`case when f.n = 'target' then ${TARGET_BASE("v.tid", "p")} when f.n = 'gifted_final' and f.c = '' and p.created_by <> '${BY}' and p.updated_by <> '${BY}'
        then v.tid not in (select tid from ${GFILLED} g)
      else (${PFILL_COND("p")}) or (p.updated_by = '${BY}' and p.ver = 1) end`,
  })} as cls, v.tid as w
    from ${pv} v left join admission.profiles p on p.track_id = v.tid,
    lateral (values ${vals}) f(n, s, c)
    where f.n <> 'gifted_final' or ${GIFTED_COL}`;
  // 예상질문(종류마다): 질문 목록·기준판. 사람이 다시 만들면 만든 사람이 바뀜(unt). 학생 답(제목마다): 손대지 않은 답 = 고친 시각이 질문을 만든 시각(unt)
  const ikey = `'${CU_KEY.iq}' || q.okey || ':' || k.kind`;
  const iq = String.raw`select 'iq'::text as t, q.x->>'id' as id, q.okey, ${ikey} as k, k.kind as f, md5((q.x->k.col)::text || ':' || coalesce(nullif(q.x->>k.base, ''), k.dflt)) as sfp,
    ${CLS({ has: "i.id is not null", sfp: "md5((q.x->k.col)::text || ':' || coalesce(nullif(q.x->>k.base, ''), k.dflt))", cfp: "md5(i.questions_json::text || ':' || i.base_version)",
      pfp: STATE("sci", ikey), unt: `i.created_by = '${BY}'` })} as cls, ${tid("q.okey")} as w
    from ${src("iq")} q cross join ${IQ_KINDS} left join admission.interviews i on i.track_id = ${tid("q.okey")} and i.kind = k.kind
      and i.id = (select min(x.id) from admission.interviews x where x.track_id = i.track_id and x.kind = i.kind)
    where q.x->k.col <> 'null'::jsonb`;
  const akey = `'${CU_KEY.ia}' || q.okey || ':' || (a->>'kind') || ':' || md5(a->>'title')`;
  const ia = String.raw`select 'ia'::text as t, q.x->>'id' as id, q.okey, ${akey} as k, a->>'kind' as f, md5(a->>'answer') as sfp,
    case when i.id is not null and i.created_by <> '${BY}' then 'conflict' else ${CLS({ has: "w.id is not null", sfp: "md5(a->>'answer')", cfp: "md5(w.answer)",
      pfp: STATE("sci", akey), unt: `w.updated_at = i.created_at and i.created_by = '${BY}'` })} end as cls, ${tid("q.okey")} as w
    from ${src("iq")} q cross join jsonb_array_elements(coalesce(q.x->'answers', '[]')) a
      left join admission.interviews i on i.track_id = ${tid("q.okey")} and i.kind = a->>'kind' and i.id = (select min(x.id) from admission.interviews x where x.track_id = i.track_id and x.kind = i.kind)
      left join admission.interview_answers w on w.track_id = i.track_id and w.kind = i.kind and w.basis = i.basis and w.question_title = a->>'title'`;
  return [ps, fb, ai, ann, ivn, parsed, basis, pf, iq, ia].join("\nunion all\n");
};
/** 옛 쪽에서 지워진 줄(W-HUB 에 옮긴 줄은 있는데 옛 자료에 그 번호가 없음) — 지우지 않고 개수만 */
const OLD_GONE = String.raw`jsonb_build_object(
    'ps', (select count(distinct split_part(substr(legacy_key, ${REF.ps.length + 1}), '@', 1)) from admission.essays where legacy_key like '${REF.ps}%'
      and split_part(substr(legacy_key, ${REF.ps.length + 1}), '@', 1) not in (select x->>'id' from ${ROWS("ps")} q)),
    'fb', (select count(*) from core.migration_rows where job = 'sci' and key like '${CU_KEY.fb}%' and substr(key, ${CU_KEY.fb.length + 1}) not in (select x->>'id' from ${ROWS("fb")} q)),
    'ai', (select count(*) from admission.ai_results where legacy_key like '${REF.ai}%' and substr(legacy_key, ${REF.ai.length + 1}) not in (select x->>'id' from ${ROWS("ai")} q)),
    'ann', (select count(*) from admission.annotations where legacy_key like '${REF.ann}%' and substr(legacy_key, ${REF.ann.length + 1}) not in (select x->>'id' from ${ROWS("ann")} q)),
    'ivn', (select count(*) from admission.interview_annotations where legacy_key like '${REF.ivn}%' and substr(legacy_key, ${REF.ivn.length + 1}) not in (select x->>'id' from ${ROWS("ivn")} q)),
    'basis', (select count(*) from admission.diagnoses where legacy_key like '${REF.basis}%' and substr(legacy_key, ${REF.basis.length + 1}) not in (select x->>'id' from ${ROWS("basis")} q)),
    'students', (select count(*) from people.student_aliases where source = 'sci' and source_key like 'id:%' and substr(source_key, 4) not in (select x->>'id' from ${ROWS("student")} q)))`;

const TID = (okey: string) => String.raw`(select st_.tid from _st st_ where st_.okey = ${okey})`;
const SID = (okey: string) => String.raw`(select st_.sid from _st st_ where st_.okey = ${okey})`;
/** 새 줄 번호(id)를 옛 사이트에서 보이던 순서로 매기는 정렬: 옛 시각, 그다음 옛 번호(숫자는 자리 맞춤). 시각이 같은 줄끼리도 되풀이해 같은 순서(PR #74 검수 L-1) */
const OLD_ORDER = (j: string) => String.raw`(${j}->>'at')::timestamptz, case when ${j}->>'id' ~ '^[0-9]{1,19}$' then lpad(${j}->>'id', 20, '0') else ${j}->>'id' end collate "C"`;
const INROWS = (t: string) => String.raw`(select r.x, s.okey from ${ROWS(t)} r join _res s on s.t = '${t}' and s.id = r.x->>'id' and s.oc = 'in')`;

const load = String.raw`
if (select d->'opts' ? 'school_years' from _in) is not true then
  raise exception '넣기는 옮길 입시 학년도(--school-years)가 꼭 있어야 합니다. 아무것도 넣지 않았습니다.';
end if;
if coalesce((select d->'opts'->>'gifted' from _in), '') not in ('skip', 'column') then
  raise exception '넣기는 옛 영재학교 결과(result_gifted)를 영재학교 칸으로 옮길지(--gifted=column) 옮기지 않을지(--gifted=skip)가 꼭 있어야 합니다. 아무것도 넣지 않았습니다.';
end if;
create temp table _st on commit drop as ${MATCH};
${FILL_SCHOOL("_st", BY)}
alter table _st add column tid bigint;
create temp table _lk on commit drop as ${LK};
create temp table _res on commit drop as ${RES("_st", "_lk")} union all ${RES_FREE};
analyze _st; analyze _res; -- 임시 표는 통계가 없어 줄마다 도는 조인을 고름(실제 크기에서 느림, 12-09). 결과는 그대로
-- 1) 학생: 새 학생 → 번호를 _st 에
for v_rec in select okey, x, cen from _st where act = 'new' order by okey loop
  with ins as (
    insert into people.students (workspace_id, name, center_id, school_name, student_phone, parent_phone, created_by, updated_by)
    values ('${WS}', v_rec.x->>'name', v_rec.cen, v_rec.x->>'school', v_rec.x->>'phone', v_rec.x->>'parent', '${BY}', '${BY}') returning id)
  update _st set sid = (select id from ins) where okey = v_rec.okey;
end loop;
insert into people.student_aliases (student_id, source, source_key) select sid, 'sci', 'id:' || okey from _st where act in ('new', 'link') on conflict do nothing;
insert into people.student_aliases (student_id, source, source_key) select sid, 'sci', x->>'link' from _st where act in ${IN_ACTS} and (x->>'link_ok')::boolean on conflict do nothing;
insert into people.student_tracks (student_id, track, school_year, status, created_by, updated_by)
  select sid, 'sci', yr, case when (x->>'hidden')::boolean or make_timestamptz(yr, 3, 1, 0, 0, 0, 'Asia/Seoul') <= now() then 'done' else 'active' end, '${BY}', '${BY}'
  from _st where act in ${IN_ACTS} on conflict do nothing;
update _st s set tid = t.id from people.student_tracks t where t.student_id = s.sid and t.track = 'sci' and t.school_year = s.yr and s.act in ${IN_ACTS};
-- 입시 칸: 없을 때만. 6-7 이 만들고 아무도 고치지 않은 빈 칸(과학고 칸이 처음 값)은 채운다
create temp table _pv on commit drop as ${PV("_st")};
-- 따라잡기 판단(넣기 전에 — 미리 보기와 같은 결과). 부딪힘·W-HUB 에서 지움 줄은 넣지도 고치지도 않고, 대조는 원본 값으로 센다
create temp table _cu on commit drop as ${CU("_st", "_res", "_pv")};
analyze _cu; analyze _pv;
update _res s set oc = c.cls from _cu c where c.t = s.t and c.id = s.id and c.t in ('ps', 'fb', 'ai', 'ann', 'ivn', 'parsed', 'basis') and c.cls in ('conflict', 'gone_whub');
insert into admission.profiles (track_id, is_reference, math_teacher, science_teacher, result_1st, result_2nd, result_final, gifted_final, essay_status, student_memo,
                                essay_teacher_lock, essay_lock_note, essay_locked_at, created_by, updated_by)
  select tid, ref, math, sci, r1, r2, rf, rg, st, smemo, lock, note, locked_at, '${BY}', '${BY}' from _pv on conflict (track_id) do nothing;
create temp table _pfill on commit drop as select p.track_id from admission.profiles p join _pv v on v.tid = p.track_id
  where ${PFILL_COND("p")};
update admission.profiles p set is_reference = v.ref, math_teacher = v.math, science_teacher = v.sci, result_1st = v.r1, result_2nd = v.r2, result_final = v.rf, gifted_final = v.rg,
    essay_status = v.st, student_memo = v.smemo, essay_teacher_lock = v.lock, essay_lock_note = v.note, essay_locked_at = v.locked_at, updated_by = '${BY}', updated_at = now()
  from _pv v where v.tid = p.track_id and p.track_id in (select track_id from _pfill);
-- 사람이 만든·고친 입시 칸(위에서 덮지 않은 칸): 영재학교 최종이 빈 값이면 그 칸만 옛 값으로(검수 낮음 12-08). 이미 사람이 값을 넣었으면 덮지 않고 목록(_gkept).
--   예전 넣기가 채운 칸은 다시 채우지 않는다(사람이 그 뒤 비웠을 수 있음). 지문이 있으면 지문도 빈 값일 때만(사람이 비운 칸은 지문이 옛 값 — 되돌린 뒤에도 채우지 않음). ver 를 올려 열어 둔 화면의 옛 ver 저장을 막는다. 고친 사람(updated_by)은 그대로(되돌리기 판단이 바뀌지 않게).
create temp table _gfill on commit drop as select p.track_id, v.rg from admission.profiles p join _pv v on v.tid = p.track_id
  where v.rg <> '' and p.gifted_final = '' and p.created_by <> '${BY}' and p.updated_by <> '${BY}' and p.track_id not in (select tid from ${GFILLED} g)
    and coalesce(${STATE("sci", `'${CU_KEY.pf}' || v.okey || ':gifted_final'`)}, md5('')) = md5('');
update admission.profiles p set gifted_final = g.rg, ver = p.ver + 1, updated_at = now() from _gfill g where p.track_id = g.track_id and p.gifted_final = '';
create temp table _gkept on commit drop as select s.okey, p.track_id from _st s join _pv v on v.tid = s.tid join admission.profiles p on p.track_id = s.tid
  where s.act in ${IN_ACTS} and v.rg <> '' and p.gifted_final <> '' and p.gifted_final <> v.rg;
-- 따라잡기: 사람이 손대지 않은 입시 칸을 옛 새 값으로(칸마다). 고친 사람(updated_by)은 그대로 두고 ver 를 올린다(열어 둔 화면의 옛 ver 저장을 막음).
--   위에서 통째로 채운 칸(_pfill)·영재학교 최종을 채운 칸(_gfill)은 이미 옛 값
create temp table _pfx on commit drop as select v.tid, array_agg(c.f) as fs from _cu c join _pv v on v.okey = c.okey
  where c.t = 'pf' and c.cls = 'fix' and c.f <> 'target' and v.tid not in (select track_id from _pfill)
    and not (c.f = 'gifted_final' and v.tid in (select track_id from _gfill)) group by v.tid;
update admission.profiles p set is_reference = case when 'is_reference' = any (x.fs) then v.ref else p.is_reference end,
    math_teacher = case when 'math_teacher' = any (x.fs) then v.math else p.math_teacher end, science_teacher = case when 'science_teacher' = any (x.fs) then v.sci else p.science_teacher end,
    result_1st = case when 'result_1st' = any (x.fs) then v.r1 else p.result_1st end, result_2nd = case when 'result_2nd' = any (x.fs) then v.r2 else p.result_2nd end,
    result_final = case when 'result_final' = any (x.fs) then v.rf else p.result_final end, gifted_final = case when 'gifted_final' = any (x.fs) then v.rg else p.gifted_final end,
    essay_status = case when 'essay_status' = any (x.fs) then v.st else p.essay_status end, student_memo = case when 'student_memo' = any (x.fs) then v.smemo else p.student_memo end,
    essay_teacher_lock = case when 'lock' = any (x.fs) then v.lock else p.essay_teacher_lock end, essay_lock_note = case when 'lock' = any (x.fs) then v.note else p.essay_lock_note end,
    essay_locked_at = case when 'lock' = any (x.fs) then v.locked_at else p.essay_locked_at end, ver = p.ver + 1, updated_at = now()
  from _pfx x join _pv v on v.tid = x.tid where p.track_id = x.tid;
-- 지원학교(한 곳, 서버와 같음): 넣음·고침이면 옮기기가 넣은 줄을 옛 값으로 바꾼다. 사람이 넣은 줄이 있으면 부딪힘(손대지 않음)
delete from admission.targets t using _cu c, _pv v where v.okey = c.okey and c.t = 'pf' and c.f = 'target' and c.cls in ('add', 'fix') and t.track_id = v.tid and t.created_by = '${BY}';
insert into admission.targets (track_id, school_name, created_by)
  select v.tid, v.target, '${BY}' from _cu c join _pv v on v.okey = c.okey where c.t = 'pf' and c.f = 'target' and c.cls in ('add', 'fix') and v.target <> '' order by v.okey collate "C" on conflict do nothing;
-- 2) 자소서 저장 이력: 시각·옛 번호 순서 그대로 한 줄씩(번호가 시각 순서대로 매겨지게)
--   고침 = 고칠 수 없는 표라 새 이력 줄(열쇠 '<옛 번호>@<차례>', 그 옛 줄의 마지막 판 = 번호가 가장 큰 줄)
for v_rec in select r.x, r.okey, c.cls from ${INROWS("ps")} r join _cu c on c.t = 'ps' and c.id = r.x->>'id' and c.cls in ('add', 'fix')
             order by (r.x->>'at')::timestamptz, case when r.x->>'id' ~ '^[0-9]{1,19}$' then lpad(r.x->>'id', 20, '0') else r.x->>'id' end collate "C" loop
  insert into admission.essays (track_id, school_name, question_label, content, writer, saved_by, saved_at, legacy_key)
  values (${TID("v_rec.okey")}, v_rec.x->>'v', v_rec.x->>'q', v_rec.x->>'content', v_rec.x->>'writer', '${BY}', (v_rec.x->>'at')::timestamptz, '${REF.ps}' || (v_rec.x->>'id')
    || case when v_rec.cls = 'fix' then '@' || (select coalesce(max(nullif(split_part(e.legacy_key, '@', 2), '')::int), 1) + 1 from admission.essays e
         where e.legacy_key = '${REF.ps}' || (v_rec.x->>'id') or e.legacy_key like '${REF.ps}' || (v_rec.x->>'id') || '@%') else '' end)
  on conflict (legacy_key) do nothing;
end loop;
-- 3) 피드백(없을 때만 — 사람이 쓴 것이 있으면 '이미 있음')
insert into admission.essay_feedback (track_id, school_name, question_label, feedback, updated_at, updated_by)
  select ${TID("r.okey")}, r.x->>'v', r.x->>'q', r.x->>'feedback', (r.x->>'at')::timestamptz, '${BY}' from ${INROWS("fb")} r order by ${OLD_ORDER("r.x")} on conflict do nothing;
update admission.essay_feedback e set feedback = r.x->>'feedback', updated_at = (r.x->>'at')::timestamptz, ver = e.ver + 1
  from ${INROWS("fb")} r join _cu c on c.t = 'fb' and c.id = r.x->>'id' and c.cls = 'fix'
  where e.track_id = ${TID("r.okey")} and e.school_name = r.x->>'v' and e.question_label = r.x->>'q' and e.updated_by = '${BY}';
-- 4) AI 결과 · 첨삭
insert into admission.ai_results (track_id, kind, school_name, question_label, body, legacy_key, created_by, created_at)
  select ${TID("r.okey")}, r.x->>'kind', r.x->>'school', r.x->>'label', r.x->>'body', '${REF.ai}' || (r.x->>'id'), '${BY}', (r.x->>'at')::timestamptz
  from ${INROWS("ai")} r order by ${OLD_ORDER("r.x")} on conflict (legacy_key) do nothing;
insert into admission.annotations (track_id, school_name, question_label, quote, occurrence, color, memo, created_by_role, created_by, created_at, updated_at, legacy_key)
  select ${TID("r.okey")}, r.x->>'v', r.x->>'q', r.x->>'quote', (r.x->>'occ')::int, r.x->>'color', r.x->>'memo', r.x->>'by', '${BY}',
    coalesce((r.x->>'at')::timestamptz, now()), coalesce((r.x->>'at')::timestamptz, now()), '${REF.ann}' || (r.x->>'id')
  from ${INROWS("ann")} r order by ${OLD_ORDER("r.x")} on conflict (legacy_key) do nothing;
update admission.ai_results e set kind = r.x->>'kind', school_name = r.x->>'school', question_label = r.x->>'label', body = r.x->>'body', created_at = (r.x->>'at')::timestamptz
  from ${INROWS("ai")} r join _cu c on c.t = 'ai' and c.id = r.x->>'id' and c.cls = 'fix' where e.legacy_key = '${REF.ai}' || (r.x->>'id');
update admission.annotations e set school_name = r.x->>'v', question_label = r.x->>'q', quote = r.x->>'quote', occurrence = (r.x->>'occ')::int, color = r.x->>'color',
    memo = r.x->>'memo', created_by_role = r.x->>'by', updated_at = e.created_at
  from ${INROWS("ann")} r join _cu c on c.t = 'ann' and c.id = r.x->>'id' and c.cls = 'fix' where e.legacy_key = '${REF.ann}' || (r.x->>'id') and e.updated_at = e.created_at;
-- 4-2) 예상질문 답 첨삭(옛 번호 열쇠, 없을 때만). 따라잡기 고침은 옮기기만 손댄 줄만(ver 올림 — 열어 둔 화면의 옛 ver 저장을 막음)
insert into admission.interview_annotations (workspace_id, track_id, kind, question_title, quote, occurrence, color, memo, created_by, updated_by, created_at, updated_at, legacy_key)
  select '${WS}', ${TID("r.okey")}, r.x->>'kind', r.x->>'title', r.x->>'quote', (r.x->>'occ')::int, r.x->>'color', r.x->>'memo', '${BY}', '${BY}',
    coalesce((r.x->>'at')::timestamptz, now()), coalesce((r.x->>'upd')::timestamptz, (r.x->>'at')::timestamptz, now()), '${REF.ivn}' || (r.x->>'id')
  from ${INROWS("ivn")} r order by ${OLD_ORDER("r.x")} on conflict (legacy_key) do nothing;
update admission.interview_annotations e set kind = r.x->>'kind', question_title = r.x->>'title', quote = r.x->>'quote', occurrence = (r.x->>'occ')::int, color = r.x->>'color',
    memo = r.x->>'memo', ver = e.ver + 1, updated_at = now()
  from ${INROWS("ivn")} r join _cu c on c.t = 'ivn' and c.id = r.x->>'id' and c.cls = 'fix' where e.legacy_key = '${REF.ivn}' || (r.x->>'id') and e.updated_by = '${BY}';
-- 5) 예상질문·학생 답(종류마다 없을 때만, 답의 시각 = 질문을 만든 시각 = 손대지 않은 표시)
--    0025(항목 116 (나)) 뒤: 그 종류 묶음이 기준(영재학교용·과학고용)과 상관없이 하나도 없을 때만 넣는다(기본 기준 '' = 과학고용). 답은 그 묶음의 기준으로.
--    옮긴 묶음 = 그 등록 줄 × 종류의 첫 묶음(가장 작은 번호) — 선생님이 다른 기준 묶음을 더 만들어도 그것은 보지 않는다
insert into admission.interviews (track_id, kind, questions_json, base_version, created_by, created_at)
  select ${TID("r.okey")}, k.kind, r.x->k.col, coalesce(nullif(r.x->>k.base, ''), k.dflt), '${BY}', coalesce((r.x->>'at')::timestamptz, now())
  from ${INROWS("iq")} r, (values ('ps', 'ps', 'ps_base', '자소서 최신버전'), ('record', 'rec', 'rec_base', '생기부 분석 기준')) k(kind, col, base, dflt)
  where r.x->k.col <> 'null'::jsonb and not exists (select 1 from admission.interviews x where x.track_id = ${TID("r.okey")} and x.kind = k.kind)
  order by ${OLD_ORDER("r.x")}, k.kind on conflict do nothing;
insert into admission.interview_answers (track_id, kind, basis, question_title, answer, updated_at)
  select i.track_id, a->>'kind', i.basis, a->>'title', a->>'answer', i.created_at
  from ${INROWS("iq")} r, jsonb_array_elements(r.x->'answers') with ordinality aa(a, an), admission.interviews i
  where i.track_id = ${TID("r.okey")} and i.kind = a->>'kind' and i.created_by = '${BY}' and i.id = (select min(x.id) from admission.interviews x where x.track_id = i.track_id and x.kind = i.kind) order by ${OLD_ORDER("r.x")}, aa.an on conflict do nothing;
-- 따라잡기: 옮기기가 만든 예상질문(사람이 다시 만들지 않음)·손대지 않은 학생 답만 옛 새 값으로(답의 시각 = 질문을 만든 시각 그대로)
update admission.interviews i set questions_json = r.x->k.col, base_version = coalesce(nullif(r.x->>k.base, ''), k.dflt)
  from ${INROWS("iq")} r cross join ${IQ_KINDS}, _cu c
  where c.t = 'iq' and c.id = r.x->>'id' and c.f = k.kind and c.cls = 'fix' and i.track_id = ${TID("r.okey")} and i.kind = k.kind and i.created_by = '${BY}'
    and i.id = (select min(x.id) from admission.interviews x where x.track_id = i.track_id and x.kind = i.kind);
update admission.interview_answers w set answer = a->>'answer', updated_at = i.created_at
  from ${INROWS("iq")} r cross join jsonb_array_elements(coalesce(r.x->'answers', '[]')) a, admission.interviews i, _cu c
  where i.track_id = ${TID("r.okey")} and i.kind = a->>'kind' and i.created_by = '${BY}' and i.id = (select min(x.id) from admission.interviews x where x.track_id = i.track_id and x.kind = i.kind) and w.track_id = i.track_id and w.kind = i.kind and w.basis = i.basis
    and w.question_title = a->>'title'
    and w.updated_at = i.created_at and c.t = 'ia' and c.cls = 'fix' and c.k = '${CU_KEY.ia}' || r.okey || ':' || (a->>'kind') || ':' || md5(a->>'title');
-- 6) 생기부 파일(학생마다 한 줄: 옛 PDF 위치 + 가장 최근 글자) · 옛 채점 결과
insert into admission.record_files (student_id, stage, storage_bucket, storage_path, file_name, file_size, parsed_text, parsed_at, legacy_key, uploaded_by, uploaded_at)
  select s.sid, 'ALL', 'records', case when s.x->>'rpath' is not null then s.sid::text || '/legacy-sci-' || s.okey || '.pdf' end,
    coalesce(regexp_replace(s.x->>'rpath', '^.*/', ''), ''), (s.x->>'rsize')::bigint, p.x->>'content', case when p.x->>'content' is not null then now() end,
    '${REF.rec}' || s.okey, '${BY}', coalesce((s.x->>'rat')::timestamptz, now())
  from _st s left join ${INROWS("parsed")} p on p.okey = s.okey
  where s.act in ${IN_ACTS} and (s.x->>'rpath' is not null or p.x->>'content' is not null) and not ${PURGED(`'${REF.rec}' || s.okey`)}
  order by (s.x->>'rat')::timestamptz, s.okey collate "C" on conflict (legacy_key) do nothing;
insert into admission.diagnoses (student_id, record_file_id, engine, stage, total, missing_terms, extracted_json, report_md, legacy_key, created_by, created_at)
  select ${SID("r.okey")}, (select f.id from admission.record_files f where f.legacy_key = '${REF.rec}' || r.okey), 'sci', 'ALL',
    case when jsonb_typeof(r.x->'total') = 'number' then (r.x->>'total')::numeric end, coalesce((r.x->>'missing')::boolean, false), coalesce(r.x->'details', '{}'),
    r.x->>'report', '${REF.basis}' || (r.x->>'id'), '${BY}', coalesce((r.x->>'at')::timestamptz, now())
  from ${INROWS("basis")} r order by ${OLD_ORDER("r.x")} on conflict (legacy_key) do nothing;
update admission.record_files e set parsed_text = r.x->>'content', parsed_at = case when r.x->>'content' is not null then now() end
  from ${INROWS("parsed")} r join _cu c on c.t = 'parsed' and c.id = r.x->>'id' and c.cls = 'fix' where e.legacy_key = '${REF.rec}' || r.okey and e.sha256 = '';
update admission.diagnoses e set total = case when jsonb_typeof(r.x->'total') = 'number' then (r.x->>'total')::numeric end, missing_terms = coalesce((r.x->>'missing')::boolean, false),
    extracted_json = coalesce(r.x->'details', '{}'), report_md = r.x->>'report'
  from ${INROWS("basis")} r join _cu c on c.t = 'basis' and c.id = r.x->>'id' and c.cls = 'fix' where e.legacy_key = '${REF.basis}' || (r.x->>'id') and e.advice_json is null;
-- 7) 학교별 문항 설정(같은 학교×학년도가 이미 있거나 화면에서 지웠으면 그 학교는 넣지 않음)
for v_rec in select s.value as sc, s.ordinality as n from ${INROWS("set")} q, jsonb_array_elements(q.x->'schools') with ordinality s where q.x->>'key' = 'schools' loop
  if not exists (select 1 from admission.essay_schools e where e.workspace_id = '${WS}' and e.school_name = v_rec.sc->>'name'
                 and coalesce(e.school_year, 0) = coalesce((v_rec.sc->>'year')::int, 0))
     and not ${ESSAY_REMOVED(WS, "v_rec.sc")} then
    with es as (insert into admission.essay_schools (workspace_id, school_name, school_year, include_spaces, sort, updated_by)
                values ('${WS}', v_rec.sc->>'name', (v_rec.sc->>'year')::int, (v_rec.sc->>'spaces')::boolean, v_rec.n, '${BY}') returning id),
         eq as (insert into admission.essay_questions (school_id, label, content, limit_chars, sort)
                select es.id, q->>'label', q->>'content', (q->>'limit')::int, qn from es, jsonb_array_elements(v_rec.sc->'questions') with ordinality qq(q, qn) returning id, label, school_id)
    insert into admission.essay_question_details (question_id, title, limit_chars, sort)
      select eq.id, dd.d->>'title', (dd.d->>'limit')::int, dd.dn from eq, jsonb_array_elements(v_rec.sc->'questions') q, jsonb_array_elements(q->'details') with ordinality dd(d, dn)
      where q->>'label' = eq.label;
  end if;
end loop;
update _res set oc = 'exists' where t = 'set' and id = 'schools' and oc = 'in' and not exists (select 1 from admission.essay_schools where updated_by = '${BY}');
-- 문자 문구 · 지시문: 없을 때만
insert into core.settings (key, value, updated_at) select 'admission_sms_notice', to_jsonb(x->>'value'), now() from ${INROWS("set")} r where r.x->>'key' = 'sms_notice'
  on conflict (key) do nothing;
insert into ai.prompts (workspace_id, area, key, version, content, note, created_by)
  select '${WS}', 'admission', m.k, 1, r.x->>'value', '옛 과학고 지시문', '${BY}'
  from ${INROWS("set")} r join (values ${Object.entries(PROMPT_MAP).map(([o, n]) => `('${o}', '${n}')`).join(", ")}) m(o, k) on m.o = r.x->>'key'
  where not exists (select 1 from ai.prompts p where p.workspace_id = '${WS}' and p.area = 'admission' and p.key = m.k) order by m.k;
update _res s set oc = 'exists' from ${ROWS("set")} q(x) where s.t = 'set' and s.oc = 'in' and s.id = q.x->>'id' and (
  (q.x->>'key' = 'sms_notice' and (select value from core.settings where key = 'admission_sms_notice') <> to_jsonb(q.x->>'value'))
  or (q.x->>'key' like 'prompt%' and not exists (select 1 from ai.prompts p where p.created_by = '${BY}' and p.content = q.x->>'value')));
-- 8) 입학요강·기출 파일
insert into admission.materials (workspace_id, kind, school_name, file_name, storage_bucket, storage_path, file_size, legacy_key, created_by, created_at)
  select '${WS}', r.x->>'kind', r.x->>'school', r.x->>'dname', 'materials', 'legacy-sci-' || (r.x->>'id') || '.pdf', (r.x->>'size')::bigint,
    '${REF.mat}' || (r.x->>'id'), '${BY}', coalesce((r.x->>'at')::timestamptz, now())
  from ${INROWS("obj")} r order by ${OLD_ORDER("r.x")} on conflict (legacy_key) do nothing;
-- 9) 옛 링크가 열리도록 essay 줄(관리 중·참고용 아님·essay 줄이 하나도 없는 학생만). 링크 값 = W-HUB admission_link.ts 와 같은 HMAC(열쇠는 core.settings)
insert into core.settings (key, value) values ('admission_link_key', to_jsonb(encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text || clock_timestamp()::text, 'UTF8')), 'hex')))
  on conflict (key) do nothing;
for v_rec in select distinct s.sid from _st s join people.student_aliases a on a.student_id = s.sid and a.source = 'sci' and a.source_key = s.x->>'link'
             where s.act in ${IN_ACTS} and (s.x->>'link_ok')::boolean
               and not exists (select 1 from people.student_access c where c.student_id = s.sid and c.purpose = 'essay') loop
  declare k bytea; ki bytea; ko bytea; tok text; y int; aid bigint;
  begin
    select max(t.school_year) into y from people.student_tracks t where t.student_id = v_rec.sid and t.track = 'sci' and t.status = 'active';
    continue when y is null or exists (select 1 from people.student_tracks t join admission.profiles p on p.track_id = t.id
      where t.student_id = v_rec.sid and t.track = 'sci' and t.status = 'active' and t.school_year = y and p.is_reference);
    k := convert_to((select value #>> '{}' from core.settings where key = 'admission_link_key'), 'UTF8');
    if length(k) <> 64 then raise exception '링크 열쇠 모양이 다릅니다(64자가 아님). 아무것도 넣지 않았습니다.'; end if;
    ki := k; ko := k;
    for i in 0..63 loop ki := set_byte(ki, i, get_byte(k, i) # 54); ko := set_byte(ko, i, get_byte(k, i) # 92); end loop;
    insert into people.student_access (student_id, purpose, token_hash, expires_at, created_by)
      values (v_rec.sid, 'essay', 'pending:' || gen_random_uuid(), case when make_timestamptz(y, 3, 1, 0, 0, 0, 'Asia/Seoul') > now()
        then make_timestamptz(y, 3, 1, 0, 0, 0, 'Asia/Seoul') else now() + interval '30 days' end, '${BY}') returning id into aid;
    tok := translate(encode(substring(sha256(ko || sha256(ki || convert_to('essay:' || aid, 'UTF8'))) from 1 for 18), 'base64'), '+/', '-_');
    update people.student_access set token_hash = encode(sha256(convert_to(tok, 'UTF8')), 'hex') where id = aid;
  end;
end loop;
-- 따라잡기: 넣음·고침·그대로 줄의 지문을 적는다(다음 옮기기에서 사람이 고쳤는지 견줄 값). 새로 넣은 피드백은 넣은 뒤 줄 번호를 적는다(되돌리기용 wid)
update _cu c set w = e.id from ${INROWS("fb")} r join admission.essay_feedback e on e.track_id = ${TID("r.okey")} and e.school_name = r.x->>'v' and e.question_label = r.x->>'q'
  where c.t = 'fb' and c.id = r.x->>'id' and c.w is null;
${SAVE_STATE("sci", "_cu")}`;

/** W-HUB 쪽 대조값: 넣은 줄(열쇠로 찾음) + 넣지 않은 줄(_res 가 in 이 아닌 원본 줄) */
const NOT_IN = (t: string) => String.raw`(select r.x as j from ${ROWS(t)} r join _res s on s.t = '${t}' and s.id = r.x->>'id' and s.oc <> 'in')`;
const LEG = (t: string, ref: string, tbl: string) => String.raw`(select x->>'id' as id, x from ${ROWS(t)} q where exists (select 1 from ${tbl} w where w.legacy_key = '${ref}' || (q.x->>'id')))`;
const checkTarget = String.raw`
with
wps as (select jsonb_build_object('id', e.lid, 'link', (select x->>'link' from ${ROWS("ps")} q where x->>'id' = e.lid),
          'q', e.question_label, 'v', e.school_name, 'content', e.content, 'at', to_jsonb(e.saved_at), 'writer', e.writer) as j
        from (select distinct on (1) split_part(substr(e.legacy_key, ${REF.ps.length + 1}), '@', 1) as lid, e.* from admission.essays e where e.legacy_key like '${REF.ps}%'
              order by 1, e.id desc) e
        where e.lid in (select id from _res where t = 'ps' and oc = 'in') union all select j from ${NOT_IN("ps")} n),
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
        from admission.diagnoses g where g.legacy_key in (select '${REF.basis}' || id from _res where t = 'basis' and oc = 'in') union all select j from ${NOT_IN("basis")} n)
select jsonb_build_object(
  'rows', (select count(*) from _in, jsonb_array_elements(d->'rows') as e(x)),
  'student', (select count(*) from _st s where s.act not in ${IN_ACTS} or exists (select 1 from people.student_aliases a where a.source = 'sci' and a.source_key = 'id:' || s.okey)),
  'ps', (select count(*) from wps), 'fb', (select count(*) from wfb), 'ai', (select count(*) from wai), 'ann', (select count(*) from wan), 'ivn', (select count(*) from wiv),
  'iq', (select count(*) from _res s where s.t = 'iq' and (s.oc <> 'in' or exists (select 1 from admission.interviews i where i.track_id = ${TID("s.okey")}))),
  'parsed', (select count(*) from wpa), 'basis', (select count(*) from wba),
  'set', (select count(*) from _res s where s.t = 'set' and (s.oc <> 'in' or (s.id = 'schools' and exists (select 1 from admission.essay_schools e where e.updated_by = '${BY}'))
            or (s.id = 'sms_notice' and exists (select 1 from core.settings c where c.key = 'admission_sms_notice'))
            or exists (select 1 from ai.prompts p where p.created_by = '${BY}' and p.key = (select k from (values ${Object.entries(PROMPT_MAP).map(([o, n]) => `('${o}', '${n}')`).join(", ")}) m(o, k) where m.o = s.id)))),
  'obj', (select count(*) from _res s where s.t = 'obj' and (s.oc <> 'in' or exists (select 1 from admission.materials m where m.legacy_key = '${REF.mat}' || s.id))),
  'fp_ps', (select ${FP(L_PS("j"), "j->>'id'")} from wps), 'fp_fb', (select ${FP(L_FB("j"), "j->>'id'")} from wfb), 'fp_ai', (select ${FP(L_AI("j"), "j->>'id'")} from wai),
  'fp_ann', (select ${FP(L_ANN("j"), "j->>'id'")} from wan), 'fp_parsed', (select ${FP(L_PARSED("j"), "j->>'id'")} from wpa),
  'fp_basis', (select ${FP(L_BASIS("j"), "j->>'id'")} from wba), 'fp_ivn', (select ${FP(L_IVN("j"), "j->>'id'")} from wiv))`;

/** 미리 보기(쓰지 않음) */
const plan = String.raw`with st as (${MATCH}), lk as (${LK}), res as (${RES("st", "lk")} union all ${RES_FREE}),
  st2 as (select s.*, (select t.id from people.student_tracks t where t.student_id = s.sid and t.track = 'sci' and t.school_year = s.yr) as tid from st s),
  pv as (${PV("st2")}), cu as (${CU("st2", "res", "pv")})
select jsonb_build_object(
  'catchup', ${CU_SUMMARY("cu")}, 'old_gone', ${OLD_GONE}, 'removed_essay_schools', ${ESSAY_REMOVED_LIST(WS, ROWS("set"))},
  'students', (select jsonb_object_agg(act, n) from (select act, count(*) as n from st group by 1) q),
  'school_years', coalesce((select d->'opts'->'school_years' from _in), '"모두(미리 보기만 — 넣기는 --school-years 가 꼭 있어야 함)"'::jsonb),
  'by_year', (select jsonb_object_agg(coalesce(yr::text, '-'), n) from (select yr, count(*) as n from st group by 1) q),
  'tracks_done', (select count(*) from st where act in ${IN_ACTS} and ((x->>'hidden')::boolean or make_timestamptz(yr, 3, 1, 0, 0, 0, 'Asia/Seoul') <= now())),
  'hidden_in_student_list', (select count(*) from st where act = 'new' and (x->>'hidden')::boolean),
  'value_changed', coalesce((select jsonb_object_agg(c, n) from (select c, count(*) as n from st, jsonb_array_elements_text(${CHANGED}) c where act in ${IN_ACTS} group by 1) q), '{}'::jsonb),
  'long_fields', coalesce((select jsonb_object_agg(c, n) from (select c, count(*) as n from st, jsonb_array_elements_text(x->'long_fields') c where act = 'review_long' group by 1) q), '{}'::jsonb),
  'rows', (select jsonb_object_agg(t, o) from (select t, jsonb_object_agg(oc, n) as o from (select t, oc, count(*) as n from res group by 1, 2) a group by 1) b),
  'already', jsonb_build_object('ps', (select count(*) from ${LEG("ps", REF.ps, "admission.essays")} l), 'ai', (select count(*) from ${LEG("ai", REF.ai, "admission.ai_results")} l),
    'basis', (select count(*) from ${LEG("basis", REF.basis, "admission.diagnoses")} l)),
  'links', jsonb_build_object('ok', (select count(*) from st where act in ${IN_ACTS} and (x->>'link_ok')::boolean),
    'bad_shape', (select count(*) from st where act in ${IN_ACTS} and x->>'link' <> '' and not (x->>'link_ok')::boolean),
    'empty', (select count(*) from st where act in ${IN_ACTS} and x->>'link' = '')),
  'record_pdf', jsonb_build_object('linked', (select count(*) from st where act in ${IN_ACTS} and x->>'rpath' is not null),
    'purged', (select count(*) from st where act in ${IN_ACTS} and ${PURGED(`'${REF.rec}' || okey`)}),
    'not_in_old_store', (select count(*) from st where act in ${IN_ACTS} and x->>'rpath' is not null and not (x->>'robj')::boolean),
    'link_elsewhere', (select count(*) from st where act in ${IN_ACTS} and coalesce(x->>'rlink', '') <> '' and x->>'rpath' is null),
    'bytes', (select coalesce(sum((x->>'rsize')::bigint), 0) from st where act in ${IN_ACTS})),
  -- 겹침(dup)에서 진 옛 예상질문의 학생 답 가운데 이긴 줄에 없는 제목 수(학생·종류·제목마다). 예전에 옮겼으면 W-HUB 에 남아 있다(지우지 않음) —
  --   sci_compare notes '겹침에서 진 옛 줄의 학생 답' 수는 이 수와 같거나 작아야 한다(재검수 낮음 2)
  'iq_dup_answers', (select count(*) from (
      select r.okey, a->>'kind', a->>'title' from res r join ${ROWS_ANY(["iq"])} q on q.x->>'id' = r.id, jsonb_array_elements(coalesce(q.x->'answers', '[]')) a where r.t = 'iq' and r.oc = 'dup'
      except select r.okey, a->>'kind', a->>'title' from res r join ${ROWS_ANY(["iq"])} q on q.x->>'id' = r.id, jsonb_array_elements(coalesce(q.x->'answers', '[]')) a where r.t = 'iq' and r.oc = 'in') z),
  'broken', jsonb_build_object('iq_questions', (select count(*) from ${ROWS("iq")} q where (x->>'ps_bad')::boolean or (x->>'rec_bad')::boolean),
    'iq_answers', (select count(*) from ${ROWS("iq")} q where (x->>'ans_bad')::boolean), 'iq_answer_too_long', (select coalesce(sum((x->>'ans_long')::int), 0) from ${ROWS("iq")} q), 'iq_answer_no_question', (select coalesce(sum((x->>'ans_orphan')::int), 0) from ${ROWS("iq")} q),
    'basis_total', (select count(*) from ${ROWS("basis")} q where (x->>'total_bad')::boolean), 'basis_details', (select count(*) from ${ROWS("basis")} q where (x->>'details_bad')::boolean),
    'schools', (select coalesce(sum((x->>'schools_bad')::int), 0) from ${ROWS("set")} q where x->>'id' = 'schools'),
    'lock_column_missing', (select count(*) from ${ROWS("student")} q where not (x->>'lock_col')::boolean)),
  'gifted', jsonb_build_object('by_value', (select jsonb_object_agg(v, n) from (select coalesce(nullif(x->>'gifted', ''), '(빈 값)') as v, count(*) as n from ${ROWS("student")} q group by 1) g),
    'to_final', (select coalesce(jsonb_object_agg(v, n), '{}') from (select x->>'gifted' as v, count(*) as n from ${ROWS("student")} q where x->>'gifted' in ('합', '불') group by 1) g),
    'to_empty', (select count(*) from ${ROWS("student")} q where x->>'gifted' is not null and x->>'gifted' not in ('합', '불') and not ${GBAD}),
    'bad', (select count(*) from ${ROWS("student")} q where ${GBAD}),
    'mode', coalesce(to_jsonb((select d->'opts'->>'gifted' from _in)), '"정하지 않음 — 넣기는 --gifted=column(영재학교 칸으로 옮김)|skip(옮기지 않음)이 꼭 있어야 함"'::jsonb),
    'map', '합·불 → 영재학교 최종(to_final), 대기(옛 칸 기본값)·"-"·빈 값 → 영재학교 칸 모두 빈 값(to_empty), 그 밖은 넣지 않고 목록 gifted_bad(bad). 영재학교 1차·2차·지원학교는 빈 값, 과학고 칸은 지금 규칙 그대로(column 일 때만)'),
  'match', ${MATCH_PLAN("st")},
  'gifted_people_profile', (select jsonb_build_object('fill', count(*) filter (where g.cur = '' and g.rg <> '' and not g.pfill and g.cb <> '${BY}' and g.ub <> '${BY}'
      and g.tid not in (select tid from ${GFILLED} f)), 'kept', count(*) filter (where g.rg <> '' and g.cur <> '' and g.cur <> g.rg))
    from (select p.track_id as tid, p.gifted_final as cur, p.created_by as cb, p.updated_by as ub, ${PFILL_COND("p")} as pfill, case when ${GIFTED_COL} then ${RG.replace(/x->>/g, "s.x->>")} else '' end as rg
      from st s join people.student_tracks t on t.student_id = s.sid and t.track = 'sci' and t.school_year = s.yr join admission.profiles p on p.track_id = t.id
      where s.act in ${IN_ACTS}) g),
  'score_ai', jsonb_build_object('missing_mark', (select count(*) from ${ROWS("basis")} q where (x->>'missing')::boolean),
    'differs', (select count(*) from ${ROWS("basis")} q where (x->>'score_differs')::boolean),
    'without_basis', (select count(*) from ${ROWS("student")} q where (x->>'score_no_basis')::boolean)),
  'basis_target_differs', (select count(*) from ${ROWS("basis")} q where (x->>'target_differs')::boolean),
  'review', coalesce((select jsonb_agg(v order by v->>'kind', v->>'reason', v->>'old_id') from (
      select jsonb_strip_nulls(jsonb_build_object('kind', 'student', 'old_id', okey, 'reason', act, 'same_name', nc, 'same_name_old', on_,
        'fields', case when act = 'review_long' then x->'long_fields' end)) as v from st where act like 'review%'
      union all select jsonb_build_object('kind', 'student', 'old_id', s.okey, 'reason', 'gifted_kept') from st s join people.student_tracks t on t.student_id = s.sid and t.track = 'sci'
        and t.school_year = s.yr join admission.profiles p on p.track_id = t.id where s.act in ${IN_ACTS} and ${GIFTED_COL} and ${RG.replace(/x->>/g, "s.x->>")} <> ''
        and p.gifted_final <> '' and p.gifted_final <> ${RG.replace(/x->>/g, "s.x->>")}
      union all select jsonb_build_object('kind', 'student', 'old_id', okey, 'reason', 'gifted_bad') from st where act in ${IN_ACTS} and ${GIFTED_COL} and ${GBAD}
      union all select jsonb_build_object('kind', 'student', 'old_id', okey, 'reason', 'value_changed', 'fields', ${CHANGED}) from st
        where act in ${IN_ACTS} and jsonb_array_length(${CHANGED}) > 0
      union all select jsonb_build_object('kind', 'iq', 'old_id', x->>'id', 'reason', 'answer_too_long', 'n', (x->>'ans_long')::int) from ${ROWS("iq")} q where (x->>'ans_long')::int > 0
      union all select jsonb_build_object('kind', 'set', 'old_id', 'schools', 'reason', 'school_bad', 'n', (x->>'schools_bad')::int) from ${ROWS("set")} q where x->>'id' = 'schools' and (x->>'schools_bad')::int > 0
      union all select jsonb_build_object('kind', 'link', 'old_id', okey, 'reason', 'link_bad_shape') from st where act in ${IN_ACTS} and x->>'link' <> '' and not (x->>'link_ok')::boolean
      union all select jsonb_build_object('kind', 'basis', 'old_id', x->>'id', 'reason', 'score_ai_differs') from ${ROWS("basis")} q where (x->>'score_differs')::boolean
      union all select jsonb_build_object('kind', 'basis', 'old_id', x->>'id', 'reason', 'target_differs') from ${ROWS("basis")} q where (x->>'target_differs')::boolean
      union all select jsonb_build_object('kind', 'student', 'old_id', x->>'id', 'reason', 'score_without_basis') from ${ROWS("student")} q where (x->>'score_no_basis')::boolean
      union all select jsonb_build_object('kind', t, 'old_id', id, 'reason', oc) from res where oc not in ('in', 'ref', 'not_moved', 'empty', 'skip_range') and oc not like 'review%') q), '[]'::jsonb),
  'review_how', '옛 번호(old_id)·칸 이름만 — gifted_bad 학생은 옛 영재학교 결과가 합·불·대기·"-"·빈 값 밖이라 영재학교 칸에 넣지 않음(원본에서 확인한 뒤 화면에서 고름). gifted_kept 학생은 W-HUB 입시 칸에 사람이 이미 다른 영재학교 최종을 넣어 덮지 않음(옛 값과 W-HUB 값을 원장님이 비교해 정함, 개수는 gifted_people_profile.kept). review_long 학생은 W-HUB 칸 길이를 넘는 칸(fields)이 있어 넣지 않음(자르지 않음 — 원본을 줄이거나 총괄에 물음). value_changed 학생은 합불·자소서 상태가 W-HUB 값 밖이라 바꿔 넣음(fields). answer_too_long·school_bad·too_long 은 길이를 넘어 넣지 않은 줄. hidden_in_student_list = 옛 숨김이라 입시 등록 줄은 끝내지만 [학생] 목록에는 사용 중으로 들어가는 새 학생 수. 학생은 원본에서 이 번호로 찾아 확인한 뒤 W-HUB [학생]에서 정리하거나 원장님께 같은 사람인지 여쭌 뒤 다시 미리 보기. link_bad_shape 학생은 새 링크를 보냄. 그 밖(자소서 등 줄)은 까닭(orphan=학생 없음·bad_*=모양·no_time=시각 없음)대로 원본을 확인. 설정 dup_older=같은 키의 오래된 줄(옮기지 않음)·dup_tie=같은 키의 가장 늦은 시각이 같아 옮기지 않음(원본에서 고를 줄을 정함). 채점 score_ai_differs·target_differs·학생 score_without_basis 는 알림(채점은 그대로 옮김)'
) as plan`;

const report = String.raw`select jsonb_build_object(
  'students', (select jsonb_object_agg(act, n) from (select act, count(*) as n from _st group by 1) q),
  'students_new', (select count(*) from people.students where created_by = '${BY}'), 'tracks_new', (select count(*) from people.student_tracks where created_by = '${BY}'),
  'tracks_done', (select count(*) from people.student_tracks where created_by = '${BY}' and status = 'done'), 'profiles_filled', (select count(*) from _pfill),
  'rows', (select jsonb_object_agg(t, o) from (select t, jsonb_object_agg(oc, n) as o from (select t, oc, count(*) as n from _res group by 1, 2) a group by 1) b),
  'essays', (select count(*) from admission.essays where legacy_key like '${REF.ps}%'), 'record_files', (select count(*) from admission.record_files where legacy_key like '${REF.rec}%'),
  'diags', (select count(*) from admission.diagnoses where legacy_key like '${REF.basis}%'), 'interviews', (select count(*) from admission.interviews where created_by = '${BY}'),
  'answers', (select count(*) from admission.interview_answers a join admission.interviews i on i.track_id = a.track_id and i.kind = a.kind and i.basis = a.basis and i.created_by = '${BY}'),
  'schools', (select count(*) from admission.essay_schools where updated_by = '${BY}'), 'materials', (select count(*) from admission.materials where legacy_key like '${REF.mat}%'),
  'access_rows', (select count(*) from people.student_access where created_by = '${BY}'),
  'gifted', (select d->'opts'->>'gifted' from _in),
  'gifted_moved', (select count(*) from _st s join admission.profiles p on p.track_id = s.tid where s.act in ${IN_ACTS} and p.gifted_final <> '' and ${GIFTED_COL}),
  'gifted_not_moved', (select count(*) from _st s where s.act in ${IN_ACTS} and s.x->>'gifted' in ('합', '불') and not ${GIFTED_COL}),
  'gifted_bad', (select count(*) from _st s where s.act in ${IN_ACTS} and ${GIFTED_COL} and (s.x->>'gifted_bad')::boolean),
  'gifted_filled_existing', (select coalesce(jsonb_object_agg(track_id::text, rg), '{}') from _gfill),
  'gifted_kept_people', (select count(*) from _gkept),
  'school_filled', ${FILL_REPORT},
  'sms_value', (select to_jsonb(x->>'value') from ${INROWS("set")} r where r.x->>'key' = 'sms_notice' and exists (select 1 from _res s where s.t = 'set' and s.id = 'sms_notice' and s.oc = 'in')),
  'diag_advice_md5', ${ADV_REPORT(REF.basis, "basis")},
  'iv_annotations', (select count(*) from admission.interview_annotations where legacy_key like '${REF.ivn}%'),
  'catchup', ${CU_SUMMARY("_cu")}, 'old_gone', ${OLD_GONE})`;

/**
 * 지문 줄 m 이 가리키는 W-HUB 값의 지금 지문(없으면 null) — 되돌리기가 자기가 지운 줄의 지문만 지우게(공통 UNDO_STATE, 검수 #73 1번).
 *   입시 칸(pf)은 따라잡기 cfp 와 같은 식(되돌리기가 비운 칸은 지문을 그 값으로 → 다시 넣으면 '고침'). 그 밖은 줄이 있는지만(값은 되돌리기가 바꾸지 않음).
 */
const PF_CUR = String.raw`(select md5(case split_part(m.key, ':', 3) ${PF_FIELDS.map(([n, , c]) => `when '${n}' then ${c.replace("TS_P", String.raw`coalesce(to_char(p.essay_locked_at at time zone 'UTC', 'YYYYMMDDHH24MISSUS'), '-')`).replace(/v\.tid/g, "p.track_id")}`).join(" ")} end)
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
    and md5(a.question_title) = split_part(m.key, ':', 4)`)} end`;

/** 되돌리기: 이 프로그램이 넣은 줄만. 사람이 고친 줄·사람이 이어 쓴 줄은 남기고 '사람이 고쳐서 남김'으로 */
export const UNDO = String.raw`
-- 따라잡기 지문: 되돌리기 전 W-HUB 값(끝에서 견주어 자기가 지운 줄의 지문만 지움)
${UNDO_STATE_PRE("sci", CUR)}
${UNDO_DIAGS("sci", REF.basis, "diag_advice_md5")}
-- 학교 채우기(--fill-school)로 채운 학교: 그대로면 빈칸으로
${UNDO_FILL("sci", BY)}
-- 사람이 만든 입시 칸에 채운 영재학교 최종: 넣은 값 그대로면 빈 값으로(ver 올림)
create temp table _ugf on commit drop as select p.track_id from admission.profiles p join ${GFILLED} g on g.tid = p.track_id where p.gifted_final = g.v;
update admission.profiles p set gifted_final = '', ver = p.ver + 1, updated_at = now() where p.track_id in (select track_id from _ugf);
insert into core.migration_runs (source, target, result, detail, run_by)
  select '되돌리기(sci) — 사람이 만든 입시 칸에서 비운 영재학교 최종', 'admission.profiles.gifted_final', '',
    jsonb_build_object('job', 'sci', 'undo', true, 'report', jsonb_build_object('gifted_undone', (select jsonb_object_agg(track_id::text, true) from _ugf))), '${BY} undo'
  where exists (select 1 from _ugf);
-- 학생 답: 손대지 않은 것(시각 = 질문을 만든 시각)만. 예상질문: 남은 답이 없고 다시 만들지 않았을 때(created_by 그대로)
create temp table _ua on commit drop as select a.id, (a.updated_at = i.created_at) as clean from admission.interview_answers a
  join admission.interviews i on i.track_id = a.track_id and i.kind = a.kind and i.basis = a.basis and i.created_by = '${BY}';
delete from admission.interview_answers where id in (select id from _ua where clean);
create temp table _ui on commit drop as select i.id, not exists (select 1 from admission.interview_answers a where a.track_id = i.track_id and a.kind = i.kind and a.basis = i.basis) as clean
  from admission.interviews i where i.created_by = '${BY}';
delete from admission.interviews where id in (select id from _ui where clean);
-- 자소서 이력: 그 등록 줄에 사람이 이어 저장한 글이 없을 때만(있으면 이력이 끊기지 않게 모두 남김)
create temp table _ues on commit drop as select e.id, not exists (select 1 from admission.essays h where h.track_id = e.track_id and h.legacy_key is null) as clean
  from admission.essays e where e.legacy_key like '${REF.ps}%';
delete from admission.essays where id in (select id from _ues where clean);
-- 피드백: 고친 사람이 옮기기인 것만(넣은 값 또는 따라잡기로 고친 값). 사람이 고치면 고친 사람으로 바뀌어 지우지 않음
create temp table _ufb on commit drop as select f.id, true as clean from admission.essay_feedback f where f.updated_by = '${BY}';
delete from admission.essay_feedback where id in (select id from _ufb where clean);
create temp table _uai on commit drop as select id from admission.ai_results where legacy_key like '${REF.ai}%';
delete from admission.ai_results where id in (select id from _uai);
create temp table _uan on commit drop as select id, (updated_at = created_at and created_by = '${BY}') as clean from admission.annotations where legacy_key like '${REF.ann}%';
delete from admission.annotations where id in (select id from _uan where clean);
-- 예상질문 답 첨삭: 고친 사람이 옮기기 그대로인 줄만(화면에서 고친 줄은 남김)
create temp table _uiv on commit drop as select id, (updated_by = '${BY}') as clean from admission.interview_annotations where legacy_key like '${REF.ivn}%';
delete from admission.interview_annotations where id in (select id from _uiv where clean);
-- 생기부 파일: 숨기지 않았고 다시 글자로 바꾸지 않았고(sha256 빈 값) 남은 진단이 가리키지 않을 때만. 입학요강·기출: 숨기지 않았을 때만
create temp table _urf on commit drop as select r.id, (r.status = 'active' and r.sha256 = '' and not exists (select 1 from admission.diagnoses g where g.record_file_id = r.id)) as clean
  from admission.record_files r where r.legacy_key like '${REF.rec}%';
delete from admission.record_files where id in (select id from _urf where clean);
create temp table _umt on commit drop as select id, (status = 'active') as clean from admission.materials where legacy_key like '${REF.mat}%';
delete from admission.materials where id in (select id from _umt where clean);
-- 문항 설정: 고친 적 없는 학교만(ver 1). 문자 문구: 넣은 값 그대로일 때만. 지시문: 그 키에 사람이 새 판을 넣지 않았을 때만
create temp table _usc on commit drop as select id, (ver = 1) as clean from admission.essay_schools where updated_by = '${BY}';
delete from admission.essay_schools where id in (select id from _usc where clean);
create temp table _usm on commit drop as select (select detail->'report'->'sms_value' from core.migration_runs where detail->>'job' = 'sci' and result = 'ok'
  and jsonb_typeof(detail->'report'->'sms_value') = 'string' order by id desc limit 1) as v;
select count(*) into v_n from core.settings s, _usm u where s.key = 'admission_sms_notice' and u.v is not null and s.value = u.v;
delete from core.settings s using _usm u where s.key = 'admission_sms_notice' and u.v is not null and s.value = u.v;
create temp table _up on commit drop as select p.id, not exists (select 1 from ai.prompts q where q.workspace_id = p.workspace_id and q.area = p.area and q.key = p.key
  and q.created_by <> '${BY}') as clean from ai.prompts p where p.created_by = '${BY}';
delete from ai.prompts where id in (select id from _up where clean);
-- 지원 학교
delete from admission.targets where created_by = '${BY}' and track_id not in (select track_id from admission.essays);
-- 남은 것이 하나라도 있는 학생(_keep)은 학생·등록 줄·입시 칸·별칭을 모두 남긴다(공통 KEEP_STUDENTS — 6-7 과 같은 원칙)
${KEEP_STUDENTS({ by: BY, source: "sci", legacy: "sci.", profileOurs: `x.updated_by = '${BY}' and x.created_by in ('${BY}', '${RECORD_BY}')` })}
-- 옛 링크 줄(이 프로그램이 만든 것): 남기는 학생의 줄은 지우지 않음. 사람이 손대 만료된 줄([새 링크 만들기]·끝냄으로 막힘)도 남김 — 막힌 표시가 사라져
--   닫혀 있던 옛 링크가 다시 열리지 않게. 지우는 것은 남기지 않는 학생의 아직 살아 있는 줄뿐(그 학생의 'sci' 별칭도 아래에서 지워져 옛 링크는 닫힘)
create temp table _uac on commit drop as select id, (student_id not in (select sid from _keep) and expires_at > now()) as clean
  from people.student_access where created_by = '${BY}';
delete from people.student_access where id in (select id from _uac where clean);
-- 입시 칸: 만들고 아무도 고치지 않은 것은 지움, 6-7 이 만든 칸을 채운 것은 처음 값으로 되돌림(그 뒤 아무도 고치지 않았을 때). 둘 다 남기는 학생은 빼고(그대로 둠)
create temp table _upr on commit drop as select p.track_id, (p.updated_by = '${BY}') as clean, p.created_by = '${RECORD_BY}' as filled,
    (select t.student_id from people.student_tracks t where t.id = p.track_id) in (select sid from _keep) as kept
  from admission.profiles p where p.created_by = '${BY}' or (p.created_by = '${RECORD_BY}' and p.updated_by = '${BY}');
delete from admission.profiles where track_id in (select track_id from _upr where clean and not filled and not kept);
update admission.profiles p set is_reference = false, math_teacher = '', science_teacher = '', result_1st = '', result_2nd = '', result_final = '', gifted_school = '', gifted_1st = '', gifted_2nd = '', gifted_final = '', essay_status = '작성전',
    student_memo = '', essay_teacher_lock = false, essay_lock_note = '', essay_locked_at = null, updated_by = '${RECORD_BY}', updated_at = now()
  where track_id in (select track_id from _upr where clean and filled and not kept);
-- 등록 줄: 만들고 고친 적 없고 다른 표가 가리키지 않을 때만
create temp table _ut on commit drop as select t.id from people.student_tracks t where t.created_by = '${BY}' and t.ver = 1 and t.updated_by = '${BY}'
  and t.student_id not in (select sid from _keep);
select count(*) into v_m from people.student_tracks where created_by = '${BY}';
for v_rec in select c.conrelid::regclass::text as tbl, a.attname as col
             from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
             where c.contype = 'f' and c.confrelid = 'people.student_tracks'::regclass and cardinality(c.conkey) = 1 loop
  execute format('delete from _ut u where exists (select 1 from %s x where x.%I = u.id)', v_rec.tbl, v_rec.col);
end loop;
delete from people.student_tracks where id in (select id from _ut);
-- 별칭('sci'): 이 프로그램이 넣고 남은 줄(등록 줄·자소서·생기부)이 없는 학생만. 학생: 만들고 고친 적 없고 어떤 표도 가리키지 않을 때만
delete from people.student_aliases al where al.source = 'sci' and al.student_id not in (select sid from _keep)
  and not exists (select 1 from people.student_tracks t where t.student_id = al.student_id and t.created_by = '${BY}')
  and not exists (select 1 from admission.record_files r where r.student_id = al.student_id and r.legacy_key like '${REF.rec}%')
  and not exists (select 1 from admission.essays e join people.student_tracks t on t.id = e.track_id where t.student_id = al.student_id and e.legacy_key like '${REF.ps}%');
create temp table _ust on commit drop as select p.id from people.students p where p.workspace_id = '${WS}' and p.created_by = '${BY}' and p.ver = 1;
for v_rec in select c.conrelid::regclass::text as tbl, a.attname as col
             from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
             where c.contype = 'f' and c.confrelid = 'people.students'::regclass and cardinality(c.conkey) = 1 loop
  execute format('delete from _ust u where exists (select 1 from %s x where x.%I = u.id)', v_rec.tbl, v_rec.col);
end loop;
delete from people.students where id in (select id from _ust);
-- 따라잡기 지문: 되돌리기가 지운 줄의 지문만 지우고, 비운 입시 칸은 지문을 지금 값으로. 사람이 지운 줄·남긴 줄의 지문은 그대로(다시 넣어도 되살아나지 않음)
${UNDO_STATE("sci", CUR)}
insert into _undo select jsonb_build_object(
  'diags_removed', (select count(*) from _ud where clean), 'diags_kept_by_people', (select count(*) from _ud where not clean), ${UNDO_STATE_REPORT},
  'answers_removed', (select count(*) from _ua where clean), 'answers_kept_by_people', (select count(*) from _ua where not clean),
  'interviews_removed', (select count(*) from _ui where clean), 'interviews_kept', (select count(*) from _ui where not clean),
  'essays_removed', (select count(*) from _ues where clean), 'essays_kept_people_continued', (select count(*) from _ues where not clean),
  'feedback_removed', (select count(*) from _ufb where clean), 'feedback_kept_by_people', (select count(*) from _ufb where not clean),
  'ai_removed', (select count(*) from _uai), 'annotations_removed', (select count(*) from _uan where clean), 'annotations_kept_by_people', (select count(*) from _uan where not clean),
  'iv_annotations_removed', (select count(*) from _uiv where clean), 'iv_annotations_kept_by_people', (select count(*) from _uiv where not clean),
  'record_files_removed', (select count(*) from _urf where clean), 'record_files_kept', (select count(*) from _urf where not clean),
  'materials_removed', (select count(*) from _umt where clean), 'materials_kept_by_people', (select count(*) from _umt where not clean),
  'schools_removed', (select count(*) from _usc where clean), 'schools_kept_by_people', (select count(*) from _usc where not clean), 'sms_removed', v_n,
  'prompts_removed', (select count(*) from _up where clean), 'prompts_kept_by_people', (select count(*) from _up where not clean), 'access_rows_removed', (select count(*) from _uac where clean), 'access_rows_kept', (select count(*) from _uac where not clean),
  'profiles_removed', (select count(*) from _upr where clean and not filled and not kept), 'profiles_reset', (select count(*) from _upr where clean and filled and not kept),
  'profiles_kept', (select count(*) from _upr where not clean or kept), 'gifted_reset_people_profile', (select count(*) from _ugf), 'students_kept_whole', (select count(distinct sid) from _keep),
  'tracks_removed', (select count(*) from _ut), 'tracks_kept', v_m - (select count(*) from _ut),
  'students_removed', (select count(*) from _ust), 'students_kept', (select count(*) from people.students where created_by = '${BY}'));`;

const job: Job = {
  id: "sci",
  source: "옛 DB(과학고·외고) science · 과학고(students·personal_statements·teacher_feedbacks·ai_feedback_history·ps_annotations·iv_annotations·interview_practice·parsed_records·record_basis·settings·저장소 목록)",
  target: "people.students/aliases/tracks/access · admission.profiles/targets/essays/essay_feedback/ai_results/annotations/interview_annotations/interviews/answers/record_files/diagnoses/materials/essay_schools · ai.prompts · core.settings",
  extract,
  load,
  plpgsql: true,
  checkTarget,
  plan,
  report,
  undo: UNDO,
  liveConfirm: LIVE_OK,
  derive: deriveSci,
};
export default job;
