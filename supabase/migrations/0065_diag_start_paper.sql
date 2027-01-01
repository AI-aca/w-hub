-- 온라인 진단: 시작할 때의 시험지로 풀고 채점하기(총괄 결정 2027-01-01, 0064 다음 · 서버 함수보다 먼저).
--   지금은 배점 · 영역 · 난이도만 시작할 때 것으로 남고(assess.items), 질문 · 보기 · 정답 · 묶음 지문 · 듣기는 지금 문제은행 것을 읽는다. 푸는 중에 고치면 학생이 본 것과 다른 정답으로 채점된다.
--   assess.snaps: 시작할 때의 문항 하나 · 묶음 하나의 내용(body). 같은 내용이면 응시 여럿이 한 줄을 같이 쓴다(hash). src_id = 문제은행 번호(문항을 삭제해도 남게 외래 키를 걸지 않는다).
--     정답 · 모범답안이 들어 있다. 학생에게 가는 답에는 서버가 지금처럼 정답을 빼고 보낸다(lib/diag_exam.ts).
--   assess.items.snap_id · bundle_snap_id: 이 시험 문항이 가리키는 문항 · 묶음의 내용. 비어 있으면(이 파일 앞에 시작한 응시 · 옮겨 온 응시) 지금 문제은행 것을 읽는다(전과 같음).
-- 더하기만 한다. 있는 줄은 한 글자도 바꾸지 않는다(이미 낸 응시의 점수 · 합계 그대로, 두 칸은 비어 있음). 다시 실행해도 같다.
-- 넣기 전 · 넣은 뒤에 돌릴 읽기 전용 확인 문장: tools/migrate/sql/diag_start_paper_before.sql · diag_start_paper_after.sql. 짧게 볼 때는 아래.
-- 넣기 전 확인(null 이어야 함 / 이 두 수를 적어 둔다):
--   select to_regclass('assess.snaps');
--   select count(*) as n, md5(string_agg(i::text, '' order by i.id)) as sum from assess.items i;
--   select count(*) as n, md5(string_agg(concat_ws('|', a.id, a.total_score, a.max_score, a.grade_status, a.ver), ',' order by a.id)) as sum from assess.attempts a where a.kind = 'diag';
-- 넣은 뒤 확인(두 칸 모두 filled 0 / 응시 줄의 수와 sum 이 앞과 같음):
--   select count(*) as n, count(snap_id) as filled, count(bundle_snap_id) as filled2 from assess.items;
--   (위 셋째 문장을 한 번 더)
-- 되돌리는 차례: 서버 함수를 이 표를 모르는 판으로 먼저 되돌린다(그 판은 전처럼 지금 문항을 읽는다. 표와 칸은 남겨 두어도 해가 없다). 표까지 없애려면:
--   alter table assess.items drop column if exists snap_id, drop column if exists bundle_snap_id;
--   drop table if exists assess.snaps;

set lock_timeout = '5s';

create table if not exists assess.snaps (
  id            bigint generated always as identity primary key,
  assessment_id bigint not null references assess.assessments(id) on delete cascade,
  kind          text   not null check (kind in ('question', 'bundle')),
  src_id        bigint not null,
  hash          text   not null check (length(hash) = 64),
  body          jsonb  not null check (jsonb_typeof(body) = 'object'),
  created_at    timestamptz not null default now(),
  unique (assessment_id, kind, src_id, hash)
);
-- 시험을 지우면 items 와 snaps 가 함께 지워진다. 어느 쪽이 먼저여도 막히지 않게 빈 값으로
alter table assess.items add column if not exists snap_id bigint references assess.snaps(id) on delete set null;
alter table assess.items add column if not exists bundle_snap_id bigint references assess.snaps(id) on delete set null;
create index if not exists items_snap_idx on assess.items(snap_id) where snap_id is not null;
create index if not exists items_bundle_snap_idx on assess.items(bundle_snap_id) where bundle_snap_id is not null;

-- 권한: 화면에서 바로 읽을 수 없다. 서버 함수는 읽고 더하기만 한다(있는 줄을 고치지 않는다)
alter table assess.snaps enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'assess' and tablename = 'snaps' and policyname = 'whub_app_all') then
    create policy whub_app_all on assess.snaps for all to whub_app using (true) with check (true);
  end if;
end $$;
grant select, insert on assess.snaps to whub_app;
grant usage, select on all sequences in schema assess to whub_app;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on assess.snaps from anon, authenticated';
    execute 'revoke all on all sequences in schema assess from anon, authenticated';
  end if;
end $$;
