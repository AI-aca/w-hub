// 물어보기(챗봇)가 못 찾은 물음을 남긴다(표 core.ask_misses, migration 0062). 이름 · 숫자 · 메일을 가린 글과 날짜만 — 누가 · 몇 시에 물었는지는 남기지 않는다.
//   같은 날 같은 물음은 한 줄, 하루 한도가 있고, 90일 지난 줄은 새 줄을 넣을 때 함께 지운다. 볼 수 없는 것을 물은 때는 남기지 않는다(안내가 빠진 것이 아니다).
import type { Tx } from "./db.ts";
import { hide, namesIn } from "./ask_ai.ts";

export const KEEP_DAYS = 90;
const DAY_MAX = 500;
export async function keepMiss(tx: Tx, ws: string, menu: string, kind: "near" | "none", q: string): Promise<void> {
  const s = hide(q, await namesIn(tx, q)).replace(/\d+/g, "[숫자]").replace(/\s+/g, " ").trim();
  if (!s) return;
  await tx`delete from core.ask_misses where day < (now() at time zone 'Asia/Seoul')::date - ${KEEP_DAYS}::int`;
  await tx`insert into core.ask_misses (workspace_id, menu, kind, q) select ${ws}, ${menu}, ${kind}, ${s}
    where (select count(*) from core.ask_misses where workspace_id = ${ws} and day = (now() at time zone 'Asia/Seoul')::date) < ${DAY_MAX} on conflict do nothing`;
}
