// 외고·국제고 옮기기(7-C) — 0023 새 표 7개(외고만): 공통과제·공통과제 답·공통면접질문·학교 표시·모의면접 날짜·칸·학교.
//   열쇠: 공통과제 'ysie.asg:<학년도>:<이름>' · 답 'ysie.asga:<옛 번호>:<과제 이름>' · 공통면접질문 'ysie.ciq:<옛 번호>' · 모의면접 날짜 'ysie.mid:<옛 번호>' · 칸 'ysie.mis:<옛 번호>'.
//   학교 표시(common_interview_flags)·모의면접 학교(mock_interview_schools)는 열쇠 칸이 없어 자연 열쇠(작업공간·학년도·학교)로 찾고, 따라잡기 지문 표(0018 wid)에 줄 번호를 둔다.
//   손대지 않은 줄 = 고친 사람(updated_by, 공통면접질문은 만든 사람)이 옮기기. 화면에서 고치면 그 계정으로 바뀌어 따라잡기는 덮지 않고(부딪힘) 되돌리기는 지우지 않는다.
//   모의면접 칸: 옛 student_link → 'ysie' 별칭으로 옮긴 학생. 날짜는 'ysie.mid:<옛 날짜 번호>'. 같은 (날짜·시각·면접관) 칸이 W-HUB 에 이미 있으면 넣지 않고 목록(exists).
//   되돌리기 순서(문서 p7c 5-3): 칸 → (사람이 넣은 칸이 남지 않은) 날짜 → 학생. 날짜를 먼저 지우면 사람이 넣은 칸까지 함께 지워진다(on delete cascade).
import { CLS, ROWS, STATE } from "./admission_common.ts";
import { BY, L_CIQ, L_FLAG, L_MID, L_MIS, REF, SRC, WS_B } from "./ysie_src.ts";
import { CU_KEY } from "./ysie_parts.ts";

/** 공통과제 설정 줄(넣는 줄)의 과제 하나하나: r.x(설정 줄)·a(과제) */
const ASG = (res: string) => String.raw`(select r.x, a from ${ROWS("set")} r join ${res} s on s.t = 'set' and s.id = r.x->>'id' and s.oc = 'in', jsonb_array_elements(coalesce(r.x->'asg', '[]')) a
  where r.x->>'key' = 'common_assignments')`;
const SRC_ROWS = (t: string, res: string) => String.raw`(select r.x, s.okey from ${ROWS(t)} r join ${res} s on s.t = '${t}' and s.id = r.x->>'id' and s.oc = 'in')`;
/** W-HUB 날짜 줄 e → 원본 지문 줄 모양 */
export const J_MID = (e: string, id: string) => String.raw`jsonb_build_object('id', ${id}, 'yr', ${e}.school_year::text, 'day_date', ${e}.day_date::text, 'category', ${e}.category,
  'start_time', ${e}.start_time, 'end_time', ${e}.end_time, 'slot_minutes', ${e}.slot_minutes::text, 'breaks', to_jsonb(${e}.breaks), 'interviewers', to_jsonb(${e}.interviewers))`;
/** W-HUB 칸 줄 e → 원본 지문 줄 모양(날짜는 옛 날짜 번호, 학생은 그 학생의 'ysie' 별칭이 옛 링크와 같을 때 옛 링크) */
export const J_MIS = (e: string, id: string, link: string) => String.raw`jsonb_build_object('id', ${id},
  'day_id', (select substr(d.legacy_key, ${REF.mid.length + 1}) from admission.mock_interview_days d where d.id = ${e}.day_id),
  'slot_time', ${e}.slot_time, 'interviewer', ${e}.interviewer, 'round', ${e}.round::text,
  'link', case when exists (select 1 from people.student_aliases a where a.source = '${SRC}' and a.source_key = ${link} and a.student_id = ${e}.student_id) then ${link} else '?' end)`;
export const J_CIQ = (e: string, id: string) => String.raw`jsonb_build_object('id', ${id}, 'yr', ${e}.school_year::text, 'school', ${e}.school_name, 'sort', ${e}.sort_order::text,
  'question', ${e}.question)`;
/** 학교 표시·모의면접 학교: 자연 열쇠로 찾는 W-HUB 줄 */
export const FLAG_JOIN = (tbl: string, q: string) => String.raw`admission.${tbl} e on e.workspace_id = '${WS_B}' and e.school_year = (${q}.x->>'yr')::int and e.school_name = ${q}.x->>'school'`;

