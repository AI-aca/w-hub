// 일일보고서 옛 자료(운영실 구글 시트 → 받은 엑셀) → daily.entries · daily.expenses · daily.baselines · daily.month_close. 대조표 65 6-1~6-6.
// 원본은 DB 가 아니라 엑셀이라 extract SQL 이 없다: tools/migrate/daily.ts 가 엑셀을 읽어(daily_sheet.ts) { rows, check } 를 만들고
// run.ts 의 load · preview · undo 를 부른다. 그래서 jobs/index.ts(원본 DB 작업 목록)에는 넣지 않는다.
// 줄 종류(_rows.t): entry · expense · base · close. 옵션(d->'opts'): from · to(옮기는 범위) · by(옮긴 줄 표시, LEGACY_BY).
// 다시 돌려도 같은 결과: legacy_key 로 넣고, 바뀐 칸만 고치고(ver + 1), 범위 안에서 엑셀에 없어진 옛 줄은 지운다.
// W-HUB 에서 고친 옛 줄(updated_by 가 옮긴 표시가 아님)은 덮지도 지우지도 않고 멈춘다(개수만).
import type { Job } from "../lib.ts";
import { LEGACY_BY } from "../daily_sheet.ts";

/** 실서버로 보이는 곳에 run --apply · undo --apply 할 때 --live-ok=<이 글자> 가 같아야만 돈다(총괄 기본값 12-15 ⑥: 원장님 승인 뒤 총괄만) */
export const LIVE_OK = "원장님-승인-일일보고서-옮기기";
const WS = "yonsei";

const O = `(select d->'opts' from _in)`;
const F = `((${O})->>'from')::date`, T = `((${O})->>'to')::date`, BY = `((${O})->>'by')`;
/** 줄 칸 비교(같으면 고치지 않음) */
const ECOLS = ["day", "kind", "course", "student_name", "school_name", "grade", "class_name", "amount", "memo", "sort"];
const XCOLS = ["day", "method", "amount", "note", "sort"];
const BCOLS = ["day", "regular", "special", "separate", "memo"];
const neq = (t: string, cols: string[]) => `(${cols.map((c) => `${t}.${c}`).join(", ")}) is distinct from (${cols.map((c) => `excluded.${c}`).join(", ")})`;
const set = (t: string, cols: string[]) => `${cols.map((c) => `${c} = excluded.${c}`).join(", ")}, ver = ${t}.ver + 1, updated_at = now(), updated_by = excluded.updated_by`;

const entrySrc = `select '${WS}'::text as workspace_id, (x->>'day')::date as day, x->>'kind' as kind, x->>'course' as course, x->>'name' as student_name,
  x->>'school' as school_name, (x->>'grade')::smallint as grade, x->>'cls' as class_name, (x->>'amount')::int as amount, x->>'memo' as memo,
  (x->>'sort')::int as sort, x->>'k' as legacy_key from _rows where t = 'entry'`;
const expSrc = `select '${WS}'::text as workspace_id, (x->>'day')::date as day, x->>'method' as method, (x->>'amount')::int as amount, x->>'note' as note,
  (x->>'sort')::int as sort, x->>'k' as legacy_key from _rows where t = 'expense'`;

