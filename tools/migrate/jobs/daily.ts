// 일일보고서 옛 자료(운영실 구글 시트 → 받은 엑셀) → daily.entries · daily.expenses · daily.baselines · daily.month_close. 대조표 65 6-1~6-6.
// 원본은 DB 가 아니라 엑셀이라 extract SQL 이 없다: tools/migrate/daily.ts 가 엑셀을 읽어(daily_sheet.ts) { rows, check } 를 만들고
// run.ts 의 load · preview · undo 를 부른다. 그래서 jobs/index.ts(원본 DB 작업 목록)에는 넣지 않는다.
// 줄 종류(_rows.t): entry · expense · base · close. 옵션(d->'opts'): from · to(옮기는 범위) · by(옮긴 줄 표시, LEGACY_BY) · overwrite(덮을 사람이 마감한 달).
// 다시 돌려도 같은 결과: legacy_key 로 넣고, 바뀐 칸만 고치고(ver + 1), 범위 안에서 엑셀에 없어진 옛 줄은 지운다.
// 사람이 손댄 것은 기본으로 건드리지 않는다(#159 검수 중간 1, 총괄 결정 12-15) — 줄마다 먼저 나눈다(CLS):
//   · 사람이 고친 옛 줄(updated_by 가 옮긴 표시가 아님 — 고침·지움·'오지 않음' 등)과 W-HUB 줄이 이어진 옛 가등록 → 건너뜀(사람이 고침)
//   · 사람이 마감한 달(closed_by 가 옮긴 표시가 아님) 안의 줄, 또는 그 달보다 앞 날의 학생수를 바꾸는 줄(신규·재등록·퇴원·휴원 넣기·지우기·구분·유형 바꿈,
//     기준값) → 건너뜀(사람이 마감한 달). 덮으려면 실행하는 사람이 --overwrite-closed=YYYY-MM,… 로 그 달을 이름으로 적는다.
//   · 이음(가등록 pre_id)만 바뀌는 줄도 '바뀜'으로 세고 위 두 건너뜀을 그대로 따른다. 남기는 줄이 잇는, 엑셀에서 없어진 옛 가등록 → 건너뜀(남기는 줄이 이음)(#159 확인 검수 중간 1)
//   건너뛴 줄은 미리 보기·넣기 결과에 개수와 옛 줄 표시로 나온다. 옮긴 표시로 닫은 달은 다시 넣으면 바뀔 수 있고, 미리 보기가 그 달을 적는다.
import type { Job } from "../lib.ts";
import { LEGACY_BY } from "../daily_sheet.ts";

/** 실서버로 보이는 곳에 run --apply · undo --apply 할 때 --live-ok=<이 글자> 가 같아야만 돈다(총괄 기본값 12-15 ⑥: 원장님 승인 뒤 총괄만) */
export const LIVE_OK = "원장님-승인-일일보고서-옮기기";
const WS = "yonsei";
/** 미리 보기·넣기 결과에 줄로 보이는 최대 수(넘으면 전체 개수만 함께) */
export const MAX_LINES = 200;

