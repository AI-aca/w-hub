// 옛 모의고사 시험·응시·점수 → W-HUB 모의고사(assess) — 4단계 4-D
// 원본: School Record 프로젝트 mock.exams (읽기만). 대상: org.centers(과거 자료용) · people.students/student_aliases/merge_queue · assess.*
// 기준: docs/인수인계/57_구분_기준.md, 작업 카드 docs/tasks/4_모의고사.md 2-2·2-4·4-D, 대조표 51번 7절·17절.
//
// 무엇을 하나
//  1) 센터: 옛 센터 글자마다 와이즈만 센터 명부에서 찾는다(이름이 같거나 '글자(…)' 하나 — 옛 '한강' → '한강(김포)'). 없으면 과거 자료용(kind 'past')으로 만든다.
//     연세국제 작업공간은 보지 않는다(옛 '세종' 은 와이즈만 과거 자료용으로 따로 만든다, 57번 F-3).
//  2) 시험: 옛 시험 한 줄 = W-HUB 시험 하나(legacy_ref 'mock.exams:<id>'). 문항·커트라인(이름 있는 줄)·응시 줄·점수(값 있는 칸만).
//     형성평가(제목에 '형성평가')는 '모의 종합 반영 안 함'(Q-09). 시행일은 옛 값 그대로(9개 모두 빈칸 → 빈칸, Q-08).
//  3) 응시자: 지금 운영 센터 줄 = 명부 학생. (이름,센터 글자)가 옛 사이트의 한 학생(원본 L1507).
//       별칭(people.student_aliases source 'mock', '이름⏐센터글자')이 있으면 그 학생 →
//       없으면 같은 이름(번호 0)·같은 센터의 명부 학생이 하나이고 학년(입학 연도)이 어긋나지 않으면 그 학생에 잇고 별칭만 붙임(학교명은 비교에서 뺌, Q-04 ③) →
//       명부에 없으면 새로 만듦(학년이 있으면 입학 연도). 같은 이름이 둘 이상·학년이 어긋남 = '자동으로 못 맞춤' → 실제 넣기를 막음(원장님 확인 뒤 별칭으로 정함).
//     과거 자료용 센터 줄 = 성적 보존용 기록(student_id 없음, taker_name = 옛 이름 글자). 어떤 학생 구분에도 들어가지 않는다(57번 3절).
//     확인용 목록(people.merge_queue, source 'mock'): 이름 끝 숫자(Q-04 ①)·같은 이름이 다른 센터에도 있음(Q-04 ②). 자동으로 합치지 않는다.
//  4) 다시 돌려도 같은 결과: 옛 시험 내용 지문(hash)이 같으면 건너뜀, 바뀌었고 W-HUB 에서 아무도 안 고쳤으면 새로 채움, W-HUB 에서 고친 시험은 덮지 않음.
//     같은 학년도·차수의 다른 시험이 W-HUB 에 이미 있거나(충돌) 자동으로 못 맞춘 학생이 있으면 아무것도 넣지 않는다(전부 아니면 없음).
//
// 쓰는 법(run.ts):
//   미리 보기(쓰지 않음):  SOURCE_DB_URL=… TARGET_DB_URL=… deno run -A tools/migrate/run.ts plan mock_exams
//                         또는 plan-sql mock_exams <data.json> 를 W-HUB SQL 편집기(읽기 전용)에 붙임
//   시험 실행(되돌림):     run mock_exams        실제 넣기: run mock_exams --apply  (원장님 승인 뒤)
//   되돌리기:              undo-sql mock_exams [--apply]  — 17절 '되돌리기'
// 이름 등 개인정보는 출력하지 않는다(미리 보기·결과는 개수·학년도·차수·센터 이름만).
import type { Job } from "../lib.ts";

const BY = "migrate:mock";
const KEY = String.raw`(s->>'name') || '⏐' || (s->>'center')`;

/** 시험 한 묶음(rows 의 j)에서 대조값을 내는 조각. 원본(extract)과 W-HUB(checkTarget 의 '고친 시험')이 같은 식을 쓴다. */
const arr = (x: string) => String.raw`coalesce((select string_agg(case when jsonb_typeof(v) = 'number' then ((v #>> '{}')::numeric * 10)::bigint::text else '' end, ',' order by o)
  from jsonb_array_elements(${x}) with ordinality q(v, o)), '')`;
