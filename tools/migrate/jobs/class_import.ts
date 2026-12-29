// 실전특강 지난 기록(엑셀) · 새 학기 자료(JSON) → class.* · calendar.events. 원본이 DB 가 아니라 파일이라 class_import.ts 가 읽어(class_sheet.ts) run.ts 의 load · preview · undo 를 부른다.
//   그래서 jobs/index.ts(원본 DB 작업 목록)에는 넣지 않는다.
// 더하기만 한다: 자리가 비어 있을 때만 넣고, 이미 있는 값은 덮지 않고 '있음'(같은 값) · '다름'(다른 값 — 그대로 둠)으로 센다. 다시 돌리면 넣을 것이 0.
//   이 도구가 넣은 줄(updated_by = BY)의 빈칸만 나중에 채운다(엑셀이 더 채워졌을 때 · 강사가 나중에 생겼을 때). 사람이 만들거나 고친 줄은 건드리지 않는다.
// 학생: 이 과정의 수강생에서 이름으로 찾는다. 여럿이면 엑셀 반과 같은 반인 한 명, 그래도 정해지지 않으면 넣지 않고 까닭과 반 · 센터만 보인다. 학생 · 수강 등록을 만들지 않는다.
//   이름은 맞아도 센터 글자가 다르거나, 지금 반이 엑셀 반과 다르거나, 그만두었거나 휴회인 학생이 있으면 전부 막는다(blocked). 옵션 mismatch: skip = 그 학생만 빼고 넣기, put = 그 학생도 넣기.
//   센터 글자는 센터 이름의 앞이나 뒤와 같으면 같은 센터로 본다(뒤쪽으로 맞은 수와 짝은 미리 보기에). 한 글자이거나, 그 작업공간의 센터(과거 자료용도 셈) 둘 이상에 맞으면 다른 것으로 보고 막는다.
//   엑셀이나 새 학기 자료(다음 반 · 담임)에 센터 글자가 없어 견줄 수 없는 학생이 있어도 막는다. 새 학기 자료에 지금 반이 비어 있어도 '지금 반이 다른 학생'으로 막는다. 옵션 no_center: skip · put(뜻은 위와 같음). 보관한 학생은 찾기에서 뺀다(수만 보인다).
//   이름을 다듬으면(한글만) 같아지는 엑셀 줄이 둘 이상이어도 막는다(옵션으로 풀 수 없음 — 엑셀이나 명부를 고친다).
// 옮겨 온 횟수: 화면은 이 횟수를 날짜 있는 기록에 더해 셈한다. 그 학기에 지각 · 결석 · 미지참 · 태도 지적이 날짜로 이미 들어 있는 학생이 있으면 두 번 셀 수 있어 막는다. 옵션 dated: skip = 그 학생의 횟수만 빼고 넣기, put = 그래도 넣기.
// 기록 엑셀의 반: 이름이 바뀌었을 수 있어 그 반 학생들이 지금 등록된 반으로 정한다(다섯에 넷 이상이 같은 반일 때만, 두 반이 한 반으로 모이면 멈춤).
// 강사: 강사 목록에서 이름으로 찾는다(한글만 · 뒤의 직함은 떼고 견줌). 없으면 칸을 강사 없이 넣고 개수로 알린다. 옵션 add_staff 면 강사 줄만 만든다(계정에는 잇지 않는다 — 권한이 따라오므로 사람이 한다).
//   만들기 전에 목록에 비슷한 사람(한 이름이 다른 이름에 들어 있음 · 한 글자만 다름 · 그만둔 줄에 같은 이름 · 같은 이름 여럿)이 있으면 같은 사람을 두 번 만들 수 있어 전부 막는다(목록에서 이름을 바로잡거나 그 선생님을 먼저 넣는다).
// 되돌리기: 이 도구가 넣었고 그 뒤 사람이 고치지 않은 것만 뺀다. 넣은 사람 칸이 없는 표(요일 틀 · 주차 · 강사)와 담임은 실행 기록(core.migration_runs detail.report.made)의 번호로 찾는다.
import { TITLES } from "../class_sheet.ts";
import type { Job } from "../lib.ts";

export const JOB_ID = "class_import";
export const BY = "migrate:class_import";
const WS = "weiz";
const O = `(select d->'opts' from _in)`;
const NM = (c: string) => `regexp_replace(${c}, '[^가-힣]', '', 'g')`;
/** 선생님 이름 견주기 꼴(class_sheet.ts tnm 과 같음) */
const TNM = (c: string) => `regexp_replace(${NM(c)}, '^(.{2,}?)(${TITLES})+$', '\\1')`;
/** 강사 목록에 없는 선생님의 강사 줄을 만드는가 */
const ADD = `coalesce((${O}->>'add_staff')::boolean, false)`;
/** 이름만 맞는 학생(센터 · 반 · 수강 상태가 다름): ''(막음) · skip(빼고 넣음) · put(넣음) */
const MIS = `coalesce(${O}->>'mismatch', '')`;
/** 엑셀에 센터 글자가 없어 견주지 못한 학생: ''(막음) · skip · put */
const NOC = `coalesce(${O}->>'no_center', '')`;
/** 날짜 있는 지각 · 결석 · 미지참 · 태도 지적이 이미 있는 학생의 옮겨 온 횟수: ''(막음) · skip · put */
const DAT = `coalesce(${O}->>'dated', '')`;
/** 센터 글자가 센터 이름의 앞이나 뒤와 같은가 */
const AT = (name: string) => `(left(${name}, length(c.cen)) = c.cen or right(${name}, length(c.cen)) = c.cen)`;
/** 이 도구의 지난 실행이 넣은 번호 목록(kind 마다) */
const MADE = (kind: string) => `select e.v from core.migration_runs r, jsonb_array_elements(case when jsonb_typeof(r.detail->'report'->'made'->'${kind}') = 'array' then r.detail->'report'->'made'->'${kind}' else '[]'::jsonb end) as e(v)
  where r.detail->>'job' = '${JOB_ID}' and r.result = 'ok'`;

