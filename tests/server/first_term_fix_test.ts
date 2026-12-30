// 실전특강 1차 자료 맞추기 SQL 두 벌(원장님 12-31): 날짜 없는 횟수를 주에 나눠 넣기(carried_dates_*) · 평가 비율을 2차와 같게(first_rules_*). 가상 자료로 넣기 전 · 넣은 뒤 · 두 번째 · 되돌리기까지.
import "../local/guard_first.ts";
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { watch } from "./race.ts";
import { buildWorld, type World } from "./class_world.ts";
import { classOn, membersOf, pausedOn } from "../../supabase/functions/api/lib/class_on.ts";
import { termMockData } from "../../supabase/functions/api/lib/class_mock.ts";
import type { Tx } from "../../supabase/functions/api/lib/db.ts";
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

type J = Record<string, any>;
async function call(body: J): Promise<{ status: number; json: J }> {
  const res = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string) => { const r = await call({ action: "login", credential: await googleToken({ email, name: email }) }); ok(r.json.token, `login ${email}: ${r.status} ${JSON.stringify(r.json)}`); return r.json.token as string; };
const opts = { sanitizeOps: false, sanitizeResources: false };
const T: Record<string, string> = {};
const W = (u: string, action: string, b: J = {}) => call({ action, token: T[u], ws: "weiz", ...b });
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
let w: World, term = 0, course = 0;
const I: J = {};
const text = (f: string) => Deno.readTextFileSync(new URL(`../../tools/migrate/sql/${f}.sql`, import.meta.url));
const check = async (f: string) => Object.fromEntries((await sql.unsafe(text(f))).map((r) => [r.무엇 as string, r.건수 == null ? r.값 as string : Number(r.건수)]));
const put = async (f: string) => { await sql.unsafe(text(f)).simple(); };
/** 맨 아래 주석으로 적어 둔 되돌리기 문장 */
const undoText = (f: string) => text(f).split("-- 되돌리기")[1].split("\n").slice(1).map((l) => l.replace(/^--\s{3}/, "")).join("\n");
const recs = async () => await sql`select r.session_id::int as s, r.class_id::int as c, r.student_id::text as u, r.att, r.book, r.beh, r.nt, r.hw, r.act, r.act_g, r.test::float as test, r.updated_by as by
  from class.records r join class.sessions x on x.id = r.session_id where x.term_id = ${term} order by 1, 2, 3` as unknown as J[];
const cars = async () => await sql`select subject_id::int as j, student_id::text as u, abs, late, book, beh from class.carried_counts where term_id = ${term} order by 1, 2` as unknown as J[];
const evals = async () => (await Promise.all(w.classes[0].map((c) => W("owner", "evalClass", { term_id: term, class_id: c })))).flatMap((r) => ok200(r).rows as J[]);

Deno.test({ name: "준비: 가상 자료 · 주차 열둘 · 1차와 같은 비율과 셈 방식 · 날짜 없는 횟수(결석 · 지각 · 교재 · 태도)", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  w = await buildWorld(sql, []);
  [course, term] = [w.courses[0], w.terms[0]];
  await sql`update class.rules set weights = ${sql.json({ att: 5, book: 5, beh: 10, hw: 15, act: 5, test: 25, mock: 35 })}, note_penalty = 0, hw_scale = ${sql.json({ A: 100, B: 60, C: 20, D: 0 })}, mock_mode = 'avg', act_mode = 'grade', test_mode = 'review' where course_id = ${course}`;
  await sql`update class.records set test = null, act = null`;
  for (let i = 1; i <= 12; i++) await sql`insert into class.weeks (term_id, category, no, label) values (${term}, '수학', ${i}, ${`${i}주차`})`;
  await sql`update class.sessions s set week_id = x.id from class.weeks x where x.term_id = s.term_id and x.label = s.week_label and s.term_id = ${term}`;
  await sql`update class.review_scores set updated_by = 'migrate:class_import' where term_id = ${term}`;
  // 아무도 기록을 안 넣은 수업 하나(그 반 2주차 토요일)
  const [e] = await sql`select c.session_id::int as s, c.class_id::int as c from class.session_cells c join class.sessions s on s.id = c.session_id where s.term_id = ${term} and s.week_label = '2주차' order by s.on_date, c.class_id limit 1`;
  I.empty = [e.s, e.c];
  await sql`delete from class.records where session_id = ${e.s} and class_id = ${e.c}`;
  // 횟수(가상 자료는 반 · 과목마다 수업이 넷쯤): 반을 옮긴 학생(3 · 24 · 45) · 휴회 학생(11) · 그만둔 학생(7)도 하나씩. 태도 9번은 수업 수보다 많아 한 수업에 둘 넘게
  const plan: [number, number, number, number, number][] = [[0, 2, 0, 1, 0], [3, 1, 0, 0, 2], [7, 1, 0, 0, 1], [11, 1, 0, 0, 0], [24, 1, 1, 1, 0], [21, 0, 0, 1, 9], [40, 2, 0, 0, 1], [42, 0, 1, 1, 0], [45, 1, 0, 1, 2], [61, 2, 0, 1, 2],
    ...Array.from({ length: 23 }, (_, k): [number, number, number, number, number] => [k + 12 + (k > 8 ? 4 : 0), k === 22 ? 1 : k === 9 ? 0 : 1, k < 2 ? 1 : 0, k > 1 && k < 4 ? 1 : 0, k > 3 && k < 11 ? 1 : 0])].filter((x, i, L) => L.findIndex((y) => y[0] === x[0]) === i) as [number, number, number, number, number][];
  for (const [i, abs, late, book, beh] of plan) await sql`insert into class.carried_counts (term_id, subject_id, student_id, abs, late, book, beh, updated_by) values (${term}, ${w.subjects[0][i % 3]}, ${w.students[i]}, ${abs}, ${late}, ${book}, ${beh}, '')`;
  I.sum = [0, 1, 2, 3].map((k) => plan.reduce((a, x) => a + x[k + 1], 0));
  // 수업 수보다 결석이 많은 학생 하나: 들어갈 만큼만 들어가고 나머지는 옮겨 온 횟수로 남아야 함
  await sql`insert into class.carried_counts (term_id, subject_id, student_id, abs, updated_by) values (${term}, ${w.subjects[0][0]}, ${w.students[50]}, 30, '')`;
}});

