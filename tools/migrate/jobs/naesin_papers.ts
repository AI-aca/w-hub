// 옛 내신 사이트 '문항 분석' 자료 → W-HUB 문항 분석(exam_analysis) — 5단계 5-E
// 원본: School Record 프로젝트 naesin 스키마(읽기만) — regions·schools·subjects·codes·exams·questions·exam_backups.
// 대상: org.centers.display_name · org.schools · exam_analysis.subjects/codes/papers/paper_questions/paper_backups.
// 기준: docs/인수인계/57_구분_기준.md, 작업 카드 docs/tasks/5_내신분석.md(5-E), 대조표 53번 7절·12절·19절.
//
// 무엇을 하나
//  1) 센터: 옛 센터 글자마다 W-HUB 의 '지금 운영' 센터를 찾는다(DB 함수 org.center_match(0021) — 이름이나 옛 이름 목록 aliases 에 그 글자가 든 센터,
//     지금 운영 센터가 먼저 — 과거 자료용만 맞으면 못 찾음, 이름의 꼴은 보지 않음. 둘 이상이면 막음).
//     작업공간은 별빛 = 작업공간 B, 나머지 = 작업공간 A(작업 카드 5-E). 센터를 새로 만들지 않는다(없으면 막음).
//     학원 표시 이름(옛 center_name)은 W-HUB 표시 이름이 비어 있을 때만 넣는다(W-HUB 에서 고친 이름은 덮지 않음).
//  2) 학교 140: 이미 옮긴 학교는 이름이 아니라 번호로 찾는다(SCHOOL_FIND — W-HUB 에서 이름을 바꿨어도 그 학교). 옮긴 적이 없으면 같은 센터·같은 이름 학교(Q-16 합침),
//     그것도 없으면 만든다(비활성은 비활성 그대로, 옛 순서). 다시 옮길 때 새로 만드는 학교가 있으면 미리 보기 warnings 에 적는다. 학교급이 다르면 막음.
//  3) 과목 18: 센터마다(없으면 만든다, 있으면 그대로 — 형식이 다르면 막음). 선택 목록 204: 작업공간마다 하나(Q-14, 6센터가 같음 → 합침).
//  4) 시험 337·문항: 옛 시험 한 줄 = W-HUB 시험 하나(legacy_ref 'naesin.exams:<id>'). 작성자·총평·비고·옛 저장자 글자(legacy_by)·옛 저장 시각.
//     문항은 순서(seq) 그대로·번호 겹침 그대로(Q-15)·칸 값 그대로(목록 밖 난이도도 보존). 다만 번호 칸이 한도(20자)를 넘으면
//     그 문항의 차례(seq)를 번호로 넣고 원래 글은 비고 앞에 옮긴다(원본에서 읽을 때 — 대조도 같은 값). 몇 줄인지 warnings·결과(long_no)에 적는다.
//  5) 직전 저장본 25: 시험 열쇠당 하나. W-HUB 에서 새로 생긴 저장본(옮기기가 넣은 것이 아님)은 덮지 않는다.
//  6) 다시 돌려도 같은 결과: 시험 내용이 같으면 건너뜀(same), 바뀌었고 W-HUB 에서 아무도 안 고쳤으면(마지막으로 고친 사람이 옮기기) 새로 채움(refresh),
//     ver 는 보지 않는다: 0054(비고를 세부 내용 아래로)가 사람 손 없이 ver 를 올린다. 화면에서 고치면 고친 사람이 늘 바뀐다.
//     새로 채운 시험의 비고는 비고 칸에만 있다 → 넣은 뒤 0054 를 한 번 더 돌린다(두 번 돌려도 두 번 붙지 않음).
//     W-HUB 에서 고친 시험은 덮지 않음(kept). 같은 열쇠의 W-HUB 시험(옮긴 것이 아님)이 있으면 막음(conflict).
//     잠금 순서는 서버와 같다: 선택 목록(paper-codes) → 과목(naesin-subjects) → 시험 열쇠(paper|…) → 시험 줄.
//  6-1) 새 사이트에서 선생님이 지운 시험·학교·과목·선택 목록 줄은 다시 넣지 않는다(removed — ../removed.ts). 미리 보기 removed 에 무엇인지 적는다.
//  7) 넣은 것의 번호(새 학교·과목·선택 목록 줄·표시 이름)는 실행 기록(core.migration_runs.detail.report)에 남겨 되돌리기가 그것만 지운다.
// 개인정보: 이 작업의 자료에는 학생 이름이 없다(문항·총평·작성자 글자뿐). 그래도 자료는 매개변수로만 보낸다(lib.ts). 출력은 개수·센터·학교급만.
import type { Job } from "../lib.ts";
import { CODES_SAVED, PAPER_REMOVED, SCHOOL_REMOVED, SUBJECT_REMOVED } from "../removed.ts";

export const BY = "migrate:naesin";
/** 작업공간 B 작업공간으로 가는 옛 센터(작업 카드 5-E: 별빛 → 작업공간 B 별빛) */
export const YONSEI_REGIONS = ["세종"];
const YONSEI = YONSEI_REGIONS.map((x) => `'${x.replace(/'/g, "''")}'`).join(", ");

/** 옛 센터 글자 → 작업공간·W-HUB 센터(두 작업 같이 씀). rg 는 region 칸이 있는 표. */
export const CENTER_MAP = (rg: string) => String.raw`
  select rg.*, h.id as center_id, h.name as center_name, h.display_name as dn_now, coalesce(h.hits, 0) as hits
  from (select r.*, case when r.region = any(array[${YONSEI}]::text[]) then 'yonsei' else 'weiz' end as ws from ${rg} r) rg
  left join lateral (
    select c.id, c.name, c.display_name, count(*) over () as hits from org.center_match(rg.ws, rg.region) c
    where c.kind = 'current'
  ) h on true`;

/** 학교 찾기(두 작업 같이 씀): ① 앞 실행이 남긴 표(core.migration_runs report.school_map — 옛 번호 → W-HUB 번호) ② 같은 센터·같은 이름
 *  ③ 앞서 옮긴 줄이 가리키는 학교(응시 줄에 남은 옮길 때 이름 school_name_at, 문항 분석은 옮긴 시험도) — 다른 옛 학교의 이름이 아니고 딱 한 곳일 때만.
 *  ②는 표가 없던 2026-12-05 실행을 위해, ③은 그 뒤 W-HUB 에서 이름을 바꾼 학교를 위해 둔다. 결과: id·level·how */
