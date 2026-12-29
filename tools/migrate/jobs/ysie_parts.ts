// 외고·국제고 옮기기(7-C) — 넣기·미리 보기·대조가 함께 쓰는 SQL 조각(쓰지 않는 SELECT). 과학고(jobs/sci.ts)와 같은 틀·같은 공통 규칙(admission_common.ts).
//   과학고와 다른 곳: 작업공간 B · 등록 줄 track 'foreign' · 별칭 source 'ysie' · 옛 링크 9~15자(ysie_derive YSIE_LINK_RE) · 입시 칸은 담당 선생님 한 칸(teacher_name)과
//   학급(class_group) — 과학 담당 두 칸·영재학교 칸·6-7(생기부분석)이 만든 빈 칸 채우기는 없음(작업공간 B 에는 생기부분석 옮기기가 없음).
import { CLS, matchSql, MD, ROWS, STATE } from "./admission_common.ts";
import { PURGED } from "../purged.ts";
import { CENTER_ELSE } from "./ysie_center.ts";
import { BY, L_AI, L_ANN, L_FB, L_IVN, L_PS, PROMPT_MAP, REF, SET_KEYS, SRC, WS_B } from "./ysie_src.ts";
import { OLD_MAT_BUCKET } from "./ysie_derive.ts";

export const IN_ACTS = "('new', 'link', 'link_alias')";
/** 옮길 학년도(없으면 null = 모두, 미리 보기만) */
export const SY = String.raw`(select array(select jsonb_array_elements_text(d->'opts'->'school_years')::int) from _in where d->'opts' ? 'school_years')`;
/** 학년도 yr(정수 식)가 옮길 범위 안인가 */
export const IN_RANGE = (yr: string) => String.raw`(${SY} is null or (${yr}) = any (coalesce(${SY}, array[]::int[])))`;
/** 학생 맞추기(공통, 작업공간 B — 옛 센터 글자가 비었으면 하나뿐인 센터) + 범위 밖(skip_range) + 이름 모양(review_name) + 칸 길이(review_long). 사람이 정한 답(--decide)은 이 작업만 받는다 */
export const MATCH = String.raw`select okey, x, case when yr is not null and not ${IN_RANGE("yr")} then 'skip_range'
    when act in ${IN_ACTS} and (x->>'name' = '' or length(x->>'name') > 40) then 'review_name'
    when act in ${IN_ACTS} and jsonb_array_length(coalesce(x->'long_fields', '[]')) > 0 then 'review_long' else act end as act, sid, cen, yr, nc, on_, how
  from (${matchSql({ source: SRC, aliasKey: String.raw`'id:' || (x->>'id')`, year: String.raw`(substring(x->>'year_raw' from '20[0-9]{2}'))::int`, ws: WS_B, cenEmptyOnly: true, cenElse: CENTER_ELSE, decide: true })}) m0`;
/** 옛 학생 링크 값(링크·번호) → 옛 학생 번호. 두 학생에 걸리면 n > 1(목록) */
export const LK = String.raw`select v, min(okey) as okey, count(distinct okey) as n from (
  select x->>'link' as v, x->>'id' as okey from ${ROWS("student")} s where x->>'link' <> '' union all select x->>'id', x->>'id' from ${ROWS("student")} s2) q group by v`;
export function ROWS_ANY(ts: string[]) {
  return String.raw`(select x from _rows where t in ('${ts.join("','")}'))`;
}
/** RES 안의 맨 x 는 원본 줄(r.x) — _st 에도 x 가 있어 이름이 겹치지 않게 */
const qualify = (q: string) => q.replace(/(?<![.w])x->/g, "r.x->");
/** 모의면접 날짜 줄 d 를 넣을 수 있는가(모양 맞음·범위 안) */
export const DAY_OK = (d: string) => String.raw`(${d}.x->>'bad' is null and ${IN_RANGE(`(${d}.x->>'yr')::int`)})`;

/**
 * 학생이 있는 줄마다 결과(t·id·okey·oc): in = 넣음, 그 밖 = 넣지 않은 까닭(과학고 RES 와 같은 규칙 + 공통과제 답·모의면접 칸).
 * 피드백은 (학생·학년도·학교·문항), 예상질문은 (학생·학년도)마다 W-HUB 에 한 줄뿐이라 가장 늦은 한 줄만 in, 나머지는 dup.
 */
