// 입시 옮기기(6-7 생기부분석 · 6-12 과학고)가 함께 쓰는 SQL 조각. 두 작업이 같은 규칙을 쓰도록 한 곳에 둔다.
//   - ROWS·FP·MD: 임시 표 _in 의 줄 고르기 · 지문 식(원본 extract 와 W-HUB 에서 같은 식)
//   - matchSql: 학생 맞추기(52번 D-18). 애매하면 정하지 않고 '확인 필요'로 내고 학생도 자료도 넣지 않는다.
//   - 진단 '사람이 고쳐서 남김': 옮긴 진단의 처방(advice_json)을 W-HUB 에서 사람이 다시 만들었으면 되돌리기에서 지우지 않는다(PR #60 검수 낮음 1).
//     진단 줄에는 고친 표시(ver)가 없으므로, 넣을 때 원본 처방의 지문을 실행 기록(core.migration_runs detail.report)에 남기고 되돌릴 때 견준다.

export const WS = "weiz";
/** 임시 표 _in 의 rows 가운데 t 가 같은 줄(열 x). 한 번 풀어 둔 _rows(lib.ts IN_ROWS)에서 읽는다 */
export const ROWS = (t: string) => String.raw`(select x from _rows where t = '${t}')`;
/** 한 줄 지문 묶음: 줄 글자들 → md5 앞 12자리를 숫자로 */
export const FP = (lines: string, order: string) => String.raw`('x' || substr(md5(coalesce(string_agg(${lines}, ';' order by ${order} collate "C"), '')), 1, 12))::bit(48)::bigint`;
export const MD = (x: string) => String.raw`coalesce(md5(${x}), '-')`;

/** 이름 빈칸 글자 — 화면 areas/students/actions.ts NAME_SPACE(JS \s 와 같은 글자)와 같아야 한다(tests/migrate/admission_match_test.ts 가 견줌) */
export const NAME_SPACE = "\t\n\u000b\f\r    -     　﻿";
/** SQL 정규식 글자 묶음: 글자를 \uXXXX 꼴로 적는다(SQL 글에 보이지 않는 글자를 넣지 않고, DB 지역 설정에 기대지 않음). '-' 는 범위 표시 그대로 */
export const SPACE_CLASS = "[" + [...NAME_SPACE].map((c) => (c === "-" ? "-" : "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"))).join("") + "]+";
/** 이름 정리 식(SQL): 빈칸 글자가 이어진 곳 → 빈칸 하나, 앞뒤 뗌 — 화면 normName·sameName 과 같은 규칙 */
export const NAME_SQL = (e: string) => `btrim(regexp_replace(${e}, '${SPACE_CLASS}', ' ', 'g'))`;