export const SCHOOL_MAP_CTE = String.raw`
smap as (
  select e.key::bigint as oid, (e.value #>> '{}')::bigint as sid
  from (select r.detail->'report'->'school_map' as m from core.migration_runs r
        where r.result = 'ok' and r.detail->>'job' = 'naesin_papers' and jsonb_typeof(r.detail->'report'->'school_map') = 'object' order by r.id desc limit 1) q,
       jsonb_each(q.m) e
),
-- 앞서 옮긴 응시 줄이 가리키는 학교(③). 학교마다 응시 줄을 다시 훑지 않게 한 번만 추린다
sev as materialized (
  select distinct t.center_id, t.school_name_at as name, t.school_id as sid from assess.attempts t where t.kind = 'naesin' and t.source = 'legacy' and t.school_id is not null
)`;
export const SCHOOL_FIND = (p: { ws: string; center: string; oid: string; name: string; oldNames: string; more?: string }) => String.raw`(
  select s.id, s.level, s.name, c.how from (
    select 1 as o, m.sid, 'number' as how from smap m where m.oid = ${p.oid}
    union all
    select 2, s0.id, 'name' from org.schools s0 where s0.workspace_id = ${p.ws} and s0.center_id = ${p.center} and s0.name = ${p.name}
    union all
    select 3, min(e.sid), 'record' from (
      select v.sid from sev v where v.center_id = ${p.center} and v.name = ${p.name} ${p.more ?? ""}) e
    where not exists (select 1 from org.schools sx where sx.id = e.sid and sx.name in (${p.oldNames})) having count(distinct e.sid) = 1
  ) c join org.schools s on s.id = c.sid and s.workspace_id = ${p.ws} and s.center_id = ${p.center}
  order by c.o limit 1)`;

/** 문항 번호 칸 한도(서버 lib/paper_cells.ts 와 같음). 넘으면 차례를 번호로, 원래 글은 비고 앞으로 */
export const NO_LIMIT = 20;
const Q_NO = `case when length(q.no) > ${NO_LIMIT} then q.seq::text else q.no end`;
const Q_NOTE = `case when length(q.no) > ${NO_LIMIT} then q.no || case when q.note = '' then '' else ' / ' || q.note end else q.note end`;

/** 시험 한 줄의 대조 지문(원본 rows 의 j 와 W-HUB 에서 다시 만든 j 가 같은 식) */
const LINE = (j: string) => String.raw`((${j}->>'ref') || ':' || md5(jsonb_build_array(${j}->'region', ${j}->'sname', ${j}->'year', ${j}->'subject', ${j}->'grade',
  ${j}->'semester', ${j}->'term', ${j}->'author', ${j}->'comment', ${j}->'memo', ${j}->'by', ${j}->'q')::text))`;
/** 0054 가 세부 내용 아래에 붙인 '[메모] 비고' 줄을 뗀 세부 내용(q = 문항 줄, p = 시험 줄). 비고 칸은 그대로 있어 뗀 글이 곧 옮길 때의 글이다.
 *  0054 는 시험의 ver 만 올리고 고친 사람은 그대로 둔다 → ver 가 1 인 시험(붙인 적 없음)은 손대지 않는다. 0054 가 아직 없어도 같은 결과 */
export const UNMEMO = (q: string, p: string) => String.raw`case when ${p}.ver > 1 and ${q}.note ~ '\S' and ${q}.content = '[메모] ' || ${q}.note then ''
  when ${p}.ver > 1 and ${q}.note ~ '\S' and right(${q}.content, length('[메모] ' || ${q}.note) + 1) = E'\n[메모] ' || ${q}.note
    then left(${q}.content, length(${q}.content) - length('[메모] ' || ${q}.note) - 1) else ${q}.content end`;
/** W-HUB 시험 줄(p) → 원본 j 와 같은 모양(학교 이름은 이어진 옛 학교의 이름 — W-HUB 에서 이름을 바꿨어도 같은 학교면 같음) */
const WJ = (p: string, region: string, sname: string) => String.raw`jsonb_build_object('ref', ${p}.legacy_ref, 'region', ${region},
  'sname', ${sname}, 'year', ${p}.school_year, 'subject', ${p}.subject, 'grade', ${p}.grade,
  'semester', ${p}.semester, 'term', ${p}.period, 'author', ${p}.author, 'comment', ${p}.comment, 'memo', ${p}.memo, 'by', ${p}.legacy_by,
  'q', coalesce((select jsonb_agg(jsonb_build_array(q.seq, q.no, q.form, q.source, q.qtype, q.unit, q.difficulty, q.variant, ${UNMEMO("q", p)}, q.note) order by q.seq)
                 from exam_analysis.paper_questions q where q.paper_id = ${p}.id), '[]'::jsonb))`;
const BK_LINE = (j: string) => String.raw`(concat_ws('|', ${j}->>'region', ${j}->>'sname', ${j}->>'year', ${j}->>'subject', ${j}->>'grade', ${j}->>'semester', ${j}->>'term')
  || ':' || md5((${j}->'data')::text))`;
const FP = (lines: string, order: string) => String.raw`('x' || substr(md5(coalesce(string_agg(${lines}, ';' order by ${order} collate "C"), '')), 1, 12))::bit(48)::bigint`;

/** 원본 대조값(원본 extract 와 W-HUB 의 '고친 시험(kept)'이 같은 식): rows 의 j 들에서 */
const SRC_CHECK = (rows: string) => String.raw`
  with r as (select j from ${rows})
  select jsonb_build_object(
    'regions', (select count(*) from r where j->>'t' = 'region'),
    'schools', (select count(*) from r where j->>'t' = 'school'),
    'subjects', (select count(*) from r where j->>'t' = 'subject'),
    'codes', (select count(*) from r where j->>'t' = 'code'),
    'exams', (select count(*) from r where j->>'t' = 'exam'),
    'questions', (select coalesce(sum(jsonb_array_length(j->'q')), 0) from r where j->>'t' = 'exam'),
    'backups', (select count(*) from r where j->>'t' = 'backup'),
    'exam_fp', (select ${FP(LINE("j"), "j->>'ref'")} from r where j->>'t' = 'exam'),
    'backup_fp', (select ${FP(BK_LINE("j"), BK_LINE("j"))} from r where j->>'t' = 'backup'))`;

