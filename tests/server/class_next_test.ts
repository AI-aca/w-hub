// 실전특강 반편성 서버 시험(로컬 Postgres, db_reset 후): 반 설정 정원·석차 묶음 · classBoard(now·next) · 반 이동 바로잡음 · 새학기 예정 nextPlace · nextPreview · nextApply.
// 짜임 문서 5·6절 · 부록 A6 · 0040(class.next_places, 바로잡음). 날짜는 오늘 기준으로 만든다(어느 날 돌려도 같은 뜻).
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { race, watch } from "./race.ts";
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
async function call(body: J): Promise<{ status: number; json: J }> {
  const res = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string) => (await call({ action: "login", credential: await googleToken({ email, name: email }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };
const T: Record<string, string> = {};
const W = (u: string, action: string, b: J = {}) => call({ action, token: T[u], ws: "weiz", ...b });
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
const day = (n: number) => new Date(Date.now() + 9 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
const I: J = { name: {} };
const enr = async (cid: number, sid: string) => (await sql`select class_id::int as class_id, status, ver::int as ver from class.enrollments where course_id = ${cid} and student_id = ${sid}`)[0];
const moves = async (cid: number, sid: string) => (await sql`select on_date::text as d, from_class::int as f, to_class::int as t, kind from class.class_moves
  where course_id = ${cid} and student_id = ${sid} order by on_date, id`).map((m) => [m.d, m.f, m.t, m.kind]);
const board = (b: J = {}) => W("owner", "classBoard", { term_id: I.t1, ...b });
const place = async (rows: J[], b: J = {}) => {
  const from = ok200(await board({ view: "next", next_term_id: b.next_term_id ?? I.tB })).from;
  return W("owner", "nextPlace", { term_id: I.t1, next_term_id: I.tB, rows, from, ...b });
};

Deno.test({ name: "준비: 과정 A(반 P·Q 한 묶음, 학기 1차·2차(지난)·3차(앞날)) · 과정 B(반 W1·W2, 학기 지난 시작) · 학생 넷 · 복습 점수로 석차", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  for (const a of ["class", "scores_weekly"]) await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = ${a}`;
  for (const [u, areas] of [["cv", ["class"]], ["tch", ["class", "scores_weekly"]]] as [string, string[]][]) {
    await login(`${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, status: "approved",
      memberships: areas.map((area) => ({ workspace_id: "weiz", area, role: u === "cv" ? "viewer" : "editor" })) }));
    T[u] = await login(`${u}@test.kr`);
  }
  for (const n of ["가상 과정A", "가상 과정B"]) ok200(await W("owner", "classSetup", { kind: "course", name: n }));
  const m0 = ok200(await W("owner", "classMeta"));
  I.A = m0.courses.find((c: J) => c.name === "가상 과정A").id; I.B = m0.courses.find((c: J) => c.name === "가상 과정B").id;
  for (const [cid, name, s, e] of [[I.A, "1차", "2026-09-01", "2026-12-31"], [I.A, "2차", day(-3), day(60)], [I.A, "3차", day(30), day(90)], [I.B, "B1차", day(-5), day(80)]] as [number, string, string, string][]) {
    ok200(await W("owner", "classSetup", { kind: "term", course_id: cid, name, starts_on: s, ends_on: e }));
  }
  ok200(await W("owner", "classSetup", { kind: "subject", course_id: I.A, name: "대수", category: "수학" }));
  // 석차를 복습 점수로 만든다 → 엑셀 방식 규칙(새 과정 기본은 위클리테스트 · 과목별 모의라 복습 점수를 읽지 않음, 항목 186)
  ok200(await W("owner", "rulesSave", { course_id: I.A, weights: { att: 5, book: 5, beh: 10, hw: 15, act: 5, test: 25, mock: 35 }, cat_weights: { 수학: 60, 과학: 40 }, hw_scale: { A: 100, B: 60, C: 20, D: 0 }, note_penalty: 0,
    alert: { drop: 15, gap: 20, rep: 2, days: 7 }, mock_default: {}, mock_mode: "avg", act_mode: "grade", test_mode: "review" }));
  for (const [cid, n] of [[I.A, "P반"], [I.A, "Q반"], [I.B, "W1"], [I.B, "W2"]] as [number, string][]) ok200(await W("owner", "classSetup", { kind: "class", course_id: cid, name: n }));
  const m = ok200(await W("owner", "classMeta"));
  const tm = (n: string) => m.terms.find((x: J) => x.name === n).id, cl = (n: string) => m.classes.find((x: J) => x.name === n);
  I.t1 = tm("1차"); I.t2 = tm("2차"); I.t3 = tm("3차"); I.tB = tm("B1차");
  I.P = cl("P반").id; I.Q = cl("Q반").id; I.W1 = cl("W1").id; I.W2 = cl("W2").id;
  I.sub = m.subjects.find((x: J) => x.name === "대수").id;
  ok200(await W("owner", "sessionSave", { term_id: I.t1, on_date: "2026-09-05", start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [{ class_id: I.P, subject_id: I.sub }, { class_id: I.Q, subject_id: I.sub }] }));
  for (const [n, cls, rv] of [["가", I.P, 90], ["나", I.P, 70], ["다", I.Q, 80], ["라", I.Q, 60]] as [string, number, number][]) {
    const s = ok200(await W("owner", "studentSave", { name: `가상${n}` }));
    ok200(await W("owner", "rosterAdd", { course_id: I.A, student_ids: [s.id] }));
    ok200(await W("owner", "rosterSave", { course_id: I.A, student_id: s.id, field: "class_id", value: cls }));
    ok200(await W("owner", "rosterSave", { course_id: I.A, student_id: s.id, field: "alg", value: rv / 10 }));
    await sql`insert into class.review_scores (term_id, subject_id, student_id, no, score, class_id) values (${I.t1}, ${I.sub}, ${s.id}, 1, ${rv}, ${cls})`;
    I[n] = s.id; I.name[s.id] = n;
  }
}});

Deno.test({ name: "반 설정: 정원(새 반 기본 20)·석차 묶음 저장 · classMeta 에 보임 · 값 검사", ...opts, fn: async () => {
  const m = ok200(await W("owner", "classMeta"));
  eq(m.classes.find((x: J) => x.id === I.W1).cap, 20, "새 반 정원 기본 20(0040)");
  for (const id of [I.P, I.Q]) ok200(await W("owner", "classSetup", { kind: "class", course_id: I.A, id, name: id === I.P ? "P반" : "Q반", rank_grp: "묶음" }));
  ok200(await W("owner", "classSetup", { kind: "class", course_id: I.B, id: I.W1, name: "W1", cap: 2 }));
  eq((await W("owner", "classSetup", { kind: "class", course_id: I.B, id: I.W1, name: "W1", cap: 201 })).status, 400);
  const k = ok200(await W("owner", "classMeta")).classes;
  eq([k.find((x: J) => x.id === I.P).rank_grp, k.find((x: J) => x.id === I.W1).cap, k.find((x: J) => x.id === I.W2).cap], ["묶음", 2, 20]);
  ok200(await W("owner", "classSetup", { kind: "class", course_id: I.B, id: I.W2, name: "W2", cap: "" }));
  eq(ok200(await W("owner", "classMeta")).classes.find((x: J) => x.id === I.W2).cap, null, "비우면 정원 없음");
}});

