// 옛 생기부분석 사이트(School Record public) → W-HUB 입시(와이즈만) — 6단계 6-7
// 원본(읽기만): students · record_files · analyses · exemplar_files · exemplars · prompt_templates · app_settings(scoring·prompt_backup_*).
// 대상: people.students/student_aliases('record')/student_tracks('sci') · admission.profiles/record_files/diagnoses/exemplar_files/exemplars · ai.prompts · core.settings.
// 기준: 52번 8-2·9-2·D-18·D-19, 작업 카드 6-7·6-D, 57번. 4·5단계 옮기기(미리 보기·넣기·되돌리기·대조)와 같은 틀(lib.ts·run.ts).
//
// 무엇을 하나
//  1) 학생(D-18 — 애매하면 넣지 않고 '확인 필요'로 낸다):
//     학년도 = 사람이 주는 '옛 학생 번호 → 입시 학년도' 표(--years=<파일>, opts.years). 표에 없으면 '학년도 확인 필요'(review_year) — 그 학생과 자료 모두 넣지 않음.
//     센터 = 옛 센터 글자('센터' 뗌)와 이름이 같거나 '글자(…)' 인 와이즈만 센터 하나. 없거나 여럿이면 '센터 확인 필요'(review_center).
//     이미 옮긴 학생(people.student_aliases 'record' 옛 번호) → 그 학생(link_alias).
//     W-HUB [학생] 목록(와이즈만)에 같은 이름이 없으면 새 학생(new, 옛 숨김이면 보관). 하나뿐이고 학교·센터가 같고 사용 중이면 잇기(link).
//     그 밖(동명이인 여럿·학교/센터 다름·보관 중) → '확인 필요'(review_match). 새로 만들기 전에 늘 목록에서 먼저 찾는다(같은 사람이 둘 생기지 않게).
//     넣는 학생마다 영재학교·과학고 등록 줄(student_tracks 'sci', 그 학년도)과 입시 칸(profiles, 담당 교사 글자)을 없을 때만 만든다.
//     옛 선생님 메모는 새 학생에만(이미 있던 학생의 메모는 덮지 않고 '메모 다름' 개수로 알림).
//  2) 생기부 파일(record_files) → admission.record_files(legacy_key 'record.record_files:<옛 번호>'). 파일 위치는 '<학생>/legacy-<옛 번호>.pdf'
//     (records 저장소 — 파일 자체는 record_files_copy.ts 가 옮기고 크기·지문을 대조). 변환 글자·일괄 올림 표시·올린 시각 그대로.
//  3) 진단(analyses) → admission.diagnoses(engine 'record', legacy_key 'record.analyses:<옛 번호>'). 점수는 다시 계산하지 않고 그대로(scores_json·extracted_json·
//     advice_json 보존, 총점 = scores_json.currentTotal, 관문 = scores_json.gate.status). 새 계산과 다른 진단은 record_compare.ts 가 목록으로만 낸다.
//  4) 합격 사례 원본(exemplar_files) → admission.exemplar_files(와이즈만, exemplars 저장소 'legacy-<옛 번호>.pdf'), 사례(exemplars) → admission.exemplars.
//     이름형/문장형은 분류로 정한다(W-HUB kindOf 와 같은 목록 CAT_NAME — 원본 서버 EX_NAME 6종, 나머지는 문장형).
//  5) AI 지시문(prompt_templates 7개 + app_settings.prompt_backup_<키>) → ai.prompts(와이즈만·admission): 직전 판(백업)이 있으면 버전 1, 지금 판이 그다음 버전.
//     W-HUB 에 그 지시문이 이미 있으면(사람이 넣음) 넣지 않고 '이미 있음'으로 알림. 옛 서버 코드에 박힌 '합격 사례 문장 거르기'(ex_keep)는 DB 에 없어 옮기지 않음.
//  6) 목표 점수·구간(app_settings.scoring) → core.settings 'admission_scoring'(W-HUB 에 없을 때만, 모양이 맞을 때만).
//  다시 돌려도 같은 결과: 모든 줄은 옛 번호 열쇠(legacy_key·별칭)로 '없을 때만' 넣는다. 사람이 고친 줄은 덮지 않는다.
//  옮기지 않는 것: app_access(비밀번호 해시) · jobs(끝난 작업) · audit_log · app_settings.centers(W-HUB 센터 표가 기준) · 연결 안 된 저장소 파일.
// 개인정보: 자료는 매개변수로만(lib.ts). 미리 보기·확인 목록·결과에는 개수와 옛 번호만 — 이름·학교·글 없음.
import type { Job } from "../lib.ts";
import { CAT_NAME } from "../../../supabase/functions/api/lib/admission_exwords.ts";

