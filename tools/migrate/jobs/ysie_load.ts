// 외고·국제고 옮기기(7-C) — 넣기(plpgsql 한 덩어리, 한 트랜잭션). 과학고 넣기(jobs/sci.ts load)와 같은 순서·같은 규칙:
//   센터 옛 이름 더하기(--center-alias 를 준 때만, ysie_center) → 학생(맞추기·새 학생·별칭·등록 줄 'foreign'·입시 칸·지원학교) → 따라잡기 판단 → 자소서 이력 → 피드백 → AI 결과·첨삭·답 첨삭 → 예상질문·답 →
//   생기부 파일·채점 결과(160점 칸 total·tb_string·alert) → 학교별 문항·문자 문구(작업공간 B 키)·지시문(작업공간 B) → 입학요강 파일 줄 → 새 표 7개(ysie_extra) → 옛 링크 essay 줄 → 지문 적기.
//   다시 돌려도 같은 결과(옛 번호 열쇠·'없을 때만'), 사람이 고친 줄은 덮지 않음(따라잡기 부딪힘).
import { DECIDE_BAD, FILL_SCHOOL, ROWS, SAVE_STATE } from "./admission_common.ts";
import { BY, PROMPT_MAP, REF, SMS_KEY_B, SRC, WS_B } from "./ysie_src.ts";
import { PURGED } from "../purged.ts";
import { ESSAY_REMOVED } from "../removed.ts";
import { CENTER_LOAD } from "./ysie_center.ts";
import { CU, IN_ACTS, IQ_KINDS, LK, MATCH, PV, RES, RES_FREE } from "./ysie_parts.ts";
import { CU_X, LOAD_X } from "./ysie_extra.ts";

export const TID = (okey: string) => String.raw`(select st_.tid from _st st_ where st_.okey = ${okey})`;
export const SID = (okey: string) => String.raw`(select st_.sid from _st st_ where st_.okey = ${okey})`;
/** 새 줄 번호(id)를 옛 사이트에서 보이던 순서로: 옛 시각, 그다음 옛 번호 */
const OLD_ORDER = (j: string) => String.raw`(${j}->>'at')::timestamptz, case when ${j}->>'id' ~ '^[0-9]{1,19}$' then lpad(${j}->>'id', 20, '0') else ${j}->>'id' end collate "C"`;
export const INROWS = (t: string) => String.raw`(select r.x, s.okey from ${ROWS(t)} r join _res s on s.t = '${t}' and s.id = r.x->>'id' and s.oc = 'in')`;
const PROMPT_VALUES = Object.entries(PROMPT_MAP).map(([o, n]) => `('${o}', '${n}')`).join(", ");

