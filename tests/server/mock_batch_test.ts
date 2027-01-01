// 모의고사 시험을 한 번에 읽기 · 응시자를 한 번에 넣기(질의 수 줄이기)가 고치기 전과 같은 값인지. 로컬 Postgres(db_reset 후), 가상 자료만.
//   ① loadSheets(여러 시험, 질의 5번) · loadSheet(한 시험) = 고치기 전 loadSheet(시험마다 질의 5번, 아래 OLD 에 f57de01b 의 글 그대로)
//      — 시험 셋(문항 · 커트라인 · 명부 학생 · 보존용 기록 · 빈 점수 · 문항 없는 과목) · 응시 줄 몇 개만(only) · 없는 시험 · 빈 목록
//   ② mocksLoad(실전특강 평가 · 첫 화면 · 리포트가 학기 회차마다 부름) = 고치기 전 mocksLoad(회차마다 질의 6번)
//   ③ mockTakerAdd: 응시 줄 · 바뀐 내역을 한 번에 넣어도 줄 차례 · 칸 값이 학생마다 넣던 때와 같음. 이미 있는 학생은 건너뜀. 센터 밖 학생이 섞이면 아무것도 안 넣음
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import type { Tx } from "../../supabase/functions/api/lib/db.ts";
import { type Cutoff, examOf, loadSheet, loadSheets, type Sheet, sheetOut, sheetsOut, SUBJ, type Subj, toCalc } from "../../supabase/functions/api/lib/mock_data.ts";
import type { Num } from "../../supabase/functions/api/lib/mock_calc.ts";
import { mockParts, mocksLoad, type TermMock } from "../../supabase/functions/api/lib/class_mock.ts";
import { setLog } from "../../supabase/functions/api/lib/mock_setup.ts";