const DATED = '그 학기에 날짜 있는 기록이 이미 있음';
/** 줄마다 나누기(WITH 앞부분, 끝 이름 cls). act: new(넣음) · add(이 도구 줄의 빈칸 채움) · same(이미 있음) · keep(이미 있고 값이 다름 — 그대로 둠) · skip(넣을 수 없음, why). 미리 보기 · 넣기 · 대조가 같은 것을 쓴다 */
const CLS = String.raw`
co as (select c.id from class.courses c where c.workspace_id = '${WS}' and c.name = ${O}->>'course'),
ta as (select t.id from class.terms t join co on co.id = t.course_id where t.name = ${O}->>'record_term'),
tb as (select t.id from class.terms t join co on co.id = t.course_id where t.name = ${O}->>'plan_term'),
ppl as materialized (select x->>'k' as k, x->>'name' as nm, x->>'center' as cen, x->>'cls' as cls from _rows where t = 'person'),
en as materialized (select st.id, ${NM("st.name")} as nm, e.class_id, e.homeroom_staff_id, e.updated_by, e.status, coalesce(ce.name, '') as cen
  from class.enrollments e join co on co.id = e.course_id join people.students st on st.id = e.student_id and st.workspace_id = '${WS}' left join org.centers ce on ce.id = st.center_id where st.status = 'active'),
arc as materialized (select st.id, ${NM("st.name")} as nm from class.enrollments e join co on co.id = e.course_id join people.students st on st.id = e.student_id and st.workspace_id = '${WS}' where st.status <> 'active'),
dat as materialized (select r.student_id, count(*) as n from class.records r join class.sessions s on s.id = r.session_id where s.term_id = (select id from ta) and (r.att in ('지각', '결석') or r.book or r.beh > 0) group by r.student_id),
one as (select p.k, p.cls, count(*) as n, (array_agg(en.id))[1] as sid, (array_agg(en.class_id))[1] as cid from ppl p join en on en.nm = p.nm and p.nm <> '' group by p.k, p.cls),
cma as materialized (select distinct on (cls) cls, cid, n, tot from (
    select cls, cid, count(distinct sid) as n, sum(count(distinct sid)) over (partition by cls) as tot from one where n = 1 and cid is not null and cls <> '' group by cls, cid) q order by cls, n desc, cid),
two as (select p.k, (array_agg(en.id))[1] as sid from ppl p join one on one.k = p.k and one.n > 1 join en on en.nm = p.nm join cma on cma.cls = p.cls and cma.cid = en.class_id group by p.k having count(*) = 1),
cand as materialized (select p.k, p.nm, p.cen, p.cls, case when one.n = 1 then one.sid else two.sid end as sid,
    case when one.n = 1 or two.sid is not null then null when one.n > 1 then '같은 이름 여럿'
         when exists (select 1 from people.students s where s.workspace_id = '${WS}' and s.status = 'active' and ${NM("s.name")} = p.nm) then '명부에는 있으나 이 과정 수강생이 아님' when exists (select 1 from arc where arc.nm = p.nm) then '보관한 학생' else '명부에 없음' end as why
  from ppl p left join one on one.k = p.k left join two on two.k = p.k),
chk as materialized (select c.*, en.cen as site, case when en.id is null or c.cen = '' then null when length(c.cen) < 2 then '센터 글자가 한 글자' when not ${AT("en.cen")} then '센터 글자가 다름' when mc.n > 1 then '센터 글자가 여러 센터에 맞음' end as w_cen, coalesce(left(en.cen, length(c.cen)) <> c.cen, false) as tail, c.sid is not null and c.cen = '' as f_nc, en.id is not null and ((cma.cid is not null and en.class_id is distinct from cma.cid) or (c.k like 'n%' and cma.cid is null)) as f_cls, coalesce(en.status <> 'active', false) as f_st
  from cand c left join en on en.id = c.sid left join cma on cma.cls = c.cls
    left join lateral (select count(*) as n from org.centers o where o.workspace_id = '${WS}' and ${AT("o.name")}) mc on c.cen <> '' and en.id is not null),
who as materialized (select k, nm, cen, cls, sid as cand, site, w_cen, w_cen is not null as f_cen, tail and cen <> '' and w_cen is null as f_tail, f_nc, f_cls, f_st, case when (${MIS} = 'put' or not (w_cen is not null or f_cls or f_st)) and (${NOC} = 'put' or not f_nc) then sid end as sid,
    coalesce(why, nullif(concat_ws(' · ', case when ${MIS} <> 'put' then nullif(concat_ws(' · ', w_cen, case when f_cls then '지금 반이 엑셀 반과 다름' end, case when f_st then '그만두었거나 휴회' end), '') end, case when f_nc and ${NOC} <> 'put' then '엑셀에 센터 글자가 없음' end), '')) as why from chk),
dup as (select count(*) as n from ppl p where p.k like 's%' and p.nm <> '' and exists (select 1 from ppl q where q.k like 's%' and q.nm = p.nm and q.k <> p.k)),
rul as materialized (select r.x, e.src, array_remove(array[case when e.weights is distinct from r.x->'weights' then '비중' end, case when e.cat_weights is distinct from r.x->'cat_weights' then '수학 · 과학 비중' end, case when e.hw_scale is distinct from r.x->'hw_scale' then '과제 등급 점수' end,
    case when e.note_penalty is distinct from (r.x->>'note_penalty')::numeric then '노트 감점' end, case when e.alert is distinct from r.x->'alert' then '경보' end, case when e.review_n is distinct from (r.x->>'review_n')::int then '복습 횟수' end,
    case when (e.mock_mode, e.act_mode, e.test_mode) is distinct from (r.x->>'mock_mode', r.x->>'act_mode', r.x->>'test_mode') then '셈 방식' end, case when (r.x->'points') || coalesce(jsonb_strip_nulls(e.points), '{}'::jsonb) is distinct from r.x->'points' then '감점 · 가점' end], null) as diff
  from _rows r left join lateral (select q.* from (
      select 1 as o, '이 학기 규칙 줄' as src, weights, cat_weights, hw_scale, note_penalty, alert, review_n, mock_mode, act_mode, test_mode, points from class.term_rules where term_id = (select id from ta)
      union all select 2, '과정 규칙 줄', weights, cat_weights, hw_scale, note_penalty, alert, review_n, mock_mode, act_mode, test_mode, points from class.rules where course_id = (select id from co)
      union all select 3, '다른 학기의 규칙 줄만', null, null, null, null, null, null, null, null, null, null where exists (select 1 from class.term_rules c join class.terms t on t.id = c.term_id where t.course_id = (select id from co))) q order by q.o limit 1) e on true where r.t = 'rule'),
cel as materialized (select r.x->>'i' as i, c.o, c.v->>'cls' as cls, c.v->>'subject' as subject, coalesce(c.v->>'staff', '') as staff, coalesce(c.v->>'note', '') as note
  from _rows r, jsonb_array_elements(r.x->'cells') with ordinality as c(v, o) where r.t in ('slot', 'sess')),
cmb as materialized (select q.code, count(k.id) as n, min(k.id) as id from (select cls as code from cel union select x->>'cls' from _rows where t in ('curr', 'next')) q
  left join class.classes k on k.course_id = (select id from co) and k.active and (k.short = q.code or regexp_replace(btrim(k.name), '\s*반(\s*\(.*\))?$', '') = q.code) group by q.code),
sbj as materialized (select q.name, coalesce(max(s.id) filter (where s.name = q.name), case when count(s.id) = 1 then max(s.id) end) as id
  from (select subject as name from cel union select x->>'subject' from _rows where t in ('curr', 'syl', 'rec', 'rev', 'cnt')) q
  left join class.subjects s on s.course_id = (select id from co) and s.active and left(s.name, length(q.name)) = q.name group by q.name),
ste as materialized (select f.id, f.name as raw, ${TNM("f.name")} as nm, f.active from org.staff f where f.workspace_id = '${WS}'),
stf as materialized (select q.name, count(f.id) as n, case when count(f.id) = 1 then (array_agg(f.id))[1] end as id,
    count(f.id) > 1 or (count(f.id) = 0 and exists (select 1 from ste e where e.nm = q.name or (length(e.nm) > 1 and (strpos(e.nm, q.name) > 0 or strpos(q.name, e.nm) > 0))
      or (length(e.nm) > 2 and length(e.nm) = length(q.name) and (select count(*) from generate_series(1, length(q.name)) i where substr(e.nm, i, 1) <> substr(q.name, i, 1)) = 1))) as sim
  from (select staff as name from cel where staff <> '' union select x->>'staff' from _rows where t = 'home') q
  left join ste f on f.active and f.nm = q.name group by q.name),
seat as materialized (select w.week, w.cls, w.subject, cma.cid, sb.id as subject_id,
    (select s.id from class.sessions s join class.session_cells c on c.session_id = s.id and c.class_id = cma.cid and c.subject_id = sb.id
      where s.term_id = (select id from ta) and s.kind = 'class' and s.week_label = w.week || '주차' order by s.on_date, s.start_t, s.id limit 1) as session_id
  from (select distinct x->>'week' as week, x->>'cls' as cls, x->>'subject' as subject from _rows where t = 'rec') w left join cma on cma.cls = w.cls left join sbj sb on sb.name = w.subject),
mk as (select r.x, case when r.x->>'term' = 'plan' then (select id from tb) else (select id from ta) end as term_id,
    (select min(a.date) from assess.assessments a where a.workspace_id = '${WS}' and a.kind = 'mock' and a.status = 'active' and a.school_year = (r.x->>'school_year')::int and a.round = (r.x->>'round')::int) as day,
    (select array_agg(a.id) from assess.assessments a where a.workspace_id = '${WS}' and a.kind = 'mock' and a.status = 'active'
        and a.school_year = (r.x->>'school_year')::int and a.round = (r.x->>'round')::int) as aids from _rows r where r.t = 'mock'),
cls as (
  -- 주간 기록(과제 · 적극성)
  select 'rec'::text as t, r.x->>'i' as i, (select id from ta) as term_id, seat.session_id, seat.cid as class_id, seat.subject_id, who.sid as student_id, null::uuid as staff_id, null::bigint as ref,
    case when who.sid is null or seat.session_id is null then 'skip' when e.session_id is null then 'new'
         when (r.x->>'hw' is null or e.hw is not distinct from r.x->>'hw') and (r.x->>'act' is null or e.act_g is not distinct from r.x->>'act') then 'same'
         when e.updated_by = '${BY}' and (r.x->>'hw' is null or e.hw is null or e.hw = r.x->>'hw') and (r.x->>'act' is null or e.act_g is null or e.act_g = r.x->>'act') then 'add' else 'keep' end as act,
    case when who.sid is null then who.why when seat.session_id is null then '그 주차 · 반 · 과목의 수업 칸이 없음' end as why, r.x
  from _rows r join who on who.k = r.x->>'p' left join seat on seat.week = r.x->>'week' and seat.cls = r.x->>'cls' and seat.subject = r.x->>'subject'
  left join class.records e on e.session_id = seat.session_id and e.class_id = seat.cid and e.student_id = who.sid where r.t = 'rec'
  union all -- 복습 테스트
  select 'rev', r.x->>'i', (select id from ta), null, cma.cid, sb.id, who.sid, null, null,
    case when who.sid is null then 'skip' when e.no is null then 'new' when e.score is not distinct from (r.x->>'score')::numeric and e.state = r.x->>'state' then 'same' else 'keep' end, who.why, r.x
  from _rows r join who on who.k = r.x->>'p' left join cma on cma.cls = r.x->>'cls' left join sbj sb on sb.name = r.x->>'subject'
  left join class.review_scores e on e.term_id = (select id from ta) and e.subject_id = sb.id and e.student_id = who.sid and e.no = (r.x->>'no')::int where r.t = 'rev'
  union all -- 옮겨 온 횟수(날짜 없음)
  select 'cnt', r.x->>'i', (select id from ta), null, cma.cid, sb.id, who.sid, null, null,
    case when who.sid is null or (e.term_id is null and dat.n > 0 and ${DAT} = 'skip') then 'skip' when e.term_id is null then 'new' when (e.abs, e.late, e.book, e.beh) = ((r.x->>'abs')::int, (r.x->>'late')::int, (r.x->>'book')::int, (r.x->>'beh')::int) then 'same' else 'keep' end,
    coalesce(who.why, case when e.term_id is null and dat.n > 0 and ${DAT} = 'skip' then '${DATED}' end), r.x
  from _rows r join who on who.k = r.x->>'p' left join cma on cma.cls = r.x->>'cls' left join sbj sb on sb.name = r.x->>'subject' left join dat on dat.student_id = who.sid
  left join class.carried_counts e on e.term_id = (select id from ta) and e.subject_id = sb.id and e.student_id = who.sid where r.t = 'cnt'
  union all -- 기록 학기의 평가 규칙(엑셀 식). 과정 · 학기 어디든 규칙 줄이 하나라도 있으면 넣지 않는다
  select 'rule', r.x->>'i', (select id from ta), null, null, null, null, null, null,
    case when rul.src is null then 'new' when cardinality(rul.diff) = 0 then 'same' else 'keep' end, null, r.x
  from _rows r cross join rul where r.t = 'rule'
  union all -- 학기 ↔ 모의고사(점수는 모의고사 메뉴 것)
  select 'mock', mk.x->>'i', mk.term_id, null, null, null, null, null, mk.aids[1],
    case when coalesce(cardinality(mk.aids), 0) <> 1 then 'skip' when a.id is not null and a.no = (mk.x->>'no')::int then 'same' when a.id is not null or b.id is not null then 'keep' else 'new' end,
    case when coalesce(cardinality(mk.aids), 0) = 0 then '모의고사 메뉴에 그 시험이 없음' when cardinality(mk.aids) > 1 then '같은 학년도 · 차수 시험이 여럿' end, mk.x
  from mk left join class.term_mocks a on a.term_id = mk.term_id and a.assessment_id = mk.aids[1] left join class.term_mocks b on b.term_id = mk.term_id and b.no = (mk.x->>'no')::int
  union all -- 요일 틀
  select 'slot', r.x->>'i', (select id from tb), null, null, null, null, null, e.id, case when e.id is null then 'new' when e.end_t = r.x->>'end' then 'same' else 'keep' end, null, r.x
  from _rows r left join lateral (select s.id, s.end_t from class.slots s where s.term_id = (select id from tb) and s.weekday = (r.x->>'weekday')::int and s.start_t = r.x->>'start' order by s.id limit 1) e on true where r.t = 'slot'
  union all -- 주차
  select 'week', r.x->>'i', (select id from tb), null, null, null, null, null, e.id, case when e.id is null then 'new' when e.label = r.x->>'label' then 'same' else 'keep' end, null, r.x
  from _rows r left join class.weeks e on e.term_id = (select id from tb) and e.category = r.x->>'category' and e.no = (r.x->>'no')::int where r.t = 'week'
  union all -- 날짜별 회차 · 휴강(휴강은 그날에 줄이 하나라도 있으면 있는 것)
  select 'sess', r.x->>'i', (select id from tb), e.id, null, null, null, null, null, case when e.id is null then 'new' when e.kind = r.x->>'kind' and e.week_label = r.x->>'label' and e.end_t = r.x->>'end' then 'same' else 'keep' end, null, r.x
  from _rows r left join lateral (select s.id, s.kind, s.week_label, s.end_t from class.sessions s where s.term_id = (select id from tb) and s.on_date = (r.x->>'date')::date
      and (s.start_t = r.x->>'start' or r.x->>'kind' = 'holiday') order by (s.kind = r.x->>'kind') desc, s.id limit 1) e on true where r.t = 'sess'
  union all -- 진도
  select 'curr', r.x->>'i', (select id from tb), null, cmb.id, sb.id, null, null, w.id, case when e.week_id is null then 'new' when e.content = r.x->>'content' then 'same' else 'keep' end, null, r.x
  from _rows r left join cmb on cmb.code = r.x->>'cls' left join sbj sb on sb.name = r.x->>'subject'
  left join class.weeks w on w.term_id = (select id from tb) and w.category = r.x->>'category' and w.no = (r.x->>'no')::int
  left join class.curriculum e on e.week_id = w.id and e.subject_id = sb.id and e.class_id = cmb.id where r.t = 'curr'
  union all -- 수업 계획서
  select 'syl', r.x->>'i', (select id from tb), null, null, sb.id, null, null, null, case when e.term_id is null then 'new' when (e.goal, e.content, e.diff, e.summary) = (r.x->>'goal', r.x->>'content', r.x->>'diff', r.x->>'summary') then 'same' else 'keep' end, null, r.x
  from _rows r left join sbj sb on sb.name = r.x->>'subject' left join class.syllabus e on e.term_id = (select id from tb) and e.subject_id = sb.id where r.t = 'syl'
  union all -- 과정 글
  select 'letter', r.x->>'i', null, null, null, null, null, null, (select id from co), case when e.part is null then 'new' when e.body = r.x->>'body' then 'same' else 'keep' end, null, r.x
  from _rows r left join class.letter_texts e on e.course_id = (select id from co) and e.part = r.x->>'part' where r.t = 'letter'
  union all -- 새학기 예정(지금 반은 그대로. 옮기기는 학기 시작일 뒤 화면의 '적용'에서)
  select 'next', r.x->>'i', (select id from tb), null, cmb.id, null, who.sid, null, null, case when who.sid is null then 'skip' when e.student_id is null then 'new' when e.class_id = cmb.id and not e.paused then 'same' else 'keep' end, who.why, r.x
  from _rows r join who on who.k = r.x->>'p' left join cmb on cmb.code = r.x->>'cls' left join class.next_places e on e.term_id = (select id from tb) and e.student_id = who.sid where r.t = 'next'
  union all -- 담임(비어 있는 학생만)
  select 'home', r.x->>'i', null, null, null, null, who.sid, stf.id, null, case when who.sid is null or (stf.id is null and not (stf.n = 0 and ${ADD})) then 'skip' when en.homeroom_staff_id is null then 'new' when en.homeroom_staff_id = stf.id then 'same' else 'keep' end,
    coalesce(who.why, case when stf.id is null and not (stf.n = 0 and ${ADD}) then '강사 목록에 그 선생님이 없거나 여럿' end), r.x
  from _rows r join who on who.k = r.x->>'p' left join stf on stf.name = r.x->>'staff' left join en on en.id = who.sid where r.t = 'home'
  union all -- 달력
  select 'event', r.x->>'i', (select id from tb), null, null, null, null, null, e.id, case when e.id is null then 'new' else 'same' end, null, r.x
  from _rows r left join lateral (select v.id from calendar.events v where v.term_id = (select id from tb) and v.on_date = (r.x->>'date')::date and v.title = r.x->>'title' order by v.id limit 1) e on true where r.t = 'event')`;

