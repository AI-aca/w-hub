// 입시 [완전히 삭제] 서버 시험(원장님 12-28 — areas/admission/purge.ts): 생기부 원본 · 합격 사례 원본 · 입학요강/기출.
//   ① 권한: 열람 · 입력 403 · 다른 센터 관리 404(생기부) / 403(모두가 같이 쓰는 자료) · 다른 작업공간 404 ② 저장소 파일과 읽은 글이 삭제되고 진단 · 저장한 사례는 남음
//   ③ 저장소가 실패하면 숨긴 채 남고 다시 누르면 끝까지 · 저장소만 삭제되고 줄이 남은 경우도 다시 누르면 끝까지 ④ 삭제한 뒤 다른 화면(목록 · 결과표 · 예상질문 · 백업 · 학생 링크)
//   ⑤ 변경 기록(시작 · 끝, 누가 · 무엇) ⑥ 같은 순간 두 번 · 다시 보이기 · 진단 시작과 겹침 ⑧~⑫ 검토에서 나온 것: 기록 · 지운 개수 · 사례 다시 이음 · 걸음 사이 되살림
// 자료는 모두 지어낸 가상 자료. 로컬 Postgres(db_reset 후) + 가짜 저장소. AI 는 부르지 않는다.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { FAKE_KEY, serveStorage } from "./fake_storage.ts";
import { testPort } from "../local/ports.mjs";
import { race, watch } from "./race.ts";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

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

