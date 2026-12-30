// 실전특강 복습 테스트(class.review_scores) 동작 서버 시험 (로컬 Postgres, db_reset 후). 짜임 문서 1절·8-2·부록 A2, 계산 7절(복습 = 응시한 차수 평균, 빼기 제외).
// 읽기(반·그 날의 반·점수 있는 다른 학생) · 한 칸 저장(점수·응시 표시·from 충돌·차수 한도·권한) · 붙여넣기(전부 검사 뒤 쓰기) · 평가에 들어감 · 같이 쓰기(race).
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
const I: J = {};
const read = async (b: J = {}) => ok200(await W("viewer", "reviewScores", { term_id: I.term, subject_id: I.sub, ...b }));
const rowOf = (d: J, sid: string) => d.rows.find((r: J) => r.student.student_id === sid);
const cell = async (sid: string, no: number) => (await sql`select score::float as score, state, class_id::int as class_id, session_id::int as session_id, ver::int as ver
  from class.review_scores where term_id = ${I.term} and subject_id = ${I.sub} and student_id = ${sid} and no = ${no}`)[0] ?? null;
const put = (u: string, sid: string, no: number, b: J) => W(u, "reviewSave", { term_id: I.term, subject_id: I.sub, student_id: sid, no, ...b });

Deno.test({ name: "준비: 과정·반 둘·과목 둘·학생 넷(한 명은 10-01 에 B → A 승급)·권한", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  for (const a of ["class", "scores_weekly"]) await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = ${a}`;
  for (const [u, role] of [["tch", "editor"], ["viewer", "viewer"]] as [string, string][]) {
    await login(`${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, status: "approved", memberships: [{ workspace_id: "weiz", area: "class", role }, { workspace_id: "weiz", area: "scores_weekly", role }] }));
    T[u] = await login(`${u}@test.kr`);
  }
  ok200(await W("owner", "classSetup", { kind: "course", name: "가상 과정" }));
  I.course = ok200(await W("owner", "classMeta")).courses[0].id;
  ok200(await W("owner", "classSetup", { kind: "term", course_id: I.course, name: "1차", starts_on: "2026-09-01", ends_on: "2026-12-31" }));
  for (const n of ["대수", "기하"]) ok200(await W("owner", "classSetup", { kind: "subject", course_id: I.course, name: n, category: "수학" }));
  for (const n of ["A반", "B반"]) ok200(await W("owner", "classSetup", { kind: "class", course_id: I.course, name: n }));
  const m = ok200(await W("owner", "classMeta"));
  I.term = m.terms[0].id; I.sub = m.subjects[0].id; I.sub2 = m.subjects[1].id; I.A = m.classes[0].id; I.B = m.classes[1].id;
  const s1 = ok200(await W("owner", "sessionSave", { term_id: I.term, on_date: "2026-09-05", start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [{ class_id: I.A, subject_id: I.sub }, { class_id: I.B, subject_id: I.sub }] }));
  I.ses1 = s1.sessions.find((x: J) => x.on_date === "2026-09-05").id;
  const s2 = ok200(await W("owner", "sessionSave", { term_id: I.term, on_date: "2026-10-10", start_t: "10:00", end_t: "12:00", week_label: "6주차", cells: [{ class_id: I.A, subject_id: I.sub2 }] }));
  I.ses2 = s2.sessions.find((x: J) => x.on_date === "2026-10-10").id; // 기하만 있는 수업
  for (const [n, cls] of [["가", I.A], ["나", I.A], ["다", I.A], ["라", I.B]] as [string, number][]) {
    const s = ok200(await W("owner", "studentSave", { name: `가상${n}` }));
    ok200(await W("owner", "rosterAdd", { course_id: I.course, student_ids: [s.id] }));
    const r = ok200(await W("owner", "rosterList", { course_id: I.course })).rows.find((x: J) => x.student_id === s.id);
    ok200(await W("owner", "rosterSave", { course_id: I.course, student_id: s.id, ver: r.ver, class_id: cls }));
    I[n] = s.id;
  }
  I.밖 = ok200(await W("owner", "studentSave", { name: "가상밖" })).id;
  await sql`insert into class.class_moves (course_id, student_id, on_date, from_class, to_class, kind) values (${I.course}, ${I.라}, '2026-10-01', ${I.B}, ${I.A}, '승급')`;
  await sql`update class.enrollments set class_id = ${I.A} where course_id = ${I.course} and student_id = ${I.라}`;
}});

