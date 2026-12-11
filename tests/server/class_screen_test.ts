// 서버 바탕 5(새 [실전특강] 메뉴 화면용) 서버 시험 — rosterSave(칸 길) · slotCellSave · sessionCellSave · setupCell ·
//   mockMaxSave·cutSave·hopeSave·reportTextSave 의 from · rulesSave 의 from · weeklyStatus 더한 칸 · 바뀐 내역(0020 class.change_log) 남기기 · classLog · classUndo.
// 동작마다: 권한 조합(원장·실전특강 관리·담당 강사·강사 연결 없는 편집·열람·한쪽 영역만) · 남의 칸 · 다른 작업공간 · 닫힌 영역 · 동시 수정(나란히 보낸 요청) ·
//   0건 · 잘못된 입력(번호 인자에 참·거짓·배열·소수·글자) · 계산을 지키는 세 가지 거절.
// 처음 묶음은 0020 이 없는 DB(표를 지운 상태)에서 지금 화면 동작이 그대로인지 보고, 0020 을 두 번 넣은 뒤 나머지를 본다. 가상 자료만.
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

const JWKS_PORT = Number(Deno.env.get("WHUB_TEST_JWKS_PORT") ?? 8104);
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
const MIG = new URL("../../supabase/migrations/0020_class_change_log.sql", import.meta.url);

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
async function call(body: J): Promise<{ status: number; json: J }> {
  const res = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string, name = email) => (await call({ action: "login", credential: await googleToken({ email, name }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };
const T: Record<string, string> = {}, I: J = {};
const W = (u: string, action: string, b: J = {}) => call({ action, token: T[u], ws: "weiz", ...b });
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json).slice(0, 300)); return r.json; };
const code = (r: { status: number; json: J }) => [r.status, r.json.code ?? "ok"];
const ready = async (area: string, on: boolean) => { await sql`update core.workspace_areas set ready = ${on} where workspace_id = 'weiz' and area = ${area}`; };
const BAD_NUMS: unknown[] = [true, false, [5], 1.5, "abc"];
const logs = async () => (await sql`select target, kind, field, before, after, row_new, email from class.change_log order by id`) as J[];
const cellOf = (s: J, cls: number) => s.cells.find((c: J) => c.class_id === cls);
const term = async () => ok200(await W("owner", "classTerm", { term_id: I.term }));
const sess = async (id: number) => (await term()).sessions.find((s: J) => s.id === id);

Deno.test({ name: "준비: 계정(원장·실전특강 관리·담당 강사 둘·강사 연결 없는 편집·열람·성적만)·과정·반·과목·강사·시간표·학생", ...opts, fn: async () => {
  // 서버가 0020 을 한 번 보면 기억하므로(changeLogReady), 어떤 동작보다 먼저 지운다 — 배포 순서(서버 함수가 0020 보다 먼저 나감)와 같은 상태
  // 빈 DB(자료 없음, 0019 까지)에 0020 을 두 번 넣어도 같은 결과 — 그다음 다시 지워 0020 없는 상태로 시작
  await sql`drop table if exists class.change_log`;
  const mig = await Deno.readTextFile(MIG);
  await sql.unsafe(mig); await sql.unsafe(mig);
  eq((await sql`select count(*)::int as n from pg_indexes where schemaname = 'class' and tablename = 'change_log'`)[0].n, 6, "빈 DB 두 번: 색인 다섯 + 기본 키");
  await sql`drop table class.change_log`;
  T.owner = await login("owner@test.kr", "가상원장");
  await ready("class", true); await ready("scores_weekly", true);
  const m = (area: string, role: string) => ({ workspace_id: "weiz", area, role });
  const users: [string, J[]][] = [
    ["adm", [m("class", "admin"), m("scores_weekly", "admin")]], ["t1", [m("class", "editor"), m("scores_weekly", "editor")]],
    ["t2", [m("class", "editor"), m("scores_weekly", "editor")]], ["ed", [m("class", "editor"), m("scores_weekly", "editor")]],
    ["v", [m("class", "viewer"), m("scores_weekly", "viewer")]], ["swv", [m("scores_weekly", "viewer")]], ["cv", [m("class", "viewer")]],
  ];
  for (const [u, ms] of users) {
    await login(`b5${u}@test.kr`, `바탕5${u}`);
    ok200(await call({ action: "userSave", token: T.owner, email: `b5${u}@test.kr`, status: "approved", memberships: ms }));
    T[u] = await login(`b5${u}@test.kr`, `바탕5${u}`);
  }
  ok200(await call({ action: "staffSave", token: T.owner, ws: "weiz", name: "가상강사일", email: "b5t1@test.kr" }));
  ok200(await call({ action: "staffSave", token: T.owner, ws: "weiz", name: "가상강사이", email: "b5t2@test.kr" }));
  ok200(await call({ action: "staffSave", token: T.owner, ws: "weiz", name: "가상강사삼" }));
  await W("owner", "classSetup", { kind: "course", name: "가상과정" });
  I.course = ok200(await W("owner", "classMeta")).courses[0].id;
  await W("owner", "classSetup", { kind: "term", course_id: I.course, name: "1차", starts_on: "2025-03-01", ends_on: "2025-07-31" });
  await W("owner", "classSetup", { kind: "subject", course_id: I.course, name: "대수", category: "수학" });
  await W("owner", "classSetup", { kind: "subject", course_id: I.course, name: "물리", category: "과학" });
  await W("owner", "classSetup", { kind: "class", course_id: I.course, name: "A반" });
  await W("owner", "classSetup", { kind: "class", course_id: I.course, name: "B반" });
  const meta = ok200(await W("owner", "classMeta"));
  I.term = meta.terms[0].id; [I.alg, I.phy] = meta.subjects.map((s: J) => s.id); [I.A, I.B] = meta.classes.map((c: J) => c.id);
  I.S1 = meta.staff.find((s: J) => s.name === "가상강사일").id; I.S2 = meta.staff.find((s: J) => s.name === "가상강사이").id; I.S3 = meta.staff.find((s: J) => s.name === "가상강사삼").id;
  const cells = [{ class_id: I.A, subject_id: I.alg, staff_id: I.S1 }, { class_id: I.B, subject_id: I.phy, staff_id: I.S2 }];
  I.slot = ok200(await W("owner", "slotSave", { term_id: I.term, weekday: 6, start_t: "18:30", end_t: "21:30", cells })).slots[0].id;
  let d = ok200(await W("owner", "sessionSave", { term_id: I.term, on_date: "2025-03-08", start_t: "18:30", end_t: "21:30", week_label: "1주차", cells }));
  I.s1 = d.sessions[0].id;
  d = ok200(await W("owner", "sessionSave", { term_id: I.term, on_date: "2025-03-15", start_t: "18:30", end_t: "21:30", week_label: "2주차", mock: true, cells }));
  I.s2 = d.sessions.find((s: J) => s.id !== I.s1).id;
  d = ok200(await W("owner", "sessionSave", { term_id: I.term, on_date: "2025-03-16", kind: "holiday", week_label: "2주차" }));
  I.hol = d.sessions.find((s: J) => s.kind === "holiday").id;
  for (const [n, cls] of [["가상가", I.A], ["가상나", I.A], ["가상다", I.B], ["가상라", I.B]]) {
    const s = ok200(await W("owner", "studentSave", { name: n }));
    await W("owner", "rosterAdd", { course_id: I.course, student_ids: [s.id] });
    const r = ok200(await W("owner", "rosterList", { course_id: I.course })).rows.find((x: J) => x.student_id === s.id);
    ok200(await W("owner", "rosterSave", { course_id: I.course, student_id: s.id, ver: r.ver, class_id: cls }));
    I[n] = s.id;
  }
}});

