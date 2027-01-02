// 새 학기 반 적용을 실제와 같은 꼴의 자료로(로컬 Postgres, db_reset 후. 자료는 모두 지어낸 것).
// 꼴: 1차 네 반 54명 → 2차 예정 42명(W1 15 · W2 16 · W3 11) · 예정 없는 12명(W1 1 · W3 3 · W4 5 · 반 없는 3). 2차에는 W4 수업이 없고, W1 에 이미 수업 기록이 한 줄 있다.
//   그 한 줄이 누구 것인가(그대로 W1 · W2 로 옮김 · 빠짐)에 따라 지나는 길이 달라 셋 다 본다.
// 지킬 것: 12명은 2차에서만 빠진다 · 1차 기록 · 평가 · 리포트는 그대로 · 2차 기록 한 줄은 값 그대로 남는다 · 두 번 눌러도 같다.
import "../local/guard_first.ts";
import { deepStrictEqual } from "node:assert";
import { watch } from "./race.ts";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { testPort } from "../local/ports.mjs";

const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8095);
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
const jwks = serveJwks(JWKS_PORT);
const handle = watch((await import("../../supabase/functions/api/handler.ts")).handle);
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
async function call(body: J): Promise<J> {
  const res = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  const json = await res.json();
  eq(res.status, 200, `${body.action} ${JSON.stringify(json)}`);
  return json;
}
let token = "";
const W = (action: string, b: J = {}) => call({ action, token, ws: "weiz", ...b });
const day = (n: number) => new Date(Date.now() + 9 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
const opts = { sanitizeOps: false, sanitizeResources: false };

/** 1차 반(없으면 "") → 2차 예정(없으면 "") → 몇 명. 더하면 예정 W1 15 · W2 16 · W3 11, 예정 없음 W1 1 · W3 3 · W4 5 · 반 없음 3 */
const PLAN: [string, string, number][] = [["W1", "W1", 8], ["W1", "W2", 4], ["W1", "", 1], ["W2", "W1", 5], ["W2", "W2", 8], ["W2", "W3", 1], ["W3", "W1", 1], ["W3", "W2", 3], ["W3", "W3", 7], ["W3", "", 3],
  ["W4", "W1", 1], ["W4", "W2", 1], ["W4", "W3", 3], ["W4", "", 5], ["", "", 3]];
const KS = ["W1", "W2", "W3", "W4"], END1 = -4, START2 = -3, DAY2 = -1;
type Kid = { id: string; was: string; to: string };

async function world(tag: string) {
  await W("classSetup", { kind: "course", name: `가상 ${tag}` });
  const course = (await W("classMeta")).courses.find((c: J) => c.name === `가상 ${tag}`).id as number, mine = (L: J[], n: string) => L.find((x) => x.course_id === course && x.name === n)!.id as number;
  for (const [name, s, e] of [["1차", -40, END1], ["2차", START2, 50]] as [string, number, number][]) await W("classSetup", { kind: "term", course_id: course, name, starts_on: day(s), ends_on: day(e) });
  await W("classSetup", { kind: "subject", course_id: course, name: "대수", category: "수학" });
  for (const name of KS) await W("classSetup", { kind: "class", course_id: course, name });
  const m = await W("classMeta"), t1 = mine(m.terms, "1차"), t2 = mine(m.terms, "2차"), sub = mine(m.subjects, "대수"), cls: Record<string, number> = Object.fromEntries(KS.map((k) => [k, mine(m.classes, k)]));
  const ses: { id: number; w: number; t: number }[] = [];
  for (const [t, d, ks] of [[t1, -30, KS], [t1, -10, KS], [t2, DAY2, KS.slice(0, 3)]] as [number, number, string[]][]) { // 2차에는 W4 수업이 없음
    await W("sessionSave", { term_id: t, on_date: day(d), start_t: "10:00", end_t: "12:00", week_label: `${d}`, cells: ks.map((k) => ({ class_id: cls[k], subject_id: sub })) });
    ses.push((await sql`select id::int as id, week_id::int as w, term_id::int as t from class.sessions where term_id = ${t} and on_date = ${day(d)}`)[0] as unknown as typeof ses[number]);
  }
  const center = (await sql`select id::int as id from org.centers where workspace_id = 'weiz' order by id limit 1`)[0].id as number, kids: Kid[] = [];
  for (const [was, to, n] of PLAN) for (let i = 0; i < n; i++) {
    const no = kids.length + 1, [{ id }] = await sql`insert into people.students (workspace_id, name, name_no, center_id, school_name, entry_year) values ('weiz', ${`가상${tag}${String(no).padStart(2, "0")}`}, 0, ${center}, '가상중', 2024) returning id::text as id`;
    await sql`insert into class.enrollments (course_id, student_id, class_id) values (${course}, ${id}, ${was ? cls[was] : null})`;
    if (was) for (const [j, s] of ses.slice(0, 2).entries()) await sql`insert into class.records (session_id, class_id, student_id, att, hw, act, test) values (${s.id}, ${cls[was]}, ${id}, '출석', ${["A", "B", "C"][(no + j) % 3]}, ${no % 4}, ${50 + ((no * 7 + j * 13) % 50)})`;
    kids.push({ id: id as string, was, to });
  }
  const from = (await W("classBoard", { term_id: t1, view: "next", next_term_id: t2 })).from;
  await W("nextPlace", { term_id: t1, next_term_id: t2, from, rows: kids.filter((k) => k.to).map((k) => ({ student_id: k.id, class_id: cls[k.to] })) });
  const wk = (await W("reportSets", { term_id: t1 })).terms.find((x: J) => x.id === t1).weeks as J[];
  const k = (await W("reportSetSave", { term_id: t1, name: "가상 리포트", mocks_only: false, from: { term_id: t1, on: wk[0].from }, to: { term_id: t1, on: wk.at(-1)!.to }, mock_ids: [], target: "all", class_ids: [], student_ids: [] })).made.no as number;
  return { course, t1, t2, sub, cls, ses, kids, k };
}
type World = Awaited<ReturnType<typeof world>>;

/** 1차에서 보이는 것 모두: 반 넷의 주간 기록 두 장 · 평가(1차 끝 날 명단) · 만든 리포트 · 입력 현황 · DB 의 기록 줄 */
async function first(w: World): Promise<J> {
  const out: J = { status: (await W("weekStatus", { term_id: w.t1 })).cells };
  for (const c of KS) {
    const q = { term_id: w.t1, class_id: w.cls[c] };
    out[`${c} 기록`] = []; for (const s of w.ses.slice(0, 2)) out[`${c} 기록`].push((await W("weekSheet", { ...q, subject_id: w.sub, week_id: s.w, session_id: s.id })).rows);
    const e = await W("evalClass", { ...q, on_date: day(END1) }); out[`${c} 평가`] = [e.rows, e.st];
    const r = await W("reportData", { ...q, k: w.k }); out[`${c} 리포트`] = [r.reports, r.students];
  }
  out.db = await sql`select r.* from class.records r join class.sessions s on s.id = r.session_id where s.term_id = ${w.t1} order by r.session_id, r.student_id`;
  return JSON.parse(JSON.stringify(out));
}
const second = async (w: World) => JSON.parse(JSON.stringify(await sql`select r.class_id::int as class_id, r.student_id::text as sid, r.att, r.hw, r.act::int as act, r.test::float as test from class.records r join class.sessions s on s.id = r.session_id where s.term_id = ${w.t2}`));
/** 이 과정에서 [적용]이 쓸 수 있는 표 모두 */
const whole = async (w: World) => JSON.stringify(await sql`select
  (select json_agg(e order by e.student_id) from class.enrollments e where e.course_id = ${w.course}) as enr, (select json_agg(m order by m.id) from class.class_moves m where m.course_id = ${w.course}) as moves,
  (select json_agg(p order by p.student_id) from class.next_places p where p.term_id = ${w.t2}) as plans, (select count(*)::int from class.change_log l where l.course_id = ${w.course}) as logs,
  (select json_agg(r order by r.session_id, r.student_id) from class.records r join class.sessions s on s.id = r.session_id where s.term_id in (${w.t1}, ${w.t2})) as recs`);

Deno.test({ name: "준비: 로그인", ...opts, fn: async () => {
  token = (await call({ action: "login", credential: await googleToken({ email: "owner@test.kr", name: "owner" }) })).token;
  for (const a of ["class", "scores_weekly"]) await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = ${a}`;
}});

// [누구의 기록인가, 1차 반, 2차 예정, 적용 뒤 그 기록이 적힌 반, 2차 주간 기록 장에 보이는가]
for (const [whose, was, to, at, seen] of [["그대로", "W1", "W1", "W1", true], ["옮김", "W1", "W2", "W2", true], ["빠짐", "W1", "", "W1", false]] as [string, string, string, string, boolean][]) {
  Deno.test({ name: `예정 42명 · 예정 없는 12명을 적용: 2차 W1 에 이미 있는 기록 한 줄이 '${whose}' 학생의 것`, ...opts, fn: async () => {
    const w = await world(whose), drops = w.kids.filter((k) => !k.to), kid = w.kids.find((k) => k.was === was && k.to === to)!, apply = { term_id: w.t1, next_term_id: w.t2 };
    await W("recordSave", { session_id: w.ses[2].id, class_id: w.cls.W1, student_id: kid.id, field: "hw", value: "A" });
    const rec = (c: string) => [{ class_id: w.cls[c], sid: kid.id, att: null, hw: "A", act: null, test: null }];
    eq(await second(w), rec("W1")); const before = await first(w);
    // 미리 보기: 수가 그대로 보이고, 빠질 학생 12명 가운데 2차 기록이 있는 학생만 표시
    const p = await W("nextPreview", apply), count = (f: (k: Kid) => boolean) => w.kids.filter(f).length, turn = (k: Kid) => !!k.to && k.was !== k.to;
    eq(p.classes.map((c: J) => [c.name, c.count]), [["W1", 15], ["W2", 16], ["W3", 11], ["W4", 0]]);
    eq([p.can_apply, p.summary], [true, { made: 0, moved: count(turn), paused: 0, same: 42 - count(turn), skipped: 0 }]);
    eq(p.unplanned.map((u: J) => [u.student_id, u.what, u.class_id, !!u.has]).sort(), drops.map((k) => [k.id, "drop", k.was ? w.cls[k.was] : null, k.id === kid.id]).sort());
    eq(await first(w), before, "미리 보기는 아무것도 바꾸지 않음");
    const a = await W("nextApply", { ...apply, seen: p.print });
    eq([a.stale, a.made, a.moved, a.same, a.dropped, a.skipped, a.unplanned], [undefined, 0, count(turn), 42 - count(turn), 12, [], []]);
    // 2차: 42명이 예정한 반에, 12명은 어느 반에도 없음
    const now = new Map((await sql`select student_id::text as s, class_id::int as c, status from class.enrollments where course_id = ${w.course}`).map((e) => [e.s as string, [e.c, e.status]]));
    for (const k of w.kids) eq(now.get(k.id), [k.to ? w.cls[k.to] : null, "active"], `${k.was || "반 없음"} → ${k.to || "예정 없음"}`);
    for (const [c, n] of [["W1", 15], ["W2", 16], ["W3", 11]] as [string, number][]) {
      const rows = (await W("weekSheet", { term_id: w.t2, class_id: w.cls[c], subject_id: w.sub, week_id: w.ses[2].w, session_id: w.ses[2].id })).rows as J[];
      eq(rows.map((r) => r.student.id).sort(), w.kids.filter((k) => k.to === c).map((k) => k.id).sort(), `2차 ${c} 명단`); eq(rows.length, n);
      eq(rows.filter((r) => r.hw != null).length, seen && c === at ? 1 : 0, `2차 ${c} 장에 보이는 기록`);
    }
    eq((await W("evalClass", { term_id: w.t2, class_id: w.cls.W4 })).rows, [], "2차 W4 에는 아무도 없음");
    eq(await second(w), rec(at), "이미 있던 2차 기록 한 줄은 값 그대로");
    // 1차: 보이는 것도 DB 도 그대로
    const after = await first(w); for (const x of Object.keys(before)) eq(after[x], before[x], `1차 ${x}`);
    // 두 번 · 세 번 눌러도 같음(새로 본 미리 보기로, 앞 미리 보기 그대로)
    const s0 = await whole(w), p2 = await W("nextPreview", apply); eq([p2.summary.same, p2.summary.moved, p2.unplanned], [42, 0, []]);
    for (const print of [p2.print, p.print]) { const b = await W("nextApply", { ...apply, seen: print }); eq([b.stale, b.made, b.moved, b.same, b.dropped], [undefined, 0, 0, 42, 0]); }
    eq(await whole(w), s0, "다시 눌러도 DB 그대로"); eq((await W("classTerm", { term_id: w.t2 })).next_wait ?? null, null, "적용 뒤 알림 없음");
    const end = await first(w); for (const x of Object.keys(before)) eq(end[x], before[x], `다시 누른 뒤 1차 ${x}`);
  }});
}

Deno.test({ name: "끝", ...opts, fn: async () => { await sql.end(); await jwks.shutdown?.(); } });