const SRC_CHECK = (rows: string) => String.raw`
  with r as (select j from ${rows}),
  st as (select j->>'ref' as ref, s from r, jsonb_array_elements(j->'students') s),
  v as (select (x #>> '{}')::numeric as n from st, jsonb_array_elements((s->'m') || (s->'s')) x where jsonb_typeof(x) = 'number'),
  fp as (select string_agg(ref || ':' || (s->>'key') || ':' || ${arr("s->'m'")} || '|' || ${arr("s->'s'")}, ';' order by ref collate "C", s->>'key' collate "C") as t from st)
  select jsonb_build_object(
    'takers', (select count(*) from st), 'scores', (select count(*) from v), 'score_sum10', (select coalesce((sum(n) * 10)::bigint, 0) from v),
    'items', (select coalesce(sum(jsonb_array_length(j->'items'->'math') + jsonb_array_length(j->'items'->'sci')), 0) from r),
    'cutoffs', (select coalesce(sum(jsonb_array_length(j->'cutoffs')), 0) from r),
    'fp', (select ('x' || substr(md5(coalesce(t, '')), 1, 12))::bit(48)::bigint from fp))`;

const extract = String.raw`
with e as (select id, year, round, config, students from mock.exams),
xr as (
  select jsonb_build_object(
    'ref', 'mock.exams:' || e.id, 'year', e.year, 'round', e.round,
    'title', coalesce(e.config->>'title', ''), 'date', coalesce(e.config->>'date', ''), 'memo', coalesce(e.config->>'memo', ''),
    'conv', jsonb_build_object('math', coalesce(e.config->'conv'->>'math', '1.2'), 'sci', coalesce(e.config->'conv'->>'sci', '2/3')),
    'areas', jsonb_build_object('math', coalesce(e.config->'math'->'areas', '[]'), 'sci', coalesce(e.config->'sci'->'areas', '[]')),
    'items', jsonb_build_object('math', coalesce(e.config->'math'->'items', '[]'), 'sci', coalesce(e.config->'sci'->'items', '[]')),
    'cutoffs', coalesce((select jsonb_agg(jsonb_build_object('name', btrim(c->>'name'), 'math', c->'math', 'sci', c->'sci') order by o)
                         from jsonb_array_elements(e.config->'cutoffs') with ordinality q(c, o) where coalesce(btrim(c->>'name'), '') <> ''), '[]'),
    'students', coalesce((select jsonb_agg(jsonb_build_object(
        'key', coalesce(s->>'id', 'n' || o), 'name', regexp_replace(s->>'name', '\s', '', 'g'),
        'center', regexp_replace(coalesce(s->>'center', ''), '\s', '', 'g'), 'grade', coalesce(s->>'grade', ''),
        'm', coalesce(s->'m', '[]'), 's', coalesce(s->'s', '[]')) order by o)
      from jsonb_array_elements(e.students) with ordinality q(s, o) where coalesce(regexp_replace(s->>'name', '\s', '', 'g'), '') <> ''), '[]')
  ) as j from e
)
select jsonb_build_object(
  'rows', coalesce((select jsonb_agg(j order by (j->>'year')::int, (j->>'round')::int) from xr), '[]'),
  'check', jsonb_build_object('rows', (select count(*) from xr),
    'centers', (select count(distinct s->>'center') from xr, jsonb_array_elements(j->'students') s)) || (${SRC_CHECK("xr")})) as data`;