export const BY = "migrate:record";
/** 실서버로 보이는 곳에 넣기·되돌리기를 할 때 함께 넘겨야 하는 확인 글자(--live-ok=…). 시험 DB(localhost)에는 필요 없다 */
export const LIVE_OK = "원장님-승인-생기부분석-옮기기";
const WS = "weiz";
export const REF = { file: "record.record_files:", diag: "record.analyses:", xfile: "record.exemplar_files:", ex: "record.exemplars:" };
/** 옛 생기부분석 지시문 키(원본 prompt_templates 7개, W-HUB PROMPT_KEYS 와 같은 이름) */
export const PROMPT_KEYS_OLD = ["pdf", "common", "area1", "area2", "area3", "gate", "advice"];
const ROWS = (t: string) => String.raw`(select x from _in, jsonb_array_elements(d->'rows') as e(x) where x->>'t' = '${t}')`;
/** 한 줄 지문(원본 extract 와 W-HUB 에서 같은 식으로): 옛 번호·칸 → md5 앞 12자리를 숫자로 */
const FP = (lines: string, order: string) => String.raw`('x' || substr(md5(coalesce(string_agg(${lines}, ';' order by ${order} collate "C"), '')), 1, 12))::bit(48)::bigint`;
const MD = (x: string) => String.raw`coalesce(md5(${x}), '-')`;
// 원본 줄(j)과 W-HUB 줄의 지문 식. W-HUB 쪽은 같은 모양의 jsonb 로 만들어 같은 식을 쓴다.
export const L_FILE = (j: string) => String.raw`(${j}->>'id') || ':' || (${j}->>'stage') || ':' || (${j}->>'name') || ':' || (${j}->>'size') || ':' || ${MD(`${j}->>'text'`)} || ':' || (${j}->>'bulk')`;
export const L_DIAG = (j: string) => String.raw`(${j}->>'id') || ':' || (${j}->>'stage') || ':' || coalesce(${j}->>'fid', '-') || ':' || md5((${j}->'ex')::text) || md5((${j}->'sc')::text)
  || ${MD(`nullif(${j}->'adv', 'null'::jsonb)::text`)} || ':' || (${j}->>'model') || ':' || (${j}->>'role')`;
export const L_XFILE = (j: string) => String.raw`(${j}->>'id') || ':' || (${j}->>'outcome') || ':' || (${j}->>'dname') || ':' || (${j}->>'school') || ':' || (${j}->>'size') || ':' || ${MD(`${j}->>'text'`)}`;
export const L_EX = (j: string) => String.raw`(${j}->>'id') || ':' || coalesce(${j}->>'fid', '-') || ':' || (${j}->>'cat') || ':' || (${j}->>'kind') || ':' || (${j}->>'outcome') || ':' || md5(${j}->>'content')`;
export const L_PROMPT = (j: string) => String.raw`(${j}->>'key') || ':' || (${j}->>'t') || ':' || md5(${j}->>'content')`;

/** 원본의 대조값(옮길 줄 수·지문). W-HUB 쪽(checkTarget)이 같은 키를 같은 값으로 내야 넣기가 끝난다 */
const SRC_CHECK = (r: string) => String.raw`
  select jsonb_build_object(
    'students', count(*) filter (where j->>'t' = 'student'), 'files', count(*) filter (where j->>'t' = 'file'), 'diags', count(*) filter (where j->>'t' = 'diag'),
    'xfiles', count(*) filter (where j->>'t' = 'xfile'), 'exemplars', count(*) filter (where j->>'t' = 'ex'),
    'prompts', count(*) filter (where j->>'t' in ('prompt', 'backup')), 'scoring', count(*) filter (where j->>'t' = 'scoring'),
    'fp_file', (select ${FP(L_FILE("j"), "j->>'id'")} from ${r} where j->>'t' = 'file'),
    'fp_diag', (select ${FP(L_DIAG("j"), "j->>'id'")} from ${r} where j->>'t' = 'diag'),
    'fp_xfile', (select ${FP(L_XFILE("j"), "j->>'id'")} from ${r} where j->>'t' = 'xfile'),
    'fp_ex', (select ${FP(L_EX("j"), "j->>'id'")} from ${r} where j->>'t' = 'ex'),
    'fp_prompt', (select ${FP(L_PROMPT("j"), "(j->>'key') || (j->>'t')")} from ${r} where j->>'t' in ('prompt', 'backup'))) from ${r}`;