const extract = String.raw`
with ex as (
  select e.id, s.region, s.name as sname, e.year, e.subject, e.grade, e.semester, e.term, e.author, e.comment, e.memo, e.updated_by, e.updated_at, e.school_id,
    coalesce((select jsonb_agg(jsonb_build_array(q.seq, ${Q_NO}, q.form, q.source, q.qtype, q.unit, q.difficulty, q.variant, q.content, ${Q_NOTE}) order by q.seq)
              from naesin.questions q where q.exam_id = e.id), '[]'::jsonb) as q,
    coalesce((select jsonb_agg(q.seq order by q.seq) from naesin.questions q where q.exam_id = e.id and length(q.no) > ${NO_LIMIT}), '[]'::jsonb) as longno
  from naesin.exams e join naesin.schools s on s.id = e.school_id
),
xr as (
  select 1 as o, name as k, jsonb_build_object('t', 'region', 'region', name, 'sort', sort, 'cn', center_name) as j from naesin.regions
  union all
  select 2, lpad(id::text, 12, '0'), jsonb_build_object('t', 'school', 'id', id, 'region', region, 'name', name, 'level', level, 'active', active, 'sort', sort,
    'scored', exists (select 1 from naesin.results r where r.school_id = sc.id or (r.region = sc.region and r.school_name = sc.name))) from naesin.schools sc
  union all
  select 3, region || '|' || name, jsonb_build_object('t', 'subject', 'region', region, 'name', name, 'layout', layout, 'sort', sort, 'active', active) from naesin.subjects
  union all
  select 4, lpad(id::text, 12, '0'), jsonb_build_object('t', 'code', 'region', region, 'kind', kind, 'subject', subject, 'level', level, 'name', name, 'sort', sort) from naesin.codes
  union all
  select 5, lpad(id::text, 12, '0'), jsonb_build_object('t', 'exam', 'ref', 'naesin.exams:' || id, 'region', region, 'school', school_id, 'sname', sname, 'year', year,
    'subject', subject, 'grade', grade, 'semester', semester, 'term', term, 'author', author, 'comment', comment, 'memo', memo, 'by', updated_by, 'at', updated_at, 'q', q, 'longno', longno) from ex
  union all
  select 6, concat_ws('|', s.region, s.name, b.year, b.subject, b.grade, b.semester, b.term),
    jsonb_build_object('t', 'backup', 'region', s.region, 'school', b.school_id, 'sname', s.name, 'year', b.year, 'subject', b.subject, 'grade', b.grade,
      'semester', b.semester, 'term', b.term, 'at', b.backup_at,
      'data', jsonb_build_object('author', b.author, 'comment', b.comment, 'memo', b.memo, 'questions', b.questions, 'saved_at', b.saved_at, 'saved_by', b.saved_by))
  from naesin.exam_backups b join naesin.schools s on s.id = b.school_id
)
select jsonb_build_object(
  'rows', coalesce((select jsonb_agg(j order by o, k collate "C") from xr), '[]'::jsonb),
  'check', jsonb_build_object('rows', (select count(*) from xr)) || (${SRC_CHECK("xr")})) as data`;

