-- 실전특강 다음 학기: 반 예정과 학생 담임을 더하는 문장(총괄이 실제 DB 에서 한 번). 이름이 아니라 번호(id)를 받는다 — 아래 값 목록은 가상 번호 예다.
--   화면에서 하는 길(같은 결과 — tests/server/next_term_put_test.ts 가 줄마다 견줌):
--     1) 과정에 아직 없는 학생: 학생·반편성 › [+ 학생 넣기] → 과정 등록 줄(반은 빈 칸)
--     2) 학생·반편성 › '새 학기 반' › 다음 반 고르기 › [임시 저장] → 반 예정 줄
--     3) 다음 학기를 고르고 학생·반편성 › '지금 반' 표의 담임 칸 → 그 학기의 학생 담임 줄
--   1) 이 먼저인 까닭: 등록 줄이 없으면 '새 학기 반' 표에 그 학생이 안 보이고, [새 학기에 넣기]가 반 이력 없이 등록해 앞 학기에도 그 반이던 학생으로 보인다.
--   더하기만 한다: 이미 있는 줄은 값이 달라도 그대로 두고 끝의 표에 수로 알린다. 두 번 돌리면 두 번째는 더하는 것이 없다.
--   [새 학기에 넣기]는 하지 않는다(화면에서 누른다). 하나라도 맞지 않으면 까닭을 알리고 아무것도 넣지 않는다.
begin;
set local lock_timeout = '5s';
create temp table _put (term_id bigint, n_class int, n_home int) on commit drop;
create temp table _cls (student_id uuid, class_name text) on commit drop;
create temp table _home (student_id uuid, staff_id uuid) on commit drop;
-- [값 시작] 다음 학기 번호, 아래 두 목록의 줄 수(잘려 붙은 목록을 막으려고 따로 적는다)
insert into _put values (1, 1, 2);
-- 반 예정: 학생 번호, 반 이름(그 과정의 보이는 반)
insert into _cls values
  ('00000000-0000-4000-8000-000000000001', '가상 3반');
-- 담임: 학생 번호, 선생님 번호
insert into _home values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-9000-000000000001'),
  ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-9000-000000000002');
-- [값 끝]

select pg_advisory_xact_lock(hashtext('class-next|' || term_id)) from _put; -- 화면 저장(nextPlace · nextApply)과 같은 잠금
create temp table _t on commit drop as -- 다음 학기와 그 과정. 이번 학기(from_term_id)는 이미 넣어 둔 반 예정이 가리키는 학기
  select t.id as term_id, t.name as term, t.starts_on, t.sort, c.id as course_id, c.name as course, c.workspace_id as ws,
    (select case when count(distinct coalesce(n.from_term_id, 0)) = 1 then max(n.from_term_id) end from class.next_places n where n.term_id = t.id) as from_term_id
  from _put p join class.terms t on t.id = p.term_id join class.courses c on c.id = t.course_id;
