// 옛 내신 사이트 '학생 성적' 자료 → W-HUB 성적 › 내신(assess kind 'naesin') — 5단계 5-E
// 원본: School Record 프로젝트 naesin.results·results_log (읽기만). 대상: assess.assessments/attempts/attempt_log · people.students/student_aliases/merge_queue.
// 먼저 naesin_papers 를 넣어야 한다(학교·과목). 기준: 57번, 작업 카드 5-E·4절(A-1~A-8), 대조표 53번 7절·12절·19절.
//
// 무엇을 하나
//  1) 시험 한 단위 = 센터 × 학년도 × 학기 × 중간/기말 × 과목(Q-01, 44개, legacy_ref 'naesin.results:<센터|학년도|학기|시험|과목>').
//  2) 성적 줄 = 응시 줄 하나(legacy_ref 'naesin.results:<옛 줄 id>'). 학교는 school_id(같은 센터·같은 이름 — naesin_papers 가 만든 학교), 옛 학교 이름 글자는
//     school_name_at, 학년 = 학교급+학년, 상세 과목·점수·성취도·등급·상태·담당자 글자·비고 그대로, 옛 만든/고친 사람 글자는 legacy_created_by/legacy_updated_by,
//     source = 'legacy', 옛 만든/고친 시각 그대로. 옛 삭제 표시 줄은 삭제 표시로(지금 0줄).
//  3) 학생(옛 키 = 센터·학교·이름·번호·입학기준연도). 명부 입학연도(중1 입학 학년도) g = 중학생 입학기준연도+1, 고등학생 입학기준연도−2(A-4: 시험 연도−학년으로 거꾸로).
//     같은 센터·이름·번호·g 인 옛 키들을 한 사람 후보(묶음)로 본다 — 중3 → 고1 처럼 입학기준연도가 정확히 3 차이인 중·고 키가 여기서 한 묶음이 된다(A-3).
//     묶음마다 차례로:
//       별칭(people.student_aliases source 'naesin', 옛 키) — 둘 이상 다른 학생이면 확인 목록
//       A-1 같은 학교급에 학교가 둘 이상 · A-2 한 시험(·상세 과목)에 두 줄 · A-3 같은 센터·이름·번호에 g 가 다른 중·고 묶음이 있음(3 차이가 아닌 진학)
//         → 자동으로 잇지 않고 확인 목록(people.merge_queue, source 'naesin'), 줄은 보존용
//       명부(같은 작업공간·센터·이름·번호, 사용 중)에 g 가 같은 학생 하나 → 잇기. 묶음이 하나뿐이고 명부 학생이 하나이며 입학연도가 비어 있으면 잇기
//       명부 후보가 있는데 위가 아님(입학연도 다름·여럿) → 확인 목록
//       명부에 없음: 새 학생(기본 — 원장님 확인 2026-12-04, A-7 작업공간 A·A-8 작업공간 B 모두). 같은 이름이 다른 센터·보관에 있거나
//         같은 센터·이름·번호에 묶음이 여럿이면 확인 목록. --new-students=weiz 처럼 작업공간을 고르면 그곳만, =none 이면 보존용 줄
//         (학생 없음, taker_name·taker_no 에 옛 이름·번호 글자).
//       수강 상태 칸은 없다(보관 archived 는 쓰지 않음): '내신' 구분은 서버가 지금 학년도(한국 달력 연도) 성적으로 계산(lib/student_tracks.ts,
//         작업공간 A만), 구분 없는 학생은 처음 화면에서 숨고 찾으면 보임. 미리 보기에 마지막 성적 연도별 새 학생 수(new_by_last_year). 기존 명부 학생은 고치지 않음.
//     새 학생 입학연도 = g(묶음 안에서 어긋나면 비우고 목록), 학교 = 가장 최근 시험의 학교.
//  3-1) 새 사이트에서 사람이 바꾼 것(다시 옮길 때):
//       · 학생만 이은 것(확인 목록에 답함·성적 화면에서 학생을 고침 — 변경 기록 칸 'student_id')은 그 학생을 지킨 채 단위를 다시 채운다.
//         답한 묶음에 옛 사이트에서 새로 생긴 줄도 같은 학생에 잇는다(둘로 나눈 묶음은 학교가 같은 쪽, 정할 수 없으면 보존용 줄).
//       · 도구가 저절로 이은 묶음(별칭 있음)도 같다: 사람이 모두 다른 학생으로 바꿨으면 그 학생을 따른다(answered). 일부만 바꿨으면 남은 줄은 그대로 두고
//         새로 생긴 줄만 학교가 같은 줄의 학생에게, 그 학교에 학생이 둘이면 보존용 줄로(answered_part). 별칭(처음 학생)은 고치지 않는다.
//       · 점수 등 다른 칸을 고쳤거나 줄을 더하고 지운 단위는 통째로 건너뜀(kept) — 미리 보기 kept_units 에 까닭과 옛 사이트에서 그 뒤 바뀐 줄 수.
//       · 다시 채울 때 바뀐 줄만 제자리에서 고친다(응시 줄 번호 그대로 — 확인 목록의 되돌리기·코멘트가 그 번호를 쓴다). 사람이 남긴 변경 기록은 지우지 않는다.
//  4) A-6 담당자: 글자 그대로(teacher_name). 강사 명부와 이름이 정확히 하나 맞는지는 미리 보기에서 센다(응시 줄에 강사 번호 칸이 없어 저장하지 않음 — 보고).
//     A-5(솔빛 → 다래 열람 설정)는 옮기지 않는다(성적 자료가 아님).
//  5) 변경 기록 7: assess.attempt_log(옛 시각·입력자 글자 legacy_by, 동작 '수정'→edit·'되돌리기'→undo, 되돌릴 수 있는 칸만 그 동작, 아니면 빈 동작).
//  6) 다시 돌려도 같은 결과: 시험 단위마다 W-HUB 에서 아무도 안 고쳤으면(시험 ver 1, 응시 줄·기록이 모두 옮기기 것) 원하는 줄과 같으면 건너뜀(same),
//     다르면 새로 채움(refresh — 학생 잇기를 바꾼 경우 포함), 고친 시험은 덮지 않음(kept). 같은 단위의 W-HUB 시험(옮긴 것이 아님)이 있으면 막음.
// 개인정보: 자료는 매개변수로만(lib.ts). 오류·미리 보기·확인 목록에는 개수·센터·학교·학년·회차·학생 번호(uuid)만 — 이름 없음.
import type { Job } from "../lib.ts";
import { BY, CENTER_MAP, SCHOOL_FIND, SCHOOL_MAP_CTE } from "./naesin_papers.ts";

const REF = "naesin.results:";
/** 5-B 가 되돌릴 수 있는 칸(lib/naesin_rows.ts FIELDS 중 글자·점수 칸). 옛 칸 이름 → W-HUB 칸 이름 */
const FIELD = String.raw`case f when 'teacher' then 'teacher_name' when 'detail' then 'detail_subject' when 'student_name' then 'student_id'
  when 'school_name' then 'school_id' when 'grade' then 'grade_at' else f end`;
const UNDOABLE = `('score', 'status', 'detail_subject', 'achievement', 'rank_grade', 'teacher_name', 'memo')`;
/** 성적 한 줄의 대조 지문(원본 j 와 W-HUB 에서 다시 만든 j 가 같은 식). 이름은 따로 대조(who).
 *  점수는 소수 자리 모양을 맞춘다: 옛 칸은 numeric(5,1)(원본에서 센 지문은 95.0), 옮긴 자료는 JSON 숫자(95) — 값은 같음 */
const RLINE = (j: string) => String.raw`((${j}->>'id') || ':' || md5(jsonb_build_array(${j}->'region', ${j}->'year', ${j}->'semester', ${j}->'term', ${j}->'subject',
  ${j}->'detail', ${j}->'sname', ${j}->'level', ${j}->'grade', to_jsonb(trim_scale((${j}->>'score')::numeric)), ${j}->'status', ${j}->'teacher', ${j}->'ach', ${j}->'rank', ${j}->'memo',
  ${j}->'cb', ${j}->'ub', ${j}->'deleted')::text))`;
