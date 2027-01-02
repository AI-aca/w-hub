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

Deno.test({ name: "답을 잃은 뒤 그사이 배점이 바뀐 시험지: 학급만 고쳐 다시 넣으면 총점 그대로 · 삭제한 시험지여도 들어간 기록은 고침 · 새로는 못 넣음", ...opts, fn: async () => {
  const p = await paper("가상 바뀔 시험지"), g = p.q[3], put2 = (v: J, more: J) => W("de", "diagManualSave", { paper_id: p.pid, values: v, ...more });
  const items = (o: J = {}) => ({ taker_name: "가상넷", grade: "중2", class_name: "", test_date: "2026-12-01", mode: "items", items: { [p.q[0]]: 2, [g]: 1 }, ...o });
  const now = async () => (await sql`select id::int as id, class_name as c, total_score::float8 as t, max_score::float8 as m from assess.attempts where taker_name = '가상넷' and deleted_at is null`).map((r) => [r.id, r.c, r.t, r.m]);
  const [k, k2] = [key(), key()], a = ok200(await put2(items(), { client_key: k }));
  const q = (ok200(await W("owner", "bankQuestions", { paper_id: p.pid })).questions as J[]).find((x) => x.id === g)!;
  ok200(await W("owner", "bankQuestionSave", { id: g, ver: q.ver, values: { ...q, score: 2 } }));
  ok200(await put2(items({ class_name: "가상A반" }), { client_key: k2, was_keys: [k], same_student: true }));
  eq(await now(), [[a.id, "가상A반", 3, 10]]);
  ok200(await W("owner", "bankPaperDelete", { id: p.pid, ver: (ok200(await W("owner", "bankPapers")).rows as J[]).find((x) => x.id === p.pid)!.ver }));
  ok200(await put2(items({ class_name: "가상B반" }), { client_key: key(), was_keys: [k, k2], same_student: true }));
  eq(await now(), [[a.id, "가상B반", 3, 10]]);
  eq((await put2(items({ taker_name: "가상다섯" }), after(key()))).status, 400);
}});

Deno.test({ name: "이름이 같아도 학년이나 학급이 다르면 고치지 않고 묻는다 · 같은 학생이면 고침 · 다른 학생이면 둘 다 남음", ...opts, fn: async () => {
  for (const [name, diff] of [["가상학년", { grade: "중3" }], ["가상학급", { class_name: "가상A반" }]] as [string, J][]) {
    const k = key(), a = ok200(await put(vals(name, 1), { client_key: k })), v = { ...vals(name, 3), ...diff }, k2 = key();
    const r = ok200(await put(v, { client_key: k2, was_keys: [k] }));
    eq([r.ask_same, r.need_ack, r.had, await rows(name)], [true, true, { grade: "중2", class_name: "", total: 1 }, [[a.id, 1]]], "앞 기록 그대로 · 저장 안 됨 표시(need_ack)");
    eq(ok200(await put(v, { client_key: k2, was_keys: [k], same_student: true })).need_ack, undefined);
    eq(await rows(name), [[a.id, 3]], "같은 학생");
  }
  const k = key(), k2 = key(), a = ok200(await put(vals("가상동명", 1), { client_key: k })), v = { ...vals("가상동명", 2), class_name: "가상B반" };
  eq(ok200(await put(v, { client_key: k2, was_keys: [k] })).ask_same, true);
  const b = ok200(await put(v, { client_key: k2 })); eq(b.need_ack, undefined);
  eq(await rows("가상동명"), [[a.id, 1], [b.id, 2]], "다른 학생");
  // 앞 기록이 들어가지 않았으면 물을 것이 없다
  eq(ok200(await put({ ...vals("가상없던", 2), grade: "중3" }, after(key()))).ask_same, undefined); eq((await rows("가상없던")).length, 1);
}});

Deno.test({ name: "치우기", ...opts, fn: async () => { await sql.end(); }});
