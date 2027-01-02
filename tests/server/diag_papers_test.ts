// 온라인 진단 › 시험지·문항 관리에 더한 서버 동작 시험(대조서 B-24 · S-16~S-18 · 문항·묶음 되살리기). 자료는 모두 지어낸 가상 자료.
//   한꺼번에 더하기(bankQuestionBulk): 권한 · 한 트랜잭션(하나라도 틀리면 0건) · 서식 거름 · 묶음 연결 · 다시 보내기 · 같은 순간 둘.
// 로컬 Postgres(db_reset 뒤) + 가짜 구글·가짜 파일 저장소.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual as eq } from "node:assert";
import { deleteAttempts, lockDeletes } from "../../supabase/functions/api/lib/diag_delete.ts";
import { race, same } from "./race.ts";
import { AI, type J, no, ok200, opts, world, WS } from "./diag_world.ts";
import { secretPaths } from "../../supabase/functions/api/lib/diag_exam_rules.ts";

const Wd = await world(8109, 8110);
const { sql, W, T, key, login, accounts, paper, begin, issue, call, store } = Wd;
const R = 3;
const QV = (o: J = {}): J => ({ section: "Reading", qtype: "객관형", difficulty: "중", score: 1, title_html: "가상 질문", choices: ["가", "나"], answer: "1", ...o });
const nos = async (pid: number) => (await sql`select no, title_html from bank.questions where paper_id = ${pid} order by no`).map((r) => [r.no, r.title_html]);
const newPaper = async (name: string) => (await paper(name, 30)).pid as number;

Deno.test({ name: "준비: 계정", ...opts, fn: async () => {
  await accounts("dpp");
  // ba = 문제은행 관리만 · bd = 문제은행 관리 + 성적·온라인 진단 관리(학생 기록 다루기 — 검수 Rv279 낮음 1)
  const m = (area: string) => ({ workspace_id: "yonsei", area, role: "admin", center_ids: null });
  for (const [u, ms] of [["ba", [m("bank")]], ["bd", [m("bank"), m("scores_diag")]]] as [string, J[]][]) {
    const em = `dpp-${u}@test.kr`;
    await login(em);
    ok200(await call({ action: "userSave", token: T.owner, email: em, name: `가상${u}`, status: "approved", memberships: ms }), u);
    T[u] = await login(em);
  }
} });

Deno.test({ name: "한꺼번에 더하기: 맨 뒤부터 번호 · 묶음 연결 · 서식 거름 · 문항 없는 묶음은 안 만듦 · 권한", ...opts, fn: async () => {
  const pid = await newPaper("가상 한꺼번에 A");
  const before = (await nos(pid)).length;
  const body = {
    paper_id: pid, client_key: key(),
    bundles: [{ title: "<b>가상 묶음</b><script>x</script>", body_html: "가상 지문" }, { title: "쓰지 않는 묶음", body_html: "" }],
    questions: [
      { values: QV({ title_html: "가상 <u>밑줄</u><img src=x onerror=alert(1)>" }), bundle: 0 },
      { values: QV({ title_html: "가상 둘", qtype: "주관형", choices: [], answer: "went" }), bundle: 0 },
      { values: QV({ title_html: "가상 셋" }), bundle: null },
    ],
  };
  no(await W("dv", "bankQuestionBulk", body), 403, "진단 보기");
  no(await W("de", "bankQuestionBulk", body), 403, "진단 편집(문제은행 없음)");
  no(await W("be", "bankQuestionBulk", body), 403, "문제은행 편집(한꺼번에 더하기는 관리 — 결정 56:332 Q-14)");
  const r = ok200(await W("ba", "bankQuestionBulk", body));
  eq(r.added, 3);
  eq((await nos(pid)).slice(before), [[before + 1, "가상 <u>밑줄</u>"], [before + 2, "가상 둘"], [before + 3, "가상 셋"]]);
  const bs = await sql`select id::int as id, title, linked_nos from bank.bundles where paper_id = ${pid} and title like '%가상 묶음%'`;
  eq(bs.map((b) => [b.title, b.linked_nos]), [["<b>가상 묶음</b>", `${before + 1}, ${before + 2}`]]);
  eq((await sql`select count(*)::int as n from bank.bundles where paper_id = ${pid} and title = '쓰지 않는 묶음'`)[0].n, 0);
  // 같은 열쇠로 다시 보내면 더하지 않음
  eq(ok200(await W("ba", "bankQuestionBulk", body)).again, true);
  eq((await nos(pid)).length, before + 3);
}});

Deno.test({ name: "한꺼번에 더하기: 하나라도 틀리면 아무것도 더하지 않음(몇째 문항인지 알림) · 한도 · 없는 묶음 차례", ...opts, fn: async () => {
  const pid = await newPaper("가상 한꺼번에 B");
  const n0 = (await nos(pid)).length;
  const bad = no(await W("ba", "bankQuestionBulk", { paper_id: pid, client_key: key(), questions: [{ values: QV() }, { values: QV({ section: "Speaking" }) }] }), 400);
  eq(String(bad.error ?? bad.message ?? JSON.stringify(bad)).includes("2번째 문항"), true, JSON.stringify(bad));
  no(await W("ba", "bankQuestionBulk", { paper_id: pid, client_key: key(), questions: [{ values: QV(), bundle: 3 }], bundles: [] }), 400, "없는 묶음 차례");
  no(await W("ba", "bankQuestionBulk", { paper_id: pid, client_key: key(), questions: [] }), 400, "빈 목록");
  no(await W("ba", "bankQuestionBulk", { paper_id: pid, client_key: key(), questions: Array.from({ length: 201 }, () => ({ values: QV() })) }), 400, "201문항");
  eq((await nos(pid)).length, n0, "아무것도 더하지 않음");
}});

