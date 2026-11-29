-- W-HUB 0010: 반 이름·반 개수를 원장님이 정한다 — 반의 '약어'(표 머리글·인원 막대용 짧은 이름) 칸 하나 추가. 추가만, 두 번 실행해도 안전.
-- 반의 표시 이름은 원래 있던 class.classes.name, 순서는 sort, 숨기기는 active 를 그대로 쓴다(0004).
-- 반은 모든 기록(시간표·진도·성적·조치·반편성)에서 id 로 이어져 있으므로 이름을 바꾸면 기존 기록에 바로 반영된다.

alter table class.classes add column if not exists short text not null default '';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'classes_short_len' and conrelid = 'class.classes'::regclass) then
    alter table class.classes add constraint classes_short_len check (length(short) <= 10);
  end if;
end $$;
comment on column class.classes.short is '반 약어(선택, 10자 이하). 비면 표시 이름(name)을 쓴다.';
