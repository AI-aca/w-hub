// 온라인 진단: 화면을 연 사이 다른 분(또는 학생)이 바꾼 것을 모르고 누름(로컬 Postgres, db_reset 뒤 · 가짜 구글 · 가상 자료).
//   못 쓰게 하기 · 이어하기 코드 · 점수 직접 넣기는 아무것도 바꾸지 않고 되묻고, 문항 옮기기는 보던 이웃과 자리를 바꾼다. 본 판을 보내지 않는 옛 화면은 전처럼 된다.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual as eq } from "node:assert";
import { type J, no, ok200, opts, world } from "./diag_world.ts";

const { sql, call, W, key, accounts, paper, issue, begin } = await world(8107, 8108);
const P: J = {};
const sess = async (id: number) => (await sql`select status, ver, code_hash as h from assess.diag_sessions where id = ${id}`)[0];
const asked = (r: J) => [r.need_ack, r.ask_now, "code" in r];
const start = async (code: string, name: string) => ok200(await call({ action: "diagStart", code, name }));

Deno.test({ name: "준비: 계정 · 가상 시험지", ...opts, fn: async () => { await accounts("dv"); Object.assign(P, await paper("가상 바뀜 시험지")); }});

Deno.test({ name: "못 쓰게 하기: 코드만 준 줄을 보고 눌렀는데 학생이 시작했으면 끊지 않고 되물음 → 새 판으로 누르면 끊김 · 그대로면 바로 · 옛 화면은 전처럼", ...opts, fn: async () => {
  const c = await issue(P.pid, "가상시작"), saw = (await sess(c.id)).ver; await start(c.code, "가상시작");
  const r = ok200(await W("de", "diagSessionRevoke", { id: c.id, ver: saw })), row = (r.rows as J[]).find((x) => x.id === c.id)!;
  eq([...asked(r), row.status, (await sess(c.id)).status], [true, true, false, "active", "active"]);
  const done = ok200(await W("de", "diagSessionRevoke", { id: c.id, ver: row.ver })); eq([done.ask_now, (await sess(c.id)).status], [undefined, "revoked"]);
  eq(ok200(await W("de", "diagSessionRevoke", { id: c.id, ver: saw })).ask_now, undefined, "이미 못 쓰게 한 것은 묻지 않음");
  const d = await issue(P.pid, "가상그대로"); eq(ok200(await W("de", "diagSessionRevoke", { id: d.id, ver: (await sess(d.id)).ver })).ask_now, undefined); eq((await sess(d.id)).status, "revoked");
  const o = await issue(P.pid, "가상옛화면"); await start(o.code, "가상옛화면"); ok200(await W("de", "diagSessionRevoke", { id: o.id })); eq((await sess(o.id)).status, "revoked");
  no(await W("de", "diagSessionRevoke", { id: o.id, ver: "가" }), 200); // 이미 못 쓰게 한 줄이면 판을 보지 않는다
}});

Deno.test({ name: "이어하기 코드: 다른 분이 방금 준 것을 모르고 누르면 앞 코드를 살려 두고 되물음 → 새 판으로 누르면 새 코드 · 앞 코드는 못 씀", ...opts, fn: async () => {
  const s = await begin(P.pid, "가상겹침"), saw = (await sess(s.id)).ver, a = ok200(await W("owner", "diagSessionResume", { id: s.id, ver: saw })), h = (await sess(s.id)).h;
  const r = ok200(await W("de", "diagSessionResume", { id: s.id, ver: saw })); eq([...asked(r), (await sess(s.id)).h === h], [true, true, false, true]);
  eq(!!(await start(a.code, "가상겹침")).session, true, "앞 코드로 이어짐");
  const b = ok200(await W("de", "diagSessionResume", { id: s.id, ver: (await sess(s.id)).ver })), c = ok200(await W("de", "diagSessionResume", { id: s.id })); eq([typeof b.code, typeof c.code], ["string", "string"]);
  eq((await start(b.code, "가상겹침")).ok, false, "앞 코드"); eq(!!(await start(c.code, "가상겹침")).session, true, "마지막 코드");
}});

