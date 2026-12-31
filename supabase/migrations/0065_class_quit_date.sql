-- 0065 실전특강 '그만둠'에 날짜: class.class_moves.kind 에 '그만둠'(그만둔 날 — 이날부터 반이 없음. from_class = 그때 반, to_class = 빈 값)을 더한다. 값을 넓히기만 한다.
-- 있는 줄의 값은 하나도 고치지 않고 지우지 않는다. 두 번 실행해도 같다. 이 줄이 없는 앞선 그만둠(수강 상태만 left)은 지금처럼 어느 날 명단에도 나오지 않는다.
-- 넣기 전 확인(줄 수를 적어 둔다):
--   select count(*) as class_moves from class.class_moves;
--   select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'class.class_moves'::regclass and conname = 'class_moves_kind_check';
-- 넣은 뒤 확인(첫째 = 앞에서 적은 줄 수 · 0 / 둘째 = 글에 '그만둠'이 있음):
--   select count(*) as class_moves, count(*) filter (where kind = '그만둠') as quits from class.class_moves;
--   select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'class.class_moves'::regclass and conname = 'class_moves_kind_check';
-- 되돌리는 차례: 화면 → 서버 함수를 이 값을 쓰지 않는 판으로 먼저 되돌린다.
--   앞 서버는 '그만둠' 줄을 '반을 비운 줄'로 읽는다(그만둔 학생은 수강 상태로 빼므로 명단은 앞과 같다). 값 목록은 넓은 채로 두어도 된다.
--   값 목록까지 되돌리려면 그 줄이 0줄이어야 한다(위 quits). 있으면 날짜가 없어지지 않게 먼저 백업한 뒤
--     update class.class_moves set kind = '기타' where kind = '그만둠';
--     alter table class.class_moves drop constraint class_moves_kind_check, add constraint class_moves_kind_check
--       check (kind in ('입반', '승급', '하락', '기타', '휴회', '복귀', '새학기', '바로잡음'));
-- 잠금 기다림 한도: 표 독점 잠금을 잡는 변경이 있다 — 운영 중 요청과 겹치면 5초 넘게 기다리지 않고 실패(다시 돌리면 됨).

set lock_timeout = '5s';

do $$
declare c text;
begin
  if not exists (select 1 from pg_constraint where conrelid = 'class.class_moves'::regclass and conname = 'class_moves_kind_check'
                 and pg_get_constraintdef(oid) like '%그만둠%') then
    for c in select conname from pg_constraint where conrelid = 'class.class_moves'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%kind%' loop
      execute format('alter table class.class_moves drop constraint %I', c);
    end loop;
    alter table class.class_moves add constraint class_moves_kind_check
      check (kind in ('입반', '승급', '하락', '기타', '휴회', '복귀', '새학기', '바로잡음', '그만둠'));
  end if;
end $$;
