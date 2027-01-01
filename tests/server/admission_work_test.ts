// 항목 116 서버 시험: 작업공간 A 입시 등록 줄마다 '입시 관리' 표시(0025, admission.profiles.work_manage).
//   ① 0025 처음 값: 입시 관리 자료(자소서·예상질문·지원학교·합불·학생 링크·옛 과학고 채점)가 있으면 켬 · 생기부 자료(파일·진단)만 있으면 끔 · 아무것도 없으면 켬
//      · 두 번 돌려도 같음(사람이 바꾼 값을 덮지 않음)
//   ② 바꾸기(admProfileSave 의 work_manage 갈래): 입력 이상 · 센터 범위 · 끝낸 등록 409 · 입시 칸 번호(ver) 충돌 409 · 같은 값이면 바꾸지 않음 · 기록 · 작업공간 B 404
//   ③ 끄면 학생 링크가 닫히고(같은 값, 같은 응답), 다시 켜면 같은 링크가 열림 · 끈 학생은 링크 복사 거절
//   ④ 목록·학생 화면이 표시를 돌려줌(admList·admStudent·studentAdmission) · [학생] 구분 '입시 관리'·'생기부 진단만' 수와 고르기 · 작업공간 B 응답 모양 그대로
//   ⑤ 반영 학기 '3학년 1학기까지'(ALL)를 작업공간 A 에서 받음(올리기·여러 명 올리기 기다림)
// 자료는 모두 지어낸 가상 자료. 로컬 Postgres(db_reset 후). AI 는 부르지 않는다.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { FAKE_KEY, serveStorage } from "./fake_storage.ts";
import { testPort } from "../local/ports.mjs";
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
const api = await import("../../supabase/functions/api/handler.ts");
const SL = await import("../../supabase/functions/api/lib/admission_studentlink.ts");
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });
const MIG = await Deno.readTextFile(new URL("../../supabase/migrations/0025_admission_work.sql", import.meta.url));

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
async function call(body: J): Promise<{ status: number; json: J }> {
  const res = await api.handle(new Request("http://x/api", {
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
const W = (token: string, action: string, b: J = {}, ws = "weiz") => call({ action, token, ws, ...b });
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
const P = (action: string, link: string, b: J = {}) => call({ action, link, ...b });
const CLOSED = { status: 404, json: { ok: false, error: SL.LINK_FAIL, code: "link_closed" } };
const T: Record<string, string> = {}, C: Record<string, number> = {}, S: Record<string, string> = {}, K: Record<string, number> = {};
let OTHER = 0, HOME = 0;
/** 학생 이름 → admList 줄(가상 학생만) */
const listBy = async (tk = T.ad) => {
  const m: Record<string, J> = {};
  for (const r of ok200(await W(tk, "admList", { include_done: true })).rows as J[]) if (String(r.name).startsWith("가상구분")) m[String(r.name).slice(4)] = r;
  return m;
};
const wm = async (k: string) => (await sql`select work_manage from admission.profiles where track_id = ${K[k]}`)[0]?.work_manage ?? null;

Deno.test({ name: "준비: 영역 켜기(시험 DB 만)·계정(열람·입력·센터 1만 입력·관리)·가상 학생 9명(자료 종류별)", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  for (const c of (await call({ action: "me", token: T.owner })).json.centers) C[c.workspace_id + ":" + c.name] = c.id;
  const weiz = Object.entries(C).filter(([k]) => k.startsWith("weiz:")).map(([, v]) => v);
  HOME = weiz[0]; OTHER = weiz[1];
  const m = (role: string, cids: number[] | null = null) => ({ workspace_id: "weiz", area: "admission", role, center_ids: cids });
  for (const [u, ms] of [["vw", [m("viewer")]], ["ed", [m("editor")]], ["eso", [m("editor", [HOME])]], ["ad", [m("admin")]],
    ["yad", [{ workspace_id: "yonsei", area: "admission", role: "admin", center_ids: null }]]] as [string, J[]][]) {
    await login(`w${u}@test.kr`, `구분${u}`);
    ok200(await call({ action: "userSave", token: T.owner, email: `w${u}@test.kr`, status: "approved", memberships: ms }));
    T[u] = await login(`w${u}@test.kr`, `구분${u}`);
  }
  await sql`update core.workspace_areas set ready = true where area = 'admission'`;
  // 없음 · 생기부 파일만 · 생기부 진단만 · 자소서+파일 · 옛 과학고 채점+파일 · 지원학교+파일 · 학생 링크+파일 · 합불+파일 · 다른 센터(파일만) · 내신만(입시 등록 없음)
  for (const [k, c] of [["없음", "1"], ["파일", "1"], ["진단", "1"], ["자소", "1"], ["과고", "1"], ["지원", "1"], ["링크", "1"], ["합불", "1"], ["남", ""], ["내신", "1"]]) {
    S[k] = ok200(await W(T.owner, "studentSave", { name: `가상구분${k}`, center_id: c ? HOME : OTHER, school_name: "가상중학교" })).id;
    if (k !== "내신") K[k] = ok200(await W(T.owner, "studentTrackSave", { student_id: S[k], school_year: 2028 })).track_id ??
      (await sql`select id::int as id from people.student_tracks where student_id = ${S[k]} and track = 'sci'`)[0].id;
  }
  for (const k of ["파일", "자소", "과고", "지원", "링크", "합불", "남"]) {
    await sql`insert into admission.record_files (student_id, stage, file_name, parsed_text) values (${S[k]}, 'B', '가상.pdf', '가상 생기부 글 ' || (select name || ' ' || school_name from people.students where id = ${S[k]}::uuid))`;
  }
  await sql`insert into admission.diagnoses (student_id, engine, stage, total) values (${S["진단"]}, 'record', 'C', 200)`;
  await sql`insert into admission.essays (track_id, school_name, question_label, content) values (${K["자소"]}, '가상과고', '가상 문항', '가상 글')`;
  await sql`insert into admission.diagnoses (student_id, engine, stage, total) values (${S["과고"]}, 'sci', 'ALL', 300)`;
  await sql`insert into admission.targets (track_id, school_name) values (${K["지원"]}, '가상과고')`;
  await sql`insert into people.student_access (student_id, purpose, token_hash, expires_at) values (${S["링크"]}, 'essay', ${"0".repeat(64)}, now() + interval '30 days')`;
  await sql`insert into admission.profiles (track_id, result_1st) values (${K["합불"]}, '합')`;
}});

Deno.test({ name: "① 0025 처음 값: 입시 관리 자료가 있으면 켬 · 생기부 자료만 있으면 끔 · 없으면 켬 · 다시 돌려도 사람이 바꾼 값 그대로", ...opts, fn: async () => {
  // 시험 DB 에서만: 칸을 빼고 0025 를 다시 돌려 '이미 자료가 있는 DB 에 처음 넣는' 경우를 만든다
  //   칸 빼기와 0025 를 한 트랜잭션으로: 0025 가 실패해도 칸을 뺀 채 끝나지 않는다(뒤 시험·다음 묶음이 칸 없는 DB 를 받지 않음).
  await sql.begin(async (tx) => {
    await tx`alter table admission.profiles drop column work_manage`;
    await tx.unsafe(MIG);
  });
  const want: Record<string, boolean | null> = { 없음: null, 파일: false, 진단: false, 자소: null, 과고: null, 지원: null, 링크: null, 합불: true, 남: false };
  for (const [k, v] of Object.entries(want)) eq(await wm(k), v, `${k}: 입시 칸 줄 값(null = 줄 없음 = 켬)`);
  const by = await listBy();
  eq(Object.fromEntries(Object.keys(want).map((k) => [k, by[k].work_manage])),
    { 없음: true, 파일: false, 진단: false, 자소: true, 과고: true, 지원: true, 링크: true, 합불: true, 남: false }, "목록 값(줄 없음 = 켬)");
  eq((await sql`select count(*)::int as n from admission.profiles where created_by = 'migration 0025' and track_id = any(${Object.values(K)}::bigint[])`)[0].n, 3,
    "끔 줄만 새로 만듦(파일·진단·다른 센터)");
  await sql`update admission.profiles set work_manage = true where track_id = ${K["파일"]}`;
  await sql.unsafe(MIG);
  eq([await wm("파일"), await wm("진단")], [true, false], "두 번째 실행은 아무것도 바꾸지 않음");
  await sql`update admission.profiles set work_manage = false where track_id = ${K["파일"]}`;
}});

Deno.test({ name: "② 바꾸기: 권한·센터 범위·끝낸 등록·번호 충돌·같은 값·기록·작업공간 B", ...opts, fn: async () => {
  const save = (tk: string, k: string, on: unknown, ver: unknown, ws = "weiz") => W(tk, "admProfileSave", { track_id: K[k], ver, work_manage: on }, ws);
  const verOf = async (k: string) => Number((await sql`select ver from admission.profiles where track_id = ${K[k]}`)[0]?.ver ?? 0);
  eq((await save(T.vw, "없음", false, 0)).status, 403, "열람은 못 바꿈");
  eq((await save(T.eso, "남", true, await verOf("남"))).status, 404, "다른 센터 학생은 없는 학생처럼");
  eq((await save(T.ed, "없음", "끔", 0)).status, 400, "켬/끔만");
  eq((await save(T.yad, "없음", false, 0, "yonsei")).status, 404, "작업공간 B 에는 없는 기능");
  const r = ok200(await save(T.eso, "없음", false, 0));
  eq([r.work_manage, r.ver, r.counts], [false, 1, { essays: 0, interviews: 0, answers: 0, targets: 0, results: 0, link: false }], "끔(줄이 없으면 새로 만듦) · 남는 자료 수");
  eq((await save(T.ed, "없음", true, 0)).status, 409, "낡은 번호면 거절");
  eq(ok200(await save(T.ed, "없음", false, 1)).unchanged, true, "같은 값이면 바꾸지 않음");
  const c = ok200(await save(T.ed, "합불", false, await verOf("합불")));
  eq(c.counts.results, 1, "합불 칸 수를 알려 줌(자료는 그대로 남음)");
  eq((await sql`select result_1st from admission.profiles where track_id = ${K["합불"]}`)[0].result_1st, "합", "끄는 것은 자료를 지우지 않음");
  const [lg] = await sql`select detail, email from core.audit_log where action = '입시 구분 바꾸기' and (detail->>'track_id')::int = ${K["합불"]} order by id desc limit 1`;
  eq([lg.detail.changes, lg.detail.link, lg.email], [{ "입시 관리": ["켬", "끔"] }, "닫힘", "wed@test.kr"], "기록: 무엇을·링크·누가");
  await sql`update people.student_tracks set status = 'done' where id = ${K["진단"]}`;
  eq((await save(T.ed, "진단", true, await verOf("진단"))).json.code, "done", "끝낸 등록은 못 바꿈(409)");
  await sql`update people.student_tracks set status = 'active' where id = ${K["진단"]}`;
  ok200(await save(T.ed, "합불", true, await verOf("합불")));
}});

Deno.test({ name: "③ 끄면 학생 링크가 닫히고(같은 응답) 다시 켜면 같은 링크가 열림 · 끈 학생은 링크 복사 거절", ...opts, fn: async () => {
  const tok = ok200(await W(T.ad, "admLink", { track_id: K["자소"] })).token as string;
  eq((await P("stuHome", tok)).status, 200, "켬: 링크 열림");
  const v = Number((await sql`select coalesce(max(ver), 0) as v from admission.profiles where track_id = ${K["자소"]}`)[0].v);
  ok200(await W(T.ed, "admProfileSave", { track_id: K["자소"], ver: v, work_manage: false }));
  eq(await P("stuHome", tok), CLOSED, "끔: 닫힌 링크와 같은 응답");
  const no = await W(T.ad, "admLink", { track_id: K["자소"] });
  eq(no.status, 400);
  ok(String(no.json.error).includes("생기부 진단만"), "끈 학생은 링크 복사 거절");
  ok200(await W(T.ed, "admProfileSave", { track_id: K["자소"], ver: v + 1, work_manage: true }));
  eq((await P("stuHome", tok)).status, 200, "다시 켜면 같은 링크가 열림");
  eq(ok200(await W(T.ad, "admLink", { track_id: K["자소"] })).token, tok, "링크 값도 그대로");
}});

Deno.test({ name: "④ 목록·학생 화면·[학생] 구분이 표시를 돌려줌 · 작업공간 B 응답 모양 그대로", ...opts, fn: async () => {
  const by = await listBy(T.vw);
  eq([by["파일"].work_manage, by["자소"].work_manage], [false, true]);
  ok(!("내신" in by), "입시에 등록되지 않은 학생은 입시 목록에 없음");
  const st = ok200(await W(T.vw, "admStudent", { student_id: S["파일"] }));
  eq(st.regs.map((r: J) => [r.school_year, r.status, r.work_manage]), [[2028, "active", false]]);
  eq(st.work[K["파일"]], { essays: 0, interviews: 0, answers: 0, targets: 0, results: 0, link: false }, "등록 줄마다 남는 자료 수");
  const sa = ok200(await W(T.owner, "studentAdmission", { id: S["파일"] }));
  eq(sa.admission.tracks.map((t: J) => t.work_manage), [false], "[학생] › 입시 탭");
  // [학생] 구분: 입시 관리 / 생기부 진단만(겹치지 않음), 내신만 학생은 둘 다 아님
  const l = ok200(await W(T.owner, "studentList", { q: "가상구분" }));
  const tr = Object.fromEntries((l.rows as J[]).filter((r) => String(r.name).startsWith("가상구분")).map((r) => [String(r.name).slice(4), r.tracks]));
  eq([tr["파일"], tr["자소"], tr["내신"]], [["record"], ["manage"], []]);
  const names = async (track: string) => ((ok200(await W(T.owner, "studentList", { track, q: "가상구분" })).rows as J[])
    .filter((r) => String(r.name).startsWith("가상구분")).map((r) => String(r.name).slice(4))).sort();
  eq(await names("record"), ["남", "없음", "진단", "파일"].sort(), "생기부 진단만 고르기(② 에서 끈 없음 포함)");
  ok(!(await names("manage")).includes("파일") && (await names("manage")).includes("자소"), "입시 관리 고르기");
  // 작업공간 B: 등록 줄 칸은 전과 같음(입시 관리 표시 없음)
  const yb = await W(T.yad, "admList", {}, "yonsei");
  ok200(yb);
  ok(!(yb.json.rows as J[]).some((r) => "work_manage" in r), "작업공간 B 목록에 표시 없음");
}});

Deno.test({ name: "⑤ 반영 학기 '3학년 1학기까지'(ALL)를 작업공간 A 에서 받음", ...opts, fn: async () => {
  // 올리기는 AI 키가 있어야 받는다(시험 DB 에만 가짜 값)
  await sql`insert into core.settings (key, value) values ('gemini_key', '"test-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do nothing`;
  await sql`insert into ai.prompts (workspace_id, area, key, version, content) values ('weiz', 'admission', 'pdf', 1, '가상 지시문') on conflict do nothing`;
  const u = ok200(await W(T.ad, "admUploadUrl", { student_id: S["파일"], stage: "ALL", size: 10 }));
  ok(String(u.path).length > 0, "올리기 주소");
  eq((await W(T.ad, "admUploadUrl", { student_id: S["파일"], stage: "D", size: 10 })).status, 400, "모르는 단계는 거절");
}});

Deno.test({ name: "⑥ 학생 여러 명 등록에서 입시 구분을 고름(생기부 진단만 = 끔 줄을 함께 만듦 · 기본 = 입시 관리 · 모르는 값 거절)", ...opts, fn: async () => {
  const B = (b: J) => W(T.owner, "studentBulkSave", b);
  const so = HOME;
  eq((await B({ sci: true, school_year: 2028, adm_work: "x", rows: [{ key: "a", name: "가상구분여럿x", center_id: so }] })).status, 400);
  const r = ok200(await B({ sci: true, school_year: 2028, adm_work: "record", rows: [{ key: "a", name: "가상구분여럿가", center_id: so }] }));
  const m = ok200(await B({ sci: true, school_year: 2028, rows: [{ key: "b", name: "가상구분여럿나", center_id: so }] }));
  const by = await listBy();
  eq([by["여럿가"].work_manage, by["여럿나"].work_manage], [false, true]);
  ok(r.results[0].sci && m.results[0].sci, "둘 다 입시 등록");
  const [lg] = await sql`select detail from core.audit_log where action = '학생 여러 명 등록' order by id desc limit 1`;
  ok(!("adm_work" in lg.detail), "기본(입시 관리)은 기록에 따로 적지 않음");
}});

// PR #150 검수 중간 1: 입시 관리를 끈 등록 줄의 자소서·예상질문 쓰기·AI 는 첫 줄에서 409(같은 안내 글), 읽기는 그대로
Deno.test({ name: "⑦ 끈 학생: 자소서·예상질문 저장·잠금·첨삭·AI·초기화 = 409 work_off · 읽기는 됨 · 다시 켜면 막지 않음", ...opts, fn: async () => {
  const MSG = "생기부 진단만 하는 학생입니다. 학생 화면 위쪽의 [자소서 · 면접도 쓰기]를 누르면 쓸 수 있습니다.";
  eq(await wm("파일"), false, "준비: '파일' 학생은 끔");
  const t = K["파일"];
  const writes: [string, J][] = [
    ["admEssaySave", { items: [{ school: "가상과고", label: "가상 문항", content: "가상 글" }] }], ["admEssayLock", {}], ["admEssayUnlock", {}],
    ["admAnnotSave", { school: "가상과고", label: "가상 문항", quote: "가상", comment: "가상" }], ["admAnnotDelete", { id: 1 }],
    ["admEssayAi", { school: "가상과고", label: "가상 문항", kind: "checklist" }], ["admEssayAiReset", { school: "가상과고", label: "가상 문항", kind: "checklist" }],
    ["admIqAi", { kind: "record" }], ["admIqReset", { kind: "record" }],
    ["admIqAnnotSave", { kind: "record", title: "가상 질문", quote: "가상", comment: "가상" }], ["admIqAnnotDelete", { id: 1 }],
    // #150 확인 검수 낮음 1: 합불 저장도 같은 거절(ver 는 맞게 보내 다른 까닭으로 거절되지 않게)
    ["admPassSave", { key: "result_1st", value: "합", ver: Number((await sql`select ver from admission.profiles where track_id = ${t}`)[0].ver) }],
  ];
  for (const [a, b] of writes) eq(await W(T.ad, a, { track_id: t, ...b }), { status: 409, json: { ok: false, error: MSG, code: "work_off" } }, `${a}: 끈 학생은 첫 줄에서 거절`);
  for (const a of ["admEssayGet", "admIqGet"]) eq((await W(T.ad, a, { track_id: t, kind: "record", school: "가상과고", label: "가상 문항" })).status, 200, `${a}: 읽기는 됨`);
  // 다시 켜면 같은 동작이 work_off 로 막히지 않는다(다른 이유로 거절될 수는 있음)
  const v = Number((await sql`select ver from admission.profiles where track_id = ${t}`)[0].ver);
  ok200(await W(T.ed, "admProfileSave", { track_id: t, ver: v, work_manage: true }));
  ok((await W(T.ad, "admEssayLock", { track_id: t })).json.code !== "work_off", "켬: 막지 않음");
  eq((await sql`select result_1st from admission.profiles where track_id = ${t}`)[0].result_1st, "", "끈 동안 보낸 합불은 저장되지 않았음");
  const pv = Number((await sql`select ver from admission.profiles where track_id = ${t}`)[0].ver);
  await sql`insert into admission.targets (track_id, school_name) values (${t}, '가상과고')`;
  ok200(await W(T.ad, "admPassSave", { track_id: t, key: "result_1st", value: "합", ver: pv }));
  await sql`update admission.profiles set result_1st = '', result_2nd = '', result_final = '' where track_id = ${t}`;
  await sql`delete from admission.targets where track_id = ${t}`;
  const v2 = Number((await sql`select ver from admission.profiles where track_id = ${t}`)[0].ver);
  ok200(await W(T.ed, "admProfileSave", { track_id: t, ver: v2, work_manage: false }));
  await sql`update admission.profiles set essay_teacher_lock = false where track_id = ${t}`;
}});

// PR #150 검수 높음 1(확인)·낮음 1·낮음 3
Deno.test({ name: "⑧ 첫 화면 '생기부 · 진단할 학생' = 생기부 파일을 올렸는데 진단이 없는 학생만 · 옛 구분 값 sci = 입시 관리 ∪ 생기부 진단만 · 한 명 등록도 구분을 고름", ...opts, fn: async () => {
  const home = async () => ((ok200(await call({ action: "homeData", token: T.ad, ws: "weiz" })).todos as J[]).find((x) => x.key === "admission")?.total ?? 0) as number;
  // 최종 결과가 정해진 학생은 할 일이 아님(총괄 결정 12-25) — 학생마다 가장 큰 학년도 줄로, lib(resultDone)를 쓰지 않고 여기서 따로 센다.
  //   CI 는 입시 시험 여러 파일을 한 DB 에서 이어 돌려 앞 파일이 남긴 '결과가 정해진 학생'도 있다
  const want = Number((await sql`with r as (
      select distinct on (s.id) s.id, coalesce(p.gifted_final, '') as gf, coalesce(p.gifted_school, '') <> '' and coalesce(p.gifted_final, '') not in ('합', '불') and '불' <> all(array[coalesce(p.gifted_1st, ''), coalesce(p.gifted_2nd, '')]) as gopen,
        coalesce(p.result_final, '') in ('합', '불') or '불' in (coalesce(p.result_1st, ''), coalesce(p.result_2nd, '')) as sdone
      from people.students s join people.student_tracks t on t.student_id = s.id and t.track = 'sci' and t.status = 'active' left join admission.profiles p on p.track_id = t.id
      where s.workspace_id = 'weiz' and s.status = 'active' order by s.id, t.school_year desc)
    select count(*)::int as n from r where not (gf = '합' or (sdone and not gopen))
      and exists (select 1 from admission.record_files f where f.student_id = r.id and f.status = 'active')
      and not exists (select 1 from admission.diagnoses d where d.student_id = r.id and d.status = 'active')`)[0].n);
  const n0 = await home();
  eq(n0, want, "파일 있고 진단 없고 최종 결과가 아직인 학생 수");
  const [f] = await sql`insert into admission.record_files (student_id, stage, file_name, parsed_text) values (${S["없음"]}, 'B', '가상.pdf', '가상 생기부 글 ' || (select name || ' ' || school_name from people.students where id = ${S["없음"]}::uuid)) returning id`;
  eq(await home(), n0 + 1, "파일이 없던 학생은 파일을 올리면 그때부터 '진단 전'");
  await sql`delete from admission.record_files where id = ${f.id}`;
  eq(await home(), n0);
  // 옛 값 sci
  const names = async (track: string) => ((ok200(await W(T.owner, "studentList", { track, q: "가상구분" })).rows as J[])
    .filter((r) => String(r.name).startsWith("가상구분")).map((r) => String(r.name).slice(4))).sort();
  eq(await names("sci"), [...await names("manage"), ...await names("record")].sort(), "sci = 입시 관리 ∪ 생기부 진단만");
  ok((await names("sci")).length > 0 && !(await names("sci")).includes("내신"));
  // 한 명 등록: 구분을 고름
  const one = ok200(await W(T.owner, "studentSave", { name: "가상구분한명", center_id: HOME, school_name: "가상중학교" })).id;
  eq((await W(T.owner, "studentTrackSave", { student_id: one, school_year: 2029, adm_work: "x" })).status, 400, "모르는 구분 거절");
  ok200(await W(T.owner, "studentTrackSave", { student_id: one, school_year: 2029, adm_work: "record" }));
  ok200(await W(T.owner, "studentTrackSave", { student_id: one, school_year: 2030 }));
  const rows = await sql`select t.school_year, p.work_manage from people.student_tracks t left join admission.profiles p on p.track_id = t.id where t.student_id = ${one} order by t.school_year`;
  eq(rows.map((r) => [r.school_year, r.work_manage]), [[2029, false], [2030, null]], "생기부 진단만 = 끔 줄 · 기본 = 켬(줄 없음)");
  const [lg] = await sql`select detail from core.audit_log where action = '구분 변경' and detail->>'id' = ${one} order by id limit 1`;
  eq(lg.detail.adm_work, "생기부 분석만", "기록에 구분");
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); } });