/**
 * 학생 맞추기(D-18) — 미리 보기(읽기만)와 넣기가 같은 식을 쓴다. 열: okey · x · act · sid · cen · yr · nc · on_
 *   x = 원본 학생 줄(name·school·center 를 읽음), okey = x->>'id'
 *   o.source = 이미 옮긴 학생을 찾는 별칭 source, o.aliasKey = 그 별칭의 source_key 식(x 를 씀)
 *   o.year = 입시 학년도 식(x 를 씀, 정수 또는 null)
 * 순서: 학년도 없음(review_year) → 센터가 하나로 안 정해짐(review_center) → 이미 옮김(link_alias) →
 *       옛 자료 안에 같은 이름이 둘 이상(review_dup — 둘 다 넣지 않음, PR #60 검수 중간 1) →
 *       W-HUB 에 같은 이름 없음(new) → 하나뿐이고 사용 중·학교·센터가 같음(link) → 그 밖(review_match: W-HUB 동명이인 여럿·학교/센터 다름·보관 중).
 *   옛 학생 둘이 W-HUB 학생 한 명에 이어지는 일은 이름이 같아야만 생기므로 review_dup 이 막는다. 옛 한 명이 W-HUB 여럿과 맞으면 review_match.
 *   이름 비교(6-13 검수 뒤): 화면의 같은 학생 찾기(areas/students/actions.ts sameName)와 같은 빈칸 규칙 — 빈칸 글자(NBSP·전각 빈칸 등)가
 *   이어진 곳을 빈칸 하나로 줄이고 앞뒤를 뗀 뒤 비교한다(NAME_SQL). 옛 자료 안 같은 이름 세기(review_dup)도 같은 규칙.
 *   W-HUB 쪽 한 명이 동명이인 번호(name_no ≠ 0)를 달고 있으면 같은 사람인지 알 수 없으므로 잇지 않고 review_match(옛 자료엔 번호가 없음).
 * 이름·센터가 같은 학생 잇기(총괄 결정 12-08, 옵션 opts.same_center = 'link' — 명령 --same-center=link, 기본은 멈춤):
 *   W-HUB 에 같은 이름이 한 명뿐 · 사용 중 · 센터 같음 · 동명 번호 0 이면 학교 글자가 다르거나 W-HUB 학교가 비어 있어도 잇는다(how = 'same_center').
 *   옛 자료 안 같은 이름 둘(review_dup)·W-HUB 같은 이름 여럿·보관·센터 다름·동명 번호는 어느 옵션에서도 잇지 않는다.
 *   열 how: link 는 'school'(학교까지 같음)·'same_center', review_match 는 까닭 'school_differs'(학교 글자 다름)·'school_empty'(W-HUB 학교 빈칸)·'other'.
 *   W-HUB 학교가 비어 있으면 옛 학교로 채울지는 FILL_SCHOOL(opts.fill_school)이 따로 정한다.
 * 사람이 정한 답(o.decide 를 켠 작업만 — 외고, 명령 --decide=<파일>, 번호만): 옛 학생마다 opts.decide = [{old_id, to}].
 *   to = 'new'(다른 사람 — 새 학생) · 'skip'(넣지 않음 → skip_decided) · W-HUB 학생 번호(그 학생에 이음, how = 'decided'. 사용 중인 그 작업공간 학생이 아니면 bad_decide).
 *   이미 옮긴 학생(link_alias)이 먼저라 같은 파일로 다시 돌려도 같은 결과. 맞지 않는 답은 DECIDE_BAD 가 세고 넣기를 막는다.
 */
export const SAME_CENTER_ON = String.raw`coalesce((select d->'opts'->>'same_center' from _in) = 'link', false)`;
/** 사람이 정한 답(opts.decide)에서 옛 학생 번호 id(식)의 답. 없으면 null */
const DECIDED = (id: string) => String.raw`(select q->>'to' from _in, jsonb_array_elements(coalesce(d->'opts'->'decide', '[]'::jsonb)) q where q->>'old_id' = ${id} limit 1)`;
/**
 * 맞지 않는 답의 수(st = 학생 맞추기 결과, source = 별칭). 하나라도 0 이 아니면 넣기를 막는다:
 *   unknown = 옛 자료에 없는 번호 · bad_student = 그 작업공간의 사용 중 학생이 아닌 번호 · same_student = 옛 학생 둘이 한 학생·한 학년도로 모임 ·
 *   moved_already = 이미 옮긴 학생인데 답이 다름(skip 이거나 다른 학생 번호 — 되돌린 뒤 다시 정해야 함)
 */
export const DECIDE_BAD = (st: string, inActs: string) => String.raw`(select jsonb_build_object(
  'unknown', (select count(*) from _in, jsonb_array_elements(coalesce(d->'opts'->'decide', '[]'::jsonb)) q where q->>'old_id' not in (select okey from ${st} s0)),
  'bad_student', (select count(*) from ${st} s1 where s1.act = 'bad_decide'),
  'same_student', (select count(*) from (select 1 from ${st} s2 where s2.act in ${inActs} and s2.sid is not null group by s2.sid, s2.yr having count(*) > 1 and coalesce(bool_or(s2.how = 'decided'), false)) g),
  'moved_already', (select count(*) from ${st} s3 where s3.act = 'link_alias' and coalesce(${DECIDED("s3.okey")}, 'new') not in ('new', s3.sid::text))))`;
