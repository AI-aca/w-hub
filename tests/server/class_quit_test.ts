// 실전특강 그만둠에 날짜(0065, lib/class_quit.ts) 서버 시험(로컬 Postgres, db_reset 후).
// 그만둔 날 전의 주간 기록 · 입력 현황 · 평가 · 석차 · 리포트에는 그대로 · 그날부터 없음 · 다시 수강 · 날짜 고치기 · 되돌리기 · 날짜 없는 앞선 그만둠 · 새 학기 적용 · 명단에서 빼기 · 겹침
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual } from "node:assert";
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
const I: J = {};
const day = (n: number) => new Date(Date.now() + 9 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
const Q: J = {}, S: Record<string, number> = {}, K: Record<string, string> = {};
const O = async (a: string, b: J = {}) => ok200(await W("owner", a, b));
const enr = async (s: string) => (await sql`select class_id::int as class_id, status, ver::int as ver from class.enrollments where course_id = ${Q.c} and student_id = ${s}`)[0];
const cls = (id: number | null) => (id === Q.A ? "갑" : id === Q.B ? "을" : id);
const moves = async (s: string) => (await sql`select on_date::text as d, from_class::int as f, to_class::int as t, kind from class.class_moves where course_id = ${Q.c} and student_id = ${s} order by on_date, id`).map((m) => [m.d, cls(m.f), cls(m.t), m.kind]);
const st = (s: string, value: string, on?: string, b: J = {}) => W("owner", "rosterSave", { course_id: Q.c, student_id: s, field: "status", value, ...(on ? { status_on: on } : {}), ...b });
const kid = async (name: string, c: number | null) => { const id = (await O("studentSave", { name: `가상${name}` })).id as string; await O("rosterAdd", { course_id: Q.c, student_ids: [id] });
  if (c) await O("rosterSave", { course_id: Q.c, student_id: id, field: "class_id", value: c }); K[id] = name; return id; };
const rec = (ses: string, c: number, s: string, value: unknown, field = "hw") => W("owner", "recordSave", { session_id: S[ses], class_id: c, student_id: s, field, value });
const names = (rows: J[]) => rows.map((r) => K[r.student.id ?? r.student.student_id] ?? "?").sort().join(" ");
/** 그 수업의 주간 기록 장에 나오는 학생 */
const sheet = async (ses: string, c = Q.A) => { const [w] = await sql`select week_id::int as w, term_id::int as t from class.sessions where id = ${S[ses]}`; return names((await O("weekSheet", { term_id: w.t, class_id: c, subject_id: Q.sub, week_id: w.w, session_id: S[ses] })).rows); };
/** 평가: 그날 반의 학생 이름 석차 최종 점수 */
const evalAt = async (on: string, term = Q.t1, c = Q.A) => { const d = await O("evalClass", { term_id: term, class_id: c, on_date: on }); return { list: d.rows.map((r: J) => `${K[r.student_id]} ${r.rank}등 ${r.final}`).sort(), avg: d.st.final, n: d.st.n }; };
const undo = async (s: string) => { const L = (await O("classLog", { course_id: Q.c, student_id: s })).rows.filter((x: J) => x.target === "roster" && x.field === "status"); return await W("owner", "classUndo", { log_id: L[0].id }); };

Deno.test({ name: "준비: 학기 둘(1차 끝남 · 2차 시작함) · 반 둘 · 수업 넷 · 학생 셋의 기록", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  for (const a of ["class", "scores_weekly"]) await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = ${a}`;
  await O("classSetup", { kind: "course", name: "가상 과정" }); Q.c = (await O("classMeta")).courses[0].id;
  for (const [n, a, b] of [["1차", day(-45), day(-8)], ["2차", day(-7), day(60)]]) await O("classSetup", { kind: "term", course_id: Q.c, name: n, starts_on: a, ends_on: b });
  await O("classSetup", { kind: "subject", course_id: Q.c, name: "대수", category: "수학" });
  for (const n of ["갑반", "을반"]) await O("classSetup", { kind: "class", course_id: Q.c, name: n });
  const m = await O("classMeta"), id = (L: J[], n: string) => L.find((x) => x.name === n)!.id;
  Object.assign(Q, { t1: id(m.terms, "1차"), t2: id(m.terms, "2차"), sub: id(m.subjects, "대수"), A: id(m.classes, "갑반"), B: id(m.classes, "을반") });
  for (const [k, d, t] of [["첫", -40, "t1"], ["둘", -30, "t1"], ["셋", -20, "t1"], ["넷", -5, "t2"]] as [string, number, string][]) {
    await O("sessionSave", { term_id: Q[t], on_date: day(d), start_t: "10:00", end_t: "12:00", week_label: `${k}주`, cells: ["A", "B"].map((c) => ({ class_id: Q[c], subject_id: Q.sub })) });
    S[k] = (await sql`select id::int as id from class.sessions where term_id = ${Q[t]} and on_date = ${day(d)}`)[0].id;
  }
  for (const [n, v] of [["가", "A"], ["나", "B"], ["다", "C"]]) { Q[n] = await kid(n, Q.A); for (const s of ["첫", "둘", "셋", "넷"]) ok200(await rec(s, Q.A, Q[n], v)); }
}});

Deno.test({ name: "그만둔 날 전의 주간 기록 · 항목별 · 입력 현황 · 평가 · 석차에는 그대로, 그날부터 없음 · 그 뒤에 적힌 기록 수를 알림 · 반편성 표 · 학생 화면의 글", ...opts, fn: async () => {
  const before = await evalAt(day(-10)); eq(before.list.map((x: string) => x.slice(0, 4)), ["가 1등", "나 2등", "다 3등"]);
  const r = ok200(await st(Q.가, "left", day(-25)));
  const until = `그만둠 (${+day(-26).slice(5, 7)}월 ${+day(-26).slice(8)}일까지 수강)`;
  eq([r.value, r.left_on, r.late, r.left_text.replace(/\d{4}년 /, "")], ["left", day(-25), 2, until], "셋 · 넷 수업의 기록 둘이 안 보이게 됨");
  eq(await moves(Q.가), [[day(-25), "갑", null, "그만둠"]]); eq((await enr(Q.가)).class_id, Q.A, "돌아갈 반은 그대로");
  eq([await sheet("첫"), await sheet("둘"), await sheet("셋"), await sheet("넷")], ["가 나 다", "가 나 다", "나 다", "나 다"]);
  const g = (await O("weekItemGrid", { term_id: Q.t1, class_id: Q.A, subject_id: Q.sub, item: "hw" })).rows; eq([names(g), g.find((x: J) => x.student.id === Q.가).member], ["가 나 다", [true, true, false]]);
  eq(names((await O("weekItemGrid", { term_id: Q.t2, class_id: Q.A, subject_id: Q.sub, item: "hw" })).rows), "나 다", "그만둔 뒤 학기에는 없음");
  for (const [d, w] of [[-26, "가 나 다"], [-25, "나 다"], [0, "나 다"]] as [number, string][]) for (const c of [Q.A, undefined]) eq(names((await O("reviewScores", { term_id: Q.t1, subject_id: Q.sub, class_id: c, on_date: day(d) })).rows), w, `${d} ${c}`);
  // 평가 · 석차 · 반 평균: 그만두기 전 날은 전과 글자까지 같고, 그 뒤는 둘만
  eq(await evalAt(day(-26)), before); eq((await evalAt(day(-10))).list.map((x: string) => x.slice(0, 4)), ["나 1등", "다 2등"]);
  const fill = (await O("weekStatus", { term_id: Q.t1 })), txt = JSON.stringify(fill); eq([...txt.matchAll(/"total":(\d+)/g)].map((x) => +x[1]).filter((x) => x).slice(0, 3).sort(), [2, 3, 3], txt.slice(0, 600));
  // 지난 칸은 고칠 수 있고, 그만둔 뒤 칸에는 못 넣음
  ok200(await rec("둘", Q.A, Q.가, "B")); ok200(await rec("둘", Q.A, Q.가, "A")); const no = await rec("셋", Q.A, Q.가, "B"); eq([no.status, no.json.code], [400, "not_in_class"]); eq(/수업 전에 그만둔 학생입니다/.test(no.json.error), true, no.json.error);
  // 반편성: 오늘은 그만둠, 그만두기 전 날짜로 보면 수강 중
  const now = (await O("rosterList", { course_id: Q.c })).rows.find((x: J) => x.student_id === Q.가); eq([now.status, now.left_on, now.left_text], ["left", day(-25), r.left_text]);
  const b = async (d: number) => { const x = await O("classBoard", { term_id: Q.t1, view: "now", on_date: day(d) }); return [x.rows.find((y: J) => y.student.id === Q.가).status, x.classes.find((y: J) => y.id === Q.A).count]; };
  eq([await b(-26), await b(-25), await b(0)], [["active", 3], ["left", 2], ["left", 2]]);
  eq((await O("classHistory", { course_id: Q.c, student_id: Q.가 })).left_text, r.left_text);
  const c = (await O("studentClass", { id: Q.가 })).courses?.[0] ?? {}; eq([c.status, c.left_text, c.weekly], ["left", r.left_text, null], JSON.stringify(c).slice(0, 300));
  // 지금 챙길 일(경보)에는 안 나옴
  eq(JSON.stringify((await O("alertsTerm", { term_id: Q.t2 })).alerts).includes(Q.가), false);
  const h = (await O("rosterHistory", { course_id: Q.c })).rows.find((x: J) => x.student_id === Q.가); eq([h.what, h.changes], ["수강 빼기", { "수강 상태": ["수강 중", "그만둠"], "그만둔 날": ["", day(-25)] }]);
}});

Deno.test({ name: "그만둔 날 고치기 · 날짜 검사(오늘 뒤 · 마지막 반 이동 앞) · 날짜 없는 앞선 그만둠은 어느 날에도 없음 → 날짜를 넣으면 그 전에 나옴", ...opts, fn: async () => {
  eq(ok200(await st(Q.가, "left", day(-10))).left_on, day(-10)); eq([await sheet("셋"), await sheet("넷"), await moves(Q.가)], ["가 나 다", "나 다", [[day(-10), "갑", null, "그만둠"]]]);
  const v = (await enr(Q.가)).ver; eq(ok200(await st(Q.가, "left", day(-10))).ver, v, "같은 날짜면 쓰지 않음"); eq(ok200(await st(Q.가, "left")).ver, v, "날짜 없이 다시 그만둠도 그대로");
  for (const s of [Q.가, Q.나]) { eq((await st(s, "left", day(1))).status, 400); eq((await st(s, "left", "2026-13-01")).status, 400); }
  const x = await kid("옮김", Q.A); ok200(await W("owner", "classMove", { course_id: Q.c, student_id: x, from_ver: (await enr(x)).ver, kind: "기타", to_class: Q.B, on_date: day(-15) }));
  eq((await st(x, "left", day(-16))).json.code, "move_order"); eq([(await enr(x)).status, (await moves(x)).length], ["active", 1], "거절하면 아무것도 안 바뀜"); ok200(await st(x, "left", day(-15)));
  eq((await st(x, "left", day(-20))).json.code, "move_order"); eq([await sheet("셋"), await sheet("셋", Q.B)], ["가 나 다 옮김", ""]);
  const o = await kid("앞선", Q.A); await sql`update class.enrollments set status = 'left' where student_id = ${o}`;
  eq([await sheet("첫"), (await O("rosterList", { course_id: Q.c })).rows.find((r: J) => r.student_id === o).left_text], ["가 나 다 옮김", undefined]);
  eq(ok200(await rec("첫", Q.A, o, "B")).ok, true, "지난 칸 저장은 전처럼 됨"); await sql`delete from class.records where student_id = ${o}`;
  ok200(await st(o, "active")); eq(await moves(o), [], "날짜 없이 그만둔 학생은 다시 수강해도 줄이 없음(전과 같음)"); eq(await sheet("첫"), "가 나 다 앞선 옮김");
  await sql`update class.enrollments set status = 'left' where student_id = ${o}`; eq(ok200(await st(o, "left", day(-35))).left_on, day(-35)); eq([await sheet("첫"), await sheet("둘")], ["가 나 다 앞선 옮김", "가 나 다 옮김"]);
  await sql`delete from class.enrollments where student_id = any(${[o, x]}::uuid[])`; await sql`delete from class.class_moves where student_id = any(${[o, x]}::uuid[])`;
}});

Deno.test({ name: "다시 수강: 고른 날부터 다시 그 반, 사이는 비어 있음 · 그만둔 동안 바꿔 둔 반으로 · 또 그만둠 · 휴회한 채 그만둔 학생 · 반이 없던 학생", ...opts, fn: async () => {
  eq((await st(Q.가, "active", day(-11))).json.code, "move_order", "그만둔 날보다 앞일 수 없음");
  const r = ok200(await st(Q.가, "active", day(-6))); eq([r.value, r.left_text, "records" in r], ["active", undefined, false]);
  eq(await moves(Q.가), [[day(-10), "갑", null, "그만둠"], [day(-6), null, "갑", "입반"]]);
  eq([await sheet("셋"), await sheet("넷"), names((await O("reviewScores", { term_id: Q.t1, subject_id: Q.sub, class_id: Q.A, on_date: day(-8) })).rows)], ["가 나 다", "가 나 다", "나 다"]);
  ok200(await st(Q.가, "left", day(-3))); ok200(await W("owner", "rosterSave", { course_id: Q.c, student_id: Q.가, field: "class_id", value: Q.B })); eq((await moves(Q.가)).length, 3, "그만둔 동안 반 칸을 바꿔도 이력에는 없음");
  eq([await sheet("넷"), await sheet("넷", Q.B)], ["가 나 다", ""]); ok200(await st(Q.가, "active"));
  eq((await moves(Q.가)).slice(2), [[day(-3), "갑", null, "그만둠"], [day(0), null, "을", "입반"]]); eq([await sheet("넷"), (await enr(Q.가)).class_id], ["가 나 다", Q.B]);
  const p = await kid("쉼", Q.A); ok200(await W("owner", "classPause", { course_id: Q.c, student_id: p, from_ver: (await enr(p)).ver, paused: true, on_date: day(-9) })); ok200(await st(p, "left", day(-7))); ok200(await st(p, "active", day(-2)));
  eq((await moves(p)).map((m) => [m[0], m[3]]), [[day(-9), "휴회"], [day(-7), "그만둠"], [day(-2), "입반"], [day(-2), "복귀"]]);
  const n = await kid("무반", null); ok200(await st(n, "left", day(-4))); ok200(await st(n, "active")); eq(await moves(n), [[day(-4), null, null, "그만둠"]]);
  ok200(await W("owner", "rosterSave", { course_id: Q.c, student_id: n, field: "class_id", value: Q.A })); eq((await moves(n)).at(-1), [day(0), null, "갑", "입반"]);
  await sql`delete from class.enrollments where student_id = any(${[p, n]}::uuid[])`; await sql`delete from class.class_moves where student_id = any(${[p, n]}::uuid[])`;
}});

Deno.test({ name: "되돌리기: 그만둠을 되돌리면 사이가 비지 않음 · 그것을 다시 되돌리면 앞서 적은 날짜로 · 다시 수강을 되돌리면 앞의 그만둔 날로", ...opts, fn: async () => {
  const s = await kid("되돌", Q.A), at = async () => [await sheet("둘"), await sheet("셋")].map((x) => x.includes("되돌"));
  ok200(await st(s, "left", day(-25))); eq(await at(), [true, false]);
  ok200(await undo(s)); eq([await at(), (await enr(s)).status], [[true, true], "active"], "그만둔 적이 없는 것과 같음");
  ok200(await undo(s)); eq([await at(), (await enr(s)).status, (await O("rosterList", { course_id: Q.c })).rows.find((r: J) => r.student_id === s).left_on], [[true, false], "left", day(-25)]);
  ok200(await st(s, "active", day(-22))); eq(await at(), [true, true]); ok200(await undo(s)); eq([await at(), (await enr(s)).status], [[true, false], "left"]);
  ok200(await undo(s)); eq([await at(), (await enr(s)).status, (await moves(s)).at(-1)], [[true, true], "active", [day(-22), null, "갑", "입반"]], "다시 수강을 되돌린 것을 또 되돌리면 앞서 적은 날부터 다시 반 학생");
  // 그만둔 동안 반을 바꿔 둔 학생의 그만둠을 되돌리면: 앞 반에 있다가 오늘부터 그 반
  const c = await kid("되반", Q.A); ok200(await st(c, "left", day(-25))); ok200(await W("owner", "rosterSave", { course_id: Q.c, student_id: c, field: "class_id", value: Q.B })); ok200(await undo(c));
  eq([(await enr(c)).class_id, (await sheet("셋")).includes("되반"), (await moves(c)).at(-1)], [Q.B, true, [day(0), "갑", "을", "기타"]]); await sql`delete from class.enrollments where student_id = ${c}`; await sql`delete from class.class_moves where student_id = ${c}`;
  await sql`delete from class.enrollments where student_id = ${s}`; await sql`delete from class.class_moves where student_id = ${s}`;
}});

Deno.test({ name: "리포트: 지난 기간 리포트를 나중에 만들어도 그 학생이 듦 · 만든 리포트는 뒤에 그만둔 날을 앞으로 적어도 사람과 등수가 그대로", ...opts, fn: async () => {
  await sql`delete from class.class_moves where student_id = ${Q.가}`; await sql`update class.enrollments set class_id = ${Q.A} where student_id = ${Q.가}`;
  const make = async (name: string) => { const w = (await O("reportSets", { term_id: Q.t1 })).terms.find((x: J) => x.id === Q.t1).weeks; return (await O("reportSetSave", { term_id: Q.t1, name, mocks_only: false, from: { term_id: Q.t1, on: w[0].from }, to: { term_id: Q.t1, on: w.at(-1).to }, mock_ids: [], target: "all" })).made.no as number; };
  const paper = async (no: number) => { const d = await O("reportData", { term_id: Q.t1, class_id: Q.A, k: no }); return JSON.stringify([d.students, d.reports]); };
  const a = await make("앞서 만듦"), was = await paper(a); eq(was.includes(Q.가), true);
  ok200(await st(Q.가, "left", day(-35))); eq(await paper(a), was, "만든 리포트는 글자까지 그대로");
  ok200(await st(Q.가, "left", day(-10))); const b = await make("그만둔 뒤 만듦"); eq((await paper(b)).includes(Q.가), true); eq((await O("reportSets", { term_id: Q.t1 })).sets.map((s: J) => s.n), [3, 3]);
  eq((await O("reportSets", { term_id: Q.t1 })).kids.length, 2, "학생을 골라 만들 때의 목록은 학기 끝 날의 반(그 전에 그만둔 학생은 없음 — 전체 · 반으로 만들면 듦)");
}});

Deno.test({ name: "새 학기 적용: 시작 전에 그만둔 학생에게 예정이 있으면 시작일부터 '입반' · 시작한 뒤 그만둔 학생은 건너뜀 · 예정이 없으면 그대로 그만둠", ...opts, fn: async () => {
  const s = await kid("먼저", Q.A), l = await kid("나중", Q.A); ok200(await st(s, "left", day(-10))); ok200(await st(l, "left", day(-3)));
  const from = async () => (await O("classBoard", { term_id: Q.t1, view: "next", next_term_id: Q.t2 })).from;
  await sql`insert into class.next_places (term_id, student_id, class_id, from_term_id) values (${Q.t2}, ${s}, ${Q.B}, ${Q.t1}), (${Q.t2}, ${l}, ${Q.B}, ${Q.t1}), (${Q.t2}, ${Q.나}, ${Q.A}, ${Q.t1}), (${Q.t2}, ${Q.다}, ${Q.A}, ${Q.t1})`; await from();
  const r = await O("nextApply", { term_id: Q.t1, next_term_id: Q.t2 }); eq([r.made, r.dropped, r.skipped.map((x: J) => [K[x.student_id], /시작 뒤에 그만둔 학생/.test(x.why)])], [1, 0, [["나중", true]]]);
  eq([await moves(s), (await enr(s)).status], [[[day(-10), "갑", null, "그만둠"], [day(-7), null, "을", "입반"]], "active"]); eq([(await enr(l)).status, (await enr(Q.가)).status], ["left", "left"]);
  eq([await sheet("셋"), await sheet("넷", Q.B)], ["가 나 나중 다 먼저", "먼저"]);
}});

Deno.test({ name: "명단에서 빼며 반도 그만둠: 오늘 날짜로 한 줄 · 겹침: 두 분이 다른 날짜로 그만둠 → 한 줄만 · 그만둠과 기록 저장", ...opts, fn: async () => {
  const s = await kid("보관", Q.A); await O("studentArchive", { id: s, archived: true, leave_classes: true }); eq([await moves(s), (await enr(s)).status], [[[day(0), "갑", null, "그만둠"]], "left"]); eq((await sheet("셋")).includes("보관"), true);
  const x = await kid("겹침", Q.A);
  await race(["rosterSave"], { rounds: 8, ok: 2,
    setup: async () => { await sql`delete from class.class_moves where student_id = ${x}`; await sql`update class.enrollments set status = 'active' where student_id = ${x}`; },
    calls: [() => st(x, "left", day(-25), { from: "active" }), () => st(x, "left", day(-3), { from: "active" })],
    check: async () => { const m = await moves(x); eq(m.length, 1, JSON.stringify(m)); eq((await enr(x)).status, "left"); } });
  await race(["rosterSave", "recordSave"], { rounds: 8, ok: [1, 2],
    setup: async () => { await sql`delete from class.records where student_id = ${x}`; await sql`delete from class.class_moves where student_id = ${x}`; await sql`update class.enrollments set status = 'active' where student_id = ${x}`; },
    calls: [() => st(x, "left", day(-25)), () => rec("셋", Q.A, x, "B")],
    check: async ([a, b]) => { eq(a.status, 200); const n = (await sql`select 1 from class.records where student_id = ${x}`).length; eq([n, b.status === 200 ? 1 : 0], [b.status === 200 ? 1 : 0, a.json.late ?? 0], "적힌 기록이 있으면 그만둠이 알리고, 뒤에 온 저장은 막힘"); } });
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