select 1 from people.students where id in (select student_id from _cls union select student_id from _home) order by id for share; -- 학생 보관과 차례를 정함
select 1 from class.enrollments e join _t on _t.course_id = e.course_id where e.student_id in (select student_id from _cls union select student_id from _home) order by e.student_id for update of e;
do $$
declare bad int;
begin
  if (select count(*) from _put) <> 1 or (select count(*) from _t) <> 1 then raise exception '다음 학기를 찾지 못했습니다. 아무것도 넣지 않았습니다.'; end if;
  if (select count(*) from _cls) <> (select n_class from _put) or (select count(*) from _home) <> (select n_home from _put) then
    raise exception '목록의 줄 수가 적어 둔 수와 다릅니다(반 예정 %줄 · 담임 %줄). 아무것도 넣지 않았습니다.', (select count(*) from _cls), (select count(*) from _home); end if;
  if (select count(distinct student_id) from _cls) <> (select count(*) from _cls) or (select count(distinct student_id) from _home) <> (select count(*) from _home) then
    raise exception '한 학생이 두 줄에 있거나 학생 번호가 빈 줄이 있습니다. 아무것도 넣지 않았습니다.'; end if;
  if (select from_term_id from _t) is null then raise exception '이미 넣어 둔 반 예정이 가리키는 이번 학기가 하나가 아닙니다. 아무것도 넣지 않았습니다.'; end if;
  if not exists (select 1 from _t join class.terms f on f.id = _t.from_term_id where f.course_id = _t.course_id and f.starts_on < _t.starts_on) then
    raise exception '이번 학기와 다음 학기가 같은 과정이 아니거나 시작일 차례가 맞지 않습니다. 아무것도 넣지 않았습니다.'; end if;
  select count(*) into bad from (select student_id from _cls union select student_id from _home) x
    where not exists (select 1 from people.students s join _t on _t.ws = s.workspace_id where s.id = x.student_id and s.status = 'active');
  if bad > 0 then raise exception '이 작업공간에 없거나 보관한 학생이 %명 있습니다. 아무것도 넣지 않았습니다.', bad; end if;
  select count(*) into bad from _cls x where (select count(*) from class.classes k join _t on _t.course_id = k.course_id where k.active and k.name = x.class_name) <> 1;
  if bad > 0 then raise exception '반 이름을 찾지 못한 줄이 %줄 있습니다. 아무것도 넣지 않았습니다.', bad; end if;
  select count(*) into bad from _home x where not exists (select 1 from org.staff s join _t on _t.ws = s.workspace_id where s.id = x.staff_id);
  if bad > 0 then raise exception '이 작업공간에 없는 선생님이 적힌 줄이 %줄 있습니다. 아무것도 넣지 않았습니다.', bad; end if;
  select count(*) into bad from class.enrollments e join _t on _t.course_id = e.course_id where e.status = 'left' and e.student_id in (select student_id from _cls union select student_id from _home);
  if bad > 0 then raise exception '그만둔 학생이 %명 있습니다([다시 수강]이 먼저입니다). 아무것도 넣지 않았습니다.', bad; end if;
  select count(*) into bad from _home x where not exists (select 1 from _cls k where k.student_id = x.student_id)
    and not exists (select 1 from class.next_places n join _t on _t.term_id = n.term_id where n.student_id = x.student_id);
  if bad > 0 then raise exception '담임 목록에 다음 학기 반 예정이 없는 학생이 %명 있습니다. 아무것도 넣지 않았습니다.', bad; end if;
  select count(*) into bad from _home x where not exists (select 1 from _cls k where k.student_id = x.student_id)
    and not exists (select 1 from class.enrollments e join _t on _t.course_id = e.course_id where e.student_id = x.student_id);
  if bad > 0 then raise exception '담임 목록에 이 과정 수강생이 아닌 학생이 %명 있습니다. 아무것도 넣지 않았습니다.', bad; end if;
end $$;

-- 1) 과정 등록([+ 학생 넣기] = rosterAdd). 반은 빈 칸
create temp table _new on commit drop as select x.student_id from _cls x where not exists (select 1 from class.enrollments e join _t on _t.course_id = e.course_id where e.student_id = x.student_id);
insert into class.enrollments (course_id, student_id, updated_by) select course_id, student_id, 'migrate:next_term_put' from _new, _t;
insert into core.audit_log (email, workspace_id, area, action, detail)
  select 'migrate:next_term_put', ws, 'class', '수강생 추가', jsonb_build_object('what', '수강 추가', 'course_id', course_id, 'course', course, 'student_id', student_id, 'changes', jsonb_build_object('과정', jsonb_build_array('', course))) from _new, _t;
insert into class.change_log (workspace_id, course_id, target, kind, field, student_id, before, after, label, email)
  select ws, course_id, 'roster', 'add', '', student_id, 'null'::jsonb, to_jsonb(course), left(course, 200), 'migrate:next_term_put' from _new, _t;

-- 2) 반 예정([임시 저장] = nextPlace)
create temp table _p on commit drop as
  select x.student_id, k.id as class_id, n.student_id is not null as had, n.student_id is not null and (n.class_id is distinct from k.id or n.paused) as differs
  from _cls x cross join _t join class.classes k on k.course_id = _t.course_id and k.active and k.name = x.class_name left join class.next_places n on n.term_id = _t.term_id and n.student_id = x.student_id;
insert into class.next_places (term_id, student_id, class_id, from_term_id, updated_by) select term_id, student_id, class_id, from_term_id, 'migrate:next_term_put' from _p, _t where not had;
insert into core.audit_log (email, workspace_id, area, action, detail)
  select 'migrate:next_term_put', ws, 'class', '새학기 반 예정 저장', jsonb_build_object('term', term_id, 'from_term', from_term_id, 'saved', n, 'removed', 0) from _t, (select count(*) as n from _p where not had) x where n > 0;

