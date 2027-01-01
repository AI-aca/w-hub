// 홈 할 일 'AI가 못 끝낸 일'(lib/home_aifail.ts): 종류마다 줄 하나 · 권한·센터 밖은 주지 않음 · 끝낸/최종 결과가 정해진 학생은 빠짐 ·
//   다시 돌려 성공하면 사라짐 · 또 실패하면 새 줄 하나만 · 끊긴 채 남은 작업도 실패 · 줄마다 다시 돌리는 권한으로 할 일/현황 나눔. 자료는 모두 가상(작업 줄은 시험 DB 에 바로 넣음).
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual as eq, ok } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { testPort } from "../local/ports.mjs";

const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8099);
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
const jwks = serveJwks(JWKS_PORT);
const { handle } = await import("../../supabase/functions/api/handler.ts");
const { oneWord } = await import("../../supabase/functions/api/lib/home_aifail.ts");
const { AREA: EXAM } = await import("../../supabase/functions/api/lib/exam_ai_run.ts"); // 진짜 작업과 같은 영역 이름으로 넣는다
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const opts = { sanitizeOps: false, sanitizeResources: false };
async function call(body: J): Promise<J> {
  const res = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  const j = await res.json();
  eq(res.status, 200, JSON.stringify(j));
  return j;
}
const login = async (email: string, name = email) => (await call({ action: "login", credential: await googleToken({ email, name }) })).token as string;
const T: Record<string, string> = {}, S: J = { st: {}, tr: {} };
const A = "weiz", B = "yonsei";
/** 홈의 줄(할 일 do · 현황 see) — 'text | sub 에서 때를 뺀 까닭' */
async function fails(u: string, ws = A, center?: number) {
  const todos = ((await call({ action: "homeData", token: T[u], ws, ...(center ? { center } : {}) })).todos as J[]).filter((t) => t.key === "ai_fail");
  const of = (view: boolean) => todos.find((t) => !!t.view === view) ?? { total: 0, items: [] };
  return { do: of(false), see: of(true), texts: (view = false) => (of(view).items as J[]).map((i) => i.text as string).sort() };
}
let tick = 0;
/** 작업 줄 하나(뒤에 넣을수록 늦은 때) */
async function job(kind: string, target: J, status = "failed", more: J = {}, area = "admission", ws = A): Promise<string> {
  const at = new Date(Date.now() - 3600e3 + ++tick * 1000);
  const [r] = await sql`insert into core.jobs (workspace_id, area, kind, target, status, error, result, created_by, created_at, started_at, heartbeat_at, finished_at)
    values (${ws}, ${area}, ${kind}, ${sql.json(target)}, ${status}, ${status === "failed" ? more.error ?? "가상 AI 가 붐벼 답하지 못했습니다. 잠시 뒤 다시 눌러 주세요." : null}, ${sql.json(more.result ?? {})},
      ${more.by ?? "other@test.kr"}, ${at}, ${at}, ${more.beat ?? at}, ${["done", "failed"].includes(status) ? at : null}) returning id::text as id`;
  return r.id as string;
}
const wipe = () => sql`delete from core.jobs where area = 'admission'`;

