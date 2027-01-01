// 학생이 풀고 있는 시험지를 선생님이 고칠 때 한 번 묻기(lib/diag_taking.ts).
//   ① 고치기 · 순서 · 더하기 · 삭제 · 비우기 · 시험지 삭제: 풀고 있는 수를 알리고 저장하지 않음 → 그 수를 알고 다시 보내면 저장 · 그사이 늘면 새 수로 다시 물음
//   ② 답과 채점에 닿지 않는 칸(영역 · 난이도)만 고치면 묻지 않음 · 바뀐 것만 알림 ③ 세는 기준 = 서버가 답을 받아 주는 응시(한도의 양쪽) ④ taking 을 모르는 앞 화면은 409
// 로컬 Postgres(db_reset 뒤) + 가짜 구글 · 가짜 파일 저장소. 자료는 모두 지어낸 가상 자료.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual as eq, match } from "node:assert";
import { type J, no, ok200, opts, world } from "./diag_world.ts";
import { aiIdle } from "../../supabase/functions/api/lib/diag_ai.ts";

const Wd = await world(8119, 8120);
const { sql, call, W, key, accounts, paper, issue, begin } = Wd;
const parts = async (pid: number) => ok200(await W("owner", "bankQuestions", { paper_id: pid })).questions as J[];
const qOf = async (pid: number, id: number) => (await parts(pid)).find((x) => x.id === id)!;
const edit = async (pid: number, id: number, v: J, o: J = { taking: 0 }) => { const q = await qOf(pid, id); return await W("owner", "bankQuestionSave", { id, ver: q.ver, values: { ...q, ...v }, ...o }); };
const verOf = async (pid: number) => (await sql`select ver from bank.papers where id = ${pid}`)[0].ver as number;
/** 저장하지 않고 물은 답은 수와 까닭뿐(목록을 싣지 않아 화면이 저장된 줄 알 수 없음) */
const asked = (r: J, n: number, what: string[]) => eq(r, { ok: true, taking: n, what });

Deno.test({ name: "준비: 계정", ...opts, fn: async () => { await accounts("dt"); }});

Deno.test({ name: "① 고치기: 묻기 → 알고 다시 보내면 저장 · 그사이 한 명 늘면 새 수로 다시 물음 · 풀고 있는 학생이 없으면 묻지 않음", ...opts, fn: async () => {
  const p = await paper("가상 묻기 하나");
  eq(ok200(await edit(p.pid, p.q[0], { answer: "3" })).taking, undefined, "아무도 풀지 않음");
  await issue(p.pid, "가상아직");
  eq(ok200(await edit(p.pid, p.q[0], { answer: "2" })).taking, undefined, "코드만 받고 시작하지 않음");
  await begin(p.pid, "가상하나");
  asked(ok200(await edit(p.pid, p.q[0], { answer: "1" })), 1, ["answer"]);
  eq((await qOf(p.pid, p.q[0])).answer, "2", "저장하지 않음");
  await begin(p.pid, "가상둘");
  asked(ok200(await edit(p.pid, p.q[0], { answer: "1" }, { taking: 1 })), 2, ["answer"]);
  eq((await qOf(p.pid, p.q[0])).answer, "2");
  eq(ok200(await edit(p.pid, p.q[0], { answer: "1" }, { taking: 2 })).taking, undefined);
  eq((await qOf(p.pid, p.q[0])).answer, "1", "알고 다시 보내면 저장");
  eq(ok200(await edit(p.pid, p.q[0], { answer: "2" }, { taking: 5 })).taking, undefined, "그사이 줄었으면 다시 묻지 않음");
  // 다른 시험지의 응시는 세지 않음
  const p2 = await paper("가상 묻기 다른 시험지");
  eq(ok200(await edit(p2.pid, p2.q[0], { answer: "1" })).taking, undefined);
}});