Deno.test({ name: "classBoard now: 반마다 인원 · 합친 석차(묶음 P·Q) · 최종 · 입학 점수 · 성적 열람 없으면 석차 없음", ...opts, fn: async () => {
  const d = ok200(await board());
  eq(d.classes.filter((k: J) => k.id === I.P || k.id === I.Q).map((k: J) => [k.name, k.count, k.rank_grp]), [["P반", 2, "묶음"], ["Q반", 2, "묶음"]]);
  // 최종 = 출결·교재·태도 100(기록 없음) + 빈 과제 B 60 × 15%(총괄 결정 01-01) + 복습 × 25%(적극성 0) = 29 + 0.25 × 복습. 이 학기에 본 모의고사가 없어 모의 몫 35 를 빼고 65 로 나눔(원장님 12-31)
  eq(d.rows.map((r: J) => [I.name[r.student.id], r.class_id, r.rank, r.final.toFixed(6), r.entry.alg]),
    ([["가", I.P, 1, 51.5, 9], ["나", I.P, 3, 46.5, 7], ["다", I.Q, 2, 49, 8], ["라", I.Q, 4, 44, 6]] as [string, number, number, number, number][]).map(([n, k, rk, f, a]) => [n, k, rk, (f / 0.65).toFixed(6), a]));
  ok("school_name" in d.rows[0].student && "center_id" in d.rows[0].student, "Student 모양");
  const v = ok200(await W("cv", "classBoard", { term_id: I.t1 }));
  eq([v.scores, v.rows.every((r: J) => r.rank === null && r.final === null)], [false, true]);
  eq((await W("cv", "classBoard", { term_id: I.t1, view: "next", next_term_id: I.tB })).status, 403, "새학기 보기는 성적 열람 필요");
}});

Deno.test({ name: "반 이동 바로잡음: 바로 앞 줄만 · 그 줄의 옛 반으로 · 두 줄 모두 없던 것으로 셈 · fixes", ...opts, fn: async () => {
  const mv = async (b: J) => W("owner", "classMove", { course_id: I.A, student_id: I.라, from_ver: (await enr(I.A, I.라)).ver, ...b });
  eq((await mv({ kind: "바로잡음" })).json.code, "no_fix", "이동이 없으면 바로잡을 것 없음");
  const a = ok200(await mv({ kind: "승급", to_class: I.P, on_date: day(-2) }));
  eq((await mv({ kind: "바로잡음", to_class: I.W1 })).status, 400, "옛 반이 아닌 반");
  const f = ok200(await mv({ kind: "바로잡음" }));
  eq([f.class_id, f.move.kind, f.move.from_class, f.move.to_class, f.move.fixes], [I.Q, "바로잡음", I.P, I.Q, a.move.id]);
  eq((await mv({ kind: "바로잡음" })).json.code, "no_fix", "바로잡음을 다시 바로잡지 않음");
  // 잘못 옮긴 동안(어제)에도 Q반으로 셈 · 반 이력에는 두 줄이 남고 fixes 로 이어짐
  const y = ok200(await board({ on_date: day(-1) }));
  eq(y.rows.find((r: J) => r.student.id === I.라).class_id, I.Q);
  eq(y.rows.find((r: J) => r.student.id === I.라).moves.map((x: J) => [x.kind, x.fixes]), [["승급", null], ["바로잡음", a.move.id]]);
  const h = ok200(await W("owner", "rosterHistory", { course_id: I.A })).moves.filter((x: J) => x.student_id === I.라);
  eq(h.map((x: J) => x.fixes), [null, a.move.id]);
}});

Deno.test({ name: "바로잡은 뒤 그보다 앞 날짜로 다시 옮김: 바로잡음의 짝이 바뀌지 않아 잘못 옮겼던 반이 되살아나지 않음", ...opts, fn: async () => {
  // 30일 전 P→Q(잘못) · 21일 전 바로잡음 · 그 뒤 26일 전 날짜로 P→R (글의 예: 12-01 W1→W2 · 12-10 바로잡음 · 12-05 날짜로 W1→W3)
  ok200(await W("owner", "classSetup", { kind: "class", course_id: I.A, name: "R반" }));
  const R = ok200(await W("owner", "classMeta")).classes.find((x: J) => x.name === "R반").id;
  const s = ok200(await W("owner", "studentSave", { name: "가상되옮김" })).id;
  ok200(await W("owner", "rosterAdd", { course_id: I.A, student_ids: [s] })); ok200(await W("owner", "rosterSave", { course_id: I.A, student_id: s, field: "class_id", value: I.P }));
  const mv = async (b: J) => ok200(await W("owner", "classMove", { course_id: I.A, student_id: s, from_ver: (await enr(I.A, s)).ver, ...b }));
  const a = await mv({ kind: "승급", to_class: I.Q, on_date: day(-30) }); await mv({ kind: "바로잡음", on_date: day(-21) });
  await mv({ kind: "승급", to_class: R, on_date: day(-26) });
  const at = async (n: number) => ok200(await board({ on_date: day(n) })).rows.find((r: J) => r.student.id === s);
  const got = []; for (const n of [-31, -30, -27, -26, -22, -21, 0]) got.push((await at(n)).class_id);
  eq(got, [I.P, I.P, I.P, R, R, R, R]); eq((await enr(I.A, s)).class_id, R);
  eq((await at(0)).moves.map((x: J) => [x.kind, x.fixes]), [["승급", null], ["승급", null], ["바로잡음", a.move.id]]);
  await sql`delete from class.class_moves where course_id = ${I.A} and student_id = ${s}`; await sql`delete from class.enrollments where course_id = ${I.A} and student_id = ${s}`; await sql`delete from class.classes where id = ${R}`;
}});

Deno.test({ name: "nextPlace: from 충돌 · 겹침·남의 반·수강생 아님 거절 · 정원 넘침은 경고 · 비우면 지움 · 같은 값은 안 씀", ...opts, fn: async () => {
  const from0 = ok200(await board({ view: "next", next_term_id: I.tB })).from;
  const c = ok200(await W("owner", "nextPlace", { term_id: I.t1, next_term_id: I.tB, rows: [{ student_id: I.가, class_id: I.W1 }], from: "x" }));
  eq([c.conflict, c.rows, c.from], [true, [], from0]);
  eq((await place([{ student_id: I.가, class_id: I.W1 }, { student_id: I.가, class_id: I.W2 }])).json.code, "dup_student", "두 반 겹침");
  eq((await place([{ student_id: I.가, class_id: I.P }])).status, 400, "다음 학기 과정의 반이 아님");
  const out = ok200(await W("owner", "studentSave", { name: "가상밖" })).id;
  eq((await place([{ student_id: out, class_id: I.W1 }])).status, 400, "이번 과정 수강생이 아님");
  eq((await W("tch", "nextPlace", { term_id: I.t1, next_term_id: I.tB, rows: [{ student_id: I.가, class_id: I.W1 }], from: from0 })).status, 403, "관리 권한");
  eq((await sql`select count(*)::int as n from class.next_places`)[0].n, 0, "거절된 저장은 하나도 안 씀");
  const s = ok200(await place([{ student_id: I.가, class_id: I.W1 }, { student_id: I.나, class_id: I.W1 }, { student_id: I.다, class_id: I.W1, paused: true }, { student_id: I.라, class_id: I.W2 }]));
  eq([s.saved, s.removed, s.warnings], [4, 0, [{ class_id: I.W1, name: "W1", count: 3, cap: 2 }]], "정원 2 에 3명 — 막지 않고 경고");
  eq(ok200(await place([{ student_id: I.라, class_id: I.W2 }])).saved, 0, "같은 값은 쓰지 않음");
  ok200(await place([{ student_id: I.라, class_id: null }]));
  eq(ok200(await place([{ student_id: I.라, class_id: I.W2 }])).saved, 1);
  const n = ok200(await board({ view: "next", next_term_id: I.tB }));
  eq(n.rows.map((r: J) => [I.name[r.student.id], r.rank, r.now_class, r.next_class, r.next_paused, r.applied]),
    [["가", 1, I.P, I.W1, false, false], ["다", 2, I.Q, I.W1, true, false], ["나", 3, I.P, I.W1, false, false], ["라", 4, I.Q, I.W2, false, false]]);
  eq(n.target.classes.map((k: J) => [k.name, k.count, k.cap, k.over]), [["W1", 3, 2, true], ["W2", 1, null, false]]);
  eq(n.warnings.length, 1);
  // total = 수강생 모두(반이 없는 학생도 · 그만둔 학생은 빼고), rows = 그 가운데 반이 있는 학생
  eq([n.total, n.rows.length], [4, 4]);
  await sql`insert into class.enrollments (course_id, student_id) values (${I.A}, ${out})`;
  const n2 = ok200(await board({ view: "next", next_term_id: I.tB }));
  eq([n2.total, n2.rows.length], [5, 4], "반이 없는 학생은 total 에만");
  await sql`update class.enrollments set status = 'left' where course_id = ${I.A} and student_id = ${out}`;
  eq(ok200(await board({ view: "next", next_term_id: I.tB })).total, 4, "그만둔 학생은 세지 않음");
  await sql`delete from class.enrollments where course_id = ${I.A} and student_id = ${out}`;
}});