const FP = (lines: string, order: string) => String.raw`('x' || substr(md5(coalesce(string_agg(${lines}, ';' order by ${order} collate "C"), '')), 1, 12))::bit(48)::bigint`;
const UNIT = (j: string) => String.raw`concat_ws('|', ${j}->>'region', ${j}->>'year', ${j}->>'semester', ${j}->>'term', ${j}->>'subject')`;
const OKEY = (j: string) => String.raw`concat_ws('|', ${j}->>'region', ${j}->>'school', ${j}->>'name', ${j}->>'no', ${j}->>'entry')`;

const SRC_CHECK = (rows: string) => String.raw`
  with r as (select j from ${rows}), rr as (select j from r where j->>'t' = 'r')
  select jsonb_build_object(
    'results', (select count(*) from rr), 'logs', (select count(*) from r where j->>'t' = 'log'),
    'scores', (select count(*) from rr where jsonb_typeof(j->'score') = 'number'),
    'score_sum10', (select coalesce((sum((j->>'score')::numeric) * 10)::bigint, 0) from rr),
    'units', (select count(distinct ${UNIT("j")}) from rr), 'keys', (select count(distinct ${OKEY("j")}) from rr),
    'special', (select count(*) from rr where coalesce(j->>'status', '') not in ('', '정상')),
    'deleted', (select count(*) from rr where (j->>'deleted')::boolean),
    'fp', (select ${FP(RLINE("j"), "j->>'id'")} from rr),
    'who', (select count(*) from rr), 'keys_one', (select count(distinct ${OKEY("j")}) from rr), 'schools_ok', (select count(*) from rr))`;

const extract = String.raw`
with xr as (
  select 1 as o, id::text as k, jsonb_build_object('t', 'r', 'id', id::text, 'region', region, 'year', year, 'semester', semester, 'term', term, 'subject', subject,
    'detail', detail_subject, 'school', school_id, 'sname', school_name, 'level', level, 'grade', grade, 'entry', coalesce(entry_year, year - grade),
    'name', student_name, 'no', name_no, 'teacher', teacher, 'score', score, 'ach', achievement, 'rank', rank_grade, 'status', status, 'memo', memo,
    'deleted', deleted, 'cb', created_by, 'ub', updated_by, 'ca', created_at, 'ua', updated_at) as j
  from naesin.results
  union all
  select 2, lpad(id::text, 12, '0'), jsonb_build_object('t', 'log', 'id', id, 'rid', result_id::text, 'action', action, 'field', field, 'before', before, 'after', after,
    'by', by_name, 'at', at)
  from naesin.results_log
)
select jsonb_build_object(
  'rows', coalesce((select jsonb_agg(j order by o, k collate "C") from xr), '[]'::jsonb),
  'check', jsonb_build_object('rows', (select count(*) from xr)) || (${SRC_CHECK("xr")})) as data`;

/** 바라는 응시 줄(원본 → W-HUB 칸)과 지금 W-HUB 응시 줄을 같은 모양으로 — 같으면 그 시험은 건너뜀 */
const WANT = (ref: string, sid: string, r: string) => String.raw`jsonb_build_array(${ref}, ${sid}, case when ${sid} is null then ${r}.name else '' end,
  case when ${sid} is null then ${r}.no else 0 end, ${r}.sid, ${r}.sname, ${r}.lv || ${r}.grade, ${r}.detail, (${r}.j->>'score')::numeric,
  ${r}.j->>'ach', ${r}.j->>'rank', ${r}.j->>'status', ${r}.j->>'teacher', ${r}.j->>'memo', ${r}.j->>'cb', ${r}.j->>'ub', ${r}.deleted,
  (${r}.j->>'ca')::timestamptz, (${r}.j->>'ua')::timestamptz)`;
const HAVE = (t: string) => String.raw`jsonb_build_array(${t}.legacy_ref, ${t}.student_id::text, ${t}.taker_name, ${t}.taker_no, ${t}.school_id, ${t}.school_name_at,
  ${t}.grade_at, ${t}.detail_subject, ${t}.score, ${t}.achievement, ${t}.rank_grade, ${t}.status, ${t}.teacher_name, ${t}.memo, ${t}.legacy_created_by,
  ${t}.legacy_updated_by, ${t}.deleted_at is not null, ${t}.created_at, ${t}.updated_at)`;

/** 사람이 고친 응시 줄 t 를 옮길 때의 값과 옛 줄 r 의 지금 값이 다른가. 고친 때(updated_at)는 사람이 고치면서 바뀌므로 쓸 수 없다.
 *  옮길 때의 값 = 그 칸을 처음 고친 기록의 앞 값, 고친 적 없는 칸은 지금 값. 이름처럼 값으로 알 수 없는 것은 옛 변경 기록이 늘었는지로 본다 */
const OLD_CHANGED = (t: string, r: string) => String.raw`(select
    (select count(*) from lgu where lgu.rid = ${r}.id) > (select count(*) from assess.attempt_log l where l.attempt_id = ${t}.id and l.email = '${BY}')
    or (b.v->>'score')::numeric is distinct from (${r}.j->>'score')::numeric or coalesce((b.v->''->>'deleted')::boolean, ${t}.deleted_at is not null) <> ${r}.deleted
    or coalesce(b.v->'school_id'->>'id', b.v->>'school_id') is distinct from ${r}.sid::text or coalesce(nullif(b.v->>'status', ''), '정상') <> coalesce(nullif(${r}.j->>'status', ''), '정상')
    or (coalesce(b.v->>'grade_at', ''), coalesce(b.v->>'detail_subject', ''), coalesce(b.v->>'achievement', ''), coalesce(b.v->>'rank_grade', ''), coalesce(b.v->>'teacher_name', ''), coalesce(b.v->>'memo', ''))
       <> (${r}.lv || ${r}.grade, ${r}.detail, coalesce(${r}.j->>'ach', ''), coalesce(${r}.j->>'rank', ''), coalesce(${r}.j->>'teacher', ''), coalesce(${r}.j->>'memo', ''))
  from (select to_jsonb(${t}) || coalesce((select jsonb_object_agg(h.field, coalesce(h.before, 'null')) from (select distinct on (l.field) l.field, l.before
          from assess.attempt_log l where l.attempt_id = ${t}.id and l.email <> '${BY}' order by l.field, l.id) h), '{}') as v) b)`;