Deno.test({ name: "배포 순서: 0020 이 없는 DB(표를 지운 상태)에서도 지금 화면 동작은 그대로 · 새 칸 저장도 됨 · 바뀐 내역은 반 이동 내역만 · 되돌리기는 503", ...opts, fn: async () => {
  const c = { session_id: I.s1, class_id: I.A };
  eq(Object.keys(ok200(await W("t1", "recordSave", { ...c, student_id: I.가상가, field: "att", value: "지각" }))).sort(), ["ok", "value", "ver"]);
  eq(Object.keys(ok200(await W("t1", "recordsPaste", { ...c, field: "test", rows: [{ student_id: I.가상가, value: 70 }] }))).sort(), ["info", "ok", "records", "students"]);
  const r = ok200(await W("owner", "rosterList", { course_id: I.course })).rows.find((x: J) => x.student_id === I.가상가);
  eq(Object.keys(ok200(await W("owner", "rosterSave", { course_id: I.course, student_id: I.가상가, ver: r.ver, class_id: I.A, note: "0020 전 메모" }))).sort(), ["ok", "scores", "ver"]);
  ok200(await W("owner", "weekSave", { term_id: I.term, category: "수학" }));
  const wk = (await term()).weeks[0];
  eq(ok200(await W("owner", "currSave", { week_id: wk.id, subject_id: I.alg, class_id: I.A, content: "0020 전 진도", ver: 0 })), { ok: true, ver: 1 });
  ok200(await W("owner", "rulesSave", { course_id: I.course, weights: { att: 5, book: 5, beh: 5, act: 5, hw: 10, test: 20, mock: 50 }, hw_scale: { A: 100, B: 60, C: 20, D: 0 }, note_penalty: 2, alert: { drop: 15, gap: 20, rep: 2, days: 7 } }));
  ok200(await W("owner", "sessionCellSave", { term_id: I.term, session_id: I.s1, class_id: I.A, field: "note", value: "0020 전 칸", from: "" }));
  const lg = ok200(await W("owner", "classLog", { course_id: I.course, screen: "roster" }));
  eq(lg.ready, false);
  ok(lg.rows.length > 0 && lg.rows.every((x: J) => x.id < 0 && x.can_undo === false), "0020 전에는 반 이동 내역(음수 번호)만");
  eq(code(await W("owner", "classUndo", { log_id: 1 })), [503, "not_ready"]);
  eq(ok200(await W("v", "classLog", { term_id: I.term, screen: "input" })).rows, []);
  // 0019 까지 있고 자료가 있는 DB 에 0020 을 두 번 — 기존 자료 그대로
  ok(ok200(await W("t1", "recordSave", { ...c, student_id: I.가상가, field: "att", value: "지각" })), "이미 그 값");
  const snap = async () => (await sql`select md5(string_agg(x, '|' order by x)) as h from (select t::text as x from class.enrollments t union all select t::text from class.records t
    union all select t::text from class.curriculum t union all select t::text from class.session_cells t union all select t::text from class.sessions t union all select t::text from class.rules t) z`)[0].h;
  const pre = await snap();
  const mig = await Deno.readTextFile(MIG);
  await sql.unsafe(mig); await sql.unsafe(mig);
  eq(await snap(), pre, "0020 을 두 번 넣어도 수강·성적·진도·시간표·평가 기준 자료는 그대로");
  eq((await sql`select count(*)::int as n from class.change_log`)[0].n, 0, "새 표는 비어 있음(옛 기록을 옮기지 않음)");
}});

Deno.test({ name: "0020 표: RLS·정책 whub_app_all 하나·공개 키 권한 0·번호표 권한·외래 키는 작업공간 하나뿐(딸려 지워지지 않음)·색인 다섯", ...opts, fn: async () => {
  eq((await sql`select relrowsecurity from pg_class where oid = 'class.change_log'::regclass`)[0].relrowsecurity, true);
  eq((await sql`select policyname from pg_policies where schemaname = 'class' and tablename = 'change_log'`).map((r) => r.policyname), ["whub_app_all"]);
  eq((await sql`select count(*)::int as n from information_schema.role_table_grants where table_schema = 'class' and table_name = 'change_log' and grantee in ('anon', 'authenticated')`)[0].n, 0);
  eq((await sql`select has_sequence_privilege('whub_app', 'class.change_log_id_seq', 'usage') as u`)[0].u, true);
  eq((await sql`select confrelid::regclass::text as t from pg_constraint where conrelid = 'class.change_log'::regclass and contype = 'f'`).map((r) => r.t), ["core.workspaces"]);
  eq((await sql`select indexname from pg_indexes where schemaname = 'class' and tablename = 'change_log' and indexname <> 'change_log_pkey' order by 1`).map((r) => r.indexname),
    ["change_log_cell_idx", "change_log_course_idx", "change_log_email_idx", "change_log_student_idx", "change_log_term_idx"]);
}});

