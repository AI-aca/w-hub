// 옛 모의고사 시험·응시·점수 → W-HUB 모의고사(assess) — 4단계 4-D
// 원본: School Record 프로젝트 mock.exams (읽기만). 대상: org.centers(과거 자료용) · people.students/student_aliases/merge_queue · assess.*
// 기준: docs/인수인계/57_구분_기준.md, 작업 카드 docs/tasks/4_모의고사.md 2-2·2-4·4-D, 대조표 51번 7절·17절.
//
// 무엇을 하나
//  1) 센터: 옛 센터 글자마다 작업공간 A 센터 명부에서 찾는다(DB 함수 org.center_match(0021) — 이름이나 옛 이름 목록 aliases 에 그 글자가 든 센터,
//     지금 운영 센터가 먼저, 이름의 꼴은 보지 않음. 둘 이상이면 막음). 없으면 과거 자료용(kind 'past')으로 만든다.
//     작업공간 B은 보지 않는다(옛 '별빛' 은 작업공간 A 과거 자료용으로 따로 만든다, 57번 F-3).
//  2) 시험: 옛 시험 한 줄 = W-HUB 시험 하나(legacy_ref 'mock.exams:<id>'). 문항·커트라인(이름 있는 줄)·응시 줄(옛 순서 = NO)·점수(값 있는 칸만).
//     형성평가(제목에 '형성평가')는 '모의 종합 반영 안 함'(Q-09). 시행일은 옛 값 그대로(9개 모두 빈칸 → 빈칸, Q-08).
//  3) 응시자 — (이름, 센터 글자)가 옛 사이트의 한 학생(원본 L1507). 차례로:
//       원장님 확인 결과(opts.decide: 학년도·차수·NO → 명부 학생 번호 | 'new' | 'keep') →
//       별칭(people.student_aliases source 'mock', '이름⏐센터글자') →
//       과거 자료용 센터면 보존용 기록 →
//       같은 이름(번호 0)·같은 센터의 사용 중 명부 학생이 하나이고 학년(입학 연도)이 어긋나지 않으면 잇기(학교명은 비교 안 함, Q-04 ③) →
//       같은 이름이 둘 이상·학년 어긋남·같은 이름 명부 학생이 다른 센터나 보관 상태에 있음(검수 M-2) = '자동으로 못 맞춤'(넣기를 막음) →
//       명부에 없으면: opts.new_students 에 든 학년도(그 학생이 본 마지막 학년도)면 새 학생, 아니면(기본) 우리 센터의 보존용 기록.
//     보존용 기록 = student_id 없음, taker_name = 옛 이름 글자. 어떤 학생 구분에도 들어가지 않는다(57번 3절).
//     나중에 확인 결과로 학생이 정해지면 다시 돌릴 때 이미 넣은 보존용 줄을 그 학생에 잇는다(칸 기록 'link').
//     확인 목록(people.merge_queue, source 'mock'): 이름 끝 숫자(Q-04 ①)·같은 이름이 다른 센터에도 있음(Q-04 ②). 자동으로 합치지 않는다.
//  4) 다시 돌려도 같은 결과: 옛 시험 내용 지문이 같으면 건너뜀(same), 바뀌었고 W-HUB 에서 아무도 안 고쳤으면 새로 채움(refresh), 고친 시험은 덮지 않음(kept).
//     분류 전에 서버와 같은 순서로 잠근다: 학년도·차수 잠금(lockRound) → 옛 자료 시험 줄(검수 M-1·L-4). 선생님 저장과 겹치면 서로 기다린다.
//  5) 막는 경우(아무것도 넣지 않음): 같은 차수 다른 시험·자동으로 못 맞춘 학생·잘못된 확인 결과·한 시험에 같은 학생 두 줄(검수 L-5)·
//     옛 시험 응시 줄이 줄거나 빔(검수 L-3, --allow-shrink 없이는)·여러 센터에 맞는 센터 글자·보존용 줄을 이을 때 그 시험에 그 학생 줄이 이미 있음.
// 개인정보: 자료는 매개변수로만 들어온다(lib.ts). 오류 문장에는 개수만, 미리 보기·확인 목록에는 학년도·차수·NO·센터·학생 번호만.
import type { Job } from "../lib.ts";

