// 온라인 진단·문제은행 잠금 차례(lib/diag_locks.ts) 시험 — 예전에 서로 거꾸로 잠가 교착(40P01)이 나던 짝마다 두 접속을 일부러 겹친다.
//   겹치는 법: 시험 접속(T)이 한쪽 동작이 중간에 잡는 잠금을 먼저 쥐고 있다가, 두 동작이 모두 기다리는 것(pg_locks)을 본 뒤 놓는다.
//   그러면 예전 차례에서는 반드시 서로 기다리는 순서가 되고(고치기 전에 이 파일로 40P01·500 을 재현함 — PR 본문에 결과), 고친 차례에서는 둘 다 끝난다.
//   교착은 Postgres 가 1초(deadlock_timeout) 뒤에 알아채므로 한 시험이 1~2초 걸린다. 자료는 모두 지어낸 가상 자료.
// 로컬 Postgres(db_reset 뒤) + 가짜 구글·가짜 파일 저장소·가짜 AI.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual as eq } from "node:assert";
import { AI, type J, ok200, opts, world, WS } from "./diag_world.ts";
import { race, type Res } from "./race.ts";
import type postgres from "postgres";

const Wd = await world(8111, 8112);
const { aiGradeAttempt, aiIdle } = await import("../../supabase/functions/api/lib/diag_ai.ts"); // 가짜 세계(환경) 뒤에 들임
const { toTrashQuestion } = await import("../../supabase/functions/api/lib/bank_trash.ts");
const { lockPaper } = await import("../../supabase/functions/api/lib/bank_data.ts");
const { sql, W, call, key, accounts, paper, begin } = Wd;
type Tx = postgres.TransactionSql;

/** 기다리는(아직 못 잡은) 잠금이 n 개 이상이 될 때까지 */
async function waiting(n: number, what: string) {
  for (let i = 0; i < 400; i++) {
    const [{ c }] = await sql`select count(*)::int as c from pg_locks where not granted`;
    if (c >= n) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`기다림이 ${n}개가 되지 않음: ${what}`);
}
/** T 가 gate 를 쥔 채 first 를 들여보내 기다리게 하고, second 를 들여보내 기다리게 한 뒤 놓는다 → 두 응답 */
async function overlap(gate: (tx: Tx) => Promise<unknown>, first: () => Promise<Res>, second: () => Promise<Res>, after?: (tx: Tx) => Promise<unknown>) {
  let a: Promise<Res> | null = null, b: Promise<Res> | null = null;
  await sql.begin(async (tx) => {
    await gate(tx);
    a = first();
    await waiting(1, "첫 동작");
    b = second();
    await waiting(2, "둘째 동작");
    if (after) await after(tx);
  });
  return [await a!, await b!];
}
const okBoth = (rs: Res[], m: string) => rs.forEach((r, i) => eq(r.status, 200, `${m} ${i + 1}번째: ${JSON.stringify(r.json).slice(0, 300)}`));
const verOf = async (pid: number) => (await sql`select ver from bank.papers where id = ${pid}`)[0].ver as number;
const QV = { section: "Reading", qtype: "객관형", difficulty: "중", score: 1, title_html: "가상 겹침 문항", choices: ["가", "나"], answer: "1" };

Deno.test({ name: "준비: 계정", ...opts, fn: async () => { await accounts("dlk"); } });