/** 계획(쓰지 않음). 미리 보기와 넣기가 같은 식. 임시 표 _in(d) 만 읽는다. */
const CTE = String.raw`
op as (select coalesce(d->'opts', '{}'::jsonb) as o from _in),
-- 기본 = 두 작업공간 모두 새 학생(원장님 확인 2026-12-04). --new-students=none 이면 보존용 줄
nw as (select jsonb_array_elements_text(coalesce(o->'new_students', '["weiz", "yonsei"]'::jsonb)) as ws from op),
xs as (select x from _in, jsonb_array_elements(d->'rows') x),
rg0 as (select distinct x->>'region' as region from xs where x->>'t' = 'r'),
cm as (${CENTER_MAP("rg0")}),
rr as (
  select x as j, x->>'id' as id, x->>'region' as region, (x->>'year')::int as year, (x->>'semester')::int as sem, x->>'term' as term, x->>'subject' as subject,
         x->>'detail' as detail, (x->>'school')::bigint as oid, x->>'sname' as sname, x->>'level' as lv, (x->>'grade')::int as grade, (x->>'entry')::int as entry,
         x->>'name' as name, (x->>'no')::int as no, coalesce((x->>'deleted')::boolean, false) as deleted, ${UNIT("x")} as unit, ${OKEY("x")} as okey
  from xs where x->>'t' = 'r'
),
${SCHOOL_MAP_CTE},
sn as materialized (select distinct region, sname from rr),
so as materialized (
  select q.*, s.id as sid, s.level as slevel, s.name as wname from (
    select distinct rr.region, rr.oid, rr.sname, cm.ws, cm.center_id from rr join cm on cm.region = rr.region) q
  left join lateral ${SCHOOL_FIND({ ws: "q.ws", center: "q.center_id", oid: "q.oid", name: "q.sname", oldNames: "select o.sname from sn o where o.region = q.region" })} s on true
),
-- materialized: 한 번만 쓰는 문장에서도 풀어 넣지 않게(풀리면 묶음 판정이 줄마다 다시 계산돼 실제 크기에서 1분이 넘음, 2026-12-25)
rs as materialized (
  select rr.*, cm.ws, cm.center_id, cm.center_name, so.sid, so.slevel,
         case when rr.lv = '고' then rr.entry - 2 else rr.entry + 1 end as g,
         concat_ws('|', cm.ws, cm.center_id, rr.name, rr.no) as pk,
         concat_ws('|', cm.ws, cm.center_id, rr.name, rr.no, case when rr.lv = '고' then rr.entry - 2 else rr.entry + 1 end) as gk
  from rr join cm on cm.region = rr.region
  join so on so.region = rr.region and so.sname = rr.sname and so.oid is not distinct from rr.oid
),
-- 새 사이트에서 사람이 학생을 이은 줄(확인 목록에 답함·성적 화면에서 학생을 고침). 되돌려 비운 줄은 세지 않는다
hl as materialized (
  select t.legacy_ref, t.student_id from assess.attempts t
  join (select distinct l.attempt_id as id from assess.attempt_log l where l.field = 'student_id' and l.email <> '${BY}') h on h.id = t.id
  where t.kind = 'naesin' and t.legacy_ref like '${REF}%' and t.student_id is not null
),
hr as (select rs.gk, rs.sname, hl.student_id from rs join hl on hl.legacy_ref = '${REF}' || rs.id),
hg as materialized (select gk, array_agg(distinct student_id) as sids from hr group by gk),
-- 이미 옮긴 줄 가운데 사람이 잇지 않은 것(도구가 이은 학생 그대로). 별칭 묶음을 사람이 모두 바꿨는지 일부만 바꿨는지 가른다
au as materialized (
  select rs.id, rs.gk, rs.sname, t.student_id, t.deleted_at is null as live from rs join assess.attempts t on t.kind = 'naesin' and t.legacy_ref = '${REF}' || rs.id
  where t.student_id is not null and rs.gk in (select gk from hg) and not exists (select 1 from hl where hl.legacy_ref = t.legacy_ref)
),
-- 묶음 · 학교마다 지금 이어진 학생이 하나일 때만 그 학생(사람이 이은 줄과 도구가 이은 줄을 함께 봄)
ps as materialized (
  select gk, sname, min(student_id::text) as one from (select gk, sname, student_id from hr union all select gk, sname, student_id from au where live) z
  group by gk, sname having count(distinct student_id) = 1
),
hs as materialized (select gk, sname, min(student_id::text) as one from hr group by gk, sname having count(distinct student_id) = 1),
ky as (select okey, gk, pk, lv, oid, entry, count(*) as n from rs group by okey, gk, pk, lv, oid, entry),
gr as materialized (
  select rs.gk, rs.pk, rs.ws, rs.center_id, rs.center_name, rs.region, rs.name, rs.no, rs.g, count(*) as n, count(distinct rs.okey) as keys,
         count(distinct rs.oid) filter (where rs.lv = '중') > 1 or count(distinct rs.oid) filter (where rs.lv = '고') > 1 as a1,
         bool_or(rs.lv = '중') as has_m, bool_or(rs.lv = '고') as has_h, count(distinct rs.year - rs.grade + case when rs.lv = '고' then -2 else 1 end) as gn,
         (array_agg(rs.sname order by rs.year desc, rs.sem desc, rs.term = '기말' desc))[1] as last_school, max(rs.year) as last_year
  from rs group by rs.gk, rs.pk, rs.ws, rs.center_id, rs.center_name, rs.region, rs.name, rs.no, rs.g
),
a2 as (select distinct gk from rs where not deleted group by gk, unit, detail having count(*) > 1),
ga as materialized (
  select gr.*, gr.gk in (select gk from a2) as a2,
    exists (select 1 from gr o where o.pk = gr.pk and o.gk <> gr.gk and ((gr.has_m and o.has_h) or (gr.has_h and o.has_m))) as a3,
    (select count(*) from gr o where o.pk = gr.pk) > 1 as multi,
    array(select distinct a.student_id from ky k join people.student_aliases a on a.source = 'naesin' and a.source_key = k.okey where k.gk = gr.gk) as al,
    array(select p.id from people.students p where p.workspace_id = gr.ws and p.status = 'active' and p.center_id = gr.center_id and p.name = gr.name
          and p.name_no = gr.no order by p.id) as cands,
    array(select p.entry_year from people.students p where p.workspace_id = gr.ws and p.status = 'active' and p.center_id = gr.center_id and p.name = gr.name
          and p.name_no = gr.no order by p.id) as cyears,
    array(select p.id from people.students p where p.workspace_id = gr.ws and p.status = 'active' and p.center_id = gr.center_id and p.name = gr.name
          and p.name_no = gr.no and p.entry_year = gr.g order by p.id) as cands_e,
    exists (select 1 from people.students p where p.workspace_id = gr.ws and p.name = gr.name
            and (p.status <> 'active' or p.center_id is distinct from gr.center_id)) as elsewhere,
    -- 같은 작업공간·센터·이름의 사용 중 학생이 번호만 다름(검수 PR #30 높음): 번호 체계가 달랐을 수 있어 같은 사람인지 확인 목록.
    -- 다만 그 번호를 쓰는 옛 사람이 옛 자료에 따로 있으면 그 학생은 그 사람으로 보고 세지 않는다(옛 사이트도 번호로 다른 사람) — 다시 돌려도 같은 결과
    exists (select 1 from people.students p where p.workspace_id = gr.ws and p.status = 'active' and p.center_id = gr.center_id and p.name = gr.name
            and p.name_no <> gr.no
            and not exists (select 1 from gr o where o.ws = gr.ws and o.center_id = gr.center_id and o.name = gr.name and o.no = p.name_no)) as name_other_no,
    exists (select 1 from au where au.gk = gr.gk and au.live and not au.student_id = any(hg.sids)) as part,
    gr.ws in (select ws from nw) as newmode, coalesce(hg.sids, '{}'::uuid[]) as hsids
  from gr left join hg on hg.gk = gr.gk
),
gd as (
  select ga.*,
    case when cardinality(al) > 1 then 'q_alias'
         when cardinality(al) = 1 and cardinality(hsids) > 0 and hsids <> al then case when part or cardinality(hsids) > 1 then 'answered_part' else 'answered' end
         when cardinality(al) = 1 then 'alias'
         when cardinality(hsids) = 1 then 'answered'
         when cardinality(hsids) > 1 then 'answered_split'
         when a1 then 'q_a1' when a2 then 'q_a2' when a3 then 'q_a3'
         when cardinality(cands_e) = 1 then 'link'
         when not multi and cardinality(cands) = 1 and cyears[1] is null then 'link'
         when cardinality(cands) > 0 then 'q_roster'
         when name_other_no then 'q_name_no'
         when not newmode then 'keep'
         when multi then 'q_multi'
         when elsewhere then 'q_elsewhere'
         when gn > 1 then 'q_entry'
         else 'new' end as act
  from ga
),
gs as materialized (
  select gd.*, case act when 'alias' then al[1]::text when 'answered' then hsids[1]::text when 'link' then coalesce(cands_e[1], cands[1])::text when 'new' then 'new:' || gk end as sid_key from gd
),
-- 줄마다 이을 학생(key): 사람이 이은 줄은 그 학생, 아니면 묶음의 학생, 나눈 묶음의 새 줄은 학교가 같은 쪽.
-- 답한 묶음에 따라온 새 줄이 한 시험에서 그 학생의 다른 줄과 겹치면 잇지 않고 보존용 줄로 둔다
rk as (
  select rs.*, gs.act, gs.sid_key, hl.student_id is not null as hum,
         cardinality(gs.al) = 1 and gs.act like 'answered%' as relinked, cardinality(gs.al) = 1 and gs.act like 'answered%' and au.id is not null as auto,
         coalesce(hl.student_id::text, case when cardinality(gs.al) = 1 and gs.act like 'answered%' then au.student_id::text end, gs.sid_key,
                  case gs.act when 'answered_split' then hs.one when 'answered_part' then ps.one end) as key0
  from rs join gs on gs.gk = rs.gk left join au on au.id = rs.id left join ps on ps.gk = rs.gk and ps.sname = rs.sname left join hl on hl.legacy_ref = '${REF}' || rs.id left join hs on hs.gk = rs.gk and hs.sname = rs.sname
),
rw as materialized (
  select rk.*, case when not hum and not auto and not deleted and act like 'answered%' and key0 is not null
                         and count(*) filter (where not deleted) over (partition by unit, sid, lv, grade, detail, key0) > 1 then null else key0 end as key from rk
),
un as (select unit, ws, center_id, center_name, region, year, sem, term, subject, count(*) as n from rs group by 1, 2, 3, 4, 5, 6, 7, 8, 9),
xu as (
  select un.*, a.id as aid, (select count(*) from assess.attempts t where t.assessment_id = a.id) as have,
    case when a.id is null then
           case when exists (select 1 from assess.assessments b where b.workspace_id = un.ws and b.kind = 'naesin' and b.status = 'active' and b.center_id = un.center_id
                             and b.school_year = un.year and b.semester = un.sem and b.period = un.term and b.subject = un.subject) then 'conflict' else 'new' end
         -- clean = 아무도 안 고쳤거나 학생만 이음(변경 기록이 'student_id' 뿐이고, 고친 줄마다 그 기록이 있음)
         when a.status = 'active' and a.ver = 1
              and not exists (select 1 from assess.attempt_log l where l.assessment_id = a.id and l.email <> '${BY}' and l.field <> 'student_id')
              and not exists (select 1 from assess.attempts t where t.assessment_id = a.id and (t.source <> 'legacy' or (t.updated_by <> '${BY}'
                    and not exists (select 1 from assess.attempt_log l where l.attempt_id = t.id and l.email <> '${BY}'))))
              and (a.updated_by = '${BY}' or exists (select 1 from assess.attempt_log l where l.assessment_id = a.id and l.email <> '${BY}')) then 'clean'
         else 'kept' end as state
  from un left join assess.assessments a on a.workspace_id = un.ws and a.kind = 'naesin' and a.legacy_ref = '${REF}' || un.unit
),
lg as (
  select x->>'id' as id, x->>'rid' as rid, x->>'action' as action0, ${FIELD.replace(/\bf\b/g, "(x->>'field')")} as field, x->>'before' as b, x->>'after' as a,
         coalesce(x->>'by', '') as by, (x->>'at')::timestamptz as at
  from xs where x->>'t' = 'log'
),
lgu as (select lg.*, rs.unit from lg left join rs on rs.id = lg.rid),
wu as (
  select xu.*,
    case when state <> 'clean' then state
         when coalesce((select jsonb_agg(${WANT(`'${REF}' || rw.id`, "rw.key", "rw")} order by rw.id collate "C")
                        from rw where rw.unit = xu.unit), '[]')
            = coalesce((select jsonb_agg(${HAVE("t")} order by t.legacy_ref collate "C") from assess.attempts t where t.assessment_id = xu.aid), '[]')
          and (select count(*) from lgu where lgu.unit = xu.unit) = (select count(*) from assess.attempt_log l where l.assessment_id = xu.aid and l.email = '${BY}') then 'same'
         else 'refresh' end as action
  from xu
),
dupk as (
  select unit, sid, lv || grade as g2, detail, coalesce(key, 'keep:' || name || '|' || no) as k, count(*) as c
  from rw where not deleted
  group by 1, 2, 3, 4, 5 having count(*) > 1
),
st as (select s.workspace_id as ws, s.name, count(*) as n from org.staff s where s.active group by 1, 2),
bad as (
  select 'result_values' as k, count(*) as n from rs
  where not (rs.lv in ('중', '고') and rs.grade between 1 and 3 and rs.sem in (1, 2) and rs.term in ('중간', '기말') and length(rs.subject) between 1 and 20
             and length(rs.name) between 1 and 40 and rs.no between 0 and 99 and length(rs.detail) <= 20 and length(rs.sname) <= 40
             and coalesce(rs.j->>'status', '') in ('', '정상', '미응시', '특강신청', '휴회', '기타')
             and (jsonb_typeof(rs.j->'score') <> 'number' or ((rs.j->>'score')::numeric between 0 and 100 and (rs.j->>'score')::numeric = round((rs.j->>'score')::numeric, 1)))
             and length(rs.j->>'ach') <= 10 and length(rs.j->>'rank') <= 10 and length(rs.j->>'teacher') <= 40 and length(rs.j->>'memo') <= 500
             and length(rs.j->>'cb') <= 40 and length(rs.j->>'ub') <= 40)
  union all select 'log_values', count(*) from lgu where unit is null or length(field) > 40 or length(by) > 40
)`;