Deno.test({ name: "경합: 한꺼번에 더하기 둘(다른 열쇠) → 번호 빈틈 없음 · 같은 열쇠 둘 → 한 번만", ...opts, fn: async () => {
  await race(["bankQuestionBulk"], {
    rounds: R, setup: async () => await newPaper(`가상 경합 ${Date.now()}`), statuses: [200, 200],
    calls: same(2, (pid: number, i) => W("ba", "bankQuestionBulk", { paper_id: pid, client_key: key(), questions: [{ values: QV({ title_html: `가상 ${i}-1` }) }, { values: QV({ title_html: `가상 ${i}-2` }) }] })),
    check: async (_rs, pid) => { const ns = (await nos(pid)).map((x) => x[0]); eq(ns, ns.map((_, i) => i + 1)); },
  });
  await race(["bankQuestionBulk"], {
    rounds: R, setup: async () => ({ pid: await newPaper(`가상 경합 열쇠 ${Date.now()}`), k: key() }), statuses: [200, 200],
    calls: same(2, (s: J) => W("ba", "bankQuestionBulk", { paper_id: s.pid, client_key: s.k, questions: [{ values: QV({ title_html: "가상 같은 열쇠" }) }] })),
    check: async (_rs, s) => eq((await sql`select count(*)::int as n from bank.questions where paper_id = ${s.pid} and title_html = '가상 같은 열쇠'`)[0].n, 1),
  });
}});

Deno.test({ name: "문항 보조 AI: 문제은행 관리만 · 키·지시문 없으면 까닭 · 4종 제안 모양 · 저장하지 않음 · 못 읽으면 까닭", ...opts, fn: async () => {
  const pid = await newPaper("가상 AI 도움");
  const values = { section: "Reading", qtype: "객관형", difficulty: "중", title_html: "가상 <u>질문</u>", passage_html: "Tom go to school yesterday.", choices: [] };
  const ai = (kind: string, who = "ba", v: J = values) => W(who, "bankQuestionAi", { kind, paper_id: pid, values: v });
  no(await ai("q_analyze", "dv"), 403, "보기 권한");
  no(await ai("q_analyze", "be"), 403, "문제은행 편집(AI 는 관리 — 결정 56:332 Q-14)");
  await sql`delete from core.settings where key in ('gemini_key', 'gemini_model')`;
  eq(no(await ai("q_analyze"), 409).code, "ai_off");
  await sql`insert into core.settings (key, value) values ('gemini_key', '"test-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb)`;
  eq(no(await ai("q_analyze"), 409).code, "prompt_missing");
  no(await ai("q_refine", "ba", { ...values, passage_html: "" }), 400, "다듬을 지문 없음");
  no(await ai("q_nope"), 400);
  for (const k of ["q_analyze", "q_choices", "q_model", "q_refine"]) {
    await sql`insert into ai.prompts (workspace_id, area, key, version, content, created_by) values ('yonsei', 'diag', ${k}, 1, ${"가상 지시문 " + k}, 'owner@test.kr')`;
  }
  await sql`insert into bank.settings (workspace_id, sub_types, updated_by) values ('yonsei', ${sql.json({ Reading: ["가상 주제"] })}, 'owner@test.kr')
    on conflict (workspace_id) do update set sub_types = excluded.sub_types`;
  const before = await sql`select count(*)::int as n, max(updated_at) as u from bank.questions where paper_id = ${pid}`;
  AI.calls.length = 0;
  AI.reply = { difficulty: "상", sub_type: "가상 주제", keywords: "가상, 키워드" };
  eq(ok200(await ai("q_analyze")).suggest, { difficulty: "상", sub_type: "가상 주제", sub_type_known: true, keywords: "가상, 키워드" });
  const sent = AI.calls.at(-1) ?? "";
  eq([sent.includes("가상 지시문 q_analyze"), sent.includes("\"question\":\"가상 질문\""), sent.includes("가상 주제")], [true, true, true], sent.slice(0, 300));
  AI.reply = { difficulty: "아주 어려움", sub_type: "목록 밖", keywords: "" };
  eq(ok200(await ai("q_analyze")).suggest, { difficulty: "", sub_type: "목록 밖", sub_type_known: false, keywords: "" }, "난이도는 다섯 중 하나만");
  AI.reply = { answer: "went", wrong: ["goes", "going", "went", "go"] };
  eq(ok200(await ai("q_choices")).suggest, { answer: "went", wrong: ["goes", "going", "go"] }, "정답과 같은 오답은 뺌");
  AI.reply = { answer: "Tom went to school yesterday." };
  eq(ok200(await ai("q_model")).suggest, { answer: "Tom went to school yesterday." });
  AI.reply = { text: "Tom went to school yesterday." };
  eq(ok200(await ai("q_refine")).suggest, { text: "Tom went to school yesterday." });
  AI.reply = { 다른: "모양" };
  eq(no(await ai("q_refine"), 409).code, "ai_empty");
  AI.reply = null;
  eq(await sql`select count(*)::int as n, max(updated_at) as u from bank.questions where paper_id = ${pid}`, before, "아무것도 저장하지 않음");
}});

const trashOf = async (pid: number) => ok200(await W("ba", "bankTrash", { paper_id: pid })).rows as J[];
const qrow = async (id: number) => (await sql`select no, bundle_id::int as b, title_html from bank.questions where id = ${id}`)[0];