/** app_settings.value 는 jsonb 든 글자든 받는다(to_jsonb): 글자면 JSON 으로 풀거나(점수) 그대로(지시문) */
const SETV = String.raw`case jsonb_typeof(to_jsonb(value)) when 'string' then to_jsonb(value) #>> '{}' else to_jsonb(value)->>'content' end`;
const extract = String.raw`
with xr as (
  select jsonb_build_object('t', 'student', 'id', id::text, 'name', btrim(coalesce(name, '')), 'school', btrim(coalesce(school, '')),
    'center', btrim(replace(coalesce(center_name, ''), '센터', '')), 'teacher', btrim(coalesce(teacher_name, '')), 'memo', coalesce(memo, ''),
    'archived', coalesce(is_archived, false)) as j from public.students
  union all
  select jsonb_build_object('t', 'file', 'id', id::text, 'sid', student_id::text, 'stage', stage, 'path', storage_path, 'name', coalesce(file_name, ''),
    'size', coalesce(file_size, 0), 'text', parsed_text, 'bulk', coalesce(via_bulk, false), 'at', created_at) from public.record_files
  union all
  select jsonb_build_object('t', 'diag', 'id', id::text, 'sid', student_id::text, 'fid', record_file_id::text, 'stage', stage,
    'ex', coalesce(extracted_json::jsonb, '{}'), 'sc', coalesce(scores_json::jsonb, '{}'), 'adv', advice_json::jsonb,
    'model', coalesce(model, ''), 'role', coalesce(created_by_role, ''), 'at', created_at) from public.analyses
  union all
  select jsonb_build_object('t', 'xfile', 'id', id::text, 'outcome', outcome, 'dname', coalesce(display_name, ''), 'school', coalesce(school_name, ''),
    'path', storage_path, 'size', coalesce(file_size, 0), 'text', parsed_text, 'at', created_at) from public.exemplar_files
  union all
  select jsonb_build_object('t', 'ex', 'id', id::text, 'fid', file_id::text, 'cat', category,
    'kind', case when category = any (array['${CAT_NAME.join("','")}']) then 'name' else 'text' end, 'outcome', coalesce(outcome, ''),
    'content', content, 'at', created_at) from public.exemplars
  union all
  select jsonb_build_object('t', 'prompt', 'key', key, 'content', coalesce(content, ''), 'version', version) from public.prompt_templates
  union all
  select jsonb_build_object('t', 'backup', 'key', substr(key, 15), 'content', coalesce(${SETV}, '')) from public.app_settings where key like 'prompt\_backup\_%'
  union all
  select jsonb_build_object('t', 'scoring', 'value', case jsonb_typeof(to_jsonb(value)) when 'string' then (to_jsonb(value) #>> '{}')::jsonb else to_jsonb(value) end)
  from public.app_settings where key = 'scoring'
)
select jsonb_build_object(
  'rows', coalesce((select jsonb_agg(j order by j->>'t', coalesce(j->>'id', j->>'key') collate "C") from xr), '[]'::jsonb),
  'check', jsonb_build_object('rows', (select count(*) from xr)) || (${SRC_CHECK("xr")})) as data`;

/** 학생 맞추기(D-18) — 미리 보기(읽기만)와 넣기가 같은 식을 쓴다. 열: okey · x · act · sid · cen · yr · nc */
const MATCH = String.raw`
select okey, x, act, case when act in ('link', 'link_alias') then sid end as sid, cen, yr, nc from (
  select x->>'id' as okey, x, cen, yr, nc, coalesce(aid, c1) as sid,
    case when yr is null then 'review_year' when cen is null then 'review_center' when aid is not null then 'link_alias'
         when nc = 0 then 'new' when nc = 1 and c1ok then 'link' else 'review_match' end as act
  from (
    select x, (select a.student_id from people.student_aliases a where a.source = 'record' and a.source_key = x->>'id') as aid,
      (select case when count(*) = 1 then min(c.id) end from org.centers c where c.workspace_id = '${WS}' and x->>'center' <> ''
         and (c.name = x->>'center' or c.name like (x->>'center') || '(%')) as cen,
      case when (select d->'opts'->'years'->>(x->>'id') from _in) ~ '^20[0-9]{2}$' then (select d->'opts'->'years'->>(x->>'id') from _in)::int end as yr,
      (select count(*) from people.students p where p.workspace_id = '${WS}' and p.name = x->>'name') as nc,
      (select p.id from people.students p where p.workspace_id = '${WS}' and p.name = x->>'name' order by p.id limit 1) as c1
    from ${ROWS("student")} s
  ) a, lateral (select exists (select 1 from people.students p where p.id = a.c1 and p.status = 'active' and p.school_name = a.x->>'school'
                 and p.center_id = a.cen) as c1ok) b
) m`;

/** 넣을 학생(새로 만들기·잇기)의 자료만. 확인 필요 학생·학생이 없는 자료는 넣지 않는다(개수는 대조에 '건너뜀'으로) */
const IN_STUDENT = (sidCol: string) => String.raw`(select st_.sid from _st st_ where st_.okey = ${sidCol} and st_.act in ('new', 'link', 'link_alias'))`;