const PEOPLE = (where: string) => String.raw`jsonb_build_object(
  'groups', (select count(*) from gs where ${where}),
  'roster_link', (select count(*) from gs where ${where} and act in ('link', 'alias')),
  'review', (select count(*) from gs where ${where} and act like 'q\_%'),
  'new_candidates', (select count(*) from gs where ${where} and act = 'new'),
  'keep', (select count(*) from gs where ${where} and act = 'keep'),
  'answered', (select count(*) from gs where ${where} and act like 'answered%'),
  'same_name_other_no', (select count(*) from gs where ${where} and act = 'q_name_no'),
  'new_by_last_year', (select coalesce(jsonb_object_agg(last_year, k), '{}') from (select last_year, count(*) as k from gs where ${where} and act = 'new' group by 1) q),
  'keep_by_last_year', (select coalesce(jsonb_object_agg(last_year, k), '{}') from (select last_year, count(*) as k from gs where ${where} and act = 'keep' group by 1) q),
  'rows', jsonb_build_object('roster_link', (select coalesce(sum(n), 0) from gs where ${where} and act in ('link', 'alias')),
                             'review', (select coalesce(sum(n), 0) from gs where ${where} and act like 'q\_%'),
                             'new_candidates', (select coalesce(sum(n), 0) from gs where ${where} and act = 'new'),
                             'keep', (select coalesce(sum(n), 0) from gs where ${where} and act = 'keep'),
                             'answered', (select coalesce(sum(n), 0) from gs where ${where} and act like 'answered%')),
  'queue_kinds', (select coalesce(jsonb_object_agg(act, k), '{}') from (select act, count(*) as k from gs where ${where} and act like 'q\_%' group by 1) q))`;
const COUNTS = (where: string, gw: string) => String.raw`
  'results', (select count(*) from rs where ${where}), 'scores', (select count(*) from rs where ${where} and jsonb_typeof(j->'score') = 'number'),
  'units', (select count(distinct unit) from rs where ${where}), 'old_keys', (select count(distinct okey) from rs where ${where}),
  'students', ${PEOPLE(gw)}`;

const REASON = String.raw`case act
  when 'q_alias' then '옛 키들이 이미 서로 다른 학생에 이어져 있음'
  when 'q_a1' then 'A-1 같은 센터·이름·번호·입학기준연도인데 같은 학교급의 학교가 둘 이상(전학·입력 실수·동명이인)'
  when 'q_a2' then 'A-2 한 시험(상세 과목)에 같은 이름·번호·입학기준연도 줄이 둘(학교·학년만 다름 — 동명이인?)'
  when 'q_a3' then 'A-3 같은 센터·이름·번호의 중·고 기록이 입학기준연도 3 차이가 아님(진학으로 이을지)'
  when 'q_roster' then '명부에 같은 센터·이름·번호 학생이 있으나 입학연도가 다르거나 여럿'
  when 'q_name_no' then '목록에 같은 센터·이름 학생이 있으나 번호가 다름(같은 사람인지 — 자동으로 새로 만들지 않음)'
  when 'q_multi' then '같은 센터·이름·번호에 입학연도가 다른 사람이 여럿(새 학생을 만들면 번호가 겹침)'
  when 'q_elsewhere' then '같은 이름 학생이 다른 센터나 보관 상태로 명부에 있음(센터 이동인지)'
  when 'q_entry' then 'A-4 기록마다 계산한 입학연도가 서로 어긋남' end`;

