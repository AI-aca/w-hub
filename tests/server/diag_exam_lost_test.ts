// 온라인 진단 응시 화면에서 '서버는 했는데 답만 잃은' 때(인터넷이 잠깐 끊김) — 같은 누름을 다시 보내면 이어지는지.
//   ① [시험 시작]: 같은 브라우저의 열쇠(start_key)로 다시 보내면 앞서 시작한 그 응시로 이어짐 · 다른 열쇠(다른 PC) · 열쇠 없음 · 다른 이름은 지금처럼 막힘
//   ② [그만두기]: 이미 그만둔 응시면 그만둔 것으로 끝남(그 사이 더 쓴 답도 저장) ③ [듣기]: 답을 잃은 누름은 횟수를 더 쓰지 않고 다시 받음(정해진 횟수는 그대로)
// 로컬 Postgres(db_reset 뒤) + 가짜 구글 · 가짜 파일 저장소. 자료는 모두 지어낸 가상 자료.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual as eq, notStrictEqual as ne } from "node:assert";
import { type J, no, ok200, opts, world } from "./diag_world.ts";
import { aiIdle } from "../../supabase/functions/api/lib/diag_ai.ts";

const Wd = await world(8105, 8106);
const { sql, call, W, accounts, paper, issue, begin } = Wd;
const P: J = {};
const KEY = "tabkeyAAAAAAAAAAAAAAAAAAAA1", OTHER = "tabkeyBBBBBBBBBBBBBBBBBBBB2";
const saved = async (attempt: number, q: number) => (await sql`select s.answer from assess.item_scores s join assess.items i on i.id = s.item_id where s.attempt_id = ${attempt} and i.bank_question_id = ${q}`)[0].answer;

Deno.test({ name: "준비: 계정 · 가상 시험지", ...opts, fn: async () => {
  await accounts("dl");
  Object.assign(P, await paper("가상 진단 끊김 시험지"));
}});

Deno.test({ name: "① 시작의 답을 잃음: 같은 열쇠로 다시 입장 · 시작 → 같은 응시(시작 시각 · 답 그대로) · 다른 열쇠 · 열쇠 없음 · 다른 이름 · 짧은 열쇠는 막힘 · 제출 · 폐기 · 이어하기 뒤에도 막힘", ...opts, fn: async () => {
  const c = await issue(P.pid, "가상끊김"), send = (action: string, o: J = {}) => call({ action, code: c.code, name: "가상끊김", start_key: KEY, ...o }, "10.9.1.1");
  eq(ok200(await send("diagEnter")).examinee.resumed, false);
  const a = ok200(await send("diagStart")); // 이 답을 화면이 못 받았다고 본다
  const [s1] = await sql`select attempt_id::int as a, started_at, ver from assess.diag_sessions where id = ${c.id}`;
  ok200(await call({ action: "diagSave", session: a.session, answers: { [P.q[1]]: "가상 답" } }));
  const e = ok200(await send("diagEnter"));
  eq([e.ok, e.examinee?.resumed], [true, true], "새로 고쳐 다시 입장해도 이어 보는 시험으로 들어감");
  const b = ok200(await send("diagStart"));
  eq([b.ok, b.session], [true, a.session], "같은 세션으로 이어짐");
  const [s2] = await sql`select attempt_id::int as a, started_at, ver from assess.diag_sessions where id = ${c.id}`;
  eq(s2, s1, "응시 줄 · 시작 시각 그대로");
  eq((await sql`select count(*)::int as n from assess.attempts where taker_name = '가상끊김'`)[0].n, 1, "응시 줄이 둘이 되지 않음");
  const l = ok200(await call({ action: "diagLoad", session: b.session }));
  eq(l.responses[String(P.q[1])], "가상 답");
  // 다른 기기(다른 열쇠) · 앞 화면(열쇠 없음) · 꼴이 틀린 열쇠 · 다른 이름은 지금처럼
  for (const o of [{ start_key: OTHER }, { start_key: undefined }, { start_key: "짧음" }, { name: "가상다른" }]) {
    for (const act of ["diagEnter", "diagStart"]) eq(ok200(await send(act, o)), { ok: false, reason: "used" }, `${act} ${JSON.stringify(o)}`);
  }
  eq((await sql`select status, fails from assess.diag_sessions where id = ${c.id}`)[0], { status: "active", fails: 0 });
  // 같은 열쇠라도 다른 코드는 다른 세션
  const c2 = await issue(P.pid, "가상끊김둘");
  const t = ok200(await call({ action: "diagStart", code: c2.code, name: "가상끊김둘", start_key: KEY }, "10.9.1.1"));
  ne(t.session, a.session);
  // 다른 PC 에서 이어하기로 들어간 뒤: 옛 코드는 같은 열쇠로도 못 들어옴
  const r = ok200(await W("de", "diagSessionResume", { id: c.id }));
  eq(ok200(await send("diagStart")).ok, false, "이어하기 코드를 준 뒤 옛 코드");
  const n = ok200(await call({ action: "diagStart", code: r.code, name: "가상끊김", start_key: OTHER }, "10.9.1.2"));
  ne(n.session, a.session);
  eq(ok200(await call({ action: "diagStart", code: r.code, name: "가상끊김", start_key: OTHER }, "10.9.1.2")).session, n.session, "이어하기의 시작도 답을 잃으면 다시 보냄");
  eq(ok200(await call({ action: "diagStart", code: r.code, name: "가상끊김", start_key: KEY }, "10.9.1.1")), { ok: false, reason: "used" });
  // 제출 · 폐기 뒤
  ok200(await call({ action: "diagSubmit", session: n.session }));
  eq(ok200(await call({ action: "diagStart", code: r.code, name: "가상끊김", start_key: OTHER }, "10.9.1.2")).ok, false, "제출한 뒤");
  ok200(await W("de", "diagSessionRevoke", { id: c2.id }));
  eq(ok200(await call({ action: "diagStart", code: c2.code, name: "가상끊김둘", start_key: KEY }, "10.9.1.1")).ok, false, "폐기한 뒤");
}});