/** 넣기를 막는 것(하나라도 있으면 아무것도 넣지 않음) */
const BLOCK = String.raw`jsonb_strip_nulls(jsonb_build_object(
  '과정을 찾지 못함', case when (select count(*) from co) <> 1 then true end,
  '기록 학기를 찾지 못함', case when exists (select 1 from _rows where t in ('rec', 'rev', 'cnt', 'rule') or (t = 'mock' and coalesce(x->>'term', '') <> 'plan')) and not exists (select 1 from ta) then true end,
  '새 학기를 찾지 못함', case when exists (select 1 from _rows where t in ('slot', 'sess', 'week', 'curr', 'syl', 'next', 'event') or (t = 'mock' and x->>'term' = 'plan')) and not exists (select 1 from tb) then true end,
  '엑셀 반을 정하지 못함', (select jsonb_agg(q.cls order by q.cls) from (select distinct x->>'cls' as cls from _rows where t in ('rec', 'rev', 'cnt') union select cls from ppl where k like 'n%' and cls <> '' and exists (select 1 from one where one.cls = ppl.cls and one.n = 1)) q left join cma on cma.cls = q.cls where cma.cid is null or cma.n * 5 < cma.tot * 4),
  '엑셀의 두 반이 한 반으로 모임', (select jsonb_agg(s) from (select string_agg(cls, '·' order by cls) as s from cma where exists (select 1 from _rows r where r.t in ('rec', 'rev', 'cnt') and r.x->>'cls' = cma.cls) group by cid having count(*) > 1) q),
  '새 학기 반을 정하지 못함', (select jsonb_agg(code order by code) from cmb where n <> 1),
  '과목을 정하지 못함', (select jsonb_agg(name order by name) from sbj where id is null),
  '다듬은 이름이 같은 엑셀 학생 줄', (select n from dup where n > 0),
  '새 학기 자료에서 같은 학생이 겹친 줄', (select sum(n) from (select count(*) as n from _rows r join who on who.k = r.x->>'p' where r.t in ('next', 'home') and who.cand is not null group by r.t, who.cand having count(*) > 1) q),
  '강사 목록의 사람과 헷갈리는 선생님', (select nullif(count(*), 0) from stf where sim and ${ADD}),
  '센터 글자가 다른 학생', (select nullif(count(distinct cand), 0) from who where f_cen and ${MIS} = ''),
  '엑셀에 센터 글자가 없어 견주지 못한 학생', (select nullif(count(distinct cand), 0) from who where f_nc and ${NOC} = ''),
  '옮겨 온 횟수를 넣을 학생 가운데 날짜 있는 기록이 이미 있는 학생', (select nullif(count(distinct z.student_id), 0) from cls z join dat on dat.student_id = z.student_id where z.t = 'cnt' and z.act = 'new' and ${DAT} = ''),
  '지금 반이 엑셀 반과 다른 학생', (select nullif(count(distinct cand), 0) from who where f_cls and ${MIS} = ''),
  '그만두었거나 휴회인 학생', (select nullif(count(distinct cand), 0) from who where f_st and ${MIS} = '')))`;