const BY = "migrate:mock";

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
        'key', coalesce(s->>'id', 'n' || o), 'no', o, 'name', regexp_replace(s->>'name', '\s', '', 'g'),
        'center', regexp_replace(coalesce(s->>'center', ''), '\s', '', 'g'), 'grade', coalesce(s->>'grade', ''),
        'm', coalesce(s->'m', '[]'), 's', coalesce(s->'s', '[]')) order by o)
      from jsonb_array_elements(e.students) with ordinality q(s, o) where coalesce(regexp_replace(s->>'name', '\s', '', 'g'), '') <> ''), '[]')
  ) as j from e
)
select jsonb_build_object(
  'rows', coalesce((select jsonb_agg(j order by (j->>'year')::int, (j->>'round')::int) from xr), '[]'),
  'check', jsonb_build_object('rows', (select count(*) from xr),
    'centers', (select count(distinct s->>'center') from xr, jsonb_array_elements(j->'students') s)) || (${SRC_CHECK("xr")})) as data`;

/** 한 글자 차이(바꿈·넣기·빼기 하나) */
const ONE_CHAR = (a: string, b: string) => String.raw`(${a} <> ${b} and (
  (length(${a}) = length(${b}) and (select count(*) from generate_series(1, length(${a})) i where substr(${a}, i, 1) <> substr(${b}, i, 1)) = 1)
  or (length(${a}) = length(${b}) + 1 and exists (select 1 from generate_series(1, length(${a})) i where overlay(${a} placing '' from i for 1) = ${b}))
  or (length(${b}) = length(${a}) + 1 and exists (select 1 from generate_series(1, length(${b})) i where overlay(${b} placing '' from i for 1) = ${a}))))`;
const ENTRY = String.raw`case when r.grade = '초6' then r.year - 1 when r.grade ~ '^중[1-3]$' then r.year - 1 - substr(r.grade, 2)::int end`;

/** 계획(쓰지 않음). 미리 보기(plan)와 넣기(load)가 같은 식을 쓴다. 임시 표 _in(d) 만 읽는다. */
const CTE = String.raw`
op as (select coalesce(d->'opts', '{}'::jsonb) as o from _in),
ex as (
  select x as j, x->>'ref' as ref, (x->>'year')::int as year, (x->>'round')::int as round,
         encode(sha256(convert_to(x::text, 'UTF8')), 'hex') as hash, jsonb_array_length(x->'students') as takers
  from _in, jsonb_array_elements(d->'rows') x
),
xe as (
  select ex.*, a.id as aid, (select count(*) from assess.attempts t where t.assessment_id = a.id) as have,
    case when a.id is null then
           case when exists (select 1 from assess.assessments b where b.workspace_id = 'weiz' and b.kind = 'mock' and b.status = 'active'
                             and b.school_year = ex.year and b.round = ex.round) then 'conflict' else 'new' end
         when a.status = 'active' and a.ver = 1 and a.updated_by = '${BY}'
              and not exists (select 1 from assess.attempt_log l where l.assessment_id = a.id and l.email <> '${BY}') then
           case when a.config->'migrated'->>'hash' = ex.hash then 'same' else 'refresh' end
         else 'kept' end as action
  from ex left join assess.assessments a on a.workspace_id = 'weiz' and a.kind = 'mock' and a.legacy_ref = ex.ref
),
rw as (
  select ex.ref, ex.year, ex.round, coalesce((s->>'no')::int, q.o::int) as no, s->>'name' as name, s->>'center' as ctext, s->>'key' as skey, s->>'grade' as grade
  from ex, jsonb_array_elements(ex.j->'students') with ordinality q(s, o)
),
ct as (select ctext as text, count(*) as n from rw group by 1),
cm as (
  select ct.text, ct.n, h.id as center_id, h.name as center_name, coalesce(h.kind, 'past') as kind, h.id is null as fresh, coalesce(h.hits, 0) as hits
  from ct left join lateral (
    select c.id, c.name, c.kind, count(*) over () as hits
    from org.center_match('weiz', ct.text) c
  ) h on true
),
dc as (
  select (x->>'year')::int as year, (x->>'round')::int as round, (x->>'no')::int as no, x->>'to' as dto
  from op, jsonb_array_elements(coalesce(op.o->'decide', '[]'::jsonb)) x
),
dk as (select r.name, r.ctext, dc.dto from dc join rw r on r.year = dc.year and r.round = dc.round and r.no = dc.no),
sk as (
  select r.name, r.ctext, count(*) as n, max(r.year) as ymax, min(r.year) as ymin, max(${ENTRY}) as entry_max, min(${ENTRY}) as entry_min,
         jsonb_agg(distinct r.ref) as refs
  from rw r group by 1, 2
),
sm as (
  select sk.*, cm.center_id, cm.kind,
    (select a.student_id from people.student_aliases a where a.source = 'mock' and a.source_key = sk.name || '⏐' || sk.ctext) as alias_sid,
    array(select p.id from people.students p where p.workspace_id = 'weiz' and p.status = 'active' and p.name = sk.name and p.name_no = 0
          and p.center_id = cm.center_id and cm.kind = 'current' order by p.id) as cands,
    array(select p.entry_year from people.students p where p.workspace_id = 'weiz' and p.status = 'active' and p.name = sk.name and p.name_no = 0
          and p.center_id = cm.center_id and cm.kind = 'current' order by p.id) as cand_years,
    exists (select 1 from people.students p where p.workspace_id = 'weiz' and p.name = sk.name
            and (p.status <> 'active' or p.name_no <> 0 or p.center_id is distinct from cm.center_id)) as elsewhere,
    sk.name ~ '\d$' as digit,
    exists (select 1 from sk o where o.name = sk.name and o.ctext <> sk.ctext) as other_center,
    (select min(dto) from dk where dk.name = sk.name and dk.ctext = sk.ctext) as dto,
    (select count(distinct dto) from dk where dk.name = sk.name and dk.ctext = sk.ctext) as dto_n
  from sk join cm on cm.text = sk.ctext
),
sd as (
  select sm.*,
    case when dto_n > 1 then 'bad_decision'
         when dto = 'keep' then 'keep'
         when dto = 'new' and alias_sid is not null and exists (select 1 from people.students p where p.id = sm.alias_sid and p.created_by = '${BY}') then 'alias'
         when dto = 'new' then case when kind = 'current' then 'new' else 'bad_decision' end
         when dto is not null then case when exists (select 1 from people.students p where p.id::text = sm.dto and p.workspace_id = 'weiz') then 'decided' else 'bad_decision' end
         when alias_sid is not null then 'alias'
         when kind <> 'current' then 'keep'
         when cardinality(cands) > 1 then 'ambiguous'
         when cardinality(cands) = 1 and (cand_years[1] is null or entry_max is null or (entry_max = entry_min and entry_max = cand_years[1])) then 'link'
         when cardinality(cands) = 1 then 'ambiguous'
         when elsewhere then 'ambiguous'
         when entry_max is distinct from entry_min then 'ambiguous'
         when ymax in (select jsonb_array_elements_text(coalesce(op.o->'new_students', '[]'::jsonb))::int from op) then 'new'
         else 'keep_our' end as action
  from sm
),
sr as (
  select sd.*, case action when 'alias' then alias_sid::text when 'link' then cands[1]::text when 'decided' then dto
                           when 'new' then 'new:' || center_id || '|' || name end as sid_key
  from sd
),
dup as (
  select r.ref, coalesce(sr.sid_key, 'keep:' || coalesce(sr.center_id::text, sr.ctext) || '|' || r.name) as k, count(*) as c
  from rw r join sr on sr.name = r.name and sr.ctext = r.ctext group by 1, 2 having count(*) > 1
),
shrink as (select ref, year, round, takers, have from xe where action in ('new', 'refresh') and (takers = 0 or takers < have)),
rl as (
  select t.id, t.assessment_id, t.student_id::text as cur, case when sr.action in ('keep', 'keep_our') then null else sr.sid_key end as tgt
  from rw r join sr on sr.name = r.name and sr.ctext = r.ctext
  join assess.assessments a on a.workspace_id = 'weiz' and a.kind = 'mock' and a.legacy_ref = r.ref
  join assess.attempts t on t.assessment_id = a.id and t.legacy_ref = left(r.skey, 80)
  where a.id not in (select aid from xe where action = 'refresh' and aid is not null) and sr.action not in ('ambiguous', 'bad_decision')
    and t.student_id::text is distinct from (case when sr.action in ('keep', 'keep_our') then null else sr.sid_key end)
)`;

const plan = String.raw`with ${CTE},
w as (select * from xe where action in ('new', 'refresh')),
wst as (select w.ref, s from w, jsonb_array_elements(w.j->'students') s),
fo as (select distinct on (name, ctext) name, ctext, year, round, no from rw order by name, ctext, year, round, no),
tk as (select name, ctext, jsonb_build_object('year', year, 'round', round, 'no', no, 'center', ctext) as take from fo),
fy as (select distinct on (name, ctext, year) name, ctext, jsonb_build_object('year', year, 'round', round, 'no', no, 'center', ctext) as take from rw order by name, ctext, year, round, no),
rv as (
  select 'one_char' as kind, jsonb_build_array(tk.take) as takes, jsonb_build_array(p.id) as students,
         '같은 센터 명부 학생과 이름이 한 글자 다르고 한 시험에 같이 나온 적 없음(오타로 같은 사람일 수 있음)' as why
  from sr join tk on tk.name = sr.name and tk.ctext = sr.ctext
  join people.students p on p.workspace_id = 'weiz' and p.status = 'active' and p.center_id = sr.center_id and ${ONE_CHAR("p.name", "sr.name")}
  where sr.kind = 'current' and sr.action in ('new', 'keep_our', 'ambiguous')
    and not exists (select 1 from rw r1 join rw r2 on r2.ref = r1.ref join sr s2 on s2.name = r2.name and s2.ctext = r2.ctext
                    where r1.name = sr.name and r1.ctext = sr.ctext and s2.sid_key = p.id::text)
  union all
  select 'two_years', (select jsonb_agg(take) from fy where fy.name = sr.name and fy.ctext = sr.ctext), jsonb_build_array(sr.sid_key),
         '두 학년도에 나와 한 사람으로 이음(학년 칸 없는 학년도 포함) — 같은 사람인지'
  from sr where sr.kind = 'current' and sr.ymin <> sr.ymax and sr.action in ('alias', 'link', 'decided')
  union all
  select 'cross_center', (select jsonb_agg(tk.take order by tk.ctext) from sr s2 join tk on tk.name = s2.name and tk.ctext = s2.ctext where s2.name = sr.name),
         '[]'::jsonb, '같은 이름이 우리 센터와 과거 자료용 센터에 모두 있음 — 같은 사람(센터 이동)인지 동명이인인지'
  from sr where sr.kind = 'current' and sr.other_center and exists (select 1 from sr s3 where s3.name = sr.name and s3.kind <> 'current')
  union all
  select 'ambiguous', jsonb_build_array(tk.take), to_jsonb(sr.cands), '자동으로 못 맞춤(같은 이름 여럿·학년 다름·같은 이름 명부 학생이 다른 센터나 보관 상태) — 확인 결과 필요'
  from sr join tk on tk.name = sr.name and tk.ctext = sr.ctext where sr.action = 'ambiguous'
  union all
  select 'name_digit', jsonb_build_array(tk.take), '[]'::jsonb, '이름 끝 숫자(동명이인 표시일 수 있음)'
  from sr join tk on tk.name = sr.name and tk.ctext = sr.ctext where sr.digit
)
select jsonb_build_object(
  'options', (select o from op),
  'exams', (select jsonb_agg(jsonb_build_object('ref', ref, 'year', year, 'round', round, 'title', j->>'title', 'action', action,
              'takers', takers, 'have', have,
              'our', (select count(*) from rw join cm on cm.text = rw.ctext where rw.ref = xe.ref and cm.kind = 'current'),
              'keep', (select count(*) from rw join sr on sr.name = rw.name and sr.ctext = rw.ctext where rw.ref = xe.ref and sr.action in ('keep', 'keep_our')),
              'scores', (select count(*) from jsonb_array_elements(j->'students') s, jsonb_array_elements((s->'m') || (s->'s')) v where jsonb_typeof(v) = 'number'),
              'items', jsonb_array_length(j->'items'->'math') + jsonb_array_length(j->'items'->'sci'),
              'cutoffs', jsonb_array_length(j->'cutoffs')) order by year, round) from xe),
  'exam_actions', (select jsonb_object_agg(action, n) from (select action, count(*) as n from xe group by 1) q),
  'centers', jsonb_build_object('texts', (select count(*) from cm), 'current', (select count(*) from cm where kind = 'current'),
     'past_existing', (select count(*) from cm where kind = 'past' and not fresh), 'past_new', (select count(*) from cm where fresh),
     'ambiguous', (select count(*) from cm where hits > 1),
     'map', (select jsonb_agg(jsonb_build_object('text', text, 'to', coalesce(center_name, text), 'kind', kind, 'new', fresh, 'rows', n) order by kind, text) from cm)),
  'takers', jsonb_build_object(
     'our_keys', (select count(*) from sr where kind = 'current'), 'our_rows', (select coalesce(sum(n), 0) from sr where kind = 'current'),
     'past_keys', (select count(*) from sr where kind <> 'current'), 'past_rows', (select coalesce(sum(n), 0) from sr where kind <> 'current'),
     'by_action', (select jsonb_object_agg(action, k) from (select action, count(*) as k from sr group by 1) q),
     'rows_by_action', (select jsonb_object_agg(action, k) from (select action, sum(n) as k from sr group by 1) q),
     'unmatched_our_by_last_year', (select jsonb_object_agg(ymax, k) from (select ymax, count(*) as k from sr where kind = 'current' and action in ('new', 'keep_our') group by 1) q),
     'new_students', (select count(*) from (select distinct name, center_id from sr where action = 'new') q),
     'roster_linked', (select count(*) from sr where action = 'link'),
     'roster_active', (select count(*) from people.students where workspace_id = 'weiz' and status = 'active'),
     'roster_same_name_any_center', (select count(*) from sr where kind = 'current' and exists (
        select 1 from people.students p where p.workspace_id = 'weiz' and p.status = 'active' and p.name = sr.name)),
     'relink', (select count(*) from rl),
     'moves', jsonb_build_object('link', (select count(*) from rl where cur is null), 'unlink', (select count(*) from rl where tgt is null),
                                 'change', (select count(*) from rl where cur is not null and tgt is not null)),
     'digit_keys', jsonb_build_object('our', (select count(*) from sr where digit and kind = 'current'), 'past', (select count(*) from sr where digit and kind <> 'current')),
     'same_name_other_center', jsonb_build_object('our', (select count(*) from sr where other_center and kind = 'current'), 'past', (select count(*) from sr where other_center and kind <> 'current'))),
  'write', jsonb_build_object('exams', (select count(*) from w), 'takers', (select count(*) from wst),
     'scores', (select count(*) from wst, jsonb_array_elements((s->'m') || (s->'s')) v where jsonb_typeof(v) = 'number')),
  'blockers', jsonb_build_object(
     'conflict_exams', (select coalesce(jsonb_agg(jsonb_build_object('year', year, 'round', round)), '[]') from xe where action = 'conflict'),
     'ambiguous_takers', (select count(*) from sr where action = 'ambiguous'),
     'ambiguous_centers', (select count(*) from cm where hits > 1),
     'bad_decisions', (select count(*) from sr where action = 'bad_decision') + (select count(*) from dc) - (select count(*) from dk),
     'same_student_twice', (select count(*) from dup),
     'shrink_exams', (select coalesce(jsonb_agg(jsonb_build_object('year', year, 'round', round, 'takers', takers, 'have', have)), '[]') from shrink where not coalesce(((select o from op)->>'allow_shrink')::boolean, false)),
     'relink_conflict', (select count(*) from rl join assess.attempts t2 on t2.assessment_id = rl.assessment_id and t2.student_id::text = rl.tgt
                         and t2.id not in (select id from rl))),
  'warnings', (select coalesce(jsonb_agg(w0), '[]') from (
     select '같은 이름의 명부 학생이 있는데 잇지 못한 우리 센터 응시자 ' || k || '명(roster_same_name_any_center ' || a || ' ≠ 이은 사람 ' || b
            || ') — 센터를 옮긴 학생 등. 확인 목록 ambiguous 를 보고 확인 결과로 정하세요' as w0
     from (select count(*) filter (where action not in ('link', 'alias', 'decided')) as k, count(*) as a, count(*) filter (where action in ('link', 'alias', 'decided')) as b
           from sr where kind = 'current' and exists (select 1 from people.students p where p.workspace_id = 'weiz' and p.status = 'active' and p.name = sr.name)) c
     where k > 0
     union all select '옛 시험 응시 줄이 줄거나 빔: ' || year || '학년도 ' || round || '차 (옛 ' || takers || '줄, W-HUB ' || have || '줄)' from shrink) q),
  'review_how', '옛 사이트(모의고사)에서 그 학년도·차수 시험을 열고 성적 입력의 NO 칸으로 학생을 찾습니다(옮긴 뒤에는 W-HUB 성적 › 모의고사 성적 입력의 NO 도 같음). students 는 W-HUB 학생 번호: https://ai-aca.github.io/w-hub/#/weiz/students/<번호>',
  'review', (select coalesce(jsonb_agg(jsonb_build_object('no', n, 'kind', kind, 'takes', takes, 'students', students, 'why', why)), '[]')
             from (select row_number() over (order by kind, takes::text) as n, * from rv) q)
) as plan`;

const load = String.raw`
-- 1) 잠금: 서버와 같은 순서(학년도·차수 → 시험 줄). 선생님 저장과 겹치면 서로 기다린다(검수 M-1·L-4)
perform pg_advisory_xact_lock(hashtext('mock-round|weiz|' || y || '|' || r))
  from (select distinct (x->>'year')::int as y, (x->>'round')::int as r from _in, jsonb_array_elements(d->'rows') x order by 1, 2) q;
