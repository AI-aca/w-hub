// 수업(실전특강) 서버 시험 (로컬 Postgres :5433, db_reset 후)
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { race, watch } from "./race.ts";
import postgres from "postgres";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";

import { testPort } from "../local/ports.mjs";
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8096);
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
  const res = await handle(new Request("http://x/api", {
    method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string) => (await call({ action: "login", credential: await googleToken({ email, name: email }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };
let owner = "", ed = "", vw = "";
const W = (token: string, action: string, b: J = {}) => call({ action, token, ws: "weiz", ...b });
const ids: J = {};

Deno.test({ name: "수업: 설정(과정·학기·과목·반)은 관리 권한", ...opts, fn: async () => {
  owner = await login("owner@test.kr");
  await login("ed@test.kr"); await login("vw@test.kr");
  for (const [email, role] of [["ed@test.kr", "editor"], ["vw@test.kr", "viewer"]]) {
    eq((await call({ action: "userSave", token: owner, email, status: "approved", memberships: [{ workspace_id: "weiz", area: "class", role }] })).status, 200);
  }
  ed = await login("ed@test.kr"); vw = await login("vw@test.kr");
  eq((await W(owner, "classSetup", { kind: "course", name: "2028 영재학교반" })).status, 200);
  let m = (await W(owner, "classMeta")).json;
  ids.course = m.courses[0].id;
  await W(owner, "classSetup", { kind: "term", course_id: ids.course, name: "[1차] 26년 8~12월", starts_on: "2026-08-01", ends_on: "2026-12-31" });
  for (const [name, category] of [["대수", "수학"], ["기하", "수학"], ["물리", "과학"]]) await W(owner, "classSetup", { kind: "subject", course_id: ids.course, name, category });
  for (const name of ["P반", "Q반"]) await W(owner, "classSetup", { kind: "class", course_id: ids.course, name });
  m = (await W(owner, "classMeta")).json;
  ids.term = m.terms[0].id; ids.alg = m.subjects[0].id; ids.phy = m.subjects[2].id; ids.P = m.classes[0].id; ids.Q = m.classes[1].id;
  eq((await W(ed, "classSetup", { kind: "class", course_id: ids.course, name: "R반" })).status, 403, "입력 권한은 설정 못 함");
  eq((await W(owner, "classSetup", { kind: "class", course_id: ids.course, name: "P반" })).status, 400, "이름 중복");
  eq((await call({ action: "classMeta", token: owner, ws: "yonsei" })).status, 403, "작업공간 B에는 수업 영역 없음");
}});

Deno.test({ name: "수업: 선생님 연락처 — 수업 화면이 받는 목록에 전화 · 비고는 없고 메일은 자기 줄에만(열람 · 입력 · 원장 모두) · 관리 › 선생님은 그대로", ...opts, fn: async () => {
  for (const [name, email] of [["가상 연락처 하나", "vw@test.kr"], ["가상 연락처 둘", "ed@test.kr"]]) {
    eq((await call({ action: "staffSave", token: owner, ws: "weiz", name, email, phone: "010-0000-1234", memo: "가상 비고 글", subjects: ["수학"] })).status, 200);
  }
  const row = (r: { json: J }, name: string) => (r.json.staff as J[]).find((x) => x.name === name)!;
  const seen = async (r: { status: number; json: J }, mine: string | null, why: string) => {
    eq(r.status, 200, why);
    for (const x of r.json.staff as J[]) ok(!("phone" in x) && !("memo" in x), why + ": 전화 · 비고 칸이 없음");
    eq((r.json.staff as J[]).filter((x) => x.email).map((x) => x.name), mine ? [mine] : [], why + ": 메일은 자기 줄에만");
    ok(!/010-0000-1234|가상 비고 글/.test(JSON.stringify(r.json)), why + ": 답 어디에도 전화 · 비고 글이 없음");
  };
  await seen(await W(vw, "classMeta"), "가상 연락처 하나", "열람");
  await seen(await W(ed, "classMeta"), "가상 연락처 둘", "입력");
  await seen(await W(owner, "classMeta"), null, "원장");
  // 설정을 저장한 뒤의 답도 같음(같은 목록을 다시 보냄)
  await seen(await W(owner, "classSetup", { kind: "subject", id: ids.phy, course_id: ids.course, name: "물리", category: "과학", sort: 0 }), null, "설정 저장 뒤");
  eq(row(await W(vw, "classMeta"), "가상 연락처 둘").subjects, ["수학"], "이름 · 과목은 그대로 보임");
  const org = await call({ action: "orgList", token: owner, ws: "weiz" });
  eq([row(org, "가상 연락처 둘").phone, row(org, "가상 연락처 둘").memo, row(org, "가상 연락처 둘").email], ["010-0000-1234", "가상 비고 글", "ed@test.kr"], "관리 › 선생님은 그대로");
  eq((await call({ action: "orgList", token: vw, ws: "weiz" })).status, 403, "관리 화면 목록은 열람만으로 못 받음");
  await sql`delete from org.staff where name in ('가상 연락처 하나', '가상 연락처 둘')`;
}});

Deno.test({ name: "수업: 시간표 요약 → 주차 일괄 생성 → 상세 수정·휴강", ...opts, fn: async () => {
  const cells = [{ class_id: ids.P, subject_id: ids.alg }, { class_id: ids.Q, subject_id: ids.phy }];
  eq((await W(vw, "slotSave", { term_id: ids.term, weekday: 6, start_t: "18:30", end_t: "21:30", cells })).status, 403, "열람은 못 고침");
  let d = (await W(ed, "slotSave", { term_id: ids.term, weekday: 6, start_t: "18:30", end_t: "21:30", cells })).json;
  d = (await W(ed, "slotSave", { term_id: ids.term, weekday: 0, start_t: "15:00", end_t: "18:00", cells })).json;
  eq(d.slots.map((s: J) => s.weekday), [6, 0], "토 다음 일");
  eq((await W(ed, "slotSave", { term_id: ids.term, weekday: 6, start_t: "25:00", cells })).status, 400, "시간 형식");
  for (const v of [{}, { start_t: "10:00" }, { end_t: "12:00" }]) eq([(await W(ed, "slotSave", { term_id: ids.term, weekday: 5, cells, ...v })).status, (await sql`select count(*)::int as n from class.slots where term_id = ${ids.term} and weekday = 5`)[0].n], [400, 0], "시각을 비운 시간대는 넣지 않음");
  // 끝 시각이 시작보다 이르거나 같으면 막음(시간대 · 회차 · 이미 뒤바뀐 시간대에서 회차 만들기). 휴강은 시각을 보지 않음
  for (const end_t of ["18:00", "19:00"]) {
    const x = await W(ed, "slotSave", { term_id: ids.term, weekday: 5, start_t: "19:00", end_t, cells });
    eq([x.status, x.json.code], [400, "bad_order"], `시간대 19:00~${end_t}`);
    const y = await W(ed, "sessionSave", { term_id: ids.term, on_date: "2026-08-21", start_t: "19:00", end_t, cells });
    eq([y.status, y.json.code], [400, "bad_order"], `회차 19:00~${end_t}`);
  }
  await sql`update class.slots set start_t = '19:00', end_t = '18:00' where term_id = ${ids.term} and weekday = 0`;
  eq((await W(ed, "sessionsFromSlots", { term_id: ids.term, week_label: "1주차", dates: { 6: "2026-08-22", 0: "2026-08-23" } })).json.code, "bad_order", "뒤바뀐 시간대는 회차로 퍼지지 않음");
  eq((await sql`select count(*)::int as n from class.sessions where term_id = ${ids.term}`)[0].n, 0, "하나도 만들지 않음");
  await sql`update class.slots set start_t = '15:00', end_t = '18:00' where term_id = ${ids.term} and weekday = 0`;
  eq((await W(ed, "sessionsFromSlots", { term_id: ids.term, week_label: "1주차", dates: { 6: "2026-08-22" } })).status, 400, "요일 날짜 모두 필요");
  eq((await W(ed, "sessionsFromSlots", { term_id: ids.term, week_label: "1주차", dates: { 6: "2026-08-23", 0: "2026-08-23" } })).status, 400, "요일 불일치");
  const r = (await W(ed, "sessionsFromSlots", { term_id: ids.term, week_label: "1주차", dates: { 6: "2026-08-22", 0: "2026-08-23" } })).json;
  eq(r.created, 2);
  eq(r.sessions.map((s: J) => [s.on_date, s.start_t, s.cells.length]), [["2026-08-22", "18:30", 2], ["2026-08-23", "15:00", 2]]);
  // 다시 누름·응답을 못 받아 다시 보냄(항목 128): 같은 날·같은 시각 회차는 건너뛰어 두 벌이 되지 않는다
  const again = (await W(ed, "sessionsFromSlots", { term_id: ids.term, week_label: "1주차", dates: { 6: "2026-08-22", 0: "2026-08-23" } })).json;
  eq([again.created, again.existed, again.filled, again.sessions.length], [0, 2, 0, 2], "다시 보내도 회차 둘 그대로");
  const s0 = r.sessions[0];
  const up = (await W(ed, "sessionSave", { term_id: ids.term, id: s0.id, ver: s0.ver, on_date: s0.on_date, start_t: "18:00", end_t: "21:00", week_label: "1주차", cells: [{ class_id: ids.P, subject_id: ids.phy }] })).json;
  eq(up.sessions[0].cells.length, 1);
  eq((await W(ed, "sessionSave", { term_id: ids.term, id: s0.id, ver: s0.ver, on_date: s0.on_date })).status, 409, "옛 ver 는 거절");
  const h = (await W(ed, "sessionSave", { term_id: ids.term, on_date: "2026-09-26", kind: "holiday", note: "추석 휴강", important: true, cells })).json;
  const hol = h.sessions.find((s: J) => s.kind === "holiday");
  eq([hol.note, hol.important, hol.cells.length], ["추석 휴강", true, 0]);
  eq((await W(ed, "sessionSave", { term_id: ids.term, on_date: "2026-09-27", cells: [{ class_id: 999999 }] })).status, 400, "다른 과정 반 거부");
  eq((await W(ed, "sessionDelete", { term_id: ids.term, id: hol.id })).json.sessions.length, 2);
}});

Deno.test({ name: "수업: 주차 일괄 생성 — 같은 시각 시간대 두 줄(반마다 줄)은 회차 둘 · 손으로 만든 회차가 있으면 빠진 반 칸만 채움 · 다시 보내도 그대로(검수 지적 1)", ...opts, fn: async () => {
  const T = ids.term, WED = "2026-08-26";
  const slot = async (start_t: string, end_t: string, cells: J[]) => (await W(ed, "slotSave", { term_id: T, weekday: 3, start_t, end_t, cells })).json;
  await slot("10:00", "11:00", [{ class_id: ids.P, subject_id: ids.alg }]);
  await slot("10:00", "11:00", [{ class_id: ids.Q, subject_id: ids.phy }]); // 같은 요일·같은 시각, 반만 다른 둘째 줄
  await slot("12:00", "13:00", [{ class_id: ids.P, subject_id: ids.alg }, { class_id: ids.Q, subject_id: ids.phy }]);
  // 손으로 먼저 만든 12시 회차(P반 칸만)
  eq((await W(ed, "sessionSave", { term_id: T, on_date: WED, start_t: "12:00", end_t: "13:00", week_label: "손", cells: [{ class_id: ids.P, subject_id: ids.phy }] })).status, 200);
  const dates = { 6: "2026-08-29", 0: "2026-08-30", 3: WED };
  const wed = (d: J) => (d.sessions as J[]).filter((s) => s.on_date === WED).map((s) => [s.start_t, s.cells.map((c: J) => [c.class_id, c.subject_id]).sort()]);
  const r = (await W(ed, "sessionsFromSlots", { term_id: T, week_label: "2주차", dates })).json;
  eq([r.created, r.existed, r.filled], [4, 1, 1], "토·일 둘 + 수 10시 둘 새로 · 12시는 있던 회차에 Q반 칸만 채움");
  eq(wed(r), [["10:00", [[ids.P, ids.alg]]], ["10:00", [[ids.Q, ids.phy]]], ["12:00", [[ids.P, ids.phy], [ids.Q, ids.phy]].sort()]],
    "10시 두 줄 모두 회차가 생기고 · 12시 회차의 P반 칸(손으로 고친 값)은 그대로");
  const again = (await W(ed, "sessionsFromSlots", { term_id: T, week_label: "2주차", dates })).json;
  eq([again.created, again.existed, again.filled], [0, 5, 0], "다시 보내도 새 회차·새 칸 없음");
  eq(wed(again), wed(r));
  // 다시 보내기 열쇠(항목 128): 새 시간대·새 회차·새 업무 일정은 같은 열쇠로 다시 보내도 하나만
  const nSlots = (d: J) => (d.slots as J[]).filter((s) => s.weekday === 3).length;
  const sk = { term_id: T, weekday: 3, start_t: "14:00", end_t: "15:00", cells: [], client_key: crypto.randomUUID() };
  const s1 = (await W(ed, "slotSave", sk)).json, s2 = (await W(ed, "slotSave", sk)).json;
  eq([nSlots(s1), nSlots(s2), s2.again], [4, 4, true]);
  const ek = { term_id: T, on_date: WED, start_t: "14:00", end_t: "15:00", week_label: "가상", cells: [], client_key: crypto.randomUUID() };
  const e1 = (await W(ed, "sessionSave", ek)).json, e2 = (await W(ed, "sessionSave", ek)).json;
  eq([wed(e1).length, wed(e2).length, e2.again], [4, 4, true]);
  const vk = { term_id: T, on_date: WED, title: "가상 다시 보낸 일정", client_key: crypto.randomUUID() };
  const v1 = (await W(ed, "eventSave", vk)).json, v2 = (await W(ed, "eventSave", vk)).json;
  const evs = (d: J) => (d.events as J[]).filter((x) => x.title === vk.title);
  eq([evs(v1).length, evs(v2).length, v2.again], [1, 1, true]);
  // 처음 것이 그사이 지워졌으면 같은 열쇠로 다시 보내도 '저장됨'이라 하지도(#168 확인 검수 N4) 되살리지도 않고 알림(2027-01-01), 새 열쇠면 들어감 — 시간대 · 회차 · 업무 일정
  const shut = async (act: string, b: J, what: string) => { const g = await W(ed, act, b); eq([g.status, g.json.code, g.json.sent_changed], [404, "not_found", true], what); b.client_key = crypto.randomUUID(); };
  const sid1 = (s1.slots as J[]).find((s) => s.weekday === 3 && s.start_t.startsWith("14:00"))!.id;
  eq((await W(ed, "slotDelete", { term_id: T, id: sid1 })).status, 200);
  await shut("slotSave", sk, "지운 시간대");
  const s3 = (await W(ed, "slotSave", sk)).json, s4 = (await W(ed, "slotSave", sk)).json;
  eq([nSlots(s3), s3.again ?? false, nSlots(s4), s4.again], [4, false, 4, true], "지운 시간대: 다시 = 새 시간대 하나");
  const eid1 = (e1.sessions as J[]).find((s) => s.on_date === WED && s.start_t.startsWith("14:00"))!.id;
  eq((await W(ed, "sessionDelete", { term_id: T, id: eid1 })).status, 200);
  await shut("sessionSave", ek, "지운 회차");
  const e3 = (await W(ed, "sessionSave", ek)).json, e4 = (await W(ed, "sessionSave", ek)).json;
  eq([wed(e3).length, e3.again ?? false, wed(e4).length, e4.again], [4, false, 4, true], "지운 회차: 다시 = 새 회차 하나");
  const v0 = (await W(ed, "eventSave", { term_id: T, remove: true, id: evs(v2)[0].id })).json;
  eq(evs(v0).length, 0);
  const gone = await W(ed, "eventSave", vk); eq([gone.status, gone.json.code, gone.json.sent_changed], [404, "not_found", true], "지운 일정: 되살리지 않고 알림");
  const v4 = (await W(ed, "eventSave", { ...vk, client_key: crypto.randomUUID() })).json;
  eq([evs(v4).length, v4.again ?? false], [1, false], "한 번 더 누르면(새 열쇠) 새 일정 하나");
  const last = (await W(ed, "eventSave", { term_id: T, remove: true, id: evs(v4)[0].id })).json;
  eq((await W(ed, "slotSave", { ...sk, client_key: "a b" })).status, 400, "틀린 열쇠");
  // 치움: 이 시험의 시간대·회차를 지워 뒤 시험(토·일 틀만 있다고 봄)에 섞이지 않게
  for (const s of (last.sessions as J[]).filter((s) => Object.values(dates).includes(s.on_date))) eq((await W(ed, "sessionDelete", { term_id: T, id: s.id })).status, 200);
  let d = last;
  for (const s of (d.slots as J[]).filter((s) => s.weekday === 3)) d = (await W(ed, "slotDelete", { term_id: T, id: s.id })).json;
  eq((d.slots as J[]).map((s) => s.weekday), [6, 0]);
}});

Deno.test({ name: "시간대 · 회차 삭제: 화면이 본 판이 낡았으면(시각이나 반 칸을 그사이 고침) 409 로 남김 · 판 없는 옛 화면은 전처럼 · 지운 반 칸 내용은 바뀐 내역에 남음", ...opts, fn: async () => {
  const T = ids.term, WED = "2026-07-01";
  const m = (await W(ed, "classMeta")).json, cls = (m.classes as J[]).find((c) => c.course_id === ids.course)!.id;
  const cell = { class_id: cls, subject_id: null, staff_id: null, note: "가상 처음 칸" };
  for (const [kind, del, cellSave, key, mk] of [
    ["slot", "slotDelete", "slotCellSave", "slots", { weekday: 3 }], ["session", "sessionDelete", "sessionCellSave", "sessions", { on_date: WED, week_label: "" }],
  ] as const) {
    const make = async () => ((await W(ed, `${kind}Save`, { term_id: T, start_t: "20:00", end_t: "21:00", cells: [cell], ...mk })).json[key] as J[]).find((x) => x.start_t.startsWith("20:00") && (x.weekday === 3 || x.on_date === WED))!;
    const a = await make();
    const c = (await W(ed, cellSave, { term_id: T, [`${kind}_id`]: a.id, class_id: cls, field: "note", value: "가상 못 본 칸", from: "가상 처음 칸" })).json;
    eq(c.ver, a.ver + 1);
    const r = await W(ed, del, { term_id: T, id: a.id, ver: a.ver });
    eq([r.status, r.json.code], [409, "conflict"], `${kind}: 낡은 판`);
    const left = ((await W(ed, "classTerm", { term_id: T })).json[key] as J[]).find((x) => x.id === a.id)!;
    eq(left.cells[0].note, "가상 못 본 칸", "줄과 칸이 남음");
    eq((await W(ed, del, { term_id: T, id: a.id, ver: true })).status, 400, "틀린 판");
    eq((await W(ed, del, { term_id: T, id: a.id, ver: c.ver })).status, 200, "지금 판이면 지움");
    const logs = (await W(ed, "classLog", { course_id: ids.course, term_id: T, screen: "timetable" })).json.rows as J[];
    eq(logs.some((x) => x.target === `${kind}_cell` && x.kind === "delete" && JSON.stringify(x.before).includes("가상 못 본 칸")), true, "지운 반 칸 내용이 바뀐 내역에");
    const b = await make();
    await W(ed, cellSave, { term_id: T, [`${kind}_id`]: b.id, class_id: cls, field: "note", value: "가상 옛 화면", from: "가상 처음 칸" });
    eq((await W(ed, del, { term_id: T, id: b.id })).status, 200, "판을 안 보내는 옛 화면은 전처럼");
  }
}});

Deno.test({ name: "수업: 주차 일괄 생성 — 있던 회차와 시간대는 반 칸이 겹치는 것끼리 짝지음(같은 반이 같은 시각 두 회차에 들어가지 않음) · 채운 반 칸은 바뀐 내역에 남음(#168 확인 검수 N1·N2)", ...opts, fn: async () => {
  const T = ids.term, WED = "2026-09-02";
  const slot = async (start_t: string, end_t: string, cells: J[]) => (await W(ed, "slotSave", { term_id: T, weekday: 3, start_t, end_t, cells })).json;
  // N1: 같은 시각 시간대가 P반·Q반 두 줄, 손으로 만든 회차에는 Q반 칸만
  await slot("10:00", "11:00", [{ class_id: ids.P, subject_id: ids.alg }]);
  await slot("10:00", "11:00", [{ class_id: ids.Q, subject_id: ids.phy }]);
  // N2: 한 줄에 P반·Q반, 손으로 만든 회차에는 P반 칸만 → Q반 칸을 채움
  await slot("12:00", "13:00", [{ class_id: ids.P, subject_id: ids.alg }, { class_id: ids.Q, subject_id: ids.phy }]);
  const hand = async (start_t: string, end_t: string, cells: J[]) => (await W(ed, "sessionSave", { term_id: T, on_date: WED, start_t, end_t, week_label: "손", cells })).json;
  await hand("10:00", "11:00", [{ class_id: ids.Q, subject_id: ids.phy }]);
  const h12 = await hand("12:00", "13:00", [{ class_id: ids.P, subject_id: ids.phy }]);
  const id10 = (h12.sessions as J[]).find((s) => s.on_date === WED && s.start_t.startsWith("10:00"))!.id;
  const id12 = (h12.sessions as J[]).find((s) => s.on_date === WED && s.start_t.startsWith("12:00"))!.id;
  const dates = { 6: "2026-09-05", 0: "2026-09-06", 3: WED };
  const r = (await W(ed, "sessionsFromSlots", { term_id: T, week_label: "3주차", dates })).json;
  const at = (d: J, hm: string) => (d.sessions as J[]).filter((s) => s.on_date === WED && s.start_t.startsWith(hm));
  const ten = at(r, "10:00");
  eq(ten.map((s) => [s.id === id10, s.cells.map((c: J) => c.class_id).sort()]).sort(), [[false, [ids.P]], [true, [ids.Q]]].sort(),
    "10시: 손으로 만든 회차(Q반)는 Q반 시간대와 짝, P반 시간대는 새 회차 — Q반이 10시 두 회차에 들어가지 않음");
  eq(ten.flatMap((s) => s.cells.map((c: J) => c.class_id)).filter((k: number) => k === ids.Q).length, 1, "Q반은 10시에 한 번");
  eq([r.created, r.existed, r.filled], [3, 2, 1], "토·일 둘 + 수 10시 P반 하나 새로 · 있던 10시·12시 · 12시에 Q반 칸 하나 채움");
  eq(at(r, "12:00").map((s) => s.cells.map((c: J) => [c.class_id, c.subject_id]).sort()), [[[ids.P, ids.phy], [ids.Q, ids.phy]].sort()], "12시: 손으로 고친 P반 칸은 그대로, Q반 칸만 채움");
  // N2: 채운 반 칸이 바뀐 내역(시간표)에 남는다 — 시간표 기록은 보기만(되돌리기 대상 아님, class/log.ts 총괄 결정 7)
  const lg = (await W(ed, "classLog", { term_id: T, screen: "timetable", session_id: id12 })).json;
  const filledLog = (lg.rows as J[]).filter((x) => x.target === "session_cell" && x.kind === "add" && x.class_id === ids.Q);
  eq(filledLog.length, 1, "채운 Q반 칸 기록 한 줄");
  eq([filledLog[0].session_id, filledLog[0].can_undo], [id12, false]);
  const again = (await W(ed, "sessionsFromSlots", { term_id: T, week_label: "3주차", dates })).json;
  eq([again.created, again.existed, again.filled], [0, 5, 0], "다시 보내도 새 회차·새 칸·새 기록 없음");
  eq((await W(ed, "classLog", { term_id: T, screen: "timetable", session_id: id12 })).json.rows.filter((x: J) => x.target === "session_cell" && x.kind === "add" && x.class_id === ids.Q).length, 1);
  // 치움
  for (const s of (again.sessions as J[]).filter((s) => Object.values(dates).includes(s.on_date))) eq((await W(ed, "sessionDelete", { term_id: T, id: s.id })).status, 200);
  let d = (await W(ed, "classTerm", { term_id: T })).json;
  for (const s of (d.slots as J[]).filter((s) => s.weekday === 3)) d = (await W(ed, "slotDelete", { term_id: T, id: s.id })).json;
  eq((d.slots as J[]).map((s) => s.weekday), [6, 0]);
}});

Deno.test({ name: "수업: 주차 이름 바꾸기 — '같이 바꾸기'면 같은 주차 다른 회차도, 아니면 그 회차만", ...opts, fn: async () => {
  const r = (await W(ed, "sessionsFromSlots", { term_id: ids.term, week_label: "9주차", dates: { 6: "2026-10-24", 0: "2026-10-25" } })).json;
  const [sat, sun] = r.sessions.filter((s: J) => s.week_label === "9주차");
  const body = (s: J, label: string, rename?: boolean) => ({ term_id: ids.term, id: s.id, ver: s.ver, on_date: s.on_date, start_t: s.start_t, end_t: s.end_t, week_label: label, cells: s.cells, ...(rename == null ? {} : { rename_week: rename }) });
  let d = (await W(ed, "sessionSave", body(sat, "첫주", true))).json;
  eq(d.renamed, 1);
  eq(d.sessions.filter((s: J) => ["2026-10-24", "2026-10-25"].includes(s.on_date)).map((s: J) => s.week_label), ["첫주", "첫주"], "토·일 모두 바뀜");
  eq(d.sessions.filter((s: J) => s.week_label === "1주차").length, 2, "다른 주차는 그대로");
  const sun2 = d.sessions.find((s: J) => s.id === sun.id);
  eq(sun2.ver, sun.ver + 1, "같이 바뀐 회차도 판(ver)이 올라 옛 화면의 저장은 거절됨");
  d = (await W(ed, "sessionSave", body(sun2, "둘째주", false))).json;
  eq([d.renamed, d.sessions.find((s: J) => s.id === sat.id).week_label], [0, "첫주"], "'이 회차만'이면 그 회차만");
  const sat3 = d.sessions.find((s: J) => s.id === sat.id);
  d = (await W(ed, "sessionSave", body(sat3, "", true))).json;
  const sat4 = d.sessions.find((s: J) => s.id === sat.id);
  eq((await W(ed, "sessionSave", body(sat4, "셋째주", true))).json.renamed, 0, "빈 이름(날짜로 묶음)은 묶음이 아니라 다른 빈 이름 회차는 바꾸지 않음");
}});

Deno.test({ name: "수업: 주차 이름 고치기 — 진도에서 고치면 회차가, 회차에서 모두 고치면 진도 주차가 따라가 점수 · 진도 글이 안 떨어짐", ...opts, fn: async () => {
  const TT = ids.term;
  const mk = async (on: string, label: string) => { const d = (await W(ed, "sessionSave", { term_id: TT, on_date: on, start_t: "06:00", end_t: "07:00", week_label: label, cells: [] })).json; return d.sessions.find((s: J) => s.on_date === on && s.start_t === "06:00"); };
  const get = async () => (await W(ed, "classTerm", { term_id: TT })).json;
  const wk = (d: J, label: string) => d.weeks.filter((w: J) => w.label === label).map((w: J) => [w.id, w.category]);
  const db = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 1, onnotice: () => {} });
  const linked = async (id: number) => (await db`select week_id::int as w from class.sessions where id = ${id}`)[0].w;
  const a = await mk("2026-10-05", "이름가"), b = await mk("2026-10-06", "이름가");
  await W(ed, "weekSave", { term_id: TT, category: "과학", label: "이름가" });
  let d = await get();
  const [[mw], [sw]] = [d.weeks.filter((w: J) => w.label === "이름가" && w.category === "수학"), d.weeks.filter((w: J) => w.label === "이름가" && w.category === "과학")];
  // 진도에서 고침 → 회차 둘 · 과학 주차도 같은 이름, 붙어 있는 주차는 그대로
  let r = await W(ed, "weekSave", { term_id: TT, category: "수학", id: mw.id, label: "이름나" });
  eq([r.status, r.json.renamed], [200, 2]);
  d = await get();
  eq([wk(d, "이름가"), wk(d, "이름나").sort()], [[], [[mw.id, "수학"], [sw.id, "과학"]].sort()]);
  eq(d.sessions.filter((s: J) => [a.id, b.id].includes(s.id)).map((s: J) => [s.week_label, s.ver]), [["이름나", a.ver + 1], ["이름나", b.ver + 1]]);
  eq([await linked(a.id), await linked(b.id)], [mw.id, mw.id]);
  // 이미 있는 이름 · 빈 이름으로는 못 고침(두 주가 섞이거나 떨어짐) — 아무것도 안 바뀜
  await W(ed, "weekSave", { term_id: TT, category: "수학", label: "이름다" });
  for (const label of ["이름다", ""]) eq((await W(ed, "weekSave", { term_id: TT, category: "수학", id: mw.id, label })).status, 400);
  eq(wk(await get(), "이름나").length, 2);
  // 회차에서 '같이 바꾸기' → 새 주차를 만들지 않고 그 주차 이름만
  const cur = async (id: number) => (await get()).sessions.find((s: J) => s.id === id);
  const save = async (id: number, label: string, rename: boolean) => { const s = await cur(id); r = await W(ed, "sessionSave", { term_id: TT, id, ver: s.ver, on_date: s.on_date, start_t: s.start_t, end_t: s.end_t, week_label: label, rename_week: rename }); eq(r.status, 200, JSON.stringify(r.json)); };
  await save(a.id, "이름라", true);
  d = await get();
  eq([wk(d, "이름나"), wk(d, "이름라").sort()], [[], [[mw.id, "수학"], [sw.id, "과학"]].sort()]);
  eq([await linked(a.id), await linked(b.id)], [mw.id, mw.id]);
  // '이 회차만' → 남은 회차가 있으니 옛 주차는 그대로, 새 이름은 새 주차
  await save(a.id, "이름마", false);
  d = await get();
  eq([wk(d, "이름라").length, wk(d, "이름마").map((x: J) => x[1])], [2, ["수학"]]);
  eq(await linked(b.id), mw.id);
  // 이미 있는 주차로 옮김 → 옛 주차는 이름을 바꾸지 않고 남김
  await save(b.id, "이름마", false);
  d = await get();
  eq([wk(d, "이름라").length, wk(d, "이름마").length, await linked(b.id) === await linked(a.id)], [2, 1, true]);
  // 치움
  await db.end();
  for (const s of [a, b]) await W(ed, "sessionDelete", { term_id: TT, id: s.id });
  for (const w of (await get()).weeks.filter((x: J) => x.label.startsWith("이름"))) await W(ed, "weekSave", { term_id: TT, category: w.category, id: w.id, remove: true });
}});

Deno.test({ name: "수업: 같은 주의 두 회차를 두 분이 동시에 '같이 바꾸기' — 교착(서버 오류) 없이 하나는 저장, 하나는 '먼저 고침'(20번)", ...opts, fn: async () => {
  const save = (s: J, to: string) => W(ed, "sessionSave", { term_id: ids.term, id: s.id, ver: s.ver, on_date: s.on_date, start_t: s.start_t, end_t: s.end_t, week_label: to, cells: s.cells, rename_week: true });
  await race(["sessionSave"], {
    rounds: 20, statuses: [200, 409],
    setup: async (i) => {
      const lab = `동시${i}`;
      const d1 = new Date(Date.UTC(2027, 0, 2 + i * 7)).toISOString().slice(0, 10), d2 = new Date(Date.UTC(2027, 0, 3 + i * 7)).toISOString().slice(0, 10);
      const r = (await W(ed, "sessionsFromSlots", { term_id: ids.term, week_label: lab, dates: { 6: d1, 0: d2 } })).json;
      return { lab, two: r.sessions.filter((s: J) => s.week_label === lab) as J[] };
    },
    calls: [({ lab, two }) => save(two[0], `${lab}가`), ({ lab, two }) => save(two[1], `${lab}나`)],
    check: async (_, { two: [a, b] }) => {
      const t = (await W(ed, "classTerm", { term_id: ids.term })).json.sessions.filter((s: J) => s.id === a.id || s.id === b.id).map((s: J) => s.week_label);
      eq(t[0], t[1], "두 회차 주차 이름이 같음");
    },
  });
}});

Deno.test({ name: "수업: 진도 주차·칸 저장(동시 수정 막기)·업무 일정", ...opts, fn: async () => {
  // 앞 시험의 시간표 회차 주차 이름('1주차' 등)으로 진도 주차가 이미 같이 생겨 있다(총괄 결정 12-21 — timetable.ts ensureWeek). 여기서는 더한 둘만 본다
  const pre = (await W(vw, "classTerm", { term_id: ids.term })).json.weeks as J[];
  ok(pre.some((w) => w.category === "수학" && w.label === "1주차"), "시간표 '1주차'로 같이 생긴 진도 주차");
  const top = Math.max(0, ...pre.filter((w) => w.category === "수학").map((w) => w.no as number));
  let d = (await W(ed, "weekSave", { term_id: ids.term, category: "수학" })).json;
  d = (await W(ed, "weekSave", { term_id: ids.term, category: "수학" })).json;
  const add = (d.weeks as J[]).filter((w) => !pre.some((p) => p.id === w.id));
  eq(add.map((w: J) => w.label), [`${top + 1}주차`, `${top + 2}주차`], "이름을 비우면 'N주차'");
  const wk = add[0].id;
  eq((await W(ed, "currSave", { week_id: wk, subject_id: ids.alg, class_id: ids.P, content: "S-Core 1", ver: 0 })).json.ver, 1);
  eq((await W(ed, "currSave", { week_id: wk, subject_id: ids.alg, class_id: ids.P, content: "덮어쓰기", ver: 0 })).status, 409);
  eq((await W(ed, "currSave", { week_id: wk, subject_id: ids.alg, class_id: ids.P, content: "S-Core 2", ver: 1, important: true })).json.ver, 2);
  d = (await W(vw, "classTerm", { term_id: ids.term })).json;
  eq(d.curriculum.map((c: J) => [c.content, c.important]), [["S-Core 2", true]]);
  d = (await W(ed, "weekSave", { term_id: ids.term, category: "수학", id: wk, remove: true })).json;
  eq([d.weeks.length, d.curriculum.length], [pre.length + 1, 0], "주차 지우면 진도도 지움");
  d = (await W(ed, "eventSave", { term_id: ids.term, on_date: "2026-07-21", title: "수학팀 대면회의" })).json;
  const ev = d.events[0];
  d = (await W(ed, "eventSave", { term_id: ids.term, id: ev.id, ver: ev.ver, on_date: ev.on_date, title: ev.title, status: "done" })).json;
  eq(d.events[0].status, "done");
  const old = await W(ed, "eventSave", { term_id: ids.term, id: ev.id, remove: true, ver: ev.ver });
  eq([old.status, old.json.code, (await W(vw, "classTerm", { term_id: ids.term })).json.events.length], [409, "conflict", 1], "본 뒤 고쳐진 일정은 삭제하지 않음");
  eq((await W(ed, "eventSave", { term_id: ids.term, id: ev.id, remove: true, ver: d.events[0].ver })).json.events.length, 0, "본 그대로면 삭제");
  const ev2 = (await W(ed, "eventSave", { term_id: ids.term, on_date: "2026-07-22", title: "옛 화면" })).json.events[0];
  eq((await W(ed, "eventSave", { term_id: ids.term, id: ev2.id, remove: true })).json.events.length, 0, "판을 보내지 않는 옛 화면은 전처럼");
}});

Deno.test({ name: "수업: 수강생 추가·반 배정·총점 자동", ...opts, fn: async () => {
  await call({ action: "userSave", token: owner, email: "ed@test.kr", status: "approved", memberships: [
    { workspace_id: "weiz", area: "class", role: "editor" }, { workspace_id: "weiz", area: "students", role: "editor" }] });
  const st = (await W(ed, "studentSave", { name: "홍길동", school_name: "소라중" })).json;
  ok(st.id);
  eq((await W(ed, "rosterCandidates", { course_id: ids.course, q: "홍" })).json.rows.length, 1);
  let d = (await W(ed, "rosterAdd", { course_id: ids.course, student_ids: [st.id] })).json;
  eq(d.rows.length, 1);
  eq((await W(ed, "rosterCandidates", { course_id: ids.course, q: "홍" })).json.rows.length, 0, "이미 넣은 학생은 후보에서 빠짐");
  const r = d.rows[0];
  d = (await W(ed, "rosterSave", { course_id: ids.course, student_id: st.id, ver: r.ver, class_id: ids.Q, scores: { alg: 43.5, geo: 42, com: 43 } })).json;
  eq(d.scores.total, 128.5);
  eq((await W(ed, "rosterSave", { course_id: ids.course, student_id: st.id, ver: r.ver, class_id: ids.P })).status, 409);
  eq((await W(ed, "rosterSave", { course_id: ids.course, student_id: st.id, ver: d.ver, scores: { alg: -1 } })).status, 400);
  eq((await W(vw, "rosterList", { course_id: ids.course })).json.rows[0].class_id, ids.Q);
}});

Deno.test({ name: "수업: 같은 이름 구별 글 — 학교가 다르면 학교, 같으면 센터, 그것도 같으면 첫째부터 번호 · 하나뿐인 이름은 없음 · 명부와 학기 자료가 같음", ...opts, fn: async () => {
  const { sameNameTags } = await import("../../supabase/functions/api/lib/same_name.ts");
  const n = (id: string, name: string, name_no = 0, school = "", center = "") => ({ id, name, name_no, school, center });
  eq(sameNameTags([n("a", "가"), n("b", "나", 1, "갑중"), n("c", "나", 2, "갑중"), n("d", "다", 0, "갑중"), n("e", "다"), n("f", "라", 0, "갑중", "센터 1"), n("g", "라", 0, "갑중", "센터 2"),
    n("h", "마", 0, "갑중"), n("i", "마", 2, "갑중"), n("j", "마", 0, "을중")]),
  { b: "(1)", c: "(2)", d: "(갑중)", e: "(학교 없음)", f: "(센터 1)", g: "(센터 2)", h: "(갑중 · 1)", i: "(갑중 · 2)", j: "(을중)" });
  // 명부 '동명이인으로 새로'는 0 · 1 로 저장한다 → 둘 다 '1'이 되지 않게 차례로. 번호까지 같은 둘(하나를 보관한 뒤 새로 등록)도 갈린다. 받은 차례는 상관없다
  const old = (x: ReturnType<typeof n>) => ({ ...x, listed: false });
  const twins = [n("a", "가", 1, "갑중"), n("b", "가", 0, "갑중"), n("d", "나", 0, "갑중"), n("c", "나", 0, "갑중")];
  const got = { a: "(2)", b: "(1)", c: "(1)", d: "(2)" };
  const sorted = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).sort());
  eq(sorted(sameNameTags(twins)), got); eq(sorted(sameNameTags([...twins].reverse())), got, "명단 차례를 바꿔도 같은 번호");
  eq(sameNameTags([n("a", "가", 2, "갑중"), n("b", "가", 3, "을중"), n("c", "나", 1)]), { a: "(갑중)", b: "(을중)" }, "학교로 갈리면 번호 없음 · 하나뿐이면 저장된 번호가 있어도 없음");
  eq(sameNameTags([n("a", "가", 0, "갑중"), n("b", "가", 3, "갑중"), n("c", "가", 5, "갑중")]), { a: "(1)", b: "(2)", c: "(3)" }, "저장된 번호가 띄엄띄엄이어도 1 부터");
  // 저장된 번호는 만든 길마다 다르다(학생 등록 0 · 1 · 2, 내신 이름 칸의 새 학생 0 · 2 · 3) — 보이는 번호는 같다
  for (const nos of [[0, 1, 2], [0, 2, 3], [1, 2, 3]]) eq(sameNameTags(nos.map((no, i) => n("abc"[i], "가", no, "갑중"))), { a: "(1)", b: "(2)", c: "(3)" }, `저장된 번호 ${nos}`);
  eq(sameNameTags([old(n("a", "가", 0, "갑중")), n("b", "가", 1, "갑중"), old(n("c", "가", 0, "을중"))]), { b: "(2)" }, "명단에 혼자여도 명부에 같은 학생이 있으면 같은 번호 · 학교는 명단 안에서만");
  const st: string[] = [];
  for (const school_name of ["가상갑중", "가상을중"]) st.push((await W(owner, "studentSave", { name: "가상구별", school_name })).json.id);
  const want = { [st[0]]: "(가상갑중)", [st[1]]: "(가상을중)" };
  eq((await W(ed, "rosterAdd", { course_id: ids.course, student_ids: st })).json.same, want);
  eq((await W(vw, "classTerm", { term_id: ids.term })).json.same, want);
  // 표의 '학교' 칸: 학기 자료와 명부가 같은 학교를 보냄 · 학교가 빈 학생은 싣지 않음
  const bare = (await W(owner, "studentSave", { name: "가상학교빈", school_name: "" })).json.id;
  await W(ed, "rosterAdd", { course_id: ids.course, student_ids: [bare] });
  for (const x of [(await W(vw, "classTerm", { term_id: ids.term })).json.schools, (await W(vw, "rosterList", { course_id: ids.course })).json.schools]) eq([x[st[0]], x[st[1]], bare in x], ["가상갑중", "가상을중", false]);
  await sql`delete from class.enrollments where student_id = ${bare}::uuid`;
  // 이름 · 학교 · 센터가 모두 같은 둘(명부 번호 0 · 1): 과정에 둘째만 있어도 (2) · 엑셀 백업과 바뀐 내역도 같은 글 · 첫째가 그만둬도 번호 그대로
  for (const name_no of [0, 1]) st.push((await W(owner, "studentSave", { name: "가상쌍둥", school_name: "가상갑중", name_no })).json.id);
  eq((await W(ed, "rosterAdd", { course_id: ids.course, student_ids: [st[3]] })).json.same, { ...want, [st[3]]: "(2)" });
  const both = { ...want, [st[2]]: "(1)", [st[3]]: "(2)" };
  eq((await W(ed, "rosterAdd", { course_id: ids.course, student_ids: [st[2]] })).json.same, both);
  // 같은 명단이면 과정 번호로 부르든 학생 번호 목록으로 부르든(모의고사 · 내신) 같은 글
  const { sameNames, sameNamesOf } = await import("../../supabase/functions/api/lib/same_name.ts"), tx = sql as unknown as Parameters<typeof sameNames>[0];
  const course = (await sql`select student_id::text as id from class.enrollments where course_id = ${ids.course}`).map((r) => r.id as string);
  eq([await sameNames(tx, ids.course), await sameNamesOf(tx, course)], [both, both]);
  const twin = (L: unknown[]) => L.filter((x) => String(x).startsWith("가상쌍둥")).sort();
  const sheet = (await W(owner, "weeklyBackup", { term_id: ids.term })).json.sheets.find((x: J) => x.name === "학생").rows as unknown[][];
  eq(twin(sheet.map((r) => r[0])), ["가상쌍둥 (1)", "가상쌍둥 (2)"], "엑셀 백업");
  eq(twin((await W(owner, "classLog", { course_id: ids.course, screen: "roster" })).json.rows.map((x: J) => x.name)), ["가상쌍둥 (1)", "가상쌍둥 (2)"], "바뀐 내역");
  const ver = (await W(ed, "rosterList", { course_id: ids.course })).json.rows.find((x: J) => x.student_id === st[2]).ver;
  eq((await W(ed, "rosterSave", { course_id: ids.course, student_id: st[2], ver, status: "left" })).status, 200);
  eq((await W(vw, "classTerm", { term_id: ids.term })).json.same, both, "그만둔 학생도 셈");
  // 셋째(저장 2): 후보 목록에도 같은 차례로 센 번호가 실림. 과정에 없는 첫째 노릇의 학생을 보관해도 남은 학생의 번호는 그대로
  st.push((await W(owner, "studentSave", { name: "가상쌍둥", school_name: "가상갑중", name_no: 2 })).json.id);
  eq((await W(ed, "rosterCandidates", { course_id: ids.course, q: "가상쌍둥" })).json.rows.map((x: J) => [x.id, x.name_no, x.same_no]), [[st[4], 2, 3]], "후보의 번호");
  await sql`delete from class.enrollments where student_id = ${st[2]}::uuid`;
  await sql`update people.students set status = 'archived' where id = ${st[2]}::uuid`;
  eq((await W(vw, "classTerm", { term_id: ids.term })).json.same, { ...want, [st[3]]: "(2)" }, "보관한 학생도 셈");
  eq((await W(ed, "rosterCandidates", { course_id: ids.course, q: "가상쌍둥" })).json.rows.map((x: J) => x.same_no), [3], "보관 뒤 후보의 번호");
  // 같은 학생 확인에서 합치면서 보관된 줄(확인 건의 decision.archived)은 실제로 한 사람이라 세지 않는다. 확인 건을 되돌리면(open) 다시 센다
  const [mq] = await sql`insert into people.merge_queue (workspace_id, source, source_key, status, payload)
    select workspace_id, 'mock', 'same_name_test', 'done', jsonb_build_object('decision', jsonb_build_object('kind', 'same', 'archived', id::text)) from people.students where id = ${st[2]}::uuid returning id`;
  eq((await W(vw, "classTerm", { term_id: ids.term })).json.same, { ...want, [st[3]]: "(1)" }, "합쳐져 보관된 줄은 안 셈");
  await sql`update people.merge_queue set status = 'open', payload = payload - 'decision' where id = ${mq.id}`;
  eq((await W(vw, "classTerm", { term_id: ids.term })).json.same, { ...want, [st[3]]: "(2)" }, "되돌린 뒤");
  await sql`delete from people.merge_queue where id = ${mq.id}`;
  await sql`delete from class.enrollments where student_id = any(${st}::uuid[])`;
}});

Deno.test({ name: "수업: 과목·반 지우기 — 쓰인 곳이 있으면 숨기기, 수강 중 학생이 있는 반은 막기", ...opts, fn: async () => {
  // Q반에는 수강 중인 학생(홍길동)이 있다 → 지우기·숨기기(목록에 보이기 끄기) 모두 거절, 반은 그대로
  const rm = await W(owner, "classSetup", { kind: "class", course_id: ids.course, id: ids.Q, remove: true });
  eq([rm.status, rm.json.code], [400, "class_has_students"], "학생이 남은 반은 숨기지 못함");
  ok(String(rm.json.error).includes("1명"), "몇 명인지 알려 줌");
  eq((await W(owner, "classSetup", { kind: "class", course_id: ids.course, id: ids.Q, name: "Q반", active: false })).json.code, "class_has_students", "고치기 창에서 숨겨도 막음");
  eq((await W(owner, "classMeta")).json.classes.find((c: J) => c.id === ids.Q).active, true);
  // 학생을 P반으로 옮긴 뒤에는 숨기기(시간표·진도가 묶여 있으므로 지우지는 않음)
  const row = (await W(ed, "rosterList", { course_id: ids.course })).json.rows[0];
  ids.stu = row.student_id;
  eq((await W(ed, "rosterSave", { course_id: ids.course, student_id: row.student_id, ver: row.ver, class_id: ids.P, scores: row.scores })).status, 200);
  eq((await W(owner, "classSetup", { kind: "class", course_id: ids.course, id: ids.Q, remove: true })).json.result, "hidden");
  // 숨긴 반: 수강 중으로 새로 배정 못 함, 그 반에서 '수강 중'으로 되돌리기도 못 함(그만둔 학생으로 두는 것은 됨)
  const rowOf = async () => (await W(ed, "rosterList", { course_id: ids.course })).json.rows[0];
  let rw = await rowOf();
  const hid = await W(ed, "rosterSave", { course_id: ids.course, student_id: rw.student_id, ver: rw.ver, class_id: ids.Q, scores: rw.scores });
  eq([hid.status, hid.json.code], [400, "class_hidden"], "숨긴 반으로 배정 막음");
  eq((await W(ed, "rosterSave", { course_id: ids.course, student_id: rw.student_id, ver: rw.ver, class_id: ids.Q, scores: rw.scores, status: "left" })).status, 200, "그만둔 학생으로는 둘 수 있음");
  rw = await rowOf();
  const back = await W(ed, "rosterSave", { course_id: ids.course, student_id: rw.student_id, ver: rw.ver, class_id: ids.Q, scores: rw.scores, status: "active" });
  eq([back.status, back.json.code], [400, "class_hidden"], "숨긴 반에서 수강 중 복귀 막음");
  eq((await W(ed, "rosterSave", { course_id: ids.course, student_id: rw.student_id, ver: rw.ver, class_id: ids.P, scores: rw.scores, status: "active" })).status, 200, "보이는 반으로는 복귀");
  await W(owner, "classSetup", { kind: "class", course_id: ids.course, name: "Z반" });
  const z = (await W(owner, "classMeta")).json.classes.find((c: J) => c.name === "Z반");
  eq((await W(owner, "classSetup", { kind: "class", course_id: ids.course, id: z.id, remove: true })).json.result, "deleted");
  eq((await W(owner, "classSetup", { kind: "term", course_id: ids.course, id: ids.term, remove: true })).status, 400, "시간표 있는 학기는 못 지움");
  // 조치 기록에만 쓰인 과목: 지우면 기록의 과목이 비므로 숨기기
  await W(owner, "classSetup", { kind: "subject", course_id: ids.course, name: "화학", category: "과학" });
  const chem = (await W(owner, "classMeta")).json.subjects.find((x: J) => x.name === "화학");
  eq((await W(owner, "followupSave", { term_id: ids.term, student_id: ids.stu, subject_id: chem.id, on_date: "2026-09-01", kind: "보충수업", body: "화학 보충" })).status, 200);
  eq((await W(owner, "classSetup", { kind: "subject", course_id: ids.course, id: chem.id, remove: true })).json.result, "hidden", "조치에 쓰인 과목은 숨기기");
  // 시간표 · 진도가 없어도 묶인 것(여기선 조치 기록)이 있는 학기는 지우지 않고 무엇이 몇 개인지 말한다 — 지우면 함께 사라지므로(지우기 훑기 12-23). 빈 학기는 지워짐
  await W(owner, "classSetup", { kind: "term", course_id: ids.course, name: "가상 빈 학기" });
  await W(owner, "classSetup", { kind: "term", course_id: ids.course, name: "가상 조치 학기" });
  const tl = (await W(owner, "classMeta")).json.terms as J[], t0 = tl.find((x) => x.name === "가상 빈 학기")!, t1 = tl.find((x) => x.name === "가상 조치 학기")!;
  const fu = await W(owner, "followupSave", { term_id: t1.id, student_id: ids.stu, on_date: "2026-09-02", kind: "보충수업", body: "가상 보충" });
  eq(fu.status, 200);
  const tu = (await W(owner, "classUsage", { course_id: ids.course })).json.terms as J[];
  eq([tu.find((x) => x.id === t0.id)!.n, tu.find((x) => x.id === t1.id)!.text], [0, "조치 기록 1"], "학기에 묶인 것 수");
  const tr = await W(owner, "classSetup", { kind: "term", course_id: ids.course, id: t1.id, remove: true });
  eq([tr.status, tr.json.error], [400, "이 학기에 묶인 자료가 있어 삭제할 수 없습니다: 조치 기록 1. 자료를 남기려면 학기를 그대로 두세요."]);
  // 요일 틀 시간대만 있는 학기도 지우지 않음(전에는 시간대까지 말없이 함께 지워짐) → 시간대를 빼면 빈 학기
  const sl = (await W(owner, "slotSave", { term_id: t0.id, weekday: 6, start_t: "10:00", end_t: "12:00", cells: [] })).json.slots[0];
  eq(((await W(owner, "classUsage", { course_id: ids.course })).json.terms as J[]).find((x) => x.id === t0.id)!.text, "시간표 시간대 1");
  const ts = await W(owner, "classSetup", { kind: "term", course_id: ids.course, id: t0.id, remove: true });
  eq([ts.status, ts.json.error], [400, "이 학기에 묶인 자료가 있어 삭제할 수 없습니다: 시간표 시간대 1. 자료를 남기려면 학기를 그대로 두세요."]);
  eq((await W(owner, "slotDelete", { term_id: t0.id, id: sl.id, ver: sl.ver })).status, 200);
  eq((await W(owner, "classSetup", { kind: "term", course_id: ids.course, id: t0.id, remove: true })).status, 200, "빈 학기는 지워짐");
  eq((await W(owner, "followupDelete", { id: fu.json.id })).status, 200); // 뒤 시험(반 묶인 자료 건수)의 조치 수를 바꾸지 않게 지움
}});

Deno.test({ name: "수업: 반 이름·약어 바꾸기(감사 기록)·묶인 자료 건수·순서·시간표 요약만 있는 반도 숨기기", ...opts, fn: async () => {
  const meta = async () => (await W(owner, "classMeta")).json;
  const p = (await meta()).classes.find((c: J) => c.id === ids.P);
  eq(p.short, "", "약어는 처음에 비어 있음");
  // 이름·약어 바꾸기: 같은 id 그대로, 기존 기록(반편성)에 새 이름이 바로 보임
  eq((await W(ed, "classSetup", { kind: "class", course_id: ids.course, id: ids.P, name: "W1반", short: "W1" })).status, 403, "입력 권한은 이름 못 바꿈");
  eq((await W(owner, "classSetup", { kind: "class", course_id: ids.course, id: ids.P, name: "W1반", short: "W1 너무 긴 약어입니다", sort: p.sort })).status, 400, "약어가 10자를 넘으면 자르지 않고 거절");
  const p1 = (await meta()).classes.find((c: J) => c.id === ids.P);
  eq([p1.name, p1.short], [p.name, ""], "거절되면 이름·약어가 그대로");
  eq((await W(owner, "classSetup", { kind: "class", course_id: ids.course, id: ids.P, name: "W1반", short: "W1 너무 긴 약어", sort: p.sort })).status, 200);
  const p2 = (await meta()).classes.find((c: J) => c.id === ids.P);
  eq([p2.name, p2.short], ["W1반", "W1 너무 긴 약어"], "약어는 10자까지");
  await W(owner, "classSetup", { kind: "class", course_id: ids.course, id: ids.P, name: "W1반", short: "W1", sort: p.sort });
  await W(owner, "classSetup", { kind: "class", course_id: ids.course, id: ids.P, name: "W1반", sort: p.sort }); // 약어를 안 보내면 그대로
  eq((await meta()).classes.find((c: J) => c.id === ids.P).short, "W1");
  const logs = (await W(owner, "logList", { filter_action: "반 이름 바꿈" })).json.rows;
  eq(logs.length, 2, "이름·약어가 바뀐 두 번만 기록(그대로 저장은 기록 없음)");
  eq(logs.at(-1).detail.from, { name: "P반", short: "" });
  eq(logs[0].detail.to, { name: "W1반", short: "W1" });
  // 묶인 자료 건수
  eq((await W(ed, "classUsage", { course_id: ids.course })).status, 403);
  const u = (await W(owner, "classUsage", { course_id: ids.course })).json.usage;
  const uq = u.find((x: J) => x.id === ids.Q), up = u.find((x: J) => x.id === ids.P);
  ok(uq.students === 0 && uq.slots >= 1 && uq.sessions >= 1, "Q반: 학생은 옮겼고 시간표 요약·상세가 묶여 있음");
  ok(up.students === 1 && up.followups === 1, "P반: 옮긴 학생 1명·조치 1건");
  // 보기 권한·다른 작업공간은 거절
  eq((await W(vw, "classUsage", { course_id: ids.course })).status, 403, "보기 권한은 건수 못 봄");
  eq((await W(vw, "classOrder", { course_id: ids.course, ids: [ids.P, ids.Q] })).status, 403, "보기 권한은 순서 못 바꿈");
  eq((await W(vw, "classSetup", { kind: "class", course_id: ids.course, id: ids.P, name: "X반" })).status, 403, "보기 권한은 이름 못 바꿈");
  for (const a of ["classUsage", "classOrder", "classSetup"]) {
    eq((await call({ action: a, token: owner, ws: "yonsei", course_id: ids.course, kind: "class", id: ids.P, name: "X반", ids: [ids.P] })).status, 403, `다른 작업공간(작업공간 B)에서 ${a} 거절`);
  }
  // 순서 바꾸기: 이 과정의 반 전부를 한 번씩
  const all = (await meta()).classes.filter((c: J) => c.course_id === ids.course).map((c: J) => c.id as number);
  eq((await W(owner, "classOrder", { course_id: ids.course, ids: all.slice(1) })).status, 409, "일부만 보내면(그사이 반이 늘어남) 거절");
  eq((await W(owner, "classOrder", { course_id: ids.course, ids: [all[0], all[0], ...all.slice(2)] })).status, 400, "중복 거절");
  const rev = [...all].reverse();
  eq((await W(owner, "classOrder", { course_id: ids.course, ids: rev })).json.classes.filter((c: J) => c.course_id === ids.course).map((c: J) => c.id), rev);
  // 시간표 요약 칸만 있는 반: 예전에는 지우면 요약 칸이 함께 사라졌다 → 이제는 숨기기
  await W(owner, "classSetup", { kind: "class", course_id: ids.course, name: "S반" });
  const s = (await meta()).classes.find((c: J) => c.name === "S반");
  const d = (await W(ed, "classTerm", { term_id: ids.term })).json;
  const slot = d.slots[0];
  await W(ed, "slotSave", { term_id: ids.term, id: slot.id, ver: slot.ver, weekday: slot.weekday, start_t: slot.start_t, end_t: slot.end_t, cells: [...slot.cells, { class_id: s.id, subject_id: ids.alg }] });
  eq((await W(owner, "classUsage", { course_id: ids.course })).json.usage.find((x: J) => x.id === s.id).slots, 1);
  eq((await W(owner, "classSetup", { kind: "class", course_id: ids.course, id: s.id, remove: true })).json.result, "hidden");
  ok((await W(ed, "classTerm", { term_id: ids.term })).json.slots.some((x: J) => x.cells.some((c: J) => c.class_id === s.id)), "요약 칸이 남아 있음");
  // 숨긴 반(S반·Q반)의 요약 칸은 주차 일괄 생성에서 새 회차로 복사하지 않는다
  const g = (await W(ed, "sessionsFromSlots", { term_id: ids.term, week_label: "9주차", dates: { 6: "2026-10-03", 0: "2026-10-04" } })).json;
  eq(g.created, 2);
  const made = g.sessions.filter((x: J) => x.week_label === "9주차");
  eq(made.length, 2);
  ok(made.every((x: J) => x.cells.every((c: J) => c.class_id !== s.id && c.class_id !== ids.Q)), "숨긴 반 칸 없음");
  ok(made.some((x: J) => x.cells.some((c: J) => c.class_id === ids.P)), "보이는 반 칸은 복사");
}});

Deno.test({ name: "수업: 주차 일괄 생성 여러 주(1~20) — 한 주씩 뒤로 · 휴강 날은 건너뜀 · 다시 보내도 그대로 · 몇 주를 안 보내면 예전 그대로(걷기 지적 12-25)", ...opts, fn: async () => {
  await W(owner, "classSetup", { kind: "course", name: "여러 주 과정" });
  const m0 = (await W(owner, "classMeta")).json, c = m0.courses.find((x: J) => x.name === "여러 주 과정").id;
  await W(owner, "classSetup", { kind: "term", course_id: c, name: "가을", starts_on: "2027-09-01", ends_on: "2027-12-31" });
  await W(owner, "classSetup", { kind: "subject", course_id: c, name: "대수", category: "수학" });
  await W(owner, "classSetup", { kind: "class", course_id: c, name: "W반" });
  const m = (await W(owner, "classMeta")).json, of = (k: string) => m[k].find((x: J) => x.course_id === c).id;
  const T = of("terms"), cells = [{ class_id: of("classes"), subject_id: of("subjects") }];
  for (const [weekday, start_t] of [[6, "10:00"], [0, "14:00"]]) eq((await W(ed, "slotSave", { term_id: T, weekday, start_t, end_t: "18:00", cells })).status, 200);
  // 휴강: 9-11(토)만 · 9-18·19 토일 모두 · 10-02·03 모두(주차 이름 4주차를 적어 둔 휴강)
  for (const [on_date, week_label] of [["2027-09-11", ""], ["2027-09-18", ""], ["2027-09-19", ""], ["2027-10-02", "4주차"], ["2027-10-03", "4주차"]]) eq((await W(ed, "sessionSave", { term_id: T, on_date, kind: "holiday", week_label, note: "휴강", cells: [] })).status, 200);
  const dates = { 6: "2027-09-04", 0: "2027-09-05" }, go = (b: J) => W(ed, "sessionsFromSlots", { term_id: T, week_label: "1주차", dates, ...b });
  for (const weeks of [0, 21, 1.5, "둘", -1]) eq((await go({ weeks })).json.error, "몇 주는 1~20 사이 정수로 넣어 주세요.", String(weeks));
  eq((await go({ weeks: 2, week_label: "첫 주" })).json.error, "여러 주를 만들려면 주차 이름에 숫자를 넣어 주세요(예: 3주차).");
  const r = (await go({ weeks: 6 })).json;
  const made = (d: J) => (d.sessions as J[]).filter((s) => s.kind === "class").map((s) => [s.week_label, s.on_date.slice(5)]);
  const want = [["1주차", "09-04"], ["1주차", "09-05"], ["2주차", "09-12"], ["3주차", "09-25"], ["3주차", "09-26"], ["5주차", "10-09"], ["5주차", "10-10"]];
  eq(made(r), want, "휴강 주는 만들지 않고 이름도 안 씀, 4주차라고 적힌 휴강 주는 4 를 쓴 것으로");
  eq([r.created, r.labels, r.skipped], [7, ["1주차", "2주차", "3주차", "5주차"], ["2027-09-11", "2027-09-18", "2027-09-19", "2027-10-02", "2027-10-03"]]);
  const a = (await go({ weeks: 6 })).json;
  eq([a.created, a.existed, made(a)], [0, 7, want], "다시 보내도 그대로");
  // weeks 를 안 보내는 옛 화면: 한 주만, 휴강 날에도 예전처럼 만듦
  const old = (await go({ week_label: "2주차", dates: { 6: "2027-09-11", 0: "2027-09-12" } })).json;
  eq([old.created, old.existed, old.skipped], [1, 1, []]);
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