/**
 * 작업공간(7-C): o.ws 를 주면 그 작업공간에서 학생·센터를 찾는다(없으면 작업공간 A = WS — 과학고·생기부분석은 그대로).
 * o.cenEmptyOnly(7-C, 외고): 옛 센터 글자가 비었을 때만 그 작업공간의 사용 중 센터가 딱 하나면 그 센터로(작업공간 B 는 센터 1곳, E-8). 글자가 있는데 안 맞으면 그대로 review_center.
 * o.cenElse: 맞는 센터가 없을 때 대신 쓸 센터 번호 식(외고 --center-alias 미리 보기 — 아직 더하지 않은 옛 이름을 더한 것처럼 셈). 없으면 지금 규칙 그대로.
 */
export function matchSql(o: { source: string; aliasKey: string; year: string; ws?: string; cenEmptyOnly?: boolean; cenElse?: string; decide?: boolean }): string {
  const ws = o.ws ?? WS;
  const dto = o.decide ? DECIDED("x->>'id'") : "null::text";
  const only = o.cenEmptyOnly
    ? String.raw`, case when coalesce(x->>'center', '') = '' then (select case when count(*) = 1 then min(c.id) end from org.centers c where c.workspace_id = '${ws}' and c.kind = 'current') end`
    : "";
  return String.raw`
select okey, x, act, case when act in ('link', 'link_alias') then sid end as sid, cen, yr, nc, on_,
  case when act = 'link' then case when dto is not null then 'decided' when c1ok then 'school' else 'same_center' end
       when act = 'review_match' then case when nc = 1 and c1same then case when c1school = '' then 'school_empty' else 'school_differs' end else 'other' end end as how
from (
  select x->>'id' as okey, x, cen, yr, nc, on_, coalesce(aid, dsid, c1) as sid, dto, c1ok, c1same, c1school,
    case when yr is null then 'review_year' when cen is null then 'review_center' when aid is not null then 'link_alias'
         when dto = 'skip' then 'skip_decided' when dto = 'new' then 'new' when dto is not null then case when dsid is not null then 'link' else 'bad_decide' end
         when on_ > 1 then 'review_dup' when nc = 0 then 'new' when nc = 1 and c1ok then 'link'
         when nc = 1 and c1same and ${SAME_CENTER_ON} then 'link' else 'review_match' end as act
  from (
    select a0.*, (select p.id from people.students p where p.id::text = a0.dto and p.workspace_id = '${ws}' and p.status = 'active') as dsid from (
    select x, ${dto} as dto, (select a.student_id from people.student_aliases a where a.source = '${o.source}' and a.source_key = ${o.aliasKey}) as aid,
      coalesce((select case when count(*) = 1 then min(c.id) end from org.center_match('${ws}', x->>'center') c where c.kind = 'current')${o.cenElse ? ", " + o.cenElse : ""}${only}) as cen,
      ${o.year} as yr,
      (select count(*) from people.students p where p.workspace_id = '${ws}' and ${NAME_SQL("p.name")} = ${NAME_SQL("x->>'name'")}) as nc,
      (select count(*) from ${ROWS("student")} q where ${NAME_SQL("q.x->>'name'")} = ${NAME_SQL("s.x->>'name'")}) as on_,
      (select p.id from people.students p where p.workspace_id = '${ws}' and ${NAME_SQL("p.name")} = ${NAME_SQL("x->>'name'")} order by p.id limit 1) as c1
    from ${ROWS("student")} s) a0
  ) a, lateral (select coalesce(bool_or(p.school_name = a.x->>'school'), false) as c1ok, count(*) > 0 as c1same, coalesce(min(p.school_name), '') as c1school
                from people.students p where p.id = a.c1 and p.status = 'active' and p.center_id = a.cen and p.name_no = 0) b
) m`;
}