/** 계획(쓰지 않음). 미리 보기와 넣기가 같은 식. 임시 표 _in(d) 만 읽는다. 학교 번호(sid)는 넣기 전에는 비어 있을 수 있다(새 학교). */
const CTE = String.raw`
op as (select coalesce(d->'opts', '{}'::jsonb) as o from _in),
xs as (select x from _in, jsonb_array_elements(d->'rows') x),
rg0 as (select x->>'region' as region, (x->>'sort')::int as sort, coalesce(x->>'cn', '') as cn from xs where x->>'t' = 'region'),
cm as (${CENTER_MAP("rg0")}),
${SCHOOL_MAP_CTE},
so as (select (x->>'id')::bigint as oid, x->>'region' as region, x->>'name' as name, x->>'level' as level, (x->>'active')::boolean as active, (x->>'sort')::int as sort,
              coalesce((x->>'scored')::boolean, false) as scored
       from xs where x->>'t' = 'school'),
pev as materialized (
  select distinct (x->>'school')::bigint as oid, p.school_id as sid from xs join exam_analysis.papers p on p.legacy_ref = x->>'ref' and p.updated_by = '${BY}' where x->>'t' = 'exam'
),
sm as (
  select so.*, cm.ws, cm.center_id, s.id as sid, s.level as wlevel, s.name as wname, s.how, sp.sid as was,
    s.id is null and not so.scored and not exists (select 1 from xs e where e.x->>'t' in ('exam', 'backup') and (e.x->>'school')::bigint = so.oid)
      and ${SCHOOL_REMOVED({ ws: "cm.ws", center: "cm.center_id", name: "so.name", oldNames: "select o.name from so o where o.region = so.region",
        lost: "(sp.sid is not null and not exists (select 1 from org.schools sl where sl.id = sp.sid))" })} as removed
  from so join cm on cm.region = so.region
  left join smap sp on sp.oid = so.oid
  left join lateral ${SCHOOL_FIND({ ws: "cm.ws", center: "cm.center_id", oid: "so.oid", name: "so.name", oldNames: "select o.name from so o where o.region = so.region",
    more: "union all select v.sid from pev v where v.oid = so.oid" })} s on true
),
su as (
  select x->>'region' as region, x->>'name' as name, x->>'layout' as layout, (x->>'sort')::int as sort, (x->>'active')::boolean as active,
         cm.ws, cm.center_id, w.id as wid, w.layout as wlayout,
         w.id is null and ${SUBJECT_REMOVED("cm.center_id")} and not exists (select 1 from xs e where e.x->>'t' = 'exam' and e.x->>'region' = xs.x->>'region' and e.x->>'subject' = xs.x->>'name') as removed
  from xs join cm on cm.region = x->>'region'
  left join exam_analysis.subjects w on w.center_id = cm.center_id and w.name = x->>'name'
  where x->>'t' = 'subject'
),
co as (
  select q.*, w.id as wid, w.id is null and ${CODES_SAVED({ ws: "q.ws", kind: "q.kind", subject: "q.subject", level: "q.level" })} as removed from (
    select cm.ws, x->>'kind' as kind, x->>'subject' as subject, x->>'level' as level, x->>'name' as name, min((x->>'sort')::int) as sort, count(*) as n
    from xs join cm on cm.region = x->>'region' where x->>'t' = 'code' group by 1, 2, 3, 4, 5) q
  left join exam_analysis.codes w on w.workspace_id = q.ws and w.kind = q.kind and w.subject = q.subject and w.level = q.level and w.name = q.name
),
ex as (
  select x as j, x->>'ref' as ref, x->>'region' as region, (x->>'school')::bigint as oid, (x->>'year')::int as year, x->>'subject' as subject,
         (x->>'grade')::int as grade, (x->>'semester')::int as semester, x->>'term' as term, jsonb_array_length(x->'q') as qn
  from xs where x->>'t' = 'exam'
),
xe as (
  select ex.*, sm.ws, sm.center_id, sm.sid, p.id as pid,
    (select count(*) from exam_analysis.paper_questions q where q.paper_id = p.id) as have,
    case when p.id is null then
           case when exists (select 1 from exam_analysis.papers o where o.school_id = sm.sid and o.school_year = ex.year and o.subject = ex.subject
                             and o.grade = ex.grade and o.semester = ex.semester and o.period = ex.term) then 'conflict'
                when ${PAPER_REMOVED({ sid: "sm.sid", year: "ex.year", subject: "ex.subject", grade: "ex.grade", semester: "ex.semester", term: "ex.term" }, BY)} then 'removed' else 'new' end
         when p.updated_by = '${BY}' then
           case when p.school_id = sm.sid and ${LINE(WJ("p", "ex.region", "ex.j->>'sname'"))} = ${LINE("ex.j")} then 'same' else 'refresh' end
         else 'kept' end as action
  from ex join sm on sm.oid = ex.oid
  left join exam_analysis.papers p on p.workspace_id = sm.ws and p.legacy_ref = ex.ref
),
bo as (
  select x as j, (x->>'school')::bigint as oid, (x->>'year')::int as year, x->>'subject' as subject, (x->>'grade')::int as grade,
         (x->>'semester')::int as semester, x->>'term' as term
  from xs where x->>'t' = 'backup'
),
xb as (
  select bo.*, sm.ws, sm.center_id, sm.sid, b.id as bid,
    case when b.id is null then 'new' when b.backup_by = '${BY}' then case when b.data = bo.j->'data' then 'same' else 'refresh' end else 'kept' end as action
  from bo join sm on sm.oid = bo.oid
  left join exam_analysis.paper_backups b on b.school_id = sm.sid and b.school_year = bo.year and b.subject = bo.subject and b.grade = bo.grade
                                          and b.semester = bo.semester and b.period = bo.term
),
gone as (
  select p.id from exam_analysis.papers p where p.workspace_id in ('weiz', 'yonsei') and p.legacy_ref like 'naesin.exams:%'
    and p.legacy_ref not in (select ref from ex)
),
bad as (
  select 'exam_values' as k, count(*) as n from ex
  where not (ex.term in ('중간', '기말') and ex.semester in (1, 2) and ex.grade between 1 and 3 and ex.year between 2000 and 2100 and ex.qn <= 200
             and length(ex.subject) between 1 and 20 and length(ex.j->>'author') <= 40 and length(ex.j->>'comment') <= 10000 and length(ex.j->>'memo') <= 2000
             and length(ex.j->>'by') <= 40)
  union all
  select 'question_values', count(*) from ex, jsonb_array_elements(ex.j->'q') q
  where not ((q->>0)::int between 1 and 200 and length(q->>1) <= 20 and length(q->>2) <= 60 and length(q->>3) <= 60 and length(q->>4) <= 60 and length(q->>5) <= 100
             and length(q->>6) <= 60 and length(q->>7) <= 60 and length(q->>8) <= 2000 and length(q->>9) <= 2000)
  union all
  select 'code_values', count(*) from co where not (kind in ('form', 'source', 'qtype', 'difficulty', 'unit', 'variant') and level in ('중', '고')
                                                    and length(subject) between 1 and 20 and length(name) between 1 and 60)
  union all
  select 'school_values', count(*) from so where not (level in ('중', '고') and length(name) between 1 and 40)
  union all
  select 'subject_values', count(*) from su where not (layout in ('basic', 'english') and length(name) between 1 and 20)
)`;

