// 일일보고서 새 줄 '다시 보내기' 시험(항목 128 — 옛 운영 사이트에서 있었던 사고와 같은 원리).
// 사고 원리: 저장 응답을 화면이 받지 못하면 화면은 같은 새 줄을 다시 보낸다(칸 저장 줄의 5초 다시 보내기). 서버가 또 넣으면 한 줄이 둘이 된다.
// 막는 법: 화면이 새 줄마다 정한 열쇠(client_key)를 같이 보내고, 서버는 같은 열쇠로 넣은 줄이 있으면 그 줄을 돌려준다(0028 유일 인덱스도 막음).
// 보는 것:
//   ① 응답을 못 받은 뒤 다시 보냄(차례로 두 번) → 한 줄, 두 번째 응답은 같은 줄(again)
//   ② 같은 열쇠 두 요청이 같은 순간 → 한 줄(race 3회, 홀수 회 거꾸로 출발)
//   ③ 조회 실패를 흉내(다른 연결이 그 열쇠 잠금을 쥐고 있어 서버의 '먼저 찾기'가 시간 초과) → 오류로 끝나고 새 줄 0, 잠금을 풀고 다시 보내면 한 줄
//   ④ 붙여넣기·비용 줄도 같음 · 열쇠 없이 보낸 옛 화면 요청은 전처럼 넣음 · 열쇠 모양이 틀리면 400
// 이름·학교는 모두 지어낸 것. 로컬 Postgres(db_reset 뒤).
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual } from "node:assert";
import postgres from "postgres";
import { race, same } from "./race.ts";
import { closeAll, DB_URL, type J, no, ok200, opts, row, setupAccounts, sql, W, WS } from "./daily_world.ts";

let k = 0;
/** 겹치지 않는 지난 날(2024-03-01 부터) */
const fresh = () => new Date(Date.UTC(2024, 2, 1 + k++)).toISOString().slice(0, 10);
const key = (p: string) => `${p}-${crypto.randomUUID()}`;
const nEntries = async (ck: string) => (await sql`select count(*)::int as n from daily.entries where workspace_id = ${WS} and (client_key = ${ck} or client_key like ${ck + ".%"})`)[0].n as number;
const nExps = async (ck: string) => (await sql`select count(*)::int as n from daily.expenses where workspace_id = ${WS} and client_key = ${ck}`)[0].n as number;

Deno.test({ name: "준비: 계정·시작 기준값", ...opts, fn: async () => {
  await setupAccounts();
  await sql`insert into daily.baselines (workspace_id, day, regular, special, separate) values (${WS}, '2020-01-01', 10, 1, 1)`;
}});

Deno.test({ name: "① 새 줄 다시 보내기(응답을 못 받음): 한 줄, 두 번째 응답은 같은 줄", ...opts, fn: async () => {
  const day = fresh(), ck = key("e");
  const body = { day, values: row("new", "regular", "가상다시보냄"), client_key: ck };
  const a = ok200(await W("ed", "dailyEntrySave", body), "첫 보내기");
  const b = ok200(await W("ed", "dailyEntrySave", body), "다시 보내기");
  deepStrictEqual([b.again, b.row.id, b.row.ver], [true, a.row.id, a.row.ver]);
  deepStrictEqual(await nEntries(ck), 1);
  // 다시 보낼 때 그사이 더 고친 칸이 있어도 서버는 새 줄을 넣지 않고 처음 줄을 돌려준다(남은 칸은 화면이 고침으로 이어 보냄)
  const c = ok200(await W("ed", "dailyEntrySave", { ...body, values: { ...body.values, memo: "가상 더 고침" } }), "더 고쳐 다시 보내기");
  deepStrictEqual([c.again, c.row.id, c.row.memo], [true, a.row.id, ""]);
  deepStrictEqual(await nEntries(ck), 1);
  // 학생수 표도 한 줄만 셈(신규 1)
  const [{ n }] = await sql`select count(*)::int as n from daily.entries where workspace_id = ${WS} and day = ${day} and deleted_at is null`;
  deepStrictEqual(n, 1);
}});

