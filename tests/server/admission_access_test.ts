// 입시(영역 admission) 서버 동작 전부 × 계정 — 화면을 거치지 않고 직접 부른다(총괄 msg_31176ba7d5f3 (2)).
//   동작 목록은 areas/admission/actions.ts 에서 그대로 읽는다(새 동작이 생기면 저절로 들어옴). 학생 링크 동작(who = public)은 계정이 없으니 뺀다(admission_student_test 가 봄).
//   (가) 승인 대기: 승인 뒤 받은 세션을 쥔 채 계정만 대기로 → 모든 동작 401
//   (나) 권한 없음: 같은 작업공간에 학생 명부 열람만 → 모든 동작 403
//   (다) 열람만 → 입력·관리 동작 403 / (라) 입력 → 관리 동작 403
//   (마) 다른 작업공간 관리자 → 이 작업공간으로 부르면 모든 동작 403
//   (바) 한 센터만 맡은 관리자(다른 센터) → 이 센터 학생 번호를 넣은 쓰기 동작은 403/404, 읽기 응답에 이 센터 학생 자료가 섞이지 않음. 작업공간 B 도 같은 방법으로 한 번 더
// 막힌 호출은 AI 를 한 번도 부르지 않는다(키·지시문을 다 넣어 두고 가짜 AI 가 불린 수를 셈 — 대조로 허락된 계정은 실제로 부름).
// 막혀야 하는 호출을 모두 부른 앞뒤로 입시·AI·학생·센터 표 전체의 지문(md5)을 견줘, 막힌 호출이 아무것도 바꾸지 않았음을 본다.
// 작업공간 공통 설정을 한 센터 관리자가 못 바꾸는 것은 admission_wide_test 가 본다(여기서는 403 인지만 같이 적음).
// 자료는 모두 지어낸 가상 자료. 저장소·AI 는 가짜(밖으로 나가지 않음). 로컬 Postgres(db_reset 후).
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { FAKE_KEY, serveStorage } from "./fake_storage.ts";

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
// 가짜 AI: 혹시 막혀야 할 호출이 뚫려 AI 를 불러도 밖으로 나가지 않는다(빈 글)
const realFetch = globalThis.fetch;
const AI = { n: 0 }; // 가짜 AI 가 불린 수
globalThis.fetch = ((u: string | URL | Request, init?: RequestInit) => String(u instanceof Request ? u.url : u).startsWith("https://generativelanguage.googleapis.com/")
  ? (AI.n++, Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "{}" }] } }] }), { headers: { "content-type": "application/json" } })))
  : realFetch(u, init)) as typeof fetch;
const { handle } = await import("../../supabase/functions/api/handler.ts");
const ACTS = (await import("../../supabase/functions/api/areas/admission/actions.ts")).default;
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
type R = { status: number; json: J };
async function call(body: J): Promise<R> {
  const res = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string) => {
  const r = await call({ action: "login", credential: await googleToken({ email, name: email }) });
  deepStrictEqual(r.status, 200, `로그인 ${email}: ${JSON.stringify(r.json)}`);
  return r.json.token as string;
};
const opts = { sanitizeOps: false, sanitizeResources: false };
const T: Record<string, string> = {}, C: Record<string, number> = {};
const W = (who: string, action: string, b: J = {}, ws = "weiz") => call({ action, token: T[who], ws, ...b });
const ok200 = (r: R, m = "") => { deepStrictEqual(r.status, 200, `${m} ${JSON.stringify(r.json)}`); return r.json; };
const S: J = {};
// 표지 글자: 이 센터(작업공간 A 의 첫째 센터)에만 있는 가상 자료. 다른 센터 계정의 응답에 보이면 섞인 것
const NAME = "접근입가", ESSAY = "접근입시 자소서 가상 문장", REC = "접근입시 생기부 가상 글자", MEMO = "접근입시 메모";
const MARK = [NAME, ESSAY, REC, MEMO];
// 작업공간 B 학생의 표지(A 의 표지와 겹치지 않게 — 원장이 두 작업공간을 다 보므로 어느 쪽 자료가 나왔는지 가림)
const NAME_B = "외고구분나", ESSAY_B = "외고구분 자소서 가상 문장", REC_B = "외고구분 생기부 가상 글자", MEMO_B = "외고구분 메모";
const MARK_B = [NAME_B, ESSAY_B, REC_B, MEMO_B];