const plan = String.raw`with ${CTE}
select jsonb_build_object(
  'options', (select o from op),
  'centers', (select jsonb_agg(jsonb_build_object('old', cm.region, 'workspace', cm.ws, 'to', cm.center_name, 'found', cm.center_id is not null, 'ambiguous', cm.hits > 1,
      'display_name', case when cm.cn = '' then 'none' when coalesce(cm.dn_now, '') = '' then 'set' when cm.dn_now = cm.cn then 'same' else 'kept_whub' end,
      'schools', jsonb_build_object('old', (select count(*) from sm where sm.region = cm.region), 'inactive', (select count(*) from sm where sm.region = cm.region and not sm.active),
                                    'existing', (select count(*) from sm where sm.region = cm.region and sm.sid is not null),
                                    'new', (select count(*) from sm where sm.region = cm.region and sm.sid is null and not sm.removed)),
      'subjects', jsonb_build_object('old', (select count(*) from su where su.region = cm.region), 'new', (select count(*) from su where su.region = cm.region and su.wid is null and not su.removed)),
      'exams', (select count(*) from xe where xe.region = cm.region),
      'exam_actions', (select coalesce(jsonb_object_agg(action, n), '{}') from (select action, count(*) as n from xe where xe.region = cm.region group by 1) q),
      'questions', (select coalesce(sum(qn), 0) from xe where xe.region = cm.region),
      'backups', (select count(*) from xb join sm on sm.oid = xb.oid where sm.region = cm.region),
      'backup_actions', (select coalesce(jsonb_object_agg(action, n), '{}') from (select xb.action, count(*) as n from xb join sm on sm.oid = xb.oid where sm.region = cm.region group by 1) q))
    order by cm.ws, cm.sort) from cm),
  'workspaces', (select jsonb_object_agg(ws, v) from (
     select cm.ws, jsonb_build_object(
       'centers', count(*),
       'exams', (select count(*) from xe where xe.ws = cm.ws), 'questions', (select coalesce(sum(qn), 0) from xe where xe.ws = cm.ws),
       'backups', (select count(*) from xb where xb.ws = cm.ws),
       'schools_new', (select count(*) from sm where sm.ws = cm.ws and sm.sid is null and not sm.removed),
       'codes', jsonb_build_object('old_rows', (select coalesce(sum(n), 0) from co where co.ws = cm.ws), 'distinct', (select count(*) from co where co.ws = cm.ws),
                                   'new', (select count(*) from co where co.ws = cm.ws and co.wid is null and not co.removed))) as v
     from cm group by cm.ws) q),
  'exam_actions', (select coalesce(jsonb_object_agg(action, n), '{}') from (select action, count(*) as n from xe group by 1) q),
  'backup_actions', (select coalesce(jsonb_object_agg(action, n), '{}') from (select action, count(*) as n from xb group by 1) q),
  'whub_changes', jsonb_build_object(
     'kept_exams', (select count(*) from xe where action = 'kept'), 'kept_backups', (select count(*) from xb where action = 'kept'),
     'renamed_schools', (select coalesce(jsonb_agg(sid order by sid), '[]') from sm where sid is not null and wname <> name)),
  'kept_exams', (select coalesce(jsonb_agg(jsonb_build_object('ref', xe.ref, 'whub_id', xe.pid, 'year', xe.year, 'semester', xe.semester, 'period', xe.term, 'subject', xe.subject,
                   'grade', xe.grade, 'why', '새 사이트에서 고침', 'old_changed', (xe.j->>'at')::timestamptz > p.created_at) order by xe.ref), '[]')
                 from xe join exam_analysis.papers p on p.id = xe.pid where xe.action = 'kept'),
  'removed', jsonb_build_object(
     'exams', (select coalesce(jsonb_agg(ref order by ref), '[]') from xe where action = 'removed'),
     'schools', (select coalesce(jsonb_agg(jsonb_build_object('center', cm.center_name, 'name', sm.name) order by cm.ws, cm.sort, sm.sort, sm.name), '[]') from sm join cm on cm.region = sm.region where sm.removed),
     'subjects', (select coalesce(jsonb_agg(jsonb_build_object('center', cm.center_name, 'name', su.name) order by cm.ws, cm.sort, su.sort), '[]') from su join cm on cm.region = su.region where su.removed),
     'codes', (select coalesce(jsonb_agg(jsonb_build_object('workspace', ws, 'kind', kind, 'subject', subject, 'level', level, 'name', name) order by ws, kind, subject, level, sort, name), '[]') from co where removed)),
  'long_no', (select coalesce(jsonb_agg(jsonb_build_object('ref', ex.ref, 'seq', ex.j->'longno') order by ex.ref), '[]') from ex where jsonb_array_length(ex.j->'longno') > 0),
  'question_no_repeats', (select count(*) from (select ex.ref from ex, jsonb_array_elements(ex.j->'q') q group by ex.ref having count(distinct q->>1) < count(*)) z),
  'gone_in_old', (select count(*) from gone),
  'blockers', jsonb_build_object(
     'centers_missing', (select coalesce(jsonb_agg(region), '[]') from cm where center_id is null),
     'centers_ambiguous', (select count(*) from cm where hits > 1),
     'school_level_mismatch', (select count(*) from sm where sm.sid is not null and sm.wlevel <> sm.level),
     'subject_layout_mismatch', (select count(*) from su where su.wid is not null and su.wlayout <> su.layout),
     'conflict_exams', (select count(*) from xe where action = 'conflict'),
     'bad_values', (select coalesce(jsonb_object_agg(k, n), '{}') from bad where n > 0)),
  'conflict_examples', jsonb_build_object('conflict_exams', (select coalesce(jsonb_agg(ref), '[]') from (select ref from xe where action = 'conflict' order by ref limit 5) q)),
  'stops', (select coalesce(jsonb_agg(w), '[]') from (
     select '옛 센터를 새 사이트에서 찾지 못함 ' || count(*) || '곳' as w from cm where center_id is null having count(*) > 0
     union all select '옛 센터 글자가 새 사이트의 여러 센터에 맞음 ' || count(*) || '곳' from cm where hits > 1 having count(*) > 0
     union all select '새 사이트의 같은 학교가 학교급이 다름 ' || count(*) || '곳' from sm where sid is not null and wlevel <> level having count(*) > 0
     union all select '새 사이트의 같은 이름 과목이 입력 형식이 다름 ' || count(*) || '개' from su where wid is not null and wlayout <> layout having count(*) > 0
     union all select '새 사이트에서 따로 만든 같은 시험이 있음 ' || count(*) || '개' from xe where action = 'conflict' having count(*) > 0
     union all select '칸 한도를 넘는 값이 있음 ' || sum(n) || '건(blockers.bad_values)' from bad having sum(n) > 0) q),
  'warnings', (select coalesce(jsonb_agg(w), '[]') from (
     select '번호 칸이 길어 이렇게 옮긴 줄 ' || sum(jsonb_array_length(ex.j->'longno')) || '개(차례를 번호로, 원래 글은 비고로 — long_no)' as w from ex having sum(jsonb_array_length(ex.j->'longno')) > 0
     union all select '새 사이트에서 고쳐 건너뛸 시험 ' || count(*) || '개(kept_exams) — 옛 사이트에서 그 뒤 바뀐 것은 손으로 맞춰야 함' from xe where action = 'kept' having count(*) > 0
     union all select '새 사이트에서 지운 시험 ' || (select count(*) from xe where action = 'removed') || '개 · 과목 ' || (select count(*) from su where removed) || '개 · 선택 목록 '
       || (select count(*) from co where removed) || '줄은 다시 넣지 않음(removed) — 과목 · 목록에는 옛 사이트에 새로 생긴 것이 섞일 수 있으니 이름을 볼 것'
       where exists (select 1 from xe where action = 'removed') or exists (select 1 from su where removed) or exists (select 1 from co where removed)
     union all select '옛 사이트와 이름이 달라진 학교 ' || count(*) || '곳 — 번호로 찾아 같은 학교로 이음(이름은 새 사이트 것 그대로)' from sm where sid is not null and wname <> name having count(*) > 0
     union all select '새 사이트에서 삭제한 학교라 만들지 않음 ' || count(*) || '곳(removed.schools) — 다시 쓰려면 화면에서 더함' from sm where removed having count(*) > 0
     union all select '다시 옮기는데 새로 만드는 학교 ' || count(*) || '곳 — 새 사이트에서 이름을 바꿨거나 옛 사이트에 새로 생긴 학교인지 확인' from sm
       where sid is null and not removed and exists (select 1 from core.migration_runs r where r.result = 'ok' and r.detail->>'job' = 'naesin_papers') and exists (select 1 from exam_analysis.papers p where p.legacy_ref like 'naesin.exams:%') having count(*) > 0
     union all select '옛 사이트에서 없어진 시험이 W-HUB 에 ' || count(*) || '개 남아 있음(지우지 않음 — 확인 필요)' as w from gone having count(*) > 0
     union all select '목록에 같은 값이 센터마다 다른 순서로 있음: ' || count(*) || '줄(가장 앞 순서로 합침)'
       from (select 1 from xs join cm on cm.region = x->>'region' where x->>'t' = 'code'
             group by cm.ws, x->>'kind', x->>'subject', x->>'level', x->>'name' having count(distinct x->>'sort') > 1) z having count(*) > 0) q)
) as plan`;