Deno.test({ name: "② 같은 열쇠 새 줄 둘이 같은 순간: 한 줄(3회)", ...opts, fn: async () => {
  await race(["dailyEntrySave"], {
    rounds: 3, statuses: [200, 200], setup: () => ({ day: fresh(), ck: key("r") }),
    calls: same(2, (s: { day: string; ck: string }) => W("ed", "dailyEntrySave", { day: s.day, values: row("re", "special", "가상동시"), client_key: s.ck })),
    check: async (rs, s) => {
      deepStrictEqual(await nEntries(s.ck), 1, "줄 하나");
      deepStrictEqual(rs[0].json.row.id, rs[1].json.row.id, "두 응답이 같은 줄");
      deepStrictEqual(rs.filter((r) => r.json.again).length, 1, "하나는 다시 보냄으로 판정");
    },
  });
  await race(["dailyExpenseSave"], {
    rounds: 3, statuses: [200, 200], setup: () => ({ day: fresh(), ck: key("x") }),
    calls: same(2, (s: { day: string; ck: string }) => W("ed", "dailyExpenseSave", { day: s.day, values: { method: "법인카드", amount: 12000, note: "가상" }, client_key: s.ck })),
    check: async (rs, s) => { deepStrictEqual(await nExps(s.ck), 1, "비용 줄 하나"); deepStrictEqual(rs[0].json.row.id, rs[1].json.row.id); },
  });
  await race(["dailyEntryPaste"], {
    rounds: 3, statuses: [200, 200], setup: () => ({ day: fresh(), ck: key("p") }),
    calls: same(2, (s: { day: string; ck: string }) => W("ed", "dailyEntryPaste", { day: s.day, rows: [row("diag", null, "가상붙임1"), row("pre", "special", "가상붙임2")], client_key: s.ck })),
    check: async (rs, s) => {
      deepStrictEqual([rs[0].json.errors, await nEntries(s.ck)], [[], 2], "붙인 두 줄만");
      deepStrictEqual(rs.map((r) => r.json.added), [2, 2]);
      deepStrictEqual(rs.filter((r) => r.json.again).length, 1);
    },
  });
}});

Deno.test({ name: "③ 조회 실패를 흉내(먼저 찾기가 시간 초과): 오류로 끝나고 새 줄 0 · 다시 보내면 한 줄", ...opts, fn: async () => {
  const day = fresh(), ck = key("f");
  const body = { day, values: row("new", "separate", "가상조회실패"), client_key: ck };
  // 다른 연결이 그 열쇠의 잠금을 쥐고 있으면 서버의 '같은 열쇠 줄 찾기'는 기다리다 statement_timeout(20초)으로 실패한다
  const other = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });
  try {
    await other`select pg_advisory_lock(hashtext(${`daily-ck|${WS}|${ck}`}))`;
    const r = await W("ed", "dailyEntrySave", body);
    deepStrictEqual(r.status >= 500, true, `찾기 실패는 오류여야 함(줄 없음으로 보고 넣으면 안 됨): ${r.status}`);
    deepStrictEqual(await nEntries(ck), 0, "실패한 저장은 줄을 남기지 않음");
    await other`select pg_advisory_unlock(hashtext(${`daily-ck|${WS}|${ck}`}))`;
  } finally { await other.end(); }
  const a = ok200(await W("ed", "dailyEntrySave", body), "다시 보내기");
  deepStrictEqual([a.again ?? false, await nEntries(ck)], [false, 1]);
  const b = ok200(await W("ed", "dailyEntrySave", body), "또 다시 보내기");
  deepStrictEqual([b.again, b.row.id, await nEntries(ck)], [true, a.row.id, 1]);
}});