/**
 * 학교 채우기(opts.fill_school, 명령 --fill-school): 이름·센터로 이은 학생(how = 'same_center') 가운데 W-HUB 학교가 빈칸이고 옛 학교가 있으면 옛 학교로 채운다.
 * 학교가 이미 있는 학생은 바꾸지 않는다. 채운 학생은 임시 표 _fill(sid, school) → 실행 기록 report 'school_filled'(학생 번호 → 채운 학교의 md5, 학교 글자는 남기지 않음)에
 *   남기고 되돌리기(UNDO_FILL)가 원래대로(빈칸) 돌린다.
 * 채우기·되돌리기 모두 학생 줄의 ver 를 올리고 고친 사람을 옮기기 표시(by)로 남긴다 — 그 사이 학생 화면을 열어 둔 사람이 옛 ver 로 저장하면 서버가 막는다(검수 낮음 12-08).
 *   이미 있던 학생만 채우므로 '옮기기가 만들고 고친 적 없는(ver 1) 새 학생 지우기'에는 걸리지 않는다.
 * st = 학생 맞추기 표(_st), by = 옮기기 표시(예: 'migrate:sci')
 */
export const FILL_SCHOOL = (st: string, by: string) => String.raw`
create temp table _fill on commit drop as select distinct s.sid, s.x->>'school' as school from ${st} s join people.students p on p.id = s.sid
  where coalesce((select (d->'opts'->>'fill_school')::boolean from _in), false) and s.act = 'link' and s.how = 'same_center'
    and p.school_name = '' and s.x->>'school' <> '';
update people.students p set school_name = f.school, ver = p.ver + 1, updated_by = '${by}', updated_at = now() from _fill f where p.id = f.sid and p.school_name = '';`;
/**
 * 미리 보기 칸(이름 없이 개수만): 이름·센터 잇기 옵션, 이은 까닭별 수, 확인 필요(review_match)의 까닭별 수, 학교 채우기 수.
 * st = 학생 맞추기 결과(미리 보기의 st)
 */
export const MATCH_PLAN = (st: string) => String.raw`jsonb_build_object(
    'same_center', coalesce((select d->'opts'->>'same_center' from _in), 'stop'),
    'fill_school', coalesce((select (d->'opts'->>'fill_school')::boolean from _in), false),
    'linked_by', (select coalesce(jsonb_object_agg(how, n), '{}') from (select how, count(*) as n from ${st} where act = 'link' group by 1) q),
    'review_match_by', (select coalesce(jsonb_object_agg(how, n), '{}') from (select how, count(*) as n from ${st} where act = 'review_match' group by 1) q),
    'school_fill', (select count(distinct s.sid) from ${st} s join people.students p on p.id = s.sid where s.act = 'link' and s.how = 'same_center'
      and p.school_name = '' and s.x->>'school' <> '' and coalesce((select (d->'opts'->>'fill_school')::boolean from _in), false)),
    'how_words', 'linked_by: school = 학교까지 같음, same_center = 이름·센터로 이음(--same-center=link), decided = 사람이 정한 답(--decide). review_match_by: school_differs = 학교 글자 다름, school_empty = W-HUB 학교 빈칸, other = 그 밖(같은 이름 여럿·보관·센터 다름·동명 번호). school_fill = --fill-school 로 학교를 채울 학생 수')`;