const O = `(select d->'opts' from _in)`;
const F = `((${O})->>'from')::date`, T = `((${O})->>'to')::date`, BY = `((${O})->>'by')`;
/** 줄 칸 비교(같으면 고치지 않음) */
const ECOLS = ["day", "kind", "course", "student_name", "school_name", "grade", "class_name", "amount", "memo", "sort"];
const XCOLS = ["day", "method", "amount", "note", "sort"];
const BCOLS = ["day", "regular", "special", "separate", "memo"];
/** 바뀐 칸 이름(미리 보기 줄). 이름·학교·금액·글 값은 내지 않고 칸 이름만, 구분·유형만 값(앞→뒤) */
const ENAME: Record<string, string> = { student_name: "학생", school_name: "학교", grade: "학년", class_name: "학급", amount: "금액", memo: "기록", sort: "순서" };
const XNAME: Record<string, string> = { method: "구분", amount: "금액", note: "내용", sort: "순서" };
const BNAME: Record<string, string> = { regular: "정규", special: "특강", separate: "별도", memo: "까닭" };
const KIND_KO = (c: string) => `case ${c} when 'in' then '신규/재등록' when 'out' then '퇴원/휴원' when 'diag' then '진단' when 'pre' then '가등록' else '-' end`;
const COURSE_KO = (c: string) => `case ${c} when 'regular' then '정규' when 'special' then '특강' when 'separate' then '별도' else '-' end`;
const neq = (t: string, cols: string[]) => `(${cols.map((c) => `${t}.${c}`).join(", ")}) is distinct from (${cols.map((c) => `excluded.${c}`).join(", ")})`;
const set = (t: string, cols: string[]) => `${cols.map((c) => `${c} = excluded.${c}`).join(", ")}, ver = ${t}.ver + 1, updated_at = now(), updated_by = excluded.updated_by`;
const both = `e.id is not null and s.legacy_key is not null`;
const colsOf = (names: Record<string, string>) => Object.entries(names).map(([c, ko]) => `case when ${both} and e.${c} is distinct from s.${c} then '${ko}' end`).join(", ");

const entrySrc = `select '${WS}'::text as workspace_id, (x->>'day')::date as day, x->>'kind' as kind, x->>'course' as course, x->>'name' as student_name,
  x->>'school' as school_name, (x->>'grade')::smallint as grade, x->>'cls' as class_name, (x->>'amount')::int as amount, x->>'memo' as memo,
  (x->>'sort')::int as sort, x->>'k' as legacy_key, x->>'pre_k' as pre_k from _rows where t = 'entry'`;
const expSrc = `select '${WS}'::text as workspace_id, (x->>'day')::date as day, x->>'method' as method, (x->>'amount')::int as amount, x->>'note' as note,
  (x->>'sort')::int as sort, x->>'k' as legacy_key from _rows where t = 'expense'`;
const baseSrc = `select (x->>'day')::date as day, (x->>'regular')::int as regular, (x->>'special')::int as special, (x->>'separate')::int as separate,
  x->>'memo' as memo, x->>'k' as legacy_key from _rows where t = 'base'`;
const chainOf = (t: string) => `(case when ${t}.kind in ('in', 'out') then ${t}.kind || ':' || coalesce(${t}.course, '') else '' end)`;
/** 가등록 이음(pre_id)의 지금 값과 넣은 뒤 값을 같은 꼴(이은 가등록의 옛 줄 표시, W-HUB 가등록이면 '#id')로 — 이음만 바뀌어도 '바뀜'으로 센다(#159 확인 검수 중간 1).
 *  넣은 뒤 값 = 엑셀의 pre_k, 단 그 가등록이 넣은 뒤에 있을 때만(이미 DB 에 있거나, 엑셀 줄이고 사람이 마감한 달이 아님 — 아래 4) 의 update 와 같은 결과) */
const linkNow = `(select coalesce(p.legacy_key, '#' || p.id) from daily.entries p where p.id = e.pre_id)`;
const linkWant = `(case when s.pre_k is not null and (exists (select 1 from daily.entries p where p.legacy_key = s.pre_k)
    or exists (select 1 from _rows q where q.t = 'entry' and q.x->>'k' = s.pre_k and date_trunc('month', (q.x->>'day')::date)::date not in (select month from hc)))
  then s.pre_k end)`;

/** 줄마다 나누기(WITH 앞부분, 끝 이름 cls): k · t(entry/expense/base) · day · act(new/changed/same/gone) · human · chain(학생수가 바뀜) · cols(바뀐 칸) ·
 *  skip(건너뜀 까닭 — null 이면 넣음) · closed(이 줄이 숫자를 바꾸는 사람이 마감한 달 'YYYY-MM' 목록). 미리 보기(읽기 전용)와 넣기가 같은 것을 쓴다 */