const KO = `case t when 'rec' then '주간 기록' when 'rev' then '복습 테스트' when 'cnt' then '옮겨 온 횟수' when 'rule' then '기록 학기 평가 규칙' when 'mock' then '모의고사 잇기' when 'slot' then '요일 틀' when 'week' then '주차' when 'sess' then '날짜별 회차' when 'curr' then '진도'
  when 'syl' then '수업 계획서' when 'letter' then '과정 글' when 'next' then '새학기 예정' when 'home' then '담임' when 'event' then '달력' end`;
const ACT = `case act when 'new' then '넣음' when 'add' then '빈칸 채움' when 'same' then '이미 있음' when 'keep' then '이미 있음(값이 다름 — 그대로 둠)' else '못 넣음' end`;
/** 요약(미리 보기와 넣기가 같은 꼴). FROM: c = 나누기 결과 */
const summary = (c: string) => String.raw`jsonb_build_object(
  'counts', (select jsonb_object_agg(ko, o) from (select ko, jsonb_object_agg(a, n) as o from (select ${KO} as ko, ${ACT} as a, count(*) as n from ${c} group by 1, 2) q group by ko) z),
  'cells', (select jsonb_build_object('과제', count(*) filter (where x->>'hw' is not null), '적극성', count(*) filter (where x->>'act' is not null)) from ${c} where t = 'rec' and act in ('new', 'add')),
  'not_in', coalesce((select jsonb_agg(jsonb_build_object('무엇', ko, '까닭', why, '줄', n) order by ko collate "C", why collate "C") from (select ${KO} as ko, why, count(*) as n from ${c} where act = 'skip' group by 1, 2) q), '[]'::jsonb),
  'differs', coalesce((select jsonb_agg(l order by l collate "C") from (select ${KO} || ': ' || coalesce((select on_date::text || ' ' || start_t from class.sessions s where s.id = z.session_id), x->>'date', x->>'part', x->>'no', '') || coalesce(' ' || (x->>'cls'), '') || coalesce(' ' || (x->>'subject'), '') as l
     from ${c} z where act = 'keep' limit 40) q), '[]'::jsonb))`;
