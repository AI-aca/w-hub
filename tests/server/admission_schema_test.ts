// 6-1 구조 시험: migration 0015(admission 표 묶음 + ai.prompts)의 표·칸·제약·권한이 기대와 같은지, 기존 표를 바꾸지 않았는지,
// 입시 영역을 켜지 않았는지, 다시 실행해도 자료가 그대로인지. 서버 동작은 부르지 않는다(이번 조각에 서버 동작 없음).
// 로컬 Postgres :5433(db_reset 후). 시험 DB 주소는 SUPABASE_DB_URL 로 바꿀 수 있다. 자료는 모두 지어낸 가상 자료.
import { deepStrictEqual, ok, rejects } from "node:assert";
import postgres from "postgres";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });
const opts = { sanitizeOps: false, sanitizeResources: false };
const MIG = new URL("../../supabase/migrations/0015_admission.sql", import.meta.url);

/** 기대하는 표와 칸(이 목록과 DB 가 한 칸이라도 다르면 실패) */
const TABLES: Record<string, string[]> = {
  "admission.profiles": ["track_id", "is_reference", "math_teacher", "science_teacher", "teacher_name", "result_1st", "result_2nd", "result_final", "essay_status",
    "student_memo", "essay_teacher_lock", "essay_lock_note", "essay_locked_at", "ver", "created_at", "created_by", "updated_at", "updated_by"],
  "admission.targets": ["id", "track_id", "school_name", "sort", "created_at", "created_by"],
  "admission.record_files": ["id", "student_id", "stage", "storage_bucket", "storage_path", "file_name", "file_size", "sha256", "parsed_text", "parsed_at", "via_bulk",
    "status", "legacy_key", "uploaded_by", "uploaded_at"],
  "admission.diagnoses": ["id", "student_id", "record_file_id", "engine", "stage", "total", "gate_status", "missing_terms", "extracted_json", "scores_json", "advice_json",
    "report_md", "model", "job_id", "legacy_key", "created_by", "created_by_role", "created_at"],
  "admission.essay_schools": ["id", "workspace_id", "school_name", "school_year", "include_spaces", "sort", "ver", "updated_at", "updated_by"],
  "admission.essay_questions": ["id", "school_id", "label", "content", "limit_chars", "sort"],
  "admission.essay_question_details": ["id", "question_id", "title", "limit_chars", "sort"],
  "admission.essays": ["id", "student_id", "school_name", "question_label", "content", "writer", "saved_by", "saved_at", "legacy_key"],
  "admission.essay_feedback": ["id", "student_id", "school_name", "question_label", "feedback", "ver", "updated_at", "updated_by"],
  "admission.ai_results": ["id", "student_id", "kind", "school_name", "question_label", "body", "model", "legacy_key", "created_by", "created_at"],
  "admission.annotations": ["id", "student_id", "school_name", "question_label", "quote", "occurrence", "color", "memo", "created_by_role", "created_by", "created_at",
    "updated_at", "legacy_key"],
  "admission.interviews": ["id", "student_id", "kind", "questions_json", "base_version", "model", "created_by", "created_at"],
  "admission.interview_answers": ["id", "student_id", "kind", "question_title", "answer", "updated_at"],
  "admission.exemplar_files": ["id", "workspace_id", "outcome", "display_name", "school_name", "storage_bucket", "storage_path", "file_size", "sha256", "parsed_text",
    "parse_status", "status", "legacy_key", "created_by", "created_at"],
  "admission.exemplars": ["id", "workspace_id", "file_id", "category", "kind", "outcome", "content", "ver", "legacy_key", "created_by", "created_at", "updated_at"],
  "admission.materials": ["id", "workspace_id", "kind", "school_name", "file_name", "storage_bucket", "storage_path", "file_size", "status", "legacy_key", "created_by", "created_at"],
  "ai.prompts": ["id", "workspace_id", "area", "key", "version", "content", "note", "created_by", "created_at"],
};
/** 같은 정보를 두 곳에 두지 않는다(카드 '중복 정리'): 입시 표에 있으면 안 되는 칸 */
const FORBIDDEN = ["admission_year", "school_year_dup", "student_name", "name", "center_id", "center_name", "student_phone", "parent_phone", "student_contact",
  "parent_contact", "hidden", "is_hidden", "gemini_key", "api_key", "password"];