Deno.test({ name: "준비: 영역·계정·두 센터 학생·생기부·시험지·온라인 진단", ...opts, fn: async () => {
  await sql`update core.workspace_areas set ready = true where area in ('admission', 'analysis', 'scores_naesin', 'scores_diag', 'students')`;
  T.owner = await login("owner@test.kr", "원장");
  const cen = (await call({ action: "me", token: T.owner })).centers as J[], ca = cen.filter((c) => c.workspace_id === A), cb = cen.find((c) => c.workspace_id === B)!;
  S.c1 = ca[0].id; S.c2 = ca[1].id; S.cb = cb.id;
  const m = (area: string, role: string, cids: number[] | null = null, ws = A) => ({ workspace_id: ws, area, role, center_ids: cids });
  for (const [u, ms] of [["adm", [m("admission", "admin"), m("analysis", "admin")]], ["ed", [m("admission", "editor"), m("analysis", "editor")]], ["vw", [m("admission", "viewer"), m("analysis", "viewer")]],
    ["c1", [m("admission", "admin", [S.c1]), m("analysis", "editor", [S.c1])]], ["none", [m("students", "admin")]], ["bed", [m("scores_diag", "editor", null, B)]], ["bvw", [m("scores_diag", "viewer", null, B)]]] as [string, J[]][]) {
    await login(`${u}@test.kr`, `가상${u}`);
    await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, status: "approved", memberships: ms });
    T[u] = await login(`${u}@test.kr`, `가상${u}`);
  }
  for (const [k, ws, c, track] of [["가", A, S.c1, "sci"], ["나", A, S.c2, "sci"], ["비", B, S.cb, "foreign"]] as [string, string, number, string][]) {
    const [s] = await sql`insert into people.students (workspace_id, name, center_id) values (${ws}, ${`가상실패${k}`}, ${c}) returning id::text as id`;
    const [t] = await sql`insert into people.student_tracks (student_id, track, school_year, status) values (${s.id}, ${track}, 2028, 'active') returning id::int as id`;
    await sql`insert into admission.profiles (track_id) values (${t.id})`;
    S.st[k] = s.id; S.tr[k] = t.id;
    const [f] = await sql`insert into admission.record_files (student_id, stage, storage_path, file_name) values (${s.id}, 'ALL', ${`가상/${k}.pdf`}, '가상.pdf') returning id::int as id`;
    S[`f${k}`] = f.id;
  }
} });

const rec = (k: string, more: J = {}) => ({ student_id: S.st[k], record_file_id: S[`f${k}`], stage: "ALL", diagnose: true, ...more });

Deno.test({ name: "까닭 한 마디: 첫 문장만 · 60자까지 · 빈 까닭", ...opts, fn: () => {
  eq(oneWord("3쪽을 읽지 못했습니다. [다시 하기]를 누르면 그 쪽만 다시 읽습니다."), "3쪽을 읽지 못했습니다");
  eq(oneWord("  "), "까닭이 남지 않았습니다");
  eq(oneWord("가".repeat(80)).length, 60);
} });

Deno.test({ name: "입시: 종류마다 한 줄 · 언제 · 까닭 · 갈 곳, 다시 돌리는 권한으로 할 일/현황 나눔, 권한·센터 밖은 주지 않음", ...opts, fn: async () => {
  await job("record_diag", rec("가"));
  await job("record_parse", rec("나", { diagnose: false }));
  await job("essay_help", { track_id: String(S.tr["가"]), school: "가상과고", label: "가상 동기" }, "failed", { by: "ed@test.kr" });
  await job("iq_record", { track_id: String(S.tr["나"]), basis: "gifted" });
  const [x] = await sql`insert into admission.exemplar_files (workspace_id, outcome, display_name, school_name, storage_path, parse_status) values (${A}, 'sci_final', '', '가상사례중', '가상/ex.pdf', 'done') returning id::int as id`;
  await job("ex_extract", { exemplar_file_id: x.id });
  const all = ["면접 예상질문 생기부(영재학교용) · 가상실패나", "생기부 PDF 읽기 · 가상실패나", "생기부 진단 · 가상실패가", "자소서 AI 의견 받기 · 가상실패가 가상 동기", "합격생 문장 모으기 · 가상사례중"];
  for (const u of ["owner", "adm"]) { const h = await fails(u); eq(h.texts(), all, u); eq(h.see.total, 0, u); }
  const d = ((await fails("adm")).do.items as J[]).find((i) => i.text.startsWith("생기부 진단"))!;
  ok(/^\d\d-\d\d \d\d:\d\d · 가상 AI 가 붐벼 답하지 못했습니다$/.test(d.sub), d.sub);
  eq(d.go, { menu: "admission", screen: "student", params: { student_id: S.st["가"] } });
  // 입력: 자소서 AI·PDF 읽기만 다시 돌릴 수 있음 — 진단·예상질문은 현황(보기만). 합격 사례는 관리 화면이라 주지 않음
  const e = await fails("ed");
  eq(e.texts(), [all[1], all[3]]); eq(e.texts(true), [all[0], all[2]]);
  const v = await fails("vw");
  eq([v.do.total, v.see.total], [0, 4], "열람은 모두 현황");
  // 센터 하나만 맡은 관리: 다른 센터 학생·합격 사례(센터 제한 없는 관리만) 없음. 원장이 그 센터를 고른 때도 같음
  eq((await fails("c1")).texts(), [all[2], all[3]]);
  eq((await fails("owner", A, S.c2)).texts(), [all[0], all[1]]);
  eq((await fails("none")).do.total + (await fails("none")).see.total, 0, "입시 권한 없음");
  // 내가 돌렸어도 지금 센터 밖이면 주지 않음
  await job("record_diag", rec("나"), "failed", { by: "c1@test.kr" });
  ok(!(await fails("c1")).texts().some((t) => t.includes("가상실패나")));
  await wipe();
} });

