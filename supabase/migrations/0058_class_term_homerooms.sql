-- W-HUB 0058: 실전특강 담임을 학기마다 따로(원장님 12-30 "학기마다 강사가 바뀔 수 있다"). 서버 함수보다 먼저 넣는다.
--   1) class.term_class_homerooms: 학기 × 반마다 많아야 한 줄 — 그 학기의 반 담임.
--   2) class.term_student_homerooms: 학기 × 학생마다 많아야 한 줄 — 그 학기의 학생별 담임.
--   줄이 없는 학기는 지금 과정에 적힌 담임(class.classes · class.enrollments 의 homeroom_staff_id)을 그대로 보인다. 줄은 있고 staff_id 가 비면 '그 학기는 담임 없음'.
--   그래서 처음에는 두 표가 비어 있고, 넣은 바로 뒤의 화면은 넣기 전과 같다.
-- 더하기만 한다(새 표 둘). 있는 담임 값을 옮기거나 고치거나 지우지 않는다. 두 번 실행해도 같다.
-- 학기 · 반 · 학생을 지우면 그 줄도 함께 지워지고(학기는 담임 줄이 있으면 화면이 지우기를 막음), 선생님을 명부에서 지우면 빈 값이 된다(0044 와 같음).
-- 되돌리기(서버 함수를 이 표를 읽지 않는 판으로 먼저 되돌린 뒤. 학기마다 따로 적은 담임이 없어지고, 모든 학기가 과정에 적힌 담임을 보인다):
--   drop table if exists class.term_class_homerooms; drop table if exists class.term_student_homerooms;

set lock_timeout = '5s';

create table if not exists class.term_class_homerooms (
  term_id    bigint not null references class.terms(id) on delete cascade,
  class_id   bigint not null references class.classes(id) on delete cascade,
  staff_id   uuid   null references org.staff(id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by text   not null default '',
  primary key (term_id, class_id)
);
create index if not exists term_class_homerooms_class on class.term_class_homerooms (class_id);
create index if not exists term_class_homerooms_staff on class.term_class_homerooms (staff_id) where staff_id is not null;

create table if not exists class.term_student_homerooms (
  term_id    bigint not null references class.terms(id) on delete cascade,
  student_id uuid   not null references people.students(id) on delete cascade,
  staff_id   uuid   null references org.staff(id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by text   not null default '',
  primary key (term_id, student_id)
);
create index if not exists term_student_homerooms_student on class.term_student_homerooms (student_id);
create index if not exists term_student_homerooms_staff on class.term_student_homerooms (staff_id) where staff_id is not null;

-- 권한: class 의 다른 표와 같은 규칙(서버 역할만)
do $$
declare t text;
begin
  foreach t in array array['term_class_homerooms', 'term_student_homerooms'] loop
    execute format('alter table class.%I enable row level security', t);
    if not exists (select 1 from pg_policies where schemaname = 'class' and tablename = t and policyname = 'whub_app_all') then
      execute format('create policy whub_app_all on class.%I for all to whub_app using (true) with check (true)', t);
    end if;
    execute format('grant select, insert, update, delete on class.%I to whub_app', t);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on class.%I from anon, authenticated', t);
    end if;
  end loop;
end $$;