export const RES = (st: string, lk: string) => String.raw`select t, id, okey, case when oc = 'in' and g is not null and rn > 1 then 'dup' else oc end as oc
  from (select z.*, row_number() over (partition by t, oc = 'in', g order by at desc nulls last, pid desc) as rn from (${RES0(st, lk)}) z) z2`;
const RES0 = (st: string, lk: string) => qualify(String.raw`
select x->>'t' as t, x->>'id' as id, k.okey,
  case when x->>'t' = 'fb' then jsonb_build_array(coalesce(s.sid::text, k.okey), s.yr, x->>'v', x->>'q')::text
    when x->>'t' = 'iq' then jsonb_build_array(coalesce(s.sid::text, k.okey), s.yr)::text
    when x->>'t' = 'asga' then jsonb_build_array(coalesce(s.sid::text, k.okey), s.yr)::text end as g,
  (x->>'at')::timestamptz as at, case when x->>'id' ~ '^[0-9]{1,19}$' then lpad(x->>'id', 20, '0') else x->>'id' end collate "C" as pid,
  case when x->>'t' = 'mis' and x->>'bad' is not null then x->>'bad'
    when x->>'t' = 'mis' and not exists (select 1 from ${ROWS_ANY(["mid"])} d where d.x->>'id' = r.x->>'day_id' and ${DAY_OK("d")}) then 'no_day'
    when k.okey is null then 'orphan' when s.act not in ${IN_ACTS} then s.act
    when x->>'t' = 'ps' then case when x->>'q' = '' or length(x->>'q') > 40 then 'bad_label' when length(x->>'v') > 60 then 'bad_school' when x->>'at' is null then 'no_time'
      when x->>'writer' not in ('', '학생', '선생님') then 'bad_writer' when length(x->>'content') > 100000 then 'too_long' else 'in' end
    when x->>'t' = 'fb' then case when x->>'q' = '' or length(x->>'q') > 40 then 'bad_label' when length(x->>'v') > 60 then 'bad_school' when x->>'at' is null then 'no_time'
      when length(x->>'feedback') > 20000 then 'too_long' else 'in' end
    when x->>'t' = 'ai' then case when x->>'kind' is null then 'bad_type' when x->>'label' = '' or length(x->>'label') > 40 then 'bad_label' when length(x->>'school') > 60 then 'bad_school'
      when x->>'at' is null then 'no_time' else 'in' end
    when x->>'t' = 'ann' then case when x->>'q' = '' or length(x->>'q') > 40 then 'bad_label' when length(x->>'v') > 60 then 'bad_school'
      when x->>'color' not in ('red', 'green', 'blue') then 'bad_color' when coalesce(x->>'quote', '') = '' or length(x->>'quote') > 5000 then 'bad_quote'
      when length(x->>'memo') > 2000 then 'too_long' when (x->>'occ') !~ '^[0-9]{1,9}$' or length(x->>'by') > 20 then 'bad_value' else 'in' end
    when x->>'t' = 'ivn' then case when x->>'kind' is null then 'bad_kind' when x->>'title' = '' or length(x->>'title') > 1000 then 'bad_label'
      when x->>'color' not in ('red', 'green', 'blue') then 'bad_color' when coalesce(x->>'quote', '') = '' or length(x->>'quote') > 5000 then 'bad_quote'
      when length(x->>'memo') > 2000 then 'too_long' when (x->>'occ') !~ '^[0-9]{1,9}$' then 'bad_value' else 'in' end
    when x->>'t' = 'iq' then case when length(x->>'ps_base') > 200 then 'too_long' when x->'ps' <> 'null'::jsonb or x->'rec' <> 'null'::jsonb then 'in'
      when (x->>'ps_bad')::boolean or (x->>'rec_bad')::boolean then 'broken' else 'empty' end
    when x->>'t' = 'parsed' then case when x->>'id' = (select p.x->>'id' from ${ROWS_ANY(["parsed"])} p, ${lk} k2 where k2.v = p.x->>'link' and k2.n = 1 and k2.okey = k.okey
      order by (p.x->>'at')::timestamptz desc nulls last, p.x->>'id' collate "C" desc limit 1) then case when ${PURGED(`'${REF.rec}' || k.okey`)} then 'purged' else 'in' end else 'dup' end
    when x->>'t' = 'asga' then case when (x->>'ans_long')::boolean then 'too_long' when x->>'year' is null or (x->>'year')::int <> s.yr then 'year_differs'
      when jsonb_array_length(coalesce(x->'answers', '[]')) = 0 then 'empty' else 'in' end
    else 'in' end as oc
from ${ROWS_ANY(["ps", "fb", "ai", "ann", "ivn", "iq", "parsed", "basis", "asga", "mis"])} r
  left join ${lk} k on k.v = r.x->>'link' and k.n = 1
  left join ${st} s on s.okey = k.okey`);