Deno.test({ name: "점수 직접 넣기: 보던 문항이 더해지거나 빠지거나 배점이 바뀌면 넣지 않고 되물음 · 그대로면 들어감 · 보내지 않으면(옛 화면) 전처럼", ...opts, fn: async () => {
  const p = await paper("가상 문항 바뀜"), qs = async () => (ok200(await W("owner", "bankQuestions", { paper_id: p.pid })).questions as J[]).map((q) => ({ ...q })) as J[];
  const seen = async () => Object.fromEntries((await qs()).map((q) => [q.id, q.score])), secs = async () => (await qs()).reduce((a: J, q) => ({ ...a, [q.section]: (a[q.section] ?? 0) + q.score }), { Vocabulary: 0 });
  const n = async () => (ok200(await W("de", "diagAttempts", { paper_id: p.pid })).rows as J[]).length;
  const put = async (o: J, v: J = {}) => ok200(await W("de", "diagManualSave", { client_key: key(), paper_id: p.pid, dup_ok: false, values: { taker_name: "가상점수", grade: "중2", class_name: "", test_date: "2026-12-01", mode: "items", items: { [p.q[0]]: 2 }, sections: {}, ...v }, ...o }));
  const SEC = { mode: "sections", items: {}, sections: { Reading: 1 } };
  const a0 = await seen(), s0 = await secs(), one = await put({ seen: a0 }), two = await put({ seen: s0 }, { ...SEC, taker_name: "가상영역" }); eq([typeof one.id, typeof two.id, await n()], ["number", "number", 2]);
  ok200(await W("owner", "bankQuestionSave", { paper_id: p.pid, client_key: key(), values: { section: "Vocabulary", qtype: "주관형", difficulty: "중", score: 5, title_html: "가상 더한 문항", answer: "가상" } }));
  for (const [s, v] of [[a0, {}], [s0, SEC]] as [J, J][]) { const r = await put({ seen: s }, { taker_name: "가상둘째", ...v }); eq([r.need_ack, r.ask_items, r.id], [true, true, undefined], "더함"); } eq(await n(), 2);
  const a1 = await seen(), g = (await qs()).find((q) => q.id === p.q[3])!; ok200(await W("owner", "bankQuestionSave", { id: g.id, ver: g.ver, values: { ...g, score: 2 } })); eq((await put({ seen: a1 }, { taker_name: "가상셋째" })).ask_items, true, "배점");
  const a2 = await seen(), w = (await qs()).find((q) => q.id === p.q[2])!; ok200(await W("owner", "bankQuestionDelete", { id: w.id, ver: w.ver })); eq((await put({ seen: a2 }, { taker_name: "가상넷째" })).ask_items, true, "뺌"); eq(await n(), 2);
  // 차례만 바뀐 것은 점수와 상관없다
  const m = (await qs())[2]; ok200(await W("owner", "bankQuestionMove", { id: m.id, ver: m.ver, over: p.q[0], dir: "up" })); eq(typeof (await put({ seen: await seen() }, { taker_name: "가상다섯" })).id, "number");
  // 넣은 기록 고치기: 점수를 그대로 두고 이름만 고치면 묻지 않고, 점수를 고치면 되묻는다
  const ver = async () => (await sql`select ver, total_score::float8 as t from assess.attempts where id = ${one.id}`)[0];
  eq((await put({ id: one.id, ver: (await ver()).ver, seen: a0 }, { taker_name: "가상이름만" })).id, one.id); eq((await ver()).t, 2);
  const e = await put({ id: one.id, ver: (await ver()).ver, seen: a0 }, { taker_name: "가상이름만", items: { [p.q[0]]: 1 } }); eq([e.ask_items, (await ver()).t], [true, 2]);
  eq((await put({ id: one.id, ver: (await ver()).ver, seen: await seen() }, { taker_name: "가상이름만", items: { [p.q[0]]: 1 } })).id, one.id); eq((await ver()).t, 1);
  eq(typeof (await put({}, { taker_name: "가상옛화면" })).id, "number"); no(await W("de", "diagManualSave", { client_key: key(), paper_id: p.pid, seen: [1], values: { taker_name: "가상", mode: "items", items: {}, test_date: null } }), 400, "꼴");
}});

