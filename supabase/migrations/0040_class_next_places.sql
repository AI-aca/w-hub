-- 0040 실전특강 새학기 반 예정 · 반 이동 '바로잡음'. 추가만 한다(지우기·옛 값 바꾸기 없음, 다시 돌려도 같음).
--   1) class.next_places: 다음 학기 반을 학기 전에 짜 두는 예정 표(원장님 기록표 '새학기 반편성' 시트 — W1·W2·W3 배정반 · 새학기 휴회 표시).
--      반편성 화면의 새학기 저장(nextPlace)은 이 표에만 쓰고, 다음 학기 시작일부터 nextApply 가 수강 등록·반 이력에 옮긴다(applied_at).
--   2) class.class_moves.kind 에 '바로잡음'(잘못 옮긴 반 이동을 바로 앞 줄의 옛 반으로 되돌린 줄) — 값을 넓히기만 한다.
--   3) class.classes.cap 기본값 20(기록표 반별 최대 20명). 이미 있는 반의 정원(빈 값)은 바꾸지 않는다 — 반 설정에서 넣는다.
-- 되돌리는 법(서버 함수를 이 migration 전 판으로 되돌린 뒤):
--   1) drop table if exists class.next_places;
--   2) update class.class_moves set kind = '기타' where kind = '바로잡음'; 다음 아래 4) 의 검사를 0038 의 값 목록으로 다시 만든다
--      (alter table class.class_moves drop constraint class_moves_kind_check, add constraint class_moves_kind_check check (kind in ('입반','승급','하락','기타','휴회','복귀','새학기')));
--   3) alter table class.classes alter column cap drop default;
-- 잠금 기다림 한도: 표 독점 잠금을 잡는 변경이 있다 — 운영 중 요청과 겹치면 5초 넘게 기다리지 않고 실패(다시 돌리면 됨).

set lock_timeout = '5s';

-- 1) 새학기 반 예정 --------------------------------------------------------------
-- term_id = 다음 학기(다음 과정이 다른 과정이어도 됨). class_id = 그 학기 과정의 반(비면 아직 안 정함). paused = 새학기 휴회.
-- from_term_id = 석차를 본 이번 학기. applied_at = 적용한 때(다시 적용해도 같은 결과 — 바뀐 것만 쓴다).
create table if not exists class.next_places (
  term_id      bigint not null references class.terms(id) on delete cascade,
  student_id   uuid   not null references people.students(id) on delete cascade,
  class_id     bigint references class.classes(id) on delete set null,
  paused       boolean not null default false,
  from_term_id bigint references class.terms(id) on delete set null,
  note         text   not null default '' check (length(note) <= 300),
  applied_at   timestamptz,
  ver          int    not null default 1,
  updated_at   timestamptz not null default now(),
  updated_by   text   not null default '',
  primary key (term_id, student_id)
);
create index if not exists next_places_class on class.next_places (class_id);

-- 2) 반 이동 종류 '바로잡음' ------------------------------------------------------
do $$
declare c text;
begin
  if not exists (select 1 from pg_constraint where conrelid = 'class.class_moves'::regclass and conname = 'class_moves_kind_check'
                 and pg_get_constraintdef(oid) like '%바로잡음%') then
    for c in select conname from pg_constraint where conrelid = 'class.class_moves'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%kind%' loop
      execute format('alter table class.class_moves drop constraint %I', c);
    end loop;
    alter table class.class_moves add constraint class_moves_kind_check
      check (kind in ('입반', '승급', '하락', '기타', '휴회', '복귀', '새학기', '바로잡음'));
  end if;
end $$;

-- 3) 정원 기본값 ------------------------------------------------------------------
alter table class.classes alter column cap set default 20;

-- 권한 ---------------------------------------------------------------------------
alter table class.next_places enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'class' and tablename = 'next_places' and policyname = 'whub_app_all') then
    create policy whub_app_all on class.next_places for all to whub_app using (true) with check (true);
  end if;
end $$;
grant select, insert, update, delete on class.next_places to whub_app;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on class.next_places from anon, authenticated';
  end if;
end $$;