const load = String.raw`
if not exists (select 1 from core.workspace_areas where workspace_id = '${WS}' and area = 'daily') then
  raise exception '일일보고서 영역(migration 0024)이 없습니다. 아무것도 넣지 않았습니다.';
end if;
-- 1) W-HUB 에서 고친 옛 줄이 있으면 멈춤(넣을 값과 다를 때만 — 같으면 그대로 둠)
select count(*) into v_n from daily.entries e join (${entrySrc}) s on s.legacy_key = e.legacy_key
  where e.updated_by <> ${BY} and (${ECOLS.map((c) => `e.${c}`).join(", ")}, e.deleted_at) is distinct from (${ECOLS.map((c) => `s.${c}`).join(", ")}, null::timestamptz);
select count(*) into v_m from daily.expenses e join (${expSrc}) s on s.legacy_key = e.legacy_key
  where e.updated_by <> ${BY} and (${XCOLS.map((c) => `e.${c}`).join(", ")}, e.deleted_at) is distinct from (${XCOLS.map((c) => `s.${c}`).join(", ")}, null::timestamptz);
if v_n + v_m > 0 then
  raise exception '옮긴 뒤 W-HUB 에서 고치거나 지운 옛 줄 %개 · 옛 비용 %개가 엑셀과 다릅니다. 덮지 않고 멈춥니다(아무것도 넣지 않음).', v_n, v_m;
end if;
-- 2) 범위 안에서 엑셀에 없어진 옛 줄: 옮긴 그대로일 때만 지운다
select count(*) into v_n from daily.entries e where e.workspace_id = '${WS}' and e.legacy_key like 'daily:%' and e.day between ${F} and ${T}
  and not exists (select 1 from _rows r where r.t = 'entry' and r.x->>'k' = e.legacy_key) and e.updated_by <> ${BY};
if v_n > 0 then raise exception '엑셀에서 없어진 옛 줄 %개를 W-HUB 에서 고쳤습니다. 지우지 않고 멈춥니다.', v_n; end if;
select count(*) into v_n from daily.entries l join daily.entries p on p.id = l.pre_id
  where p.workspace_id = '${WS}' and p.legacy_key like 'daily:%' and p.day between ${F} and ${T} and l.legacy_key is null
    and not exists (select 1 from _rows r where r.t = 'entry' and r.x->>'k' = p.legacy_key);
if v_n > 0 then raise exception '엑셀에서 없어진 옛 가등록 %개에 W-HUB 에서 넣은 등록 줄이 이어져 있습니다. 지우지 않고 멈춥니다.', v_n; end if;
update daily.entries e set pre_id = null where e.workspace_id = '${WS}' and e.legacy_key like 'daily:%' and e.pre_id in (
  select p.id from daily.entries p where p.workspace_id = '${WS}' and p.legacy_key like 'daily:%' and p.day between ${F} and ${T}
    and not exists (select 1 from _rows r where r.t = 'entry' and r.x->>'k' = p.legacy_key));
delete from daily.entries e where e.workspace_id = '${WS}' and e.legacy_key like 'daily:%' and e.day between ${F} and ${T}
  and not exists (select 1 from _rows r where r.t = 'entry' and r.x->>'k' = e.legacy_key);
delete from daily.expenses e where e.workspace_id = '${WS}' and e.legacy_key like 'daily-x:%' and e.day between ${F} and ${T} and e.updated_by = ${BY}
  and not exists (select 1 from _rows r where r.t = 'expense' and r.x->>'k' = e.legacy_key);
-- 3) 시작 기준값: 그 날 W-HUB 에서 넣은 기준값이 있으면 멈춤
if exists (select 1 from daily.baselines b join _rows r on r.t = 'base' and b.workspace_id = '${WS}' and b.day = (r.x->>'day')::date
           where b.legacy_key is distinct from r.x->>'k') then
  raise exception '시작 기준값 날에 W-HUB 에서 넣은 기준값이 이미 있습니다. 덮지 않고 멈춥니다.';
end if;
insert into daily.baselines as b (workspace_id, day, regular, special, separate, memo, created_by, updated_by, legacy_key)
  select '${WS}', (x->>'day')::date, (x->>'regular')::int, (x->>'special')::int, (x->>'separate')::int, x->>'memo', ${BY}, ${BY}, x->>'k' from _rows where t = 'base'
  on conflict (legacy_key) do update set ${set("b", BCOLS)} where ${neq("b", BCOLS)};
-- 4) 줄·비용: 넣거나 바뀐 칸만 고침. 고칠 때 이음(pre_id)은 아래 5) 에서 다시 맞춘다
insert into daily.entries as e (workspace_id, day, kind, course, student_name, school_name, grade, class_name, amount, memo, sort, created_by, updated_by, legacy_key)
  select workspace_id, day, kind, course, student_name, school_name, grade, class_name, amount, memo, sort, ${BY}, ${BY}, legacy_key from (${entrySrc}) s
  on conflict (legacy_key) do update set ${set("e", ECOLS)} where ${neq("e", ECOLS)};
insert into daily.expenses as e (workspace_id, day, method, amount, note, sort, created_by, updated_by, legacy_key)
  select workspace_id, day, method, amount, note, sort, ${BY}, ${BY}, legacy_key from (${expSrc}) s
  on conflict (legacy_key) do update set ${set("e", XCOLS)} where ${neq("e", XCOLS)};
-- 5) 가등록 잇기: 옛 등록 줄의 pre_id 를 엑셀 결과(pre_k)대로. 다른(W-HUB) 줄이 이미 이은 가등록이면 멈춤
select count(*) into v_n from _rows r join daily.entries p on p.legacy_key = r.x->>'pre_k'
  join daily.entries l on l.pre_id = p.id and l.deleted_at is null and l.legacy_key is distinct from r.x->>'k' where r.t = 'entry';
if v_n > 0 then raise exception '이을 옛 가등록 %개가 이미 다른 등록 줄과 이어져 있습니다. 멈춥니다(--no-link-pre 로 잇지 않고 옮길 수 있음).', v_n; end if;
update daily.entries e set pre_id = null, ver = e.ver + 1, updated_at = now()
  from _rows r where r.t = 'entry' and r.x->>'k' = e.legacy_key and e.pre_id is not null
    and e.pre_id is distinct from (select p.id from daily.entries p where p.legacy_key = r.x->>'pre_k');
update daily.entries e set pre_id = p.id, ver = e.ver + 1, updated_at = now()
  from _rows r join daily.entries p on p.legacy_key = r.x->>'pre_k' where r.t = 'entry' and r.x->>'k' = e.legacy_key and e.pre_id is distinct from p.id;
-- 6) 옮긴 지난 달 마감(이미 마감이면 그대로). 옮긴 표시로 닫아 되돌리기에서 이것만 푼다
insert into daily.month_close (workspace_id, month, closed_by) select '${WS}', (x->>'month')::date, ${BY} from _rows where t = 'close' on conflict do nothing;
-- 7) 바뀐 내역 한 줄(줄마다 남기지 않음)
insert into daily.change_log (workspace_id, target, kind, after, email)
  values ('${WS}', 'entry', 'import', (select jsonb_build_object('from', ${O}->>'from', 'to', ${O}->>'to',
    'entries', count(*) filter (where t = 'entry'), 'expenses', count(*) filter (where t = 'expense'), 'bases', count(*) filter (where t = 'base'),
    'closes', count(*) filter (where t = 'close')) from _rows), ${BY});
`;

