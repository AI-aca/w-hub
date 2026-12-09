-- 점검 프로그램(tools/live-check/admission.ts)이 만든 가상 학생만 지우기. 맨 아래 학생 번호 목록·점검 번호만 바꿔 한 번에 실행한다(--cleanup 이 채워 줌).
-- 돌리는 법(실서버는 원장님 승인 뒤): `supabase db query --linked --yes -f cleanup_<번호>.sql`(한 번에 — 총괄 12-09 확인, pg_temp 함수도 그대로 됨) 또는 SQL 편집기에 붙여 실행.
-- 하나라도 아래에 걸리면 아무것도 지우지 않고 멈춘다: 이름이 '가상시험<점검 번호>-'로 시작하지 않음 · 옛 사이트에서 옮겨 온 학생(별칭 있음) · 모의고사 응시 기록 있음.
-- 목록에 없는데 이름이 '가상시험<점검 번호>-'인 학생(점검 중 연결이 끊겨 번호를 못 받은 학생)은 지우지 않고 수만 알린다(unlisted_fake_students).
-- 지우는 것: 입시 자료(진단·생기부 파일 줄·자소서·피드백·AI 결과·첨삭·예상질문·답·지원학교·입시 칸)·입시 작업 줄·학생(등록 줄·학생 링크·수업 기록은 함께).
-- 남기는 것: 감사 기록(core.audit_log — 누가 언제 시험했는지). 보관함 파일은 SQL 로 지우지 않는다 — --cleanup 이 만든 cleanup_<번호>_storage.txt 의 명령으로 지운다.
create or replace function pg_temp.del_fake_students(v_ids uuid[], v_run text) returns jsonb language plpgsql as $$
declare
  v_tracks bigint[]; v_files bigint[]; v_diags bigint[]; v_jobs uuid[]; v_paths text[]; v_bad int; v_unlisted int;
begin
  if coalesce(cardinality(v_ids), 0) = 0 then raise exception '지울 학생 번호가 없습니다.'; end if;
  if coalesce(v_run, '') !~ '^[0-9A-Za-z]{1,20}$' then raise exception '점검 번호가 없거나 모양이 다릅니다. 아무것도 지우지 않았습니다.'; end if;
  select count(*) into v_bad from unnest(v_ids) x where not exists (select 1 from people.students s where s.id = x and s.name like '가상시험' || v_run || '-%');
  if v_bad > 0 then raise exception '가상시험 학생이 아닌 번호가 %개 있습니다. 아무것도 지우지 않았습니다.', v_bad; end if;
  if exists (select 1 from people.student_aliases where student_id = any (v_ids)) then
    raise exception '옛 사이트에서 옮겨 온 학생(별칭 있음)이 있습니다. 아무것도 지우지 않았습니다.';
  end if;
  if exists (select 1 from assess.attempts where student_id = any (v_ids)) then
    raise exception '모의고사 응시 기록이 있는 학생이 있습니다. 아무것도 지우지 않았습니다.';
  end if;
  select coalesce(array_agg(id), '{}') into v_tracks from people.student_tracks where student_id = any (v_ids);
  select coalesce(array_agg(id), '{}'), coalesce(array_agg(storage_bucket || '/' || storage_path) filter (where storage_path is not null), '{}') into v_files, v_paths
    from admission.record_files where student_id = any (v_ids);
  select coalesce(array_agg(id), '{}') into v_diags from admission.diagnoses where student_id = any (v_ids);
  select coalesce(array_agg(id), '{}') into v_jobs from core.jobs where area = 'admission' and (
    target->>'student_id' = any (select x::text from unnest(v_ids) x) or target->>'track_id' = any (select t::text from unnest(v_tracks) t)
    or result->>'record_file_id' = any (select f::text from unnest(v_files) f) or result->>'diagnosis_id' = any (select d::text from unnest(v_diags) d));
  delete from admission.diagnoses where id = any (v_diags);
  delete from admission.record_files where id = any (v_files);
  delete from admission.interview_answers where track_id = any (v_tracks);
  delete from admission.interviews where track_id = any (v_tracks);
  delete from admission.ai_results where track_id = any (v_tracks);
  delete from admission.annotations where track_id = any (v_tracks);
  delete from admission.essay_feedback where track_id = any (v_tracks);
  delete from admission.essays where track_id = any (v_tracks);
  delete from admission.targets where track_id = any (v_tracks);
  delete from admission.profiles where track_id = any (v_tracks);
  delete from core.jobs where id = any (v_jobs);
  delete from people.students where id = any (v_ids);
  select count(*) into v_unlisted from people.students where name like '가상시험' || v_run || '-%';
  return jsonb_build_object('students', cardinality(v_ids), 'unlisted_fake_students', v_unlisted, 'tracks', cardinality(v_tracks), 'record_files', cardinality(v_files), 'diagnoses', cardinality(v_diags),
    'jobs', cardinality(v_jobs), 'storage_paths_to_delete_by_hand', to_jsonb(v_paths));
end $$;
select pg_temp.del_fake_students('{}'::uuid[] -- ← 학생 번호들
, '' -- ← 점검 번호
) as result;

-- 점검 계정 지우기(그날 마지막 점검의 가상 학생을 지운 뒤에만 — session.sql 2번): 아래 줄 앞의 '-- ' 를 지우고 한 번 더 돌린다. 세션도 함께 지워진다.
-- delete from core.users where email = 'live-check@w-hub.invalid';