Deno.test({ name: "되살리기: 문항 삭제 → 같은 번호 자리·묶음·시험 문항 연결까지 · 한 번만 · 묶음 삭제 → 묶였던 문항 다시 묶음 · 권한", ...opts, fn: async () => {
  const P = await paper("가상 되살리기 A");
  // 시험 문항(assess.items) 연결을 만들려고 응시 한 번 시작
  await begin(P.pid, "가상되살림");
  const [it] = await sql`select id::int as id from assess.items where bank_question_id = ${P.q[0]}`;
  const q0 = await qrow(P.q[0]);
  const ver = (await sql`select ver from bank.questions where id = ${P.q[0]}`)[0].ver;
  ok200(await W("ba", "bankQuestionDelete", { id: P.q[0], ver, taking: 1 }));
  eq((await sql`select bank_question_id from assess.items where id = ${it.id}`)[0].bank_question_id, null, "지우면 연결이 비워짐");
  no(await W("dv", "bankTrash", { paper_id: P.pid }), 403, "진단 보기");
  const t = (await trashOf(P.pid)).find((x) => x.kind === "question")!;
  eq(t.label.startsWith("1번"), true, t.label);
  const r = ok200(await W("ba", "bankTrashRestore", { id: t.id }));
  eq(r.restored, 1);
  eq(await qrow(P.q[0]), q0, "같은 번호·묶음·질문");
  eq((await sql`select bank_question_id::int as q from assess.items where id = ${it.id}`)[0].q, P.q[0], "시험 문항 다시 이음");
  eq((await sql`select linked_nos from bank.bundles where id = ${P.bundle}`)[0].linked_nos, "1");
  eq(ok200(await W("ba", "bankTrashRestore", { id: t.id })).same, true, "두 번째는 이미 되살림");
  eq((await trashOf(P.pid)).some((x) => x.id === t.id), false);
  // 묶음
  const bver = (await sql`select ver from bank.bundles where id = ${P.bundle}`)[0].ver;
  ok200(await W("ba", "bankBundleDelete", { id: P.bundle, ver: bver }));
  eq((await qrow(P.q[0])).b, null);
  const tb = (await trashOf(P.pid)).find((x) => x.kind === "bundle")!;
  ok200(await W("ba", "bankTrashRestore", { id: tb.id }));
  eq((await qrow(P.q[0])).b, P.bundle, "묶였던 문항 다시 묶음");
  eq((await sql`select audio_media_id is not null as a from bank.bundles where id = ${P.bundle}`)[0].a, true, "듣기 파일 그대로");
}});

Deno.test({ name: "되살리기: 시험지 비우기 → 관리만 되살림 · 문항·묶음 모두 돌아옴(뒤에 더한 문항 뒤로)", ...opts, fn: async () => {
  const P = await paper("가상 되살리기 B");
  const before = await nos(P.pid);
  const pv = (await sql`select ver from bank.papers where id = ${P.pid}`)[0].ver;
  ok200(await W("owner", "bankPaperClear", { id: P.pid, ver: pv }));
  ok200(await W("ba", "bankQuestionSave", { paper_id: P.pid, client_key: key(), values: QV({ title_html: "가상 새 문항" }) }));
  const t = (await trashOf(P.pid)).find((x) => x.kind === "clear")!;
  no(await W("be", "bankTrashRestore", { id: t.id }), 403, "편집은 비우기 되살리기 못 함");
  eq(ok200(await W("owner", "bankTrashRestore", { id: t.id })).restored, 4);
  eq(await nos(P.pid), [[1, "가상 새 문항"], ...before.map(([n, h]) => [Number(n) + 1, h])]);
  eq((await sql`select count(*)::int as n from bank.bundles where paper_id = ${P.pid}`)[0].n, 1);
}});

Deno.test({ name: "학생 기록 비우기: 관리만 · 이름 다시 적기 · 응시 숨김·코드 폐기 · 되살리면 응시 돌아옴(폐기는 그대로)", ...opts, fn: async () => {
  const P = await paper("가상 기록 비우기");
  const b = await begin(P.pid, "가상응시");
  ok200(await call({ action: "diagSubmit", session: b.session, answers: { [P.q[1]]: "apple" } }));
  const open = await issue(P.pid, "가상대기");
  no(await W("be", "bankRecordsClear", { id: P.pid, name: "가상 기록 비우기" }), 403, "편집");
  no(await W("ba", "bankRecordsClear", { id: P.pid, dry: true }), 403, "문제은행 관리만(성적·온라인 진단 관리 없음)");
  const { seen: _seen, ...counted } = ok200(await W("bd", "bankRecordsClear", { id: P.pid, dry: true }));
  eq(counted, { ok: true, attempts: 1, sessions: 2, live: 1 });
  no(await W("owner", "bankRecordsClear", { id: P.pid, name: "다른 이름" }), 400, "이름 틀림");
  ok200(await W("owner", "bankRecordsClear", { id: P.pid, name: " 가상 기록 비우기 " }));
  eq((await sql`select deleted_at is not null as d from assess.attempts where id = ${b.attempt}`)[0].d, true);
  eq((await sql`select status from assess.diag_sessions where id = ${open.id}`)[0].status, "revoked");
  eq((ok200(await W("de", "diagSessions", { paper_id: P.pid })).rows as J[]).length, 0, "응시 관리 목록에서 숨김");
  eq(ok200(await call({ action: "diagEnter", code: open.code, name: "가상대기" }, "10.1.2.3")).reason, "locked", "폐기한 코드로 못 들어옴");
  const t = (await trashOf(P.pid)).find((x) => x.kind === "records")!;
  no(await W("ba", "bankTrashRestore", { id: t.id }), 403, "문제은행 관리만은 학생 기록 되살리기 못 함");
  ok200(await W("bd", "bankTrashRestore", { id: t.id }));
  eq((await sql`select deleted_at from assess.attempts where id = ${b.attempt}`)[0].deleted_at, null);
  eq((ok200(await W("de", "diagSessions", { paper_id: P.pid })).rows as J[]).length, 2);
  // 그사이 응시 기록 화면에서 따로 되살린 응시는 묶음에서 빠진다 — 다시 비우고, 그 하나를 낱낱으로 되살린 뒤 따로 지우면 묶음 되살리기가 건드리지 않음
  ok200(await W("owner", "bankRecordsClear", { id: P.pid, name: "가상 기록 비우기" }));
  const t2 = (await trashOf(P.pid)).find((x) => x.kind === "records")!;
  const v1 = (await sql`select ver from assess.attempts where id = ${b.attempt}`)[0].ver;
  ok200(await W("owner", "diagAttemptDelete", { id: b.attempt, ver: v1, restore: true }));
  eq((await trashOf(P.pid)).some((x) => x.id === t2.id), false, "응시가 하나뿐인 묶음은 그 하나가 돌아오면 닫힘");
  const v2 = (await sql`select ver from assess.attempts where id = ${b.attempt}`)[0].ver;
  ok200(await W("owner", "diagAttemptDelete", { id: b.attempt, ver: v2 }));
  eq(ok200(await W("owner", "bankTrashRestore", { id: t2.id })).same, true);
  eq((await sql`select deleted_at is not null as d, deleted_batch from assess.attempts where id = ${b.attempt}`)[0], { d: true, deleted_batch: null }, "따로 지운 것은 그대로");
}});