/** 범위 안 W-HUB 쪽 대조값(daily_sheet.ts extractOf 의 check 와 같은 키) */
const checkTarget = String.raw`(with o as (select ${F} as f, ${T} as t, ${BY} as b),
 e as (select * from daily.entries, o where workspace_id = '${WS}' and legacy_key like 'daily:%' and day between o.f and o.t and deleted_at is null),
 x as (select * from daily.expenses, o where workspace_id = '${WS}' and legacy_key like 'daily-x:%' and day between o.f and o.t and deleted_at is null),
 b as (select * from daily.baselines, o where workspace_id = '${WS}' and legacy_key like 'daily-b:%' and day between o.f - 1 and o.t),
 c as (select * from daily.month_close m where m.workspace_id = '${WS}' and m.month in (select (x->>'month')::date from _rows where t = 'close'))
select jsonb_build_object('entries', (select count(*) from e), 'expenses', (select count(*) from x), 'bases', (select count(*) from b), 'closes', (select count(*) from c),
  'links', (select count(*) from e where pre_id is not null), 'amount', (select coalesce(sum(amount), 0) from e), 'exp_amount', (select coalesce(sum(amount), 0) from x),
  'rows', (select count(*) from e) + (select count(*) from x) + (select count(*) from b) + (select count(*) from c)))`;

