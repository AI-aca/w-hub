// 실전특강 0044 서버 시험(로컬 Postgres, db_reset 후): 보고·요청 — 특이사항 쓰기 · 고치기(쓴 사람만) · 확인(admin 만) · 요청 쓰기 · 상태 · 답글. 진도·계획 · 학생 리포트 시험도 이 파일에 더한다.
// 권한: 수업 영역 viewer 보기 · editor 쓰기 · admin 확인/상태/답글. 분류는 한글, 정도 · 상태는 영문 코드(총괄 12-20).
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
const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);

Deno.test({ name: "준비: 과정 하나(반 P · Q) · 학생 둘 · 계정 넷(수업 viewer · editor 둘 · admin)", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'class'`;
  for (const [u, role] of [["nv", "viewer"], ["ne", "editor"], ["ne2", "editor"], ["na", "admin"]]) {
    await login(`${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, name: `가상${u}`, status: "approved", memberships: [{ workspace_id: "weiz", area: "class", role }] }));
    T[u] = await login(`${u}@test.kr`);
  }
  ok200(await W("owner", "classSetup", { kind: "course", name: "가상 보고과정" }));
  I.c = ok200(await W("owner", "classMeta")).courses.find((c: J) => c.name === "가상 보고과정").id;
  for (const n of ["P반", "Q반"]) ok200(await W("owner", "classSetup", { kind: "class", course_id: I.c, name: n }));
  const m = ok200(await W("owner", "classMeta"));
  I.P = m.classes.find((x: J) => x.course_id === I.c && x.name === "P반").id; I.Q = m.classes.find((x: J) => x.course_id === I.c && x.name === "Q반").id;
  for (const [n, cls] of [["가", I.P], ["나", I.Q]] as [string, number][]) {
    const s = ok200(await W("owner", "studentSave", { name: `가상보고${n}` }));
    ok200(await W("owner", "rosterAdd", { course_id: I.c, student_ids: [s.id] }));
    ok200(await W("owner", "rosterSave", { course_id: I.c, student_id: s.id, field: "class_id", value: cls }));
    I[n] = s.id;
  }
}});

Deno.test({ name: "특이사항: editor 가 씀(한글 분류 · 영문 정도) · viewer 는 못 씀 · 값 검사 · 다시 보내기는 한 줄", ...opts, fn: async () => {
  const base = { course_id: I.c, on_date: today, kind: "학생 생활", level: "urgent", class_id: I.P, student_id: I.가, body: "가상 특이사항" };
  eq((await W("nv", "incidentSave", base)).status, 403, "viewer 는 쓰기 없음");
  eq((await W("ne", "incidentSave", { ...base, kind: "생활" })).status, 400, "없는 분류");
  eq((await W("ne", "incidentSave", { ...base, level: "high" })).status, 400, "없는 정도");
  eq((await W("ne", "incidentSave", { ...base, class_id: I.Q })).status, 400, "고른 반의 학생이 아님");
  eq((await W("ne", "incidentSave", { ...base, body: "" })).status, 400, "빈 내용");
  const a = ok200(await W("ne", "incidentSave", { ...base, client_key: "kinc00001" }));
  const b = ok200(await W("ne", "incidentSave", { ...base, client_key: "kinc00001" }));
  eq([b.id, b.again], [a.id, true], "같은 열쇠는 또 남기지 않음");
  I.inc = a.id; I.incVer = a.ver;
  const l = ok200(await W("nv", "notesList", { course_id: I.c }));
  eq(l.admin, false);
  eq(l.incidents.length, 1);
  const r = l.incidents[0];
  eq([r.kind, r.level, r.class_id, r.student_name, r.by, r.mine, r.checked_at], ["학생 생활", "urgent", I.P, "가상보고가", "가상ne", false, null]);
  eq(ok200(await W("ne", "notesList", { course_id: I.c })).incidents[0].mine, true, "쓴 사람에게 mine");
  eq(JSON.stringify(l).includes("@test.kr"), false, "메일은 보내지 않음");
}});