const plan = String.raw`with ${CTE},
tk as (
  select gs.gk, jsonb_agg(distinct jsonb_build_object('year', rs.year, 'semester', rs.sem, 'period', rs.term, 'subject', rs.subject,
                                                      'school', rs.sname, 'grade', rs.lv || rs.grade)) as takes
  from gs join rs on rs.gk = gs.gk where gs.act like 'q\_%' group by gs.gk
),
pairs as (
  select count(*) as total, count(*) filter (where h.entry - m.entry = 3) as exact
  from (select distinct pk, okey, entry from rs where lv = '중') m join (select distinct pk, okey, entry from rs where lv = '고') h on h.pk = m.pk
)
select jsonb_build_object(
  'options', (select o from op),
  'centers', (select jsonb_agg(jsonb_build_object('old', cm.region, 'workspace', cm.ws, 'to', cm.center_name, 'found', cm.center_id is not null,
      ${COUNTS("rs.region = cm.region", "gs.region = cm.region")}) order by cm.ws, cm.region) from cm),
  'workspaces', (select jsonb_object_agg(w.ws, jsonb_build_object(${COUNTS("rs.ws = w.ws", "gs.ws = w.ws")}))
                 from (select distinct ws from cm) w),
  'unit_actions', (select coalesce(jsonb_object_agg(action, n), '{}') from (select action, count(*) as n from wu group by 1) q),
  'units', (select jsonb_agg(jsonb_build_object('center', center_name, 'year', year, 'semester', sem, 'period', term, 'subject', subject, 'action', action,
                                                'rows', n, 'have', have) order by ws, center_name, year, sem, term, subject) from wu),
  'last_exam_year', (select max(year) from rs),
  'people', jsonb_build_object(
     'old_keys', (select count(distinct okey) from rs), 'groups', (select count(*) from gs),
     'by_action', (select coalesce(jsonb_object_agg(act, k), '{}') from (select act, count(*) as k from gs group by 1) q),
     'rows_by_action', (select coalesce(jsonb_object_agg(act, k), '{}') from (select act, sum(n) as k from gs group by 1) q),
     'a1_keys', (select count(*) from (select pk, entry, lv from rs group by pk, entry, lv having count(distinct oid) > 1) z),
     'a2_cases', (select count(*) from (select pk, entry, unit, detail from rs where not deleted group by 1, 2, 3, 4 having count(*) > 1) z),
     'a3_pairs', (select jsonb_build_object('middle_high_key_pairs', total, 'entry_diff_3', exact) from pairs),
     'groups_with_middle_and_high', (select count(*) from gs where has_m and has_h),
     'new_students', (select count(*) from gs where act = 'new'),
     'new_students_entry', jsonb_build_object('set', (select count(*) from gs where act = 'new' and gn = 1), 'blank', (select count(*) from gs where act = 'new' and gn > 1)),
     'roster_active', (select jsonb_object_agg(ws, n) from (select workspace_id as ws, count(*) as n from people.students where status = 'active' group by 1) q),
     'roster_same_name_center', (select count(*) from gs where cardinality(cands) > 0),
     'roster_same_name_other_no', (select count(*) from gs where act = 'q_name_no'),
     'name_no_over_0', (select count(*) from gs where no > 0)),
  'teachers', (select jsonb_build_object(
     'rows_with_text', count(*) filter (where t <> ''), 'distinct', count(distinct t) filter (where t <> ''),
     'rows_match_one_staff', count(*) filter (where t <> '' and m = 1), 'names_match_one_staff', count(distinct t) filter (where t <> '' and m = 1),
     'names_no_match', count(distinct t) filter (where t <> '' and coalesce(m, 0) = 0), 'staff_active', (select coalesce(sum(n), 0) from st))
     from (select rs.j->>'teacher' as t, (select st.n from st where st.ws = rs.ws and st.name = rs.j->>'teacher') as m from rs) q),
  'logs', jsonb_build_object('rows', (select count(*) from lgu),
     'actions', (select coalesce(jsonb_object_agg(k, n), '{}')
                 from (select action0 || '→' || case when field in ${UNDOABLE} then case action0 when '수정' then 'edit' when '되돌리기' then 'undo' else '' end else '' end as k, count(*) as n
                       from lgu group by 1) q)),
  'whub_changes', jsonb_build_object(
     'kept_units', (select count(*) from wu where action = 'kept'),
     'linked_rows', (select count(*) from rw where hum), 'linked_units', (select count(distinct unit) from rw where hum), 'answered_groups', (select count(*) from gs where act like 'answered%'),
     'relinked_groups', (select count(distinct gk) from rw where relinked),
     'new_rows_following', (select count(*) from rw where not hum and not auto and act like 'answered%' and key is not null),
     'new_rows_not_linked', (select count(*) from rw where not hum and act like 'answered%' and key is null),
     'renamed_students', (select count(distinct p.id) from rw join people.students p on p.id::text = rw.key where not rw.hum and rw.act not like 'answered%' and (p.name <> rw.name or p.name_no <> rw.no)),
     'renamed_schools', (select coalesce(jsonb_agg(distinct sid), '[]') from so where sid is not null and wname <> sname)),
  'kept_units', (select coalesce(jsonb_agg(jsonb_build_object('center', wu.center_name, 'year', wu.year, 'semester', wu.sem, 'period', wu.term, 'subject', wu.subject,
                   'why', case when k.added > 0 then '새 사이트에서 줄을 더함 ' || k.added || ' ' else '' end || case when k.edited > 0 then '새 사이트에서 고친 줄 ' || k.edited else '' end,
                   'old_new_rows', k.fresh, 'old_changed_rows', k.changed) order by wu.ws, wu.center_name, wu.year, wu.sem, wu.term, wu.subject), '[]')
                 from wu cross join lateral (
                   select (select count(*) from assess.attempts t where t.assessment_id = wu.aid and t.source <> 'legacy') as added,
                          (select count(*) from assess.attempts t where t.assessment_id = wu.aid and t.source = 'legacy' and (t.updated_by <> '${BY}'
                             or exists (select 1 from assess.attempt_log l where l.attempt_id = t.id and l.email <> '${BY}'))) as edited,
                          (select count(*) from rs where rs.unit = wu.unit and not exists (select 1 from assess.attempts t where t.assessment_id = wu.aid and t.legacy_ref = '${REF}' || rs.id)) as fresh,
                          (select count(*) from rs join assess.attempts t on t.assessment_id = wu.aid and t.legacy_ref = '${REF}' || rs.id
                           where rs.unit = wu.unit and case when t.updated_by = '${BY}' then t.updated_at <> (rs.j->>'ua')::timestamptz else ${OLD_CHANGED("t", "rs")} end) as changed) k
                 where wu.action = 'kept'),
  'stops', (select coalesce(jsonb_agg(w), '[]') from (
     select '옛 센터를 새 사이트에서 찾지 못함 ' || count(*) || '곳' as w from cm where center_id is null having count(*) > 0
     union all select '옛 센터 글자가 새 사이트의 여러 센터에 맞음 ' || count(*) || '곳' from cm where hits > 1 having count(*) > 0
     union all select '학교를 찾지 못함 ' || count(distinct (center_id, sname)) || '곳 — naesin_papers 를 먼저 넣기' from rs where sid is null having count(*) > 0
     union all select '학교급이 새 사이트 학교와 다른 줄 ' || count(*) || '개' from rs where sid is not null and slevel <> lv having count(*) > 0
     union all select '과목이 없는 시험 단위 ' || count(*) || '개 — naesin_papers 를 먼저 넣기' from un
       where not exists (select 1 from exam_analysis.subjects s where s.center_id = un.center_id and s.name = un.subject) having count(*) > 0
     union all select '새 사이트에서 따로 만든 같은 시험 단위 ' || count(*) || '개' from wu where action = 'conflict' having count(*) > 0
     union all select '한 시험에 같은 학생이 두 줄이 되는 곳 ' || count(*) || '건' from dupk having count(*) > 0
     union all select '칸 한도를 넘는 값이 있음 ' || sum(n) || '건(blockers.bad_values)' from bad having sum(n) > 0) q),
  'conflict_examples', jsonb_build_object('conflict_units', (select coalesce(jsonb_agg(unit), '[]') from (select unit from wu where action = 'conflict' order by unit limit 5) q)),
  'blockers', jsonb_build_object(
     'centers_missing', (select coalesce(jsonb_agg(region), '[]') from cm where center_id is null),
     'centers_ambiguous', (select count(*) from cm where hits > 1),
     'schools_missing', (select count(distinct (center_id, sname)) from rs where sid is null),
     'school_level_mismatch', (select count(*) from rs where sid is not null and slevel <> lv),
     'subjects_missing', (select count(*) from un where not exists (select 1 from exam_analysis.subjects s where s.center_id = un.center_id and s.name = un.subject)),
     'conflict_units', (select count(*) from wu where action = 'conflict'),
     'same_student_twice', (select count(*) from dupk),
     'bad_values', (select coalesce(jsonb_object_agg(k, n), '{}') from bad where n > 0)),
  'warnings', (select coalesce(jsonb_agg(w), '[]') from (
     select '학교가 없습니다 — naesin_papers 를 먼저 넣으세요(' || count(distinct (center_id, sname)) || '곳)' as w from rs where sid is null having count(*) > 0
     union all select '새 사이트에서 고쳐 건너뛸 시험 단위 ' || count(*) || '개(kept_units) — 옛 사이트에서 그 뒤 바뀐 것은 손으로 맞춰야 함' from wu where action = 'kept' having count(*) > 0
     union all select '확인 목록에 이미 있던 묶음 중 이번에는 확인이 필요 없는 것 ' || count(*) || '건(열린 채 둠)'
       from people.merge_queue q where q.source = 'naesin' and q.status = 'open' and q.source_key not in (select 'grp:' || gk from gs where act like 'q\_%' or act like 'answered%') having count(*) > 0
     union all select '이은 학생을 새 사이트에서 일부만 바꾼 사람의 새 성적 ' || count(*) || '줄은 누구 것인지 정할 수 없어 학생 없이 넣음 — 성적 화면에서 학생을 이을 것'
       from rw where relinked and key is null and not deleted having count(*) > 0
     union all select '옛 변경 기록 중 줄을 찾지 못한 것 ' || count(*) || '건' from lgu where unit is null having count(*) > 0) q),
  'review_how', '옛 사이트(내신 › 학생 성적)에서 그 센터·과목·학년도·학기·시험을 열고 학교·학년 묶음에서 학생을 찾습니다. 이름은 이 파일에 없고 W-HUB 확인 목록(people.merge_queue, source naesin, 번호 queue_key)에 있습니다. candidates 는 W-HUB 학생 번호: https://ai-aca.github.io/w-hub/#/<작업공간>/students/<번호>',
  'review', (select coalesce(jsonb_agg(jsonb_build_object('no', rn, 'kind', act, 'workspace', ws, 'center', center_name, 'rows', n, 'takes', takes,
                                                          'candidates', to_jsonb(cands), 'why', why) order by rn), '[]')
             from (select row_number() over (order by gs.ws, gs.center_name, gs.act, tk.takes::text) as rn, gs.*, tk.takes, ${REASON} as why
                   from gs join tk on tk.gk = gs.gk) q)
) as plan`;

