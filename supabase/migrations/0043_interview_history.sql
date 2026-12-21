-- W-HUB 0043: 입시 예상질문 지난 묶음(항목 170 · 총괄 결정 msg_d224a6557dcf) — 다시 만들기 · 초기화로 바뀌기 전 질문 묶음을 한 벌씩 남긴다.
-- 까닭: 다시 만들면 admission.interviews 의 questions_json 이 덮여 옛 질문이 사라지고, 학생 답(admission.interview_answers)은 남지만
--       어느 질문의 답이었는지 볼 수 없게 된다. 옛 질문을 남겨 두면 답의 질문 제목과 이어 볼 수 있다.
-- 쓰는 곳: supabase/functions/api/lib/admission_interview.ts (AI 결과로 덮어쓰기 직전 · resetIq 가 지우기 직전, 같은 트랜잭션).
-- 더하기만 한다(새 표). 있는 표·자료를 고치거나 지우지 않는다. 두 번 실행해도 같다.
-- 이미 덮어써진 옛 질문은 DB 어디에도 없으므로 옮길 것이 없다(이 표가 생긴 뒤 바뀌는 것부터 남는다).
-- 남기는 기록이라 서버 역할에 select · insert 만 준다(update · delete 없음). 화면의 '지난 질문 보기'는 아직 없다.

set lock_timeout = '5s';

-- 1) 바뀌기 전 묶음 한 벌 = 한 줄. why: redo(다시 만들기로 덮임) · reset(초기화로 지워짐)
--    created_by · created_at = 그 묶음을 처음 만든 사람 · 때(admission.interviews 의 그때 값). answered = 그때 지금 질문 제목에 쓴 빈칸 아닌 학생 답 수
create table if not exists admission.interview_history (
  id             bigint generated always as identity primary key,
  track_id       bigint not null references people.student_tracks(id) on delete restrict,
  kind           text not null check (kind in ('ps', 'record')),
  basis          text not null default '' check (basis in ('', 'gifted')),
  questions_json jsonb not null default '[]'::jsonb,
  base_version   text not null default '' check (length(base_version) <= 200),
  model          text not null default '' check (length(model) <= 80),
  created_by     text not null default '',
  created_at     timestamptz not null,
  answered       int  not null default 0 check (answered >= 0),
  why            text not null check (why in ('redo', 'reset')),
  replaced_by    text not null default '',
  replaced_at    timestamptz not null default now()
);
create index if not exists interview_history_set on admission.interview_history (track_id, kind, basis, replaced_at desc);

-- 2) 권한(0035 와 같은 꼴): 서버 함수 역할(whub_app)만, 바깥 역할(anon·authenticated)은 막음
do $$ begin
  execute 'alter table admission.interview_history enable row level security';
  if not exists (select 1 from pg_policies where schemaname = 'admission' and tablename = 'interview_history' and policyname = 'whub_app_all') then
    execute 'create policy whub_app_all on admission.interview_history for all to whub_app using (true) with check (true)';
  end if;
end $$;
grant select, insert on admission.interview_history to whub_app;
-- 0015 의 '스키마 안 모든 표에 읽기·쓰기' 를 다시 돌려도(시험 DB 는 두 번 적용) 이 파일이 그 뒤에 돌아 고치기 · 지우기를 다시 거둔다
revoke update, delete, truncate on admission.interview_history from whub_app;
grant usage, select on sequence admission.interview_history_id_seq to whub_app;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on admission.interview_history from anon, authenticated';
  end if;
end $$;