Deno.test({ name: "특이사항 고치기는 쓴 사람만 · ver 확인 · 확인은 admin 만(한 번)", ...opts, fn: async () => {
  const b = { id: I.inc, ver: I.incVer, on_date: today, kind: "건강·안전", level: "normal", class_id: "", student_id: "", body: "가상 고친 내용" };
  eq((await W("ne2", "incidentSave", b)).status, 403, "남이 쓴 것");
  eq((await W("ne", "incidentSave", { ...b, ver: I.incVer + 5 })).status, 409, "낡은 ver");
  const x = ok200(await W("ne", "incidentSave", b));
  eq(x.ver, I.incVer + 1);
  eq((await W("ne", "incidentCheck", { id: I.inc })).status, 403, "editor 는 확인 못 함");
  ok200(await W("na", "incidentCheck", { id: I.inc }));
  eq(ok200(await W("na", "incidentCheck", { id: I.inc })).already, true);
  const r = ok200(await W("na", "notesList", { course_id: I.c }));
  eq(r.admin, true);
  eq([r.incidents[0].kind, r.incidents[0].class_id, r.incidents[0].checked_name], ["건강·안전", null, "가상na"]);
}});

Deno.test({ name: "요청: 쓰기 · 상태(open → review → done) · 답글은 admin 만 · 처리 완료 뒤 고치기 막힘", ...opts, fn: async () => {
  eq((await W("ne", "requestSave", { course_id: I.c, on_date: today, kind: "간식", title: "가상" })).status, 400, "없는 분류");
  const q = ok200(await W("ne", "requestSave", { course_id: I.c, on_date: today, kind: "물품", title: "가상 화이트보드 펜", body: "가상 내용" }));
  let g = ok200(await W("nv", "requestGet", { id: q.id }));
  eq([g.request.status, g.request.by, g.replies.length], ["open", "가상ne", 0]);
  eq((await W("ne", "requestAnswer", { id: q.id, status: "review", ver: q.ver })).status, 403, "editor 는 상태 못 바꿈");
  eq((await W("na", "requestAnswer", { id: q.id, status: "pending", ver: q.ver })).status, 400, "없는 상태");
  const a = ok200(await W("na", "requestAnswer", { id: q.id, status: "review", ver: q.ver, reply: "가상 답글 하나" }));
  eq((await W("na", "requestAnswer", { id: q.id, status: "done", ver: q.ver })).status, 409, "낡은 ver");
  ok200(await W("na", "requestAnswer", { id: q.id, status: "done", ver: a.ver }));
  ok200(await W("na", "requestAnswer", { id: q.id, reply: "가상 답글 둘" }));
  g = ok200(await W("ne", "requestGet", { id: q.id }));
  eq([g.request.status, g.request.mine, g.replies.map((r: J) => r.body)], ["done", true, ["가상 답글 하나", "가상 답글 둘"]]);
  eq((await W("ne", "requestSave", { id: q.id, ver: g.request.ver, on_date: today, kind: "물품", title: "가상 바꿈" })).status, 400, "처리 완료 뒤에는 못 고침");
  const l = ok200(await W("ne", "notesList", { course_id: I.c }));
  eq([l.requests[0].replies, l.requests[0].status], [2, "done"]);
  eq((await sql`select count(*)::int as n from class.request_replies where request_id = ${q.id}`)[0].n, 2);
}});