const load = String.raw`
-- 0) 막는 것(센터·학교·과목·값)
create temp table _cm on commit drop as with ${CTE} select region, ws, center_id, center_name, hits from cm;
if exists (select 1 from _cm where center_id is null) then raise exception '옛 센터 %곳이 W-HUB 지금 운영 센터에 없어 아무것도 넣지 않았습니다.', (select count(*) from _cm where center_id is null); end if;
if exists (select 1 from _cm where hits > 1) then raise exception '옛 센터 글자가 W-HUB 의 여러 센터에 맞아 정할 수 없습니다. 아무것도 넣지 않았습니다.'; end if;
select count(*) into v_n from (with ${CTE} select 1 from rs where sid is null) q;
if v_n > 0 then raise exception '학교를 찾지 못한 성적 줄이 %줄 있어 아무것도 넣지 않았습니다. naesin_papers 를 먼저 넣으세요.', v_n; end if;
select count(*) into v_n from (with ${CTE} select 1 from rs where slevel <> lv) q;
if v_n > 0 then raise exception '학교급이 W-HUB 학교와 다른 성적 줄이 %줄 있어 아무것도 넣지 않았습니다.', v_n; end if;
select count(*) into v_n from (with ${CTE} select 1 from un where not exists (select 1 from exam_analysis.subjects s where s.center_id = un.center_id and s.name = un.subject)) q;
if v_n > 0 then raise exception '과목이 없는 시험 단위가 %개 있어 아무것도 넣지 않았습니다. naesin_papers 를 먼저 넣으세요.', v_n; end if;
select count(*) into v_n from (with ${CTE} select 1 from bad where n > 0) q;
if v_n > 0 then raise exception '옛 자료에 W-HUB 칸 한도를 넘는 값이 있어(미리 보기 blockers.bad_values) 아무것도 넣지 않았습니다.'; end if;
-- 1) 잠금(서버와 같은 순서): 시험 단위(naesin-exam) → 옮긴 시험 줄 → (학생 이름)
perform pg_advisory_xact_lock(hashtext('naesin-exam|' || k)) from (
  select distinct concat_ws('|', ws, center_id, year, sem, term, subject) as k from (with ${CTE} select * from un) u order by 1) q;
perform 1 from assess.assessments a where a.workspace_id in ('weiz', 'yonsei') and a.kind = 'naesin' and a.legacy_ref like '${REF}%' order by a.id for no key update;
-- 2) 분류(잠근 뒤)
create temp table _gs on commit drop as with ${CTE}
  select gk, ws, center_id, center_name, region, name, no, g, n, keys, a1, a2, a3, has_m, has_h, gn, last_school, al, cands, act, sid_key, null::uuid as sid from gs;
create temp table _rs on commit drop as with ${CTE}
  select id, j, unit, gk, sid, sname, lv, grade, detail, name, no, deleted, center_id, key, hum, act, null::uuid as stu from rw;
select count(*) into v_n from (with ${CTE} select 1 from dupk) q;
if v_n > 0 then raise exception '한 시험·학교·학년·상세 과목에 같은 학생(또는 같은 보존용 이름·번호)이 두 줄이 되어 아무것도 넣지 않았습니다: %건', v_n; end if;
-- 3) 학생: 새 학생(A-7·A-8 옵션) → 별칭 → 확인 목록
perform pg_advisory_xact_lock(hashtext('student-name|' || ws || '|' || center_id || '|' || name)) from (select distinct ws, center_id, name from _gs where act = 'new' order by 1, 2, 3) q;
with ins as (
  insert into people.students (workspace_id, name, name_no, center_id, school_name, entry_year, created_by, updated_by)
  select ws, name, no, center_id, coalesce(last_school, ''), case when gn = 1 then g end, '${BY}', '${BY}' from _gs where act = 'new' order by ws, center_id, name, no
  returning id, workspace_id, center_id, name, name_no)
update _gs set sid = ins.id from ins where _gs.act = 'new' and _gs.ws = ins.workspace_id and _gs.center_id = ins.center_id and _gs.name = ins.name and _gs.no = ins.name_no;
update _gs set sid = sid_key::uuid where act in ('alias', 'link');
if exists (select 1 from _gs where act in ('new', 'alias', 'link') and sid is null) then raise exception '학생을 정하지 못한 묶음이 있습니다.'; end if;
update _rs r set stu = case when r.key like 'new:%' then g.sid else r.key::uuid end from _gs g where g.gk = r.gk and r.key is not null;
if exists (select 1 from _rs where key is not null and stu is null) then raise exception '학생을 정하지 못한 성적 줄이 있습니다.'; end if;
-- 별칭은 도구가 정한 묶음만(_gs.sid). 사람이 답한 묶음은 확인 목록에서 되돌릴 수 있어 별칭을 만들지 않고 줄에서 읽는다
create temp table _rk on commit drop as with ${CTE} select distinct okey, gk from rs;
insert into people.student_aliases (student_id, source, source_key)
  select g.sid, 'naesin', k.okey from _rk k join _gs g on g.gk = k.gk where g.sid is not null
  on conflict (source, source_key) do update set student_id = excluded.student_id;
insert into people.merge_queue (workspace_id, source, source_key, payload, candidates, reason)
  select g.ws, 'naesin', 'grp:' || g.gk,
         jsonb_build_object('kind', g.act, 'rows', g.n, 'keys', g.keys, 'center_id', g.center_id, 'entry_year', g.g, 'middle', g.has_m, 'high', g.has_h),
         g.cands, ${REASON.replace(/\bact\b/, "g.act")}
  from _gs g where g.act like 'q\_%' and not exists (select 1 from people.merge_queue q where q.source = 'naesin' and q.source_key = 'grp:' || g.gk);
-- 4) 시험 단위: 바라는 줄과 비교해 같으면 그대로, 다르면 새로 채움(학생 잇기 바뀜 포함), 고친 시험은 그대로
create temp table _xu on commit drop as with ${CTE} select unit, ws, center_id, center_name, region, year, sem, term, subject, n, aid, state from xu;
select count(*) into v_n from _xu where state = 'conflict';
if v_n > 0 then raise exception '같은 센터·학년도·학기·시험·과목의 W-HUB 내신 시험(옮긴 것이 아님)이 이미 있어 아무것도 넣지 않았습니다: %개(예: %)', v_n,
  (select string_agg(unit, ', ') from (select unit from _xu where state = 'conflict' order by unit limit 5) q); end if;
alter table _xu add column action text;
update _xu u set action = case when u.state <> 'clean' then u.state
  when coalesce((select jsonb_agg(${WANT(`'${REF}' || r.id`, "r.stu::text", "r")} order by r.id collate "C") from _rs r where r.unit = u.unit), '[]')
       = coalesce((select jsonb_agg(${HAVE("t")} order by t.legacy_ref collate "C") from assess.attempts t where t.assessment_id = u.aid), '[]')
   and (select count(*) from _in, jsonb_array_elements(d->'rows') x join _rs r on r.id = x->>'rid' where x->>'t' = 'log' and r.unit = u.unit)
       = (select count(*) from assess.attempt_log l where l.assessment_id = u.aid and l.email = '${BY}') then 'same'
  else 'refresh' end;
-- 새로 채움: 옛 변경 기록은 다시 넣고(사람이 남긴 기록은 그대로), 옛 자료에 없거나 다른 단위로 간 줄은 지우고, 값이 달라진 줄만 제자리에서 고친다.
delete from assess.attempt_log where email = '${BY}' and assessment_id in (select aid from _xu where action = 'refresh');
delete from assess.attempts t using _xu u where t.assessment_id = u.aid and u.action = 'refresh'
  and not exists (select 1 from _rs r where r.unit = u.unit and '${REF}' || r.id = t.legacy_ref);
create temp table _ch on commit drop as
  select t.id as tid, r.id as rid from _xu u join _rs r on r.unit = u.unit join assess.attempts t on t.assessment_id = u.aid and t.legacy_ref = '${REF}' || r.id
  where u.action = 'refresh' and ${WANT(`'${REF}' || r.id`, "r.stu::text", "r")} <> ${HAVE("t")};
-- 두 줄이 학생·학교를 맞바꿔도 유일 키에 걸리지 않게 먼저 삭제 표시(유일 키는 살아 있는 줄만 봄)를 했다가 한 번에 제값으로
update assess.attempts set deleted_at = now() where id in (select tid from _ch);
update assess.attempts t set student_id = r.stu, taker_name = case when r.stu is null then r.name else '' end, taker_no = case when r.stu is null then r.no else 0 end,
       grade_at = r.lv || r.grade, status = coalesce(r.j->>'status', ''), memo = coalesce(r.j->>'memo', ''), school_id = r.sid, school_name_at = r.sname, detail_subject = r.detail,
       score = (r.j->>'score')::numeric, achievement = coalesce(r.j->>'ach', ''), rank_grade = coalesce(r.j->>'rank', ''), teacher_name = coalesce(r.j->>'teacher', ''),
       legacy_created_by = coalesce(r.j->>'cb', ''), legacy_updated_by = coalesce(r.j->>'ub', ''),
       deleted_at = case when r.deleted then (r.j->>'ua')::timestamptz end, deleted_by = case when r.deleted then '${BY}' else '' end,
       created_at = (r.j->>'ca')::timestamptz, updated_at = (r.j->>'ua')::timestamptz, updated_by = '${BY}', ver = t.ver + 1
  from _ch c join _rs r on r.id = c.rid where t.id = c.tid;
update assess.assessments a set rev = a.rev + 1, title = u.year || '학년도 ' || u.sem || '학기 ' || u.term || '고사 ' || u.subject, updated_at = now()
  from _xu u where a.id = u.aid and u.action = 'refresh';
insert into assess.assessments (workspace_id, kind, school_year, title, center_id, semester, period, subject, legacy_ref, created_by, updated_by)
  select ws, 'naesin', year, year || '학년도 ' || sem || '학기 ' || term || '고사 ' || subject, center_id, sem, term, subject, '${REF}' || unit, '${BY}', '${BY}'
  from _xu where action = 'new' order by ws, center_id, year, sem, term, subject;
update _xu u set aid = a.id from assess.assessments a where u.action = 'new' and a.workspace_id = u.ws and a.kind = 'naesin' and a.legacy_ref = '${REF}' || u.unit;
-- 5) 응시 줄(옛 줄 순서 = 옛 id)·변경 기록
insert into assess.attempts (assessment_id, center_id, student_id, taker_name, taker_no, grade_at, status, memo, legacy_ref, school_id, school_name_at, detail_subject,
                             score, achievement, rank_grade, teacher_name, source, legacy_created_by, legacy_updated_by, deleted_at, deleted_by,
                             created_at, created_by, updated_at, updated_by)
  select u.aid, r.center_id, r.stu, case when r.stu is null then r.name else '' end, case when r.stu is null then r.no else 0 end, r.lv || r.grade,
         coalesce(r.j->>'status', ''), coalesce(r.j->>'memo', ''), '${REF}' || r.id, r.sid, r.sname, r.detail, (r.j->>'score')::numeric,
         coalesce(r.j->>'ach', ''), coalesce(r.j->>'rank', ''), coalesce(r.j->>'teacher', ''), 'legacy', coalesce(r.j->>'cb', ''), coalesce(r.j->>'ub', ''),
         case when r.deleted then (r.j->>'ua')::timestamptz end, case when r.deleted then '${BY}' else '' end,
         (r.j->>'ca')::timestamptz, '${BY}', (r.j->>'ua')::timestamptz, '${BY}'
  from _rs r join _xu u on u.unit = r.unit
  where u.action = 'new' or (u.action = 'refresh' and not exists (select 1 from assess.attempts t where t.assessment_id = u.aid and t.legacy_ref = '${REF}' || r.id))
  order by u.aid, r.id collate "C";
get diagnostics v_n = row_count;
create temp table _wr on commit drop as select v_n as added, (select count(*) from _ch) as changed;
insert into assess.attempt_log (assessment_id, attempt_id, field, before, after, at, email, action, legacy_by)
  select t.assessment_id, t.id, l.field,
         case when l.field = 'score' then case when coalesce(l.b, '') = '' then null when l.b ~ '^\d{1,3}(\.\d+)?$' then to_jsonb(l.b::numeric) else to_jsonb(l.b) end
              when l.b is null then null else to_jsonb(l.b) end,
         case when l.field = 'score' then case when coalesce(l.a, '') = '' then null when l.a ~ '^\d{1,3}(\.\d+)?$' then to_jsonb(l.a::numeric) else to_jsonb(l.a) end
              when l.a is null then null else to_jsonb(l.a) end,
         l.at, '${BY}',
         case when l.field in ${UNDOABLE} then case l.action0 when '수정' then 'edit' when '되돌리기' then 'undo' else '' end else '' end, left(l.by, 40)
  from (with ${CTE} select * from lgu) l
  join assess.attempts t on t.legacy_ref = '${REF}' || l.rid and t.kind = 'naesin'
  join _xu u on u.aid = t.assessment_id and u.action in ('new', 'refresh')
  order by l.at, l.id;`;