Deno.test({ name: "S1 반편성 칸 저장: 칸 이름 + from · 이미 그 값 · 충돌(200 conflict) · 같은 학생 다른 칸은 서로 안 막음 · 옛 ver 길 그대로 · 담당 강사는 맡은 반만 · 권한", ...opts, fn: async () => {
  const base = { course_id: I.course, student_id: I.가상나 };
  let j = ok200(await W("ed", "rosterSave", { ...base, field: "alg", value: 31, from: null }));
  eq([j.value, j.scores.alg, j.scores.total], [31, 31, 31]);
  eq(ok200(await W("ed", "rosterSave", { ...base, field: "alg", value: 31, from: 5 })).conflict, undefined, "이미 그 값이면 from 이 달라도 성공");
  j = ok200(await W("ed", "rosterSave", { ...base, field: "alg", value: 40, from: 10 }));
  eq([j.conflict, j.value], [true, 31], "그사이 바뀜 → 쓰지 않고 지금 값");
  // 나란히: 같은 칸 두 요청(같은 from) → 하나 저장, 하나 충돌 / 다른 칸 두 요청 → 둘 다 저장(줄 ver 를 보지 않음)
  let [a, b] = await Promise.all([W("ed", "rosterSave", { ...base, field: "geo", value: 7, from: null }), W("adm", "rosterSave", { ...base, field: "geo", value: 8, from: null })]);
  eq([a.json.conflict === true, b.json.conflict === true].sort(), [false, true]);
  [a, b] = await Promise.all([W("ed", "rosterSave", { ...base, field: "com", value: 3, from: null }), W("adm", "rosterSave", { ...base, field: "note", value: "동시 메모", from: "" })]);
  eq([a.status, b.status, a.json.conflict, b.json.conflict], [200, 200, undefined, undefined]);
  const row = ok200(await W("owner", "rosterList", { course_id: I.course })).rows.find((x: J) => x.student_id === I.가상나);
  eq([row.scores.com, row.note], [3, "동시 메모"]);
  // 옛 길(줄 + ver): 응답 모양 그대로, 옛 ver 는 409
  eq(Object.keys(ok200(await W("owner", "rosterSave", { ...base, ver: row.ver, class_id: I.A, scores: row.scores, note: row.note }))).sort(), ["ok", "scores", "ver"]);
  eq(code(await W("owner", "rosterSave", { ...base, ver: row.ver, class_id: I.A })), [409, "conflict"]);
  // 담당 강사 t1(A반 대수 담당): A반 학생은 고침, B반 학생·B반으로 옮기기는 403 not_mine. 강사 연결 없는 편집(ed)은 전과 같이 모두
  ok200(await W("t1", "rosterSave", { ...base, field: "note", value: "강사 메모", from: "동시 메모" }));
  eq(code(await W("t1", "rosterSave", { course_id: I.course, student_id: I.가상다, field: "note", value: "x", from: "" })), [403, "not_mine"]);
  eq(code(await W("t1", "rosterSave", { ...base, field: "class_id", value: I.B, from: I.A })), [403, "not_mine"]);
  ok200(await W("ed", "rosterSave", { course_id: I.course, student_id: I.가상다, field: "note", value: "편집 메모", from: "" }));
  eq(code(await W("v", "rosterSave", { ...base, field: "note", value: "x", from: "" })), [403, "forbidden"]);
  eq(code(await W("swv", "rosterSave", { ...base, field: "note", value: "x", from: "" })), [403, "forbidden"]);
  eq(code(await call({ action: "rosterSave", token: T.owner, ws: "yonsei", ...base, field: "note", value: "x" })), [403, "forbidden"], "다른 작업공간(수업 영역 없음)");
  for (const [field, value] of [["zzz", 1], ["status", "gone"], ["alg", -1], ["alg", 1001], ["class_id", 999999]]) eq(code(await W("adm", "rosterSave", { ...base, field, value, from: null }))[0], 400, `${field}=${value}`);
  // 바뀐 내역: 반은 {id, name}, 반 이동 내역(rosterHistory)도 그대로 남음
  ok200(await W("adm", "rosterSave", { ...base, field: "class_id", value: I.B, from: I.A }));
  const L = (await logs()).filter((x) => x.target === "roster" && x.field === "class_id").at(-1)!;
  eq([L.before, L.after], [{ id: I.A, name: "A반" }, { id: I.B, name: "B반" }]);
  const h = ok200(await W("adm", "rosterHistory", { course_id: I.course })).rows[0];
  eq([h.what, h.changes["반"]], ["반 이동", ["A반", "B반"]]);
  ok200(await W("adm", "rosterSave", { ...base, field: "class_id", value: I.A, from: I.B }));
}});