/** 사람 · 반 · 강사 짝(이름은 내지 않음: 반 · 센터 · 까닭만) */
const MATCH = String.raw`jsonb_build_object(
  '반', coalesce((select jsonb_object_agg(cma.cls, k.name || ' (' || cma.n || '/' || cma.tot || '명)') from cma join class.classes k on k.id = cma.cid), '{}'::jsonb),
  '학생', (select jsonb_build_object('찾음', count(distinct sid), '못 찾음', count(distinct (nm, cls)) filter (where sid is null)) from who),
  '엑셀 학생', (select jsonb_build_object('줄', count(*), '찾음', count(distinct sid), '못 찾음', count(*) filter (where sid is null)) from who where k like 's%'),
  '다듬은 이름이 같은 엑셀 학생 줄', (select n from dup),
  '못 찾은 학생', coalesce((select jsonb_agg(jsonb_build_object('반', cls, '센터', cen, '까닭', why) order by cls collate "C", cen collate "C", why collate "C") from (select distinct nm, cls, cen, why from who where sid is null) q), '[]'::jsonb),
  '사이트에만 있는 학생', (select count(*) from en where exists (select 1 from ppl) and not exists (select 1 from who where who.cand = en.id)),
  '센터 글자가 다른 학생', (select count(distinct cand) from who where f_cen),
  '센터 글자가 한 글자이거나 여러 센터에 맞는 학생', (select count(distinct cand) from who where w_cen <> '센터 글자가 다름'),
  '센터 글자가 이름의 뒤쪽으로 맞은 학생', coalesce((select jsonb_agg(jsonb_build_object('엑셀', cen, '사이트', site, '학생', n) order by cen collate "C", site collate "C") from (select cen, site, count(distinct cand) as n from who where f_tail group by cen, site) q), '[]'::jsonb),
  '지금 반이 엑셀 반과 다른 학생', (select count(distinct cand) from who where f_cls),
  '그만두었거나 휴회인 학생', (select count(distinct cand) from who where f_st),
  '엑셀에 센터 글자가 없어 견주지 못한 학생', (select count(distinct cand) from who where f_nc),
  '새 학기 자료에 센터가 없어 견주지 못한 학생', (select count(distinct cand) from who where k like 'n%' and cen = ''),
  '보관한 학생이라 찾기에서 뺀 학생', (select count(distinct arc.id) from arc join ppl p on p.nm = arc.nm),
  '강사', (select jsonb_build_object('찾음', count(*) filter (where n = 1), '목록에 없음', count(*) filter (where n = 0), '여럿', count(*) filter (where n > 1), '모두', count(*), '새로 만듦', count(*) filter (where n = 0 and not sim and ${ADD}), '목록의 사람과 헷갈림', count(*) filter (where sim)) from stf),
  '강사 목록', (select jsonb_build_object('사람', count(*), '센터가 정해진 사람', count(*) filter (where f.center_id is not null), '계정에 이어진 사람', count(*) filter (where f.email is not null), '과목이 적힌 사람', count(*) filter (where cardinality(f.subjects) > 0)) from org.staff f where f.workspace_id = '${WS}' and f.active),
  '강사 없이 넣는 칸', (select count(*) from cel left join stf on stf.name = cel.staff where stf.id is null and not coalesce(stf.n = 0 and ${ADD}, false)))`;

