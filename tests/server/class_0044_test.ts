// 실전특강 0044 서버 시험(로컬 Postgres, db_reset 후): 특이사항·요청 — 특이사항 쓰기 · 고치기(쓴 사람만) · 확인(admin 만) · 요청 쓰기 · 상태 · 답글. 진도·계획 · 학생 리포트 시험도 이 파일에 더한다.
// 권한: 수업 영역 viewer 보기 · editor 쓰기 · admin 확인/상태/답글. 분류는 한글, 정도 · 상태는 영문 코드(총괄 12-20).
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { race, same, watch } from "./race.ts";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { asReport } from "./as_report.ts";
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
  const stale = await W("na", "incidentCheck", { id: I.inc, ver: I.incVer });
  eq([stale.status, stale.json.code], [409, "conflict"], "고치기 전 글을 본 화면은 확인 못 함");
  eq((await sql`select checked_at from class.incidents where id = ${I.inc}`)[0].checked_at, null, "확인 전 그대로");
  eq((await W("na", "incidentCheck", { id: I.inc, ver: "가상" })).status, 400, "틀린 판");
  ok200(await W("na", "incidentCheck", { id: I.inc, ver: x.ver }));
  eq(ok200(await W("na", "incidentCheck", { id: I.inc, ver: x.ver })).already, true, "이미 확인된 것은 옛 판이어도 그대로(답이 끊긴 뒤 다시 누름)");
  // 옛 화면(판을 안 보냄)은 전처럼 확인됨
  const old = ok200(await W("ne", "incidentSave", { course_id: I.c, on_date: today, kind: "수업 운영", level: "normal", class_id: I.Q, body: "가상 옛 화면" }));
  ok200(await W("ne", "incidentSave", { id: old.id, ver: old.ver, on_date: today, kind: "수업 운영", level: "normal", class_id: I.Q, body: "가상 옛 화면 고침" }));
  eq(ok200(await W("na", "incidentCheck", { id: old.id })).ver, old.ver + 2);
  await sql`delete from class.incidents where id = ${old.id}`;
  const r = ok200(await W("na", "notesList", { course_id: I.c }));
  eq(r.admin, true);
  eq([r.incidents[0].kind, r.incidents[0].class_id, r.incidents[0].checked_name], ["건강·안전", null, "가상na"]);
  // 확인한 뒤 쓴 사람이 고침(총괄 결정 2027-01-01): 분류 · 날짜만이면 확인 그대로, 글이나 중요도면 '확인 전'으로 — 바뀐 내역에 남음
  const at = async () => { const [z] = await sql`select ver, checked_at is not null as ck, checked_by from class.incidents where id = ${I.inc}`; return z; };
  const put = async (o: J) => ok200(await W("ne", "incidentSave", { ...b, ver: (await at()).ver, ...o }));
  const logs = async () => (await sql`select detail from core.audit_log where action = '특이사항 고침' and detail->>'id' = ${String(I.inc)} order by id desc limit 1`)[0].detail;
  await put({ kind: "기타" }); eq([(await at()).ck, (await logs()).uncheck], [true, undefined], "글 · 중요도가 그대로면 확인도 그대로");
  await put({ kind: "기타", body: "가상 확인 뒤 고친 내용" }); eq([(await at()).ck, (await at()).checked_by, (await logs()).uncheck], [false, null, true], "글을 고치면 확인이 풀림");
  ok200(await W("na", "incidentCheck", { id: I.inc })); await put({ kind: "기타", body: "가상 확인 뒤 고친 내용", level: "urgent" });
  eq([(await at()).ck, (await logs()).uncheck], [false, true], "중요도를 고쳐도 풀림");
  await put({ kind: "기타", body: "가상 확인 전 고침", level: "urgent" }); eq((await logs()).uncheck, undefined, "확인 전 글은 풀 것이 없음");
}});

Deno.test({ name: "특이사항 고치기: 그 뒤 학생이 반을 옮기거나 그만둬도 글을 고칠 수 있음(적힌 반 · 학생 그대로) · 다른 학생이나 반으로 바꾸면 지금 반으로 봄 · 과학 반 학생도 됨", ...opts, fn: async () => {
  const f = { course_id: I.c, on_date: today, kind: "기타", level: "normal", class_id: I.P, student_id: I.가, body: "가상 옮기기 전 글" };
  const a = ok200(await W("ne", "incidentSave", f));
  const back = await sql`select class_id, status from class.enrollments where course_id = ${I.c} and student_id = ${I.가}`, [mv] = await sql`select coalesce(max(id), 0)::int as n from class.class_moves`;
  try {
    ok200(await W("owner", "rosterSave", { course_id: I.c, student_id: I.가, field: "class_id", value: I.Q }));
    const b = ok200(await W("ne", "incidentSave", { ...f, id: a.id, ver: a.ver, body: "가상 옮긴 뒤 글" }));
    const row = async () => { const x = ok200(await W("ne", "notesList", { course_id: I.c })).incidents.find((i: J) => i.id === a.id); return [x.class_id, x.student_id, x.body]; };
    eq(await row(), [I.P, I.가, "가상 옮긴 뒤 글"], "적힌 반과 학생은 그대로");
    eq((await W("ne", "incidentSave", { ...f, id: a.id, ver: b.ver, student_id: I.나 })).status, 400, "다른 학생으로 바꾸면 그 반 학생이어야 함");
    eq((await W("ne", "incidentSave", f)).status, 400, "새로 쓸 때는 지금 반 학생만");
    ok200(await W("owner", "rosterSave", { course_id: I.c, student_id: I.가, field: "status", value: "left" }));
    ok200(await W("ne", "incidentSave", { ...f, id: a.id, ver: b.ver, body: "가상 그만둔 뒤 글" }));
    eq(await row(), [I.P, I.가, "가상 그만둔 뒤 글"]);
    // 과학 반: 켠 과정에서는 과학 반 학생도 그 반 학생(꺼져 있으면 아님)
    await sql`update class.enrollments set status = 'active', class_id = ${I.Q}, sci_class_id = ${I.P} where course_id = ${I.c} and student_id = ${I.가}`;
    eq((await W("ne", "incidentSave", f)).status, 400, "꺼진 과정은 지금 반만");
    await sql`update class.courses set split_sci = true where id = ${I.c}`;
    const d = ok200(await W("ne", "incidentSave", f));
    await sql`delete from class.incidents where id in (${a.id}, ${d.id})`;
  } finally {
    await sql`update class.courses set split_sci = false where id = ${I.c}`;
    await sql`update class.enrollments set class_id = ${back[0].class_id}, status = ${back[0].status}, sci_class_id = null where course_id = ${I.c} and student_id = ${I.가}`;
    await sql`delete from class.class_moves where course_id = ${I.c} and student_id = ${I.가} and id > ${mv.n}`; // 뒤 시험이 반 이력을 그대로 보게
  }
}});

Deno.test({ name: "요청: 쓰기 · 상태(open → review → done) · 답글은 admin 만 · 처리 완료 뒤 고치기 막힘", ...opts, fn: async () => {
  eq((await W("ne", "requestSave", { course_id: I.c, on_date: today, kind: "간식", title: "가상" })).status, 400, "없는 분류");
  const q = ok200(await W("ne", "requestSave", { course_id: I.c, on_date: today, kind: "물품", title: "가상 화이트보드 펜", body: "가상 내용" }));
  let g = ok200(await W("nv", "requestGet", { id: q.id }));
  eq([g.request.status, g.request.by, g.replies.length], ["open", "가상ne", 0]);
  eq((await W("ne", "requestAnswer", { id: q.id, status: "review", ver: q.ver })).status, 403, "editor 는 상태 못 바꿈");
  eq((await W("na", "requestAnswer", { id: q.id, status: "pending", ver: q.ver })).status, 400, "없는 상태");
  const one = { id: q.id, status: "review", ver: q.ver, reply: "가상 답글 하나", client_key: "answer-key-0001" };
  const a = ok200(await W("na", "requestAnswer", one));
  const a2 = ok200(await W("na", "requestAnswer", one));
  eq([a2.again, a2.ver], [true, a.ver], "답을 못 받아 다시 보냄: 판이 올랐어도 막히지 않고 답글 하나");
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
  eq(l.texts, { overview: { body: "", ver: 0 }, rules: { body: "", ver: 0 }, notice: { body: "", ver: 0 }, plan_diff: { body: "", ver: 0 }, tt_rules: { body: "", ver: 0 } }, "안내장 글 · 과정 글 칸(0044)은 처음에 비어 있음");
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
  // 과정 글 칸(0044, 항목 175): 시간표 요약 운영 원칙 · 계획 개요 작년과 달라지는 점 — 같은 길 · 같은 권한
  for (const part of ["tt_rules", "plan_diff"]) {
    eq((await W("ne", "letterTextSave", { course_id: I.c, part, value: "x" })).status, 403, `editor 는 ${part} 못 고침`);
    eq(ok200(await W("na", "letterTextSave", { course_id: I.c, part, value: `가상 ${part}`, from: "" })).ver, 1);
  }
  eq(ok200(await W("nv", "syllabusList", { term_id: I.t })).texts.tt_rules.body, "가상 tt_rules", "열람 계정도 읽음");

  const s = { term_id: I.t, student_id: I.가, kind: "letter" };
  eq(ok200(await W("ne", "sendSave", { ...s, field: "sent_on", value: "2026-09-10", from: "" })), { ok: true, ver: 1, value: "2026-09-10", sent_by: "가상ne" });
  ok200(await W("ne2", "sendSave", { ...s, field: "note", value: "가상 문자로 보냄", from: "" }));
  eq((await W("nv", "sendSave", { ...s, field: "note", value: "x" })).status, 403);
  eq((await W("ne", "sendSave", { ...s, field: "sent_on", value: "2026-13-40" })).status, 400, "날짜 꼴");
  eq((await W("ne", "sendSave", { ...s, student_id: crypto.randomUUID(), field: "note", value: "x" })).status, 400, "이 과정 학생이 아님");
  l = ok200(await W("nv", "syllabusList", { term_id: I.t }));
  eq(l.sends, [{ student_id: I.가, k: 0, sent_on: "2026-09-10", sent_by: "가상ne", note: "가상 문자로 보냄", guide: null, ver: 2 }]);
  eq(JSON.stringify(l).includes("@test.kr"), false, "메일은 보내지 않음");
  eq(ok200(await W("ne", "sendSave", { ...s, field: "sent_on", value: "", from: "2026-09-10" })).sent_by, "", "보낸 날을 비우면 보낸 사람도 비움");
}});

