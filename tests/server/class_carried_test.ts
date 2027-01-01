// 실전특강 '옮겨 온 횟수'(class.carried_counts, 0051) 서버 시험 (로컬 Postgres, db_reset 후). 원장님 · 총괄 결정 12-28.
// 고치기(관리 권한만 · from 충돌 · 범위 · 바뀐 내역) · 그 학기 점수 셈에 더함(주간 기록과 함께, 학기마다 다른 감점) · 다른 학기에는 안 들어감 · 경보에는 없음 · 항목별 보기 · 같이 쓰기(race).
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
const put = (u: string, f: string, value: unknown, from: unknown = 0, b: J = {}) => W(u, "carriedSave", { term_id: I.term, student_id: I.가, subject_id: I.sub, field: f, value, from, ...b });
const comp = async (term = I.term) => ok200(await W("viewer", "evalClass", { term_id: term, class_id: I.A })).rows.find((r: J) => r.student_id === I.가)?.comp[I.sub];

Deno.test({ name: "준비: 과정 · 학기 둘 · 반 · 과목 · 학생 · 한 주 두 수업 · 권한", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  for (const a of ["class", "scores_weekly"]) await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = ${a}`;
  for (const [u, role] of [["adm", "admin"], ["tch", "editor"], ["viewer", "viewer"]] as [string, string][]) {
    await login(`${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, status: "approved", memberships: [{ workspace_id: "weiz", area: "class", role }, { workspace_id: "weiz", area: "scores_weekly", role }] }));
    T[u] = await login(`${u}@test.kr`);
  }
  ok200(await W("owner", "classSetup", { kind: "course", name: "가상 과정" }));
  I.course = ok200(await W("owner", "classMeta")).courses[0].id;
  for (const [n, a, b] of [["1차", "2026-09-01", "2026-12-31"], ["2차", "2027-01-01", "2027-07-31"]]) ok200(await W("owner", "classSetup", { kind: "term", course_id: I.course, name: n, starts_on: a, ends_on: b }));
  for (const n of ["대수", "기하"]) ok200(await W("owner", "classSetup", { kind: "subject", course_id: I.course, name: n, category: "수학" }));
  ok200(await W("owner", "classSetup", { kind: "class", course_id: I.course, name: "A반" }));
  const m = ok200(await W("owner", "classMeta"));
  I.term = m.terms.find((t: J) => t.name === "1차").id; I.term2 = m.terms.find((t: J) => t.name === "2차").id;
  I.sub = m.subjects[0].id; I.sub2 = m.subjects[1].id; I.A = m.classes[0].id;
  I.ses = [];
  for (const d of ["2026-09-05", "2026-09-09"]) {
    const s = ok200(await W("owner", "sessionSave", { term_id: I.term, on_date: d, start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [{ class_id: I.A, subject_id: I.sub }] }));
    I.ses.push(s.sessions.find((x: J) => x.on_date === d).id);
  }
  const s = ok200(await W("owner", "studentSave", { name: "가상가" }));
  ok200(await W("owner", "rosterAdd", { course_id: I.course, student_ids: [s.id] }));
  const r = ok200(await W("owner", "rosterList", { course_id: I.course })).rows[0];
  ok200(await W("owner", "rosterSave", { course_id: I.course, student_id: s.id, ver: r.ver, class_id: I.A }));
  I.가 = s.id;
  I.밖 = ok200(await W("owner", "studentSave", { name: "가상밖" })).id;
}});

Deno.test({ name: "고치기: 관리 권한만 · 그사이 바뀌면 쓰지 않고 지금 값 · 범위 · 다른 과정 학생 · 바뀐 내역", ...opts, fn: async () => {
  eq((await put("tch", "abs", 2)).status, 403, "편집 권한은 못 고침");
  eq((await put("viewer", "abs", 2)).status, 403);
  eq(ok200(await put("adm", "abs", 2)), { ok: true, value: 2 });
  eq(ok200(await put("adm", "abs", 5, 0)), { ok: true, conflict: true, value: 2 }, "보던 값이 다르면 쓰지 않음");
  eq(ok200(await put("adm", "abs", 2, 0)), { ok: true, value: 2 }, "이미 그 값이면 그대로");
  for (const bad of [-1, 201, 1.5, "x"]) eq((await put("adm", "late", bad)).status, 400, String(bad));
  eq((await put("adm", "ver", 1)).status, 400, "정한 네 칸만");
  eq((await put("adm", "abs", 1, 0, { student_id: I.밖 })).status, 400, "이 과정의 학생이 아님");
  eq((await put("adm", "abs", 1, 0, { subject_id: 999999 })).status, 400, "이 과정의 과목이 아님");
  const L = ok200(await W("adm", "classLog", { term_id: I.term, screen: "dash" })).rows.filter((x: J) => x.target === "carried");
  eq(L.map((x: J) => [x.target_ko, x.field_ko, x.before_ko, x.after_ko, x.can_undo]), [["날짜 모르는 지난 기록", "결석", "0", "2", false]]);
}});

Deno.test({ name: "셈: 주간 기록(수업마다)에 더함 · 학기 감점 값 · 다른 학기에는 없음 · 주간 기록 칸 · 경보에는 없음", ...opts, fn: async () => {
  eq([(await comp()).attendance, (await comp()).car], [90, { abs: 2, late: 0, book: 0, beh: 0 }], "기록이 없어도 횟수만으로 셈");
  for (const id of I.ses) ok200(await W("owner", "recordSave", { session_id: id, class_id: I.A, student_id: I.가, field: "att", value: "결석", from: null }));
  eq((await comp()).attendance, 80, "한 주 두 수업 결석 2 + 옮겨 온 결석 2");
  for (const [f, v] of [["late", 1], ["book", 3], ["beh", 2]] as [string, number][]) ok200(await put("adm", f, v));
  const c = await comp();
  eq([c.attendance, c.textbook, c.attitude, c.behN], [78, 85, 94, 2]);
  const g = ok200(await W("viewer", "weekItemGrid", { term_id: I.term, class_id: I.A, subject_id: I.sub, item: "att" }));
  eq([g.rows[0].score, g.rows[0].car], [78, { abs: 2, late: 1 }], "항목별: 학기 점수에 들어 있고 횟수를 따로 줌");
  eq(g.rows[0].cells.flat().filter((x: J) => x.v === "결석").length, 2, "주차 칸에는 주간 기록만");
  eq("car" in ok200(await W("viewer", "weekItemGrid", { term_id: I.term, class_id: I.A, subject_id: I.sub, item: "hw" })).rows[0], false, "과제에는 없음");
  const al = ok200(await W("owner", "alertsTerm", { term_id: I.term }));
  eq((al.alerts ?? al.rows).flatMap((a: J) => a.rs.map((r: J) => r.x)), ["결석·지각 최근 3회 중 2회"], "경보는 주간 기록 둘만");
  eq((await comp(I.term2))?.car, undefined, "다른 학기에는 안 들어감");
  ok200(await put("adm", "abs", 200, 2)); eq((await comp()).attendance, 0, "0 아래로 가지 않음"); ok200(await put("adm", "abs", "", 200));
  eq([(await comp()).attendance, (await comp()).car], [88, { abs: 0, late: 1, book: 3, beh: 2 }], "빈칸 = 0");
}});