Deno.test({ name: "다시 돌려 성공하면 사라짐 · 또 실패하면 새 줄 하나 · 앞선 성공은 뒤의 실패를 가리지 않음 · 다른 대상의 성공은 상관없음", ...opts, fn: async () => {
  const n = async () => (await fails("adm")).texts();
  await job("record_diag", rec("가"), "done", { result: { advice: "done" } });
  await job("record_diag", rec("가"));
  eq(await n(), ["생기부 진단 · 가상실패가"], "앞선 성공 뒤의 실패");
  await job("record_parse", rec("가", { diagnose: false }), "done");
  await job("record_diag", rec("나"), "done", { result: { advice: "done" } });
  eq(await n(), ["생기부 진단 · 가상실패가"], "글자 바꾸기·다른 학생의 성공은 진단 실패를 지우지 않음");
  await job("record_diag", rec("가"));
  eq(await n(), ["생기부 진단 · 가상실패가"], "두 번 실패해도 한 줄");
  await job("record_diag", rec("가", { record_file_id: 999999 }), "done", { result: { advice: "done" } });
  eq(await n(), [], "새 파일(같은 반영 학기)로 다시 해서 성공");
  await wipe();
  // 자소서는 문항마다 · 예상질문은 묶음마다
  const es = (label: string, st: string) => job("essay_check", { track_id: String(S.tr["가"]), school: "가상과고", label }, st);
  await es("문항1", "failed"); await es("문항2", "done");
  eq((await n()).length, 1); await es("문항1", "done"); eq(await n(), []);
  const iq = (basis: string, st: string) => job("iq_record", { track_id: String(S.tr["가"]), ...(basis ? { basis } : {}) }, st);
  await iq("", "failed"); await iq("gifted", "done");
  eq(await n(), ["면접 예상질문 생기부(과학고용) · 가상실패가"]); await iq("", "done"); eq(await n(), []);
  await wipe();
} });

Deno.test({ name: "조언만 못 만든 진단 · 끊긴 채 남은 작업도 실패 · 도는 중이면 아님", ...opts, fn: async () => {
  const [d] = await sql`insert into admission.diagnoses (student_id, record_file_id, stage, total) values (${S.st["가"]}, ${S["f가"]}, 'ALL', 200) returning id::text as id`;
  await job("record_diag", rec("가"), "done", { result: { advice: "failed", diagnosis_id: Number(d.id) } });
  eq((await fails("adm")).texts(), ["생기부 조언 · 가상실패가"]);
  await job("record_advice", rec("가", { diagnosis_id: Number(d.id) }), "done", { result: { advice: "done", diagnosis_id: Number(d.id) } });
  eq((await fails("adm")).texts(), []);
  await sql`delete from admission.diagnoses where id = ${d.id}`;
  await wipe();
  const id = await job("iq_ps", { track_id: String(S.tr["가"]) }, "running", { beat: new Date(Date.now() - 20 * 60e3) });
  const h = await fails("adm");
  eq(h.texts(), ["면접 예상질문 자소서 · 가상실패가"]); ok(h.do.items[0].sub.endsWith("중간에 끊겨 멈췄습니다"));
  await sql`update core.jobs set heartbeat_at = now() where id = ${id}`;
  eq((await fails("adm")).do.total, 0, "도는 중");
  await wipe();
} });