/** 대조(class_check.ts)에 쓰는 짝: 엑셀 학생 줄 → 학생 번호, 과목 이름 → 과목 번호, 엑셀 반 → 사이트 반 */
export const matchPlan = `with ${CLS} select jsonb_build_object('course', (select id from co), 'term', (select id from ta), 'who', (select coalesce(jsonb_agg(jsonb_build_object('k', k, 'sid', sid)), '[]'::jsonb) from who),
  'subjects', (select coalesce(jsonb_object_agg(name, id), '{}'::jsonb) from sbj), 'classes', (select coalesce(jsonb_object_agg(cma.cls, jsonb_build_object('id', k.id, 'name', k.name)), '{}'::jsonb) from cma join class.classes k on k.id = cma.cid)) as p`;
/** 못 이은 학생의 이름(사람이 볼 파일에만 쓴다 — 화면 · 실행 기록에 내지 않는다) */
export const namesPlan = `with ${CLS} select jsonb_build_object('엑셀에만', (select coalesce(jsonb_agg(jsonb_build_object('이름', nm, '반', cls, '센터', cen, '까닭', why) order by cls, nm), '[]'::jsonb) from (select distinct nm, cls, cen, why from who where sid is null) q),
  '헷갈리는 선생님', (select coalesce(jsonb_agg(jsonb_build_object('자료', stf.name, '목록', (select jsonb_agg(e.raw order by e.raw) from ste e where left(e.nm, 1) = left(stf.name, 1) or strpos(e.nm, stf.name) > 0 or strpos(stf.name, e.nm) > 0 or right(e.nm, 2) = right(stf.name, 2))) order by stf.name), '[]'::jsonb) from stf where sim),
  '사이트에만', (select coalesce(jsonb_agg(jsonb_build_object('이름', en.nm, '반', k.name, '센터', en.cen) order by k.name, en.nm), '[]'::jsonb) from en left join class.classes k on k.id = en.class_id where not exists (select 1 from who where who.cand = en.id))) as p`;

/** 학기에 잇는 모의고사: 고른 기준(학년도 · 차수)과 수 — 0 도 적는다 */
const MOCKS = String.raw`(select case when count(*) = 0 then '{}'::jsonb else jsonb_build_object('모의고사 잇기', jsonb_build_object('고른 시험', jsonb_agg((x->>'school_year') || '학년도 ' || (x->>'round') || '차 → ' || (x->>'no') || '회' order by x->>'term', (x->>'no')::int),
  '잇는 시험', count(*) filter (where act = 'new'), '이미 이어짐', count(*) filter (where act = 'same'), '다르게 이어져 있어 그대로 둠', count(*) filter (where act = 'keep'), '찾지 못함', count(*) filter (where act = 'skip'))) end from cls where t = 'mock')`;

/** 기록 학기 평가 규칙 한 줄: 이미 있는 규칙이 넣으려던 값과 같은가 */
const RULE = String.raw`coalesce((select jsonb_build_object('평가 규칙', case when src is null then '규칙 줄이 없어 넣음' when src like '다른 학기%' then src || ' 있어 넣지 않음 — 기록 학기는 기본 규칙으로 셈함'
    when cardinality(diff) = 0 then src || '이 있어 넣지 않음 — 넣으려던 값과 같음' else src || '이 있어 넣지 않음 — 넣으려던 값과 다름: ' || array_to_string(diff, ', ') end) from rul), '{}'::jsonb)`;

/** 옮겨 온 횟수를 새로 넣을(또는 dated=skip 이라 뺀) 학생 가운데 그 학기에 날짜 있는 지각 · 결석 · 미지참 · 태도 지적이 이미 있는 학생과 그 기록 줄 */
const TWICE = String.raw`(select jsonb_build_object('두 번 셀 수 있는 학생', jsonb_build_object('학생', count(*), '날짜 있는 기록 줄', coalesce(sum(n), 0))) from dat
  where student_id in (select student_id from cls where t = 'cnt' and (act = 'new' or why = '${DATED}')))`;
/** 준 시행일과 모의고사 메뉴의 시행일 */
const DAYS = String.raw`(select jsonb_build_object('준 날짜가 모의고사 메뉴와 다른 시험', coalesce(jsonb_agg((x->>'no') || '회: 준 날짜 ' || (x->>'on_date') || ' · 메뉴 ' || day order by x->>'term', (x->>'no')::int) filter (where day <> (x->>'on_date')::date), '[]'::jsonb),
  '모의고사 메뉴에 날짜가 없는 시험', count(*) filter (where day is null)) from mk where cardinality(aids) = 1)`;
/** 어디에 넣는가: 준 글이 아니라 DB 에서 찾은 과정 · 학기를 되읽는다(이미 있는 기록 수도 — 틀린 학기를 알아보게) */
const TERM = (id: string) => `(select jsonb_build_object('이름', t.name, '기간', coalesce(t.starts_on::text, '?') || ' ~ ' || coalesce(t.ends_on::text, '?'), '회차', (select count(*) from class.sessions s where s.term_id = t.id),
  '이미 있는 주간 기록 줄', (select count(*) from class.records r join class.sessions s on s.id = r.session_id where s.term_id = t.id)) from class.terms t where t.id = (select id from ${id}))`;
const WHERE = `jsonb_build_object('DB', current_database(), '과정', (select c.name from class.courses c join co on co.id = c.id), '기록 학기', ${TERM("ta")}, '새 학기', ${TERM("tb")})`;

const plan = `with ${CLS} select jsonb_build_object('어디에', ${WHERE}, 'blocked', ${BLOCK}, 'match', ${MATCH}) || ${TWICE} || ${DAYS} || ${RULE} || ${summary("cls")} || ${MOCKS} as p`;