Deno.test({ name: "표·칸: admission 16개 + ai.prompts, 칸 이름이 기대와 같고 중복 정보 칸이 없음", ...opts, fn: async () => {
  const rows = await sql`select table_schema || '.' || table_name as t, array_agg(column_name::text order by column_name) as cols
                         from information_schema.columns where table_schema in ('admission', 'ai') group by 1 order by 1`;
  eq(rows.map((r) => r.t), Object.keys(TABLES).sort());
  for (const r of rows) {
    eq(r.cols, [...TABLES[r.t]].sort(), r.t);
    for (const f of FORBIDDEN) ok(!r.cols.includes(f), `${r.t} 에 ${f} 칸이 있음`);
  }
  // 학년도는 student_tracks 하나에만 있다(입시 표는 track_id 로 잇는다). essay_schools.school_year 는 문항 세트의 학년도(학생 정보 아님)
  const yr = await sql`select table_name from information_schema.columns where table_schema = 'admission' and column_name like '%year%' order by 1`;
  eq(yr.map((r) => r.table_name), ["essay_schools"]);
}});

Deno.test({ name: "이미 있는 것에 잇기: 외래 키(학생·등록·작업공간·작업 장치·센터 없음)", ...opts, fn: async () => {
  const fk = await sql`select tc.table_schema || '.' || tc.table_name as t, kcu.column_name as col, ccu.table_schema || '.' || ccu.table_name as ref, rc.delete_rule as del
                       from information_schema.table_constraints tc
                       join information_schema.key_column_usage kcu on kcu.constraint_name = tc.constraint_name and kcu.table_schema = tc.table_schema
                       join information_schema.constraint_column_usage ccu on ccu.constraint_name = tc.constraint_name
                       join information_schema.referential_constraints rc on rc.constraint_name = tc.constraint_name and rc.constraint_schema = tc.table_schema
                       where tc.constraint_type = 'FOREIGN KEY' and tc.table_schema in ('admission', 'ai') order by 1, 2`;
  const got = fk.map((r) => `${r.t}.${r.col} → ${r.ref} (${r.del})`);
  eq(got, [
    "admission.ai_results.student_id → people.students (CASCADE)",
    "admission.annotations.student_id → people.students (CASCADE)",
    "admission.diagnoses.job_id → core.jobs (SET NULL)",
    "admission.diagnoses.record_file_id → admission.record_files (SET NULL)",
    "admission.diagnoses.student_id → people.students (CASCADE)",
    "admission.essay_feedback.student_id → people.students (CASCADE)",
    "admission.essay_question_details.question_id → admission.essay_questions (CASCADE)",
    "admission.essay_questions.school_id → admission.essay_schools (CASCADE)",
    "admission.essay_schools.workspace_id → core.workspaces (NO ACTION)",
    "admission.essays.student_id → people.students (CASCADE)",
    "admission.exemplar_files.workspace_id → core.workspaces (NO ACTION)",
    "admission.exemplars.file_id → admission.exemplar_files (SET NULL)",
    "admission.exemplars.workspace_id → core.workspaces (NO ACTION)",
    "admission.interview_answers.student_id → people.students (CASCADE)",
    "admission.interviews.student_id → people.students (CASCADE)",
    "admission.materials.workspace_id → core.workspaces (NO ACTION)",
    "admission.profiles.track_id → people.student_tracks (CASCADE)",
    "admission.record_files.student_id → people.students (CASCADE)",
    "admission.targets.track_id → people.student_tracks (CASCADE)",
    "ai.prompts.workspace_id → core.workspaces (NO ACTION)",
  ]);
}});

