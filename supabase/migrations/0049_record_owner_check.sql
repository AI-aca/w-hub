-- 0049 생기부 파일의 '이름 · 학교 확인'을 그 파일 줄에 남긴다(더하기만 — 있는 줄 · 있는 칸은 바꾸지 않음).
--   앞에는 일괄 올리기 화면이 들고만 있어, 화면을 다시 열면 '확인 필요'가 사라지고 다른 학생의 생기부가 경고 없이 진단됐다.
--   판정 · 막기는 supabase/functions/api/lib/admission_owner.ts 한 곳. 되돌리기: 이 칸들을 읽지 않는 서버 함수로 되돌리면 되고 칸은 그대로 두어도 된다.
set lock_timeout = '5s';

alter table admission.record_files
  add column if not exists owner_check text not null default '' check (owner_check in ('', 'ok', 'ask', 'yes')), -- '' = 이 기능 앞의 파일(본 적 없음) · ok = 맞음 · ask = 확인 필요(이름이 글 어디에도 없음) · yes = 선생님이 [맞음, 그대로 사용]
  add column if not exists owner_why   text not null default '' check (length(owner_why) <= 40),   -- 다른 것: name(막음) · school(표시만) · name,school
  add column if not exists owner_read  text not null default '' check (length(owner_read) <= 20),  -- 생기부 안에서 읽은 이름(보여 주기만, 막는 근거 아님 · 못 읽으면 '')
  add column if not exists owner_by    text not null default '',                                   -- [맞음]을 누른 계정
  add column if not exists owner_at    timestamptz,                                                -- [맞음]을 누른 때
  add column if not exists src_name    text not null default '' check (length(src_name) <= 200);   -- 올릴 때의 원래 파일 이름
