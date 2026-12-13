-- W-HUB 0022: 예상질문 답변 첨삭(색·메모) 표 — 조각 6-14(문서 65, 결정 D-27). 옛 과학고·외고 iv_annot.js(12-11)의 표 iv_annotations 를 옮겨 받을 자리.
-- 더하기만 한다(새 표·색인·권한). 있는 표·자료를 고치거나 지우지 않는다. 두 번 실행해도 같다.
--
-- 자소서 첨삭 표(admission.annotations, 0015)를 같이 쓰지 않는 까닭: 그 표의 문항 칸은 40자 제한이고 종류(자소서/생기부 기반) 칸이 없다.
--   예상질문의 열쇠는 질문 제목 글('📝 Q번호. [대분류 - 중분류] 소제목', 학생 답 표 interview_answers.question_title 과 같은 글)이라 40자를 넘는다.
-- 위치 = 문장(quote) + 그 문장이 답 글에서 몇 번째인지(occurrence, 0부터 — 원본 iv_annot.js·자소서 첨삭과 같은 방식, 화면 annot_layout.ts nthIndex).
-- 학생 답 글은 바꾸지 않는다. 답이 바뀌어 문장을 못 찾으면 화면이 '원문 수정됨'으로 보인다.
-- 예상질문 초기화·다시 만들기에도 지우지 않는다(원본과 같음 — 같은 제목이 다시 생기면 다시 보인다).
-- ver = 고칠 때마다 1씩(두 선생님이 같은 첨삭을 같이 고치면 늦은 쪽은 409). 수정·삭제 기록은 core.audit_log(글은 넣지 않음).
create table if not exists admission.interview_annotations (
  id             bigint generated always as identity primary key,
  workspace_id   text not null references core.workspaces(id) on update cascade,
  track_id       bigint not null references people.student_tracks(id) on delete restrict,
  kind           text not null check (kind in ('ps', 'record')),
  question_title text not null check (length(question_title) between 1 and 1000),
  quote          text not null check (length(quote) between 1 and 5000),
  occurrence     int  not null default 0 check (occurrence >= 0),
  color          text not null check (color in ('red', 'green', 'blue')),
  memo           text not null default '' check (length(memo) <= 2000),
  ver            int  not null default 1 check (ver >= 1),
  created_by     text not null default '',
  updated_by     text not null default '',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  legacy_key     text unique
);
create index if not exists interview_annotations_track_idx on admission.interview_annotations(track_id, kind, question_title);

-- 권한(admission 다른 표와 같게, 0015): RLS 켬, 서버 함수 역할(whub_app)만, 공개 키(anon·authenticated)는 없음
alter table admission.interview_annotations enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'admission' and tablename = 'interview_annotations' and policyname = 'whub_app_all') then
    create policy whub_app_all on admission.interview_annotations for all to whub_app using (true) with check (true);
  end if;
end $$;
grant select, insert, update, delete on admission.interview_annotations to whub_app;
grant usage, select on sequence admission.interview_annotations_id_seq to whub_app;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on admission.interview_annotations from anon, authenticated';
    execute 'revoke all on sequence admission.interview_annotations_id_seq from anon, authenticated';
  end if;
end $$;