/** 학생 없는 줄(설정·저장소 파일·공통면접질문·학교 표시·모의면접 날짜·학교·옛 문항 표)의 결과.
 *  옛 생기부 저장소 목록은 참고(ref — 학생 줄이 가리킴), 입학요강 파일은 옛 화면이 보이던 것(맨 위·.pdf·입학요강 낱말)만 in(옛 외고 화면은 입학요강 목록만 — 기출 없음) */
export const RES_FREE = String.raw`
select x->>'t' as t, x->>'id' as id, null::text as okey,
  case when x->>'t' = 'set' then case when x->>'key' not in ('${SET_KEYS.join("','")}') then 'not_moved'
      when (x->>'tie')::boolean then 'dup_tie' when (x->>'dup')::boolean then 'dup_older'
      when x->>'key' = 'schools' then case when jsonb_array_length(coalesce(x->'schools', '[]')) > 0 then 'in' else 'broken' end
      when x->>'key' = 'common_assignments' then case when jsonb_array_length(coalesce(x->'asg', '[]')) > 0 then 'in' when (x->>'asg_bad')::int > 0 then 'broken' else 'empty' end
      when x->>'key' = 'sms_notice' then case when length(coalesce(x->>'value', '')) <= 1000 then 'in' else 'too_long' end
      when x->>'key' in ('${Object.keys(PROMPT_MAP).join("','")}') then case when coalesce(x->>'value', '') <> '' then 'in' else 'empty' end else 'not_moved' end
    when x->>'t' in ('ciq', 'cif', 'mid', 'mss') then case when x->>'bad' is not null then x->>'bad' when not ${IN_RANGE("(x->>'yr')::int")} then 'skip_range' else 'in' end
    when x->>'t' = 'sq' then 'not_moved'
    when x->>'t' = 'obj' and x->>'bucket' = '${OLD_MAT_BUCKET}' then case when (x->>'folder')::boolean then 'in_folder' when not (x->>'pdf')::boolean then 'not_pdf'
      when x->>'kind' is null then 'kind_unknown' when x->>'kind' <> 'guide' then 'not_guide' when length(x->>'dname') > 200 then 'too_long' when ${PURGED(`'${REF.mat}' || (x->>'id')`)} then 'purged' else 'in' end
    else 'ref' end as oc
from ${ROWS_ANY(["set", "obj", "ciq", "cif", "mid", "mss", "sq"])} r`;

/** 입시 칸에 넣을 값(학생마다). st = 학생 맞추기 표(tid 칸 있음). 합불·상태는 W-HUB 값 밖이면 빈 값·'작성전'(목록 value_changed) */
export const PV = (st: string) => String.raw`select okey, tid, (x->>'ref')::boolean as ref, x->>'teacher' as teacher, x->>'cls' as cls,
  case when x->>'r1' in ('', '합', '불', '대기') then x->>'r1' else '' end as r1, case when x->>'r2' in ('', '합', '불', '대기') then x->>'r2' else '' end as r2,
  case when x->>'rf' in ('', '합', '불', '대기') then x->>'rf' else '' end as rf,
  case when x->>'status' in ('작성전', '작성중', '최종제출') then x->>'status' else '작성전' end as st, x->>'smemo' as smemo,
  (x->>'lock')::boolean as lock, x->>'lock_note' as note, case when (x->>'lock')::boolean then (x->>'locked_at')::timestamptz end as locked_at, x->>'target' as target
  from ${st} where act in ${IN_ACTS}`;

