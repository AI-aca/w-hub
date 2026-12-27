// 학기마다 따로 정하는 평가·경보 기준(0047 class.term_rules) 서버 시험 (로컬 Postgres, db_reset 후).
//   ① 셈: 학기 기준을 X 로 둔 답 = 과정 기준을 X 로 둔 답(주간 기록 · 항목별 · 복습 · 평가 · 관리 대상 · 경보 · 학생 리포트 — 화면이 쓰는 조회 그대로), 학기 기준이 없으면 과정 기준 그대로
//   ② 저장 · 충돌(409) · 과정 공통으로 되돌리기 · 권한 · 다른 과정의 학기 · 바뀐 내역 · 학기 지우기 전 알림
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, notDeepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { race, watch } from "./race.ts";
import { buildWorld, type World } from "./class_world.ts";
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
let w: World, course = 0, term = 0, term2 = 0, week = 0;

/** 엑셀 기록표 방식(1차 학기 비율) · 지금 기본(2차 학기 비율) */
const SHEET = { weights: { att: 5, book: 5, beh: 10, hw: 15, act: 5, test: 25, mock: 35 }, cat_weights: { 수학: 60, 과학: 40 }, hw_scale: { A: 100, B: 60, C: 20, D: 0 },
  note_penalty: 0, alert: { drop: 5, gap: 8, rep: 3, days: 3 }, mock_mode: "avg", act_mode: "grade", test_mode: "review", review_n: 3 };
const WEEKLY = { weights: { att: 5, book: 5, beh: 5, hw: 10, act: 5, test: 20, mock: 50 }, cat_weights: { 수학: 50, 과학: 50 }, hw_scale: { A: 100, B: 70, C: 40, D: 0 },
  note_penalty: 2, alert: { drop: 15, gap: 20, rep: 2, days: 7 }, mock_mode: "subject", act_mode: "count", test_mode: "week", review_n: 2 };
const save = (b: J, at: J = {}, u = "owner") => W(u, "rulesSave", { course_id: course, mock_default: {}, ...b, ...at });
/** 화면이 쓰는 조회들의 답(시각 · 기준을 정한 곳 표시만 뺌) */
const SKIP = new Set(["at", "updated_at", "today", "own"]);
/** 맡은 칸(assign · 관리 대상의 subjects)은 서버가 차례를 정하지 않아 반 · 과목 · 선생님 차례로 맞춰 견준다 */
const cellKey = (x: J) => [x.class_id ?? 0, x.subject_id, x.staff_id].join("|");
const clean = (v: unknown): unknown => Array.isArray(v) ? (v.length && v.every((x) => x && typeof x === "object" && "subject_id" in x && "staff_id" in x) ? [...v].sort((a, b) => cellKey(a).localeCompare(cellKey(b))) : v).map(clean) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([k]) => !SKIP.has(k)).map(([k, x]) => [k, clean(x)])) : v;
async function screens(): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  const get = async (name: string, action: string, b: J) => { out[name] = clean(ok200(await W("owner", action, { term_id: term, ...b }))); };
  const cell = { class_id: w.classes[0][0], subject_id: w.subjects[0][0] };
  await get("주간 입력", "weekSheet", { ...cell, week_id: week });
  await get("항목별 과제", "weekItemGrid", { ...cell, item: "hw" });
  await get("항목별 복습", "weekItemGrid", { ...cell, item: "review" });
  await get("복습 차수", "reviewScores", { subject_id: w.subjects[0][0] });
  for (const c of w.classes[0]) {
    await get(`평가 ${c}`, "evalClass", { class_id: c });
    await get(`리포트 ${c}`, "reportData", { class_id: c });
  }
  await get("평가 결과", "evalResult", { view: "class", class_id: w.classes[0][0] });
  await get("관리 대상", "focusData", {});
  await get("경보", "alertsTerm", {});
  return out;
}