Deno.test({ name: "바로가기 주소: 처음은 빈 글 · 수업 관리만 고침 · https 만 · from 충돌 · 비우기 · 작업공간마다 따로 · 기록에 주소를 남기지 않음", ...opts, fn: async () => {
  const of = async (u = "nv") => ok200(await W(u, "classMeta")).links, A = "https://chat.example.test/room/a1", B = "https://files.example.test/b?x=1#y";
  eq(await of(), { chat: "", files: "" });
  for (const u of ["nv", "ne"]) eq((await W(u, "classLinkSave", { link: "chat", value: A, from: "" })).status, 403, u);
  eq((await W("na", "classLinkSave", { link: "site", value: A, from: "" })).status, 400, "없는 칸");
  for (const v of ["http://chat.example.test", "javascript:alert(1)", "chat.example.test", "https://", "https://a b.test", "https://me:pw@chat.example.test/", "https://x.test/" + "a".repeat(500)])
    eq((await W("na", "classLinkSave", { link: "chat", value: v, from: "" })).status, 400, v.slice(0, 40));
  eq(await of(), { chat: "", files: "" }, "거절된 값은 안 들어감");
  eq(ok200(await W("na", "classLinkSave", { link: "chat", value: ` ${A} `, from: "" })).value, A, "앞뒤 빈칸은 뗌");
  ok200(await W("na", "classLinkSave", { link: "files", value: B, from: "" }));
  eq(await of(), { chat: A, files: B }, "열람 계정에게도 보임 · 한 칸이 다른 칸을 지우지 않음");
  eq(ok200(await W("owner", "classLinkSave", { link: "chat", value: "https://chat.example.test/room/a2", from: "" })), { ok: true, value: A, conflict: true }, "앞 값이 다르면 덮지 않음");
  eq(ok200(await W("na", "classLinkSave", { link: "chat", value: A, from: "" })), { ok: true, value: A }, "답을 잃고 다시 보낸 같은 값은 충돌이 아님");
  const other = ok200(await call({ action: "classLinkSave", token: T.owner, ws: "weiz", link: "chat", value: "", from: A }));
  eq(other.value, ""); eq(await of(), { chat: "", files: B }, "비우기");
  eq((await sql`select count(*)::int as n from core.settings where key like 'class_links:%' and key <> 'class_links:weiz'`)[0].n, 0, "다른 작업공간에는 줄이 없음");
  const logs = JSON.stringify(await sql`select * from core.audit_log where action = '실전특강 바로가기 주소 저장'`);
  ok(logs.includes('"files"')); eq(logs.includes("example.test"), false, "기록에 주소가 없음");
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
  eq(ok200(await asReport(sql, I.t, [1], () => W("ne", "reportPlanSave", { ...p, field: "title", value: "가상 계산 실수 줄이기", from: "" }))), { ok: true, ver: 1, value: "가상 계산 실수 줄이기" });
  ok200(await asReport(sql, I.t, [1], () => W("ne", "reportPlanSave", { ...p, field: "home", value: "가상 오답 노트 주 2회", from: "" })));
  eq(ok200(await asReport(sql, I.t, [1], () => W("ne", "reportPlanSave", { ...p, field: "home", value: "가상 다른 값", from: "" }))).conflict, true, "앞 값이 다르면 충돌");
  ok200(await W("ne", "sendSave", { term_id: I.t, student_id: I.가, kind: "report", k: 1, field: "sent_on", value: "2026-10-01", from: "" }));
  ok200(await W("ne", "sendSave", { term_id: I.t, student_id: I.가, kind: "report", k: 2, field: "note", value: "가상 2차", from: "" }));
  let x = ok200(await W("nv", "reportExtra", { term_id: I.t, k: 1 }));
  eq(x.plans, [{ student_id: I.가, line: 1, title: "가상 계산 실수 줄이기", academy: "", home: "가상 오답 노트 주 2회", goal: "", ver: 2 }]);
  eq(x.sends.map((s: J) => [s.k, s.sent_on, s.sent_by]), [[1, "2026-10-01", "가상ne"]], "그 차수만");
  // 안내 문구(0050): 메모와 따로 · 줄바꿈 그대로 · 한도 1,000자 · from 충돌 · 볼 수만 있는 분은 못 고침
  const g = { term_id: I.t, student_id: I.가, kind: "report", k: 1, field: "guide" }, text = "가상 안내 첫 줄\n둘째 줄";
  eq((await W("nv", "sendSave", { ...g, value: "x", from: "" })).status, 403, "viewer");
  eq((await W("ne", "sendSave", { ...g, value: "가".repeat(1001), from: null })).status, 400, "한도");
  const guide = async () => (ok200(await W("nv", "reportExtra", { term_id: I.t, k: 1 })).sends as J[])[0].guide;
  eq(await guide(), null, "손대지 않은 줄 = 자동");
  eq(ok200(await W("ne", "sendSave", { ...g, value: "", from: null })).value, "", "빈 글로 저장 = 손으로 비운 글(자동 아님)");
  eq(await guide(), "");
  eq(ok200(await W("ne", "sendSave", { ...g, value: null, from: "" })).value, null, "자동으로 되돌림");
  eq(ok200(await W("ne", "sendSave", { ...g, value: text, from: null })).value, text);
  let c = ok200(await W("ne", "sendSave", { ...g, value: "가상 다른 글", from: null }));
  eq([c.conflict, c.value], [true, text], "자동인 줄 알았는데 그사이 다른 분이 고침 → 충돌");
  c = ok200(await W("ne", "sendSave", { ...g, value: null, from: "가상 옛 글" }));
  eq([c.conflict, c.value], [true, text], "되돌리기도 앞 값이 다르면 충돌");
  eq((ok200(await W("nv", "reportExtra", { term_id: I.t, k: 1 })).sends as J[]).map((s) => [s.sent_on, s.note, s.guide]), [["2026-10-01", "", text]], "보낸 날 · 메모는 그대로");
  // 자동 문구의 틀: 처음 문구 → 과정 틀 → 이 학기 틀. 비우면 한 단계 되돌아감. 손으로 고친 줄은 그대로
  const GT = async () => ok200(await W("na", "syllabusList", { term_id: I.t })).guide as { course: string; term: string }, use = async () => ok200(await W("nv", "reportExtra", { term_id: I.t, k: 1 })).guide as string;
  const def = (await GT()).course, G = { course_id: I.c, term_id: null as number | null };
  eq([(await GT()).term, await use()], ["", def], "처음에는 처음 문구");
  eq(/점수|석차|등급/.test(def), false, "처음 문구에 점수 · 석차가 없음");
  eq((await W("ne", "guideTextSave", { ...G, value: "x", from: def })).status, 403, "editor 는 틀을 못 고침");
  eq((await W("na", "guideTextSave", { ...G, value: "{이름} {점수}", from: def })).status, 400, "모르는 자리");
  eq((await W("na", "guideTextSave", { ...G, value: "가".repeat(801), from: def })).status, 400, "틀 한도");
  eq(ok200(await W("na", "guideTextSave", { ...G, value: "가상 과정 틀 {이름}", from: def })).value, "가상 과정 틀 {이름}");
  eq(await use(), "가상 과정 틀 {이름}");
  eq(ok200(await W("na", "guideTextSave", { ...G, value: "가상 딴 틀", from: def })).conflict, true, "앞 값이 다르면 충돌");
  eq(ok200(await W("na", "guideTextSave", { ...G, term_id: I.t, value: "가상 학기 틀 {범위}", from: "" })).value, "가상 학기 틀 {범위}");
  eq([await GT(), await use()], [{ course: "가상 과정 틀 {이름}", term: "가상 학기 틀 {범위}" }, "가상 학기 틀 {범위}"], "이 학기는 학기 틀");
  eq(await guide(), text, "틀을 바꿔도 손으로 고친 글은 그대로");
  eq(ok200(await W("na", "guideTextSave", { ...G, term_id: I.t, value: "", from: "가상 학기 틀 {범위}" })).value, "");
  eq(ok200(await W("na", "guideTextSave", { ...G, value: "", from: "가상 과정 틀 {이름}" })).value, def, "과정 틀을 비우면 처음 문구");
  eq([await use(), (await sql`select count(*)::int as n from class.guide_texts`)[0].n], [def, 0], "되돌리면 줄이 남지 않음");
  ok200(await asReport(sql, I.t, [1], () => W("ne", "reportPlanSave", { ...p, field: "title", value: "", from: "가상 계산 실수 줄이기" })));
  ok200(await asReport(sql, I.t, [1], () => W("ne", "reportPlanSave", { ...p, field: "home", value: "", from: "가상 오답 노트 주 2회" })));
  x = ok200(await W("nv", "reportExtra", { term_id: I.t, k: 1 }));
  eq(x.plans, [], "넷 다 비면 줄 지움");
}});

