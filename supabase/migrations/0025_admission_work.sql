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

-- ── 항목 116 (나): 생기부 기반 예상질문을 '기준'마다 따로 한 묶음(원장님 기준 3, 12-15) ─────────────────────────────
--   영재학교용 = 2학년 2학기까지 생기부(stage C)로 만든 것 / 과학고용 = 3학년 1학기까지 생기부(stage ALL)로 만든 것.
--   둘 다 지원하는 학생은 두 묶음을 따로 갖는다(한쪽을 만들어도 다른 쪽을 덮지 않음). 학생 답·답 첨삭도 그 묶음을 따른다.
--   칸 basis: '' = 과학고용(작업공간 A) · 하나뿐인 묶음(작업공간 B·자소서 기반) / 'gifted' = 영재학교용(작업공간 A 생기부 기반만).
--     기본값 '' 이라 이미 있는 묶음·옛 자료 옮기기(tools/migrate)가 넣는 묶음은 과학고용 그대로(옛 과학고 사이트는 3학년 1학기까지 생기부로 만들었음).
--   묶음 하나의 열쇠: 예상질문 (등록 줄, 종류, 기준) · 학생 답 (등록 줄, 종류, 기준, 질문 제목). 첨삭은 열쇠 없음(색인만 바꿈).
--   처음 값: 작업공간 A 생기부 기반 중 영재학교만 지원한 등록 줄(영재학교 지원학교 있음 · 과학고 지원학교 없음)의 묶음·답·첨삭 = 'gifted'. 나머지는 ''(과학고용).
-- 더하기만 한다(칸 셋 · 검사 · 열쇠를 넓힘 · 처음 값). 자료를 지우지 않는다. basis 칸이 이미 있으면 아무것도 하지 않는다(두 번 실행해도 같음).
do $$
declare c text;
begin
  if exists (select 1 from information_schema.columns where table_schema = 'admission' and table_name = 'interviews' and column_name = 'basis') then
    return;
  end if;
  alter table admission.interviews add column basis text not null default '';
  alter table admission.interview_answers add column basis text not null default '';
  alter table admission.interview_annotations add column basis text not null default '';
  alter table admission.interviews add constraint interviews_basis_check check (basis in ('', 'gifted') and (basis = '' or kind = 'record'));
  alter table admission.interview_answers add constraint interview_answers_basis_check check (basis in ('', 'gifted') and (basis = '' or kind = 'record'));
  alter table admission.interview_annotations add constraint interview_annotations_basis_check check (basis in ('', 'gifted') and (basis = '' or kind = 'record'));

  -- 열쇠 넓히기: 이름을 모르는 옛 unique 는 칸 목록으로 찾아 바꾼다
  for c in select x.conname from pg_constraint x where x.conrelid = 'admission.interviews'::regclass and x.contype = 'u'
             and (select array_agg(a.attname::text order by a.attname) from pg_attribute a where a.attrelid = x.conrelid and a.attnum = any(x.conkey)) = array['kind', 'track_id'] loop
    execute format('alter table admission.interviews drop constraint %I', c);
  end loop;
  alter table admission.interviews add constraint interviews_track_kind_basis_key unique (track_id, kind, basis);
  for c in select x.conname from pg_constraint x where x.conrelid = 'admission.interview_answers'::regclass and x.contype = 'u'
             and (select array_agg(a.attname::text order by a.attname) from pg_attribute a where a.attrelid = x.conrelid and a.attnum = any(x.conkey)) = array['kind', 'question_title', 'track_id'] loop
    execute format('alter table admission.interview_answers drop constraint %I', c);
  end loop;
  alter table admission.interview_answers add constraint interview_answers_track_kind_basis_title_key unique (track_id, kind, basis, question_title);
  drop index if exists admission.interview_annotations_track_idx;
  create index interview_annotations_track_idx on admission.interview_annotations(track_id, kind, basis, question_title);

  -- 처음 값: 영재학교만 지원한 작업공간 A 등록 줄의 생기부 기반 묶음·답·첨삭
  update admission.interviews set basis = 'gifted' where kind = 'record' and track_id in (select t.id from people.student_tracks t join admission.profiles p on p.track_id = t.id
      where t.track = 'sci' and p.gifted_school <> '' and not exists (select 1 from admission.targets x where x.track_id = t.id));
  update admission.interview_answers set basis = 'gifted' where kind = 'record' and track_id in (select t.id from people.student_tracks t join admission.profiles p on p.track_id = t.id
      where t.track = 'sci' and p.gifted_school <> '' and not exists (select 1 from admission.targets x where x.track_id = t.id));
  update admission.interview_annotations set basis = 'gifted' where kind = 'record' and track_id in (select t.id from people.student_tracks t join admission.profiles p on p.track_id = t.id
      where t.track = 'sci' and p.gifted_school <> '' and not exists (select 1 from admission.targets x where x.track_id = t.id));
end $$;
