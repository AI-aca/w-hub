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
import type { Tx } from "../../supabase/functions/api/lib/db.ts";
import type { RecChange } from "../../supabase/functions/api/lib/weekly_cell.ts";
import type { Field } from "../../supabase/functions/api/lib/weekly_cell.ts";
import { ALERT_WHEN } from "../../web/src/areas/class/rule_words.ts";
const handle = watch((await import("../../supabase/functions/api/handler.ts")).handle);
// 서버 모듈은 위 환경 값을 넣은 뒤에 읽어야 해서 여기서도 import() 로 부른다
const { default: weeklyActions, mockInfo } = await import("../../supabase/functions/api/areas/weekly/actions.ts");
const { logRecords } = await import("../../supabase/functions/api/lib/weekly_cell.ts");
const { putRecord, recVal } = await import("../../supabase/functions/api/lib/weekly_cell.ts");
const { same } = await import("../../supabase/functions/api/lib/class_change.ts");
const { cellOf } = await import("../../supabase/functions/api/lib/scope.ts");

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
  eq([f.k, f.wins.length, f.wins[0].label, f.me_staff], [0, 1, "학기 처음 ~ 오늘", I.staff], "점수 기간은 늘 학기 처음 ~ 오늘(0064)");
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
  // 처음 것이 그사이 지워졌으면 '저장됨'이라 하지도(#168 확인 검수 N4) 지운 기록을 되살리지도(2027-01-01) 않고 알린다. 한 번 더 누르면(새 열쇠) 새로 남음
  const gone = await W(tch, "followupSave", fk); eq([gone.status, gone.json.code, gone.json.sent_changed], [404, "not_found", true], "지운 뒤 다시 = 알림");
  const r3 = (await W(tch, "followupSave", { ...fk, client_key: crypto.randomUUID() })).json; eq([r3.id !== r1.id, r3.again ?? false], [true, false], "새 열쇠 = 새 기록 하나");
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