/** 가상 모의고사 하나(수학 대수 100점 한 문항 · 과학 물리 120점 한 문항, 환산 1.2 · 2/3 → 종합 = 수학 × 1.2 + 과학 × 2/3). sc: [학생, 수학, 과학] */
async function mockA(title: string, date: string, sc: [string, number, number][], cut?: [string, number, number]) {
  const center = (await sql`select id::int as id from org.centers where workspace_id = 'weiz' order by id limit 1`)[0].id;
  const [{ id: aid }] = await sql`insert into assess.assessments (workspace_id, kind, school_year, round, title, date, config)
    values ('weiz', 'mock', 2095, ${(await sql`select count(*)::int + 1 as n from assess.assessments where school_year = 2095`)[0].n}, ${title}, ${date},
            ${sql.json({ conv: { math: "1.2", sci: "2/3" }, areas: { math: ["대수"], sci: ["물리"] } })}) returning id::int as id`;
  const sec: number[] = [];
  for (const [k, key] of ["math", "sci"].entries()) sec.push((await sql`insert into assess.sections (assessment_id, key, name, sort) values (${aid}, ${key}, ${key === "math" ? "수학" : "과학"}, ${k}) returning id::int as id`)[0].id);
  const im = (await sql`insert into assess.items (assessment_id, section_id, no, area, max, sort) values (${aid}, ${sec[0]}, '1', '대수', 100, 0) returning id::int as id`)[0].id;
  const is = (await sql`insert into assess.items (assessment_id, section_id, no, area, max, sort) values (${aid}, ${sec[1]}, '1', '물리', 120, 1) returning id::int as id`)[0].id;
  for (const [s, m, c] of sc) {
    const [{ id: tid }] = await sql`insert into assess.attempts (assessment_id, center_id, student_id) values (${aid}, ${center}, ${s}) returning id::int as id`;
    await sql`insert into assess.item_scores (attempt_id, item_id, score, updated_by) values (${tid}, ${im}, ${m}, ''), (${tid}, ${is}, ${c}, '')`;
  }
  if (cut) await sql`insert into assess.cutoffs (assessment_id, name, math, sci, sort) values (${aid}, ${cut[0]}, ${cut[1]}, ${cut[2]}, 0)`;
  return aid as number;
}
const near = (a: number, b: number, m: string) => ok(Math.abs(a - b) < 1e-9, `${m}: ${a} ≠ ${b}`);