const load = String.raw`
create temp table _st on commit drop as ${MATCH};
-- 1) 새 학생 → 번호를 _st 에 적음
for v_rec in select okey, x, cen from _st where act = 'new' order by okey loop
  with ins as (
    insert into people.students (workspace_id, name, center_id, school_name, memo, status, created_by, updated_by)
    values ('${WS}', v_rec.x->>'name', v_rec.cen, v_rec.x->>'school', v_rec.x->>'memo',
            case when (v_rec.x->>'archived')::boolean then 'archived' else 'active' end, '${BY}', '${BY}') returning id)
  update _st set sid = (select id from ins) where okey = v_rec.okey;
end loop;
insert into people.student_aliases (student_id, source, source_key) select sid, 'record', okey from _st where act in ('new', 'link') on conflict do nothing;
insert into people.student_tracks (student_id, track, school_year, created_by, updated_by)
  select sid, 'sci', yr, '${BY}', '${BY}' from _st where act in ('new', 'link', 'link_alias') on conflict do nothing;
insert into admission.profiles (track_id, teacher_name, created_by, updated_by)
  select t.id, left(s.x->>'teacher', 40), '${BY}', '${BY}' from _st s join people.student_tracks t on t.student_id = s.sid and t.track = 'sci' and t.school_year = s.yr
  where s.act in ('new', 'link', 'link_alias') on conflict (track_id) do nothing;
-- 2) 생기부 파일
insert into admission.record_files (student_id, stage, storage_bucket, storage_path, file_name, file_size, parsed_text, parsed_at, via_bulk, legacy_key, uploaded_by, uploaded_at)
  select ${IN_STUDENT("f.x->>'sid'")}, f.x->>'stage', 'records',
    case when f.x->>'path' is not null then ${IN_STUDENT("f.x->>'sid'")}::text || '/legacy-' || (f.x->>'id') || '.pdf' end,
    left(f.x->>'name', 200), (f.x->>'size')::bigint, f.x->>'text', case when f.x->>'text' is not null then coalesce((f.x->>'at')::timestamptz, now()) end,
    (f.x->>'bulk')::boolean, '${REF.file}' || (f.x->>'id'), '${BY}', coalesce((f.x->>'at')::timestamptz, now())
  from ${ROWS("file")} f(x) where ${IN_STUDENT("f.x->>'sid'")} is not null
  on conflict (legacy_key) do nothing;
-- 3) 진단(점수는 그대로)
insert into admission.diagnoses (student_id, record_file_id, engine, stage, total, gate_status, extracted_json, scores_json, advice_json, model, legacy_key,
                                 created_by, created_by_role, created_at)
  select ${IN_STUDENT("g.x->>'sid'")}, (select r.id from admission.record_files r where r.legacy_key = '${REF.file}' || (g.x->>'fid')), 'record', g.x->>'stage',
    case when jsonb_typeof(g.x->'sc'->'currentTotal') = 'number' then (g.x->'sc'->>'currentTotal')::numeric end,
    case when g.x->'sc'->'gate'->>'status' in ('pass', 'warn', 'fail') then g.x->'sc'->'gate'->>'status' else '' end,
    g.x->'ex', g.x->'sc', nullif(g.x->'adv', 'null'::jsonb), left(g.x->>'model', 80), '${REF.diag}' || (g.x->>'id'), '${BY}', left(g.x->>'role', 20),
    coalesce((g.x->>'at')::timestamptz, now())
  from ${ROWS("diag")} g(x) where ${IN_STUDENT("g.x->>'sid'")} is not null
  on conflict (legacy_key) do nothing;
-- 4) 합격 사례 원본·사례
insert into admission.exemplar_files (workspace_id, outcome, display_name, school_name, storage_bucket, storage_path, file_size, parsed_text, parse_status, legacy_key, created_by, created_at)
  select '${WS}', x->>'outcome', left(x->>'dname', 200), left(x->>'school', 60), 'exemplars', 'legacy-' || (x->>'id') || '.pdf', (x->>'size')::bigint, x->>'text',
    case when x->>'text' is not null then 'done' else '' end, '${REF.xfile}' || (x->>'id'), '${BY}', coalesce((x->>'at')::timestamptz, now())
  from ${ROWS("xfile")} f(x)
  on conflict (legacy_key) do nothing;
insert into admission.exemplars (workspace_id, file_id, category, kind, outcome, content, legacy_key, created_by, created_at, updated_at)
  select '${WS}', (select f.id from admission.exemplar_files f where f.legacy_key = '${REF.xfile}' || (x->>'fid')), x->>'cat', x->>'kind', x->>'outcome', x->>'content',
    '${REF.ex}' || (x->>'id'), '${BY}', coalesce((x->>'at')::timestamptz, now()), coalesce((x->>'at')::timestamptz, now())
  from ${ROWS("ex")} e(x)
  on conflict (legacy_key) do nothing;
-- 5) AI 지시문: 키마다 W-HUB 에 없을 때만(사람이 넣은 판이 있으면 '이미 있음')
create temp table _pk on commit drop as
  select k.key, case when k.key <> all (array['${PROMPT_KEYS_OLD.join("','")}']) then 'unknown'
    when exists (select 1 from ai.prompts p where p.workspace_id = '${WS}' and p.area = 'admission' and p.key = k.key and p.created_by <> '${BY}') then 'exists'
    when exists (select 1 from ai.prompts p where p.workspace_id = '${WS}' and p.area = 'admission' and p.key = k.key) then 'done' else 'new' end as act
  from (select distinct x->>'key' as key from _in, jsonb_array_elements(d->'rows') as e(x) where x->>'t' in ('prompt', 'backup')) k;
insert into ai.prompts (workspace_id, area, key, version, content, note, created_by)
  select '${WS}', 'admission', b.x->>'key', 1, b.x->>'content', '옛 생기부분석 직전 판(백업)', '${BY}'
  from ${ROWS("backup")} b(x) join _pk k on k.key = b.x->>'key' and k.act = 'new';
insert into ai.prompts (workspace_id, area, key, version, content, note, created_by)
  select '${WS}', 'admission', p.x->>'key', case when exists (select 1 from ${ROWS("backup")} b(x) where b.x->>'key' = p.x->>'key') then 2 else 1 end, p.x->>'content',
    left('옛 생기부분석 지금 판(옛 버전 ' || coalesce(p.x->>'version', '-') || ')', 200), '${BY}'
  from ${ROWS("prompt")} p(x) join _pk k on k.key = p.x->>'key' and k.act = 'new';
-- 6) 목표 점수·구간: 없을 때만, 모양이 맞을 때만
create temp table _sc on commit drop as
  select x->'value' as v, case when exists (select 1 from core.settings where key = 'admission_scoring') then 'exists'
    when jsonb_typeof(x->'value'->'target') = 'number' and jsonb_typeof(x->'value'->'cutoffs') = 'array'
         and jsonb_array_length(x->'value'->'cutoffs') between 2 and 10 then 'new' else 'bad_shape' end as act
  from ${ROWS("scoring")} s(x);
insert into core.settings (key, value, updated_at) select 'admission_scoring', v, now() from _sc where act = 'new';`;

