// 실전특강 시험(eval_rounds·eval_parts·eval_scores) 동작 서버 시험 (로컬 Postgres, db_reset 후). 짜임 문서 3절·4절·6절, 부록 A7·A8.
// 회차 만들기·고치기·지우기 · 점수·응시 표시·붙여넣기 · 시험 날의 반 · 특강 밖 응시자 · 결과 세 보기 · 같이 쓰기(race).
// 숫자는 손으로 계산한 값. 칸 = 수학(100)·물리(30)·화학(30), 수학:과학 60:40 → 환산 = 수학%×120 + 과학 합/60×80.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { race, same, watch } from "./race.ts";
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
const near = (a: number | null | undefined, b: number, m: string) => ok(a != null && Math.abs(a - b) < 1e-9, `${m}: ${a} ≠ ${b}`);
const I: J = {};
const PARTS = [{ label: "수학", category: "수학", max_score: 100 }, { label: "물리", category: "과학", max_score: 30 }, { label: "화학", category: "과학", max_score: 30 }];
const rounds = async () => ok200(await W("viewer", "evalRounds", { term_id: I.term })).rounds as J[];
const sheet = async (no: number, class_id?: number) => ok200(await W("viewer", "evalScores", { term_id: I.term, round_no: no, class_id })).sheet as J;
const rowOf = (s: J, sid: string) => s.rows.find((r: J) => r.student.student_id === sid);

Deno.test({ name: "준비: 과정·반 둘·과목·학생(수강 4 + 특강 밖 1)·권한", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  for (const a of ["class", "scores_weekly"]) await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = ${a}`;
  for (const [u, role] of [["mgr", "admin"], ["tch", "editor"], ["viewer", "viewer"]] as [string, string][]) {
    await login(`${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, status: "approved", memberships: [{ workspace_id: "weiz", area: "class", role }, { workspace_id: "weiz", area: "scores_weekly", role }] }));
    T[u] = await login(`${u}@test.kr`);
  }
  ok200(await W("owner", "classSetup", { kind: "course", name: "가상 과정" }));
  I.course = ok200(await W("owner", "classMeta")).courses[0].id;
  ok200(await W("owner", "classSetup", { kind: "term", course_id: I.course, name: "1차", starts_on: "2026-09-01", ends_on: "2026-12-31" }));
  ok200(await W("owner", "classSetup", { kind: "subject", course_id: I.course, name: "대수", category: "수학" }));
  for (const n of ["A반", "B반"]) ok200(await W("owner", "classSetup", { kind: "class", course_id: I.course, name: n }));
  const m = ok200(await W("owner", "classMeta"));
  I.term = m.terms[0].id; I.sub = m.subjects[0].id; I.A = m.classes[0].id; I.B = m.classes[1].id;
  ok200(await W("owner", "sessionSave", { term_id: I.term, on_date: "2026-09-05", start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [{ class_id: I.A, subject_id: I.sub }, { class_id: I.B, subject_id: I.sub }] }));
  for (const [n, cls] of [["가", I.A], ["나", I.A], ["다", I.A], ["라", I.B]] as [string, number][]) {
    const s = ok200(await W("owner", "studentSave", { name: `가상${n}` }));
    ok200(await W("owner", "rosterAdd", { course_id: I.course, student_ids: [s.id] }));
    const r = ok200(await W("owner", "rosterList", { course_id: I.course })).rows.find((x: J) => x.student_id === s.id);
    ok200(await W("owner", "rosterSave", { course_id: I.course, student_id: s.id, ver: r.ver, class_id: cls }));
    I[n] = s.id;
  }
  I.밖 = ok200(await W("owner", "studentSave", { name: "가상밖" })).id; // 수강 등록 없음(응시자 전체 석차 회차용)
  // 라: 10-01 에 B반 → A반(승급). 시험 1회(09-12)는 B반, 2회(10-10)는 A반
  await sql`insert into class.class_moves (course_id, student_id, on_date, from_class, to_class, kind) values (${I.course}, ${I.라}, '2026-10-01', ${I.B}, ${I.A}, '승급')`;
  await sql`update class.enrollments set class_id = ${I.A} where course_id = ${I.course} and student_id = ${I.라}`;
}});