Deno.test({ name: "과목 경보를 셈하는 때: 저장 동작을 거치지 않고 기록만 바뀌어도 다음에 열면 경보가 없어지고 다시 생김 — 사용 안내의 글과 같음(목록 147번)", ...opts, fn: async () => {
  ok(ALERT_WHEN.includes("화면을 열 때마다") && !ALERT_WHEN.includes("저장할 때"), "글");
  const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 1, onnotice: () => {} });
  const seen = async () => (await W(tch, "alertsTerm", { term_id: I.term })).json.alerts.filter((x: J) => x.student_id === I.가학생 && x.rs.some((y: J) => y.t === "hw")).map((x: J) => x.id);
  const put = (hw: string) => sql`update class.records set hw = ${hw} where session_id = ${I.sess.id} and class_id = ${I.A} and student_id = ${I.가학생}`;
  try {
    const was = await seen(); eq(was.length, 1, "처음에는 경보 하나");
    eq((await put("A")).count, 1); eq(await seen(), [], "기록이 바뀐 뒤 열면 없음");
    await put("C"); eq(await seen(), was, "되돌린 뒤 열면 다시 있음");
  } finally { await put("C"); await sql.end(); }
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

Deno.test({ name: "남의 메일은 실전특강 답에 없음: 열람 · 담당 강사 · 관리 권한마다 성적 입력표 · 시간표 · 평가 기준 · 관리 대상 · 경보 — 자기 조치 기록의 메일만(삭제 단추에 씀)", ...opts, fn: async () => {
  const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 1, onnotice: () => {} });
  await login("m@test.kr");
  await call({ action: "userSave", token: owner, email: "m@test.kr", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_weekly", role: "admin" }] });
  const who: [string, string, string][] = [["열람", "v@test.kr", await login("v@test.kr")], ["담당 강사", "t@test.kr", tch], ["관리", "m@test.kr", await login("m@test.kr")]];
  await sql`update core.users set name = '' where email = any(${who.map((x) => x[1])}) or email = 'owner@test.kr'`; // 이름이 없는 계정이어도 메일이 대신 나가지 않아야 함
  // 넷이 저마다 남긴 것: 진도 · 성적 · 조치 기록 · 평가 기준(과정과 학기)
  const [wk] = await sql`insert into class.weeks (term_id, category, no, label) values (${I.term}, '수학', 90, '가상 주차') returning id::int as id`;
  await sql`insert into class.curriculum (week_id, subject_id, class_id, content, updated_by) values (${wk.id}, ${I.sub}, ${I.A}, '가상 진도', 'owner@test.kr'), (${wk.id}, ${I.sub}, ${I.B}, '가상 진도 둘', 't@test.kr')`;
  const cell = (await sql`select r.session_id::int as session_id, r.class_id::int as class_id from class.records r join class.sessions s on s.id = r.session_id
    where s.term_id = ${I.term} and r.class_id = ${I.A} and r.updated_by <> '' order by 1 limit 1`)[0];
  const fu = { term_id: I.term, student_id: I.가학생, subject_id: I.sub, staff_id: I.staff, on_date: "2026-09-28", kind: "보충수업" };
  const made: Record<string, number> = {};
  for (const [name, email, token] of [["원장", "owner@test.kr", owner], ...who.slice(1)]) made[email] = (await W(token, "followupSave", { ...fu, body: `가상 ${name}` })).json.id;
  const now = (await W(owner, "rulesGet", { course_id: I.course })).json.rules;
  eq((await W(owner, "rulesSave", { ...now, course_id: I.course })).status, 200);
  const mails = (j: unknown) => [...new Set(JSON.stringify(j).match(/[\w.]+@test\.kr/g) ?? [])].sort();
  for (const [name, email, token] of who) {
    const see = async (action: string, b: J, own: string[] = []) => {
      const r = await W(token, action, b);
      eq(r.status, 200, `${name} ${action}`);
      eq(mails(r.json), own, `${name} ${action}: 답에 있는 메일`);
      return r.json;
    };
    const mine = made[email] ? [email] : [];
    const sh = await see("weeklySheet", cell);
    ok(sh.records.length && sh.info.staff !== undefined && !("staff_email" in sh.info) && sh.records.every((x: J) => !("updated_by" in x)), "성적 입력표에 메일 칸이 없음");
    const ct = await see("classTerm", { term_id: I.term });
    ok(ct.curriculum.filter((x: J) => x.week_id === wk.id).length === 2 && ct.curriculum.every((x: J) => !("updated_by" in x)), "진도 줄에 메일 칸이 없음");
    const ru = await see("rulesGet", { course_id: I.course });
    eq([ru.rules.updated_by, ru.rules.updated_by_name, !!ru.rules.updated_at], ["", "", true], "이름이 없는 분이 저장했으면 빈칸");
    const fo = await see("focusData", { term_id: I.term }, mine);
    eq(fo.follows.filter((x: J) => x.created_by).map((x: J) => x.id).filter((x: number) => Object.values(made).includes(x)), made[email] ? [made[email]] : [], "자기가 쓴 기록에만 표시");
    ok(fo.follows.some((x: J) => x.id === made["owner@test.kr"]), "남의 기록도 줄은 그대로 보임");
    const al = await see("alertsTerm", { term_id: I.term }, mine);
    ok(al.alerts.some((a: J) => a.logs.some((x: J) => x.id === made["owner@test.kr"])), "경보에 딸린 조치 기록도 줄은 그대로");
  }
  // 저장한 뒤의 답: 붙여넣기(담당 강사) · 기준 저장(관리 — 자기 메일은 자기에게만)
  eq(mails((await W(tch, "recordsPaste", { ...cell, field: "test", rows: [{ student_id: I.가학생, value: 70 }] })).json), [], "붙여넣은 뒤의 답");
  const sv = await W(who[2][2], "rulesSave", { ...now, course_id: I.course });
  eq([sv.status, sv.json.rules.updated_by, mails(sv.json)], [200, "m@test.kr", ["m@test.kr"]], "내가 저장했으면 내 메일");
  eq((await W(tch, "rulesGet", { course_id: I.course })).json.rules.updated_by, "", "다른 분께는 빈칸");
  // 자기 기록은 그대로 지울 수 있음
  eq((await W(tch, "followupDelete", { id: made["owner@test.kr"] })).status, 403);
  for (const id of [made["t@test.kr"], made["m@test.kr"], made["owner@test.kr"]]) eq((await W(id === made["t@test.kr"] ? tch : who[2][2], "followupDelete", { id })).status, 200);
  await sql`delete from class.weeks where id = ${wk.id}`;
  await sql.end();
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
  // 셈에서는 빈 출결 = 출석 · 빈 교재 = 지참이지만, 저장할 때 견주는 값으로는 다르다(남이 넣은 '출석'을 알림 없이 덮지 않게)
  eq((await W(tch, "recordSave", { ...cell, field: "att", value: "지각", from: "출석" })).json.code, "cell_conflict", "빈 출결과 출석은 다름");
  eq((await W(tch, "recordSave", { ...cell, field: "book", value: true, from: false })).json.code, "cell_conflict", "빈 교재와 지참은 다름");
  eq((await W(tch, "recordSave", { ...cell, field: "att", value: "지각", from: null })).status, 200);
  eq((await W(tch, "recordSave", { ...cell, field: "book", value: true, from: null })).status, 200);
  eq((await W(tch, "recordSave", { ...cell, field: "hw", value: "A", from: "B" })).status, 409);
  // 셋째 찾기 시험 A37: 빈칸에 '출석'·'지참'을 고르면 저장된다(보기에만 같은 값이라 건너뛰면 칸이 '-'로 돌아가고 'N명 입력'이 늘지 않음)
  const blank = { ...cell, student_id: I.가학생 };
  eq((await W(tch, "recordSave", { ...blank, field: "att", value: "출석", from: null })).json.value, "출석", "빈 출결에 출석 저장");
  eq((await W(tch, "recordSave", { ...blank, field: "book", value: false, from: null })).json.value, false, "빈 교재에 지참 저장");
  eq((await W(owner, "recordSave", { ...blank, field: "att", value: "출석", from: null })).status, 200, "이미 출석이면 통과(다시 보내기)");
  const over = await W(owner, "recordSave", { ...blank, field: "att", value: "지각", from: null });
  eq([over.status, over.json.code, String(over.json.error).includes("출석")], [409, "cell_conflict", true], "빈칸을 보고 넣은 지각은 그사이 들어온 출석을 덮지 않음");
  const pasted = await W(owner, "recordsPaste", { session_id: cell.session_id, class_id: I.A, field: "att", rows: [{ student_id: I.가학생, value: "지각", from: null }] });
  eq([pasted.status, pasted.json.blocked], [200, [{ student_id: I.가학생, value: "출석" }]], "붙여넣기도 그 칸만 막음");
  // 빈칸을 본 두 사람이 같은 순간에 출석 · 지각(교재는 지참 · 미지참): 20번 모두 하나만 저장되고, 저장됨을 받은 값이 남는다(알림 없이 덮인 수 0)
  const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 1, onnotice: () => {} });
  for (const [field, a, b] of [["att", "출석", "지각"], ["book", false, true]] as const) {
    let silent = 0;
    for (let k = 0; k < 20; k++) {
      await sql`update class.records set att = null, book = null where session_id = ${cell.session_id} and student_id = ${I.가학생}`;
      const send = (who: typeof tch, value: unknown) => W(who, "recordSave", { ...blank, field, value, from: null });
      const rs = await Promise.all(k % 2 ? [send(tch, a), send(owner, b)] : [send(owner, b), send(tch, a)]);
      const vals = k % 2 ? [a, b] : [b, a];
      const [now] = await sql`select att, book from class.records where session_id = ${cell.session_id} and student_id = ${I.가학생}`;
      if (rs.some((r, i) => r.status === 200 && now[field] !== vals[i])) silent++;
      eq(rs.map((r) => r.status).sort(), [200, 409], `${field} ${k + 1}번째: 하나만 저장`);
    }
    eq(silent, 0, `${field}: 알림 없이 덮인 수`);
  }
  await sql.end();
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

// ---- 붙여넣기를 한 번에 저장(속도): 고치기 전 코드(287a165c recordsPaste 의 학생마다 저장하던 줄)와 같은 값인지 ----
type PasteCell = { id: number; session_id: number; class_id: number; term_id: number; course_id: number };
/** 고치기 전: 학생마다 잠그고 · 학생마다 저장(putRecord). 권한 · 명단 확인은 부르는 쪽 시험이 따로 본다 */
async function OLD_paste(tx: Tx, c: PasteCell, f: Field, rows: { student_id: string; value: unknown }[], by: string) {
  for (const sid of [...new Set(rows.map((r) => r.student_id))].sort()) await tx`select pg_advisory_xact_lock(hashtext(${`weekly-rec|${c.session_id}|${c.class_id}|${sid}`}))`;
  const mi = await mockInfo(tx, c);
  const prev = new Map((await tx`select student_id::text as sid, ${tx(f)} as v from class.records where session_id = ${c.session_id} and class_id = ${c.class_id}`)
    .map((x) => [x.sid as string, recVal(f, x.v)]));
  const changes: RecChange[] = [];
  for (const r of rows) {
    const had = prev.has(r.student_id), was = had ? prev.get(r.student_id) : null;
    const put = await putRecord(tx, c, r.student_id, f, r.value, by, mi);
    if (!had || !same(was, put.value)) changes.push({ student_id: r.student_id, field: f, before: was ?? null, after: put.value, row_new: !had });
    prev.set(r.student_id, put.value);
  }
  await logRecords(tx, "weiz", by, c, "paste", changes);
}
Deno.test({ name: "붙여넣기 한 번에 저장: 질의 수가 학생 수와 상관없음 · 기록 줄 · 판 번호 · 바뀐 내역 · 틀린 값 글이 학생마다 저장하던 때와 같음", ...opts, fn: async () => {
  const on = "2027-03-20", ids: string[] = [];
  for (let i = 1; i <= 12; i++) {
    const s = (await W(owner, "studentSave", { name: `묶음${String(i).padStart(2, "0")}` })).json;
    await W(owner, "rosterAdd", { course_id: I.course, student_ids: [s.id] });
    const r = (await W(owner, "rosterList", { course_id: I.course })).json.rows.find((x: J) => x.student_id === s.id);
    eq((await W(owner, "rosterSave", { course_id: I.course, student_id: s.id, ver: r.ver, class_id: I.A })).status, 200);
    ids.push(s.id);
  }
  const d = (await W(owner, "sessionSave", { term_id: I.term, on_date: on, start_t: "10:00", end_t: "12:00", mock: true, cells: [{ class_id: I.A, subject_id: I.sub, staff_id: I.staff }] })).json;
  const cell = { session_id: d.sessions.find((x: J) => x.on_date === on).id as number, class_id: I.A as number };
  // 앞 절반은 이미 기록 줄이 있음(값 · 다른 칸도 섞어서)
  eq((await W(owner, "recordsPaste", { ...cell, field: "hw", rows: ids.slice(0, 6).map((student_id, i) => ({ student_id, value: "ABCD"[i % 4] })) })).status, 200);
  eq((await W(owner, "recordsPaste", { ...cell, field: "test", rows: ids.slice(4, 8).map((student_id, i) => ({ student_id, value: 50 + i })) })).status, 200);
  const act = weeklyActions.find((a) => a.name === "recordsPaste")!;
  let n = 0;
  const pg = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 1, onnotice: () => {}, debug: () => { n++; } });
  class Undo extends Error {}
  /** 한 거래 안에서 저장하고 남은 것을 모두 읽은 뒤 되돌린다 → 같은 처음 상태에서 두 길을 견줌 */
  const after = async (fn: (tx: Tx) => Promise<unknown>) => {
    let out: unknown, q = 0;
    await pg.begin(async (t) => {
      const tx = t as unknown as Tx, [{ m }] = await tx`select coalesce(max(id), 0)::int as m from class.change_log`;
      n = 0;
      let err = "";
      // 틀린 값은 저장점 안에서 — 서버는 거래째 되돌리므로 남는 줄이 없어야 한다(아래 화면 요청으로 따로 확인)
      await t.savepoint((sp) => fn(sp as unknown as Tx)).catch((e: Error) => { err = `${(e as { status?: number }).status} ${e.message}`; });
      q = n;
      out = { err,
        rows: await tx`select student_id::text as sid, att, book, beh, nt, hw, act, act_g, test::text as test, mock::text as mock, ver, updated_by, updated_at = now() as touched
          from class.records where session_id = ${cell.session_id} and class_id = ${cell.class_id} order by 1`.then((r) => [...r]),
        log: await tx`select student_id::text as sid, course_id, term_id, target, kind, field, session_id, class_id, subject_id, before, after, row_new, label, email
          from class.change_log where id > ${m} order by id`.then((r) => [...r]) };
      throw new Undo();
    }).catch((e) => { if (!(e instanceof Undo)) throw e; });
    return { out, q };
  };
  const me = { email: "owner@test.kr", name: "원장", is_owner: true };
  const now = (f: string, rows: J[]) => (tx: Tx) => act.run({ tx, ws: "weiz", me, body: { ...cell, field: f, rows }, ctx: { ip: "", ua: "" }, access: { role: "owner", center_ids: null } as never });
  const c = await pg.begin((t) => cellOf(t as unknown as Tx, "weiz", cell.session_id, cell.class_id)) as unknown as PasteCell;
  const mix: [string, string, J[]][] = [
    ["과제(있던 값 · 새 줄 · 같은 값)", "hw", ids.map((student_id, i) => ({ student_id, value: "ABBD"[i % 4] }))],
    ["과제 비우기(빈 글 · null · 없음)", "hw", ids.map((student_id, i) => ({ student_id, ...(i % 3 ? { value: i % 3 === 1 ? "" : null } : {}) }))],
    ["테스트 점수(소수 · 글자 숫자 · 빈칸)", "test", ids.map((student_id, i) => ({ student_id, value: i % 5 === 0 ? "" : i % 2 ? String(60.25 + i) : 60 + i }))],
    ["평가 원점수", "mock", ids.map((student_id, i) => ({ student_id, value: 10.5 + i }))],
    ["발표 횟수", "act", ids.map((student_id, i) => ({ student_id, value: String(i) }))],
    ["수업 참여", "act_g", ids.map((student_id, i) => ({ student_id, value: "ABC"[i % 3] }))],
    ["노트", "nt", ids.map((student_id, i) => ({ student_id, value: i % 4 }))],
    ["태도", "beh", ids.map((student_id) => ({ student_id, value: 0 }))],
    ["출결", "att", ids.map((student_id, i) => ({ student_id, value: ["출석", "지각", "결석"][i % 3] }))],
    ["같은 학생이 여러 번(뒤의 값이 앞의 값에서)", "hw", [0, 9, 0, 1, 9, 0].map((k, i) => ({ student_id: ids[k], value: "ABCDAB"[i] }))],
    ["가운데 틀린 값 둘 → 앞의 것을 알림", "test", ids.map((student_id, i) => ({ student_id, value: i === 5 ? 101 : i === 9 ? "글자" : 70 }))],
    ["틀린 과제", "hw", ids.map((student_id, i) => ({ student_id, value: i === 3 ? "E" : "A" }))],
  ];
  for (const [name, f, rows] of mix) {
    const a = await after((tx) => OLD_paste(tx, c, f as Field, rows as never, me.email)), b = await after(now(f, rows));
    eq(b.out, a.out, name);
  }
  // 질의 수
  const one = await after(now("hw", [{ student_id: ids[0], value: "C" }])), all = await after(now("hw", ids.map((student_id) => ({ student_id, value: "C" }))));
  console.log(`recordsPaste 질의 수: 1명 ${one.q} · ${ids.length}명 ${all.q}`);
  eq(all.q, one.q, "학생이 늘어도 질의 수가 같음");
  // 화면 요청으로: 틀린 값이 섞이면 아무것도 남지 않고, 답은 고른 칸의 표 그대로
  const before = (await W(owner, "weeklySheet", cell)).json;
  const bad = await W(owner, "recordsPaste", { ...cell, field: "test", rows: ids.map((student_id, i) => ({ student_id, value: i === 11 ? 101 : 70 })) });
  eq([bad.status, bad.json.error], [400, "위클리테스트는 100점까지입니다."]);
  // 값은 학생 번호로 맞춰 견주고(줄 차례에 기대지 않음), 줄 차례는 따로 본다
  const byId = (j: J) => ({ ...j, records: Object.fromEntries((j.records as J[]).map((r) => [r.student_id, r])) }), order = (j: J) => (j.records as J[]).map((r) => r.student_id as string);
  const still = (await W(owner, "weeklySheet", cell)).json;
  eq(still.records.length, before.records.length);
  eq(byId(still), byId(before), "아무것도 들어가지 않음");
  eq([order(before), order(still)], [[...order(before)].sort(), [...order(before)].sort()], "기록 줄은 늘 학생 번호 차례");
  const got = (await W(owner, "recordsPaste", { ...cell, field: "act", rows: ids.map((student_id) => ({ student_id, value: 3 })) })).json;
  const shown = (await W(owner, "weeklySheet", cell)).json;
  eq(got.records.length, shown.records.length);
  eq(byId(got), byId(shown), "답 = 그 칸의 표");
  // 같은 순간: 붙여넣기 둘 + 칸 저장(보던 값이 다르면 409) — 멈추지 않고(교착 없음) 마지막 값은 붙여넣기 하나의 값으로 모두 같음
  await race(["recordsPaste", "recordSave"], { statuses: [200, 200, 409], calls: [
    () => W(owner, "recordsPaste", { ...cell, field: "nt", rows: ids.map((student_id) => ({ student_id, value: 1 })) }),
    () => W(tch, "recordsPaste", { ...cell, field: "nt", rows: [...ids].reverse().map((student_id) => ({ student_id, value: 2 })) }),
    () => W(owner, "recordSave", { ...cell, student_id: ids[4], field: "nt", value: 9, from: 7 })] });
  eq(new Set((await W(owner, "weeklySheet", cell)).json.records.filter((r: J) => ids.includes(r.student_id)).map((r: J) => r.nt)).size, 1, "두 붙여넣기가 섞이지 않음");
  await pg.end();
}});