/** W-HUB 쪽 대조값: 넣은 줄(옛 번호 열쇠로 찾음) + 넣지 않은 줄(확인 필요 학생의 자료 등, 원본에서 셈). 사람이 고친 사례는 원본 줄로 셈 */
const WJ = {
  file: String.raw`jsonb_build_object('id', substr(r.legacy_key, ${REF.file.length + 1}), 'stage', r.stage, 'name', r.file_name, 'size', r.file_size, 'text', r.parsed_text, 'bulk', r.via_bulk)`,
  diag: String.raw`jsonb_build_object('id', substr(g.legacy_key, ${REF.diag.length + 1}), 'stage', g.stage,
    'fid', (select substr(r.legacy_key, ${REF.file.length + 1}) from admission.record_files r where r.id = g.record_file_id),
    'ex', g.extracted_json, 'sc', g.scores_json, 'adv', g.advice_json, 'model', g.model, 'role', g.created_by_role)`,
  xfile: String.raw`jsonb_build_object('id', substr(f.legacy_key, ${REF.xfile.length + 1}), 'outcome', f.outcome, 'dname', f.display_name, 'school', f.school_name,
    'size', f.file_size, 'text', f.parsed_text)`,
  ex: String.raw`jsonb_build_object('id', substr(e.legacy_key, ${REF.ex.length + 1}),
    'fid', (select substr(f.legacy_key, ${REF.xfile.length + 1}) from admission.exemplar_files f where f.id = e.file_id), 'cat', e.category, 'kind', e.kind,
    'outcome', e.outcome, 'content', e.content)`,
};
const KEPT_OUT = (t: string, sidCol: string) => String.raw`(select x as j from ${ROWS(t)} q(x) where ${IN_STUDENT(sidCol)} is null)`;
const checkTarget = String.raw`
with
wf as (select ${WJ.file} as j from admission.record_files r where r.legacy_key in (select '${REF.file}' || (x->>'id') from ${ROWS("file")} q)
       union all select j from ${KEPT_OUT("file", "q.x->>'sid'")} k),
wd as (select ${WJ.diag} as j from admission.diagnoses g where g.legacy_key in (select '${REF.diag}' || (x->>'id') from ${ROWS("diag")} q)
       union all select j from ${KEPT_OUT("diag", "q.x->>'sid'")} k),
wx as (select ${WJ.xfile} as j from admission.exemplar_files f where f.legacy_key in (select '${REF.xfile}' || (x->>'id') from ${ROWS("xfile")} q)),
we as (select case when e.ver = 1 then ${WJ.ex} else (select x from ${ROWS("ex")} q where '${REF.ex}' || (x->>'id') = e.legacy_key) end as j
       from admission.exemplars e where e.legacy_key in (select '${REF.ex}' || (x->>'id') from ${ROWS("ex")} q)),
wp as (select jsonb_build_object('t', case when p.note like '옛 생기부분석 직전 판%' then 'backup' else 'prompt' end, 'key', p.key, 'content', p.content) as j
       from ai.prompts p where p.workspace_id = '${WS}' and p.area = 'admission' and p.created_by = '${BY}'
       union all select x from _in, jsonb_array_elements(d->'rows') as e(x) where x->>'t' in ('prompt', 'backup') and x->>'key' not in (
         select p.key from ai.prompts p where p.workspace_id = '${WS}' and p.area = 'admission' and p.created_by = '${BY}'))
select jsonb_build_object(
  'rows', (select count(*) from _in, jsonb_array_elements(d->'rows') as e(x)),
  'students', (select count(*) from _st s where s.act like 'review%' or exists (select 1 from people.student_aliases a where a.source = 'record' and a.source_key = s.okey)),
  'files', (select count(*) from wf), 'diags', (select count(*) from wd), 'xfiles', (select count(*) from wx), 'exemplars', (select count(*) from we),
  'prompts', (select count(*) from wp), 'scoring', (select count(*) from _sc where act in ('new', 'exists', 'bad_shape') and (act <> 'new' or exists (select 1 from core.settings where key = 'admission_scoring'))),
  'fp_file', (select ${FP(L_FILE("j"), "j->>'id'")} from wf), 'fp_diag', (select ${FP(L_DIAG("j"), "j->>'id'")} from wd),
  'fp_xfile', (select ${FP(L_XFILE("j"), "j->>'id'")} from wx), 'fp_ex', (select ${FP(L_EX("j"), "j->>'id'")} from we),
  'fp_prompt', (select ${FP(L_PROMPT("j"), "(j->>'key') || (j->>'t')")} from wp))`;