Deno.test({ name: "④ 붙여넣기·비용 다시 보내기 · 열쇠 없는 옛 요청 · 틀린 열쇠", ...opts, fn: async () => {
  const day = fresh(), ck = key("q");
  const rows = [row("new", "regular", "가상붙임가"), row("quit", "special", "가상붙임나"), row("diag", null, "가상붙임다")];
  const a = ok200(await W("ed", "dailyEntryPaste", { day, rows, client_key: ck }));
  const b = ok200(await W("ed", "dailyEntryPaste", { day, rows, client_key: ck }));
  deepStrictEqual([a.added, a.again ?? false, b.added, b.again, b.ids], [3, false, 3, true, a.ids]);
  deepStrictEqual(await nEntries(ck), 3);
  // 다른 열쇠(화면에서 글을 고쳐 다시 넣음)는 새로 넣는다
  ok200(await W("ed", "dailyEntryPaste", { day, rows: rows.slice(0, 1), client_key: key("q2") }));
  const xk = key("y");
  const x1 = ok200(await W("ed", "dailyExpenseSave", { day, values: { method: "법인카드", amount: 5000, note: "" }, client_key: xk }));
  const x2 = ok200(await W("ed", "dailyExpenseSave", { day, values: { method: "법인카드", amount: 5000, note: "" }, client_key: xk }));
  deepStrictEqual([x2.again, x2.row.id, await nExps(xk)], [true, x1.row.id, 1]);
  // 열쇠 없이(옛 화면) 두 번 보내면 전처럼 두 줄 — 막는 것은 열쇠를 보낸 요청만
  const d2 = fresh();
  ok200(await W("ed", "dailyEntrySave", { day: d2, values: row("diag", null, "가상옛화면") }));
  ok200(await W("ed", "dailyEntrySave", { day: d2, values: row("diag", null, "가상옛화면") }));
  deepStrictEqual((await sql`select count(*)::int as n from daily.entries where workspace_id = ${WS} and day = ${d2}`)[0].n, 2);
  for (const bad of ["짧음", "a b c d e f g h", "x".repeat(41)]) no(await W("ed", "dailyEntrySave", { day: d2, values: row("diag", null, "가상"), client_key: bad }), 400, `틀린 열쇠 ${bad}`);
  // 열람 계정은 열쇠가 있어도 못 넣음(권한 검사는 열쇠 찾기보다 먼저)
  no(await W("vw", "dailyEntrySave", { day: d2, values: row("diag", null, "가상"), client_key: key("v") }), 403);
  // DB 도 막는다: 같은 작업공간에 같은 열쇠 줄을 직접 두 번 넣으면 유일 인덱스가 거절(0028)
  const dk = key("db");
  await sql`insert into daily.entries (workspace_id, day, kind, sub, course, student_name, client_key) values (${WS}, ${d2}, 'in', 'new', 'regular', '가상직접', ${dk})`;
  let code = "";
  try { await sql`insert into daily.entries (workspace_id, day, kind, sub, course, student_name, client_key) values (${WS}, ${d2}, 'in', 'new', 'regular', '가상직접', ${dk})`; } catch (e) { code = (e as J).code; }
  deepStrictEqual(code, "23505");
}});

Deno.test({ name: "⑤ 고침 다시 보내기(L1): 보낸 칸이 이미 지금 값이면 같음 · 다른 분 값이면 충돌 · 다른 작업공간의 같은 열쇠는 남의 줄", ...opts, fn: async () => {
  const day = fresh();
  const a = ok200(await W("ed", "dailyEntrySave", { day, values: row("new", "regular", "가상고침다시"), client_key: key("l1") })).row;
  const edit = { id: a.id, ver: a.ver, values: { memo: "가상 고친 기록", grade: 3 } };
  const b = ok200(await W("ed", "dailyEntrySave", edit), "첫 고침");
  const c = ok200(await W("ed", "dailyEntrySave", edit), "응답을 못 받아 같은 고침을 다시 보냄(옛 ver)");
  deepStrictEqual([c.same, c.conflict ?? false, c.row.ver], [true, false, b.row.ver], "충돌 아님 · 판은 그대로");
  ok200(await W("ed2", "dailyEntrySave", { id: a.id, ver: b.row.ver, values: { memo: "가상 다른 분" } }), "다른 분 고침");
  const d = ok200(await W("ed", "dailyEntrySave", edit), "옛 고침을 또 보냄 — 이제 값이 다름");
  deepStrictEqual([d.conflict, d.row.memo], [true, "가상 다른 분"]);
  const x = ok200(await W("ed", "dailyExpenseSave", { day, values: { method: "법인카드", amount: 7000, note: "" }, client_key: key("l1x") })).row;
  const xe = { id: x.id, ver: x.ver, values: { amount: 8000, note: "가상 비용 고침" } };
  ok200(await W("ed", "dailyExpenseSave", xe));
  deepStrictEqual(ok200(await W("ed", "dailyExpenseSave", xe)).same, true, "비용도 같음");
  deepStrictEqual(ok200(await W("ed", "dailyExpenseSave", { ...xe, values: { amount: 9000 } })).conflict, true, "다른 값은 충돌");
  // 다른 작업공간에 같은 열쇠 줄이 있어도(유일 인덱스는 작업공간마다) 이 작업공간 요청은 그 줄을 돌려주지 않고 새로 넣는다
  const ok2 = key("ws");
  await sql`insert into daily.entries (workspace_id, day, kind, sub, course, student_name, client_key) values ('weiz', ${day}, 'in', 'new', 'regular', '가상남의줄', ${ok2})`;
  const mine = ok200(await W("ed", "dailyEntrySave", { day, values: row("new", "regular", "가상내줄"), client_key: ok2 }));
  deepStrictEqual([mine.again ?? false, mine.row.student_name], [false, "가상내줄"]);
  deepStrictEqual((await sql`select workspace_id from daily.entries where client_key = ${ok2} order by workspace_id`).map((r) => r.workspace_id), ["weiz", WS]);
}});