Deno.test({ name: "같이 쓰기: 같은 칸을 같은 from 으로 동시에 → 하나만 쓰고 하나는 충돌", ...opts, fn: async () => {
  await race(["carriedSave"], { rounds: 10, ok: 2,
    setup: async () => { await sql`delete from class.carried_counts where term_id = ${I.term}`; },
    calls: [() => put("adm", "abs", 1), () => put("owner", "abs", 2)],
    check: async ([a, b]) => {
      eq([a.json.conflict === true, b.json.conflict === true].sort(), [false, true]);
      const [x] = await sql`select abs from class.carried_counts where term_id = ${I.term}`;
      eq(x.abs, a.json.conflict ? 2 : 1);
    } });
}});

// 반을 지난 날짜로 옮기면 그날부터의 기록이 새 반을 따라간다(총괄 결정 12-31: 기록은 학생 · 수업 날 · 과목마다 하나, lib/class_follow.ts)
const day = (n: number) => new Date(Date.now() + 9 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
const F: J = {}, S: Record<string, number> = {}, ko = (id: number) => ({ [F.W1]: "W1", [F.W2]: "W2", [F.W3]: "W3" })[id] ?? id;
const O = async (a: string, b: J = {}) => ok200(await W("owner", a, b));
const ver = async (s: string) => (await sql`select ver::int as v from class.enrollments where course_id = ${F.c} and student_id = ${s}`)[0].v;
const mv = async (s: string, b: J) => W("owner", "classMove", { course_id: F.c, student_id: s, from_ver: await ver(s), kind: "기타", ...b });
const rec = (ses: string, cls: number, s: string, value: unknown, field = "hw") => W("owner", "recordSave", { session_id: S[ses], class_id: cls, student_id: s, field, value });
/** 그 학생의 기록 전부: "수업 반 과제/테스트" */
const recsOf = async (s: string) => (await sql`select r.session_id::int as s, r.class_id::int as c, r.hw, r.test::float as test from class.records r join class.sessions x on x.id = r.session_id where x.term_id = ${F.t} and r.student_id = ${s} order by x.on_date, x.start_t, x.id`)
  .map((r) => `${Object.keys(S).find((k) => S[k] === r.s)} ${ko(r.c as number)} ${r.hw ?? "-"}${r.test == null ? "" : `/${r.test}`}`);
const sheet = async (ses: string, cls: number, sub = F.alg) => { const [w] = await sql`select week_id::int as w from class.sessions where id = ${S[ses]}`;
  const d = await O("weekSheet", { term_id: F.t, class_id: cls, subject_id: sub, week_id: w.w, session_id: S[ses] }); return { fill: d.fill, review: d.review, row: (s: string) => d.rows.find((r: J) => r.student.id === s) }; };
const kid = async (name: string, cls: number) => { const id = (await O("studentSave", { name: `가상${name}` })).id; await O("rosterAdd", { course_id: F.c, student_ids: [id] }); await O("rosterSave", { course_id: F.c, student_id: id, field: "class_id", value: cls }); return id as string; };
const final = async (s: string, cls: number) => { const r = (await O("evalClass", { term_id: F.t, class_id: cls })).rows.find((x: J) => x.student_id === s); return [r.nrec, r.final, r.comp[F.alg].homework]; };
const ALL: [string, string][] = [["앞", "A"], ["같", "B"], ["따로", "B"], ["둘1", "C"], ["둘2", "A"], ["없", "B"]];

Deno.test({ name: "기록 따라가기: 지난 날짜로 옮기면 그날부터의 기록이 새 반 장에 · 새 반에 수업이 없는 날은 앞 반 장에 '반 옮김' 줄로 보이고 고쳐짐 · 평가는 그대로 · 바로잡으면 제자리", ...opts, fn: async () => {
  await O("classSetup", { kind: "course", name: "가상 따라감" }); F.c = (await O("classMeta")).courses.find((c: J) => c.name === "가상 따라감").id;
  for (const [n, a, b] of [["이번", day(-60), day(-3)], ["다음", day(-2), day(60)]]) await O("classSetup", { kind: "term", course_id: F.c, name: n, starts_on: a, ends_on: b });
  for (const [n, k] of [["대수", "수학"], ["물리", "과학"]]) await O("classSetup", { kind: "subject", course_id: F.c, name: n, category: k });
  for (const n of ["W1", "W2", "W3"]) await O("classSetup", { kind: "class", course_id: F.c, name: n });
  const m = await O("classMeta"), id = (L: J[], n: string) => L.find((x) => x.course_id === F.c && x.name === n)!.id;
  Object.assign(F, { t: id(m.terms, "이번"), t2: id(m.terms, "다음"), alg: id(m.subjects, "대수"), phy: id(m.subjects, "물리"), W1: id(m.classes, "W1"), W2: id(m.classes, "W2"), W3: id(m.classes, "W3") });
  // 앞 = 옮기기 전 날 · 같 = 두 반이 같은 회차 · 따로 = 같은 날 다른 시간(W2 는 따로2) · 둘1 둘2 = 하루에 같은 과목 두 번(W2 는 둘3 둘4, W3 는 한 번) · 없 = W2 · W3 에 대수가 없는 날 · 물 = 물리(두 반 같은 회차)
  for (const [k, d, st, cl, sub, t] of [["앞", -40, "10:00", ["W1", "W2", "W3"], "alg"], ["같", -30, "10:00", ["W1", "W2", "W3"], "alg"], ["물", -30, "14:00", ["W1", "W2", "W3"], "phy"], ["따로", -23, "10:00", ["W1"], "alg"], ["따로2", -23, "14:00", ["W2", "W3"], "alg"],
    ["둘1", -16, "09:00", ["W1"], "alg"], ["둘3", -16, "11:00", ["W2", "W3"], "alg"], ["둘2", -16, "13:00", ["W1"], "alg"], ["둘4", -16, "15:00", ["W2"], "alg"], ["없", -9, "10:00", ["W1"], "alg"], ["새", -1, "10:00", ["W1", "W2"], "alg", "t2"]] as [string, number, string, string[], string, string?][]) {
    await O("sessionSave", { term_id: F[t ?? "t"], on_date: day(d), start_t: st, end_t: `${Number(st.slice(0, 2)) + 1}:00`, week_label: `${k}주`, cells: cl.map((c) => ({ class_id: F[c], subject_id: F[sub] })) });
    S[k] = (await sql`select id::int as id from class.sessions where term_id = ${F[t ?? "t"]} and on_date = ${day(d)} and start_t = ${st}`)[0].id;
  }
  F.가 = await kid("따라가", F.W1); await kid("둘러리", F.W2);
  for (const [k, v] of ALL) ok200(await rec(k, F.W1, F.가, v));
  ok200(await rec("물", F.W1, F.가, "A"));
  ok200(await W("owner", "reviewSave", { term_id: F.t, subject_id: F.alg, student_id: F.가, no: 1, score: 80, session_id: S.따로 }));
  const before = await recsOf(F.가), ev = await final(F.가, F.W1);
  const r = ok200(await mv(F.가, { to_class: F.W2, on_date: day(-35) }));
  eq(r.records, { moved: 6, kept: 1, clash: 0 }, "대수 넷 · 물리 하나 · 복습 하나가 따라가고 '없' 날 하나는 남음");
  eq(await recsOf(F.가), ["앞 W1 A", "같 W2 B", "물 W2 A", "따로2 W2 B", "둘3 W2 C", "둘4 W2 A", "없 W1 B"]);
  eq([(await sheet("따로2", F.W2)).row(F.가).hw, (await sheet("따로", F.W1)).row(F.가), (await sheet("따로2", F.W2)).review], ["B", undefined, [{ no: 1, rows: [{ student_id: F.가, score: 80, state: "응시", ver: 2 }] }]], "복습 점수도 새 반 장에");
  const old = await sheet("없", F.W1); eq([old.row(F.가).hw, old.row(F.가).moved_out, old.fill], ["B", true, { done: 0, total: 0 }], "앞 반 장에 보이고 인원에서는 뺌");
  ok200(await rec("없", F.W1, F.가, "A")); eq((await sheet("없", F.W1)).row(F.가).hw, "A", "고칠 수 있음"); ok200(await rec("없", F.W1, F.가, "B"));
  eq((await rec("따로", F.W1, F.가, "D")).json.code, "not_in_class", "새 반에 수업이 있는 날은 앞 반 장에 못 넣음");
  const grid = async (cls: number) => (await O("weekItemGrid", { term_id: F.t, class_id: cls, subject_id: F.alg, item: "hw" })).rows.find((x: J) => x.student.id === F.가);
  const g1 = await grid(F.W1), g2 = await grid(F.W2); eq([g1.moved_out, g1.cells.flat().filter((c: J) => c.v != null && c.member).map((c: J) => c.v), g2.moved_out, g2.cells.flat().filter((c: J) => c.member).map((c: J) => c.v)], [true, ["A", "B"], undefined, ["B", "B", "C", "A"]]);
  eq(await final(F.가, F.W2), ev, "평가 · 과제 점수는 옮기기 전과 같음");
  const fix = ok200(await mv(F.가, { kind: "바로잡음" })); eq(fix.records, { moved: 6, kept: 0, clash: 0 }); eq(await recsOf(F.가), before, "바로잡으면 모두 제자리"); eq(await final(F.가, F.W1), ev);
}});

Deno.test({ name: "기록 따라가기: 0~5점 학기의 발표는 숫자와 전에 든 글자가 칸 하나(새 반 점수를 옛 글자가 덮지 않음) · 날짜 붙은 복습 점수만 남은 학생도 앞 반 장에 보이고 고쳐짐", ...opts, fn: async () => {
  await sql`insert into class.rules (course_id, act_mode, test_mode) values (${F.c}, 'grade', 'review')`;
  const act = async (s: string) => (await sql`select class_id::int as c, hw, act::float as act, act_g from class.records where student_id = ${s} and session_id = ${S.같}`).map((r) => [ko(r.c as number), r.hw, r.act, r.act_g]);
  const two = async (name: string, a: J, b: J) => { const s = await kid(name, F.W1);
    for (const [cls, v] of [[F.W1, a], [F.W2, b]] as [number, J][]) await sql`insert into class.records ${sql({ session_id: S.같, class_id: cls, student_id: s, ...v })}`;
    return [s, ok200(await mv(s, { to_class: F.W2, on_date: day(-35) })).records] as [string, J]; };
  const [a, ra] = await two("발표점수", { act_g: "A" }, { act: 4 }); eq([ra, await act(a), (await sheet("같", F.W2)).row(a).act], [{ moved: 1, kept: 0, clash: 1 }, [["W2", null, 4, null]], 4]);
  const log = (await O("classLog", { course_id: F.c, student_id: a })).rows.find((x: J) => x.target === "record"); eq([log.field, log.before, log.after], ["act", 5, 4]);
  ok200(await W("owner", "classUndo", { log_id: log.id })); eq((await sheet("같", F.W2)).row(a).act, 5, "되돌리면 앞 반의 값");
  // 복습 테스트로도 세는 학기: 날짜 붙은 복습 점수의 내역도 새 칸을 따라가, 옮긴 뒤에도 되돌리고 다시 되돌린다
  const v = await kid("복습옮김", F.W1), top = async () => (await O("classLog", { term_id: F.t, screen: "input", session_id: S.같, class_id: F.W2, student_id: v })).rows[0], seen = async () => (await sheet("같", F.W2)).row(v).test;
  ok200(await W("owner", "reviewSave", { term_id: F.t, subject_id: F.alg, student_id: v, no: 1, score: 70, session_id: S.같 })); ok200(await mv(v, { to_class: F.W2, on_date: day(-35) }));
  const l = await top(); eq([l.field, l.after_ko, l.can_undo], ["test", "70", true]); await O("classUndo", { log_id: l.id }); eq(await seen(), null); await O("classUndo", { log_id: (await top()).id }); eq(await seen(), 70);
  const [b, rb] = await two("발표같음", { act_g: "A" }, { act: 5 }); eq([rb.clash, await act(b)], [0, [["W2", null, 5, null]]]);
  const [c, rc] = await two("발표빈칸", { act_g: "B" }, { hw: "D" }); eq([rc.clash, await act(c), (await sheet("같", F.W2)).row(c).act], [0, [["W2", "D", null, "B"]], 3], "빈칸이면 든 그대로 채움");
  const s = await kid("복습만", F.W1); ok200(await W("owner", "reviewSave", { term_id: F.t, subject_id: F.alg, student_id: s, no: 1, score: 80, session_id: S.없 }));
  eq(ok200(await mv(s, { to_class: F.W2, on_date: day(-35) })).records, { moved: 0, kept: 1, clash: 0 });
  const old = await sheet("없", F.W1); eq([old.row(s).test, old.row(s).moved_out, old.fill.total], [80, true, 1], "앞 반 장의 '반 옮김' 줄(인원은 W1 에 남은 한 명)");
  ok200(await rec("없", F.W1, s, 85, "test")); eq((await sheet("없", F.W1)).row(s).test, 85, "고칠 수 있음");
  const g = (await O("weekItemGrid", { term_id: F.t, class_id: F.W1, subject_id: F.alg, item: "test" })).rows.find((x: J) => x.student.id === s); eq([g.moved_out, g.cells.flat().filter((x: J) => x.member && x.v != null).map((x: J) => x.v)], [true, [85]]);
  await sql`delete from class.rules where course_id = ${F.c}`;
}});

Deno.test({ name: "기록 따라가기: 같은 날 두 번 옮김 · 하루 두 번 수업이 한 번인 반으로 · 값이 부딪힌 칸은 새 반 것을 남기고 바뀐 내역에서 되돌림 · 기록이 없으면 답에 안 실음", ...opts, fn: async () => {
  const s = await kid("두번", F.W1); for (const [k, v] of ALL) ok200(await rec(k, F.W1, s, v));
  eq(ok200(await mv(s, { to_class: F.W2, on_date: day(-35) })).records.moved, 4);
  eq(ok200(await mv(s, { to_class: F.W3, on_date: day(-35) })).records, { moved: 3, kept: 2, clash: 0 }, "W3 는 하루 한 번뿐이라 둘째 수업은 W2 에 남음");
  eq(await recsOf(s), ["앞 W1 A", "같 W3 B", "따로2 W3 B", "둘3 W3 C", "둘4 W2 A", "없 W1 B"]);
  eq([(await sheet("둘4", F.W2)).row(s).moved_out, (await sheet("없", F.W1)).row(s).moved_out], [true, true], "남은 둘 모두 어디선가 보임");
  // 새 반 칸에 이미 값이 있는 자료(이 고침 전에 생겼을 수 있는 두 줄): 새 반 값이 남고 빈칸만 채움
  const c = await kid("부딪", F.W1); ok200(await rec("같", F.W1, c, "B")); ok200(await rec("같", F.W1, c, 70, "test"));
  await sql`insert into class.records (session_id, class_id, student_id, hw) values (${S.같}, ${F.W2}, ${c}, 'D')`;
  eq(ok200(await mv(c, { to_class: F.W2, on_date: day(-35) })).records, { moved: 1, kept: 0, clash: 1 }); eq(await recsOf(c), ["같 W2 D/70"]);
  const log = (await O("classLog", { course_id: F.c, student_id: c })).rows.find((x: J) => x.target === "record" && x.field === "hw");
  eq([log.before_ko ?? log.before, log.after_ko ?? log.after, /W1에서 옮긴 값과 다름/.test(log.label), log.can_undo], ["B", "D", true, true], JSON.stringify(log));
  ok200(await W("owner", "classUndo", { log_id: log.id })); eq(await recsOf(c), ["같 W2 B/70"], "바뀐 내역에서 앞 반의 값으로 되돌림");
  const n = await kid("빈", F.W1); eq("records" in ok200(await mv(n, { to_class: F.W2, on_date: day(-35) })), false);
  // 반편성 표의 반 칸은 오늘부터라 지난 기록은 그대로
  const t = await kid("표", F.W1); ok200(await rec("같", F.W1, t, "A")); eq("records" in await O("rosterSave", { course_id: F.c, student_id: t, field: "class_id", value: F.W2 }), false); eq(await recsOf(t), ["같 W1 A"]);
}});

Deno.test({ name: "기록 따라가기: 저장 · 붙여넣기와 옮기기가 겹쳐도 한 수업에 한 줄 · 과학 반만 옮기면 과학 기록만 · 늦은 새 학기 적용", ...opts, fn: async () => {
  const s = await kid("겹침", F.W1);
  for (const [k, calls] of [["recordSave", () => rec("같", F.W1, s, "C")], ["recordsPaste", () => W("owner", "recordsPaste", { session_id: S.같, class_id: F.W1, field: "hw", rows: [{ student_id: s, value: "C" }] })], ["reviewSave", () => W("owner", "reviewSave", { term_id: F.t, subject_id: F.alg, student_id: s, no: 1, score: 50, session_id: S.같 })]] as [string, () => Promise<{ status: number; json: J }>][]) {
    await race([k, "classMove"], { rounds: 8, ok: k === "reviewSave" ? 2 : [1, 2],
      setup: async () => { await sql`delete from class.records where student_id = ${s}`; await sql`delete from class.review_scores where student_id = ${s}`; await sql`delete from class.class_moves where student_id = ${s}`; await sql`update class.enrollments set class_id = ${F.W1} where student_id = ${s}`; return await ver(s); },
      calls: [calls, (v: number) => W("owner", "classMove", { course_id: F.c, student_id: s, from_ver: v, kind: "기타", to_class: F.W2, on_date: day(-35) })] as never,
      check: async ([a, b]) => { eq(b.status, 200);
        if (k === "reviewSave") eq((await sql`select class_id::int as c from class.review_scores where student_id = ${s}`).map((x) => ko(x.c as number)), ["W2"]);
        else eq(await recsOf(s), a.status === 200 ? ["같 W2 C"] : [], `${k} ${a.status}`); } });
  }
  // 늦은 적용: 다음 학기가 시작한 뒤 앞 반에 넣은 기록
  const l = await kid("늦적용", F.W1); await O("recordSave", { session_id: S.새, class_id: F.W1, student_id: l, field: "hw", value: "B" });
  const from = (await O("classBoard", { term_id: F.t, view: "next", next_term_id: F.t2 })).from;
  await O("nextPlace", { term_id: F.t, next_term_id: F.t2, from, rows: [{ student_id: l, class_id: F.W2 }] });
  eq((await O("nextApply", { term_id: F.t, next_term_id: F.t2 })).records, { moved: 1, kept: 0, clash: 0 });
  eq((await sql`select class_id::int as c, hw from class.records where student_id = ${l}`).map((x) => [ko(x.c as number), x.hw]), [["W2", "B"]]);
  // 과학 반만
  await sql`update class.courses set split_sci = true where id = ${F.c}`;
  const p = await kid("과학만", F.W1); ok200(await rec("같", F.W1, p, "A")); ok200(await rec("물", F.W1, p, "B"));
  eq(ok200(await mv(p, { what: "sci", to_class: F.W2, on_date: day(-35) })).records, { moved: 1, kept: 0, clash: 0 }); eq(await recsOf(p), ["같 W1 A", "물 W2 B"]);
  eq(ok200(await mv(p, { what: "math", to_class: F.W3, on_date: day(-35) })).records, { moved: 1, kept: 0, clash: 0 }); eq(await recsOf(p), ["같 W3 A", "물 W2 B"], "수학 반만 옮기면 물리는 과학 반에 그대로");
}});

Deno.test({ name: "기록 따라가기: 회차의 날짜를 옮긴 날 너머로 고치면 새 반 장에 보이고 평가는 그대로 · 되돌리면 제자리 · 새 반에 수업이 없거나 값이 있을 때 · 나중에 새 반 수업이 생겨도 따라감 · 반 옮기기와 겹침", ...opts, fn: async () => {
  await sql`update class.courses set split_sci = false where id = ${F.c}`;
  // 날1 = W1 만 든 회차 · 날2 = W2 만 든 회차 · 새날 = 두 반이 옮긴 날 뒤에 같은 과목을 하는 날에 W2 만 있음
  const make = async (k: string, d: number, st: string, cl: string[]) => { await O("sessionSave", { term_id: F.t, on_date: day(d), start_t: st, end_t: `${Number(st.slice(0, 2)) + 1}:00`, week_label: `${k}주`, cells: cl.map((c) => ({ class_id: F[c], subject_id: F.alg })) });
    S[k] = (await sql`select id::int as id from class.sessions where term_id = ${F.t} and on_date = ${day(d)} and start_t = ${st}`)[0].id; };
  const at = async (k: string, d: number) => { const [x] = await sql`select ver::int as ver, to_char(start_t::time, 'HH24:MI') as a, to_char(end_t::time, 'HH24:MI') as b, week_label from class.sessions where id = ${S[k]}`;
    return await W("owner", "sessionSave", { id: S[k], ver: x.ver, term_id: F.t, on_date: day(d), start_t: x.a, end_t: x.b, week_label: x.week_label }); };
  await make("날1", -50, "10:00", ["W1"]); await make("날2", -20, "14:00", ["W2"]); await make("날3", -51, "10:00", ["W1"]);
  const s = await kid("날짜", F.W1), c = await kid("날짜부딪", F.W1), z = await kid("안옮김", F.W1);
  for (const x of [s, c, z]) ok200(await rec("날1", F.W1, x, "B")); ok200(await rec("날3", F.W1, s, "C"));
  ok200(await W("owner", "reviewSave", { term_id: F.t, subject_id: F.alg, student_id: s, no: 1, score: 70, session_id: S.날1 }));
  for (const x of [s, c]) eq("records" in ok200(await mv(x, { to_class: F.W2, on_date: day(-35) })), false, "옮긴 날 앞의 기록은 그대로");
  await sql`insert into class.records (session_id, class_id, student_id, hw) values (${S.날2}, ${F.W2}, ${c}, 'D')`; // 새 반의 그날 칸에 이미 값
  const ev0 = await final(s, F.W2);
  const r = ok200(await at("날1", -20)); eq(r.records, { moved: 3, kept: 0, clash: 1 }, "과제 둘 · 복습 하나");
  eq([await recsOf(s), await recsOf(c), await recsOf(z)], [["날3 W1 C", "날2 W2 B"], ["날2 W2 D"], ["날1 W1 B"]]);
  const sh = await sheet("날2", F.W2); eq([sh.row(s).hw, sh.row(s).moved_out, (await sheet("날1", F.W1)).row(s), sh.review[0].rows.find((x: J) => x.student_id === s)?.score], ["B", undefined, undefined, 70], "새 반 장에 보임");
  const lg = (await O("classLog", { term_id: F.t, screen: "input", session_id: S.날2, class_id: F.W2, student_id: s })).rows.find((x: J) => x.field === "rv1"); eq([lg?.after_ko, lg?.can_undo], ["70", false], "복습 점수의 바뀐 내역도 새 칸으로");
  // 옮기기 전에는 날2 의 빈 줄도 과제 B 로 세었다(lib/week_default.ts). 옮긴 뒤에는 그 줄이 날1 에서 온 기록이라 B 하나가 줄 뿐, 나머지는 같다
  const ev = await final(s, F.W2); eq([ev[0], Math.round(ev0[2] / 20 * 6) - Math.round(ev[2] / 20 * 5), Math.round(ev[2])], [ev0[0], 3, 52], "평가 값은 그대로"); ok200(await rec("날2", F.W2, s, "A")); ok200(await rec("날2", F.W2, s, "B"));
  // 날짜를 되돌려도 날1 에는 옮겨 간 줄이 없다. 기록이 든 날2 를 앞으로 보내면 그날의 반(W1)으로
  ok200(await at("날1", -50)); const b = ok200(await at("날2", -50)); eq(b.records, { moved: 3, kept: 0, clash: 0 }); eq([await recsOf(s), await final(s, F.W2)], [["날3 W1 C", "날1 W1 B"], ev]);
  // 새 반에 그날 수업이 없으면 앞 반 장에 '반 옮김' 줄로 → 그날 새 반 칸이 생기면(칸 저장 · 회차 추가) 따라간다
  eq(ok200(await at("날3", -12)).records, { moved: 0, kept: 1, clash: 0 }); const k = (await sheet("날3", F.W1)).row(s); eq([k.hw, k.moved_out], ["C", true]);
  eq("records" in ok200(await at("날3", -12)), false, "날짜를 안 바꾼 저장은 남은 기록을 다시 알리지 않음");
  eq((await O("sessionCellSave", { term_id: F.t, session_id: S.날3, class_id: F.W2, field: "subject_id", value: F.alg })).records, { moved: 1, kept: 0, clash: 0 });
  eq([(await sheet("날3", F.W2)).row(s).hw, (await sheet("날3", F.W1)).row(s), await final(s, F.W2)], ["C", undefined, ev]);
  await make("날4", -52, "10:00", ["W1"]); ok200(await rec("날4", F.W1, s, "A")); eq(ok200(await at("날4", -11)).records.kept, 1); await make("날5", -11, "15:00", ["W2"]); eq((await sheet("날5", F.W2)).row(s).hw, "A", "회차를 더해도 따라감");
  // 날짜 고치기와 반 옮기기 · 기록 저장이 겹쳐도 그날의 반에 한 줄
  const g = await kid("날겹침", F.W1); await make("날6", -53, "10:00", ["W1", "W2"]);
  for (const other of ["classMove", "recordSave"]) await race(["sessionSave", other], { rounds: 8, ok: [1, 2],
    setup: async () => { await sql`delete from class.records where student_id = ${g}`; await sql`delete from class.class_moves where student_id = ${g}`; await sql`update class.enrollments set class_id = ${F.W1} where student_id = ${g}`; await sql`update class.sessions set on_date = ${day(-53)} where id = ${S.날6}`;
      ok200(await rec("날6", F.W1, g, "B")); if (other === "recordSave") ok200(await mv(g, { to_class: F.W2, on_date: day(-35) })); return await ver(g); },
    calls: [() => at("날6", -10), (v: number) => other === "classMove" ? W("owner", "classMove", { course_id: F.c, student_id: g, from_ver: v, kind: "기타", to_class: F.W2, on_date: day(-35) }) : rec("날6", F.W1, g, "C")] as never,
    check: async ([a, m]) => { eq(a.status, 200); const L = await recsOf(g); eq([L.length, L[0].slice(0, 5)], [1, "날6 W2"], `${other} ${m.status}`); } });
}});

// 그만둠에 날짜(0061, lib/class_quit.ts): 그만둔 날 전의 주간 기록 · 입력 현황 · 평가 · 석차 · 리포트에는 그대로, 그날부터 없음
{
const Q: J = {}, S: Record<string, number> = {}, K: Record<string, string> = {};
const enr = async (s: string) => (await sql`select class_id::int as class_id, status, ver::int as ver from class.enrollments where course_id = ${Q.c} and student_id = ${s}`)[0];
const cls = (id: number | null) => (id === Q.A ? "갑" : id === Q.B ? "을" : id);
const moves = async (s: string) => (await sql`select on_date::text as d, from_class::int as f, to_class::int as t, kind from class.class_moves where course_id = ${Q.c} and student_id = ${s} order by on_date, id`).map((m) => [m.d, cls(m.f), cls(m.t), m.kind]);
const st = (s: string, value: string, on?: string, b: J = {}) => W("owner", "rosterSave", { course_id: Q.c, student_id: s, field: "status", value, ...(on ? { status_on: on } : {}), ...b });
const kid = async (name: string, c: number | null) => { const id = (await O("studentSave", { name: `가상그만${name}` })).id as string; await O("rosterAdd", { course_id: Q.c, student_ids: [id] });
  if (c) await O("rosterSave", { course_id: Q.c, student_id: id, field: "class_id", value: c }); K[id] = name; return id; };
const rec = (ses: string, c: number, s: string, value: unknown, field = "hw") => W("owner", "recordSave", { session_id: S[ses], class_id: c, student_id: s, field, value });
const names = (rows: J[]) => rows.map((r) => K[r.student.id ?? r.student.student_id] ?? "?").sort().join(" ");
/** 그 수업의 주간 기록 장에 나오는 학생 */
const sheet = async (ses: string, c = Q.A) => { const [w] = await sql`select week_id::int as w, term_id::int as t from class.sessions where id = ${S[ses]}`; return names((await O("weekSheet", { term_id: w.t, class_id: c, subject_id: Q.sub, week_id: w.w, session_id: S[ses] })).rows); };
/** 평가: 그날 반의 학생 이름 석차 최종 점수 */
const evalAt = async (on: string, term = Q.t1, c = Q.A) => { const d = await O("evalClass", { term_id: term, class_id: c, on_date: on }); return { list: d.rows.map((r: J) => `${K[r.student_id]} ${r.rank}등 ${r.final}`).sort(), avg: d.st.final, n: d.st.n }; };
const undo = async (s: string) => { const L = (await O("classLog", { course_id: Q.c, student_id: s })).rows.filter((x: J) => x.target === "roster" && x.field === "status"); return await W("owner", "classUndo", { log_id: L[0].id }); };

Deno.test({ name: "그만둔 날: 준비: 학기 둘(1차 끝남 · 2차 시작함) · 반 둘 · 수업 넷 · 학생 셋의 기록", ...opts, fn: async () => {
  await O("classSetup", { kind: "course", name: "가상 그만둠" }); Q.c = (await O("classMeta")).courses.find((c: J) => c.name === "가상 그만둠").id;
  for (const [n, a, b] of [["1차", day(-45), day(-8)], ["2차", day(-7), day(60)]]) await O("classSetup", { kind: "term", course_id: Q.c, name: n, starts_on: a, ends_on: b });
  await O("classSetup", { kind: "subject", course_id: Q.c, name: "대수", category: "수학" });
  for (const n of ["갑반", "을반"]) await O("classSetup", { kind: "class", course_id: Q.c, name: n });
  const m = await O("classMeta"), id = (L: J[], n: string) => L.find((x) => x.course_id === Q.c && x.name === n)!.id;
  Object.assign(Q, { t1: id(m.terms, "1차"), t2: id(m.terms, "2차"), sub: id(m.subjects, "대수"), A: id(m.classes, "갑반"), B: id(m.classes, "을반") });
  for (const [k, d, t] of [["첫", -40, "t1"], ["둘", -30, "t1"], ["셋", -20, "t1"], ["넷", -5, "t2"]] as [string, number, string][]) {
    await O("sessionSave", { term_id: Q[t], on_date: day(d), start_t: "10:00", end_t: "12:00", week_label: `${k}주`, cells: ["A", "B"].map((c) => ({ class_id: Q[c], subject_id: Q.sub })) });
    S[k] = (await sql`select id::int as id from class.sessions where term_id = ${Q[t]} and on_date = ${day(d)}`)[0].id;
  }
  for (const [n, v] of [["가", "A"], ["나", "B"], ["다", "C"]]) { Q[n] = await kid(n, Q.A); for (const s of ["첫", "둘", "셋", "넷"]) ok200(await rec(s, Q.A, Q[n], v)); }
}});

Deno.test({ name: "그만둔 날: 그만둔 날 전의 주간 기록 · 항목별 · 입력 현황 · 평가 · 석차에는 그대로, 그날부터 없음 · 그 뒤에 적힌 기록 수를 알림 · 반편성 표 · 학생 화면의 글", ...opts, fn: async () => {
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

Deno.test({ name: "그만둔 날: 그만둔 날 고치기 · 날짜 검사(오늘 뒤 · 마지막 반 이동 앞) · 날짜 없는 앞선 그만둠은 어느 날에도 없음 → 날짜를 넣으면 그 전에 나옴", ...opts, fn: async () => {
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

Deno.test({ name: "그만둔 날: 다시 수강: 고른 날부터 다시 그 반, 사이는 비어 있음 · 그만둔 동안 바꿔 둔 반으로 · 또 그만둠 · 휴회한 채 그만둔 학생 · 반이 없던 학생", ...opts, fn: async () => {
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

Deno.test({ name: "그만둔 날: 되돌리기: 그만둠을 되돌리면 사이가 비지 않음 · 그것을 다시 되돌리면 앞서 적은 날짜로 · 다시 수강을 되돌리면 앞의 그만둔 날로", ...opts, fn: async () => {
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

Deno.test({ name: "그만둔 날: 되돌리기: 휴회한 채 그만둔 것을 되돌리면 다시 휴회 중 · 다시 수강까지 되돌린 뒤에도", ...opts, fn: async () => {
  const p = await kid("쉼되", Q.A), kinds = async () => (await moves(p)).map((m) => m[3]);
  ok200(await W("owner", "classPause", { course_id: Q.c, student_id: p, from_ver: (await enr(p)).ver, paused: true, on_date: day(-9) })); ok200(await st(p, "left", day(-7)));
  ok200(await undo(p)); eq([(await enr(p)).status, await kinds()], ["paused", ["휴회", "그만둠", "바로잡음"]]);
  ok200(await undo(p)); eq((await enr(p)).status, "left"); ok200(await st(p, "active", day(-2))); eq((await kinds()).at(-1), "복귀");
  ok200(await undo(p)); eq([(await enr(p)).status, (await kinds()).includes("복귀")], ["left", false]);
  await sql`delete from class.enrollments where student_id = ${p}`; await sql`delete from class.class_moves where student_id = ${p}`;
}});

Deno.test({ name: "그만둔 날: 다시 수강을 되돌린 뒤 그만둔 날을 뒤로 고쳐도 그 전 날의 반이 그대로", ...opts, fn: async () => {
  const s = await kid("뒤날", Q.A), at = async () => [await sheet("둘"), await sheet("셋")].map((x) => x.includes("뒤날"));
  ok200(await st(s, "left", day(-25))); ok200(await st(s, "active", day(-25))); ok200(await undo(s)); eq(await at(), [true, false]);
  eq([ok200(await st(s, "left", day(-6))).left_on, await at()], [day(-6), [true, true]]); eq([ok200(await st(s, "left", day(-25))).left_on, await at()], [day(-25), [true, false]]); await sql`delete from class.enrollments where student_id = ${s}`; await sql`delete from class.class_moves where student_id = ${s}`;
}});

Deno.test({ name: "그만둔 날: 리포트: 지난 기간 리포트를 나중에 만들어도 그 학생이 듦 · 만든 리포트는 뒤에 그만둔 날을 앞으로 적어도 사람과 등수가 그대로", ...opts, fn: async () => {
  await sql`delete from class.class_moves where student_id = ${Q.가}`; await sql`update class.enrollments set class_id = ${Q.A} where student_id = ${Q.가}`;
  const make = async (name: string) => { const w = (await O("reportSets", { term_id: Q.t1 })).terms.find((x: J) => x.id === Q.t1).weeks; return (await O("reportSetSave", { term_id: Q.t1, name, mocks_only: false, from: { term_id: Q.t1, on: w[0].from }, to: { term_id: Q.t1, on: w.at(-1).to }, mock_ids: [], target: "all" })).made.no as number; };
  const paper = async (no: number) => { const d = await O("reportData", { term_id: Q.t1, class_id: Q.A, k: no }); return JSON.stringify([d.students, d.reports]); };
  const a = await make("앞서 만듦"), was = await paper(a); eq(was.includes(Q.가), true);
  ok200(await st(Q.가, "left", day(-35))); eq(await paper(a), was, "만든 리포트는 글자까지 그대로");
  ok200(await st(Q.가, "left", day(-10))); const b = await make("그만둔 뒤 만듦"); eq((await paper(b)).includes(Q.가), true); eq((await O("reportSets", { term_id: Q.t1 })).sets.map((s: J) => s.n), [3, 3]);
  eq((await O("reportSets", { term_id: Q.t1 })).kids.length, 2, "학생을 골라 만들 때의 목록은 학기 끝 날의 반(그 전에 그만둔 학생은 없음 — 전체 · 반으로 만들면 듦)");
}});

Deno.test({ name: "그만둔 날: 새 학기 적용: 예정이 있어도 그만둔 학생(시작 앞 · 뒤 · 날짜 없음 · 다른 과정)은 넣지 않고 이름을 알림 · 인원에서 뺌 · 다시 수강한 뒤 적용하면 다시 듣는 날부터 예정한 반", ...opts, fn: async () => {
  const s = await kid("먼저", Q.A), l = await kid("나중", Q.A), o = await kid("무날", Q.A), v = await kid("물림", Q.A), next = { term_id: Q.t1, next_term_id: Q.t2 };
  ok200(await st(s, "left", day(-10))); ok200(await st(l, "left", day(-3))); await sql`update class.enrollments set status = 'left' where student_id = ${o}`;
  ok200(await st(v, "left", day(-3))); ok200(await undo(v)); // 잘못 눌렀다가 되돌린 학생은 그만둔 적이 없다
  await sql`insert into class.next_places (term_id, student_id, class_id, from_term_id) values (${Q.t2}, ${s}, ${Q.B}, ${Q.t1}), (${Q.t2}, ${l}, ${Q.B}, ${Q.t1}), (${Q.t2}, ${o}, ${Q.B}, ${Q.t1}), (${Q.t2}, ${v}, ${Q.B}, ${Q.t1}), (${Q.t2}, ${Q.나}, ${Q.A}, ${Q.t1}), (${Q.t2}, ${Q.다}, ${Q.A}, ${Q.t1})`;
  const pv = async () => O("nextPreview", next), quits = (p: J) => p.changes.filter((c: J) => c.quit).map((c: J) => [K[c.student_id], c.action, c.to_class]).sort(), cnt = (cs: J[]) => cs.find((c) => c.id === Q.B)!.count;
  const p = await pv(); eq([quits(p), p.summary.quit, p.summary.skipped, p.summary.made, cnt(p.classes)], [[["나중", "건너뜀", Q.B], ["먼저", "건너뜀", Q.B], ["무날", "건너뜀", Q.B]], 3, 0, 0, 1]);
  eq(cnt((await O("classBoard", { ...next, view: "next" })).target.classes), 1, "새 학기 반 칸의 인원에도 세지 않음");
  const r = await O("nextApply", next); eq([r.made, r.moved, r.dropped, r.quit, r.skipped], [0, 1, 0, 3, []]);
  eq([await moves(s), (await enr(s)).status, (await enr(l)).status, (await enr(o)).status, (await enr(v)).class_id], [[[day(-10), "갑", null, "그만둠"]], "left", "left", "left", Q.B]);
  eq((await sql`select count(*)::int as n from class.next_places where term_id = ${Q.t2} and student_id in (${s}, ${l}, ${o}) and applied_at is null`)[0].n, 3, "예정 줄은 남음");
  eq([await sheet("셋"), await sheet("넷", Q.B)], ["가 나 나중 다 먼저 물림", "물림"]);
  // 다시 수강 → 적용: 시작한 뒤에 다시 오면 다시 듣는 날부터(그 사이는 비어 있음), 시작 전 날짜로 다시 왔으면 시작일부터
  ok200(await st(s, "active", day(-2))); ok200(await st(l, "active")); ok200(await st(o, "active"));
  const p2 = await pv(); eq([quits(p2), p2.changes.filter((c: J) => c.action === "반 바꿈").map((c: J) => [K[c.student_id], c.on ?? "", c.why]).sort()], [[], [["나중", day(0), `다시 듣는 날(${day(0)})부터`], ["먼저", day(-2), `다시 듣는 날(${day(-2)})부터`], ["무날", "", ""]]]);
  const r2 = await O("nextApply", next); eq([r2.made, r2.moved, r2.quit, r2.skipped], [0, 3, undefined, []]);
  eq([await moves(s), await moves(l)], [[[day(-10), "갑", null, "그만둠"], [day(-2), null, "갑", "입반"], [day(-2), "갑", "을", "새학기"]], [[day(-3), "갑", null, "그만둠"], [day(0), null, "갑", "입반"], [day(0), "갑", "을", "새학기"]]]);
  eq([await sheet("셋"), await sheet("넷", Q.B)], ["가 나 나중 다 먼저 무날 물림", "무날 물림"], "넷째 수업은 다시 오기 전이라 '먼저'는 없음"); eq((await O("nextApply", next)).moved, 0, "두 번째는 바뀌는 것 없음");
  // 다른 과정으로 가는 예정: 이번 학기 과정에서 그만둔 학생도 새로 등록하지 않는다
  await O("classSetup", { kind: "course", name: "가상 다른 과정" }); const c2 = (await O("classMeta")).courses.find((c: J) => c.name === "가상 다른 과정").id;
  await O("classSetup", { kind: "term", course_id: c2, name: "심화", starts_on: day(-1), ends_on: day(60) }); await O("classSetup", { kind: "class", course_id: c2, name: "병반" });
  const m = await O("classMeta"), t3 = m.terms.find((t: J) => t.course_id === c2).id, k3 = m.classes.find((c: J) => c.course_id === c2).id;
  ok200(await st(s, "left")); await sql`insert into class.next_places (term_id, student_id, class_id, from_term_id) values (${t3}, ${s}, ${k3}, ${Q.t1}), (${t3}, ${l}, ${k3}, ${Q.t1})`;
  const r3 = await O("nextApply", { term_id: Q.t1, next_term_id: t3 }); eq([r3.made, r3.quit, (await sql`select student_id::text as s from class.enrollments where course_id = ${c2}`).map((x) => K[x.s])], [1, 1, ["나중"]]);
}});

Deno.test({ name: "그만둔 날: 명단에서 빼며 반도 그만둠: 오늘 날짜로 한 줄 · 겹침: 두 분이 다른 날짜로 그만둠 → 한 줄만 · 그만둠과 기록 저장", ...opts, fn: async () => {
  const s = await kid("보관", Q.A); await O("studentArchive", { id: s, archived: true, leave_classes: true }); eq([await moves(s), (await enr(s)).status], [[[day(0), "갑", null, "그만둠"]], "left"]); eq((await sheet("셋")).includes("보관"), true);
  const x = await kid("겹침", Q.A);
  await race(["rosterSave"], { rounds: 8, ok: 2,
    setup: async () => { await sql`delete from class.class_moves where student_id = ${x}`; await sql`update class.enrollments set status = 'active' where student_id = ${x}`; },
    calls: [() => st(x, "left", day(-25), { from: "active" }), () => st(x, "left", day(-3), { from: "active" })],
    check: async ([a, b]) => { const m = await moves(x); eq(m.length, 1, JSON.stringify(m)); eq([(await enr(x)).status, m[0][0], !!a.json.conflict !== !!b.json.conflict], ["left", a.json.conflict ? day(-3) : day(-25), true], "뒤 사람은 덮지 않고 충돌"); } });
  eq(ok200(await st(x, "left", day(-9), { from: "left", from_on: day(-8) })).conflict, true, "보던 날짜와 다르면 쓰지 않음"); eq(ok200(await st(x, "left", day(-9), { from: "left", from_on: (await moves(x))[0][0] })).left_on, day(-9));
  await race(["rosterSave", "recordSave"], { rounds: 8, ok: [1, 2],
    setup: async () => { await sql`delete from class.records where student_id = ${x}`; await sql`delete from class.class_moves where student_id = ${x}`; await sql`update class.enrollments set status = 'active' where student_id = ${x}`; },
    calls: [() => st(x, "left", day(-25)), () => rec("셋", Q.A, x, "B")],
    check: async ([a, b]) => { eq(a.status, 200); const n = (await sql`select 1 from class.records where student_id = ${x}`).length; eq([n, b.status === 200 ? 1 : 0], [b.status === 200 ? 1 : 0, a.json.late ?? 0], "적힌 기록이 있으면 그만둠이 알리고, 뒤에 온 저장은 막힘"); } });
}});
}

Deno.test({ name: "끝", ...opts, fn: async () => { await sql.end(); await jwks.shutdown?.(); } });