Deno.test({ name: "지난 학기 · 시작일 없는 학기에는 저장도 적용도 하지 않음(예정이 이미 있어도)", ...opts, fn: async () => {
  for (const [name, s, e] of [["지난 학기", "2026-03-01", "2026-06-30"], ["날짜 없는 학기", null, null]] as [string, string | null, string | null][]) {
    const [t] = await sql`insert into class.terms (course_id, name, sort, starts_on, ends_on) values (${I.B}, ${name}, 90, ${s}, ${e}) returning id::int as id`;
    const r = await place([{ student_id: I.가, class_id: I.W1 }], { next_term_id: t.id });
    eq([r.status, r.json.code], [400, "not_next"], `${name} 저장`);
    // 앞 판에서 저장된 예정이 남아 있어도 적용하지 않음
    await sql`insert into class.next_places (term_id, student_id, class_id, from_term_id, updated_by) values (${t.id}, ${I.가}, ${I.W1}, ${I.t1}, 'test')`;
    const before = await sql`select * from class.enrollments order by 1, 2`, a = await W("owner", "nextApply", { next_term_id: t.id });
    eq([a.status, a.json.code], [400, "not_next"], `${name} 적용`);
    eq(JSON.stringify(await sql`select * from class.enrollments order by 1, 2`), JSON.stringify(before), "수강 등록은 그대로");
    await sql`delete from class.terms where id = ${t.id}`;
  }
}});

Deno.test({ name: "nextPreview · nextApply: 시작일 전 거절 · 등록·휴회 · 두 번 적용해도 같음 · 같은 과정 다음 학기는 새학기 줄 · 시작 뒤 옮긴 학생은 건너뜀", ...opts, fn: async () => {
  const p = ok200(await W("cv", "nextPreview", { next_term_id: I.tB }));
  eq([p.can_apply, p.summary], [true, { made: 4, moved: 0, paused: 1, same: 0, skipped: 0 }]);
  eq([p.classes.map((k: J) => [k.name, k.count, k.cap, k.over]), p.warnings.map((w: J) => w.name)], [[["W1", 3, 2, true], ["W2", 1, null, false]], ["W1"]], "미리 보기에도 넘친 반");
  eq(p.changes.map((c: J) => [I.name[c.student_id], c.action, c.to_class, c.pause]).sort(),
    [["가", "등록", I.W1, false], ["나", "등록", I.W1, false], ["다", "등록", I.W1, true], ["라", "등록", I.W2, false]]);
  eq((await W("cv", "nextApply", { next_term_id: I.tB })).status, 403);
  const wait = async (term: number) => ok200(await W("cv", "classTerm", { term_id: term })).next_wait ?? null; // 화면 알림 '반 예정 n명이 아직 적용 전'
  eq(await wait(I.tB), 4, "시작한 학기 · 적용 전 = 4명");
  // 시작일 전(과정 A 3차, 30일 뒤)
  ok200(await place([{ student_id: I.나, class_id: I.Q }], { next_term_id: I.t3 }));
  eq((await W("owner", "nextApply", { next_term_id: I.t3 })).json.code, "not_started");
  eq(await wait(I.t3), null, "시작일 전에는 알림 없음");
  ok200(await place([{ student_id: I.나, class_id: null }], { next_term_id: I.t3 }));
  // 과정 B: 네 명 등록, 다는 휴회(시작일 휴회 줄)
  const a = ok200(await W("owner", "nextApply", { next_term_id: I.tB }));
  eq([a.made, a.moved, a.paused, a.same, a.skipped], [4, 0, 1, 0, []]);
  eq(await wait(I.tB), null, "적용 뒤 알림 없음");
  eq(await enr(I.B, I.다), { class_id: I.W1, status: "paused", ver: 1 });
  eq(await moves(I.B, I.다), [[day(-5), I.W1, I.W1, "휴회"]]);
  const snap = async () => (await sql`select (select count(*)::int from class.class_moves where course_id = ${I.B}) as m,
    (select json_agg(json_build_array(student_id, class_id, status, ver) order by student_id) from class.enrollments where course_id = ${I.B}) as e`)[0];
  const s0 = await snap();
  const a2 = ok200(await W("owner", "nextApply", { next_term_id: I.tB }));
  eq([a2.made, a2.moved, a2.paused, a2.same], [0, 0, 0, 4], "두 번째는 바뀔 것 없음");
  eq(await snap(), s0, "DB 도 그대로");
  eq(ok200(await board({ view: "next", next_term_id: I.tB })).rows.every((r: J) => r.applied), true);
  // 같은 과정의 다음 학기(2차, 사흘 전 시작): 가 P → Q 는 시작일 날짜의 새학기 줄, 나는 시작 뒤(어제) 옮겨서 건너뜀
  ok200(await W("owner", "classMove", { course_id: I.A, student_id: I.나, to_class: I.Q, kind: "기타", on_date: day(-1), from_ver: (await enr(I.A, I.나)).ver }));
  ok200(await place([{ student_id: I.가, class_id: I.Q }, { student_id: I.나, class_id: I.P }], { next_term_id: I.t2 }));
  eq(await wait(I.t2), 1, "건너뛸 학생(나)은 세지 않음");
  const b = ok200(await W("owner", "nextApply", { next_term_id: I.t2 }));
  eq(await wait(I.t2), null);
  eq([b.made, b.moved, b.skipped.map((x: J) => I.name[x.student_id])], [0, 1, ["나"]]);
  eq((await moves(I.A, I.가)).at(-1), [day(-3), I.P, I.Q, "새학기"]);
  eq((await enr(I.A, I.가)).class_id, I.Q);
  const b2 = ok200(await W("owner", "nextApply", { next_term_id: I.t2 }));
  eq([b2.moved, b2.same, b2.skipped.length], [0, 1, 1], "다시 적용: 가는 그대로, 나는 여전히 건너뜀");
}});