const CLS = String.raw`
hc as (select c.month from daily.month_close c where c.workspace_id = '${WS}' and c.closed_by <> ${BY}
       and c.month not in (select v::date from jsonb_array_elements_text(coalesce((${O})->'overwrite', '[]'::jsonb)) v)),
ee as (select * from daily.entries where workspace_id = '${WS}' and legacy_key like 'daily:%' and day between ${F} and ${T}),
ec as (
  select coalesce(s.legacy_key, e.legacy_key) as k, 'entry'::text as t, coalesce(s.day, e.day) as day,
    case when e.id is null then 'new' when s.legacy_key is null then 'gone'
         when (${ECOLS.map((c) => `e.${c}`).join(", ")}, e.deleted_at) is not distinct from (${ECOLS.map((c) => `s.${c}`).join(", ")}, null::timestamptz)
              and ${linkNow} is not distinct from ${linkWant} then 'same'
         else 'changed' end as act,
    (e.id is not null and (e.updated_by <> ${BY}
      or (s.legacy_key is null and exists (select 1 from daily.entries l where l.pre_id = e.id and l.legacy_key is null)))) as human,
    (case when e.id is not null and e.deleted_at is null then ${chainOf("e")} else '' end) is distinct from (case when s.legacy_key is not null then ${chainOf("s")} else '' end) as chain,
    array_remove(array[
      case when ${both} and e.deleted_at is not null then '지운 줄' end,
      case when ${both} and e.kind is distinct from s.kind then '구분 ' || ${KIND_KO("e.kind")} || '→' || ${KIND_KO("s.kind")} end,
      case when ${both} and e.course is distinct from s.course then '유형 ' || ${COURSE_KO("e.course")} || '→' || ${COURSE_KO("s.course")} end,
      case when e.id is null then ${KIND_KO("s.kind")} || ' ' || ${COURSE_KO("s.course")} when s.legacy_key is null then ${KIND_KO("e.kind")} || ' ' || ${COURSE_KO("e.course")} end,
      ${colsOf(ENAME)},
      case when ${both} and ${linkNow} is distinct from ${linkWant} then '가등록 이음' end], null) as cols
  from (${entrySrc}) s full join ee e on e.legacy_key = s.legacy_key),
xe as (select * from daily.expenses where workspace_id = '${WS}' and legacy_key like 'daily-x:%' and day between ${F} and ${T}),
xc as (
  select coalesce(s.legacy_key, e.legacy_key) as k, 'expense'::text as t, coalesce(s.day, e.day) as day,
    case when e.id is null then 'new' when s.legacy_key is null then 'gone'
         when (${XCOLS.map((c) => `e.${c}`).join(", ")}, e.deleted_at) is not distinct from (${XCOLS.map((c) => `s.${c}`).join(", ")}, null::timestamptz) then 'same'
         else 'changed' end as act,
    (e.id is not null and e.updated_by <> ${BY}) as human, false as chain,
    array_remove(array[case when ${both} and e.deleted_at is not null then '지운 비용' end, ${colsOf(XNAME)}], null) as cols
  from (${expSrc}) s full join xe e on e.legacy_key = s.legacy_key),
bc as (
  select s.legacy_key as k, 'base'::text as t, s.day,
    case when e.id is null then 'new' when (${BCOLS.map((c) => `e.${c}`).join(", ")}) is not distinct from (${BCOLS.map((c) => `s.${c}`).join(", ")}) then 'same' else 'changed' end as act,
    (e.id is not null and e.updated_by <> ${BY}) as human, true as chain,
    array_remove(array[${colsOf(BNAME)}], null) as cols
  from (${baseSrc}) s left join daily.baselines e on e.legacy_key = s.legacy_key),
ac as (select a.*, (select array_agg(to_char(h.month, 'YYYY-MM') order by h.month) from hc h
                    where h.month = date_trunc('month', a.day)::date or (a.chain and h.month > date_trunc('month', a.day)::date)) as closed
       from (select * from ec union all select * from xc union all select * from bc) a),
c0 as (select k, t, day, act, human, chain, cols, closed,
          case when act = 'same' then null when human then '사람이 고침' when closed is not null then '사람이 마감한 달' end as skip
        from ac),
-- 엑셀에서 없어진 옛 가등록을 이 넣기가 고치지 않을 줄(건너뛰는 옛 줄·범위 밖 줄·W-HUB 줄)이 잇고 있으면 그 가등록도 건너뜀 — 지우면 그 줄의 이음이 끊기므로
cls as (select k, t, day, act, human, chain, cols, closed,
          case when skip is null and t = 'entry' and act = 'gone' and exists (select 1 from daily.entries p join daily.entries l on l.pre_id = p.id
                 where p.legacy_key = c0.k and (l.legacy_key is null or l.legacy_key not in (select k from c0 where t = 'entry' and skip is null)))
               then '이어진 줄을 남김' else skip end as skip
        from c0)`;