// Rv285 1: 비우기(예전: 시험지 줄 FOR UPDATE → 시험지 잠금)가 문항 저장(시험지 잠금 → 문항 넣기 = 시험지 줄 FOR KEY SHARE)과 겹침
for (const clear of ["bankRecordsClear", "bankPaperClear"]) {
  Deno.test({ name: `교착 없음(Rv285 1): 새 문항 저장이 시험지 잠금을 쥔 사이 ${clear} → 둘 다 끝남`, ...opts, fn: async () => {
    const name = `가상 겹침 저장 ${clear}`;
    const P = await paper(name);
    const ck = key();
    const rs = await overlap(
      (tx) => tx`select pg_advisory_xact_lock(hashtext(${`resend|bankQuestionSave|${WS}|${ck}`}))`, // 문항 저장이 시험지 잠금 다음에 잡는 다시 보내기 잠금
      () => W("owner", "bankQuestionSave", { paper_id: P.pid, client_key: ck, values: QV }),
      async () => W("owner", clear, clear === "bankRecordsClear" ? { id: P.pid, name } : { id: P.pid, ver: await verOf(P.pid) }),
    );
    okBoth(rs, clear);
  }});
  Deno.test({ name: `교착 없음(Rv285 1): 문항 되살리기가 시험지 잠금을 쥔 사이 ${clear} → 둘 다 끝남`, ...opts, fn: async () => {
    const name = `가상 겹침 되살리기 ${clear}`;
    const P = await paper(name);
    const q = (await sql`select id::int as id, ver from bank.questions where id = ${P.q[3]}`)[0];
    ok200(await W("owner", "bankQuestionDelete", { id: q.id, ver: q.ver }));
    const [t] = await sql`select id::int as id from bank.trash where paper_id = ${P.pid} and kind = 'question'`;
    const rs = await overlap(
      (tx) => tx`select id from bank.trash where id = ${t.id} for update`, // 되살리기가 시험지 잠금 다음에 잡는 상자 줄
      () => W("owner", "bankTrashRestore", { id: t.id }),
      async () => W("owner", clear, clear === "bankRecordsClear" ? { id: P.pid, name } : { id: P.pid, ver: await verOf(P.pid) }),
    );
    okBoth(rs, clear);
  }});
  Deno.test({ name: `교착 없음(Rv285 1): 문항 삭제(상자 줄 넣기 = 시험지 외래 키)가 시험지 잠금을 쥔 사이 ${clear} → 둘 다 끝남`, ...opts, fn: async () => {
    const name = `가상 겹침 삭제 ${clear}`;
    const P = await paper(name);
    let c: Promise<Res> | null = null;
    await sql.begin(async (tx) => { // 문항 삭제(bankQuestionDelete)와 같은 차례를 시험 접속이 밟는다: 시험지 잠금 → 상자 줄 넣기 → 문항 지우기
      await lockPaper(tx as never, P.pid);
      c = W("owner", clear, clear === "bankRecordsClear" ? { id: P.pid, name } : { id: P.pid, ver: await verOf(P.pid) });
      await waiting(1, "비우기");
      await toTrashQuestion(tx as never, WS, P.pid, P.q[3], "가상@test.kr");
      await tx`delete from bank.questions where id = ${P.q[3]}`;
    });
    okBoth([await c!], clear);
  }});
}

// Rv285 2: 학생 기록 비우기(예전: 응시 줄 → 입장 코드 줄)와 학생 제출(입장 코드 줄 → 응시 줄)이 겹침 — 제출은 끝까지, 비우기도 끝남
Deno.test({ name: "교착 없음(Rv285 2): 학생 제출이 입장 코드 줄을 쥔 사이 학생 기록 비우기 → 제출 성공(답 남음) · 비우기 성공", ...opts, fn: async () => {
  const name = "가상 겹침 제출";
  const P = await paper(name);
  const b = await begin(P.pid, "가상겹침학생");
  const rs = await overlap(
    (tx) => tx`select 1 from assess.item_scores where attempt_id = ${b.attempt} for update`, // 제출이 입장 코드 줄 다음에 고치는 답 칸
    () => call({ action: "diagSubmit", session: b.session, answers: { [P.q[1]]: "apple" } }),
    () => W("owner", "bankRecordsClear", { id: P.pid, name }),
  );
  okBoth(rs, "제출 · 비우기");
  const [a] = await sql`select a.status, a.deleted_at is not null as gone, s.answer from assess.attempts a join assess.item_scores s on s.attempt_id = a.id
    join assess.items i on i.id = s.item_id where a.id = ${b.attempt} and i.bank_question_id = ${P.q[1]}`;
  eq([a.status, a.gone, a.answer], ["submitted", true, "apple"], "제출이 먼저 끝나고 비우기가 그 응시를 지움(답은 그대로)");
}});