Deno.test({ name: "S2 시간표 칸 하나: 응답은 칸만 · 충돌 · 성적 있는 칸 비우기 막음 · 휴강 칸 막음 · 회차 줄(평가 표시·날짜·주차 이름)은 그대로 · 옛 줄 저장은 409 · 담당 강사", ...opts, fn: async () => {
  const s0 = await sess(I.s2);
  let j = ok200(await W("ed", "sessionCellSave", { term_id: I.term, session_id: I.s2, class_id: I.A, field: "note", value: "보강", from: "" }));
  eq(Object.keys(j).sort(), ["cell", "ok", "ver"], "학기 전체를 다시 보내지 않음");
  eq([j.cell.note, j.cell.subject_id, j.cell.staff_id, j.ver], ["보강", I.alg, I.S1, s0.ver + 1]);
  eq(ok200(await W("ed", "sessionCellSave", { term_id: I.term, session_id: I.s2, class_id: I.A, field: "note", value: "다른", from: "옛" })).conflict, true);
  j = ok200(await W("ed", "sessionCellSave", { term_id: I.term, session_id: I.s2, class_id: I.A, field: "subject_id", value: I.phy, from: I.alg }));
  eq(j.cell.subject_id, I.phy);
  ok200(await W("ed", "sessionCellSave", { term_id: I.term, session_id: I.s2, class_id: I.A, field: "subject_id", value: I.alg, from: I.phy }));
  const s1 = await sess(I.s2);
  eq([s1.mock, s1.on_date, s1.start_t, s1.week_label, s1.kind], [s0.mock, s0.on_date, s0.start_t, s0.week_label, s0.kind], "칸 저장은 회차 줄을 바꾸지 않음");
  eq(code(await W("owner", "sessionSave", { term_id: I.term, id: I.s2, ver: s0.ver, on_date: s0.on_date, mock: true, cells: s0.cells })), [409, "conflict"], "칸 저장 뒤 옛 줄 저장은 덮지 않고 멈춤");
  // 나란히 같은 칸 → 하나만
  const [a, b] = await Promise.all([1, 2].map((n) => W("ed", "sessionCellSave", { term_id: I.term, session_id: I.s2, class_id: I.B, field: "note", value: `동시${n}`, from: "" })));
  eq([a.json.conflict === true, b.json.conflict === true].sort(), [false, true]);
  // 성적이 있는 칸 비우기(s1 A반에는 0020 전 묶음에서 넣은 성적이 있음) · 휴강 회차
  eq(code(await W("ed", "sessionCellSave", { term_id: I.term, session_id: I.s1, class_id: I.A, remove: true })), [400, "has_records"]);
  eq(code(await W("ed", "sessionCellSave", { term_id: I.term, session_id: I.hol, class_id: I.A, field: "note", value: "x" })), [400, "holiday"]);
  // 비우기(성적 없는 칸): from 이 다르면 충돌, 맞으면 지움, 이미 없으면 그대로 성공
  const bc = cellOf(await sess(I.s2), I.B);
  eq(ok200(await W("ed", "sessionCellSave", { term_id: I.term, session_id: I.s2, class_id: I.B, remove: true, from: { ...bc, note: "옛 메모" } })).conflict, true);
  eq(ok200(await W("ed", "sessionCellSave", { term_id: I.term, session_id: I.s2, class_id: I.B, remove: true, from: bc })).cell, null);
  eq(ok200(await W("ed", "sessionCellSave", { term_id: I.term, session_id: I.s2, class_id: I.B, remove: true })).cell, null);
  eq(cellOf(await sess(I.s2), I.B), undefined);
  j = ok200(await W("ed", "sessionCellSave", { term_id: I.term, session_id: I.s2, class_id: I.B, field: "subject_id", value: I.phy, from: null }));
  eq([j.cell.subject_id, j.cell.staff_id], [I.phy, null], "없던 칸은 새로 생김");
  ok200(await W("ed", "sessionCellSave", { term_id: I.term, session_id: I.s2, class_id: I.B, field: "staff_id", value: I.S2, from: null }));
  // 요일 틀 칸
  j = ok200(await W("ed", "slotCellSave", { term_id: I.term, slot_id: I.slot, class_id: I.B, field: "note", value: "틀 메모", from: "" }));
  eq(Object.keys(j).sort(), ["cell", "ok", "ver"]);
  eq(ok200(await W("ed", "slotCellSave", { term_id: I.term, slot_id: I.slot, class_id: I.B, remove: true })).cell, null);
  ok200(await W("ed", "slotCellSave", { term_id: I.term, slot_id: I.slot, class_id: I.B, field: "subject_id", value: I.phy, from: null }));
  ok200(await W("ed", "slotCellSave", { term_id: I.term, slot_id: I.slot, class_id: I.B, field: "staff_id", value: I.S2, from: null }));
  // 담당 강사 t1: 자기 칸(A반) 메모는 고침 · 남의 칸(B반) · 남에게 넘기기 · 새 칸 만들기는 403 not_mine
  ok200(await W("t1", "sessionCellSave", { term_id: I.term, session_id: I.s1, class_id: I.A, field: "note", value: "내 칸", from: "0020 전 칸" }));
  eq(code(await W("t1", "sessionCellSave", { term_id: I.term, session_id: I.s1, class_id: I.B, field: "note", value: "x", from: "" })), [403, "not_mine"]);
  eq(code(await W("t1", "sessionCellSave", { term_id: I.term, session_id: I.s1, class_id: I.A, field: "staff_id", value: I.S2, from: I.S1 })), [403, "not_mine"]);
  eq(code(await W("t1", "slotCellSave", { term_id: I.term, slot_id: I.slot, class_id: I.B, field: "note", value: "x" })), [403, "not_mine"]);
  // 권한·작업공간·잘못된 입력
  eq(code(await W("v", "sessionCellSave", { term_id: I.term, session_id: I.s1, class_id: I.A, field: "note", value: "x" })), [403, "forbidden"]);
  eq(code(await W("swv", "slotCellSave", { term_id: I.term, slot_id: I.slot, class_id: I.A, field: "note", value: "x" })), [403, "forbidden"]);
  eq(code(await call({ action: "sessionCellSave", token: T.owner, ws: "yonsei", term_id: I.term, session_id: I.s1, class_id: I.A, field: "note", value: "x" })), [403, "forbidden"]);
  eq(code(await W("ed", "sessionCellSave", { term_id: I.term, session_id: 999999, class_id: I.A, field: "note", value: "x" })), [404, "not_found"]);
  eq(code(await W("ed", "sessionCellSave", { term_id: I.term, session_id: I.s1, class_id: I.A, field: "mock", value: true }))[0], 400, "회차 칸 저장으로 평가 회차 표시를 바꾸지 못함");
  eq(code(await W("ed", "sessionCellSave", { term_id: I.term, session_id: I.s1, class_id: I.A, field: "note", value: "가".repeat(201) }))[0], 400, "한도 초과는 자르지 않고 거절");
  for (const x of BAD_NUMS) {
    eq(code(await W("ed", "sessionCellSave", { term_id: I.term, session_id: x, class_id: I.A, field: "note", value: "x" }))[0], 400, `session_id=${JSON.stringify(x)}`);
    eq(code(await W("ed", "slotCellSave", { term_id: I.term, slot_id: I.slot, class_id: x, field: "note", value: "x" }))[0], 400, `class_id=${JSON.stringify(x)}`);
  }
}});

Deno.test({ name: "S3 설정 칸 하나: 이름·약어·순서·담임·구분·학기 날짜·목록에 보이기 · 충돌 · 같은 이름 · 수강 중 학생이 있는 반 숨기기 막음 · 관리만", ...opts, fn: async () => {
  const j = ok200(await W("adm", "setupCell", { kind: "class", id: I.A, field: "short", value: "A", from: "" }));
  eq([j.value, j.row.short, j.row.name], ["A", "A", "A반"]);
  eq(ok200(await W("adm", "setupCell", { kind: "class", id: I.A, field: "short", value: "AA", from: "x" })), { ok: true, conflict: true, value: "A", row: j.row });
  eq(ok200(await W("adm", "setupCell", { kind: "class", id: I.A, field: "homeroom_staff_id", value: I.S1, from: null })).row.homeroom_staff_id, I.S1);
  eq(code(await W("adm", "setupCell", { kind: "class", id: I.A, field: "name", value: "B반", from: "A반" })), [400, "duplicate"]);
  eq(code(await W("adm", "setupCell", { kind: "class", id: I.A, field: "active", value: false, from: true })), [400, "class_has_students"]);
  eq(ok200(await W("adm", "setupCell", { kind: "subject", id: I.phy, field: "category", value: "기타", from: "과학" })).row.category, "기타");
  ok200(await W("adm", "setupCell", { kind: "subject", id: I.phy, field: "category", value: "과학", from: "기타" }));
  eq(ok200(await W("adm", "setupCell", { kind: "term", id: I.term, field: "ends_on", value: "2025-08-31", from: "2025-07-31" })).row.ends_on, "2025-08-31");
  eq(ok200(await W("adm", "setupCell", { kind: "course", id: I.course, field: "sort", value: 3, from: 0 })).row.sort, 3);
  eq(ok200(await W("adm", "setupCell", { kind: "course", id: I.course, field: "name", value: "가상과정", from: "다른" })).conflict, undefined, "이미 그 값이면 성공");
  eq(code(await W("ed", "setupCell", { kind: "class", id: I.A, field: "short", value: "x" })), [403, "forbidden"], "편집은 못 함(관리만)");
  eq(code(await W("adm", "setupCell", { kind: "class", id: I.A, field: "id", value: 1 }))[0], 400);
  eq(code(await W("adm", "setupCell", { kind: "class", id: I.A, field: "name", value: "" }))[0], 400);
  eq(code(await W("adm", "setupCell", { kind: "class", id: I.A, field: "short", value: "가".repeat(11) }))[0], 400);
  eq(code(await W("adm", "setupCell", { kind: "subject", id: I.phy, field: "category", value: "국어" }))[0], 400);
  eq(code(await W("adm", "setupCell", { kind: "class", id: I.A, field: "active", value: "false" }))[0], 400);
  eq(code(await W("adm", "setupCell", { kind: "term", id: I.term, field: "starts_on", value: "2025-13-01" }))[0], 400);
  eq(code(await W("adm", "setupCell", { kind: "class", id: 999999, field: "short", value: "x" })), [404, "not_found"]);
  eq(code(await call({ action: "setupCell", token: T.owner, ws: "yonsei", kind: "class", id: I.A, field: "short", value: "x" })), [403, "forbidden"]);
  for (const x of BAD_NUMS) {
    eq(code(await W("adm", "setupCell", { kind: "class", id: x, field: "short", value: "x" }))[0], 400, `id=${JSON.stringify(x)}`);
    eq(code(await W("adm", "setupCell", { kind: "class", id: I.A, field: "sort", value: x }))[0], 400, `sort=${JSON.stringify(x)}`);
  }
  // 바뀐 내역: 담임은 {id, name}, 관리 › 변경 기록의 '반 이름 바꿈'도 그대로
  const L = (await logs()).filter((x) => x.target === "class" && x.field === "homeroom_staff_id").at(-1)!;
  eq([L.before, L.after], [null, { id: I.S1, name: "가상강사일" }]);
  eq((await sql`select count(*)::int as n from core.audit_log where action = '반 이름 바꿈' and detail->>'id' = ${String(I.A)}`)[0].n, 1);
}});