/** 이 도구가 만든 회차 · 요일 틀의 빈 강사 칸(강사가 나중에 생겼을 때 채움) */
const load = String.raw`
create temp table _made(kind text, v jsonb) on commit drop;
with ${CLS} select ${BLOCK} into v_rec;
if to_jsonb(v_rec)->'jsonb_strip_nulls' <> '{}'::jsonb then raise exception '넣을 수 없습니다: %. 아무것도 넣지 않았습니다.', to_jsonb(v_rec)->'jsonb_strip_nulls'; end if;
create temp table _match on commit drop as with ${CLS} select ${MATCH} as m;
if ${ADD} then
  with ${CLS}, a as (insert into org.staff (workspace_id, name, subjects)
    select '${WS}', stf.name, coalesce((select array_agg(distinct s.name) from cel join sbj on sbj.name = cel.subject join class.subjects s on s.id = sbj.id where cel.staff = stf.name), '{}') from stf where stf.n = 0 returning id)
  insert into _made select 'staff', to_jsonb(id) from a;
end if;
create temp table _cls on commit drop as with ${CLS} select * from cls;
create temp table _cel on commit drop as with ${CLS} select cel.i, cel.o, cmb.id as class_id, sbj.id as subject_id, stf.id as staff_id, cel.note
  from cel join cmb on cmb.code = cel.cls join sbj on sbj.name = cel.subject left join stf on stf.name = cel.staff;
-- 1) 지난 기록
insert into class.records (session_id, class_id, student_id, hw, act_g, updated_by)
  select session_id, class_id, student_id, x->>'hw', x->>'act', '${BY}' from _cls where t = 'rec' and act = 'new';
update class.records e set hw = coalesce(e.hw, c.x->>'hw'), act_g = coalesce(e.act_g, c.x->>'act'), updated_at = now()
  from _cls c where c.t = 'rec' and c.act = 'add' and e.session_id = c.session_id and e.class_id = c.class_id and e.student_id = c.student_id and e.updated_by = '${BY}';
insert into class.review_scores (term_id, subject_id, student_id, no, score, state, class_id, updated_by)
  select term_id, subject_id, student_id, (x->>'no')::int, (x->>'score')::numeric, x->>'state', class_id, '${BY}' from _cls where t = 'rev' and act = 'new';
insert into class.carried_counts (term_id, subject_id, student_id, abs, late, book, beh, updated_by)
  select term_id, subject_id, student_id, (x->>'abs')::int, (x->>'late')::int, (x->>'book')::int, (x->>'beh')::int, '${BY}' from _cls where t = 'cnt' and act = 'new';
insert into class.term_rules (term_id, weights, cat_weights, hw_scale, note_penalty, alert, review_n, mock_mode, act_mode, test_mode, updated_by)
  select term_id, x->'weights', x->'cat_weights', x->'hw_scale', (x->>'note_penalty')::numeric, x->'alert', (x->>'review_n')::int, x->>'mock_mode', x->>'act_mode', x->>'test_mode', '${BY}' from _cls where t = 'rule' and act = 'new';
insert into class.term_mocks (term_id, no, assessment_id, on_date, updated_by)
  select term_id, (x->>'no')::int, ref, (x->>'on_date')::date, '${BY}' from _cls where t = 'mock' and act = 'new';
-- 2) 새 학기: 주차 → 요일 틀 → 회차(주차 이름으로 이음) → 진도
with a as (insert into class.weeks (term_id, category, no, label) select term_id, x->>'category', (x->>'no')::int, x->>'label' from _cls where t = 'week' and act = 'new' returning id)
  insert into _made select 'weeks', to_jsonb(id) from a;
for v_rec in select * from _cls where t = 'slot' and act = 'new' order by (x->>'sort')::int loop
  insert into class.slots (term_id, weekday, start_t, end_t, sort) values (v_rec.term_id, (v_rec.x->>'weekday')::int, v_rec.x->>'start', v_rec.x->>'end', (v_rec.x->>'sort')::int) returning id into v_n;
  insert into _made values ('slots', to_jsonb(v_n));
  insert into class.slot_cells (slot_id, class_id, subject_id, staff_id, note) select v_n, class_id, subject_id, staff_id, note from _cel where i = v_rec.i;
end loop;
for v_rec in select * from _cls where t = 'sess' and act = 'new' order by x->>'date', x->>'start' loop
  insert into class.sessions (term_id, on_date, start_t, end_t, kind, week_label, note, week_id, updated_by)
    values (v_rec.term_id, (v_rec.x->>'date')::date, v_rec.x->>'start', v_rec.x->>'end', v_rec.x->>'kind', v_rec.x->>'label', v_rec.x->>'note',
      (select w.id from class.weeks w where w.term_id = v_rec.term_id and w.category = '수학' and w.label = v_rec.x->>'label' and v_rec.x->>'label' <> '' order by w.no limit 1), '${BY}') returning id into v_n;
  insert into class.session_cells (session_id, class_id, subject_id, staff_id, note) select v_n, class_id, subject_id, staff_id, note from _cel where i = v_rec.i;
end loop;
with a as (update class.session_cells c set staff_id = q.staff_id from _cls z join class.sessions s on s.id = z.session_id and s.updated_by = '${BY}' join _cel q on q.i = z.i and q.staff_id is not null
    where z.t = 'sess' and z.act = 'same' and c.session_id = s.id and c.class_id = q.class_id and c.subject_id = q.subject_id and c.staff_id is null returning 1)
  insert into _made select 'staff_filled', to_jsonb(count(*)) from a having count(*) > 0;
with a as (update class.slot_cells c set staff_id = q.staff_id from _cls z join class.slots s on s.id = z.ref and s.ver = 1 join _cel q on q.i = z.i and q.staff_id is not null
    where z.t = 'slot' and z.act = 'same' and to_jsonb(s.id) in (${MADE("slots")}) and c.slot_id = s.id and c.class_id = q.class_id and c.subject_id = q.subject_id and c.staff_id is null returning 1)
  insert into _made select 'staff_filled', to_jsonb(count(*)) from a having count(*) > 0;
insert into class.curriculum (week_id, subject_id, class_id, content, updated_by)
  select w.id, c.subject_id, c.class_id, c.x->>'content', '${BY}' from _cls c join class.weeks w on w.term_id = c.term_id and w.category = c.x->>'category' and w.no = (c.x->>'no')::int where c.t = 'curr' and c.act = 'new';
insert into class.syllabus (term_id, subject_id, goal, content, diff, summary, updated_by)
  select term_id, subject_id, x->>'goal', x->>'content', x->>'diff', x->>'summary', '${BY}' from _cls where t = 'syl' and act = 'new';
insert into class.letter_texts (course_id, part, body, updated_by) select ref, x->>'part', x->>'body', '${BY}' from _cls where t = 'letter' and act = 'new';
insert into class.next_places (term_id, student_id, class_id, from_term_id, updated_by)
  select term_id, student_id, class_id, (select t.id from class.terms t join class.terms n on n.course_id = t.course_id where n.id = _cls.term_id and t.name = ${O}->>'record_term'), '${BY}' from _cls where t = 'next' and act = 'new';
with a as (update class.enrollments e set homeroom_staff_id = c.staff_id, ver = e.ver + 1, updated_at = now(), updated_by = '${BY}' from _cls c
    where c.t = 'home' and c.act = 'new' and e.student_id = c.student_id and e.course_id = (select id from class.courses where workspace_id = '${WS}' and name = ${O}->>'course') and e.homeroom_staff_id is null
    returning e.course_id, e.student_id, e.homeroom_staff_id)
  insert into _made select 'homeroom', jsonb_build_array(course_id, student_id, homeroom_staff_id) from a;
insert into calendar.events (workspace_id, course_id, term_id, on_date, title, note, created_by, updated_by)
  select '${WS}', t.course_id, c.term_id, (c.x->>'date')::date, c.x->>'title', c.x->>'note', '${BY}', '${BY}' from _cls c join class.terms t on t.id = c.term_id where c.t = 'event' and c.act = 'new';
insert into core.audit_log (email, workspace_id, area, action, detail) select '${BY}', '${WS}', 'class', '실전특강 자료 넣기', ${summary("_cls")}->'counts';
`;

