// 명부에 없는 새 학생: 그 영역의 입력 권한만 있어도 그 영역의 넣는 길에서, 맡은 센터에만(원장님 결정 2026-12-28 — lib/new_student.ts). 자료는 모두 지어낸 가상 자료, 로컬 Postgres(db_reset 후).
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { race, watch } from "./race.ts";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { testPort } from "../local/ports.mjs";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8096);
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
serveJwks(JWKS_PORT);
const api = { handle: watch((await import("../../supabase/functions/api/handler.ts")).handle) };
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
async function call(body: J): Promise<{ status: number; json: J }> {
  const res = await api.handle(new Request("http://x/api", {
    method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string, name = email) => {
  const r = await call({ action: "login", credential: await googleToken({ email, name }) });
  eq(r.status, 200, `로그인 ${email}: ${JSON.stringify(r.json)}`);
  return r.json.token as string;
};
const opts = { sanitizeOps: false, sanitizeResources: false };
const W = (token: string, action: string, b: J = {}, ws = "weiz") => call({ action, token, ws, ...b });
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
const T: Record<string, string> = {}, C: Record<string, number> = {}, S: J = {};
const YEAR = 2026;

// 계정: 영역 · 단계 · 센터(없으면 모든 센터)
const PEOPLE: [string, string, [string, string, string?][]][] = [
  ["nsn", "내신 입력만", [["scores_naesin", "editor", "A"]]], ["adm", "입시 입력만", [["admission", "editor", "A"]]], ["mock", "모의고사 입력만", [["scores_mock", "editor"]]], ["cls", "실전특강 입력만", [["class", "editor"]]],
  ["read", "모두 읽기만", [["scores_naesin", "viewer"], ["admission", "viewer"], ["scores_mock", "viewer"], ["class", "viewer"], ["students", "viewer"]]],
  ["far", "다른 센터 입력", [["scores_naesin", "editor", "B"], ["admission", "editor", "B"]]], ["stu", "학생 입력만", [["students", "editor", "A"]]], ["admin", "네 영역 관리", [["scores_naesin", "admin", "A"], ["admission", "admin", "A"], ["scores_mock", "admin"], ["class", "admin"]]],
];
/** 길: 센터 A 에 새 학생 한 명 */
const WAYS: [string, (t: string, name: string, center: number) => Promise<{ status: number; json: J }>][] = [
  ["내신 이름 칸", (t, name, center) => W(t, "naesinStudentAdd", { center_id: center, school_year: YEAR, school_id: center === C.A ? S.school : S.far, grade_at: "중2", name })],
  ["입시 학생 등록", (t, name, center) => W(t, "studentBulkSave", { via: "admission", sci: true, school_year: 2029, rows: [{ key: "0", name, school_name: "가상새중", center_id: center }] })],
  ["모의고사 학생 넣기", (t, name, center) => W(t, "studentBulkSave", { via: "scores_mock", rows: [{ key: "0", name, school_name: "가상새중", center_id: center }] })],
  ["실전특강 학생 넣기", (t, name, center) => W(t, "studentBulkSave", { via: "class", rows: [{ key: "0", name, school_name: "가상새중", center_id: center }] })],
  ["학생 화면", (t, name, center) => W(t, "studentBulkSave", { rows: [{ key: "0", name, school_name: "가상새중", center_id: center }] })],
];
const done = (r: { status: number; json: J }) => r.status === 200 && (r.json.results ? r.json.results[0].result === "saved" : !!r.json.student);
const has = async (name: string) => (await sql`select id::text as id, center_id::int as c, created_by from people.students where name = ${name}`) as unknown as J[];

Deno.test({ name: "준비: 센터 둘 · 학교 · 권한 조합마다 계정", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr", "원장");
  await sql`update core.workspace_areas set ready = true where area in ('students', 'scores_naesin', 'admission', 'scores_mock', 'class')`;
  const cs = await sql`select id::int as id from org.centers where workspace_id = 'weiz' and active and kind = 'current' order by sort, id limit 2`;
  C.A = cs[0].id; C.B = cs[1].id;
  C.Y = (await sql`select id::int as id from org.centers where workspace_id = 'yonsei' order by id limit 1`)[0].id;
  S.school = (await sql`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${C.A}, '가상새중', '중') returning id::int as id`)[0].id;
  S.far = (await sql`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${C.B}, '가상먼중', '중') returning id::int as id`)[0].id;
  for (const [k, name, ms] of PEOPLE) {
    ok200(await W(T.owner, "userSave", { email: `ns-${k}@test.kr`, name, status: "approved", memberships: ms.map(([area, role, c]) => ({ workspace_id: "weiz", area, role, ...(c ? { center_ids: [C[c]] } : {}) })) }));
    T[k] = await login(`ns-${k}@test.kr`, name);
  }
  ok200(await W(T.owner, "userSave", { email: "ns-yadm@test.kr", name: "작업공간 B 입시 입력만", status: "approved", memberships: [{ workspace_id: "yonsei", area: "admission", role: "editor" }] }));
  T.yadm = await login("ns-yadm@test.kr");
}});

Deno.test({ name: "권한 조합 × 길: 그 영역의 입력 권한이 있으면 맡은 센터에만 새 학생을 넣음", ...opts, fn: async () => {
  // 길마다 되는 계정(맡은 센터 A) — 나머지는 안 됨
  const YES: Record<string, string[]> = { "내신 이름 칸": ["nsn", "admin"], "입시 학생 등록": ["adm", "admin"], "모의고사 학생 넣기": ["mock", "admin"], "실전특강 학생 넣기": ["cls", "admin"], "학생 화면": ["stu"] };
  const table: string[] = [];
  for (const [i, [way, run]] of WAYS.entries()) {
    const line: string[] = [];
    for (const [k] of PEOPLE) {
      const name = `가상새${i}${"가나다라마바사아"[PEOPLE.findIndex((p) => p[0] === k)]}칸`, r = await run(T[k], name, C.A), yes = YES[way].includes(k), rows = await has(name);
      eq([done(r), rows.length], [yes, yes ? 1 : 0], `${way} · ${k}: ${JSON.stringify(r.json)}`);
      if (yes) eq([rows[0].c, rows[0].created_by], [C.A, `ns-${k}@test.kr`]);
      line.push(yes ? "됨" : "안 됨");
    }
    table.push(`| ${way} | ${line.join(" | ")} |`);
  }
  console.log(["| 길 | " + PEOPLE.map((p) => p[1]).join(" | ") + " |", ...table].join("\n"));
  // 서버를 직접 불러도 맡지 않은 센터에는 못 넣음. 센터를 비워도(센터 없음) 못 넣음
  for (const [k, way] of [["nsn", 0], ["adm", 1], ["stu", 4], ["far", 0], ["far", 1]] as [string, number][]) {
    const to = k === "far" ? C.A : C.B, r = await WAYS[way][1](T[k], "가상먼곳", to);
    eq([done(r), (await has("가상먼곳")).length], [false, 0], `${WAYS[way][0]} · ${k} · 다른 센터: ${JSON.stringify(r.json)}`);
  }
  eq(done(await W(T.adm, "studentBulkSave", { via: "admission", rows: [{ key: "0", name: "가상센터없음", center_id: null }] })), false);
  ok(done(await WAYS[1][1](T.far, "가상먼센터", C.B)), "다른 센터 입력 선생님은 자기 센터에는 넣음");
  // 다른 작업공간 · 모르는 영역 이름 · 맡지 않은 영역 이름
  eq((await W(T.adm, "studentBulkSave", { via: "admission", rows: [{ key: "0", name: "가상다른곳", center_id: C.Y }] }, "yonsei")).status, 403);
  for (const via of ["class", "analysis", "students", "constructor", 1]) eq((await W(T.adm, "studentBulkSave", { via, rows: [{ key: "0", name: "가상다른곳", center_id: C.A }] })).status, 403, String(via));
  eq((await has("가상다른곳")).length, 0);
  // 작업공간 B 입시
  const y = ok200(await W(T.yadm, "studentBulkSave", { via: "admission", sci: true, school_year: 2029, rows: [{ key: "0", name: "가상비새", center_id: C.Y, adm: { teacher_name: "가상담당" } }] }, "yonsei"));
  eq([y.results[0].result, y.results[0].sci], ["saved", true]);
}});

Deno.test({ name: "열리는 것은 새 학생 만들기뿐: 고치기·보관·명단·학생 화면의 입시 등록은 전과 같이 학생 권한", ...opts, fn: async () => {
  const [s] = await has("가상새1나칸"), [o] = await has("가상새4사칸");
  for (const k of ["nsn", "adm", "mock", "cls"]) {
    eq((await W(T[k], "studentSave", { id: s.id, ver: 1, name: "바뀐이름", center_id: C.A })).status, 403, `${k} 고치기`);
    eq((await W(T[k], "studentSave", { name: "가상한명", center_id: C.A })).status, 403, `${k} 학생 화면의 한 명 저장`);
    eq((await W(T[k], "studentArchive", { id: s.id, ver: 1 })).status, 403, `${k} 보관`);
    eq((await W(T[k], "studentTrackSave", { student_id: s.id, school_year: 2030 })).status, 403, `${k} 입시 등록 카드`);
    eq((await W(T[k], "studentList")).status, 403, `${k} 명단`);
  }
  // 이미 있는 학생을 고르기만 하는 것(모의고사 · 실전특강)은 아무것도 바꾸지 않고 번호만 돌려줌
  const before = await sql`select ver, updated_at from people.students where id = ${o.id}`;
  eq(ok200(await W(T.mock, "studentBulkSave", { via: "scores_mock", rows: [{ key: "0", name: "가상", existing_id: o.id }] })).results[0], { key: "0", result: "existing", id: o.id, sci: false });
  eq(await sql`select ver, updated_at from people.students where id = ${o.id}`, before);
  // 고르는 사이 명단에서 뺀 학생: 됐다고 하지 않고 그 줄만 까닭과 함께(함께 보낸 다른 줄은 그대로 됨) · 되살리지 않음
  await sql`update people.students set status = 'archived' where id = ${o.id}`;
  const r = ok200(await W(T.mock, "studentBulkSave", { via: "scores_mock", rows: [{ key: "0", name: "가상", existing_id: o.id }, { key: "1", name: "가상", existing_id: s.id }] })).results;
  eq([r[0].result, /^명단에서 뺀 학생입니다\./.test(r[0].message), r[1].result], ["failed", true, "existing"]);
  eq((await sql`select status from people.students where id = ${o.id}`)[0].status, "archived"); await sql`update people.students set status = 'active' where id = ${o.id}`;
}});

Deno.test({ name: "같은 이름은 전처럼 묻고 번호를 붙임 · 누가 어느 화면에서 만들었는지 기록 · 명부가 닫히면 막음 · 둘이 동시에", ...opts, fn: async () => {
  const row = (x: J = {}) => ({ key: "0", name: "가상같은", school_name: "가상새중", center_id: C.A, ...x }), add = (k: string, via: string, x: J = {}) => W(T[k], "studentBulkSave", { via, rows: [row(x)] });
  eq(ok200(await add("mock", "scores_mock")).results[0].result, "saved");
  const d = ok200(await add("cls", "class")).results[0];
  eq([d.result, d.same.name, d.next_no], ["same", "가상같은", 1]);
  eq(ok200(await add("cls", "class", { name_no: 1 })).results[0].result, "saved");
  eq((await sql`select name_no from people.students where name = '가상같은' order by name_no`).map((x) => x.name_no), [0, 1]);
  // 내신에서 만든 학생과도 한 명부
  ok200(await WAYS[0][1](T.nsn, "가상같은내신", C.A));
  eq(ok200(await add("mock", "scores_mock", { name: "가상같은내신" })).results[0].result, "same");
  eq((await WAYS[0][1](T.nsn, "가상같은내신", C.A)).json.code, "same_name");
  const froms = (await sql`select l.email, l.detail ->> 'from' as f from core.audit_log l join people.students s on s.id::text = l.detail ->> 'id' where l.action = '학생 등록' and s.name like '가상같은%' order by l.id`).map((x) => [x.email, x.f]);
  eq(froms, [["ns-mock@test.kr", "모의고사 학생 넣기"], ["ns-cls@test.kr", "실전특강 학생 넣기"], ["ns-nsn@test.kr", "내신 성적 입력"]]);
  // 학생 명부 영역이 닫힘
  await sql`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'students'`;
  try { for (const [k, w] of [["nsn", 0], ["adm", 1], ["mock", 2], ["cls", 3]] as [string, number][]) eq((await WAYS[w][1](T[k], "가상닫힘", C.A)).status, 403, k); }
  finally { await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'students'`; }
  await race(["studentBulkSave"], { statuses: [200, 200], calls: [["mock", "scores_mock"], ["cls", "class"]].map(([k, via]) => () => add(k, via, { name: "가상동시" })), check: async () => eq((await has("가상동시")).length, 1) });
}});

Deno.test({ name: "이미 있는 학생을 입시 명단에: 입시 입력 권한만 있어도 맡은 센터 학생은 넣음 · 다른 센터 · 보관 · 고치기는 막음(권한 조합 여덟)", ...opts, fn: async () => {
  const YR = 2031, mk = async (name: string, c: number, ws = "weiz") => (await sql`insert into people.students (workspace_id, name, center_id, school_name, student_phone, memo) values (${ws}, ${name}, ${c}, '가상있중', '010-0000-0000', '가상 메모') returning id::text as id`)[0].id as string;
  const put = (k: string, id: string, x: J = {}, ws = "weiz") => W(T[k], "studentBulkSave", { via: "admission", sci: true, school_year: YR, rows: [{ key: "0", name: "가상", existing_id: id }], ...x }, ws);
  const tracks = async (id: string) => (await sql`select school_year::int as y, status, created_by from people.student_tracks where student_id = ${id}`) as unknown as J[];
  const okd = (r: { status: number; json: J }) => r.status === 200 && r.json.results[0].result === "existing" && r.json.results[0].sci === true;
  const YES = ["adm", "admin"], line: string[] = [], seen: string[] = [], far = await mk("가상있던먼", C.B);
  for (const [k] of PEOPLE) {
    const id = await mk(`가상있던${k}`, C.A), v = await sql`select * from people.students where id = ${id}`, r = await put(k, id), yes = YES.includes(k);
    eq([okd(r), (await tracks(id)).length], [yes, yes ? 1 : 0], `${k}: ${JSON.stringify(r.json)}`);
    if (yes) eq((await tracks(id))[0], { y: YR, status: "active", created_by: `ns-${k}@test.kr` });
    eq(await sql`select * from people.students where id = ${id}`, v, `${k}: 명부 줄은 그대로`);
    line.push(yes ? "됨" : "안 됨");
    // 고르는 명단: 되는 계정만, 맡은 센터 학생만, 고르는 데 쓰는 칸만
    const l = await W(T[k], "studentList", { via: "admission" }), sees = yes || k === "far";
    eq(l.status, sees ? 200 : 403, `${k} 명단`); seen.push(sees ? "됨" : "안 됨");
    if (sees) {
      eq([...new Set((l.json.rows as J[]).map((x) => x.center_id))], [k === "far" ? C.B : C.A], k);
      eq(Object.keys(l.json.rows[0]).sort(), ["center_id", "entry_year", "id", "name", "name_no", "same_tag", "school_name", "status"]);
    }
    if (k !== "far") { eq(okd(await put(k, far)), false, `${k} 다른 센터`); eq((await tracks(far)).length, 0); }
  }
  console.log(["| 길 | " + PEOPLE.map((p) => p[1]).join(" | ") + " |", `| 이미 있는 학생을 입시 명단에 | ${line.join(" | ")} |`].join("\n"));
  ok(okd(await put("far", far)), "다른 센터 입력 선생님은 자기 센터 학생은 넣음");
  // 또 넣으면 그대로(두 줄이 되지 않음) · 끝낸 등록을 다시 열지 않음 · 보관한 학생 · 없는 번호 · 다른 작업공간 학생
  const [a] = await sql`select id::text as id from people.students where name = '가상있던adm'`;
  const again = ok200(await put("adm", a.id)).results[0]; eq([again.result, again.sci, (await tracks(a.id)).length], ["existing", false, 1]);
  await sql`update people.student_tracks set status = 'done' where student_id = ${a.id}`;
  eq([ok200(await put("adm", a.id)).results[0].sci, (await tracks(a.id))[0].status], [false, "done"]);
  const arc = await mk("가상있던보관", C.A); await sql`update people.students set status = 'archived' where id = ${arc}`;
  eq([okd(await put("adm", arc)), (await tracks(arc)).length], [false, 0]);
  ok(!(ok200(await W(T.adm, "studentList", { via: "admission" })).rows as J[]).some((x) => x.id === arc), "보관한 학생은 명단에 없음");
  const yb = await mk("가상있던비", C.Y, "yonsei");
  for (const id of [yb, crypto.randomUUID(), "x"]) eq(okd(await put("adm", id)), false, id);
  // 빼기(끝냄) · 다시 관리 · 보관 · 이름 고치기는 그대로 막힘. via 없이는 명단도 등록도 안 됨
  for (const [act, b] of [["studentTrackSave", { student_id: a.id, school_year: YR, status: "done", ver: 1 }], ["studentTrackSave", { student_id: a.id, school_year: YR, status: "active", ver: 1 }], ["studentArchive", { id: a.id, ver: 1 }],
    ["studentSave", { id: a.id, ver: 1, name: "바뀜", center_id: C.A }], ["studentList", {}], ["studentBulkSave", { sci: true, school_year: YR, rows: [{ key: "0", name: "가상", existing_id: a.id }] }]] as [string, J][]) eq((await W(T.adm, act, b)).status, 403, act);
  // 작업공간 B
  ok(okd(await put("yadm", yb, {}, "yonsei"))); eq((await tracks(yb)).length, 1);
  // 학생 입력(센터 A) + 입시 입력(센터 B): 입시에서 맡은 센터 학생만 · 학생 관리(A) + 입시 입력(B): 둘 다
  for (const [k, role, can] of [["mix", "editor", [C.B]], ["mixa", "admin", [C.A, C.B]]] as [string, string, number[]][]) {
    ok200(await W(T.owner, "userSave", { email: `ns-${k}@test.kr`, name: k, status: "approved", memberships: [{ workspace_id: "weiz", area: "students", role, center_ids: [C.A] }, { workspace_id: "weiz", area: "admission", role: "editor", center_ids: [C.B] }] }));
    T[k] = await login(`ns-${k}@test.kr`);
    for (const c of [C.A, C.B]) eq(okd(await put(k, await mk(`가상섞임${k}${c}`, c))), can.includes(c), `${k} ${c}`);
    eq([...new Set((ok200(await W(T[k], "studentList", { via: "admission" })).rows as J[]).map((x) => x.center_id as number))].sort((x, y) => x - y), [...can].sort((x, y) => x - y), k);
  }
}});