Deno.test({ name: "리포트 기간: 이어지지 않는 기간(1·3회) · 11월 진단(학기에 잇지 않은 모의 — 반 평균은 본 학생만 · 한 회 빠지면 합계 '-' · 빠진 회 알림) 손 계산 · 저장 권한 · 값 검사", ...opts, fn: async () => {
  for (const n of ["다", "라"]) {
    const s = ok200(await W("owner", "studentSave", { name: `가상보고${n}` }));
    ok200(await W("owner", "rosterAdd", { course_id: I.c, student_ids: [s.id] }));
    ok200(await W("owner", "rosterSave", { course_id: I.c, student_id: s.id, field: "class_id", value: I.P }));
    I[n] = s.id;
  }
  await sql`update class.enrollments set hope1 = '서울과학고' where course_id = ${I.c} and student_id = ${I.가}`;
  // 학기 회차 1~4(가 · 다 · 라 — 다는 2회를 안 봄)
  const tm: number[] = [];
  const S4: [number, number][][] = [[[50, 60], [40, 30], [70, 90]], [[60, 60], [0, 0], [80, 60]], [[70, 90], [50, 30], [60, 60]], [[90, 120], [30, 30], [80, 90]]];
  for (const [i, d] of ["2026-09-12", "2026-09-26", "2026-10-10", "2026-10-24"].entries()) {
    const sc = ([I.가, I.다, I.라] as string[]).map((s, j) => [s, ...S4[i][j]] as [string, number, number]).filter((x) => !(i === 1 && x[0] === I.다));
    const aid = await mockA(`가상 학기 모의 ${i + 1}회`, d, sc);
    await sql`insert into class.term_mocks (term_id, no, assessment_id) values (${I.t}, ${i + 1}, ${aid})`;
    tm.push(aid);
  }
  // 11월 진단 시험 둘(모의 종합 반영을 꺼 학기 평가에 안 듦 — 켜 두면 학년도 · 기간 · 점수로 저절로 듦, 0064). 1차에만 커트라인 줄(서울 · 경기 · KSA = 수학 80 + 과학 50 = 130)
  const n1 = await mockA("가상 11월 1차", "2026-11-07", [[I.가, 80, 90], [I.다, 50, 45], [I.라, 70, 120]], ["서울, 경기, KSA", 80, 50]);
  const n2 = await mockA("가상 11월 2차", "2026-11-21", [[I.가, 90, 120], [I.라, 60, 90]]);
  await sql`update assess.assessments set in_mock_total = false where id in (${n1}, ${n2})`;
  const comp = (m: number, s: number) => m * 1.2 + s * 2 / 3;

  let v = ok200(await W("nv", "reportPeriods", { term_id: I.t }));
  eq([v.saved, v.periods.map((p: J) => [p.no, p.name, p.rounds])], [false, [[1, "1차", [1, 2, 3]]]], "저장본 없음 = 3회씩(4회째는 아직 기간 없음)");
  eq(v.choices.map((x: J) => x.title).filter((t: string) => t.startsWith("가상 11월")), ["가상 11월 1차", "가상 11월 2차"], "11월 후보 = 학기에 잇지 않은 모의(늦은 것 먼저)");
  ok(!v.choices.some((x: J) => tm.includes(x.id)), "학기 회차는 후보가 아님");
  // 걸리는 수(리포트 기간 저장 전 묻기, 12-23): 기록 있는 학생 수 = 주간 기록 · 복습 점수의 학생 · 쓴 총평 · 실행 계획 수
  const [uw] = await sql`select count(distinct x.sid)::int as n from (select r.student_id as sid from class.records r join class.sessions ss on ss.id = r.session_id where ss.term_id = ${I.t} union all select student_id from class.review_scores where term_id = ${I.t}) x`;
  const [ww] = await sql`select ((select count(*) from class.reports where term_id = ${I.t}) + (select count(*) from class.report_plans where term_id = ${I.t}))::int as n`;
  eq(v.used, { students: uw.n, written: ww.n }, "걸리는 수");
  const P = [{ no: 0, name: "11월 진단", ids: [n1, n2] }, { no: 1, name: "가을 1차", ids: [tm[0], tm[2]] }, { no: 2, name: "가을 2차", ids: [tm[3]] }];
  eq((await W("ne", "reportPeriodSave", { term_id: I.t, from: [], periods: P })).status, 403, "editor 는 못 바꿈");
  eq((await W("owner", "reportPeriodSave", { term_id: I.t, from: [], periods: [{ no: 0, name: "11월", ids: [tm[0]] }] })).status, 400, "11월에 학기 회차");
  eq((await W("owner", "reportPeriodSave", { term_id: I.t, from: [], periods: [{ no: 1, name: "x", ids: [n1] }] })).status, 400, "n차에 학기 밖 시험");
  eq((await W("owner", "reportPeriodSave", { term_id: I.t, from: [], periods: [{ no: 1, name: "x", ids: [tm[0]] }, { no: 2, name: "y", ids: [tm[0]] }] })).status, 400, "한 시험 두 기간");
  eq((await W("owner", "reportPeriodSave", { term_id: I.t, from: [], periods: [{ no: 1, name: "", ids: [tm[0]] }] })).status, 400, "빈 이름");
  eq((await W("owner", "reportPeriodSave", { term_id: I.t, from: [], periods: [{ no: 1, name: "x", ids: [] }] })).status, 400, "빈 기간");
  v = ok200(await W("owner", "reportPeriodSave", { term_id: I.t, from: [], periods: P }));
  eq([v.saved, v.periods.map((p: J) => [p.no, p.name, p.rounds, p.ver])], [true, [[0, "11월 진단", [], 1], [1, "가을 1차", [1, 3], 1], [2, "가을 2차", [4], 1]]]);
  eq(ok200(await W("owner", "reportPeriodSave", { term_id: I.t, from: [], periods: P })).conflict, true, "낡은 from 은 충돌");

  // 다) 이어지지 않는 기간: 가을 1차 = 1 · 3회
  const r1 = ok200(await W("nv", "reportData", { term_id: I.t, class_id: I.P, k: 1 }));
  eq([r1.k, r1.wins.map((x: J) => x.k), r1.periods.length], [1, [1, 2], 3]);
  const g = r1.reports.find((x: J) => x.student_id === I.가);
  const c1 = (i: number) => [0, 1, 2].map((j) => comp(...S4[i][j])), avg = (a: number[]) => a.reduce((p, q) => p + q, 0) / a.length;
  near(g.kpi[0].v, avg([comp(...S4[0][0]), comp(...S4[2][0])]), "가: 1 · 3회 평균");
  near(g.kpi[0].c, avg([avg(c1(0)), avg(c1(2))]), "반 평균: 1 · 3회 반 평균의 평균");
  eq(g.mock.map((m: J) => m.round), [1, 3], "성적표는 1 · 3회만");
  ok(g.summary.auto.includes("리포트 가을 1차 기간(모의고사 1·3회)"), g.summary.auto);
  ok(g.chartNote.startsWith("1·3회 모의고사 환산 총점은 "), g.chartNote);
  const r2 = ok200(await W("nv", "reportData", { term_id: I.t, class_id: I.P, k: 2 }));
  eq(r2.reports.find((x: J) => x.student_id === I.가).mock.map((m: J) => m.round), [4]);

  // 11월 진단(k 0)
  const nv = ok200(await W("nv", "reportData", { term_id: I.t, class_id: I.P, k: 0 }));
  eq([nv.nov, nv.k, nv.names, nv.title, nv.noCut], [true, 0, { 1: "11월 1차", 2: "11월 2차" }, "11월 1·2차", false]);
  const C1 = [comp(80, 90), comp(50, 45), comp(70, 120)], C2 = [comp(90, 120), comp(60, 90)];
  near(nv.st.round[1].comp, avg(C1), "1차 반 평균 = 본 세 명");
  near(nv.st.round[2].comp, avg(C2), "2차 반 평균 = 본 두 명(다는 빠짐)");
  const ga = nv.reports.find((x: J) => x.student_id === I.가), da = nv.reports.find((x: J) => x.student_id === I.다);
  near(ga.kpi[0].v, avg([C1[0], C2[0]]), "가 평균");
  near(ga.kpi[0].c, avg([avg(C1), avg(C2)]), "가 반 평균");
  near(ga.kpi[3].v, C1[0] + C2[0], "가 합계");
  near(ga.kpi[3].c, avg(C1) + avg(C2), "합계 반 평균 = 회 반 평균의 합");
  eq([ga.kpi[3].l, ga.miss, ga.missNote], ["1·2차 합계 (400)", [], ""]);
  near(ga.kpi[1].v, (80 + 90) / 2, "가 수학(100)");
  near(ga.kpi[2].v, (90 / 120 * 100 + 100) / 2, "가 과학(100 환산)");
  eq([da.kpi[3].v, da.miss], [null, ["11월 2차"]], "다: 한 회 빠지면 합계 '-'");
  near(da.kpi[0].v, C1[1], "다: 본 회만 평균");
  near(da.kpi[0].c, avg(C1), "다: 본 회의 반 평균만");
  ok(da.missNote.includes("11월 2차"), da.missNote);
  const sg = ga.adm[0];
  eq([sg.gname, sg.cut, sg.pv], ["서울과학고", 130, "안전"], "커트라인은 1차 줄만(2차는 없음)");
  near(sg.stu, C1[0], "안전선 비교는 커트라인 있는 회만");
  eq(ga.mock.map((m: J) => [m.round, m.date]), [[1, "2026-11-07"], [2, "2026-11-21"]]);
  eq(ga.grp.map((x: J) => [x.name, x.cut, x.pv, x.hope]), [["서울, 경기, KSA", 130, "안전", [1]]], "지원 가능 표 = 커트라인 줄(그룹) 하나씩 · 1지망이 든 줄");
  near(ga.grp[0].stu, C1[0], "그룹 학생 평균 = 그 줄이 있는 회만");
  eq(ga.rec, { gname: "서울, 경기, KSA", pv: "안전" });
  ok(ga.summary.auto.startsWith("가상보고가 학생은 새학기 전 11월 1·2차 모의고사에서 모의고사 종합 평균 "), ga.summary.auto);
  ok(ga.good.some((t: string) => t.includes("11월 1차") && t.includes("11월 2차")), "흐름 글은 회차 이름으로");
  eq(nv.students.map((s: J) => s.has), [true, true, true]);

  // 틀128: 커트라인 줄이 아예 없음 / 줄은 있는데 이름이 영재학교와 안 이어짐 — 둘을 가를 수 있게 보낸다
  const cutOf = async (): Promise<J[]> => { const z = ok200(await W("nv", "reportData", { term_id: I.t, class_id: I.P, k: 0 })), y = z.reports.find((x: J) => x.student_id === I.가); return [z.noCut, Object.keys(z.cut), Object.values(z.cut[1] ?? {}).some((c) => c != null), y.grp.map((x: J) => [x.name, x.cut])]; };
  await sql`update assess.cutoffs set name = '가상이름' where assessment_id = ${n1}`;
  eq(await cutOf(), [false, ["1"], false, [["가상이름", 130]]], "줄은 있으나 이어지는 학교 없음");
  await sql`update assess.cutoffs set name = '서울, 경기, KSA', math = null, sci = null, total = null where assessment_id = ${n1}`;
  eq((await cutOf())[0], true, "줄은 있어도 값이 비면 커트라인 없음");
  await sql`update assess.cutoffs set math = 80, sci = 50 where assessment_id = ${n1}`;
  // 11월 진단도 안전 = 총점과 수학 환산을 함께(원장님 답 01-03): 줄의 합 130 은 그대로, 수학 몫만 100 으로. 가학생 수학 환산 96
  await sql`update assess.cutoffs set math = 100, sci = 30 where assessment_id = ${n1}`;
  const gs = ok200(await W("nv", "reportData", { term_id: I.t, class_id: I.P, k: 0 })).reports.find((x: J) => x.student_id === I.가);
  eq([gs.grp.map((x: J) => [x.cut, x.pv, x.math]), gs.adm[0].pv, gs.rec], [[[130, "근접", { cut: 100, stu: 96, m: -4 }]], "근접", { gname: "서울, 경기, KSA", pv: "근접" }], "총점은 넘고 수학만 모자람");
  await sql`update assess.cutoffs set math = 80, sci = 50 where assessment_id = ${n1}`;
  const [keep] = await sql`update assess.cutoffs set assessment_id = ${tm[3]} where assessment_id = ${n1} returning id`;
  eq(await cutOf(), [true, [], false, []], "커트라인 줄이 아예 없음");
  await sql`update assess.cutoffs set assessment_id = ${n1} where id = ${keep.id}`;

  // 11월 총평 저장(k 0) · 기간을 바꿔도 손으로 고친 총평은 그대로
  ok200(await W("ne", "reportTextSave", { term_id: I.t, student_id: I.가, k: 0, body: "가상 11월 총평" }));
  v = ok200(await W("owner", "reportPeriodSave", { term_id: I.t, from: v.periods.map((p: J) => ({ no: p.no, ver: p.ver })), periods: [P[0], { no: 1, name: "가을 1차", ids: [tm[0], tm[1], tm[2]] }] }));
  eq(v.periods.map((p: J) => [p.no, p.rounds, p.ver]), [[0, [], 1], [1, [1, 2, 3], 2]], "바꾼 줄만 ver +1 · 지운 기간 2");
  eq(ok200(await W("nv", "reportData", { term_id: I.t, class_id: I.P, k: 0 })).reports.find((x: J) => x.student_id === I.가).summary, { text: "가상 11월 총평", auto: ga.summary.auto, saved: true });
  // 빈 목록 = 3회씩으로 돌아감
  v = ok200(await W("owner", "reportPeriodSave", { term_id: I.t, from: v.periods.map((p: J) => ({ no: p.no, ver: p.ver })), periods: [] }));
  eq(v.saved, false);
  I.periodP = P;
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
  await race(["classLinkSave"], cellRace("classLinkSave", () => sql`delete from core.settings where key = 'class_links:weiz'`,
    (v) => ({ link: "chat", value: `https://chat.example.test/${encodeURIComponent(v)}`, from: "" }),
    async () => (await sql`select count(*)::int as n from core.settings where key = 'class_links:weiz'`)[0].n));
  await race(["guideTextSave"], cellRace("guideTextSave", () => sql`delete from class.guide_texts where course_id = ${I.c}`,
    (v) => ({ course_id: I.c, term_id: I.t, value: v, from: "" }),
    async () => (await sql`select count(*)::int as n from class.guide_texts where course_id = ${I.c}`)[0].n));
  await race(["sendSave"], cellRace("sendSave", () => sql`delete from class.sends where term_id = ${I.t} and student_id = ${I.나}`,
    (v) => ({ term_id: I.t, student_id: I.나, kind: "letter", field: "note", value: v, from: "" }),
    async () => (await sql`select count(*)::int as n from class.sends where term_id = ${I.t} and student_id = ${I.나}`)[0].n));
  // ne 는 P반만 맡은 강사라 P반 학생(가)으로 겨룬다(남의 반은 403 — class_screen_test)
  await asReport(sql, I.t, [1], () => race(["reportPlanSave"], { rounds: 6, ok: 2,
    setup: () => sql`delete from class.report_plans where term_id = ${I.t} and student_id = ${I.가}`,
    calls: [() => W("ne", "reportPlanSave", { term_id: I.t, student_id: I.가, k: 1, line: 2, field: "goal", value: "가상 하나", from: "" }),
      () => W("owner", "reportPlanSave", { term_id: I.t, student_id: I.가, k: 1, line: 2, field: "goal", value: "가상 둘", from: "" })],
    check: async (rs: J[]) => {
      eq(rs.filter((r) => r.json.conflict === true).length, 1, "하나는 충돌");
      eq((await sql`select count(*)::int as n from class.report_plans where term_id = ${I.t} and student_id = ${I.가}`)[0].n, 1, "줄은 하나");
    } }));
  // 리포트 기간: 같은 앞 상태(from)로 둘이 다른 기간을 저장하면 하나만 들어가고 다른 하나는 충돌
  await race(["reportPeriodSave"], { rounds: 6, ok: 2,
    setup: () => sql`delete from class.report_periods where term_id = ${I.t}`,
    calls: [() => W("owner", "reportPeriodSave", { term_id: I.t, from: [], periods: [I.periodP[1]] }),
      () => W("owner", "reportPeriodSave", { term_id: I.t, from: [], periods: [I.periodP[0], I.periodP[2]] })],
    check: async (rs: J[]) => {
      eq(rs.filter((r) => r.json.conflict === true).length, 1, "하나는 충돌");
      const n = (await sql`select count(*)::int as n from class.report_periods where term_id = ${I.t}`)[0].n;
      ok(n === 1 || n === 2, String(n));
      eq(n, rs.find((r) => !r.json.conflict)!.json.periods.length, "이긴 쪽 기간만");
    } });
}});

