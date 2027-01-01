// 7-A-2 서버 시험(1): 작업공간 B(외고·국제고) 입시 — 권한·작업공간 격리·160점 채점 저장·지원학교 미정 4가지 막음·지원학교 바꾸면 자소서 상태 다시 계산(실패하면 되돌림)
//   ·옛 9자 링크(ysie)·예상질문 답 첨삭(iv_annot) 공유. 공통과제·공통면접질문·모의면접은 admission_yonsei_ops_test.ts.
//   7-D: 생기부 PDF 올리기(학기 없이 '생기부 전체')·원본 10분 주소·파싱 원문·AI 자동 채점(가짜 AI → 서버가 160점·동점자·🚨 다시 계산)·권한 403·학생 링크 401·다른 작업공간 404.
// 자료는 모두 지어낸 가상 자료(학교 이름도 가상: 별빛국제고·다솜외고). 로컬 Postgres(db_reset 후, 이 파일이 만든 줄만 봄).
// 실제 AI 는 부르지 않는다(가짜 응답 — 아래 AI). 저장소도 가짜(fake_storage.ts).
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { race, same, watch } from "./race.ts";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { FAKE_KEY, serveStorage } from "./fake_storage.ts";
import { foreignColumns, scoreForeign, type ForeignRecord } from "../../supabase/functions/api/lib/admission_foreign.ts";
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
serveJwks(JWKS_PORT);
const handle = watch((await import("../../supabase/functions/api/handler.ts")).handle);
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });

// ---- 가짜 AI(7-D, 지어낸 응답). 지시문 표지로 어느 호출인지 안다: <<FO_AREA>> = 근거 뽑기, <<FO_REPORT>> = 총평 ----
const AI = { mode: "ok" as "ok" | "areaErr" | "reportErr", calls: [] as { kind: string; text: string }[] };
const FO_TEXT = "가상 생기부 파싱 글자(가상중 가상외가 가상외나 가상외다 가상외과): 2학년·3학년 영어·국어·사회 성취도와 출결이 적힌 가상의 학교생활기록부입니다. ".repeat(4);
// AI 가 보내는 근거(일부러 소문자·글자 숫자·모르는 값·쓸데없는 칸을 섞음 — 서버가 모양만 골라 계산해야 함)
const FO_AI = { englishGrades: { "2-1": "a", "2-2": "B", "3-1": "A", "3-2": "P" }, koreanGrades: { "3-1": "b", "2-2": "A" }, socialGrades: { "3-1": "A", "2-1": "z" },
  attendance: { unexcusedAbsences: "2", unexcusedLates: 4, unexcusedEarlyLeaves: null, unexcusedResults: "가상" }, schoolViolence: "없음", totalScore: 160, area1: 999 };
const FO_BASIS = { englishGrades: { "2-1": "A", "2-2": "B", "3-1": "A" }, koreanGrades: { "2-2": "A", "3-1": "B" }, socialGrades: { "3-1": "A" },
  attendance: { unexcusedAbsences: 2, unexcusedLates: 4, unexcusedEarlyLeaves: 0, unexcusedResults: 0 }, schoolViolence: "없음" };
