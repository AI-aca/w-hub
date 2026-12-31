// 점수 직접 넣기: 답만 끊긴 뒤 점수를 고쳐 다시 넣기(로컬 Postgres, db_reset 뒤 · 가짜 구글 · 가상 자료).
// 앞 기록은 서버에 들어갔는데 화면이 답을 못 받은 경우. 기록은 하나여야 하고 고친 점수가 남아야 하며, 그사이 다른 분이 고친 기록은 덮지 않는다.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual as eq } from "node:assert";
import { type J, ok200, opts, world } from "./diag_world.ts";

const { sql, W, key, accounts, paper } = await world(8107, 8108);
const P: J = {};
const vals = (name: string, reading: number): J => ({ taker_name: name, grade: "중2", class_name: "", test_date: "2026-12-01", mode: "sections", sections: { Reading: reading } });
const rows = async (name: string) => (await sql`select id::int as id, total_score::float8 as t from assess.attempts where taker_name = ${name} and deleted_at is null order by id`).map((r) => [r.id, r.t]);
const put = (v: J, more: J) => W("de", "diagManualSave", { paper_id: P.pid, values: v, ...more });
/** 고쳐 다시 보낼 때 화면이 같이 보내는 앞 열쇠 */
const after = (prev: string) => ({ client_key: key(), was_keys: [prev] });

Deno.test({ name: "준비: 계정 · 가상 시험지", ...opts, fn: async () => { await accounts("dg"); Object.assign(P, await paper("가상 다시 넣기 시험지")); }});

Deno.test({ name: "점수를 고쳐 다시 넣으면 기록 하나 · 고친 점수", ...opts, fn: async () => {
  const k = key(), a = ok200(await put(vals("가상하나", 1), { client_key: k })), b = ok200(await put(vals("가상하나", 3), after(k)));
  eq([b.id, await rows("가상하나")], [a.id, [[a.id, 3]]]);
}});

Deno.test({ name: "앞 저장이 고친 저장보다 늦게 도착해도 기록 하나 · 고친 점수", ...opts, fn: async () => {
  const k = key(), b = ok200(await put(vals("가상둘", 3), after(k))); ok200(await put(vals("가상둘", 1), { client_key: k }));
  eq(await rows("가상둘"), [[b.id, 3]]);
}});

Deno.test({ name: "그사이 다른 분이 고친 기록은 덮지 않고 알린다", ...opts, fn: async () => {
  const k = key(), a = ok200(await put(vals("가상셋", 1), { client_key: k }));
  const [{ ver }] = await sql`select ver from assess.attempts where id = ${a.id}`;
  eq(ok200(await W("owner", "diagManualSave", { id: a.id, ver, values: vals("가상셋", 2) })).id, a.id);
  const r = await put(vals("가상셋", 3), after(k));
  eq([r.status === 409 || r.json.conflict === true, await rows("가상셋")], [true, [[a.id, 2]]]);
}});

Deno.test({ name: "치우기", ...opts, fn: async () => { await sql.end(); }});