/** 따라잡기 줄 열쇠 앞머리(core.migration_rows key, job 'ysie') */
export const CU_KEY = { ps: "ps:", fb: "fb:", ai: "ai:", ann: "ann:", ivn: "ivn:", parsed: "parsed:", basis: "basis:", pf: "pf:", iq: "iq:", ia: "ia:",
  asg: "asg:", asga: "asga:", ciq: "ciq:", cif: "cif:", mid: "mid:", mis: "mis:", mss: "mss:" };
/** 예상질문 종류: [W-HUB kind, 옛 줄 칸, 기준판 칸, 기준판 기본값] — 옛 기준판 칸은 하나(base_version)라 ps_base·rec_base 에 같은 값 */
export const IQ_KINDS = "(values ('ps', 'ps', 'ps_base', '자소서 최신버전'), ('record', 'rec', 'rec_base', '생기부 분석 기준')) k(kind, col, base, dflt)";
/** 채점 결과 견줄 값: 보고서 + 160점 칸(total·tb_string·alert) + 근거 JSON */
export const V_BASIS = (j: string) => String.raw`(${j}->>'id') || ':' || ${MD(`${j}->>'report'`)} || ':' || coalesce((${j}->>'total')::numeric::text, '-') || ':' || coalesce(${j}->>'tb', '')
  || ':' || coalesce(${j}->>'alert', 'false') || ':' || md5(coalesce(${j}->'details', '{}')::text)`;
/** 입시 칸 따라가는 칸: [이름, 옛 값(v = PV 줄), W-HUB 값(p = 입시 칸)]. lock = 잠금·메모·시각 한 묶음, target = 지원학교(첫 줄) */
export const PF_FIELDS: [string, string, string][] = [
  ["is_reference", "v.ref::text", "p.is_reference::text"], ["teacher_name", "v.teacher", "p.teacher_name"], ["class_group", "v.cls", "p.class_group"],
  ["result_1st", "v.r1", "p.result_1st"], ["result_2nd", "v.r2", "p.result_2nd"], ["result_final", "v.rf", "p.result_final"],
  ["essay_status", "v.st", "p.essay_status"], ["student_memo", "v.smemo", "p.student_memo"],
  ["lock", String.raw`v.lock::text || ':' || v.note || ':' || ${"TS_V"}`, String.raw`p.essay_teacher_lock::text || ':' || p.essay_lock_note || ':' || ${"TS_P"}`],
  ["target", "v.target", "coalesce((select tg.school_name from admission.targets tg where tg.track_id = v.tid order by tg.sort, tg.id limit 1), '')"],
];
export const TS_SQL = (c: string) => String.raw`coalesce(to_char(${c} at time zone 'UTC', 'YYYYMMDDHH24MISSUS'), '-')`;

/**
 * 따라잡기 판단(과학고 CU 와 같은 규칙) — 자소서 이력·피드백·AI 결과·첨삭·답 첨삭·생기부 글자·채점 결과·입시 칸(칸마다)·예상질문·학생 답.
 * 지문이 없을 때 '손대지 않은 표시'(base): 입시 칸 = 옮기기가 만들고 아무도 고치지 않음(updated_by·ver 1), 지원학교 = 옮기기가 넣은 줄이 남았거나 줄이 없고 입시 칸을 옮기기만 고침.
 */