perform 1 from assess.assessments a where a.workspace_id = 'weiz' and a.kind = 'mock'
  and a.legacy_ref in (select x->>'ref' from _in, jsonb_array_elements(d->'rows') x) order by a.id for no key update;
-- 2) 분류(잠근 뒤)
create temp table _xe on commit drop as with ${CTE} select ref, year, round, hash, j, aid, action, takers, have from xe;
select count(*) into v_n from _xe where action = 'conflict';
if v_n > 0 then raise exception '같은 학년도·차수 시험이 W-HUB 에 이미 있어(옛 자료가 아닌 시험) 아무것도 넣지 않았습니다: %건(예: %)', v_n,
  (select string_agg(year || '학년도 ' || round || '차', ', ') from (select year, round from _xe where action = 'conflict' order by 1, 2 limit 5) q); end if;
create temp table _cm0 on commit drop as with ${CTE} select text, n, center_id, kind, fresh, hits from cm;
if exists (select 1 from _cm0 where hits > 1) then raise exception '센터 글자가 명부의 여러 센터에 맞아 정할 수 없습니다. 아무것도 넣지 않았습니다.'; end if;
select count(*) into v_n from (with ${CTE} select 1 from shrink) q;
if v_n > 0 and not coalesce((select (d->'opts'->>'allow_shrink')::boolean from _in), false) then
  raise exception '옛 시험 응시 줄이 줄거나 빈 시험이 %개 있어 아무것도 넣지 않았습니다(미리 보기 warnings 확인, 맞으면 --allow-shrink).', v_n;