/** 건너뛰는 옛 줄 표시 */
const SK = `(select k from _cls where skip is not null)`;

const load = String.raw`
if not exists (select 1 from core.workspace_areas where workspace_id = '${WS}' and area = 'daily') then
  raise exception '일일보고서 영역(migration 0024)이 없습니다. 아무것도 넣지 않았습니다.';
end if;
-- 0) 줄마다 나누기(넣기 전 DB 기준). 건너뛸 줄은 아래 어디서도 건드리지 않는다
create temp table _cls on commit drop as with ${CLS} select * from cls;
-- 1) 범위 안에서 엑셀에 없어진 옛 줄·비용: 건너뛰지 않는 것만 지운다(그 줄을 가리키던 옛 등록 줄의 이음은 먼저 푼다)
update daily.entries e set pre_id = null where e.workspace_id = '${WS}' and e.legacy_key like 'daily:%' and e.legacy_key not in ${SK}
  and e.pre_id in (select p.id from daily.entries p join _cls c on c.t = 'entry' and c.k = p.legacy_key and c.act = 'gone' and c.skip is null);
delete from daily.entries e using _cls c where c.t = 'entry' and c.act = 'gone' and c.skip is null and e.legacy_key = c.k;
delete from daily.expenses e using _cls c where c.t = 'expense' and c.act = 'gone' and c.skip is null and e.legacy_key = c.k;
-- 2) 시작 기준값: 그 날 W-HUB 에서 넣은 기준값이 있으면 멈춤
if exists (select 1 from daily.baselines b join _rows r on r.t = 'base' and b.workspace_id = '${WS}' and b.day = (r.x->>'day')::date
           where b.legacy_key is distinct from r.x->>'k') then
  raise exception '시작 기준값 날에 W-HUB 에서 넣은 기준값이 이미 있습니다. 덮지 않고 멈춥니다.';
end if;
insert into daily.baselines as b (workspace_id, day, regular, special, separate, memo, created_by, updated_by, legacy_key)
  select '${WS}', day, regular, special, separate, memo, ${BY}, ${BY}, legacy_key from (${baseSrc}) s where s.legacy_key not in ${SK}
  on conflict (legacy_key) do update set ${set("b", BCOLS)} where ${neq("b", BCOLS)};
-- 3) 줄·비용: 넣거나 바뀐 칸만 고침(건너뛸 줄 빼고). 고칠 때 이음(pre_id)은 아래 4) 에서 다시 맞춘다
insert into daily.entries as e (workspace_id, day, kind, course, student_name, school_name, grade, class_name, amount, memo, sort, created_by, updated_by, legacy_key)
  select workspace_id, day, kind, course, student_name, school_name, grade, class_name, amount, memo, sort, ${BY}, ${BY}, legacy_key from (${entrySrc}) s
  where s.legacy_key not in ${SK}
  on conflict (legacy_key) do update set ${set("e", ECOLS)} where ${neq("e", ECOLS)};
insert into daily.expenses as e (workspace_id, day, method, amount, note, sort, created_by, updated_by, legacy_key)
  select workspace_id, day, method, amount, note, sort, ${BY}, ${BY}, legacy_key from (${expSrc}) s
  where s.legacy_key not in ${SK}
  on conflict (legacy_key) do update set ${set("e", XCOLS)} where ${neq("e", XCOLS)};
-- 4) 가등록 잇기: 옛 등록 줄의 pre_id 를 엑셀 결과(pre_k)대로 — 사람이 손대지 않았고 건너뛰지 않는 옛 등록 줄만(이음만 바뀌어도 건너뜀은 그대로, #159 확인 검수 중간 1). 다른(W-HUB) 줄이 이미 이은 가등록이면 멈춤
select count(*) into v_n from _rows r join daily.entries p on p.legacy_key = r.x->>'pre_k'
  join daily.entries l on l.pre_id = p.id and l.deleted_at is null and l.legacy_key is distinct from r.x->>'k'
  join daily.entries me on me.legacy_key = r.x->>'k' and me.updated_by = ${BY} where r.t = 'entry';
if v_n > 0 then raise exception '이을 옛 가등록 %개가 이미 다른 등록 줄과 이어져 있습니다. 멈춥니다(--no-link-pre 로 잇지 않고 옮길 수 있음).', v_n; end if;
update daily.entries e set pre_id = null, ver = e.ver + 1, updated_at = now()
  from _rows r where r.t = 'entry' and r.x->>'k' = e.legacy_key and e.updated_by = ${BY} and e.legacy_key not in ${SK} and e.pre_id is not null
    and e.pre_id is distinct from (select p.id from daily.entries p where p.legacy_key = r.x->>'pre_k');
update daily.entries e set pre_id = p.id, ver = e.ver + 1, updated_at = now()
  from _rows r join daily.entries p on p.legacy_key = r.x->>'pre_k' where r.t = 'entry' and r.x->>'k' = e.legacy_key and e.updated_by = ${BY} and e.legacy_key not in ${SK} and e.pre_id is distinct from p.id;
-- 5) 옮긴 지난 달 마감(이미 마감이면 그대로). 옮긴 표시로 닫아 되돌리기에서 이것만 푼다
insert into daily.month_close (workspace_id, month, closed_by) select '${WS}', (x->>'month')::date, ${BY} from _rows where t = 'close' on conflict do nothing;
-- 6) 바뀐 내역 한 줄(줄마다 남기지 않음)
insert into daily.change_log (workspace_id, target, kind, after, email)
  values ('${WS}', 'entry', 'import', (select jsonb_build_object('from', ${O}->>'from', 'to', ${O}->>'to',
    'entries', count(*) filter (where t = 'entry'), 'expenses', count(*) filter (where t = 'expense'), 'bases', count(*) filter (where t = 'base'),
    'closes', count(*) filter (where t = 'close'), 'skipped', (select count(*) from _cls where skip is not null)) from _rows), ${BY});
`;

