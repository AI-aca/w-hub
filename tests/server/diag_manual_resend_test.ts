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

// 같은 기록을 한 번 더 넣기(목록 90번): 막지 않고 한 번 묻는다. 화면이 dup_ok: false 를 보낸 때만 — 보내지 않는 옛 화면은 물음을 몰라 전처럼 넣는다
const dup = async (v: J, more: J = {}) => ok200(await put(v, { client_key: key(), dup_ok: false, ...more }));
Deno.test({ name: "같은 시험지에 이름 · 응시일 · 총점이 같은 기록이 있으면 넣지 않고 묻는다 · 넣겠다고 하면 같은 열쇠로 하나 더 · 그 뒤 다시 보낸 것은 묻지 않음", ...opts, fn: async () => {
  const n = "가상둘째같음", a = await dup({ ...vals(n, 2), class_name: "가상A반" }), k = key(); eq(a.need_ack, undefined, "처음");
  const r = await dup({ ...vals(n, 2), grade: "중3" }, { client_key: k }), { at, ...had } = r.ask_dup ?? {};
  eq([r.need_ack, r.id, had, await rows(n)], [true, undefined, { grade: "중2", class_name: "가상A반", n: 1 }, [[a.id, 2]]], "넣지 않고 물음");
  eq(Math.abs(Date.now() - Date.parse(at)) < 120_000, true, `넣은 때 ${at}`);
  const b = await dup({ ...vals(n, 2), grade: "중3" }, { client_key: k, dup_ok: true }); eq(await rows(n), [[a.id, 2], [b.id, 2]], "하나 더");
  const c = await dup({ ...vals(n, 2), grade: "중3" }, { client_key: k }); eq([c.again, c.id, c.need_ack, (await rows(n)).length], [true, b.id, undefined, 2], "같은 보냄");
  const d = (await dup(vals(n, 2))).ask_dup; eq([d.n, d.grade, d.class_name], [2, "중3", ""], "여럿이면 마지막에 넣은 것과 건수");
}});

Deno.test({ name: "이름 · 응시일 · 총점 가운데 하나라도 다르거나 · 다른 시험지거나 · 지운 기록이면 묻지 않음 · 응시일이 없는 것끼리와 입력 꼴이 다른 것은 물음 · dup_ok 를 보내지 않는 옛 화면은 전처럼 넣음", ...opts, fn: async () => {
  const n = "가상셋째같음", a = await dup(vals(n, 2)), ask = async (v: J, more: J = {}) => (await dup(v, more)).ask_dup?.n ?? 0;
  eq([await ask(vals(n, 2)), await ask(vals(n, 3)), await ask({ ...vals(n, 2), test_date: "2026-12-02" }), await ask({ ...vals(n, 2), test_date: null }), await ask(vals(`${n}둘`, 2))], [1, 0, 0, 0, 0], "점수 · 날짜 · 이름");
  eq(await ask({ ...vals(n, 2), test_date: null }), 1, "응시일이 없는 것끼리");
  const other = await paper("가상 다른 시험지"); eq(await ask(vals(n, 2), { paper_id: other.pid }), 0, "다른 시험지");
  const two = P.q as number[], it = { ...vals("가상꼴", 2), mode: "items", sections: {}, items: { [two[0]]: 2 } }, t = (await dup(it)).id as number;
  const [{ total }] = await sql`select total_score::float8 as total from assess.attempts where id = ${t}`; eq(total, 2);
  eq([await ask(it), await ask(vals("가상꼴", 2))], [1, 1], "문항별 · 영역별");
  await sql`update assess.attempts set deleted_at = now() where id = ${a.id}`; eq(await ask(vals(n, 2)), 0, "지운 기록");
  eq([(await put(vals(n, 2), { client_key: key() })).json.need_ack, (await rows(n)).filter((x) => x[1] === 2).length], [undefined, 5], "옛 화면(날짜 다른 것 · 날짜 없는 것 · 다른 시험지 · 지운 뒤 넣은 것에 하나 더)");
  eq((await put(vals(n, 999), { client_key: key(), dup_ok: false })).status, 400, "만점 넘는 점수는 전처럼 거절");
}});

Deno.test({ name: "답을 못 받은 앞 기록을 고치는 길은 그대로: 이름만 같으면 같은 학생인지 묻고(중복 물음 아님) · 점수를 고쳐 다시 넣으면 묻지 않고 그 기록을 고침", ...opts, fn: async () => {
  const n = "가상넷째같음", k = key(), a = await dup(vals(n, 1), { client_key: k });
  const r = await dup({ ...vals(n, 1), class_name: "가상A반" }, { was_keys: [k] }); eq([r.ask_same, r.ask_dup], [true, undefined]);
  await dup(vals(n, 3)); const c = await dup(vals(n, 3), { was_keys: [k] }); eq([c.need_ack, c.id, (await rows(n)).map((x) => x[1])], [undefined, a.id, [3, 3]]);
}});

Deno.test({ name: "치우기", ...opts, fn: async () => { await sql.end(); }});