// 틀378: 창을 연 사이 시작 · 제출한 학생의 기록까지 비우고 풀던 코드를 끊지 않는다 — 창이 본 것(seen)과 다르면 비우지 않고 지금 수로 되묻는다
Deno.test({ name: "학생 기록 비우기(틀378): 센 뒤에 시작 · 제출 · 삭제가 있으면 비우지 않고 되물음 · 그대로면 바로 · seen 이 없는 옛 화면은 전처럼", ...opts, fn: async () => {
  const P = await paper("가상 본 것만"), name = "가상 본 것만", dry = async () => ok200(await W("bd", "bankRecordsClear", { id: P.pid, dry: true }));
  const clear = async (seen?: unknown) => ok200(await W("bd", "bankRecordsClear", { id: P.pid, name, ...(seen === undefined ? {} : { seen }) }));
  const left = async () => (await sql`select count(*)::int as n from assess.attempts a join bank.papers p on p.assessment_id = a.assessment_id where p.id = ${P.pid} and a.deleted_at is null`)[0].n;
  const a = await begin(P.pid, "가상먼저");
  ok200(await call({ action: "diagSubmit", session: a.session, answers: { [P.q[1]]: "apple" } }));
  const d0 = await dry(), b = await begin(P.pid, "가상나중"); // 센 뒤에 시작
  eq([d0.attempts, d0.sessions, d0.live], [1, 1, 0]);
  const r0 = await clear(d0.seen);
  eq([r0.need_ack, r0.ask_now, await left()], [true, { attempts: 2, sessions: 2, live: 1 }, 2], "비우지 않고 지금 수로 되물음");
  ok200(await call({ action: "diagSubmit", session: b.session, answers: { [P.q[1]]: "apple" } })); // 풀던 학생은 끝까지 낸다
  const r1 = await clear(r0.seen);
  eq([r1.need_ack, r1.ask_now, await left()], [true, { attempts: 2, sessions: 2, live: 0 }, 2], "되물은 사이 제출함 → 또 되물음");
  // 수는 같아도 다른 기록이면 되묻는다: 하나를 지우고 하나가 새로 듦(입장 코드는 세기 전에 준 것)
  const c = await issue(P.pid, "가상바뀜"), d2 = await dry(), s = await call({ action: "diagStart", code: c.code, name: "가상바뀜" }, "10.1.2.9");
  eq(s.json.ok, true);
  ok200(await W("owner", "diagAttemptDelete", { id: a.attempt, ver: (await sql`select ver from assess.attempts where id = ${a.attempt}`)[0].ver }));
  const r2 = await clear(d2.seen);
  eq([d2.attempts, r2.need_ack, r2.ask_now.attempts, await left()], [2, true, 2, 2], "수가 같아도 되물음");
  const r3 = await clear(r2.seen);
  eq([r3.need_ack, r3.attempts, await left()], [undefined, 2, 0], "본 그대로면 비움");
  eq((await clear(r2.seen)).same, true, "답을 잃고 다시 보내면 비울 것이 없다고");
  // 옛 화면(seen 없음)
  const e = await begin(P.pid, "가상옛화면");
  eq([(await clear()).attempts, (await sql`select deleted_at is not null as d from assess.attempts where id = ${e.attempt}`)[0].d], [1, true]);
}});

/** 가상 응시 n개 제출(시험지 P) → 응시 번호들 */
const submitted = async (pid: number, names: string[], q: number) => {
  const out: number[] = [];
  for (const n of names) { const b = await begin(pid, n); ok200(await call({ action: "diagSubmit", session: b.session, answers: { [q]: "apple" } })); out.push(b.attempt); }
  return out;
};
const verOf = async (id: number) => (await sql`select ver from assess.attempts where id = ${id}`)[0].ver as number;
const deletedView = async (who: string, pid: number) => ok200(await W(who, "diagAttempts", { paper_id: pid, deleted: true }));
const hiddenCodes = async (pid: number) => (await sql`select count(*)::int as n from assess.diag_sessions where paper_id = ${pid} and cleared_at is not null`)[0].n as number;

