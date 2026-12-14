-- W-HUB 0025: 입시(작업공간 A) 학생 구분 — 등록 줄(학생 × 입시 학년도)마다 '입시 관리' 표시 하나(항목 116, 원장님 지적·바로잡음 12-15).
--   생기부(올리기·진단·진단지·채점 근거)는 입시에 등록한 학생 모두의 것이라 끄는 표시를 두지 않는다.
--   입시 관리(자소서·면접·합불·학생 링크)까지 하는 학생인가만 표시한다: 켬 = 생기부 + 자소서 + 면접 + 합불·링크 / 끔 = 생기부 분석만.
--   옛날에는 사이트가 따로라(생기부분석 사이트 · 과학고 사이트) 저절로 나뉘었다. 통합 뒤에는 이 표시로 나눈다.
--   저장 자리 = admission.profiles(등록 줄 하나에 한 줄인 입시 칸). 같은 정보를 다른 곳에 두지 않는다.
--   입시 칸 줄이 없는 등록 줄 = 켬(칸 기본값과 같음 — 서버는 coalesce(work_manage, true) 로 읽는다).
--   끄는 것은 자료를 지우지 않는다(목록에서만 빠짐, 다시 켜면 그대로). 끈 등록 줄로는 학생 링크가 열리지 않는다(링크 값은 그대로 — 다시 켜면 같은 링크가 열림).
-- 더하기만 한다(칸 하나 · 기본값 · 처음 값 채우기). 지우거나 이름을 바꾸지 않는다.
-- 두 번 실행해도 결과가 같다: 칸이 없을 때만 칸을 더하고 처음 값을 채운다(이미 있으면 아무것도 하지 않음 — 그 뒤 사람이 바꾼 값을 덮지 않는다).
--
-- 처음 값(이미 있는 등록 줄, 작업공간 A 'sci' 만 — 작업공간 B 는 기본값 켬 그대로):
--   입시 관리 자료 = 그 등록 줄의 자소서·자소서 피드백·첨삭·자소서 AI 결과·예상질문·학생 답·답 첨삭·지원학교(과학고·영재학교)·합불 칸 하나라도,
--                    또는 그 학생의 학생 링크(people.student_access purpose 'essay')·옛 과학고 채점 결과(admission.diagnoses engine 'sci')
--   생기부 자료 = 그 학생의 생기부 파일 또는 진단(engine 'record', 숨긴 것도 셈)
--   입시 관리 자료가 있으면 켬 / 생기부 자료만 있으면 끔 / 아무것도 없으면 켬(기본값이라 줄을 만들지 않음)
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'admission' and table_name = 'profiles' and column_name = 'work_manage') then
    return;
  end if;
  alter table admission.profiles add column work_manage boolean not null default true;

  insert into admission.profiles (track_id, work_manage, created_by, updated_by)
  select f.id, false, 'migration 0025', 'migration 0025'
  from (
    select t.id,
      (exists (select 1 from admission.record_files x where x.student_id = t.student_id)
        or exists (select 1 from admission.diagnoses x where x.student_id = t.student_id and x.engine = 'record')) as rec,
      (exists (select 1 from admission.essays x where x.track_id = t.id)
        or exists (select 1 from admission.essay_feedback x where x.track_id = t.id)
        or exists (select 1 from admission.annotations x where x.track_id = t.id)
        or exists (select 1 from admission.ai_results x where x.track_id = t.id)
        or exists (select 1 from admission.interviews x where x.track_id = t.id)
        or exists (select 1 from admission.interview_answers x where x.track_id = t.id)
        or exists (select 1 from admission.interview_annotations x where x.track_id = t.id)
        or exists (select 1 from admission.targets x where x.track_id = t.id)
        or exists (select 1 from admission.profiles x where x.track_id = t.id
                     and (x.gifted_school <> '' or x.result_1st <> '' or x.result_2nd <> '' or x.result_final <> ''
                          or x.gifted_1st <> '' or x.gifted_2nd <> '' or x.gifted_final <> ''))
        or exists (select 1 from people.student_access x where x.student_id = t.student_id and x.purpose = 'essay')
        or exists (select 1 from admission.diagnoses x where x.student_id = t.student_id and x.engine = 'sci')) as man
    from people.student_tracks t
    where t.track = 'sci'
  ) f
  where f.rec and not f.man
  on conflict (track_id) do update set work_manage = false;
end $$;