Deno.test({ name: "붙여넣기 두 창: 보던 값(from)을 보내면 그사이 바뀐 칸만 막고 나머지는 저장 · 바뀐 내역도 넣은 칸만 · from 이 없으면(옛 화면) 전처럼", ...opts, fn: async () => {
  const on = "2027-04-03", ids: string[] = [];
  for (const n of ["창하나", "창두리", "창세찬", "창네온"]) {
    const s = (await W(owner, "studentSave", { name: n })).json;
    await W(owner, "rosterAdd", { course_id: I.course, student_ids: [s.id] });
    const r = (await W(owner, "rosterList", { course_id: I.course })).json.rows.find((x: J) => x.student_id === s.id);
    eq((await W(owner, "rosterSave", { course_id: I.course, student_id: s.id, ver: r.ver, class_id: I.A })).status, 200);
    ids.push(s.id);
  }
  const [a, b, c, d] = ids;
  const t = (await W(owner, "sessionSave", { term_id: I.term, on_date: on, start_t: "10:00", end_t: "12:00", cells: [{ class_id: I.A, subject_id: I.sub, staff_id: I.staff }] })).json;
  const cell = { session_id: t.sessions.find((x: J) => x.on_date === on).id as number, class_id: I.A as number };
  const put = async (student_id: string, field: string, value: unknown) => eq((await W(owner, "recordSave", { ...cell, student_id, field, value })).status, 200);
  const of = (j: J, f: string) => ids.map((x) => j.records.find((r: J) => r.student_id === x)?.[f] ?? null);
  const now = async (f: string) => of((await W(owner, "weeklySheet", cell)).json, f);
  const paste = (field: string, rows: J[]) => W(owner, "recordsPaste", { ...cell, field, rows });
  await put(a, "hw", "A");
  // 창 1 이 표를 받음(A · 빈칸 셋) → 창 2(다른 분)가 하나를 C, 셋째를 D 로 고침 → 창 1 이 넷 모두 D 로 붙여넣음
  eq((await W(tch, "recordSave", { ...cell, student_id: a, field: "hw", value: "C" })).status, 200);
  eq((await W(tch, "recordSave", { ...cell, student_id: c, field: "hw", value: "D" })).status, 200); // 셋째는 이미 붙일 값 → 충돌 아님(칸 저장과 같음)
  const r = await paste("hw", [{ student_id: a, value: "D", from: "A" }, { student_id: b, value: "D", from: null }, { student_id: c, value: "D", from: null }, { student_id: d, value: "B", from: "" }]);
  eq(r.status, 200);
  eq(r.json.blocked, [{ student_id: a, value: "C" }], "막은 칸 = 지금 값과 함께");
  eq(of(r.json, "hw"), ["C", "D", "D", "B"], "막은 칸은 그대로 · 나머지는 저장");
  const log = (await W(owner, "classLog", { term_id: I.term, session_id: cell.session_id, class_id: I.A })).json;
  eq(log.rows.filter((x: J) => x.kind === "paste").length, 2, "바뀐 내역 = 넣은 두 칸만(이미 같은 값 · 막은 칸은 없음)");
  // 다시 넣기: 새 값을 본 뒤(from = C)에는 들어감
  const again = await paste("hw", [{ student_id: a, value: "D", from: "C" }]);
  eq([again.json.blocked, of(again.json, "hw")], [[], ["D", "D", "D", "B"]]);
  // 그사이 들어온 '출석'은 빈칸을 보고 붙여도 덮지 않음(셈에서는 빈 출결 = 출석이지만 견줄 때는 다른 값) · 숫자는 글자로 와도 같음
  await put(a, "att", "출석"); await put(b, "nt", 2);
  eq((await paste("att", [{ student_id: a, value: "지각", from: null }])).json.blocked, [{ student_id: a, value: "출석" }]);
  eq((await paste("att", [{ student_id: a, value: "지각", from: "출석" }])).json.blocked, []);
  eq((await paste("nt", [{ student_id: b, value: 3, from: "2" }])).json.blocked, []);
  // 같은 학생이 두 번: 첫 줄이 넣은 값을 둘째 줄이 '남이 고친 것'으로 보지 않음 · 막히면 두 줄 다
  eq((await paste("nt", [{ student_id: b, value: 4, from: 3 }, { student_id: b, value: 5, from: 3 }])).json.blocked, []);
  eq((await now("nt"))[1], 5);
  eq((await paste("nt", [{ student_id: b, value: 7, from: 3 }, { student_id: b, value: 8, from: 3 }])).json.blocked, [{ student_id: b, value: 5 }]);
  eq((await now("nt"))[1], 5);
  // 틀린 값이 섞이면 막을 칸이 있어도 전처럼 아무것도 넣지 않음
  eq((await paste("hw", [{ student_id: a, value: "A", from: "B" }, { student_id: b, value: "E", from: "D" }])).status, 400);
  eq(await now("hw"), ["D", "D", "D", "B"]);
  // 모두 막히면 아무것도 바뀌지 않음(200 · 판 번호도 그대로)
  const v0 = (await W(owner, "weeklySheet", cell)).json;
  const all = await paste("hw", [{ student_id: a, value: "A", from: "B" }]);
  eq([all.status, all.json.blocked.length, all.json.records], [200, 1, v0.records]);
  // 옛 화면(from 없음): 전처럼 덮어쓰고 답의 모양도 전과 같음
  const old = await paste("hw", [{ student_id: a, value: "A" }]);
  eq([old.status, "blocked" in old.json, of(old.json, "hw")[0]], [200, false, "A"]);
}});