/** 범위 안 W-HUB 쪽 대조값(daily_sheet.ts extractOf 의 check 와 같은 키). 건너뛴 줄은 DB 쪽에서 빼고 엑셀 값으로 채운다 —
 *  넣기로 한 것은 모두 엑셀 그대로 들어갔는지를 보고, 건너뛴 줄은 결과(report)의 개수·표시로 따로 알린다 */
const checkTarget = String.raw`(with o as (select ${F} as f, ${T} as t),
 e as (select * from daily.entries, o where workspace_id = '${WS}' and legacy_key like 'daily:%' and day between o.f and o.t and deleted_at is null and legacy_key not in ${SK}),
 x as (select * from daily.expenses, o where workspace_id = '${WS}' and legacy_key like 'daily-x:%' and day between o.f and o.t and deleted_at is null and legacy_key not in ${SK}),
 b as (select * from daily.baselines, o where workspace_id = '${WS}' and legacy_key like 'daily-b:%' and day between o.f - 1 and o.t and legacy_key not in ${SK}),
 c as (select * from daily.month_close m where m.workspace_id = '${WS}' and m.month in (select (x->>'month')::date from _rows where t = 'close')),
 s as (select * from _rows where x->>'k' in ${SK}),
 hu as (select legacy_key from daily.entries where workspace_id = '${WS}' and legacy_key like 'daily:%' and updated_by <> ${BY})
select jsonb_build_object(
  'entries', (select count(*) from e) + (select count(*) from s where t = 'entry'),
  'expenses', (select count(*) from x) + (select count(*) from s where t = 'expense'),
  'bases', (select count(*) from b) + (select count(*) from s where t = 'base'), 'closes', (select count(*) from c),
  'links', (select count(*) from e where pre_id is not null and legacy_key not in (select legacy_key from hu))
         + (select count(*) from _rows r where r.t = 'entry' and r.x->>'pre_k' is not null and (r.x->>'k' in ${SK} or r.x->>'k' in (select legacy_key from hu)
              or (r.x->>'pre_k' in ${SK} and not exists (select 1 from daily.entries p where p.legacy_key = r.x->>'pre_k')))),
  'amount', (select coalesce(sum(amount), 0) from e) + (select coalesce(sum((x->>'amount')::int), 0) from s where t = 'entry'),
  'exp_amount', (select coalesce(sum(amount), 0) from x) + (select coalesce(sum((x->>'amount')::int), 0) from s where t = 'expense'),
  'rows', (select count(*) from e) + (select count(*) from x) + (select count(*) from b) + (select count(*) from c) + (select count(*) from s)))`;