Deno.test({ name: "끝낸 등록 · 최종 결과가 정해진 학생 · 보관 학생 · 목록에서 숨긴 학생 · 숨긴 파일 · 입시 관리를 끈 학생은 빠짐", ...opts, fn: async () => {
  await job("record_diag", rec("가")); await job("essay_help", { track_id: String(S.tr["가"]), school: "가상과고", label: "가상 동기" });
  const n = async () => (await fails("adm")).do.total as number, t = S.tr["가"], s = S.st["가"];
  eq(await n(), 2);
  await sql`insert into admission.targets (track_id, school_name) values (${t}, '가상과고')`;
  await sql`update admission.profiles set result_final = '합' where track_id = ${t}`; eq(await n(), 0, "최종 결과");
  await sql`update admission.profiles set result_final = '' where track_id = ${t}`; eq(await n(), 2);
  await sql`update people.student_tracks set status = 'done' where id = ${t}`; eq(await n(), 0, "끝낸 등록");
  await sql`update people.student_tracks set status = 'active' where id = ${t}`;
  await sql`update people.students set status = 'archived' where id = ${s}`; eq(await n(), 0, "보관 학생");
  await sql`update people.students set status = 'active' where id = ${s}`;
  await sql`update admission.profiles set diag_hidden_at = now() where track_id = ${t}`; eq(await n(), 1, "생기부 목록에서 숨김 — 자소서만");
  await sql`update admission.profiles set diag_hidden_at = null, work_manage = false where track_id = ${t}`; eq(await n(), 1, "생기부 진단만 — 생기부만");
  await sql`update admission.profiles set work_manage = true where track_id = ${t}`;
  await sql`update admission.record_files set status = 'archived' where id = ${S["f가"]}`; eq(await n(), 1, "숨긴 파일");
  await sql`update admission.record_files set status = 'active' where id = ${S["f가"]}`;
  await wipe();
} });

Deno.test({ name: "작업공간 B: 자동 채점 실패 · 그 뒤 손으로 채점을 저장하면 사라짐", ...opts, fn: async () => {
  await job("record_fo", rec("비"), "failed", {}, "admission", B);
  eq((await fails("owner", B)).texts(), ["생기부 자동 채점 · 가상실패비"]);
  eq((await fails("owner", A)).do.total, 0, "다른 작업공간에는 없음");
  const [d] = await sql`insert into admission.diagnoses (student_id, record_file_id, stage, total, engine) values (${S.st["비"]}, ${S["f비"]}, 'ALL', 100, 'foreign') returning id`;
  eq((await fails("owner", B)).do.total, 0);
  await sql`delete from admission.diagnoses where id = ${d.id}`; await wipe();
} });

Deno.test({ name: "시험지 분석: 작업 실패 · 쪽만 실패(작업은 done) · 취소하면 빠짐 · 확정 뒤 총평 실패는 문항 입력이 다시 여는 분석(sum_run)과 같음", ...opts, fn: async () => {
  for (const c of [S.c1, S.c2]) await call({ action: "naesinSubjectSave", token: T.owner, ws: A, center_id: c, name: "수학", layout: "basic", sort: 10 });
  const school = async (c: number, name: string) => (await sql`insert into org.schools (workspace_id, center_id, name, level) values (${A}, ${c}, ${name}, '중') returning id::int as id`)[0].id as number;
  const k1 = await school(S.c1, "가상일중"), k2 = await school(S.c2, "가상이중");
  const run = async (sid: number, status: string, jst: string, error = "", plan = ["read:0"]) => {
    const jid = await job("exam_read", {}, jst, { result: { plan } }, EXAM);
    return (await sql`insert into exam_analysis.ai_runs (workspace_id, school_id, school_year, subject, grade, semester, period, picked, status, job_id, error)
      values (${A}, ${sid}, 2026, '수학', 2, 1, '중간', '{}'::jsonb, ${status}, ${jid}, ${error}) returning id::int as id`)[0].id as number;
  };
  const r1 = await run(k1, "analyzing", "failed", "가상 분석이 멈췄습니다. [다시 하기]를 눌러 주세요."), r2 = await run(k2, "reading", "done", "3쪽을 읽지 못했습니다. [다시 하기]를 누르면 그 쪽만 다시 읽습니다.");
  const h = await fails("adm");
  eq(h.texts(), ["문항 분석 · 가상이중 2학년 수학", "문항 분석 · 가상일중 2학년 수학"]);
  const i2 = (h.do.items as J[]).find((i) => i.text.includes("이중"))!;
  ok(/^2026 1학기 중간 · \d\d-\d\d \d\d:\d\d · 3쪽을 읽지 못했습니다$/.test(i2.sub), i2.sub);
  eq(i2.go, { menu: "naesin", screen: "qinput", params: { center_id: S.c2, school_year: 2026, subject: "수학", level: "중", school_id: k2, grade: 2, exam: "1-중간" } });
  eq((await fails("c1")).texts(), ["문항 분석 · 가상일중 2학년 수학"], "센터 밖은 없음");
  eq((await fails("vw")).texts(true).length, 2);
  await sql`update exam_analysis.ai_runs set error = '' where id = ${r2}`; await sql`update exam_analysis.ai_runs set status = 'cancelled' where id = ${r1}`;
  eq((await fails("adm")).do.total, 0, "다시 읽어 성공 · 취소");
  const [p] = await sql`insert into exam_analysis.papers (workspace_id, school_id, school_year, subject, grade, semester, period) values (${A}, ${k1}, 2026, '수학', 2, 1, '중간') returning id::int as id`;
  const jid = await job("exam_analyze", {}, "failed", { result: { plan: ["summary"] } }, EXAM);
  await sql`update exam_analysis.ai_runs set status = 'confirmed', paper_id = ${p.id}, job_id = ${jid} where id = ${r1}`;
  const chk = async () => (await call({ action: "anaAiCheck", token: T.ed, ws: A, school_id: k1, school_year: 2026, subject: "수학", grade: 2, semester: 1, period: "중간" })).sum_run;
  eq((await fails("adm")).texts(), ["문항 분석 총평 · 가상일중 2학년 수학"]); eq(await chk(), { id: r1, cut: false });
  await sql`update exam_analysis.papers set comment = '선생님이 직접 쓴 가상 총평' where id = ${p.id}`;
  eq((await fails("adm")).do.total, 0, "직접 쓴 총평"); eq(await chk(), null);
} });