const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
import { testPort } from "../local/ports.mjs";
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8118);
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
const jwks = serveJwks(JWKS_PORT);
const { handle } = await import("../../supabase/functions/api/handler.ts");
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
async function call(body: J): Promise<{ status: number; json: J }> {
  const res = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string) => (await call({ action: "login", credential: await googleToken({ email, name: email }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };
const T: J = {}, S: J = {}, C: J = {};
const E: number[] = [];
const W = (u: string, action: string, b: J = {}) => call({ action, token: T[u], ws: "weiz", ...b });
const ok200 = (r: { status: number; json: J }, m = "") => { eq(r.status, 200, `${m} ${JSON.stringify(r.json)}`); return r.json; };
/** 응답에 실리는 꼴(JSON 글자)로 견준다 — Map 은 [키, 값] 차례로 */
const flat = (sh: Sheet) => JSON.stringify({ ...sh, scores: [...sh.scores] });

// ── 고치기 전 코드(f57de01b lib/mock_data.ts loadSheet · lib/class_mock.ts mocksLoad, 글 그대로) ──
async function OLD_loadSheet(tx: Tx, examId: number, only?: number[]): Promise<Sheet> {
  const all = only === undefined, ids = only ?? [];
  const secs = await tx`select id::int as id, key, rev from assess.sections where assessment_id = ${examId}`;
  const sec = {} as Sheet["sec"];
  for (const s of SUBJ) {
    const f = secs.find((x) => x.key === s);
    sec[s] = f ? { id: f.id as number, rev: f.rev as number } : { id: 0, rev: 0 };
  }
  const items = { math: [], sci: [] } as Sheet["items"];
  for (const it of await tx`select i.id::int as id, i.no, i.area, i.max::float as max, s.key from assess.items i join assess.sections s on s.id = i.section_id
                             where i.assessment_id = ${examId} order by i.sort, i.id`) {
    items[it.key as Subj]?.push({ id: it.id as number, no: it.no as string, area: it.area as string, max: it.max as number });
  }
  const cutoffs = await tx`select id::int as id, name, math::float as math, sci::float as sci, total::float as total
                           from assess.cutoffs where assessment_id = ${examId} order by sort, id` as unknown as Cutoff[];
  const takers = (await tx`
    select a.id::int as id, a.student_id::text as student_id, a.taker_name, coalesce(s.name, '') as s_name, coalesce(s.name_no, 0) as name_no, coalesce(s.school_name, '') as school,
           a.center_id::int as center_id, coalesce(c.name, '') as center, coalesce(c.kind, '') as center_kind, coalesce(a.grade_at, '') as grade, a.ver
    from assess.attempts a left join people.students s on s.id = a.student_id left join org.centers c on c.id = a.center_id
    where a.assessment_id = ${examId} and (${all} or a.id = any(${ids}::bigint[])) order by a.id`).map((r) => ({
      id: r.id as number, student_id: r.student_id as string | null, taker_name: r.taker_name as string,
      name: (r.student_id ? r.s_name : r.taker_name) as string, name_no: r.name_no as number, school: r.school as string,
      center_id: r.center_id as number | null, center: r.center as string, center_kind: r.center_kind as string,
      grade: r.grade as string, ver: r.ver as number, keep: !r.student_id,
    }));
  const pos = new Map<number, [Subj, number]>();
  for (const s of SUBJ) items[s].forEach((it, i) => pos.set(it.id, [s, i]));
  const scores = new Map<number, Record<Subj, Num[]>>();
  for (const t of takers) scores.set(t.id, { math: items.math.map(() => null), sci: items.sci.map(() => null) });
  for (const r of await tx`select sc.attempt_id::int as a, sc.item_id::int as i, sc.score::float as v from assess.item_scores sc
                            join assess.attempts a on a.id = sc.attempt_id where a.assessment_id = ${examId} and sc.score is not null
                              and (${all} or a.id = any(${ids}::bigint[]))`) {
    const p = pos.get(r.i as number), row = scores.get(r.a as number);
    if (p && row) row[p[0]][p[1]] = r.v as number;
  }
  return { sec, items, cutoffs, takers, scores };
}
async function OLD_mocksLoad(tx: Tx, list: TermMock[]) {
  return await Promise.all(list.map(async (m) => {
    const [e] = await tx`select config from assess.assessments where id = ${m.assessment_id}`;
    const sh = await OLD_loadSheet(tx, m.assessment_id);
    return { m, ...mockParts(toCalc({ config: (e?.config ?? {}) as never }, sh), sh.takers.map((t) => t.student_id), m.id * 1000) };
  }));
}

Deno.test({ name: "준비: 학생 7명(센터 둘) · 모의고사 셋(문항 · 점수 · 보존용 기록 · 문항 없는 과목) · 센터 범위 입력 계정", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  // 센터는 이름을 적지 않고 me().centers 의 앞 둘(A · B)로 고른다(공개 저장소 — 센터 이름을 코드에 두지 않음)
  const cs = ((await call({ action: "me", token: T.owner })).json.centers as { id: number; workspace_id: string }[]).filter((c) => c.workspace_id === "weiz");
  C.A = cs[0].id; C.B = cs[1].id;
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock'`;
  await login("mb-sed@test.kr");
  ok200(await call({ action: "userSave", token: T.owner, email: "mb-sed@test.kr", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_mock", role: "editor" }] }));
  // scores_mock 은 센터를 나누지 않는 영역이라 관리 화면으로는 센터 범위를 못 준다. 서버 방어를 보려고 직접 넣는다(mock_test.ts 와 같음)
  await sql`update core.memberships set center_ids = ${[C["A"]]} where email = 'mb-sed@test.kr' and area = 'scores_mock'`;
  T.sed = await login("mb-sed@test.kr");
  for (const [n, c] of [["가", "A"], ["나", "B"], ["다", "A"], ["라", "B"], ["마", "A"], ["바", "A"], ["사", "B"]]) {
    S[n] = ok200(await W("owner", "studentSave", { name: `묶${n}`, center_id: C[c] })).id;
  }
  for (const [round, math, sci] of [[1, 4, 3], [2, 2, 0], [3, 3, 2]]) {
    const id = ok200(await W("owner", "mockCreate", { school_year: 2051, round, title: `${round}차` })).id as number;
    E.push(id);
    if (math) ok200(await W("owner", "mockItemAdd", { id, subject: "math", items: Array.from({ length: math }, (_, i) => ({ no: String(i + 1), area: ["대수", "기하", "조합"][i % 3], max: 5 + i })) }));
    if (sci) ok200(await W("owner", "mockItemAdd", { id, subject: "sci", items: Array.from({ length: sci }, (_, i) => ({ no: String(i + 1), area: ["물리", "화학"][i % 2], max: 4 })) }));
    ok200(await W("owner", "mockTakerAdd", { id, student_ids: round === 2 ? [S.나, S.가] : [S.가, S.나, S.다, S.라] }));
  }
  // 보존용 기록(명부 학생 아님) 한 줄 · 점수(빈칸 · 0 · 소수 섞음)
  await sql`insert into assess.attempts (assessment_id, center_id, taker_name, created_by, updated_by) values (${E[0]}, ${C["B"]}, '옛사람', 'owner@test.kr', 'owner@test.kr')`;
  let k = 0;
  for (const r of await sql`select a.id::int as a, i.id::int as i from assess.attempts a join assess.items i on i.assessment_id = a.assessment_id
                            where a.assessment_id = any(${E}::bigint[]) order by a.id, i.id`) {
    k++;
    if (k % 4 === 0) continue; // 빈칸(줄 없음)
    await sql`insert into assess.item_scores (attempt_id, item_id, score) values (${r.a}, ${r.i}, ${k % 5 === 0 ? 0 : (k % 7) + 0.5})`;
  }
}});

Deno.test({ name: "① loadSheets · loadSheet = 고치기 전 loadSheet(시험마다) — 시험 셋 · 응시 줄 몇 개만 · 없는 시험 · 빈 목록", ...opts, fn: async () => {
  await sql.begin(async (tx) => {
    const t = tx as unknown as Tx;
    const many = await loadSheets(t, [E[2], E[0], E[1], E[0]]); // 차례 섞고 겹쳐도
    eq([...many.keys()], [E[2], E[0], E[1]], "겹친 번호는 한 번, 차례는 준 차례");
    for (const id of E) {
      const old = await OLD_loadSheet(t, id);
      eq(flat(many.get(id)!), flat(old), `시험 ${id} 여러 개 한 번에`);
      eq(flat(await loadSheet(t, id)), flat(old), `시험 ${id} 한 개`);
      ok(old.takers.length > 0 && old.cutoffs.length > 0, "자료가 있는 시험으로 견줌");
    }
    ok((await OLD_loadSheet(t, E[0])).takers.some((x) => x.keep), "보존용 기록 포함");
    eq((await OLD_loadSheet(t, E[1])).items.sci.length, 0, "문항 없는 과목 포함");
    const two = (await OLD_loadSheet(t, E[0])).takers.slice(1, 3).map((x) => x.id);
    eq(flat(await loadSheet(t, E[0], two)), flat(await OLD_loadSheet(t, E[0], two)), "응시 줄 몇 개만(only)");
    eq(flat(await loadSheet(t, E[0], [])), flat(await OLD_loadSheet(t, E[0], [])), "only = 빈 목록");
    eq(flat(await loadSheet(t, 987654321)), flat(await OLD_loadSheet(t, 987654321)), "없는 시험");
    eq((await loadSheets(t, [])).size, 0, "빈 목록은 질의 없이 빈 결과");
  });
}});

Deno.test({ name: "①-2 sheetsOut(성적 추이가 시험 여럿을 한 번에) = sheetOut(시험마다) · 받은 차례 그대로 · mockTrend 질의 수는 시험 수와 상관없음", ...opts, fn: async () => {
  await sql.begin(async (tx) => {
    const t = tx as unknown as Tx;
    await tx`update assess.assessments set updated_by = '' where id = ${E[1]}`; // 고친 사람을 모르는 시험(이름 빈칸)
    const es = [];
    for (const id of [E[2], E[0], E[1]]) es.push(await examOf(t, "weiz", id));
    for (const keep of [true, false]) {
      const each = [];
      for (const e of es) each.push(await sheetOut(t, e, keep));
      eq(await sheetsOut(t, es, keep), each, `보존용 이름 ${keep ? "보임" : "가림"}`);
    }
    eq((await sheetOut(t, es[1], true)).takers.some((x) => x.keep), true, "보존용 기록 포함");
    eq(await sheetsOut(t, [], true), [], "시험이 없으면 빈 목록");
  });
  const tr = ok200(await W("owner", "mockTrend", { school_year: 2051 }));
  eq(tr.exams.map((x: J) => x.exam.id), E, "회차 차례");
  for (const x of tr.exams) { const { ok: _o, ...one } = ok200(await W("owner", "mockGet", { id: x.exam.id })), { ok: _p, ...many } = x; eq(many, one, `시험 ${x.exam.id}: 추이 = 시험 열기`); }
}});

Deno.test({ name: "② mocksLoad(학기 회차 한 번에) = 고치기 전 mocksLoad(회차마다)", ...opts, fn: async () => {
  await sql.begin(async (tx) => {
    const t = tx as unknown as Tx;
    const list = E.map((aid, i) => ({ id: 900 + i, no: i + 1, assessment_id: aid, title: `${i + 1}차`, school_year: 2051, round: i + 1, date: null, mock_date: null, on_date: null, rank_basis: "all", ver: 1 })) as TermMock[];
    const a = await mocksLoad(t, list), b = await OLD_mocksLoad(t, list);
    eq(JSON.stringify(a), JSON.stringify(b));
    ok(a.every((x) => x.parts.length > 0) && a.some((x) => x.scores.length > 0), "칸 · 점수가 있는 회차로 견줌");
    eq(await mocksLoad(t, []), []);
  });
}});

Deno.test({ name: "③ mockTakerAdd 한 번에 넣기: 줄 차례 · 바뀐 내역 칸 값이 학생마다 넣던 때와 같음 · 이미 있는 학생 건너뜀 · 센터 밖이 섞이면 아무것도 안 넣음", ...opts, fn: async () => {
  const id = E[1]; // 가 · 나 가 이미 있음
  const want = [S.마, S.가, S.바, S.사, S.다];
  const before = (await sql`select count(*)::int as n from assess.attempt_log where assessment_id = ${id}`)[0].n;
  // 센터 범위(센터 A 만) 입력: 센터 B 학생(사)이 섞이면 403, 응시 줄 · 바뀐 내역 0
  eq((await W("sed", "mockTakerAdd", { id, student_ids: want })).status, 403);
  eq((await sql`select count(*)::int as n from assess.attempts where assessment_id = ${id}`)[0].n, 2, "센터 밖이 섞이면 아무것도 안 넣음");
  eq((await sql`select count(*)::int as n from assess.attempt_log where assessment_id = ${id}`)[0].n, before);
  // 학년 = 시행일의 학교 학년(lib/mock_grade.ts): 마 만 입학 연도가 있음
  await sql`update people.students set entry_year = 2025 where id = ${S.마}`; await sql`update assess.assessments set date = '2026-05-01' where id = ${id}`;
  const sh = ok200(await W("owner", "mockTakerAdd", { id, student_ids: want }));
  const added = want.filter((s) => s !== S.가);
  const rows = await sql`select id::int as id, student_id::text as sid, center_id::int as center_id, grade_at, created_by, updated_by from assess.attempts
                         where assessment_id = ${id} and student_id::text = any(${added}) order by id`;
  const fresh = rows.map((r) => r.sid as string); // 넣은 차례 = 응시 줄 번호 차례
  eq(fresh, added, "응시 줄 번호 차례 = 화면이 보낸 학생 차례(이미 있는 가 는 건너뜀)");
  eq(sh.takers.filter((x: J) => fresh.includes(x.student_id)).map((x: J) => x.student_id), fresh, "응답 성적표 줄 차례도 같음");
  eq(rows.map((r) => r.grade_at), fresh.map((s) => (s === S.마 ? "중2" : null)), "학년 = 시행일의 학교 학년(입학 연도를 모르면 빈칸)");
  eq(new Set(rows.map((r) => `${r.created_by}|${r.updated_by}`)), new Set(["owner@test.kr|owner@test.kr"]));
  const logs = await sql`select attempt_id::int as attempt_id, item_id, field, before, after, email from assess.attempt_log where assessment_id = ${id} order by id offset ${before}`;
  // 예전 setLog 가 남기는 꼴(같은 함수로 한 줄 만들어 보고 되돌림)
  let ref: J = {};
  await sql.begin(async (tx) => {
    await setLog(tx as unknown as Tx, id, "taker_add", null, { x: 1 }, "owner@test.kr", { attempt_id: rows[0].id });
    [ref] = await tx`select item_id, before from assess.attempt_log where assessment_id = ${id} order by id desc limit 1`;
    throw new Error("되돌림");
  }).catch((e) => { if (e.message !== "되돌림") throw e; });
  const center = new Map((await sql`select id::int as id, name from org.centers`).map((c) => [c.id as number, c.name as string]));
  eq(logs.map((l) => ({ ...l })), rows.map((r) => ({
    attempt_id: r.id, item_id: ref.item_id, field: "taker_add", before: ref.before,
    after: { student_id: r.sid, center: center.get(r.center_id) ?? "", ...(r.grade_at ? { grade: r.grade_at } : {}) }, email: "owner@test.kr",
  })), "바뀐 내역: 넣은 학생마다 한 줄, 응시 줄 차례, 칸 값은 setLog 와 같음");
  eq((await sql`select detail from core.audit_log where action = '모의 응시자 넣기' order by id desc limit 1`)[0].detail, { id, added: fresh.length });
  // 다시 넣으면 모두 건너뜀(줄 · 내역 · 변경 번호 그대로)
  const n0 = (await sql`select count(*)::int as n from assess.attempt_log where assessment_id = ${id}`)[0].n;
  ok200(await W("owner", "mockTakerAdd", { id, student_ids: want }));
  eq((await sql`select count(*)::int as n from assess.attempt_log where assessment_id = ${id}`)[0].n, n0, "이미 있는 학생만이면 내역 없음");
}});

Deno.test({ name: "④ mockTakerAdd 501명: 자르지 않고 까닭을 달아 거절(아무도 넣지 않음) · 500명은 들어감 · added 는 실제로 들어간 수 · 학생 목록은 500명에서 잘리지 않음", ...opts, fn: async () => {
  const many = (await sql`insert into people.students (workspace_id, name, center_id) select 'weiz', '가상많음' || lpad(g::text, 4, '0'), ${C.A} from generate_series(1, 501) g returning id::text as id`).map((r) => r.id as string);
  const id = ok200(await W("owner", "mockCreate", { school_year: 2047, round: 1, title: "가상 많은 학생" })).id as number;
  const count = async () => (await sql`select count(*)::int as n from assess.attempts where assessment_id = ${id}`)[0].n as number;
  const list = ok200(await W("owner", "mockStudents", { id, q: "가상많음" }));
  eq([list.rows.length, list.more], [501, false], "고를 목록에 모두 나옴");
  const no = await W("owner", "mockTakerAdd", { id, student_ids: many });
  eq([no.status, await count()], [400, 0]); ok(/500명까지.*지금 501명/.test(no.json.error), no.json.error);
  // 같은 학생을 두 번 적어도 한 명으로 센다(501줄 · 500명)
  const t0 = Date.now(), a = ok200(await W("owner", "mockTakerAdd", { id, student_ids: [...many.slice(0, 500), many[0]] }));
  console.log(`500명 넣기 ${Date.now() - t0}ms`);
  eq([a.added, a.takers.length, await count()], [500, 500, 500]);
  // 다시 보내도 두 번 들어가지 않고, 수는 새로 들어간 한 명
  const b = ok200(await W("owner", "mockTakerAdd", { id, student_ids: many.slice(1) }));
  eq([b.added, await count()], [1, 501]);
  eq(ok200(await W("owner", "mockTakerAdd", { id, student_ids: many.slice(1) })).added, 0);
  // 명부에서 읽는 한도(2,000명)를 넘으면 more
  await sql`insert into people.students (workspace_id, name, center_id) select 'weiz', '가상넘침' || lpad(g::text, 4, '0'), ${C.A} from generate_series(1, 2001) g`;
  const big = ok200(await W("owner", "mockStudents", { id, q: "가상넘침" }));
  eq(big.more, true); ok(big.rows.length >= 2000);
  await sql`delete from people.students where name like '가상넘침%'`;
}});

Deno.test({ name: "정리", ...opts, fn: async () => {
  await sql.end();
  await jwks.shutdown();
}});