Deno.test({ name: "수업 계획서: 칸 하나씩 저장 · from 충돌 · 담당 강사는 맡은 과목만 · 한도 · 안내장 글은 admin 만 · 안내장 발송 기록", ...opts, fn: async () => {
  ok200(await call({ action: "staffSave", token: T.owner, ws: "weiz", name: "가상보고강사", email: "ne@test.kr" }));
  ok200(await W("owner", "classSetup", { kind: "term", course_id: I.c, name: "가상 보고학기", starts_on: "2026-09-01", ends_on: "2026-12-31" }));
  for (const [n, cat] of [["가상대수", "수학"], ["가상물리", "과학"]]) ok200(await W("owner", "classSetup", { kind: "subject", course_id: I.c, name: n, category: cat }));
  const m = ok200(await W("owner", "classMeta"));
  I.t = m.terms.find((x: J) => x.course_id === I.c).id;
  I.alg = m.subjects.find((x: J) => x.course_id === I.c && x.name === "가상대수").id; I.phy = m.subjects.find((x: J) => x.course_id === I.c && x.name === "가상물리").id;
  const st = m.staff.find((s: J) => s.name === "가상보고강사").id;
  ok200(await W("owner", "sessionSave", { term_id: I.t, on_date: "2026-09-05", start_t: "10:00", end_t: "12:00", week_label: "1주차",
    cells: [{ class_id: I.P, subject_id: I.alg, staff_id: st }, { class_id: I.Q, subject_id: I.phy }] }));

  let l = ok200(await W("ne", "syllabusList", { term_id: I.t }));
  eq(l.subjects.map((s: J) => [s.name, s.can, s.teachers, s.goal, s.ver]), [["가상대수", true, ["가상보고강사"], "", 0], ["가상물리", false, [], "", 0]], "담당 강사는 맡은 과목 카드만");
  eq(ok200(await W("ne2", "syllabusList", { term_id: I.t })).subjects.map((s: J) => s.can), [true, true], "강사 연결 없는 editor 는 모두");
  eq(ok200(await W("nv", "syllabusList", { term_id: I.t })).subjects.map((s: J) => s.can), [false, false], "viewer 는 보기만");
  eq(l.texts, { overview: { body: "", ver: 0 }, rules: { body: "", ver: 0 }, notice: { body: "", ver: 0 } }, "안내장 글은 처음에 비어 있음");
  const c = { term_id: I.t, subject_id: I.alg, field: "goal" };
  eq(ok200(await W("ne", "syllabusSave", { ...c, value: "가상 목표", from: "" })), { ok: true, ver: 1, value: "가상 목표" });
  eq(ok200(await W("ne2", "syllabusSave", { ...c, value: "가상 다른 목표", from: "" })).conflict, true, "앞 값이 다르면 충돌");
  eq((await W("ne", "syllabusSave", { ...c, subject_id: I.phy, value: "x", from: "" })).status, 403, "맡지 않은 과목");
  eq((await W("nv", "syllabusSave", { ...c, value: "x", from: "가상 목표" })).status, 403, "viewer");
  eq((await W("ne", "syllabusSave", { ...c, field: "memo", value: "x" })).status, 400, "없는 칸");
  eq((await W("ne", "syllabusSave", { ...c, value: "가".repeat(141), from: "가상 목표" })).status, 400, "한도 넘음");
  ok200(await W("ne", "syllabusSave", { ...c, field: "summary", value: "가상 요약", from: "" }));
  l = ok200(await W("nv", "syllabusList", { term_id: I.t }));
  eq([l.subjects[0].goal, l.subjects[0].summary, l.subjects[0].ver, l.subjects[0].updated_name], ["가상 목표", "가상 요약", 2, "가상ne"]);

  eq((await W("ne", "letterTextSave", { course_id: I.c, part: "overview", value: "x" })).status, 403, "editor 는 안내장 글 못 고침");
  eq((await W("na", "letterTextSave", { course_id: I.c, part: "intro", value: "x" })).status, 400, "없는 칸");
  eq(ok200(await W("na", "letterTextSave", { course_id: I.c, part: "overview", value: "가상 운영 개요", from: "" })).ver, 1);
  eq(ok200(await W("na", "letterTextSave", { course_id: I.c, part: "overview", value: "가상 운영 개요 둘", from: "가상 운영 개요" })).ver, 2);

  const s = { term_id: I.t, student_id: I.가, kind: "letter" };
  eq(ok200(await W("ne", "sendSave", { ...s, field: "sent_on", value: "2026-09-10", from: "" })), { ok: true, ver: 1, value: "2026-09-10", sent_by: "가상ne" });
  ok200(await W("ne2", "sendSave", { ...s, field: "note", value: "가상 문자로 보냄", from: "" }));
  eq((await W("nv", "sendSave", { ...s, field: "note", value: "x" })).status, 403);
  eq((await W("ne", "sendSave", { ...s, field: "sent_on", value: "2026-13-40" })).status, 400, "날짜 꼴");
  eq((await W("ne", "sendSave", { ...s, student_id: crypto.randomUUID(), field: "note", value: "x" })).status, 400, "이 과정 학생이 아님");
  l = ok200(await W("nv", "syllabusList", { term_id: I.t }));
  eq(l.sends, [{ student_id: I.가, k: 0, sent_on: "2026-09-10", sent_by: "가상ne", note: "가상 문자로 보냄", ver: 2 }]);
  eq(JSON.stringify(l).includes("@test.kr"), false, "메일은 보내지 않음");
  eq(ok200(await W("ne", "sendSave", { ...s, field: "sent_on", value: "", from: "2026-09-10" })).sent_by, "", "보낸 날을 비우면 보낸 사람도 비움");
}});