Deno.test({ name: "읽기: 빈 표 · 차수 = review_n · 반은 그 날의 반 · 권한 없는 영역은 403", ...opts, fn: async () => {
  const d = await read();
  eq([d.review_n, d.subject.name, d.rows.length], [2, "대수", 4], "규칙 줄이 없으면 2차까지 · 수강생 넷");
  eq(rowOf(d, I.가).scores, [{ no: 1, score: null, state: "응시", session_id: null, ver: 0 }, { no: 2, score: null, state: "응시", session_id: null, ver: 0 }]);
  eq((await read({ class_id: I.B, on_date: "2026-09-20" })).rows.map((r: J) => r.student.student_id), [I.라], "9월에는 라가 B반");
  eq((await read({ class_id: I.B, on_date: "2026-10-20" })).rows, [], "10월 승급 뒤 B반에 없음");
  eq((await W("viewer", "reviewScores", { term_id: I.term, subject_id: 999999 })).status, 400, "이 과정 과목이 아님");
  eq((await W("viewer", "reviewScores", { term_id: I.term, subject_id: I.sub, on_date: "2026-13-01" })).status, 400, "날짜");
}});

Deno.test({ name: "한 칸 저장: 점수·응시 표시·반(본 날의 반)·수업 칸·차수 한도·값 검사·권한·from 충돌", ...opts, fn: async () => {
  eq((await put("viewer", I.가, 1, { score: 80 })).status, 403, "보기 권한");
  for (const [no, b] of [[0, { score: 1 }], [3, { score: 1 }], [1, { score: 101 }], [1, { score: -1 }], [1, { score: "x" }], [1, { state: "결석" }], [1, {}]] as [number, J][])
    eq((await put("tch", I.가, no, b)).status, 400, `${no} ${JSON.stringify(b)}`);
  eq((await put("tch", I.밖, 1, { score: 50 })).status, 400, "수강 등록 없는 학생");
  eq((await put("tch", I.가, 1, { score: 50, session_id: I.ses2 })).status, 400, "그 과목 수업이 아닌 칸");
  const a = ok200(await put("tch", I.라, 1, { score: 77.25, session_id: I.ses1 }));
  eq([a.score, a.state, a.ver], [77.3, "응시", 1], "소수 첫째 자리");
  eq(await cell(I.라, 1), { score: 77.3, state: "응시", class_id: I.B, session_id: I.ses1, ver: 1 }, "본 날(09-05)의 반 = B반");
  ok200(await put("tch", I.라, 2, { score: 60 })); // 수업 칸 없음 → 오늘의 반(A반)
  eq((await cell(I.라, 2)).class_id, I.A);
  // 응시 표시만 바꾸면 점수는 그대로, 점수만 바꾸면 표시 그대로(미응시였다가 점수가 오면 응시)
  ok200(await put("tch", I.라, 2, { state: "빼기" }));
  eq([(await cell(I.라, 2)).score, (await cell(I.라, 2)).state], [60, "빼기"]);
  ok200(await put("tch", I.가, 1, { state: "미응시" }));
  ok200(await put("tch", I.가, 1, { score: 40 }));
  eq((await cell(I.가, 1)).state, "응시", "미응시 칸에 점수 → 응시");
  // from: 보던 값과 같으면 씀, 다르면 { conflict } 로 지금 값만 돌려줌(쓰지 않음)
  const c = ok200(await put("tch", I.가, 1, { score: 45, from: { score: 30, state: "응시" } }));
  eq([c.conflict, c.score, c.state], [true, 40, "응시"], "다른 사람이 먼저 바꿈");
  eq((await cell(I.가, 1)).score, 40);
  eq(ok200(await put("tch", I.가, 1, { score: 45, from: { score: 40, state: "응시" } })).score, 45);
  eq(ok200(await put("tch", I.나, 1, { score: 10, from: { score: null } })).score, 10, "빈 칸에서 from = 빈칸");
  eq(ok200(await put("tch", I.나, 1, { score: 10, from: { score: 5 } })).conflict, undefined, "이미 같은 값이면 충돌 아님");
  ok200(await put("tch", I.나, 1, { score: "" }));
  eq((await cell(I.나, 1)).score, null, "빈 값 = 비움");
  const d = await read();
  eq(rowOf(d, I.라).scores.map((x: J) => [x.score, x.state]), [[77.3, "응시"], [60, "빼기"]]);
}});