const KO = ["결석", "지각", "교재 미지참", "태도 지적"];
Deno.test({ name: "횟수 나눠 넣기: 모두 들어감(수업 수를 넘는 결석만 남음) · 출결 · 교재 · 태도 점수는 그대로 · 다른 학생은 한 칸도 안 바뀜 · 그날 그 반이던 수업에만 · 두 번째는 0줄 · 되돌리기", ...opts, fn: async () => {
  const r0 = await recs(), c0 = await cars(), e0 = await evals(), k0 = await check("carried_dates_check");
  eq(k0["학기 수(1 이어야 함. 넣은 뒤 0)"], 1);
  const over = k0["넣을 곳이 없어 옮겨 온 횟수로 남음 · 결석"] as number;
  ok(over > 0 && over < 30, `남는 결석 ${over}`);
  eq(KO.map((k) => [k0[`옮겨 온 횟수 · ${k}`], k0[`넣을 곳이 있는 횟수 · ${k}`], k0[`넣을 곳이 없어 옮겨 온 횟수로 남음 · ${k}`]]), I.sum.map((n: number, i: number) => i ? [n, n, 0] : [n + 30, n + 30 - over, over]));
  await put("carried_dates_put");
  const r1 = await recs(), c1 = await cars(), e1 = await evals(), k1 = await check("carried_dates_check");
  eq(c1.map((x) => [x.abs, x.late, x.book, x.beh]), c1.map((x) => [x.u === w.students[50] ? over : 0, 0, 0, 0]), "옮겨 온 횟수가 0 이 됨(못 넣은 것만 남음)");
  for (const k of KO) eq(k1[`합(주간 기록 + 옮겨 온 횟수) · ${k}`], k0[`합(주간 기록 + 옮겨 온 횟수) · ${k}`], `${k} 합은 앞뒤 같음`);
  // 고친 줄마다: 횟수가 있던 학생 · 그날 그 반 · 휴회 아님 · 아무도 안 넣은 수업이 아님 · 과제 · 테스트 · 발표 · 노트 값은 그대로 · 있던 지각 · 결석은 그대로
  const members = await sql.begin(async (tx) => await membersOf(tx as unknown as Tx, course));
  const day = new Map((await sql`select id::int as id, on_date::text as d from class.sessions where term_id = ${term}`).map((x) => [x.id as number, x.d as string]));
  const key = (x: J) => `${x.s}|${x.c}|${x.u}`, was = new Map(r0.map((x) => [key(x), x])), who = new Set(c0.map((x) => x.u));
  let changed = 0, made = 0;
  for (const x of r1) {
    const b = was.get(key(x));
    if (b && x.by === b.by) { eq(x, b); continue; }
    changed++; if (!b) made++;
    ok(who.has(x.u), "횟수가 있던 학생만");
    const m = members.get(x.u)!, d = day.get(x.s)!;
    if (m.e.status !== "left") { eq(classOn(m.e, m.moves, d), x.c, "그날 있던 반"); ok(!pausedOn(m.e, m.moves, d), "휴회한 날이 아님"); }
    ok(!(x.s === I.empty[0] && x.c === I.empty[1]), "아무도 안 넣은 수업에는 넣지 않음");
    for (const f of ["nt", "hw", "act", "act_g", "test"]) eq(x[f], b?.[f] ?? null, `${f} 값은 그대로`);
    if (b?.att === "지각" || b?.att === "결석") eq(x.att, b.att, "있던 출결은 그대로");
  }
  eq(r1.length, r0.length + made, "지운 줄 없음");
  ok(changed > 30 && made > 0, `고친 줄 ${changed} · 새 줄 ${made}`);
  // 평가: 출결 · 교재 · 태도 점수는 모두 같고, 달라지는 것은 결석이 들어간 학생의 과제(D)뿐
  let hw = 0;
  for (const [i, a] of e0.entries()) for (const [j, x] of Object.entries(a.comp as J)) {
    const y = e1[i].comp[j], had = c0.find((c) => c.u === a.student_id && String(c.j) === j);
    eq([y.attendance, y.textbook, y.attitude, y.activity, y.test, y.mock], [x.attendance, x.textbook, x.attitude, x.activity, x.test, x.mock], `${a.name} 과목 ${j}`);
    if (!had?.abs) eq([y.homework, y.total], [x.homework, x.total], "결석이 없는 학생 · 과목은 점수가 그대로");
    else if (y.homework !== x.homework) { ok(y.homework < x.homework); hw++; }
  }
  ok(hw > 0, "결석이 들어간 수업의 과제는 D 로 셈");
  const lg = await sql`select field, count(*)::int as n from class.change_log where email = 'migrate:carried_dates' group by field order by field`;
  ok(lg.length === 3 && lg.every((x) => x.n > 0), "바뀐 내역에 남음");
  await put("carried_dates_put");
  eq([await recs(), await cars()], [r1, c1], "두 번 돌려도 같음");
  // 되돌리기: 화면에서 그사이 고친 칸 하나는 그대로 두고 나머지는 처음과 같음
  await sql.unsafe(undoText("carried_dates_put")).simple();
  const bare = (L: J[]) => L.map(({ by: _b, ...x }) => x);
  eq([bare(await recs()), await cars()], [bare(r0), c0], "되돌리면 처음과 같음");
  await put("carried_dates_put");
  eq(bare(await recs()), bare(r1), "씨앗이 고정되어 다시 넣어도 같은 곳");
}});