Deno.test({ name: "회차 만들기·고치기: 관리 권한만, 다음 번호, 칸 검사, 기본 칸 구성", ...opts, fn: async () => {
  const empty = ok200(await W("viewer", "evalRounds", { term_id: I.term }));
  eq([empty.rounds, empty.next.no, empty.next.parts.map((p: J) => p.label)], [[], 1, ["수학", "물리", "화학", "생명", "지구"]], "지난 회차가 없으면 기록표 구성");
  eq((await W("tch", "evalRoundSave", { term_id: I.term, on_date: "2026-09-12", parts: PARTS })).status, 403, "입력 권한으로는 회차를 못 만듦");
  for (const parts of [[], [{ label: "수학", category: "수학", max_score: 100 }, { label: "수학", category: "과학", max_score: 30 }], [{ label: "수학", category: "국어", max_score: 100 }],
    [{ label: "수학", category: "수학", max_score: 0 }], [{ label: "수학", category: "수학", max_score: 1001 }], [{ label: "", category: "수학", max_score: 10 }]]) {
    eq((await W("mgr", "evalRoundSave", { term_id: I.term, on_date: "2026-09-12", parts })).status, 400, JSON.stringify(parts));
  }
  eq((await W("mgr", "evalRoundSave", { term_id: I.term, on_date: "2026-13-01", parts: PARTS })).status, 400, "날짜");
  eq((await W("mgr", "evalRoundSave", { term_id: I.term, on_date: "2026-09-12", rank_basis: "x", parts: PARTS })).status, 400, "석차 기준");
  const r1 = ok200(await W("mgr", "evalRoundSave", { term_id: I.term, name: "1차", on_date: "2026-09-12", parts: PARTS }));
  eq([r1.no, r1.ver], [1, 1]);
  eq((await W("mgr", "evalRoundSave", { term_id: I.term, no: 1, on_date: "2026-10-10", parts: PARTS })).status, 400, "같은 번호");
  const r2 = ok200(await W("mgr", "evalRoundSave", { term_id: I.term, name: "2차", on_date: "2026-10-10", rank_basis: "all", parts: PARTS }));
  eq(r2.no, 2);
  const rs = await rounds();
  eq(rs.map((x) => [x.no, x.name, x.on_date, x.rank_basis, x.parts.map((p: J) => [p.label, p.category, p.max_score])]),
    [[1, "1차", "2026-09-12", "course", PARTS.map((p) => [p.label, p.category, p.max_score])], [2, "2차", "2026-10-10", "all", PARTS.map((p) => [p.label, p.category, p.max_score])]]);
  eq(ok200(await W("viewer", "evalRounds", { term_id: I.term })).next, { no: 3, parts: PARTS }, "새 회차 기본 = 지난 회차 칸 구성");
  I.r1 = rs[0]; I.r2 = rs[1];
  I.p1 = Object.fromEntries(I.r1.parts.map((p: J) => [p.label, p.id])); I.p2 = Object.fromEntries(I.r2.parts.map((p: J) => [p.label, p.id]));
  // 고치기: ver 가 다르면 409, 칸 이름 서로 바꾸기도 됨
  eq((await W("mgr", "evalRoundSave", { term_id: I.term, id: I.r1.id, ver: 99, on_date: "2026-09-12", parts: I.r1.parts })).status, 409);
  const sw = I.r1.parts.map((p: J) => ({ ...p, label: p.label === "물리" ? "화학" : p.label === "화학" ? "물리" : p.label }));
  const v2 = ok200(await W("mgr", "evalRoundSave", { term_id: I.term, id: I.r1.id, ver: 1, name: "1차", on_date: "2026-09-12", parts: sw })).ver;
  const back = I.r1.parts.map((p: J) => ({ ...p }));
  I.r1.ver = ok200(await W("mgr", "evalRoundSave", { term_id: I.term, id: I.r1.id, ver: v2, name: "1차", on_date: "2026-09-12", parts: back })).ver;
  eq((await rounds())[0].parts.map((p: J) => [p.id, p.label]), I.r1.parts.map((p: J) => [p.id, p.label]), "이름 바꾸고 되돌림 — 칸 번호는 그대로");
}});