end if;
insert into org.centers (workspace_id, name, sort, kind)
  select 'weiz', text, 100 + row_number() over (order by text collate "C"), 'past' from _cm0 where fresh
  on conflict (workspace_id, name) do nothing;
create temp table _sr on commit drop as with ${CTE}
  select name, ctext, n, ymax, ymin, entry_max, refs, center_id, kind, alias_sid, cands, digit, other_center, dto, action, sid_key from sr;
select count(*) into v_n from _sr where action = 'ambiguous';
if v_n > 0 then raise exception '명부 학생과 자동으로 맞출 수 없는 응시자가 %명 있어 아무것도 넣지 않았습니다. 미리 보기 확인 목록(ambiguous)을 보고 확인 결과 파일(--decide)로 정하세요.', v_n; end if;
select count(*) into v_n from _sr where action = 'bad_decision';
select count(*) into v_m from (with ${CTE} select (select count(*) from dc) - (select count(*) from dk) as k) q where k <> 0;
if v_n + v_m > 0 then raise exception '확인 결과(--decide)에 맞지 않는 줄이 있어 아무것도 넣지 않았습니다(없는 NO·없는 학생 번호·과거 자료용 센터에 new·한 학생에 다른 결과): %건', v_n + v_m; end if;
if exists (select 1 from _sr where center_id is null) then raise exception '센터를 만들지 못한 줄이 있습니다.'; end if;
select count(*) into v_n from (with ${CTE} select 1 from dup) q;
if v_n > 0 then raise exception '한 시험에 같은 학생이 두 줄 넘게 나와 아무것도 넣지 않았습니다: %건(센터 표기만 다른 경우 포함)', v_n; end if;
-- 3) 학생: 새 학생(한 센터에 같은 이름 한 사람, 이미 같은 이름이 있으면 다음 번호) → 별칭(확인 결과가 먼저)
for v_rec in select name, center_id, max(entry_max) as entry from _sr where action = 'new' group by name, center_id order by name, center_id loop
  insert into people.students (workspace_id, name, name_no, center_id, entry_year, created_by, updated_by)
  values ('weiz', v_rec.name,
          coalesce((select max(p.name_no) + 1 from people.students p where p.workspace_id = 'weiz' and p.status = 'active' and p.name = v_rec.name
                    and p.center_id = v_rec.center_id and p.school_name = ''), 0),
          v_rec.center_id, v_rec.entry, '${BY}', '${BY}');