/** W-HUB 쪽 대조값: 옮긴 단위는 W-HUB 표에서 다시 만들고, W-HUB 에서 고쳐 건너뛴 단위(kept)만 옛 자료로 센다(덮지 않았으므로). */
const checkTarget = String.raw`
with mine as (select u.unit, u.aid, u.region from _xu u where u.action <> 'kept'),
xs as (select x from _in, jsonb_array_elements(d->'rows') x),
src as (select x->>'id' as id, x from xs where x->>'t' = 'r'),
ta as (select t.*, m.unit, m.region from mine m join assess.attempts t on t.assessment_id = m.aid),
wj as (
  select jsonb_build_object('id', substr(t.legacy_ref, ${REF.length + 1}), 'region', (select c.region from _cm c where c.center_id = a.center_id), 'year', a.school_year,
    'semester', a.semester, 'term', a.period, 'subject', a.subject, 'detail', t.detail_subject, 'sname', t.school_name_at, 'level', left(t.grade_at, 1),
    'grade', right(t.grade_at, 1)::int, 'score', t.score, 'status', t.status, 'teacher', t.teacher_name, 'ach', t.achievement, 'rank', t.rank_grade,
    'memo', t.memo, 'cb', t.legacy_created_by, 'ub', t.legacy_updated_by, 'deleted', t.deleted_at is not null, 't', 'r') as j
  from ta t join assess.assessments a on a.id = t.assessment_id
  union all
  select s.x from src s join _rs r on r.id = s.id join _xu u on u.unit = r.unit where u.action = 'kept'
),
-- 학생: 정한 학생에 이어졌고, 이름·번호도 옛 줄과 같음. 이름이 다른 것은 사람이 이은 줄과 W-HUB 에서 그 학생을 고친 때(ver > 1)만 맞음으로 본다
who as (
  select t.id from ta t join src s on '${REF}' || s.id = t.legacy_ref join _rs r on r.id = s.id left join people.students p on p.id = t.student_id
  where t.student_id is not distinct from r.stu
    and case when t.student_id is null then t.taker_name = s.x->>'name' and t.taker_no = (s.x->>'no')::int
             else r.hum or r.act like 'answered%' or p.ver > 1 or (p.name = s.x->>'name' and p.name_no = (s.x->>'no')::int) end
),
-- 옛 키마다 한 학생(사람이 이은 줄과 답한 묶음은 빼고 센다)
ky as (
  select ${OKEY("s.x")} as okey, count(distinct coalesce(t.student_id::text, 'keep')) filter (where not r.hum and r.act not like 'answered%') as c
  from ta t join src s on '${REF}' || s.id = t.legacy_ref join _rs r on r.id = s.id group by 1
),
sch as (
  select t.id from ta t join _rs r on '${REF}' || r.id = t.legacy_ref and r.sid = t.school_id and r.sname = t.school_name_at
  join org.schools sc on sc.id = t.school_id and sc.center_id = t.center_id and sc.level = left(t.grade_at, 1)
),
kept as (select s.x from src s join _rs r on r.id = s.id join _xu u on u.unit = r.unit where u.action = 'kept'),
-- 한 옛 키의 줄이 옮긴 단위와 건너뛴 단위에 나뉘어 있어도 한 번만 센다
ka as (select okey, c from ky union all select distinct ${OKEY("x")}, 1 from kept),
kl as (select x from xs where x->>'t' = 'log' and x->>'rid' in (select s.x->>'id' from kept s))
select jsonb_build_object(
  'rows', (select count(*) from xs),
  'results', (select count(*) from wj), 'logs', (select count(*) from assess.attempt_log l join mine m on m.aid = l.assessment_id where l.email = '${BY}') + (select count(*) from kl),
  'scores', (select count(*) from wj where jsonb_typeof(j->'score') = 'number'),
  'score_sum10', (select coalesce((sum((j->>'score')::numeric) * 10)::bigint, 0) from wj),
  'units', (select count(*) from _xu u where u.action = 'kept' or exists (select 1 from assess.assessments a where a.id = u.aid and a.kind = 'naesin'
            and a.legacy_ref = '${REF}' || u.unit and a.center_id = u.center_id and a.school_year = u.year and a.semester = u.sem and a.period = u.term and a.subject = u.subject)),
  'keys', (select count(distinct okey) from ka),
  'special', (select count(*) from wj where coalesce(j->>'status', '') not in ('', '정상')),
  'deleted', (select count(*) from wj where (j->>'deleted')::boolean),
  'fp', (select ${FP(RLINE("j"), "j->>'id'")} from wj),
  'who', (select count(*) from who) + (select count(*) from kept),
  'keys_one', (select count(*) from (select okey from ka group by okey having max(c) <= 1) q),
  'schools_ok', (select count(*) from sch) + (select count(*) from kept))`;