// 권한 훑기(총괄 지시 12-21): 수업(class) · 실전특강 성적(scores_weekly) 영역의 모든 요청을 한 단계 낮은 계정으로 불러 서버가 403 으로 막는지.
//   권한 검사는 요청 본문을 읽기 전(lib/registry.ts inTx)이라 빈 본문으로 부르고, 막히므로 아무것도 쓰지 않는다.
//   수업 영역은 센터를 쓰지 않으므로(core.areas uses_centers = false) '한 센터 계정' 범위는 없다 — 담당 강사 범위(not_mine)는 각 시험에서 본다.
Deno.test({ name: "권한 훑기: 수업 · 성적 영역 모든 요청 — 권한 없음 · 열람 · 입력 계정이 한 단계 위 요청을 부르면 403(forbidden)", ...opts, fn: async () => {
  const mods = await Promise.all(["class/setup", "class/timetable", "class/plan", "class/plan_grid", "class/tt_view", "class/roster", "class/moves", "class/board", "class/next",
    "class/board_notes", "class/syllabus", "class/report_more", "weekly/actions", "weekly/dashboard", "weekly/focus", "weekly/report", "weekly/exam", "weekly/review", "weekly/week"]
    .map((m) => import(`../../supabase/functions/api/areas/${m}.ts`)));
  const { actionNames } = await import("../../supabase/functions/api/handler.ts");
  const lv: Record<string, number> = { viewer: 1, editor: 2, admin: 3 };
  const acts = (mods.flatMap((m) => m.default) as { name: string; who: J }[]).filter((a) => typeof a.who === "object")
    .map((a) => ({ name: a.name, areas: ([] as string[]).concat(a.who.area), need: lv[a.who.need] as number }));
  ok(acts.length > 60, `요청 수 ${acts.length}`);
  for (const a of acts) { ok(actionNames().includes(a.name), `${a.name} 이 서버에 등록됨`); ok(a.areas.every((x) => x === "class" || x === "scores_weekly"), `${a.name} 영역 ${a.areas}`); }
  // 이름이 쓰기(저장·지우기·넣기·옮기기 등)인데 열람 권한으로 열린 요청이 없어야 한다
  eq(acts.filter((a) => a.need === 1 && /Save|Delete|Add|Paste|Apply|Undo|Move|Pause|Check|Answer|Order|Usage|Setup|Place|Cell|Backup|From/.test(a.name)).map((a) => a.name), []);
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly')`;
  const acc: [string, number, J[]][] = [["nn", 0, [{ workspace_id: "weiz", area: "students", role: "admin" }]], ["nv", 1, []], ["ne", 2, []]];
  for (const [u, , other] of acc) {
    const r = u === "nn" ? 0 : lv[u === "nv" ? "viewer" : "editor"];
    const role = Object.keys(lv).find((k) => lv[k] === r);
    if (u === "nn") await login(`${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, name: `가상${u}`, status: "approved",
      memberships: role ? [{ workspace_id: "weiz", area: "class", role }, { workspace_id: "weiz", area: "scores_weekly", role }] : other }));
    T[u] = await login(`${u}@test.kr`);
  }
  // 대조: 자기 권한 안의 요청은 403 이 아니다(영역이 열려 있어 아래 403 이 '권한' 때문임을 보임)
  eq((await W("nv", "classMeta")).status, 200, "열람 계정 classMeta");
  eq((await W("nv", "rulesGet", { course_id: I.c })).status === 403, false, "열람 계정 rulesGet");
  const leak: string[] = [];
  let n = 0;
  for (const [u, have] of acc) for (const a of acts) {
    if (a.need <= have) continue;
    n++;
    const r = await W(u, a.name, {});
    if (r.status !== 403 || r.json.code !== "forbidden") leak.push(`${u}→${a.name} ${r.status} ${r.json.code ?? ""}`);
  }
  eq(leak, [], "한 단계 낮은 계정이 부른 요청은 모두 403 forbidden");
  ok(n > 100, `부른 수 ${n}`);
}});

Deno.test({ name: "주차 같이 생김(총괄 결정 12-21): 주차 일괄 생성 · 회차 하나 더하기가 같은 이름 진도 주차를 만듦 · 두 번 눌러도 하나 · 있던 진도 주차는 그대로 · 시간표를 지워도 진도 주차 · 진도 · 주간 기록은 남음", ...opts, fn: async () => {
  ok200(await W("owner", "classSetup", { kind: "term", course_id: I.c, name: "가상 주차학기", starts_on: "2026-11-01", ends_on: "2026-12-31" }));
  const t = ok200(await W("owner", "classMeta")).terms.find((x: J) => x.course_id === I.c && x.name === "가상 주차학기").id;
  const weeks = async () => (await sql`select id::int as id, category, no, label from class.weeks where term_id = ${t} order by category, no`) as unknown as J[];
  const ses = async () => (await sql`select id::int as id, week_label, week_id::int as week_id from class.sessions where term_id = ${t} order by on_date, id`) as unknown as J[];
  const wk = async (label: string) => (await weeks()).find((w) => w.category === "수학" && w.label === label);
  // 있던 진도 주차 '2주차'(번호 5) — 일괄 생성이 건드리지 않아야 함
  ok200(await W("ne", "weekSave", { term_id: t, category: "수학", no: 5, label: "2주차" }));
  const w2 = await wk("2주차");
  ok200(await W("ne", "slotSave", { term_id: t, weekday: 6, start_t: "10:00", end_t: "12:00", cells: [{ class_id: I.P, subject_id: I.alg }] }));
  eq((await weeks()).length, 1, "요일 틀만으로는 주차가 생기지 않음");
  // 일괄 생성 '1주차'(2026-11-07 토): 진도 '1주차'가 생기고 새 회차가 붙음. 번호 = 이름의 숫자 차례(week_no.ts) — 있던 '2주차'(5) 자리 5, '2주차'는 6으로 밀림
  const r1 = ok200(await W("ne", "sessionsFromSlots", { term_id: t, week_label: "1주차", dates: { 6: "2026-11-07" } }));
  eq(r1.created, 1);
  const w1 = await wk("1주차");
  ok(w1, "같은 이름 진도 주차가 생김");
  eq([w1!.category, w1!.no], ["수학", 5]);
  eq(r1.weeks.filter((w: J) => w.label === "1주차").length, 1, "응답 학기 자료에도 바로 나옴");
  eq((await ses()).map((s) => [s.week_label, s.week_id]), [["1주차", w1!.id]]);
  // 두 번 눌러도 하나(회차도 주차도)
  const r2 = ok200(await W("ne", "sessionsFromSlots", { term_id: t, week_label: "1주차", dates: { 6: "2026-11-07" } }));
  eq([r2.created, r2.existed], [0, 1]);
  eq((await weeks()).filter((w) => w.label === "1주차").length, 1, "두 번 눌러도 진도 주차 하나");
  // 이미 있는 진도 주차 이름으로 일괄 생성: 새로 만들지 않고 번호·이름 그대로, 회차는 그 주차에 붙음
  ok200(await W("ne", "sessionsFromSlots", { term_id: t, week_label: "2주차", dates: { 6: "2026-11-14" } }));
  eq(await wk("2주차"), { ...w2!, no: 6 }, "있던 진도 주차는 이름 · id 그대로(번호만 '1주차' 뒤 6)");
  eq((await weeks()).length, 2);
  // 회차 하나를 손으로 더함(날짜별 회차 [+ 회차]) — '3주차'가 진도에 없으면 같이 생김. 과학 줄은 만들지 않음(학기 주차 = 수학 줄)
  const r3 = ok200(await W("ne", "sessionSave", { term_id: t, on_date: "2026-11-21", start_t: "10:00", end_t: "12:00", week_label: "3주차", cells: [{ class_id: I.P, subject_id: I.alg }] }));
  const w3 = await wk("3주차");
  ok(w3, "회차 하나 더하기도 진도 주차를 만듦");
  eq(w3!.no, 7);
  eq((await weeks()).filter((w) => w.category === "과학").length, 0);
  const s3 = r3.sessions.find((s: J) => s.on_date === "2026-11-21");
  eq((await ses()).find((s) => s.id === s3.id)!.week_id, w3!.id);
  // 빈 주차 이름은 진도 주차를 만들지 않음
  ok200(await W("ne", "sessionSave", { term_id: t, on_date: "2026-11-28", start_t: "10:00", end_t: "12:00", week_label: "", cells: [] }));
  eq((await weeks()).length, 3);
  // 바뀐 내역: 진도 주차 '더함' 줄이 남음(일괄 생성 · 회차 저장이 만든 것도)
  eq((await sql`select count(*)::int as n from class.change_log where term_id = ${t} and target = 'week' and kind = 'add'`)[0].n, 3, "weekSave 하나 + 같이 생긴 둘");
  // 진도 칸 · 주간 기록을 넣고 시간표를 지움 → 진도 주차 · 진도 · 기록은 남음
  ok200(await W("ne", "currSave", { week_id: w1!.id, subject_id: I.alg, class_id: I.P, content: "가상 진도", important: false, ver: 0 }));
  const s1 = (await ses()).find((s) => s.week_label === "1주차")!;
  ok200(await W("owner", "recordSave", { session_id: s1.id, class_id: I.P, student_id: I.가, field: "test", value: 70 }));
  eq((await W("ne", "sessionDelete", { term_id: t, id: s1.id })).status, 400, "기록이 있는 회차는 못 지움(그대로)");
  ok200(await W("ne", "sessionDelete", { term_id: t, id: s3.id }));
  const slot = ok200(await W("ne", "classTerm", { term_id: t })).slots[0];
  ok200(await W("ne", "slotDelete", { term_id: t, id: slot.id }));
  eq((await weeks()).map((w) => w.label), ["1주차", "2주차", "3주차"], "회차 · 요일 틀을 지워도 진도 주차는 남음(번호 = 이름 차례)");
  eq((await sql`select content from class.curriculum where week_id = ${w1!.id}`)[0].content, "가상 진도");
  eq((await sql`select count(*)::int as n from class.records where session_id = ${s1.id}`)[0].n, 1, "주간 기록 남음");
}});

Deno.test({ name: "과학 진도 주차(총괄 결정 12-22): 요일 틀에 과학 과목이 있으면 주차 일괄 생성이 과학 진도 주차도 같은 이름으로 · 있는 것은 그대로 · 과학이 없으면 수학만 · 과학 주차는 회차에 안 붙음", ...opts, fn: async () => {
  const mk = async (name: string, starts: string) => {
    ok200(await W("owner", "classSetup", { kind: "term", course_id: I.c, name, starts_on: starts, ends_on: "2028-12-31" }));
    return ok200(await W("owner", "classMeta")).terms.find((x: J) => x.course_id === I.c && x.name === name).id as number;
  };
  const weeks = async (t: number) => ((await sql`select id::int as id, category, no::int as no, label from class.weeks where term_id = ${t} order by category, no`) as unknown as J[]).map((w) => [w.category, w.no, w.label, w.id]);
  // 수학만인 학기: 지금처럼 수학 주차만
  const tm = await mk("가상 수학만학기", "2028-01-01");
  ok200(await W("ne", "slotSave", { term_id: tm, weekday: 6, start_t: "10:00", end_t: "12:00", cells: [{ class_id: I.P, subject_id: I.alg }] }));
  ok200(await W("ne", "sessionsFromSlots", { term_id: tm, week_label: "1주차", dates: { 6: "2028-01-01" } }));
  eq((await weeks(tm)).map((w) => w.slice(0, 3)), [["수학", 1, "1주차"]], "과학 과목이 없으면 수학만");
  // 과학이 든 학기: 있던 과학 '2주차'(번호 9)는 그대로, 1 · 2 · 3주차를 일괄 생성
  const ts = await mk("가상 과학든학기", "2028-03-01");
  ok200(await W("ne", "slotSave", { term_id: ts, weekday: 6, start_t: "10:00", end_t: "12:00", cells: [{ class_id: I.P, subject_id: I.alg }, { class_id: I.Q, subject_id: I.phy }] }));
  ok200(await W("ne", "weekSave", { term_id: ts, category: "과학", no: 9, label: "2주차" }));
  const old = (await weeks(ts)).find((w) => w[0] === "과학" && w[2] === "2주차")!;
  for (const [l, d] of [["1주차", "2028-03-04"], ["2주차", "2028-03-11"], ["3주차", "2028-03-18"]]) ok200(await W("ne", "sessionsFromSlots", { term_id: ts, week_label: l, dates: { 6: d } }));
  // 두 번 눌러도 하나
  ok200(await W("ne", "sessionsFromSlots", { term_id: ts, week_label: "1주차", dates: { 6: "2028-03-04" } }));
  const all = await weeks(ts);
  eq(all.filter((w) => w[0] === "수학").map((w) => w[2]), ["1주차", "2주차", "3주차"]);
  eq(all.filter((w) => w[0] === "과학").map((w) => w[2]), ["1주차", "2주차", "3주차"], "과학 진도 주차도 같은 이름 셋(두 번 눌러도 하나씩)");
  eq(all.find((w) => w[0] === "과학" && w[2] === "2주차")![3], old[3], "있던 과학 주차는 id 그대로(새로 만들지 않음)");
  // 학기 주차(회차 week_id)는 수학 줄
  const math = new Set(all.filter((w) => w[0] === "수학").map((w) => w[3]));
  const ses = (await sql`select week_id::int as week_id from class.sessions where term_id = ${ts}`) as unknown as J[];
  eq(ses.length, 3);
  ok(ses.every((s) => math.has(s.week_id)), "회차는 수학 주차에 붙음");
  // 바뀐 내역: 과학 주차 '더함' 줄(새로 생긴 1 · 3주차 둘 + weekSave 하나)
  eq((await sql`select count(*)::int as n from class.change_log where term_id = ${ts} and target = 'week' and kind = 'add' and after->>'category' = '과학'`)[0].n, 3);
  // 바뀐 내역 읽기: 이름이 같은 주차 둘이 수학 · 과학으로 갈려 읽힘. 이름 바꿈 줄(갈래를 적지 않음)도, 그 주차를 지운 뒤에도 같음
  const wl = async () => (ok200(await W("ne", "classLog", { term_id: ts, screen: "plan", limit: 100 })).rows as J[]).filter((r) => r.target === "week").map((r) => `${r.kind} ${r.label}`);
  eq((await wl()).filter((x) => x.endsWith("1주차")).sort(), ["add 과학 1주차", "add 수학 1주차"]);
  const s3 = all.find((w) => w[0] === "과학" && w[2] === "3주차")!;
  ok200(await W("ne", "weekSave", { term_id: ts, category: "과학", id: s3[3], label: "보강주" }));
  eq((await wl())[0], "edit 과학 3주차", "이름 바꿈");
  ok200(await W("ne", "weekSave", { term_id: ts, category: "과학", id: s3[3], remove: true }));
  eq((await wl()).slice(0, 2), ["delete 과학 보강주", "edit 과학 3주차"], "지운 뒤에도 갈래가 남음");
  ok200(await W("ne", "weekSave", { term_id: ts, category: "과학", label: "3주차" })); // 아래 견줌을 위해 다시 넣음
  // 진도 화면(planGrid 과학)에 그 주차가 바로 보임
  const g = ok200(await W("ne", "classTerm", { term_id: ts }));
  eq(g.weeks.filter((w: J) => w.category === "과학").map((w: J) => w.label), ["1주차", "2주차", "3주차"]);
}});

Deno.test({ name: "주차 번호 = 이름의 숫자 차례(총괄 결정 12-21): 건너 만들어도 이름 차례 · 숫자 없는 이름은 맨 뒤 · 세 길(진도 더하기 둘 · 시간표 저장) 같음 · 번호를 주면 그 번호 · 주간 기록의 '주차에 안 이어진 수업' 수", ...opts, fn: async () => {
  ok200(await W("owner", "classSetup", { kind: "term", course_id: I.c, name: "가상 차례학기", starts_on: "2027-01-01", ends_on: "2027-02-28" }));
  const t = ok200(await W("owner", "classMeta")).terms.find((x: J) => x.course_id === I.c && x.name === "가상 차례학기").id;
  const order = async () => ((await sql`select label from class.weeks where term_id = ${t} and category = '수학' order by no`) as unknown as J[]).map((w) => w.label);
  const nos = async () => ((await sql`select no::int as no from class.weeks where term_id = ${t} and category = '수학' order by no`) as unknown as J[]).map((w) => w.no);
  // 진도 더하기(planGrid 의 weekAdd): '6주차' 먼저, 그다음 '1주차' · '보강'(숫자 없음 — 맨 뒤)
  ok200(await W("ne", "weekAdd", { term_id: t, label: "6주차" }));
  ok200(await W("ne", "weekAdd", { term_id: t, label: "1주차" }));
  ok200(await W("ne", "weekAdd", { term_id: t, label: "보강" }));
  eq(await order(), ["1주차", "6주차", "보강"]);
  // 옛 진도 저장(weekSave, 번호 없음)으로 '3주차' — '1주차' 뒤 '6주차' 앞
  ok200(await W("ne", "weekSave", { term_id: t, category: "수학", label: "3주차" }));
  // 시간표 회차 저장이 같이 만드는 '4주차'(ensureWeek)
  ok200(await W("ne", "sessionSave", { term_id: t, on_date: "2027-01-23", start_t: "10:00", end_t: "12:00", week_label: "4주차", cells: [{ class_id: I.P, subject_id: I.alg }] }));
  eq(await order(), ["1주차", "3주차", "4주차", "6주차", "보강"]);
  eq(await nos(), [1, 2, 3, 4, 5], "밀어도 번호는 겹치거나 비지 않음");
  // 같은 이름을 또 더하면 자리를 만들지 않음(번호 그대로)
  eq((await W("ne", "weekAdd", { term_id: t, label: "3주차" })).status, 400);
  ok200(await W("ne", "weekSave", { term_id: t, category: "수학", label: "3주차" }));
  eq(await nos(), [1, 2, 3, 4, 5]);
  // 번호를 주면 그 번호(옛 화면 그대로)
  ok200(await W("ne", "weekSave", { term_id: t, category: "수학", no: 50, label: "2주차" }));
  eq((await sql`select no::int as no from class.weeks where term_id = ${t} and label = '2주차'`)[0].no, 50);
  // 주간 기록 입력 현황(weekStatus): 주차에 안 이어진 수업 회차 수(휴강 빼고) = no_week
  ok200(await W("ne", "sessionSave", { term_id: t, on_date: "2027-01-30", start_t: "10:00", end_t: "12:00", week_label: "", cells: [{ class_id: I.P, subject_id: I.alg }] }));
  ok200(await W("ne", "sessionSave", { term_id: t, on_date: "2027-01-31", start_t: "10:00", end_t: "12:00", week_label: "", cells: [{ class_id: I.P, subject_id: I.alg }] }));
  ok200(await W("ne", "sessionSave", { term_id: t, on_date: "2027-02-06", kind: "holiday", start_t: "", end_t: "", week_label: "", cells: [] }));
  const st = ok200(await W("owner", "weekStatus", { term_id: t }));
  eq(st.no_week, 2, "이름 빈 수업 2(휴강은 세지 않음)");
  eq(st.weeks.length, 6);
}});

Deno.test({ name: "한 주 두 회차(총괄 결정 12-22): 이번 주는 고른 회차의 기록 · 항목별은 주마다 회차 모두 · 입력 현황은 회차를 모두 셈 · 붙여넣기는 고른 회차 · 평가는 두 회차 모두", ...opts, fn: async () => {
  ok200(await W("owner", "classSetup", { kind: "term", course_id: I.c, name: "가상 두회차학기", starts_on: "2027-03-01", ends_on: "2027-04-30" }));
  const t = ok200(await W("owner", "classMeta")).terms.find((x: J) => x.course_id === I.c && x.name === "가상 두회차학기").id;
  // 1주차 토 · 일 둘 다 P반 대수(가짜 자료), 2주차는 하나
  for (const [d, wl] of [["2027-03-06", "1주차"], ["2027-03-07", "1주차"], ["2027-03-13", "2주차"]]) {
    ok200(await W("ne", "sessionSave", { term_id: t, on_date: d, start_t: "10:00", end_t: "12:00", week_label: wl, cells: [{ class_id: I.P, subject_id: I.alg }] }));
  }
  const ss = (await sql`select id::int as id, on_date::text as d from class.sessions where term_id = ${t} order by on_date`) as unknown as J[];
  const [sat, sun] = [ss[0].id, ss[1].id];
  const w1 = (await sql`select id::int as id from class.weeks where term_id = ${t} and label = '1주차'`)[0].id;
  ok200(await W("owner", "recordSave", { session_id: sat, class_id: I.P, student_id: I.가, field: "beh", value: 1 }));
  ok200(await W("owner", "recordSave", { session_id: sun, class_id: I.P, student_id: I.가, field: "beh", value: 1 }));
  ok200(await W("owner", "recordSave", { session_id: sun, class_id: I.P, student_id: I.가, field: "att", value: "결석" }));
  // 이번 주: 회차를 주지 않으면 첫 회차(토), 주면 그 회차(일). sessions = 둘
  const a1 = ok200(await W("owner", "weekSheet", { term_id: t, class_id: I.P, subject_id: I.alg, week_id: w1 }));
  eq([a1.cell.session_id, a1.sessions.map((x: J) => x.session_id), a1.rows[0].att], [sat, [sat, sun], null]);
  const a2 = ok200(await W("owner", "weekSheet", { term_id: t, class_id: I.P, subject_id: I.alg, week_id: w1, session_id: sun }));
  eq([a2.cell.session_id, a2.on_date, a2.rows[0].att, a2.rows[0].beh], [sun, "2027-03-07", "결석", 1]);
  eq(a2.more_cells.map((x: J) => x.session_id), [sat]);
  // 그 주가 아닌 회차 번호는 첫 회차로
  eq(ok200(await W("owner", "weekSheet", { term_id: t, class_id: I.P, subject_id: I.alg, week_id: w1, session_id: ss[2].id })).cell.session_id, sat);
  // 붙여넣기는 고른 회차(일)로 — 토 칸은 그대로
  ok200(await W("owner", "recordsPaste", { session_id: sun, class_id: I.P, field: "hw", rows: [{ student_id: I.가, value: "B" }] }));
  eq((await sql`select session_id::int as s, hw from class.records where student_id = ${I.가} and session_id = any(${[sat, sun]}::bigint[]) order by session_id`).map((r) => [r.s, r.hw]), [[sat, null], [sun, "B"]]);
  // 항목별: 1주차 칸에 회차 둘(토 1 · 일 1), 2주차는 하나
  const g = ok200(await W("owner", "weekItemGrid", { term_id: t, class_id: I.P, subject_id: I.alg, item: "beh" }));
  eq(g.weeks.map((w: J) => w.sessions.length), [2, 1]);
  const r = g.rows.find((x: J) => x.student.id === I.가);
  eq(r.cells[0].map((c: J) => [c.session_id, c.v, c.member]), [[sat, 1, true], [sun, 1, true]]);
  eq(r.values[0], 1, "옛 칸(첫 회차)은 그대로");
  eq(r.score, 94, "학기 점수: 태도 지적 2회(3점씩)");
  // 입력 현황: 1주차 칸 = 토 · 일 회차마다 센 것을 더함(넣은 학생 = '가' 가 두 회차 모두, 학생 수 = 두 회차의 P반 학생 합)
  const st = ok200(await W("owner", "weekStatus", { term_id: t }));
  const c1 = st.cells.find((x: J) => x.week_id === w1 && x.class_id === I.P);
  eq([c1.sessions, c1.done, c1.total, c1.session_id], [2, 2, a1.fill.total + a2.fill.total, sat]);
  ok(a1.fill.total >= 1 && a2.fill.done === 1);
}});

Deno.test({ name: "모의고사 날짜(termMockDays, 항목 175): 수업 열람 계정도 읽음 · 시행일 → 없으면 회차에 적은 날 · 둘 다 없으면 뺌 · 점수 없음", ...opts, fn: async () => {
  // 과정을 따로 둔다: 같은 과정이면 앞 학기에 본 시험도 이 학기에 들어감(0052 — 1회부터 누적)
  ok200(await W("owner", "classSetup", { kind: "course", name: "가상 모의날과정" }));
  I.mc = ok200(await W("owner", "classMeta")).courses.find((x: J) => x.name === "가상 모의날과정").id;
  ok200(await W("owner", "classSetup", { kind: "term", course_id: I.mc, name: "가상 모의날학기", starts_on: "2027-05-01", ends_on: "2027-06-30" }));
  const t = ok200(await W("owner", "classMeta")).terms.find((x: J) => x.course_id === I.mc && x.name === "가상 모의날학기").id;
  const mk = async (title: string, date: string | null) => (await sql`insert into assess.assessments (workspace_id, kind, school_year, round, title, date, config)
    values ('weiz', 'mock', 2096, ${(await sql`select count(*)::int + 1 as n from assess.assessments where school_year = 2096`)[0].n}, ${title}, ${date}, ${sql.json({})}) returning id::int as id`)[0].id as number;
  const a1 = await mk("가상 모의날 1", "2027-05-08"), a2 = await mk("가상 모의날 2", null), a3 = await mk("가상 모의날 3", null);
  await sql`update class.courses set school_year = 2096 where id = ${I.mc}`;
  ok200(await W("owner", "termMockSave", { term_id: t, assessment_id: a2, on_date: "2027-05-22" }));
  // 날짜 없는 이음은 저장이 막으므로(시험 날짜를 넣으세요) DB 에 바로 — 옛 자료 꼴
  await sql`insert into class.term_mocks (term_id, no, assessment_id) values (${t}, 3, ${a3})`;
  const d = ok200(await W("nv", "termMockDays", { term_id: t }));
  eq(d.days.map(({ id: _i, ver: _v, ...x }: J) => x), [{ assessment_id: a1, no: 1, date: "2027-05-08" }, { assessment_id: a2, no: 2, date: "2027-05-22" }], "아직 아무도 점수가 없는 시험도 보임");
  eq(Object.keys(d).sort(), ["days", "ok"], "점수 칸 없음");
}});

Deno.test({ name: "해설 날(0045 review_on): 손으로 정함 · 안 보내면 그대로 · 비우면 지움 · 모의고사 날보다 앞이면 거절 · 다른 모의고사로 바꾸기는 거절 · 관리 권한만", ...opts, fn: async () => {
  ok200(await W("owner", "classSetup", { kind: "course", name: "가상 해설날과정" }));
  I.hc = ok200(await W("owner", "classMeta")).courses.find((x: J) => x.name === "가상 해설날과정").id;
  ok200(await W("owner", "classSetup", { kind: "term", course_id: I.hc, name: "가상 해설날학기", starts_on: "2027-07-01", ends_on: "2027-08-31" }));
  const t = ok200(await W("owner", "classMeta")).terms.find((x: J) => x.course_id === I.hc && x.name === "가상 해설날학기").id;
  const mk = async (round: number, date: string) => (await sql`insert into assess.assessments (workspace_id, kind, school_year, round, title, date, config)
    values ('weiz', 'mock', 2089, ${round}, ${`가상 해설날 ${round}`}, ${date}, ${sql.json({})}) returning id::int as id`)[0].id as number;
  const a1 = await mk(1, "2027-07-10"), a2 = await mk(2, "2027-07-24");
  await sql`update class.courses set school_year = 2089 where id = ${I.hc}`;
  const raw = async () => ok200(await W("nv", "termMockDays", { term_id: t })).days as J[], days = async () => (await raw()).filter((x) => x.no === 1).map(({ id: _i, ver: _v, assessment_id: _a, ...x }) => x);
  // 화면과 같게: 시간표가 받은 회차(id · ver · assessment_id)로 고친다 — 아직 점수가 없는 시험의 해설 날도 미리 정할 수 있다
  const save = async (b: J, who = "owner") => { const r = (await raw()).find((x) => x.assessment_id === a1)!; return W(who, "termMockSave", { term_id: t, id: r.id, ver: r.ver, assessment_id: a1, ...b }); };
  eq(await days(), [{ no: 1, date: "2027-07-10" }], "정하지 않은 회는 칸이 없음(다음 수업 날로 셈)");
  ok200(await save({ review_on: "2027-07-31" }));
  eq(await days(), [{ no: 1, date: "2027-07-10", review_on: "2027-07-31" }]);
  ok200(await save({ rank_basis: "all" })); // 설정 화면의 석차 기준 바꾸기는 해설 날을 보내지 않는다
  eq((await days())[0].review_on, "2027-07-31", "안 보내면 그대로");
  const bad = await save({ rank_basis: "all", review_on: "2027-07-09" });
  eq([bad.status, String(bad.json.error).includes("앞일 수 없습니다")], [400, true]);
  eq((await save({ review_on: "2027-08-07" }, "nv")).status, 403, "관리 권한이 아니면 거절");
  eq((await days())[0].review_on, "2027-07-31", "거절한 저장은 바꾸지 않음");
  ok200(await save({ review_on: "" }));
  eq(await days(), [{ no: 1, date: "2027-07-10" }], "비우면 지움");
  ok200(await save({ review_on: "2027-07-31" }));
  eq((await save({ assessment_id: a2 })).status, 400, "다른 모의고사로 바꾸기는 없음");
  eq((await days())[0].review_on, "2027-07-31", "거절하면 그대로");
}});

Deno.test({ name: "학생 넣기: 250명도 모두 들어감 · 한 번에 넣는 수를 넘은 학생은 rest 로 알림(말없이 빠지지 않음) · 넣은 수 added(틀107)", ...opts, fn: async () => {
  ok200(await W("owner", "classSetup", { kind: "course", name: "가상 많은과정" }));
  const c = ok200(await W("owner", "classMeta")).courses.find((x: J) => x.name === "가상 많은과정").id;
  const ids = (await sql`insert into people.students (workspace_id, name, school_name) select 'weiz', '가상많은' || g, '가상중' from generate_series(1, 1005) g returning id::text as id`).map((r) => r.id as string);
  const inDb = async () => Number((await sql`select count(*) as n from class.enrollments where course_id = ${c}`)[0].n);
  const a = ok200(await W("owner", "rosterAdd", { course_id: c, student_ids: ids.slice(0, 250) }));
  eq([await inDb(), a.rows.length, a.added, a.rest], [250, 250, 250, []], "250명 모두");
  const logs = await sql`select detail from core.audit_log where action = '수강생 추가' and detail->>'student_id' = ${ids[0]}`;
  eq(logs.map((r) => r.detail), [{ what: "수강 추가", course_id: c, course: "가상 많은과정", student_id: ids[0], changes: { 과정: ["", "가상 많은과정"] } }], "바뀐 내역은 전처럼 학생마다 한 줄");
  const b = ok200(await W("owner", "rosterAdd", { course_id: c, student_ids: ids }));
  eq([await inDb(), b.added, b.rest], [1000, 750, ids.slice(1000)], "넘은 5명은 rest 로");
  const d = ok200(await W("owner", "rosterAdd", { course_id: c, student_ids: b.rest }));
  eq([await inDb(), d.added, d.rest], [1005, 5, []], "남은 학생을 다시 넣음");
  eq(ok200(await W("owner", "rosterAdd", { course_id: c, student_ids: ids.slice(0, 3) })).added, 0, "이미 든 학생은 세지 않음");
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); jwks.shutdown(); } });