Deno.test({ name: "지우기 한 길: 여럿 삭제는 묶음 한 줄(남은 수) → 하나씩 되살리면 줄고 마지막에 닫힘 · 하나만 지우면 묶음 없음", ...opts, fn: async () => {
  const P = await paper("가상 묶음 지우기");
  const [a1, a2, a3] = await submitted(P.pid, ["가상묶음일", "가상묶음이", "가상묶음삼"], P.q[1]);
  ok200(await W("de", "diagAttemptDelete", { items: [{ id: a1, ver: await verOf(a1) }, { id: a2, ver: await verOf(a2) }] }));
  ok200(await W("de", "diagAttemptDelete", { id: a3, ver: await verOf(a3) }));
  let v = await deletedView("de", P.pid);
  eq((v.batches as J[]).map((b) => [b.kind, b.left, b.total]), [["attempts", 2, 2]]);
  const bid = v.batches[0].id;
  eq(Object.fromEntries((v.rows as J[]).map((r) => [r.id, r.batch])), { [a1]: bid, [a2]: bid, [a3]: null }, "하나만 지운 것은 묶음 없음");
  eq((await trashOf(P.pid)).some((x) => x.id === bid), false, "여럿 삭제 묶음은 문제은행 되살리기 상자에 안 보임");
  ok200(await W("de", "diagAttemptDelete", { id: a1, ver: await verOf(a1), restore: true }));
  v = await deletedView("de", P.pid);
  eq((v.batches as J[]).map((b) => b.left), [1], "남은 수가 줄어듦");
  ok200(await W("de", "diagAttemptDelete", { id: a2, ver: await verOf(a2), restore: true }));
  v = await deletedView("de", P.pid);
  eq(v.batches, [], "마지막 하나가 돌아오면 묶음 닫힘");
  eq((await sql`select restored_at is not null as r from bank.trash where id = ${bid}`)[0].r, true);
  // 묶음 전체 되살리기
  ok200(await W("de", "diagAttemptDelete", { items: [{ id: a1, ver: await verOf(a1) }, { id: a2, ver: await verOf(a2) }] }));
  const b2 = (await deletedView("de", P.pid)).batches[0].id;
  no(await W("dv", "diagAttemptBatchRestore", { id: b2 }), 403, "보기 권한");
  eq(ok200(await W("de", "diagAttemptBatchRestore", { id: b2 })).restored, 2);
  eq(ok200(await W("de", "diagAttemptBatchRestore", { id: b2 })).same, true, "두 번째는 이미 되살림");
  eq((await sql`select count(*)::int as n from assess.attempts where id = any(${[a1, a2]}::bigint[]) and deleted_at is null and deleted_batch is null`)[0].n, 2);
}});

Deno.test({ name: "지우기 한 길: 학생 기록 비우기도 묶음 — 응시 기록에서 하나만 되살려도 그 코드 숨김이 풀리고 남은 수가 줆 · 권한은 비우기와 같음", ...opts, fn: async () => {
  const name = "가상 비우기 묶음";
  const P = await paper(name);
  const [a1, a2] = await submitted(P.pid, ["가상비움일", "가상비움이"], P.q[1]);
  await issue(P.pid, "가상비움대기");
  ok200(await W("bd", "bankRecordsClear", { id: P.pid, name }));
  eq(await hiddenCodes(P.pid), 3);
  let v = await deletedView("de", P.pid);
  eq((v.batches as J[]).map((b) => [b.kind, b.left]), [["records", 2]]);
  const bid = v.batches[0].id;
  no(await W("de", "diagAttemptDelete", { id: a1, ver: await verOf(a1), restore: true }), 403, "진단 편집만으로는 비우기 묶음 되살리기 못 함");
  no(await W("de", "diagAttemptBatchRestore", { id: bid }), 403);
  ok200(await W("bd", "diagAttemptDelete", { id: a1, ver: await verOf(a1), restore: true }));
  eq(await hiddenCodes(P.pid), 2, "되살린 응시의 입장 코드만 다시 보임");
  v = await deletedView("bd", P.pid);
  eq((v.batches as J[]).map((b) => b.left), [1]);
  eq((await trashOf(P.pid)).some((x) => x.id === bid), true, "문제은행 상자에도 아직 남음");
  eq(ok200(await W("bd", "diagAttemptBatchRestore", { id: bid })).restored, 1);
  eq(await hiddenCodes(P.pid), 0, "묶음을 닫으면 남은 코드도 다시 보임");
  eq((await trashOf(P.pid)).some((x) => x.id === bid), false, "문제은행 상자에서도 닫힘");
  eq((await sql`select count(*)::int as n from assess.attempts where id = any(${[a1, a2]}::bigint[]) and deleted_at is null`)[0].n, 2);
}});

Deno.test({ name: "경합: 같은 묶음 되살리기 둘 → 한 번만 · 묶음 되살리기와 하나 되살리기가 같은 순간 → 모두 돌아오고 묶음은 닫힘", ...opts, fn: async () => {
  const mk = async () => {
    const P = await paper(`가상 경합 묶음 ${Date.now()}`);
    const ids = await submitted(P.pid, ["가상경합일", "가상경합이"], P.q[1]);
    ok200(await W("de", "diagAttemptDelete", { items: await Promise.all(ids.map(async (id) => ({ id, ver: await verOf(id) }))) }));
    return { P, ids, bid: (await deletedView("de", P.pid)).batches[0].id as number, v0: await verOf(ids[0]) };
  };
  await race(["diagAttemptBatchRestore"], {
    rounds: R, setup: mk, statuses: [200, 200],
    calls: same(2, (x: J) => W("de", "diagAttemptBatchRestore", { id: x.bid })),
    check: async (rs, x) => {
      eq(rs.filter((r) => r.json.same).length, 1, "하나는 이미 되살림");
      eq((await sql`select count(*)::int as n from assess.attempts where id = any(${x.ids}::bigint[]) and deleted_at is null`)[0].n, 2);
    },
  });
  await race(["diagAttemptBatchRestore", "diagAttemptDelete"], {
    rounds: R, setup: mk, statuses: [200, 200],
    calls: [(x: J) => W("de", "diagAttemptBatchRestore", { id: x.bid }), (x: J) => W("de", "diagAttemptDelete", { id: x.ids[0], ver: x.v0, restore: true })],
    check: async (_rs, x) => {
      eq((await sql`select count(*)::int as n from assess.attempts where id = any(${x.ids}::bigint[]) and deleted_at is null and deleted_batch is null`)[0].n, 2);
      eq((await sql`select restored_at is not null as r from bank.trash where id = ${x.bid}`)[0].r, true);
    },
  });
}});