const load = String.raw`
-- 0) 센터
create temp table _cm on commit drop as with ${CTE} select region, sort, cn, ws, center_id, center_name, dn_now, hits from cm;
if exists (select 1 from _cm where center_id is null) then raise exception '옛 센터 %곳이 W-HUB 지금 운영 센터에 없어 아무것도 넣지 않았습니다.', (select count(*) from _cm where center_id is null); end if;
if exists (select 1 from _cm where hits > 1) then raise exception '옛 센터 글자가 W-HUB 의 여러 센터에 맞아 정할 수 없습니다. 아무것도 넣지 않았습니다.'; end if;
select count(*) into v_n from (with ${CTE} select 1 from bad where n > 0) q;
if v_n > 0 then raise exception '옛 자료에 W-HUB 칸 한도를 넘는 값이 있어(미리 보기 blockers.bad_values) 아무것도 넣지 않았습니다.'; end if;
-- 1) 잠금(서버와 같은 순서): 선택 목록 → 과목 → (학교를 만든 뒤) 시험 열쇠 → 시험 줄
perform pg_advisory_xact_lock(hashtext('paper-codes|' || ws)) from (select distinct ws from _cm order by 1) q;
perform pg_advisory_xact_lock(hashtext('naesin-subjects|' || center_id)) from (select distinct center_id from _cm order by 1) q;
-- 2) 학교(같은 센터·같은 이름이면 그 학교). 선생님이 삭제한 학교는 만들지 않는다(옛 시험 · 저장본 · 성적이 쓰지 않는 것만이라 아래에서 찾을 일이 없다)
create temp table _new_sc(id bigint) on commit drop;
create temp table _sm on commit drop as with ${CTE} select oid, region, name, level, active, sort, ws, center_id, sid, wlevel, removed, was from sm;
select count(*) into v_n from _sm where sid is not null and wlevel <> level;
if v_n > 0 then raise exception 'W-HUB 에 같은 이름 학교가 다른 학교급으로 있어 아무것도 넣지 않았습니다: %곳', v_n; end if;
with ins as (
  insert into org.schools (workspace_id, center_id, name, level, active, sort)
  select ws, center_id, name, level, active, sort from _sm where sid is null and not removed order by center_id, sort, name
  on conflict (workspace_id, center_id, name) do nothing returning id)
insert into _new_sc select id from ins;
update _sm set sid = s.id, wlevel = s.level from org.schools s where _sm.sid is null and not _sm.removed and s.workspace_id = _sm.ws and s.center_id = _sm.center_id and s.name = _sm.name;
if exists (select 1 from _sm where not removed and (sid is null or wlevel <> level)) then raise exception '학교를 만들지 못했습니다(같은 이름 다른 학교급 등).'; end if;
-- 3) 과목(센터마다)·선택 목록(작업공간마다). 선생님이 지운 것은 넣지 않는다(대조에서는 그만큼 뺀 것으로 센다)
create temp table _rm on commit drop as with ${CTE} select 'su' as t, count(*) as n from su where removed union all select 'co', coalesce(sum(n), 0) from co where removed;
create temp table _new_su(id bigint) on commit drop;
create temp table _new_co(id bigint) on commit drop;
select count(*) into v_n from (with ${CTE} select 1 from su where wid is not null and wlayout <> layout) q;
if v_n > 0 then raise exception 'W-HUB 에 같은 이름 과목이 다른 형식으로 있어 아무것도 넣지 않았습니다: %개', v_n; end if;
with ins as (
  insert into exam_analysis.subjects (workspace_id, center_id, name, layout, sort, active)
  select q.ws, q.center_id, q.name, q.layout, q.sort, q.active from (with ${CTE} select * from su where wid is null and not removed) q order by q.center_id, q.sort, q.name
  on conflict (center_id, name) do nothing returning id)
insert into _new_su select id from ins;
with ins as (
  insert into exam_analysis.codes (workspace_id, kind, subject, level, name, sort)
  select q.ws, q.kind, q.subject, q.level, q.name, q.sort from (with ${CTE} select * from co where wid is null and not removed) q order by q.ws, q.kind, q.subject, q.level, q.sort, q.name
  on conflict (workspace_id, kind, subject, level, name) do nothing returning id)
insert into _new_co select id from ins;
-- 4) 시험 열쇠 잠금 → 옮긴 시험 줄 잠금 → 분류
perform pg_advisory_xact_lock(hashtext('paper|' || k)) from (
  select distinct sm.sid || '|' || (x->>'year') || '|' || (x->>'subject') || '|' || (x->>'grade') || '|' || (x->>'semester') || '|' || (x->>'term') as k
  from _in, jsonb_array_elements(d->'rows') x join _sm sm on sm.oid = (x->>'school')::bigint where x->>'t' in ('exam', 'backup') order by 1) q;
perform 1 from exam_analysis.papers p where p.workspace_id in ('weiz', 'yonsei') and p.legacy_ref like 'naesin.exams:%' order by p.id for update;
create temp table _xe on commit drop as with ${CTE} select ref, j, region, ws, sid, pid, action, qn, have from xe;
select count(*) into v_n from _xe where action = 'conflict';
if v_n > 0 then raise exception '같은 학교·학년도·과목·학년·학기·시험의 W-HUB 시험(옮긴 것이 아님)이 이미 있어 아무것도 넣지 않았습니다: %개(예: %)', v_n,
  (select string_agg(ref, ', ') from (select ref from _xe where action = 'conflict' order by ref limit 5) q); end if;
-- 5) 시험·문항: 새로 채울 시험(refresh)은 내용을 바꾸고, 새 시험은 만든다. 저장 시각은 옛 시각(목록의 '마지막 저장'), 마지막 저장자 글자 = 옛 저장자(legacy_by)
update exam_analysis.papers p set school_id = x.sid, school_year = (x.j->>'year')::int, subject = x.j->>'subject', grade = (x.j->>'grade')::int,
       semester = (x.j->>'semester')::int, period = x.j->>'term', author = x.j->>'author', comment = x.j->>'comment', memo = x.j->>'memo', legacy_by = x.j->>'by',
       created_at = (x.j->>'at')::timestamptz, updated_at = (x.j->>'at')::timestamptz
  from _xe x where p.id = x.pid and x.action = 'refresh';
delete from exam_analysis.paper_questions where paper_id in (select pid from _xe where action = 'refresh');
insert into exam_analysis.papers (workspace_id, school_id, school_year, subject, grade, semester, period, author, comment, memo, legacy_by, legacy_ref,
                                  created_at, created_by, updated_at, updated_by)
  select x.ws, x.sid, (x.j->>'year')::int, x.j->>'subject', (x.j->>'grade')::int, (x.j->>'semester')::int, x.j->>'term', x.j->>'author', x.j->>'comment',
         x.j->>'memo', x.j->>'by', x.ref, (x.j->>'at')::timestamptz, '${BY}', (x.j->>'at')::timestamptz, '${BY}'
  from _xe x where x.action = 'new' order by x.ref;
create temp table _xp on commit drop as
  select x.ref, x.j, p.id as pid from _xe x join exam_analysis.papers p on p.workspace_id = x.ws and p.legacy_ref = x.ref where x.action in ('new', 'refresh');
insert into exam_analysis.paper_questions (paper_id, seq, no, form, source, qtype, unit, difficulty, variant, content, note)
  select x.pid, (q->>0)::int, q->>1, q->>2, q->>3, q->>4, q->>5, q->>6, q->>7, q->>8, q->>9
  from _xp x, jsonb_array_elements(x.j->'q') q order by x.pid, (q->>0)::int;
-- 6) 직전 저장본(옮기기가 넣은 것만 새로 채움, W-HUB 에서 생긴 것은 그대로)
create temp table _xb on commit drop as with ${CTE} select j, ws, sid, bid, action from xb;
update exam_analysis.paper_backups b set data = x.j->'data', backup_at = (x.j->>'at')::timestamptz from _xb x where b.id = x.bid and x.action = 'refresh';
insert into exam_analysis.paper_backups (workspace_id, school_id, school_year, subject, grade, semester, period, data, backup_at, backup_by)
  select x.ws, x.sid, (x.j->>'year')::int, x.j->>'subject', (x.j->>'grade')::int, (x.j->>'semester')::int, x.j->>'term', x.j->'data', (x.j->>'at')::timestamptz, '${BY}'
  from _xb x where x.action = 'new';
-- 7) 학원 표시 이름: W-HUB 쪽이 비어 있을 때만
create temp table _dn on commit drop as
  select c.id as center_id, m.cn as value from _cm m join org.centers c on c.id = m.center_id where m.cn <> '' and c.display_name = '';
update org.centers c set display_name = d.value from _dn d where c.id = d.center_id;`;