/** 미리 보기(쓰지 않음): 학생 맞추기 결과·넣을/이미 있는 줄 수·확인 필요 목록(옛 번호·까닭·같은 이름 수만) */
const plan = String.raw`with st as (${MATCH}),
ok as (select okey from st where act in ('new', 'link', 'link_alias')),
f as (select x from ${ROWS("file")} q), g as (select x from ${ROWS("diag")} q), xf as (select x from ${ROWS("xfile")} q), ex as (select x from ${ROWS("ex")} q),
pk as (select distinct x->>'key' as key from _in, jsonb_array_elements(d->'rows') as e(x) where x->>'t' in ('prompt', 'backup'))
select jsonb_build_object(
  'students', (select jsonb_object_agg(act, n) from (select act, count(*) as n from st group by 1) q),
  'years_given', (select count(*) from jsonb_object_keys(coalesce((select d->'opts'->'years' from _in), '{}'))),
  'files', jsonb_build_object('add', (select count(*) from f where x->>'sid' in (select okey from ok) and not exists (select 1 from admission.record_files r where r.legacy_key = '${REF.file}' || (x->>'id'))),
    'already', (select count(*) from f where exists (select 1 from admission.record_files r where r.legacy_key = '${REF.file}' || (x->>'id'))),
    'skip_student', (select count(*) from f where x->>'sid' not in (select okey from ok)), 'no_text', (select count(*) from f where x->>'text' is null),
    'no_path', (select count(*) from f where x->>'path' is null), 'bytes', (select coalesce(sum((x->>'size')::bigint), 0) from f where x->>'sid' in (select okey from ok))),
  'diags', jsonb_build_object('add', (select count(*) from g where x->>'sid' in (select okey from ok) and not exists (select 1 from admission.diagnoses r where r.legacy_key = '${REF.diag}' || (x->>'id'))),
    'already', (select count(*) from g where exists (select 1 from admission.diagnoses r where r.legacy_key = '${REF.diag}' || (x->>'id'))),
    'skip_student', (select count(*) from g where x->>'sid' not in (select okey from ok)),
    'stages', (select jsonb_object_agg(s, n) from (select x->>'stage' as s, count(*) as n from g group by 1) q)),
  'exemplar_files', jsonb_build_object('add', (select count(*) from xf where not exists (select 1 from admission.exemplar_files r where r.legacy_key = '${REF.xfile}' || (x->>'id'))),
    'already', (select count(*) from xf where exists (select 1 from admission.exemplar_files r where r.legacy_key = '${REF.xfile}' || (x->>'id'))),
    'bytes', (select coalesce(sum((x->>'size')::bigint), 0) from xf)),
  'exemplars', jsonb_build_object('add', (select count(*) from ex where not exists (select 1 from admission.exemplars r where r.legacy_key = '${REF.ex}' || (x->>'id'))),
    'already', (select count(*) from ex where exists (select 1 from admission.exemplars r where r.legacy_key = '${REF.ex}' || (x->>'id'))),
    'by_kind', (select jsonb_object_agg(k, n) from (select x->>'kind' as k, count(*) as n from ex group by 1) q),
    'categories', (select count(distinct x->>'cat') from ex)),
  'prompts', (select jsonb_object_agg(key, case when key <> all (array['${PROMPT_KEYS_OLD.join("','")}']) then 'unknown'
      when exists (select 1 from ai.prompts p where p.workspace_id = '${WS}' and p.area = 'admission' and p.key = pk.key and p.created_by <> '${BY}') then 'exists'
      when exists (select 1 from ai.prompts p where p.workspace_id = '${WS}' and p.area = 'admission' and p.key = pk.key) then 'done' else 'new' end) from pk),
  'scoring', (select case when exists (select 1 from core.settings where key = 'admission_scoring') then 'exists' when x is null then 'none' else 'new' end
              from (select (select x from ${ROWS("scoring")} q limit 1) as x) s),
  'memo_differs', (select count(*) from st join people.students p on p.id = st.sid where st.act in ('link', 'link_alias') and st.x->>'memo' <> '' and p.memo <> st.x->>'memo'),
  'review', coalesce((select jsonb_agg(jsonb_build_object('old_id', okey, 'reason', act, 'same_name', nc) order by act, okey) from st where act like 'review%'), '[]'::jsonb),
  'review_how', '옛 번호(old_id)만 — 이름은 원본에서 이 번호로 찾아 확인한 뒤, review_year 는 --years 파일에 학년도를 넣고 review_match·review_center 는 W-HUB [학생]에서 정리한 뒤 다시 미리 보기'
) as plan`;