/** 계획(쓰지 않음). 미리 보기(plan)와 넣기(load)가 같은 식을 쓴다. _in(d) 만 있으면 된다(넣기에서는 임시 표, 미리 보기에서는 CTE). */
const CTE = String.raw`
ex as (
  select x as j, x->>'ref' as ref, (x->>'year')::int as year, (x->>'round')::int as round,
         encode(sha256(convert_to(x::text, 'UTF8')), 'hex') as hash
  from _in, jsonb_array_elements(d->'rows') x
),
xe as (
  select ex.*, a.id as aid,
    case when a.id is null then
           case when exists (select 1 from assess.assessments b where b.workspace_id = 'weiz' and b.kind = 'mock' and b.status = 'active'
                             and b.school_year = ex.year and b.round = ex.round) then 'conflict' else 'new' end
         when a.status = 'active' and a.ver = 1 and a.updated_by = '${BY}'
              and not exists (select 1 from assess.attempt_log l where l.assessment_id = a.id) then
           case when a.config->'migrated'->>'hash' = ex.hash then 'same' else 'refresh' end
         else 'kept' end as action
  from ex left join assess.assessments a on a.workspace_id = 'weiz' and a.kind = 'mock' and a.legacy_ref = ex.ref
),
ct as (select s->>'center' as text, count(*) as n from ex, jsonb_array_elements(j->'students') s group by 1),
cm as (
  select ct.text, ct.n, h.id as center_id, h.name as center_name, coalesce(h.kind, 'past') as kind, h.id is null as fresh, h.hits
  from ct left join lateral (
    select c.id, c.name, c.kind, count(*) over () as hits
    from org.centers c
    where c.workspace_id = 'weiz' and (c.name = ct.text or (left(c.name, length(ct.text) + 1) = ct.text || '('
          and not exists (select 1 from org.centers e2 where e2.workspace_id = 'weiz' and e2.name = ct.text)))
  ) h on true
),
sk as (
  select s->>'name' as name, s->>'center' as ctext, count(*) as n,
    max(case when s->>'grade' = '초6' then ex.year - 1 when s->>'grade' ~ '^중[1-3]$' then ex.year - 1 - substr(s->>'grade', 2)::int end) as entry_max,
    min(case when s->>'grade' = '초6' then ex.year - 1 when s->>'grade' ~ '^중[1-3]$' then ex.year - 1 - substr(s->>'grade', 2)::int end) as entry_min
  from ex, jsonb_array_elements(j->'students') s group by 1, 2
),
sm as (
  select sk.*, cm.center_id, cm.kind, cm.hits,
    (select a.student_id from people.student_aliases a where a.source = 'mock' and a.source_key = sk.name || '⏐' || sk.ctext) as alias_sid,
    array(select p.id from people.students p where p.workspace_id = 'weiz' and p.status = 'active' and p.name = sk.name and p.name_no = 0
          and p.center_id = cm.center_id and cm.kind = 'current' order by p.id) as cands,
    array(select p.entry_year from people.students p where p.workspace_id = 'weiz' and p.status = 'active' and p.name = sk.name and p.name_no = 0
          and p.center_id = cm.center_id and cm.kind = 'current' order by p.id) as cand_years,
    sk.name ~ '\d$' as digit,
    exists (select 1 from sk o where o.name = sk.name and o.ctext <> sk.ctext) as other_center
  from sk join cm on cm.text = sk.ctext
),
sd as (
  select sm.*,
    case when kind <> 'current' then 'keep'
         when alias_sid is not null then 'alias'
         when cardinality(cands) > 1 then 'ambiguous'
         when cardinality(cands) = 1 and (cand_years[1] is null or entry_max is null or (entry_max = entry_min and entry_max = cand_years[1])) then 'link'
         when cardinality(cands) = 1 then 'ambiguous'
         when entry_max is distinct from entry_min then 'ambiguous'
         else 'new' end as action
  from sm
)`;