Deno.test({ name: "S4 평가 쪽: 회차별 만점·커트라인·지망·총평 from(200 conflict) · 담당 강사는 맡은 반 학생만 · 평가 기준 묶음은 from 이 다르면 409 conflict · from 없으면 전과 같음", ...opts, fn: async () => {
  const mm = { term_id: I.term, session_id: I.s2, subject_id: I.alg };
  eq(Object.keys(ok200(await W("adm", "mockMaxSave", { ...mm, max_score: 60 }))).sort(), ["ok", "rows"], "from 없으면 응답 그대로");
  const j = ok200(await W("adm", "mockMaxSave", { ...mm, max_score: 80, from: 60 }));
  eq([j.max_score, j.rows[0].max_score], [80, 80]);
  eq(ok200(await W("adm", "mockMaxSave", { ...mm, max_score: 90, from: 60 })).conflict, true);
  eq(ok200(await W("adm", "mockMaxSave", { ...mm, max_score: 80, from: 1 })).conflict, undefined);
  eq(code(await W("t1", "mockMaxSave", { ...mm, max_score: 70, from: 80 })), [403, "forbidden"]);
  const ct = { term_id: I.term, round: 1, grp: 0 };
  eq(Object.keys(ok200(await W("adm", "cutSave", { ...ct, value: 150 }))).sort(), ["cut", "ok"]);
  eq(ok200(await W("adm", "cutSave", { ...ct, value: 160, from: 140 })), { ok: true, conflict: true, value: 150, cut: { 1: { 0: 150 } } });
  eq(ok200(await W("adm", "cutSave", { ...ct, value: 160, from: 150 })).value, 160);
  const [a, b] = await Promise.all([W("adm", "cutSave", { ...ct, grp: 1, value: 120, from: null }), W("owner", "cutSave", { ...ct, grp: 1, value: 125, from: null })]);
  eq([a.json.conflict === true, b.json.conflict === true].sort(), [false, true], "같은 커트라인 칸 동시 저장은 하나만");
  // 지망: t1 은 A반 학생만
  const hp = { term_id: I.term, student_id: I.가상가, field: "hope1" };
  eq(ok200(await W("t1", "hopeSave", { ...hp, value: "서울과학고", from: "" })), { ok: true, value: "서울과학고" });
  eq(ok200(await W("t1", "hopeSave", { ...hp, value: "경기과학고", from: "" })), { ok: true, conflict: true, value: "서울과학고" });
  eq(code(await W("t1", "hopeSave", { term_id: I.term, student_id: I.가상다, field: "hope1", value: "서울과학고", from: "" })), [403, "not_mine"]);
  eq(ok200(await W("t1", "hopeSave", { term_id: I.term, student_id: I.가상다, field: "hope2", value: "" })), { ok: true, value: "" }, "from 없는 옛 길은 전과 같음");
  eq(code(await W("v", "hopeSave", { ...hp, value: "", from: "서울과학고" })), [403, "forbidden"]);
  // 총평
  const rp = { term_id: I.term, student_id: I.가상가, k: 1 };
  eq(ok200(await W("t1", "reportTextSave", { ...rp, body: "고친 총평", from: "" })), { ok: true, saved: true, body: "고친 총평" });
  eq(ok200(await W("t1", "reportTextSave", { ...rp, body: "다시", from: "" })), { ok: true, conflict: true, body: "고친 총평", saved: true });
  eq(code(await W("t1", "reportTextSave", { term_id: I.term, student_id: I.가상다, k: 1, body: "x", from: "" })), [403, "not_mine"]);
  eq(ok200(await W("ed", "reportTextSave", { term_id: I.term, student_id: I.가상다, k: 1, body: "편집 총평" })), { ok: true, saved: true });
  // 평가 기준 묶음
  const cur = ok200(await W("adm", "rulesGet", { course_id: I.course })).rules;
  const body = { course_id: I.course, weights: { ...cur.weights, test: 30, mock: 40 }, hw_scale: cur.hw_scale, note_penalty: cur.note_penalty, alert: cur.alert, mock_default: cur.mock_default, cat_weights: cur.cat_weights };
  eq(ok200(await W("adm", "rulesSave", { ...body, from: cur })).rules.weights.test, 30);
  eq(code(await W("adm", "rulesSave", { ...body, weights: { ...body.weights, test: 25 }, from: cur })), [409, "conflict"], "연 뒤에 바뀐 기준");
  eq(ok200(await W("adm", "rulesSave", { ...body, weights: { ...body.weights, test: 25 } })).rules.weights.test, 25, "from 없으면 전과 같이 저장");
  // 바뀐 내역 종류
  const t = (await logs()).map((x) => x.target);
  for (const x of ["mock_max", "cut", "hope", "report", "rules"]) ok(t.includes(x), x);
  const rl = (await logs()).filter((x) => x.target === "rules").at(-1)!;
  eq([rl.before.weights.test, rl.after.weights.test], [30, 25]);
}});

Deno.test({ name: "입력 현황(weeklyStatus): 줄에 날짜·과목·담당 강사를 더함 · mine = 편집까지인 담당 강사만(첫 화면 카드와 같은 규칙)", ...opts, fn: async () => {
  const j = ok200(await W("t1", "weeklyStatus", { term_id: I.term }));
  eq(j.mine, I.S1); eq(j.me_staff, I.S1);
  const r = j.rows.find((x: J) => x.session_id === I.s1 && x.class_id === I.A);
  eq([r.subject_id, r.staff_id, r.on_date, r.week_label, typeof r.total, typeof r.filled], [I.alg, I.S1, "2025-03-08", "1주차", "number", "number"]);
  for (const u of ["owner", "adm", "ed", "v"]) eq(ok200(await W(u, "weeklyStatus", { term_id: I.term })).mine, null, u);
  // 첫 화면 카드(내 담당 미입력)와 같은 수: 화면이 mine 으로 거른 줄 = homeData 의 미입력 칸
  const home = ok200(await call({ action: "homeData", token: T.t1, ws: "weiz" })).cards.find((c: J) => c.key === "weekly_missing");
  const mine = j.rows.filter((x: J) => x.staff_id === j.mine && x.on_date <= new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10) && x.total > 0 && x.filled === 0);
  eq(home.value, mine.length);
}});