/** 따라잡기 판단(새 표). 열은 ysie_parts CU 와 같음 */
export const CU_X = (st: string, res: string) => {
  const sid = (okey: string) => String.raw`(select st_.sid from ${st} st_ where st_.okey = ${okey})`;
  const tid = (okey: string) => String.raw`(select st_.tid from ${st} st_ where st_.okey = ${okey})`;
  const row = (t: string, idc: string, okey: string, key: string, sfp: string, cls: { has: string; cfp: string; unt?: string; base?: string }, from: string, w: string, f = "null::text") =>
    String.raw`select '${t}'::text as t, ${idc} as id, ${okey} as okey, ${key} as k, ${f} as f, ${sfp} as sfp, ${CLS({ ...cls, sfp, pfp: STATE(SRC, key) })} as cls, ${w} as w from ${from}`;
  const asg = row("asg", "(q.a->>'year') || ':' || (q.a->>'label')", "null::text", `'${CU_KEY.asg}' || (q.a->>'year') || ':' || md5(q.a->>'label')`,
    "md5((q.a->>'content') || ':' || (q.a->>'sort'))", { has: "e.id is not null", cfp: "md5(e.content || ':' || e.sort::text)", unt: `e.updated_by = '${BY}'`,
      base: `e.legacy_key is not null and e.ver = 1` },
    `${ASG(res)} q left join admission.assignments e on e.workspace_id = '${WS_B}' and e.school_year = (q.a->>'year')::int and e.label = q.a->>'label'`, "e.id");
  const asga = row("asga", "q.x->>'id'", "q.okey", `'${CU_KEY.asga}' || (q.x->>'id') || ':' || md5(a->>'label')`, "md5(a->>'answer')",
    { has: "w.id is not null", cfp: "md5(w.answer)", unt: `w.updated_by = '${BY}'`, base: "w.legacy_key is not null and w.ver = 1" },
    `${SRC_ROWS("asga", res)} q cross join jsonb_array_elements(coalesce(q.x->'answers', '[]')) a
      left join admission.assignment_answers w on w.track_id = ${tid("q.okey")} and w.label = a->>'label'`, "w.id", "a->>'label'");
  const ciq = row("ciq", "q.x->>'id'", "null::text", `'${CU_KEY.ciq}' || (q.x->>'id')`, `md5(${L_CIQ("q.x")})`,
    { has: "e.id is not null", cfp: `md5(${L_CIQ(J_CIQ("e", "q.x->>'id'"))})`, unt: `e.created_by = '${BY}'` },
    `${SRC_ROWS("ciq", res)} q left join admission.common_interview_questions e on e.legacy_key = '${REF.ciq}' || (q.x->>'id')`, "e.id");
  const cif = row("cif", "q.x->>'id'", "null::text", `'${CU_KEY.cif}' || (q.x->>'id')`, `md5(${L_FLAG("q.x")})`,
    { has: "e.id is not null", cfp: `md5(${L_FLAG("jsonb_build_object('id', q.x->>'id', 'val', e.exclude_common::text)")})`, unt: `e.updated_by = '${BY}'`, base: "e.ver = 1" },
    `${SRC_ROWS("cif", res)} q left join ${FLAG_JOIN("common_interview_flags", "q")}`, "e.id");
  const mid = row("mid", "q.x->>'id'", "null::text", `'${CU_KEY.mid}' || (q.x->>'id')`, `md5(${L_MID("q.x")})`,
    { has: "e.id is not null", cfp: `md5(${L_MID(J_MID("e", "q.x->>'id'"))})`, unt: `e.updated_by = '${BY}'` },
    `${SRC_ROWS("mid", res)} q left join admission.mock_interview_days e on e.legacy_key = '${REF.mid}' || (q.x->>'id')`, "e.id");
  const mis = row("mis", "q.x->>'id'", "q.okey", `'${CU_KEY.mis}' || (q.x->>'id')`, `md5(${L_MIS("q.x")})`,
    { has: "e.id is not null", cfp: `md5(${L_MIS(J_MIS("e", "q.x->>'id'", "q.x->>'link'"))})`, unt: `e.updated_by = '${BY}' and e.student_id = ${sid("q.okey")}` },
    `${SRC_ROWS("mis", res)} q left join admission.mock_interview_slots e on e.legacy_key = '${REF.mis}' || (q.x->>'id')`, "e.id");
  const mss = row("mss", "q.x->>'id'", "null::text", `'${CU_KEY.mss}' || (q.x->>'id')`, `md5(${L_FLAG("q.x")})`,
    { has: "e.id is not null", cfp: `md5(${L_FLAG("jsonb_build_object('id', q.x->>'id', 'val', e.actual_date)")})`, unt: `e.updated_by = '${BY}'`, base: "e.ver = 1" },
    `${SRC_ROWS("mss", res)} q left join ${FLAG_JOIN("mock_interview_schools", "q")}`, "e.id");
  return [asg, asga, ciq, cif, mid, mis, mss].join("\nunion all\n");
};