Deno.test({ name: "1차 비율을 2차와 같게: 1차에만 따로 정한 기준 · 과정 기준과 다른 학기는 그대로 · 점수가 달라지는 예 셋 · 두 번째는 그대로 · 되돌리기", ...opts, fn: async () => {
  const rule = async (b: J) => { const { updated_at: _a, updated_by: _b, updated_by_name: _c, ...r } = ok200(await W("owner", "rulesGet", b)).rules; return r; };
  const c0 = await rule({ course_id: course }), t0 = await rule({ term_id: term }), o0 = await rule({ course_id: w.courses[1] }), e0 = await evals(), k0 = await check("first_rules_check");
  const LW = "항목 가중치(출결 · 교재 · 태도 · 과제 · 발표 · 테스트 · 모의고사)";
  eq([k0["1차로 찾은 학기 수(1 이어야 함)"], k0[`지금 ${LW}`], k0["지금 노트 미흡 감점"], k0["지금 모의고사 몫"], k0["지금 기준이 있는 곳"]], ["1", "5 · 5 · 10 · 15 · 5 · 25 · 35", "0", "회 환산 평균", "과정 기준을 따름"]);
  await put("first_rules_put");
  const t1 = await rule({ term_id: term }), e1 = await evals(), k1 = await check("first_rules_check");
  eq([t1.weights, t1.note_penalty, t1.mock_mode, t1.own], [{ att: 5, book: 5, beh: 5, hw: 10, act: 5, test: 20, mock: 50 }, 2, "subject", true]);
  for (const f of ["hw_scale", "alert", "cat_weights", "review_n", "act_mode", "test_mode", "points", "mock_default"]) eq(t1[f], t0[f], `${f} 는 그대로`);
  eq([await rule({ course_id: course }), await rule({ course_id: w.courses[1] })], [c0, o0], "과정 기준 · 다른 과정은 그대로");
  eq([k1[`지금 ${LW}`], k1["지금 노트 미흡 감점"], k1["지금 모의고사 몫"], k1["지금 기준이 있는 곳"]], [k0[`넣을 ${LW}`], k0["넣을 노트 미흡 감점"], k0["넣을 모의고사 몫"], "1차에 따로 정함"]);
  // 손셈: 비율 · 감점대로 과목 점수가 나옴(안 넣은 항목은 빼고 남은 비율로)
  for (const r of e1) for (const c of Object.values(r.comp as J)) {
    const P: [string, number][] = [["attendance", 5], ["textbook", 5], ["attitude", 5], ["homework", 10], ["activity", 5], ["test", 20], ["mock", 50]], on = P.filter(([k]) => c[k] != null);
    const v = Math.max(0, on.reduce((a, [k, n]) => a + c[k] * n, 0) / on.reduce((a, [, n]) => a + n, 0) - 2 * c.nt);
    ok(Math.abs(v - c.total) < 1e-9, `${r.name}: ${v} · ${c.total}`);
  }
  const f1 = (x: number | null) => x == null ? "-" : x.toFixed(1), ex = e0.map((a, i) => ({ a, b: e1[i] })).filter((x) => x.a.final != null).sort((x, y) => (y.b.final - y.a.final) - (x.b.final - x.a.final));
  for (const x of [ex[0], ex[ex.length >> 1], ex.at(-1)!]) console.log(`  예: ${x.a.name} 최종 종합 ${f1(x.a.final)} → ${f1(x.b.final)}`);
  ok(ex.some((x) => x.a.final !== x.b.final));
  await put("first_rules_put");
  eq(await rule({ term_id: term }), t1, "두 번 돌려도 같음");
  eq((await sql`select count(*)::int as n from class.change_log where email = 'migrate:first_rules'`)[0].n, 1, "두 번째는 바뀐 내역도 남지 않음");
  await sql.unsafe(undoText("first_rules_put")).simple();
  eq(await rule({ term_id: term }), t0, "되돌리면 과정 기준을 따름");
  // 1차에 이미 따로 정한 기준이 있던 경우의 되돌리기
  await sql`insert into class.term_rules (term_id, weights, cat_weights, hw_scale, note_penalty, alert, review_n, mock_mode, act_mode, test_mode, points) select ${term}, weights, cat_weights, hw_scale, 1, alert, review_n, 'avg', act_mode, test_mode, points from class.rules where course_id = ${course}`;
  const own = await rule({ term_id: term });
  await put("first_rules_put");
  eq((await rule({ term_id: term })).note_penalty, 2);
  await sql.unsafe(undoText("first_rules_put")).simple();
  eq(await rule({ term_id: term }), own, "따로 정했던 앞 값으로");
}});