type Need = "viewer" | "editor" | "admin";
const RANK: Record<Need, number> = { viewer: 0, editor: 1, admin: 2 };
const SPECS = ACTS.filter((a) => typeof a.who === "object").map((a) => ({ name: a.name, need: (a.who as { need: Need }).need }));

/** 계정(열): 막혀야 하는지(동작별) */
interface Col { id: string; label: string; who: string; ws: string; deny: (need: Need) => boolean }
const COLS: Col[] = [
  { id: "pend", label: "(가) 승인 대기", who: "pend", ws: "weiz", deny: () => true },
  { id: "noperm", label: "(나) 입시 권한 없음", who: "noperm", ws: "weiz", deny: () => true },
  { id: "vw", label: "(다) 열람", who: "vw", ws: "weiz", deny: (n) => RANK[n] > RANK.viewer },
  { id: "ed", label: "(라) 입력", who: "ed", ws: "weiz", deny: (n) => RANK[n] > RANK.editor },
  { id: "ow", label: "(마) 다른 작업공간 관리", who: "ow", ws: "weiz", deny: () => true },
];
const DENY = new Set([401, 403, 404]);
const cell: Record<string, Record<string, string>> = {};
const put = (a: string, c: string, v: string) => { (cell[a] ??= {})[c] = v; };
const leaks = (r: R, marks = MARK) => { const s = JSON.stringify(r.json); return marks.filter((m) => s.includes(m)); };

/** 표 지문. audit = false 면 기록(감사) 표는 뺀다 — 허락된 읽기(엑셀 백업 등)는 '읽음' 기록을 남기므로 */
async function snapshot(audit = true): Promise<string> {
  const tabs = await sql`select table_schema as s, table_name as t from information_schema.tables
                         where table_type = 'BASE TABLE' and (table_schema in ('admission', 'ai', 'org', 'people') or (table_schema = 'core' and table_name not in ('sessions', 'users')))
                         order by 1, 2`;
  const out: string[] = [];
  for (const { s, t } of tabs) {
    const [{ h }] = await sql.unsafe(`select md5(coalesce(string_agg(x::text, '|' order by x::text), '')) as h from "${s}"."${t}" x`);
    if (audit || !(s === "core" && t === "audit_log")) out.push(`${s}.${t}=${h}`);
  }
  return out.join("\n");
}