Deno.test({ name: "다른 과정의 다음 학기: 예정이 없는 학생은 알리기만(out) · 이미 그 과정에 있으면 그대로(keep) · 뒤늦게 넣고 다시 적용하면 등록 · 담당 강사는 보기만", ...opts, fn: async () => {
  const see = (L: J[]) => L.map((x) => [I.name[x.student_id], x.what, x.class_id]).sort();
  const pv = async (u = "owner") => ok200(await W(u, "nextPreview", { next_term_id: I.tB, term_id: I.t1 })).unplanned as J[];
  eq(await pv(), []);
  ok200(await place([{ student_id: I.라, class_id: null }]));
  eq(see(await pv()), [["라", "keep", I.W2]]);
  await sql`delete from class.class_moves where course_id = ${I.B} and student_id = ${I.라}`; await sql`delete from class.enrollments where course_id = ${I.B} and student_id = ${I.라}`;
  eq(see(await pv("tch")), [["라", "out", null]]);
  const old = await enr(I.A, I.라), a = ok200(await W("owner", "nextApply", { term_id: I.t1, next_term_id: I.tB }));
  eq([a.made, a.dropped, see(a.unplanned)], [0, 0, [["라", "out", null]]]);
  eq([await enr(I.B, I.라), await enr(I.A, I.라)], [undefined, old], "두 과정 어디도 바뀌지 않음");
  ok200(await place([{ student_id: I.라, class_id: I.W2 }]));
  const b = ok200(await W("owner", "nextApply", { term_id: I.t1, next_term_id: I.tB }));
  eq([b.made, b.same, b.unplanned, (await enr(I.B, I.라)).class_id], [1, 3, [], I.W2]);
  eq((await W("tch", "nextApply", { term_id: I.t1, next_term_id: I.tB })).status, 403);
  eq((await W("owner", "nextPreview", { term_id: 999999, next_term_id: I.t2 })).status, 404);
}});

// 새 학기에서 빠짐(원장님 결정 12-31): 1차 · 2차가 같은 과정, 2차는 사흘 전 시작. 2차 반 예정이 없는 학생은 2차 시작일로 반이 비고 1차는 그대로
const D: J = {};
const dMoves = (n: string) => moves(D.c, D[n]);
const dRow = async (n: string) => ok200(await W("owner", "rosterList", { course_id: D.c, term_id: D.t2 })).rows.find((r: J) => r.student_id === D[n]);
const dPv = async () => ok200(await W("owner", "nextPreview", { term_id: D.t1, next_term_id: D.t2 }));
const dApply = async () => ok200(await W("owner", "nextApply", { term_id: D.t1, next_term_id: D.t2 }));
const dPlace = (rows: J[]) => place(rows.map((r) => ({ student_id: D[r.n], class_id: r.c ?? null, paused: r.p === true })), { term_id: D.t1, next_term_id: D.t2 });
const who = (L: J[]) => L.map((x) => D.name[x.student_id ?? x.student?.id ?? x.id]).filter(Boolean).sort();
const sheet = async (t: "t1" | "t2", cls: number) => who(ok200(await W("owner", "weekSheet", { term_id: D[t], class_id: cls, subject_id: D.sub, week_id: D[`${t}s`].w, session_id: D[`${t}s`].id })).rows);
/** 만든 날을 앞당긴다(어제 이전에 등록한 학생) */
const back = (n: string, d: string) => sql`update class.change_log set at = ${d}::date + time '12:00' where course_id = ${D.c} and student_id = ${D[n]} and target = 'roster'`;
Deno.test({ name: "새 학기에서 빠짐: 미리 보기 · 적용 · 두 번 적용 — 반 없던 학생 · 휴회 중 · 휴회 예정 · 2차에만 온 학생 · 시작 뒤 옮긴 학생 · 그만둔 학생", ...opts, fn: async () => {
  ok200(await W("owner", "classSetup", { kind: "course", name: "가상 과정D" }));
  D.c = ok200(await W("owner", "classMeta")).courses.find((c: J) => c.name === "가상 과정D").id; D.name = {};
  for (const [name, s, e] of [["1차", day(-60), day(-6)], ["2차", day(-3), day(60)], ["3차", day(61), day(90)]]) ok200(await W("owner", "classSetup", { kind: "term", course_id: D.c, name, starts_on: s, ends_on: e }));
  ok200(await W("owner", "classSetup", { kind: "subject", course_id: D.c, name: "대수", category: "수학" }));
  for (const name of ["D1", "D2"]) ok200(await W("owner", "classSetup", { kind: "class", course_id: D.c, name }));
  const m = ok200(await W("owner", "classMeta")), f = (L: J[], n: string) => L.find((x) => x.course_id === D.c && x.name === n)!.id;
  for (const [k, L, n] of [["t1", m.terms, "1차"], ["t2", m.terms, "2차"], ["t3", m.terms, "3차"], ["sub", m.subjects, "대수"], ["d1", m.classes, "D1"], ["d2", m.classes, "D2"]] as [string, J[], string][]) D[k] = f(L, n);
  for (const [t, d] of [["t1", day(-20)], ["t2", day(-2)]]) {
    ok200(await W("owner", "sessionSave", { term_id: D[t], on_date: d, start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [D.d1, D.d2].map((class_id) => ({ class_id, subject_id: D.sub })) }));
    D[`${t}s`] = (await sql`select id::int as id, week_id::int as w from class.sessions where term_id = ${D[t]} and on_date = ${d}`)[0];
  }
  for (const [n, cls, added] of [["남음", "d1", -50], ["옮김", "d1", -50], ["빠짐", "d1", -50], ["잘못", "d2", -50], ["무반", "", -50], ["휴회중", "d1", -50], ["휴회예정", "d1", -50], ["새로", "d2", -5], ["늦음", "d1", -50], ["그만", "d1", -50]] as [string, string, number][]) {
    D[n] = ok200(await W("owner", "studentSave", { name: `가상${n}` })).id; D.name[D[n]] = n;
    ok200(await W("owner", "rosterAdd", { course_id: D.c, student_ids: [D[n]] }));
    if (cls) ok200(await W("owner", "rosterSave", { course_id: D.c, student_id: D[n], field: "class_id", value: D[cls] }));
    await back(n, day(added));
    if (cls === "d1") ok200(await W("owner", "recordSave", { session_id: D.t1s.id, class_id: D.d1, student_id: D[n], field: "hw", value: "B" }));
  }
  const ver = async (n: string) => (await enr(D.c, D[n])).ver;
  ok200(await W("owner", "classPause", { course_id: D.c, student_id: D.휴회중, paused: true, on_date: day(-30), from_ver: await ver("휴회중") }));
  ok200(await W("owner", "classMove", { course_id: D.c, student_id: D.늦음, to_class: D.d2, kind: "기타", on_date: day(-1), from_ver: await ver("늦음") }));
  await sql`update class.enrollments set status = 'left' where course_id = ${D.c} and student_id = ${D.그만}`; // 날짜 없이 그만둔 학생(날짜가 있는 그만둠은 class_carried_test.ts)
  eq((await dPv()).unplanned, [], "예정을 한 줄도 안 넣었으면 아무도 빼지 않음"); eq((await dApply()).dropped, 0);
  ok200(await dPlace([{ n: "남음", c: D.d1 }, { n: "옮김", c: D.d2 }, { n: "휴회예정", p: true }]));
  for (const n of ["빠짐", "늦음"]) await sql`insert into class.records (session_id, class_id, student_id, hw) values (${D.t2s.id}, ${D.d1}, ${D[n]}, 'A')`; await sql`insert into class.records (session_id, class_id, student_id) values (${D.t2s.id}, ${D.d2}, ${D.잘못})`; // 잘못 = 빈 줄뿐
  const u = (await dPv()).unplanned as J[], of = (w: string) => who(u.filter((x) => x.what === w));
  eq([of("drop"), of("keep"), of("out")], [["무반", "빠짐", "잘못", "휴회중"], ["늦음", "새로"], []]); eq(who(u.filter((x) => "has" in x)), ["빠짐"], "빠지는데 2차 기록이 이미 있는 학생만 표시"); await sql`delete from class.records where session_id = ${D.t2s.id}`;
  eq(ok200(await W("owner", "classTerm", { term_id: D.t2 })).next_wait, 6, "적용 전 알림 = 반 바꿈 1 · 휴회 1 · 빠짐 4");
  // 두 사람이 한꺼번에 눌러도 한 번만
  const [a, b] = await Promise.all([dApply(), dApply()]);
  eq([a.dropped, b.dropped].sort(), [0, 4]); eq([a.moved + b.moved, a.paused + b.paused, who(a.unplanned)], [1, 1, ["늦음", "새로"]]);
  eq(await dMoves("빠짐"), [[day(-3), D.d1, null, "새학기"]]); eq(await dMoves("무반"), [[day(-3), null, null, "새학기"]]);
  eq(await dMoves("휴회중"), [[day(-30), D.d1, D.d1, "휴회"], [day(-3), D.d1, null, "새학기"]]);
  eq(await dMoves("휴회예정"), [[day(-3), D.d1, D.d1, "휴회"]]);
  const st = async (n: string) => { const e = await enr(D.c, D[n]); return [e.class_id, e.status]; };
  for (const [n, x] of [["빠짐", [null, "active"]], ["무반", [null, "active"]], ["휴회중", [null, "paused"]], ["휴회예정", [D.d1, "paused"]], ["새로", [D.d2, "active"]], ["늦음", [D.d2, "active"]], ["그만", [D.d1, "left"]], ["남음", [D.d1, "active"]], ["옮김", [D.d2, "active"]]] as [string, unknown[]][]) eq(await st(n), x, n);
  eq(ok200(await W("owner", "classTerm", { term_id: D.t2 })).next_wait ?? null, null, "적용 뒤 알림 없음");
  const snap = async () => JSON.stringify(await sql`select (select count(*)::int from class.class_moves where course_id = ${D.c}) as m, (select json_agg(json_build_array(student_id, class_id, status, ver) order by student_id) from class.enrollments where course_id = ${D.c}) as e`);
  const s0 = await snap(); eq((await dApply()).dropped, 0); eq(await snap(), s0, "다시 눌러도 DB 그대로");
  eq(ok200(await W("owner", "rosterHistory", { course_id: D.c })).rows.find((r: J) => r.student_id === D.빠짐 && r.changes["날짜·종류"]).changes, { 반: ["D1", ""], "날짜·종류": ["", `${day(-3)} 새학기(반 예정 없음 — 빠짐)`] });
}});