/** 넣은 뒤 다시 나눠: 줄 수가 그대로 다 가려졌고(사람 줄 포함) 넣을 것이 남지 않음 */
const checkTarget = `(with ${CLS} select jsonb_build_object('rows', (select count(*) from cls) + (select count(*) from ppl), 'left', (select count(*) from cls where act in ('new', 'add'))))`;
const report = `(select jsonb_build_object('match', (select m from _match), 'made', coalesce((select jsonb_object_agg(kind, vs) from (select kind, jsonb_agg(v) as vs from _made group by kind) q), '{}'::jsonb)) || ${summary("_cls")})`;

/** 사람이 고친 흔적이 없는, 이 도구가 만든 것만. 학생 기록이 달린 회차 · 옮기기를 마친 새학기 예정 · 빼기가 달린 모의고사 잇기는 남긴다 */
const undo = String.raw`
create temp table _n(k text, n bigint) on commit drop;
create temp table _slots on commit drop as select (v #>> '{}')::bigint as id from (${MADE("slots")}) q;
create temp table _weeks on commit drop as select (v #>> '{}')::bigint as id from (${MADE("weeks")}) q;
create temp table _staff on commit drop as select (v #>> '{}')::uuid as id from (${MADE("staff")}) q;
create temp table _home on commit drop as select distinct (v->>0)::bigint as course_id, (v->>1)::uuid as student_id, (v->>2)::uuid as staff_id from (${MADE("homeroom")}) q;
with d as (delete from class.records where updated_by = '${BY}' returning 1) insert into _n select '주간 기록', count(*) from d;
with d as (delete from class.review_scores where updated_by = '${BY}' returning 1) insert into _n select '복습 테스트', count(*) from d;
with d as (delete from class.carried_counts where updated_by = '${BY}' returning 1) insert into _n select '옮겨 온 횟수', count(*) from d;
with d as (delete from class.term_rules where updated_by = '${BY}' returning 1) insert into _n select '기록 학기 평가 규칙', count(*) from d;
with d as (delete from class.term_mocks m where m.updated_by = '${BY}' and not exists (select 1 from class.mock_skips s where s.mock_id = m.id) returning 1) insert into _n select '모의고사 잇기', count(*) from d;
with d as (delete from class.curriculum where updated_by = '${BY}' returning 1) insert into _n select '진도', count(*) from d;
with d as (delete from class.sessions s where s.updated_by = '${BY}' and not exists (select 1 from class.records r where r.session_id = s.id) and not exists (select 1 from class.review_scores r where r.session_id = s.id)
    and not exists (select 1 from class.mock_max r where r.session_id = s.id) and not exists (select 1 from assess.assessments a where a.class_session_id = s.id) returning 1) insert into _n select '날짜별 회차', count(*) from d;
with d as (delete from class.slots s using _slots q where s.id = q.id and s.ver = 1 returning 1) insert into _n select '요일 틀', count(*) from d;
with d as (delete from class.weeks w using _weeks q where w.id = q.id and not exists (select 1 from class.curriculum c where c.week_id = w.id) and not exists (select 1 from class.sessions s where s.week_id = w.id) returning 1) insert into _n select '주차', count(*) from d;
with d as (delete from class.syllabus where updated_by = '${BY}' returning 1) insert into _n select '수업 계획서', count(*) from d;
with d as (delete from class.letter_texts where updated_by = '${BY}' returning 1) insert into _n select '과정 글', count(*) from d;
with d as (delete from class.next_places where updated_by = '${BY}' and applied_at is null returning 1) insert into _n select '새학기 예정', count(*) from d;
with d as (update class.enrollments e set homeroom_staff_id = null, ver = e.ver + 1, updated_at = now() from _home q where e.course_id = q.course_id and e.student_id = q.student_id and e.homeroom_staff_id = q.staff_id and e.updated_by = '${BY}' returning 1)
  insert into _n select '담임', count(*) from d;
with d as (delete from calendar.events where updated_by = '${BY}' returning 1) insert into _n select '달력', count(*) from d;
with d as (delete from org.staff f using _staff q where f.id = q.id and f.email is null and f.updated_at = f.created_at and not exists (select 1 from class.session_cells c where c.staff_id = f.id) and not exists (select 1 from class.slot_cells c where c.staff_id = f.id)
    and not exists (select 1 from class.enrollments e where e.homeroom_staff_id = f.id) and not exists (select 1 from class.classes k where k.homeroom_staff_id = f.id) returning 1) insert into _n select '강사', count(*) from d;
insert into _undo select jsonb_build_object('뺀 것', (select jsonb_object_agg(k, n) from _n),
  '남긴 것(사람이 고쳤거나 이어서 씀)', jsonb_build_object('날짜별 회차', (select count(*) from class.sessions where updated_by = '${BY}'), '요일 틀', (select count(*) from class.slots s join _slots q on q.id = s.id),
    '주차', (select count(*) from class.weeks w join _weeks q on q.id = w.id), '모의고사 잇기', (select count(*) from class.term_mocks where updated_by = '${BY}'), '새학기 예정', (select count(*) from class.next_places where updated_by = '${BY}'),
    '강사', (select count(*) from org.staff f join _staff q on q.id = f.id)));
insert into core.audit_log (email, workspace_id, area, action, detail) select '${BY}', '${WS}', 'class', '실전특강 자료 넣기 되돌림', r from _undo;
`;

const job: Job = {
  id: JOB_ID, prodConfirm: true, plpgsql: true,
  source: "실전특강 기록 엑셀 · 새 학기 자료 파일",
  target: "class.records · review_scores · carried_counts · term_rules · term_mocks · slots · sessions · weeks · curriculum · syllabus · letter_texts · next_places · enrollments(담임) · calendar.events",
  extract: "", load, checkTarget, plan, report, undo,
};
export default job;