end loop;
insert into people.student_aliases (student_id, source, source_key)
  select case sr.action when 'link' then sr.cands[1] when 'decided' then sr.dto::uuid
         else (select p.id from people.students p where p.workspace_id = 'weiz' and p.status = 'active' and p.name = sr.name and p.center_id = sr.center_id
               and p.created_by = '${BY}' order by p.created_at desc limit 1) end,
         'mock', sr.name || '⏐' || sr.ctext
  from _sr sr where sr.action in ('new', 'link', 'decided')
  on conflict (source, source_key) do update set student_id = excluded.student_id;
insert into people.merge_queue (workspace_id, source, source_key, payload, candidates, reason)
  select 'weiz', 'mock', sr.name || '⏐' || sr.ctext,
         jsonb_build_object('rows', sr.n, 'kind', sr.kind, 'refs', sr.refs),
         coalesce((select array_agg(a.student_id) from people.student_aliases a where a.source = 'mock' and a.source_key = sr.name || '⏐' || sr.ctext), '{}'),
         case when sr.digit then '이름 끝 숫자(동명이인 표시일 수 있음, Q-04 ①)' else '같은 이름이 다른 센터에도 있음(같은 사람인지 확인, Q-04 ②)' end
  from _sr sr where (sr.digit or sr.other_center)
    and not exists (select 1 from people.merge_queue q where q.source = 'mock' and q.source_key = sr.name || '⏐' || sr.ctext);
