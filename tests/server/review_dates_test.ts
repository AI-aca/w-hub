// 1차 복습 테스트 날짜 넣기(tools/migrate/sql/review_dates_*.sql — 원장님 12-31) 서버 시험. 모두 가상 자료.
//   고른 수업 = 그날 반(lib/class_on.ts classOn) · 그 과목 · 6주차/12주차(없으면 가장 가까운 주) — 같은 규칙을 여기서 따로 셈해 줄마다 견준다.
//   점수는 한 점도 안 달라짐 · 두 번 돌려도 같음 · 붙은 점수가 그 주 테스트 칸에 보임 · 있던 날짜와 겹치는 줄은 그대로
import "../local/guard_first.ts";
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { watch } from "./race.ts";
import { buildWorld, type World } from "./class_world.ts";
import { classOn, membersOf } from "../../supabase/functions/api/lib/class_on.ts";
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

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
async function call(body: J): Promise<{ status: number; json: J }> {
  const res = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string) => (await call({ action: "login", credential: await googleToken({ email, name: email }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };
const T: Record<string, string> = {};
const W = (u: string, action: string, b: J = {}) => call({ action, token: T[u], ws: "weiz", ...b });
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
let w: World, term = 0, course = 0;
const text = (f: string) => Deno.readTextFileSync(new URL(`../../tools/migrate/sql/review_dates_${f}.sql`, import.meta.url));
const check = async () => Object.fromEntries((await sql.unsafe(text("check"))).map((r) => [r.무엇 as string, Number(r.건수)]));
const put = async () => { await sql.unsafe(text("put")).simple(); };
interface Rv { sub: number; st: string; no: number; score: number | null; state: string; ses: number | null; ver: number; at: string; by: string }
const rows = async () => await sql`select subject_id::int as sub, student_id::text as st, no::int as no, score::float as score, state, session_id::int as ses, ver::int as ver, updated_at::text as at, updated_by as by
  from class.review_scores where term_id = ${term} order by 1, 2, 3` as unknown as Rv[];
const evals = async () => (await Promise.all(w.classes[0].map((c) => W("owner", "evalClass", { term_id: term, class_id: c })))).map((r) => ok200(r).rows);

Deno.test({ name: "준비: 가상 자료 · 주차 열둘(13주차부터는 주차 없는 수업)", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  w = await buildWorld(sql, []);
  [course, term] = [w.courses[0], w.terms[0]];
  await sql`update class.records set test = null`;
  for (let i = 1; i <= 12; i++) await sql`insert into class.weeks (term_id, category, no, label) values (${term}, '수학', ${i}, ${`${i}주차`})`;
  await sql`update class.sessions s set week_id = x.id from class.weeks x where x.term_id = s.term_id and x.label = s.week_label and s.term_id = ${term}`;
  await sql`update class.review_scores set updated_by = 'migrate:class_import' where term_id = ${term}`;
  // 바로잡음: 승급을 곧바로 되돌린 학생은 늘 옛 반
  await sql`insert into class.class_moves (course_id, student_id, on_date, from_class, to_class, kind) values (${course}, ${w.students[50]}, '2025-03-20', ${w.classes[0][2]}, ${w.classes[0][0]}, '승급'), (${course}, ${w.students[50]}, '2025-03-21', ${w.classes[0][0]}, ${w.classes[0][2]}, '바로잡음')`;
  // 남겨 둘 줄: 이미 날짜 있음 · 그 수업에 테스트 점수가 있음
  const [a] = await rows();
  const [s1] = await sql`select c.session_id::int as id from class.session_cells c join class.sessions s on s.id = c.session_id where s.term_id = ${term} and c.subject_id = ${a.sub} order by s.on_date limit 1`;
  await sql`update class.review_scores set session_id = ${s1.id} where term_id = ${term} and subject_id = ${a.sub} and student_id = ${a.st} and no = ${a.no}`;
  await sql`analyze`;
}});

Deno.test({ name: "넣기: 줄마다 고른 수업이 맞음 · 점수 · 평가 그대로 · 두 번째는 0줄", ...opts, fn: async () => {
  const members = await sql.begin(async (tx) => await membersOf(tx as unknown as Tx, course));
  const ses = await sql`select s.id::int as id, s.on_date::text as d, s.start_t as t, c.subject_id::int as sub, c.class_id::int as cls, k.label
    from class.sessions s join class.session_cells c on c.session_id = s.id join class.weeks k on k.id = s.week_id where s.term_id = ${term} and s.kind = 'class' order by s.on_date, s.start_t, s.id` as unknown as { id: number; d: string; t: string; sub: number; cls: number; label: string }[];
  const own = new Map((await sql`select student_id::text as st, subject_id::int as sub, no::int as no, class_id::int as cls from class.review_scores where term_id = ${term}`).map((r) => [`${r.st}|${r.sub}|${r.no}`, r.cls as number]));
  const day = (d: string) => Date.parse(d) / 864e5, span = (l: string) => { const ds = ses.filter((x) => x.label === l).map((x) => day(x.d)); return [Math.min(...ds), Math.max(...ds)]; };
  const pickOf = (r: Rv) => {
    const m = members.get(r.st)!, want = r.no === 1 ? "6주차" : "12주차", [a, b] = span(want);
    const L = ses.filter((x) => x.sub === r.sub && x.cls === (m.e.status === "left" ? own.get(`${r.st}|${r.sub}|${r.no}`) : classOn(m.e, m.moves, x.d)));
    const far = (x: { d: string }) => Math.max(a - day(x.d), day(x.d) - b, 0);
    return L.find((x) => x.label === want) ?? [...L].sort((x, y) => far(x) - far(y) || x.d.localeCompare(y.d))[0] ?? null;
  };
  const was = await rows(), before = await evals(), c0 = await check();
  // 그 수업에 테스트 점수가 이미 있는 학생 하나
  const keep = was.find((r) => r.ses == null && r.no === 1 && members.get(r.st)!.e.status === "active" && pickOf(r))!, kp = pickOf(keep)!;
  await sql`insert into class.records (session_id, class_id, student_id, test, updated_by) values (${kp.id}, ${kp.cls}, ${keep.st}, 50, '') on conflict (session_id, class_id, student_id) do update set test = 50`;
  const base = await evals(), c1 = await check();
  eq([c0["학기 수(1 이어야 함)"], c0["줄수(모든 회차)"], c1["1회차 그 수업에 테스트 점수가 있음"]], [1, was.length, 1]);
  await put();
  const now = await rows(), c2 = await check();
  eq(now.map(({ ses: _s, ...r }) => r), was.map(({ ses: _s, ...r }) => r), "날짜 말고는 한 칸도 안 바뀜(고친 사람 · 고친 때도)");
  const taken = new Map<string, number>();
  let filled = 0, near = 0;
  for (const [i, r] of now.entries()) {
    const k = `${r.st}|${r.sub}`;
    if (was[i].ses != null) { eq(r.ses, was[i].ses, "있던 날짜는 그대로"); continue; }
    const p = pickOf(r), other = was.find((x) => x.st === r.st && x.sub === r.sub && x.no !== r.no)?.ses;
    const skip = !p || p.id === other || (r.no === 2 && taken.get(k) === p.id) || (r.st === keep.st && p.id === kp.id);
    if (r.no === 1 && p) taken.set(k, p.id);
    eq(r.ses, skip ? null : p!.id, `${r.st} 과목 ${r.sub} ${r.no}회차`);
    if (!skip) { filled++; if (p!.label !== (r.no === 1 ? "6주차" : "12주차")) near++; }
  }
  ok(filled > 500 && near > 0, `채움 ${filled} · 가까운 주 ${near}`);
  eq([c1["1회차 채움"] + c1["2회차 채움"], c2["1회차 채움"], c2["2회차 채움"]], [filled, undefined, undefined], "보는 문장의 건수 = 실제 채운 줄, 넣은 뒤 0");
  eq([c2["점수합 × 10"], c2["줄수(모든 회차)"]], [c0["점수합 × 10"], c0["줄수(모든 회차)"]]);
  eq(await evals(), base, "평가 · 석차가 한 점도 안 달라짐");
  ok(JSON.stringify(before) !== JSON.stringify(base), "견주는 시험이 점수를 보고 있음(테스트 한 칸을 넣으면 달라짐)");
  await put();
  eq(await rows(), now, "두 번 돌려도 같음");
  // 6주차 주간 입력의 테스트 칸에 1회차 점수가 보임
  const wk = (await sql`select id::int as id from class.weeks where term_id = ${term} and no = 6`)[0].id;
  let seen = 0;
  for (const c of new Map(ses.filter((x) => x.label === "6주차").map((x) => [`${x.cls}|${x.sub}`, x])).values()) {
    const sh = ok200(await W("owner", "weekSheet", { term_id: term, class_id: c.cls, subject_id: c.sub, week_id: wk }));
    for (const r of now) if (r.ses === c.id && r.sub === c.sub) { const x = sh.rows.find((y: J) => y.student.id === r.st); if (x) { eq([x.test, x.test_cut === true], [r.score, r.score != null && r.state !== "응시"], "전에 빼기로 둔 점수도 보이고 '평균에서 뺌' 표시가 붙음"); seen++; } }
  }
  ok(seen > 100, `화면에 보인 점수 ${seen}`);
}});
Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