Deno.test({ name: "준비: 입시 영역 켜기(시험 DB 만)·계정 7종·이 센터의 가상 학생(등록·지원학교·자소서·생기부·진단·메모)", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  // 센터는 이름을 적지 않고 me 의 순서로: 센터 A·B = 작업공간 A 의 첫째·둘째
  const cs = (await call({ action: "me", token: T.owner })).json.centers as J[];
  const wsc = (ws: string) => cs.filter((c) => c.workspace_id === ws);
  C.A = wsc("weiz")[0]?.id; C.B = wsc("weiz")[1]?.id;
  ok(C.A && C.B && wsc("yonsei")[0], "시험 DB 의 센터");
  await sql`update core.workspace_areas set ready = true where area = 'admission'`;
  const m = (ws: string, area: string, role: string, cids: number[] | null = null) => ({ workspace_id: ws, area, role, center_ids: cids });
  const adm = (ws: string, role: string, cids: number[] | null = null) => [m(ws, "admission", role, cids), m(ws, "students", "editor", cids)];
  const accounts: [string, J[]][] = [["pend", adm("weiz", "admin")], ["noperm", [m("weiz", "students", "viewer")]], ["vw", adm("weiz", "viewer")], ["ed", adm("weiz", "editor")],
    ["ow", adm("yonsei", "admin")], ["oc", adm("weiz", "admin", [C.B])], ["ad", adm("weiz", "admin", [C.A])]];
  for (const [u, ms] of accounts) {
    await login(`acc-adm-${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `acc-adm-${u}@test.kr`, status: "approved", memberships: ms }), u);
    T[u] = await login(`acc-adm-${u}@test.kr`);
  }
  await sql`update core.users set status = 'pending' where email = 'acc-adm-pend@test.kr'`;
  // 이 센터(A) 학생: 등록 · 지원학교 · 메모 · 자소서 · 생기부 글자 · 진단
  S.sid = ok200(await W("owner", "studentSave", { name: NAME, center_id: C.A, school_name: "가상접근중학교" })).id;
  ok200(await W("owner", "studentTrackSave", { student_id: S.sid, school_year: 2028 }));
  const row = (ok200(await W("owner", "admEssayList")).rows as J[]).find((r) => r.name === NAME);
  ok(row, "자소서 목록에 이 학생");
  S.tid = row!.track_id;
  ok200(await W("owner", "admEssaySchoolSave", { school_name: "가상접근과고", school_year: "", include_spaces: true, questions: [{ label: "가상 동기", content: "가상 문항", limit_chars: 200, details: [] }] }));
  ok200(await W("owner", "admProfileSave", { track_id: S.tid, target_school: "가상접근과고", memo: MEMO, ver: 0 }));
  ok200(await W("owner", "admEssaySave", { track_id: S.tid, base: 0, items: [{ school: "가상접근과고", label: "가상 동기", content: ESSAY }] }));
  const [rf] = await sql`insert into admission.record_files (student_id, stage, parsed_text, parsed_at, file_name) values (${S.sid}, 'ALL', ${`${REC} ${NAME} 가상접근중`}, now(), 'access.pdf') returning id::int as id`;
  S.rid = rf.id;
  const [dg] = await sql`insert into admission.diagnoses (student_id, engine, stage, total, missing_terms, extracted_json, report_md, created_at)
    values (${S.sid}, 'sci', 'ALL', 301, false, '{}'::jsonb, ${"# 가상 보고서\n" + REC}, now()) returning id::int as id`;
  S.did = dg.id;
  ok(SPECS.length > 80, `입시 동작 수 ${SPECS.length}`);
  // AI 키·지시문(지어낸 글)을 모두 넣어 둔다: 막히는 까닭이 'AI 준비 안 됨'이 아니라 권한이어야 하므로
  await sql`insert into core.settings (key, value) values ('gemini_key', '"test-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`;
  const { PROMPT_KEYS } = await import("../../supabase/functions/api/lib/admission_ai.ts");
  for (const ws of ["weiz", "yonsei"]) for (const k of PROMPT_KEYS) {
    await sql`insert into ai.prompts (workspace_id, area, key, version, content) values (${ws}, 'admission', ${k}, 99, '가상 지시문') on conflict do nothing`;
  }
  // 작업공간 B: 센터 하나를 더 만들고, 첫 센터 학생(표지 글) · 둘째 센터만 맡은 관리자(ocb) · 첫 센터만 맡은 관리자(adb)
  C.Y1 = wsc("yonsei")[0].id;
  ok200(await W("owner", "centerSave", { name: "가상접근센터" }, "yonsei"));
  C.Y2 = ((await call({ action: "me", token: T.owner })).json.centers as J[]).find((c) => c.workspace_id === "yonsei" && c.name === "가상접근센터")!.id;
  for (const [u, c] of [["ocb", C.Y2], ["adb", C.Y1]] as [string, number][]) {
    await login(`acc-adm-${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `acc-adm-${u}@test.kr`, status: "approved", memberships: adm("yonsei", "admin", [c]) }), u);
    T[u] = await login(`acc-adm-${u}@test.kr`);
  }
  S.ysid = ok200(await W("owner", "studentSave", { name: NAME_B, center_id: C.Y1, school_name: "가상접근중학교" }, "yonsei")).id;
  ok200(await W("owner", "studentTrackSave", { student_id: S.ysid, school_year: 2028 }, "yonsei"));
  S.ytid = (await sql`select id::int as id from people.student_tracks where student_id = ${S.ysid}`)[0].id;
  await sql`insert into admission.profiles (track_id, student_memo) values (${S.ytid}, ${MEMO_B}) on conflict (track_id) do update set student_memo = excluded.student_memo`;
  await sql`insert into admission.essays (track_id, school_name, question_label, content, writer, saved_by) values (${S.ytid}, '가상접근외고', '가상 동기', ${ESSAY_B}, '학생', '학생 링크')`;
  S.yrid = (await sql`insert into admission.record_files (student_id, stage, parsed_text, parsed_at, file_name) values (${S.ysid}, 'ALL', ${`${REC_B} ${NAME_B} 가상접근중`}, now(), 'access-b.pdf') returning id::int as id`)[0].id;
}});

Deno.test({ name: "권한 단계: 승인 대기·권한 없음·열람(입력·관리 동작)·입력(관리 동작)·다른 작업공간은 모두 401/403, 앞뒤로 DB 그대로", ...opts, fn: async () => {
  const before = await snapshot();
  const bad: string[] = [];
  // 본문은 이 센터 학생 번호를 모두 넣은 한 꼴 — 권한 단계는 본문을 보기 전에 막히므로 모양은 상관없다(registry.ts inTx)
  const body = { student_id: S.sid, track_id: S.tid, record_file_id: S.rid, diagnosis_id: S.did, id: S.did, file_id: S.rid, student_ids: [S.sid], track_ids: [S.tid] };
  for (const s of SPECS) for (const c of COLS) {
    if (!c.deny(s.need)) continue;
    const r = await W(c.who, s.name, body, c.ws);
    put(s.name, c.id, `${r.status}`);
    const lk = leaks(r);
    if (!DENY.has(r.status) || lk.length) bad.push(`${s.name} × ${c.label}: ${r.status} ${JSON.stringify(r.json).slice(0, 160)} ${lk.join(",")}`);
    if (c.id === "pend" && r.status !== 401) bad.push(`${s.name} × 승인 대기: 401 이 아님(${r.status})`);
  }
  deepStrictEqual(bad, [], "뚫린 곳");
  deepStrictEqual(await snapshot(), before, "막힌 호출이 DB 를 바꿈");
  deepStrictEqual(AI.n, 0, "막힌 호출이 AI 를 부름");
}});

// 다른 센터 관리자 칸 읽는 법: 403/404 = 막힘 · 200 = 이 센터 자료 없이 답한 읽기(목록·설정 보기 — 앞뒤 지문이 같아 아무것도 쓰지 않았음) ·
//   400 = 본문 모양 검사가 먼저라 센터 범위까지 가지 않음 → 그 동작의 센터 범위는 아래 '400 인 동작' 시험이나 기존 시험(admission_yonsei_ops_test 308~317 모의면접 다른 센터 칸)이 본다.
Deno.test({ name: "센터 범위: 다른 센터만 맡은 관리자 — 이 센터 학생 번호로 부른 동작은 막히거나(403/404) 이 센터 자료 없이 답함, 앞뒤로 입시·학생 표 그대로", ...opts, fn: async () => {
  const before = await snapshot(false);
  const bad: string[] = [];
  const body = { student_id: S.sid, track_id: S.tid, record_file_id: S.rid, diagnosis_id: S.did, id: S.did, file_id: S.rid, student_ids: [S.sid], track_ids: [S.tid] };
  for (const s of SPECS) {
    const r = await W("oc", s.name, body);
    put(s.name, "oc", `${r.status}${r.json.code ? " " + r.json.code : ""}`);
    const lk = leaks(r);
    if (lk.length) bad.push(`${s.name}: 이 센터 자료가 섞임 ${lk.join(",")}`);
    if (r.status >= 500) bad.push(`${s.name}: ${r.status}`);
  }
  // 400 인 동작 가운데 학생 줄을 바꾸는 것은 맞는 모양으로 다시 불러 센터 범위를 본다
  const lh = await W("oc", "admRecordListHide", { track_id: S.tid, hidden: true, ver: 0 });
  put("admRecordListHide", "oc", `${cell.admRecordListHide.oc} → 맞는 모양 ${lh.status}`);
  if (lh.status !== 404) bad.push(`admRecordListHide(맞는 모양): ${lh.status}`);
  deepStrictEqual(bad, [], "섞이거나 깨진 곳");
  deepStrictEqual(await snapshot(false), before, "다른 센터 관리자의 호출이 이 센터 자료를 바꿈");
  deepStrictEqual(AI.n, 0, "다른 센터 관리자의 호출이 AI 를 부름");
}});

Deno.test({ name: "센터 범위(작업공간 B): 다른 센터만 맡은 관리자 — 외고·국제고 동작 전부도 막히거나 이 센터 자료 없이 답함, 표 그대로 · AI 0번", ...opts, fn: async () => {
  const before = await snapshot(false);
  const bad: string[] = [], got: Record<string, string> = {};
  const body = { student_id: S.ysid, track_id: S.ytid, record_file_id: S.yrid, id: S.yrid, file_id: S.yrid, student_ids: [S.ysid], track_ids: [S.ytid] };
  for (const s of SPECS) {
    const r = await W("ocb", s.name, body, "yonsei");
    got[s.name] = `${r.status}`;
    if (leaks(r, MARK_B).length) bad.push(`${s.name}: 이 센터 자료가 섞임 ${leaks(r, MARK_B).join(",")}`);
    if (r.status >= 500) bad.push(`${s.name}: ${r.status}`);
  }
  // 학생 한 명을 고르는 동작은 모두 404(있는지조차 알리지 않음)
  for (const a of ["admStudent", "admRecordUrl", "admRecordText", "admDiagStart", "admRecordAdd", "admUploadUrl", "admProfileSave", "admHide", "admLink", "admEssayGet", "admEssaySave", "admEssayAi",
    "admIqGet", "admIqAi", "admForeignGet", "admForeignSave", "admAsgAnswers", "admHiddenList"]) if (got[a] !== "404") bad.push(`${a}: ${got[a]}`);
  const rows = ok200(await W("ocb", "admAsgList", {}, "yonsei")).rows as J[];
  if (rows.some((r) => r.track_id === S.ytid)) bad.push("admAsgList: 다른 센터 등록 줄");
  deepStrictEqual(bad, [], "섞이거나 깨진 곳");
  deepStrictEqual(await snapshot(false), before, "다른 센터 관리자의 호출이 이 센터 자료를 바꿈");
  deepStrictEqual(AI.n, 0, "다른 센터 관리자의 호출이 AI 를 부름");
  // 대조: 이 센터 관리자는 같은 번호로 열림
  for (const a of ["admStudent", "admEssayGet", "admIqGet", "admForeignGet", "admAsgAnswers"]) ok200(await W("adb", a, body, "yonsei"), a);
}});

Deno.test({ name: "다른 작업공간 학생 번호: 두 작업공간을 다 보는 원장이 작업공간을 바꿔 넣어도 입시 동작 전부가 막히거나 그 학생 것 없이 답함(양쪽), 표 그대로 · AI 0번", ...opts, fn: async () => {
  const before = await snapshot(false);
  const bad: string[] = [];
  const A = { student_id: S.sid, track_id: S.tid, record_file_id: S.rid, diagnosis_id: S.did, id: S.rid, file_id: S.rid, student_ids: [S.sid], track_ids: [S.tid], job_id: crypto.randomUUID() };
  const B = { student_id: S.ysid, track_id: S.ytid, record_file_id: S.yrid, id: S.yrid, file_id: S.yrid, student_ids: [S.ysid], track_ids: [S.ytid], job_id: crypto.randomUUID() };
  const one = ["admStudent", "admRecordUrl", "admRecordText", "admDiagStart", "admUploadUrl", "admRecordAdd", "admProfileSave", "admPassSave", "admHide", "admLink", "admEssayGet", "admEssaySave",
    "admEssayLock", "admEssayUnlock", "admEssayAi", "admEssayAiJob", "admIqGet", "admIqAi", "admIqAiJob", "admIqReset", "admHiddenList"];
  for (const [ws, body, marks, more] of [["yonsei", A, MARK, ["admDiagGet", "admReport", "admDiagHide", "admForeignGet", "admForeignSave", "admAsgAnswers"]], ["weiz", B, MARK_B, ["admSciBasis", "admRecordCheck"]]] as [string, J, string[], string[]][]) {
    const got: Record<string, number> = {};
    for (const s of SPECS) {
      // base_at = 옛 시각: 원장은 제 작업공간 설정을 고칠 수 있으므로, 본문이 비어도 되는 설정 저장(문자 안내)은 409 로 멈추게 한다(보려는 것은 학생 번호)
      const r = await W("owner", s.name, { ...body, base_at: "가상 옛 시각" }, ws);
      got[s.name] = r.status;
      const lk = leaks(r, marks);
      if (lk.length) bad.push(`${s.name}@${ws}: 다른 작업공간 자료가 나옴 ${lk.join(",")}`);
      if (r.status >= 500) bad.push(`${s.name}@${ws}: ${r.status}`);
    }
    for (const a of [...one, ...more]) if (got[a] !== 404) bad.push(`${a}@${ws}: ${got[a]}(404 여야 함)`);
  }
  deepStrictEqual(bad, [], "섞이거나 깨진 곳");
  deepStrictEqual(await snapshot(false), before, "다른 작업공간 번호로 표가 바뀜");
  deepStrictEqual(AI.n, 0, "다른 작업공간 번호로 AI 를 부름");
  // 대조: 제 작업공간에서는 같은 번호로 열림
  for (const a of ["admStudent", "admEssayGet", "admIqGet"]) { ok200(await W("owner", a, A), a); ok200(await W("owner", a, B, "yonsei"), a); }
}});

Deno.test({ name: "작업 번호(admEssayAiJob): 없거나 모양이 틀리면 400, 모양이 맞는 없는 번호는 404", ...opts, fn: async () => {
  for (const job_id of [undefined, null, "", "가상", 12, "0".repeat(36)]) {
    const r = await W("vw", "admEssayAiJob", { track_id: S.tid, job_id });
    deepStrictEqual([r.status, r.json.error], [400, "작업을 고르세요."], String(job_id));
  }
  deepStrictEqual((await W("vw", "admEssayAiJob", { track_id: S.tid, job_id: crypto.randomUUID() })).status, 404);
}});

Deno.test({ name: "센터 범위(작업공간 A 모의면접, 맞는 본문): 다른 센터 관리자는 이 센터 학생을 넣기·빼기·그 날짜 지우기를 못 하고 이름도 안 보임", ...opts, fn: async () => {
  const day = { school_year: 2028, kind: "sci", day_date: "2028-06-10", category: "가상", start_time: "09:00", end_time: "10:00", slot_minutes: 30, breaks: [], interviewers: ["가"] };
  const did = ok200(await W("owner", "admMockDaySave", day), "날짜 만들기").id as number;
  const slot = { day_id: did, slot_time: "09:00", interviewer: "가", student_id: S.sid, slot_id: "", ver: 0 };
  deepStrictEqual((await W("oc", "admMockSlotSave", slot)).status, 404, "다른 센터 관리자가 이 센터 학생 넣기");
  ok200(await W("owner", "admMockSlotSave", slot), "원장이 넣기");
  const before = await snapshot(false);
  const g = await W("oc", "admMockGet", { school_year: 2028, kind: day.kind });
  ok200(g);
  deepStrictEqual(leaks(g), [], "모의면접 표에 이 센터 학생 이름");
  const [c] = await sql`select id::int as id, ver from admission.mock_interview_slots where day_id = ${did}`;
  deepStrictEqual((await W("oc", "admMockSlotSave", { ...slot, student_id: "", slot_id: c.id, ver: c.ver })).status, 403, "이 센터 학생 빼기");
  const [dv] = await sql`select ver from admission.mock_interview_days where id = ${did}`;
  deepStrictEqual((await W("oc", "admMockDayDelete", { id: did, ver: dv.ver, slots: [`${c.id}:${c.ver}`] })).status, 403, "그 날짜 지우기");
  deepStrictEqual(await snapshot(false), before, "막힌 호출이 표를 바꿈");
}});

Deno.test({ name: "열람 계정: 열람 동작 전부를 이 센터 번호로 불러도 입시·학생 표가 그대로이고 AI 를 부르지 않음", ...opts, fn: async () => {
  const before = await snapshot(false);
  const body = { student_id: S.sid, track_id: S.tid, record_file_id: S.rid, diagnosis_id: S.did, no: 8, kind: "guide", mode: "teacher", job_id: crypto.randomUUID() };
  const views = SPECS.filter((s) => s.need === "viewer"), got: string[] = [];
  for (const s of views) got.push(`${s.name} ${(await W("vw", s.name, body)).status}`);
  deepStrictEqual(got.filter((x) => / (401|403|5\d\d)$/.test(x)), [], "열람인데 막히거나 깨진 동작");
  ok(got.filter((x) => x.endsWith(" 200")).length >= 10, `실제로 불린 열람 동작: ${got.join(" · ")}`);
  deepStrictEqual(await snapshot(false), before, "열람 동작이 표를 바꿈");
  deepStrictEqual(AI.n, 0, "열람 동작이 AI 를 부름");
}});

Deno.test({ name: "대조(AI): 허락된 계정의 같은 동작은 가짜 AI 를 실제로 부름(위의 0번이 '부르지 못하는 상태'가 아님을 보임) · 열람은 403", ...opts, fn: async () => {
  const body = { track_id: S.tid, school: "가상접근과고", label: "가상 동기", kind: "help", text: "가상 문장입니다. ".repeat(20), req: "access-ai-1" };
  deepStrictEqual((await W("vw", "admEssayAi", body)).status, 403);
  deepStrictEqual(AI.n, 0);
  const job = ok200(await W("ed", "admEssayAi", body)).job_id;
  for (let i = 0; i < 100; i++) {
    const [j] = await sql`select status from core.jobs where id = ${job}`;
    if (["done", "failed"].includes(j.status)) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  ok(AI.n >= 1, "허락된 계정은 AI 를 부름");
}});

Deno.test({ name: "대조: 이 센터를 맡은 관리자는 같은 학생의 읽기가 200(막힌 것이 센터 범위 때문임을 보임)", ...opts, fn: async () => {
  ok200(await W("ad", "admStudent", { student_id: S.sid }), "admStudent");
  ok200(await W("ad", "admEssayGet", { track_id: S.tid }), "admEssayGet");
  ok200(await W("ad", "admIqGet", { track_id: S.tid }), "admIqGet");
}});

Deno.test({ name: "동작 × 계정 표 출력", ...opts, fn: () => {
  const cols = [...COLS.map((c) => [c.id, c.label]), ["oc", "(바) 다른 센터 관리"]];
  const lines = [`| 동작 | 단계 | ${cols.map((c) => c[1]).join(" | ")} |`, `|${"---|".repeat(cols.length + 2)}`,
    ...SPECS.map((s) => `| ${s.name} | ${s.need} | ${cols.map(([id]) => cell[s.name]?.[id] ?? "-").join(" | ")} |`)];
  console.log(`[입시 동작×계정]\n${lines.join("\n")}`);
}});

Deno.test({ name: "정리: 영역 다시 끄기(시험 DB)·연결 닫기", ...opts, fn: async () => {
  await sql`update core.workspace_areas set ready = false where area = 'admission'`;
  await sql.end(); jwks.shutdown(); await store.close();
}});