Deno.test({ name: "점수 저장: 입력 권한 · 0~만점 · 빈 값 = 비움 · from 충돌 · 응시 표시 · 특강 밖 학생 · 시험 날의 반", ...opts, fn: async () => {
  const put = (u: string, part_id: number, student_id: string, value: unknown, extra: J = {}) => W(u, "evalScoreSave", { term_id: I.term, part_id, student_id, value, ...extra });
  eq((await put("viewer", I.p1.수학, I.가, 80)).status, 403);
  for (const v of [101, -1, "x"]) eq((await put("tch", I.p1.수학, I.가, v)).status, 400, JSON.stringify(v));
  eq((await put("tch", I.p1.물리, I.가, 31)).status, 400, "물리 만점 30");
  eq((await put("tch", I.p1.수학, I.밖, 50)).status, 400, "특강 학생만 회차에 특강 밖 학생은 못 넣음");
  eq((await put("tch", 999999, I.가, 50)).status, 404);
  eq(ok200(await put("tch", I.p1.수학, I.가, 80.25)).value, 80.3, "소수 첫째 자리");
  eq(ok200(await put("tch", I.p1.수학, I.가, 80, { from: 1 })), { ok: true, conflict: true, value: 80.3 }, "보던 값이 다르면 쓰지 않음");
  eq(ok200(await put("tch", I.p1.수학, I.가, 80, { from: 80.3 })).value, 80);
  // 1회(09-12): 가 80·15·15 · 나 수학 미응시(물리 30) · 다 빼기 · 라(B반 때) 60·30·빈칸
  for (const [sid, v] of [[I.가, [80, 15, 15]], [I.나, [null, 30, null]], [I.다, [90, 30, 30]], [I.라, [60, 30, null]]] as [string, (number | null)[]][]) {
    for (const [k, lb] of ["수학", "물리", "화학"].entries()) if (v[k] != null) ok200(await put("tch", I.p1[lb], sid, v[k]));
  }
  ok200(await W("tch", "evalScoreSave", { term_id: I.term, round_id: I.r1.id, student_id: I.나, state: "미응시" }));
  ok200(await put("tch", I.p1.물리, I.나, 30)); // 미응시 표시 뒤 물리 점수 → 그 칸만 응시로
  eq(ok200(await W("tch", "evalScoreSave", { term_id: I.term, round_id: I.r1.id, student_id: I.다, state: "빼기", from: "응시" })).value, "빼기");
  eq(ok200(await W("tch", "evalScoreSave", { term_id: I.term, round_id: I.r1.id, student_id: I.다, state: "응시", from: "미응시" })).conflict, true);
  eq((await W("tch", "evalScoreSave", { term_id: I.term, round_id: I.r1.id, student_id: I.다, state: "결시" })).status, 400);
  const s = await sheet(1);
  const g = rowOf(s, I.가), n = rowOf(s, I.나), d = rowOf(s, I.다), r = rowOf(s, I.라);
  near(g.conv, 80 / 100 * 120 + 30 / 60 * 80, "가 환산 136"); near(r.conv, 60 / 100 * 120 + 30 / 60 * 80, "라 환산 112(화학 빈칸 = 0)");
  eq([n.conv, n.state, d.conv, d.state, d.rank], [null, "응시", null, "빼기", null], "나: 수학이 비면 안 본 회 · 다: 빼기");
  eq([g.rank, r.rank, s.cnt], [1, 2, 2]);
  eq([g.class_id, r.class_id], [I.A, I.B], "점수 칸의 반 = 시험 날의 반(라는 10-01 에 A반으로 옮김)");
  eq((await sheet(1, I.B)).rows.map((x: J) => x.student.student_id), [I.라], "반 거르기 = 시험 날의 반");
  // 2회(응시자 전체 석차): 특강 밖 학생도 넣고 석차에 듦. 라는 이제 A반
  ok200(await put("tch", I.p2.수학, I.밖, 100)); ok200(await put("tch", I.p2.물리, I.밖, 30)); ok200(await put("tch", I.p2.화학, I.밖, 30));
  ok200(await put("tch", I.p2.수학, I.라, 50));
  const s2 = await sheet(2);
  eq([rowOf(s2, I.밖).out, rowOf(s2, I.밖).rank, rowOf(s2, I.라).rank, rowOf(s2, I.라).class_id, s2.cnt], [true, 1, 2, I.A, 2]);
}});