const realFetch = globalThis.fetch;
globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => {
  if (!String(u).startsWith("https://generativelanguage.googleapis.com/")) return realFetch(u, init);
  const parts = JSON.parse(String(init?.body)).contents[0].parts as J[], text = parts.map((p) => p.text ?? "").join("");
  const kind = parts[0].inline_data ? "pdf" : text.includes("<<FO_REPORT>>") ? "report" : text.includes("<<FO_AREA>>") ? "area" : "?";
  AI.calls.push({ kind, text });
  if ((AI.mode === "areaErr" && kind === "area") || (AI.mode === "reportErr" && kind === "report")) return new Response(JSON.stringify({ error: { message: "boom" } }), { status: 400 });
  const out = kind === "pdf" ? FO_TEXT : kind === "report" ? JSON.stringify({ overallReport: "가상 사정관 총평" }) : JSON.stringify(FO_AI);
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: out }] } }] }));
}) as typeof fetch;

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
async function call(body: J): Promise<{ status: number; json: J }> {
  const res = await handle(new Request("http://x/api", {
    method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string, name = email) => {
  const r = await call({ action: "login", credential: await googleToken({ email, name }) });
  eq(r.status, 200, `로그인 ${email}: ${JSON.stringify(r.json)}`);
  return r.json.token as string;
};
const opts = { sanitizeOps: false, sanitizeResources: false };
const Y = (token: string, action: string, b: J = {}) => call({ action, token, ws: "yonsei", ...b });
const A = (token: string, action: string, b: J = {}) => call({ action, token, ws: "weiz", ...b });
const P = (action: string, link: string, b: J = {}) => call({ action, link, ...b });
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
const T: Record<string, string> = {}, S: Record<string, string> = {}, K: Record<string, number> = {}, L: Record<string, string> = {};
const SCH1 = "별빛국제고", SCH2 = "다솜외고", Q1 = "가상 지원 동기", Q2 = "가상 학업 계획", UN = "지원학교 미정";
const CLOSED = { status: 404, code: "link_closed" };
const closed = (r: { status: number; json: J }) => ({ status: r.status, code: r.json.code });
/** 작업공간 B 목록의 이 파일 학생(이름 → 줄) */
const yRows = async (tk = T.yad) => Object.fromEntries((ok200(await Y(tk, "admList")).rows as J[]).filter((r) => r.name.startsWith("가상외")).map((r) => [r.name, r]));

Deno.test({ name: "준비: 입시 영역 켜기(시험 DB 만)·계정(작업공간 B 열람·입력·관리, A 관리)·학교 문항·가상 학생·링크", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  const C: Record<string, number> = {};
  for (const c of (await call({ action: "me", token: T.owner })).json.centers) C[c.workspace_id + ":" + c.name] = c.id;
  const YC = Object.entries(C).find(([k]) => k.startsWith("yonsei:"))![1], WC = Object.entries(C).find(([k]) => k.startsWith("weiz:"))![1];
  const m = (ws: string, role: string) => ({ workspace_id: ws, area: "admission", role, center_ids: null });
  for (const [u, ms] of [["yvw", [m("yonsei", "viewer")]], ["yed", [m("yonsei", "editor")]], ["yad", [m("yonsei", "admin")]], ["wad", [m("weiz", "admin")]]] as [string, J[]][]) {
    await login(`f${u}@test.kr`, `외고${u}`);
    ok200(await call({ action: "userSave", token: T.owner, email: `f${u}@test.kr`, status: "approved", memberships: ms }));
    T[u] = await login(`f${u}@test.kr`, `외고${u}`);
  }
  await sql`update core.workspace_areas set ready = true where area = 'admission' and workspace_id in ('weiz', 'yonsei')`;
  for (const [n, q] of [[SCH1, Q1], [SCH2, Q2]]) {
    ok200(await Y(T.yad, "admEssaySchoolSave", { school_name: n, school_year: "", include_spaces: true, questions: [{ label: q, content: "가상 문항", limit_chars: 500, details: [] }] }));
  }
  for (const [k, n] of [["F1", "가상외가"], ["F2", "가상외나"], ["F3", "가상외다"]]) {
    S[k] = ok200(await Y(T.owner, "studentSave", { name: n, center_id: YC, school_name: "가상중학교" })).id;
    ok200(await Y(T.owner, "studentTrackSave", { student_id: S[k], school_year: 2028 }));
  }
  S.W1 = ok200(await A(T.owner, "studentSave", { name: "가상외과", center_id: WC, school_name: "가상중학교" })).id;
  ok200(await A(T.owner, "studentTrackSave", { student_id: S.W1, school_year: 2028 }));
  eq((await sql`select track from people.student_tracks where student_id = ${S.F1}`).map((r) => r.track), ["foreign"], "작업공간 B 등록 = foreign");
  const r = await yRows();
  for (const k of ["F1", "F2", "F3"]) K[k] = r[{ F1: "가상외가", F2: "가상외나", F3: "가상외다" }[k]!].track_id;
  K.W1 = (ok200(await A(T.wad, "admList")).rows as J[]).find((x) => x.name === "가상외과")!.track_id;
  ok200(await Y(T.yad, "admProfileSave", { track_id: K.F1, target_school: SCH1, teacher_name: "가상 담당", class_group: "A반", ver: 0 }));
  for (const k of ["F1", "F2", "F3"]) L[k] = ok200(await Y(T.yad, "admLink", { track_id: K[k] })).token;
}});

Deno.test({ name: "권한: 열람·입력·관리 · 학생 링크로 선생님 동작 못 부름 · 작업공간 A 전용 기능은 B 에서 404", ...opts, fn: async () => {
  const sid = { student_id: S.F1, school_year: 2028 };
  ok200(await Y(T.yvw, "admForeignGet", sid));
  ok200(await Y(T.yvw, "admAsgList"));
  for (const a of ["admForeignSave", "admProfileSave", "admAsgSettings", "admAsgSave", "admCiqGet", "admCiqSave", "admMockGet", "admMockDaySave", "admMockSlotSave", "admMockSchoolSave"]) {
    eq((await Y(T.yvw, a, { ...sid, track_id: K.F1 })).status, 403, `열람 ${a}`);
  }
  ok200(await Y(T.yed, "admCiqGet", sid));
  ok200(await Y(T.yed, "admMockGet", sid));
  for (const a of ["admForeignSave", "admAsgSettings", "admAsgSave", "admCiqSave", "admScoringSave"]) eq((await Y(T.yed, a, sid)).status, 403, `입력 ${a}`);
  // 학생 링크 값만으로는 로그인 동작을 못 부름(공통면접질문·모의면접은 학생 화면에 없음)
  for (const a of ["admCiqGet", "admMockGet", "admForeignGet", "admAsgSettings", "admAsgAnswers", "admMockSlotSave"]) {
    eq((await call({ action: a, ws: "yonsei", link: L.F1, ...sid, track_id: K.F1 })).status, 401, `학생 링크 ${a}`);
  }
  // 작업공간 A 전용(400점 진단·채점 기준·일괄·우수 예시·과학고 채점 근거)은 B 에서 없음
  for (const a of ["admScoringSave", "admExemplars", "admPending", "admSciBasis"]) eq((await Y(T.yad, a, sid)).status, 404, `B 에 없는 기능 ${a}`);
  eq(ok200(await Y(T.yad, "admSettings")).scoring, null, "B 설정에는 채점 기준 없음");
  // 작업공간 B 전용은 A 에서 없음
  for (const a of ["admForeignGet", "admForeignSave", "admAsgSettings", "admAsgSave", "admAsgList", "admCiqGet"]) eq((await A(T.wad, a, sid)).status, 404, `A 에 없는 기능 ${a}`);
  // 모의면접 일정은 항목 170 3단계부터 A 에도 있다(영재학교·과학고 탭 — admission_mock_gifted_test)
}});

Deno.test({ name: "작업공간 격리: A·B 목록이 섞이지 않음 · 서로의 학생·등록 줄 번호는 404 · B 목록 칸(담당·학급)", ...opts, fn: async () => {
  const yr = await yRows();
  eq(Object.keys(yr).sort(), ["가상외가", "가상외나", "가상외다"], "B 목록에 A 학생 없음");
  eq([yr["가상외가"].teacher_name, yr["가상외가"].class_group], ["가상 담당", "A반"], "B 목록에 담당·학급");
  ok(!(ok200(await A(T.wad, "admList")).rows as J[]).some((r) => r.name.startsWith("가상외") && r.name !== "가상외과"), "A 목록에 B 학생 없음");
  eq((await Y(T.yad, "admForeignGet", { student_id: S.W1 })).status, 404, "B 에서 A 학생");
  eq((await Y(T.yad, "admProfileSave", { track_id: K.W1, target_school: SCH1, ver: 0 })).status, 404, "B 에서 A 등록 줄");
  eq((await Y(T.yad, "admEssayGet", { track_id: K.W1 })).status, 404, "B 에서 A 자소서");
  eq((await A(T.wad, "admEssayGet", { track_id: K.F1 })).status, 404, "A 에서 B 자소서");
  eq((await A(T.wad, "admPassSave", { track_id: K.F1, key: "result_1st", value: "합", ver: 0 })).status, 404, "A 에서 B 합불");
  // B 합불: 서류 1단계·최종 2단계만(영재학교 칸 없음)
  ok200(await Y(T.yad, "admPassSave", { track_id: K.F1, key: "result_1st", value: "합", ver: yr["가상외가"].ver }));
  eq((await Y(T.yad, "admPassSave", { track_id: K.F1, key: "gifted_1st", value: "합", ver: (await yRows())["가상외가"].ver })).status, 400, "B 에 영재학교 합불 없음");
}});

Deno.test({ name: "160점 채점 저장: 음수·아주 큰·소수 출결과 모르는 등급 거절 · 총점 범위 · 담당(열람)은 근거만, 관리는 점수까지", ...opts, fn: async () => {
  const basis = (att: J = {}, en: J = { "2-1": "A", "2-2": "B", "3-1": "A" }) => ({ englishGrades: en, koreanGrades: { "3-1": "B" }, socialGrades: {}, attendance: att, schoolViolence: "" });
  for (const att of [{ unexcusedAbsences: -1 }, { unexcusedLates: 366 }, { unexcusedResults: 1.5 }, { unexcusedEarlyLeaves: "-3" }, { unexcusedAbsences: 1e9 }]) {
    eq((await Y(T.yad, "admForeignSave", { student_id: S.F1, basis: basis(att) })).status, 400, `출결 거절 ${JSON.stringify(att)}`);
  }
  eq((await Y(T.yad, "admForeignSave", { student_id: S.F1, basis: basis({}, { "2-1": "F" }) })).status, 400, "모르는 등급");
  const before = (await sql`select count(*)::int as n from admission.diagnoses where student_id = ${S.F1}`)[0].n;
  eq(before, 0, "거절된 저장은 줄을 남기지 않음");
  const s = ok200(await Y(T.yad, "admForeignSave", { student_id: S.F1, basis: basis({ unexcusedAbsences: 365, unexcusedLates: 365, unexcusedEarlyLeaves: 365, unexcusedResults: 365 }), report: "가상 보고" }));
  ok(s.total >= -100 && s.total <= 400 && s.total <= 160, `총점 범위 ${s.total}`);
  const [d] = await sql`select engine, stage, total::float8 as total from admission.diagnoses where id = ${s.id}`;
  eq([d.engine, d.stage, d.total], ["foreign", "ALL", s.total]);
  const tv = ok200(await Y(T.yvw, "admForeignGet", { student_id: S.F1 }));
  eq(tv.basis.cards.length, 4, "카드 4장");
  for (const c of tv.basis.cards) eq(Object.keys(c).sort(), ["key", "quote", "range", "title"], "열람은 근거 문장만");
  eq([tv.basis.input, tv.basis.report], [undefined, "가상 보고"], "열람은 입력값 없음 · 종합 총평(메모)은 읽음(원본과 같음, 7-D 검수 M-2)");
  const ad = ok200(await Y(T.yad, "admForeignGet", { student_id: S.F1 }));
  ok(Object.keys(ad.basis.cards[0]).length > 4 && ad.basis.input.attendance.unexcusedAbsences === 365 && ad.basis.report === "가상 보고", "관리는 점수·입력값까지");
  eq(ok200(await Y(T.yad, "admList")).rows.find((r: J) => r.name === "가상외가").tb_string, s.tb_string, "목록에 동점자 글자");
  // 학생 연락처(옛 외고 점수 근거 창 머리): [연락처] 표를 볼 수 있는 입력 이상에게만 · 학부모 연락처는 보내지 않음
  const [was] = await sql`select student_phone, parent_phone from people.students where id = ${S.F1}`;
  await sql`update people.students set student_phone = '010-0000-7777', parent_phone = '010-0000-8888' where id = ${S.F1}`;
  for (const tk of [T.yvw, T.yed, T.yad]) {
    const r = ok200(await Y(tk, "admForeignGet", { student_id: S.F1 })), sees = (await Y(tk, "admContacts")).status === 200;
    eq([sees, "student_phone" in r, r.student_phone ?? "", JSON.stringify(r).includes("010-0000-8888")], [tk !== T.yvw, sees, sees ? "010-0000-7777" : "", false], "연락처는 표와 같은 판정");
  }
  await sql`update people.students set student_phone = ${was.student_phone}, parent_phone = ${was.parent_phone} where id = ${S.F1}`;
  // 국어·사회가 한 칸도 없으면 동점자 카드가 (안정)이 아니라 [성적 없음](총괄 12-25). 점수는 그대로 · 한 칸이라도 있으면 원본대로
  const tie = async (g: J) => { const r = ok200(await Y(T.yad, "admForeignSave", { student_id: S.F1, basis: { ...basis(), koreanGrades: g } })); return [r.total, ok200(await Y(T.yvw, "admForeignGet", { student_id: S.F1 })).basis.cards[2].title]; };
  eq(await tie({}), [156, "3. 동점자 사정 우선순위 [성적 없음]"], "국어·사회 성적 없음");
  eq(await tie({ "3-1": "A" }), [156, "3. 동점자 사정 우선순위 (안정)"], "한 칸이라도 있으면 원본대로");
  // 옮겨 온 기록은 점수가 빌 수 있다(근거가 비었거나 깨짐): 점수도 근거 카드도 지어내지 않음(빈 근거를 다시 셈하면 모두 A 로 채워 160점) · 총평과 지난 기록은 그대로 보임
  const [e] = await sql`insert into admission.diagnoses (student_id, engine, stage, total, report_md, created_at) values (${S.F1}, 'foreign', 'ALL', null, '가상 옛 총평', now() + interval '1 second') returning id::int as id`;
  for (const tk of [T.yvw, T.yad]) {
    const r = ok200(await Y(tk, "admForeignGet", { student_id: S.F1 }));
    eq([r.list[0].id, r.list[0].total, r.list[0].text], [e.id, null, "점수 없음"], "이력의 빈 점수");
    eq([r.basis.id, r.basis.total, r.basis.tb_string, r.basis.alert, r.basis.cards, r.basis.report], [e.id, null, "", false, [], "가상 옛 총평"], "가장 최근 기록의 점수가 비었을 때");
    const old = ok200(await Y(tk, "admForeignGet", { student_id: S.F1, diagnosis_id: r.list[1].id })).basis;
    eq([old.total, old.cards.length], [156, 4], "지난 기록은 그대로");
  }
  await sql`delete from admission.diagnoses where id = ${e.id}`;
  // 같은 학생을 두 관리가 동시에 채점 저장 → 둘 다 이력으로 남음(덮어쓰지 않음, 원본도 저장마다 새 줄). 3회
  await race(["admForeignSave"], {
    rounds: 3,
    setup: async () => (await sql`select count(*)::int as n from admission.diagnoses where student_id = ${S.F1}`)[0].n as number,
    calls: same(2, (_n: number, k: number) => Y(T.yad, "admForeignSave", { student_id: S.F1, basis: basis({ unexcusedLates: k }) })),
    statuses: [200, 200],
    check: async (_rs, n) => eq((await sql`select count(*)::int as n from admission.diagnoses where student_id = ${S.F1}`)[0].n, n + 2),
  });
}});

Deno.test({ name: "지원학교 미정: 기본 통합문항으로 작성·저장은 됨 · 최종 제출·AI 도움받기·AI 체크리스트·자소서 기반 예상질문 4가지는 막음", ...opts, fn: async () => {
  const h = ok200(await P("stuHome", L.F2));
  eq([h.ws, h.target, h.undecided], ["yonsei", UN, true]);
  const g = ok200(await P("stuEssayGet", L.F2));
  ok(JSON.stringify(g).includes("통합문항"), "기본 통합문항");
  eq(ok200(await P("stuEssaySave", L.F2, { base: 0, items: [{ school: UN, label: "통합문항", content: "가상 미정 학생 글" }] })).saved, 1, "저장은 됨");
  const sub = await P("stuEssaySubmit", L.F2, { items: [] });
  eq([sub.status, sub.json.code], [409, "target_unset"], "최종 제출 막음");
  for (const kind of ["help", "checklist"]) {
    const r = await Y(T.yad, "admEssayAi", { track_id: K.F2, kind, school: UN, label: "통합문항", req: `r-${kind}`, text: "가상" });
    eq([r.status, r.json.code], [409, "target_unset"], `AI ${kind} 막음`);
  }
  const iq = await Y(T.yad, "admIqAi", { track_id: K.F2, kind: "ps", req: "r-ps" });
  eq([iq.status, iq.json.code], [409, "target_unset"], "자소서 기반 예상질문 막음");
  eq((await Y(T.yad, "admProfileSave", { track_id: K.F2, target_school: UN, ver: 0 })).status, 400, "'지원학교 미정'을 학교로 고를 수 없음");
}});

Deno.test({ name: "지원학교 바꾸기: 자소서 상태 다시 계산(최종제출 풀림) · 중간 실패면 지원학교·상태 모두 그대로(되돌림)", ...opts, fn: async () => {
  ok200(await P("stuEssaySave", L.F1, { base: 0, items: [{ school: SCH1, label: Q1, content: "가상 학생 지원 동기 글" }] }));
  eq(ok200(await P("stuEssaySubmit", L.F1, { items: [] })).status, "최종제출");
  const state = async () => (await sql`select p.essay_status, (select string_agg(school_name, ',') from admission.targets where track_id = ${K.F1}) as t
    from admission.profiles p where p.track_id = ${K.F1}`)[0];
  eq({ ...await state() }, { essay_status: "최종제출", t: SCH1 });
  const ver = (await yRows())["가상외가"].ver;
  // 상태를 바꾸는 순간 DB 가 실패하게 한다(시험 DB 에만 잠시) → 지원학교 바꾼 것도 함께 되돌아가야 함
  await sql.unsafe(`create or replace function admission.t7a2_fail() returns trigger language plpgsql as $$ begin
      if new.essay_status is distinct from old.essay_status then raise exception 't7a2 시험 실패'; end if; return new; end $$;
    create trigger t7a2_fail before update on admission.profiles for each row execute function admission.t7a2_fail();`);
  try {
    const r = await Y(T.yad, "admProfileSave", { track_id: K.F1, target_school: SCH2, teacher_name: "가상 담당", class_group: "A반", ver });
    ok(r.status >= 500, `실패 ${r.status}`);
  } finally {
    await sql.unsafe(`drop trigger if exists t7a2_fail on admission.profiles; drop function if exists admission.t7a2_fail();`);
  }
  eq({ ...await state() }, { essay_status: "최종제출", t: SCH1 }, "되돌림: 지원학교·상태 그대로");
  const ok1 = ok200(await Y(T.yad, "admProfileSave", { track_id: K.F1, target_school: SCH2, teacher_name: "가상 담당", class_group: "B반", ver }));
  eq(ok1.essay_status, "작성전", "새 학교 글이 없으면 작성전(최종제출 풀림)");
  eq({ ...await state() }, { essay_status: "작성전", t: SCH2 });
  eq((await yRows())["가상외가"].class_group, "B반", "학급도 저장");
  eq(ok200(await P("stuHome", L.F1)).target, SCH2);
  // 원래 학교로 돌아가면 그 학교 글이 있으므로 작성중
  const v2 = (await yRows())["가상외가"].ver;
  eq(ok200(await Y(T.yad, "admProfileSave", { track_id: K.F1, target_school: SCH1, ver: v2 })).essay_status, "작성중");
}});

Deno.test({ name: "옛 9자 링크(ysie): 새 링크 줄이 있으면 작업공간 B 로 열림 · 8자·A 학생 ysie 값·대소문자 다른 값은 닫힘", ...opts, fn: async () => {
  await sql`insert into people.student_aliases (student_id, source, source_key) values (${S.F3}, 'ysie', 'gasang9ch'), (${S.F3}, 'ysie', 'gasang8c'), (${S.W1}, 'ysie', 'gasangW9x')`;
  const h = ok200(await P("stuHome", "gasang9ch"));
  eq([h.ws, h.student.name], ["yonsei", "가상외다"], "9자 옛 값 열림");
  eq(closed(await P("stuHome", "gasang8c")), CLOSED, "8자는 닫힘");
  ok200(await A(T.wad, "admLink", { track_id: K.W1 }));
  eq(closed(await P("stuHome", "gasangW9x")), CLOSED, "작업공간 A 학생의 ysie 값은 닫힘");
  eq(closed(await P("stuHome", "GASANG9CH")), CLOSED, "대소문자만 다른 값은 닫힘");
  ok200(await Y(T.yad, "admLink", { track_id: K.F3, renew: true }));
  eq(closed(await P("stuHome", "gasang9ch")), CLOSED, "새 링크를 만들면 옛 링크도 막힘");
}});

Deno.test({ name: "예상질문 답 첨삭(iv_annot): 작업공간 B 도 같은 기능 · 학생 링크로 읽기 · A 에서는 404 · 묻는 사이 답이 늘면 질문과 답을 삭제하지 않음", ...opts, fn: async () => {
  const QS = [{ qNum: 1, mainCategory: "가상 대분류", subCategory: "가상 중분류", subTitle: "가상 소제목", mainQuestion: "가상 면접 질문", intention: "가상 의도", tailQuestions: [] }];
  const TT = "📝 Q1. [가상 대분류 - 가상 중분류] 가상 소제목";
  await sql`insert into admission.interviews (track_id, kind, questions_json) values (${K.F1}, 'record', ${sql.json(QS)})`;
  await sql`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${K.F1}, 'record', ${TT}, '가상 외고 학생 답 하나')`;
  const base = { track_id: K.F1, kind: "record", question_title: TT, quote: "답 하나", occurrence: 0, color: "blue", memo: "가상 메모" };
  eq((await Y(T.yvw, "admIqAnnotSave", base)).status, 403, "열람은 못 담");
  eq((await A(T.wad, "admIqAnnotSave", base)).status, 404, "작업공간 A 에서 B 학생");
  const a = ok200(await Y(T.yed, "admIqAnnotSave", base));
  eq((ok200(await Y(T.yvw, "admIqGet", { track_id: K.F1 })).annotations as J[]).map((x) => x.id), [a.id], "선생님 보기");
  eq((ok200(await P("stuIqGet", L.F1)).annotations as J[]).map((x) => [x.id, x.memo]), [[a.id, "가상 메모"]], "학생 링크로 읽기");
  // 질문과 답 삭제: 확인 창이 말한 답 수보다 지금 답이 많으면 지우지 않고 새 수를 알림(전수조사 169 — 작업공간 A 와 같은 함수)
  const g = await Y(T.owner, "admIqReset", { track_id: K.F1, kind: "record", answers: 0 });
  eq([g.status, g.json.code, /0개에서 1개가 되었습니다/.test(g.json.error)], [409, "answers_grew", true]);
  eq((ok200(await Y(T.yvw, "admIqGet", { track_id: K.F1 })).answers as J[]).length, 1, "답은 그대로");
}});

Deno.test({ name: "검수 L-3: 작업공간 B 의 기출 자료 줄은 보기·고치기·숨기기 모두 404(입학요강 줄은 됨)", ...opts, fn: async () => {
  const add = async (kind: string) => (await sql`insert into admission.materials (workspace_id, kind, file_name, storage_path) values ('yonsei', ${kind}, 't7a2.pdf', ${kind + "/t7a2-l3.pdf"}) returning id::int as id`)[0].id as number;
  const ex = await add("exam"), gd = await add("guide");
  try {
    eq((await Y(T.yad, "admMatSave", { id: ex, file_name: "바꿈.pdf", school: "" })).status, 404, "기출 고치기");
    eq((await Y(T.yad, "admMatArchive", { id: ex, archived: true })).status, 404, "기출 숨기기");
    eq((await Y(T.yad, "admMatUrl", { id: ex })).status, 404, "기출 보기");
    eq((await sql`select file_name, status from admission.materials where id = ${ex}`)[0], { file_name: "t7a2.pdf", status: "active" }, "기출 줄 그대로");
    ok200(await Y(T.yad, "admMatSave", { id: gd, file_name: "바꿈.pdf", school: "" }));
    // 틀96: 넘친 파일 이름 · 학교를 자르지 않고 거절(.pdf 를 붙이면 넘는 것도). 한도까지는 그대로
    for (const [b, msg] of [[{ file_name: "가".repeat(197) + ".pdf" }, "파일 이름은 200자까지입니다(지금 201자). 줄여서 다시 저장해 주세요."], [{ file_name: "가".repeat(198) }, "파일 이름은 끝에 붙는 .pdf 까지 더해 200자까지입니다(지금 202자). 줄여서 다시 저장해 주세요."],
      [{ file_name: "가상.pdf", school: "가".repeat(61) }, "학교 이름은 60자까지입니다(지금 61자). 줄여서 다시 저장해 주세요."]] as const) {
      const r = await Y(T.yad, "admMatSave", { id: gd, school: "", ...b });
      eq([r.status, r.json.error], [400, msg]);
    }
    ok200(await Y(T.yad, "admMatSave", { id: gd, file_name: "가".repeat(196), school: "나".repeat(60) }));
    eq((await sql`select file_name, school_name from admission.materials where id = ${gd}`)[0], { file_name: "가".repeat(196) + ".pdf", school_name: "나".repeat(60) }, "한도까지는 그대로");
    ok200(await Y(T.yad, "admMatArchive", { id: gd, archived: true }));
  } finally {
    await sql`delete from admission.materials where id in (${ex}, ${gd})`;
  }
}});

// ---- 7-D: 생기부 PDF·원본 보기·파싱 원문·AI 자동 채점 ----
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitJob(tk: string, id: string): Promise<J> {
  for (let i = 0; i < 200; i++) {
    const j = ok200(await Y(tk, "admJobGet", { job_id: id })).job;
    if (j.status === "done" || j.status === "failed") return j;
    await sleep(50);
  }
  throw new Error("작업이 끝나지 않음");
}
const PDF = new TextEncoder().encode("%PDF-1.4 가상 외고 생기부");
const FO: Record<string, number> = {};

Deno.test({ name: "7-D 올리기: AI 키·지시문 없으면 올리기 전에 멈춤 · 열람 403 · 입력은 올림(학기 없이 생기부 전체) → PDF 읽기", ...opts, fn: async () => {
  const pre = { student_id: S.F2, stage: "Z", size: PDF.length };
  eq((await Y(T.yvw, "admUploadUrl", pre)).status, 403, "열람은 못 올림");
  eq((await Y(T.yed, "admUploadUrl", pre)).json.code, "ai_off", "AI 키 없음");
  await sql`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb)
    on conflict (key) do update set value = excluded.value`;
  eq((await Y(T.yed, "admUploadUrl", pre)).json.code, "prompt_missing", "PDF 지시문 없음(작업공간 B 지시문은 따로)");
  for (const [k, c] of [["pdf", "가상 PDF 지시문"], ["common", "가상 공통 지시문"], ["area1", "<<FO_AREA>> 가상 영역1 지시문"]]) {
    await sql`insert into ai.prompts (workspace_id, area, key, version, content) values ('yonsei', 'admission', ${k}, 1, ${c})`;
  }
  eq((await Y(T.yed, "admUploadUrl", { ...pre, diagnose: true })).status, 404, "올리면서 채점은 없음(채점은 [AI 자동 채점])");
  const u = ok200(await Y(T.yed, "admUploadUrl", pre));
  ok(/_ALL_[0-9a-f]{12}\.pdf$/.test(ok200(await Y(T.yed, "admUploadUrl", { ...pre, stage: "../../가상" })).path), "보낸 학기 글자는 파일 위치에 넣지 않음(늘 ALL)");
  eq((await realFetch(u.url, { method: "PUT", body: PDF, headers: { "content-type": "application/pdf", "x-upsert": "false" } })).status, 200);
  eq((await A(T.wad, "admRecordAdd", { student_id: S.F2, stage: "B", path: u.path })).status, 404, "작업공간 A 에서 B 학생 등록");
  const add = ok200(await Y(T.yed, "admRecordAdd", { student_id: S.F2, stage: "Z", path: u.path }));
  eq((await waitJob(T.yed, add.job_id)).status, "done");
  const [f] = await sql`select stage, file_name, parsed_text from admission.record_files where id = ${add.record_file_id}`;
  eq([f.stage, f.file_name, f.parsed_text], ["ALL", "[생기부] 가상외나 가상중 전 학기.pdf", FO_TEXT], "학기 = 생기부 전체 · 글자 저장");
  FO.file = add.record_file_id;
  const st = ok200(await Y(T.yvw, "admStudent", { student_id: S.F2 }));
  eq(st.files.map((x: J) => [x.id, x.stage, x.has_file, x.has_text]), [[FO.file, "ALL", true, true]], "학생 화면 파일 줄");
}});

Deno.test({ name: "7-D 원본 보기(10분 주소)·파싱 원문: 권한·학생 링크 401·다른 작업공간 404", ...opts, fn: async () => {
  const v = ok200(await Y(T.yvw, "admRecordUrl", { record_file_id: FO.file }));
  ok(String(v.url).includes("/object/sign/records/") && v.seconds === 600, `10분 서명 주소 ${v.url}`);
  eq(new URL(ok200(await Y(T.yvw, "admRecordUrl", { record_file_id: FO.file, download: true })).url).searchParams.get("download"), "[생기부] 가상외나(가상중).pdf", "받는 이름");
  eq((await A(T.wad, "admRecordUrl", { record_file_id: FO.file })).status, 404, "작업공간 A 에서 B 파일");
  eq((await Y(T.yed, "admRecordText", { record_file_id: FO.file })).status, 403, "파싱 원문은 관리만");
  eq(ok200(await Y(T.yad, "admRecordText", { record_file_id: FO.file })).text, FO_TEXT);
  eq((await A(T.wad, "admRecordText", { record_file_id: FO.file })).status, 404, "작업공간 A 관리도 B 원문 못 봄");
  for (const a of ["admRecordUrl", "admRecordText", "admDiagStart", "admUploadUrl"]) {
    eq((await call({ action: a, ws: "yonsei", link: L.F2, record_file_id: FO.file, student_id: S.F2 })).status, 401, `학생 링크 ${a}`);
  }
}});

Deno.test({ name: "7-D AI 자동 채점: 관리만 · 영역 1번 호출 → 서버가 160점·동점자·🚨 다시 계산 · 총평 지시문 없으면 총평만 건너뜀 · 같은 파일 다시는 확인 뒤", ...opts, fn: async () => {
  const go = { record_file_id: FO.file, diagnose: true };
  eq((await Y(T.yed, "admDiagStart", go)).status, 403, "입력은 AI 채점 못 함");
  eq((await A(T.wad, "admDiagStart", go)).status, 404, "작업공간 A 에서 B 파일");
  AI.calls = [];
  const j = await waitJob(T.yad, ok200(await Y(T.yad, "admDiagStart", go)).job_id);
  const want = foreignColumns(scoreForeign(FO_BASIS as unknown as ForeignRecord));
  eq([j.status, j.kind, j.result.diagnosis_id > 0], ["done", "record_fo", true], JSON.stringify(j));
  ok(/진단을 마쳤습니다: 생기부 점수 [\d.]+점 · 동점일 때 보는 성적 \S+/.test(j.message) && j.message.includes(" · 주의(") === want.alert && j.message.includes("총평 지시문이 없어"), j.message);
  eq(AI.calls.map((c) => c.kind), ["area"], "영역 호출 1번(총평 지시문 없음)");
  ok(AI.calls[0].text.includes("가상 공통 지시문") && AI.calls[0].text.includes(FO_TEXT) && !AI.calls[0].text.replace(FO_TEXT, "").includes("가상외나"), "공통+영역1+원문, 원문 밖에 학생 이름을 따로 보내지 않음");
  const [d] = await sql`select engine, stage, total::float8 as total, tb_string, alert, model, record_file_id::int as f, report_md, extracted_json from admission.diagnoses where id = ${j.result.diagnosis_id}`;
  eq([d.engine, d.stage, d.total, d.tb_string, d.alert, d.model, d.f, d.report_md], ["foreign", "ALL", want.total, want.tb_string, want.alert, "test-model", FO.file, null]);
  eq(d.extracted_json, FO_BASIS, "AI 값은 모양만 골라 저장(소문자 → 대문자, 모르는 값·칸 버림)");
  ok(want.total < 160 && want.alert, "가상 근거는 감점·🚨 가 있는 경우");
  const g = ok200(await Y(T.yad, "admForeignGet", { student_id: S.F2 }));
  eq([g.list[0].id, g.list[0].ai, g.basis.total, g.basis.cards.length], [j.result.diagnosis_id, true, want.total, 4], "채점 이력에 AI 채점 표시");
  eq(ok200(await Y(T.yvw, "admForeignGet", { student_id: S.F2 })).basis.cards.every((c: J) => Object.keys(c).length === 4), true, "열람은 근거 문장만");
  // 같은 파일 다시: redo 없이는 막음 → 총평 지시문을 넣고 redo
  eq((await Y(T.yad, "admDiagStart", go)).json.code, "already_diagnosed");
  await sql`insert into ai.prompts (workspace_id, area, key, version, content) values ('yonsei', 'admission', 'fo_report', 1, '<<FO_REPORT>> 가상 총평 지시문')`;
  AI.calls = [];
  const j2 = await waitJob(T.yad, ok200(await Y(T.yad, "admDiagStart", { ...go, redo: true })).job_id);
  eq([j2.status, AI.calls.map((c) => c.kind)], ["done", ["area", "report"]], "영역 1번 + 총평 1번");
  ok(AI.calls[1].text.includes('"englishGrades"'), "총평에는 근거 JSON 을 보냄");
  eq((await sql`select report_md from admission.diagnoses where id = ${j2.result.diagnosis_id}`)[0].report_md, "가상 사정관 총평");
  eq(ok200(await Y(T.yad, "admForeignGet", { student_id: S.F2 })).basis.report, "가상 사정관 총평", "관리 화면 메모 칸 = 총평");
  eq(ok200(await Y(T.yvw, "admForeignGet", { student_id: S.F2 })).basis.report, "가상 사정관 총평", "열람도 총평을 읽음(M-2)");
  // 총평 실패해도 채점은 저장 · 근거 뽑기 실패면 실패로 끝나고 새 줄 없음
  AI.mode = "reportErr";
  const j3 = await waitJob(T.yad, ok200(await Y(T.yad, "admDiagStart", { ...go, redo: true })).job_id);
  ok(j3.status === "done" && j3.message.includes("총평을 만들지 못해"), j3.message);
  const n0 = (await sql`select count(*)::int as n from admission.diagnoses where student_id = ${S.F2}`)[0].n;
  AI.mode = "areaErr";
  const j4 = await waitJob(T.yad, ok200(await Y(T.yad, "admDiagStart", { ...go, redo: true })).job_id);
  eq(j4.status, "failed", "근거 뽑기 실패");
  eq((await sql`select count(*)::int as n from admission.diagnoses where student_id = ${S.F2}`)[0].n, n0, "실패면 새 채점 없음");
  AI.mode = "ok";
}});

Deno.test({ name: "7-D 지시문 설정: 총평 지시문(fo_report)은 작업공간 B 에만", ...opts, fn: async () => {
  ok((ok200(await Y(T.yad, "admSettings")).prompts as J[]).some((p) => p.key === "fo_report" && p.version === 1), "B 설정에 총평 지시문");
  ok(!(ok200(await A(T.wad, "admSettings")).prompts as J[]).some((p) => p.key === "fo_report"), "A 설정에는 없음");
  eq((await A(T.wad, "admPromptSave", { key: "fo_report", content: "가상", base: 0 })).status, 400, "A 에서 저장 못 함");
}});

Deno.test({ name: "엑셀 백업(B): 학생 시트는 이 작업공간의 칸(학급 · 서류 전형 · 최종 합격) · 모의면접 일정 · 공통면접질문 · 공통과제도 들어감", ...opts, fn: async () => {
  const [tr] = await sql`select school_year::int as y from people.student_tracks where id = ${K.F1}`;
  const [d] = await sql`insert into admission.mock_interview_days (workspace_id, school_year, day_date, category, start_time, end_time, interviewers) values ('yonsei', ${tr.y}, '2027-08-01', '가상구분', '09:00', '10:00', '{가상면접관}') returning id`;
  await sql`insert into admission.mock_interview_slots (workspace_id, day_id, slot_time, interviewer, student_id) values ('yonsei', ${d.id}, '09:20', '가상면접관', ${S.F1})`;
  await sql`insert into admission.common_interview_questions (workspace_id, school_year, school_name, question) values ('yonsei', ${tr.y}, '전체', '가상 백업 공통 질문')`;
  await sql`insert into admission.assignments (workspace_id, school_year, label, content) values ('yonsei', ${tr.y}, '가상 백업 과제', '가상 과제 글')`;
  const b = ok200(await Y(T.yad, "admBackup")), rows = (n: string) => (b.sheets as J[]).find((x) => x.name === n)!.rows as unknown[][];
  eq(rows("학생")[0], ["학생", "학교", "학생 연락처", "학부모 연락처", "학급", "입시 학년도", "입시 관리", "학생 상태", "참고용", "지원학교", "담당 선생님", "서류 전형", "최종 합격", "자소서 상태", "학생이 못 고치게 함", "학생에게 보일 메모", "학생 메모"]);
  const [p] = await sql`select class_group from admission.profiles where track_id = ${K.F1}`;
  eq(rows("학생").find((r) => r[0] === "가상외가")![4], p.class_group, "학급");
  // 합불은 화면과 같은 낱말(DB 값은 합 · 불 · 대기 그대로)
  const KO: J = { 합: "합격", 불: "불합격", 대기: "발표 전" }, was = await sql`select result_1st, result_final from admission.profiles where track_id = ${K.F1}`;
  for (const [x, y] of [["합", "대기"], ["불", "불"], ["합", "합"], ["", ""]]) {
    await sql`update admission.profiles set result_1st = ${x}, result_final = ${y} where track_id = ${K.F1}`;
    const s = ((ok200(await Y(T.yad, "admBackup")).sheets as J[]).find((z) => z.name === "학생")!.rows as unknown[][]).find((r) => r[0] === "가상외가")!;
    eq(s.slice(11, 13), [KO[x] ?? "", KO[y] ?? ""], `합불 낱말 ${x}/${y}`);
  }
  await sql`update admission.profiles set result_1st = ${was[0].result_1st}, result_final = ${was[0].result_final} where track_id = ${K.F1}`;
  eq(rows("모의면접 일정").slice(1).filter((r) => r[3] === "가상구분"), [["가상외가", tr.y, "2027-08-01", "가상구분", "09:20", "가상면접관", "1차"]]);
  ok(rows("공통면접질문").some((r) => r[2] === "가상 백업 공통 질문") && rows("공통과제").some((r) => r[1] === "가상 백업 과제"));
  eq(rows("진단")[0], ["학생", "반영 학기", "종류", "점수", "내신으로 지원", "빠진 학기 있음", "숨김", "진단 시각", "총평", "근거(JSON)"], "진단 시트에 과학고 이름이 없음(틀33) — 그 글은 이 작업공간의 총평");
  const dg = rows("진단").slice(1), rp = await sql`select coalesce(d.report_md, '') as r from admission.diagnoses d join people.students s on s.id = d.student_id where s.workspace_id = 'yonsei'`;
  eq(dg.map((r) => r[8]).sort(), rp.map((r) => r.r).sort(), "총평 칸 값은 그대로");
  const w = (ok200(await A(T.wad, "admBackup")).sheets as J[]).find((x) => x.name === "진단")!.rows as unknown[][];
  eq(w[0][8], "옛 과학고 보고서", "작업공간 A 는 그대로");
  const rec = ok200(await Y(T.yad, "admBackup", { part: "record" }));
  ok(!(rec.sheets as J[]).some((x) => ["모의면접 일정", "공통면접질문", "공통과제"].includes(x.name)), "생기부 쪽만 받으면 빠짐");
  // 넣은 줄은 지운다 — 같은 시험 DB 를 쓰는 다음 파일(admission_yonsei_ops_test.ts)이 빈 표에서 시작한다
  await sql`delete from admission.mock_interview_slots where day_id = ${d.id}`;
  await sql`delete from admission.mock_interview_days where id = ${d.id}`;
  await sql`delete from admission.common_interview_questions where workspace_id = 'yonsei' and question = '가상 백업 공통 질문'`;
  await sql`delete from admission.assignments where workspace_id = 'yonsei' and label = '가상 백업 과제'`;
}});

Deno.test({ name: "정리 확인: 기록(감사)에 학생 글·메모가 없음", ...opts, fn: async () => {
  const logs = await sql`select detail::text as d from core.audit_log where workspace_id = 'yonsei'`;
  ok(logs.length > 0);
  ok(!logs.some((x) => /가상 학생 지원 동기 글|가상 메모|가상 보고|가상 사정관 총평|가상 생기부 파싱 글자/.test(x.d)), "기록에 글 없음");
  const jobs = await sql`select coalesce(result::text, '') || coalesce(message, '') as t from core.jobs where workspace_id = 'yonsei'`;
  ok(!jobs.some((x) => /가상외나|가상 생기부 파싱 글자|가상 사정관 총평/.test(x.t)), "작업 줄에 이름·생기부·총평 없음");
  await sql.end();
}});