Deno.test({ name: "새 학기에서 빠짐: 2차 명단 · 주간 기록 · 입력 현황 · 평가 · 리포트에 안 나오고 1차에는 그대로(1차 리포트도 만들어짐) · 두 화면의 표시 글", ...opts, fn: async () => {
  const text = "2차에서 빠짐 (1차까지 수강)";
  for (const n of ["빠짐", "무반", "휴회중"]) eq((await dRow(n)).dropped, text, n);
  for (const n of ["남음", "새로", "휴회예정", "그만"]) eq("dropped" in (await dRow(n)), false, n);
  const c = ok200(await W("owner", "studentClass", { id: D.빠짐 })).courses[0]; eq([c.dropped, c.class_id, c.status, c.weekly], [text, null, "active", null]);
  eq("dropped" in ok200(await W("owner", "studentClass", { id: D.남음 })).courses[0], false);
  eq([await sheet("t1", D.d1), await sheet("t2", D.d1), await sheet("t2", D.d2)], [["남음", "늦음", "빠짐", "옮김", "휴회예정", "휴회중"], ["남음", "늦음", "휴회예정"], ["새로", "옮김"]]);
  for (const [t, inIt] of [["t1", true], ["t2", false]] as [string, boolean][]) {
    const has = (L: J[]) => who(L).includes("빠짐"), q = { term_id: D[t], class_id: D.d1 };
    eq(has(ok200(await W("owner", "weekItemGrid", { ...q, subject_id: D.sub, item: "hw" })).rows), inIt, `${t} 항목별`);
    eq(has(ok200(await W("owner", "evalClass", { ...q, ...(inIt ? { on_date: day(-6) } : {}) })).rows), inIt, `${t} 평가`);
    const cell = ok200(await W("owner", "weekStatus", { term_id: D[t] })).cells.find((x: J) => x.class_id === D.d1); eq(cell.total, inIt ? 5 : 2, `${t} 입력 현황(휴회 중은 세지 않음) ${JSON.stringify(cell)}`);
    const rs = ok200(await W("owner", "reportSets", { term_id: D[t] })), wk = rs.terms.find((x: J) => x.id === D[t]).weeks[0];
    for (const [target, x] of [["all", {}], ["class", { class_ids: [D.d1] }], ["student", { student_ids: [D[inIt ? "빠짐" : "남음"]] }]] as [string, J][]) {
      const r = ok200(await W("owner", "reportSetSave", { term_id: D[t], name: `가상${t}${target}`, mocks_only: false, from: { term_id: D[t], on: wk.from }, to: { term_id: D[t], on: wk.to }, mock_ids: [], target, class_ids: [], student_ids: [], ...x }));
      eq(has(ok200(await W("owner", "reportData", { ...q, k: r.made.no })).reports), inIt, `${t} 리포트 ${target}`);
    }
  }
}});