const plan = String.raw`${CTE},
w as (select * from xe where action in ('new', 'refresh')),
wst as (select w.ref, s from w, jsonb_array_elements(w.j->'students') s)
select jsonb_build_object(
  'exams', (select jsonb_agg(jsonb_build_object('ref', ref, 'year', year, 'round', round, 'title', j->>'title', 'action', action,
              'takers', jsonb_array_length(j->'students'),
              'our', (select count(*) from jsonb_array_elements(j->'students') s join cm on cm.text = s->>'center' where cm.kind = 'current'),
              'keep', (select count(*) from jsonb_array_elements(j->'students') s join cm on cm.text = s->>'center' where cm.kind <> 'current'),
              'scores', (select count(*) from jsonb_array_elements(j->'students') s, jsonb_array_elements((s->'m') || (s->'s')) v where jsonb_typeof(v) = 'number'),
              'items', jsonb_array_length(j->'items'->'math') + jsonb_array_length(j->'items'->'sci'),
              'cutoffs', jsonb_array_length(j->'cutoffs')) order by year, round) from xe),
  'exam_actions', (select jsonb_object_agg(action, n) from (select action, count(*) as n from xe group by 1) q),
  'centers', jsonb_build_object('texts', (select count(*) from cm), 'current', (select count(*) from cm where kind = 'current'),
     'past_existing', (select count(*) from cm where kind = 'past' and not fresh), 'past_new', (select count(*) from cm where fresh),
     'ambiguous', (select count(*) from cm where hits > 1),
     'map', (select jsonb_agg(jsonb_build_object('text', text, 'to', coalesce(center_name, text), 'kind', kind, 'new', fresh, 'rows', n) order by kind, text) from cm)),
  'takers', jsonb_build_object(
     'our_keys', (select count(*) from sd where kind = 'current'), 'our_rows', (select coalesce(sum(n), 0) from sd where kind = 'current'),
     'keep_keys', (select count(*) from sd where kind <> 'current'), 'keep_rows', (select coalesce(sum(n), 0) from sd where kind <> 'current'),
     'by_action', (select jsonb_object_agg(action, k) from (select action, count(*) as k from sd group by 1) q),
     'new_students', (select count(*) from (select distinct name, center_id from sd where action = 'new') q),
     'roster_linked', (select count(distinct c) from sd, unnest(case when action = 'link' then cands end) c),
     'roster_active', (select count(*) from people.students where workspace_id = 'weiz' and status = 'active'),
     'roster_same_name_any_center', (select count(*) from sd where kind = 'current' and exists (
        select 1 from people.students p where p.workspace_id = 'weiz' and p.status = 'active' and p.name = sd.name)),
     'ambiguous_no', (select jsonb_agg(no order by no) from (select row_number() over (order by ctext collate "C", name collate "C") as no, action from sd where kind = 'current') q where action = 'ambiguous'),
     'digit_keys', jsonb_build_object('our', (select count(*) from sd where digit and kind = 'current'), 'keep', (select count(*) from sd where digit and kind <> 'current')),
     'same_name_other_center', jsonb_build_object('our', (select count(*) from sd where other_center and kind = 'current'), 'keep', (select count(*) from sd where other_center and kind <> 'current'))),
  'write', jsonb_build_object('exams', (select count(*) from w), 'takers', (select count(*) from wst),
     'scores', (select count(*) from wst, jsonb_array_elements((s->'m') || (s->'s')) v where jsonb_typeof(v) = 'number')),
  'blockers', jsonb_build_object('conflict_exams', (select coalesce(jsonb_agg(jsonb_build_object('year', year, 'round', round)), '[]') from xe where action = 'conflict'),
     'ambiguous_takers', (select count(*) from sd where action = 'ambiguous'), 'ambiguous_centers', (select count(*) from cm where hits > 1))
) as plan`;