/** W-HUB 쪽 대조값: 옮긴 시험은 W-HUB 표에서 다시 만들고, W-HUB 에서 고쳐 건너뛴 시험(kept)·지운 시험(removed)·저장본만 옛 자료로 센다(덮지 않았으므로). */
const checkTarget = String.raw`
with mine as (select x.ref, x.region, p.id from _xe x join exam_analysis.papers p on p.workspace_id = x.ws and p.legacy_ref = x.ref where x.action not in ('kept', 'removed')),
wj as (select ${WJ("p", "(select m2.region from _cm m2 join org.schools s2 on s2.center_id = m2.center_id where s2.id = p.school_id)", "(select m3.name from _sm m3 where m3.sid = p.school_id limit 1)")} as j
       from mine m join exam_analysis.papers p on p.id = m.id
       union all select j from _xe where action in ('kept', 'removed')),
xs as (select x from _in, jsonb_array_elements(d->'rows') x),
bkw as (
  select jsonb_build_object('region', sm.region, 'sname', sm.name, 'year', b.school_year, 'subject', b.subject, 'grade', b.grade, 'semester', b.semester, 'term', b.period,
                            'data', b.data) as j
  from _xb x join exam_analysis.paper_backups b on b.id = coalesce(x.bid, (select b2.id from exam_analysis.paper_backups b2 where b2.school_id = x.sid
       and b2.school_year = (x.j->>'year')::int and b2.subject = x.j->>'subject' and b2.grade = (x.j->>'grade')::int and b2.semester = (x.j->>'semester')::int
       and b2.period = x.j->>'term'))
  join _sm sm on sm.sid = b.school_id and sm.oid = (x.j->>'school')::bigint
  where x.action <> 'kept'
  union all select j from _xb where action = 'kept'
)
select jsonb_build_object(
  'rows', (select count(*) from xs),
  'regions', (select count(*) from _cm m join org.centers c on c.id = m.center_id),
  'schools', (select count(*) from _sm where removed) + (select count(*) from _sm sm join org.schools s on s.id = sm.sid and s.level = sm.level and s.center_id = sm.center_id),
  'subjects', (select n from _rm where t = 'su') + (select count(*) from xs join _cm m on m.region = x->>'region'
               join exam_analysis.subjects w on w.center_id = m.center_id and w.name = x->>'name' and w.layout = x->>'layout' where x->>'t' = 'subject'),
  'codes', (select n from _rm where t = 'co') + (select count(*) from xs join _cm m on m.region = x->>'region'
            join exam_analysis.codes w on w.workspace_id = m.ws and w.kind = x->>'kind' and w.subject = x->>'subject' and w.level = x->>'level' and w.name = x->>'name'
            where x->>'t' = 'code'),
  'exams', (select count(*) from wj),
  'questions', (select coalesce(sum(jsonb_array_length(j->'q')), 0) from wj),
  'backups', (select count(*) from bkw),
  'exam_fp', (select ${FP(LINE("j"), "j->>'ref'")} from wj),
  'backup_fp', (select ${FP(BK_LINE("j"), BK_LINE("j"))} from bkw))`;

