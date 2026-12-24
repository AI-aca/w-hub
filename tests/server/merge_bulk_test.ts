// 관리 › 같은 학생 확인 › 내신 갈래별 한 번에 확정 시험 — mergeList 의 plan · mergeBulk · mergeBulkUndo · 두 사람으로 나누기. 가상 자료만(이름·학교 모두 지어낸 것).
//   확인 목록의 네 까닭(q_multi 연도 여럿 · q_a3 중·고가 안 이어짐 · q_a1 학교 둘 · q_elsewhere 다른 센터·보관)마다 답이 나오는 건과 직접 볼 건을 함께 둔다.
//   규칙(68번 6-5절) · 새 학생 수 · 갈래를 하나씩 확정해도 남은 건의 갈래가 그대로 · 달라진 건 건너뜀 · 묶음 되돌리기(막힌 건은 남김) · 나눠 되돌리기 · 같은 순간.
// 로컬 Postgres(db_reset 후), 주소는 SUPABASE_DB_URL.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { race, same, watch } from "./race.ts";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { testPort } from "../local/ports.mjs";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8097);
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
  const res = await handle(new Request("http://x/api", {
    method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string, name = email) => (await call({ action: "login", credential: await googleToken({ email, name }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };
let owner = "", cA = 0, cB = 0, n = 0;
const O = (action: string, b: J = {}) => call({ action, token: owner, ws: "weiz", ...b });
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
const list = async (done = false) => ok200(await O("mergeList", { source: "naesin", done })).items as J[];
const exams = new Map<string, number>(), schools = new Map<string, number>();

/** 옛 기록 하나(학생 없는 줄들 + 확인 목록 한 건). rows: [학년도, 학기, 시험, 학년, 학교] */
async function rec(name: string, code: string, rows: [number, number, string, string, string][], teacher = ""): Promise<number> {
  let g = 0;
  for (const [y, s, p, gr, sc] of rows) {
    const k = `${y}|${s}|${p}`;
    if (!exams.has(k)) {
      exams.set(k, (await sql`insert into assess.assessments (workspace_id, kind, school_year, center_id, semester, period, subject, legacy_ref, created_by, updated_by)
        values ('weiz', 'naesin', ${y}, ${cA}, ${s}, ${p}, '수학', ${"naesin.results:" + k}, 'migrate:naesin', 'migrate:naesin') returning id::int as id`)[0].id);
    }
    if (!schools.has(sc)) schools.set(sc, (await sql`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${cA}, ${sc}, ${gr[0]}) returning id::int as id`)[0].id);
    g = y - Number(gr[1]) + (gr[0] === "고" ? -2 : 1);
    await sql`insert into assess.attempts (assessment_id, center_id, taker_name, school_id, school_name_at, grade_at, teacher_name, score, source, legacy_ref, created_by, updated_by)
      values (${exams.get(k)!}, ${cA}, ${name}, ${schools.get(sc)!}, ${sc}, ${gr}, ${teacher}, 80, 'legacy', ${"r" + ++n}, 'migrate:naesin', 'migrate:naesin')`;
  }
  return (await sql`insert into people.merge_queue (workspace_id, source, source_key, payload, candidates, reason)
    values ('weiz', 'naesin', ${`grp:weiz|${cA}|${name}|0|${g}`}, ${sql.json({ kind: code, rows: rows.length })}, '{}', '시험') returning id::int as id`)[0].id;
}
const stu = async (name: string, center: number, school: string, entry: number | null, status = "active") =>
  (await sql`insert into people.students (workspace_id, name, center_id, school_name, entry_year, status, created_by, updated_by)
    values ('weiz', ${name}, ${center}, ${school}, ${entry}, ${status}, 't', 't') returning id::text as id`)[0].id as string;
const M = "중간", E = "기말";
/** 이름 → 바라는 갈래(null = 직접 봄) */
const WANT: Record<string, string | null> = {};
const put = async (name: string, grp: string | null, code: string, ...recs: [number, number, string, string, string][][]) => { WANT[name] = grp; for (const r of recs) await rec(name, code, r); };
const plans = async () => { const m: Record<string, (string | null)[]> = {}; for (const x of await list()) (m[x.name] ??= []).push(x.plan?.grp ?? null); return m; };
/** 되돌린 뒤 견줄 성적 줄 모습 */
const shape = async () => (await sql`select legacy_ref, student_id::text as s, taker_name, taker_no from assess.attempts order by id`).map((r) => ({ ...r }));
const active = async () => (await sql`select count(*)::int as n from people.students where workspace_id = 'weiz' and status = 'active'`)[0].n as number;
const confirm = async (grp: string, drop: string[] = []) => ok200(await O("mergeBulk", { picks: (await list()).filter((x) => x.plan?.grp === grp && !drop.includes(x.name)).map((x) => ({ id: x.id, grp })) }));
let start: J[] = [], twin = "";

Deno.test({ name: "준비: 네 까닭 × (답이 나오는 것 · 직접 볼 것)", ...opts, fn: async () => {
  owner = await login("owner@test.kr", "원장");
  [cA, cB] = (await sql`select id::int as id from org.centers where workspace_id = 'weiz' and kind = 'current' order by sort, id`).map((r) => r.id as number);
  ok(cA && cB);
  // 연도 여럿(q_multi)
  await put("가온", "over", "q_multi", [[2025, 1, M, "중1", "가람중"]], [[2025, 1, M, "중2", "가람중"]]);
  await put("나래", "gap", "q_multi", [[2023, 1, M, "중1", "가람중"]], [[2025, 1, M, "중1", "가람중"]]);
  await put("다온", "school", "q_multi", [[2024, 1, M, "중1", "가람중"]], [[2025, 1, M, "중1", "누리중"]]);
  await put("라온", null, "q_multi", [[2024, 1, M, "중1", "가람중"]], [[2025, 1, M, "중1", "가람중"]]); // 같은 학교 · 1 차이
  await put("마루", null, "q_multi", [[2025, 1, M, "중1", "가람중"]], [[2025, 1, E, "중2", "가람중"]]); // 같은 해 · 같은 학교 · 1 차이
  // 중·고가 안 이어짐(q_a3)
  await put("바다", "over", "q_a3", [[2025, 1, M, "중3", "가람중"]], [[2025, 1, M, "고1", "다솜고"]]);
  await put("사랑", "gap", "q_a3", [[2022, 1, M, "중1", "가람중"]], [[2023, 1, M, "고1", "다솜고"]]);
  await put("아라", null, "q_a3", [[2023, 1, M, "중3", "가람중"]], [[2025, 1, M, "고1", "다솜고"]]); // 1 어긋남
  await put("자람", "school", "q_a3", [[2025, 1, M, "중3", "가람중"]], [[2025, 1, E, "고1", "다솜고"]]); // 같은 해에 중·고
  // 학교 둘(q_a1)
  await put("차오", "split", "q_a1", [[2025, 1, M, "중1", "가람중"], [2025, 1, M, "중1", "누리중"], [2025, 1, E, "중1", "누리중"]]);
  await put("카이", "one", "q_a1", [[2025, 1, M, "중1", "가람중"], [2025, 2, M, "중1", "누리중"]]);
  await put("타래", null, "q_a1", [[2025, 1, M, "중1", "가람중"], [2025, 1, E, "중1", "누리중"], [2025, 2, M, "중1", "가람중"]]); // 기간이 섞임
  await put("파랑", null, "q_a1", [[2025, 1, M, "중1", "가람중"], [2025, 1, M, "중1", "누리중"], [2025, 1, E, "중1", "하늘중"]]); // 셋이라 나눌 수 없음
  // 다른 센터·보관에 같은 이름(q_elsewhere)
  await put("하람", "same", "q_elsewhere", [[2025, 1, M, "중1", "가람중"]]); twin = await stu("하람", cB, "가람중", 2025);
  await put("해솔", "gap", "q_elsewhere", [[2025, 1, M, "중1", "가람중"]]); await stu("해솔", cB, "가람중", 2022);
  await put("보라", null, "q_elsewhere", [[2025, 1, M, "중1", "가람중"]]); await stu("보라", cB, "가람중", 2025, "archived"); // 보관만
  await put("새별", null, "q_elsewhere", [[2025, 1, M, "중1", "가람중"]]); await stu("새별", cB, "", 2025); // 학교 빈칸
  start = await shape();
}});

Deno.test({ name: "권하는 답: 이름마다 바라는 갈래 · 새 학생 수 · 추천 글과 어긋나지 않음", ...opts, fn: async () => {
  const p = await plans();
  for (const [name, g] of Object.entries(WANT)) ok(p[name].every((x) => x === g), `${name}: ${p[name]} ≠ ${g}`);
  const its = await list();
  eq(its.find((x) => x.name === "차오")!.plan, { grp: "split", kind: "split", to: null, adds: 2 });
  eq(its.find((x) => x.name === "하람")!.plan, { grp: "same", kind: "same", to: twin, adds: 0 });
  eq([its.find((x) => x.name === "차오")!.can_split, its.find((x) => x.name === "타래")!.can_split, its.find((x) => x.name === "파랑")!.can_split], [true, true, false]);
  for (const x of its) { if (["over", "gap", "school"].includes(x.plan?.grp)) eq(x.rec, "diff", x.name); if (x.rec === "same") eq(x.plan?.grp ?? null, x.name === "새별" ? null : "same", x.name); }
  eq((await O("mergeList", { source: "naesin" })).json.roster, await active());
}});

Deno.test({ name: "막음: 원장 아닌 계정 · 잘못된 갈래 · 겹친 번호 · 너무 많음 · 묶음 번호 모양", ...opts, fn: async () => {
  const t = await login("mb-t@test.kr", "가상선생");
  const id = (await list())[0].id;
  ok([401, 403].includes((await call({ action: "mergeBulk", token: t, ws: "weiz", picks: [{ id, grp: "over" }] })).status));
  ok([401, 403].includes((await call({ action: "mergeBulkUndo", token: t, ws: "weiz", batch: crypto.randomUUID() })).status));
  for (const picks of [[], [{ id, grp: "x" }], [{ id, grp: "over" }, { id, grp: "over" }], Array.from({ length: 41 }, (_, i) => ({ id: i + 1, grp: "over" }))]) eq((await O("mergeBulk", { picks })).status, 400);
  eq((await O("mergeBulk", { batch: "x", picks: [{ id, grp: "over" }] })).status, 400);
  eq((await O("mergeBulkUndo", { batch: "x" })).status, 400);
  eq(await shape(), start, "아무것도 바뀌지 않음");
}});

Deno.test({ name: "달라진 갈래 · 직접 볼 건 · 다른 작업공간 건은 건너뛰고 개수로 알림", ...opts, fn: async () => {
  const its = await list(), id = (nm: string) => its.find((x) => x.name === nm)!.id;
  const r = ok200(await O("mergeBulk", { picks: [{ id: id("라온"), grp: "gap" }, { id: id("나래"), grp: "over" }, { id: 999999, grp: "over" }] }));
  eq([r.done, r.created, r.skipped], [0, 0, 3]);
  const y = ok200(await call({ action: "mergeBulk", token: owner, ws: "yonsei", picks: [{ id: id("나래"), grp: "gap" }] }));
  eq([y.done, y.skipped], [0, 1]);
  eq(await shape(), start);
}});

const batches: string[] = [];
Deno.test({ name: "갈래마다 확정: 새 학생 수가 안내와 같고, 하나를 확정해도 남은 건의 갈래는 그대로", ...opts, fn: async () => {
  for (const grp of ["over", "gap", "school", "one", "split", "same"]) {
    const its = (await list()).filter((x) => x.plan?.grp === grp), adds = its.reduce((a, x) => a + x.plan.adds, 0), was = await active();
    const r = await confirm(grp);
    eq([r.done, r.created, r.skipped], [its.length, adds, 0], grp);
    eq(await active(), was + adds, `${grp} 명부 학생 수`);
    batches.push(r.batch);
    WANT_done.add(grp);
    const p = await plans();
    for (const [name, g] of Object.entries(WANT)) { if (g && WANT_done.has(g)) eq(p[name], undefined, name); else ok(p[name].every((x) => x === g), `${grp} 뒤 ${name}: ${p[name]} ≠ ${g}`); }
  }
  // 두 사람으로 나눔: 학교마다 한 사람, 줄 셋이 1 · 2 로
  const ch = await sql`select s.school_name, s.entry_year, count(*)::int as n from assess.attempts a join people.students s on s.id = a.student_id where s.name = '차오' group by 1, 2 order by 1`;
  eq(ch.map((r) => ({ ...r })), [{ school_name: "가람중", entry_year: 2025, n: 1 }, { school_name: "누리중", entry_year: 2025, n: 2 }]);
  eq((await sql`select count(distinct a.student_id)::int as n from assess.attempts a join people.students s on s.id = a.student_id where s.name = '카이'`)[0].n, 1, "전학 = 한 사람");
  eq((await sql`select count(*)::int as n from assess.attempts where student_id = ${twin}::uuid`)[0].n, 1, "명부 학생에 이음");
  const d = (await list(true)).find((x) => x.name === "차오")!.decision;
  ok(d.kind === "split" && d.to && d.to2 && d.to !== d.to2 && d.batch === batches[4]);
  eq((await sql`select count(*)::int as n from core.audit_log where action = '같은 학생 한 번에 확정'`)[0].n, 6);
}});
const WANT_done = new Set<string>();

Deno.test({ name: "묶음 되돌리기: 막힌 건은 까닭과 함께 남고 나머지는 처음 모습으로, 새 학생은 보관", ...opts, fn: async () => {
  const over = batches[0], ga = (await list(true)).find((x) => x.name === "가온" && x.decision.batch === over)!;
  await sql`insert into people.student_tracks (student_id, track, school_year) values (${ga.decision.to}::uuid, 'sci', 2028)`;
  const r = ok200(await O("mergeBulkUndo", { batch: over }));
  eq([r.undone, r.left.length, r.left[0].id, r.left[0].name, r.next], [3, 1, ga.id, "가온", null]);
  ok(r.left[0].why.includes("입시 구분 1"));
  eq((await sql`select status from people.merge_queue where id = ${ga.id}`)[0].status, "done");
  await sql`delete from people.student_tracks where student_id = ${ga.decision.to}::uuid`;
  eq(ok200(await O("mergeBulkUndo", { batch: over })).undone, 1);
  for (const b of batches.slice(1)) eq(ok200(await O("mergeBulkUndo", { batch: b })).left, []);
  eq(await shape(), start, "성적 줄이 처음 모습 그대로");
  eq((await sql`select count(*)::int as n from people.students where status = 'active' and created_by = 'owner@test.kr'`)[0].n, 0);
  const p = await plans();
  for (const [name, g] of Object.entries(WANT)) ok(p[name].every((x) => x === g), `되돌린 뒤 ${name}`);
  eq(ok200(await O("mergeBulkUndo", { batch: over })), { ok: true, undone: 0, left: [], next: null }, "다시 불러도 바뀌는 것 없음");
}});

Deno.test({ name: "한 건씩: 두 사람으로 나누기(기간이 섞인 건) → 그 건만 되돌리기 · 나눌 수 없는 건은 막음", ...opts, fn: async () => {
  const its = await list(), ta = its.find((x) => x.name === "타래")!.id;
  eq((await O("mergeDecide", { id: its.find((x) => x.name === "파랑")!.id, kind: "split" })).status, 409);
  const r = ok200(await O("mergeDecide", { id: ta, kind: "split" }));
  eq(r.moved, 3);
  // 둘째 사람의 줄이 그사이 바뀌면 되돌리기를 막는다
  const [row] = await sql`select a.id::int as id, a.student_id::text as s from assess.attempts a join people.students s on s.id = a.student_id where s.name = '타래' and s.school_name = '누리중'`;
  await sql`update assess.attempts set student_id = ${twin}::uuid where id = ${row.id}`;
  eq((await O("mergeUndo", { id: ta })).status, 409);
  await sql`update assess.attempts set student_id = ${row.s}::uuid where id = ${row.id}`;
  ok200(await O("mergeUndo", { id: ta }));
  eq(await shape(), start);
}});

Deno.test({ name: "MAX_BULK 를 넘는 묶음: 나눠 확정해도 한 묶음, 되돌리기는 next 로 이어서", ...opts, fn: async () => {
  const names = Array.from({ length: 25 }, (_, i) => `묶음${String.fromCharCode(0xac00 + i * 28)}`);
  for (const nm of names) { await rec(nm, "q_multi", [[2022, 2, M, "중1", "가람중"]]); await rec(nm, "q_multi", [[2025, 2, M, "중1", "가람중"]]); }
  const base = await shape(), ids = (await list()).filter((x) => names.includes(x.name)).map((x) => ({ id: x.id, grp: "gap" }));
  eq(ids.length, 50);
  const t0 = performance.now();
  const a = ok200(await O("mergeBulk", { picks: ids.slice(0, 40) }));
  console.log(`  40건 확정 ${Math.round(performance.now() - t0)}ms`);
  const b = ok200(await O("mergeBulk", { batch: a.batch, picks: ids.slice(40) }));
  eq([a.done, b.done, b.batch], [40, 10, a.batch]);
  const u1 = ok200(await O("mergeBulkUndo", { batch: a.batch }));
  ok(u1.next);
  const u2 = ok200(await O("mergeBulkUndo", { batch: a.batch, before: u1.next }));
  eq([u1.undone, u2.undone, u2.next], [40, 10, null]);
  eq(await shape(), base);
}});

Deno.test({ name: "같은 순간: 두 번 확정 · 확정과 한 건 고르기 · 두 번 되돌리기 — 한 건은 한 번만", ...opts, fn: async () => {
  const its = (await list()).filter((x) => x.plan?.grp === "school"), picks = its.map((x) => ({ id: x.id, grp: "school" }));
  const clean = async () => { for (const b of new Set((await list(true)).map((x) => x.decision?.batch).filter(Boolean))) await O("mergeBulkUndo", { batch: b }); for (const x of await list(true)) await O("mergeUndo", { id: x.id }); };
  const once = async () => {
    const [r] = await sql`select count(*)::int as n, count(distinct student_id)::int as s from assess.attempts a where a.student_id in (select id from people.students where name in ('다온', '자람') and status = 'active')`;
    eq([r.n, r.s, await active()], [4, 4, was + 4]);
  };
  await clean();
  const was = await active();
  await race(["mergeBulk"], { rounds: 4, setup: clean, calls: same(2, () => O("mergeBulk", { picks })), statuses: [200, 200], check: async (rs) => { eq(rs.reduce((a, r) => a + r.json.done, 0), 4); await once(); } });
  await race(["mergeBulk", "mergeDecide"], { rounds: 4, setup: clean, calls: [() => O("mergeBulk", { picks }), () => O("mergeDecide", { id: picks[1].id, kind: "separate" })], check: once });
  await race(["mergeBulkUndo"], {
    rounds: 4, setup: async () => { await clean(); return ok200(await O("mergeBulk", { picks })).batch as string; },
    calls: same(2, (b: string) => O("mergeBulkUndo", { batch: b })), statuses: [200, 200],
    check: async (rs) => { eq(rs.reduce((a, r) => a + r.json.undone, 0), 4); eq(await active(), was); },
  });
}});

Deno.test({ name: "반 전체의 학년이 1 어긋남: 드는 것 · 안 드는 것 · 짝 한 줄 · 확정(새 학생 하나) · 되돌리기 · 같은 순간", ...opts, fn: async () => {
  // 바른반: 2021 중1 뒤 2022 에도 중1 로 적힘(셋, 같은 선생님) → 드는 것
  const pair = async (names: string[], sc: string, t1: string, t2: string) => { for (const nm of names) { await rec(nm, "q_multi", [[2021, 1, M, "중1", sc]], t1); await rec(nm, "q_multi", [[2022, 1, M, "중1", sc]], t2); } };
  const alone = async (name: string, sc: string, y: number, t: string) => { await rec(name, "x", [[y, 1, M, "중1", sc]], t); await sql`delete from people.merge_queue where reason = '시험' and payload->>'kind' = 'x'`; };
  await pair(["거울", "너울", "더덕"], "바른중", "가상샘", "가상샘");
  await pair(["거북", "너른"], "둘만중", "가상샘", "가상샘"); // 둘만
  await pair(["머루", "버들", "서리"], "다른샘중", "가상샘", "다른샘"); // 선생님이 다름
  await pair(["어름", "저녁", "처마"], "큰반중", "가상샘", "가상샘"); // 셋이지만 절반이 안 됨
  for (const y of [2021, 2022]) for (let i = 0; i < 4; i++) await alone(`큰반${"가나다라"[i]}${y === 2021 ? "봄" : "여름"}`, "큰반중", y, "가상샘");
  // 한 시험에서는 셋(절반 안 됨), 다른 시험에서는 절반(한 명)뿐 — 두 조건을 다른 시험에서 따로 채운 것은 들지 않음
  await rec("어름", "q_multi", [[2020, 2, E, "중1", "큰반중"]], "가상샘"); // 상대가 여럿이 되기도 함
  // 같은 시험에 두 기록이 함께 있는 이름은 다른 사람 — 셋이어도 세지 않음
  for (const nm of ["커튼", "터널", "퍼즐"]) { await rec(nm, "q_multi", [[2021, 1, M, "중1", "겹침중"], [2022, 1, M, "중2", "겹침중"]], "가상샘"); await rec(nm, "q_multi", [[2022, 1, M, "중1", "겹침중"]], "가상샘"); }
  const its = await list(), of = (nm: string) => its.filter((x) => x.name === nm);
  for (const nm of ["거울", "너울", "더덕"]) {
    const [a, b] = of(nm).sort((x, y) => x.id - y.id);
    eq([a.plan, b.plan], [{ grp: "slip", kind: "same", to: `q:${b.id}`, adds: 1 }, { grp: "slip", kind: "same", to: `q:${a.id}`, adds: 1, lead: a.id }], nm);
  }
  for (const nm of ["거북", "너른", "머루", "버들", "서리", "저녁", "처마"]) eq(of(nm).map((x) => x.plan), [null, null], nm);
  ok(of("어름").every((x) => x.plan?.grp !== "slip"));
  ok(["커튼", "터널", "퍼즐"].every((nm) => of(nm).every((x) => x.plan?.grp === "over")));
  const base = await shape(), was = await active(), leads = its.filter((x) => x.plan?.grp === "slip" && !x.plan.lead).map((x) => ({ id: x.id, grp: "slip" }));
  eq(leads.length, 3);
  // 하나만 확정해도 남은 둘은 그대로 드는 것
  const one = ok200(await O("mergeBulk", { picks: [leads[0]] }));
  eq([one.done, one.created, one.skipped, await active()], [1, 1, 0, was + 1]);
  eq((await sql`select count(*)::int as n, count(distinct student_id)::int as s from assess.attempts a join people.students s on s.id = a.student_id where s.name = '거울'`).map((r) => [r.n, r.s]), [[2, 1]]);
  eq(of("거울").length, 2); eq((await list()).filter((x) => x.name === "거울").length, 0, "두 건이 함께 끝남");
  const two = ok200(await O("mergeBulk", { batch: one.batch, picks: leads.slice(1) }));
  eq([two.done, two.created], [2, 2]);
  const u = ok200(await O("mergeBulkUndo", { batch: one.batch }));
  eq([u.undone, u.left, await active()], [3, [], was]);
  eq(await shape(), base);
  // 딸린 짝 번호로는 확정하지 않는다
  const lead = (await list()).find((x) => x.plan?.lead)!;
  eq(ok200(await O("mergeBulk", { picks: [{ id: lead.id, grp: "slip" }] })).done, 0);
  // 같은 순간: 표에서 확정 · 짝을 한 건씩 합치기
  await race(["mergeBulk", "mergeDecide"], {
    rounds: 6,
    setup: async () => { for (const x of (await list(true)).filter((x) => ["거울", "너울", "더덕"].includes(x.name) && !x.decision.by_queue)) ok200(await O("mergeUndo", { id: x.id })); },
    calls: [() => O("mergeBulk", { picks: leads }), () => O("mergeDecide", { id: lead.id, kind: "same", to: `q:${lead.plan.lead}` })],
    check: async () => { eq((await sql`select count(*)::int as n, count(distinct a.student_id)::int as s from assess.attempts a join people.students s on s.id = a.student_id where s.name in ('거울', '너울', '더덕')`).map((r) => [r.n, r.s]), [[6, 3]]); eq(await active(), was + 3); },
  });
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); jwks.shutdown(); } });