Deno.test({ name: "규칙 review_n 을 3으로 → 3차까지 저장, 평가(복습 몫)에 들어감: 응시만 평균, 빼기 제외", ...opts, fn: async () => {
  await sql`insert into class.rules (course_id, review_n) values (${I.course}, 3) on conflict (course_id) do update set review_n = 3`;
  ok200(await put("tch", I.라, 3, { score: 90 }));
  eq((await read()).review_n, 3);
  // 라 대수: 1차 77.3(응시) · 2차 60(빼기) · 3차 90(응시) → 복습 = (77.3+90)/2 = 83.65
  const d = ok200(await W("viewer", "evalResult", { term_id: I.term, view: "class", class_id: I.A }));
  const r = d.rows.find((x: J) => x.student.student_id === I.라);
  ok(Math.abs(r.sub[I.sub].items.review - 83.65) < 1e-9, `복습 몫 ${r.sub[I.sub].items.review}`);
  await sql`update class.rules set review_n = 2 where course_id = ${I.course}`;
  eq((await put("tch", I.라, 3, { score: 1 })).status, 400, "규칙을 줄이면 그 차수는 더 못 씀(있던 값은 읽기에 남음)");
  eq(rowOf(await read(), I.라).scores.length, 3, "이미 있는 3차는 보임");
}});

Deno.test({ name: "붙여넣기: 한 차수 한 열 · 전부 검사 뒤 쓰기(하나라도 틀리면 0) · 같은 학생 두 번 · 400줄 한도", ...opts, fn: async () => {
  const before = (await sql`select count(*)::int as n from class.review_scores`)[0].n;
  for (const rows of [[{ student_id: I.가, score: 50 }, { student_id: I.밖, score: 50 }], [{ student_id: I.가, score: 50 }, { student_id: I.나, score: 150 }],
    [{ student_id: I.가, score: 1 }, { student_id: I.가, score: 2 }], []]) {
    eq((await W("tch", "reviewPaste", { term_id: I.term, subject_id: I.sub2, no: 1, rows })).status, 400, JSON.stringify(rows).slice(0, 80));
  }
  eq((await sql`select count(*)::int as n from class.review_scores`)[0].n, before, "틀린 붙여넣기는 하나도 안 씀");
  eq((await W("tch", "reviewPaste", { term_id: I.term, subject_id: I.sub2, no: 1, rows: Array.from({ length: 401 }, () => ({ student_id: I.가, score: 1 })) })).status, 400);
  const p = ok200(await W("tch", "reviewPaste", { term_id: I.term, subject_id: I.sub2, no: 1, session_id: I.ses2, rows: [I.가, I.나, I.다].map((sid, i) => ({ student_id: sid, score: 70 + i })) }));
  eq(p.rows, 3);
  eq((await sql`select score::float as s, class_id::int as c, session_id::int as x from class.review_scores where subject_id = ${I.sub2} order by score`).map((x) => [x.s, x.c, x.x]),
    [[70, I.A, I.ses2], [71, I.A, I.ses2], [72, I.A, I.ses2]]);
}});