/** 바뀔 줄을 한 줄 글로(이름·학교·금액 값 없이): 옛 줄 표시 · 새 줄/바뀜/지움 · 바뀐 칸 · 건너뜀 까닭 */
const lineOf = (c: string) => `${c}.k || ' ' || case ${c}.act when 'new' then '새 줄' when 'gone' then '엑셀에 없어 지움' else '바뀜' end
  || case when cardinality(${c}.cols) > 0 then ': ' || array_to_string(${c}.cols, '·') else '' end
  || case when ${c}.skip = '사람이 고침' then ' → 건너뜀(사람이 고침)' when ${c}.skip = '이어진 줄을 남김' then ' → 건너뜀(남기는 줄이 이음)' when ${c}.skip is not null then ' → 건너뜀(사람이 마감한 달 ' || array_to_string(${c}.closed, '·') || ')' else '' end`;
/** 나누기 결과 요약(미리 보기·넣기 결과 같은 꼴) — FROM 에 c(나누기 결과)가 있어야 한다 */
const summary = (c: string) => String.raw`jsonb_build_object(
  'entries_new', (select count(*) from ${c} where t = 'entry' and act = 'new' and skip is null),
  'entries_changed', (select count(*) from ${c} where t = 'entry' and act = 'changed' and skip is null),
  'entries_same', (select count(*) from ${c} where t = 'entry' and act = 'same'),
  'entries_gone', (select count(*) from ${c} where t = 'entry' and act = 'gone' and skip is null),
  'expenses_new', (select count(*) from ${c} where t = 'expense' and act = 'new' and skip is null),
  'expenses_changed', (select count(*) from ${c} where t = 'expense' and act = 'changed' and skip is null),
  'expenses_same', (select count(*) from ${c} where t = 'expense' and act = 'same'),
  'expenses_gone', (select count(*) from ${c} where t = 'expense' and act = 'gone' and skip is null),
  'bases_new', (select count(*) from ${c} where t = 'base' and act = 'new' and skip is null),
  'bases_changed', (select count(*) from ${c} where t = 'base' and act = 'changed' and skip is null),
  'skipped', jsonb_build_object('사람이 고침', (select count(*) from ${c} where skip = '사람이 고침'), '사람이 마감한 달', (select count(*) from ${c} where skip = '사람이 마감한 달'),
    '이어진 줄을 남김', (select count(*) from ${c} where skip = '이어진 줄을 남김')),
  'skipped_months', coalesce((select jsonb_agg(distinct m order by m) from ${c}, unnest(closed) m where skip = '사람이 마감한 달'), '[]'::jsonb),
  'changed_in_closed', coalesce((select jsonb_agg(distinct to_char(mc.month, 'YYYY-MM') || case when mc.closed_by = ${BY} then '(옮긴 표시로 마감)' else '(사람이 마감 — 덮기로 적음)' end)
     from ${c} join daily.month_close mc on mc.workspace_id = '${WS}' and (mc.month = date_trunc('month', ${c}.day)::date or (${c}.chain and mc.month > date_trunc('month', ${c}.day)::date))
     where ${c}.act <> 'same' and ${c}.skip is null), '[]'::jsonb),
  'lines_total', (select count(*) from ${c} where act <> 'same'),
  'lines', coalesce((select jsonb_agg(l order by k) from (select k, ${lineOf("z")} as l from ${c} z where act <> 'same' order by k limit ${MAX_LINES}) q), '[]'::jsonb))`;