Deno.test({ name: "준비: 가상 자료 · 학기 하나 더(기록 없음) · 주차 · 권한", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  const emails = Array.from({ length: 6 }, (_, i) => `rule_t${i + 1}@test.kr`);
  for (const e of emails) await login(e);
  w = await buildWorld(sql, emails);
  [course, term] = [w.courses[0], w.terms[0]];
  for (const [u, role] of [["editor", "editor"], ["viewer", "viewer"]]) {
    await login(`${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_weekly", role }] }));
    T[u] = await login(`${u}@test.kr`);
  }
  for (let i = 1; i <= 3; i++) await sql`insert into class.weeks (term_id, category, no, label) values (${term}, '수학', ${i}, ${`${i}주차`})`;
  week = (await sql`select id::int as id from class.weeks where term_id = ${term} and no = 1`)[0].id as number;
  await sql`update class.sessions s set week_id = x.id from class.weeks x where x.term_id = s.term_id and x.label = s.week_label and s.term_id = ${term}`;
  term2 = (await sql`insert into class.terms (course_id, name, starts_on, ends_on, sort) values (${course}, '2차', '2025-08-01', '2025-12-31', 2) returning id::int as id`)[0].id as number;
  await sql`analyze`; // 갓 넣은 자료라 통계가 없으면 질의가 느린 길을 고를 수 있다
}});

Deno.test({ name: "셈: 학기 기준 X = 과정 기준 X, 학기 기준이 없으면 과정 기준 — 주간 기록 · 평가 · 관리 대상 · 경보 · 리포트", ...opts, fn: async () => {
  ok200(await save(SHEET));
  const sheet = await screens();
  ok200(await save(WEEKLY));
  const weekly = await screens();
  for (const k of ["주간 입력", "항목별 과제", "항목별 복습", "복습 차수", `평가 ${w.classes[0][0]}`, `리포트 ${w.classes[0][0]}`, "평가 결과", "관리 대상", "경보"]) notDeepStrictEqual(sheet[k], weekly[k], `${k}: 두 기준의 답이 달라야 시험이 뜻이 있음`);
  const r = ok200(await save(SHEET, { term_id: term }));
  eq([r.rules.own, r.own_terms], [true, [term]]);
  const now = await screens();
  for (const k of Object.keys(sheet)) eq(now[k], sheet[k], `${k}: 과정은 WEEKLY 인데 이 학기는 SHEET 로 셈`);
  eq([ok200(await W("viewer", "weekSheet", { term_id: term, class_id: w.classes[0][0], subject_id: w.subjects[0][0], week_id: week })).modes].map((m: J) => [m.act, m.test, m.hw_scale, m.own]), [["grade", "review", SHEET.hw_scale, true]], "환산 글이 읽는 값");
  // 과정 기준을 다시 바꿔도 따로 정한 학기는 그대로
  ok200(await save({ ...WEEKLY, weights: { ...WEEKLY.weights, mock: 40, hw: 20 } }));
  const after = await screens();
  for (const k of Object.keys(sheet)) eq(after[k], sheet[k], `${k}: 과정 기준을 바꿔도 그대로`);
  ok200(await save(WEEKLY));
  // 되돌리면 과정 기준
  const g = ok200(await W("owner", "rulesGet", { term_id: term }));
  const c = ok200(await W("owner", "rulesTermClear", { term_id: term, from: g.rules }));
  eq([c.rules.own, c.own_terms, c.rules.act_mode], [false, [], "count"]);
  const back = await screens();
  for (const k of Object.keys(weekly)) eq(back[k], weekly[k], `${k}: 되돌린 뒤 과정 기준`);
}});

Deno.test({ name: "읽기: 과정 기준은 따로 정한 학기를 빼고 세고, 학기는 쓰는 기준과 그 학기 기록만 셈", ...opts, fn: async () => {
  await sql`delete from class.term_rules`;
  const c0 = ok200(await W("viewer", "rulesGet", { course_id: course }));
  eq([c0.rules.own, c0.used.terms, c0.own_terms], [false, 1, []]);
  const t0 = ok200(await W("viewer", "rulesGet", { course_id: course, term_id: term2 }));
  eq([t0.rules.own, t0.rules.weights, t0.used, t0.used_course], [false, c0.rules.weights, { terms: 0, students: 0 }, c0.used], "기준이 없는 학기는 과정 기준");
  ok200(await save(SHEET, { term_id: term }));
  const c1 = ok200(await W("viewer", "rulesGet", { course_id: course })), t1 = ok200(await W("viewer", "rulesGet", { term_id: term }));
  eq([c1.used, c1.own_terms, c1.rules.weights], [{ terms: 0, students: 0 }, [term], WEEKLY.weights], "따로 정한 학기는 과정 기준을 바꿔도 다시 계산되지 않음");
  eq([t1.rules.own, t1.used, t1.used_course], [true, c0.used, undefined]);
  eq(ok200(await W("viewer", "rulesGet", { term_id: term2 })).rules.weights, WEEKLY.weights, "다른 학기는 과정 기준 그대로");
}});

Deno.test({ name: "저장 지킴: 충돌 409 · 비율 합 · 권한 · 다른 과정의 학기 · 과목 만점은 과정 것 · 바뀐 내역 · 학기 지우기 전 알림", ...opts, fn: async () => {
  const seen = ok200(await W("owner", "rulesGet", { term_id: term })).rules;
  ok200(await save({ ...SHEET, note_penalty: 1, from: seen }, { term_id: term }));
  eq((await save({ ...SHEET, note_penalty: 3, from: seen }, { term_id: term })).status, 409, "그사이 바뀐 기준");
  eq((await W("owner", "rulesTermClear", { term_id: term, from: seen })).status, 409, "옛 기준을 보고 되돌리기");
  eq((await save({ ...SHEET, weights: { ...SHEET.weights, mock: 30 } }, { term_id: term })).json.code, "weights_sum");
  eq((await save(SHEET, { term_id: term }, "editor")).status, 403);
  eq((await W("editor", "rulesTermClear", { term_id: term, from: seen })).status, 403);
  ok((await save(SHEET, { term_id: 999999 })).status >= 400);
  const other = w.terms[1], before = ok200(await W("owner", "rulesGet", { term_id: other })).rules;
  ok200(await save(SHEET, { term_id: term }));
  eq(ok200(await W("owner", "rulesGet", { term_id: other })).rules, before, "다른 과정은 그대로");
  await sql`update class.rules set mock_default = ${sql.json({ [w.subjects[0][0]]: 100 })} where course_id = ${course}`;
  eq(ok200(await W("owner", "rulesGet", { term_id: term })).rules.mock_default, { [w.subjects[0][0]]: 100 });
  const log = ok200(await W("owner", "classLog", { term_id: term, screen: "rules" })).rows as J[];
  ok(log.some((x) => x.label === "이 학기 기준"), "학기 기준은 바뀐 내역에 따로 적힘");
  eq((ok200(await W("owner", "classLog", { term_id: term2, screen: "rules" })).rows as J[]).filter((x) => x.label === "이 학기 기준"), [], "다른 학기 내역에는 없음");
  // 기준만 있는 빈 학기도 말없이 지우지 않는다
  ok200(await save(SHEET, { term_id: term2 }));
  const del = await W("owner", "classSetup", { kind: "term", course_id: course, id: term2, remove: true });
  ok(del.status === 400 && String(del.json.error).includes("이 학기 평가 기준 1"), JSON.stringify(del.json));
  ok200(await W("owner", "rulesTermClear", { term_id: term2, from: ok200(await W("owner", "rulesGet", { term_id: term2 })).rules }));
  ok200(await W("owner", "classSetup", { kind: "term", course_id: course, id: term2, remove: true }));
  eq((await sql`select count(*)::int as n from class.term_rules`)[0].n, 1);
}});

Deno.test({ name: "감점 · 가점(0048): 정하지 않으면 고정값, 정한 학기만 그 값으로 셈 · 옛 화면(points 없음) 저장은 그대로 · 범위", ...opts, fn: async () => {
  const FIX = { abs: 5, late: 2, book: 5, beh: 3, act: 5 }, TWICE = { abs: 10, late: 4, book: 10, beh: 6, act: 10 };
  await sql`delete from class.term_rules`;
  ok200(await save(WEEKLY)); // points 를 보내지 않는 옛 화면
  await sql`update class.rules set points = '{}' where course_id = ${course}`;
  eq(ok200(await W("owner", "rulesGet", { course_id: course })).rules.points, FIX, "빈 값 = 고정값");
  const one = async () => ok200(await W("owner", "evalClass", { term_id: term, class_id: w.classes[0][0] }));
  const base = await one(), all = await screens();
  ok200(await save({ ...WEEKLY, points: FIX }));
  eq(await screens(), all, "고정값을 적어 저장해도 셈이 같음");
  // 이 학기만 두 배로: 감점은 두 배, 발표는 두 배(100까지)
  ok200(await save({ ...WEEKLY, points: TWICE }, { term_id: term }));
  const now = await one();
  eq(now.points, TWICE);
  const seen = { attendance: 0, textbook: 0, attitude: 0, activity: 0 };
  for (const [i, r] of (now.rows as J[]).entries()) for (const [sub, c] of Object.entries(r.comp as J)) {
    const b = base.rows[i].comp[sub];
    for (const k of ["attendance", "textbook", "attitude"] as const) { eq(c[k], Math.max(0, 100 - 2 * (100 - b[k])), `${k} 감점 두 배`); if (c[k] !== b[k]) seen[k]++; }
    eq(c.activity, Math.min(100, 2 * b.activity), "발표 두 배"); if (c.activity !== b.activity) seen.activity++;
    eq([c.homework, c.test, c.mock, c.ded, c.behN, c.actN], [b.homework, b.test, b.mock, b.ded, b.behN, b.actN], "다른 항목 · 태도 지적 횟수 · 발표 횟수는 그대로");
  }
  ok(Object.values(seen).every((n) => n > 0), `네 항목 모두 달라진 학생이 있음 ${JSON.stringify(seen)}`);
  const texts = async () => (await Promise.all(w.classes[0].map((c) => W("owner", "reportData", { term_id: term, class_id: c })))).map((r) => JSON.stringify(ok200(r))).join("");
  const t = await texts();
  ok(!t.includes("발표 1회 5점") && !t.includes("(1회 5점"), "리포트 글도 이 학기 값");
  eq(ok200(await W("owner", "rulesGet", { course_id: course })).rules.points, FIX, "과정 공통은 그대로");
  // 옛 화면: from · 본문에 points 가 없어도 저장되고 정한 값은 남는다
  const { points: _p, ...old } = ok200(await W("owner", "rulesGet", { term_id: term })).rules;
  eq(ok200(await save({ ...WEEKLY, note_penalty: 1, from: old }, { term_id: term })).rules.points, TWICE);
  // points 만 다른 기준을 보고 저장하면 409
  eq((await save({ ...WEEKLY, points: FIX, from: { ...old, note_penalty: 1, points: FIX } }, { term_id: term })).status, 409);
  const bad = await save({ ...WEEKLY, points: { ...FIX, late: 101 } }, { term_id: term });
  eq([bad.status, String(bad.json.error).includes("감점 · 가점 지각")], [400, true], JSON.stringify(bad.json));
  ok((ok200(await W("owner", "classLog", { term_id: term, screen: "rules" })).rows as J[]).some((x) => JSON.stringify(x).includes("결석 −10")), "바뀐 내역에 바꾼 감점이 보임");
  await sql`delete from class.term_rules`;
}});

Deno.test({ name: "같은 순간: 같은 기준을 보고 두 사람이 저장 · 저장과 되돌리기 → 하나만 되고 나머지는 409", ...opts, fn: async () => {
  const first = async () => { await sql`delete from class.term_rules`; return ok200(await W("owner", "rulesGet", { term_id: term })).rules as J; };
  await race(["rulesSave"], { rounds: 5, statuses: [200, 409], setup: first, calls: [1, 3].map((p) => (from: J) => save({ ...SHEET, note_penalty: p, from }, { term_id: term })) });
  const own = async () => { await sql`delete from class.term_rules`; return ok200(await save(SHEET, { term_id: term })).rules as J; };
  await race(["rulesTermClear", "rulesSave"], { rounds: 5, statuses: [200, 409], setup: own,
    calls: [(from: J) => W("owner", "rulesTermClear", { term_id: term, from }), (from: J) => save({ ...SHEET, note_penalty: 3, from }, { term_id: term })] });
}});

Deno.test({ name: "마침", ...opts, fn: async () => { await sql.end(); jwks.shutdown(); } });