const load = String.raw`
create temp table _xe on commit drop as with ${CTE} select ref, year, round, hash, j, aid, action from xe;
do $b$ declare n int; m int; begin
  select count(*) into n from _xe where action = 'conflict';
  if n > 0 then raise exception '같은 학년도·차수 시험이 W-HUB 에 이미 있어(옛 자료가 아닌 시험) 아무것도 넣지 않았습니다: %건', n; end if;
end $b$;
create temp table _cm0 on commit drop as with ${CTE} select text, n, center_id, kind, fresh, hits from cm;
do $b$ begin
  if exists (select 1 from _cm0 where hits > 1) then raise exception '센터 글자가 명부의 여러 센터에 맞아 정할 수 없습니다. 아무것도 넣지 않았습니다.'; end if;
end $b$;
insert into org.centers (workspace_id, name, sort, kind)
  select 'weiz', text, 100 + row_number() over (order by text collate "C"), 'past' from _cm0 where fresh
  on conflict (workspace_id, name) do nothing;
create temp table _sd on commit drop as with ${CTE} select name, ctext, n, entry_max, center_id, kind, alias_sid, cands, digit, other_center, action from sd;
do $b$ declare n int; begin
  select count(*) into n from _sd where action = 'ambiguous';
  if n > 0 then raise exception '명부 학생과 자동으로 맞출 수 없는 응시자(같은 이름 여럿·학년 다름)가 %명 있어 아무것도 넣지 않았습니다. 미리 보기로 번호를 보고 원장님 확인 뒤 별칭으로 정하세요.', n; end if;
  if exists (select 1 from _sd where center_id is null) then raise exception '센터를 만들지 못한 줄이 있습니다.'; end if;
end $b$;
-- 명부에 없는 우리 센터 응시자 → 새 학생(한 센터에 같은 이름은 한 사람). 학년이 있으면 입학 연도.
insert into people.students (workspace_id, name, center_id, entry_year, created_by, updated_by)
  select 'weiz', name, center_id, max(entry_max), '${BY}', '${BY}' from _sd where action = 'new' group by name, center_id;
insert into people.student_aliases (student_id, source, source_key)
  select (select p.id from people.students p where p.workspace_id = 'weiz' and p.status = 'active' and p.name = sd.name and p.name_no = 0 and p.center_id = sd.center_id),
         'mock', sd.name || '⏐' || sd.ctext
  from _sd sd where sd.action in ('new', 'link')
  on conflict (source, source_key) do nothing;
insert into people.merge_queue (workspace_id, source, source_key, payload, candidates, reason)
  select 'weiz', 'mock', sd.name || '⏐' || sd.ctext,
         jsonb_build_object('rows', sd.n, 'kind', sd.kind, 'student_id', (select a.student_id from people.student_aliases a where a.source = 'mock' and a.source_key = sd.name || '⏐' || sd.ctext)),
         coalesce((select array_agg(a.student_id) from people.student_aliases a where a.source = 'mock' and a.source_key = sd.name || '⏐' || sd.ctext), '{}'),
         case when sd.digit then '이름 끝 숫자(동명이인 표시일 수 있음, Q-04 ①)' else '같은 이름이 다른 센터에도 있음(같은 사람인지 확인, Q-04 ②)' end
  from _sd sd where (sd.digit or sd.other_center)
    and not exists (select 1 from people.merge_queue q where q.source = 'mock' and q.source_key = sd.name || '⏐' || sd.ctext);
-- 시험: 새로 채울 시험(refresh)은 내용을 비우고, 새 시험은 만든다
delete from assess.attempts where assessment_id in (select aid from _xe where action = 'refresh');
delete from assess.sections where assessment_id in (select aid from _xe where action = 'refresh');
delete from assess.cutoffs where assessment_id in (select aid from _xe where action = 'refresh');
create temp table _cfg on commit drop as
  select ref, jsonb_build_object('conv', j->'conv', 'memo', j->>'memo', 'areas', j->'areas', 'migrated', jsonb_build_object('ref', ref, 'hash', hash)) as config,
         left(j->>'title', 100) as title, case when j->>'date' ~ '^\d{4}-\d{2}-\d{2}$' then (j->>'date')::date end as date,
         position('형성평가' in j->>'title') = 0 as in_total
  from _xe where action in ('new', 'refresh');
update assess.assessments a set school_year = x.year, round = x.round, title = c.title, date = c.date, config = c.config, in_mock_total = c.in_total, updated_at = now()
  from _xe x join _cfg c on c.ref = x.ref where a.id = x.aid and x.action = 'refresh';
insert into assess.assessments (workspace_id, kind, school_year, round, title, date, config, in_mock_total, legacy_ref, created_by, updated_by)
  select 'weiz', 'mock', x.year, x.round, c.title, c.date, c.config, c.in_total, x.ref, '${BY}', '${BY}'
  from _xe x join _cfg c on c.ref = x.ref where x.action = 'new' order by x.year, x.round;
create temp table _xa on commit drop as
  select x.ref, x.year, x.round, x.j, a.id as eid from _xe x join assess.assessments a on a.workspace_id = 'weiz' and a.kind = 'mock' and a.legacy_ref = x.ref
  where x.action in ('new', 'refresh');
insert into assess.sections (assessment_id, key, name, sort)
  select x.eid, v.k, v.n, v.o from _xa x, (values ('math', '수학', 0), ('sci', '과학', 1)) v(k, n, o);
insert into assess.items (assessment_id, section_id, no, area, max, sort)
  select x.eid, s.id, it->>'no', coalesce(it->>'area', ''), coalesce((it->>'max')::numeric, 0), o - 1
  from _xa x join assess.sections s on s.assessment_id = x.eid, jsonb_array_elements(x.j->'items'->s.key) with ordinality q(it, o)
  order by x.eid, s.sort, o;
insert into assess.cutoffs (assessment_id, name, math, sci, total, sort)
  select x.eid, left(c->>'name', 60), (c->>'math')::numeric, (c->>'sci')::numeric,
         case when jsonb_typeof(c->'math') = 'number' or jsonb_typeof(c->'sci') = 'number' then coalesce((c->>'math')::numeric, 0) + coalesce((c->>'sci')::numeric, 0) end, o - 1
  from _xa x, jsonb_array_elements(x.j->'cutoffs') with ordinality q(c, o);
-- 응시 줄: 원본 순서 그대로(종합성적 번호). 우리 센터 = 명부 학생(별칭), 과거 자료용 센터 = 보존용 기록
insert into assess.attempts (assessment_id, center_id, student_id, taker_name, grade_at, legacy_ref, created_by, updated_by)
  select x.eid, cm.id, case when cm.kind = 'current' then al.student_id end, case when cm.kind = 'current' then '' else left(s->>'name', 40) end,
         case when s->>'grade' in ('초6', '중1', '중2', '중3') then s->>'grade' end, left(s->>'key', 80), '${BY}', '${BY}'
  from _xa x cross join lateral jsonb_array_elements(x.j->'students') with ordinality q(s, o)
  join _sd sd on sd.name = s->>'name' and sd.ctext = s->>'center'
  join org.centers cm on cm.id = sd.center_id
  left join people.student_aliases al on al.source = 'mock' and al.source_key = ${KEY}
  order by x.year, x.round, o;
do $b$ begin
  if exists (select 1 from assess.attempts a join _xa x on x.eid = a.assessment_id join org.centers c on c.id = a.center_id where c.kind = 'current' and a.student_id is null) then
    raise exception '우리 센터 응시 줄에 명부 학생이 비었습니다. 아무것도 넣지 않았습니다.';
  end if;
end $b$;
insert into assess.item_scores (attempt_id, item_id, score, updated_by)
  select a.id, i.id, (v #>> '{}')::numeric, '${BY}'
  from _xa x
  cross join lateral jsonb_array_elements(x.j->'students') st(s)
  join assess.attempts a on a.assessment_id = x.eid and a.legacy_ref = left(st.s->>'key', 80)
  cross join (values ('math', 'm'), ('sci', 's')) k(sec, f)
  join assess.sections sc on sc.assessment_id = x.eid and sc.key = k.sec
  cross join lateral jsonb_array_elements(st.s->k.f) with ordinality q(v, o)
  join assess.items i on i.section_id = sc.id and i.sort = q.o - 1
  where jsonb_typeof(q.v) = 'number'`;

