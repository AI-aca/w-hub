// 실전특강 평가 서버 시험 (로컬 Postgres :5433, db_reset 후)
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { race, watch } from "./race.ts";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";

import { testPort } from "../local/ports.mjs";
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8095);
Deno.env.set("SUPABASE_DB_URL", Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres");
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
const jwks = serveJwks(JWKS_PORT);
const handle = watch((await import("../../supabase/functions/api/handler.ts")).handle);

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
async function call(body: J): Promise<{ status: number; json: J }> {
  const res = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string) => (await call({ action: "login", credential: await googleToken({ email, name: email }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };
const W = (token: string, action: string, b: J = {}) => call({ action, token, ws: "weiz", ...b });
let owner = "", tch = "", onlyClass = "";
const I: J = {};

Deno.test({ name: "준비: 과정·회차 칸·수강생, 선생님 권한(성적·실전특강 입력만)", ...opts, fn: async () => {
  owner = await login("owner@test.kr");
  await login("t@test.kr"); await login("c@test.kr");
  await call({ action: "userSave", token: owner, email: "t@test.kr", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_weekly", role: "editor" }] });
  await call({ action: "userSave", token: owner, email: "c@test.kr", status: "approved", memberships: [{ workspace_id: "weiz", area: "class", role: "editor" }] });
  tch = await login("t@test.kr"); onlyClass = await login("c@test.kr");
  await W(owner, "classSetup", { kind: "course", name: "과정" });
  I.course = (await W(owner, "classMeta")).json.courses[0].id;
  await W(owner, "classSetup", { kind: "term", course_id: I.course, name: "1차" });
  await W(owner, "classSetup", { kind: "subject", course_id: I.course, name: "대수", category: "수학" });
  await W(owner, "classSetup", { kind: "class", course_id: I.course, name: "A반" });
  await W(owner, "classSetup", { kind: "class", course_id: I.course, name: "B반" });
  const m = (await W(owner, "classMeta")).json;
  I.term = m.terms[0].id; I.sub = m.subjects[0].id; I.A = m.classes[0].id; I.B = m.classes[1].id;
  const d = (await W(owner, "sessionSave", { term_id: I.term, on_date: "2026-09-05", start_t: "18:30", end_t: "21:30", cells: [{ class_id: I.A, subject_id: I.sub }, { class_id: I.B, subject_id: I.sub }] })).json;
  I.sess = d.sessions[0];
  for (const n of ["가학생", "나학생"]) {
    const s = (await W(owner, "studentSave", { name: n })).json;
    await W(owner, "rosterAdd", { course_id: I.course, student_ids: [s.id] });
    const r = (await W(owner, "rosterList", { course_id: I.course })).json.rows.find((x: J) => x.student_id === s.id);
    await W(owner, "rosterSave", { course_id: I.course, student_id: s.id, ver: r.ver, class_id: I.A });
    I[n] = s.id;
  }
}});

Deno.test({ name: "권한: 성적 권한만 있어도 시간표는 읽지만 고치지는 못함", ...opts, fn: async () => {
  eq((await W(tch, "classMeta")).status, 200);
  eq((await W(tch, "classTerm", { term_id: I.term })).json.sessions.length, 1);
  eq((await W(tch, "sessionSave", { term_id: I.term, on_date: "2026-09-12" })).status, 403);
  eq((await W(tch, "rosterList", { course_id: I.course })).status, 403, "수강생 명부(연락처 포함)는 수업 권한");
  await login("n@test.kr");
  await call({ action: "userSave", token: owner, email: "n@test.kr", status: "approved", memberships: [{ workspace_id: "weiz", area: "students", role: "viewer" }] });
  eq((await W(await login("n@test.kr"), "classMeta")).status, 403);
}});

Deno.test({ name: "입력표: 칸마다 저장, 값 검사, 붙여넣기, 입력 현황", ...opts, fn: async () => {
  const cell = { session_id: I.sess.id, class_id: I.A };
  let s = (await W(tch, "weeklySheet", cell)).json;
  eq([s.info.subject, s.info.class_name, s.students.length, s.records.length], ["대수", "A반", 2, 0]);
  eq((await W(onlyClass, "recordSave", { ...cell, student_id: I.가학생, field: "att", value: "지각" })).status, 403, "수업 권한만으로는 성적 입력 못 함");
  eq((await W(tch, "recordSave", { ...cell, student_id: I.가학생, field: "att", value: "지각" })).json.ver, 1);
  eq((await W(tch, "recordSave", { ...cell, student_id: I.가학생, field: "hw", value: "B" })).json.ver, 2);
  eq((await W(tch, "recordSave", { ...cell, student_id: I.가학생, field: "test", value: 87.25 })).json.value, 87.3);
  for (const [field, value] of [["test", 101], ["hw", "E"], ["att", "조퇴"], ["beh", -1], ["nt", 1.5]]) {
    eq((await W(tch, "recordSave", { ...cell, student_id: I.가학생, field, value })).status, 400, `${field}=${value}`);
  }
  eq((await W(tch, "recordSave", { ...cell, student_id: I.가학생, field: "mock", value: 50 })).status, 400, "모의 회차가 아니면 모의 점수 거부");
  let st = (await W(tch, "weeklyStatus", { term_id: I.term })).json.rows.sort((a: J, b: J) => a.class_id - b.class_id);
  eq(st.map((r: J) => [r.total, r.filled]), [[2, 1], [0, 0]], "빈 칸(출석 기본값)만 있는 학생은 입력 안 한 것으로");
  // 붙여넣기: 이름으로 / 순서대로, 하나라도 틀리면 전부 취소
  s = (await W(tch, "recordsPaste", { ...cell, field: "test", rows: [{ student_id: I.가학생, value: 70 }, { student_id: I.나학생, value: 80 }] })).json;
  eq(s.records.map((r: J) => r.test).sort(), [70, 80]);
  eq((await W(tch, "recordsPaste", { ...cell, field: "test", rows: [{ student_id: I.가학생, value: 90 }, { student_id: I.나학생, value: 101 }] })).status, 400);
  eq((await W(tch, "weeklySheet", cell)).json.records.map((r: J) => r.test).sort(), [70, 80], "틀린 값이 섞이면 앞의 값도 안 들어감");
  eq((await W(tch, "recordsPaste", { ...cell, field: "book", rows: [{ student_id: I.가학생, value: 1 }] })).status, 400);
  st = (await W(tch, "weeklyStatus", { term_id: I.term })).json.rows.sort((a: J, b: J) => a.class_id - b.class_id);
  eq(st.map((r: J) => [r.total, r.filled]), [[2, 2], [0, 0]]);
}});

Deno.test({ name: "모의 회차·만점, 시간표를 고쳐도 성적은 지켜짐", ...opts, fn: async () => {
  const cell = { session_id: I.sess.id, class_id: I.A };
  const cells = [{ class_id: I.A, subject_id: I.sub, note: "교사 바뀜" }, { class_id: I.B, subject_id: I.sub }];
  const d = (await W(owner, "sessionSave", { term_id: I.term, id: I.sess.id, ver: I.sess.ver, on_date: "2026-09-05", start_t: "18:30", end_t: "21:30", mock: true, cells })).json;
  I.sess = d.sessions[0];
  eq((await W(tch, "weeklySheet", cell)).json.records.length, 2, "칸 내용을 고쳐도 입력된 성적 유지");
  eq((await W(tch, "weeklySheet", cell)).json.info.mock_max, null, "만점 미정");
  eq((await W(tch, "recordSave", { ...cell, student_id: I.나학생, field: "mock", value: 58 })).json.value, 58, "만점 미정이어도 원점수는 넣을 수 있음");
  const mm = { term_id: I.term, session_id: I.sess.id, subject_id: I.sub };
  eq((await W(tch, "mockMaxSave", { ...mm, max_score: 60 })).status, 403, "만점은 관리 권한(원장)만");
  eq((await W(owner, "mockMaxSave", { ...mm, max_score: 50 })).status, 400, "이미 넣은 원점수(58)보다 작은 만점은 거부");
  const list = (await W(owner, "mockMaxSave", { ...mm, max_score: 60 })).json.rows;
  eq(list.map((r: J) => [r.subject, r.max_score]), [["대수", 60]]);
  eq((await W(tch, "mockMaxList", { term_id: I.term })).json.rows.length, 1, "선생님은 보기만");
  eq((await W(owner, "mockMaxSave", { ...mm, subject_id: 999999, max_score: 60 })).status, 400, "그 회차에 없는 과목");
  eq((await W(tch, "recordSave", { ...cell, student_id: I.가학생, field: "mock", value: 61 })).status, 400, "만점 초과");
  eq((await W(tch, "recordSave", { ...cell, student_id: I.가학생, field: "mock", value: 55.5 })).json.value, 55.5);
  eq((await W(tch, "recordsPaste", { ...cell, field: "mock", rows: [{ student_id: I.가학생, value: 61 }] })).status, 400, "붙여넣기도 만점 검사");
  eq((await W(owner, "sessionSave", { term_id: I.term, id: I.sess.id, ver: I.sess.ver, on_date: "2026-09-05", cells: [{ class_id: I.B, subject_id: I.sub }] })).status, 400, "성적 있는 반 칸 비우기 막음");
  eq((await W(owner, "sessionSave", { term_id: I.term, id: I.sess.id, ver: I.sess.ver, on_date: "2026-09-05", kind: "holiday" })).status, 400, "휴강으로 바꾸기 막음");
  eq((await W(owner, "sessionDelete", { term_id: I.term, id: I.sess.id })).status, 400, "성적 있는 회차 삭제 막음");
  eq((await W(tch, "weeklySheet", cell)).json.info.mock_max, 60);
  // 회차 만점을 지우면 과목 기본 만점
  await W(owner, "mockMaxSave", { ...mm, max_score: "" });
  const base = { course_id: I.course, weights: { att: 5, book: 5, beh: 5, act: 5, hw: 10, test: 20, mock: 50 }, hw_scale: { A: 100, B: 60, C: 20, D: 0 }, note_penalty: 2, alert: { drop: 15, gap: 20, rep: 2, days: 7 } };
  eq((await W(owner, "rulesSave", { ...base, mock_default: { [I.sub]: 40 } })).json.rules.mock_default, { [String(I.sub)]: 40 });
  eq((await W(tch, "weeklySheet", cell)).json.info.mock_max, 40);
  eq((await W(owner, "rulesSave", { ...base, mock_default: { 999999: 40 } })).status, 400, "다른 과정 과목");
}});

Deno.test({ name: "평가 규칙: 기본값, 관리 권한만 저장", ...opts, fn: async () => {
  eq((await W(tch, "rulesGet", { course_id: I.course })).json.rules.weights.mock, 50);
  const body = { course_id: I.course, weights: { att: 5, book: 5, beh: 5, act: 5, hw: 10, test: 30, mock: 40 }, hw_scale: { A: 100, B: 70, C: 30, D: 0 }, note_penalty: 2, alert: { drop: 15, gap: 20, rep: 2, days: 7 } };
  eq((await W(tch, "rulesSave", body)).status, 403);
  eq((await W(owner, "rulesSave", body)).json.rules.weights.test, 30);
  eq((await W(tch, "rulesGet", { course_id: I.course })).json.rules.mock_default, {}, "기본 만점 안 보내면 비움");
  eq((await W(owner, "rulesSave", { ...body, weights: { ...body.weights, test: -1 } })).status, 400);
  // 항목 가중치 합은 100(기록표 과목종합은 곱해 더할 뿐 나누지 않음 — 총괄 결정). 까닭 글에 지금 합
  for (const [w, sum] of [[{ ...body.weights, test: 35 }, 105], [{ ...body.weights, test: 29.5 }, 99.5], [{ att: 0, book: 0, beh: 0, act: 0, hw: 0, test: 0, mock: 0 }, 0]] as [J, number][]) {
    const r = await W(owner, "rulesSave", { ...body, weights: w });
    eq([r.status, r.json.code], [400, "weights_sum"], JSON.stringify(w));
    ok(String(r.json.error).includes(`지금 ${sum}`), r.json.error);
  }
  eq((await W(tch, "rulesGet", { course_id: I.course })).json.rules.weights.test, 30, "거절된 저장은 아무것도 바꾸지 않음");
  eq((await W(owner, "rulesSave", { ...body, weights: { ...body.weights, test: 20.5, mock: 49.5 } })).json.rules.weights.mock, 49.5, "소수도 합 100 이면 저장");
  // 이미 저장된 합 100 이 아닌 비율(이 규칙 전에 저장된 과정)은 그대로 두면 다른 기준을 고칠 수 있고, 계산은 지금처럼 합으로 나눔
  const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 1, onnotice: () => {} });
  await sql`update class.rules set weights = '{"att":5,"book":5,"beh":5,"act":5,"hw":10,"test":30,"mock":50}'::jsonb where course_id = ${I.course}`;
  await sql.end();
  const old = { att: 5, book: 5, beh: 5, act: 5, hw: 10, test: 30, mock: 50 };
  eq((await W(owner, "rulesSave", { ...body, weights: old, alert: { drop: 16, gap: 20, rep: 2, days: 7 } })).json.rules.alert.drop, 16, "저장된 비율 그대로(합 110) + 경보만 고침");
  eq((await W(owner, "rulesSave", { ...body, weights: { ...old, test: 31 } })).json.code, "weights_sum", "저장된 합 110 비율을 다른 110 이 아닌 값으로 바꾸면 거절");
  eq((await W(owner, "rulesSave", { ...body, weights: { ...old, test: 30, mock: 50 } })).status, 200);
  eq((await W(owner, "rulesSave", body)).status, 200); // 뒤 시험이 쓰는 기준(합 100)으로 돌림
}});

Deno.test({ name: "평가 대시보드: 반 계산, 권한", ...opts, fn: async () => {
  const d = (await W(tch, "evalClass", { term_id: I.term, class_id: I.A })).json;
  eq(d.rows.length, 2);
  const ga = d.rows.find((r: J) => r.student_id === I.가학생);
  eq([ga.rank > 0, ga.final != null, Object.keys(ga.sub)], [true, true, [String(I.sub)]]);
  eq(d.cat_weights, { 수학: 60, 과학: 40 });
  eq((await W(onlyClass, "evalClass", { term_id: I.term, class_id: I.A })).status, 403, "수업 권한만으로는 평가 못 봄");
  eq((await W(tch, "evalClass", { term_id: I.term, class_id: 999999 })).status, 400);
}});

Deno.test({ name: "담임·집중관리·조치 기록", ...opts, fn: async () => {
  eq((await call({ action: "staffSave", token: owner, ws: "weiz", name: "김담임", email: "t@test.kr" })).json.ok, true);
  const staff = (await W(owner, "classMeta")).json.staff.find((x: J) => x.name === "김담임");
  I.staff = staff.id;
  eq((await W(tch, "classSetup", { kind: "class", course_id: I.course, id: I.A, name: "A반", homeroom_staff_id: I.staff })).status, 403, "담임은 수업 관리 권한");
  let m = (await W(owner, "classSetup", { kind: "class", course_id: I.course, id: I.A, name: "A반", homeroom_staff_id: I.staff })).json;
  eq(m.classes.find((c: J) => c.id === I.A).homeroom_staff_id, I.staff);
  m = (await W(owner, "classSetup", { kind: "class", course_id: I.course, id: I.A, name: "A반" })).json;
  eq(m.classes.find((c: J) => c.id === I.A).homeroom_staff_id, I.staff, "담임 칸을 안 보내면 그대로");
  eq((await W(owner, "classSetup", { kind: "class", course_id: I.course, id: I.A, name: "A반", homeroom_staff_id: "00000000-0000-0000-0000-000000000000" })).status, 400);
  let f = (await W(tch, "focusData", { term_id: I.term })).json;
  eq([f.k, f.wins.length, f.wins[0].label, f.me_staff], [0, 1, "지금까지", I.staff], "모의 3회 미만 → 지금까지");
  const A = f.classes.find((c: J) => c.id === I.A);
  // A반은 2명(5명 이하) → 반 평균보다 낮은 학생만(원장님 12-22 18번 — 예전에는 둘 다)
  eq([A.homeroom_staff_id, A.n, A.focus.length, A.focus[0].score < A.focus[0].avg], [I.staff, 2, 1, true], "작은 반: 평균 아래 한 명");
  const fu = { term_id: I.term, student_id: I.가학생, subject_id: I.sub, staff_id: I.staff, on_date: "2026-09-08", kind: "보충수업", body: "오답 보충 40분" };
  eq((await W(onlyClass, "followupSave", fu)).status, 403, "수업 권한만으로는 기록 못 함");
  for (const bad of [{ kind: "숙제" }, { body: "" }, { on_date: "9월" }, { subject_id: 999999 }, { student_id: "00000000-0000-0000-0000-000000000000" }]) {
    eq((await W(tch, "followupSave", { ...fu, ...bad })).status, 400, JSON.stringify(bad));
  }
  const id1 = (await W(tch, "followupSave", fu)).json.id;
  // 다시 보내기 열쇠(항목 128): 같은 열쇠로 다시 보내면 조치 기록을 또 남기지 않음(처음 번호를 알려 줌)
  const fk = { ...fu, body: "가상 다시 보냄", client_key: crypto.randomUUID() };
  const r1 = (await W(tch, "followupSave", fk)).json, r2 = (await W(tch, "followupSave", fk)).json;
  eq([r2.id, r2.again], [r1.id, true]);
  eq((await W(tch, "followupDelete", { id: r1.id })).status, 200);
  // 처음 것이 그사이 지워졌으면 같은 열쇠로 다시 보내도 '저장됨'만 뜨지 않고 새로 남긴다(#168 확인 검수 N4)
  const r3 = (await W(tch, "followupSave", fk)).json, r4 = (await W(tch, "followupSave", fk)).json;
  eq([r3.id !== r1.id, r3.again ?? false, r4.id, r4.again], [true, false, r3.id, true], "지운 뒤 다시 = 새 기록 하나");
  eq((await W(tch, "followupDelete", { id: r3.id })).status, 200);
  const id2 = (await W(owner, "followupSave", { ...fu, subject_id: null, kind: "학부모 상담", body: "전화 15분" })).json.id;
  f = (await W(tch, "focusData", { term_id: I.term })).json;
  eq(f.follows.map((x: J) => [x.kind, x.subject_id, x.staff_name]), [["보충수업", I.sub, "김담임"], ["학부모 상담", null, "김담임"]]);
  eq((await W(tch, "followupDelete", { id: id2 })).status, 403, "남이 쓴 기록은 관리 권한만 지움");
  eq((await W(tch, "followupDelete", { id: id1 })).json.ok, true);
  eq((await W(owner, "followupDelete", { id: id2 })).json.ok, true);
  eq((await W(tch, "focusData", { term_id: I.term })).json.follows.length, 0);
}});

Deno.test({ name: "과목 경보: 과제 C·D 2회 연속, 성적 입력 칸별, 조치하면 완료", ...opts, fn: async () => {
  const d = (await W(owner, "sessionSave", { term_id: I.term, on_date: "2026-09-12", start_t: "18:30", end_t: "21:30", cells: [{ class_id: I.A, subject_id: I.sub, staff_id: I.staff }] })).json;
  const s2 = d.sessions.find((x: J) => x.on_date === "2026-09-12");
  // I.sess 는 강사 미지정 칸(담당 강사 tch 는 자기 칸만 저장 — PR #90 높음-1)이므로 원장이 입력, s2 는 tch 담당 칸
  await W(owner, "recordSave", { session_id: I.sess.id, class_id: I.A, student_id: I.가학생, field: "hw", value: "C" });
  await W(tch, "recordSave", { session_id: s2.id, class_id: I.A, student_id: I.가학생, field: "hw", value: "D" });
  let r = (await W(tch, "alertsTerm", { term_id: I.term })).json;
  const a = r.alerts.find((x: J) => x.rs.some((y: J) => y.t === "hw"));
  eq([a.name, a.date, a.due, a.staff_id, a.rs.map((y: J) => y.x)], ["가학생", "2026-09-12", "2026-09-19", I.staff, ["과제 C·D 2회 연속"]]);
  eq(r.assign, [{ class_id: I.A, subject_id: I.sub, staff_id: I.staff }]);
  eq((await W(tch, "alertsTerm", { term_id: I.term, session_id: s2.id, class_id: I.A })).json.alerts.map((x: J) => x.id), [a.id], "그 칸의 이번 회 경보");
  eq((await W(tch, "alertsTerm", { term_id: I.term, session_id: I.sess.id, class_id: I.A })).json.alerts.length, 0, "지난 회에는 없음");
  eq((await W(onlyClass, "alertsTerm", { term_id: I.term })).status, 403);
  await W(tch, "followupSave", { term_id: I.term, student_id: I.가학생, subject_id: I.sub, staff_id: I.staff, on_date: "2026-09-01", kind: "학생 상담", body: "상담", alert_key: a.id });
  r = (await W(tch, "alertsTerm", { term_id: I.term })).json;
  eq(r.alerts.find((x: J) => x.id === a.id).st, "done", "경보에서 쓴 기록이면 조치 완료");
}});

Deno.test({ name: "과목 경보 읽기: 강사로 연결되지 않은 열람 계정도 모든 교사의 경보를 받음(교사별로 하나씩·전체 현황) — 조치 저장은 403(항목 117 누름 점검 #10)", ...opts, fn: async () => {
  await login("v@test.kr");
  await call({ action: "userSave", token: owner, email: "v@test.kr", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_weekly", role: "viewer" }] });
  const vw = await login("v@test.kr");
  // 둘째 강사(연결 없음)의 칸에도 경보: B반 학생을 그 강사 칸에 두 번 과제 D
  const s = (await W(owner, "studentSave", { name: "다학생" })).json;
  await W(owner, "rosterAdd", { course_id: I.course, student_ids: [s.id] });
  const r = (await W(owner, "rosterList", { course_id: I.course })).json.rows.find((x: J) => x.student_id === s.id);
  await W(owner, "rosterSave", { course_id: I.course, student_id: s.id, ver: r.ver, class_id: I.B });
  eq((await call({ action: "staffSave", token: owner, ws: "weiz", name: "이강사" })).json.ok, true);
  const st2 = (await W(owner, "classMeta")).json.staff.find((x: J) => x.name === "이강사").id;
  for (const day of ["2026-09-19", "2026-09-26"]) {
    const d = (await W(owner, "sessionSave", { term_id: I.term, on_date: day, start_t: "18:30", end_t: "21:30", cells: [{ class_id: I.B, subject_id: I.sub, staff_id: st2 }] })).json;
    const ss = d.sessions.find((x: J) => x.on_date === day);
    await W(owner, "recordSave", { session_id: ss.id, class_id: I.B, student_id: s.id, field: "hw", value: "D" });
  }
  const all = (await W(owner, "alertsTerm", { term_id: I.term })).json;
  const v = await W(vw, "alertsTerm", { term_id: I.term });
  eq(v.status, 200, "열람 계정도 과목 경보를 읽음");
  eq([v.json.me_staff, v.json.alerts.map((a: J) => a.id).sort(), v.json.assign], [null, all.alerts.map((a: J) => a.id).sort(), all.assign], "원장과 같은 경보 전부·같은 담당표(교사별 고르기 목록)");
  const staffs = new Set((v.json.alerts as J[]).map((a) => a.staff_id));
  ok(staffs.has(I.staff) && staffs.has(st2), "두 교사의 경보가 모두 옴(교사별 보기에서 어느 교사를 골라도 그 교사 것 전부)");
  const a = (v.json.alerts as J[]).find((x) => x.staff_id === st2)!;
  eq((await W(vw, "followupSave", { term_id: I.term, student_id: a.student_id, subject_id: a.subject_id, staff_id: st2, on_date: "2026-09-27", kind: "학생 상담", body: "가상 상담", alert_key: a.id })).status, 403, "조치 저장은 편집부터");
}});

Deno.test({ name: "같이 쓰기: 성적 칸 저장과 회차 삭제가 겹쳐도 저장된 성적이 사라지지 않음(20번)", ...opts, fn: async () => {
  // 한 번마다 결과: kept(저장·삭제 거절·성적 남음) / gone(저장 거절 404·삭제됨) / 그 밖(사라짐·서버 오류)은 실패
  await race(["recordSave", "sessionDelete"], {
    rounds: 20, flip: false, ok: 1,
    setup: async (i) => {
      const on = `2027-02-${String(i + 1).padStart(2, "0")}`;
      const d = (await W(owner, "sessionSave", { term_id: I.term, on_date: on, start_t: "10:00", end_t: "12:00", cells: [{ class_id: I.A, subject_id: I.sub, staff_id: I.staff }] })).json;
      return { i, s: d.sessions.find((x: J) => x.on_date === on) as J };
    },
    calls: [({ s }) => W(tch, "recordSave", { session_id: s.id, class_id: I.A, student_id: I.가학생, field: "test", value: 77, from: null }),
      ({ i, s }) => new Promise((ok) => setTimeout(ok, i % 5)).then(() => W(owner, "sessionDelete", { term_id: I.term, id: s.id }))], // 0~4ms 늦게: 겹치는 때를 바꿔 가며
    check: async ([sv, del], { s }) => {
      const sh = await W(tch, "weeklySheet", { session_id: s.id, class_id: I.A });
      const left = sh.status === 200 && sh.json.records.some((r: J) => r.student_id === I.가학생 && r.test === 77);
      // kept(저장·삭제 거절·성적 남음) 또는 gone(저장 거절 404·삭제됨)만 허용 — 저장했는데 사라짐은 실패
      ok((sv.status === 200 && del.status === 400 && left) || (sv.status === 404 && del.status === 200), `저장 ${sv.status}·삭제 ${del.status}·${left ? "남음" : "사라짐"}`);
    },
  });
}});

Deno.test({ name: "같이 쓰기: 고치기 전 값(from)이 지금 값과 다르면 거절, 같은 값 다시 보내기는 통과", ...opts, fn: async () => {
  const on = "2027-03-06";
  const d = (await W(owner, "sessionSave", { term_id: I.term, on_date: on, start_t: "10:00", end_t: "12:00", cells: [{ class_id: I.A, subject_id: I.sub, staff_id: I.staff }] })).json;
  const cell = { session_id: d.sessions.find((x: J) => x.on_date === on).id, class_id: I.A, student_id: I.나학생 };
  eq((await W(tch, "recordSave", { ...cell, field: "test", value: 70, from: null })).status, 200);
  const late = await W(owner, "recordSave", { ...cell, field: "test", value: 90, from: null }); // 둘 다 빈 칸을 보고 씀
  eq([late.status, late.json.code], [409, "cell_conflict"], "뒷사람은 앞사람 값을 보고 다시");
  eq((await W(tch, "recordSave", { ...cell, field: "test", value: 70, from: null })).status, 200, "이미 그 값이면 통과(다시 보내기)");
  eq((await W(owner, "recordSave", { ...cell, field: "test", value: 90, from: 70 })).json.value, 90, "지금 값을 보고 고치면 통과");
  eq((await W(tch, "recordSave", { ...cell, field: "att", value: "지각", from: "출석" })).status, 200, "빈 출결 = 출석");
  eq((await W(tch, "recordSave", { ...cell, field: "book", value: true, from: false })).status, 200, "빈 교재 = 지참(false)");
  eq((await W(tch, "recordSave", { ...cell, field: "hw", value: "A", from: "B" })).status, 409);
  // 셋째 찾기 시험 A37: 빈칸에 '출석'·'지참'을 고르면 저장된다(보기에만 같은 값이라 건너뛰면 칸이 '-'로 돌아가고 'N명 입력'이 늘지 않음)
  const blank = { ...cell, student_id: I.가학생 };
  eq((await W(tch, "recordSave", { ...blank, field: "att", value: "출석", from: null })).json.value, "출석", "빈 출결에 출석 저장");
  eq((await W(tch, "recordSave", { ...blank, field: "book", value: false, from: null })).json.value, false, "빈 교재에 지참 저장");
  eq((await W(owner, "recordSave", { ...blank, field: "att", value: "출석", from: null })).status, 200, "이미 출석이면 통과(다시 보내기)");
  // 동시에 같은 칸: 하나만 통과
  await race(["recordSave"], { statuses: [200, 409], calls: [80, 85].map((v) => () => W(v === 80 ? tch : owner, "recordSave", { ...cell, field: "beh", value: v === 80 ? 0 : 1, from: null })) });
}});

Deno.test({ name: "붙여넣기: 다른 반 학생 줄이 섞이면 아무것도 넣지 않음", ...opts, fn: async () => {
  const s = (await W(owner, "studentSave", { name: "다반학생" })).json;
  await W(owner, "rosterAdd", { course_id: I.course, student_ids: [s.id] });
  const r = (await W(owner, "rosterList", { course_id: I.course })).json.rows.find((x: J) => x.student_id === s.id);
  await W(owner, "rosterSave", { course_id: I.course, student_id: s.id, ver: r.ver, class_id: I.B });
  const on = "2027-03-13";
  const d = (await W(owner, "sessionSave", { term_id: I.term, on_date: on, start_t: "10:00", end_t: "12:00", cells: [{ class_id: I.A, subject_id: I.sub, staff_id: I.staff }, { class_id: I.B, subject_id: I.sub }] })).json;
  const cell = { session_id: d.sessions.find((x: J) => x.on_date === on).id, class_id: I.A };
  const bad = await W(tch, "recordsPaste", { ...cell, field: "test", rows: [{ student_id: I.가학생, value: 60 }, { student_id: s.id, value: 70 }] });
  eq(bad.status, 400, "B반 학생이 섞임");
  eq((await W(tch, "weeklySheet", cell)).json.records.length, 0, "앞 줄(A반 학생)도 들어가지 않음");
  eq((await W(tch, "recordsPaste", { ...cell, field: "test", rows: [{ student_id: I.가학생, value: 60 }] })).json.records.length, 1);
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await jwks.shutdown(); } });
