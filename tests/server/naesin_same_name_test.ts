// 내신의 같은 이름 학생: 줄 · 결과 자료 · 이름 찾기 · 바뀐 내역의 구별 글(lib/same_name.ts), 새 학생 만들기의 괄호 숫자.
//   사람들 = same_name_people.ts(모두 지어낸 이름). 학년도 2031 · 새 계정(twin-nae) · 새 학교만 쓴다.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { watch } from "./race.ts";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";

const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
import { testPort } from "../local/ports.mjs";
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT2", 8093);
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
const W = (token: string, action: string, b: J = {}) => call({ action, token, ws: "weiz", ...b });
const T: J = {}, S: J = {}, C: J = {}, I: J = {};
const ok200 = (r: { status: number; json: J }, m = "") => { eq(r.status, 200, `${m} ${JSON.stringify(r.json)}`); return r.json; };
import { nowOf, READS, seedTwins, TWINS } from "./same_name_people.ts";
import { type Findable, isNamed } from "../../supabase/functions/api/lib/name_find.ts";
const Y = 2031, SUBJ = "수학";
const shown = (r: J) => [r.name, r.tag].filter(Boolean).join(" ");
let names: [string, string], want: Record<string, string>;
const get = async () => ok200(await W(T.ed, "naesinExamGet", { id: I.e }));

