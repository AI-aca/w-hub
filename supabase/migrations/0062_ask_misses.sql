-- W-HUB 0062: 물어보기(챗봇)가 답을 찾지 못한 물음(총괄 12-31, 설계 7절 '나' — 이름 · 숫자를 가려 90일).
--   core.ask_misses 한 표. 안내 글에서 빠진 일을 알기 위한 것이라 누가 물었는지 · 몇 시에 물었는지는 넣지 않는다(다른 기록의 시각과 맞춰 볼 수 없게 날짜만).
--   q = 이름 → [이름], 숫자 → [숫자], 메일 → [메일] 로 가린 글(서버 lib/ask_ai.ts hide). 명단에 없는 이름(별명 · 잘못 적은 이름)은 가려지지 않는다.
--   같은 날 같은 물음은 한 줄. 90일 지난 줄은 새 줄을 넣을 때 서버가 함께 지운다(lib/ask_miss.ts).
-- 더하기만 한다(새 표 하나). 있는 표 · 값은 건드리지 않는다. 두 번 실행해도 같다. 서버 함수보다 먼저 넣는다.
-- 권한 · RLS: 다른 표와 같은 규칙(서버 역할만). 화면으로 돌려주는 동작은 아직 없다.
-- 넣기 전 확인(null 이어야 함): select to_regclass('core.ask_misses');
-- 넣은 뒤 확인(0): select count(*) from core.ask_misses;
-- 되돌리기(서버 함수를 이 표를 쓰지 않는 판으로 먼저 되돌린 뒤. 모은 물음은 없어진다): drop table if exists core.ask_misses;

set lock_timeout = '5s';

create table if not exists core.ask_misses (
  id           bigint generated always as identity primary key,
  workspace_id text not null references core.workspaces(id),
  day          date not null default (now() at time zone 'Asia/Seoul')::date,
  menu         text not null default '',                          -- 물을 때 보던 메뉴
  kind         text not null check (kind in ('near', 'none')),    -- near = 비슷한 것만 보임, none = 못 찾음
  q            text not null check (length(q) between 1 and 1000) -- 가린 글(가린 표시가 원래 글자보다 길 수 있다)
);
create unique index if not exists ask_misses_day_q_uq on core.ask_misses (workspace_id, day, md5(q));

alter table core.ask_misses enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'core' and tablename = 'ask_misses' and policyname = 'whub_app_all') then
    create policy whub_app_all on core.ask_misses for all to whub_app using (true) with check (true);
  end if;
end $$;
grant select, insert, update, delete on core.ask_misses to whub_app;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on core.ask_misses from anon, authenticated';
  end if;
end $$;
