// 서버 바탕 5(새 [실전특강] 메뉴 화면용) 서버 시험 — rosterSave(칸 길) · slotCellSave · sessionCellSave · setupCell ·
//   mockMaxSave·cutSave·hopeSave·reportTextSave 의 from · rulesSave 의 from · weeklyStatus 더한 칸 · 바뀐 내역(0020 class.change_log) 남기기 · classLog · classUndo.
// 동작마다: 권한 조합(원장·실전특강 관리·담당 강사·강사 연결 없는 편집·열람·한쪽 영역만) · 남의 칸 · 다른 작업공간 · 닫힌 영역 · 동시 수정(나란히 보낸 요청) ·
//   0건 · 잘못된 입력(번호 인자에 참·거짓·배열·소수·글자) · 계산을 지키는 세 가지 거절.
// 처음 묶음은 0020 이 없는 DB(표를 지운 상태)에서 지금 화면 동작이 그대로인지 보고, 0020 을 두 번 넣은 뒤 나머지를 본다. 가상 자료만.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { race, same, watch } from "./race.ts";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { asReport } from "./as_report.ts";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

import { testPort } from "../local/ports.mjs";
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8104);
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
  eq((await sql`select count(*)::int as n from pg_indexes where schemaname = 'class' and tablename = 'change_log'`)[0].n, 9, "빈 DB 두 번: 색인 여덟 + 기본 키");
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

Deno.test({ name: "0020 표: RLS·정책 whub_app_all 하나·공개 키 권한 0·번호표 권한·외래 키는 작업공간 하나뿐(딸려 지워지지 않음)·색인 여덟", ...opts, fn: async () => {
  eq((await sql`select relrowsecurity from pg_class where oid = 'class.change_log'::regclass`)[0].relrowsecurity, true);
  eq((await sql`select policyname from pg_policies where schemaname = 'class' and tablename = 'change_log'`).map((r) => r.policyname), ["whub_app_all"]);
  eq((await sql`select count(*)::int as n from information_schema.role_table_grants where table_schema = 'class' and table_name = 'change_log' and grantee in ('anon', 'authenticated')`)[0].n, 0);
  eq((await sql`select has_sequence_privilege('whub_app', 'class.change_log_id_seq', 'usage') as u`)[0].u, true);
  eq((await sql`select confrelid::regclass::text as t from pg_constraint where conrelid = 'class.change_log'::regclass and contype = 'f'`).map((r) => r.t), ["core.workspaces"]);
  eq((await sql`select indexname from pg_indexes where schemaname = 'class' and tablename = 'change_log' and indexname <> 'change_log_pkey' order by 1`).map((r) => r.indexname),
    ["change_log_cell_idx", "change_log_course_idx", "change_log_email_idx", "change_log_rec_later_idx", "change_log_ref_idx", "change_log_ros_later_idx", "change_log_student_idx", "change_log_term_idx"]);
}});