Deno.test({ name: "리포트 실행 계획 · 발송 기록: 칸 하나씩 저장 · from 충돌 · 줄 1~3 · 넷 다 비면 줄 지움 · 성적 영역 권한", ...opts, fn: async () => {
  for (const [u, role] of [["ne", "editor"], ["nv", "viewer"]]) {
    ok200(await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, name: `가상${u}`, status: "approved",
      memberships: [{ workspace_id: "weiz", area: "class", role }, { workspace_id: "weiz", area: "scores_weekly", role }] }));
    T[u] = await login(`${u}@test.kr`);
  }
  const p = { term_id: I.t, student_id: I.가, k: 1, line: 1 };
  eq((await W("ne2", "reportPlanSave", { ...p, field: "title", value: "x", from: "" })).status, 403, "성적 영역 권한 없음");
  eq((await W("nv", "reportPlanSave", { ...p, field: "title", value: "x", from: "" })).status, 403, "viewer");
  eq((await W("ne", "reportPlanSave", { ...p, line: 4, field: "title", value: "x", from: "" })).status, 400, "4줄째");
  eq((await W("ne", "reportPlanSave", { ...p, field: "memo", value: "x", from: "" })).status, 400, "없는 칸");
  eq((await W("ne", "reportPlanSave", { ...p, field: "title", value: "가".repeat(41), from: "" })).status, 400, "한도");
  eq(ok200(await W("ne", "reportPlanSave", { ...p, field: "title", value: "가상 계산 실수 줄이기", from: "" })), { ok: true, ver: 1, value: "가상 계산 실수 줄이기" });
  ok200(await W("ne", "reportPlanSave", { ...p, field: "home", value: "가상 오답 노트 주 2회", from: "" }));
  eq(ok200(await W("ne", "reportPlanSave", { ...p, field: "home", value: "가상 다른 값", from: "" })).conflict, true, "앞 값이 다르면 충돌");
  ok200(await W("ne", "sendSave", { term_id: I.t, student_id: I.가, kind: "report", k: 1, field: "sent_on", value: "2026-10-01", from: "" }));
  ok200(await W("ne", "sendSave", { term_id: I.t, student_id: I.가, kind: "report", k: 2, field: "note", value: "가상 2차", from: "" }));
  let x = ok200(await W("nv", "reportExtra", { term_id: I.t, k: 1 }));
  eq(x.plans, [{ student_id: I.가, line: 1, title: "가상 계산 실수 줄이기", academy: "", home: "가상 오답 노트 주 2회", goal: "", ver: 2 }]);
  eq(x.sends.map((s: J) => [s.k, s.sent_on, s.sent_by]), [[1, "2026-10-01", "가상ne"]], "그 차수만");
  ok200(await W("ne", "reportPlanSave", { ...p, field: "title", value: "", from: "가상 계산 실수 줄이기" }));
  ok200(await W("ne", "reportPlanSave", { ...p, field: "home", value: "", from: "가상 오답 노트 주 2회" }));
  x = ok200(await W("nv", "reportExtra", { term_id: I.t, k: 1 }));
  eq(x.plans, [], "넷 다 비면 줄 지움");
}});