/** 담임 보기 · 나눠 주기의 학생(학기를 안 보내면 과정 전체) */
const dHome = async (term?: number) => who(ok200(await W("owner", "homeroomList", { course_id: D.c, ...(term ? { term_id: term } : {}) })).students);
Deno.test({ name: "새 학기에서 빠진 학생의 뒤처리: 앞 학기 총평 · 실행 계획 · 지망은 앞 학기 담당 선생님이 고침 · 2차 담임 보기와 나눠 주기에는 없음 · 1차를 고르면 그대로", ...opts, fn: async () => {
  await login("dt@test.kr");
  ok200(await call({ action: "userSave", token: T.owner, email: "dt@test.kr", status: "approved", memberships: ["class", "scores_weekly"].map((area) => ({ workspace_id: "weiz", area, role: "editor" })) }));
  T.dt = await login("dt@test.kr");
  ok200(await call({ action: "staffSave", token: T.owner, ws: "weiz", name: "가상담당D", email: "dt@test.kr" }));
  const staff = (await sql`select id::text as id from org.staff where name = '가상담당D'`)[0].id as string;
  // 1차 · 2차 모두 D1 을 맡음
  await sql`update class.session_cells set staff_id = ${staff} where class_id = ${D.d1} and session_id = any(${[D.t1s.id, D.t2s.id]}::bigint[])`;
  const k = ok200(await W("owner", "reportSets", { term_id: D.t1 })).sets.find((s: J) => s.name === "가상t1all").no as number;
  const save = async (n: string, term: number, no: number) => [
    await W("dt", "reportTextSave", { term_id: term, student_id: D[n], k: no, body: `가상 총평 ${n}`, from: "" }),
    await W("dt", "reportPlanSave", { term_id: term, student_id: D[n], k: no, line: 1, field: "title", value: `가상 계획 ${n}`, from: "" }),
    await W("dt", "hopeSave", { term_id: term, student_id: D[n], field: "hope1", value: "경기과학고", from: "" })].map((r) => r.status === 200 ? (r.json.conflict ? "conflict" : 200) : r.json.code);
  eq((await enr(D.c, D.빠짐)).class_id, null, "지금 반은 비어 있음");
  eq(await save("빠짐", D.t1, k), [200, 200, 200], "1차에 맡았던 학생");
  eq(await save("휴회중", D.t1, k), [200, 200, 200], "휴회 중에 빠진 학생");
  eq(await save("잘못", D.t1, k), ["not_mine", "not_mine", "not_mine"], "1차에 다른 반이던 학생");
  eq(await save("무반", D.t1, k), ["not_mine", "not_mine", "not_mine"], "1차에도 반이 없던 학생");
  const k2 = ok200(await W("owner", "reportSets", { term_id: D.t2 })).sets.find((s: J) => s.name === "가상t2all").no as number;
  eq(await save("빠짐", D.t2, k2), ["not_mine", "not_mine", "not_mine"], "2차에서는 맡은 학생이 아님");
  eq(await save("남음", D.t2, k2), [200, 200, 200], "2차에 있는 학생은 전과 같음");
  // 담임 보기 · 나눠 주기
  const t1 = ["남음", "늦음", "무반", "빠짐", "새로", "옮김", "잘못"], t2 = ["남음", "늦음", "새로", "옮김"];
  eq([await dHome(D.t1), await dHome(D.t2), await dHome(D.t3), await dHome()], [t1, t2, t2, t1]);
  const here = async (term: number) => who(ok200(await W("owner", "rosterList", { course_id: D.c, term_id: term })).rows.filter((r: J) => r.drop_here));
  eq([await here(D.t1), await here(D.t2)], [[], ["무반", "빠짐", "잘못", "휴회중"]], "명단의 표시(화면이 담임 수를 셀 때 뺌)");
  const e: number[] = [];
  for (const round of [1, 2]) e.push((await sql`insert into assess.assessments (workspace_id, kind, school_year, round, title, date, config, created_by, updated_by)
    values ('weiz', 'mock', 2095, ${round}, ${`가상 빠짐 모의 ${round}`}, ${`2095-11-0${round}`}, '{}'::jsonb, 'owner@test.kr', 'owner@test.kr') returning id::int as id`)[0].id);
  const rot = async (term: number, b: J = {}) => ok200(await W("owner", "homeroomRotate", { course_id: D.c, term_id: term, exam_a: e[0], exam_b: e[1], staff_ids: [staff], ...b }));
  eq([who((await rot(D.t1)).rows), who((await rot(D.t2)).rows)], [t1, t2]);
  await rot(D.t2, { apply: true });
  const homes = async (term: number) => who(ok200(await W("owner", "rosterList", { course_id: D.c, term_id: term })).rows.filter((r: J) => r.homeroom_staff_id === staff));
  eq([await homes(D.t2), await homes(D.t1)], [t2, []], "빠진 학생에게는 담임이 정해지지 않음 · 1차 그대로");
}});

Deno.test({ name: "새 학기에서 빠진 학생이 다시 듣기: 뒤늦은 예정 + 다시 적용 · 반 넣기(시작일 뒤 날짜도) · 바로잡기 · 그다음 학기에는 다시 묻지 않음", ...opts, fn: async () => {
  const rows = async () => ok200(await board({ term_id: D.t1, view: "next", next_term_id: D.t2 })).rows as J[];
  const b = await rows(), now = (n: string) => b.find((r) => r.student.id === D[n])?.now_class;
  eq([now("빠짐"), now("무반"), now("옮김")], [D.d1, null, D.d1], "2차가 시작한 뒤에도 1차의 반으로 보이고 예정을 넣을 수 있음");
  // 1) 뒤늦게 예정 → 다시 적용: 시작일부터 새 반
  ok200(await dPlace([{ n: "빠짐", c: D.d2 }])); eq((await dPv()).changes.find((c: J) => c.student_id === D.빠짐).action, "반 바꿈");
  const a = await dApply(); eq([a.moved, a.dropped], [1, 0]);
  eq((await dMoves("빠짐")).at(-1), [day(-3), null, D.d2, "입반"]); eq("dropped" in (await dRow("빠짐")), false); eq((await dHome(D.t2)).includes("빠짐"), true, "반을 넣으면 담임 보기에도 다시 나옴");
  eq([(await sheet("t1", D.d1)).includes("빠짐"), (await sheet("t1", D.d2)).includes("빠짐"), (await sheet("t2", D.d2)).includes("빠짐")], [true, false, true]);
  // 2) 반 옮기기 창으로 시작일 날짜 · 반편성 표로 오늘부터
  const mv = async (n: string, x: J) => W("owner", "classMove", { course_id: D.c, student_id: D[n], from_ver: (await enr(D.c, D[n])).ver, ...x });
  eq((await mv("무반", { kind: "기타", to_class: D.d1, on_date: day(-4) })).json.code, "move_order", "빠진 날보다 앞으로는 안 됨");
  ok200(await mv("무반", { kind: "기타", to_class: D.d1, on_date: day(-3) }));
  eq([(await sheet("t1", D.d1)).includes("무반"), (await sheet("t2", D.d1)).includes("무반"), "dropped" in (await dRow("무반"))], [false, true, false], "1차에는 여전히 없음");
  ok200(await W("owner", "rosterSave", { course_id: D.c, student_id: D.휴회중, field: "class_id", value: D.d1 }));
  eq([(await dMoves("휴회중")).at(-1), "dropped" in (await dRow("휴회중")), (await sheet("t2", D.d1)).includes("휴회중")], [[day(0), null, D.d1, "입반"], false, false], "그날부터라 이틀 전 수업에는 없음");
  // 3) 바로잡기: 빠지지 않은 것과 같음. 다시 적용해도 또 빼지 않음
  eq(ok200(await mv("잘못", { kind: "바로잡음" })).move.kind, "바로잡음"); eq((await sheet("t2", D.d2)).includes("잘못"), true);
  const c = await dApply(); eq([c.dropped, who(c.unplanned)], [0, ["늦음", "무반", "새로", "잘못", "휴회중"]]);
  // 4) 2차에서 빠진 학생은 3차를 준비할 때 다시 나오지 않음
  ok200(await place([{ student_id: D.남음, class_id: D.d1 }], { term_id: D.t2, next_term_id: D.t3 }));
  ok200(await mv("새로", { kind: "기타", to_class: D.d1 }));
  await sql`insert into class.class_moves (course_id, student_id, on_date, from_class, to_class, kind) values (${D.c}, ${D.늦음}, ${day(0)}, ${D.d2}, null, '새학기')`; await sql`update class.enrollments set class_id = null where course_id = ${D.c} and student_id = ${D.늦음}`;
  const p3 = ok200(await W("owner", "nextPreview", { term_id: D.t2, next_term_id: D.t3 })).unplanned as J[];
  eq([who(p3.filter((x) => x.what === "drop")), who(p3.filter((x) => x.what !== "drop"))], [["무반", "빠짐", "새로", "옮김", "잘못", "휴회예정", "휴회중"], []]);
  eq(who(ok200(await board({ term_id: D.t2, view: "next", next_term_id: D.t3 })).rows).includes("늦음"), false);
}});

