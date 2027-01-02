// 6-11 서버 시험: 학생 링크 화면(로그인 없이 링크로 부르는 동작) — 보안 항목마다 시험 하나 이상.
//   ① 로그인 없는 동작 = core 의 config·login·logout + 학생용 허용 목록뿐(그 밖은 링크 값만 넣으면 401)
//   ② 끝냄·만료·참고용·없는 값·모양 틀림·영역 꺼짐 = 모두 같은 응답(값이 있는지 구별되지 않음) ③ 요청에 다른 학생·등록 줄 번호를 넣어도 링크가 정한 것만
//   ④ 학생에게 보내지 않는 칸 ⑤ 선생님 잠금·최종 제출이면 서버가 저장 거부 · 덮어쓰기 경고 · 최종 제출(먼저 저장 → 제출, 막히면 둘 다 안 됨)
//   ⑥ 옛 12자 링크(D-20 B안: 새 링크 줄이 살아 있고 막힌 적이 없을 때만) ⑦ 자료는 10분 보기 주소만(숨긴 파일·내려받기 없음) ⑧ 기록(감사·오류)에 링크 값·학생 글 없음
// 자료는 모두 지어낸 가상 자료. 로컬 Postgres(db_reset 후, 앞 시험 파일이 남긴 줄이 있어도 이 파일 것만 봄). AI 는 부르지 않는다.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { race, watch } from "./race.ts";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { FAKE_KEY, serveStorage } from "./fake_storage.ts";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