/** report 칸: 채운 학생 번호 → 채운 학교의 md5 */
export const FILL_REPORT = String.raw`(select coalesce(jsonb_object_agg(sid::text, md5(school)), '{}') from _fill)`;
/** 되돌리기: 이 작업(jobId)이 지금까지 채운 학교를, 그 뒤 아무도 바꾸지 않았으면(md5 가 그대로) 빈칸으로 */
export const UNDO_FILL = (jobId: string, by: string) => String.raw`
update people.students p set school_name = '', ver = p.ver + 1, updated_by = '${by}', updated_at = now() from (
  select distinct f.key::uuid as sid, f.value as fp from core.migration_runs r, jsonb_each_text(case when jsonb_typeof(r.detail->'report'->'school_filled') = 'object'
    then r.detail->'report'->'school_filled' else '{}' end) f where r.detail->>'job' = '${jobId}' and r.result = 'ok') u
  where p.id = u.sid and p.school_name <> '' and md5(p.school_name) = u.fp;`;

/** 진단 처방 지문(원본 줄 j 의 처방 칸 adv / W-HUB advice_json 이 같은 값을 내는 식) */
export const ADV_MD_SRC = (j: string) => String.raw`md5(coalesce(nullif(${j}->'adv', 'null'::jsonb), 'null'::jsonb)::text)`;
export const ADV_MD_DB = (col: string) => String.raw`md5(coalesce(${col}, 'null'::jsonb)::text)`;
/** 실행 기록에 남길 '옛 번호 열쇠 → 원본 처방 지문'(넣은 진단만). report 의 한 칸으로 쓴다 */
export const ADV_REPORT = (ref: string, rowType: string) => String.raw`(select coalesce(jsonb_object_agg('${ref}' || (q.x->>'id'), ${ADV_MD_SRC("q.x")}), '{}')
  from ${ROWS(rowType)} q where exists (select 1 from admission.diagnoses g where g.legacy_key = '${ref}' || (q.x->>'id')))`;
/**
 * 되돌리기 첫 단계: 옮긴 진단 가운데 처방이 넣을 때 그대로인 것만 지운다(임시 표 _ud: id·clean).
 * jobId = 실행 기록 detail.job, ref = 옛 번호 열쇠 앞머리, reportKey = report 안 지문 칸 이름. 기록이 없거나 지문이 없으면 남긴다(지우지 않는 쪽).
 */
export const UNDO_DIAGS = (jobId: string, ref: string, reportKey: string) => String.raw`
create temp table _uda0 on commit drop as select (select detail->'report'->'${reportKey}' from core.migration_runs where detail->>'job' = '${jobId}' and result = 'ok'
  and jsonb_typeof(detail->'report'->'${reportKey}') = 'object' order by id desc limit 1) as m;
create temp table _ud on commit drop as select g.id, coalesce((select m->>g.legacy_key from _uda0) = ${ADV_MD_DB("g.advice_json")}, false) as clean
  from admission.diagnoses g where g.legacy_key like '${ref}%';
delete from admission.diagnoses where id in (select id from _ud where clean);`;

/**
 * 되돌리기 원칙(PR #60 재검수 1·2): 되돌린 뒤 남은 자료는 화면에서 그대로 열리는 온전한 상태여야 하고, 딸린 자료가 있는 윗줄은 지우지 않는다.
 * 줄 단위로 지운 뒤(진단·파일 등) 부른다. 판단은 둘로 나눈다.
 *   (가) 이 프로그램이 만든 등록 줄·입시 칸·별칭을 남길지 — 임시 표 _keep(sid). 이 프로그램이 손댄 학생(그 표시의 등록 줄 또는 그 source 별칭) 가운데
 *        **입시 자료**가 남은 학생만 담는다. 입시 자료 = admission 스키마 표와 학생 자소서 링크(student_access 'essay')의 줄로,
 *          · 이 프로그램이 만든 등록 줄을 가리키는 줄, 또는
 *          · 이 프로그램이 옮긴 줄(legacy_key 가 legacy 로 시작) 가운데 남은 것, 또는
 *          · 학생을 바로 가리키는 입시 줄(생기부 파일·진단·링크) 가운데 이 프로그램이 그 학생을 손댄 뒤(t0 = 등록 줄·별칭을 만든 때) 만든 것.
 *        수업·성적 등 다른 영역 자료와, 이 학생의 다른 등록 줄에 원래 있던 입시 자료는 세지 않는다.
 *        별칭·등록 줄 자신과, 입시 칸(profiles)·지원 학교(targets)·링크 줄(student_access) 가운데 이 프로그램이 만들고 아무도 고치지 않은 것(ours 조건, x 가 그 줄)도 세지 않는다.
 *   (나) 학생 줄 자체는 부르는 쪽에서 지금처럼: 이 프로그램이 새로 만들고 고친 적 없고 어느 표(모든 영역)도 가리키지 않을 때만 지운다. 이어 붙인 학생은 지우지 않는다.
 *        등록 줄도 이 프로그램이 만든 것만 지운다(원래 있던 등록 줄에 이었으면 그대로).
 *   by = 이 프로그램 표시(created_by), source = 별칭 source, legacy = 이 프로그램 legacy_key 앞머리(예: 'record.').
 */