Deno.test({ name: "적용한 뒤 예정을 고쳐 다시 적용: 시작일 날짜로 다시 넣음 · 2차 기록 있음 표시 · 사람이 옮긴 학생은 건너뜀 · 1차는 그대로", ...opts, fn: async () => {
  ok200(await W("owner", "classSetup", { kind: "course", name: "가상 과정G" }));
  const c = ok200(await W("owner", "classMeta")).courses.find((x: J) => x.name === "가상 과정G").id as number;
  for (const [name, s, e] of [["1차", day(-60), day(-6)], ["2차", day(-5), day(60)]]) ok200(await W("owner", "classSetup", { kind: "term", course_id: c, name, starts_on: s, ends_on: e }));
  ok200(await W("owner", "classSetup", { kind: "subject", course_id: c, name: "대수", category: "수학" }));
  for (const name of ["G1", "G2", "G3"]) ok200(await W("owner", "classSetup", { kind: "class", course_id: c, name }));
  const m = ok200(await W("owner", "classMeta")), f = (L: J[], n: string) => L.find((x) => x.course_id === c && x.name === n)!.id as number;
  const t1 = f(m.terms, "1차"), t2 = f(m.terms, "2차"), sub = f(m.subjects, "대수"), g = ["G1", "G2", "G3"].map((n) => f(m.classes, n)), K: J = {}, ses: J = {};
  for (const [t, d] of [[t1, day(-20)], [t2, day(-4)]] as [number, string][]) {
    ok200(await W("owner", "sessionSave", { term_id: t, on_date: d, start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: g.map((class_id) => ({ class_id, subject_id: sub })) }));
    ses[t] = (await sql`select id::int as id, week_id::int as w from class.sessions where term_id = ${t}`)[0];
  }
  for (const n of ["고침", "제자리", "무반", "옮긴"]) {
    K[n] = ok200(await W("owner", "studentSave", { name: `가상G${n}` })).id; K[K[n]] = n; ok200(await W("owner", "rosterAdd", { course_id: c, student_ids: [K[n]] }));
    if (n !== "무반") { ok200(await W("owner", "rosterSave", { course_id: c, student_id: K[n], field: "class_id", value: g[0] })); ok200(await W("owner", "recordSave", { session_id: ses[t1].id, class_id: g[0], student_id: K[n], field: "hw", value: "B" })); }
  }
  const q = { term_id: t1, next_term_id: t2 }, names = (L: J[]) => L.map((x) => K[x.student_id ?? x.student.id]).sort(), plan = async (P: [string, number][]) => ok200(await place(P.map(([n, i]) => ({ student_id: K[n], class_id: g[i] })), q)), apply = async () => { const x = ok200(await W("owner", "nextApply", q)); return [x.moved, x.same, names(x.skipped)]; };
  const at = async (t: number) => JSON.stringify(await Promise.all(g.map(async (k) => ok200(await W("owner", "weekSheet", { term_id: t, class_id: k, subject_id: sub, week_id: ses[t].w, session_id: ses[t].id })).rows.map((r: J) => [K[r.student.id], r.hw]).sort()))), first = await at(t1);
  await plan([["고침", 1], ["제자리", 1], ["무반", 1], ["옮긴", 1]]); eq(await apply(), [4, 0, []]); eq(await at(t1), first, "1차는 그대로");
  ok200(await W("owner", "recordSave", { session_id: ses[t2].id, class_id: g[1], student_id: K.고침, field: "hw", value: "A" }));
  ok200(await W("owner", "classMove", { course_id: c, student_id: K.옮긴, to_class: g[0], kind: "기타", on_date: day(-1), from_ver: (await enr(c, K.옮긴)).ver }));
  await plan([["고침", 2], ["제자리", 0], ["무반", 2], ["옮긴", 2]]); // 제자리 = 1차의 반으로 도로
  const ch = ok200(await W("owner", "nextPreview", q)).changes as J[]; eq(ch.map((x) => [K[x.student_id], x.action, x.has ?? false]).sort(), [["고침", "반 바꿈", true], ["무반", "반 바꿈", false], ["옮긴", "건너뜀", false], ["제자리", "반 바꿈", false]]);
  eq(ok200(await W("owner", "classTerm", { term_id: t2 })).next_wait, 3); eq(await apply(), [3, 0, ["옮긴"]]);
  eq((await moves(c, K.고침)), [[day(-5), g[0], g[1], "새학기"], [day(-5), g[1], g[2], "새학기"]]); eq((await moves(c, K.무반)).map((x) => x[2]), [g[1], g[2]]);
  eq([await at(t1), JSON.parse(await at(t2))], [first, [[["제자리", null]], [["옮긴", null]], [["고침", "A"], ["무반", null]]]], "1차는 그대로 · 2차 기록은 새 반을 따라감 · 옮긴 학생은 그날(시작일 뒤)까지 앞 적용의 반");
  eq(await apply(), [0, 3, ["옮긴"]], "또 눌러도 바뀌는 것 없음"); eq((await moves(c, K.고침)).length, 2);
}});

Deno.test({ name: "같이 쓰기: 같은 from 으로 예정 저장 둘 → 하나만 · 적용 둘 → 한 번만 씀", ...opts, fn: async () => {
  await race(["nextPlace"], { rounds: 6, ok: 2,
    setup: async () => {
      await sql`delete from class.next_places where term_id = ${I.tB} and student_id = ${I.라}`; // 매 회 둘 다 '바뀜'이 되게
      return ok200(await board({ view: "next", next_term_id: I.tB })).from as string;
    },
    calls: [I.W1, I.W2].map((k) => (from: string) => W("owner", "nextPlace", { term_id: I.t1, next_term_id: I.tB, rows: [{ student_id: I.라, class_id: k }], from })),
    check: ([a, b]) => { eq([a.json.conflict === true, b.json.conflict === true].filter(Boolean).length, 1, "하나는 충돌"); },
    flip: true });
  // 적용 둘이 동시에: 하나가 등록·휴회 줄을 쓰고 다른 하나는 바뀔 것 없음(등록·이력 줄이 겹치지 않음)
  ok200(await place([{ student_id: I.라, class_id: I.W2, paused: true }]));
  await race(["nextApply"], { rounds: 5, ok: 2,
    setup: async () => {
      await sql`delete from class.class_moves where course_id = ${I.B} and student_id = ${I.라}`;
      await sql`delete from class.enrollments where course_id = ${I.B} and student_id = ${I.라}`;
    },
    calls: [0, 1].map(() => () => W("owner", "nextApply", { next_term_id: I.tB })),
    check: async ([a, b]) => {
      eq([a.json.made + b.json.made, a.json.paused + b.json.paused], [1, 1], "등록·휴회는 한 번만");
      eq((await sql`select count(*)::int as n from class.enrollments where course_id = ${I.B} and student_id = ${I.라}`)[0].n, 1);
      eq(await moves(I.B, I.라), [[day(-5), I.W2, I.W2, "휴회"]]);
    } });
}});