Deno.test({ name: "② 무엇이 달라지는지: 바뀐 것만 · 영역 · 난이도만 고치거나 그대로 저장하면 묻지 않음 · 맨 뒤에 보기를 더하면 자리가 그대로", ...opts, fn: async () => {
  const p = await paper("가상 묻기 까닭"), [q1, q2] = p.q;
  await begin(p.pid, "가상까닭");
  for (const [id, v, what] of [
    [q1, { answer: "1,2" }, ["answer"]], [q2, { answer: "pear" }, ["answer"]], [q2, { model_answer: "가상 다른 모범" }, ["answer"]],
    [q1, { choices: ["나", "가", "다"] }, ["choices"]], [q1, { choices: ["가", "나"] }, ["choices"]], [q1, { choices: ["나", "가", "다"], answer: "1" }, ["answer", "choices"]],
    [q1, { choices: ["가", "나", "다", "라"] }, ["text"]], [q1, { score: 5 }, ["score"]], [q1, { title_html: "가상 다른 질문" }, ["text"]], [q1, { passage_html: "가상 지문" }, ["text"]], [q1, { label_type: "alpha" }, ["text"]],
    [q1, { qtype: "주관형", choices: [], answer: "apple" }, ["answer", "choices"]], [q1, { score: 5, title_html: "가상 다른 질문" }, ["score", "text"]],
  ] as [number, J, string[]][]) asked(ok200(await edit(p.pid, id, v)), 1, what);
  for (const v of [{}, { section: "Reading" }, { difficulty: "하" }, { sub_type: "가상 세부" }]) eq(ok200(await edit(p.pid, q1, v)).taking, undefined, JSON.stringify(v));
  eq((await qOf(p.pid, q1)).difficulty, "하", "묻지 않고 저장됨");
  // 새 문항 하나 만들기는 묻지 않음(풀고 있는 학생에게 닿지 않음)
  eq(ok200(await W("owner", "bankQuestionSave", { paper_id: p.pid, client_key: key(), taking: 0, values: { ...(await qOf(p.pid, q1)), id: undefined, bundle_id: null } })).taking, undefined);
}});

Deno.test({ name: "① 순서 · 한꺼번에 더하기(같은 열쇠로 다시 보냄) · 삭제 · 비우기 · 시험지 삭제: 묻고, 알고 다시 보내면 됨", ...opts, fn: async () => {
  const p = await paper("가상 묻기 여럿"), nos = async () => (await parts(p.pid)).map((x) => x.id as number);
  await begin(p.pid, "가상여럿");
  const go = async (action: string, body: J, what: string, left: () => Promise<unknown>) => {
    const was = await left();
    asked(ok200(await W("owner", action, { ...body, taking: 0 }), action), 1, [what]);
    eq(await left(), was, `${action}: 묻는 동안 그대로`);
    const trash = (await sql`select count(*)::int as n from bank.trash where paper_id = ${p.pid}`)[0].n;
    const r = ok200(await W("owner", action, { ...body, taking: 1 }), action);
    eq([r.taking, r.conflict], [undefined, undefined], action);
    return { was, r, trash };
  };
  const [a, b, c, d] = p.q;
  await go("bankQuestionMove", { id: a, ver: (await qOf(p.pid, a)).ver, to: 2 }, "move", nos);
  eq(await nos(), [b, a, c, d]);
  eq(ok200(await W("owner", "bankQuestionMove", { id: a, ver: (await qOf(p.pid, a)).ver, to: 2, taking: 0 })).taking, undefined, "같은 자리는 묻지 않음");
  const bulk = { paper_id: p.pid, client_key: key(), bundles: [], questions: [{ values: { section: "Reading", qtype: "주관형", difficulty: "중", score: 1, title_html: "가상 더한 질문", answer: "x" }, bundle: null }] };
  await go("bankQuestionBulk", bulk, "add", nos);
  eq((await nos()).length, 5);
  ok200(await W("owner", "bankQuestionBulk", { ...bulk, taking: 0 })); // 답을 잃고 다시 보냄 — 이미 들어갔으니 묻지도 더하지도 않음
  eq((await nos()).length, 5);
  await go("bankQuestionDelete", { id: d, ver: (await qOf(p.pid, d)).ver }, "delete", nos);
  eq((await nos()).includes(d), false);
  const n = (await sql`select (select count(*)::int from bank.questions where paper_id = ${p.pid}) as q, (select count(*)::int from bank.bundles where paper_id = ${p.pid}) as b`)[0];
  await go("bankPaperClear", { id: p.pid, ver: await verOf(p.pid), q_count: n.q, bundle_count: n.b }, "clear", nos);
  eq(await nos(), []);
  await go("bankPaperDelete", { id: p.pid, ver: await verOf(p.pid) }, "paper", async () => (await sql`select deleted_at from bank.papers where id = ${p.pid}`)[0].deleted_at);
  eq((await sql`select deleted_at is not null as d from bank.papers where id = ${p.pid}`)[0].d, true);
}});