// Rv287 L1: 응시 하나 되살리기는 그 응시가 든 비우기 묶음이 숨긴 다른 입장 코드 줄(6)까지 잡는다 — 응시 줄(9)을 쥐기 전에 잡아야 한다.
//   예전에는 응시 줄을 잠근 뒤 restoreAttempts 가 숨긴 코드 줄을 기다렸다(9 → 6). 숨긴 코드 줄을 T 가 쥔 동안 되살리기가 응시 줄을 쥐고 있지 않은지 본다
Deno.test({ name: "차례(Rv287 L1): 응시 되살리기는 숨긴 입장 코드 줄을 응시 줄보다 먼저 잡음 · 놓으면 성공", ...opts, fn: async () => {
  const name = "가상 되살리기 차례";
  const P = await paper(name);
  const b = await begin(P.pid, "가상되살림학생");
  const c = ok200(await W("owner", "diagSessionIssue", { client_key: key(), paper_id: P.pid, taker_name: "가상안온학생", grade: "중2", class_name: "" }));
  ok200(await W("owner", "bankRecordsClear", { id: P.pid, name }));
  const [hid] = await sql`select id::int as id from assess.diag_sessions where paper_id = ${P.pid} and attempt_id is null and cleared_at is not null`;
  eq(!!hid && typeof c.code === "string", true, "비우기가 응시 전 코드를 숨김");
  const ver = (await sql`select ver from assess.attempts where id = ${b.attempt}`)[0].ver as number;
  let r: Promise<Res> | null = null, held = "";
  await sql.begin(async (tx) => {
    await tx`select id from assess.diag_sessions where id = ${hid.id} for update`;
    r = W("owner", "diagAttemptDelete", { id: b.attempt, ver, restore: true });
    await waiting(1, "되살리기");
    // 다른 접속에서 응시 줄을 기다리지 않고 잡아 본다 — 되살리기가 쥐고 있으면 55P03
    held = await sql.begin(async (t2) => { await t2`select id from assess.attempts where id = ${b.attempt} for update nowait`; return "free"; }).catch((e) => String(e?.code ?? e));
  });
  eq(held, "free", "숨긴 코드 줄을 기다리는 동안 응시 줄은 비어 있음");
  okBoth([await r!], "되살리기");
  const [a] = await sql`select deleted_at is null as back from assess.attempts where id = ${b.attempt}`;
  eq(a.back, true);
}});

// AI 채점 저장(예전: 점수 칸 → 합계 = 응시 줄)과 선생님 채점 저장(응시 줄 → 점수 칸)이 겹침
Deno.test({ name: "교착 없음: AI 채점 저장이 점수 칸을 쓰는 사이 선생님 채점 저장 → 둘 다 끝남", ...opts, fn: async () => {
  await sql`delete from core.settings where key in ('gemini_key', 'gemini_model')`;
  await sql`insert into core.settings (key, value) values ('gemini_key', '"test-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb)`;
  await sql`delete from ai.prompts where workspace_id = ${WS} and area = 'diag'`;
  for (const [k, t] of [["common", "가상 공통"], ["grade", "<<GRADE>>"]]) await sql`insert into ai.prompts (workspace_id, area, key, version, content) values (${WS}, 'diag', ${k}, 1, ${t})`;
  const P = await paper("가상 겹침 채점");
  const extra = ok200(await W("owner", "bankQuestionSave", { paper_id: P.pid, client_key: key(), values: { section: "Writing", qtype: "주관형", difficulty: "중", score: 4, title_html: "가상 작문 둘", answer: "", model_answer: "가상" } }));
  const q5 = (extra.questions as J[]).find((x) => !P.q.includes(x.id))!.id as number;
  const b = await begin(P.pid, "가상채점학생");
  AI.mode = "err";
  try {
    ok200(await call({ action: "diagSubmit", session: b.session, answers: { [P.q[2]]: "가상 작문", [q5]: "가상 작문 둘" } }));
    await aiIdle(); // AI 실패 → 두 작문 칸은 점수 빈 채
  } finally { AI.mode = "ok"; }
  AI.score = 2;
  const item = async (q: number) => (await sql`select s.item_id::int as id from assess.item_scores s join assess.items i on i.id = s.item_id where s.attempt_id = ${b.attempt} and i.bank_question_id = ${q}`)[0].id as number;
  const [x, y] = [await item(P.q[2]), await item(q5)];
  const ver = (await sql`select ver from assess.attempts where id = ${b.attempt}`)[0].ver as number;
  let ai: Promise<unknown> | null = null, g: Promise<Res> | null = null;
  await sql.begin(async (tx) => {
    await tx`select 1 from assess.item_scores where attempt_id = ${b.attempt} and item_id = ${y} for update`; // AI 가 둘째로 쓰는 칸
    ai = aiGradeAttempt(WS, b.attempt, Date.now() + 60_000).then((r) => ({ ok: r }), (e) => ({ err: String(e?.code ?? e) }));
    await waiting(1, "AI 채점 저장");
    g = W("owner", "diagGradeSave", { attempt_id: b.attempt, ver, scores: { [x]: 1 } });
    await waiting(2, "선생님 채점 저장");
  });
  const [ra, rg] = [await ai!, await g!];
  eq("ok" in (ra as J), true, `AI 채점 저장: ${JSON.stringify(ra)}`);
  okBoth([rg], "선생님 채점 저장");
}});