Deno.test({ name: "S1 반편성 칸 저장: 칸 이름 + from · 이미 그 값 · 충돌(200 conflict) · 같은 학생 다른 칸은 서로 안 막음 · 옛 ver 길 그대로 · 담당 강사는 맡은 반만 · 권한", ...opts, fn: async () => {
  const base = { course_id: I.course, student_id: I.가상나 };
  let j = ok200(await W("ed", "rosterSave", { ...base, field: "alg", value: 31, from: null }));
  eq([j.value, j.scores.alg, j.scores.total], [31, 31, 31]);
  eq(ok200(await W("ed", "rosterSave", { ...base, field: "alg", value: 31, from: 5 })).conflict, undefined, "이미 그 값이면 from 이 달라도 성공");
  j = ok200(await W("ed", "rosterSave", { ...base, field: "alg", value: 40, from: 10 }));
  eq([j.conflict, j.value], [true, 31], "그사이 바뀜 → 쓰지 않고 지금 값");
  // 나란히: 같은 칸 두 요청(같은 from) → 하나 저장, 하나 충돌 / 다른 칸 두 요청 → 둘 다 저장(줄 ver 를 보지 않음)
  await race(["rosterSave"], { ok: 2, calls: [() => W("ed", "rosterSave", { ...base, field: "geo", value: 7, from: null }), () => W("adm", "rosterSave", { ...base, field: "geo", value: 8, from: null })],
    check: ([a, b]) => eq([a.json.conflict === true, b.json.conflict === true].sort(), [false, true]) });
  await race(["rosterSave"], { ok: 2, calls: [() => W("ed", "rosterSave", { ...base, field: "com", value: 3, from: null }), () => W("adm", "rosterSave", { ...base, field: "note", value: "동시 메모", from: "" })],
    check: ([a, b]) => eq([a.json.conflict, b.json.conflict], [undefined, undefined]) });
  const row = ok200(await W("owner", "rosterList", { course_id: I.course })).rows.find((x: J) => x.student_id === I.가상나);
  eq([row.scores.com, row.note], [3, "동시 메모"]);
  // 옛 길(줄 + ver): 응답 모양 그대로, 옛 ver 는 409
  eq(Object.keys(ok200(await W("owner", "rosterSave", { ...base, ver: row.ver, class_id: I.A, scores: row.scores, note: row.note }))).sort(), ["ok", "scores", "ver"]);
  eq(code(await W("owner", "rosterSave", { ...base, ver: row.ver, class_id: I.A })), [409, "conflict"]);
  // 담당 강사 t1(A반 대수 담당): A반 학생은 고침, B반 학생·B반으로 옮기기는 403 not_mine. 강사 연결 없는 편집(ed)은 전과 같이 모두
  ok200(await W("t1", "rosterSave", { ...base, field: "note", value: "강사 메모", from: "동시 메모" }));
  eq(code(await W("t1", "rosterSave", { course_id: I.course, student_id: I.가상다, field: "note", value: "x", from: "" })), [403, "not_mine"]);
  eq(code(await W("t1", "rosterSave", { ...base, field: "class_id", value: null, from: I.A })), [403, "not_mine"], "맡은 반 학생을 미배정으로");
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
  eq(Object.keys(j).sort(), ["cell", "ok", "prev_ver", "ver"], "학기 전체를 다시 보내지 않음");
  eq([j.cell.note, j.cell.subject_id, j.cell.staff_id, j.ver], ["보강", I.alg, I.S1, s0.ver + 1]);
  eq(ok200(await W("ed", "sessionCellSave", { term_id: I.term, session_id: I.s2, class_id: I.A, field: "note", value: "다른", from: "옛" })).conflict, true);
  j = ok200(await W("ed", "sessionCellSave", { term_id: I.term, session_id: I.s2, class_id: I.A, field: "subject_id", value: I.phy, from: I.alg }));
  eq(j.cell.subject_id, I.phy);
  ok200(await W("ed", "sessionCellSave", { term_id: I.term, session_id: I.s2, class_id: I.A, field: "subject_id", value: I.alg, from: I.phy }));
  const s1 = await sess(I.s2);
  eq([s1.mock, s1.on_date, s1.start_t, s1.week_label, s1.kind], [s0.mock, s0.on_date, s0.start_t, s0.week_label, s0.kind], "칸 저장은 회차 줄을 바꾸지 않음");
  eq(code(await W("owner", "sessionSave", { term_id: I.term, id: I.s2, ver: s0.ver, on_date: s0.on_date, mock: true, cells: s0.cells })), [409, "conflict"], "칸 저장 뒤 옛 줄 저장은 덮지 않고 멈춤");
  // 나란히 같은 칸 → 하나만
  await race(["sessionCellSave"], { ok: 2, calls: [1, 2].map((n) => () => W("ed", "sessionCellSave", { term_id: I.term, session_id: I.s2, class_id: I.B, field: "note", value: `동시${n}`, from: "" })),
    check: ([a, b]) => eq([a.json.conflict === true, b.json.conflict === true].sort(), [false, true]) });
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
  eq(Object.keys(j).sort(), ["cell", "ok", "prev_ver", "ver"]);
  eq(j.ver, j.prev_ver + 1, "내 저장이 하나 올림");
  j = ok200(await W("ed", "slotCellSave", { term_id: I.term, slot_id: I.slot, class_id: I.B, field: "note", value: "틀 메모", from: "옛 값" }));
  eq(j.ver, j.prev_ver, "이미 그 값이면 안 올림");
  // 줄 고치기: cells 를 안 보내면 반 칸은 그대로(성적 있는 칸이 있어도 됨), 휴강으로 바꾸기는 지금처럼 막힘
  const slotNow = async () => ok200(await W("ed", "classTerm", { term_id: I.term })).slots.find((x: J) => x.id === I.slot);
  const sl0 = await slotNow();
  ok200(await W("ed", "slotSave", { term_id: I.term, id: I.slot, ver: sl0.ver, weekday: sl0.weekday, start_t: sl0.start_t, end_t: sl0.end_t }));
  eq((await slotNow()).cells, sl0.cells, "시간대: 반 칸 그대로");
  const { cells: c0, ...r0 } = await sess(I.s1);
  ok200(await W("ed", "sessionSave", { term_id: I.term, ...r0 }));
  eq((await sess(I.s1)).cells, c0, "회차: 반 칸 그대로");
  eq((await W("ed", "sessionSave", { term_id: I.term, ...r0, ver: r0.ver + 1, kind: "holiday" })).status, 400, "성적 있는 회차는 휴강으로 못 바꿈");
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
  // 정원 · 석차 묶음(묶음 라 12-25): 저장 · 비우기 · 충돌 · 범위 밖
  eq(ok200(await W("adm", "setupCell", { kind: "class", id: I.A, field: "cap", value: 12, from: 20 })).row.cap, 12);
  eq(ok200(await W("adm", "setupCell", { kind: "class", id: I.A, field: "cap", value: 13, from: 20 })).conflict, true);
  eq(ok200(await W("adm", "setupCell", { kind: "class", id: I.A, field: "cap", value: null, from: 12 })).row.cap, null);
  for (const value of [0, -1, 201, 1.5, "글자"]) eq(code(await W("adm", "setupCell", { kind: "class", id: I.A, field: "cap", value }))[0], 400, `cap=${value}`);
  eq(ok200(await W("adm", "setupCell", { kind: "class", id: I.A, field: "rank_grp", value: " 가묶음 ", from: "" })).row.rank_grp, "가묶음");
  eq(ok200(await W("adm", "setupCell", { kind: "class", id: I.A, field: "rank_grp", value: "", from: "가묶음" })).row.rank_grp, "");
  eq(code(await W("adm", "setupCell", { kind: "class", id: I.A, field: "rank_grp", value: "가".repeat(21) }))[0], 400);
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
  // 학기 기간이 뒤바뀌면 막음(칸 하나 · 새 학기). 하루짜리는 됨
  eq(code(await W("adm", "setupCell", { kind: "term", id: I.term, field: "starts_on", value: "2025-09-01" })), [400, "bad_order"], "시작일이 끝나는 날보다 늦음");
  eq(code(await W("adm", "setupCell", { kind: "term", id: I.term, field: "ends_on", value: "2025-02-28" })), [400, "bad_order"], "끝나는 날이 시작일보다 이름");
  eq(code(await W("owner", "classSetup", { kind: "term", course_id: I.course, name: "가상 뒤바뀐 학기", starts_on: "2027-05-02", ends_on: "2027-05-01" })), [400, "bad_order"]);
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
  eq(code(await W("adm", "cutSave", { ...ct, value: 150 })), [400, "bad_request"], "이은 모의고사 회차(class.term_mocks)가 없으면 커트라인을 쓰지 않음");
  const [{ id: aid }] = await sql`insert into assess.assessments (workspace_id, kind, school_year, round, title, date) values ('weiz', 'mock', 2093, 1, '가상 모의', '2025-03-15') returning id::int as id`;
  ok200(await W("adm", "termMockSave", { term_id: I.term, assessment_id: aid }));
  eq(Object.keys(ok200(await W("adm", "cutSave", { ...ct, value: 150 }))).sort(), ["cut", "ok"]);
  eq(ok200(await W("adm", "cutSave", { ...ct, value: 160, from: 140 })), { ok: true, conflict: true, value: 150, cut: { 1: { 0: 150 } } });
  eq(ok200(await W("adm", "cutSave", { ...ct, value: 160, from: 150 })).value, 160);
  await race(["cutSave"], { ok: 2, calls: [() => W("adm", "cutSave", { ...ct, grp: 1, value: 120, from: null }), () => W("owner", "cutSave", { ...ct, grp: 1, value: 125, from: null })],
    check: ([a, b]) => eq([a.json.conflict === true, b.json.conflict === true].sort(), [false, true], "같은 커트라인 칸 동시 저장은 하나만") });
  // 회차 번호 = 시험 회차 번호(고정). 이 학기에 없는 번호는 400 · 쓰지 않음. 예전 week_from 은 보내도 무시
  const wrong = await W("adm", "cutSave", { ...ct, round: 2, value: 170, from: null });
  eq([wrong.status, wrong.json.code, String(wrong.json.error).includes("회차가 아닙니다")], [400, "bad_request", true], "없는 회차 번호로는 쓰지 않음");
  eq(ok200(await W("adm", "cutSave", { ...ct, value: 165, from: 160, week_from: "2000-01-01" })).value, 165, "week_from 은 무시");
  eq(ok200(await W("adm", "cutSave", { ...ct, value: 160, from: 165 })).value, 160);
  // 지망: t1 은 A반 학생만
  const hp = { term_id: I.term, student_id: I.가상가, field: "hope1" };
  eq(ok200(await W("t1", "hopeSave", { ...hp, value: "서울과학고", from: "" })), { ok: true, value: "서울과학고" });
  eq(ok200(await W("t1", "hopeSave", { ...hp, value: "경기과학고", from: "" })), { ok: true, conflict: true, value: "서울과학고" });
  eq(code(await W("t1", "hopeSave", { term_id: I.term, student_id: I.가상다, field: "hope1", value: "서울과학고", from: "" })), [403, "not_mine"]);
  eq(code(await W("t1", "hopeSave", { term_id: I.term, student_id: I.가상다, field: "hope2", value: "" })), [403, "not_mine"], "from 이 없어도 맡은 반 학생만");
  eq(code(await W("v", "hopeSave", { ...hp, value: "", from: "서울과학고" })), [403, "forbidden"]);
  // 총평
  const rp = { term_id: I.term, student_id: I.가상가, k: 1 };
  eq(ok200(await asReport(sql, I.term, [1], () => W("t1", "reportTextSave", { ...rp, body: "고친 총평", from: "" }))), { ok: true, saved: true, body: "고친 총평" });
  eq(ok200(await asReport(sql, I.term, [1], () => W("t1", "reportTextSave", { ...rp, body: "다시", from: "" }))), { ok: true, conflict: true, body: "고친 총평", saved: true });
  eq(code(await W("t1", "reportTextSave", { term_id: I.term, student_id: I.가상다, k: 1, body: "x", from: "" })), [403, "not_mine"]);
  // 실행 계획도 총평과 같은 확인: 맡은 반 학생만(총괄 결정 12-28)
  const pl = { term_id: I.term, k: 1, line: 1, field: "title", value: "가상 계획", from: "" };
  eq(ok200(await asReport(sql, I.term, [1], () => W("t1", "reportPlanSave", { ...pl, student_id: I.가상가 }))).value, "가상 계획");
  eq(code(await W("t1", "reportPlanSave", { ...pl, student_id: I.가상다 })), [403, "not_mine"]);
  eq(ok200(await asReport(sql, I.term, [1], () => W("ed", "reportPlanSave", { ...pl, student_id: I.가상다 }))).value, "가상 계획", "강사 연결 없는 편집은 전과 같음");
  // 글자 한도를 넘으면 뒤를 말없이 자르지 않고 거절(틀79~81 · 86): 새 줄이 생기지 않음
  const wk = async () => (ok200(await W("ed", "classTerm", { term_id: I.term })).weeks as J[]).length, w0 = await wk();
  for (const [a, x, say] of [["weekSave", { category: "수학", label: "가".repeat(31) }, "주차 이름은 30자까지"], ["weekAdd", { label: "가".repeat(31) }, "주차 이름은 30자까지"],
    ["followupSave", { student_id: I.가상가, on_date: "2026-03-05", kind: "학생 상담", body: "가".repeat(501) }, "내용은 500자까지"]] as [string, J, string][]) {
    const r = await W("ed", a, { term_id: I.term, ...x });
    eq([r.status, String(r.json?.error ?? JSON.stringify(r)).includes(say)], [400, true], a);
  }
  eq(await wk(), w0, "주차가 늘지 않음");
  // 과목 · 반 이름은 30자(DB 칸 한도): 만들 때도 몇 자까지인지 알림(전에는 31~60자가 서버 오류로 끝남)
  for (const kind of ["subject", "class"]) {
    const r = await W("adm", "classSetup", { kind, course_id: I.course, name: "가".repeat(31), category: "수학" });
    eq([r.status, String(r.json.error).includes("이름은 30자까지")], [400, true], `${kind} 이름 31자`);
  }
  eq(ok200(await asReport(sql, I.term, [1], () => W("ed", "reportTextSave", { term_id: I.term, student_id: I.가상다, k: 1, body: "편집 총평" }))), { ok: true, saved: true });
  // 평가 기준 묶음
  const cur = ok200(await W("adm", "rulesGet", { course_id: I.course })).rules;
  const body = { course_id: I.course, weights: { ...cur.weights, test: 30, mock: 40 }, hw_scale: cur.hw_scale, note_penalty: cur.note_penalty, alert: cur.alert, mock_default: cur.mock_default, cat_weights: cur.cat_weights };
  eq(ok200(await W("adm", "rulesSave", { ...body, from: cur })).rules.weights.test, 30);
  eq(code(await W("adm", "rulesSave", { ...body, weights: { ...body.weights, test: 25, mock: 45 }, from: cur })), [409, "conflict"], "연 뒤에 바뀐 기준");
  eq(ok200(await W("adm", "rulesSave", { ...body, weights: { ...body.weights, test: 25, mock: 45 } })).rules.weights.test, 25, "from 없으면 전과 같이 저장(합 100)");
  // 바뀐 내역 종류
  const t = (await logs()).map((x) => x.target);
  for (const x of ["mock_max", "cut", "hope", "report", "rules"]) ok(t.includes(x), x);
  const rl = (await logs()).filter((x) => x.target === "rules").at(-1)!;
  eq([rl.before.weights.test, rl.after.weights.test], [30, 25]);
  // 셈 방식 셋 · 복습 차수(총괄 결정 12-19): 기본값 = 구성 정리 방식(항목 186), 보내지 않으면 그대로, 틀린 값은 400
  const md = (r: J) => [r.mock_mode, r.act_mode, r.test_mode, r.review_n];
  const r0 = ok200(await W("adm", "rulesGet", { course_id: I.course })).rules;
  eq(md(r0).slice(0, 3), ["subject", "count", "week"], "기본값 = 구성 정리 방식(항목 186)");
  const m1 = ok200(await W("adm", "rulesSave", { ...body, weights: { ...body.weights, test: 25, mock: 45 }, mock_mode: "subject", act_mode: "count", test_mode: "week", review_n: 6 })).rules;
  eq(md(m1), ["subject", "count", "week", 6]);
  eq(md(ok200(await W("adm", "rulesSave", { ...body, weights: { ...body.weights, test: 25, mock: 45 }, from: m1 })).rules), ["subject", "count", "week", 6], "옛 화면처럼 셈 방식을 안 보내면 그대로");
  for (const [k, v] of [["mock_mode", "x"], ["act_mode", "avg"], ["test_mode", 3], ["review_n", 0], ["review_n", 21], ["review_n", 2.5]] as const) {
    eq(code(await W("adm", "rulesSave", { ...body, weights: { ...body.weights, test: 25, mock: 45 }, [k]: v }))[0], 400, `${k}=${v}`);
  }
  // 틀린 칸 알림의 이름 = 화면 칸 이름(셈 방식에 따라)
  const why = async (k: "act" | "test", act_mode: string, test_mode: string) => (await W("adm", "rulesSave", { ...body, weights: { ...body.weights, [k]: -1 }, act_mode, test_mode })).json.error;
  eq([await why("act", "grade", "review"), await why("test", "grade", "review"), await why("act", "count", "week"), await why("test", "count", "week")],
    ["수업 참여 점수", "복습 테스트", "발표 점수", "위클리테스트"].map((n) => `항목 가중치 ${n} 칸은 0~100 사이 수로 넣어 주세요.`));
  ok200(await W("adm", "rulesSave", { ...body, weights: { ...body.weights, test: 25, mock: 45 }, mock_mode: "avg", act_mode: "grade", test_mode: "review", review_n: r0.review_n }));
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
  await race(["classUndo"], { statuses: [200, 409], calls: [() => W("t1", "classUndo", { log_id: lp.id }), () => W("ed", "classUndo", { log_id: lp.id })],
    check: ([a, b]) => eq([a.json.code ?? b.json.code], ["not_latest"]) });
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
  // 한 번에 저장한 여러 줄(같은 시각, 밀리초 아래 자리까지 있음)이 쪽 경계에 걸려도 빠지지 않음
  const bulk = (await sql`insert into class.change_log (at, workspace_id, email, course_id, target, kind, label)
    select '2020-01-02 03:04:05.123456+00'::timestamptz, workspace_id, email, course_id, 'week', 'edit', '가상 한꺼번에' from class.change_log, generate_series(1, 9)
    where id = (select max(id) from class.change_log where course_id = ${I.course}) returning id::int as id`).map((x) => x.id as number).sort((x, y) => y - x);
  try {
    const got: number[] = [];
    next = { at: "2020-01-03 00:00:00+00", id: 1 };
    do {
      const p: J = ok200(await W("owner", "classLog", { course_id: I.course, limit: 4, before: next }));
      got.push(...p.rows.filter((x: J) => bulk.includes(x.id)).map((x: J) => x.id));
      next = p.next;
    } while (next);
    eq(got, bulk, "한 번에 저장한 9줄을 4줄씩 넘겨 읽음");
  } finally { await sql`delete from class.change_log where id = any(${bulk}::bigint[])`; }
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

Deno.test({ name: "첫 화면 '이어서 하기': 실전특강 성적 칸 하나 입력(recordSave)도 '주간 기록 입력'으로 잡힘 · 성적 영역을 닫으면 빠짐 · 0020 전 서버도 멈추지 않음 · 낮음-1(붙여넣기 표시·지운 칸 31건)", ...opts, fn: async () => {
  ok200(await W("t2", "recordSave", { session_id: I.s1, class_id: I.B, student_id: I.가상다, field: "hw", value: "B" }));
  const home = async (u: string) => ok200(await call({ action: "homeData", token: T[u], ws: "weiz" })).recent as J[];
  const r = (await home("t2"))[0];
  eq([r.did, r.go.menu, r.go.params?.session_id, r.go.params?.class_id], ["주간 기록 입력", "class", I.s1, I.B], JSON.stringify(r));
  ok(r.what.includes("B반"));
  // 낮음-1a: 붙여넣기 직후 표시가 '주간 기록 붙여넣기' 그대로(paste 기록이 '주간 기록 입력' 후보로 덮지 않음)
  ok200(await W("t2", "recordsPaste", { session_id: I.s1, class_id: I.B, field: "test", rows: [{ student_id: I.가상다, value: 88 }] }));
  const rp = (await home("t2"))[0];
  eq([rp.did, rp.go.params?.session_id, rp.go.params?.class_id], ["주간 기록 붙여넣기", I.s1, I.B], JSON.stringify(rp));
  // 낮음-1b: 지운(없는) 칸의 기록 31건이 있어도 30건 한도를 먹어 살아 있는 칸을 밀어내지 않음
  await sql`insert into class.change_log (workspace_id, course_id, term_id, target, session_id, class_id, student_id, field, kind, before, after, label, email, at)
            select 'weiz', ${I.course}, ${I.term}, 'record', 990000 + g, ${I.B}, ${I.가상다}, 'test', 'edit', 'null'::jsonb, '50'::jsonb, '지운칸', 'b5t2@test.kr', now() + (g * interval '1 second')
            from generate_series(1, 31) as g`;
  const r2 = await home("t2");
  ok(r2.some((x) => x.go.params?.session_id === I.s1 && x.go.params?.class_id === I.B), "지운 칸 31건 뒤의 살아 있는 칸이 보임");
  await sql`delete from class.change_log where session_id >= 990000`;
  await ready("scores_weekly", false);
  ok((await home("t2")).every((x) => x.did !== "주간 기록 입력"), "닫힌 영역은 빠짐");
  await ready("scores_weekly", true);
}});

Deno.test({ name: "검수 높음-1: recordSave(from 있음/없음)·recordsPaste 담당 강사 범위(자기 칸 200 · 남의 칸·강사 미지정 칸 403 not_mine · 강사 미연결 편집·관리·원장 200)", ...opts, fn: async () => {
  // 강사가 정해지지 않은 칸이 있는 회차 하나 추가
  const d = ok200(await W("owner", "sessionSave", { term_id: I.term, on_date: "2025-03-22", start_t: "18:30", end_t: "21:30", week_label: "3주차",
    cells: [{ class_id: I.A, subject_id: I.alg, staff_id: null }, { class_id: I.B, subject_id: I.phy, staff_id: I.S2 }] }));
  const s3 = d.sessions.find((s: J) => s.on_date === "2025-03-22");
  // 남의 칸(t1 → B반): recordSave(from 없음/있음) · recordsPaste 모두 403 not_mine
  const r1 = await W("t1", "recordSave", { session_id: I.s1, class_id: I.B, student_id: I.가상다, field: "test", value: 77 });
  eq(code(r1), [403, "not_mine"]);
  ok(String(r1.json.error).includes("담당"), "쉬운 말 안내 글");
  eq(code(await W("t1", "recordSave", { session_id: I.s1, class_id: I.B, student_id: I.가상다, field: "test", value: 77, from: null })), [403, "not_mine"]);
  eq(code(await W("t1", "recordsPaste", { session_id: I.s1, class_id: I.B, field: "hw", rows: [{ student_id: I.가상다, value: "A" }] })), [403, "not_mine"]);
  // 강사가 정해지지 않은 칸(s3 A반): 담당 강사 t1 은 sessionCellSave 와 똑같이 403 not_mine
  eq(code(await W("t1", "recordSave", { session_id: s3.id, class_id: I.A, student_id: I.가상가, field: "test", value: 55 })), [403, "not_mine"]);
  eq(code(await W("t1", "recordsPaste", { session_id: s3.id, class_id: I.A, field: "hw", rows: [{ student_id: I.가상가, value: "A" }] })), [403, "not_mine"]);
  // 강사 연결 없는 편집(ed) · 관리(adm) · 원장(owner)은 남의 칸·강사 미지정 칸 모두 200
  ok200(await W("ed", "recordSave", { session_id: s3.id, class_id: I.A, student_id: I.가상가, field: "test", value: 55, from: null }));
  ok200(await W("adm", "recordSave", { session_id: I.s1, class_id: I.B, student_id: I.가상다, field: "act", value: 1 }));
  ok200(await W("owner", "recordsPaste", { session_id: I.s1, class_id: I.B, field: "act", rows: [{ student_id: I.가상다, value: 2 }] }));
  // 자기 칸(t1 → s1 A반): recordSave(from 없음/있음) · recordsPaste 모두 200
  ok200(await W("t1", "recordSave", { session_id: I.s1, class_id: I.A, student_id: I.가상가, field: "act", value: 1 }));
  ok200(await W("t1", "recordSave", { session_id: I.s1, class_id: I.A, student_id: I.가상가, field: "act", value: 2, from: 1 }));
  ok200(await W("t1", "recordsPaste", { session_id: I.s1, class_id: I.A, field: "act", rows: [{ student_id: I.가상가, value: 3 }] }));
}});

Deno.test({ name: "검수 중간-2: can_undo 와 classUndo 일치(6가지 경로 — 만점 줄임 · 평가 회차 해제 · 회차 칸 삭제 뒤 · 담당 강사 타 반 복귀 · 숨긴 반 복귀 · 다학기 강사 범위)", ...opts, fn: async () => {
  const canOf = async (u: string, logId: number, q: J = { course_id: I.course, limit: 100 }) => {
    const r = ok200(await W(u, "classLog", q)).rows.find((x: J) => x.id === logId);
    ok(r, `log ${logId} 가 목록에 있어야 함`);
    return r.can_undo as boolean;
  };
  // 1) 만점 줄임(record.mock): 90 -> 40 저장 뒤 만점 100 -> 60 축소 → can_undo false, classUndo 400
  const sM = ok200(await W("owner", "sessionSave", { term_id: I.term, on_date: "2025-03-29", start_t: "18:30", end_t: "21:30", week_label: "4주차", mock: true,
    cells: [{ class_id: I.A, subject_id: I.alg, staff_id: I.S1 }] })).sessions.find((s: J) => s.on_date === "2025-03-29");
  ok200(await W("adm", "mockMaxSave", { term_id: I.term, session_id: sM.id, subject_id: I.alg, max_score: 100 }));
  ok200(await W("t1", "recordSave", { session_id: sM.id, class_id: I.A, student_id: I.가상가, field: "mock", value: 90 }));
  ok200(await W("t1", "recordSave", { session_id: sM.id, class_id: I.A, student_id: I.가상가, field: "mock", value: 40 }));
  const lm1 = (await lastLog("record", "mock")).id;
  eq(await canOf("t1", lm1, { term_id: I.term, screen: "input", session_id: sM.id, class_id: I.A }), true);
  ok200(await W("adm", "mockMaxSave", { term_id: I.term, session_id: sM.id, subject_id: I.alg, max_score: 60 }));
  eq(await canOf("t1", lm1, { term_id: I.term, screen: "input", session_id: sM.id, class_id: I.A }), false, "만점 축소 뒤 can_undo false");
  eq(code(await W("t1", "classUndo", { log_id: lm1 }))[0], 400);

  // 2) 평가 회차 해제(record.mock): 40 -> null 뒤 sessionSave(mock: false) → can_undo false, classUndo 400
  ok200(await W("t1", "recordSave", { session_id: sM.id, class_id: I.A, student_id: I.가상가, field: "mock", value: null }));
  const lm2 = (await lastLog("record", "mock")).id;
  const sMnow = await sess(sM.id);
  ok200(await W("owner", "sessionSave", { term_id: I.term, id: sM.id, ver: sMnow.ver, on_date: sMnow.on_date, start_t: sMnow.start_t, end_t: sMnow.end_t, week_label: sMnow.week_label, mock: false, cells: sMnow.cells }));
  eq(await canOf("t1", lm2, { term_id: I.term, screen: "input", session_id: sM.id, class_id: I.A }), false, "평가 회차 해제 뒤 can_undo false");
  eq(code(await W("t1", "classUndo", { log_id: lm2 }))[0], 400);

  // 3) 회차 칸 삭제 뒤(record row_new undo 후 sessionCellSave remove: true) → can_undo false, classUndo 404
  const sD = ok200(await W("owner", "sessionSave", { term_id: I.term, on_date: "2025-04-05", start_t: "18:30", end_t: "21:30", week_label: "5주차",
    cells: [{ class_id: I.A, subject_id: I.alg, staff_id: I.S1 }] })).sessions.find((s: J) => s.on_date === "2025-04-05");
  ok200(await W("t1", "recordSave", { session_id: sD.id, class_id: I.A, student_id: I.가상가, field: "att", value: "결석" }));
  const ld1 = (await lastLog("record", "att")).id;
  const u1 = ok200(await W("t1", "classUndo", { log_id: ld1 }));
  ok200(await W("ed", "sessionCellSave", { term_id: I.term, session_id: sD.id, class_id: I.A, remove: true }));
  eq(await canOf("t1", u1.log_id, { term_id: I.term, screen: "input", session_id: sD.id, class_id: I.A }), false, "회차 칸 삭제 뒤 can_undo false");
  eq(code(await W("t1", "classUndo", { log_id: u1.log_id })), [404, "not_found"]);

  // 4) 담당 강사의 타 반 복귀(roster.class_id) + 5) 숨긴 반 복귀(roster.class_id)
  ok200(await W("owner", "classSetup", { kind: "class", course_id: I.course, name: "C반" }));
  const C = ok200(await W("owner", "classMeta")).classes.find((c: J) => c.name === "C반").id;
  const sC = ok200(await W("owner", "studentSave", { name: "가상씨" })).id;
  ok200(await W("owner", "rosterAdd", { course_id: I.course, student_ids: [sC] }));
  ok200(await W("adm", "rosterSave", { course_id: I.course, student_id: sC, field: "class_id", value: C, from: null }));
  ok200(await W("adm", "rosterSave", { course_id: I.course, student_id: sC, field: "class_id", value: I.A, from: C }));
  const lr1 = (await lastLog("roster", "class_id")).id;
  eq(await canOf("t1", lr1, { course_id: I.course, screen: "roster" }), true, "t1 의 반 학생을 맡지 않은 C반으로 되돌리기 → 됨(화면이 먼저 물음, 원장님 결정 12-29). 다른 반 학생은 안 됨 = 아래 '맡지 않은 반' 시험");
  eq(await canOf("adm", lr1, { course_id: I.course, screen: "roster" }), true, "관리자는 복귀 가능");
  // C반 숨기기 → 관리자도 can_undo false, classUndo 400 class_hidden
  ok200(await W("adm", "setupCell", { kind: "class", id: C, field: "active", value: false, from: true }));
  eq(await canOf("adm", lr1, { course_id: I.course, screen: "roster" }), false, "숨긴 반 복귀 → can_undo false");
  eq(code(await W("adm", "classUndo", { log_id: lr1 })), [400, "class_hidden"]);

  // 6) 다학기 과정의 강사 범위 불일치(curr): 1학기는 t1=A반:대수, 2학기는 t1=B반:물리만
  ok200(await W("owner", "classSetup", { kind: "term", course_id: I.course, name: "2차", starts_on: "2025-09-01", ends_on: "2025-12-31" }));
  const t2id = ok200(await W("owner", "classMeta")).terms.find((t: J) => t.name === "2차").id;
  ok200(await W("owner", "sessionSave", { term_id: t2id, on_date: "2025-09-06", start_t: "18:30", end_t: "21:30", week_label: "1주차",
    cells: [{ class_id: I.B, subject_id: I.phy, staff_id: I.S1 }] }));
  const wkT2 = ok200(await W("owner", "weekSave", { term_id: t2id, category: "수학" })).weeks[0];
  ok200(await W("adm", "currSave", { week_id: wkT2.id, subject_id: I.alg, class_id: I.A, field: "content", value: "2차 대수", from: "" }));
  const lc2 = (await lastLog("curr", "content")).id;
  eq(await canOf("t1", lc2, { course_id: I.course, screen: "plan" }), false, "2차 학기 A반:대수는 t1 미담당 → can_undo false");
  eq(code(await W("t1", "classUndo", { log_id: lc2 })), [403, "not_mine"]);
  eq(await canOf("adm", lc2, { course_id: I.course, screen: "plan" }), true);
  ok200(await W("adm", "classUndo", { log_id: lc2 }));
}});

Deno.test({ name: "검수 중간-4: 옛 반 이동 내역(core.audit_log) 같은 시각 5건을 2건씩 끝까지 넘겨 5건 모두 · 겹침 0 · 0020 기록과 섞였을 때도", ...opts, fn: async () => {
  const ts = "2025-01-01T00:00:00Z";
  for (let i = 0; i < 5; i++) {
    await sql`insert into core.audit_log (workspace_id, email, area, action, detail, at)
              values ('weiz', 'owner@test.kr', 'class', '수강생 추가', ${sql.json({ what: "수강 추가", course_id: I.course, student_id: I.가상가, changes: { 과정: ["", `옛과정${i}`] } })}, ${ts}::timestamptz)`;
  }
  // 같은 시각 0020 기록 3건도 섞음
  for (let i = 0; i < 3; i++) {
    await sql`insert into class.change_log (workspace_id, course_id, target, kind, field, student_id, before, after, label, email, at)
              values ('weiz', ${I.course}, 'roster', 'edit', 'note', ${I.가상나}, ${sql.json(`m${i}`)}, ${sql.json(`m${i + 1}`)}, '', 'owner@test.kr', ${ts}::timestamptz)`;
  }
  const all = ok200(await W("owner", "classLog", { course_id: I.course, screen: "roster", limit: 100 })).rows as J[];
  const sameAtAll = all.filter((r) => new Date(r.at).getTime() === Date.parse(ts));
  eq(sameAtAll.length, 8, "같은 시각 audit 5건 + 0020 3건 = 8건");
  const paged: J[] = [];
  let next: J | null = null;
  do {
    const p: J = ok200(await W("owner", "classLog", { course_id: I.course, screen: "roster", limit: 2, ...(next ? { before: next } : {}) }));
    paged.push(...p.rows);
    next = p.next;
  } while (next);
  const sameAtPaged = paged.filter((r) => new Date(r.at).getTime() === Date.parse(ts));
  eq(sameAtPaged.map((x) => x.key), sameAtAll.map((x) => x.key), "2건씩 끝까지 넘겨도 8건 모두 일치");
  eq(new Set(paged.map((x) => x.key)).size, paged.length, "겹침 0건");
  // 정리(다른 시험에 영향 없게)
  await sql`delete from core.audit_log where at = ${ts}::timestamptz`;
  await sql`delete from class.change_log where at = ${ts}::timestamptz`;
}});

Deno.test({ name: "검수 낮음-2: 빈 진도 줄 처음 만든 저장은 기록 안 남김 · 이미 있는 줄을 비운 뒤 되돌려도 줄 보존", ...opts, fn: async () => {
  const wk = ok200(await W("owner", "weekSave", { term_id: I.term, category: "수학" })).weeks.at(-1);
  const n0 = (await logs()).length;
  ok200(await W("owner", "currSave", { week_id: wk.id, subject_id: I.alg, class_id: I.A, content: "", important: false, ver: 0 }));
  eq((await logs()).length, n0, "빈 진도 줄 처음 만든 저장은 바뀐 내역 0건");
  // 이미 있는 줄에 값 넣고 비운 뒤 되돌리기 → 줄 유지·값 복원
  ok200(await W("t1", "currSave", { week_id: wk.id, subject_id: I.alg, class_id: I.A, field: "content", value: "유지단원", from: "" }));
  ok200(await W("t1", "currSave", { week_id: wk.id, subject_id: I.alg, class_id: I.A, field: "content", value: "", from: "유지단원" }));
  const le = (await lastLog("curr", "content")).id;
  ok200(await W("t1", "classUndo", { log_id: le }));
  const cu = await sql`select content from class.curriculum where week_id = ${wk.id} and subject_id = ${I.alg} and class_id = ${I.A}`;
  eq([cu.length, cu[0].content], [1, "유지단원"]);
}});

Deno.test({ name: "검수 낮음-3 + 동시성 잠금: 점수·만점·커트라인·기준에 boolean/배열/객체/공백 400 · mockMaxSave from 전 값 검사 · mockMaxSave↔recordSave 동시성(만점 초과 0건)", ...opts, fn: async () => {
  const BAD_VALS: unknown[] = [true, false, [], [1], {}, "   ", "abc"];
  for (const v of BAD_VALS) {
    eq(code(await W("adm", "rosterSave", { course_id: I.course, student_id: I.가상가, field: "alg", value: v }))[0], 400, `roster alg=${JSON.stringify(v)}`);
    eq(code(await W("t1", "recordSave", { session_id: I.s1, class_id: I.A, student_id: I.가상가, field: "test", value: v }))[0], 400, `record test=${JSON.stringify(v)}`);
    eq(code(await W("adm", "cutSave", { term_id: I.term, round: 1, grp: 0, value: v }))[0], 400, `cut=${JSON.stringify(v)}`);
    eq(code(await W("adm", "mockMaxSave", { term_id: I.term, session_id: I.s2, subject_id: I.alg, max_score: v, from: 999 }))[0], 400, `mockMax(wrong from)=${JSON.stringify(v)}`);
  }
  const cur = ok200(await W("adm", "rulesGet", { course_id: I.course })).rules;
  for (const v of [true, false, [], [1], {}, ""]) {
    eq(code(await W("adm", "rulesSave", { course_id: I.course, weights: { ...cur.weights, test: v }, hw_scale: cur.hw_scale, note_penalty: cur.note_penalty, alert: cur.alert, mock_default: cur.mock_default, cat_weights: cur.cat_weights }))[0], 400, `rules=${JSON.stringify(v)}`);
  }
  // 동시성 잠금: mockMaxSave(100 -> 60 축소) vs recordSave(mock: 80 입력) 10회 반복 → 만점 넘는 점수 남음 0건
  const sC = ok200(await W("owner", "sessionSave", { term_id: I.term, on_date: "2025-04-12", start_t: "18:30", end_t: "21:30", week_label: "6주차", mock: true,
    cells: [{ class_id: I.A, subject_id: I.alg, staff_id: I.S1 }] })).sessions.find((s: J) => s.on_date === "2025-04-12");
  await race(["mockMaxSave", "recordSave"], {
    rounds: 10, statuses: [200, 400],
    setup: async () => {
      ok200(await W("t1", "recordSave", { session_id: sC.id, class_id: I.A, student_id: I.가상가, field: "mock", value: null }));
      ok200(await W("adm", "mockMaxSave", { term_id: I.term, session_id: sC.id, subject_id: I.alg, max_score: 100 }));
    },
    calls: [() => W("adm", "mockMaxSave", { term_id: I.term, session_id: sC.id, subject_id: I.alg, max_score: 60 }),
      () => W("t1", "recordSave", { session_id: sC.id, class_id: I.A, student_id: I.가상가, field: "mock", value: 80 })],
    check: async () => {
      const [over] = await sql`select 1 from class.records r join class.mock_max m on m.session_id = r.session_id and m.subject_id = ${I.alg}
                               where r.session_id = ${sC.id} and r.class_id = ${I.A} and r.mock > m.max_score`;
      eq(over, undefined, "만점 넘는 원점수 0건");
    },
  });
}});

Deno.test({ name: "검수 중간-1 퍼징: 실전특강 전 동작(areas/class · areas/weekly 41개)에 비정상 번호·UUID·날짜·sort 상한 주입 → 모두 400, 500 0건", ...opts, fn: async () => {
  const FUZZ_NUM: unknown[] = [true, false, [], [1], {}, 1.5, "abc", -1, 0, 1e20];
  const FUZZ_OPT_ZERO: unknown[] = [true, false, [], [1], {}, 1.5, "abc", -1, 1e20];
  const BAD_UUID: unknown[] = ["not-uuid", "123", true, [], {}];
  const wk = (await term()).weeks[0].id;
  const evs = ok200(await W("owner", "eventSave", { term_id: I.term, on_date: "2025-03-10", title: "일정" })).events;
  const evId = evs[0].id;
  const fuId = ok200(await W("owner", "followupSave", { term_id: I.term, student_id: I.가상가, on_date: "2025-03-10", kind: "기타", body: "메모" })).id;
  const cases: [string, J, string, unknown[]][] = [
    // areas/class (22 동작 — classMeta 는 인자 없음)
    ["classSetup", { kind: "term", course_id: I.course, name: "x" }, "course_id", FUZZ_NUM],
    ["classSetup", { kind: "class", course_id: I.course, name: "x" }, "id", FUZZ_NUM],
    ["classSetup", { kind: "class", course_id: I.course, name: "x" }, "sort", [true, false, [], [1], {}, 1.5, "abc", 3000000000, -3000000000, 1e20]],
    ["classSetup", { kind: "class", course_id: I.course, name: "x" }, "homeroom_staff_id", BAD_UUID],
    ["classUsage", {}, "course_id", FUZZ_NUM],
    ["classOrder", { ids: [I.A, I.B] }, "course_id", FUZZ_NUM],
    ["classOrder", { course_id: I.course }, "ids", FUZZ_NUM.map((x) => [x])],
    ["classTerm", {}, "term_id", FUZZ_NUM],
    ["slotSave", { weekday: 1, start_t: "10:00", end_t: "12:00", cells: [] }, "term_id", FUZZ_NUM],
    ["slotSave", { term_id: I.term, weekday: 1, start_t: "10:00", end_t: "12:00", cells: [] }, "id", FUZZ_OPT_ZERO],
    ["slotSave", { term_id: I.term, start_t: "10:00", end_t: "12:00", cells: [] }, "weekday", [true, false, [], [1], {}, 1.5, "abc", -1, 7, 1e20]],
    ["slotSave", { term_id: I.term, weekday: 1, start_t: "10:00", end_t: "12:00" }, "cells", [[{ class_id: I.A, subject_id: "abc" }], [{ class_id: I.A, staff_id: "not-uuid" }], [null]]],
    ["slotDelete", { term_id: I.term }, "id", FUZZ_NUM],
    ["sessionSave", { on_date: "2025-05-01", start_t: "10:00", end_t: "12:00", cells: [] }, "term_id", FUZZ_NUM],
    ["sessionSave", { term_id: I.term, on_date: "2025-05-01", start_t: "10:00", end_t: "12:00", cells: [] }, "id", FUZZ_OPT_ZERO],
    ["sessionDelete", { term_id: I.term }, "id", FUZZ_NUM],
    ["sessionsFromSlots", { dates: {} }, "term_id", FUZZ_NUM],
    ["slotCellSave", { slot_id: I.slot, class_id: I.A, field: "note", value: "a" }, "term_id", FUZZ_NUM],
    ["slotCellSave", { term_id: I.term, class_id: I.A, field: "note", value: "a" }, "slot_id", FUZZ_NUM],
    ["slotCellSave", { term_id: I.term, slot_id: I.slot, class_id: I.A, field: "subject_id" }, "value", FUZZ_NUM],
    ["slotCellSave", { term_id: I.term, slot_id: I.slot, class_id: I.A, field: "staff_id" }, "value", BAD_UUID],
    ["sessionCellSave", { session_id: I.s1, class_id: I.A, field: "note", value: "a" }, "term_id", FUZZ_NUM],
    ["sessionCellSave", { term_id: I.term, class_id: I.A, field: "note", value: "a" }, "session_id", FUZZ_NUM],
    ["sessionCellSave", { term_id: I.term, session_id: I.s1, class_id: I.A, field: "subject_id" }, "value", FUZZ_NUM],
    ["sessionCellSave", { term_id: I.term, session_id: I.s1, class_id: I.A, field: "staff_id" }, "value", BAD_UUID],
    ["setupCell", { kind: "class", field: "short", value: "a" }, "id", FUZZ_NUM],
    ["setupCell", { kind: "class", id: I.A, field: "sort" }, "value", [true, false, [], [1], {}, 1.5, "abc", 3000000000, -3000000000, 1e20]],
    ["setupCell", { kind: "class", id: I.A, field: "homeroom_staff_id" }, "value", BAD_UUID],
    ["weekSave", { category: "수학", label: "x" }, "term_id", FUZZ_NUM],
    ["weekSave", { term_id: I.term, category: "수학", remove: true }, "id", FUZZ_NUM],
    ["weekSave", { term_id: I.term, category: "수학", label: "x" }, "no", [true, false, [], [1], {}, 1.5, "abc", -1, 201, 1e20]],
    ["currSave", { subject_id: I.alg, class_id: I.A, field: "content", value: "x" }, "week_id", FUZZ_NUM],
    ["currSave", { week_id: wk, class_id: I.A, field: "content", value: "x" }, "subject_id", FUZZ_NUM],
    ["currSave", { week_id: wk, subject_id: I.alg, field: "content", value: "x" }, "class_id", FUZZ_NUM],
    ["eventSave", { on_date: "2025-03-10", title: "x" }, "term_id", FUZZ_NUM],
    ["eventSave", { term_id: I.term, remove: true }, "id", FUZZ_NUM],
    ["rosterList", {}, "course_id", FUZZ_NUM],
    ["rosterHistory", {}, "course_id", FUZZ_NUM],
    ["rosterCandidates", {}, "course_id", FUZZ_NUM],
    ["rosterAdd", { student_ids: [I.가상가] }, "course_id", FUZZ_NUM],
    ["rosterAdd", { course_id: I.course }, "student_ids", BAD_UUID.map((x) => [x])],
    ["rosterSave", { student_id: I.가상가, field: "note", value: "x" }, "course_id", FUZZ_NUM],
    ["rosterSave", { course_id: I.course, field: "note", value: "x" }, "student_id", BAD_UUID],
    ["rosterSave", { course_id: I.course, student_id: I.가상가, field: "class_id" }, "value", FUZZ_NUM],
    ["classLog", {}, "course_id", FUZZ_NUM],
    ["classLog", { course_id: I.course }, "term_id", FUZZ_NUM],
    ["classLog", { course_id: I.course }, "session_id", FUZZ_NUM],
    ["classLog", { course_id: I.course }, "class_id", FUZZ_NUM],
    ["classLog", { course_id: I.course }, "student_id", BAD_UUID],
    ["classLog", { course_id: I.course }, "before", [true, [], "abc", { at: "not-a-date", id: 1 }, { at: "2026-99-99 00:00:00Z", id: 1 }, { at: "2026-02-30 12:00:00Z", id: 1 }, { at: "2025-03-01 00:00:00Z", id: "abc" }]],
    ["classUndo", {}, "log_id", FUZZ_NUM],
    // areas/weekly (19 동작)
    ["weeklySheet", { class_id: I.A }, "session_id", FUZZ_NUM],
    ["weeklySheet", { session_id: I.s1 }, "class_id", FUZZ_NUM],
    ["recordSave", { class_id: I.A, student_id: I.가상가, field: "test", value: 10 }, "session_id", FUZZ_NUM],
    ["recordSave", { session_id: I.s1, student_id: I.가상가, field: "test", value: 10 }, "class_id", FUZZ_NUM],
    ["recordSave", { session_id: I.s1, class_id: I.A, field: "test", value: 10 }, "student_id", BAD_UUID],
    ["recordsPaste", { class_id: I.A, field: "test", rows: [{ student_id: I.가상가, value: 10 }] }, "session_id", FUZZ_NUM],
    ["recordsPaste", { session_id: I.s1, class_id: I.A, field: "test" }, "rows", [...BAD_UUID.map((x) => [{ student_id: x, value: 10 }]), [null], [123]]],
    ["mockMaxList", {}, "term_id", FUZZ_NUM],
    ["mockMaxSave", { session_id: I.s2, subject_id: I.alg, max_score: 50 }, "term_id", FUZZ_NUM],
    ["mockMaxSave", { term_id: I.term, subject_id: I.alg, max_score: 50 }, "session_id", FUZZ_NUM],
    ["mockMaxSave", { term_id: I.term, session_id: I.s2, max_score: 50 }, "subject_id", FUZZ_NUM],
    ["weeklyStatus", {}, "term_id", FUZZ_NUM],
    ["rulesGet", {}, "course_id", FUZZ_NUM],
    ["rulesSave", {}, "course_id", FUZZ_NUM],
    ["evalClass", { class_id: I.A }, "term_id", FUZZ_NUM],
    ["evalClass", { term_id: I.term }, "class_id", FUZZ_NUM],
    ["focusData", {}, "term_id", FUZZ_NUM],
    ["focusData", { term_id: I.term }, "k", FUZZ_OPT_ZERO],
    ["alertsTerm", {}, "term_id", FUZZ_NUM],
    ["alertsTerm", { term_id: I.term }, "session_id", FUZZ_NUM],
    ["alertsTerm", { term_id: I.term, session_id: I.s1 }, "class_id", FUZZ_NUM],
    ["followupSave", { student_id: I.가상가, on_date: "2025-03-10", kind: "기타", body: "x" }, "term_id", FUZZ_NUM],
    ["followupSave", { term_id: I.term, on_date: "2025-03-10", kind: "기타", body: "x" }, "student_id", BAD_UUID],
    ["followupSave", { term_id: I.term, student_id: I.가상가, on_date: "2025-03-10", kind: "기타", body: "x" }, "staff_id", BAD_UUID],
    ["followupDelete", {}, "id", FUZZ_NUM],
    ["reportData", { class_id: I.A }, "term_id", FUZZ_NUM],
    ["reportData", { term_id: I.term }, "class_id", FUZZ_NUM],
    ["reportData", { term_id: I.term, class_id: I.A }, "k", FUZZ_OPT_ZERO],
    ["reportTextSave", { student_id: I.가상가, k: 1, body: "x" }, "term_id", FUZZ_NUM],
    ["reportTextSave", { term_id: I.term, k: 1, body: "x" }, "student_id", BAD_UUID],
    ["reportTextSave", { term_id: I.term, student_id: I.가상가, body: "x" }, "k", FUZZ_OPT_ZERO], // 0 = 11월 진단(0044)
    ["cutSave", { round: 1, grp: 0, value: 100 }, "term_id", FUZZ_NUM],
    ["cutSave", { term_id: I.term, grp: 0, value: 100 }, "round", FUZZ_NUM],
    ["cutSave", { term_id: I.term, round: 1, value: 100 }, "grp", FUZZ_OPT_ZERO],
    ["hopeSave", { student_id: I.가상가, field: "hope1", value: "" }, "term_id", FUZZ_NUM],
    ["hopeSave", { term_id: I.term, field: "hope1", value: "" }, "student_id", BAD_UUID],
    ["mockSheet", {}, "term_id", FUZZ_NUM],
    ["mockSheet", { term_id: I.term }, "round", FUZZ_OPT_ZERO],
    ["mockSheet", { term_id: I.term }, "class_id", FUZZ_NUM],
    ["weeklyBackup", {}, "term_id", FUZZ_NUM],
  ];
  const actions = new Set(cases.map((c) => c[0]));
  eq(actions.size, 41, "실전특강 인자 있는 동작 41개 전부 포함");
  let total = 0, err500 = 0;
  for (const [act, base, key, vals] of cases) {
    for (const v of vals) {
      total++;
      const r = await W("owner", act, { ...base, [key]: v });
      if (r.status >= 500) err500++;
      eq(r.status, 400, `${act}.${key}=${JSON.stringify(v)} -> ${r.status} ${JSON.stringify(r.json)}`);
    }
  }
  eq(err500, 0);
  console.log(`퍼징 통과: 동작 ${actions.size}개 · 요청 ${total}건 모두 400(500 0건)`);
  // 정리
  ok200(await W("owner", "eventSave", { term_id: I.term, id: evId, remove: true }));
  ok200(await W("owner", "followupDelete", { id: fuId }));
}});

Deno.test({ name: "검수 중간-3: classLog 속도(3만 줄 < 100ms · 10만 줄 < 200ms, 4가지 조회 5회 중앙값, 모두 50줄 반환 + LATER 색인 사용)", ...opts, fn: async () => {
  const sids = [I.s1, I.s2];
  const kids = [I.A, I.B];
  const stus = [I.가상가, I.가상나, I.가상다, I.가상라];
  const seedTo = async (target: number) => {
    const [{ n }] = await sql`select count(*)::int as n from class.change_log`;
    if (target <= n) return;
    await sql`
      insert into class.change_log (workspace_id, course_id, term_id, target, session_id, class_id, student_id, ref_id, field, kind, before, after, label, email, at)
      select 'weiz', ${I.course}, ${I.term},
        case when g % 20 = 0 then 'roster' when g % 20 = 1 then 'curr' else 'record' end,
        case when g % 20 in (0, 1) then null else (${sids}::bigint[])[1 + (g % 2)] end,
        (${kids}::bigint[])[1 + ((g / 3) % 2)],
        case when g % 20 = 1 then null else (${stus}::uuid[])[1 + ((g / 5) % 4)] end,
        case when g % 20 = 1 then 1 + (g % 5) else null end,
        case when g % 20 = 0 then 'note' when g % 20 = 1 then 'content' else (array['test','hw','att','mock'])[1 + (g % 4)] end,
        'edit', 'null'::jsonb, to_jsonb(g % 100), '속도', 'owner@test.kr',
        timestamp with time zone '2025-03-01 00:00:00+00' + (g * interval '1 second')
      from generate_series(${n + 1}::int, ${target}::int) as g`;
    await sql`analyze class.change_log`;
  };
  const qs: [string, J][] = [
    ["회차×반", { term_id: I.term, screen: "input", session_id: I.s1, class_id: I.A, limit: 50 }],
    ["학기", { term_id: I.term, limit: 50 }],
    ["과정", { course_id: I.course, limit: 50 }],
    ["학생", { course_id: I.course, screen: "student", student_id: I.가상가, limit: 50 }],
  ];
  const measure = async (label: string, cap: number) => {
    for (const [, q] of qs) eq(ok200(await W("owner", "classLog", q)).rows.length, 50); // 예열 + 실제 50줄 반환 확인
    const out: string[] = [];
    for (const [name, q] of qs) {
      const ms: number[] = [];
      for (let i = 0; i < 5; i++) { const a = performance.now(); eq(ok200(await W("owner", "classLog", q)).rows.length, 50); ms.push(performance.now() - a); }
      const mid = ms.sort((a, b) => a - b)[2];
      out.push(`${name} ${mid.toFixed(1)}ms`);
      ok(mid < cap, `${label} ${name} ${mid.toFixed(1)}ms >= ${cap}ms`);
    }
    console.log(`classLog 속도(${label}, 5회 중앙값): ${out.join(" · ")}`);
  };
  await seedTo(30000);
  await measure("3만 줄", 100);
  await seedTo(100000);
  await measure("10만 줄", 200);
  // 실행 계획에 LATER 색인 스캔이 쓰이는지 확인
  const plan = (await sql`explain select l.id,
    ((l.target = 'record' and exists (select 1 from class.change_log m where m.session_id = l.session_id and m.class_id = l.class_id and m.student_id = l.student_id and m.target = 'record' and m.field = l.field and m.id > l.id))
     or (l.target = 'roster' and exists (select 1 from class.change_log m where m.student_id = l.student_id and m.course_id = l.course_id and m.target = 'roster' and m.field = l.field and m.id > l.id))
     or (l.target = 'curr' and exists (select 1 from class.change_log m where m.ref_id = l.ref_id and m.target = 'curr' and m.subject_id = l.subject_id and m.class_id = l.class_id and m.field = l.field and m.id > l.id))
     or (l.target = 'curr' and exists (select 1 from class.change_log m where m.ref_id = l.ref_id and m.target = 'week' and m.kind = 'delete' and m.id > l.id))) as later
    from class.change_log l where l.workspace_id = 'weiz' and l.course_id = ${I.course} order by l.at desc, l.id desc limit 51`).map((r) => String(r["QUERY PLAN"])).join("\n");
  ok(plan.includes("change_log_rec_later_idx") && plan.includes("change_log_ros_later_idx") && plan.includes("change_log_ref_idx"), plan);
}});

// 동시 저장 시험 틀(race.ts)로 [실전특강] 저장 동작마다: 같은 칸·같은 줄을 같은 순간에 두 사람이 → 하나만 쓰고 다른 쪽은 충돌(덮지 않음), 500·멈춤 0.
// 되풀이 5회(칸 저장은 잠금 한 번이라 회마다 결과가 같아야 함 — 확률에 기대지 않음).
Deno.test({ name: "동시 저장(틀): 시간표 틀 칸·설정 칸·지망·총평·진도·평가 기준·일정·사후관리·반 순서·학생 추가·같은 주 회차 만들기·시간대 지우기", ...opts, fn: async () => {
  const conflictOne = (rs: { json: J }[]) => eq(rs.map((r) => r.json.conflict === true).sort(), [false, true], "하나만 쓰고 다른 쪽은 충돌");
  // 시간표 틀 칸(B반 메모): 매 회 기준 값을 옛 길(from 없음)로 맞춘 뒤 같은 from 으로 둘
  await race(["slotCellSave"], { rounds: 5, ok: 2, check: conflictOne,
    setup: async (i) => { ok200(await W("ed", "slotCellSave", { term_id: I.term, slot_id: I.slot, class_id: I.B, field: "note", value: `틀${i}` })); return `틀${i}`; },
    calls: ["가", "나"].map((v) => (from: string) => W("ed", "slotCellSave", { term_id: I.term, slot_id: I.slot, class_id: I.B, field: "note", value: `${from}${v}`, from })) });
  // 설정 칸(B반 줄임말): 지금 값을 읽어 같은 from 으로 둘
  const shortB = async () => (ok200(await W("adm", "classMeta")).classes as J[]).find((c) => c.id === I.B)!.short ?? "";
  await race(["setupCell"], { rounds: 5, ok: 2, setup: async (i) => ({ i, from: await shortB() }),
    calls: ["가", "나"].map((v, k) => ({ i, from }: { i: number; from: string }) => W(k ? "owner" : "adm", "setupCell", { kind: "class", id: I.B, field: "short", value: `B${v}${i}`, from })),
    check: async (rs) => { conflictOne(rs); eq(await shortB(), rs.find((r) => !r.json.conflict)!.json.row.short, "남은 값 = 이긴 쪽 값"); } });
  // 지망·총평(가상다, B반 — 담당 아닌 편집·관리 둘)
  await race(["hopeSave"], { rounds: 5, ok: 2, check: conflictOne,
    setup: async (i) => {
      const P = ["서울과학고", "경기과학고", "대구과학고", "대전과학고"], from = P[i % 4];
      ok200(await W("ed", "hopeSave", { term_id: I.term, student_id: I.가상다, field: "hope1", value: from }));
      return { from, vals: P.filter((x) => x !== from) };
    },
    calls: ["ed", "adm"].map((u, k) => ({ from, vals }: { from: string; vals: string[] }) => W(u, "hopeSave", { term_id: I.term, student_id: I.가상다, field: "hope1", value: vals[k], from })) });
  const rp = { term_id: I.term, student_id: I.가상다, k: 2 };
  await asReport(sql, I.term, [2], () => race(["reportTextSave"], { rounds: 5, ok: 2, check: conflictOne,
    setup: async (i) => { ok200(await asReport(sql, I.term, [2], () => W("ed", "reportTextSave", { ...rp, body: `총평${i}` }))); return `총평${i}`; },
    calls: ["ed", "adm"].map((u) => (from: string) => W(u, "reportTextSave", { ...rp, body: `${from}${u}`, from })) }));
  // 진도 칸
  const wk = ok200(await W("owner", "weekSave", { term_id: I.term, category: "수학" })).weeks.at(-1);
  const cc = { week_id: wk.id, subject_id: I.alg, class_id: I.A, field: "content" };
  await race(["currSave"], { rounds: 5, ok: 2, check: conflictOne,
    setup: async (i) => {
      const [c0] = await sql`select content from class.curriculum where week_id = ${wk.id} and subject_id = ${I.alg} and class_id = ${I.A}`;
      eq(ok200(await W("ed", "currSave", { ...cc, value: `진도${i}`, from: c0?.content ?? "" })).conflict, undefined);
      return `진도${i}`;
    },
    calls: ["ed", "t1"].map((u) => (from: string) => W(u, "currSave", { ...cc, value: `${from}${u}`, from })) });
  // 평가 기준 묶음: 같은 from 으로 둘 → 하나 200, 하나 409
  await race(["rulesSave"], { rounds: 5, statuses: [200, 409],
    setup: async (i) => ({ cur: ok200(await W("adm", "rulesGet", { course_id: I.course })).rules as J, i }),
    calls: [21, 22].map((t) => ({ cur, i }: { cur: J; i: number }) => W(t === 21 ? "adm" : "owner", "rulesSave", { course_id: I.course, weights: { ...cur.weights, test: t + 2 * i, mock: cur.weights.mock + cur.weights.test - (t + 2 * i) }, hw_scale: cur.hw_scale, note_penalty: cur.note_penalty, alert: cur.alert, mock_default: cur.mock_default, cat_weights: cur.cat_weights, from: cur })) });
  // 업무 일정: 같은 ver 로 두 사람 고침 → 하나만
  const ev = ok200(await W("owner", "eventSave", { term_id: I.term, on_date: "2025-05-05", title: "가상 동시 일정" })).events.find((e: J) => e.title === "가상 동시 일정");
  await race(["eventSave"], { rounds: 5, ok: 1,
    setup: async () => (ok200(await W("owner", "classTerm", { term_id: I.term })).events as J[]).find((e) => e.id === ev.id)!,
    calls: ["가", "나"].map((v) => (e: J) => W("ed", "eventSave", { term_id: I.term, id: e.id, ver: e.ver, on_date: e.on_date, title: `가상 동시 일정${v}` })) });
  // 사후관리: 두 사람이 같은 순간에 새로 적으면 둘 다 남음(서로 지우지 않음)
  const fu = async () => (await sql`select count(*)::int as n from class.followups where student_id = ${I.가상다} and body like '가상동시%'`)[0].n as number;
  await race(["followupSave"], { rounds: 3, ok: 2, setup: fu,
    calls: ["ed", "adm"].map((u) => () => W(u, "followupSave", { term_id: I.term, student_id: I.가상다, on_date: "2025-05-06", kind: "기타", body: `가상동시${u}` })),
    check: async (_, n0) => eq(await fu(), n0 + 2) });
  // 반 순서: 서로 다른 순서를 같은 순간에 → 둘 중 하나의 순서 그대로(섞이지 않음)
  const order = async () => (ok200(await W("adm", "classMeta")).classes as J[]).filter((c) => c.course_id === I.course).map((c) => c.id as number);
  const all = await order();
  await race(["classOrder"], { rounds: 5, ok: 2, calls: [all, [...all].reverse()].map((ids) => () => W("adm", "classOrder", { course_id: I.course, ids })),
    check: async () => { const now = await order(); ok([all, [...all].reverse()].some((x) => JSON.stringify(x) === JSON.stringify(now)), `순서 섞임: ${now}`); } });
  // 학생 추가: 같은 학생을 두 사람이 같은 순간에 → 수강 줄 하나
  // 진도 주차 더하기: 같은 순간 둘 → 같은 번호가 둘 생기지 않음(진 쪽은 '같은 주차가 이미 있습니다' 400 또는 다음 번호)
  const sciNos = async () => (await sql`select no from class.weeks where term_id = ${I.term} and category = '과학'`).map((r) => Number(r.no));
  await race(["weekSave"], { rounds: 3, ok: [1, 2], setup: sciNos,
    calls: ["owner", "ed"].map((u) => () => W(u, "weekSave", { term_id: I.term, category: "과학" })),
    check: async (rs, before) => {
      for (const r of rs) ok(r.status === 200 || r.json.error === "같은 주차가 이미 있습니다.", `주차 ${r.status} ${r.json.error}`);
      const now = await sciNos();
      eq(new Set(now).size, now.length, "번호 겹침 없음");
      eq(now.length, before.length + rs.filter((r) => r.status === 200).length, "성공한 만큼만 늘어남");
    } });
  // (학생 등록은 원장 권한 — 두 창 모두 원장. 매 회 앞 회차가 만든 가상 학생을 지우고 다시)
  await race(["studentSave"], { rounds: 3, ok: 1, setup: async () => { await sql`delete from people.students where workspace_id = 'weiz' and name = '가상동시등록'`; },
    calls: same(2, () => W("owner", "studentSave", { name: "가상동시등록" })),
    check: async () => eq((await sql`select count(*)::int as n from people.students where workspace_id = 'weiz' and name = '가상동시등록'`)[0].n, 1, "같은 학생 하나") });
  const nw = (await sql`select id::text as id from people.students where workspace_id = 'weiz' and name = '가상동시등록'`)[0].id as string;
  await race(["rosterAdd"], { ok: 2, calls: ["owner", "adm"].map((u) => () => W(u, "rosterAdd", { course_id: I.course, student_ids: [nw] })),
    check: async () => eq((await sql`select count(*)::int as n from class.enrollments where course_id = ${I.course} and student_id = ${nw}`)[0].n, 1, "수강 줄 하나") });
  // 진도 빈 칸에 두 분이 같은 순간 처음 씀(항목 128 L10 다시 봄): 칸마다 잠금(class-curr)이 있어 '서버 오류'(23505) 없이 줄 하나 —
  //   먼저 온 쪽이 넣고, 뒤에 온 쪽은 칸 값이 from 과 달라 '먼저 고침'(conflict)으로 답한다
  await race(["currSave"], { rounds: 3, statuses: [200, 200],
    setup: async () => ok200(await W("owner", "weekSave", { term_id: I.term, category: "수학" })).weeks.at(-1).id as number,
    calls: ["owner", "adm"].map((u) => (wid: number) => W(u, "currSave", { week_id: wid, subject_id: I.alg, class_id: I.A, field: "content", value: `가상동시진도${u}`, from: "" })),
    check: async (rs, wid) => {
      eq((await sql`select count(*)::int as n from class.curriculum where week_id = ${wid} and subject_id = ${I.alg} and class_id = ${I.A}`)[0].n, 1, "칸 줄 하나");
      eq(rs.filter((r) => r.json.conflict).length, 1, "뒤에 온 쪽은 먼저 고침");
    } });
  // 같은 주 회차 만들기(시간표 틀 → 날짜별 회차): 같은 날·같은 시각 회차가 이미 있으면 건너뛴다(항목 128 — 다시 눌러도·응답을 못 받아 다시 보내도 두 벌이 되지 않게).
  // 같은 순간 두 번 → 둘 다 성공, 그 날 회차 수 = 두 응답의 created 합 = 틀의 그 요일 시간대 수(두 벌 아님), 한쪽은 이미 있던 회차(existed)
  await race(["sessionsFromSlots"], { rounds: 3, ok: 2,
    setup: (i) => new Date(Date.UTC(2025, 5, 7 + i * 7)).toISOString().slice(0, 10), // 토요일(시간표 틀 요일 6)
    calls: ["ed", "adm"].map((u) => (d: string) => W(u, "sessionsFromSlots", { term_id: I.term, week_label: `동시주${d}`, dates: { 6: d } })),
    check: async (rs, d) => {
      const n = (await sql`select count(*)::int as n from class.sessions where term_id = ${I.term} and on_date = ${d}::date`)[0].n as number;
      const slots = (await sql`select count(*)::int as n from class.slots where term_id = ${I.term} and weekday = 6`)[0].n as number;
      eq(n, rs[0].json.created + rs[1].json.created, `${d} 회차 = 만든 수 합`);
      eq([n, rs[0].json.existed + rs[1].json.existed], [slots, slots], `${d} 한 벌만(나머지는 이미 있던 회차)`);
    } });
  // 시간대 지우기 ↔ 그 시간대 칸 저장: 지우기가 이기면 칸 저장은 404, 칸 저장이 이기면 지우기는 그 뒤에 지움 — 남은 칸이 지운 시간대를 가리키지 않음
  await race(["slotDelete", "slotCellSave"], { rounds: 3,
    setup: async (i) => ok200(await W("owner", "slotSave", { term_id: I.term, weekday: 3, start_t: `1${i}:00`, end_t: `1${i}:50`, cells: [{ class_id: I.A, subject_id: I.alg, staff_id: I.S1 }] })).slots.find((s: J) => s.weekday === 3 && s.start_t.startsWith(`1${i}`)).id as number,
    calls: [(sid) => W("owner", "slotDelete", { term_id: I.term, id: sid }), (sid) => W("ed", "slotCellSave", { term_id: I.term, slot_id: sid, class_id: I.A, field: "note", value: "지우는 중", from: "" })],
    check: async ([del, cell], sid) => {
      eq(del.status, 200, "지우기는 늘 됨");
      ok([200, 404].includes(cell.status), `칸 저장 ${cell.status}`);
      eq((await sql`select count(*)::int as n from class.slots where id = ${sid}`)[0].n, 0, "시간대 지워짐");
    } });
}});

Deno.test({ name: "시간표 줄 전체 저장(slotSave · sessionSave): 담당 강사는 자기 칸만 — 남의 칸 · 빈 칸 · 새 줄에 자기 이름을 넣어 맡은 반을 늘리지 못함 · 막히면 자료 그대로 · 자기 칸 · 칸 없는 저장 · 관리 · 원장 · 강사 연결 없는 편집은 됨", ...opts, fn: async () => {
  const a = { class_id: I.A, subject_id: I.alg, staff_id: I.S1, note: "" }, b = { class_id: I.B, subject_id: I.phy, staff_id: I.S2, note: "가상 남의 메모" };
  const have = new Set((await term()).slots.map((x: J) => x.id)), had = new Set((await term()).sessions.map((x: J) => x.id));
  const at = { slotSave: { weekday: 5, start_t: "07:00", end_t: "07:50" }, sessionSave: { on_date: "2025-07-25", start_t: "07:00", end_t: "07:50", week_label: "가상 줄 저장 주" } } as Record<string, J>;
  const list = async (k: string) => (await term())[k === "slotSave" ? "slots" : "sessions"] as J[];
  const cellsBy = (x: J) => [...x.cells].map((c: J) => ({ class_id: c.class_id, subject_id: c.subject_id, staff_id: c.staff_id, note: c.note })).sort((p: J, q: J) => p.class_id - q.class_id);
  for (const k of ["slotSave", "sessionSave"]) {
    const old = k === "slotSave" ? have : had;
    ok200(await W("owner", k, { term_id: I.term, ...at[k], cells: [a, b] }));
    const id = (await list(k)).find((x) => !old.has(x.id))!.id;
    const now = async () => (await list(k)).find((x) => x.id === id)!;
    const put = async (u: string, cells: J[] | undefined, x: J = {}) => await W(u, k, { term_id: I.term, id, ver: (await now()).ver, ...at[k], ...(cells ? { cells } : {}), ...x });
    const was = JSON.stringify(await list(k));
    const no: [string, J[]][] = [
      ["남의 칸에 자기 이름", [a, { ...b, staff_id: I.S1 }]], ["남의 칸 과목", [a, { ...b, subject_id: I.alg }]], ["남의 칸 메모", [a, { ...b, note: "가상 바꿈" }]],
      ["남의 칸 비우기(빼고 보냄)", [a]], ["남의 칸 선생님 비움", [a, { ...b, staff_id: null }]], ["자기 칸을 남에게", [{ ...a, staff_id: I.S2 }, b]], ["모두 비우기", []],
    ];
    for (const [w, cells] of no) eq(code(await put("t1", cells)), [403, "not_mine"], `${k} ${w}`);
    eq(code(await W("t1", k, { term_id: I.term, ...at[k], cells: [{ ...b, staff_id: I.S1 }] })), [403, "not_mine"], `${k} 새 줄에 자기 이름`);
    if (k === "sessionSave") eq(code(await put("t1", undefined, { kind: "holiday" })), [403, "not_mine"], "휴강으로 바꾸면 남의 칸도 비워짐");
    eq(JSON.stringify(await list(k)), was, `${k} 막히면 자료가 그대로`);
    // 자기 칸만 바꾸기 · 칸을 안 보내는 저장(화면이 보내는 꼴) · 칸 없는 새 줄은 됨
    ok200(await put("t1", [{ ...a, note: "가상 내 메모" }, b]));
    eq(cellsBy(await now()), [{ ...a, note: "가상 내 메모" }, b].sort((p, q) => p.class_id - q.class_id));
    ok200(await put("t1", undefined));
    ok200(await put("t1", [b]));
    eq(cellsBy(await now()), [b], "자기 칸은 비울 수 있음(칸 저장과 같음)");
    // 없던 칸을 자기 이름으로 새로 만들기도 막음
    eq(code(await put("t1", [a, b])), [403, "not_mine"], `${k} 빈 칸에 자기 이름`);
    ok200(await W("t1", k, { term_id: I.term, ...at[k], start_t: "06:00", end_t: "06:50", cells: [] }));
    // 관리 · 원장 · 강사 연결 없는 편집은 전처럼
    for (const u of ["adm", "owner", "ed"]) { ok200(await put(u, [{ ...a, staff_id: I.S2 }, { ...b, staff_id: I.S1 }])); ok200(await put(u, [a, b])); }
    for (const x of await list(k)) if (!old.has(x.id)) ok200(await W("owner", k === "slotSave" ? "slotDelete" : "sessionDelete", { term_id: I.term, id: x.id, ver: x.ver }));
  }
}});

Deno.test({ name: "동시 저장(틀): 성적 붙여넣기↔칸 저장 · 사후관리 지우기 두 번", ...opts, fn: async () => {
  const c = { session_id: I.s1, class_id: I.A, student_id: I.가상나 };
  const now = async () => (await sql`select test from class.records where session_id = ${c.session_id} and class_id = ${c.class_id} and student_id = ${c.student_id}`)[0]?.test ?? null;
  // 붙여넣기(통째로 바꾸는 길)와 칸 하나 저장이 같은 칸에 겹침 → 남은 값은 둘 중 하나, 바뀐 내역 마지막 줄 = 남은 값
  await race(["recordsPaste", "recordSave"], { rounds: 5, ok: [1, 2],
    setup: async (i) => ({ i, from: await now() }),
    calls: [({ i }) => W("t1", "recordsPaste", { session_id: c.session_id, class_id: c.class_id, field: "test", rows: [{ student_id: c.student_id, value: 40 + i }] }),
      ({ i, from }) => W("ed", "recordSave", { ...c, field: "test", value: 60 + i, from })],
    check: async (_, { i }) => {
      const v = Number(await now());
      ok([40 + i, 60 + i].includes(v), `남은 값 ${v}`);
      const [l] = await sql`select after from class.change_log where target = 'record' and field = 'test' and session_id = ${c.session_id} and student_id = ${c.student_id} order by id desc limit 1`;
      eq(Number(l.after), v, "바뀐 내역 마지막 = 남은 값");
    } });
  // 사후관리 지우기 두 번(같은 줄, 관리 둘 — 남이 쓴 기록은 관리만 지움) → 하나는 지우고 다른 쪽은 없음(404), 줄은 지워짐
  await race(["followupDelete"], { rounds: 3, ok: [1, 2],
    setup: async (i) => ok200(await W("owner", "followupSave", { term_id: I.term, student_id: I.가상다, on_date: "2025-05-07", kind: "기타", body: `가상지울${i}` })).id as number,
    calls: ["adm", "owner"].map((u) => (id: number) => W(u, "followupDelete", { term_id: I.term, id })),
    check: async (_, id) => eq((await sql`select count(*)::int as n from class.followups where id = ${id}`)[0].n, 0) });
}});

Deno.test({ name: "동시 저장(틀): 반 순서 ↔ 회차 저장(반 25개, 칸은 반 번호 거꾸로) 교착 없음 · 같은 이름 반 만들기·같은 반 지우기 · 시간표 틀 한 줄 고치기", ...opts, fn: async () => {
  // 반 순서(classOrder)는 반 줄을 번호 순서로 잠그고, 회차 저장(sessionSave)은 칸을 넣을 때마다 그 반 줄을 외래 키로 잠근다(KEY SHARE).
  // 반 순서의 잠금이 KEY SHARE 와 부딪히는 종류(FOR UPDATE)면 칸을 거꾸로 넣는 회차 저장과 서로 기다려 교착이 된다(검수 PR #96 높음-1).
  ok200(await W("owner", "classSetup", { kind: "course", name: "가상교착과정" }));
  const cid = (ok200(await W("owner", "classMeta")).courses as J[]).find((c) => c.name === "가상교착과정")!.id as number;
  ok200(await W("owner", "classSetup", { kind: "term", course_id: cid, name: "교착차", starts_on: "2025-03-01", ends_on: "2025-07-31" }));
  for (let k = 0; k < 25; k++) ok200(await W("owner", "classSetup", { kind: "class", course_id: cid, name: `교착${k}반` }));
  const m = ok200(await W("owner", "classMeta"));
  const tid = (m.terms as J[]).find((t) => t.course_id === cid)!.id as number;
  const ids = (m.classes as J[]).filter((c) => c.course_id === cid).map((c) => c.id as number).sort((a, b) => a - b);
  eq(ids.length, 25);
  const back = [...ids].reverse();
  // 회차 저장은 칸을 넣기 전 확인 일이 많아 반 순서가 먼저 끝나기 쉽다 → 반 순서 출발을 회마다 4ms 씩 늦춰(0~76ms) 겹치는 순간을 훑는다.
  await race(["classOrder", "sessionSave"], { rounds: 20, ok: 2, flip: false,
    setup: (i) => ({ i, d: new Date(Date.UTC(2025, 2, 3 + i)).toISOString().slice(0, 10) }),
    calls: [async ({ i }: { i: number; d: string }) => { await new Promise((r) => setTimeout(r, 4 * i)); return await W("adm", "classOrder", { course_id: cid, ids: back }); },
      ({ d }: { i: number; d: string }) => W("ed", "sessionSave", { term_id: tid, on_date: d, start_t: "18:30", end_t: "21:30", week_label: "교착주", cells: back.map((class_id) => ({ class_id })) })],
    check: async (_, { d }) => eq((await sql`select count(*)::int as n from class.session_cells c join class.sessions s on s.id = c.session_id where s.term_id = ${tid} and s.on_date = ${d}::date`)[0].n, 25, "칸 25개 모두") });
  // 수업 설정: 같은 이름 반을 두 창에서 같은 순간 만들기 → 하나 200, 다른 쪽 400 '같은 이름'(500 아님), 반은 하나
  const named = async (n: string) => (await sql`select count(*)::int as n from class.classes where course_id = ${cid} and name = ${n}`)[0].n as number;
  await race(["classSetup"], { rounds: 3, statuses: [200, 400],
    setup: (i) => `동시반${i}`,
    calls: ["adm", "owner"].map((u) => (n: string) => W(u, "classSetup", { kind: "class", course_id: cid, name: n })),
    check: async (rs, n) => { eq(await named(n), 1, "반 하나"); eq(rs.find((r) => r.status === 400)!.json.error, "같은 이름이 이미 있습니다."); } });
  // 같은 반을 두 창에서 지우기(자료 없는 반 → 지워짐) → 하나는 지우고 다른 쪽은 없음(404) 또는 그대로 성공, 반은 남지 않음
  await race(["classSetup"], { rounds: 3, ok: [1, 2],
    setup: async (i) => (ok200(await W("owner", "classSetup", { kind: "class", course_id: cid, name: `지울반${i}` })).classes as J[]).find((c) => c.name === `지울반${i}`)!.id as number,
    calls: ["adm", "owner"].map((u) => (id: number) => W(u, "classSetup", { kind: "class", course_id: cid, id, remove: true })),
    check: async (rs, id) => {
      for (const r of rs) ok(r.status === 200 || r.status === 404, `지우기 ${r.status} ${r.json.code}`);
      eq((await sql`select count(*)::int as n from class.classes where id = ${id} and active`)[0].n, 0, "반이 남지 않음");
    } });
  // 시간표 틀 한 줄을 같은 판(ver)으로 두 창에서 고치기 → 하나 200, 다른 쪽 409 · 남은 칸은 이긴 쪽 칸 그대로(섞이지 않음)
  const pick = [ids.slice(0, 3), ids.slice(3, 6)];
  await race(["slotSave"], { rounds: 4, statuses: [200, 409],
    setup: async (i) => {
      const s = (ok200(await W("ed", "slotSave", { term_id: tid, weekday: 2, start_t: `1${i}:00`, end_t: `1${i}:50`, cells: [{ class_id: ids[10] }] })).slots as J[])
        .find((x) => x.weekday === 2 && String(x.start_t).startsWith(`1${i}`))!;
      return { id: s.id as number, ver: s.ver as number, i };
    },
    calls: [0, 1].map((k) => ({ id, ver, i }: { id: number; ver: number; i: number }) =>
      W(k ? "owner" : "ed", "slotSave", { term_id: tid, id, ver, weekday: 2, start_t: `1${i}:00`, end_t: `1${i}:5${k}`, cells: pick[k].map((class_id) => ({ class_id })) })),
    check: async (rs, { id }) => {
      const k = rs.findIndex((r) => r.status === 200);
      eq((await sql`select class_id::int as c from class.slot_cells where slot_id = ${id} order by class_id`).map((r) => r.c), [...pick[k]].sort((a, b) => a - b), "이긴 쪽 칸만");
    } });
}});

Deno.test({ name: "맡은 반 확인은 요청 모양과 상관없이: from · field 없이 불러도 담당 강사는 맡은 반만(지망 · 총평 · 실행 계획 · 진도 · 반편성) · 막히면 자료 그대로 · 관리 · 원장 · 강사 연결 없는 편집은 됨", ...opts, fn: async () => {
  // t1 = A반 대수만 맡은 강사, 가상가 = A반, 가상다 = B반. 반편성은 과정의 모든 학기에서 맡은 반을 보므로, 앞 시험이 2차 학기 B반에 넣은 t1 칸을 비운다
  for (const k of ["slot_cells", "session_cells"]) await sql`update ${sql("class." + k)} set staff_id = null where class_id = ${I.B} and staff_id = ${I.S1}`;
  const wk = ok200(await W("owner", "weekSave", { term_id: I.term, category: "수학", label: "맡은 반 확인" })).id ??
    (await sql`select id::int as id from class.weeks where term_id = ${I.term} and label = '맡은 반 확인'`)[0].id;
  const row = async (sid: string) => ok200(await W("owner", "rosterList", { course_id: I.course })).rows.find((x: J) => x.student_id === sid);
  await sql`update class.enrollments set class_id = ${I.A}, status = 'active' where course_id = ${I.course} and student_id = ${I.가상가}`;
  await sql`update class.enrollments set class_id = ${I.B}, status = 'active' where course_id = ${I.course} and student_id = ${I.가상다}`;
  const st = async () => JSON.stringify([
    await sql`select student_id::text as s, class_id, status, scores, note, hope1, hope2, ver from class.enrollments where course_id = ${I.course} order by 1`,
    await sql`select student_id::text as s, k, body from class.reports where term_id = ${I.term} order by 1, 2`,
    await sql`select student_id::text as s, k, line, title, academy, home, goal from class.report_plans where term_id = ${I.term} order by 1, 2, 3`,
    await sql`select week_id, subject_id, class_id, content, important, ver from class.curriculum where week_id = ${wk} order by 1, 2, 3`]);
  const line = async (sid: string, x: J = {}) => { const r = await row(sid); return { course_id: I.course, student_id: sid, ver: r.ver, class_id: r.class_id, scores: r.scores, note: r.note, status: "active", ...x }; };
  const curr = async (subject_id: number, class_id: number) => ({ week_id: wk, subject_id, class_id, content: "가상 옛 길", important: false,
    ver: Number((await sql`select ver from class.curriculum where week_id = ${wk} and subject_id = ${subject_id} and class_id = ${class_id}`)[0]?.ver ?? 0) });
  const no: [string, () => Promise<J>][] = [
    ["hopeSave", async () => ({ term_id: I.term, student_id: I.가상다, field: "hope1", value: "서울과학고" })],
    ["reportTextSave", async () => ({ term_id: I.term, student_id: I.가상다, k: 2, body: "가상 옛 길 총평" })],
    ["reportPlanSave", async () => ({ term_id: I.term, student_id: I.가상다, k: 2, line: 1, field: "goal", value: "가상 옛 길" })],
    ["currSave", async () => await curr(I.phy, I.B)],
    ["rosterSave", async () => await line(I.가상다, { note: "가상 옛 길" })],
  ];
  const was = await st();
  for (const [a, b] of no) eq(code(await W("t1", a, await b())), [403, "not_mine"], a);
  eq(code(await W("t1", "currSave", await curr(I.phy, I.A))), [403, "not_mine"], "맡은 반이어도 맡지 않은 과목");
  eq(code(await W("t1", "rosterSave", await line(I.가상가, { class_id: null }))), [403, "not_mine"], "맡은 반 학생을 미배정으로");
  eq(await st(), was, "막히면 자료가 그대로");
  // 맡은 반은 됨
  ok200(await W("t1", "hopeSave", { term_id: I.term, student_id: I.가상가, field: "hope2", value: "경기과학고" }));
  ok200(await asReport(sql, I.term, [2], () => W("t1", "reportTextSave", { term_id: I.term, student_id: I.가상가, k: 2, body: "가상 총평" })));
  ok200(await asReport(sql, I.term, [2], () => W("t1", "reportPlanSave", { term_id: I.term, student_id: I.가상가, k: 2, line: 1, field: "goal", value: "가상 목표" })));
  ok200(await W("t1", "currSave", await curr(I.alg, I.A)));
  ok200(await W("t1", "rosterSave", await line(I.가상가, { note: "가상 맡은 반" })));
  // 관리 · 원장 · 강사 연결 없는 편집은 어느 반이든 전처럼
  await asReport(sql, I.term, [2], async () => { for (const u of ["adm", "owner", "ed"]) for (const [a, b] of no) ok200(await W(u, a, await b())); });
}});

Deno.test({ name: "맡지 않은 반에 넣기 · 옮기기(담당 강사, 원장님 결정 12-29): 칸 · 줄 · 옮기기 창 모두 됨 · 누가 했는지 남음 · 자기가 한 것은 되돌리기 · 바로잡기 됨 · 다른 반 학생 데려오기와 새 학기 반 나누기는 전처럼 막힘", ...opts, fn: async () => {
  // t1 = A반만 맡은 강사(앞 시험이 B반의 t1 칸을 비워 둠). 학생은 t1 이 [학생 넣기]로 직접 넣는다(여럿 넣어도 반은 미배정)
  const add = async (n: string) => {
    const s = ok200(await W("owner", "studentSave", { name: n }));
    eq(ok200(await W("t1", "rosterAdd", { course_id: I.course, student_ids: [s.id] })).added, 1);
    return s.id as string;
  };
  const cell = (u: string, sid: string, field: string, value: unknown, from: unknown) => W(u, "rosterSave", { course_id: I.course, student_id: sid, field, value, from });
  const list = async (u: string) => ok200(await W(u, "rosterList", { course_id: I.course }));
  const row = async (sid: string) => (await list("owner")).rows.find((x: J) => x.student_id === sid);
  const line = async (sid: string, x: J) => { const r = await row(sid); return { course_id: I.course, student_id: sid, ver: r.ver, class_id: r.class_id, scores: r.scores, note: r.note, status: "active", ...x }; };
  const move = async (u: string, sid: string, to: number | null, kind = "승급") => W(u, "classMove", { course_id: I.course, student_id: sid, to_class: to, kind, from_ver: (await row(sid)).ver });
  const undo = async (u: string) => W(u, "classUndo", { log_id: (await lastLog("roster", "class_id")).id });
  const at = async (sid: string) => (await row(sid)).class_id;
  const [a, b, c, d] = [await add("가상미배정가"), await add("가상미배정나"), await add("가상미배정다"), await add("가상미배정라")];
  // 화면이 물을 때 보는 맡은 반: 담당 강사만 자기 반, 원장 · 관리 · 강사 연결 없는 편집은 null(묻지 않음)
  eq((await list("t1")).own, [I.A]);
  eq(ok200(await W("t1", "classHistory", { course_id: I.course, student_id: a })).own, [I.A]);
  for (const u of ["owner", "adm", "ed"]) {
    eq((await list(u)).own, null, u);
    eq(ok200(await W(u, "classHistory", { course_id: I.course, student_id: a })).own, null, u);
  }
  for (const s of [a, b, c]) eq(await at(s), null, "넣기만 하면 미배정");
  // 미배정 → 맡지 않은 반: 세 길 모두 됨
  eq(ok200(await cell("t1", a, "class_id", I.B, null)).value, I.B);
  ok200(await W("t1", "rosterSave", await line(b, { class_id: I.B })));
  ok200(await move("t1", c, I.B));
  for (const s of [a, b, c]) eq(await at(s), I.B);
  // 누가 했는지: 바뀐 내역(원장 화면)에 그 선생님 이름 · 앞뒤 반
  const who = async (sid: string) => ok200(await W("owner", "classLog", { course_id: I.course, screen: "roster", student_id: sid })).rows as J[];
  const name = (await sql`select name from core.users where email = ${"b5t1@test.kr"}`)[0].name as string;
  for (const s of [a, b, c]) {
    const x = (await who(s)).find((r) => r.field_ko === "반" || r.field === "class_id")!;
    eq([x.by_name, x.before_ko, x.after_ko], [name, "빈칸", (await sql`select name from class.classes where id = ${I.B}`)[0].name], "누가 · 무엇을");
  }
  // 넣은 뒤에는 다른 반 학생: 다른 칸 · 데려오기는 막힘
  eq(code(await cell("t1", a, "note", "가상 메모", "")), [403, "not_mine"]);
  eq(code(await cell("t1", a, "class_id", I.A, I.B)), [403, "not_mine"], "되돌리기가 아닌 데려오기");
  // 자기가 넣은 것은 되돌리기 → 미배정, 되돌린 것을 다시 되돌리기 → 그 반
  ok200(await cell("t1", d, "class_id", I.B, null));
  ok200(await undo("t1")); eq(await at(d), null);
  ok200(await undo("t1")); eq(await at(d), I.B);
  ok200(await undo("t1")); eq(await at(d), null);
  // 맡은 반 학생 → 맡지 않은 반: 칸(되돌리기로 돌아옴) · 옮기기 창(바로잡기로 돌아옴)
  ok200(await cell("t1", d, "class_id", I.A, null));
  ok200(await cell("t1", d, "class_id", I.B, I.A)); eq(await at(d), I.B);
  ok200(await undo("t1")); eq(await at(d), I.A);
  ok200(await move("t1", d, I.B)); eq(await at(d), I.B);
  ok200(await move("t1", d, null, "바로잡음")); eq(await at(d), I.A);
  // 남이 옮긴 것은 되돌리기 · 바로잡기 모두 막힘
  ok200(await cell("owner", d, "class_id", I.B, I.A));
  eq(code(await undo("t1")), [403, "not_mine"], "남이 한 것 되돌리기");
  eq(ok200(await W("t1", "classLog", { course_id: I.course, screen: "roster", student_id: d })).rows.find((r: J) => r.field === "class_id").can_undo, false);
  eq(code(await move("t1", d, null, "바로잡음")), [403, "not_mine"], "남이 한 것 바로잡기");
  eq(await at(d), I.B);
  // 전과 같음: 맡은 반 · 미배정 학생의 칸은 됨, 맡은 반 학생을 미배정으로 · 다른 반 학생은 어떤 칸이든 not_mine
  const e = await add("가상미배정마");
  eq(ok200(await cell("t1", e, "note", "가상 새 메모", "")).value, "가상 새 메모");
  eq(ok200(await cell("t1", e, "alg", 12, null)).value, 12);
  eq(ok200(await cell("t1", e, "homeroom_staff_id", I.S1, null)).value, I.S1);
  eq(ok200(await cell("t1", e, "status", "left", "active")).value, "left");
  ok200(await W("t1", "classUndo", { log_id: (await lastLog("roster", "status")).id }));
  eq((await row(e)).status, "active");
  eq(ok200(await cell("t1", e, "class_id", I.A, null)).value, I.A);
  eq(code(await cell("t1", e, "class_id", null, I.A)), [403, "not_mine"]);
  eq(code(await cell("t1", I.가상다, "class_id", I.A, I.B)), [403, "not_mine"], "다른 반 학생을 내 반으로");
  eq(code(await cell("t1", I.가상다, "status", "left", "active")), [403, "not_mine"], "다른 반 학생 그만둠");
  const no = await move("t1", I.가상다, I.A);
  eq([no.status, no.json.error], [403, "B반은 선생님이 맡은 반이 아니어서 이 학생을 옮길 수 없습니다. B반 담당 선생님이나 실전특강 관리 선생님께 요청하세요."], "막힌 까닭 · 누구에게 부탁할지");
  // 관리 · 강사 연결 없는 편집: 미배정 학생을 어느 반에나, 다른 반으로도
  for (const u of ["adm", "ed"]) {
    const k = await add(`가상미배정${u}`);
    eq(ok200(await cell(u, k, "class_id", I.B, null)).value, I.B);
    eq(ok200(await cell(u, k, "class_id", I.A, I.B)).value, I.A);
  }
  // 새 학기 반 나누기의 저장 · 적용은 전처럼 관리 권한만
  for (const [x, y] of [["nextPlace", { term_id: I.term, next_term_id: I.term, rows: [] }], ["nextApply", { next_term_id: I.term }]] as [string, J][]) eq(code(await W("t1", x, y)), [403, "forbidden"], x);
}});

Deno.test({ name: "회차 삭제(총괄 결정 12-31): 값을 모두 비운 기록 줄만 남으면 삭제 · 칸 비우기 · 휴강도 됨 · 값이 하나라도 있으면(적극성 등급 · 교재 포함) 막음 · 복습 점수가 붙은 회차는 수를 알려 주고, 본 수와 다르면 409", ...opts, fn: async () => {
  const cells = [{ class_id: I.A, subject_id: I.alg, staff_id: I.S1 }, { class_id: I.B, subject_id: I.phy, staff_id: I.S2 }];
  const make = async (on_date: string) => { ok200(await W("owner", "sessionSave", { term_id: I.term, on_date, start_t: "09:00", end_t: "10:00", week_label: "", cells })); return (await term()).sessions.find((x: J) => x.on_date === on_date).id as number; };
  const put = async (sid: number, field: string, value: unknown) => ok200(await W("owner", "recordSave", { session_id: sid, class_id: I.A, student_id: I.가상가, field, value }));
  const del = async (sid: number, more: J = {}) => await W("owner", "sessionDelete", { term_id: I.term, id: sid, ...more });
  const left = async (sid: number) => (await sql`select count(*)::int as n from class.records where session_id = ${sid}`)[0].n;
  const a = await make("2025-04-05");
  for (const [f, v, none] of [["att", "출석", null], ["book", true, false], ["act_g", "A", null], ["test", 0, null]] as [string, unknown, unknown][]) {
    await put(a, f, v);
    eq(code(await del(a)), [400, "bad_request"], `${f} 값이 있음`);
    eq((await W("owner", "sessionCellSave", { term_id: I.term, session_id: a, class_id: I.A, remove: true })).status, 400, `${f} 값이 있는 칸 비우기`);
    await put(a, f, none);
  }
  eq(await left(a), 1, "비운 줄이 남아 있음");
  const s0 = await sess(a);
  ok200(await W("owner", "sessionSave", { term_id: I.term, id: a, ver: s0.ver, on_date: "2025-04-05", kind: "holiday", week_label: "" }));
  ok200(await del(a, { rev: 0 })); // 복습 점수가 없는 보통 회차: 화면은 0 을 보낸다
  eq([await sess(a), await left(a)], [undefined, 0]);
  // 복습 점수가 붙은 회차: 값이 있는 줄만 셈(응시만 남은 빈 줄은 빼고)
  const b = await make("2025-04-12"), rv = (st: string, more: J) => W("owner", "reviewSave", { term_id: I.term, subject_id: I.alg, student_id: st, no: 1, session_id: b, ...more });
  eq((await sess(b)).rev, undefined, "0 이면 칸을 더하지 않음");
  ok200(await rv(I.가상가, { score: 88 })); ok200(await rv(I.가상나, { state: "미응시" })); ok200(await rv(I.가상다, { score: 70 })); ok200(await rv(I.가상다, { score: null }));
  eq((await sess(b)).rev, 2);
  const no = await del(b, { rev: 1 });
  eq([no.status, no.json.code], [409, "conflict"]); ok(String(no.json.error).includes("지금 2개"), no.json.error);
  ok(await sess(b), "삭제하지 않음");
  ok200(await del(b, { rev: 2 }));
  eq((await sql`select score::float as score, state, session_id from class.review_scores where term_id = ${I.term} and student_id = any(${[I.가상가, I.가상나]}::uuid[]) order by score nulls last`).map((r) => ({ ...r })),
    [{ score: 88, state: "응시", session_id: null }, { score: null, state: "미응시", session_id: null }], "점수는 남고 날짜만 없어짐");
  await sql`delete from class.review_scores where term_id = ${I.term}`;
}});

Deno.test({ name: "되돌리기와 적극성 등급: 줄을 만든 기록을 되돌려도 다른 분이 넣은 등급은 남음 · 등급을 되돌린 것을 다시 되돌리면 그 등급", ...opts, fn: async () => {
  const cells = [{ class_id: I.A, subject_id: I.alg, staff_id: I.S1 }];
  ok200(await W("owner", "sessionSave", { term_id: I.term, on_date: "2025-04-19", start_t: "09:00", end_t: "10:00", week_label: "", cells }));
  const sid = (await term()).sessions.find((x: J) => x.on_date === "2025-04-19").id as number;
  const put = async (u: string, field: string, value: unknown) => ok200(await W(u, "recordSave", { session_id: sid, class_id: I.A, student_id: I.가상나, field, value }));
  const row = async () => (await sql`select att, act_g from class.records where session_id = ${sid} and student_id = ${I.가상나}`).map((r) => ({ ...r }));
  const undo = async (f: string) => ok200(await W("owner", "classUndo", { log_id: (await lastLog("record", f)).id }));
  await put("owner", "att", "지각"); await put("t1", "act_g", "B");
  await undo("att");
  eq(await row(), [{ att: null, act_g: "B" }], "다른 분이 넣은 등급은 남음");
  await undo("act_g"); eq(await row(), [{ att: null, act_g: null }]);
  await undo("act_g"); eq(await row(), [{ att: null, act_g: "B" }], "되돌린 것을 다시 되돌림");
}});

Deno.test({ name: "앞 학기에만 맡은 선생님(총괄 결정 12-31): 이 학기 시간표 · 주간 기록 · 복습 점수 · 회차 빼기 · 진도 · 지망 · 총평을 못 고침 · 자기 학기는 그대로 · 어느 학기에도 칸이 없는 편집 · 관리는 제한 없음 · 새 학기 준비 중", ...opts, fn: async () => {
  await W("owner", "classSetup", { kind: "term", course_id: I.course, name: "가상 뒤 학기", starts_on: "2025-08-01", ends_on: "2025-12-31" });
  const T2 = (ok200(await W("owner", "classMeta")).terms as J[]).find((t) => t.name === "가상 뒤 학기")!.id as number;
  const ct = async (u: string, id = T2) => ok200(await W(u, "classTerm", { term_id: id }));
  const slotB = { term_id: T2, weekday: 6, start_t: "10:00", end_t: "11:00" };
  // 새 학기 준비 중(시간표에 선생님이 하나도 없음): 전처럼 제한 없음 — 시간대도 만들고 진도도 씀
  ok200(await W("owner", "weekSave", { term_id: T2, category: "수학" }));
  const wk = (await ct("owner")).weeks[0].id;
  const curr = (u: string, cls: number, from: string, v: string) => W(u, "currSave", { week_id: wk, subject_id: I.alg, class_id: cls, field: "content", value: v, from });
  ok200(await curr("t1", I.A, "", "가상 준비"));
  const prep = ok200(await W("t1", "slotSave", { ...slotB, weekday: 1, cells: [{ class_id: I.A, subject_id: I.alg }] })).slots[0];
  ok200(await W("t1", "slotDelete", { term_id: T2, id: prep.id }));
  eq((await ct("t1")).own_else, true, "다른 학기에 맡은 칸이 있음");
  for (const u of ["ed", "v"]) eq((await ct(u)).own_else, undefined, u);
  // 이 학기는 t2 만 맡음
  const cells = [{ class_id: I.A, subject_id: I.alg, staff_id: I.S2 }, { class_id: I.B, subject_id: I.phy, staff_id: I.S2 }];
  const slot = ok200(await W("ed", "slotSave", { ...slotB, cells })).slots[0];
  const ses = ok200(await W("ed", "sessionSave", { term_id: T2, on_date: "2025-08-02", start_t: "10:00", end_t: "11:00", week_label: "1주차", cells })).sessions[0];
  const rec = (u: string, v: unknown, from: unknown) => W(u, "recordSave", { session_id: ses.id, class_id: I.A, student_id: I.가상가, field: "test", value: v, from });
  const blocked: [string, J][] = [
    ["slotSave", { ...slotB, weekday: 0 }], ["slotSave", { ...slotB, id: slot.id, ver: slot.ver, end_t: "12:00" }], ["slotDelete", { term_id: T2, id: slot.id }],
    ["slotCellSave", { term_id: T2, slot_id: slot.id, class_id: I.A, field: "note", value: "x", from: "" }],
    ["sessionSave", { term_id: T2, on_date: "2025-08-09", start_t: "10:00", end_t: "11:00", week_label: "2주차" }],
    ["sessionSave", { term_id: T2, id: ses.id, ver: ses.ver, on_date: "2025-08-03", start_t: "10:00", end_t: "11:00", week_label: "1주차" }],
    ["sessionDelete", { term_id: T2, id: ses.id }], ["sessionsFromSlots", { term_id: T2, week_label: "2주차", dates: { "6": "2025-08-09" } }],
    ["sessionCellSave", { term_id: T2, session_id: ses.id, class_id: I.A, field: "note", value: "x", from: "" }],
    ["recordSave", { session_id: ses.id, class_id: I.A, student_id: I.가상가, field: "test", value: 5 }], ["recordsPaste", { session_id: ses.id, class_id: I.A, field: "hw", rows: [{ student_id: I.가상가, value: "A" }] }],
    ["reviewSave", { term_id: T2, subject_id: I.alg, student_id: I.가상가, no: 1, score: 50 }], ["reviewPaste", { term_id: T2, subject_id: I.alg, no: 1, rows: [{ student_id: I.가상가, score: 50 }] }],
    ["mockSkipSave", { term_id: T2, mock_id: 1, student_id: I.가상가, skip: true }],
    ["hopeSave", { term_id: T2, student_id: I.가상가, field: "hope1", value: "서울과학고", from: "" }], ["reportTextSave", { term_id: T2, student_id: I.가상가, k: 1, body: "x", from: "" }],
    ["currSave", { week_id: wk, subject_id: I.alg, class_id: I.A, field: "content", value: "x", from: "가상 준비" }],
  ];
  const snap = async () => (await sql`select md5(string_agg(x, '|' order by x)) as h from (select t::text as x from class.records t union all select t::text from class.curriculum t union all select t::text from class.session_cells t
    union all select t::text from class.sessions t union all select t::text from class.slots t union all select t::text from class.slot_cells t union all select t::text from class.review_scores t) z`)[0].h;
  const pre = await snap();
  for (const [a, b] of blocked) eq(code(await W("t1", a, b)), [403, "not_mine"], a);
  eq((await W("t1", "slotSave", { ...slotB, weekday: 0 })).json.error, "이 학기 시간표에 맡은 칸이 없어 고칠 수 없습니다. 실전특강 관리 선생님께 요청하세요.");
  eq(await snap(), pre, "하나도 바뀌지 않음");
  // 맡은 선생님 · 어느 학기에도 칸이 없는 편집 · 관리는 전처럼
  ok200(await rec("t2", 61, null)); ok200(await rec("ed", 62, 61)); ok200(await rec("adm", 63, 62));
  eq(code(await W("t1", "classUndo", { log_id: (await lastLog("record", "test")).id })), [403, "not_mine"], "되돌리기도 같은 범위");
  ok200(await W("t2", "reviewSave", { term_id: T2, subject_id: I.alg, student_id: I.가상가, no: 1, score: 50 }));
  ok200(await W("ed", "reviewSave", { term_id: T2, subject_id: I.alg, student_id: I.가상가, no: 1, score: 51 }));
  // 자기 학기(1차)는 그대로
  ok200(await W("t1", "recordSave", { session_id: I.s1, class_id: I.A, student_id: I.가상가, field: "test", value: 64 }));
  ok200(await W("t1", "reviewSave", { term_id: I.term, subject_id: I.alg, student_id: I.가상가, no: 1, score: 52 }));
  // 이 학기 칸을 하나 맡으면 바로 됨(그 칸만)
  ok200(await W("adm", "sessionCellSave", { term_id: T2, session_id: ses.id, class_id: I.A, field: "staff_id", value: I.S1, from: I.S2 }));
  ok200(await rec("t1", 65, 63));
  eq(code(await W("t1", "sessionCellSave", { term_id: T2, session_id: ses.id, class_id: I.B, field: "note", value: "x", from: "" })), [403, "not_mine"], "남의 칸은 전처럼 막음");
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