Deno.test({ name: "붙여넣기 답만 잃은 뒤 고친 표를 다시 붙임(틀193): 앞서 보낸 내 값(was)은 다른 분 값이 아니다 · 정말 다른 분이 바꾼 칸은 막음 · was 가 없거나 모양이 다르면 전처럼", ...opts, fn: async () => {
  const on = "2027-04-10", ids: string[] = [];
  for (const n of ["답하나", "답두리", "답세찬"]) {
    const s = (await W(owner, "studentSave", { name: n })).json;
    await W(owner, "rosterAdd", { course_id: I.course, student_ids: [s.id] });
    const r = (await W(owner, "rosterList", { course_id: I.course })).json.rows.find((x: J) => x.student_id === s.id);
    eq((await W(owner, "rosterSave", { course_id: I.course, student_id: s.id, ver: r.ver, class_id: I.A })).status, 200);
    ids.push(s.id);
  }
  const [a, b, c] = ids;
  const t = (await W(owner, "sessionSave", { term_id: I.term, on_date: on, start_t: "10:00", end_t: "12:00", cells: [{ class_id: I.A, subject_id: I.sub, staff_id: I.staff }] })).json;
  const cell = { session_id: t.sessions.find((x: J) => x.on_date === on).id as number, class_id: I.A as number };
  const paste = async (field: string, rows: J[]) => { const r = await W(owner, "recordsPaste", { ...cell, field, rows }); eq(r.status, 200); return { blocked: r.json.blocked, v: ids.map((x) => r.json.records.find((y: J) => y.student_id === x)?.[field] ?? null) }; };
  // 첫 붙여넣기는 서버에 들어갔는데 답만 끊김 → 화면은 아직 빈칸을 봄. 하나를 고쳐 다시 붙임
  await paste("hw", [{ student_id: a, value: "A", from: null }, { student_id: b, value: "B", from: null }, { student_id: c, value: "C", from: null }]);
  eq(await paste("hw", [{ student_id: a, value: "D", from: null, was: ["A"] }, { student_id: b, value: "B", from: null, was: ["B"] }, { student_id: c, value: "C", from: null, was: ["C"] }]),
    { blocked: [], v: ["D", "B", "C"] });
  // 두 번 잃어도(A → D 를 보냈고 지금은 D) · 그사이 다른 분이 정말 바꾼 칸(둘째)만 막고 나머지는 넣는다
  eq((await W(tch, "recordSave", { ...cell, student_id: b, field: "hw", value: "D" })).status, 200);
  eq(await paste("hw", [{ student_id: a, value: "C", from: null, was: ["A", "D"] }, { student_id: b, value: "A", from: null, was: ["B"] }]),
    { blocked: [{ student_id: b, value: "D" }], v: ["C", "D", "C"] });
  // 숫자 칸: 글자로 와도 같음
  await paste("nt", [{ student_id: a, value: 3, from: null }]);
  eq(await paste("nt", [{ student_id: a, value: 4, from: null, was: ["3"] }]), { blocked: [], v: [4, null, null] });
  // was 가 없거나(옛 화면) 모양이 다르거나 20개를 넘으면 없는 것으로
  for (const was of [undefined, "4", { 0: 4 }, Array(21).fill(4)])
    eq((await paste("nt", [{ student_id: a, value: 5, from: null, ...(was === undefined ? {} : { was }) }])).blocked, [{ student_id: a, value: 4 }]);
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await jwks.shutdown(); } });