const report = String.raw`select jsonb_build_object(
  'students', (select jsonb_object_agg(act, n) from (select act, count(*) as n from _st group by 1) q),
  'students_new', (select count(*) from people.students where created_by = '${BY}'),
  'tracks_new', (select count(*) from people.student_tracks where created_by = '${BY}'),
  'files', (select count(*) from admission.record_files where legacy_key like '${REF.file}%'),
  'diags', (select count(*) from admission.diagnoses where legacy_key like '${REF.diag}%'),
  'exemplar_files', (select count(*) from admission.exemplar_files where legacy_key like '${REF.xfile}%'),
  'exemplars', (select count(*) from admission.exemplars where legacy_key like '${REF.ex}%'),
  'prompts', (select coalesce(jsonb_object_agg(key, act), '{}') from _pk),
  'scoring', (select coalesce(min(act), 'none') from _sc),
  'scoring_value', (select v from _sc where act = 'new'),
  'review', (select count(*) from _st where act like 'review%'))`;

/** 되돌리기: 이 프로그램이 넣은 줄만(옛 번호 열쇠·'${BY}' 표시). 그 뒤 사람이 고친 줄·사람이 이어 쓴 줄은 남기고 '사람이 고쳐서 남김' 개수로 알린다. */
export const UNDO = String.raw`
-- 진단: 옮긴 것은 모두(고칠 수 없는 기록). 파일: 숨기지 않았고, 옮긴 것이 아닌 진단이 가리키지 않을 때만
create temp table _ud on commit drop as select id from admission.diagnoses where legacy_key like '${REF.diag}%';
delete from admission.diagnoses where id in (select id from _ud);
create temp table _uf on commit drop as select r.id, (r.status = 'active' and not exists (select 1 from admission.diagnoses g where g.record_file_id = r.id)) as clean
  from admission.record_files r where r.legacy_key like '${REF.file}%';
delete from admission.record_files where id in (select id from _uf where clean);
-- 사례: 고친 적 없는 것(ver 1). 사례 원본: 숨기지 않았고, 남은 사례가 가리키지 않을 때만
create temp table _ue on commit drop as select e.id, (e.ver = 1) as clean from admission.exemplars e where e.legacy_key like '${REF.ex}%';
delete from admission.exemplars where id in (select id from _ue where clean);
create temp table _ux on commit drop as select f.id, (f.status = 'active' and not exists (select 1 from admission.exemplars e where e.file_id = f.id)) as clean
  from admission.exemplar_files f where f.legacy_key like '${REF.xfile}%';
delete from admission.exemplar_files where id in (select id from _ux where clean);
-- 지시문: 그 키에 사람이 그 뒤 새 판을 넣지 않았을 때만
create temp table _up on commit drop as select p.id, not exists (select 1 from ai.prompts q where q.workspace_id = p.workspace_id and q.area = p.area and q.key = p.key
  and q.created_by <> '${BY}') as clean from ai.prompts p where p.created_by = '${BY}';
delete from ai.prompts where id in (select id from _up where clean);
-- 목표 점수·구간: 넣은 값 그대로일 때만(마지막 옮기기 기록의 값과 비교)
create temp table _us0 on commit drop as select (select detail->'report'->'scoring_value' from core.migration_runs where detail->>'job' = 'record' and result = 'ok'
  and jsonb_typeof(detail->'report'->'scoring_value') = 'object' order by id desc limit 1) as v;
select count(*) into v_n from core.settings s, _us0 u where s.key = 'admission_scoring' and u.v is not null and s.value = u.v;
delete from core.settings s using _us0 u where s.key = 'admission_scoring' and u.v is not null and s.value = u.v;
-- 입시 칸·등록 줄: 옮기기가 만들고 아무도 고치지 않았을 때(ver 1, 고친 사람 = 옮기기)만. 등록 줄은 다른 표가 가리키지 않을 때만
create temp table _upr on commit drop as select p.track_id, (p.ver = 1 and p.updated_by = '${BY}') as clean from admission.profiles p where p.created_by = '${BY}';
delete from admission.profiles where track_id in (select track_id from _upr where clean);
create temp table _ut on commit drop as select t.id from people.student_tracks t where t.created_by = '${BY}' and t.ver = 1 and t.updated_by = '${BY}';
select count(*) into v_m from people.student_tracks where created_by = '${BY}';
for v_rec in select c.conrelid::regclass::text as tbl, a.attname as col
             from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
             where c.contype = 'f' and c.confrelid = 'people.student_tracks'::regclass and cardinality(c.conkey) = 1 loop
  execute format('delete from _ut u where exists (select 1 from %s x where x.%I = u.id)', v_rec.tbl, v_rec.col);
end loop;
delete from people.student_tracks where id in (select id from _ut);
-- 별칭: 남은 옮긴 줄이 없는 학생의 'record' 별칭. 학생: 옮기기가 만들고 고친 적 없고 어떤 표도 가리키지 않을 때만
delete from people.student_aliases al where al.source = 'record'
  and not exists (select 1 from admission.record_files r where r.student_id = al.student_id and r.legacy_key like '${REF.file}%')
  and not exists (select 1 from people.student_tracks t where t.student_id = al.student_id and t.created_by = '${BY}');
create temp table _ust on commit drop as select p.id from people.students p where p.workspace_id = '${WS}' and p.created_by = '${BY}' and p.ver = 1;
for v_rec in select c.conrelid::regclass::text as tbl, a.attname as col
             from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
             where c.contype = 'f' and c.confrelid = 'people.students'::regclass and cardinality(c.conkey) = 1 loop
  execute format('delete from _ust u where exists (select 1 from %s x where x.%I = u.id)', v_rec.tbl, v_rec.col);
end loop;
delete from people.students where id in (select id from _ust);
insert into _undo select jsonb_build_object(
  'diags_removed', (select count(*) from _ud),
  'files_removed', (select count(*) from _uf where clean), 'files_kept_by_people', (select count(*) from _uf where not clean),
  'exemplars_removed', (select count(*) from _ue where clean), 'exemplars_kept_by_people', (select count(*) from _ue where not clean),
  'exemplar_files_removed', (select count(*) from _ux where clean), 'exemplar_files_kept', (select count(*) from _ux where not clean),
  'prompts_removed', (select count(*) from _up where clean), 'prompts_kept_by_people', (select count(*) from _up where not clean),
  'scoring_removed', v_n,
  'profiles_removed', (select count(*) from _upr where clean), 'profiles_kept_by_people', (select count(*) from _upr where not clean),
  'tracks_removed', (select count(*) from _ut), 'tracks_kept', v_m - (select count(*) from _ut),
  'students_removed', (select count(*) from _ust), 'students_kept', (select count(*) from people.students where created_by = '${BY}'));`;

const job: Job = {
  id: "record",
  source: "School Record · 생기부분석(students·record_files·analyses·exemplar_files·exemplars·prompt_templates·app_settings)",
  target: "people.students/aliases/tracks · admission.profiles/record_files/diagnoses/exemplar_files/exemplars · ai.prompts · core.settings",
  extract,
  load,
  plpgsql: true,
  checkTarget,
  plan,
  report,
  undo: UNDO,
  liveConfirm: LIVE_OK,
};
export default job;