/** 넣은 뒤 결과 요약. 새로 만든 것의 번호(학교·과목·선택 목록·표시 이름 센터)는 되돌리기가 쓴다(개인정보 아님). */
const report = String.raw`select jsonb_build_object(
  'exam_actions', (select coalesce(jsonb_object_agg(action, n), '{}') from (select action, count(*) as n from _xe group by 1) q),
  'backup_actions', (select coalesce(jsonb_object_agg(action, n), '{}') from (select action, count(*) as n from _xb group by 1) q),
  'questions_written', (select coalesce(sum(qn), 0) from _xe where action in ('new', 'refresh')),
  'long_no', jsonb_build_object('rows', (select coalesce(sum(jsonb_array_length(j->'longno')), 0) from _xe where action not in ('kept', 'removed')),
    'text', (select '번호 칸이 길어 이렇게 옮긴 줄 ' || coalesce(sum(jsonb_array_length(j->'longno')), 0) || '개' from _xe where action not in ('kept', 'removed'))),
  'removed', jsonb_build_object('schools', (select count(*) from _sm where removed), 'subjects', (select n from _rm where t = 'su'), 'code_rows', (select n from _rm where t = 'co')),
  'school_map', (select coalesce(jsonb_object_agg(oid::text, coalesce(sid, was)) filter (where coalesce(sid, was) is not null), '{}') from _sm),
  'new_school_ids', (select coalesce(jsonb_agg(id order by id), '[]') from _new_sc),
  'new_subject_ids', (select coalesce(jsonb_agg(id order by id), '[]') from _new_su),
  'new_code_ids', (select coalesce(jsonb_agg(id order by id), '[]') from _new_co),
  'display_names', (select coalesce(jsonb_agg(jsonb_build_object('center_id', center_id, 'value', value) order by center_id), '[]') from _dn))`;

/** 되돌리기: 옮기기가 넣은 것만 — W-HUB 에서 아무도 안 고친 옮긴 시험(문항 같이), 옮기기가 넣은 직전 저장본, 실행 기록에 남은 새 선택 목록 줄·
 *  아무 시험·성적이 쓰지 않는 새 과목·어떤 표에서도 가리키지 않는 새 학교(외래 키 목록에서 자동으로 찾음), 그대로인 표시 이름. 고친 것은 남기고 개수를 알린다. */
export const UNDO = String.raw`
create temp table _ur on commit drop as
  select r.detail->'report' as rp from core.migration_runs r where r.result = 'ok' and r.detail->>'job' = 'naesin_papers';
create temp table _up on commit drop as
  select p.id, (p.updated_by = '${BY}') as clean from exam_analysis.papers p
  where p.workspace_id in ('weiz', 'yonsei') and p.legacy_ref like 'naesin.exams:%';
perform 1 from exam_analysis.papers where id in (select id from _up) order by id for update;
delete from exam_analysis.papers where id in (select id from _up where clean);
delete from exam_analysis.paper_backups where backup_by = '${BY}';
get diagnostics v_m = row_count;
delete from exam_analysis.codes where id in (select (jsonb_array_elements_text(rp->'new_code_ids'))::bigint from _ur);
get diagnostics v_n = row_count;
create temp table _us on commit drop as
  select s.id from exam_analysis.subjects s where s.id in (select (jsonb_array_elements_text(rp->'new_subject_ids'))::bigint from _ur)
    and not exists (select 1 from exam_analysis.papers p join org.schools sc on sc.id = p.school_id where sc.center_id = s.center_id and p.subject = s.name)
    and not exists (select 1 from assess.assessments a where a.kind = 'naesin' and a.center_id = s.center_id and a.subject = s.name);
delete from exam_analysis.subjects where id in (select id from _us);
create temp table _usc on commit drop as select (jsonb_array_elements_text(rp->'new_school_ids'))::bigint as id from _ur;
delete from _usc u where not exists (select 1 from org.schools s where s.id = u.id);
for v_rec in select c.conrelid::regclass::text as tbl, a.attname as col
             from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
             where c.contype = 'f' and c.confrelid = 'org.schools'::regclass and cardinality(c.conkey) = 1 loop
  execute format('delete from _usc u where exists (select 1 from %s x where x.%I = u.id)', v_rec.tbl, v_rec.col);
end loop;
delete from org.schools where id in (select id from _usc);
update org.centers c set display_name = '' from (select (e->>'center_id')::bigint as cid, e->>'value' as v from _ur, jsonb_array_elements(rp->'display_names') e) d
  where c.id = d.cid and c.display_name = d.v;
insert into _undo select jsonb_build_object(
  'exams_removed', (select count(*) from _up where clean), 'exams_kept_edited', (select count(*) from _up where not clean),
  'backups_removed', v_m, 'codes_removed', v_n, 'subjects_removed', (select count(*) from _us),
  'schools_removed', (select count(*) from _usc),
  'schools_kept_in_use', (select count(*) from (select (jsonb_array_elements_text(rp->'new_school_ids'))::bigint as id from _ur) q
                          where exists (select 1 from org.schools s where s.id = q.id)));`;

const job: Job = {
  id: "naesin_papers",
  prodConfirm: true,
  source: "School Record · naesin(regions·schools·subjects·codes·exams·questions·exam_backups)",
  target: "org.centers.display_name · org.schools · exam_analysis.*",
  extract,
  load,
  plpgsql: true,
  checkTarget,
  plan,
  report,
  undo: UNDO,
};
export default job;