export const load = String.raw`
if (select d->'opts' ? 'school_years' from _in) is not true then
  raise exception '넣기는 옮길 입시 학년도(--school-years)가 꼭 있어야 합니다. 아무것도 넣지 않았습니다.';
end if;
${CENTER_LOAD}
create temp table _st on commit drop as ${MATCH};
if exists (select 1 from jsonb_each_text(${DECIDE_BAD("_st", IN_ACTS)}) e where e.value <> '0') then
  raise exception '사람이 정한 답(--decide)에 맞지 않는 것이 있습니다(까닭별 수 %). 아무것도 넣지 않았습니다.', ${DECIDE_BAD("_st", IN_ACTS)};
end if;
${FILL_SCHOOL("_st", BY)}
alter table _st add column tid bigint;
create temp table _lk on commit drop as ${LK};
create temp table _res on commit drop as ${RES("_st", "_lk")} union all ${RES_FREE};
analyze _st; analyze _res;
-- 1) 학생: 새 학생(작업공간 B) → 별칭('ysie' id:<옛 번호> · 옛 링크 9~15자) → 등록 줄(track 'foreign', 숨김이거나 3월 1일이 지나면 끝냄)
for v_rec in select okey, x, cen from _st where act = 'new' order by okey loop
  with ins as (
    -- 동명 번호: 같은 이름·센터·학교의 사용 중 학생이 이미 있을 때만(사람이 '다른 사람'이라고 정한 때) 다음 번호
    insert into people.students (workspace_id, name, name_no, center_id, school_name, student_phone, parent_phone, created_by, updated_by)
    values ('${WS_B}', v_rec.x->>'name', coalesce((select max(p.name_no) + 1 from people.students p where p.workspace_id = '${WS_B}' and p.status = 'active'
        and p.name = v_rec.x->>'name' and p.center_id = v_rec.cen and p.school_name = v_rec.x->>'school'), 0), v_rec.cen, v_rec.x->>'school', v_rec.x->>'phone', v_rec.x->>'parent', '${BY}', '${BY}') returning id)
  update _st set sid = (select id from ins) where okey = v_rec.okey;
end loop;
insert into people.student_aliases (student_id, source, source_key) select sid, '${SRC}', 'id:' || okey from _st where act in ('new', 'link') on conflict do nothing;
insert into people.student_aliases (student_id, source, source_key) select sid, '${SRC}', x->>'link' from _st where act in ${IN_ACTS} and (x->>'link_ok')::boolean on conflict do nothing;
insert into people.student_tracks (student_id, track, school_year, status, created_by, updated_by)
  select sid, 'foreign', yr, case when (x->>'hidden')::boolean or make_timestamptz(yr, 3, 1, 0, 0, 0, 'Asia/Seoul') <= now() then 'done' else 'active' end, '${BY}', '${BY}'
  from _st where act in ${IN_ACTS} on conflict do nothing;
update _st s set tid = t.id from people.student_tracks t where t.student_id = s.sid and t.track = 'foreign' and t.school_year = s.yr and s.act in ${IN_ACTS};
create temp table _pv on commit drop as ${PV("_st")};
-- 따라잡기 판단(넣기 전에 — 미리 보기와 같은 결과). 부딪힘·W-HUB 에서 지움 줄은 넣지도 고치지도 않고, 대조는 원본 값으로 센다
create temp table _cu on commit drop as ${CU("_st", "_res", "_pv")} union all ${CU_X("_st", "_res")};
analyze _cu; analyze _pv;
update _res s set oc = c.cls from _cu c where c.t = s.t and c.id = s.id and c.t in ('ps', 'fb', 'ai', 'ann', 'ivn', 'parsed', 'basis', 'ciq', 'cif', 'mid', 'mis', 'mss')
  and c.cls in ('conflict', 'gone_whub');
-- 입시 칸(없을 때만): 담당 선생님 한 칸·학급
insert into admission.profiles (track_id, is_reference, teacher_name, class_group, result_1st, result_2nd, result_final, essay_status, student_memo,
                                essay_teacher_lock, essay_lock_note, essay_locked_at, created_by, updated_by)
  select tid, ref, teacher, cls, r1, r2, rf, st, smemo, lock, note, locked_at, '${BY}', '${BY}' from _pv on conflict (track_id) do nothing;
-- 따라잡기: 사람이 손대지 않은 입시 칸을 옛 새 값으로(칸마다). 고친 사람은 그대로 두고 ver 를 올린다
create temp table _pfx on commit drop as select v.tid, array_agg(c.f) as fs from _cu c join _pv v on v.okey = c.okey
  where c.t = 'pf' and c.cls = 'fix' and c.f <> 'target' group by v.tid;
update admission.profiles p set is_reference = case when 'is_reference' = any (x.fs) then v.ref else p.is_reference end,
    teacher_name = case when 'teacher_name' = any (x.fs) then v.teacher else p.teacher_name end, class_group = case when 'class_group' = any (x.fs) then v.cls else p.class_group end,
    result_1st = case when 'result_1st' = any (x.fs) then v.r1 else p.result_1st end, result_2nd = case when 'result_2nd' = any (x.fs) then v.r2 else p.result_2nd end,
    result_final = case when 'result_final' = any (x.fs) then v.rf else p.result_final end,
    essay_status = case when 'essay_status' = any (x.fs) then v.st else p.essay_status end, student_memo = case when 'student_memo' = any (x.fs) then v.smemo else p.student_memo end,
    essay_teacher_lock = case when 'lock' = any (x.fs) then v.lock else p.essay_teacher_lock end, essay_lock_note = case when 'lock' = any (x.fs) then v.note else p.essay_lock_note end,
    essay_locked_at = case when 'lock' = any (x.fs) then v.locked_at else p.essay_locked_at end, ver = p.ver + 1, updated_at = now()
  from _pfx x join _pv v on v.tid = x.tid where p.track_id = x.tid;
-- 지원학교(한 곳): 넣음·고침이면 옮기기가 넣은 줄을 옛 값으로. 사람이 넣은 줄이 있으면 부딪힘
delete from admission.targets t using _cu c, _pv v where v.okey = c.okey and c.t = 'pf' and c.f = 'target' and c.cls in ('add', 'fix') and t.track_id = v.tid and t.created_by = '${BY}';
insert into admission.targets (track_id, school_name, created_by)
  select v.tid, v.target, '${BY}' from _cu c join _pv v on v.okey = c.okey where c.t = 'pf' and c.f = 'target' and c.cls in ('add', 'fix') and v.target <> '' order by v.okey collate "C" on conflict do nothing;
-- 2) 자소서 저장 이력: 시각·옛 번호 순서 그대로 한 줄씩. 고침 = 새 이력 줄(열쇠 '<옛 번호>@<차례>')
for v_rec in select r.x, r.okey, c.cls from ${INROWS("ps")} r join _cu c on c.t = 'ps' and c.id = r.x->>'id' and c.cls in ('add', 'fix')
             order by ${OLD_ORDER("r.x")} loop
  insert into admission.essays (track_id, school_name, question_label, content, writer, saved_by, saved_at, legacy_key)
  values (${TID("v_rec.okey")}, v_rec.x->>'v', v_rec.x->>'q', v_rec.x->>'content', v_rec.x->>'writer', '${BY}', (v_rec.x->>'at')::timestamptz, '${REF.ps}' || (v_rec.x->>'id')
    || case when v_rec.cls = 'fix' then '@' || (select coalesce(max(nullif(split_part(e.legacy_key, '@', 2), '')::int), 1) + 1 from admission.essays e
         where e.legacy_key = '${REF.ps}' || (v_rec.x->>'id') or e.legacy_key like '${REF.ps}' || (v_rec.x->>'id') || '@%') else '' end)
  on conflict (legacy_key) do nothing;
end loop;
-- 3) 피드백(없을 때만 — 사람이 쓴 것이 있으면 그대로)
insert into admission.essay_feedback (track_id, school_name, question_label, feedback, updated_at, updated_by)
  select ${TID("r.okey")}, r.x->>'v', r.x->>'q', r.x->>'feedback', (r.x->>'at')::timestamptz, '${BY}' from ${INROWS("fb")} r order by ${OLD_ORDER("r.x")} on conflict do nothing;
update admission.essay_feedback e set feedback = r.x->>'feedback', updated_at = (r.x->>'at')::timestamptz, ver = e.ver + 1
  from ${INROWS("fb")} r join _cu c on c.t = 'fb' and c.id = r.x->>'id' and c.cls = 'fix'
  where e.track_id = ${TID("r.okey")} and e.school_name = r.x->>'v' and e.question_label = r.x->>'q' and e.updated_by = '${BY}';
-- 4) AI 결과(체크리스트 JSON 글 그대로) · 첨삭 · 예상질문 답 첨삭(0-based 위치 그대로)
insert into admission.ai_results (track_id, kind, school_name, question_label, body, legacy_key, created_by, created_at)
  select ${TID("r.okey")}, r.x->>'kind', r.x->>'school', r.x->>'label', r.x->>'body', '${REF.ai}' || (r.x->>'id'), '${BY}', (r.x->>'at')::timestamptz
  from ${INROWS("ai")} r order by ${OLD_ORDER("r.x")} on conflict (legacy_key) do nothing;
update admission.ai_results e set kind = r.x->>'kind', school_name = r.x->>'school', question_label = r.x->>'label', body = r.x->>'body', created_at = (r.x->>'at')::timestamptz
  from ${INROWS("ai")} r join _cu c on c.t = 'ai' and c.id = r.x->>'id' and c.cls = 'fix' where e.legacy_key = '${REF.ai}' || (r.x->>'id');
insert into admission.annotations (track_id, school_name, question_label, quote, occurrence, color, memo, created_by_role, created_by, created_at, updated_at, legacy_key)
  select ${TID("r.okey")}, r.x->>'v', r.x->>'q', r.x->>'quote', (r.x->>'occ')::int, r.x->>'color', r.x->>'memo', r.x->>'by', '${BY}',
    coalesce((r.x->>'at')::timestamptz, now()), coalesce((r.x->>'at')::timestamptz, now()), '${REF.ann}' || (r.x->>'id')
  from ${INROWS("ann")} r order by ${OLD_ORDER("r.x")} on conflict (legacy_key) do nothing;
update admission.annotations e set school_name = r.x->>'v', question_label = r.x->>'q', quote = r.x->>'quote', occurrence = (r.x->>'occ')::int, color = r.x->>'color',
    memo = r.x->>'memo', created_by_role = r.x->>'by', updated_at = e.created_at
  from ${INROWS("ann")} r join _cu c on c.t = 'ann' and c.id = r.x->>'id' and c.cls = 'fix' where e.legacy_key = '${REF.ann}' || (r.x->>'id') and e.updated_at = e.created_at;
insert into admission.interview_annotations (workspace_id, track_id, kind, question_title, quote, occurrence, color, memo, created_by, updated_by, created_at, updated_at, legacy_key)
  select '${WS_B}', ${TID("r.okey")}, r.x->>'kind', r.x->>'title', r.x->>'quote', (r.x->>'occ')::int, r.x->>'color', r.x->>'memo', '${BY}', '${BY}',
    coalesce((r.x->>'at')::timestamptz, now()), coalesce((r.x->>'upd')::timestamptz, (r.x->>'at')::timestamptz, now()), '${REF.ivn}' || (r.x->>'id')
  from ${INROWS("ivn")} r order by ${OLD_ORDER("r.x")} on conflict (legacy_key) do nothing;
update admission.interview_annotations e set kind = r.x->>'kind', question_title = r.x->>'title', quote = r.x->>'quote', occurrence = (r.x->>'occ')::int, color = r.x->>'color',
    memo = r.x->>'memo', ver = e.ver + 1, updated_at = now()
  from ${INROWS("ivn")} r join _cu c on c.t = 'ivn' and c.id = r.x->>'id' and c.cls = 'fix' where e.legacy_key = '${REF.ivn}' || (r.x->>'id') and e.updated_by = '${BY}';
-- 5) 예상질문·학생 답(종류마다 없을 때만, 기준판은 옛 base_version 하나 — 비면 기본값)
insert into admission.interviews (track_id, kind, questions_json, base_version, created_by, created_at)
  select ${TID("r.okey")}, k.kind, r.x->k.col, coalesce(nullif(r.x->>k.base, ''), k.dflt), '${BY}', coalesce((r.x->>'at')::timestamptz, now())
  from ${INROWS("iq")} r, ${IQ_KINDS} where r.x->k.col <> 'null'::jsonb order by ${OLD_ORDER("r.x")}, k.kind on conflict (track_id, kind, basis) do nothing;
insert into admission.interview_answers (track_id, kind, question_title, answer, updated_at)
  select i.track_id, a->>'kind', a->>'title', a->>'answer', i.created_at
  from ${INROWS("iq")} r, jsonb_array_elements(r.x->'answers') with ordinality aa(a, an), admission.interviews i
  where i.track_id = ${TID("r.okey")} and i.kind = a->>'kind' and i.created_by = '${BY}' order by ${OLD_ORDER("r.x")}, aa.an on conflict do nothing;
update admission.interviews i set questions_json = r.x->k.col, base_version = coalesce(nullif(r.x->>k.base, ''), k.dflt)
  from ${INROWS("iq")} r cross join ${IQ_KINDS}, _cu c
  where c.t = 'iq' and c.id = r.x->>'id' and c.f = k.kind and c.cls = 'fix' and i.track_id = ${TID("r.okey")} and i.kind = k.kind and i.created_by = '${BY}';
update admission.interview_answers w set answer = a->>'answer', updated_at = i.created_at
  from ${INROWS("iq")} r cross join jsonb_array_elements(coalesce(r.x->'answers', '[]')) a, admission.interviews i, _cu c
  where i.track_id = ${TID("r.okey")} and i.kind = a->>'kind' and i.created_by = '${BY}' and w.track_id = i.track_id and w.kind = i.kind and w.question_title = a->>'title'
    and w.updated_at = i.created_at and c.t = 'ia' and c.cls = 'fix' and c.k = 'ia:' || r.okey || ':' || (a->>'kind') || ':' || md5(a->>'title');
-- 6) 생기부 파일(학생마다 한 줄: 옛 PDF 위치 + 가장 최근 글자) · 채점 결과(engine 'foreign', 160점 칸은 근거 JSON 으로 다시 계산한 값 — E-21,
--    성적 누락 missing_terms 도 근거 JSON 으로 새 AI 채점과 같은 함수로 다시 구한 값 — 근거가 없으면 옛 보고서 경고 글, ysie_derive.ts basisOf)
insert into admission.record_files (student_id, stage, storage_bucket, storage_path, file_name, file_size, parsed_text, parsed_at, legacy_key, uploaded_by, uploaded_at)
  select s.sid, 'ALL', 'records', case when s.x->>'rpath' is not null then s.sid::text || '/legacy-ysie-' || s.okey || '.pdf' end,
    coalesce(regexp_replace(s.x->>'rpath', '^.*/', ''), ''), (s.x->>'rsize')::bigint, p.x->>'content', case when p.x->>'content' is not null then now() end,
    '${REF.rec}' || s.okey, '${BY}', coalesce((s.x->>'rat')::timestamptz, now())
  from _st s left join ${INROWS("parsed")} p on p.okey = s.okey
  where s.act in ${IN_ACTS} and (s.x->>'rpath' is not null or p.x->>'content' is not null) and not ${PURGED(`'${REF.rec}' || s.okey`)}
  order by (s.x->>'rat')::timestamptz, s.okey collate "C" on conflict (legacy_key) do nothing;
insert into admission.diagnoses (student_id, record_file_id, engine, stage, total, tb_string, alert, missing_terms, extracted_json, report_md, legacy_key, created_by, created_at)
  select ${SID("r.okey")}, (select f.id from admission.record_files f where f.legacy_key = '${REF.rec}' || r.okey), 'foreign', 'ALL',
    (r.x->>'total')::numeric, coalesce(r.x->>'tb_string', ''), coalesce((r.x->>'alert')::boolean, false), coalesce((r.x->>'missing')::boolean, false), coalesce(r.x->'details', '{}'),
    r.x->>'report', '${REF.basis}' || (r.x->>'id'), '${BY}', coalesce((r.x->>'at')::timestamptz, now())
  from ${INROWS("basis")} r order by ${OLD_ORDER("r.x")} on conflict (legacy_key) do nothing;
update admission.record_files e set parsed_text = r.x->>'content', parsed_at = case when r.x->>'content' is not null then now() end
  from ${INROWS("parsed")} r join _cu c on c.t = 'parsed' and c.id = r.x->>'id' and c.cls = 'fix' where e.legacy_key = '${REF.rec}' || r.okey and e.sha256 = '';
update admission.diagnoses e set total = (r.x->>'total')::numeric, tb_string = coalesce(r.x->>'tb_string', ''), alert = coalesce((r.x->>'alert')::boolean, false),
    missing_terms = coalesce((r.x->>'missing')::boolean, false),
    extracted_json = coalesce(r.x->'details', '{}'), report_md = r.x->>'report'
  from ${INROWS("basis")} r join _cu c on c.t = 'basis' and c.id = r.x->>'id' and c.cls = 'fix' where e.legacy_key = '${REF.basis}' || (r.x->>'id') and e.advice_json is null;
-- 7) 학교별 문항 설정(작업공간 B, 같은 학교×학년도가 이미 있거나 화면에서 지웠으면 그 학교는 넣지 않음)
for v_rec in select s.value as sc, s.ordinality as n from ${INROWS("set")} q, jsonb_array_elements(q.x->'schools') with ordinality s where q.x->>'key' = 'schools' loop
  if not exists (select 1 from admission.essay_schools e where e.workspace_id = '${WS_B}' and e.school_name = v_rec.sc->>'name'
                 and coalesce(e.school_year, 0) = coalesce((v_rec.sc->>'year')::int, 0))
     and not ${ESSAY_REMOVED(WS_B, "v_rec.sc")} then
    with es as (insert into admission.essay_schools (workspace_id, school_name, school_year, include_spaces, sort, updated_by)
                values ('${WS_B}', v_rec.sc->>'name', (v_rec.sc->>'year')::int, (v_rec.sc->>'spaces')::boolean, v_rec.n, '${BY}') returning id),
         eq as (insert into admission.essay_questions (school_id, label, content, limit_chars, sort)
                select es.id, q->>'label', q->>'content', (q->>'limit')::int, qn from es, jsonb_array_elements(v_rec.sc->'questions') with ordinality qq(q, qn) returning id, label, school_id)
    insert into admission.essay_question_details (question_id, title, limit_chars, sort)
      select eq.id, dd.d->>'title', (dd.d->>'limit')::int, dd.dn from eq, jsonb_array_elements(v_rec.sc->'questions') q, jsonb_array_elements(q->'details') with ordinality dd(d, dn)
      where q->>'label' = eq.label;
  end if;
end loop;
update _res set oc = 'exists' where t = 'set' and id = 'schools' and oc = 'in' and not exists (select 1 from admission.essay_schools where updated_by = '${BY}');
-- 문자 문구: 작업공간 B 키(작업공간 A 키는 건드리지 않음) · 지시문: 작업공간 B, 없을 때만
insert into core.settings (key, value, updated_at) select '${SMS_KEY_B}', to_jsonb(x->>'value'), now() from ${INROWS("set")} r where r.x->>'key' = 'sms_notice'
  on conflict (key) do nothing;
insert into ai.prompts (workspace_id, area, key, version, content, note, created_by)
  select '${WS_B}', 'admission', m.k, 1, r.x->>'value', '옛 외고·국제고 지시문', '${BY}'
  from ${INROWS("set")} r join (values ${PROMPT_VALUES}) m(o, k) on m.o = r.x->>'key'
  where not exists (select 1 from ai.prompts p where p.workspace_id = '${WS_B}' and p.area = 'admission' and p.key = m.k) order by m.k;
update _res s set oc = 'exists' from ${ROWS("set")} q(x) where s.t = 'set' and s.oc = 'in' and s.id = q.x->>'id' and (
  (q.x->>'key' = 'sms_notice' and (select value from core.settings where key = '${SMS_KEY_B}') <> to_jsonb(q.x->>'value'))
  or (q.x->>'key' like 'prompt%' and not exists (select 1 from ai.prompts p where p.workspace_id = '${WS_B}' and p.created_by = '${BY}' and p.content = q.x->>'value')));
-- 입학요강 파일(작업공간 B, 종류 guide — 7-C-2). 줄만 넣고 파일 자체는 record_files_copy.ts --job=ysie 가 옮긴다(크기·지문 대조).
--   다시 돌리면 새 옛 파일만 더함(옛 번호 열쇠) · 사람이 W-HUB 에서 고친 이름·학교는 덮지 않음 · 옛 쪽에서 지워진 파일은 지우지 않고 old_gone.mat 로 셈
insert into admission.materials (workspace_id, kind, school_name, file_name, storage_bucket, storage_path, file_size, legacy_key, created_by, created_at)
  select '${WS_B}', 'guide', coalesce(r.x->>'school', ''), r.x->>'dname', 'materials', 'legacy-ysie-' || (r.x->>'id') || '.pdf', (r.x->>'size')::bigint,
    '${REF.mat}' || (r.x->>'id'), '${BY}', coalesce((r.x->>'at')::timestamptz, now())
  from ${INROWS("obj")} r order by ${OLD_ORDER("r.x")} on conflict (legacy_key) do nothing;
-- 8) 새 표 7개(공통과제·답·공통면접질문·학교 표시·모의면접 날짜·칸·학교)
${LOAD_X(TID, SID)}
-- 9) 옛 링크가 열리도록 essay 줄(관리 중·참고용 아님·essay 줄이 하나도 없는 학생만). 링크 값 = W-HUB admission_link.ts 와 같은 HMAC(열쇠는 core.settings)
insert into core.settings (key, value) values ('admission_link_key', to_jsonb(encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text || clock_timestamp()::text, 'UTF8')), 'hex')))
  on conflict (key) do nothing;
for v_rec in select distinct s.sid from _st s join people.student_aliases a on a.student_id = s.sid and a.source = '${SRC}' and a.source_key = s.x->>'link'
             where s.act in ${IN_ACTS} and (s.x->>'link_ok')::boolean
               and not exists (select 1 from people.student_access c where c.student_id = s.sid and c.purpose = 'essay') loop
  declare k bytea; ki bytea; ko bytea; tok text; y int; aid bigint;
  begin
    select max(t.school_year) into y from people.student_tracks t where t.student_id = v_rec.sid and t.track = 'foreign' and t.status = 'active';
    continue when y is null or exists (select 1 from people.student_tracks t join admission.profiles p on p.track_id = t.id
      where t.student_id = v_rec.sid and t.track = 'foreign' and t.status = 'active' and t.school_year = y and p.is_reference);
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
-- 따라잡기 지문 적기(새로 넣은 피드백은 넣은 뒤 줄 번호)
update _cu c set w = e.id from ${INROWS("fb")} r join admission.essay_feedback e on e.track_id = ${TID("r.okey")} and e.school_name = r.x->>'v' and e.question_label = r.x->>'q'
  where c.t = 'fb' and c.id = r.x->>'id' and c.w is null;
${SAVE_STATE(SRC, "_cu")}`;