/** 넣기(새 표) — _cu·_res·_st 가 만들어진 뒤. 넣음은 없을 때만, 고침은 손대지 않은 줄만(ver 올림 — 열어 둔 화면의 옛 ver 저장을 막음) */
export const LOAD_X = (TID: (o: string) => string, SID: (o: string) => string) => String.raw`
-- 공통과제(작업공간 B × 학년도 × 과제 이름)
insert into admission.assignments (workspace_id, school_year, label, content, sort, created_by, updated_by, legacy_key)
  select '${WS_B}', (q.a->>'year')::int, q.a->>'label', q.a->>'content', (q.a->>'sort')::int, '${BY}', '${BY}', '${REF.asg}' || (q.a->>'year') || ':' || (q.a->>'label')
  from ${ASG("_res")} q join _cu c on c.t = 'asg' and c.id = (q.a->>'year') || ':' || (q.a->>'label') and c.cls = 'add' order by 2, 5 on conflict do nothing;
update admission.assignments e set content = q.a->>'content', sort = (q.a->>'sort')::int, ver = e.ver + 1, updated_at = now()
  from ${ASG("_res")} q join _cu c on c.t = 'asg' and c.id = (q.a->>'year') || ':' || (q.a->>'label') and c.cls = 'fix' where e.id = c.w and e.updated_by = '${BY}';
-- 공통과제 학생 답(그 학생의 그 해 등록 줄 × 과제 이름)
insert into admission.assignment_answers (track_id, label, answer, updated_by, updated_at, legacy_key)
  select ${TID("q.okey")}, a->>'label', a->>'answer', '${BY}', coalesce((q.x->>'at')::timestamptz, now()), '${REF.asga}' || (q.x->>'id') || ':' || (a->>'label')
  from ${SRC_ROWS("asga", "_res")} q cross join jsonb_array_elements(q.x->'answers') with ordinality aa(a, an)
    join _cu c on c.t = 'asga' and c.id = q.x->>'id' and c.f = a->>'label' and c.cls = 'add' order by q.okey, aa.an on conflict do nothing;
update admission.assignment_answers w set answer = a->>'answer', ver = w.ver + 1, updated_at = coalesce((q.x->>'at')::timestamptz, now())
  from ${SRC_ROWS("asga", "_res")} q cross join jsonb_array_elements(q.x->'answers') a, _cu c
  where c.t = 'asga' and c.id = q.x->>'id' and c.f = a->>'label' and c.cls = 'fix' and w.id = c.w and w.updated_by = '${BY}';
-- 공통면접질문 · 학교별 '전체 공통 빼기' 표시
insert into admission.common_interview_questions (workspace_id, school_year, school_name, sort_order, question, created_by, created_at, legacy_key)
  select '${WS_B}', (q.x->>'yr')::int, q.x->>'school', (q.x->>'sort')::int, q.x->>'question', '${BY}', coalesce((q.x->>'at')::timestamptz, now()), '${REF.ciq}' || (q.x->>'id')
  from ${SRC_ROWS("ciq", "_res")} q join _cu c on c.t = 'ciq' and c.id = q.x->>'id' and c.cls = 'add' order by (q.x->>'at')::timestamptz, q.x->>'id' collate "C" on conflict do nothing;
update admission.common_interview_questions e set school_year = (q.x->>'yr')::int, school_name = q.x->>'school', sort_order = (q.x->>'sort')::int, question = q.x->>'question'
  from ${SRC_ROWS("ciq", "_res")} q join _cu c on c.t = 'ciq' and c.id = q.x->>'id' and c.cls = 'fix' where e.id = c.w and e.created_by = '${BY}';
insert into admission.common_interview_flags (workspace_id, school_year, school_name, exclude_common, updated_by, updated_at)
  select '${WS_B}', (q.x->>'yr')::int, q.x->>'school', (q.x->>'val')::boolean, '${BY}', coalesce((q.x->>'at')::timestamptz, now())
  from ${SRC_ROWS("cif", "_res")} q join _cu c on c.t = 'cif' and c.id = q.x->>'id' and c.cls = 'add' order by 2, 3 on conflict do nothing;
update admission.common_interview_flags e set exclude_common = (q.x->>'val')::boolean, ver = e.ver + 1, updated_at = now()
  from ${SRC_ROWS("cif", "_res")} q join _cu c on c.t = 'cif' and c.id = q.x->>'id' and c.cls = 'fix' where e.id = c.w and e.updated_by = '${BY}';
-- 모의면접 날짜 → 칸(날짜를 먼저) · 학교별 실제 면접일
insert into admission.mock_interview_days (workspace_id, school_year, day_date, category, start_time, end_time, slot_minutes, breaks, interviewers, created_by, updated_by,
    created_at, updated_at, legacy_key)
  select '${WS_B}', (q.x->>'yr')::int, (q.x->>'day_date')::date, q.x->>'category', q.x->>'start_time', q.x->>'end_time', (q.x->>'slot_minutes')::int,
    array(select jsonb_array_elements_text(q.x->'breaks')), array(select jsonb_array_elements_text(q.x->'interviewers')), '${BY}', '${BY}',
    coalesce((q.x->>'at')::timestamptz, now()), coalesce((q.x->>'upd')::timestamptz, (q.x->>'at')::timestamptz, now()), '${REF.mid}' || (q.x->>'id')
  from ${SRC_ROWS("mid", "_res")} q join _cu c on c.t = 'mid' and c.id = q.x->>'id' and c.cls = 'add' order by (q.x->>'day_date'), q.x->>'id' collate "C" on conflict do nothing;
update admission.mock_interview_days e set school_year = (q.x->>'yr')::int, day_date = (q.x->>'day_date')::date, category = q.x->>'category', start_time = q.x->>'start_time',
    end_time = q.x->>'end_time', slot_minutes = (q.x->>'slot_minutes')::int, breaks = array(select jsonb_array_elements_text(q.x->'breaks')),
    interviewers = array(select jsonb_array_elements_text(q.x->'interviewers')), ver = e.ver + 1, updated_at = now()
  from ${SRC_ROWS("mid", "_res")} q join _cu c on c.t = 'mid' and c.id = q.x->>'id' and c.cls = 'fix' where e.id = c.w and e.updated_by = '${BY}';
-- 칸 고침(날짜 옮김 포함): 한 줄씩(앞 줄이 옮겨 비운 자리를 뒤 줄이 쓸 수 있게). 옮겨 갈 (날짜·시각·면접관) 자리가 차 있거나 날짜가 없으면 고치지 않고
--   부딪힘으로(두 학생 시각 맞교환 포함 — 덮지 않음, 지문을 적지 않아 다음에 다시 판단). 대조는 원본 값으로 센다
for v_rec in select e.id as wid, d.id as did, q.x from ${SRC_ROWS("mis", "_res")} q join _cu c on c.t = 'mis' and c.id = q.x->>'id' and c.cls = 'fix'
    join admission.mock_interview_slots e on e.id = c.w and e.updated_by = '${BY}' join admission.mock_interview_days d on d.legacy_key = '${REF.mid}' || (q.x->>'day_id')
    order by q.x->>'id' collate "C" loop
  update admission.mock_interview_slots e set day_id = v_rec.did, slot_time = v_rec.x->>'slot_time', interviewer = v_rec.x->>'interviewer', round = (v_rec.x->>'round')::int,
      ver = e.ver + 1, updated_at = now()
    where e.id = v_rec.wid and not exists (select 1 from admission.mock_interview_slots o where o.day_id = v_rec.did and o.slot_time = v_rec.x->>'slot_time'
      and o.interviewer = v_rec.x->>'interviewer' and o.id <> v_rec.wid);
end loop;
with nf as (update _cu c set cls = 'conflict' from ${SRC_ROWS("mis", "_res")} q where c.t = 'mis' and c.id = q.x->>'id' and c.cls = 'fix'
    and not exists (select 1 from admission.mock_interview_slots e join admission.mock_interview_days d on d.id = e.day_id where e.id = c.w
      and d.legacy_key = '${REF.mid}' || (q.x->>'day_id') and e.slot_time = q.x->>'slot_time' and e.interviewer = q.x->>'interviewer' and e.round = (q.x->>'round')::int)
    returning c.id)
update _res s set oc = 'conflict' from nf where s.t = 'mis' and s.id = nf.id;
insert into admission.mock_interview_slots (workspace_id, day_id, slot_time, interviewer, student_id, round, created_by, updated_by, created_at, updated_at, legacy_key)
  select '${WS_B}', d.id, q.x->>'slot_time', q.x->>'interviewer', ${SID("q.okey")}, (q.x->>'round')::int, '${BY}', '${BY}',
    coalesce((q.x->>'at')::timestamptz, now()), coalesce((q.x->>'upd')::timestamptz, (q.x->>'at')::timestamptz, now()), '${REF.mis}' || (q.x->>'id')
  from ${SRC_ROWS("mis", "_res")} q join _cu c on c.t = 'mis' and c.id = q.x->>'id' and c.cls = 'add'
    join admission.mock_interview_days d on d.legacy_key = '${REF.mid}' || (q.x->>'day_id') order by d.id, q.x->>'slot_time', q.x->>'id' collate "C" on conflict do nothing;
insert into admission.mock_interview_schools (workspace_id, school_year, school_name, actual_date, updated_by, updated_at)
  select '${WS_B}', (q.x->>'yr')::int, q.x->>'school', q.x->>'actual_date', '${BY}', coalesce((q.x->>'at')::timestamptz, now())
  from ${SRC_ROWS("mss", "_res")} q join _cu c on c.t = 'mss' and c.id = q.x->>'id' and c.cls = 'add' order by 2, 3 on conflict do nothing;
update admission.mock_interview_schools e set actual_date = q.x->>'actual_date', ver = e.ver + 1, updated_at = now()
  from ${SRC_ROWS("mss", "_res")} q join _cu c on c.t = 'mss' and c.id = q.x->>'id' and c.cls = 'fix' where e.id = c.w and e.updated_by = '${BY}';
-- 넣었어야 할 줄이 W-HUB 에 없으면(사람이 먼저 만든 같은 자연 열쇠·같은 칸) 넣지 않은 것으로(목록 exists — 대조는 원본 값으로 셈)
update _res s set oc = 'exists' from _cu c where c.t = s.t and c.id = s.id and c.cls = 'add' and s.oc = 'in' and (
  (s.t = 'mis' and not exists (select 1 from admission.mock_interview_slots e where e.legacy_key = '${REF.mis}' || s.id))
  or (s.t = 'ciq' and not exists (select 1 from admission.common_interview_questions e where e.legacy_key = '${REF.ciq}' || s.id))
  or (s.t = 'mid' and not exists (select 1 from admission.mock_interview_days e where e.legacy_key = '${REF.mid}' || s.id)));
-- 지문 표의 줄 번호(되돌리기·대조용): 새로 넣은 줄
update _cu c set w = e.id from admission.assignments e where c.t = 'asg' and c.w is null and e.workspace_id = '${WS_B}'
  and e.school_year = split_part(c.id, ':', 1)::int and e.label = substr(c.id, position(':' in c.id) + 1) and e.created_by = '${BY}';
update _cu c set w = e.id from admission.assignment_answers e where c.t = 'asga' and c.w is null and e.legacy_key = '${REF.asga}' || c.id || ':' || c.f;
update _cu c set w = e.id from admission.common_interview_questions e where c.t = 'ciq' and c.w is null and e.legacy_key = '${REF.ciq}' || c.id;
update _cu c set w = e.id from admission.mock_interview_days e where c.t = 'mid' and c.w is null and e.legacy_key = '${REF.mid}' || c.id;
update _cu c set w = e.id from admission.mock_interview_slots e where c.t = 'mis' and c.w is null and e.legacy_key = '${REF.mis}' || c.id;
update _cu c set w = e.id from ${ROWS("cif")} q join ${FLAG_JOIN("common_interview_flags", "q")} where c.t = 'cif' and c.w is null and c.id = q.x->>'id' and e.updated_by = '${BY}';
update _cu c set w = e.id from ${ROWS("mss")} q join ${FLAG_JOIN("mock_interview_schools", "q")} where c.t = 'mss' and c.w is null and c.id = q.x->>'id' and e.updated_by = '${BY}';
-- 사람이 먼저 만든 줄 때문에 들어가지 못한 넣음은 지문을 적지 않는다(다음에 다시 판단)
delete from _cu where cls = 'add' and w is null and t in ('asg', 'asga', 'ciq', 'cif', 'mid', 'mis', 'mss');`;