Deno.test({ name: "확인 SQL 의 모의고사 학생 수 = 평가가 보는 것과 같음(어느 과목만 0점 · 비는 과목 · 한 번도 안 본 학생 · 일부만 본 학생)", ...opts, fn: async () => {
  const k = await check("first_rules_check"), num = (s: string) => Number(Object.entries(k).find(([n]) => n.startsWith(s))![1]);
  const names = new Set((await sql`select name from class.subjects where course_id = ${course} and active`).map((x) => x.name as string));
  const D = await sql.begin(async (tx) => await termMockData(tx as unknown as Tx, term));
  const has = new Set((await sql`select r.student_id::text as u from class.records r join class.sessions s on s.id = r.session_id where s.term_id = ${term} union select student_id::text from class.review_scores where term_id = ${term}`).map((x) => x.u as string));
  const zero = new Set<string>(), saw = new Map<string, number>(), open = new Set<string>();
  for (const x of D) {
    const lab = new Map(x.parts.map((p) => [p.id, p.label])), by = new Map<string, Set<string>>(), all = new Set<string>();
    for (const s of x.scores) if (has.has(s.student_id) && s.score != null) { const l = lab.get(s.part_id)!; by.set(s.student_id, (by.get(s.student_id) ?? new Set()).add(l)); all.add(l); }
    for (const l of all) open.add(l);
    for (const [u, L] of by) { saw.set(u, (saw.get(u) ?? 0) + 1); if ([...all].some((l) => names.has(l) && !L.has(l))) zero.add(u); }
  }
  eq([num("1차 평가에 드는 모의고사 수"), num("1차에 기록이 있는 학생 수"), num("①"), num("②")], [D.length, has.size, zero.size, [...names].filter((n) => !open.has(n)).length]);
  eq([num("모의고사를 한 번도 안 본"), num("모의고사를 일부만 본")], [[...has].filter((u) => !saw.has(u)).length, [...saw.values()].filter((n) => n < D.length).length]);
}});
Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
