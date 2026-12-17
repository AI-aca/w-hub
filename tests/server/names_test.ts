// 남은 화면 일 — 자료를 마지막으로 고친 사람 이름 서버 시험. 새 DB 칸 없이(core.users.name) 응답에 이름 칸만 더했다(이메일 칸은 늘리지 않음).
//   학생 상세(마지막 수정·변경 기록) · 영재학교·과학고 등록 줄 · 실전특강 평가 설정 · 모의고사 시험 목록·시험 하나·칸 기록.
//   볼 수 있는 계정에는 고친 사람 '이름'이 오고, 볼 수 없는 계정(담당 센터 밖·영역 권한 없음·입력 권한 아래·다른 작업공간)은 거절되고 응답에 그 이름이 없다.
// 로컬 Postgres(db_reset 후). 시험 DB 주소는 SUPABASE_DB_URL 로 바꿀 수 있다. 자료는 모두 지어낸 것.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

import { testPort } from "../local/ports.mjs";
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8093);
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
const jwks = serveJwks(JWKS_PORT);
const { handle } = await import("../../supabase/functions/api/handler.ts");
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
async function call(body: J): Promise<{ status: number; json: J; text: string }> {
  const res = await handle(new Request("http://x/api", {
    method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  const text = await res.text();
  return { status: res.status, json: JSON.parse(text), text };
}
const login = async (email: string) => (await call({ action: "login", credential: await googleToken({ email, name: email }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };
const W = (token: string, action: string, b: J = {}) => call({ action, token, ws: "weiz", ...b });
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
/** 거절되고, 응답 어디에도 고친 사람 이름·이메일이 없음 */
const denied = (r: { status: number; text: string }, what: string) => {
  ok(r.status === 403 || r.status === 404, `${what}: 거절(${r.status} ${r.text})`);
  ok(!r.text.includes(ED) && !r.text.includes(ADM) && !r.text.includes("@test.kr"), `${what}: 응답에 이름·이메일 없음(${r.text})`);
};
const ED = "가상입력쌤", ADM = "가상관리쌤";
const T: Record<string, string> = {}, C: Record<string, number> = {}, I: J = {};

Deno.test({ name: "준비: 이름 있는 계정(입력·관리), 볼 수 없는 계정(소라만·영역 없음·열람·작업공간 B), 다래 학생·과정·모의 시험", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  for (const c of (await call({ action: "me", token: T.owner })).json.centers) C[c.workspace_id + ":" + c.name] = c.id;
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('scores_mock', 'scores_weekly')`;
  const all = (role: string, cids: number[] | null = null) => ["students", "scores_mock", "scores_weekly"].map((area) => ({ workspace_id: "weiz", area, role, center_ids: cids }));
  const users: [string, string, J[]][] = [
    ["ed", ED, all("editor")], ["adm", ADM, all("admin")],
    ["song", "소라만쌤", all("admin", [C["weiz:송도"]])],              // 담당 센터 밖(다래)
    ["stu", "학생만쌤", [{ workspace_id: "weiz", area: "students", role: "admin", center_ids: null }]], // 모의·평가 영역 권한 없음
    ["vw", "열람쌤", all("viewer")],                                      // 칸 기록은 입력부터
    ["ys", "B쌤", [{ workspace_id: "yonsei", area: "students", role: "admin", center_ids: null }]], // 다른 작업공간
  ];
  for (const [u, name, memberships] of users) {
    await login(`${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, name, status: "approved", memberships }));
    T[u] = await login(`${u}@test.kr`);
  }
  I.st = ok200(await W(T.ed, "studentSave", { name: "가상학생", center_id: C["weiz:청라"] })).id;
  ok200(await W(T.owner, "classSetup", { kind: "course", name: "가상 과정" }));
  I.course = ok200(await W(T.owner, "classMeta")).courses[0].id;
  I.exam = ok200(await W(T.adm, "mockCreate", { school_year: 2028, round: 1, title: "가상 모의" })).id;
}});

Deno.test({ name: "학생 상세: 마지막 수정·변경 기록에 고친 사람 이름 — 담당 센터 밖·다른 작업공간은 거절, 이름 없음", ...opts, fn: async () => {
  let g = ok200(await W(T.owner, "studentGet", { id: I.st }));
  eq([g.student.updated_by_name, g.history[0].name], [ED, ED]);
  ok200(await W(T.adm, "studentSave", { id: I.st, ver: g.student.ver, name: "가상학생", center_id: C["weiz:청라"], memo: "관리가 고침" }));
  g = ok200(await W(T.ed, "studentGet", { id: I.st }));
  eq([g.student.updated_by_name, g.history.map((h: J) => h.name)], [ADM, [ADM, ED]], "새로 고친 사람이 앞");
  ok(!("updated_by_email" in g.student), "이메일 칸은 늘리지 않음");
  denied(await W(T.song, "studentGet", { id: I.st }), "소라만 관리가 다래 학생");
  denied(await call({ action: "studentGet", token: T.ys, ws: "weiz", id: I.st }), "작업공간 B 계정이 작업공간 A 학생");
}});

Deno.test({ name: "영재학교·과학고 등록 줄: 등록한 관리 이름", ...opts, fn: async () => {
  ok200(await W(T.adm, "studentTrackSave", { student_id: I.st, school_year: 2028, status: "active" }));
  const g = ok200(await W(T.ed, "studentGet", { id: I.st }));
  eq(g.tracks.sci_regs.map((r: J) => [r.school_year, r.updated_by_name]), [[2028, ADM]]);
  denied(await W(T.song, "studentGet", { id: I.st }), "소라만 관리(등록 줄 포함)");
}});

Deno.test({ name: "실전특강 평가 설정: 마지막 저장한 관리 이름(저장 전은 빈 이름) — 평가 영역 권한 없음은 거절", ...opts, fn: async () => {
  eq(ok200(await W(T.vw, "rulesGet", { course_id: I.course })).rules.updated_by_name, "", "저장 전(기본값)");
  const base = { weights: { att: 5, book: 5, beh: 5, act: 5, hw: 10, test: 20, mock: 50 }, hw_scale: { A: 100, B: 60, C: 20, D: 0 }, note_penalty: 2, alert: { drop: 15, gap: 20, rep: 2, days: 7 } };
  ok200(await W(T.adm, "rulesSave", { course_id: I.course, ...base }));
  eq(ok200(await W(T.vw, "rulesGet", { course_id: I.course })).rules.updated_by_name, ADM);
  denied(await W(T.stu, "rulesGet", { course_id: I.course }), "학생 영역만 있는 계정");
}});

Deno.test({ name: "모의고사: 시험 목록·시험 하나·칸 기록에 고친 사람 이름 — 영역 권한 없음·열람(칸 기록)·다른 작업공간은 거절", ...opts, fn: async () => {
  eq(ok200(await W(T.vw, "mockList")).rows.map((r: J) => [r.title, r.updated_by_name]), [["가상 모의", ADM]]);
  let g = ok200(await W(T.vw, "mockGet", { id: I.exam }));
  eq(g.exam.updated_by_name, ADM);
  // 문항 1개 + 응시자 1명 → 입력 계정이 칸 하나 저장 → 칸 기록에 입력 계정 이름
  g = ok200(await W(T.adm, "mockConfigSave", { id: I.exam, ver: g.exam.ver, revs: g.exam.revs, school_year: 2028, round: 1, title: "가상 모의", date: g.exam.date,
    conv: g.exam.conv, memo: "", areas: g.exam.areas, in_mock_total: g.exam.in_mock_total, cutoffs: g.cutoffs, items: { math: [{ no: "1", area: "대수", max: 10 }], sci: [] } }));
  g = ok200(await W(T.ed, "mockTakerAdd", { id: I.exam, student_ids: [I.st] }));
  eq(g.exam.updated_by_name, ED, "응시자 넣기 응답 = 방금 넣은 사람(바꾸기 전 시험을 보내던 것, 검수 J6n9 낮음 9)");
  ok200(await W(T.ed, "mockCell", { id: I.exam, attempt_id: g.takers[0].id, item_id: g.items.math[0].id, value: 7, from: null }));
  const log = ok200(await W(T.adm, "mockLog", { id: I.exam })).rows;
  eq(log.map((r: J) => [r.field, r.by_name]), [["score", ED]]);
  eq(ok200(await W(T.vw, "mockGet", { id: I.exam })).exam.updated_by_name, ED, "칸 저장도 시험의 마지막 고친 사람을 바꿈");
  denied(await W(T.vw, "mockLog", { id: I.exam }), "열람 계정의 칸 기록");
  for (const a of ["mockList", "mockGet", "mockLog"]) denied(await W(T.stu, a, { id: I.exam }), `모의 영역 권한 없음 ${a}`);
  denied(await call({ action: "mockGet", token: T.ys, ws: "yonsei", id: I.exam }), "작업공간 B에서 작업공간 A 시험");
}});

Deno.test({ name: "끝: DB 연결 닫기", ...opts, fn: async () => {
  await sql.end();
  void jwks;
}});