export function KEEP_STUDENTS(o: { by: string; source: string; legacy: string; profileOurs: string }): string {
  const ours: Record<string, string> = {
    "admission.profiles": o.profileOurs,
    "admission.targets": `x.created_by = '${o.by}'`,
    "people.student_access": `x.created_by = '${o.by}'`,
  };
  /** SQL 글자 상수로 */
  const lit = (c: string) => `'${c.replace(/'/g, "''")}'`;
  const oursSql = Object.entries(ours).map(([t, c]) => `when '${t}' then ${lit(c)}`).join(" ");
  const mine = `(to_jsonb(x)->>'legacy_key') like '${o.legacy}%'`;
  const after = `coalesce((to_jsonb(x)->>'created_at')::timestamptz, (to_jsonb(x)->>'uploaded_at')::timestamptz) >= k.t0`;
  const onStudent = ` = k.sid and (${mine} or ${after})`;
  const onTrack = `t_.student_id = k.sid and (t_.created_by = '${o.by}' or ${mine})`;
  return String.raw`
create temp table _kc on commit drop as select sid, min(t0) as t0 from (
  select student_id as sid, created_at as t0 from people.student_tracks where created_by = '${o.by}'
  union all select student_id, created_at from people.student_aliases where source = '${o.source}') z group by sid;
create temp table _keep (sid uuid) on commit drop;
for v_rec in select c.conrelid::regclass::text as tbl, a.attname as col, c.confrelid = 'people.students'::regclass as on_student
             from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
             join pg_class r on r.oid = c.conrelid join pg_namespace n on n.oid = r.relnamespace
             where c.contype = 'f' and c.confrelid in ('people.students'::regclass, 'people.student_tracks'::regclass) and cardinality(c.conkey) = 1
               and (n.nspname = 'admission' or c.conrelid = 'people.student_access'::regclass) loop
  execute format('insert into _keep select k.sid from _kc k where exists (select 1 from %s x %s where %s and not coalesce((%s), false))',
    v_rec.tbl, case when v_rec.on_student then '' else 'join people.student_tracks t_ on t_.id = x.' || quote_ident(v_rec.col) end,
    case when v_rec.on_student
      then 'x.' || quote_ident(v_rec.col) || ${lit(onStudent)} || case when v_rec.tbl = 'people.student_access' then ' and x.purpose = ''essay''' else '' end
      else ${lit(onTrack)} end,
    case v_rec.tbl ${oursSql} else 'false' end);
end loop;`;
}

