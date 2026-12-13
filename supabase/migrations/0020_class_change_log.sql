-- W-HUB 0020: 실전특강 바뀐 내역 표(새 [실전특강] 메뉴 서버 바탕 5 · 총괄 결정 12-11).
-- 더하기만 한다(있는 표·자료를 고치거나 지우지 않음). 두 번 실행해도 같음. 0019(exam_analysis.paper_log)와 같은 생각.
--
-- class.change_log: 실전특강 저장의 칸 단위 기록 — 누가·언제·어느 과정/학기·무엇(대상·칸)·이전→이후.
--   성적 칸 하나하나(recordSave·붙여넣기·되돌리기), 시간표(요일 틀·날짜별 회차와 그 반 칸), 진도(주차·칸), 반편성 칸, 설정(과정·학기·과목·반),
--   평가 기준(묶음)·회차별 만점·커트라인·지망·총평. 서버 lib/class_change.ts 가 쓰고, 바뀐 내역 조회·되돌리기(areas/class/log.ts)가 읽는다.
--   관리 › 변경 기록(core.audit_log)에 남기던 것은 그대로 둔다(성적 칸은 전처럼 거기에 남기지 않는다 — 칸마다 쌓여 밀리지 않게).
--   반 이동 내역(lib/class_log.ts → core.audit_log)도 그대로 남고, 바뀐 내역 조회가 같은 모양으로 함께 읽는다(같은 거래의 같은 시각으로 겹침을 뺀다).
--   딸려 지워지지 않게: 과정·학기·회차·반·과목·학생 번호에 외래 키를 걸지 않는다(그것을 지워도 기록은 남음). 외래 키는 작업공간 하나뿐.
--   target(대상): record(성적 칸 = 회차·반·학생·칸) · slot / slot_cell(요일 틀 줄 / 그 반 칸) · session / session_cell(날짜별 회차 줄 / 그 반 칸)
--                 · week / curr(진도 주차 / 진도 칸 = 주차·과목·반) · roster(반편성 칸 = 과정·학생) · course · term · subject · class(설정)
--                 · rules(평가·경보 기준 묶음) · mock_max(회차별 만점 = 회차·과목) · cut(커트라인 = 회차 ref_id · 그룹 field) · hope(지망) · report(총평 = 학생·차수 ref_id)
--   kind: edit(칸 고침) · paste(붙여넣기) · add(생김) · delete(지움) · undo(되돌리기) · bulk(주차 일괄 생성처럼 한 번에 여럿) · order(순서)
--   row_new: 이 저장이 그 줄(성적 기록 줄·진도 칸 줄)을 처음 만들었는가 — 되돌려 빈 줄이 되면 그 줄을 지워 저장 전과 같게 한다(남이 그 줄에 쓴 것이 있으면 지우지 않음).
--   label: 그때의 이름(반·회차 날짜·과목·주차 이름 — 뒤에 이름이 바뀌어도 읽히게). 학생 이름은 넣지 않는다(읽을 때 지금 이름을 붙임).
create table if not exists class.change_log (
  id           bigint generated always as identity primary key,
  workspace_id text not null references core.workspaces(id) on update cascade,
  course_id    bigint not null,
  term_id      bigint,
  target       text not null check (target in ('record', 'slot', 'slot_cell', 'session', 'session_cell', 'week', 'curr', 'roster',
                                               'course', 'term', 'subject', 'class', 'rules', 'mock_max', 'cut', 'hope', 'report')),
  session_id   bigint,
  class_id     bigint,
  subject_id   bigint,
  student_id   uuid,
  ref_id       bigint,
  field        text not null default '' check (length(field) <= 30),
  kind         text not null check (kind in ('edit', 'paste', 'add', 'delete', 'undo', 'bulk', 'order')),
  before       jsonb,
  after        jsonb,
  row_new      boolean not null default false,
  label        text not null default '' check (length(label) <= 200),
  email        text not null default '',
  at           timestamptz not null default now()
);
-- 찾는 길(대상·사람): 과정(설정·반편성·학생) · 학기(화면별) · 회차×반(성적 입력) · 학생 · 사람(첫 화면 이어서 하기)
-- + 더 나중 기록 확인(LATER, 검수 PR #90 중간-3): 성적 칸 · 반편성 칸 · 진도/주차(ref_id)
create index if not exists change_log_course_idx on class.change_log (course_id, at desc, id desc);
create index if not exists change_log_term_idx on class.change_log (term_id, at desc, id desc) where term_id is not null;
create index if not exists change_log_cell_idx on class.change_log (session_id, class_id, at desc, id desc) where session_id is not null;
create index if not exists change_log_student_idx on class.change_log (student_id, at desc, id desc) where student_id is not null;
create index if not exists change_log_email_idx on class.change_log (email, at desc);
create index if not exists change_log_rec_later_idx on class.change_log (session_id, class_id, student_id, field, id) where target = 'record';
create index if not exists change_log_ros_later_idx on class.change_log (course_id, student_id, field, id) where target = 'roster';
create index if not exists change_log_ref_idx on class.change_log (ref_id, target, id) where ref_id is not null;

-- 권한(class 다른 표와 같게): RLS 켬, 서버 함수 역할(whub_app)만, 공개 키(anon·authenticated)는 없음
alter table class.change_log enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'class' and tablename = 'change_log' and policyname = 'whub_app_all') then
    create policy whub_app_all on class.change_log for all to whub_app using (true) with check (true);
  end if;
end $$;
grant select, insert, update, delete on class.change_log to whub_app;
grant usage, select on sequence class.change_log_id_seq to whub_app; -- 번호표(0004 의 다른 표와 같게)
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on class.change_log from anon, authenticated';
  end if;
end $$;
