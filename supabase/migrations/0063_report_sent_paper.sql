-- 학부모께 보낸 학생 리포트의 그때 종이 내용을 남기는 칸 하나(원장님 12-31 "보낸 때의 값을 남긴다", 0062 다음 · 서버 함수보다 먼저).
--   class.sends.paper: 리포트 발송 줄에 보낸 날을 적는 순간 서버가 만든 종이 내용(반 · 범위 글 · 항목별 값 · 모의고사 · 총평 · 실행 계획). 다시 세지 않고 그대로 그린다.
--   보낸 날을 비우면 같이 비우고, 다시 적으면 그때 값으로 새로 담는다. 안내장 줄에는 넣지 않는다.
-- 더하기만 한다. 이미 있는 줄은 비워 둔다(그때 값을 알 수 없음 — 화면은 전처럼 지금 값만 보인다). 다시 실행해도 같다.
-- 넣기 전 확인(0줄이어야 함 — 아직 칸이 없음):
--   select column_name from information_schema.columns where table_schema = 'class' and table_name = 'sends' and column_name = 'paper';
--   select kind, count(*) from class.sends group by 1 order by 1;   -- 이 수를 적어 둔다
-- 넣은 뒤 확인(한 줄: jsonb · YES / 앞에서 적은 수와 같고 filled 는 0):
--   select column_name, data_type, is_nullable from information_schema.columns where table_schema = 'class' and table_name = 'sends' and column_name = 'paper';
--   select kind, count(*) as n, count(paper) as filled from class.sends group by 1 order by 1;
-- 되돌리는 차례: 화면 → 서버 함수를 이 칸을 읽지 않는 판으로 되돌린다 → 아래 한 줄로 제약만 뺀다(칸과 담긴 종이는 남는다).
--   alter table class.sends drop constraint if exists sends_paper_report;
--   제약을 두면, 종이가 담긴 줄의 보낸 날을 옛 서버가 비울 때(옛 서버는 종이를 함께 비우지 않음) 막혀 저장 실패가 난다.
-- 되돌린 뒤 다시 새 서버로 올릴 때: 먼저 아래 수가 0 인지 보고(0 이 아니면 제약을 걸 수 없다) 이 파일을 다시 실행한다.
--   select count(*) from class.sends where paper is not null and (kind <> 'report' or sent_on is null);
-- 칸까지 없애면 보낸 때의 내용이 모두 없어지고 되살릴 수 없다. 위 filled 가 0 일 때만:
--   alter table class.sends drop constraint if exists sends_paper_report, drop column if exists paper;

set lock_timeout = '5s';

alter table class.sends add column if not exists paper jsonb;
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'class.sends'::regclass and conname = 'sends_paper_report') then
    alter table class.sends add constraint sends_paper_report check (paper is null or (kind = 'report' and sent_on is not null));
  end if;
end $$;
