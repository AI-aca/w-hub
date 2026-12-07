// 입시 옮기기(6-7 생기부분석 · 6-12 과학고)가 함께 쓰는 SQL 조각. 두 작업이 같은 규칙을 쓰도록 한 곳에 둔다.
//   - ROWS·FP·MD: 임시 표 _in 의 줄 고르기 · 지문 식(원본 extract 와 W-HUB 에서 같은 식)
//   - matchSql: 학생 맞추기(52번 D-18). 애매하면 정하지 않고 '확인 필요'로 내고 학생도 자료도 넣지 않는다.
//   - 진단 '사람이 고쳐서 남김': 옮긴 진단의 처방(advice_json)을 W-HUB 에서 사람이 다시 만들었으면 되돌리기에서 지우지 않는다(PR #60 검수 낮음 1).
//     진단 줄에는 고친 표시(ver)가 없으므로, 넣을 때 원본 처방의 지문을 실행 기록(core.migration_runs detail.report)에 남기고 되돌릴 때 견준다.

export const WS = "weiz";
/** 임시 표 _in 의 rows 가운데 t 가 같은 줄(열 x) */
export const ROWS = (t: string) => String.raw`(select x from _in, jsonb_array_elements(d->'rows') as e(x) where x->>'t' = '${t}')`;
/** 한 줄 지문 묶음: 줄 글자들 → md5 앞 12자리를 숫자로 */
export const FP = (lines: string, order: string) => String.raw`('x' || substr(md5(coalesce(string_agg(${lines}, ';' order by ${order} collate "C"), '')), 1, 12))::bit(48)::bigint`;
export const MD = (x: string) => String.raw`coalesce(md5(${x}), '-')`;

/**
 * 학생 맞추기(D-18) — 미리 보기(읽기만)와 넣기가 같은 식을 쓴다. 열: okey · x · act · sid · cen · yr · nc · on_
 *   x = 원본 학생 줄(name·school·center 를 읽음), okey = x->>'id'
 *   o.source = 이미 옮긴 학생을 찾는 별칭 source, o.aliasKey = 그 별칭의 source_key 식(x 를 씀)
 *   o.year = 입시 학년도 식(x 를 씀, 정수 또는 null)
 * 순서: 학년도 없음(review_year) → 센터가 하나로 안 정해짐(review_center) → 이미 옮김(link_alias) →
 *       옛 자료 안에 같은 이름이 둘 이상(review_dup — 둘 다 넣지 않음, PR #60 검수 중간 1) →
 *       W-HUB 에 같은 이름 없음(new) → 하나뿐이고 사용 중·학교·센터가 같음(link) → 그 밖(review_match: W-HUB 동명이인 여럿·학교/센터 다름·보관 중).
 *   옛 학생 둘이 W-HUB 학생 한 명에 이어지는 일은 이름이 같아야만 생기므로 review_dup 이 막는다. 옛 한 명이 W-HUB 여럿과 맞으면 review_match.
 */
export function matchSql(o: { source: string; aliasKey: string; year: string }): string {
  return String.raw`
select okey, x, act, case when act in ('link', 'link_alias') then sid end as sid, cen, yr, nc, on_ from (
  select x->>'id' as okey, x, cen, yr, nc, on_, coalesce(aid, c1) as sid,
    case when yr is null then 'review_year' when cen is null then 'review_center' when aid is not null then 'link_alias'
         when on_ > 1 then 'review_dup' when nc = 0 then 'new' when nc = 1 and c1ok then 'link' else 'review_match' end as act
  from (
    select x, (select a.student_id from people.student_aliases a where a.source = '${o.source}' and a.source_key = ${o.aliasKey}) as aid,
      (select case when count(*) = 1 then min(c.id) end from org.centers c where c.workspace_id = '${WS}' and x->>'center' <> ''
         and (c.name = x->>'center' or c.name like (x->>'center') || '(%')) as cen,
      ${o.year} as yr,
      (select count(*) from people.students p where p.workspace_id = '${WS}' and p.name = x->>'name') as nc,
      (select count(*) from ${ROWS("student")} q where q.x->>'name' = s.x->>'name') as on_,
      (select p.id from people.students p where p.workspace_id = '${WS}' and p.name = x->>'name' order by p.id limit 1) as c1
    from ${ROWS("student")} s
  ) a, lateral (select exists (select 1 from people.students p where p.id = a.c1 and p.status = 'active' and p.school_name = a.x->>'school'
                 and p.center_id = a.cen) as c1ok) b
) m`;
}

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
 * 되돌리기 원칙(PR #60 재검수 중간): 되돌린 뒤 남은 자료는 화면에서 그대로 열리는 온전한 상태여야 하고, 딸린 자료가 있는 윗줄은 지우지 않는다.
 * 줄 단위로 지운 뒤(진단·파일 등) 부른다. 이 프로그램이 손댄 학생(그 표시의 등록 줄 또는 그 source 별칭) 가운데, 아직 그 학생이나 그 학생의
 * 등록 줄을 가리키는 줄이 하나라도 남은 학생을 임시 표 _keep(sid) 에 담는다 — 그 학생은 학생·등록 줄·입시 칸·별칭을 모두 남긴다(입시 학생 목록에 그대로 보임).
 *   - 별칭·등록 줄 자신은 '남은 것'으로 치지 않는다. 입시 칸(profiles)·지원 학교(targets)·링크 줄(student_access)은 이 프로그램이 만들고 아무도 고치지 않은 것이면 치지 않는다
 *     (ours = 그 조건 SQL, x 가 그 줄).
 *   by = 이 프로그램 표시(created_by), source = 별칭 source.
 */
export function KEEP_STUDENTS(o: { by: string; source: string; profileOurs: string }): string {
  const ours: Record<string, string> = {
    "admission.profiles": o.profileOurs,
    "admission.targets": String.raw`x.created_by = '${o.by}'`,
    "people.student_access": String.raw`x.created_by = '${o.by}'`,
  };
  const oursSql = Object.entries(ours).map(([t, c]) => `when '${t}' then '${c.replace(/'/g, "''")}'`).join(" ");
  return String.raw`
create temp table _kc on commit drop as select student_id as sid from people.student_tracks where created_by = '${o.by}'
  union select student_id from people.student_aliases where source = '${o.source}';
create temp table _keep (sid uuid) on commit drop;
for v_rec in select c.conrelid::regclass::text as tbl, a.attname as col, c.confrelid = 'people.students'::regclass as on_student
             from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
             where c.contype = 'f' and c.confrelid in ('people.students'::regclass, 'people.student_tracks'::regclass) and cardinality(c.conkey) = 1
               and c.conrelid not in ('people.student_aliases'::regclass, 'people.student_tracks'::regclass) loop
  execute format('insert into _keep select k.sid from _kc k where exists (select 1 from %s x %s where %s and not coalesce((%s), false))',
    v_rec.tbl, case when v_rec.on_student then '' else 'join people.student_tracks t_ on t_.id = x.' || quote_ident(v_rec.col) end,
    case when v_rec.on_student then 'x.' || quote_ident(v_rec.col) || ' = k.sid' else 't_.student_id = k.sid' end,
    case v_rec.tbl ${oursSql} else 'false' end);
end loop;`;
}