Deno.test({ name: "붙여넣기: 전부 검사 뒤 쓰기, 하나라도 틀리면 아무것도 안 넣음", ...opts, fn: async () => {
  const before = (await sheet(2)).rows.map((x: J) => [x.student.student_id, x.scores]);
  const bad = await W("tch", "evalScoresPaste", { term_id: I.term, round_id: I.r2.id, rows: [{ student_id: I.가, scores: { [I.p2.수학]: 70 } }, { student_id: I.나, scores: { [I.p2.물리]: 99 } }] });
  eq([bad.status, String(bad.json.error).includes("2째 줄 물리")], [400, true]);
  eq((await sheet(2)).rows.map((x: J) => [x.student.student_id, x.scores]), before, "틀린 줄이 있으면 아무것도 안 넣음");
  eq((await W("tch", "evalScoresPaste", { term_id: I.term, round_id: I.r2.id, rows: [{ student_id: I.가, scores: {} }, { student_id: I.가, scores: {} }] })).status, 400, "같은 학생 두 줄");
  const j = ok200(await W("tch", "evalScoresPaste", { term_id: I.term, round_id: I.r2.id, rows: [
    { student_id: I.가, scores: { [I.p2.수학]: 70, [I.p2.물리]: 20, [I.p2.화학]: "" } }, { student_id: I.나, scores: { [I.p2.수학]: 40 }, state: "빼기" },
  ] }));
  eq([j.rows, j.cells], [2, 4]);
  const s = await sheet(2);
  eq([rowOf(s, I.가).scores[I.p2.수학], rowOf(s, I.가).scores[I.p2.화학], rowOf(s, I.나).state], [70, null, "빼기"]);
}});

Deno.test({ name: "평가·결과: 모의 몫 = 회 환산 ÷ 2 평균(세 과목 같게) · 반 = 기준일의 반 · 결과 세 보기", ...opts, fn: async () => {
  // 1회: 가 136 · 라 112 / 2회: 가 70/100×120 + 20/60×80 = 110.67 · 라 50×1.2 = 60
  const ev = ok200(await W("viewer", "evalClass", { term_id: I.term, class_id: I.A, on_date: "2026-12-01" }));
  const g = ev.rows.find((r: J) => r.student_id === I.가), r = ev.rows.find((x: J) => x.student_id === I.라);
  near(g.mock100, (136 + (70 * 1.2 + 20 / 60 * 80)) / 2 / 2, "가 모의 몫");
  near(r.mock100, (112 + 60) / 2 / 2, "라 모의 몫(B반 때 본 회도 학생 것)");
  eq([r.moved_in, ev.on_date], [{ on_date: "2026-10-01", from_class: I.B }, "2026-12-01"], "옮겨 온 표시");
  eq(ev.rows.map((x: J) => x.student_id).includes(I.라), true, "기준일에 A반");
  const old = ok200(await W("viewer", "evalClass", { term_id: I.term, class_id: I.B, on_date: "2026-09-20" }));
  eq(old.rows.map((x: J) => x.student_id), [I.라], "기준일을 옮기기 전으로 두면 옛 반에서 보임");
  const cls = ok200(await W("viewer", "evalResult", { term_id: I.term, view: "class", class_id: I.A, on_date: "2026-12-01" }));
  eq([cls.cards.n, cls.rows.length, Object.keys(cls.rows[0].sub).length], [4, 4, 1]);
  eq(cls.rows.every((x: J) => x.sub[I.sub].items.mock === ev.rows.find((y: J) => y.student_id === x.student.student_id).mock100), true, "항목 모의 = 모의 몫");
  const grp = ok200(await W("viewer", "evalResult", { term_id: I.term, view: "group", class_id: I.A, on_date: "2026-12-01" }));
  eq(grp.rows.map((x: J) => x.rank).sort(), cls.rows.map((x: J) => x.rank).sort(), "묶음이 반 하나면 반내석차와 같음");
  await sql`update class.classes set rank_grp = '가' where course_id = ${I.course}`;
  const grp2 = ok200(await W("viewer", "evalResult", { term_id: I.term, view: "group", rank_grp: "가", on_date: "2026-09-20" }));
  eq(grp2.rows.length, 4, "묶음 = A반 3 + B반 1(기준일 09-20)");
  const mk = ok200(await W("viewer", "evalResult", { term_id: I.term, view: "mock" }));
  eq(mk.rounds.map((x: J) => [x.no, x.basis]), [[1, "course"], [2, "all"]]);
  const mrow = (sid: string) => mk.rows.find((x: J) => x.student.student_id === sid);
  near(mrow(I.가).sum, 136 + 70 * 1.2 + 20 / 60 * 80, "합계 = 환산 합");
  eq([mrow(I.밖).by[1].conv, mrow(I.밖).by[2].rank, mrow(I.밖).out, mrow(I.밖).class_id], [null, 1, true, null]);
  eq(mrow(I.가).sum_rank, 1);
  eq((await W("viewer", "evalResult", { term_id: I.term, view: "x" })).status, 400);
}});