// 그래도 교착이 나면: 학생 답 저장은 거래를 통째로 다시 해 성공하고 답이 남는다(lib/registry.ts retry)
Deno.test({ name: "교착이 나도 답 저장은 다시 해서 성공 · 답이 남음", ...opts, fn: async () => {
  const P = await paper("가상 다시 하기");
  const b = await begin(P.pid, "가상다시학생");
  const [s] = await sql`select id::int as id from assess.diag_sessions where attempt_id = ${b.attempt}`;
  let save: Promise<Res> | null = null;
  await sql.begin(async (tx) => {
    await tx`set local deadlock_timeout = '10s'`; // 교착을 알아채는 쪽(먼저 1초가 되는 쪽)이 답 저장이 되게 — 시험 접속은 늦게 알아챔
    await tx`select 1 from assess.item_scores where attempt_id = ${b.attempt} for update`;
    save = call({ action: "diagSave", session: b.session, answers: { [P.q[1]]: "apple" } }); // 입장 코드 줄을 잡고 답 칸을 기다림
    await waiting(1, "답 저장");
    await tx`select 1 from assess.diag_sessions where id = ${s.id} for update`; // 거꾸로 잡아 교착 → 답 저장이 깨지고 다시 함
  });
  const r = await save!;
  eq([r.status, r.json.saved], [200, 1], JSON.stringify(r.json));
  const [a] = await sql`select s.answer from assess.item_scores s join assess.items i on i.id = s.item_id where s.attempt_id = ${b.attempt} and i.bank_question_id = ${P.q[1]}`;
  eq(a.answer, "apple");
}});