/** 되돌리기(새 표): 손대지 않은 줄만. 칸 → 날짜(사람이 넣은 칸이 남지 않은 것만) 순서 */
export const UNDO_X = String.raw`
create temp table _ums on commit drop as select id, (updated_by = '${BY}') as clean from admission.mock_interview_slots where legacy_key like '${REF.mis}%';
delete from admission.mock_interview_slots where id in (select id from _ums where clean);
create temp table _umd on commit drop as select d.id, (d.updated_by = '${BY}' and not exists (select 1 from admission.mock_interview_slots s where s.day_id = d.id)) as clean
  from admission.mock_interview_days d where d.legacy_key like '${REF.mid}%';
delete from admission.mock_interview_days where id in (select id from _umd where clean);
create temp table _umsc on commit drop as select id, true as clean from admission.mock_interview_schools where workspace_id = '${WS_B}' and updated_by = '${BY}';
delete from admission.mock_interview_schools where id in (select id from _umsc);
create temp table _ucf on commit drop as select id, true as clean from admission.common_interview_flags where workspace_id = '${WS_B}' and updated_by = '${BY}';
delete from admission.common_interview_flags where id in (select id from _ucf);
create temp table _ucq on commit drop as select id, (created_by = '${BY}') as clean from admission.common_interview_questions where legacy_key like '${REF.ciq}%';
delete from admission.common_interview_questions where id in (select id from _ucq where clean);
create temp table _uaa on commit drop as select id, (updated_by = '${BY}') as clean from admission.assignment_answers where legacy_key like '${REF.asga}%';
delete from admission.assignment_answers where id in (select id from _uaa where clean);
create temp table _uag on commit drop as select id, (updated_by = '${BY}') as clean from admission.assignments where legacy_key like '${REF.asg}%';
delete from admission.assignments where id in (select id from _uag where clean);`;
export const UNDO_X_REPORT = String.raw`'mock_slots_removed', (select count(*) from _ums where clean), 'mock_slots_kept_by_people', (select count(*) from _ums where not clean),
  'mock_days_removed', (select count(*) from _umd where clean), 'mock_days_kept', (select count(*) from _umd where not clean),
  'mock_schools_removed', (select count(*) from _umsc), 'flags_removed', (select count(*) from _ucf),
  'common_questions_removed', (select count(*) from _ucq where clean), 'common_questions_kept_by_people', (select count(*) from _ucq where not clean),
  'assignment_answers_removed', (select count(*) from _uaa where clean), 'assignment_answers_kept_by_people', (select count(*) from _uaa where not clean),
  'assignments_removed', (select count(*) from _uag where clean), 'assignments_kept_by_people', (select count(*) from _uag where not clean)`;
