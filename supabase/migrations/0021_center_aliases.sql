-- W-HUB 0021: 센터의 '옛 이름(다른 표기)' 목록 — 옛 자료의 센터 글자를 센터 이름의 꼴(괄호 등)에 기대지 않고 잇는다.
-- 더하기만 한다(새 칸·새 검사·새 트리거, 새 칸 채우기). 있는 칸·자료를 고치거나 지우지 않는다. 두 번 실행해도 같다.
--
-- 왜: 옛 사이트 자료에는 센터가 짧은 글자로 적혀 있고, 지금까지는 '이름이 같거나 그 글자 뒤에 괄호가 붙은 이름'이면 같은 센터로 이었다
--     (서버 areas/mock/import.ts, 옮기기 tools/migrate/jobs/*). 센터 이름의 표기를 바꾸면(괄호 없는 꼴로) 이 이음이 끊긴다.
--     이제는 '이름이 같거나, 옛 이름 목록(aliases)에 그 글자가 있으면' 같은 센터로 본다. 이름이 같은 센터가 있으면 그것이 먼저다(지금 규칙과 같음).
--
-- 1) 칸: org.centers.aliases — 옛 이름(다른 표기) 목록. 빈 글자·40자 넘는 글자·30개 넘게는 받지 않는다.
alter table org.centers add column if not exists aliases text[] not null default '{}';
create or replace function org.center_aliases_ok(a text[]) returns boolean language sql immutable as $$
  select cardinality(a) <= 30 and coalesce(bool_and(x is not null and length(x) between 1 and 40 and x = btrim(x)), true) from unnest(a) x
$$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'centers_aliases_check' and conrelid = 'org.centers'::regclass) then
    alter table org.centers add constraint centers_aliases_check check (org.center_aliases_ok(aliases));
  end if;
end $$;

-- 2) 채우기: 지금 규칙(이름이 '글자(…)' 꼴이면 그 '글자'로도 잇는다)과 같은 결과가 나오게, 괄호가 있는 이름의 괄호 앞 글자를 옛 이름 목록에 넣는다.
--    이미 들어 있으면 넣지 않는다(두 번 실행해도 같음). 센터 이름은 이 파일에 적지 않는다 — 꼴로만 고른다.
update org.centers c set aliases = c.aliases || array[x.pre]
from (select id, btrim(split_part(name, '(', 1)) as pre from org.centers where position('(' in name) > 1) x
where c.id = x.id and x.pre <> '' and not (x.pre = any(c.aliases));

-- 3) 이름을 바꾸면 옛 이름을 목록에 자동으로 더한다(관리 화면이든 SQL 이든). 새 이름과 같은 글자는 목록에서 뺀다(이름이 먼저 맞으므로 겹칠 까닭이 없음).
--    그래서 '이름 바꾸기 → 옛 자료 잇기'가 끊기지 않는다. 지우는 것은 목록의 글자 하나뿐이고, 칸·자료는 지우지 않는다.
create or replace function org.center_keep_old_name() returns trigger language plpgsql as $$
begin
  if new.name is distinct from old.name then
    if not (old.name = any(new.aliases)) then new.aliases := new.aliases || array[old.name]; end if;
    new.aliases := array_remove(new.aliases, new.name);
  end if;
  return new;
end $$;
create or replace trigger centers_keep_old_name before update of name on org.centers
  for each row execute function org.center_keep_old_name();