-- 3) 학생 담임('지금 반' 표의 담임 칸 = rosterSave). was = 넣기 전에 이 학기에서 보이던 담임: 가까운 앞 학기에 적은 줄, 없으면 과정에 적힌 담임(lib/class_term_home.ts heir)
create temp table _h on commit drop as
  select x.student_id, x.staff_id, s.name as staff, o.student_id is not null as had, o.student_id is not null and o.staff_id is distinct from x.staff_id as differs,
    case when p.hit then p.staff_id else e.homeroom_staff_id end as was
  from _home x cross join _t join org.staff s on s.id = x.staff_id join class.enrollments e on e.course_id = _t.course_id and e.student_id = x.student_id
    left join class.term_student_homerooms o on o.term_id = _t.term_id and o.student_id = x.student_id
    left join lateral (select true as hit, h.staff_id from class.term_student_homerooms h join class.terms f on f.id = h.term_id
      where h.student_id = x.student_id and f.course_id = _t.course_id and f.id <> _t.term_id
        and (coalesce(f.starts_on, 'infinity'::date), f.sort, f.id) < (coalesce(_t.starts_on, 'infinity'::date), _t.sort, _t.term_id)
      order by coalesce(f.starts_on, 'infinity'::date) desc, f.sort desc, f.id desc limit 1) p on true;
insert into class.term_student_homerooms (term_id, student_id, staff_id, updated_by) select term_id, student_id, staff_id, 'migrate:next_term_put' from _h, _t where not had;
update class.enrollments e set scores = '{"alg":null,"geo":null,"com":null,"total":null}'::jsonb || e.scores, ver = e.ver + 1, updated_at = now(), updated_by = 'migrate:next_term_put'
  from _h, _t where not _h.had and e.course_id = _t.course_id and e.student_id = _h.student_id; -- 점수는 빈 칸 이름만 채운다(화면 저장과 같은 꼴 — 있는 값은 그대로)
insert into core.audit_log (email, workspace_id, area, action, detail)
  select 'migrate:next_term_put', ws, 'class', '수강생 저장', jsonb_build_object('what', '수강생 저장', 'course_id', course_id, 'course', course, 'student_id', student_id,
    'changes', jsonb_build_object('담임', jsonb_build_array(case when was = staff_id then staff || '(이어받음)' else coalesce((select name from org.staff w where w.id = was), '') end, staff))) from _h, _t where not had;
insert into class.change_log (workspace_id, course_id, term_id, target, kind, field, student_id, before, after, row_new, label, email)
  select ws, course_id, term_id, 'roster', 'edit', 'homeroom_staff_id', student_id, coalesce((select jsonb_build_object('id', w.id, 'name', w.name) from org.staff w where w.id = was), 'null'::jsonb),
    jsonb_build_object('id', staff_id, 'name', staff), true, left(term, 200), 'migrate:next_term_put' from _h, _t where not had and was is distinct from staff_id;

-- 끝의 표: 더한 수 · 건너뛴 수(이미 있음) · 그 가운데 값이 목록과 다른 수(0 이어야 한다) · 넣은 뒤 이 학기 전체 수
select 무엇, 더함, 건너뜀, 값이_다름, 넣은_뒤_전체 from (
  select 1 as no, '과정 등록' as 무엇, (select count(*) from _new) as 더함, (select count(*) from _cls) - (select count(*) from _new) as 건너뜀, 0::bigint as 값이_다름,
    (select count(*) from class.enrollments e join _t on _t.course_id = e.course_id where e.status <> 'left') as 넣은_뒤_전체
  union all select 2, '반 예정', count(*) filter (where not had), count(*) filter (where had), count(*) filter (where differs), (select count(*) from class.next_places n join _t on _t.term_id = n.term_id) from _p
  union all select 3, '학생 담임', count(*) filter (where not had), count(*) filter (where had), count(*) filter (where differs), (select count(*) from class.term_student_homerooms n join _t on _t.term_id = n.term_id) from _h
) x order by no;
commit;

-- 되돌리기(필요할 때만 따로 · [새 학기에 넣기]를 누르기 전에만): 이 문장이 더한 줄만 지운다. 그 뒤 화면에서 고친 줄은 남는다. 바뀐 내역과 감사 기록은 그대로 둔다.
--   delete from class.term_student_homerooms where updated_by = 'migrate:next_term_put';
--   delete from class.next_places where updated_by = 'migrate:next_term_put' and applied_at is null;
--   delete from class.enrollments e using core.audit_log l where l.email = 'migrate:next_term_put' and l.action = '수강생 추가' and e.student_id = (l.detail->>'student_id')::uuid and e.course_id = (l.detail->>'course_id')::bigint
--     and e.class_id is null and not exists (select 1 from class.next_places n join class.terms t on t.id = n.term_id where t.course_id = e.course_id and n.student_id = e.student_id)
--     and not exists (select 1 from class.class_moves m where m.course_id = e.course_id and m.student_id = e.student_id);