-- 'keep' 으로 바꾼 결정: 별칭을 지운다(아래에서 응시 줄을 보존용으로 되돌림)
delete from people.student_aliases where source = 'mock' and source_key in (select name || '⏐' || ctext from _sr where action = 'keep' and dto = 'keep');
-- 4) 이미 넣은 시험의 응시 줄을 지금 결정(옵션·확인 결과)에 맞춤(검수 H-2): 보존용 → 학생(link), 학생 → 보존용(unlink), 학생 → 다른 학생(relink).
--    옛 학생 줄 id(legacy_ref)로 찾는다(이름으로 찾지 않음). 결정이 같으면 옮길 것이 없다. 끝 상태에서 한 시험에 같은 학생·같은 보존용 이름이 둘이면 막음
create temp table _rw on commit drop as with ${CTE} select ref, name, ctext, skey from rw;
create temp table _mv on commit drop as
  select t.id, t.assessment_id, t.center_id, t.student_id as old_sid, case when sr.action in ('keep', 'keep_our') then null else al.student_id end as new_sid, sr.name
  from _rw r join _sr sr on sr.name = r.name and sr.ctext = r.ctext
  join assess.assessments a on a.workspace_id = 'weiz' and a.kind = 'mock' and a.legacy_ref = r.ref
  join assess.attempts t on t.assessment_id = a.id and t.legacy_ref = left(r.skey, 80)
  left join people.student_aliases al on al.source = 'mock' and al.source_key = sr.name || '⏐' || sr.ctext
  where a.id not in (select aid from _xe where action = 'refresh' and aid is not null) and sr.action not in ('ambiguous', 'bad_decision');
