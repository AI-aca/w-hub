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

Deno.test({ name: "끝", ...opts, fn: async () => { await sql.end(); await jwks.shutdown?.(); } });