/**
 * 다시 옮기기 '따라잡기'(원장님 결정 12-09: 옛 사이트를 닫지 않으므로 여러 번 다시 옮긴다). 규칙 = W-HUB 에서 사람이 고친 것이 이긴다.
 *   줄(또는 입시 칸 하나)마다 '마지막으로 넣은 값의 지문'을 core.migration_rows(0018)에 적어 두고, 다시 옮길 때 견준다.
 *     add       W-HUB 에 줄이 없고 적어 둔 지문도 없음 → 넣는다(넣음)
 *     gone_whub W-HUB 에 줄이 없는데 지문은 있음 → 사람이 지운 것, 다시 넣지 않는다(W-HUB 에서 지움)
 *     same      W-HUB 값 = 옛 값 → 그대로(지문만 적음)
 *     fix       W-HUB 값 = 적어 둔 지문(사람이 손대지 않음)이고 옛 값이 바뀜 → 옛 새 값으로 고친다(고침)
 *               지문이 아직 없으면(이 규칙 전에 넣은 줄) 표마다 '손대지 않은 표시'(base)로 대신 판단한다
 *     conflict  그 밖(사람이 고침) → 덮지 않고 '부딪힘' 목록(옛 번호만)
 *   unt = 지문과 상관없이 꼭 맞아야 하는 조건(예: 자소서 이력 뒤에 사람이 이어 쓴 글이 없음).
 *   옛 쪽에서 지워진 줄은 W-HUB 에서 지우지 않고 '옛 쪽에서 지워짐 N건'(old_gone)으로만 낸다.
 *   대조(checkTarget)는 부딪힘·W-HUB 에서 지움 줄을 원본 값으로 센다(넣지 않은 줄과 같은 방식) — 그래서 사람이 고친 줄 때문에 넣기가 되돌려지지 않는다.
 */
export const STATE = (job: string, key: string) => String.raw`(select m_.fp from core.migration_rows m_ where m_.job = '${job}' and m_.key = ${key})`;
export const CLS = (o: { has: string; sfp: string; cfp: string; pfp: string; unt?: string; base?: string }) => String.raw`case
    when not (${o.has}) then case when ${o.pfp} is null then 'add' else 'gone_whub' end
    when ${o.cfp} = ${o.sfp} then 'same'
    when (${o.unt ?? "true"}) and (${o.pfp} = ${o.cfp} or (${o.pfp} is null and (${o.base ?? "true"}))) then 'fix' else 'conflict' end`;
/**
 * 따라잡기 결과 표(cu: t·id·k·cls·sfp·w)에서 넣음·고침·그대로 줄의 지문을 적는다(값이 바뀐 줄만 고침). w = 그 지문이 가리키는 W-HUB 줄 번호(0018 wid — 되돌리기용).
 * 같은 열쇠가 두 줄이면 어느 값을 적을지 정해지지 않아(다시 넣을 때마다 값이 오감) 멈춘다(검수 #73 2번) — 옛 줄 고르기(dup)가 먼저 하나로 줄여야 한다.
 */
export const SAVE_STATE = (job: string, cu: string) => String.raw`
if exists (select 1 from ${cu} where cls in ('add', 'fix', 'same') group by k having count(*) > 1) then
  raise exception '따라잡기 지문 열쇠가 겹칩니다(%). 같은 W-HUB 줄로 모이는 옛 줄이 둘 이상입니다. 아무것도 넣지 않았습니다.',
    (select string_agg(k, ', ' order by k) from (select k from ${cu} where cls in ('add', 'fix', 'same') group by k having count(*) > 1 limit 10) d);
end if;
insert into core.migration_rows (job, key, fp, wid) select '${job}', k, sfp, w from ${cu} where cls in ('add', 'fix', 'same')
  on conflict (job, key) do update set fp = excluded.fp, wid = excluded.wid, updated_at = now()
  where core.migration_rows.fp <> excluded.fp or core.migration_rows.wid is distinct from excluded.wid;`;