Deno.test({ name: "③ 세는 기준 = 서버가 답을 받아 주는 응시: 한도의 양쪽에서 저장(diagSave)과 묻기가 같음 · 제한 없음은 24시간 · 그만둠 · 이어하기 코드는 세고 제출 · 폐기는 세지 않음", ...opts, fn: async () => {
  const p = await paper("가상 묻기 기준", 30), s = await begin(p.pid, "가상기준");
  const count = async (pid = p.pid, q = p.q[0]) => { const r = ok200(await edit(pid, q, { title_html: `가상 ${key()}` })); return r.taking ?? 0; };
  const started = (id: number, sec: number) => sql.begin(async (tx) => {
    await tx`update assess.diag_sessions set started_at = now() - ${sec} * interval '1 second' where id = ${id}`;
  });
  const save = async () => (await call({ action: "diagSave", session: s.session, answers: { [p.q[1]]: "가상 답" } })).status;
  await started(s.id, 30 * 60 + 40); // 제한 시간은 지났고 여유 60초 안
  eq([await save(), await count()], [200, 1]);
  await started(s.id, 30 * 60 + 80); // 여유까지 지남
  eq([await save(), await count()], [409, 0], "답을 받지 않으면 세지 않음");
  eq((await sql`select a.status from assess.attempts a where id = ${s.attempt}`)[0].status, "in_progress", "내지 않은 채 남은 응시");
  // 그만둠 · 이어하기 코드 줌
  const s2 = await begin(p.pid, "가상기준둘");
  ok200(await call({ action: "diagSave", session: s2.session, quit: true, answers: {} }));
  eq(await count(), 1, "그만둠(이어하기 가능)");
  ok200(await W("de", "diagSessionResume", { id: s2.id }));
  eq(await count(), 1, "이어하기 코드 줌");
  await started(s2.id, 30 * 60 + 80);
  eq(await count(), 0, "그만둔 뒤 한도가 지남");
  // 제출 · 폐기
  const s3 = await begin(p.pid, "가상기준셋"), s4 = await begin(p.pid, "가상기준넷");
  eq(await count(), 2);
  ok200(await call({ action: "diagSubmit", session: s3.session }));
  eq(await count(), 1);
  ok200(await W("de", "diagSessionRevoke", { id: s4.id }));
  eq(await count(), 0);
  // 제한 없음
  const u = await paper("가상 묻기 제한 없음", 0), t = await begin(u.pid, "가상제한없음");
  await started(t.id, 24 * 3600 - 60);
  eq(await count(u.pid, u.q[0]), 1);
  await started(t.id, 24 * 3600 + 60);
  eq(await count(u.pid, u.q[0]), 0);
}});

Deno.test({ name: "④ taking 을 모르는 앞 화면(새로 고치지 않은 탭): 풀고 있으면 409 로 막고 아무도 없으면 지금처럼 저장 · 틀린 값은 400", ...opts, fn: async () => {
  const p = await paper("가상 묻기 앞 화면");
  ok200(await edit(p.pid, p.q[0], { answer: "1" }, {}));
  await begin(p.pid, "가상앞화면");
  const r = no(await edit(p.pid, p.q[0], { answer: "2" }, {}), 409);
  match(r.error, /지금 풀고 있는 학생 1명/);
  eq([r.code, (await qOf(p.pid, p.q[0])).answer], ["taking", "1"]);
  no(await edit(p.pid, p.q[0], { answer: "2" }, { taking: "가상" }), 400);
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await aiIdle(); await sql.end(); }});
