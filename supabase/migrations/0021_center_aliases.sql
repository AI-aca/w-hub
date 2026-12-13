-- W-HUB 0021: 센터의 '옛 이름(다른 표기)' 목록 — 옛 자료의 센터 글자를 센터 이름의 꼴(괄호 등)에 기대지 않고 잇는다.
-- 더하기만 한다(새 칸·새 검사·새 함수·새 트리거, 새 칸 채우기). 있는 칸·자료를 고치거나 지우지 않는다. 두 번 실행해도 같다.
--
-- 왜: 옛 사이트 자료에는 센터가 짧은 글자로 적혀 있고, 지금까지는 '이름이 같거나 그 글자 뒤에 괄호가 붙은 이름'이면 같은 센터로 이었다
--     (서버 areas/mock/import.ts, 옮기기 tools/migrate/jobs/*). 센터 이름의 표기를 바꾸면(괄호 없는 꼴로) 이 이음이 끊긴다.
--     이제는 '이름이 같거나, 옛 이름 목록(aliases)에 그 글자가 있으면' 같은 센터로 본다.
--
-- 한 글자는 한 작업공간에서 한 센터만 가리킨다(5번 트리거가 지킨다). 그래서 어느 도구로 찾아도 같은 센터가 나오고, 조용히 하나를 고를 일이 없다.
-- 센터 찾기는 모든 도구가 4번의 org.center_match 하나를 쓴다(서버 모의고사 가져오기, 옮기기 mock_exams·naesin_*·record/sci·weiz2028, 대조 도구).
--
-- 1) 칸: org.centers.aliases — 옛 이름(다른 표기) 목록. 빈 글자·앞뒤 빈칸·40자 넘는 글자·같은 글자 두 번·30개 넘게는 받지 않는다.
alter table org.centers add column if not exists aliases text[] not null default '{}';
create or replace function org.center_aliases_ok(a text[]) returns boolean language sql immutable as $$
  select cardinality(a) <= 30 and coalesce(bool_and(x is not null and length(x) between 1 and 40 and x = btrim(x)), true)
     and count(distinct x) = count(x) from unnest(a) x
$$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'centers_aliases_check' and conrelid = 'org.centers'::regclass) then
    alter table org.centers add constraint centers_aliases_check check (org.center_aliases_ok(aliases));
  end if;
end $$;

-- 2) 채우기: 지금 규칙(이름이 '글자(…)' 꼴이면 그 '글자'로도 잇는다)과 같은 결과가 나오게, 괄호가 있는 이름의 괄호 앞 글자를 옛 이름 목록에 넣는다.
--    그 글자가 이미 어느 센터의 이름이나 옛 이름이면 넣지 않는다(이름이 같은 센터가 먼저였던 지금 규칙과 같은 결과, 이미 넣었으면 두 번 넣지 않음).
--    같은 작업공간에서 두 센터가 같은 괄호 앞 글자를 내면(지금 규칙에서도 '어느 것인지 정할 수 없음') 어느 쪽에도 고르지 않고 멈춘다
--    — 사람이 aliases 를 먼저 정한 뒤 다시 실행한다. 센터 이름은 이 파일에 적지 않는다(꼴로만 고른다).
do $$
declare v text;
begin
  select string_agg(format('%s: %s (%s곳)', d.ws, d.pre, d.n), ', ') into v from (
    select x.ws, x.pre, count(*) as n
    from (select workspace_id as ws, btrim(split_part(name, '(', 1)) as pre from org.centers where position('(' in name) > 1) x
    where x.pre <> '' and not exists (select 1 from org.centers o where o.workspace_id = x.ws and (o.name = x.pre or x.pre = any(o.aliases)))
    group by 1, 2 having count(*) > 1) d;
  if v is not null then
    raise exception '0021: 이름의 괄호 앞 글자가 같은 센터가 둘 이상이라 옛 이름을 정하지 않았습니다(%). 그 글자가 어느 센터의 옛 이름인지 aliases 에 먼저 넣은 뒤 다시 실행하세요.', v;
  end if;
  update org.centers c set aliases = c.aliases || array[x.pre]
  from (select id, workspace_id as ws, btrim(split_part(name, '(', 1)) as pre from org.centers where position('(' in name) > 1) x
  where c.id = x.id and x.pre <> ''
    and not exists (select 1 from org.centers o where o.workspace_id = x.ws and (o.name = x.pre or x.pre = any(o.aliases)));
end $$;

-- 3) 이름이 바뀌면 옛 이름을 목록에 자동으로 더한다(관리 화면이든 SQL 이든). 새 이름과 같은 글자는 목록에서 뺀다(이름이 먼저 맞으므로 겹칠 까닭이 없음).
--    그래서 '이름 바꾸기 → 옛 자료 잇기'가 끊기지 않는다. 지우는 것은 목록의 글자 하나뿐이고, 칸·자료는 지우지 않는다.
--    새로 만드는 센터(관리 화면 centerSave 등)도 2번 채우기와 같은 규칙으로 괄호 앞 글자를 넣는다(옛 이름을 따로 주지 않았고, 그 글자가 아직 어느 센터의 것도 아닐 때만).
create or replace function org.center_keep_old_name() returns trigger language plpgsql as $$
declare pre text;
begin
  if tg_op = 'INSERT' then
    pre := btrim(split_part(new.name, '(', 1));
    if position('(' in new.name) > 1 and pre <> '' and cardinality(new.aliases) = 0
       and not exists (select 1 from org.centers o where o.workspace_id = new.workspace_id and (o.name = pre or pre = any(o.aliases))) then
      new.aliases := array[pre];
    end if;
  elsif new.name is distinct from old.name then
    if not (old.name = any(new.aliases)) then new.aliases := new.aliases || array[old.name]; end if;
    new.aliases := array_remove(new.aliases, new.name);
  end if;
  return new;
end $$;
create or replace trigger centers_keep_old_name before insert or update of name on org.centers
  for each row execute function org.center_keep_old_name();

-- 4) 센터 찾기(모든 도구가 같이 씀): 작업공간 p_ws 에서 이름이 p_text 이거나 옛 이름 목록에 p_text 가 든 센터.
--    지금 운영 센터(kind 'current')가 하나라도 맞으면 그것들만, 없을 때만 과거 자료용(kind 'past')을 낸다.
--    부르는 쪽은 '한 줄이면 그 센터, 없으면 없음, 둘 이상이면 고르지 않고 멈춤'으로 쓴다(5번 덕분에 둘 이상은 나오지 않아야 한다).
--    글자는 그대로 비교한다(빈칸 떼기 등은 부르는 쪽이 지금처럼 한다). 빈 글자·null 은 아무것도 내지 않는다.
create or replace function org.center_match(p_ws text, p_text text)
returns table (id bigint, name text, kind text, display_name text) language sql stable as $$
  with m as (
    select c.id, c.name, c.kind, c.display_name from org.centers c
    where c.workspace_id = p_ws and coalesce(p_text, '') <> '' and (c.name = p_text or p_text = any(c.aliases))
  )
  select m.id, m.name, m.kind, m.display_name from m
  where m.kind = 'current' or not exists (select 1 from m m2 where m2.kind = 'current')
  order by m.id
$$;

-- 5) 겹침 막기: 한 작업공간 안에서 (가) 같은 옛 이름이 두 센터에 들어가거나 (나) 한 센터의 옛 이름이 다른 센터의 이름과 같아지는 것을
--    넣기·고치기 때 거절한다(이름끼리 같은 것은 0002 의 unique 가 막는다). 동시에 두 곳에서 고쳐도 빠지지 않게 작업공간마다 차례로(자문 잠금) 본다.
--    오류: SQLSTATE 23505, 제약 이름 centers_alias_clash, detail = 겹친 센터 이름(관리 화면이 알아보기 쉬운 말로 바꿔 보여 준다).
create or replace function org.center_names_free() returns trigger language plpgsql as $$
declare hit text;
begin
  perform pg_advisory_xact_lock(hashtext('org.centers.names'), hashtext(new.workspace_id));
  select string_agg(o.name, '·' order by o.sort, o.id) into hit from org.centers o
   where o.workspace_id = new.workspace_id and o.id <> new.id
     and (o.name = any(new.aliases) or new.name = any(o.aliases) or o.aliases && new.aliases);
  if hit is not null then
    raise exception using errcode = '23505', constraint = 'centers_alias_clash', detail = hit,
      message = format('센터 이름·옛 이름이 같은 작업공간의 다른 센터(%s)의 이름·옛 이름과 겹칩니다. 한 글자는 한 센터만 가리켜야 합니다.', hit);
  end if;
  return null;
end $$;
create or replace trigger centers_alias_clash after insert or update of workspace_id, name, aliases on org.centers
  for each row execute function org.center_names_free();

-- 6) 권한(0012·0015 와 같게): 서버 함수 역할(whub_app)만 실행, 공개 키(anon·authenticated)와 PUBLIC 은 회수
grant execute on function org.center_aliases_ok(text[]) to whub_app;
grant execute on function org.center_keep_old_name() to whub_app;
grant execute on function org.center_match(text, text) to whub_app;
grant execute on function org.center_names_free() to whub_app;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function org.center_aliases_ok(text[]) from anon, authenticated, public';
    execute 'revoke all on function org.center_keep_old_name() from anon, authenticated, public';
    execute 'revoke all on function org.center_match(text, text) from anon, authenticated, public';
    execute 'revoke all on function org.center_names_free() from anon, authenticated, public';
  end if;
end $$;