Deno.test({ name: "온라인 진단: 자동 채점이 실패한 응시 · 입력 권한만 · 점수를 넣으면 사라짐", ...opts, fn: async () => {
  const [x] = await sql`insert into assess.assessments (workspace_id, kind, title, school_year) values (${B}, 'diag', '가상 진단지', 2026) returning id::int as id`;
  const [p] = await sql`insert into bank.papers (workspace_id, name, assessment_id) values (${B}, '가상 진단지', ${x.id}) returning id::int as id`;
  const [sec] = await sql`insert into assess.sections (assessment_id, key, name) values (${x.id}, 'all', '가상 영역') returning id::int as id`;
  const its = await sql`insert into assess.items (assessment_id, section_id, no, max, sort) values (${x.id}, ${sec.id}, '1', 5, 1), (${x.id}, ${sec.id}, '2', 5, 2) returning id::int as id`;
  const [a] = await sql`insert into assess.attempts (assessment_id, kind, taker_name, status, grade_status, submitted_at) values (${x.id}, 'diag', '가상응시', 'submitted', 'ungraded', now()) returning id::int as id`;
  for (const i of its) await sql`insert into assess.item_scores (attempt_id, item_id, answer, ai_failed) values (${a.id}, ${i.id}, '가상 답', true)`;
  const h = await fails("bed", B);
  eq(h.texts(), ["온라인 진단 채점 · 가상응시"]); ok(h.do.items[0].sub.endsWith("2문항을 채점하지 못했습니다"));
  eq(h.do.items[0].go, { menu: "diag", screen: "grading", params: { p: p.id, a: a.id } });
  eq((await fails("bvw", B)).see.total, 0, "채점 관리는 입력 화면 — 열람에는 주지 않음");
  await sql`update assess.item_scores set score = 3, ai_failed = false where attempt_id = ${a.id}`;
  eq((await fails("bed", B)).do.total, 0);
} });

Deno.test({ name: "많음: 60건이면 수는 60 · 줄은 최근 50 · 작업 2,000줄에서도 0.5초 안", ...opts, fn: async () => {
  await sql`insert into core.jobs (workspace_id, area, kind, target, status, created_at, finished_at)
    select ${A}, 'admission', 'essay_help', jsonb_build_object('track_id', ${String(S.tr["가"])}::text, 'school', '가상과고', 'label', '문항' || g), case when g <= 60 then 'failed' else 'done' end, now(), now() from generate_series(1, 2000) g`;
  const t0 = performance.now(), h = await fails("adm"), ms = performance.now() - t0;
  eq([h.do.total, h.do.items.length], [60, 50]);
  ok(ms < 500, `${Math.round(ms)}ms`);
  await wipe();
} });

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); jwks.shutdown(); } });