Deno.test({ name: "시작한 뒤 반을 옮긴 학생에게 '지금 반 그대로 · 쉬면서 시작'을 적용해도(수학 반 · 과학 반을 켜지 않은 과정) 옮기기 전 날의 반은 그대로", ...opts, fn: async () => {
  for (const [n, c] of [["쉼같", "d2"], ["쉼빈", ""]]) {
    D[n] = ok200(await W("owner", "studentSave", { name: `가상${n}` })).id; D.name[D[n]] = n;
    ok200(await W("owner", "rosterAdd", { course_id: D.c, student_ids: [D[n]] })); ok200(await W("owner", "rosterSave", { course_id: D.c, student_id: D[n], field: "class_id", value: D.d1 }));
    ok200(await W("owner", "classMove", { course_id: D.c, student_id: D[n], to_class: D.d2, kind: "승급", on_date: day(-1), from_ver: (await enr(D.c, D[n])).ver }));
    ok200(await dPlace([{ n, c: c ? D[c] : null, p: true }])); eq([(await sheet("t2", D.d1)).includes(n), (await sheet("t2", D.d2)).includes(n)], [true, false]);
    const r = await dApply(); eq([r.moved, r.paused], [0, 1]);
    eq([(await sheet("t2", D.d1)).includes(n), (await sheet("t2", D.d2)).includes(n)], [true, false], "옮기기 전 날(그제) 수업은 그대로 앞 반");
    eq([(await moves(D.c, D[n])).map((m) => [m[0], m[3]]), (await enr(D.c, D[n])).class_id, (await enr(D.c, D[n])).status], [[[day(-3), "휴회"], [day(-1), "승급"]], D.d2, "paused"]);
  }
}});

Deno.test({ name: "nextApply seen: 본 뒤 다른 분이 예정을 바꾸면 쓰지 않고 새 미리 보기(stale · need_ack) · 그대로면 적용 · 답만 잃고 다시 누르면 0명 · 안 보내면 예전 그대로", ...opts, fn: async () => {
  ok200(await W("owner", "classSetup", { kind: "course", name: "가상 본대로" }));
  const c = ok200(await W("owner", "classMeta")).courses.find((x: J) => x.name === "가상 본대로").id;
  for (const [name, s, e] of [["본1차", "2026-09-01", day(-4)], ["본2차", day(-3), day(60)]]) ok200(await W("owner", "classSetup", { kind: "term", course_id: c, name, starts_on: s, ends_on: e }));
  for (const n of ["본P", "본Q"]) ok200(await W("owner", "classSetup", { kind: "class", course_id: c, name: n }));
  const m = ok200(await W("owner", "classMeta")), t1 = m.terms.find((x: J) => x.name === "본1차").id, t2 = m.terms.find((x: J) => x.name === "본2차").id;
  const P = m.classes.find((x: J) => x.name === "본P").id, Q = m.classes.find((x: J) => x.name === "본Q").id, K: Record<string, string> = {};
  for (const [n, k] of [["본가", P], ["본나", P], ["본다", Q], ["본라", P]] as [string, number][]) {
    K[n] = ok200(await W("owner", "studentSave", { name: `가상${n}` })).id;
    ok200(await W("owner", "rosterAdd", { course_id: c, student_ids: [K[n]] })); ok200(await W("owner", "rosterSave", { course_id: c, student_id: K[n], field: "class_id", value: k }));
    await sql`update class.change_log set at = at - interval '40 days' where student_id = ${K[n]}`; // 1차부터 듣던 학생
  }
  const put = async (rows: J[]) => { const from = ok200(await W("owner", "classBoard", { term_id: t1, view: "next", next_term_id: t2 })).from; eq(ok200(await W("owner", "nextPlace", { term_id: t1, next_term_id: t2, rows, from })).conflict, undefined); };
  const look = async () => ok200(await W("owner", "nextPreview", { term_id: t1, next_term_id: t2 }));
  const apply = async (seen?: string) => ok200(await W("owner", "nextApply", { term_id: t1, next_term_id: t2, ...(seen ? { seen } : {}) }));
  const all = async () => JSON.stringify([await sql`select student_id, class_id, status, ver::int as ver from class.enrollments where course_id = ${c} order by student_id`, await sql`select * from class.class_moves where course_id = ${c} order by id`, await sql`select student_id, class_id, applied_at from class.next_places where term_id = ${t2} order by student_id`]);
  const now = async () => { const r: J = {}; for (const n in K) r[n] = (await enr(c, K[n])).class_id; return r; };
  await put([{ student_id: K.본가, class_id: Q }, { student_id: K.본나, class_id: P }, { student_id: K.본다, class_id: Q }]);
  const p1 = await look();
  eq(p1.changes.filter((x: J) => x.action !== "그대로").map((x: J) => x.name), ["가상본가"]); eq(p1.unplanned.filter((x: J) => x.what === "drop").map((x: J) => x.name), ["가상본라"]);
  eq((await look()).print, p1.print, "바뀐 것이 없으면 같은 지문");
  // 창을 연 뒤 다른 분이: 나(그대로 → Q반) · 라(빠짐 → 그대로)
  await put([{ student_id: K.본나, class_id: Q }, { student_id: K.본라, class_id: P }]);
  const b0 = await all(), s1 = await apply(p1.print);
  eq([s1.stale, s1.need_ack, s1.made, await all()], [true, true, undefined, b0], "아무것도 쓰지 않음");
  eq(s1.changes.filter((x: J) => x.action !== "그대로").map((x: J) => x.name).sort(), ["가상본가", "가상본나"]); eq(s1.unplanned.filter((x: J) => x.what === "drop"), []);
  eq(s1.print, (await look()).print, "함께 온 새 미리 보기의 지문");
  // 지금 반이 바뀌어도(다른 분이 [지금 반]에서 옮김) 묻는다. 까닭 글 · 메모처럼 적용과 상관없는 것만 바뀌면 묻지 않는다
  ok200(await W("owner", "rosterSave", { course_id: c, student_id: K.본다, field: "note", value: "가상 메모" })); eq((await look()).print, s1.print);
  await put([{ student_id: K.본다, class_id: null, paused: true }]);
  const s2 = await apply(s1.print); eq([s2.stale, await now()], [true, { 본가: P, 본나: P, 본다: Q, 본라: P }]);
  await put([{ student_id: K.본다, class_id: Q }]);
  const p3 = await look(); eq(p3.print, s1.print, "되돌리면 다시 같은 지문");
  const a = await apply(p3.print); eq([a.stale, a.need_ack, a.moved, a.same, a.dropped, await now()], [undefined, undefined, 2, 2, 0, { 본가: Q, 본나: Q, 본다: Q, 본라: P }]);
  // 답만 잃고 같은 것을 다시: 앞 적용이 들어갔으므로 묻지 않고 0명
  const b1 = JSON.stringify(await sql`select * from class.class_moves where course_id = ${c} order by id`), again = await apply(p3.print);
  eq([again.stale, again.made, again.moved, again.dropped, JSON.stringify(await sql`select * from class.class_moves where course_id = ${c} order by id`)], [undefined, 0, 0, 0, b1]);
  // 옛 화면(seen 없음)은 예전 그대로 적용
  await put([{ student_id: K.본라, class_id: Q }]); eq([(await apply()).moved, (await now()).본라], [1, Q]);
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); jwks.shutdown(); } });