/** W-HUB 쪽 대조값: 옮긴 시험은 W-HUB 표에서 다시 세고, W-HUB 에서 고쳐 건너뛴 시험(kept)만 옛 자료로 센다(덮지 않았으므로). */
const checkTarget = String.raw`
with mine as (select x.ref, a.id from _xe x join assess.assessments a on a.workspace_id = 'weiz' and a.kind = 'mock' and a.legacy_ref = x.ref where x.action <> 'kept'),
att as (select m.ref, t.id, t.legacy_ref as key from mine m join assess.attempts t on t.assessment_id = m.id),
sc as (select s.score from att join assess.item_scores s on s.attempt_id = att.id where s.score is not null),
arr as (
  select att.ref, att.key, sec.key as sk, coalesce(string_agg(coalesce((s.score * 10)::bigint::text, ''), ',' order by i.sort), '') as t
  from att join mine m on m.ref = att.ref join assess.sections sec on sec.assessment_id = m.id
  left join assess.items i on i.section_id = sec.id left join assess.item_scores s on s.attempt_id = att.id and s.item_id = i.id
  group by 1, 2, 3
),
kept as (select j from _xe where action = 'kept'),
kst as (select j->>'ref' as ref, s from kept, jsonb_array_elements(j->'students') s),
fpl as (
  select att.ref || ':' || att.key || ':' || coalesce((select t from arr where arr.ref = att.ref and arr.key = att.key and sk = 'math'), '')
         || '|' || coalesce((select t from arr where arr.ref = att.ref and arr.key = att.key and sk = 'sci'), '') as line, att.ref, att.key from att
  union all
  select ref || ':' || (s->>'key') || ':' || ${arr("s->'m'")} || '|' || ${arr("s->'s'")}, ref, s->>'key' from kst
),
k as (${SRC_CHECK("kept")})
select jsonb_build_object(
  'rows', (select count(*) from _xe),
  'centers', (select count(*) from (select distinct s->>'center' as t from _xe, jsonb_array_elements(j->'students') s) q
              where exists (select 1 from org.centers c where c.workspace_id = 'weiz' and (c.name = q.t or left(c.name, length(q.t) + 1) = q.t || '('))),
  'takers', (select count(*) from att) + ((select * from k)->>'takers')::int,
  'scores', (select count(*) from sc) + ((select * from k)->>'scores')::int,
  'score_sum10', (select coalesce((sum(score) * 10)::bigint, 0) from sc) + ((select * from k)->>'score_sum10')::bigint,
  'items', (select count(*) from assess.items i join mine m on m.id = i.assessment_id) + ((select * from k)->>'items')::int,
  'cutoffs', (select count(*) from assess.cutoffs c join mine m on m.id = c.assessment_id) + ((select * from k)->>'cutoffs')::int,
  'fp', (select ('x' || substr(md5(coalesce(string_agg(line, ';' order by ref collate "C", key collate "C"), '')), 1, 12))::bit(48)::bigint from fpl))`;