const rec = async (s: number, k: number, st: string) => (await sql`select att, book, hw, test::float as test, mock::float as mock from class.records where session_id = ${s} and class_id = ${k} and student_id = ${st}`)[0] ?? null;
const lastLog = async (target: string, field?: string) => (await sql`select id::int as id, kind, row_new, before, after from class.change_log where target = ${target} and (${field ?? null}::text is null or field = ${field ?? null}) order by id desc limit 1`)[0];

Deno.test({ name: "S5 바뀐 내역 남기기(성적 칸): 바뀐 칸만 · 줄을 처음 만들면 row_new · 붙여넣기는 paste · 이름표는 '반 날짜 과목' · 그대로인 저장은 남기지 않음", ...opts, fn: async () => {
  const c = { session_id: I.s2, class_id: I.A };
  const n0 = (await logs()).length;
  ok200(await W("t1", "recordSave", { ...c, student_id: I.가상나, field: "test", value: 50 }));
  let L = (await logs()).at(-1)!;
  eq([L.target, L.kind, L.field, L.before, L.after, L.row_new, L.email], ["record", "edit", "test", null, 50, true, "b5t1@test.kr"]);
  eq((await sql`select label from class.change_log order by id desc limit 1`)[0].label, "A반 2025-03-15 대수");
  ok200(await W("t1", "recordSave", { ...c, student_id: I.가상나, field: "test", value: "50" }));
  eq((await logs()).length, n0 + 1, "같은 값(글자 50) 저장은 남기지 않음");
  ok200(await W("t1", "recordsPaste", { ...c, field: "hw", rows: [{ student_id: I.가상가, value: "A" }, { student_id: I.가상나, value: "B" }] }));
  L = (await logs()).at(-1)!;
  eq([L.kind, L.field, (await logs()).length], ["paste", "hw", n0 + 3]);
}});

Deno.test({ name: "S6 되돌리기(성적 칸): 가장 최근부터(not_latest) · 붙여넣기 뒤 그 앞 기록은 막힘 · 줄이 생긴 기록을 되돌려도 남이 뒤에 쓴 다른 칸은 남음 · 되돌림의 되돌림 · 지금 값이 다르면 cell_conflict · 동시 두 번 · 권한", ...opts, fn: async () => {
  const c = { session_id: I.s2, class_id: I.A };
  // 가상가: book 처음 입력(줄은 붙여넣기로 이미 있음) → 다른 분이 test 입력 → book 기록 되돌리기: book 만 비고 test 는 남음
  ok200(await W("t1", "recordSave", { ...c, student_id: I.가상가, field: "book", value: true }));
  const lb = await lastLog("record", "book");
  ok200(await W("ed", "recordSave", { ...c, student_id: I.가상가, field: "test", value: 77 }));
  const j = ok200(await W("t1", "classUndo", { log_id: lb.id }));
  eq([j.target, j.field, j.value], ["record", "book", null]);
  let r = await rec(I.s2, I.A, I.가상가);
  eq([r.book, r.test, r.hw], [null, 77, "A"], "남이 뒤에 쓴 test·붙여넣은 hw 는 그대로");
  // 되돌림의 되돌림
  const lu = await lastLog("record", "book");
  eq([lu.kind, lu.before, lu.after], ["undo", true, null]);
  ok200(await W("t1", "classUndo", { log_id: lu.id }));
  eq((await rec(I.s2, I.A, I.가상가)).book, true);
  eq(code(await W("t1", "classUndo", { log_id: lu.id })), [409, "not_latest"], "되돌린 기록을 또 되돌리기(뒤에 기록이 생김)");
  // 줄을 처음 만든 기록(row_new): 다른 칸이 없으면 줄을 지움 — 가상다(B반)는 t2 담당
  ok200(await W("t2", "recordSave", { session_id: I.s2, class_id: I.B, student_id: I.가상다, field: "att", value: "결석" }));
  const ln = await lastLog("record", "att");
  eq(ln.row_new, true);
  ok200(await W("t2", "classUndo", { log_id: ln.id }));
  eq(await rec(I.s2, I.B, I.가상다), null, "되돌려 빈 줄은 지워 저장 전과 같게");
  // row_new 지만 그 뒤 남이 다른 칸을 썼으면 줄은 남음
  ok200(await W("t2", "recordSave", { session_id: I.s2, class_id: I.B, student_id: I.가상라, field: "att", value: "지각" }));
  const ln2 = await lastLog("record", "att");
  ok200(await W("adm", "recordSave", { session_id: I.s2, class_id: I.B, student_id: I.가상라, field: "hw", value: "C" }));
  ok200(await W("t2", "classUndo", { log_id: ln2.id }));
  r = await rec(I.s2, I.B, I.가상라);
  eq([r?.att, r?.hw], [null, "C"]);
  // 붙여넣기(통째로 바꾸는 길) 뒤에는 그 앞 기록을 되돌릴 수 없음 · 붙여넣기 기록은 되돌림
  ok200(await W("t1", "recordSave", { ...c, student_id: I.가상나, field: "test", value: 60 }));
  const l60 = await lastLog("record", "test");
  ok200(await W("t1", "recordsPaste", { ...c, field: "test", rows: [{ student_id: I.가상나, value: 65 }] }));
  const lp = await lastLog("record", "test");
  eq(lp.kind, "paste");
  eq(code(await W("t1", "classUndo", { log_id: l60.id })), [409, "not_latest"]);
  // 동시에 같은 기록 두 번 → 하나만 되돌림, 하나는 not_latest
  const [a, b] = await Promise.all([W("t1", "classUndo", { log_id: lp.id }), W("ed", "classUndo", { log_id: lp.id })]);
  eq([a.status, b.status].sort(), [200, 409]);
  eq([a.json.code ?? b.json.code], ["not_latest"]);
  eq((await rec(I.s2, I.A, I.가상나)).test, 60);
  // 지금 값이 기록의 '이후'와 다름(다른 길로 바뀜 — 직접 바꿈) → cell_conflict
  const lt = await lastLog("record", "test");
  await sql`update class.records set test = 61 where session_id = ${I.s2} and class_id = ${I.A} and student_id = ${I.가상나}`;
  eq(code(await W("t1", "classUndo", { log_id: lt.id })), [409, "cell_conflict"]);
  eq((await rec(I.s2, I.A, I.가상나)).test, 61, "막혔으면 아무것도 안 바뀜");
  // 권한: 남의 칸(t2 → A반) · 열람 · 성적 영역 없음 · 다른 작업공간 · 없는 번호 · 잘못된 번호
  eq(code(await W("t2", "classUndo", { log_id: lt.id })), [403, "not_mine"]);
  eq(code(await W("v", "classUndo", { log_id: lt.id })), [403, "forbidden"]);
  eq(code(await W("cv", "classUndo", { log_id: lt.id })), [403, "forbidden"]);
  eq(code(await call({ action: "classUndo", token: T.owner, ws: "yonsei", log_id: lt.id })), [403, "forbidden"]);
  eq(code(await W("owner", "classUndo", { log_id: 99999999 })), [404, "not_found"]);
  for (const x of [...BAD_NUMS, 0, -1, null]) eq(code(await W("owner", "classUndo", { log_id: x }))[0], 400, `log_id=${JSON.stringify(x)}`);
  // 닫힌 영역: 성적 영역을 닫으면 담당 강사도 성적 기록은 못 되돌림
  await ready("scores_weekly", false);
  eq(code(await W("t1", "classUndo", { log_id: lt.id }))[0], 403);
  await ready("scores_weekly", true);
}});