/** 미리 보기·결과 칸: 종류(t)마다 결과별 수 + 부딪힘·W-HUB 에서 지움 목록(옛 번호·칸 이름만) */
export const CU_SUMMARY = (cu: string) => String.raw`jsonb_build_object(
    'by_type', coalesce((select jsonb_object_agg(t, o) from (select t, jsonb_object_agg(cls, n) as o from (select t, cls, count(*) as n from ${cu} group by 1, 2) a group by 1) b), '{}'),
    'total', coalesce((select jsonb_object_agg(cls, n) from (select cls, count(*) as n from ${cu} group by 1) a), '{}'),
    'conflicts', coalesce((select jsonb_agg(k order by k) from ${cu} where cls = 'conflict'), '[]'),
    'gone_whub', coalesce((select jsonb_agg(k order by k) from ${cu} where cls = 'gone_whub'), '[]'),
    'words', 'add = 넣음, fix = 고침(사람이 손대지 않은 줄을 옛 새 값으로), conflict = 부딪힘(사람이 고친 줄 — 덮지 않음, conflicts 의 열쇠는 종류:옛 번호[:칸]), same = 그대로, gone_whub = W-HUB 에서 사람이 지움(다시 넣지 않음)')`;
/**
 * 되돌리기와 지문(검수 #73 1번): 되돌리기가 실제로 지운 줄의 지문만 지운다.
 *   cur = 지문 줄 m(core.migration_rows)이 가리키는 W-HUB 값의 지금 지문(줄이 없으면 null) — 입시 칸은 따라잡기 cfp 와 같은 식.
 *   UNDO_STATE_PRE 를 되돌리기 맨 앞에, UNDO_STATE 를 맨 끝에 둔다.
 *     앞에 있었고 뒤에 없음 = 되돌리기가 지움 → 지문 지움(다시 넣으면 '넣음')
 *     앞뒤 모두 있고 값이 바뀜 = 되돌리기가 옮기기 값으로 되돌림(입시 칸 비움·지원학교 지움) → 지문을 지금 값으로(다시 넣으면 '고침')
 *     그 밖(사람이 지운 줄 = 앞에도 없음, 사람이 고쳐 남긴 줄 = 그대로) → 지문을 남김(다시 넣어도 되살아나지 않음·덮지 않음)
 */
export const UNDO_STATE_PRE = (job: string, cur: string) =>
  String.raw`create temp table _urs0 on commit drop as select m.key, ${cur} as c from core.migration_rows m where m.job = '${job}';`;
export const UNDO_STATE = (job: string, cur: string) => String.raw`
create temp table _urs on commit drop as select r.key, r.c, ${cur} as n from _urs0 r join core.migration_rows m on m.job = '${job}' and m.key = r.key;
delete from core.migration_rows m using _urs r where m.job = '${job}' and m.key = r.key and r.c is not null and r.n is null;
update core.migration_rows m set fp = r.n, updated_at = now() from _urs r where m.job = '${job}' and m.key = r.key and r.c is not null and r.n is not null and r.n <> r.c;`;
/** 되돌리기 결과 칸: 지운 지문·지금 값으로 바꾼 지문·남긴 지문 수 */
export const UNDO_STATE_REPORT = String.raw`'row_state_removed', (select count(*) from _urs where c is not null and n is null),
  'row_state_reset', (select count(*) from _urs where c is not null and n is not null and n <> c),
  'row_state_kept', (select count(*) from _urs where c is null or (n is not null and n = c))`;
/** 입시 칸 p 의 과학고 칸(6-7 이 만들 때 빈 값)이 모두 처음 값인가 — 생기부분석 되돌리기가 과학고 옮기기 값이 든 칸을 지우지 않게(재검수 낮음 3) */
export const SCI_EMPTY = (p: string) => String.raw`(not ${p}.is_reference and ${p}.math_teacher = '' and ${p}.science_teacher = '' and ${p}.result_1st = '' and ${p}.result_2nd = ''
  and ${p}.result_final = '' and ${p}.gifted_school = '' and ${p}.gifted_1st = '' and ${p}.gifted_2nd = '' and ${p}.gifted_final = '' and ${p}.essay_status = '작성전'
  and ${p}.student_memo = '' and not ${p}.essay_teacher_lock)`;