/** 넣은 뒤 결과 요약(개수만) */
const report = String.raw`select jsonb_build_object(
  'exam_actions', (select jsonb_object_agg(action, n) from (select action, count(*) as n from _xe group by 1) q),
  'centers_new', (select count(*) from _cm0 where fresh),
  'takers_by_action', (select jsonb_object_agg(action, n) from (select action, count(*) as n from _sd group by 1) q),
  'students_new', (select count(*) from (select distinct name, center_id from _sd where action = 'new') q),
  'merge_queue_open', (select count(*) from people.merge_queue where source = 'mock' and status = 'open'))`;

/** 되돌리기(17절). 옮기기가 넣은 것만 지운다: W-HUB 에서 아무도 고치지 않은 옮긴 시험, 옮기기가 만든 학생(다른 기록이 없을 때), mock 별칭·확인 목록, 쓰지 않는 과거 자료용 센터.
 *  W-HUB 에서 고친 시험·다른 기록이 붙은 학생은 남기고 개수를 알린다. 한 트랜잭션. */
export const UNDO = String.raw`
create temp table _ua on commit drop as
  select a.id, (a.ver = 1 and a.updated_by = '${BY}' and not exists (select 1 from assess.attempt_log l where l.assessment_id = a.id)) as clean
  from assess.assessments a where a.workspace_id = 'weiz' and a.kind = 'mock' and a.legacy_ref like 'mock.exams:%';
delete from assess.assessments where id in (select id from _ua where clean);
create temp table _us on commit drop as
  select p.id from people.students p where p.workspace_id = 'weiz' and p.created_by = '${BY}'
    and not exists (select 1 from assess.attempts t where t.student_id = p.id)
    and not exists (select 1 from class.enrollments e where e.student_id = p.id)
    and not exists (select 1 from people.student_tracks k where k.student_id = p.id)
    and not exists (select 1 from people.student_aliases x where x.student_id = p.id and x.source <> 'mock')
    and p.ver = 1;
delete from people.student_aliases where source = 'mock' and not exists (
  select 1 from assess.attempts t join assess.assessments a on a.id = t.assessment_id where t.student_id = student_aliases.student_id and a.legacy_ref like 'mock.exams:%');
delete from people.students where id in (select id from _us);
delete from people.merge_queue where source = 'mock' and status = 'open';
delete from org.centers c where c.workspace_id = 'weiz' and c.kind = 'past'
  and not exists (select 1 from assess.attempts t where t.center_id = c.id)
  and not exists (select 1 from people.students p where p.center_id = c.id)
  and not exists (select 1 from org.staff s where s.center_id = c.id)
  and not exists (select 1 from org.schools s where s.center_id = c.id)
  and not exists (select 1 from core.memberships m where c.id = any(m.center_ids));
select jsonb_build_object(
  'exams_removed', (select count(*) from _ua where clean), 'exams_kept_edited', (select count(*) from _ua where not clean),
  'students_removed', (select count(*) from _us),
  'students_left_from_migration', (select count(*) from people.students where workspace_id = 'weiz' and created_by = '${BY}'),
  'past_centers_left', (select count(*) from org.centers where workspace_id = 'weiz' and kind = 'past')) as undo`;

const job: Job = {
  id: "mock_exams",
  source: "School Record · mock.exams",
  target: "org.centers(과거 자료용) · people.students/aliases/merge_queue · assess.*(모의)",
  extract,
  load,
  checkTarget,
  plan,
  report,
  undo: UNDO,
};
export default job;