type J = Record<string, unknown>;
type R = { status: number; json: J };
async function call(body: J): Promise<R> {
  const res = await handle(new Request("http://x/api", {
    method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  return { status: res.status, json: await res.json() as J };
}
const login = async (email: string, name = email) => {
  const r = await call({ action: "login", credential: await googleToken({ email, name }) });
  eq(r.status, 200, `로그인 ${email}: ${JSON.stringify(r.json)}`);
  return String(r.json.token);
};
const opts = { sanitizeOps: false, sanitizeResources: false };
const W = (token: string, action: string, b: J = {}, ws = "weiz") => call({ action, token, ws, ...b });
const ok200 = (r: R) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
const code = (r: R) => [r.status, r.json.code];
const T: Record<string, string> = {}, S: Record<string, string> = {};
let HOME = 0, OTHER = 0, FO = 0, n = 0;
const TEXT = (name: string) => `학교생활기록부 ${name} 가상중학교 ${"가상 탐구 문장. ".repeat(40)}`;
/** 저장소에 진짜로 파일이 있는 생기부 한 줄 */
async function rec(sid: string, name: string, o: { diag?: boolean; stage?: string } = {}): Promise<{ id: number; key: string; diag?: number }> {
  const path = `${sid}/purge${++n}.pdf`;
  store.files.set(`records/${path}`, new Uint8Array([1, 2, 3]));
  const [f] = await sql`insert into admission.record_files (student_id, stage, storage_bucket, storage_path, file_name, file_size, parsed_text, parsed_at)
    values (${sid}, ${o.stage ?? "B"}, 'records', ${path}, ${`가상지움 ${n}.pdf`}, 3, ${TEXT(name)}, now()) returning id::int as id`;
  const [d] = o.diag ? await sql`insert into admission.diagnoses (student_id, record_file_id, stage, total, gate_status, scores_json) values (${sid}, ${f.id}, ${o.stage ?? "B"}, 200, 'pass', '{"currentTotal":200}') returning id::int as id` : [];
  return { id: f.id, key: `records/${path}`, diag: d?.id };
}
async function exFile(o: { cases?: number } = {}): Promise<{ id: number; key: string }> {
  const path = `17${String(++n).padStart(8, "0")}_0123456789ab.pdf`;
  store.files.set(`exemplars/${path}`, new Uint8Array([1]));
  const [f] = await sql`insert into admission.exemplar_files (workspace_id, outcome, display_name, school_name, storage_bucket, storage_path, parsed_text, parse_status)
    values ('weiz', 'sci_final', ${`가상합격${n}`}, '가상중', 'exemplars', ${path}, ${TEXT("가상합격")}, 'done') returning id::int as id`;
  for (let i = 0; i < (o.cases ?? 0); i++) await sql`insert into admission.exemplars (workspace_id, file_id, category, kind, outcome, content) values ('weiz', ${f.id}, 'math_inquiry', 'text', 'sci_final', ${`가상 사례 ${n}-${i}`})`;
  return { id: f.id, key: `exemplars/${path}` };
}
async function mat(ws = "weiz"): Promise<{ id: number; key: string }> {
  const path = `guide/${++n}.pdf`;
  store.files.set(`materials/${path}`, new Uint8Array([1]));
  const [f] = await sql`insert into admission.materials (workspace_id, kind, school_name, file_name, storage_bucket, storage_path, file_size) values (${ws}, 'guide', '가상고', ${`2027 가상고 요강 ${n}.pdf`}, 'materials', ${path}, 1) returning id::int as id`;
  return { id: f.id, key: `materials/${path}` };
}
/** 저장소를 끊은 채(삭제만 500) f 를 돌린다 */
async function storeDown<T>(f: () => Promise<T>): Promise<T> {
  const real = globalThis.fetch;
  globalThis.fetch = ((u: string | URL | Request, i?: RequestInit) => (i?.method === "DELETE" ? Promise.resolve(new Response("{}", { status: 500 })) : real(u, i))) as typeof fetch;
  try { return await f(); } finally { globalThis.fetch = real; }
}
const lastLog = async (a: string) => (await sql`select email, detail from core.audit_log where action = ${a} order by id desc limit 1`)[0];

Deno.test({ name: "준비: 영역 · 계정(열람 · 입력 · 관리 · 다른 센터 관리 · 작업공간 B 관리) · 가상 학생", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  const cs = ok200(await call({ action: "me", token: T.owner })).centers as J[], of = (ws: string) => cs.filter((c) => c.workspace_id === ws).map((c) => Number(c.id));
  [HOME, OTHER] = of("weiz"); FO = of("yonsei")[0];
  const m = (role: string, cids: number[] | null = null, ws = "weiz") => ({ workspace_id: ws, area: "admission", role, center_ids: cids });
  for (const [u, ms] of [["vw", [m("viewer")]], ["ed", [m("editor")]], ["ad", [m("admin")]], ["far", [m("admin", [OTHER])]], ["yad", [m("admin", null, "yonsei")]]] as [string, J[]][]) {
    await login(`p${u}@test.kr`, `지움${u}`);
    ok200(await call({ action: "userSave", token: T.owner, email: `p${u}@test.kr`, status: "approved", memberships: ms }));
    T[u] = await login(`p${u}@test.kr`, `지움${u}`);
  }
  await sql`update core.workspace_areas set ready = true where area = 'admission'`;
  for (const [k, c, ws] of [["갑", HOME, "weiz"], ["을", HOME, "weiz"], ["외", FO, "yonsei"]] as [string, number, string][]) {
    S[k] = String(ok200(await W(T.owner, "studentSave", { name: `가상지움${k}`, center_id: c, school_name: "가상중학교" }, ws)).id);
    ok200(await W(T.owner, "studentTrackSave", { student_id: S[k], school_year: 2028 }, ws));
  }
}});

Deno.test({ name: "① 권한: 열람 · 입력 · 다른 센터 관리 · 다른 작업공간은 주소를 바로 불러도 막히고 아무것도 삭제되지 않음", ...opts, fn: async () => {
  const f = await rec(S["갑"], "가상지움갑"), x = await exFile(), m = await mat();
  const calls: [string, J][] = [["admRecordPurge", { record_file_id: f.id }], ["admExFilePurge", { file_id: x.id }], ["admMatPurge", { id: m.id }]];
  for (const [a, b] of calls) for (const t of ["vw", "ed"]) eq((await W(T[t], a, b)).status, 403, `${t} ${a}`);
  eq((await W(T.far, "admRecordPurge", { record_file_id: f.id })).status, 404, "다른 센터 관리: 학생이 안 보임");
  for (const [a, b] of calls.slice(1)) eq((await W(T.far, a, b)).status, 403, `센터 제한 관리 ${a}(모든 센터가 같이 쓰는 자료)`);
  for (const [a, b] of calls) ok([403, 404].includes((await W(T.yad, a, b, "yonsei")).status), `작업공간 B 에서 ${a}`);
  for (const [a, b] of calls) eq((await W(T.yad, a, b)).status, 403, `작업공간 A 권한 없음 ${a}`);
  eq((await call({ action: "admRecordPurge", ws: "weiz", record_file_id: f.id })).status, 401, "로그인 없음");
  for (const k of [f.key, x.key, m.key]) ok(store.files.has(k), "파일 그대로");
  eq((await sql`select (select status from admission.record_files where id = ${f.id}) as a, (select status from admission.exemplar_files where id = ${x.id}) as b, (select status from admission.materials where id = ${m.id}) as c`)[0], { a: "active", b: "active", c: "active" });
  for (const [a, b] of [["admRecordPurge", { record_file_id: 999999 }], ["admExFilePurge", { file_id: 999999 }], ["admMatPurge", { id: 999999 }]] as [string, J][]) eq((await W(T.ad, a, b)).status, 404, a);
}});

Deno.test({ name: "② 생기부: 진단이 없으면 줄까지 · 있으면 진단은 남고 '원본 삭제됨' · 다시 보이기 막힘 · 원본 보기 막힘 · 결과표 · 백업 · 기록 한 줄", ...opts, fn: async () => {
  const a = await rec(S["갑"], "가상지움갑"), b = await rec(S["갑"], "가상지움갑", { diag: true });
  ok200(await W(T.ad, "admRecordPurge", { record_file_id: a.id }));
  ok(!store.files.has(a.key), "저장소에서 사라짐");
  eq((await sql`select 1 from admission.record_files where id = ${a.id}`).length, 0, "줄까지");
  const l = await lastLog("생기부 원본 완전히 삭제");
  eq([l.email, (l.detail as J).student_id, String((l.detail as J).file_name).startsWith("가상지움 "), JSON.stringify(l.detail).includes("탐구 문장")], ["pad@test.kr", S["갑"], true, false], "누가 · 학생 · 파일 이름, 내용은 없음");
  ok200(await W(T.ad, "admRecordPurge", { record_file_id: b.id }));
  ok(!store.files.has(b.key));
  eq((await sql`select status, storage_path, parsed_text, sha256 from admission.record_files where id = ${b.id}`)[0], { status: "archived", storage_path: null, parsed_text: "", sha256: "" });
  const st = ok200(await W(T.ad, "admStudent", { student_id: S["갑"] }));
  ok(!(st.files as J[]).some((x) => x.id === a.id || x.id === b.id), "올린 생기부 목록에서 빠짐");
  const dg = (st.diagnoses as J[]).find((x) => x.id === b.diag)!;
  eq([dg.total, dg.owner_ask], [200, false], "진단은 그대로 · 글이 없어졌다고 '확인 필요'가 붙지 않음");
  const hid = (ok200(await W(T.ad, "admHiddenList", { student_id: S["갑"] })).files as J[]).filter((x) => x.id === a.id || x.id === b.id);
  eq(hid.map((x) => [x.id, x.purged, x.diagnosed]), [[b.id, true, 1]]);
  eq(code(await W(T.ad, "admRecordHide", { record_file_id: b.id, hidden: false })), [409, "purged"], "다시 보이기 막힘");
  eq((await W(T.ad, "admRecordUrl", { record_file_id: b.id })).status, 404, "원본 보기");
  eq((await W(T.ad, "admDiagStart", { record_file_id: b.id, redo: true })).status, 404, "다시 진단");
  eq(((ok200(await W(T.ad, "admReport", { diagnosis_id: b.diag, mode: "teacher" }))).diagnosis as J).has_file, false, "결과표에 원본 단추 없음");
  const bk = (ok200(await W(T.ad, "admBackup")).sheets as { name: string; rows: unknown[][] }[]).find((x) => x.name === "생기부 파일")!.rows.filter((r) => r[0] === "가상지움갑" && r[4] === "숨김");
  eq(bk.map((r) => r[5]), [""], "백업: 숨김 줄, 읽은 글 빈칸");
  ok200(await W(T.ad, "admRecordPurge", { record_file_id: b.id })); // 다시 불러도 같은 결과
  eq((await sql`select count(*)::int as n from admission.diagnoses where id = ${b.diag!} and record_file_id = ${b.id}`)[0].n, 1);
}});

Deno.test({ name: "③ 도중에 멈춤: 저장소 실패 → 아무것도 삭제하지 않고 숨긴 채 · 다시 누르면 끝까지 / 파일만 먼저 없어진 경우도 다시 누르면 끝까지", ...opts, fn: async () => {
  const f = await rec(S["갑"], "가상지움갑"), x = await exFile({ cases: 1 }), m = await mat();
  const calls: [string, J, string, string][] = [["admRecordPurge", { record_file_id: f.id }, f.key, "record_files"], ["admExFilePurge", { file_id: x.id }, x.key, "exemplar_files"], ["admMatPurge", { id: m.id }, m.key, "materials"]];
  for (const [a, b, key, tb] of calls) {
    const r = await storeDown(() => W(T.ad, a, b));
    eq(code(r), [502, "purge_file"], a);
    ok(String(r.json.error).includes("다시 누르면 이어서"), "무엇이 남았는지 · 다시 누르면 됨");
    ok(store.files.has(key), "파일은 그대로");
    const id = Number(Object.values(b)[0]);
    eq((await sql`select status from ${sql(`admission.${tb}`)} where id = ${id}`)[0].status, "archived", "숨긴 채 남음");
    store.files.delete(key); // 파일만 먼저 없어진 경우
    ok200(await W(T.ad, a, b));
  }
  eq((await sql`select 1 from admission.record_files where id = ${f.id}`).length + (await sql`select 1 from admission.materials where id = ${m.id}`).length, 0);
  eq((await sql`select storage_path, parsed_text from admission.exemplar_files where id = ${x.id}`)[0], { storage_path: `purged/${x.id}`, parsed_text: null });
}});

Deno.test({ name: "④ 합격 사례: 저장한 사례는 남음(줄은 원본 삭제됨) · 사례가 없으면 줄까지 · 보기 · 뽑기 막힘 / 입학요강: 목록 · 학생 링크에서 사라짐", ...opts, fn: async () => {
  const x = await exFile({ cases: 2 }), y = await exFile(), m = await mat();
  ok200(await W(T.ad, "admExFilePurge", { file_id: x.id })); ok200(await W(T.ad, "admExFilePurge", { file_id: y.id }));
  ok(!store.files.has(x.key) && !store.files.has(y.key));
  eq((await sql`select count(*)::int as n from admission.exemplars where file_id = ${x.id}`)[0].n, 2, "사례 그대로");
  const v = (ok200(await W(T.ad, "admExView")).files as J[]).filter((r) => r.id === x.id || r.id === y.id);
  eq(v.map((r) => [r.id, r.purged, r.cases, r.chars]), [[x.id, true, 2, 0]]);
  eq((ok200(await W(T.ad, "admExFiles", { archived: true })).files as J[]).find((r) => r.id === x.id)?.purged, true);
  for (const a of ["admExFileUrl", "admExParseStart", "admExExtractStart"]) eq(code(await W(T.ad, a, { file_id: x.id })), [404, "purged"], a);
  eq((await lastLog("합격 사례 원본 완전히 삭제")).email, "pad@test.kr");
  const track = Number((await sql`select id::int as id from people.student_tracks where student_id = ${S["갑"]} and track = 'sci'`)[0].id);
  const link = String(ok200(await W(T.ed, "admLink", { track_id: track })).token);
  const seen = async () => (ok200(await call({ action: "stuMatList", link, kind: "guide" })).rows as J[]).some((r) => r.id === m.id);
  const before = await seen();
  ok200(await W(T.ad, "admMatPurge", { id: m.id }));
  ok(!store.files.has(m.key));
  ok(!(ok200(await W(T.ad, "admMatList", { kind: "guide", archived: true })).rows as J[]).some((r) => r.id === m.id), "숨긴 목록에도 없음");
  eq([before, await seen()], [true, false], "학생 링크 목록");
  eq((await call({ action: "stuMatUrl", link, id: m.id })).status, 404, "학생 링크에서 옛 줄을 눌러도 막힘");
  ok(String(((await lastLog("입시 자료 완전히 삭제")).detail as J).file_name).startsWith("2027 가상고 요강"));
}});

Deno.test({ name: "⑤ 자동 등록된 합격 사례는 학생 생기부 파일을 같이 씀: 사례 쪽에서는 삭제 못 함 → 생기부를 삭제하면 사례는 남고 원본 삭제됨", ...opts, fn: async () => {
  const f = await rec(S["을"], "가상지움을", { stage: "ALL" }), track = Number((await sql`select id::int as id from people.student_tracks where student_id = ${S["을"]} and track = 'sci'`)[0].id);
  const [x] = await sql`insert into admission.exemplar_files (workspace_id, source, track_id, record_file_id, outcome, storage_bucket, storage_path, parse_status)
    select 'weiz', 'auto', ${track}, id, 'sci_final', storage_bucket, storage_path, 'done' from admission.record_files where id = ${f.id} returning id::int as id`;
  await sql`insert into admission.exemplars (workspace_id, file_id, category, kind, outcome, content) values ('weiz', ${x.id}, 'math_inquiry', 'text', 'sci_final', '가상 자동 사례')`;
  eq(code(await W(T.ad, "admExFilePurge", { file_id: x.id })), [409, "student_file"]);
  ok(store.files.has(f.key));
  ok200(await W(T.ad, "admRecordPurge", { record_file_id: f.id }));
  const v = (ok200(await W(T.ad, "admExView")).files as J[]).find((r) => r.id === x.id)!;
  eq([v.purged, v.cases, v.status, v.chars], [true, 1, "active", 0], "사례는 계속 쓰임");
  eq(code(await W(T.ad, "admExFileUrl", { file_id: x.id })), [404, "purged"], "죽은 보기 링크 없음");
}});

Deno.test({ name: "⑥ 작업공간 B 의 생기부 · 입학요강도 같음", ...opts, fn: async () => {
  const f = await rec(S["외"], "가상지움외", { stage: "ALL" }), m = await mat("yonsei");
  ok200(await W(T.yad, "admRecordPurge", { record_file_id: f.id }, "yonsei")); ok200(await W(T.yad, "admMatPurge", { id: m.id }, "yonsei"));
  ok(!store.files.has(f.key) && !store.files.has(m.key));
}});

const logs = async (key: string, id: number) => (await sql`select action, detail from core.audit_log where detail->>${key} = ${String(id)} and action like '%완전히 삭제%' order by id`) as unknown as { action: string; detail: J }[];
/** 저장소 삭제 바로 앞에 f 를 끼운다(숨기기 걸음과 마지막 삭제 사이) */
async function between<X>(f: () => Promise<void>, g: () => Promise<X>): Promise<X> {
  const real = globalThis.fetch;
  globalThis.fetch = (async (u: string | URL | Request, i?: RequestInit) => { if (i?.method === "DELETE") await f(); return await real(u, i); }) as typeof fetch;
  try { return await g(); } finally { globalThis.fetch = real; }
}

Deno.test({ name: "⑧ 시작 기록은 숨기기와 같은 거래 · 옛 열쇠가 남음 · 사례 기록에는 이름 없음 · 이미 끝난 줄은 기록 없이 같은 답 · 미리 세기는 아무것도 바꾸지 않음", ...opts, fn: async () => {
  const f = await rec(S["갑"], "가상지움갑", { diag: true }), x = await exFile({ cases: 1 }), m = await mat();
  await sql`update admission.record_files set legacy_key = ${`가상옛:${f.id}`}, owner_read = '가상다른학생', src_name = '가상다른학생.pdf' where id = ${f.id}`;
  await sql`update admission.diagnoses set status = 'archived' where id = ${f.diag!}`;
  const dry = ok200(await W(T.ad, "admRecordPurge", { record_file_id: f.id, dry: true }));
  eq([dry.diagnoses, dry.ex_files, dry.ex_cases, dry.need_ack], [1, 0, 0, true], "숨긴 진단도 셈 · 세기만 한 답은 저장 안 됨 표시(need_ack)");
  eq([(await sql`select status from admission.record_files where id = ${f.id}`)[0].status, (await logs("record_file_id", f.id)).length, store.files.has(f.key)], ["active", 0, true], "세기만");
  await storeDown(() => W(T.ad, "admRecordPurge", { record_file_id: f.id }));
  const one = await logs("record_file_id", f.id);
  eq(one.map((l) => [l.action, l.detail.legacy_key]), [["생기부 원본 완전히 삭제 시작", `가상옛:${f.id}`]], "저장소가 실패해도 시작 기록은 남음");
  for (const [a, b] of [["admRecordPurge", { record_file_id: f.id }], ["admExFilePurge", { file_id: x.id }], ["admMatPurge", { id: m.id }]] as [string, J][]) ok200(await W(T.ad, a, b));
  eq((await sql`select owner_read, src_name from admission.record_files where id = ${f.id}`)[0], { owner_read: "", src_name: "" }, "파일에서 읽은 이름을 비움");
  const xl = await logs("file_id", x.id);
  eq(xl.map((l) => l.action), ["합격 사례 원본 완전히 삭제 시작", "합격 사례 원본 완전히 삭제"]);
  ok(!JSON.stringify(xl).includes("가상합격"), "사례 기록에 이름 없음");
  eq((await logs("id", m.id)).map((l) => l.action), ["입시 자료 완전히 삭제 시작", "입시 자료 완전히 삭제"]);
  const n0 = (await logs("record_file_id", f.id)).length;
  eq(ok200(await W(T.ad, "admRecordPurge", { record_file_id: f.id, dry: true })), { ok: true, need_ack: true }, "이미 끝난 줄을 세기만 해도 저장 안 됨 표시");
  eq(ok200(await W(T.ad, "admRecordPurge", { record_file_id: f.id })), { ok: true }, "이미 끝난 줄의 삭제 답에는 표시 없음"); ok200(await W(T.ad, "admExFilePurge", { file_id: x.id }));
  eq([(await logs("record_file_id", f.id)).length, (await logs("file_id", x.id)).length], [n0, 2], "이미 끝난 줄: 기록이 늘지 않음");
}});

Deno.test({ name: "⑨ 저장소가 0개를 지웠다고 답하면 실패로 알림(줄은 숨긴 채) · 다시 누르면 줄을 정리 · 파일이 남아 있으면 몇 번이든 실패", ...opts, fn: async () => {
  const f = await rec(S["갑"], "가상지움갑"), x = await exFile(), m = await mat();
  for (const [a, b, key] of [["admRecordPurge", { record_file_id: f.id }, f.key], ["admExFilePurge", { file_id: x.id }, x.key], ["admMatPurge", { id: m.id }, m.key]] as [string, J, string][]) {
    store.files.delete(key);
    eq(code(await W(T.ad, a, b)), [502, "purge_missing"], a);
    ok200(await W(T.ad, a, b));
  }
  const g = await rec(S["갑"], "가상지움갑"), real = globalThis.fetch;
  globalThis.fetch = ((u: string | URL | Request, i?: RequestInit) => (i?.method === "DELETE" ? Promise.resolve(new Response("[]")) : real(u, i))) as typeof fetch;
  try { for (let i = 0; i < 2; i++) eq(code(await W(T.ad, "admRecordPurge", { record_file_id: g.id })), [502, "purge_file"], `파일이 남음 ${i + 1}번째`); } finally { globalThis.fetch = real; }
  eq((await sql`select status from admission.record_files where id = ${g.id}`)[0].status, "archived");
}});

Deno.test({ name: "⑩ 합격 사례로 등록된 생기부: 센터 제한 관리는 막힘 · 삭제하면 문장은 남고, 다른 생기부가 있으면 곧바로 · 없으면 새로 올릴 때 같은 줄로 다시 이어짐", ...opts, fn: async () => {
  // 앞 시험 파일이 AI 열쇠를 넣어 둔 DB 에서 같이 돌면 자동 등록이 사례 뽑기 작업을 걸어 삭제가 409(job_running)로 막힌다 — 이 시험 동안만 열쇠를 뺀다
  const keyWas = await sql`delete from core.settings where key = 'gemini_key' returning value #>> '{}' as v`;
  try {
  const sid = String(ok200(await W(T.owner, "studentSave", { name: "가상지움병", center_id: OTHER, school_name: "가상중학교" })).id);
  const t = Number(ok200(await W(T.owner, "studentTrackSave", { student_id: sid, school_year: 2028 })).id ?? (await sql`select id::int as id from people.student_tracks where student_id = ${sid}`)[0].id);
  const { exAutoForStudent } = await import("../../supabase/functions/api/lib/admission_exauto.ts");
  const auto = () => sql.begin((tx) => exAutoForStudent(tx as never, "weiz", sid, "owner@test.kr"));
  const a = await rec(sid, "가상지움병", { stage: "ALL" });
  await sql`insert into admission.profiles (track_id, result_final) values (${t}, '합') on conflict (track_id) do update set result_final = '합'`;
  await auto();
  const row = async () => (await sql`select id::int as id, status, record_file_id::int as rec, storage_path as path, parse_status from admission.exemplar_files where track_id = ${t}`)[0];
  const x = await row();
  eq(x.rec, a.id, "자동 등록");
  await sql`insert into admission.exemplars (workspace_id, file_id, category, kind, outcome, content) values ('weiz', ${x.id}, 'math_inquiry', 'text', 'sci_final', '가상 이어질 사례')`;
  for (const dry of [true, false]) eq((await W(T.far, "admRecordPurge", { record_file_id: a.id, dry })).status, 403, "학생은 자기 센터여도 모두가 쓰는 사례라 막힘");
  ok(store.files.has(a.key));
  const dry = ok200(await W(T.ad, "admRecordPurge", { record_file_id: a.id, dry: true }));
  eq([dry.ex_files, dry.ex_cases], [1, 1]);
  const b = await rec(sid, "가상지움병", { stage: "ALL" });
  ok200(await W(T.ad, "admRecordPurge", { record_file_id: a.id }));
  let y = await row();
  eq([y.id, y.rec, y.status, y.parse_status, `records/${y.path}`], [x.id, b.id, "active", "done", b.key], "이미 올린 바른 생기부로 곧바로");
  ok200(await W(T.ad, "admRecordPurge", { record_file_id: b.id }));
  y = await row();
  eq([y.id, y.rec, y.path], [x.id, null, `purged/${x.id}`], "쓸 생기부가 없으면 원본 삭제됨");
  const c = await rec(sid, "가상지움병", { stage: "ALL" });
  await auto(); // 새로 올린 파일이 글자로 바뀐 뒤 서버가 부르는 그 길
  y = await row();
  eq([y.id, y.rec], [x.id, c.id], "새로 올리면 다시 이어짐");
  eq((await sql`select count(*)::int as n from admission.exemplars where file_id = ${x.id}`)[0].n, 1, "저장한 문장 그대로");
  // 사례 뽑기 작업이 도는 동안에는 삭제하지 않는다
  const [j] = await sql`insert into core.jobs (workspace_id, area, kind, target, status) values ('weiz', 'admission', 'ex_extract', ${sql.json({ exemplar_file_id: x.id })}, 'queued') returning id`;
  eq(code(await W(T.ad, "admRecordPurge", { record_file_id: c.id })), [409, "job_running"], "뽑는 중이면 막힘");
  await sql`delete from core.jobs where id = ${j.id}`;
  } finally { if (keyWas.length) await sql`insert into core.settings (key, value) values ('gemini_key', to_jsonb(${keyWas[0].v}::text)) on conflict (key) do nothing`; }
}});

Deno.test({ name: "⑪ 숨기기 걸음과 마지막 삭제 사이에 다른 관리자가 다시 보이기 · 진단 시작: 막히고 삭제가 끝까지", ...opts, fn: async () => {
  const f = await rec(S["갑"], "가상지움갑"), x = await exFile({ cases: 1 }), m = await mat(), got: unknown[] = [];
  await between(async () => { got.push(code(await W(T.owner, "admRecordHide", { record_file_id: f.id, hidden: false })), (await W(T.owner, "admDiagStart", { record_file_id: f.id })).status); }, async () => ok200(await W(T.ad, "admRecordPurge", { record_file_id: f.id })));
  await between(async () => { got.push(code(await W(T.owner, "admExFileArchive", { file_id: x.id, archived: false }))); }, async () => ok200(await W(T.ad, "admExFilePurge", { file_id: x.id })));
  await between(async () => { got.push(code(await W(T.owner, "admMatArchive", { id: m.id, archived: false }))); }, async () => ok200(await W(T.ad, "admMatPurge", { id: m.id })));
  eq(got, [[409, "purging"], 404, [409, "purging"], [409, "purging"]]);
  eq((await sql`select 1 from admission.record_files where id = ${f.id}`).length, 0);
  ok(!store.files.has(f.key) && !store.files.has(x.key) && !store.files.has(m.key));
}});

Deno.test({ name: "⑫ 삭제와 다시 보이기가 같은 순간: 삭제는 늘 끝나고 보이는 채 원본 없는 줄이 남지 않음", ...opts, fn: async () => {
  await race(["admRecordPurge", "admRecordHide"], { rounds: 6, setup: async () => { const f = await rec(S["갑"], "가상지움갑", { diag: true }); await sql`update admission.record_files set status = 'archived' where id = ${f.id}`; return f; },
    calls: [(f) => W(T.ad, "admRecordPurge", { record_file_id: f.id }), (f) => W(T.owner, "admRecordHide", { record_file_id: f.id, hidden: false })],
    check: async (rs, f) => { eq(rs[0].status, 200); ok([200, 409].includes(rs[1].status), String(rs[1].status)); eq((await sql`select status, storage_path from admission.record_files where id = ${f.id}`)[0], { status: "archived", storage_path: null }); } });
  await race(["admExFilePurge", "admExFileArchive"], { rounds: 6, setup: async () => { const f = await exFile({ cases: 1 }); await sql`update admission.exemplar_files set status = 'archived' where id = ${f.id}`; return f; },
    calls: [(f) => W(T.ad, "admExFilePurge", { file_id: f.id }), (f) => W(T.owner, "admExFileArchive", { file_id: f.id, archived: false })],
    check: async (rs, f) => { eq(rs[0].status, 200); ok([200, 409].includes(rs[1].status), String(rs[1].status)); eq((await sql`select status, storage_path from admission.exemplar_files where id = ${f.id}`)[0], { status: "archived", storage_path: `purged/${f.id}` }); } });
  await race(["admMatPurge", "admMatArchive"], { rounds: 6, setup: async () => { const f = await mat(); await sql`update admission.materials set status = 'archived' where id = ${f.id}`; return f; },
    calls: [(f) => W(T.ad, "admMatPurge", { id: f.id }), (f) => W(T.owner, "admMatArchive", { id: f.id, archived: false })],
    check: async (rs, f) => { eq(rs[0].status, 200); ok([200, 404, 409].includes(rs[1].status), String(rs[1].status)); eq((await sql`select 1 from admission.materials where id = ${f.id}`).length, 0); } });
}});

Deno.test({ name: "⑦ 같은 순간 두 번 · 진단 시작과 겹침: 서버 오류 없이 한쪽으로 끝남", ...opts, fn: async () => {
  await race(["admRecordPurge"], { rounds: 6, setup: () => rec(S["갑"], "가상지움갑"), calls: [(f) => W(T.ad, "admRecordPurge", { record_file_id: f.id }), (f) => W(T.ad, "admRecordPurge", { record_file_id: f.id })],
    check: async (rs, f) => { ok(rs.some((r) => r.status === 200) && rs.every((r) => [200, 404].includes(r.status)), rs.map((r) => r.status).join()); eq((await sql`select 1 from admission.record_files where id = ${f.id}`).length, 0); } });
  await race(["admExFilePurge"], { rounds: 6, setup: () => exFile({ cases: 1 }), calls: [(f) => W(T.ad, "admExFilePurge", { file_id: f.id }), (f) => W(T.ad, "admExFilePurge", { file_id: f.id })],
    check: async (rs, f) => { eq(rs.map((r) => r.status), [200, 200]); eq((await sql`select count(*)::int as n from admission.exemplars where file_id = ${f.id}`)[0].n, 1); } });
  await race(["admMatPurge"], { rounds: 6, setup: () => mat(), calls: [(f) => W(T.ad, "admMatPurge", { id: f.id }), (f) => W(T.ad, "admMatPurge", { id: f.id })],
    check: (rs) => { ok(rs.some((r) => r.status === 200) && rs.every((r) => [200, 404].includes(r.status))); } });
}});