export const CU = (st: string, res: string, pv: string) => {
  const src = (t: string) => String.raw`(select r.x, s.okey from ${ROWS(t)} r join ${res} s on s.t = '${t}' and s.id = r.x->>'id' and s.oc = 'in')`;
  const tid = (okey: string) => String.raw`(select st_.tid from ${st} st_ where st_.okey = ${okey})`;
  const row = (t: string, key: string, sfp: string, cls: { has: string; cfp: string; unt?: string; base?: string }, from: string, w = "null::bigint") =>
    String.raw`select '${t}'::text as t, q.x->>'id' as id, q.okey as okey, ${key} as k, null::text as f, ${sfp} as sfp,
    ${CLS({ ...cls, sfp, pfp: STATE(SRC, key) })} as cls, ${w} as w from ${from}`;
  const id = "q.x->>'id'";
  const ps = row("ps", `'${CU_KEY.ps}' || (${id})`, `md5(${L_PS("q.x")})`, {
    has: "e.id is not null", cfp: `md5(${L_PS("(e.j || jsonb_build_object('id', q.x->'id', 'link', q.x->'link'))")})`,
    unt: String.raw`not exists (select 1 from admission.essays h where h.track_id = e.track_id and h.school_name = e.school_name and h.question_label = e.question_label
      and h.legacy_key is null and (h.saved_at, h.id) > (e.saved_at, e.id))`,
  }, String.raw`${src("ps")} q left join (select distinct on (1) split_part(substr(e.legacy_key, ${REF.ps.length + 1}), '@', 1) as lid, e.id, e.track_id, e.school_name,
      e.question_label, e.saved_at, jsonb_build_object('q', e.question_label, 'v', e.school_name, 'content', e.content, 'at', to_jsonb(e.saved_at), 'writer', e.writer) as j
    from admission.essays e where e.legacy_key like '${REF.ps}%' order by 1, e.id desc) e on e.lid = q.x->>'id'`);
  const fb = row("fb", `'${CU_KEY.fb}' || (${id})`, `md5(${L_FB("q.x")})`, {
    has: "e.id is not null", unt: `e.updated_by = '${BY}'`,
    cfp: `md5(${L_FB("jsonb_build_object('id', q.x->'id', 'q', e.question_label, 'v', e.school_name, 'feedback', e.feedback, 'at', to_jsonb(e.updated_at))")})`,
  }, `${src("fb")} q left join admission.essay_feedback e on e.track_id = ${tid("q.okey")} and e.school_name = q.x->>'v' and e.question_label = q.x->>'q'`, "e.id");
  const ai = row("ai", `'${CU_KEY.ai}' || (${id})`, `md5(${L_AI("q.x")})`, {
    has: "e.id is not null",
    cfp: `md5(${L_AI("jsonb_build_object('id', q.x->'id', 'kind', e.kind, 'school', e.school_name, 'label', e.question_label, 'body', e.body, 'at', to_jsonb(e.created_at))")})`,
  }, `${src("ai")} q left join admission.ai_results e on e.legacy_key = '${REF.ai}' || (q.x->>'id')`);
  const ann = row("ann", `'${CU_KEY.ann}' || (${id})`, `md5(${L_ANN("q.x")})`, {
    has: "e.id is not null", unt: "e.updated_at = e.created_at",
    cfp: `md5(${L_ANN("jsonb_build_object('id', q.x->'id', 'q', e.question_label, 'v', e.school_name, 'quote', e.quote, 'occ', e.occurrence::text, 'color', e.color, 'memo', e.memo)")})`,
  }, `${src("ann")} q left join admission.annotations e on e.legacy_key = '${REF.ann}' || (q.x->>'id')`);
  const ivn = row("ivn", `'${CU_KEY.ivn}' || (${id})`, `md5(${L_IVN("q.x")})`, {
    has: "e.id is not null", unt: `e.updated_by = '${BY}'`,
    cfp: `md5(${L_IVN("jsonb_build_object('id', q.x->'id', 'kind', e.kind, 'title', e.question_title, 'quote', e.quote, 'occ', e.occurrence::text, 'color', e.color, 'memo', e.memo)")})`,
  }, `${src("ivn")} q left join admission.interview_annotations e on e.legacy_key = '${REF.ivn}' || (q.x->>'id')`);
  const parsed = row("parsed", `'${CU_KEY.parsed}' || q.okey`, `md5(${MD("q.x->>'content'")})`, {
    has: "e.id is not null", unt: "e.sha256 = '' and e.status = 'active' and (q.x->>'content' is not null or e.storage_path is not null)", cfp: `md5(${MD("e.parsed_text")})`,
  }, `${src("parsed")} q left join admission.record_files e on e.legacy_key = '${REF.rec}' || q.okey`);
  const bsrc = "jsonb_build_object('id', q.x->'id', 'report', q.x->'report', 'total', q.x->'total', 'tb', q.x->'tb_string', 'alert', q.x->'alert', 'details', coalesce(q.x->'details', '{}'))";
  const basis = row("basis", `'${CU_KEY.basis}' || (${id})`, `md5(${V_BASIS(bsrc)})`, {
    has: "e.id is not null", unt: "e.advice_json is null and e.status = 'active'",
    cfp: `md5(${V_BASIS("jsonb_build_object('id', q.x->'id', 'report', e.report_md, 'total', e.total, 'tb', e.tb_string, 'alert', e.alert, 'details', e.extracted_json)")})`,
  }, `${src("basis")} q left join admission.diagnoses e on e.legacy_key = '${REF.basis}' || (q.x->>'id')`);
  const vals = PF_FIELDS.map(([n, s, c]) => `('${n}', ${s.replace("TS_V", TS_SQL("v.locked_at"))}, ${c.replace("TS_P", TS_SQL("p.essay_locked_at"))})`).join(",\n      ");
  const pkey = `'${CU_KEY.pf}' || v.okey || ':' || f.n`;
  const pf = String.raw`select 'pf'::text as t, v.okey as id, v.okey, ${pkey} as k, f.n as f, md5(f.s) as sfp, ${CLS({
    has: "p.track_id is not null", sfp: "md5(f.s)", cfp: "md5(f.c)", pfp: STATE(SRC, pkey),
    unt: `f.n <> 'target' or not exists (select 1 from admission.targets tg where tg.track_id = v.tid and tg.created_by <> '${BY}')`,
    base: String.raw`case when f.n = 'target' then (exists (select 1 from admission.targets tg where tg.track_id = v.tid and tg.created_by = '${BY}')
        or (not exists (select 1 from admission.targets tg where tg.track_id = v.tid) and p.updated_by = '${BY}'))
      else p.updated_by = '${BY}' and p.ver = 1 end`,
  })} as cls, v.tid as w
    from ${pv} v left join admission.profiles p on p.track_id = v.tid, lateral (values ${vals}) f(n, s, c)`;
  const ikey = `'${CU_KEY.iq}' || q.okey || ':' || k.kind`;
  const isfp = "md5((q.x->k.col)::text || ':' || coalesce(nullif(q.x->>k.base, ''), k.dflt))";
  const iq = String.raw`select 'iq'::text as t, q.x->>'id' as id, q.okey, ${ikey} as k, k.kind as f, ${isfp} as sfp,
    ${CLS({ has: "i.id is not null", sfp: isfp, cfp: "md5(i.questions_json::text || ':' || i.base_version)", pfp: STATE(SRC, ikey), unt: `i.created_by = '${BY}'` })} as cls,
    ${tid("q.okey")} as w
    from ${src("iq")} q cross join ${IQ_KINDS} left join admission.interviews i on i.track_id = ${tid("q.okey")} and i.kind = k.kind
    where q.x->k.col <> 'null'::jsonb`;
  const akey = `'${CU_KEY.ia}' || q.okey || ':' || (a->>'kind') || ':' || md5(a->>'title')`;
  const ia = String.raw`select 'ia'::text as t, q.x->>'id' as id, q.okey, ${akey} as k, a->>'kind' as f, md5(a->>'answer') as sfp,
    case when i.id is not null and i.created_by <> '${BY}' then 'conflict' else ${CLS({ has: "w.id is not null", sfp: "md5(a->>'answer')", cfp: "md5(w.answer)",
      pfp: STATE(SRC, akey), unt: `w.updated_at = i.created_at and i.created_by = '${BY}'` })} end as cls, ${tid("q.okey")} as w
    from ${src("iq")} q cross join jsonb_array_elements(coalesce(q.x->'answers', '[]')) a
      left join admission.interviews i on i.track_id = ${tid("q.okey")} and i.kind = a->>'kind'
      left join admission.interview_answers w on w.track_id = i.track_id and w.kind = i.kind and w.question_title = a->>'title'`;
  return [ps, fb, ai, ann, ivn, parsed, basis, pf, iq, ia].join("\nunion all\n");
};