Deno.test({ name: "동시 저장: 같은 열쇠 쓰기 둘은 한 줄 · 고치기와 확인 · 확인 둘은 한 번 · 같은 ver 상태 둘은 하나만(진 쪽 답글도 되돌림)", ...opts, fn: async () => {
  // 되풀이 6회: 행 잠금(for update) · 다시 보내기 열쇠로 막는 경합이라, 홀수 회는 출발 차례를 바꿔(flip) 양쪽 차례를 다 본다
  const base = { course_id: I.c, on_date: today, kind: "수업 운영", level: "normal", class_id: I.Q };
  await race(["incidentSave"], { rounds: 6, ok: 2,
    setup: (i: number) => `kincrace${i}`,
    calls: same(2, (k: string) => W("ne", "incidentSave", { ...base, body: `가상 동시 ${k}`, client_key: k })),
    check: async (_rs, k: string) => eq((await sql`select count(*)::int as n from class.incidents where body = ${`가상 동시 ${k}`}`)[0].n, 1),
  });
  await race(["incidentSave", "incidentCheck"], { rounds: 6, ok: [1, 2],
    setup: async () => ok200(await W("ne", "incidentSave", { ...base, body: "가상 동시 고치기" })),
    calls: [(x: J) => W("ne", "incidentSave", { ...base, id: x.id, ver: x.ver, body: "가상 동시 고침" }), (x: J) => W("na", "incidentCheck", { id: x.id })],
    check: async (rs: J[], x: J) => {
      eq(rs[1].status, 200);
      ok([200, 409].includes(rs[0].status), String(rs[0].status));
      const [r] = await sql`select body, checked_by from class.incidents where id = ${x.id}`;
      eq(r.checked_by, "na@test.kr");
      eq(r.body === "가상 동시 고침", rs[0].status === 200, "고치기가 됐으면 고친 글");
    },
  });
  await race(["incidentCheck"], { rounds: 6, ok: 2,
    setup: async () => ok200(await W("ne", "incidentSave", { ...base, body: "가상 동시 확인" })),
    calls: [(x: J) => W("na", "incidentCheck", { id: x.id }), (x: J) => W("owner", "incidentCheck", { id: x.id })],
    check: (rs: J[]) => eq(rs.filter((r) => r.json.already).length, 1, "하나는 이미 확인"),
  });
  await race(["requestSave"], { rounds: 6, ok: 2,
    setup: (i: number) => `kreqrace${i}`,
    calls: same(2, (k: string) => W("ne", "requestSave", { course_id: I.c, on_date: today, kind: "운영", title: k, client_key: k })),
    check: async (_rs, k: string) => eq((await sql`select count(*)::int as n from class.requests where title = ${k}`)[0].n, 1),
  });
  await race(["requestAnswer"], { rounds: 6, ok: 1,
    setup: async () => ok200(await W("ne", "requestSave", { course_id: I.c, on_date: today, kind: "운영", title: "가상 동시 상태" })),
    calls: [(x: J) => W("na", "requestAnswer", { id: x.id, ver: x.ver, status: "review", reply: "가상 하나" }),
      (x: J) => W("owner", "requestAnswer", { id: x.id, ver: x.ver, status: "done", reply: "가상 둘" })],
    check: async (rs: J[], x: J) => {
      eq(rs.map((r) => r.status).sort(), [200, 409], "같은 ver 상태 바꾸기는 하나만");
      eq((await sql`select ver from class.requests where id = ${x.id}`)[0].ver, x.ver + 1);
      eq((await sql`select count(*)::int as n from class.request_replies where request_id = ${x.id}`)[0].n, 1, "진 쪽 답글은 함께 되돌림");
    },
  });
  // 칸 저장 셋: 줄이 아직 없을 때 둘이 같은 앞 값(from "")으로 다른 값을 넣으면 하나만 들어가고 다른 하나는 충돌(줄은 하나)
  const cellRace = (action: string, setup: () => Promise<unknown>, b: (v: string) => J, count: () => Promise<number>) =>
    ({ rounds: 6, ok: 2, setup,
      calls: [() => W("na", action, b("가상 하나")), () => W("owner", action, b("가상 둘"))],
      check: async (rs: J[]) => {
        eq(rs.filter((r) => r.json.conflict === true).length, 1, "하나는 충돌");
        eq(await count(), 1, "줄은 하나");
      } });

  await race(["syllabusSave"], cellRace("syllabusSave", () => sql`delete from class.syllabus where term_id = ${I.t} and subject_id = ${I.phy}`,
    (v) => ({ term_id: I.t, subject_id: I.phy, field: "diff", value: v, from: "" }),
    async () => (await sql`select count(*)::int as n from class.syllabus where term_id = ${I.t} and subject_id = ${I.phy}`)[0].n));
  await race(["letterTextSave"], cellRace("letterTextSave", () => sql`delete from class.letter_texts where course_id = ${I.c} and part = 'rules'`,
    (v) => ({ course_id: I.c, part: "rules", value: v, from: "" }),
    async () => (await sql`select count(*)::int as n from class.letter_texts where course_id = ${I.c} and part = 'rules'`)[0].n));
  await race(["sendSave"], cellRace("sendSave", () => sql`delete from class.sends where term_id = ${I.t} and student_id = ${I.나}`,
    (v) => ({ term_id: I.t, student_id: I.나, kind: "letter", field: "note", value: v, from: "" }),
    async () => (await sql`select count(*)::int as n from class.sends where term_id = ${I.t} and student_id = ${I.나}`)[0].n));
  await race(["reportPlanSave"], { rounds: 6, ok: 2,
    setup: () => sql`delete from class.report_plans where term_id = ${I.t} and student_id = ${I.나}`,
    calls: [() => W("ne", "reportPlanSave", { term_id: I.t, student_id: I.나, k: 1, line: 2, field: "goal", value: "가상 하나", from: "" }),
      () => W("owner", "reportPlanSave", { term_id: I.t, student_id: I.나, k: 1, line: 2, field: "goal", value: "가상 둘", from: "" })],
    check: async (rs: J[]) => {
      eq(rs.filter((r) => r.json.conflict === true).length, 1, "하나는 충돌");
      eq((await sql`select count(*)::int as n from class.report_plans where term_id = ${I.t} and student_id = ${I.나}`)[0].n, 1, "줄은 하나");
    } });
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); jwks.shutdown(); } });