/** 미리 보기(쓰지 않음): 새로 넣을 · 고칠 · 그대로 · 지울 개수 */
const plan = String.raw`(select jsonb_build_object(
  'entries_new', (select count(*) from _rows r where r.t = 'entry' and not exists (select 1 from daily.entries e where e.legacy_key = r.x->>'k')),
  'entries_same', (select count(*) from _rows r join daily.entries e on e.legacy_key = r.x->>'k' where r.t = 'entry'),
  'expenses_new', (select count(*) from _rows r where r.t = 'expense' and not exists (select 1 from daily.expenses e where e.legacy_key = r.x->>'k')),
  'entries_gone', (select count(*) from daily.entries e where e.workspace_id = '${WS}' and e.legacy_key like 'daily:%' and e.day between ${F} and ${T}
                    and not exists (select 1 from _rows r where r.t = 'entry' and r.x->>'k' = e.legacy_key)),
  'edited_in_whub', (select count(*) from daily.entries e where e.workspace_id = '${WS}' and e.legacy_key like 'daily:%' and e.updated_by <> ${BY}),
  'closes_new', (select count(*) from _rows r where r.t = 'close' and not exists (select 1 from daily.month_close c where c.workspace_id = '${WS}' and c.month = (r.x->>'month')::date))))`;

/** 되돌리기: 옮긴 줄·비용·기준값과 옮긴 표시로 닫은 마감을 지운다. W-HUB 에서 고친 옛 줄이나 옛 가등록에 이은 W-HUB 등록 줄이 있으면 멈춘다 */
const undo = String.raw`
select count(*) into v_n from daily.entries where workspace_id = '${WS}' and legacy_key like 'daily:%' and updated_by <> '${LEGACY_BY}';
select count(*) into v_m from daily.expenses where workspace_id = '${WS}' and legacy_key like 'daily-x:%' and updated_by <> '${LEGACY_BY}';
if v_n + v_m > 0 then raise exception '옮긴 뒤 W-HUB 에서 고친 옛 줄 %개 · 옛 비용 %개가 있어 되돌리지 않습니다.', v_n, v_m; end if;
select count(*) into v_n from daily.entries l join daily.entries p on p.id = l.pre_id where p.legacy_key like 'daily:%' and l.legacy_key is null;
if v_n > 0 then raise exception '옛 가등록에 W-HUB 에서 넣은 등록 줄 %개가 이어져 있어 되돌리지 않습니다.', v_n; end if;
update daily.entries set pre_id = null where workspace_id = '${WS}' and legacy_key like 'daily:%' and pre_id is not null;
with d as (delete from daily.entries where workspace_id = '${WS}' and legacy_key like 'daily:%' returning 1) select count(*) into v_n from d;
with d as (delete from daily.expenses where workspace_id = '${WS}' and legacy_key like 'daily-x:%' returning 1) select count(*) into v_m from d;
insert into _undo values (jsonb_build_object('entries', v_n, 'expenses', v_m));
with d as (delete from daily.baselines where workspace_id = '${WS}' and legacy_key like 'daily-b:%' returning 1) select count(*) into v_n from d;
with d as (delete from daily.month_close where workspace_id = '${WS}' and closed_by = '${LEGACY_BY}' returning 1) select count(*) into v_m from d;
update _undo set r = r || jsonb_build_object('bases', v_n, 'closes', v_m);
insert into daily.change_log (workspace_id, target, kind, after, email) select '${WS}', 'entry', 'undo', r, '${LEGACY_BY}' from _undo;
`;

const job: Job = {
  id: "daily",
  source: "일일보고서(운영실 시트) 받은 엑셀",
  target: "daily.entries · daily.expenses · daily.baselines · daily.month_close",
  extract: "",
  load,
  plpgsql: true,
  checkTarget,
  plan,
  undo,
  liveConfirm: LIVE_OK,
};
export default job;
