-- W-HUB 0013: 4단계 4-B — 모의고사 시험 설정·점수 입력·실전특강 모의 연결
--   기준: docs/인수인계/57_구분_기준.md, 작업 카드 docs/tasks/4_모의고사.md 4-B, 결정 등록부 Q-01·Q-07.
--   추가만 한다(새 표·새 함수·새 트리거·새 색인). 기존 칸·자료는 바꾸지 않는다. 두 번 실행해도 결과가 같다.
--   scores_mock 영역은 켜지 않는다(core.workspace_areas.ready 그대로 false — 켜는 것은 배포 때 원장님 승인 뒤).

-- 1) 시험 종류(kind)는 응시 줄이 생긴 뒤에는 바꾸지 못한다(4-A 재검수). 응시 줄의 kind 는 트리거가 시험에서 복사해 둔 값이라
--    시험 종류가 바뀌면 모의 전용 규칙(한 시험에 학생 한 줄 등)이 엉뚱한 줄에 걸리거나 빠진다.
create or replace function assess.check_assessment_kind() returns trigger language plpgsql as $$
begin
  if new.kind is distinct from old.kind and exists (select 1 from assess.attempts a where a.assessment_id = old.id) then
    raise exception '응시 줄이 있는 시험은 종류를 바꿀 수 없습니다.';
  end if;
  return new;
end $$;
drop trigger if exists assessments_kind_fixed on assess.assessments;
create trigger assessments_kind_fixed before update of kind on assess.assessments
  for each row execute function assess.check_assessment_kind();

-- 2) 실전특강 '모의' 회차 연결(Q-01): 모의 시험(kind 'mock')이고 '모의 종합 반영'(in_mock_total)인 것만,
--    같은 작업공간의 '모의' 표시 수업 회차에만 잇는다. 한 회차에 시험 하나는 0012 의 unique 가 지킨다. 서버도 같은 검사를 한다.
create or replace function assess.check_assessment_link() returns trigger language plpgsql as $$
begin
  if new.class_session_id is not null then
    if new.kind <> 'mock' or not new.in_mock_total then
      raise exception '모의 종합에 반영하는 모의고사만 실전특강 회차에 이을 수 있습니다.';
    end if;
    if not exists (select 1 from class.sessions s join class.terms t on t.id = s.term_id join class.courses c on c.id = t.course_id
                   where s.id = new.class_session_id and s.mock and s.kind = 'class' and c.workspace_id = new.workspace_id) then
      raise exception '같은 작업공간의 실전특강 모의 회차만 이을 수 있습니다.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists assessments_link_check on assess.assessments;
create trigger assessments_link_check before insert or update of class_session_id, in_mock_total, kind on assess.assessments
  for each row execute function assess.check_assessment_link();

-- 3) 연결된 회차의 실전특강 쪽 모의 원점수·모의 만점은 모의고사에서 읽는다(읽기 전용). 다른 경로로 써도 DB 가 거절한다.
--    연결 안 된 회차는 지금처럼(class.records.mock · class.mock_max). 옛 칸 지우기는 서버 함수 배포 뒤 별도 단계.
create or replace function class.check_mock_linked() returns trigger language plpgsql as $$
begin
  if tg_table_name = 'records' then
    if new.mock is null or (tg_op = 'UPDATE' and new.mock is not distinct from old.mock) then return new; end if;
  end if;
  if exists (select 1 from assess.assessments a where a.class_session_id = new.session_id and a.status = 'active') then
    raise exception '모의고사 시험에 연결된 회차입니다. 모의 점수·만점은 성적 › 모의고사에서 입력합니다.';
  end if;
  return new;
end $$;
drop trigger if exists records_mock_linked on class.records;
create trigger records_mock_linked before insert or update of mock on class.records
  for each row execute function class.check_mock_linked();
drop trigger if exists mock_max_linked on class.mock_max;
create trigger mock_max_linked before insert or update on class.mock_max
  for each row execute function class.check_mock_linked();

-- 4) 함께 보는 중(Q-07): 같은 시험을 보는 사람(최근 신호 시각). 접속 기록이 아니라 입력표 위 이름 표시용.
create table if not exists assess.viewers (
  assessment_id bigint not null references assess.assessments(id) on delete cascade,
  email         text not null,
  name          text not null default '',
  at            timestamptz not null default now(),
  primary key (assessment_id, email)
);

-- 5) 칸 단위 기록 찾기(되돌리기·칸별 이력)
create index if not exists attempt_log_cell_idx on assess.attempt_log(attempt_id, item_id, at desc);

-- 권한(기존 표와 같게): RLS 켬, 서버 함수 역할(whub_app)만, 공개 키(anon·authenticated)는 없음 ---------------------------
do $$
declare t text;
begin
  foreach t in array array['viewers'] loop
    execute format('alter table assess.%I enable row level security', t);
    if not exists (select 1 from pg_policies where schemaname = 'assess' and tablename = t and policyname = 'whub_app_all') then
      execute format('create policy whub_app_all on assess.%I for all to whub_app using (true) with check (true)', t);
    end if;
  end loop;
end $$;
grant select, insert, update, delete on assess.viewers to whub_app;
grant execute on function assess.check_assessment_kind() to whub_app;
grant execute on function assess.check_assessment_link() to whub_app;
grant execute on function class.check_mock_linked() to whub_app;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on assess.viewers from anon, authenticated';
  end if;
end $$;