import { testPort } from "../local/ports.mjs";
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8096), STORE_PORT = testPort("WHUB_TEST_STORE_PORT", 8097);
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
const store = serveStorage(STORE_PORT);
Deno.env.set("SUPABASE_URL", store.url);
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", FAKE_KEY);
const jwks = serveJwks(JWKS_PORT);
// 오류·기록 출력을 모두 모아 링크 값·학생 글이 섞이는지 본다(⑧)
const OUT: string[] = [];
for (const k of ["log", "error", "warn", "info"] as const) {
  const f = console[k].bind(console);
  console[k] = (...a: unknown[]) => { OUT.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")); f(...a); };
}
const api = await import("../../supabase/functions/api/handler.ts");
const handle = watch(api.handle), actionNames = api.actionNames;
const SL = await import("../../supabase/functions/api/lib/admission_studentlink.ts");
const EXAM = await import("../../supabase/functions/api/lib/diag_exam.ts"); // 진단 고정 PC 응시 동작(8-B, 문지기 diag_exam.ts — 시험은 diag_exam_test.ts)
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
async function call(body: J): Promise<{ status: number; json: J }> {
  const res = await handle(new Request("http://x/api", {
    method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  return { status: res.status, json: await res.json() };
}
// 로그인 실패(JWKS 미응답 등)를 다음 줄의 엉뚱한 401 이 아니라 여기서 바로 알린다(검수 PR #96 낮음-1)
const login = async (email: string, name = email) => {
  const r = await call({ action: "login", credential: await googleToken({ email, name }) });
  eq(r.status, 200, `로그인 ${email}: ${JSON.stringify(r.json)}`);
  return r.json.token as string;
};
const opts = { sanitizeOps: false, sanitizeResources: false };
const W = (token: string, action: string, b: J = {}, ws = "weiz") => call({ action, token, ws, ...b });
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
/** 학생 요청: 로그인 없이 링크 값만 */
const P = (action: string, link: string, b: J = {}) => call({ action, link, ...b });
const T: Record<string, string> = {}, C: Record<string, number> = {}, S: Record<string, string> = {}, K: Record<string, number> = {}, L: Record<string, string> = {};
const SCH = "가상학생과고", Q1 = "가상 동기", Q2 = "가상 탐구";
const TXT = "가상 학생이 링크로 쓴 지어낸 자기소개서 문장입니다.";
const OLD = "gasang0old12";
const QS = [{ qNum: 1, mainCategory: "가상 대분류", subCategory: "가상 중분류", subTitle: "가상 소제목", mainQuestion: "가상 면접 질문", intention: "가상 출제 의도", tailQuestions: ["가상 꼬리"] }];
const QT = "📝 Q1. [가상 대분류 - 가상 중분류] 가상 소제목";
const CLOSED = { status: 404, json: { ok: false, error: SL.LINK_FAIL, code: "link_closed" } };

Deno.test({ name: "준비: 영역 켜기(시험 DB 만)·계정·가상 학생(두 학년도·한 학년도·참고용·끝냄·만료)·문항·링크", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  for (const c of (await call({ action: "me", token: T.owner })).json.centers) C[c.workspace_id + ":" + c.name] = c.id;
  await login("sad@test.kr", "학생화면관리");
  ok200(await call({ action: "userSave", token: T.owner, email: "sad@test.kr", status: "approved", memberships: [{ workspace_id: "weiz", area: "admission", role: "admin", center_ids: null }] }));
  T.ad = await login("sad@test.kr", "학생화면관리");
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`;
  ok200(await W(T.ad, "admEssaySchoolSave", { school_name: SCH, school_year: "", include_spaces: true,
    questions: [{ label: Q1, content: "가상 지원 동기 문항", limit_chars: 100, details: [] }, { label: Q2, content: "가상 탐구 문항", limit_chars: 100, details: [] }] }));
  for (const [k, n] of [["A", "가상링가"], ["B", "가상링나"], ["R", "가상링참"], ["D", "가상링끝"], ["E", "가상링만"]]) {
    S[k] = ok200(await W(T.owner, "studentSave", { name: n, center_id: C["weiz:송도"], school_name: "가상중학교" })).id;
    ok200(await W(T.owner, "studentTrackSave", { student_id: S[k], school_year: 2028 }));
  }
  ok200(await W(T.owner, "studentTrackSave", { student_id: S.A, school_year: 2029 }));
  await sql`update people.students set student_phone = '01099990000', parent_phone = '01088880000', memo = '가상 선생님 메모' where id = ${S.A}`;
  const rows = (ok200(await W(T.ad, "admEssayList")).rows as J[]).filter((r) => r.name.startsWith("가상링"));
  for (const r of rows) K[r.name === "가상링가" ? (r.school_year === 2029 ? "A9" : "A") : { 가상링나: "B", 가상링참: "R", 가상링끝: "D", 가상링만: "E" }[r.name as string]!] = r.track_id;
  for (const k of ["A", "A9", "B", "R", "D", "E"]) ok200(await W(T.ad, "admProfileSave", { track_id: K[k], target_school: SCH, ver: 0 }));
  for (const k of ["A", "B", "R", "D", "E"]) L[k] = ok200(await W(T.ad, "admLink", { track_id: K[k] })).token;
  await sql`update admission.profiles set is_reference = true where track_id = ${K.R}`;
  await sql`update people.student_tracks set status = 'done' where id = ${K.D}`;
  await sql`update people.student_access set expires_at = now() - interval '1 minute' where student_id = ${S.E}`;
  await sql`update admission.profiles set result_1st = '합', result_final = '불' where track_id = ${K.A9}`;
  await sql`insert into people.student_aliases (student_id, source, source_key) values (${S.B}, 'sci', ${OLD})`;
}});

Deno.test({ name: "① 로그인 없는 동작 = core 의 config·login·logout + 학생용 허용 목록뿐 · 목록 밖 동작에 링크 값만 넣으면 401", ...opts, fn: async () => {
  const open: string[] = [];
  for (const a of actionNames()) {
    const r = await call({ action: a, ws: "weiz", link: L.B, track_id: K.B, student_id: S.B });
    if (!(r.status === 401 && r.json.code === "no_session")) open.push(a);
  }
  // brandGet: 로그인 화면에 뜨는 작업공간 로고(로고 그림만 줌 — brand_test 에서 확인)
  eq(open.sort(), ["config", "login", "logout", "brandGet", ...SL.STUDENT_ACTIONS, ...EXAM.EXAM_ACTIONS].sort());
  for (const a of ["admEssayGet", "admEssaySave", "admIqGet", "admLink", "admMatUrl", "studentList", "admSciBasis"]) {
    eq((await call({ action: a, ws: "weiz", link: L.A, track_id: K.A9 })).status, 401, `링크 값만으로 ${a}`);
  }
  let err = "";
  try { SL.defineStudentAction({ name: "admEssayGet" as never, run: () => Promise.resolve({}) }); } catch (e) { err = String(e); }
  ok(err.includes("허용 목록 밖"), "허용 목록 밖 이름으로는 학생용 동작을 만들 수 없음");
}});

Deno.test({ name: "② 끝냄·만료·참고용·없는 값·모양 틀림·영역 꺼짐 = 같은 응답(같은 상태·같은 말) · 막히면 아무것도 쓰지 않음", ...opts, fn: async () => {
  ok200(await P("stuHome", L.A));
  const fake = L.A.slice(0, 23) + (L.A[23] === "A" ? "B" : "A");
  for (const [why, v] of [["끝냄", L.D], ["만료", L.E], ["참고용", L.R], ["없는 값", fake], ["모양 틀림", "가상!!"], ["빈 값", ""], ["숫자", 12345], ["선생님 로그인 값", T.ad]] as [string, unknown][]) {
    for (const a of SL.STUDENT_ACTIONS) eq(await call({ action: a, link: v, memo: "가상", items: [] }), CLOSED, `${why} ${a}`);
  }
  for (const a of SL.STUDENT_ACTIONS) eq(await call({ action: a, track_id: K.B, student_id: S.B, memo: "가상", items: [] }), CLOSED, `링크 칸 없음 ${a}`);
  eq((await sql`select student_memo from admission.profiles where track_id = ${K.D}`)[0].student_memo, "", "막힌 링크로는 쓰지 않음");
  await sql`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'admission'`;
  try { for (const a of SL.STUDENT_ACTIONS) eq(await P(a, L.A, { kind: "guide" }), CLOSED, `영역 꺼짐 ${a}`); } finally {
    await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`;
  }
  // 끝낸 학생을 다시 관리해도 막힌 링크는 되살아나지 않음(S-4) — 관리 끝내기 동작이 링크를 막는 경우
  const [t] = await sql`select ver from people.student_tracks where id = ${K.B}`;
  ok200(await W(T.ad, "admHide", { track_id: K.B, track_ver: t.ver, hidden: true }));
  eq(await P("stuHome", L.B), CLOSED, "끝냄");
  ok200(await W(T.ad, "admHide", { track_id: K.B, track_ver: t.ver + 1, hidden: false }));
  eq(await P("stuHome", L.B), CLOSED, "다시 관리해도 옛 링크는 막힌 채");
  L.B = ok200(await W(T.ad, "admLink", { track_id: K.B })).token;
  ok200(await P("stuHome", L.B));
}});

Deno.test({ name: "③ 링크 하나 = 그 학생의 관리 중 등록 줄(가장 늦은 학년도) 하나 · 요청의 다른 학생·등록 줄 번호는 쓰지 않음", ...opts, fn: async () => {
  const h = ok200(await P("stuHome", L.A, { track_id: K.B, student_id: S.B }));
  eq([h.student.name, h.school_year, h.target], ["가상링가", 2029, SCH]);
  const r = ok200(await P("stuEssaySave", L.A, { track_id: K.A, student_id: S.B, base: 0, items: [{ school: SCH, label: Q1, content: TXT }] }));
  eq(r.saved, 1);
  eq((await sql`select track_id::int as t, writer, saved_by from admission.essays where content = ${TXT}`).map((x) => [x.t, x.writer, x.saved_by]), [[K.A9, "학생", SL.BY]], "2029 줄에만, 학생으로");
  ok200(await P("stuMemoSave", L.A, { track_id: K.B, memo: "가상 학생 메모" }));
  eq((await sql`select track_id::int as t from admission.profiles where student_memo = '가상 학생 메모'`).map((x) => x.t), [K.A9]);
  const g = ok200(await W(T.ad, "admEssayGet", { track_id: K.A9 }));
  eq(g.profile.student_memo, "가상 학생 메모", "선생님 화면에서 읽힘");
  // 두 기기에서 연 학생: 쓰기 시작할 때의 메모(seen)가 지금과 다르면 덮지 않는다 · 같은 글을 다시 보내면 그대로 · 본 값을 안 보내는 옛 화면은 전처럼
  const memoNow = async () => (await sql`select student_memo as m from admission.profiles where track_id = ${K.A9}`)[0].m;
  ok200(await P("stuMemoSave", L.A, { memo: "가상 휴대폰 메모", seen: "가상 학생 메모" }));
  const late = await P("stuMemoSave", L.A, { memo: "가상 컴퓨터 메모", seen: "가상 학생 메모" });
  eq([late.status, late.json.code, await memoNow()], [409, "conflict", "가상 휴대폰 메모"]);
  eq(ok200(await P("stuMemoSave", L.A, { memo: "가상 휴대폰 메모", seen: "가상 학생 메모" })).changed, false, "답을 못 받아 똑같이 다시 보냄");
  ok200(await P("stuMemoSave", L.A, { memo: "가상 컴퓨터 메모", seen: "가상 휴대폰 메모" })); eq(await memoNow(), "가상 컴퓨터 메모");
  ok200(await P("stuMemoSave", L.A, { memo: "가상 학생 메모" })); eq(await memoNow(), "가상 학생 메모");
}});

Deno.test({ name: "④ 학생에게 보내지 않는 칸: 선생님 메모·이름·이메일·AI 도움받기·합불·진단·연락처·참고용·다른 학생·링크 값", ...opts, fn: async () => {
  ok200(await W(T.ad, "admEssaySave", { track_id: K.A9, base: 0, force: true, items: [{ school: SCH, label: Q2, content: "가상 선생님이 고친 글" }],
    feedback: [{ school: SCH, label: Q1, feedback: "가상 선생님 피드백", ver: 0 }] }));
  await sql`insert into admission.ai_results (track_id, kind, school_name, question_label, body, created_by) values
    (${K.A9}, 'help', ${SCH}, ${Q1}, '가상 도움받기 결과', 'sad@test.kr'), (${K.A9}, 'checklist', ${SCH}, ${Q1}, '가상 체크리스트 결과', 'sad@test.kr')`;
  await sql`insert into admission.diagnoses (student_id, engine, stage, total, missing_terms, extracted_json, report_md) values (${S.A}, 'sci', 'ALL', 301, false, '{}'::jsonb, '가상 진단 보고서')`;
  await sql`insert into admission.interviews (track_id, kind, questions_json, model, created_by) values (${K.A9}, 'ps', ${sql.json(QS)}, 'gasang-model', 'sad@test.kr')`;
  const all = JSON.stringify([ok200(await P("stuHome", L.A)), ok200(await P("stuEssayGet", L.A)), ok200(await P("stuIqGet", L.A)), ok200(await P("stuMatList", L.A, { kind: "guide" }))]);
  for (const bad of ["가상 선생님 메모", "sad@test.kr", "학생화면관리", "가상 도움받기 결과", "\"합\"", "\"불\"", "result_", "가상 진단 보고서", "01099990000", "01088880000",
    "is_reference", "가상링나", "가상링참", L.A, "gasang-model", "by_name", "created_by", "phone"]) ok(!all.includes(bad), `보내지 않음: ${bad}`);
  for (const good of ["가상 선생님 피드백", "가상 체크리스트 결과", "가상 선생님이 고친 글", "가상 출제 의도", "가상 학생 메모", "\"writer\":\"선생님\""]) ok(all.includes(good), `보냄: ${good}`);
}});

Deno.test({ name: "⑤ 저장·잠금·덮어쓰기·최종 제출: 6-9 lib 규칙 그대로(선생님 잠금이면 서버가 거부 · 먼저 저장 → 제출, 막히면 둘 다 안 됨)", ...opts, fn: async () => {
  const g = ok200(await P("stuEssayGet", L.A));
  ok200(await W(T.ad, "admEssaySave", { track_id: K.A9, base: g.base, items: [{ school: SCH, label: Q1, content: "가상 선생님이 먼저 저장" }] }));
  const c = ok200(await P("stuEssaySave", L.A, { base: g.base, items: [{ school: SCH, label: Q1, content: "가상 학생 새 글" }] }));
  eq([c.ok, c.conflict?.writer], [false, "선생님"], "다른 사람이 먼저 저장했으면 덮어쓰기 경고");
  eq(Object.keys(c.conflict).sort(), ["at", "last", "what", "writer"], "덮어쓰기 경고에 선생님 이름(by_name) 없음(PR #58 검수 낮음 1)");
  ok(!JSON.stringify(c).includes("학생화면관리"), "선생님 이름 글자 없음");
  const tc = ok200(await W(T.ad, "admEssaySave", { track_id: K.A9, base: g.base, items: [{ school: SCH, label: Q1, content: "가상 선생님 둘째 글" }] }));
  eq(tc.conflict?.by_name !== undefined, true, "선생님 화면 응답은 그대로(이름 칸 있음)");
  eq(ok200(await P("stuEssaySave", L.A, { base: g.base, force: true, items: [{ school: SCH, label: Q1, content: "가상 학생 새 글" }] })).saved, 1);
  ok200(await W(T.ad, "admEssayLock", { track_id: K.A9, lock: true, note: "가상 잠금 메모" }));
  const g2 = ok200(await P("stuEssayGet", L.A));
  eq([g2.profile.locked, g2.profile.lock_note], [true, "가상 잠금 메모"]);
  for (const a of ["stuEssaySave", "stuEssaySubmit"]) {
    const r = await P(a, L.A, { base: g2.base, force: true, items: [{ school: SCH, label: Q1, content: "가상 잠긴 뒤 글" }] });
    eq([r.status, r.json.code], [423, "PS_TEACHER_LOCKED"], a);
  }
  eq((await sql`select count(*)::int as n from admission.essays where content = '가상 잠긴 뒤 글'`)[0].n, 0);
  ok200(await P("stuMemoSave", L.A, { memo: "가상 잠금 중 메모" }));
  ok200(await W(T.ad, "admEssayLock", { track_id: K.A9, lock: false }));
  const g3 = ok200(await P("stuEssayGet", L.A));
  // Q2 를 비운 채 제출하려 하면: 바뀐 Q1 은 저장되지 않고 제출도 안 됨(한 트랜잭션)
  await sql`delete from admission.essays where track_id = ${K.A9} and question_label = ${Q2}`;
  const g4 = ok200(await P("stuEssayGet", L.A));
  const bad = await P("stuEssaySubmit", L.A, { base: g4.base, items: [{ school: SCH, label: Q1, content: "가상 제출 전 고친 글" }] });
  eq([bad.status, bad.json.code], [409, "UNWRITTEN"]);
  eq((await sql`select count(*)::int as n from admission.essays where content = '가상 제출 전 고친 글'`)[0].n, 0, "제출이 막히면 먼저 저장한 것도 되돌림");
  ok(g3.base > 0);
  const fin = ok200(await P("stuEssaySubmit", L.A, { base: g4.base, items: [{ school: SCH, label: Q1, content: "가상 제출 전 고친 글" }, { school: SCH, label: Q2, content: "가상 둘째 글" }] }));
  eq([fin.saved, fin.status], [2, "최종제출"]);
  const r = await P("stuEssaySave", L.A, { base: 0, force: true, items: [{ school: SCH, label: Q1, content: "가상 제출 뒤 글" }] });
  eq([r.status, r.json.code], [423, "ESSAY_FINAL"], "최종 제출 뒤에는 저장 거부");
  const bogus = await P("stuEssaySave", L.A, { base: 0, items: [{ school: "가상다른학교", label: "가상 없는 문항", content: "가상" }] });
  eq(bogus.status, 423, "막힌 뒤에는 문항 확인 전에 거부");
  ok200(await W(T.ad, "admEssayUnlock", { track_id: K.A9 }));
  eq((await P("stuEssaySave", L.A, { base: 0, force: true, items: [{ school: "가상다른학교", label: "가상 없는 문항", content: "가상" }] })).json.code, "conflict", "이 학생 문항이 아니면 거부");
  eq((await P("stuEssaySave", L.A, { items: "가상" })).status, 400, "칸 모양 틀림");
}});

/** 상한 시험용 가상 학생 하나(관리 중·링크 있음) */
async function freshLink(name: string): Promise<{ link: string; track: number }> {
  const id = ok200(await W(T.owner, "studentSave", { name, center_id: C["weiz:송도"], school_name: "가상중학교" })).id;
  ok200(await W(T.owner, "studentTrackSave", { student_id: id, school_year: 2028 }));
  const track = (ok200(await W(T.ad, "admEssayList")).rows as J[]).find((r) => r.name === name)!.track_id;
  ok200(await W(T.ad, "admProfileSave", { track_id: track, target_school: SCH, ver: 0 }));
  return { link: ok200(await W(T.ad, "admLink", { track_id: track })).token, track };
}

Deno.test({ name: "⑤-3 학생 저장 상한(PR #58 검수 낮음 2): 글 2만 자 · 1분에 6번 · 하루 300줄 — 걸려도 마지막 저장은 남고 옛 이력은 지우지 않음", ...opts, fn: async () => {
  const a = await freshLink("가상링상");
  const save = async (content: string) => P("stuEssaySave", a.link, { base: 0, force: true, items: [{ school: SCH, label: Q1, content }] });
  const long = await save("가".repeat(20001));
  eq(long.status, 400);
  ok(String(long.json.error).includes("2만 자") && String(long.json.error).includes("남아 있습니다"), "쉬운 말 안내");
  for (let i = 1; i <= 6; i++) ok200(await save(`가상 상한 글 ${i}`));
  const busy = await save("가상 상한 글 7");
  eq([busy.status, busy.json.code], [429, "too_often"], "1분에 7번째 저장은 거부");
  const rows = (await sql`select content from admission.essays where track_id = ${a.track} order by id`).map((x) => x.content);
  eq(rows.length, 6, "거부된 저장은 줄을 만들지 않고, 앞 이력은 그대로");
  eq(ok200(await P("stuEssayGet", a.link)).rows.at(-1).content, "가상 상한 글 6", "마지막 저장은 남음");
  // 하루 300줄: 2시간 전 학생 저장 299줄(1분 상한과 섞이지 않게)을 넣어 두고 → 1줄은 되고(300) 그다음은 거부
  const b = await freshLink("가상링일");
  await sql`insert into admission.essays (track_id, school_name, question_label, content, writer, saved_by, saved_at)
    select ${b.track}, ${SCH}, ${Q2}, '가상 옛 이력 ' || g, '학생', ${SL.BY}, now() - interval '2 hours' - g * interval '1 second' from generate_series(1, 299) g`;
  ok200(await P("stuEssaySave", b.link, { base: 0, force: true, items: [{ school: SCH, label: Q1, content: "가상 하루 300번째" }] }));
  const day = await P("stuEssaySave", b.link, { base: 0, force: true, items: [{ school: SCH, label: Q1, content: "가상 하루 301번째" }] });
  eq([day.status, day.json.code], [429, "too_often"]);
  const sub = await P("stuEssaySubmit", b.link, { base: 0, force: true, items: [{ school: SCH, label: Q1, content: "가상 하루 제출 전 글" }] });
  eq(sub.status, 429, "제출 전 저장도 같은 상한");
  eq((await sql`select count(*)::int as n from admission.essays where track_id = ${b.track}`)[0].n, 300, "지운 이력 없음");
  ok200(await W(T.ad, "admEssaySave", { track_id: b.track, base: 0, force: true, items: [{ school: SCH, label: Q1, content: "가상 선생님 저장" }] }));
}});

Deno.test({ name: "⑤-4 최종 제출(틀353): 학생이 화면을 연 뒤 선생님이 고쳐 저장한 글이 있으면 제출하지 않음 — 새 글을 받은 뒤 다시 누르면 제출 · 본 글 번호를 안 보내는 화면은 전처럼", ...opts, fn: async () => {
  const open = async (link: string) => ok200(await P("stuEssayGet", link)).base as number, write = (link: string, base: number) => P("stuEssaySave", link, { base, items: [{ school: SCH, label: Q1, content: "가상 학생 글 하나" }, { school: SCH, label: Q2, content: "가상 학생 글 둘" }] });
  const state = async (track: number) => (await sql`select essay_status as s from admission.profiles where track_id = ${track}`)[0].s as string, teach = async (track: number, content: string) => ok200(await W(T.ad, "admEssaySave", { track_id: track, base: 0, force: true, items: [{ school: SCH, label: Q2, content }] }));
  const a = await freshLink("가상제출가"); ok200(await write(a.link, 0)); const seen = await open(a.link); await teach(a.track, "가상 선생님이 고친 글 둘");
  // 고친 글 없이 제출 · 고쳤다가 되돌린(지금과 같은) 글을 함께 보낸 제출
  for (const items of [[], [{ school: SCH, label: Q1, content: "가상 학생 글 하나" }]]) {
    const r = await P("stuEssaySubmit", a.link, { base: seen, school: SCH, items });
    eq([r.status, r.json.ok, r.json.conflict?.writer, await state(a.track)], [200, false, "선생님", "작성중"], `보낸 글 ${items.length}개`);
    ok(!JSON.stringify(r.json).includes("@") && r.json.conflict.by_name === undefined, "학생에게 선생님 이름 · 메일을 보내지 않음");
  }
  const now = await open(a.link); ok(now > seen, "새로 받으면 선생님 글까지 본 것"); eq(ok200(await P("stuEssaySubmit", a.link, { base: now, school: SCH, items: [] })).status, "최종제출"); eq(await state(a.track), "최종제출");
  // 먼저 온 저장이 내 것이면(답을 못 받은 앞 저장) 막지 않음 · base 를 안 보내는 화면은 전처럼
  const b = await freshLink("가상제출나"), first = await open(b.link); ok200(await write(b.link, first));
  eq(ok200(await P("stuEssaySubmit", b.link, { base: first, school: SCH, items: [{ school: SCH, label: Q1, content: "가상 학생 글 하나" }, { school: SCH, label: Q2, content: "가상 학생 글 둘" }] })).status, "최종제출");
  const c = await freshLink("가상제출다"); ok200(await write(c.link, 0)); await teach(c.track, "가상 선생님이 고친 글"); eq(ok200(await P("stuEssaySubmit", c.link, { school: SCH, items: [] })).status, "최종제출");
}});

Deno.test({ name: "⑤-2 예상질문 답: lib saveAnswers 그대로(지금 질문만·바뀐 것만) · 다른 줄 번호를 넣어도 링크 줄에만", ...opts, fn: async () => {
  const g = ok200(await P("stuIqGet", L.A, { track_id: K.A }));
  eq([g.sets.length, g.sets[0].questions[0].title, g.sets[0].questions[0].intention], [1, QT, "가상 출제 의도"]);
  eq(ok200(await P("stuIqSave", L.A, { track_id: K.A, kind: "ps", items: [{ title: QT, answer: "가상 학생 답" }] })).saved, 1);
  eq(ok200(await P("stuIqSave", L.A, { kind: "ps", items: [{ title: QT, answer: "가상 학생 답" }] })).saved, 0, "바뀐 것만");
  eq((await P("stuIqSave", L.A, { kind: "ps", items: [{ title: "📝 Q9. [없는 - 질문] 가상", answer: "가상" }] })).json.code, "questions_changed", "질문이 바뀜은 먼저 저장(conflict)과 다른 까닭(항목 117)");
  eq((await P("stuIqSave", L.A, { kind: "record", items: [{ title: QT, answer: "가상" }] })).json.code, "no_questions");
  eq((await P("stuIqSave", L.A, { kind: "ps", items: [{ title: QT }] })).status, 400, "칸 모양 틀림");
  eq((await sql`select track_id::int as t from admission.interview_answers where answer = '가상 학생 답'`).map((x) => x.t), [K.A9]);
  eq(ok200(await W(T.ad, "admIqGet", { track_id: K.A9 })).answers.map((a: J) => a.answer), ["가상 학생 답"], "선생님 화면에서 읽힘");
}});

Deno.test({ name: "⑥ 옛 링크(D-20 B안, 대소문자·숫자 10~15자): 새 링크 줄이 살아 있고 막힌 적이 없을 때만 · [새 링크 만들기] 뒤에는 옛 링크도 막힘", ...opts, fn: async () => {
  // B 는 ②에서 끝냄으로 링크가 한 번 막혔다 → 옛 링크도 막힌 채
  eq(await P("stuHome", OLD), CLOSED, "막힌 적이 있으면 옛 링크도 막힘");
  ok200(await W(T.owner, "studentSave", { name: "가상링옛", center_id: C["weiz:송도"], school_name: "가상중학교" }).then((r) => { S.O = r.json.id; return r; }));
  ok200(await W(T.owner, "studentTrackSave", { student_id: S.O, school_year: 2028 }));
  K.O = (ok200(await W(T.ad, "admEssayList")).rows as J[]).find((r) => r.name === "가상링옛")!.track_id;
  ok200(await W(T.ad, "admProfileSave", { track_id: K.O, target_school: SCH, ver: 0 }));
  await sql`insert into people.student_aliases (student_id, source, source_key) values (${S.O}, 'sci', 'gasang0old34')`;
  eq(await P("stuHome", "gasang0old34"), CLOSED, "새 링크 줄이 아직 없으면 닫힘(6-12 가 옮길 때 만든다)");
  ok200(await W(T.ad, "admLink", { track_id: K.O }));
  eq(ok200(await P("stuHome", "gasang0old34")).student.name, "가상링옛");
  eq(await P("stuHome", "gasang0old3"), CLOSED, "한 글자 모자라면 닫힘");
  // 받는 모양 = 영문 대소문자·숫자 10~15자(옛 DB 실제 값 모양, 52번 L-5). 모양 밖이면 별칭이 있어도 닫힘
  await sql`insert into people.student_aliases (student_id, source, source_key) values (${S.O}, 'sci', 'gasang0ol'), (${S.O}, 'sci', 'gasang0o10'),
    (${S.O}, 'sci', 'GaSang0Old34Xy9'), (${S.O}, 'sci', 'GaSang0Old34Xy9Z'), (${S.O}, 'sci', 'gasang-old34')`;
  for (const v of ["gasang0ol", "GaSang0Old34Xy9Z", "gasang-old34"]) eq(await P("stuHome", v), CLOSED, `모양 밖은 별칭이 있어도 닫힘: ${v.length}자`);
  eq(ok200(await P("stuHome", "gasang0o10")).student.name, "가상링옛", "소문자·숫자 10자 옛 값은 열림");
  eq(ok200(await P("stuHome", "GaSang0Old34Xy9")).student.name, "가상링옛", "대소문자·숫자 15자 옛 값은 열림");
  // 모양은 미리 거르기일 뿐 — 옮겨진 값과 글자 그대로 같아야 열림(권한이 넓어지지 않음)
  for (const v of ["GASANG0OLD34", "gasang0old345", "Zz9Yy8Xx7Ww6V", "gasang0old34xy9", "GASANG0OLD34XY9"]) {
    eq(await P("stuHome", v), CLOSED, `모양은 맞지만 옮겨진 값이 아님(대소문자만 다른 값 포함): ${v.length}자`);
  }
  ok200(await W(T.ad, "admLink", { track_id: K.O, renew: true }));
  eq(await P("stuHome", "gasang0old34"), CLOSED, "새 링크를 만들면 옛 링크도 막힘");
}});

Deno.test({ name: "⑦ 입학요강·지난 입학시험: 숨기지 않은 파일 목록과 10분 보기 주소만(내려받기 이름 없음·숨긴 파일 404·올린 사람 안 보냄)", ...opts, fn: async () => {
  const [a] = await sql`insert into admission.materials (workspace_id, kind, school_name, file_name, storage_bucket, storage_path, file_size, created_by)
    values ('weiz', 'guide', ${SCH}, '2028_가상요강.pdf', 'materials', 'guide/1700000000001_aaaaaaaaaaaa.pdf', 10, 'sad@test.kr') returning id::int as id`;
  const [h] = await sql`insert into admission.materials (workspace_id, kind, school_name, file_name, storage_bucket, storage_path, file_size, status, created_by)
    values ('weiz', 'guide', ${SCH}, '2028_가상숨김.pdf', 'materials', 'guide/1700000000002_bbbbbbbbbbbb.pdf', 10, 'archived', 'sad@test.kr') returning id::int as id`;
  store.files.set("materials/guide/1700000000001_aaaaaaaaaaaa.pdf", new TextEncoder().encode("%PDF-1.4 가상"));
  const l = ok200(await P("stuMatList", L.A, { kind: "guide" }));
  ok(l.rows.some((r: J) => r.id === a.id) && !l.rows.some((r: J) => r.id === h.id));
  eq(Object.keys(l.rows[0]).sort(), ["created_at", "file_name", "file_size", "id", "school_name"]);
  const u = ok200(await P("stuMatUrl", L.A, { id: a.id, download: true }));
  eq(u.seconds, 600);
  ok(!/download=/.test(u.url), "내려받기 주소가 아님");
  eq((await P("stuMatUrl", L.A, { id: h.id })).status, 404, "숨긴 파일");
  eq((await P("stuMatList", L.A, { kind: "record" })).status, 400);
  // 사용안내 글과 실제 목록이 같이 가는가: 기출문제는 해와 상관없이 올려 둔 것이 모두 나온다 — 글이 '최근 몇 개년'이라고 적으면 안 된다
  const years = [2019, 2022, 2025, 2026, 2028], files = years.map((y) => `${y}_가상기출.pdf`);
  for (const f of files) await sql`insert into admission.materials (workspace_id, kind, school_name, file_name, storage_bucket, storage_path, file_size, created_by)
    values ('weiz', 'exam', ${SCH}, ${f}, 'materials', ${"exam/" + f}, 10, 'sad@test.kr')`;
  eq((ok200(await P("stuMatList", L.A, { kind: "exam" })).rows as J[]).map((r) => r.file_name as string).sort(), files, "올려 둔 해 모두");
  await sql`delete from admission.materials where kind = 'exam' and file_name = any(${files})`;
  const help = Deno.readTextFileSync(new URL("../../web/src/areas/admission/stumore.ts", import.meta.url)).split("\n").find((x) => x.includes("[입학요강] 및 [기출문제] 메뉴"))!;
  ok(!/최근\s*\d+\s*개년/.test(help) && /올려 둔/.test(help) && /연도와 학교로/.test(help), help.trim());
}});

Deno.test({ name: "⑧ 기록(감사)·오류 출력에 링크 값·학생 글이 없음 · 사람 칸은 '학생 링크'", ...opts, fn: async () => {
  const logs = await sql`select email, action, detail::text as d from core.audit_log where email = ${SL.BY} order by id`;
  ok(logs.length >= 4, "학생 동작이 기록됨");
  const txt = JSON.stringify(logs) + OUT.join("\n");
  for (const v of [...Object.values(L), OLD, "gasang0old34", TXT, "가상 학생 메모", "가상 학생 답", "가상 제출 전 고친 글"]) ok(!txt.includes(v), `기록에 없음: ${v.slice(0, 6)}…`);
  eq((await sql`select count(*)::int as n from people.student_access where student_id = ${S.A} and last_used is not null`)[0].n, 1, "마지막 사용 시각만 남김");
}});

Deno.test({ name: "⑨ 남의 번호: 학생 동작 전부에 다른 학생·등록 줄 번호를 넣어도 그 학생 것이 나오거나 바뀌지 않음 · 다른 작업공간 자료 파일은 404", ...opts, fn: async () => {
  const MARK = "가상 남의 글 표지";
  ok200(await P("stuMemoSave", L.B, { memo: MARK }));
  const [y] = await sql`insert into admission.materials (workspace_id, kind, school_name, file_name, storage_bucket, storage_path, file_size, created_by)
    values ('yonsei', 'guide', ${SCH}, ${MARK + ".pdf"}, 'materials', 'guide/1700000000003_cccccccccccc.pdf', 10, 'sad@test.kr') returning id::int as id`;
  // B 의 모든 줄(학생·등록 줄 번호가 있는 입시·학생 표)의 지문
  const cols = await sql`select c.table_schema as s, c.table_name as t, c.column_name as k from information_schema.columns c join information_schema.tables b using (table_schema, table_name)
    where b.table_type = 'BASE TABLE' and c.table_schema in ('admission', 'people') and c.column_name in ('student_id', 'track_id') order by 1, 2, 3`;
  ok(cols.length > 8, `학생 번호가 있는 표 ${cols.length}`);
  const mine = async () => {
    const out: string[] = [];
    for (const { s, t, k } of cols) {
      const [r] = await sql.unsafe(`select md5(coalesce(string_agg(x::text, '|' order by x::text), '')) as h from "${s}"."${t}" x where x."${k}"::text = $1`, [String(k === "track_id" ? K.B : S.B)]);
      out.push(`${s}.${t}.${k}=${r.h}`);
    }
    return out;
  };
  const before = await mine();
  const seen: string[] = [];
  for (const a of SL.STUDENT_ACTIONS) {
    // school = 이 학생의 지원학교가 아님(A 의 제출을 실제로 하지 않게)
    const r = await P(a, L.A, { track_id: K.B, student_id: S.B, student: S.B, link_id: 1, id: y.id, kind: "guide", school: "가상없는학교", school_year: 2028, memo: "가상 학생 메모",
      base: 0, items: [{ school: "가상없는학교", label: "가상 없는 문항", title: "가상 없는 질문", content: "가상", answer: "가상", ver: 0 }] });
    seen.push(`${a} ${r.status}`);
    ok(r.status < 500, `${a}: ${r.status}`);
    for (const v of [MARK, "가상링나", S.B]) ok(!JSON.stringify(r.json).includes(v), `${a}: 다른 학생 것이 나옴`);
  }
  eq(await mine(), before, "다른 학생 줄이 바뀜");
  eq((await P("stuMatUrl", L.A, { id: y.id })).status, 404, "다른 작업공간 자료 파일");
  for (const a of ["stuHome", "stuEssayGet", "stuIqGet"]) ok(seen.includes(`${a} 200`), `${a} 는 실제로 불렸어야 함: ${seen.join(" ")}`);
  await sql`delete from admission.materials where id = ${y.id}`;
}});

Deno.test({ name: "입시 SV3: 학생 보관(studentArchive)·구분 끝냄(studentTrackSave) 시 입시 링크 만료 연동(복원/다시 관리해도 옛 링크 거절, 다른 active 학년도 있으면 유지)", ...opts, fn: async () => {
  // 1) studentArchive(true) → 복원 후에도 예전 링크(새 24자·옛 12자 별칭 모두) 만료 거절
  const s1 = ok200(await W(T.owner, "studentSave", { name: "가상보관링크", center_id: C["weiz:송도"], school_name: "가상중학교" })).id as string;
  ok200(await W(T.owner, "studentTrackSave", { student_id: s1, school_year: 2028 }));
  const t1 = (ok200(await W(T.ad, "admEssayList")).rows as J[]).find((r) => r.name === "가상보관링크")!.track_id as number;
  const tok1 = ok200(await W(T.ad, "admLink", { track_id: t1 })).token as string;
  await sql`insert into people.student_aliases (student_id, source, source_key) values (${s1}, 'sci', 'gasangArch12')`;
  ok200(await P("stuHome", tok1));
  ok200(await P("stuHome", "gasangArch12"));
  eq(ok200(await W(T.owner, "studentArchive", { id: s1, archived: true })).links_closed, 1, "보관 응답에 막은 링크 수(화면 안내용)");
  eq(await P("stuHome", tok1), CLOSED, "보관 직후 새 링크 거절");
  eq(await P("stuHome", "gasangArch12"), CLOSED, "보관 직후 옛 링크 거절");
  eq("links_closed" in ok200(await W(T.owner, "studentArchive", { id: s1, archived: false })), false, "복원 응답에는 링크 수 없음");
  eq(await P("stuHome", tok1), CLOSED, "복원 후에도 예전 새 링크 만료 거절");
  eq(await P("stuHome", "gasangArch12"), CLOSED, "복원 후에도 옛 12자 링크 만료 거절");
  const tok1New = ok200(await W(T.ad, "admLink", { track_id: t1 })).token as string;
  ok(tok1New !== tok1, "복원 후 새 링크 발급");
  ok200(await P("stuHome", tok1New));

  // 2) studentTrackSave(done): 다른 active 학년도가 있으면 링크 유지, 마지막 active 까지 done 이면 만료(다시 active 해도 예전 링크 거절)
  const s2 = ok200(await W(T.owner, "studentSave", { name: "가상끝냄링크", center_id: C["weiz:송도"], school_name: "가상중학교" })).id as string;
  ok200(await W(T.owner, "studentTrackSave", { student_id: s2, school_year: 2028 }));
  ok200(await W(T.owner, "studentTrackSave", { student_id: s2, school_year: 2029 }));
  const t2 = (ok200(await W(T.ad, "admEssayList")).rows as J[]).find((r) => r.name === "가상끝냄링크" && r.school_year === 2029)!.track_id as number;
  const tok2 = ok200(await W(T.ad, "admLink", { track_id: t2 })).token as string;
  ok200(await P("stuHome", tok2));
  const regs2 = ok200(await W(T.owner, "studentGet", { id: s2 })).tracks.sci_regs as J[];
  const reg29 = regs2.find((x) => x.school_year === 2029)!;
  const reg28 = regs2.find((x) => x.school_year === 2028)!;
  ok200(await W(T.owner, "studentTrackSave", { student_id: s2, school_year: 2029, status: "done", ver: reg29.ver }));
  ok200(await P("stuHome", tok2)); // 2028 active 가 남아 있으므로 링크 유지
  ok200(await W(T.owner, "studentTrackSave", { student_id: s2, school_year: 2028, status: "done", ver: reg28.ver }));
  eq(await P("stuHome", tok2), CLOSED, "마지막 active 학년도 끝냄 → 링크 만료");
  ok200(await W(T.owner, "studentTrackSave", { student_id: s2, school_year: 2028, status: "active", ver: reg28.ver + 1 }));
  eq(await P("stuHome", tok2), CLOSED, "다시 관리(active)해도 예전 링크는 만료 거절");
}});

Deno.test({ name: "입시 SV5: stuIqGet answers_updated_at · stuIqSave base_at 일치 200 · 불일치 409(재조회 최신·개인정보 제외) · 생략 호환 200 · 잘못된 타입 400", ...opts, fn: async () => {
  const f = await freshLink("가상면접동시");
  await sql`insert into admission.interviews (track_id, kind, questions_json, model, created_by) values (${f.track}, 'ps', ${sql.json(QS)}, 'gasang-model', 'sad@test.kr')`;
  const g0 = ok200(await P("stuIqGet", f.link));
  eq(g0.answers_updated_at, { ps: null, record: null }, "초기 저장 시각 null");
  for (const bad of [123, true, false, null, [], {}]) {
    eq((await P("stuIqSave", f.link, { kind: "ps", items: [{ title: QT, answer: "가상" }], base_at: bad })).status, 400, `잘못된 base_at=${JSON.stringify(bad)}`);
  }
  // 최초 저장(base_at: "") → 200 + answers_updated_at 반환
  const s1 = ok200(await P("stuIqSave", f.link, { kind: "ps", items: [{ title: QT, answer: "기기A 첫 답" }], base_at: "" }));
  eq(s1.saved, 1);
  ok(typeof s1.answers_updated_at === "string" && s1.answers_updated_at.length > 0);
  const g1 = ok200(await P("stuIqGet", f.link));
  eq([g1.answers_updated_at.ps, g1.sets[0].answers_updated_at], [s1.answers_updated_at, s1.answers_updated_at]);
  // 기기 B 가 같은 base_at 로 먼저 저장 → 200
  const s2 = ok200(await P("stuIqSave", f.link, { kind: "ps", items: [{ title: QT, answer: "기기B 둘째 답" }], base_at: g1.answers_updated_at.ps }));
  ok(s2.answers_updated_at !== g1.answers_updated_at.ps);
  // 기기 A 가 옛 base_at 로 저장 시도 → 409 conflict
  const clash = await P("stuIqSave", f.link, { kind: "ps", items: [{ title: QT, answer: "기기A 늦은 덮어쓰기" }], base_at: g1.answers_updated_at.ps });
  eq([clash.status, clash.json.code], [409, "conflict"]);
  // 응답을 못 받은 내 앞 저장을 옛 base_at 로 다시 보냄(항목 128 L8): 보낸 답이 지금 값과 같으면 충돌이 아니라 성공(저장 0)
  const again = ok200(await P("stuIqSave", f.link, { kind: "ps", items: [{ title: QT, answer: "기기B 둘째 답" }], base_at: g1.answers_updated_at.ps }));
  eq([again.saved, again.answers_updated_at], [0, s2.answers_updated_at]);
  // 재조회 시 최신 답·시각 확인 및 선생님 개인정보 제외 확인
  const g2 = ok200(await P("stuIqGet", f.link));
  eq([g2.answers[0].answer, g2.answers_updated_at.ps], ["기기B 둘째 답", s2.answers_updated_at]);
  const raw = JSON.stringify([clash.json, g2]);
  for (const bad of ["sad@test.kr", "학생화면관리", "by_name", "created_by", "email"]) ok(!raw.includes(bad), `선생님 개인정보 제외: ${bad}`);
  // base_at 생략 → 기존 호환 200
  const s3 = ok200(await P("stuIqSave", f.link, { kind: "ps", items: [{ title: QT, answer: "생략 호환 답" }] }));
  eq(s3.saved, 1);
}});

Deno.test({ name: "검수 V8rK 회귀: studentArchive↔admLink 동시 30회 · 복수 트랙 동시 done 20회 · admHide 동시 10회 · stuIqSave 동일 밀리초(+1us) 동시 10회", ...opts, fn: async () => {
  const c0 = Object.entries(C).find(([k]) => k.startsWith("weiz:"))![1];
  // 1) 높음-2: studentArchive(true) ↔ admLink 동시 실행 30회 → 만료 안 된 링크 잔존 0 · 복원 뒤 재개통 0
  let leaks = 0, reopened = 0;
  await race(["studentArchive", "admLink"], {
    rounds: 30,
    setup: async (i) => {
      const sid = ok200(await W(T.owner, "studentSave", { name: `가상동시보관${i}`, center_id: c0, school_name: "가상중학교" })).id as string;
      ok200(await W(T.owner, "studentTrackSave", { student_id: sid, school_year: 2028 }));
      const [tr] = await sql`select id::int as id from people.student_tracks where student_id = ${sid} and track = 'sci' and school_year = 2028`;
      return { sid, tr: tr.id as number };
    },
    calls: [({ sid }) => W(T.owner, "studentArchive", { id: sid, archived: true }), ({ tr }) => W(T.ad, "admLink", { track_id: tr })],
    check: async ([ar, lk], { sid }) => {
      eq(ar.status, 200);
      const [live] = await sql`select count(*)::int as n from people.student_access where student_id = ${sid} and purpose = 'essay' and expires_at > now()`;
      if (live.n > 0) leaks++;
      if (lk.status === 200) {
        ok200(await W(T.owner, "studentArchive", { id: sid, archived: false }));
        if ((await P("stuHome", lk.json.token)).status === 200) reopened++;
      }
    },
  });
  eq([leaks, reopened], [0, 0], "보관↔링크 동시 실행 시 잔존·재개통 0건");

  // 2) 중간-2: 복수 active 입시 학년도 동시 studentTrackSave(done) 20회 + admHide 동시 10회 → Write Skew 0
  const liveLinks = async (sid: string) => (await sql`select count(*)::int as n from people.student_access where student_id = ${sid} and purpose = 'essay' and expires_at > now()`)[0].n;
  await race(["studentTrackSave"], {
    rounds: 20, ok: 2,
    setup: async (i) => {
      const sid = ok200(await W(T.owner, "studentSave", { name: `가상동시끝냄${i}`, center_id: c0, school_name: "가상중학교" })).id as string;
      ok200(await W(T.owner, "studentTrackSave", { student_id: sid, school_year: 2028 }));
      ok200(await W(T.owner, "studentTrackSave", { student_id: sid, school_year: 2029 }));
      const [tr] = await sql`select id::int as id from people.student_tracks where student_id = ${sid} and school_year = 2029`;
      ok200(await W(T.ad, "admLink", { track_id: tr.id }));
      const regs = ok200(await W(T.owner, "studentGet", { id: sid })).tracks.sci_regs as J[];
      return { sid, ver: (y: number) => regs.find((x) => x.school_year === y)!.ver };
    },
    calls: [2028, 2029].map((y) => ({ sid, ver }: { sid: string; ver: (y: number) => number }) => W(T.owner, "studentTrackSave", { student_id: sid, school_year: y, status: "done", ver: ver(y) })),
    check: async (_, { sid }) => eq(await liveLinks(sid), 0, "복수 트랙 동시 studentTrackSave(done) Write Skew 0건"),
  });

  await race(["admHide"], {
    rounds: 10, ok: 2,
    setup: async (i) => {
      const sid = ok200(await W(T.owner, "studentSave", { name: `가상동시숨김${i}`, center_id: c0, school_name: "가상중학교" })).id as string;
      ok200(await W(T.owner, "studentTrackSave", { student_id: sid, school_year: 2028 }));
      ok200(await W(T.owner, "studentTrackSave", { student_id: sid, school_year: 2029 }));
      const trs = await sql`select id::int as id, school_year, ver from people.student_tracks where student_id = ${sid} and track = 'sci' order by school_year`;
      ok200(await W(T.ad, "admLink", { track_id: trs[1].id }));
      return { sid, trs: trs as unknown as J[] };
    },
    calls: [0, 1].map((k) => ({ trs }: { trs: J[] }) => W(T.ad, "admHide", { track_id: trs[k].id, track_ver: trs[k].ver, hidden: true })),
    check: async (_, { sid }) => eq(await liveLinks(sid), 0, "복수 트랙 동시 admHide Write Skew 0건"),
  });

  // 3) 중간-1: stuIqSave +1us 분기 동시 10회 → [200, 409] 10/10, 마이크로초 단조 증가 보존(역행 0)
  const fm = await freshLink("가상면접마이크로");
  await sql`insert into admission.interviews (track_id, kind, questions_json, model, created_by) values (${fm.track}, 'ps', ${sql.json(QS)}, 'gasang-model', 'sad@test.kr')`;
  ok200(await P("stuIqSave", fm.link, { kind: "ps", items: [{ title: QT, answer: "초기 답" }] }));
  let double200 = 0, rollback = 0;
  for (let i = 0; i < 10; i++) {
    const [s0] = await sql`update admission.interview_answers
      set updated_at = date_trunc('second', now() + interval '5 seconds') + interval '420000 microseconds'
      where track_id = ${fm.track} and kind = 'ps' and question_title = ${QT}
      returning to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at`;
    const base0 = s0.at as string;
    const [r1, r2] = (await race(["stuIqSave"], { statuses: [200, 409], // +1us 동시 요청: 반드시 [200, 409]
      calls: ["A", "B"].map((x) => () => P("stuIqSave", fm.link, { kind: "ps", items: [{ title: QT, answer: `동시답${x}_${i}` }], base_at: base0 })) })).last;
    const sts = [r1.status, r2.status].sort();
    if (sts[0] === 200 && sts[1] === 200) double200++;
    const winAt = (r1.status === 200 ? r1.json.answers_updated_at : r2.json.answers_updated_at) as string;
    ok(winAt.endsWith("420001Z"), `마이크로초 +1us 보존: ${winAt}`);
    const [s5] = await sql`update admission.interview_answers
      set updated_at = date_trunc('second', now() + interval '5 seconds') + interval '420500 microseconds'
      where track_id = ${fm.track} and kind = 'ps' and question_title = ${QT}
      returning to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at`;
    const base5 = s5.at as string;
    const r5 = ok200(await P("stuIqSave", fm.link, { kind: "ps", items: [{ title: QT, answer: `단조답_${i}` }], base_at: base5 }));
    if (r5.answers_updated_at <= base5) rollback++;
    ok(String(r5.answers_updated_at).endsWith("420501Z"), `기존 마이크로초 보존(+1us): ${r5.answers_updated_at}`);
  }
  eq([double200, rollback], [0, 0], "동일 밀리초 동시 덮어쓰기·역행 0건");
}});

// 동시 저장 시험 틀(race.ts)로 [입시] 학생 링크 화면·선생님 화면 저장 동작: 같은 학생 자소서를 같은 순간에 → 덮어쓰지 않고 하나만, 잠금·최종 제출과 겹쳐도 잠긴 뒤 글이 들어가지 않음.
// 학생 저장은 1분에 6번 상한이 있어 회마다 새 학생 링크(freshLink)를 쓴다. 잠금은 학생·자소서 줄 잠금 한 번이라 결과가 정해져 있다.
Deno.test({ name: "동시 저장(틀): 학생 자소서 두 창·학생 저장↔선생님 잠금·최종 제출 두 번·선생님 저장 두 창·메모·학생 링크 동작 5개↔새 링크·입시 정보·제출 반려·면접 질문 초기화", ...opts, fn: async () => {
  const items = (s: string) => [{ school: SCH, label: Q1, content: `가상 ${s} 하나` }, { school: SCH, label: Q2, content: `가상 ${s} 둘` }];
  const essays = async (track: number, like: string) => (await sql`select count(*)::int as n from admission.essays where track_id = ${track} and content like ${like}`)[0].n as number;
  // 학생 두 창(같은 base) → 하나만 저장, 다른 창은 덮어쓰기 경고(conflict)
  await race(["stuEssaySave"], { rounds: 3, ok: 2,
    setup: async (i) => { const a = await freshLink(`가상두창${i}`); return { ...a, base: ok200(await P("stuEssayGet", a.link)).base }; },
    calls: ["가", "나"].map((v) => ({ link, base }: { link: string; base: number }) => P("stuEssaySave", link, { base, items: [{ school: SCH, label: Q1, content: `가상 두 창 ${v}` }] })),
    check: async (rs, { track }) => { eq(rs.filter((r) => r.json.conflict).length, 1, "한 창은 덮어쓰기 경고"); eq(await essays(track, "가상 두 창%"), 1, "글 한 줄"); } });
  // 학생 저장 ↔ 선생님 잠금: 잠금이 먼저면 저장 423, 저장이 먼저면 저장된 뒤 잠김 — 잠긴 뒤 글이 들어가지 않음
  await race(["stuEssaySave", "admEssayLock"], { rounds: 4,
    setup: async (i) => await freshLink(`가상잠금${i}`),
    calls: [({ link }) => P("stuEssaySave", link, { base: 0, force: true, items: [{ school: SCH, label: Q1, content: "가상 잠금 겹침 글" }] }), ({ track }) => W(T.ad, "admEssayLock", { track_id: track, lock: true, note: "가상" })],
    check: async ([sv, lk], { track }) => {
      eq(lk.status, 200, "잠금은 늘 됨");
      ok([200, 423].includes(sv.status), `저장 ${sv.status}`);
      eq(await essays(track, "가상 잠금 겹침 글"), sv.status === 200 ? 1 : 0, "잠긴 뒤 글 0");
    } });
  // 최종 제출 두 번 → 하나만 제출, 다른 쪽은 이미 제출(423)
  await race(["stuEssaySubmit"], { rounds: 3, ok: 1,
    setup: async (i) => { const a = await freshLink(`가상제출${i}`); return { ...a, base: ok200(await P("stuEssayGet", a.link)).base }; },
    calls: ["가", "나"].map((v) => ({ link, base }: { link: string; base: number }) => P("stuEssaySubmit", link, { base, force: true, items: items(`제출${v}`) })),
    check: async (_, { track }) => eq(await essays(track, "가상 제출%"), 2, "제출된 글 두 줄(문항마다 하나)") });
  // 선생님 두 창(같은 base) → 하나만 저장
  await race(["admEssaySave"], { rounds: 3, ok: 2,
    setup: async (i) => { const a = await freshLink(`가상선두창${i}`); return { ...a, base: ok200(await W(T.ad, "admEssayGet", { track_id: a.track })).base }; },
    calls: ["가", "나"].map((v) => ({ track, base }: { track: number; base: number }) => W(T.ad, "admEssaySave", { track_id: track, base, items: [{ school: SCH, label: Q1, content: `가상 선생님 ${v}` }] })),
    check: async (rs, { track }) => { eq(rs.filter((r) => r.json.conflict).length, 1, "한 창은 덮어쓰기 경고"); eq(await essays(track, "가상 선생님 %"), 1); } });
  // 메모·첫 화면·면접 보기: 둘이 같은 순간에 → 둘 다 성공, 메모는 둘 중 하나 그대로
  const m = await freshLink("가상메모");
  await race(["stuMemoSave"], { ok: 2, calls: ["가", "나"].map((v) => () => P("stuMemoSave", m.link, { memo: `가상 메모 ${v}` })),
    check: async () => ok(["가상 메모 가", "가상 메모 나"].includes((await sql`select student_memo from admission.profiles where track_id = ${m.track}`)[0]?.student_memo), "메모는 둘 중 하나") });
  // 학생 링크 동작 5개(링크 확인 studentAccess 가 last_used 를 써서 DB 를 바꿈 = "저장") ↔ 선생님 새 링크(renew)를 같은 순간에:
  //   500 없음 · 학생 쪽은 새 링크 전에 들어오면 200, 뒤면 닫힘(404 link_closed)만 · 끝나면 옛 링크는 닫히고 새 링크만 열림(열린 링크 줄 하나)
  //   · 학생 쪽이 하나라도 들어왔으면 옛 링크 줄의 last_used 가 찍혀 있음 (검수 PR #96 높음-2·낮음-2)
  const [mat] = await sql`select id::int as id from admission.materials where file_name = '2028_가상요강.pdf' and status = 'active'`;
  const linkOpts = async (a: string, extra: J, k: number) => {
    const g = await freshLink(`가상링경${k}`);
    const [{ sid }] = await sql`select student_id::text as sid from people.student_tracks where id = ${g.track}`;
    return {
      rounds: 3, ok: [1, 3] as [number, number],
      setup: async () => ok200(await W(T.ad, "admLink", { track_id: g.track, renew: true })).token as string, // 매 회 새 링크(last_used 비어 있음)
      calls: [(link: string) => P(a, link, extra), (link: string) => P(a, link, extra), () => W(T.ad, "admLink", { track_id: g.track, renew: true })],
      check: async (rs: { status: number; json: J }[], link: string) => {
        eq(rs[2].status, 200, "새 링크는 늘 만들어짐");
        for (const r of rs.slice(0, 2)) ok(r.status === 200 || (r.status === 404 && r.json.code === "link_closed"), `학생 쪽 ${r.status} ${r.json.code}`);
        eq(await P("stuHome", link), CLOSED, "옛 링크는 닫힘");
        ok200(await P("stuHome", rs[2].json.token as string));
        eq((await sql`select count(*)::int as n from people.student_access where student_id = ${sid} and purpose = 'essay' and expires_at > now()`)[0].n, 1, "열린 링크 하나");
        const [old] = await sql`select last_used from people.student_access where student_id = ${sid} and purpose = 'essay' order by created_at desc, id desc offset 1 limit 1`;
        if (rs.slice(0, 2).some((r) => r.status === 200)) ok(old.last_used != null, "들어온 옛 링크는 last_used 가 찍힘");
      },
    };
  };
  await race(["stuHome", "admLink"], await linkOpts("stuHome", {}, 0));
  await race(["stuIqGet", "admLink"], await linkOpts("stuIqGet", {}, 1));
  await race(["stuEssayGet", "admLink"], await linkOpts("stuEssayGet", {}, 2));
  await race(["stuMatList", "admLink"], await linkOpts("stuMatList", { kind: "guide" }, 3));
  await race(["stuMatUrl", "admLink"], await linkOpts("stuMatUrl", { id: mat.id }, 4));
  // 입시 정보(담당 선생님): 같은 ver 로 둘 → 하나 200, 하나 409
  await race(["admProfileSave"], { rounds: 3, statuses: [200, 409],
    setup: async (i) => ({ i, ver: Number((await sql`select ver from admission.profiles where track_id = ${m.track}`)[0]?.ver ?? 0) }),
    calls: ["가", "나"].map((v) => ({ i, ver }: { i: number; ver: number }) => W(T.ad, "admProfileSave", { track_id: m.track, target_school: SCH, math_teacher: `가상수학${i}${v}`, ver })) });
  // 최종 제출 반려 두 창(관리 둘) → 하나 200, 다른 쪽 409(이미 작성중), 상태는 '작성중', 반려 기록은 한 줄
  const unlockLogs = async (track: number) => (await sql`select count(*)::int as n from core.audit_log where action = '자소서 최종 제출 반려' and (detail->>'track_id')::int = ${track}`)[0].n as number;
  await race(["admEssayUnlock"], { rounds: 3, statuses: [200, 409],
    setup: async (i) => {
      const a = await freshLink(`가상반려${i}`);
      ok200(await P("stuEssaySubmit", a.link, { base: ok200(await P("stuEssayGet", a.link)).base, force: true, items: items(`반려${i}`) }));
      return a;
    },
    calls: [T.ad, T.owner].map((t) => ({ track }: { track: number }) => W(t, "admEssayUnlock", { track_id: track })),
    check: async (_, { track }) => {
      eq((await sql`select essay_status from admission.profiles where track_id = ${track}`)[0].essay_status, "작성중");
      eq(await unlockLogs(track), 1, "반려 기록 한 줄");
    } });
  // 면접 예상질문 초기화 ↔ 학생 답 저장(답이 있는 묶음 지우기는 원장만 — 항목 170, 그래서 원장 창으로): 어느 쪽이 먼저든 초기화 뒤 그 질문들의 답이 남지 않음 · 초기화 두 창은 하나 200, 다른 쪽 404(이미 지움)
  const iqSetup = async (i: number, tag: string) => {
    const a = await freshLink(`가상초기화${tag}${i}`);
    await sql`insert into admission.interviews (track_id, kind, questions_json, model, created_by) values (${a.track}, 'ps', ${sql.json(QS)}, 'gasang-model', 'sad@test.kr')`;
    ok200(await P("stuIqSave", a.link, { kind: "ps", items: [{ title: QT, answer: `가상 처음 답 ${i}` }] }));
    return a;
  };
  const iqLeft = async (track: number) => (await sql`select (select count(*) from admission.interviews where track_id = ${track})::int as q, (select count(*) from admission.interview_answers where track_id = ${track})::int as a`)[0];
  await race(["admIqReset", "stuIqSave"], { rounds: 4,
    setup: (i) => iqSetup(i, "답"),
    calls: [({ track }) => W(T.owner, "admIqReset", { track_id: track, kind: "ps" }), ({ link }) => P("stuIqSave", link, { kind: "ps", items: [{ title: QT, answer: "가상 겹친 답" }] })],
    check: async ([rs, sv], { track }) => {
      eq(rs.status, 200, "초기화는 늘 됨");
      ok(sv.status === 200 || (sv.status >= 400 && sv.status < 500), `답 저장 ${sv.status}`);
      eq(await iqLeft(track), { q: 0, a: 0 }, "초기화 뒤 질문·답 0");
    } });
  // 답 0개라고 묻고 지우는 순간 학생이 첫 답을 쓰면: 지워지거나(답은 저장 안 됨) 남거나(답이 남음) 둘 중 하나 — 저장됐다고 한 답이 지워지는 일은 없음(전수조사 169)
  await race(["admIqReset", "stuIqSave"], { rounds: 8,
    setup: async (i) => {
      const a = await freshLink(`가상초기화영${i}`);
      await sql`insert into admission.interviews (track_id, kind, questions_json, model, created_by) values (${a.track}, 'ps', ${sql.json(QS)}, 'gasang-model', 'sad@test.kr')`;
      return a;
    },
    calls: [({ track }) => W(T.owner, "admIqReset", { track_id: track, kind: "ps", answers: 0 }), ({ link }) => P("stuIqSave", link, { kind: "ps", items: [{ title: QT, answer: "가상 첫 답" }] })],
    check: async ([rs, sv], { track }) => {
      const left = await iqLeft(track);
      if (sv.status === 200) eq([rs.status, rs.json.code, left.a], [409, "answers_grew", 1], "저장된 답은 남음");
      else eq([rs.status, sv.status, left], [200, 409, { q: 0, a: 0 }], "먼저 지웠으면 저장이 막힘");
    } });
  await race(["admIqReset"], { rounds: 3, statuses: [200, 404],
    setup: (i) => iqSetup(i, "둘"),
    calls: [T.owner, T.owner].map((t) => ({ track }: { track: number }) => W(t, "admIqReset", { track_id: track, kind: "ps" })),
    check: async (_, { track }) => eq(await iqLeft(track), { q: 0, a: 0 }) });
}});

Deno.test({ name: "정리: 영역 다시 끄기(시험 DB)", ...opts, fn: async () => {
  await sql`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'admission'`;
  await sql`delete from admission.essay_schools where workspace_id = 'weiz' and school_name = ${SCH}`.catch(() => {});
  await sql.end();
  await jwks.shutdown(); // 같은 JWKS 포트를 다음 시험 파일이 다시 연다: 앞 서버를 닫아 남은 연결과 부딪히지 않게(검수 PR #96 낮음-1)
}});