delete from _mv where old_sid is not distinct from new_sid;
select count(*) into v_n from (select 1 from (
  select t.assessment_id, case when m.id is not null then m.new_sid else t.student_id end as s
  from assess.attempts t left join _mv m on m.id = t.id where t.assessment_id in (select assessment_id from _mv)) q
  where s is not null group by assessment_id, s having count(*) > 1) z;
select count(*) into v_m from (select 1 from (
  select t.assessment_id, t.center_id, case when m.id is not null then left(m.name, 40) else t.taker_name end as k
  from assess.attempts t left join _mv m on m.id = t.id
  where t.assessment_id in (select assessment_id from _mv) and (case when m.id is not null then m.new_sid else t.student_id end) is null) q
  group by assessment_id, center_id, k having count(*) > 1) z;
if coalesce(v_n, 0) + coalesce(v_m, 0) > 0 then
  raise exception '결정에 맞춰 응시 줄을 옮기면 한 시험에 같은 학생(또는 같은 보존용 이름)이 두 줄이 됩니다: %건. 아무것도 넣지 않았습니다.', coalesce(v_n, 0) + coalesce(v_m, 0);
end if;
-- 두 번에 나눠 바꾼다(학생끼리 맞바꿀 때 잠깐이라도 같은 학생 두 줄이 되지 않게)
update assess.attempts t set student_id = null, taker_name = '#mv' || t.id from _mv m where t.id = m.id;
update assess.attempts t set student_id = m.new_sid, taker_name = case when m.new_sid is null then left(m.name, 40) else '' end,
       ver = t.ver + 1, updated_at = now(), updated_by = '${BY}' from _mv m where t.id = m.id;
insert into assess.attempt_log (assessment_id, attempt_id, field, before, after, email)
  select assessment_id, id, case when old_sid is null then 'link' when new_sid is null then 'unlink' else 'relink' end,
         to_jsonb(old_sid::text), to_jsonb(new_sid::text), '${BY}' from _mv;
-- 5) 시험: 새로 채울 시험(refresh)은 내용을 비우고, 새 시험은 만든다
delete from assess.attempts where assessment_id in (select aid from _xe where action = 'refresh');
delete from assess.sections where assessment_id in (select aid from _xe where action = 'refresh');
delete from assess.cutoffs where assessment_id in (select aid from _xe where action = 'refresh');
create temp table _cfg on commit drop as
  select ref, jsonb_build_object('conv', j->'conv', 'memo', j->>'memo', 'areas', j->'areas', 'migrated', jsonb_build_object('ref', ref, 'hash', hash)) as config,
         left(j->>'title', 100) as title, case when j->>'date' ~ '^\d{4}-\d{2}-\d{2}$' then (j->>'date')::date end as date,
         position('형성평가' in j->>'title') = 0 as in_total
  from _xe where action in ('new', 'refresh');
--    옛 시행일이 빈칸이면 새 사이트에서 채운 시행일(0056)을 지우지 않는다
update assess.assessments a set school_year = x.year, round = x.round, title = c.title, date = coalesce(c.date, a.date), config = c.config, in_mock_total = c.in_total, updated_at = now()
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
-- 응시 줄: 원본 순서 그대로(NO). 학생이 정해진 줄 = 명부 학생, 나머지 = 보존용 기록(과거 자료용 센터 · 기본 옵션의 명부에 없는 우리 센터 응시자)
insert into assess.attempts (assessment_id, center_id, student_id, taker_name, grade_at, legacy_ref, created_by, updated_by)
  select x.eid, sr.center_id, al.student_id, case when al.student_id is null then left(s->>'name', 40) else '' end,
         case when s->>'grade' in ('초6', '중1', '중2', '중3') then s->>'grade' end, left(s->>'key', 80), '${BY}', '${BY}'
  from _xa x cross join lateral jsonb_array_elements(x.j->'students') with ordinality q(s, o)
  join _sr sr on sr.name = s->>'name' and sr.ctext = s->>'center'
  left join people.student_aliases al on al.source = 'mock' and al.source_key = sr.name || '⏐' || sr.ctext and sr.action in ('alias', 'link', 'decided', 'new')
  order by x.year, x.round, o;