// 시험지 비우기(문항 줄 지우기)와 응시 시작(문항 줄 맞추기 = 문항 줄 외래 키 잠금)이 같은 순간 — 둘 다 문항 번호 차례로 잡는다(lib/diag_locks.ts 8).
//   옳은 답은 누가 문항 줄을 먼저 잡았는지에 따라 둘이다.
//     비우기가 먼저 → 비우기 200, 시작은 409 no_questions(빈 시험지로는 시작하지 않음). 응시 줄이 생기지 않고 코드도 그대로.
//     시작이 먼저 → 비우기는 409 taking(풀고 있는 학생이 있다고 알림, lib/diag_taking.ts). 시험지도 학생이 받은 문항도 그대로.
const startClear = async (name: string) => {
  const P = await paper(name);
  const c = ok200(await W("owner", "diagSessionIssue", { client_key: key(), paper_id: P.pid, taker_name: "가상시작학생", grade: "중2", class_name: "" }));
  return { P, ver: await verOf(P.pid), sid: c.id as number, start: () => call({ action: "diagStart", code: c.code as string, name: "가상시작학생" }, "10.9.9.8") };
};
type StartClear = Awaited<ReturnType<typeof startClear>>;
const clearIt = (x: StartClear, more: J = {}) => W("owner", "bankPaperClear", { id: x.P.pid, ver: x.ver, ...more });
const leftOf = async (x: StartClear) => (await sql`select id::int as id from bank.questions where paper_id = ${x.P.pid} order by no`).map((r) => r.id as number);
const seenOf = async (start: Res) => (ok200(await call({ action: "diagLoad", session: start.json.session })).questions as J[]).map((q) => q.id as number);
/** 두 답과 끝난 뒤의 자료가 그 차례에 맞는지. 돌려줌 = 먼저 된 쪽 */
async function startClearDone([s, c]: Res[], x: StartClear): Promise<"start" | "clear"> {
  if (c.status === 200) {
    eq([c.json.conflict, c.json.taking], [undefined, undefined], "비우기가 됨");
    eq([s.status, s.json.code], [409, "no_questions"], `시작: ${JSON.stringify(s.json).slice(0, 300)}`);
    const [d] = await sql`select status, attempt_id, started_at from assess.diag_sessions where id = ${x.sid}`;
    eq([await leftOf(x), await verOf(x.P.pid), d.status, d.attempt_id, d.started_at], [[], x.ver + 1, "open", null, null], "비우기가 먼저: 시험지는 비었고 시작한 응시는 없음");
    return "clear";
  }
  eq([s.status, s.json.ok], [200, true], `시작: ${JSON.stringify(s.json).slice(0, 300)}`);
  eq([c.status, c.json.code], [409, "taking"], `비우기: ${JSON.stringify(c.json).slice(0, 300)}`);
  eq([await leftOf(x), await seenOf(s), await verOf(x.P.pid)], [x.P.q, x.P.q, x.ver], "시작이 먼저: 시험지 · 학생의 문항 · 판이 그대로");
  return "start";
}
// 같은 순간 출발을 5번 되풀이해 5xx·멈춤이 없고, 어느 차례로 끝나든 답과 자료가 맞는지 본다. 차례마다의 답은 바로 아래 두 시험이 겹침을 만들어 정해 놓고 본다.
Deno.test({ name: "동시: 응시 시작 ↔ 시험지 비우기(문항 줄 잠금 차례) 5회 — 둘 다 끝나고, 먼저 된 쪽에 맞는 답과 자료", ...opts, fn: async () => {
  await race(["diagStart", "bankPaperClear"], {
    rounds: 5, setup: (i: number) => startClear(`가상 시작 비우기 ${i}`),
    calls: [(x: StartClear) => x.start(), (x: StartClear) => clearIt(x)],
    check: async (rs, x) => { await startClearDone(rs, x); },
  });
}});
for (const first of ["start", "clear"] as const) {
  Deno.test({ name: `응시 시작 ↔ 시험지 비우기: ${first === "start" ? "시작이 먼저 문항 줄을 기다리면 비우기는 409 taking · 알고 비우면 학생은 시작할 때의 시험지로 이어 풂" : "비우기가 먼저 기다리면 비워지고 시작은 409 no_questions"}`, ...opts, fn: async () => {
    const x = await startClear(`가상 차례 ${first}`), start = () => x.start(), clear = () => clearIt(x);
    const two = await overlap((tx) => tx`select id from bank.questions where paper_id = ${x.P.pid} order by no, id for update`, first === "start" ? start : clear, first === "start" ? clear : start);
    const [s, c] = first === "start" ? two : [two[1], two[0]];
    eq(await startClearDone([s, c], x), first);
    if (first === "clear") return;
    ok200(await clearIt(x, { taking: 1 }), "한 명이 풀고 있는 것을 알고 비움");
    eq([await leftOf(x), await seenOf(s)], [[], x.P.q], "시험지는 비었고, 풀던 학생의 문항은 그대로");
  }});
}