/** 넣기 결과 요약(넣기 전에 나눈 _cls 로) */
const report = `(select ${summary("_cls")})`;

/** 미리 보기(쓰지 않음): 새로 넣을 · 고칠 · 그대로 · 지울 · 건너뛸 개수와 줄마다 무엇이 바뀌는지. 그 밖에 마감할 달 · 사람이 손댄 옛 줄 수 */
const plan = String.raw`with ${CLS}
select ${summary("cls")} || jsonb_build_object(
  'closes_new', (select count(*) from _rows r where r.t = 'close' and not exists (select 1 from daily.month_close c where c.workspace_id = '${WS}' and c.month = (r.x->>'month')::date)),
  'edited_in_whub', (select count(*) from daily.entries e where e.workspace_id = '${WS}' and e.legacy_key like 'daily:%' and e.updated_by <> ${BY})) as p`;

/** 되돌리기: 도구가 넣었고 그 뒤 사람이 손대지 않은 옛 줄·비용·기준값과 옮긴 표시로 닫은 마감만 지운다(#159 검수 낮음 2, 총괄 결정 12-15).
 *  사람이 손댄 것(고침·지움·'오지 않음' 등 updated_by 가 옮긴 표시가 아님)과 W-HUB 줄(또는 남기는 옛 줄)이 이어진 옛 가등록은 남기고 목록으로 보인다.
 *  사람이 마감한 달(closed_by 가 옮긴 표시가 아님)도 넣기처럼 기본으로 건드리지 않는다(#159 확인 검수 낮음 1, 총괄 결정): 그 달 안의 줄·비용과
 *  그 달보다 앞 날의 신규·재등록·퇴원·휴원 줄, 그 달 끝까지의 기준값(지우면 그 달 학생수가 바뀜)은 남기고 '건너뜀(마감한 달)' 개수와 달로 알린다.
 *  지우려면 그 달을 이름으로 적는다(daily.ts undo --overwrite-closed=YYYY-MM,… → months = ['YYYY-MM-01', …], 모양은 daily.ts 가 확인함) */