Deno.test({ name: "권한: 모든 새 표 RLS 켜짐·정책 whub_app_all 하나, 공개 키(anon·authenticated) 권한 0, whub_app 읽기·쓰기", ...opts, fn: async () => {
  const t = await sql`select n.nspname || '.' || c.relname as t, c.relrowsecurity as rls,
                        has_table_privilege('anon', c.oid, 'select,insert,update,delete,truncate,references,trigger') as anon,
                        has_table_privilege('authenticated', c.oid, 'select,insert,update,delete,truncate,references,trigger') as auth,
                        has_table_privilege('whub_app', c.oid, 'select') and has_table_privilege('whub_app', c.oid, 'insert')
                          and has_table_privilege('whub_app', c.oid, 'update') and has_table_privilege('whub_app', c.oid, 'delete') as app,
                        (select array_agg(policyname::text || ':' || array_to_string(roles, ',')) from pg_policies p where p.schemaname = n.nspname and p.tablename = c.relname) as pol
                      from pg_class c join pg_namespace n on n.oid = c.relnamespace
                      where c.relkind = 'r' and n.nspname in ('admission', 'ai') order by 1`;
  eq(t.length, 17);
  for (const r of t) eq([r.t, r.rls, r.anon, r.auth, r.app, r.pol], [r.t, true, false, false, true, ["whub_app_all:whub_app"]]);
  const sch = await sql`select s, has_schema_privilege('anon', s, 'usage') as anon, has_schema_privilege('authenticated', s, 'usage') as auth,
                               has_schema_privilege('whub_app', s, 'usage') as app from unnest(array['admission', 'ai']) s`;
  for (const r of sch) eq([r.s, r.anon, r.auth, r.app], [r.s, false, false, true]);
  const seq = await sql`select c.relname, has_sequence_privilege('anon', c.oid, 'usage,select,update') as anon,
                               has_sequence_privilege('authenticated', c.oid, 'usage,select,update') as auth, has_sequence_privilege('whub_app', c.oid, 'usage') as app
                        from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'S' and n.nspname in ('admission', 'ai')`;
  ok(seq.length >= 15);
  for (const r of seq) eq([r.relname, r.anon, r.auth, r.app], [r.relname, false, false, true]);
}});

const S: Record<string, string> = {};
let TR = 0;
Deno.test({ name: "제약: 선생님 잠금 3칸·합불·자소서 상태·이력 고치기 막음·한 등록 한 줄·문항 세트 학년도 빈 값", ...opts, fn: async () => {
  const [st] = await sql`insert into people.students (workspace_id, name, school_name) values ('weiz', '가상입시', '가상중') returning id`;
  S.a = st.id;
  const [tr] = await sql`insert into people.student_tracks (student_id, track, school_year) values (${S.a}, 'sci', 2028) returning id`;
  TR = tr.id;
  const [p] = await sql`insert into admission.profiles (track_id) values (${TR}) returning *`;
  eq([p.essay_status, p.result_1st, p.essay_teacher_lock, p.essay_lock_note, p.essay_locked_at], ["작성전", "", false, "", null]);
  await sql`update admission.profiles set essay_teacher_lock = true, essay_lock_note = ${"가".repeat(300)}, essay_locked_at = now() where track_id = ${TR}`;
  await rejects(sql`update admission.profiles set essay_lock_note = ${"가".repeat(301)} where track_id = ${TR}`, /check/, "잠금 메모 300자 넘음");
  await rejects(sql`update admission.profiles set result_1st = '합격' where track_id = ${TR}`, /check/);
  await rejects(sql`update admission.profiles set essay_status = '제출' where track_id = ${TR}`, /check/);
  await rejects(sql`insert into admission.profiles (track_id) values (${TR})`, /duplicate|unique/, "등록 한 줄에 입시 칸 한 줄");
  await sql`insert into admission.targets (track_id, school_name) values (${TR}, '가상과학고')`;
  await rejects(sql`insert into admission.targets (track_id, school_name) values (${TR}, '가상과학고')`, /duplicate|unique/);
  const [e] = await sql`insert into admission.essays (student_id, school_name, question_label, content, writer) values (${S.a}, '가상과학고', '1', '가상 글', '학생') returning id`;
  await rejects(sql`update admission.essays set content = '바꿈' where id = ${e.id}`, /고칠 수 없습니다/, "이력은 고치지 않음(D-8)");
  await rejects(sql`insert into admission.essays (student_id, question_label, writer) values (${S.a}, '1', '관리자')`, /check/);
  await rejects(sql`insert into admission.annotations (student_id, question_label, quote, color) values (${S.a}, '1', '가', 'yellow')`, /check/);
  await rejects(sql`insert into admission.diagnoses (student_id, stage, engine) values (${S.a}, 'D', 'record')`, /check/);
  await rejects(sql`insert into admission.record_files (student_id, stage, storage_path, sha256) values (${S.a}, 'A', 'x.pdf', 'abc')`, /check/);
  const [sc] = await sql`insert into admission.essay_schools (workspace_id, school_name) values ('weiz', '가상과학고') returning id`;
  await rejects(sql`insert into admission.essay_schools (workspace_id, school_name) values ('weiz', '가상과학고')`, /duplicate|unique/, "기본 세트(학년도 빈 값)는 학교마다 하나");
  await sql`insert into admission.essay_schools (workspace_id, school_name, school_year) values ('weiz', '가상과학고', 2028), ('yonsei', '가상과학고', null)`;
  const [q] = await sql`insert into admission.essay_questions (school_id, label, limit_chars) values (${sc.id}, '1', 500) returning id`;
  await sql`insert into admission.essay_question_details (question_id, title, limit_chars) values (${q.id}, '가상 세부', 200)`;
  await sql`insert into ai.prompts (workspace_id, area, key, version, content) values ('weiz', 'admission', 'advice', 1, '가상 지시문')`;
  await rejects(sql`insert into ai.prompts (workspace_id, area, key, version, content) values ('weiz', 'admission', 'advice', 1, '다른 글')`, /duplicate|unique/);
  await rejects(sql`insert into admission.exemplars (workspace_id, category, kind, content) values ('weiz', 'Bad-Cat', 'text', '가')`, /check/);
}});

