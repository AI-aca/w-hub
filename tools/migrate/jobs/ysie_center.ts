// 외고·국제고 옮기기(7-C) — 센터 옛 이름 더하기(--center-alias=<옛 센터 글자>).
//   옛 사이트의 센터 글자가 작업공간 B 센터의 이름과 다르면 학생이 한 명도 들어가지 않는다(review_center). 이 옵션을 주면 넣기와 같은 거래 안에서
//   그 글자를 센터의 옛 이름 목록(org.centers.aliases, 0021)에 더하고 옮긴다. 센터 이름은 바꾸지 않는다. 글자는 코드에 적지 않고 명령에서 받는다(공개 저장소).
//   더한 이름은 core.migration_rows 에 'cen:<센터 번호>:<글자 md5>' 로 적어 두고, 되돌리기는 그 줄이 있는 이름만 뺀다 — 원래 있던 이름은 적지 않으므로 건드리지 않는다.
import { ROWS } from "./admission_common.ts";
import { SRC, WS_B } from "./ysie_src.ts";

const TEXT = `(select d->'opts'->>'center_alias' from _in)`;
const ONLY_CENTER = `(select case when count(*) = 1 then min(id) end from org.centers where workspace_id = '${WS_B}' and kind = 'current')`;
/** 옵션이 없으면 null. add = 더할 것 · have = 이미 지금 센터를 가리킴(더하지 않음) · 그 밖은 넣기가 멈추는 까닭 */
const CASE = String.raw`case when ${TEXT} is null then null
  when exists (select 1 from org.center_match('${WS_B}', ${TEXT}) m where m.kind = 'current') then 'have'
  when exists (select 1 from org.center_match('${WS_B}', ${TEXT}) m) then 'past_center'
  when ${ONLY_CENTER} is null then 'not_one_center'
  when not exists (select 1 from ${ROWS("student")} q where q.x->>'center' = ${TEXT}) then 'not_in_old_data'
  else 'add' end`;
/** 미리 보기의 학생 맞추기: 더할 이름을 이미 더한 것처럼 센다(넣기에서는 먼저 더하므로 쓰이지 않음) */
export const CENTER_ELSE = String.raw`case when x->>'center' = ${TEXT} and (${CASE}) = 'add' then ${ONLY_CENTER} end`;

const VIEW = (act: string, n: string) => String.raw`(select case when a is not null then jsonb_build_object('act', a, 'added', ${n}, 'words', case a
    when 'add' then '센터 옛 이름 ' || ${n} || ' 더함' when 'have' then '센터 옛 이름 0 더함(이미 이 센터를 가리킴)'
    when 'past_center' then '멈춤: 과거 자료용 센터의 이름이거나 옛 이름임' when 'not_one_center' then '멈춤: 사용 중 센터가 하나가 아님'
    else '멈춤: 옛 자료의 학생 가운데 이 센터 글자가 없음' end) end from (select ${act} as a) z)`;
/** 미리 보기 칸(옵션이 없으면 null) */
export const CENTER_PLAN = VIEW(`(${CASE})`, "(case when a = 'add' then 1 else 0 end)");
/** 실행 기록(report) 칸: 실제로 더한 수 */
export const CENTER_REPORT = VIEW("(select act from _cen)", "(select added from _cen)");

/** 넣기의 맨 앞(학생 맞추기 전). 맞지 않으면 멈춘다. 겹침은 DB 규칙(centers_alias_clash)도 한 번 더 막는다 */
export const CENTER_LOAD = String.raw`
create temp table _cen on commit drop as select (${CASE}) as act, 0 as added;
if (select act from _cen) not in ('add', 'have') then
  raise exception '센터 옛 이름(--center-alias)을 더할 수 없습니다(%). 아무것도 넣지 않았습니다.', (select act from _cen);
end if;
if (select act from _cen) = 'add' then
  with u as (update org.centers set aliases = array_append(aliases, ${TEXT}) where id = ${ONLY_CENTER} and not (${TEXT} = any(aliases)) returning id),
  s as (insert into core.migration_rows (job, key, fp, wid) select '${SRC}', 'cen:' || id || ':' || md5(${TEXT}), md5('1'), id from u
    on conflict (job, key) do update set updated_at = now() returning 1)
  update _cen set added = (select count(*) from s);
end if;`;

/** 되돌리기: 이 작업이 더한 이름만 뺀다(지문 줄도 함께 — 나중에 사람이 같은 이름을 더하면 그것은 사람의 것). UNDO_STATE 앞에 둔다 */
export const CENTER_UNDO = String.raw`
create temp table _uca on commit drop as select c.id, a.v from core.migration_rows m join org.centers c on c.id = m.wid and c.workspace_id = '${WS_B}', unnest(c.aliases) as a(v)
  where m.job = '${SRC}' and m.key = 'cen:' || c.id || ':' || md5(a.v);
for v_rec in select id, v from _uca loop
  update org.centers set aliases = array_remove(aliases, v_rec.v) where id = v_rec.id;
end loop;
delete from core.migration_rows where job = '${SRC}' and key like 'cen:%';`;
export const CENTER_UNDO_REPORT = "'center_alias_removed', (select count(*) from _uca)";