/** 되돌리기 지문 CUR(새 표): 지문 줄 m 의 W-HUB 줄(wid)이 아직 있는가 */
export const CUR_X = (rowCur: (q: string) => string) => [
  ["asg", "assignments"], ["asga", "assignment_answers"], ["ciq", "common_interview_questions"], ["cif", "common_interview_flags"],
  ["mid", "mock_interview_days"], ["mis", "mock_interview_slots"], ["mss", "mock_interview_schools"],
].map(([k, t]) => `when '${k}' then ${rowCur(`select 1 from admission.${t} e where e.id = m.wid`)}`).join("\n  ");
/** 옛 쪽에서 지워진 줄(새 표, 개수만) */
export const OLD_GONE_X = String.raw`'ciq', (select count(*) from admission.common_interview_questions where legacy_key like '${REF.ciq}%'
      and substr(legacy_key, ${REF.ciq.length + 1}) not in (select x->>'id' from ${ROWS("ciq")} q)),
    'mid', (select count(*) from admission.mock_interview_days where legacy_key like '${REF.mid}%' and substr(legacy_key, ${REF.mid.length + 1}) not in (select x->>'id' from ${ROWS("mid")} q)),
    'mis', (select count(*) from admission.mock_interview_slots where legacy_key like '${REF.mis}%' and substr(legacy_key, ${REF.mis.length + 1}) not in (select x->>'id' from ${ROWS("mis")} q)),
    'asga', (select count(*) from core.migration_rows where job = '${SRC}' and key like '${CU_KEY.asga}%'
      and split_part(substr(key, ${CU_KEY.asga.length + 1}), ':', 1) not in (select x->>'id' from ${ROWS("asga")} q))`;