Deno.test({ name: "같이 쓰기: 같은 칸을 같은 from 으로 동시에 → 하나만 씀 · 붙여넣기 둘(반대 차례) → 멈춤 없이 칸마다 한 값", ...opts, fn: async () => {
  await race(["reviewSave"], { rounds: 10, ok: 2,
    setup: async () => { await sql`delete from class.review_scores where term_id = ${I.term} and subject_id = ${I.sub} and student_id = ${I.다} and no = 2`; },
    calls: [() => put("tch", I.다, 2, { score: 10, from: { score: null } }), () => put("owner", I.다, 2, { score: 20, from: { score: null } })],
    check: async ([a, b]) => {
      eq([a.json.conflict === true, b.json.conflict === true].sort(), [false, true], "빈칸에서 같은 칸을 동시에 고치면 하나만");
      const x = await cell(I.다, 2);
      ok(x.score === 10 || x.score === 20);
    } });
  await race(["reviewPaste"], { rounds: 10, ok: 2,
    calls: same(2, (_s: unknown, k: number) => W("tch", "reviewPaste", { term_id: I.term, subject_id: I.sub, no: 2,
      rows: (k ? [I.나, I.가] : [I.가, I.나]).map((sid) => ({ student_id: sid, score: 30 + k })) })),
    check: async () => {
      const xs = await sql`select score::float as s from class.review_scores where term_id = ${I.term} and subject_id = ${I.sub} and no = 2 and student_id = any(${[I.가, I.나]}::uuid[])`;
      eq(xs.length, 2);
      ok(xs.every((x) => x.s === 30 || x.s === 31));
    } });
}});

Deno.test({ name: "붙여넣기: 보던 값(from)을 보내면 그사이 바뀐 칸만 막고 나머지는 저장 · 안 보내면 전처럼", ...opts, fn: async () => {
  const paste = (rows: J[]) => W("tch", "reviewPaste", { term_id: I.term, subject_id: I.sub2, no: 2, rows });
  eq("blocked" in ok200(await paste([I.가, I.나, I.다].map((sid) => ({ student_id: sid, score: 50 })))), false, "from 없는 답은 전과 같은 모양");
  ok200(await W("owner", "reviewSave", { term_id: I.term, subject_id: I.sub2, student_id: I.나, no: 2, score: 60 })); // 그사이 다른 분
  ok200(await W("owner", "reviewSave", { term_id: I.term, subject_id: I.sub2, student_id: I.다, no: 2, state: "빼기" }));
  const from = { score: 50, state: "응시" };
  const p = ok200(await paste([I.가, I.나, I.다].map((sid) => ({ student_id: sid, score: 90, from }))));
  eq([p.rows, p.blocked], [1, [{ student_id: I.나, score: 60, state: "응시" }, { student_id: I.다, score: null, state: "빼기" }]], "전에 빼기로 둔 점수는 안 본 것으로 보임");
  const got = async () => new Map((await sql`select student_id::text as s, score::float as v from class.review_scores where subject_id = ${I.sub2} and no = 2`).map((x) => [x.s, x.v]));
  const m = await got();
  eq([I.가, I.나, I.다].map((x) => m.get(x)), [90, 60, 50]);
  eq(ok200(await paste([{ student_id: I.나, score: 60, from }])).blocked, [], "이미 같은 값이면 충돌 아님");
  eq(ok200(await paste([{ student_id: I.나, score: 95, from: { score: 60 } }])).blocked, [], "새 값을 본 뒤에는 들어감");
  eq((await got()).get(I.나), 95);
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); jwks.shutdown(); } });
