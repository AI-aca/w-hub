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
  const ev = await final(s, F.W2);
  const r = ok200(await at("날1", -20)); eq(r.records, { moved: 3, kept: 0, clash: 1 }, "과제 둘 · 복습 하나");
  eq([await recsOf(s), await recsOf(c), await recsOf(z)], [["날3 W1 C", "날2 W2 B"], ["날2 W2 D"], ["날1 W1 B"]]);
  const sh = await sheet("날2", F.W2); eq([sh.row(s).hw, sh.row(s).moved_out, (await sheet("날1", F.W1)).row(s), sh.review[0].rows.find((x: J) => x.student_id === s)?.score], ["B", undefined, undefined, 70], "새 반 장에 보임");
  eq(await final(s, F.W2), ev, "평가 값은 그대로"); ok200(await rec("날2", F.W2, s, "A")); ok200(await rec("날2", F.W2, s, "B"));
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

Deno.test({ name: "끝", ...opts, fn: async () => { await sql.end(); await jwks.shutdown?.(); } });
