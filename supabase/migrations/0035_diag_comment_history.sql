-- W-HUB 0035: 8단계 작업공간 B 온라인 진단 8-B — 성적표 코멘트 바뀐 내역(덮기 전 글을 남겨 되돌릴 수 있게).
-- 쓰는 곳: supabase/functions/api/areas/diag/comments.ts (diagCommentSave · diagCommentAi 가 글을 바꾸기 전에 옛 글을 한 줄 남김 · diagCommentHistory 로 읽음).
-- 더하기만 한다(새 표). 있는 표·자료를 고치거나 지우지 않는다. 두 번 실행해도 같다. 영역(scores_diag)은 켜지 않는다.
-- 응시 기록 지우기는 표시만(attempts.deleted_at)이라 내역도 그대로 남고, 되살리면 다시 보인다. 응시 줄을 정말 지우면(on delete cascade) 함께 지워진다(attempt_comments 와 같음).

-- 1) 코멘트 바뀐 내역: 바뀌기 전 글 한 벌(attempt_comments 의 그때 값) = 한 줄.
--    ver: 바뀌기 전 판 · replaced_by: 바꾼 사람(메일) · why: teacher(선생님이 고쳐 저장) · ai(AI 가 만든 글로 바뀜)
create table if not exists assess.attempt_comment_history (
  id           bigint generated always as identity primary key,
  attempt_id   bigint not null references assess.attempts(id) on delete cascade,
  kind         text not null check (kind in ('overall', 'section', 'note')),
  section      text not null default '' check (section in ('', 'Grammar', 'Writing', 'Reading', 'Listening', 'Vocabulary')),
  body         text not null default '' check (length(body) <= 10000),
  source       text not null default 'teacher' check (source in ('ai', 'teacher', 'legacy')),
  model        text not null default '' check (length(model) <= 60),
  ver          int  not null default 1 check (ver >= 1),
  why          text not null default 'teacher' check (why in ('teacher', 'ai')),
  replaced_by  text not null default '',
  replaced_at  timestamptz not null default now(),
  constraint attempt_comment_history_kind_section check ((kind = 'section') = (section <> ''))
);
create index if not exists attempt_comment_history_cell on assess.attempt_comment_history (attempt_id, kind, section, id desc);

-- 2) 권한(0031 과 같은 꼴): 서버 함수 역할(whub_app)만, 바깥 역할(anon·authenticated)은 막음
do $$ begin
  execute 'alter table assess.attempt_comment_history enable row level security';
  if not exists (select 1 from pg_policies where schemaname = 'assess' and tablename = 'attempt_comment_history' and policyname = 'whub_app_all') then
    execute 'create policy whub_app_all on assess.attempt_comment_history for all to whub_app using (true) with check (true)';
  end if;
end $$;
grant select, insert, update, delete on assess.attempt_comment_history to whub_app;
grant usage, select on all sequences in schema assess to whub_app;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on assess.attempt_comment_history from anon, authenticated';
    execute 'revoke all on all sequences in schema assess from anon, authenticated';
  end if;
end $$;