Deno.test({ name: "기존 것을 바꾸지 않음: 0015 는 admission·ai 밖을 고치지 않고, 입시 영역을 켜지 않음", ...opts, fn: async () => {
  const src = await Deno.readTextFile(MIG);
  const body = src.split("\n").filter((l) => !l.trimStart().startsWith("--")).join("\n");
  for (const m of body.matchAll(/\b(alter table|create table if not exists|drop table|create index if not exists \w+ on|insert into|update|delete from|truncate)\s+([a-z_]+)\./gi)) {
    ok(["admission", "ai"].includes(m[2]), `0015 가 ${m[2]} 스키마를 건드림: ${m[0]}`);
  }
  ok(!/workspace_areas/.test(body), "0015 가 영역 켜기 값을 건드림");
  ok(!/\bdrop\s+(table|column|schema)\b/i.test(body), "0015 에 지우기가 있음");
  const a = await sql`select workspace_id, ready from core.workspace_areas where area = 'admission' order by 1`;
  eq(a.map((r) => [r.workspace_id, r.ready]), [["weiz", false], ["yonsei", false]]);
}});

Deno.test({ name: "다시 실행: 0015 를 한 번 더 돌려도 자료·칸이 그대로, 등록을 지우면 입시 칸도 같이 지워짐", ...opts, fn: async () => {
  const count = async () => (await sql`select (select count(*) from admission.profiles)::int as p, (select count(*) from admission.essays)::int as e,
                                              (select count(*) from admission.essay_schools)::int as s, (select count(*) from ai.prompts)::int as ai`)[0];
  const before = await count();
  await sql.unsafe(await Deno.readTextFile(MIG)).simple();
  eq(await count(), before);
  await sql`delete from people.student_tracks where id = ${TR}`;
  eq((await sql`select count(*)::int as n from admission.profiles where track_id = ${TR}`)[0].n, 0);
  eq((await sql`select count(*)::int as n from admission.essays where student_id = ${S.a}`)[0].n, 1, "자소서 이력은 학생에 붙어 남음");
  await sql`delete from people.students where id = ${S.a}`;
  await sql`delete from admission.essay_schools`;
  await sql`delete from ai.prompts`;
  await sql.end();
}});