Deno.test({ name: "점수 직접 넣기 고치기: 다른 시험지를 보며 보낸 저장은 막음(그 기록은 그대로) · 같은 시험지면 됨 · 시험지 번호를 안 보내는 옛 화면은 전처럼", ...opts, fn: async () => {
  const one = await paper("가상 고침 하나"), two = await paper("가상 고침 둘"), SEC = (taker_name: string, s: number): J => ({ taker_name, grade: "중2", class_name: "", test_date: "2026-12-01", mode: "sections", items: {}, sections: { Reading: s } });
  const a = ok200(await W("de", "diagManualSave", { client_key: key(), paper_id: one.pid, values: SEC("가상앞학생", 1) })).id as number, at = async () => (await sql`select taker_name as n, total_score::float8 as t, ver from assess.attempts where id = ${a}`)[0];
  const save = async (v: J, o: J = {}) => await W("de", "diagManualSave", { id: a, ver: (await at()).ver, values: v, ...o }), now = async () => { const r = await at(); return [r.n, r.t]; };
  eq(no(await save(SEC("가상새학생", 2), { paper_id: two.pid }), 409).code, "other_paper"); eq(await now(), ["가상앞학생", 1], "다른 시험지");
  ok200(await save(SEC("가상앞학생", 2), { paper_id: one.pid })); eq(await now(), ["가상앞학생", 2], "같은 시험지");
  ok200(await save(SEC("가상앞학생", 3))); eq(await now(), ["가상앞학생", 3], "옛 화면");
}});

Deno.test({ name: "문항 옮기기: 번호가 밀려도 보던 이웃과 바꿈 · 이웃이 빠졌으면 알리고 그대로 · 끌어 옮기기(먼 자리) · 차례만 바꾼 문항의 글은 그대로 저장됨 · 옛 화면(to)", ...opts, fn: async () => {
  const p = await paper("가상 차례 시험지"), [a, b, c, d] = p.q as number[], all = async () => ok200(await W("owner", "bankQuestions", { paper_id: p.pid })).questions as J[], at = async (id: number) => (await all()).find((q) => q.id === id)!, ids = (r: J) => (r.questions as J[]).map((q) => q.id);
  const mv = async (id: number, over: number, dir: string, o: J = {}) => ok200(await W("owner", "bankQuestionMove", { id, ver: (await at(id)).ver, over, dir, ...o }));
  eq(ids(await mv(b, c, "down")), [a, c, b, d]); eq(ids(await mv(b, c, "up")), [a, b, c, d]); eq(ids(await mv(d, a, "up")), [d, a, b, c]); eq(ids(await mv(d, c, "down")), [a, b, c, d]);
  ok200(await W("owner", "bankQuestionDelete", { id: a, ver: (await at(a)).ver })); eq(ids(await mv(b, c, "down", { to: 3 })), [c, b, d], "앞 문항이 빠져도 바로 아래로");
  const gone = await mv(c, a, "up"); eq([gone.conflict, ids(gone)], [true, [c, b, d]], "이웃이 빠짐"); eq((await mv(c, b, "up")).same, true, "이미 그 차례");
  const was = await at(d); ok200(await W("owner", "bankQuestionMove", { id: d, ver: was.ver, to: 1 })); eq(ids({ questions: await all() }), [d, c, b], "옛 화면");
  const s = ok200(await W("owner", "bankQuestionSave", { id: d, ver: was.ver, values: { ...was, title_html: "가상 쓰던 글" } })); eq([s.conflict, (await at(d)).title_html, (await at(d)).no], [undefined, "가상 쓰던 글", 1]);
  eq(ok200(await W("owner", "bankQuestionSave", { id: d, ver: was.ver, values: { ...was, title_html: "가상 늦은 글" } })).conflict, true, "글을 고친 것은 전처럼 알림");
  no(await W("owner", "bankQuestionMove", { id: d, ver: (await at(d)).ver, over: c, dir: "left" }), 400);
}});