// 검수 Rv282 1: 학생 기록 비우기(시험지 줄 잠금 · 시험지 잠금)와 응시 기록의 여럿 삭제(응시 지우기 잠금 → 묶음 줄 넣기 = 시험지 줄에 외래 키 잠금)가 같은 시험지에서 겹치면
//   예전 차례(시험지 → 응시 지우기)는 서로 기다려 교착(40P01)이 났다. 여럿 삭제가 응시 지우기 잠금을 잡은 바로 그 순간에 비우기를 들여보내 차례를 고정해 겹친다
//   (응시 기록 화면의 여럿 삭제와 같은 함수 deleteAttempts 를 시험 접속에서 부름 — 잠금을 잡은 채 멈출 수 있게).
const waitAdvisory = async () => {
  for (let i = 0; i < 200; i++) {
    const [{ n }] = await sql`select count(*)::int as n from pg_locks where locktype = 'advisory' and not granted`;
    if (n > 0) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("비우기가 잠금을 기다리지 않음");
};
Deno.test({ name: "교착 없음(Rv282 1): 여럿 삭제가 응시 지우기 잠금을 잡은 사이 학생 기록 비우기 → 둘 다 끝남 · 비우기는 남은 응시만", ...opts, fn: async () => {
  const name = "가상 교착 비우기";
  const P = await paper(name);
  const [a1, a2, a3] = await submitted(P.pid, ["가상교착일", "가상교착이", "가상교착삼"], P.q[1]);
  let clear: Promise<J> | null = null;
  await sql.begin(async (tx) => {
    await lockDeletes(tx as never, WS); // 응시 기록 여럿 삭제(diagAttemptDelete)가 맨 먼저 잡는 잠금
    clear = W("bd", "bankRecordsClear", { id: P.pid, name });
    await waitAdvisory(); // 비우기가 들어와 잠금을 기다리는 중
    await deleteAttempts(tx as never, { ws: WS, ids: [a1, a2], by: "de@test.kr" }); // 묶음 줄 넣기(시험지 줄 외래 키 잠금)
  });
  const r = await clear!;
  eq(r.status, 200, JSON.stringify(r.json));
  eq((await sql`select t.kind, count(*)::int as n from assess.attempts a join bank.trash t on t.id = a.deleted_batch where a.id = any(${[a1, a2, a3]}::bigint[]) group by 1 order by 1`)
    .map((x) => [x.kind, x.n]), [["attempts", 2], ["records", 1]], "여럿 삭제 둘 · 비우기는 남은 하나");
}});
Deno.test({ name: "교착 없음(Rv282 1): 비우기 · 비우기 묶음 되살리기 · 여럿 삭제가 같은 순간", ...opts, fn: async () => {
  const mk = async (i: number) => {
    const name = `가상 교착 셋 ${i} ${Date.now()}`;
    const P = await paper(name);
    const ids = await submitted(P.pid, ["가상셋일", "가상셋이", "가상셋삼", "가상셋사"], P.q[1]);
    ok200(await W("bd", "bankRecordsClear", { id: P.pid, name }));
    const bid = (await deletedView("bd", P.pid)).batches[0].id as number;
    ok200(await W("bd", "diagAttemptBatchRestore", { id: bid })); // 되살린 뒤 다시: 비우기 묶음 하나 + 응시 넷 살아 있음
    const more = await submitted(P.pid, ["가상셋오", "가상셋육"], P.q[1]);
    ok200(await W("bd", "bankRecordsClear", { id: P.pid, name }));
    const b2 = (await deletedView("bd", P.pid)).batches[0].id as number;
    const fresh = await submitted(P.pid, ["가상셋칠", "가상셋팔"], P.q[1]);
    return { P, name, b2, ids: [...ids, ...more], fresh, vers: await Promise.all(fresh.map(verOf)) };
  };
  await race(["bankRecordsClear", "bankTrashRestore", "diagAttemptDelete"], {
    rounds: R, setup: mk, ok: [2, 3], // 여럿 삭제는 비우기가 먼저 숨기면 판이 달라 409(서버 오류 5xx · 교착은 race 가 막음)
    calls: [(x: J) => W("bd", "bankRecordsClear", { id: x.P.pid, name: x.name }),
      (x: J) => W("bd", "bankTrashRestore", { id: x.b2 }),
      (x: J) => W("de", "diagAttemptDelete", { items: x.fresh.map((id: number, k: number) => ({ id, ver: x.vers[k] })) })],
    check: async (_rs, x) => {
      eq((await sql`select count(*)::int as n from assess.attempts a where id = any(${[...x.ids, ...x.fresh]}::bigint[]) and deleted_at is not null and deleted_batch is null`)[0].n, 0, "지운 것은 모두 묶음에");
    },
  });
}});
Deno.test({ name: "Rv282 5·6: 따로 지운 응시를 되살려도 뒤의 비우기가 숨긴 코드는 그대로 · 코드만 숨긴 비우기 묶음은 '입장 코드 N개'", ...opts, fn: async () => {
  const name = "가상 따로 지움";
  const P = await paper(name);
  const [a1] = await submitted(P.pid, ["가상따로일", "가상따로이"], P.q[1]);
  ok200(await W("de", "diagAttemptDelete", { id: a1, ver: await verOf(a1) })); // 하나만 지움 = 묶음 없음
  ok200(await W("bd", "bankRecordsClear", { id: P.pid, name })); // a2 + 코드 둘(a1 의 코드도) 숨김
  eq(await hiddenCodes(P.pid), 2);
  ok200(await W("bd", "diagAttemptDelete", { id: a1, ver: await verOf(a1), restore: true }));
  eq(await hiddenCodes(P.pid), 2, "a1 의 코드는 비우기 묶음이 숨긴 것 — a1 을 되살려도 그대로");
  const bid = (await deletedView("bd", P.pid)).batches[0].id as number;
  ok200(await W("bd", "diagAttemptBatchRestore", { id: bid }));
  eq(await hiddenCodes(P.pid), 0, "비우기 묶음을 닫으면 풀림");
  // 코드만 숨긴 비우기(응시 0): 남은 수 0 이어도 숨긴 코드 수를 줌
  const name2 = "가상 코드만";
  const Q = await paper(name2);
  await issue(Q.pid, "가상코드일"); await issue(Q.pid, "가상코드이");
  ok200(await W("bd", "bankRecordsClear", { id: Q.pid, name: name2 }));
  eq(((await deletedView("bd", Q.pid)).batches as J[]).map((b) => [b.kind, b.left, b.total, b.codes]), [["records", 0, 0, 2]]);
}});

Deno.test({ name: "시험지 복사: 이름·구분·학년·시간 · 문항 안 복사 · 학생 기록 복사(관리만, 점수·코멘트·문항 연결) · 구분 잠금", ...opts, fn: async () => {
  const P = await paper("가상 복사 원본");
  const b = await begin(P.pid, "가상복사생");
  ok200(await call({ action: "diagSubmit", session: b.session, answers: { [P.q[1]]: "apple" } }));
  const vals = { name: "가상 복사 B", classification: "B", target_grade: "중3", time_limit_min: 50 };
  no(await W("be", "bankPaperCopy", { id: P.pid, client_key: key(), values: vals, records: true }), 403, "편집은 학생 기록 복사 못 함");
  no(await W("ba", "bankPaperCopy", { id: P.pid, client_key: key(), values: vals, records: true }), 403, "문제은행 관리만은 학생 기록 복사 못 함");
  const r1 = ok200(await W("ba", "bankPaperCopy", { id: P.pid, client_key: key(), values: { ...vals, name: "가상 복사 문항없음" }, questions: false }));
  eq((await nos(r1.id)).length, 0);
  eq((await sql`select classification, target_grade, time_limit_min from bank.papers where id = ${r1.id}`)[0], { classification: "B", target_grade: "중3", time_limit_min: 50 });
  const r2 = ok200(await W("owner", "bankPaperCopy", { id: P.pid, client_key: key(), values: vals, records: true }));
  eq(r2.records, 1);
  const [na] = await sql`select assessment_id::int as a from bank.papers where id = ${r2.id}`;
  const [oa] = await sql`select taker_name, total_score::float8 as t, (select count(*)::int from assess.item_scores s where s.attempt_id = a.id) as n from assess.attempts a where id = ${b.attempt}`;
  const [ca] = await sql`select a.id::int as id, taker_name, total_score::float8 as t, (select count(*)::int from assess.item_scores s where s.attempt_id = a.id) as n from assess.attempts a where assessment_id = ${na.a}`;
  eq([ca.taker_name, ca.t, ca.n], [oa.taker_name, oa.t, oa.n]);
  const links = await sql`select q.paper_id::int as p from assess.item_scores s join assess.items i on i.id = s.item_id join bank.questions q on q.id = i.bank_question_id where s.attempt_id = ${ca.id}`;
  eq(links.length > 0 && links.every((x) => x.p === r2.id), true, "새 시험지 문항을 가리킴");
  // 구분 잠금
  const pv = (await sql`select ver from bank.papers where id = ${r2.id}`)[0].ver;
  no(await W("ba", "bankPaperSave", { id: r2.id, ver: pv, values: { ...vals, classification: "A" } }), 409, "구분 바꾸기");
  ok200(await W("ba", "bankPaperSave", { id: r2.id, ver: pv, values: { ...vals, target_grade: "고1" } }));
}});

Deno.test({ name: "경합: 같은 항목 되살리기 둘 → 하나만 되살림 · 문항 삭제와 되살리기 · 학생 기록 비우기 둘", ...opts, fn: async () => {
  const del = async (name: string) => {
    const P = await paper(name);
    const ver = (await sql`select ver from bank.questions where id = ${P.q[1]}`)[0].ver;
    ok200(await W("ba", "bankQuestionDelete", { id: P.q[1], ver }));
    return { P, t: (await trashOf(P.pid)).find((x) => x.kind === "question")!.id as number };
  };
  await race(["bankTrashRestore"], {
    rounds: R, setup: async () => await del(`가상 경합 되살림 ${Date.now()}`), statuses: [200, 200],
    calls: same(2, (x: J) => W("ba", "bankTrashRestore", { id: x.t })),
    check: async (rs, x) => {
      eq(rs.filter((r) => r.json.same).length, 1, "하나는 이미 되살림");
      const ns = (await nos(x.P.pid)).map((y) => y[0]); eq(ns, [1, 2, 3, 4]);
    },
  });
  await race(["bankRecordsClear"], {
    rounds: R, setup: async () => { const name = `가상 경합 비움 ${Date.now()}`; const P = await paper(name); await issue(P.pid, "가상경합"); return { ...P, name }; }, statuses: [200, 200],
    calls: same(2, (P: J) => W("owner", "bankRecordsClear", { id: P.pid, name: P.name })),
    check: async (_rs, P) => { eq((await sql`select count(*)::int as n from bank.trash where paper_id = ${P.pid} and kind = 'records'`)[0].n, 1, "상자에 한 줄"); },
  });
}});

Deno.test({ name: "응시 화면 자료: 복수정답은 고를 수(pick) · 듣기 미리 받기 주소는 화면을 열 때마다 · 비밀 칸 없음", ...opts, fn: async () => {
  const P = await paper("가상 응시 자료");
  const b = await begin(P.pid, "가상미리받기");
  const r = ok200(await call({ action: "diagLoad", session: b.session }));
  eq(secretPaths(r), []);
  const pick = Object.fromEntries((r.questions as J[]).map((q) => [q.id, q.pick]));
  eq([pick[P.q[0]], pick[P.q[3]]], [1, 2], "정답 1,3 → 2개");
  eq(Object.keys(r.audio_urls), [String(P.bundle)]);
  // 미리 받기 주소는 60초만(검수 Rv279 중간 1) · [듣기] 때 주소는 그대로 10분
  const [snd] = await sql`select m.storage_path as p from bank.bundles b join bank.media m on m.id = b.audio_media_id where b.id = ${P.bundle}`;
  const signed = (p: string) => store.signs.filter((x) => decodeURIComponent(x.path).endsWith(p)).map((x) => x.seconds);
  eq(signed(snd.p), [60], "미리 받기 주소 수명");
  ok200(await call({ action: "diagAudioPlay", session: b.session, bundle_id: P.bundle }));
  eq(signed(snd.p), [60, 600], "[듣기] 주소 수명");
  ok200(await call({ action: "diagAudioPlay", session: b.session, bundle_id: P.bundle }));
  eq(Object.keys(ok200(await call({ action: "diagLoad", session: b.session })).audio_urls), [String(P.bundle)], "새로 열면 다시 들으므로 주소도 다시");
}});

Deno.test({ name: "응시 화면 자료: 끝 쉼표 답(\"2,\")은 복수정답이 아님 · 예전 날글 꺾쇠(<A>와 <B>)는 글자로", ...opts, fn: async () => {
  const P = await paper("가상 끝 쉼표");
  await sql`update bank.questions set answer = '2,' where id = ${P.q[0]}`;
  await sql`update bank.questions set answer = '1,3,' where id = ${P.q[3]}`;
  await sql`update bank.questions set title_html = '<A>와 <B>에 들어갈 말로 알맞은 것은?' where id = ${P.q[1]}`; // 옮겨 오기·예전 글 칸처럼 날글로 들어간 꺾쇠
  const b = await begin(P.pid, "가상끝쉼표");
  const r = ok200(await call({ action: "diagLoad", session: b.session }));
  const by = Object.fromEntries((r.questions as J[]).map((q) => [q.id, q]));
  eq([by[P.q[0]].multi, by[P.q[0]].pick], [false, 1], "답 '2,' = 정답 하나");
  eq([by[P.q[3]].multi, by[P.q[3]].pick], [true, 2], "답 '1,3,' = 정답 둘");
  eq(by[P.q[1]].title_html, "&lt;A&gt;와 &lt;B&gt;에 들어갈 말로 알맞은 것은?");
}});

Deno.test({ name: "위험한 글 12가지: 저장(질문·지문·보기·묶음)과 응시 화면 자료 모두 허용 태그만(속성 없음)", ...opts, fn: async () => {
  const BAD = [
    "<img src=x onerror=alert(1)>", "<svg/onload=alert(1)>", "<a href=\"jav&#x09;ascript:alert(1)\">a</a>", "<b onclick=alert(1)>b</b>",
    "<scr<script>ipt>alert(1)</script>", "<noscript><p title=\"</noscript><img src=x onerror=alert(1)>\">", "<iframe srcdoc=\"<script>alert(1)</script>\">",
    "<u style=\"background:url(javascript:alert(1))\">u</u>", "<details open ontoggle=alert(1)>d</details>", "<math><mi xlink:href=\"javascript:alert(1)\">m</mi></math>",
    "<!--><img src=x onerror=alert(1)>-->", "<input autofocus onfocus=alert(1)>",
  ];
  const SAFE = /^(?:<\/?(?:b|i|u|s|sub|sup|ul|ol|li)>|<br>|&(?:#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,31});|[^<>&])*$/;
  const P = await paper("가상 위험한 글");
  ok200(await W("ba", "bankQuestionBulk", {
    paper_id: P.pid, client_key: key(), bundles: [{ title: BAD.join(" "), body_html: BAD.join("\n") }],
    questions: BAD.map((b, i) => ({ values: QV({ title_html: `가상 ${i} ${b}`, passage_html: b, choices: [b, `가상 보기 ${i}`] }), bundle: i === 0 ? 0 : null })),
  }));
  const qs = await sql`select title_html, passage_html, choices from bank.questions where paper_id = ${P.pid} and title_html like '가상 %' and no > 4`;
  eq(qs.length, BAD.length);
  for (const q of qs) for (const v of [q.title_html, q.passage_html, ...q.choices]) eq(SAFE.test(v), true, v);
  const [bd] = await sql`select title, body_html from bank.bundles where paper_id = ${P.pid} and title <> '가상 듣기 묶음'`;
  eq([SAFE.test(bd.title), SAFE.test(bd.body_html)], [true, true], JSON.stringify(bd));
  // 응시 화면 자료(DB 에 바로 넣은 위험한 글도 보낼 때 거름)
  await sql`update bank.questions set title_html = ${BAD.join("")} where id = ${P.q[0]}`;
  const b = await begin(P.pid, "가상위험");
  const r = ok200(await call({ action: "diagLoad", session: b.session }));
  for (const q of r.questions as J[]) for (const v of [q.title_html, q.passage_html, ...(q.choices ?? [])]) eq(SAFE.test(String(v ?? "")), true, String(v));
}});

Deno.test({ name: "닫기", ...opts, fn: async () => { await sql.end(); } });