Deno.test({ name: "준비: 계정 · 시험 · 같은 이름 학생들", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  for (const c of (await call({ action: "me", token: T.owner })).json.centers) if (c.workspace_id === "weiz") C[c.name] = c.id;
  names = Object.keys(C).slice(0, 2) as [string, string];
  await login("twin-nae@test.kr");
  ok200(await call({ action: "userSave", token: T.owner, email: "twin-nae@test.kr", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_naesin", role: "editor" }] }));
  T.ed = await login("twin-nae@test.kr");
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_naesin'`;
  Object.assign(S, await seedTwins([C[names[0]], C[names[1]]], async (r) =>
    (await sql`insert into people.students (workspace_id, name, name_no, school_name, center_id, status, created_by) values ('weiz', ${r.name}, ${r.name_no}, ${r.school_name}, ${r.center_id}, ${r.status}, 'owner@test.kr') returning id::text as id`)[0].id));
  I.c = C[names[0]];
  const has = ok200(await W(T.ed, "naesinPick", { area: "scores_naesin" })).subjects.some((x: J) => x.center_id === I.c && x.name === SUBJ);
  if (!has) ok200(await W(T.owner, "naesinSubjectSave", { center_id: I.c, name: SUBJ, layout: "basic", sort: 10 }));
  I.sc = (await sql`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${I.c}, '가상쌍둥이중', '중') returning id::int as id`)[0].id;
  I.unit = { center_id: I.c, school_year: Y, semester: 1, period: "중간", subject: SUBJ };
  I.e = ok200(await W(T.ed, "naesinExamEnsure", I.unit)).id;
}});

Deno.test({ name: "줄의 이름: 첫째도 (1) · 명부 전체에서 센 차례 · 학교 · 센터 — 결과 화면의 자료도 같은 글", ...opts, fn: async () => {
  const live = TWINS.filter((t) => !t.status);
  want = Object.fromEntries(live.map((t) => [S[t.key], nowOf(t, names)]));
  for (const t of live) I[t.key] = ok200(await W(T.ed, "naesinRowAdd", { id: I.e, school_id: I.sc, grade_at: "중2", student_id: S[t.key], score: "80" })).row.id;
  const g = await get();
  eq(Object.fromEntries(g.rows.map((r: J) => [r.student_id, [r.name, g.same[r.student_id]].filter(Boolean).join(" ")])), want);
  const q = ok200(await W(T.ed, "naesinQuery", { center_id: I.c, subject: SUBJ, school_year: Y })).rows;
  eq(Object.fromEntries(q.map((r: J) => [r.student_id, shown(r)])), want);
}});

Deno.test({ name: "줄을 빼면 남은 줄의 구별 글도 새로 옴 — 뺀 답 · 바뀐 줄 받기 · 되살린 뒤가 모두 같은 글", ...opts, fn: async () => {
  const since = new Date().toISOString();
  const del = ok200(await W(T.ed, "naesinRowDelete", { id: I.e, attempt_id: I.e1 })); // 학교만 다른 짝의 하나
  eq([del.same[S.e0], del.same[S.a0]], [undefined, "(1)"], "명단에 혼자 남으면 학교를 붙이지 않음 · 번호는 그대로");
  eq(ok200(await W(T.ed, "naesinChanged", { id: I.e, since })).same, del.same);
  ok200(await W(T.ed, "naesinRowRestore", { id: I.e, attempt_id: I.e1 }));
  eq((await get()).same[S.e0], want[S.e0].slice("쌍학교 ".length));
  // 바뀐 줄이 없으면 싣지 않는다
  eq("same" in ok200(await W(T.ed, "naesinChanged", { id: I.e, since: new Date(Date.now() + 3600_000).toISOString() })), false);
}});

Deno.test({ name: "이름 찾기: 옛 꼴 = 저장된 번호 · 새 꼴 = 차례 · 이름만이면 모두(고르지 않게 여럿)", ...opts, fn: async () => {
  const find = async (q: string) => ok200(await W(T.ed, "naesinStudents", { id: I.e, q, school_id: I.sc })).rows.filter((r: J) => isNamed(q, r as unknown as Findable));
  for (const [q, key] of READS) {
    const got = (await find(q)).map((r: J) => r.id), hit = got.length === 1 ? got[0] : "";
    eq(hit, key ? S[key] : "", `'${q}'`);
  }
  eq((await find("쌍영일")).map(shown).sort(), ["쌍영일 (1)", "쌍영일 (2)"]);
  eq(ok200(await W(T.ed, "naesinStudents", { id: I.e, q: "쌍영일(" })).rows.length, 2, "괄호를 치는 중에도 목록이 비지 않음");
}});

Deno.test({ name: "바뀐 내역: 학생 번호로 지금 이름을 다시 적음 · 저장된 기록은 그대로", ...opts, fn: async () => {
  ok200(await W(T.ed, "naesinRowDelete", { id: I.e, attempt_id: I.a1 }));
  ok200(await W(T.ed, "naesinCell", { id: I.e, attempt_id: I.a0, field: "student_id", value: S.a1, from: S.a0 }));
  const l = ok200(await W(T.ed, "naesinLog", { id: I.e })).rows.find((x: J) => x.field === "student_id");
  eq([l.who, l.before.name, l.after.name], ["쌍영일 (2)", "쌍영일 (1)", "쌍영일 (2)"]);
  eq((await sql`select before->>'name' as b, after->>'name' as a from assess.attempt_log where id = ${l.id}`)[0], { b: "쌍영일", a: "쌍영일1" }, "저장된 글은 고치지 않음");
}});

Deno.test({ name: "새 학생: 괄호 숫자는 번호로 저장하지 않고, 같은 이름이 있으면 먼저 물음(만들지 않음)", ...opts, fn: async () => {
  const add = (name: string) => W(T.ed, "naesinStudentAdd", { id: I.e, school_id: I.sc, grade_at: "중2", name });
  const count = async () => (await sql`select count(*)::int as n from people.students where workspace_id = 'weiz'`)[0].n;
  const n0 = await count();
  for (const q of ["쌍영일 (3)", "쌍학교 (가상나중)"]) {
    const d = await add(q);
    eq([d.status, d.json.code], [409, "same_name"], q); ok(String(d.json.error).includes("목록에서 고르세요"), d.json.error);
  }
  eq(await count(), n0, "아무도 만들지 않음");
  const s = ok200(await add("새가상 (2)")).student;
  eq([s.name, s.name_no, s.tag], ["새가상", 0, ""]);
  const t = ok200(await add("새가상2")).student;
  eq([t.name, t.name_no, t.tag], ["새가상", 2, "(2)"], "괄호 없는 숫자는 지금처럼 저장된 번호");
}});
