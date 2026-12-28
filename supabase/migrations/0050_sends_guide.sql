-- W-HUB 0050: 발송 기록의 안내 문구 칸과 그 틀(원장님 12-28).
--   class.sends.guide: 학생마다 학부모께 보낼 글. null = 자동 문구(틀을 학생에 맞춰 채운 글), 글(빈 글도) = 선생님이 손으로 고친 글. 메모(note)와 따로 둔다.
--   class.guide_texts: 자동 문구의 틀. 과정마다 한 줄(term_id null) + 따로 정한 학기만 한 줄. 줄이 없으면 과정 틀, 그것도 없으면 서버의 처음 문구.
-- 더하기만 한다(새 칸 하나 · 새 표 하나. 있는 줄은 모두 null = 자동). 있는 자료를 고치거나 지우지 않는다. 두 번 실행해도 같다.
-- 권한 · RLS: class.sends 는 지금 규칙 그대로(0042 — 표 단위 권한). 새 표는 class 의 다른 표와 같은 규칙(서버 역할만).
-- 되돌리기(서버 함수를 이 칸 · 표를 읽지 않는 판으로 먼저 되돌린 뒤. 손으로 쓴 안내 문구와 틀은 없어진다):
--   drop table if exists class.guide_texts; alter table class.sends drop column if exists guide;

set lock_timeout = '5s';

alter table class.sends add column if not exists guide text check (length(guide) <= 1000);

create table if not exists class.guide_texts (
  id         bigint generated always as identity primary key,
  course_id  bigint not null references class.courses(id) on delete cascade,
  term_id    bigint references class.terms(id) on delete cascade,
  body       text not null check (length(body) between 1 and 1000),
  ver        int  not null default 1,
  updated_at timestamptz not null default now(),
  updated_by text not null default ''
);
create unique index if not exists guide_texts_course_uq on class.guide_texts (course_id) where term_id is null;
create unique index if not exists guide_texts_term_uq on class.guide_texts (term_id) where term_id is not null;

alter table class.guide_texts enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'class' and tablename = 'guide_texts' and policyname = 'whub_app_all') then
    create policy whub_app_all on class.guide_texts for all to whub_app using (true) with check (true);
  end if;
end $$;
grant select, insert, update, delete on class.guide_texts to whub_app;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on class.guide_texts from anon, authenticated';
  end if;
end $$;