Deno.test({ name: "S6 되돌리기(반편성·진도 칸) · 보기만인 기록(시간표·설정·평가 기준·만점)은 400 not_undoable", ...opts, fn: async () => {
  const base = { course_id: I.course, student_id: I.가상라 };
  ok200(await W("adm", "rosterSave", { ...base, field: "class_id", value: I.A, from: I.B }));
  const lc = await lastLog("roster", "class_id");
  ok200(await W("adm", "rosterSave", { ...base, field: "note", value: "옮긴 뒤 메모", from: "" }));
  const j = ok200(await W("adm", "classUndo", { log_id: lc.id }));
  eq([j.target, j.field, j.value], ["roster", "class_id", I.B], "다른 칸(메모) 기록이 뒤에 있어도 반 칸은 되돌림");
  let e = (await sql`select class_id::int as k, note from class.enrollments where course_id = ${I.course} and student_id = ${I.가상라}`)[0];
  eq([e.k, e.note], [I.B, "옮긴 뒤 메모"]);
  const h = ok200(await W("adm", "rosterHistory", { course_id: I.course })).rows[0];
  eq(h.changes["반"], ["A반", "B반"], "되돌림도 반 이동 내역에 남음");
  eq(code(await W("t1", "classUndo", { log_id: (await lastLog("roster", "note")).id })), [403, "not_mine"], "t1 은 B반 학생 못 고침");
  ok200(await W("ed", "classUndo", { log_id: (await lastLog("roster", "note")).id }));
  e = (await sql`select note from class.enrollments where course_id = ${I.course} and student_id = ${I.가상라}`)[0];
  eq(e.note, "");
  // 진도: 칸 길(content) 처음 → 남이 중요 표시 → content 되돌림: 줄은 남고 중요 표시 그대로
  const wk = ok200(await W("owner", "weekSave", { term_id: I.term, category: "수학" })).weeks.at(-1);
  const cc = { week_id: wk.id, subject_id: I.alg, class_id: I.A };
  eq(ok200(await W("t1", "currSave", { ...cc, field: "content", value: "1단원", from: "" })), { ok: true, ver: 1, value: "1단원" });
  const lw = await lastLog("curr", "content");
  eq(lw.row_new, true);
  ok200(await W("ed", "currSave", { ...cc, field: "important", value: true, from: false }));
  eq(code(await W("t2", "currSave", { ...cc, field: "content", value: "x", from: "1단원" })), [403, "not_mine"]);
  eq(ok200(await W("t1", "currSave", { ...cc, field: "content", value: "2단원", from: "옛" })).conflict, true);
  ok200(await W("t1", "classUndo", { log_id: lw.id }));
  let cu = await sql`select content, important from class.curriculum where week_id = ${wk.id} and subject_id = ${I.alg} and class_id = ${I.A}`;
  eq([cu.length, cu[0].content, cu[0].important], [1, "", true]);
  // 주차를 지우면(통째로 바꾸는 길) 그 주 진도 기록은 되돌릴 수 없음
  const li = await lastLog("curr", "important");
  ok200(await W("owner", "weekSave", { term_id: I.term, category: "수학", id: wk.id, remove: true }));
  eq(code(await W("t1", "classUndo", { log_id: li.id })), [409, "not_latest"]);
  // row_new 진도 기록을 되돌려 빈 칸이면 줄을 지움
  const wk2 = ok200(await W("owner", "weekSave", { term_id: I.term, category: "수학" })).weeks.at(-1);
  ok200(await W("t1", "currSave", { week_id: wk2.id, subject_id: I.alg, class_id: I.A, field: "content", value: "3단원", from: "" }));
  ok200(await W("t1", "classUndo", { log_id: (await lastLog("curr", "content")).id }));
  cu = await sql`select 1 from class.curriculum where week_id = ${wk2.id}`;
  eq(cu.length, 0);
  for (const x of BAD_NUMS) eq(code(await W("t1", "currSave", { week_id: x, subject_id: I.alg, class_id: I.A, field: "content", value: "x" }))[0], 400, `week_id=${JSON.stringify(x)}`);
  // 보기만
  for (const tg of ["session_cell", "slot_cell", "class", "rules", "mock_max", "cut", "hope", "report", "week"]) {
    const l = await lastLog(tg);
    ok(l, `${tg} 기록이 있어야 함`);
    eq(code(await W("owner", "classUndo", { log_id: l.id })), [400, "not_undoable"], tg);
  }
  const ra = (await sql`select id::int as id from class.change_log where target = 'roster' and kind = 'add' limit 1`)[0];
  if (ra) eq(code(await W("owner", "classUndo", { log_id: ra.id })), [400, "not_undoable"], "수강 추가");
}});