Deno.test({ name: "회차 번호 바꾸기(커트라인 같이)·칸 지우기·만점 낮추기·회차 지우기 검사", ...opts, fn: async () => {
  ok200(await W("mgr", "cutSave", { term_id: I.term, round: 2, grp: 0, value: 150 }));
  const r2 = (await rounds())[1];
  const parts = r2.parts.map((p: J) => ({ id: p.id, label: p.label, category: p.category, max_score: p.max_score }));
  eq((await W("mgr", "evalRoundSave", { term_id: I.term, id: r2.id, ver: r2.ver, on_date: r2.on_date, parts: parts.slice(0, 2) })).status, 400, "점수가 있는 칸은 못 지움");
  eq((await W("mgr", "evalRoundSave", { term_id: I.term, id: r2.id, ver: r2.ver, on_date: r2.on_date, parts: parts.map((p: J, i: number) => i ? p : { ...p, max_score: 50 }) })).status, 400, "넣은 점수(100)보다 만점을 낮추지 못함");
  const j = ok200(await W("mgr", "evalRoundSave", { term_id: I.term, id: r2.id, ver: r2.ver, no: 5, rank_basis: "all", on_date: r2.on_date, parts }));
  eq(j.no, 5);
  eq(ok200(await W("viewer", "evalClass", { term_id: I.term, class_id: I.A })).cut, { 5: { 0: 150 } }, "커트라인이 새 번호로 옮겨 감");
  eq((await W("mgr", "evalRoundDelete", { term_id: I.term, id: r2.id, ver: j.ver })).status, 400, "점수가 있으면 못 지움");
  const r3 = ok200(await W("mgr", "evalRoundSave", { term_id: I.term, on_date: "2026-11-07", parts: PARTS }));
  eq(r3.no, 6, "다음 번호 = 가장 큰 번호 + 1");
  ok200(await W("mgr", "cutSave", { term_id: I.term, round: 6, grp: 1, value: 120 }));
  eq((await W("mgr", "evalRoundDelete", { term_id: I.term, id: r3.id, ver: 99 })).status, 409);
  ok200(await W("mgr", "evalRoundDelete", { term_id: I.term, id: r3.id, ver: r3.ver }));
  eq([(await rounds()).map((x) => x.no), ok200(await W("viewer", "evalClass", { term_id: I.term, class_id: I.A })).cut[6]], [[1, 5], undefined], "회차와 그 커트라인이 함께 지워짐");
}});