Deno.test({ name: "⑥ 공용 열쇠 표(core.resends, 0028): 보안 규칙 켜짐·공개 키 권한 0 · 작업공간·동작·열쇠마다 한 줄(DB 도 막음)", ...opts, fn: async () => {
  const [t] = await sql`select c.relrowsecurity as rls, has_table_privilege('whub_app', c.oid, 'select,insert') as app,
                          exists (select 1 from pg_roles where rolname = 'anon') and has_table_privilege('anon', c.oid, 'select') as anon
                        from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'core' and c.relname = 'resends'`;
  deepStrictEqual([t.rls, t.app, t.anon], [true, true, false]);
  const ck = key("t");
  await sql`insert into core.resends (workspace_id, action, client_key, ref) values (${WS}, 'followupSave', ${ck}, '1')`;
  let code = "";
  try { await sql`insert into core.resends (workspace_id, action, client_key, ref) values (${WS}, 'followupSave', ${ck}, '2')`; } catch (e) { code = (e as J).code; }
  deepStrictEqual(code, "23505");
  await sql`insert into core.resends (workspace_id, action, client_key, ref) values ('weiz', 'followupSave', ${ck}, '3')`; // 다른 작업공간은 따로
  await sql`delete from core.resends where client_key = ${ck}`;
}});


Deno.test({ name: "⑥ 답을 못 받은 새 줄을 삭제(보낸 열쇠로): 들어와 있으면 지우고 · 없으면 아무 일 없음 · 다른 분이 고쳤으면 묻게 · 비용 줄도 같음", ...opts, fn: async () => {
  for (const [save, del, vals, more, n] of [["dailyEntrySave", "dailyEntryDelete", row("new", "regular", "가상열쇠삭제"), { memo: "다른 분 고침" }, nEntries], ["dailyExpenseSave", "dailyExpenseDelete", { method: "법인카드", amount: 5000, note: "" }, { note: "다른 분 고침" }, nExps]] as const) {
    const day = fresh(), ck = key("d");
    const none = ok200(await W("ed", del, { client_key: ck }), "아직 안 들어옴");
    deepStrictEqual([none.same, none.row, await n(ck)], [true, null, 0]);
    const a = ok200(await W("ed", save, { day, values: vals, client_key: ck })).row;
    const gone = ok200(await W("ed", del, { client_key: ck }), "들어온 줄");
    deepStrictEqual([gone.row.id, gone.row.deleted], [a.id, true]);
    deepStrictEqual(ok200(await W("ed", del, { client_key: ck }), "두 번").same, true);
    const ck2 = key("d2"), b = ok200(await W("ed", save, { day, values: vals, client_key: ck2 })).row;
    ok200(await W("ed", save, { id: b.id, ver: b.ver, values: more }));
    const c = ok200(await W("ed", del, { client_key: ck2 }), "다른 분이 고친 줄");
    deepStrictEqual([c.conflict, c.row.deleted], [true, false]);
    no(await W("vw", del, { client_key: ck2 }), 403, "열람 권한");
    no(await W("ed", del, {}), 400, "번호도 열쇠도 없음");
  }
}});

Deno.test({ name: "닫기", ...opts, fn: closeAll });