Deno.test({ name: "S6 바뀐 내역 읽기(classLog): 영역마다 보이는 것만 · 닫힌 영역 · 화면·회차·학생 거르기 · 넘기기(겹침·빠짐 없음) · 한국어 · can_undo · 이메일 없음 · 0020 전 반 이동 내역 합침", ...opts, fn: async () => {
  const all = ok200(await W("owner", "classLog", { course_id: I.course, limit: 100 }));
  eq(all.ready, true);
  ok(!JSON.stringify(all).includes("@"), "이메일을 보내지 않음");
  const tg = new Set(all.rows.map((x: J) => x.target));
  for (const x of ["record", "roster", "curr", "session_cell", "class", "rules", "cut"]) ok(tg.has(x), x);
  const r0 = all.rows.find((x: J) => x.target === "record" && x.field === "test");
  ok(r0.target_ko && r0.field_ko && r0.kind_ko && r0.by_name.startsWith("바탕5") && r0.name.startsWith("가상"), JSON.stringify(r0));
  ok(all.rows.some((x: J) => x.id < 0 && x.target === "roster" && x.note === undefined), "0020 전 반 이동 내역(음수 번호)");
  ok(!all.rows.some((x: J) => x.id < 0 && all.rows.some((y: J) => y.id > 0 && y.target === "roster" && y.at === x.at && y.student_id === x.student_id)), "같은 저장이 두 번 보이지 않음");
  // 넘기기: 7개씩 끝까지 = 한 번에 100개
  const keys: string[] = [];
  let next: J | null = null;
  do {
    const p: J = ok200(await W("owner", "classLog", { course_id: I.course, limit: 7, ...(next ? { before: next } : {}) }));
    keys.push(...p.rows.map((x: J) => x.key));
    next = p.next;
  } while (next);
  eq(keys, all.rows.map((x: J) => x.key), "넘겨 읽어도 겹침·빠짐 없음");
  // 영역별: 수업만 열람(cv) → 성적·평가 기록은 안 보임 / 성적만 열람(swv) → 시간표·반편성 안 보임
  const cvr = ok200(await W("cv", "classLog", { course_id: I.course, limit: 100 })).rows;
  ok(cvr.length && cvr.every((x: J) => ["roster", "curr", "week", "session", "session_cell", "slot", "slot_cell", "course", "term", "subject", "class"].includes(x.target)));
  eq(code(await W("cv", "classLog", { course_id: I.course, screen: "input" })), [403, "forbidden"]);
  const swr = ok200(await W("swv", "classLog", { term_id: I.term, limit: 100 })).rows;
  ok(swr.length && swr.every((x: J) => ["record", "rules", "mock_max", "cut", "hope", "report"].includes(x.target)));
  eq(code(await W("swv", "classLog", { course_id: I.course, screen: "roster" })), [403, "forbidden"]);
  // 닫힌 영역: 성적 영역을 닫으면 관리자에게도 성적 기록이 안 보임(원장은 닫힌 영역도 쓰는 다른 동작과 같음)
  await ready("scores_weekly", false);
  ok(ok200(await W("adm", "classLog", { course_id: I.course, limit: 100 })).rows.every((x: J) => !["record", "rules", "cut"].includes(x.target)));
  eq(code(await W("swv", "classLog", { course_id: I.course }))[0], 403);
  await ready("scores_weekly", true);
  eq(code(await call({ action: "classLog", token: T.owner, ws: "yonsei", course_id: I.course }))[0], 403, "다른 작업공간");
  // 거르기: 회차·반 / 학생 / 화면
  const cell = ok200(await W("v", "classLog", { term_id: I.term, screen: "input", session_id: I.s2, class_id: I.A, limit: 100 })).rows;
  ok(cell.length && cell.every((x: J) => x.target === "record" && x.session_id === I.s2 && x.class_id === I.A));
  ok(cell.every((x: J) => x.can_undo === false), "열람은 되돌리기 없음");
  const stu = ok200(await W("owner", "classLog", { course_id: I.course, screen: "student", student_id: I.가상라, limit: 100 })).rows;
  ok(stu.length && stu.every((x: J) => x.student_id === I.가상라));
  ok(ok200(await W("owner", "classLog", { course_id: I.course, screen: "timetable" })).rows.every((x: J) => x.can_undo === false), "시간표는 보기만");
  // can_undo: 담당 강사 t1 은 A반 성적 중 최신 기록만, B반은 false
  const t1r = ok200(await W("t1", "classLog", { term_id: I.term, screen: "input", limit: 100 })).rows;
  ok(t1r.some((x: J) => x.can_undo) && t1r.filter((x: J) => x.class_id === I.B).every((x: J) => !x.can_undo));
  const later = t1r.filter((x: J) => x.class_id === I.A && t1r.some((y: J) => y.id > x.id && y.class_id === I.A && y.student_id === x.student_id && y.field === x.field && y.session_id === x.session_id));
  ok(later.length && later.every((x: J) => !x.can_undo), "더 나중 기록이 있으면 can_undo false");
  // 잘못된 입력
  eq(code(await W("owner", "classLog", { course_id: I.course, limit: 101 }))[0], 400);
  eq(code(await W("owner", "classLog", { course_id: I.course, screen: "zzz" }))[0], 400);
  eq(code(await W("owner", "classLog", { course_id: I.course, student_id: "abc" }))[0], 400);
  for (const x of BAD_NUMS) {
    eq(code(await W("owner", "classLog", { course_id: x }))[0], 400, `course_id=${JSON.stringify(x)}`);
    eq(code(await W("owner", "classLog", { course_id: I.course, session_id: x }))[0], 400, `session_id=${JSON.stringify(x)}`);
    eq(code(await W("owner", "classLog", { course_id: I.course, limit: x }))[0], 400, `limit=${JSON.stringify(x)}`);
  }
  // 0건
  const wk = ok200(await W("owner", "classLog", { course_id: I.course, session_id: 99999999 }));
  eq([wk.rows, wk.next], [[], null]);
}});

Deno.test({ name: "0020 뒤 지금 화면의 응답 모양 그대로: recordSave · rosterSave(줄) · currSave(줄) · sessionSave · rulesSave", ...opts, fn: async () => {
  eq(Object.keys(ok200(await W("t1", "recordSave", { session_id: I.s1, class_id: I.A, student_id: I.가상나, field: "test", value: 10 }))).sort(), ["ok", "value", "ver"]);
  const r = ok200(await W("owner", "rosterList", { course_id: I.course })).rows.find((x: J) => x.student_id === I.가상나);
  eq(Object.keys(ok200(await W("owner", "rosterSave", { course_id: I.course, student_id: I.가상나, ver: r.ver, class_id: r.class_id, scores: r.scores, note: "줄 저장" }))).sort(), ["ok", "scores", "ver"]);
  const wk = ok200(await W("owner", "weekSave", { term_id: I.term, category: "과학" })).weeks.find((w: J) => w.category === "과학");
  eq(ok200(await W("owner", "currSave", { week_id: wk.id, subject_id: I.phy, class_id: I.B, content: "역학", ver: 0 })), { ok: true, ver: 1 });
  const s = await sess(I.s1);
  const d = ok200(await W("owner", "sessionSave", { term_id: I.term, id: s.id, ver: s.ver, on_date: s.on_date, start_t: s.start_t, end_t: s.end_t, week_label: s.week_label, cells: s.cells }));
  ok("sessions" in d && "renamed" in d);
}});

Deno.test({ name: "첫 화면 '이어서 하기': 실전특강 성적 칸 하나 입력(recordSave)도 '성적 입력'으로 잡힘 · 성적 영역을 닫으면 빠짐 · 0020 전 서버도 멈추지 않음", ...opts, fn: async () => {
  ok200(await W("t2", "recordSave", { session_id: I.s1, class_id: I.B, student_id: I.가상다, field: "hw", value: "B" }));
  const home = async (u: string) => ok200(await call({ action: "homeData", token: T[u], ws: "weiz" })).recent as J[];
  const r = (await home("t2"))[0];
  eq([r.did, r.go.menu, r.go.params?.session_id, r.go.params?.class_id], ["성적 입력", "class", I.s1, I.B], JSON.stringify(r));
  ok(r.what.includes("B반"));
  await ready("scores_weekly", false);
  ok((await home("t2")).every((x) => x.did !== "성적 입력"), "닫힌 영역은 빠짐");
  await ready("scores_weekly", true);
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