Deno.test({ name: "①-2 같은 순간: 같은 열쇠의 시작 둘 → 같은 세션 하나 · 응시 줄 하나", ...opts, fn: async () => {
  const c = await issue(P.pid, "가상둘다");
  const rs = await Promise.all([1, 2].map(() => call({ action: "diagStart", code: c.code, name: "가상둘다", start_key: KEY }, "10.9.2.1")));
  const [a, b] = rs.map((r) => ok200(r));
  eq([a.ok, b.ok, a.session === b.session], [true, true, true]);
  eq((await sql`select count(*)::int as n from assess.attempts where taker_name = '가상둘다'`)[0].n, 1);
}});

Deno.test({ name: "② 그만두기의 답을 잃음: 다시 보내면 그만둔 것으로 끝남 · 그 사이 더 쓴 답도 저장 · 그냥 저장 · 불러오기는 막힘 · 이어하기 코드로 다른 PC 가 들어간 뒤와 폐기한 뒤는 막힘", ...opts, fn: async () => {
  const b = await begin(P.pid, "가상그만끊김"), quit = (v: string) => call({ action: "diagSave", session: b.session, answers: { [P.q[1]]: v }, quit: true });
  eq(ok200(await quit("첫 답")).quit, true); // 이 답을 화면이 못 받았다고 본다
  const mark = async () => (await sql`select status, code_expires_at, ver from assess.diag_sessions where id = ${b.id}`)[0], m = await mark();
  eq(ok200(await quit("첫 답")).quit, true, "이미 그만둔 응시");
  eq(ok200(await quit("더 쓴 답")).quit, true);
  eq(await saved(b.attempt, P.q[1]), "더 쓴 답");
  eq(await mark(), m, "그만둔 표시는 그대로");
  no(await call({ action: "diagSave", session: b.session, answers: { [P.q[1]]: "몰래" } }), 404, "그만둔 뒤 그냥 저장");
  no(await call({ action: "diagLoad", session: b.session }), 404, "그만둔 뒤 불러오기");
  no(await call({ action: "diagSubmit", session: b.session }), 404, "그만둔 뒤 제출");
  no(await call({ action: "diagAudioPlay", session: b.session, bundle_id: P.bundle }), 404, "그만둔 뒤 듣기");
  // 시간이 끝난 뒤: 저장된 답과 같으면 끝남, 더 쓴 답이 있으면 저장하지 못했다고 알림
  await sql`update assess.diag_sessions set started_at = now() - interval '32 minutes', code_expires_at = now() - interval '32 minutes' where id = ${b.id}`;
  eq(ok200(await quit("더 쓴 답")).quit, true);
  eq(no(await quit("늦은 답"), 409).code, "time_over");
  eq(await saved(b.attempt, P.q[1]), "더 쓴 답");
  const r = ok200(await W("de", "diagSessionResume", { id: b.id }));
  no(await quit("코드 준 뒤"), 404, "이어하기 코드를 준 뒤");
  ok200(await call({ action: "diagStart", code: r.code, name: "가상그만끊김" }, "10.9.3.2"));
  no(await quit("들어간 뒤"), 404, "다른 PC 가 들어간 뒤");
  const z = await begin(P.pid, "가상그만폐기");
  ok200(await call({ action: "diagSave", session: z.session, answers: {}, quit: true }));
  await sql`update assess.diag_sessions set status = 'revoked' where id = ${z.id}`;
  no(await call({ action: "diagSave", session: z.session, answers: {}, quit: true }), 404, "폐기한 뒤");
}});

Deno.test({ name: "③ 듣기의 답을 잃음: 화면이 들은 횟수(heard)를 함께 보내면 못 받은 누름은 다시 받음 · 받은 뒤에는 정해진 횟수대로 · 횟수를 안 보내는 앞 화면은 그대로", ...opts, fn: async () => {
  const b = await begin(P.pid, "가상듣기끊김"), play = (heard?: unknown) => call({ action: "diagAudioPlay", session: b.session, bundle_id: P.bundle, ...(heard === undefined ? {} : { heard }) });
  const used = async () => (await sql`select audio_plays from assess.attempts where id = ${b.attempt}`)[0].audio_plays[P.bundle] ?? 0;
  eq(ok200(await play(0)).left, 1); // 못 받음
  eq([ok200(await play(0)).left, await used()], [1, 1], "같은 누름을 다시 — 횟수는 하나");
  eq([ok200(await play(0)).left, await used()], [1, 1], "또 못 받아도 하나");
  eq([ok200(await play(1)).left, await used()], [0, 2], "받은 뒤 두 번째");
  const last = ok200(await play(1));
  eq([last.left, await used(), typeof last.url], [0, 2, "string"], "마지막 한 번을 못 받아도 다시 받음");
  eq(no(await play(2), 409).code, "audio_used", "다 들은 뒤");
  for (const x of [0, -1, 5, "1", null, 1.5]) eq(no(await play(x), 409).code, "audio_used", `어긋난 값 ${JSON.stringify(x)}`);
  eq(no(await play(), 409).code, "audio_used", "앞 화면(횟수를 안 보냄)");
  eq(await used(), 2);
}});

Deno.test({ name: "닫기", ...opts, fn: async () => { await aiIdle(); await sql.end(); } });