insert into assess.item_scores (attempt_id, item_id, score, updated_by)
  select a.id, i.id, (v #>> '{}')::numeric, '${BY}'
  from _xa x
  cross join lateral jsonb_array_elements(x.j->'students') st(s)
  join assess.attempts a on a.assessment_id = x.eid and a.legacy_ref = left(st.s->>'key', 80)
  cross join (values ('math', 'm'), ('sci', 's')) k(sec, f)
  join assess.sections sc on sc.assessment_id = x.eid and sc.key = k.sec
  cross join lateral jsonb_array_elements(st.s->k.f) with ordinality q(v, o)
  join assess.items i on i.section_id = sc.id and i.sort = q.o - 1
  where jsonb_typeof(q.v) = 'number';`;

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
              where exists (select 1 from org.center_match('weiz', q.t))),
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
  'takers_by_action', (select jsonb_object_agg(action, n) from (select action, count(*) as n from _sr group by 1) q),
  'students_new', (select count(*) from (select distinct name, center_id from _sr where action = 'new') q),
  'relinked', (select count(*) from _mv),
  'moved', jsonb_build_object('link', (select count(*) from _mv where old_sid is null), 'unlink', (select count(*) from _mv where new_sid is null),
                              'relink', (select count(*) from _mv where old_sid is not null and new_sid is not null)),
  'migration_students_unused', (select count(*) from people.students p where p.workspace_id = 'weiz' and p.created_by = '${BY}'
                                and not exists (select 1 from assess.attempts t where t.student_id = p.id)),
  'merge_queue_open', (select count(*) from people.merge_queue where source = 'mock' and status = 'open'))`;

/** 되돌리기(17-7). 옮기기가 넣은 것만 지운다: W-HUB 에서 아무도 고치지 않은 옮긴 시험, 옮기기가 만든 학생 중 고친 적 없고 어떤 표에서도 가리키지 않는 학생
 *  (학생을 가리키는 표는 외래 키 목록에서 자동으로 찾는다 — 앞으로 생길 표도 걸린다, 검수 M-3), 남은 옮긴 시험에 안 쓰이는 mock 별칭,
 *  지운 시험에만 걸린 확인 목록, 어떤 표에서도 가리키지 않는 과거 자료용 센터. W-HUB 에서 고친 시험·연결이 있는 학생은 남기고 개수를 알린다. */
export const UNDO = String.raw`
create temp table _ua on commit drop as
  select a.id, a.legacy_ref, (a.ver = 1 and a.updated_by = '${BY}' and not exists (select 1 from assess.attempt_log l where l.assessment_id = a.id and l.email <> '${BY}')) as clean
  from assess.assessments a where a.workspace_id = 'weiz' and a.kind = 'mock' and a.legacy_ref like 'mock.exams:%';
perform 1 from assess.assessments where id in (select id from _ua) order by id for no key update;
delete from assess.assessments where id in (select id from _ua where clean);
delete from people.student_aliases al where al.source = 'mock' and not exists (
  select 1 from assess.attempts t join assess.assessments a on a.id = t.assessment_id where t.student_id = al.student_id and a.legacy_ref like 'mock.exams:%');
create temp table _us on commit drop as
  select p.id from people.students p where p.workspace_id = 'weiz' and p.created_by = '${BY}' and p.ver = 1;
select count(*) into v_m from _us;
for v_rec in select c.conrelid::regclass::text as tbl, a.attname as col
             from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
             where c.contype = 'f' and c.confrelid = 'people.students'::regclass and cardinality(c.conkey) = 1 loop
  execute format('delete from _us u where exists (select 1 from %s x where x.%I = u.id)', v_rec.tbl, v_rec.col);
end loop;
delete from people.students where id in (select id from _us);
delete from people.merge_queue q where q.source = 'mock' and q.status = 'open'
  and not exists (select 1 from jsonb_array_elements_text(coalesce(q.payload->'refs', '[]')) r where r in (select legacy_ref from _ua where not clean));
create temp table _uc on commit drop as select c.id from org.centers c where c.workspace_id = 'weiz' and c.kind = 'past';
for v_rec in select c.conrelid::regclass::text as tbl, a.attname as col
             from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
             where c.contype = 'f' and c.confrelid = 'org.centers'::regclass and cardinality(c.conkey) = 1 loop
  execute format('delete from _uc u where exists (select 1 from %s x where x.%I = u.id)', v_rec.tbl, v_rec.col);
end loop;
delete from _uc u where exists (select 1 from core.memberships m where u.id = any(m.center_ids));
delete from org.centers where id in (select id from _uc);
insert into _undo select jsonb_build_object(
  'exams_removed', (select count(*) from _ua where clean), 'exams_kept_edited', (select count(*) from _ua where not clean),
  'students_removed', (select count(*) from _us), 'students_kept_linked', v_m - (select count(*) from _us),
  'students_left_from_migration', (select count(*) from people.students where workspace_id = 'weiz' and created_by = '${BY}'),
  'past_centers_removed', (select count(*) from _uc),
  'past_centers_left', (select count(*) from org.centers where workspace_id = 'weiz' and kind = 'past'));`;

const job: Job = {
  id: "mock_exams",
  prodConfirm: true,
  source: "School Record · mock.exams",
  target: "org.centers(과거 자료용) · people.students/aliases/merge_queue · assess.*(모의)",
  extract,
  load,
  plpgsql: true,
  checkTarget,
  plan,
  report,
  undo: UNDO,
};
export default job;