export function undoFor(months: string[] = []): string {
  for (const m of months) if (!/^\d{4}-\d{2}-01$/.test(m)) throw new Error(`되돌리기 덮을 달 모양이 다릅니다: ${m}`);
  const over = months.length ? `and month not in (${months.map((m) => `'${m}'::date`).join(", ")})` : "";
  return String.raw`
create temp table _hc on commit drop as select month from daily.month_close where workspace_id = '${WS}' and closed_by <> '${LEGACY_BY}' ${over};
create temp table _keep (id bigint, k text, t text, why text) on commit drop;
insert into _keep select id, legacy_key, 'entry', '사람이 고침' from daily.entries where workspace_id = '${WS}' and legacy_key like 'daily:%' and updated_by <> '${LEGACY_BY}';
insert into _keep select id, legacy_key, 'expense', '사람이 고침' from daily.expenses where workspace_id = '${WS}' and legacy_key like 'daily-x:%' and updated_by <> '${LEGACY_BY}';
insert into _keep select id, legacy_key, 'base', '사람이 고침' from daily.baselines where workspace_id = '${WS}' and legacy_key like 'daily-b:%' and updated_by <> '${LEGACY_BY}';
-- 사람이 마감한 달: 그 달 안의 줄·비용, 그 달보다 앞의 학생수 줄, 그 달 끝까지의 기준값
insert into _keep select e.id, e.legacy_key, 'entry', '사람이 마감한 달 ' || m.ms from daily.entries e,
    lateral (select string_agg(to_char(h.month, 'YYYY-MM'), '·' order by h.month) as ms from _hc h
             where h.month = date_trunc('month', e.day)::date or (e.kind in ('in', 'out') and e.deleted_at is null and h.month > date_trunc('month', e.day)::date)) m
  where e.workspace_id = '${WS}' and e.legacy_key like 'daily:%' and m.ms is not null and not exists (select 1 from _keep k where k.id = e.id and k.t = 'entry');
insert into _keep select e.id, e.legacy_key, 'expense', '사람이 마감한 달 ' || to_char(e.day, 'YYYY-MM') from daily.expenses e
  where e.workspace_id = '${WS}' and e.legacy_key like 'daily-x:%' and date_trunc('month', e.day)::date in (select month from _hc)
    and not exists (select 1 from _keep k where k.id = e.id and k.t = 'expense');
insert into _keep select b.id, b.legacy_key, 'base', '사람이 마감한 달 ' || m.ms from daily.baselines b,
    lateral (select string_agg(to_char(h.month, 'YYYY-MM'), '·' order by h.month) as ms from _hc h where h.month >= date_trunc('month', b.day)::date) m
  where b.workspace_id = '${WS}' and b.legacy_key like 'daily-b:%' and m.ms is not null and not exists (select 1 from _keep k where k.id = b.id and k.t = 'base');
-- 남기는 줄(또는 W-HUB 줄)이 잇는 옛 가등록도 남긴다
insert into _keep select p.id, p.legacy_key, 'entry', '이어진 W-HUB 줄' from daily.entries p where p.workspace_id = '${WS}' and p.legacy_key like 'daily:%'
  and not exists (select 1 from _keep k where k.id = p.id and k.t = 'entry')
  and exists (select 1 from daily.entries l where l.pre_id = p.id and (l.legacy_key is null or exists (select 1 from _keep k where k.id = l.id and k.t = 'entry')));
update daily.entries set pre_id = null where workspace_id = '${WS}' and legacy_key like 'daily:%' and pre_id is not null
  and id not in (select id from _keep where t = 'entry');
with d as (delete from daily.entries where workspace_id = '${WS}' and legacy_key like 'daily:%' and id not in (select id from _keep where t = 'entry') returning 1) select count(*) into v_n from d;
with d as (delete from daily.expenses where workspace_id = '${WS}' and legacy_key like 'daily-x:%' and id not in (select id from _keep where t = 'expense') returning 1) select count(*) into v_m from d;
insert into _undo values (jsonb_build_object('entries', v_n, 'expenses', v_m));
with d as (delete from daily.baselines where workspace_id = '${WS}' and legacy_key like 'daily-b:%' and id not in (select id from _keep where t = 'base') returning 1) select count(*) into v_n from d;
with d as (delete from daily.month_close where workspace_id = '${WS}' and closed_by = '${LEGACY_BY}' returning 1) select count(*) into v_m from d;
update _undo set r = r || jsonb_build_object('bases', v_n, 'closes', v_m, 'kept', (select count(*) from _keep),
  'skipped_closed', (select count(*) from _keep where why like '사람이 마감한 달%'),
  'skipped_closed_months', coalesce((select jsonb_agg(distinct m order by m) from _keep, unnest(string_to_array(substr(why, 11), '·')) m where why like '사람이 마감한 달%'), '[]'::jsonb),
  'kept_lines', coalesce((select jsonb_agg(l order by l) from (select k || case when why like '사람이 마감한 달%' then ' 건너뜀(' || why || ')' else ' 남김(' || why || ')' end as l
    from _keep order by k limit ${MAX_LINES}) q), '[]'::jsonb));
insert into daily.change_log (workspace_id, target, kind, after, email) select '${WS}', 'entry', 'undo', r - 'kept_lines', '${LEGACY_BY}' from _undo;
`;
}
const undo = undoFor();

const job: Job = {
  id: "daily",
  source: "일일보고서(운영실 시트) 받은 엑셀",
  target: "daily.entries · daily.expenses · daily.baselines · daily.month_close",
  extract: "",
  load,
  plpgsql: true,
  checkTarget,
  plan,
  report,
  undo,
  liveConfirm: LIVE_OK,
};
export default job;