const report = String.raw`select jsonb_build_object(
  'unit_actions', (select coalesce(jsonb_object_agg(action, n), '{}') from (select action, count(*) as n from _xu group by 1) q),
  'groups_by_action', (select coalesce(jsonb_object_agg(act, n), '{}') from (select act, count(*) as n from _gs group by 1) q),
  'rows_by_action', (select coalesce(jsonb_object_agg(act, k), '{}') from (select act, sum(n) as k from _gs group by 1) q),
  'students_new', (select count(*) from _gs where act = 'new'),
  'merge_queue_open', (select count(*) from people.merge_queue where source = 'naesin' and status = 'open'),
  'linked_kept', (select count(*) from _rs where hum),
  'attempts_added', (select added from _wr), 'attempts_changed', (select changed from _wr), 'attempts_written', (select added + changed from _wr))`;

/** 되돌리기: W-HUB 에서 아무도 안 고친 옮긴 시험 단위(응시 줄·기록 같이), 남은 옮긴 줄에 안 쓰이는 naesin 별칭, 옮기기가 만든 학생 중 고친 적 없고
 *  어떤 표에서도 가리키지 않는 학생(외래 키 목록에서 자동으로), 지운 단위에만 걸린 열린 확인 목록. 고친 단위·연결이 있는 학생은 남기고 개수를 알린다. */
export const UNDO = String.raw`
create temp table _ua on commit drop as
  select a.id, a.legacy_ref, (a.status = 'active' and a.ver = 1 and a.updated_by = '${BY}'
    and not exists (select 1 from assess.attempt_log l where l.assessment_id = a.id and l.email <> '${BY}')
    and not exists (select 1 from assess.attempts t where t.assessment_id = a.id and (t.updated_by <> '${BY}' or t.source <> 'legacy'))) as clean
  from assess.assessments a where a.workspace_id in ('weiz', 'yonsei') and a.kind = 'naesin' and a.legacy_ref like '${REF}%';
perform 1 from assess.assessments where id in (select id from _ua) order by id for no key update;
delete from assess.assessments where id in (select id from _ua where clean);
delete from people.student_aliases al where al.source = 'naesin' and not exists (
  select 1 from assess.attempts t join assess.assessments a on a.id = t.assessment_id where t.student_id = al.student_id and a.legacy_ref like '${REF}%');
create temp table _us on commit drop as
  select p.id from people.students p where p.workspace_id in ('weiz', 'yonsei') and p.created_by = '${BY}' and p.ver = 1;
select count(*) into v_m from _us;
for v_rec in select c.conrelid::regclass::text as tbl, a.attname as col
             from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
             where c.contype = 'f' and c.confrelid = 'people.students'::regclass and cardinality(c.conkey) = 1 loop
  execute format('delete from _us u where exists (select 1 from %s x where x.%I = u.id)', v_rec.tbl, v_rec.col);
end loop;
delete from people.students where id in (select id from _us);
delete from people.merge_queue q where q.source = 'naesin' and q.status = 'open' and not exists (select 1 from _ua where not clean);
insert into _undo select jsonb_build_object(
  'units_removed', (select count(*) from _ua where clean), 'units_kept_edited', (select count(*) from _ua where not clean),
  'students_removed', (select count(*) from _us), 'students_kept_linked', v_m - (select count(*) from _us),
  'students_left_from_migration', (select count(*) from people.students where created_by = '${BY}'),
  'merge_queue_open_left', (select count(*) from people.merge_queue where source = 'naesin' and status = 'open'));`;

const job: Job = {
  id: "naesin_results",
  prodConfirm: true,
  source: "School Record · naesin.results·results_log",
  target: "assess.*(내신) · people.students/aliases/merge_queue",
  extract,
  load,
  plpgsql: true,
  checkTarget,
  plan,
  report,
  undo: UNDO,
};
export default job;