// 같이 쓰기 시험: 회차 줄 잠금(점수 = for share, 고치기·지우기 = for update)이 순서를 정하는지 10번씩 되풀이해 본다(경합은 확률이라 10회 — 한 회 1초 안쪽).
Deno.test({ name: "같이 쓰기: 같은 칸 점수 from 저장은 하나만 · 점수 저장과 회차 지우기 · 점수 저장과 만점 낮추기 · 붙여넣기 둘 · 새 회차 번호 둘", ...opts, fn: async () => {
  const put = (u: string, part_id: number, sid: string, value: unknown, from?: unknown) => W(u, "evalScoreSave", { term_id: I.term, part_id, student_id: sid, value, ...(from !== undefined ? { from } : {}) });
  await race(["evalScoreSave"], { rounds: 10, ok: 2,
    setup: async () => { await sql`delete from class.eval_scores where part_id = ${I.p1.화학} and student_id = ${I.다}`; },
    calls: [() => put("tch", I.p1.화학, I.다, 10, null), () => put("owner", I.p1.화학, I.다, 20, null)],
    check: async ([a, b]) => {
      eq([a.json.conflict === true, b.json.conflict === true].sort(), [false, true], "보던 값(빈칸)에서 같은 칸을 동시에 고치면 하나만");
      const [x] = await sql`select score::float as v from class.eval_scores where part_id = ${I.p1.화학} and student_id = ${I.다}`;
      ok(x.v === 10 || x.v === 20);
    } });
  // 회차 지우기 vs 점수 저장: 지우기가 먼저면 저장은 404(없는 회차), 저장이 먼저면 지우기는 400(점수 있음) — 어느 쪽이든 '지운 회차에 점수 남음' 0
  await race(["evalRoundDelete", "evalScoreSave"], { rounds: 10,
    setup: async () => {
      const r = ok200(await W("mgr", "evalRoundSave", { term_id: I.term, on_date: "2026-12-05", parts: PARTS.slice(0, 1) }));
      const p = (await sql`select id::int as id from class.eval_parts where round_id = ${r.id}`)[0].id as number;
      return { ...r, p };
    },
    calls: [(s: J) => W("mgr", "evalRoundDelete", { term_id: I.term, id: s.id, ver: s.ver }), (s: J) => put("tch", s.p, I.가, 50)],
    check: async (rs, s: J) => {
      const sts = rs.map((x) => x.status).sort();
      ok(JSON.stringify(sts) === "[200,404]" || JSON.stringify(sts) === "[200,400]", `상태 ${sts}`);
      const [n] = await sql`select count(*)::int as n from class.eval_rounds where id = ${s.id}`;
      const [m] = await sql`select count(*)::int as n from class.eval_scores where part_id = ${s.p}`;
      eq([n.n, m.n].join(), rs[0].status === 200 ? "0,0" : "1,1", "지운 회차에 점수가 남지 않고, 남은 회차엔 점수가 있음");
      if (n.n) { await sql`delete from class.eval_scores where part_id = ${s.p}`; await sql`delete from class.eval_rounds where id = ${s.id}`; }
    } });
  // 만점 낮추기 vs 점수 저장: 만점보다 큰 점수가 남는 일 0
  await race(["evalRoundSave", "evalScoreSave"], { rounds: 10,
    setup: async () => {
      const r = ok200(await W("mgr", "evalRoundSave", { term_id: I.term, on_date: "2026-12-12", parts: PARTS.slice(0, 1) }));
      const p = (await sql`select id::int as id from class.eval_parts where round_id = ${r.id}`)[0].id as number;
      return { ...r, p };
    },
    calls: [(s: J) => W("mgr", "evalRoundSave", { term_id: I.term, id: s.id, ver: s.ver, on_date: "2026-12-12", parts: [{ id: s.p, label: "수학", category: "수학", max_score: 60 }] }), (s: J) => put("tch", s.p, I.가, 80)],
    check: async (_rs, s: J) => {
      const [x] = await sql`select count(*)::int as n from class.eval_scores e join class.eval_parts p on p.id = e.part_id where p.id = ${s.p} and e.score > p.max_score`;
      eq(x.n, 0, "만점을 넘는 점수 없음");
      await sql`delete from class.eval_scores where part_id = ${s.p}`; await sql`delete from class.eval_rounds where id = ${s.id}`;
    } });
  // 붙여넣기 둘(같은 학생들, 반대 차례): 멈춤·5xx 없이 둘 다 끝남, 칸마다 한 값
  await race(["evalScoresPaste"], { rounds: 10, ok: 2,
    calls: same(2, (_s: unknown, k: number) => W("tch", "evalScoresPaste", { term_id: I.term, round_id: I.r1.id,
      rows: (k ? [I.라, I.가] : [I.가, I.라]).map((sid) => ({ student_id: sid, scores: { [I.p1.물리]: 10 + k } })) })),
    check: async () => {
      const xs = await sql`select score::float as v from class.eval_scores where part_id = ${I.p1.물리} and student_id = any(${[I.가, I.라]}::uuid[])`;
      eq(xs.length, 2); ok(xs.every((x) => x.v === 10 || x.v === 11));
    } });
  // 새 회차 둘을 동시에: 번호가 겹치지 않음
  await race(["evalRoundSave"], { rounds: 10, ok: 2,
    calls: same(2, () => W("mgr", "evalRoundSave", { term_id: I.term, on_date: "2026-12-19", parts: PARTS.slice(0, 1) })),
    check: async ([a, b]) => {
      ok(a.json.no !== b.json.no, "번호가 겹치지 않음");
      for (const x of [a, b]) await sql`delete from class.eval_rounds where id = ${x.json.id}`;
    } });
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
