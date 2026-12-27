// 6-1 구조 시험: migration 0015(admission 표 묶음 + ai.prompts)의 표·칸·제약·권한이 기대와 같은지, 기존 표를 바꾸지 않았는지,
// 입시 영역을 켜지 않았는지, 다시 실행해도 자료가 그대로인지. 서버 동작은 부르지 않는다(이번 조각에 서버 동작 없음).
// 로컬 Postgres :5433(db_reset 후). 시험 DB 주소는 SUPABASE_DB_URL 로 바꿀 수 있다. 자료는 모두 지어낸 가상 자료.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok, rejects } from "node:assert";
import postgres from "postgres";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });
const opts = { sanitizeOps: false, sanitizeResources: false };
const MIG = new URL("../../supabase/migrations/0015_admission.sql", import.meta.url);
const MIG16 = new URL("../../supabase/migrations/0016_admission_hide.sql", import.meta.url);
const MIG17 = new URL("../../supabase/migrations/0017_admission_gifted.sql", import.meta.url);
const MIG18 = new URL("../../supabase/migrations/0018_migrate_row_state.sql", import.meta.url);
const MIG26 = new URL("../../supabase/migrations/0026_admission_gifted_essay_status.sql", import.meta.url);

/** 기대하는 표와 칸(이 목록과 DB 가 한 칸이라도 다르면 실패) */
const TABLES: Record<string, string[]> = {
  "admission.profiles": ["track_id", "is_reference", "math_teacher", "science_teacher", "teacher_name", "result_1st", "result_2nd", "result_final", "gifted_school", "gifted_1st", "gifted_2nd", "gifted_final", "essay_status",
    "student_memo", "essay_teacher_lock", "essay_lock_note", "essay_locked_at", "ver", "created_at", "created_by", "updated_at", "updated_by", "class_group", "work_manage", "gifted_essay_status", "diag_hidden_at"], // gifted_essay_status = 0026(영재학교 자소서 상태) · diag_hidden_at = 0030(생기부 목록에서만 숨김, 항목 116)
  "admission.targets": ["id", "track_id", "school_name", "sort", "created_at", "created_by"],
  "admission.record_files": ["id", "student_id", "stage", "storage_bucket", "storage_path", "file_name", "file_size", "sha256", "parsed_text", "parsed_at", "owner_check", "owner_why", "owner_read", "owner_by", "owner_at", "src_name", "via_bulk",
    "status", "legacy_key", "uploaded_by", "uploaded_at"],
  "admission.diagnoses": ["id", "student_id", "record_file_id", "engine", "stage", "total", "gate_status", "missing_terms", "extracted_json", "scores_json", "advice_json",
    "report_md", "model", "job_id", "legacy_key", "created_by", "created_by_role", "created_at", "status", "tb_string", "alert"],
  "admission.essay_schools": ["id", "workspace_id", "school_name", "school_year", "include_spaces", "sort", "ver", "updated_at", "updated_by"],
  "admission.essay_questions": ["id", "school_id", "label", "content", "limit_chars", "sort"],
  "admission.essay_question_details": ["id", "question_id", "title", "limit_chars", "sort"],
  "admission.essays": ["id", "track_id", "school_name", "question_label", "content", "writer", "saved_by", "saved_at", "legacy_key"],
  "admission.essay_feedback": ["id", "track_id", "school_name", "question_label", "feedback", "ver", "updated_at", "updated_by"],
  "admission.ai_results": ["id", "track_id", "kind", "school_name", "question_label", "body", "model", "legacy_key", "created_by", "created_at"],
  "admission.annotations": ["id", "track_id", "school_name", "question_label", "quote", "occurrence", "color", "memo", "created_by_role", "created_by", "created_at",
    "updated_at", "legacy_key"],
  // 0025(항목 116 (나)): basis = 생기부 기반 예상질문의 기준('' 과학고용·하나뿐인 묶음 / 'gifted' 영재학교용) — 묶음·답·답 첨삭 모두
  "admission.interviews": ["id", "track_id", "kind", "questions_json", "base_version", "model", "created_by", "created_at", "basis"],
  "admission.interview_answers": ["id", "track_id", "kind", "question_title", "answer", "updated_at", "basis"],
  // 0043(항목 170): 다시 만들기 · 초기화로 바뀌기 전 예상질문 묶음 한 벌(남기는 기록 — 서버 역할은 읽기 · 넣기만)
  "admission.interview_history": ["id", "track_id", "kind", "basis", "questions_json", "base_version", "model", "created_by", "created_at", "answered", "why",
    "replaced_by", "replaced_at"],
  // 6-14(0022): 예상질문 학생 답 첨삭(색·메모). 자소서 첨삭 표와 따로(질문 제목 열쇠가 40자를 넘고 종류 칸이 있어야 함)
  "admission.interview_annotations": ["id", "workspace_id", "track_id", "kind", "question_title", "quote", "occurrence", "color", "memo", "ver", "created_by", "updated_by",
    "created_at", "updated_at", "legacy_key", "basis"],
  "admission.exemplar_files": ["id", "workspace_id", "outcome", "display_name", "school_name", "storage_bucket", "storage_path", "file_size", "sha256", "parsed_text",
    "parse_status", "status", "legacy_key", "created_by", "created_at", "source", "track_id", "record_file_id"], // 0039 자동 사례(항목 169)
  "admission.exemplars": ["id", "workspace_id", "file_id", "category", "kind", "outcome", "content", "ver", "legacy_key", "created_by", "created_at", "updated_at"],
  "admission.materials": ["id", "workspace_id", "kind", "school_name", "file_name", "storage_bucket", "storage_path", "file_size", "status", "legacy_key", "created_by", "created_at"],
  // 7-A-1(0023): 외고 공통과제·공통면접질문·모의면접 일정 7개(칸 자세한 시험은 admission_foreign_calc_test.ts)
  "admission.assignments": ["id", "workspace_id", "school_year", "label", "content", "sort", "ver", "created_by", "updated_by", "created_at", "updated_at", "legacy_key"],
  "admission.assignment_answers": ["id", "track_id", "label", "answer", "ver", "updated_by", "updated_at", "legacy_key"],
  "admission.common_interview_questions": ["id", "workspace_id", "school_year", "school_name", "sort_order", "question", "created_by", "created_at", "legacy_key"],
  "admission.common_interview_flags": ["id", "workspace_id", "school_year", "school_name", "exclude_common", "ver", "updated_by", "updated_at"],
  "admission.mock_interview_days": ["id", "workspace_id", "school_year", "day_date", "category", "start_time", "end_time", "slot_minutes", "breaks", "interviewers", "ver",
    "created_by", "updated_by", "created_at", "updated_at", "legacy_key", "kind"], // kind = 0041(영재학교·과학고 탭, 항목 170)
  "admission.mock_interview_slots": ["id", "workspace_id", "day_id", "slot_time", "interviewer", "student_id", "round", "ver", "created_by", "updated_by", "created_at",
    "updated_at", "legacy_key"],
  "admission.mock_interview_schools": ["id", "workspace_id", "school_year", "school_name", "actual_date", "ver", "updated_by", "updated_at"],
  "ai.prompts": ["id", "workspace_id", "area", "key", "version", "content", "note", "created_by", "created_at"],
};
/** 같은 정보를 두 곳에 두지 않는다(카드 '중복 정리'): 입시 표에 있으면 안 되는 칸 */
const FORBIDDEN = ["admission_year", "school_year_dup", "student_name", "name", "center_id", "center_name", "student_phone", "parent_phone", "student_contact",
  "parent_contact", "hidden", "is_hidden", "gemini_key", "api_key", "password"];

Deno.test({ name: "표·칸: admission 24개(0022 답 첨삭·0023 외고 7개 포함) + ai.prompts, 칸 이름이 기대와 같고 중복 정보 칸이 없음", ...opts, fn: async () => {
  const rows = await sql`select table_schema || '.' || table_name as t, array_agg(column_name::text order by column_name) as cols
                         from information_schema.columns where table_schema in ('admission', 'ai') group by 1 order by 1`;
  eq(rows.map((r) => r.t), Object.keys(TABLES).sort());
  for (const r of rows) {
    eq(r.cols, [...TABLES[r.t]].sort(), r.t);
    for (const f of FORBIDDEN) ok(!r.cols.includes(f), `${r.t} 에 ${f} 칸이 있음`);
  }
  // 학년도는 student_tracks 하나에만 있다(입시 표는 track_id 로 잇는다). essay_schools.school_year 는 문항 세트의 학년도(학생 정보 아님)
  const yr = await sql`select table_name from information_schema.columns where table_schema = 'admission' and column_name like '%year%' order by 1`;
  // 0023 의 학년도 칸은 모두 작업공간 설정 묶음(과제·공통질문·모의면접)의 학년도. 학생 답(assignment_answers)은 등록 줄로 잇고 학년도 칸이 없다
  eq(yr.map((r) => r.table_name), ["assignments", "common_interview_flags", "common_interview_questions", "essay_schools", "mock_interview_days", "mock_interview_schools"]);
}});

Deno.test({ name: "이미 있는 것에 잇기: 외래 키(생기부는 학생, 자소서 쪽은 등록 줄 · 작업공간·작업 장치, 센터 없음)", ...opts, fn: async () => {
  const fk = await sql`select tc.table_schema || '.' || tc.table_name as t, kcu.column_name as col, ccu.table_schema || '.' || ccu.table_name as ref, rc.delete_rule as del
                       from information_schema.table_constraints tc
                       join information_schema.key_column_usage kcu on kcu.constraint_name = tc.constraint_name and kcu.table_schema = tc.table_schema
                       join information_schema.constraint_column_usage ccu on ccu.constraint_name = tc.constraint_name
                       join information_schema.referential_constraints rc on rc.constraint_name = tc.constraint_name and rc.constraint_schema = tc.table_schema
                       where tc.constraint_type = 'FOREIGN KEY' and tc.table_schema in ('admission', 'ai') order by 1, 2`;
  // 0023 두 칸 짝 외래 키는 같은 (표, 칸) 줄이 여럿이라 DB 순서가 정해지지 않는다 → 양쪽을 같은 방식으로 정렬해 비교
  const got = fk.map((r) => `${r.t}.${r.col} → ${r.ref} (${r.del})`).sort();
  // 학생·등록 줄을 가리키는 것은 모두 RESTRICT(입시 자료가 말없이 같이 지워지지 않게, 총괄 결정 12-07). 입시 표 안쪽 설정은 CASCADE 그대로
  // 학생에 붙는 것 = 생기부 파일·진단(학생의 생기부 자체). 그 해 등록 줄에 붙는 것 = 입시 칸·지원학교·자소서·피드백·AI 결과·첨삭·예상질문(총괄 결정 12-07)
  eq(got, [
    "admission.ai_results.track_id → people.student_tracks (RESTRICT)",
    "admission.annotations.track_id → people.student_tracks (RESTRICT)",
    "admission.assignment_answers.track_id → people.student_tracks (RESTRICT)",
    "admission.assignments.workspace_id → core.workspaces (NO ACTION)",
    "admission.common_interview_flags.workspace_id → core.workspaces (NO ACTION)",
    "admission.common_interview_questions.workspace_id → core.workspaces (NO ACTION)",
    "admission.diagnoses.job_id → core.jobs (SET NULL)",
    "admission.diagnoses.record_file_id → admission.record_files (SET NULL)",
    "admission.diagnoses.student_id → people.students (RESTRICT)",
    "admission.essay_feedback.track_id → people.student_tracks (RESTRICT)",
    "admission.essay_question_details.question_id → admission.essay_questions (CASCADE)",
    "admission.essay_questions.school_id → admission.essay_schools (CASCADE)",
    "admission.essay_schools.workspace_id → core.workspaces (NO ACTION)",
    "admission.essays.track_id → people.student_tracks (RESTRICT)",
    "admission.exemplar_files.record_file_id → admission.record_files (SET NULL)", // 0039 자동 사례가 가리키는 학생 생기부(항목 169)
    "admission.exemplar_files.track_id → people.student_tracks (RESTRICT)", // 0039 자동 사례의 원천 트랙(자동 사례가 있으면 등록 줄을 지울 수 없음)
    "admission.exemplar_files.workspace_id → core.workspaces (NO ACTION)",
    "admission.exemplars.file_id → admission.exemplar_files (SET NULL)",
    "admission.exemplars.workspace_id → core.workspaces (NO ACTION)",
    "admission.interview_annotations.track_id → people.student_tracks (RESTRICT)",
    "admission.interview_annotations.workspace_id → core.workspaces (NO ACTION)",
    "admission.interview_answers.track_id → people.student_tracks (RESTRICT)",
    "admission.interview_history.track_id → people.student_tracks (RESTRICT)", // 0043
    "admission.interviews.track_id → people.student_tracks (RESTRICT)",
    "admission.materials.workspace_id → core.workspaces (NO ACTION)",
    "admission.mock_interview_days.workspace_id → core.workspaces (NO ACTION)",
    "admission.mock_interview_schools.workspace_id → core.workspaces (NO ACTION)",
    // 칸 → 날짜는 (day_id, workspace_id) 두 칸 짝 외래 키라 information_schema 가 칸마다 두 줄씩 낸다
    "admission.mock_interview_slots.day_id → admission.mock_interview_days (CASCADE)",
    "admission.mock_interview_slots.day_id → admission.mock_interview_days (CASCADE)",
    "admission.mock_interview_slots.student_id → people.students (RESTRICT)",
    "admission.mock_interview_slots.workspace_id → admission.mock_interview_days (CASCADE)",
    "admission.mock_interview_slots.workspace_id → admission.mock_interview_days (CASCADE)",
    "admission.mock_interview_slots.workspace_id → core.workspaces (NO ACTION)",
    "admission.profiles.track_id → people.student_tracks (RESTRICT)",
    "admission.record_files.student_id → people.students (RESTRICT)",
    "admission.targets.track_id → people.student_tracks (RESTRICT)",
    "ai.prompts.workspace_id → core.workspaces (NO ACTION)",
  ].sort());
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
  eq(t.length, 26); // 0015~0022 의 18 + 0023 외고 7 + 0043 지난 예상질문 1
  // 0043 지난 예상질문(interview_history)은 남기는 기록이라 whub_app 에 읽기 · 넣기만(고치기 · 지우기 없음) — 아래에서 따로 본다
  const LOG = "admission.interview_history";
  for (const r of t) eq([r.t, r.rls, r.anon, r.auth, r.app, r.pol], [r.t, true, false, false, r.t !== LOG, ["whub_app_all:whub_app"]]);
  const [lg] = await sql`select has_table_privilege('whub_app', ${LOG}::regclass, 'select') as sel, has_table_privilege('whub_app', ${LOG}::regclass, 'insert') as ins,
                               has_table_privilege('whub_app', ${LOG}::regclass, 'update') as upd, has_table_privilege('whub_app', ${LOG}::regclass, 'delete') as del`;
  eq([lg.sel, lg.ins, lg.upd, lg.del], [true, true, false, false], "지난 예상질문: whub_app 읽기 · 넣기만");
  const sch = await sql`select s, has_schema_privilege('anon', s, 'usage') as anon, has_schema_privilege('authenticated', s, 'usage') as auth,
                               has_schema_privilege('whub_app', s, 'usage') as app from unnest(array['admission', 'ai']) s`;
  for (const r of sch) eq([r.s, r.anon, r.auth, r.app], [r.s, false, false, true]);
  const seq = await sql`select c.relname, has_sequence_privilege('anon', c.oid, 'usage,select,update') as anon,
                               has_sequence_privilege('authenticated', c.oid, 'usage,select,update') as auth, has_sequence_privilege('whub_app', c.oid, 'usage') as app
                        from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'S' and n.nspname in ('admission', 'ai')`;
  ok(seq.length >= 15);
  for (const r of seq) eq([r.relname, r.anon, r.auth, r.app], [r.relname, false, false, true]);
}});

Deno.test({ name: "0018 따라잡기 지문 표 core.migration_rows: RLS 켜짐·정책 whub_app_all 하나·공개 키 권한 0·whub_app 읽기·쓰기 · 다시 실행해도 그대로(검수 #73 9번)", ...opts, fn: async () => {
  const perm = async () => (await sql`select c.relrowsecurity as rls,
      has_table_privilege('anon', c.oid, 'select,insert,update,delete,truncate,references,trigger') as anon,
      has_table_privilege('authenticated', c.oid, 'select,insert,update,delete,truncate,references,trigger') as auth,
      has_table_privilege('whub_app', c.oid, 'select') and has_table_privilege('whub_app', c.oid, 'insert')
        and has_table_privilege('whub_app', c.oid, 'update') and has_table_privilege('whub_app', c.oid, 'delete') as app,
      (select array_agg(policyname::text || ':' || array_to_string(roles, ',')) from pg_policies p where p.schemaname = 'core' and p.tablename = 'migration_rows') as pol,
      (select array_agg(attname::text order by attnum) from pg_attribute where attrelid = c.oid and attnum > 0 and not attisdropped) as cols
    from pg_class c where c.oid = 'core.migration_rows'::regclass`)[0];
  const want = { rls: true, anon: false, auth: false, app: true, pol: ["whub_app_all:whub_app"], cols: ["job", "key", "fp", "wid", "updated_at"] };
  eq({ ...await perm() }, want);
  await sql.unsafe(await Deno.readTextFile(MIG18)).simple();
  eq({ ...await perm() }, want, "다시 실행해도 그대로");
}});

const S: Record<string, string> = {};
let TR = 0, TR2 = 0;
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
  const [e] = await sql`insert into admission.essays (track_id, school_name, question_label, content, writer) values (${TR}, '가상과학고', '1', '가상 글', '학생') returning id`;
  await rejects(sql`update admission.essays set content = '바꿈' where id = ${e.id}`, /고칠 수 없습니다/, "이력은 고치지 않음(D-8)");
  await rejects(sql`insert into admission.essays (track_id, question_label, writer) values (${TR}, '1', '관리자')`, /check/);
  await rejects(sql`insert into admission.annotations (track_id, question_label, quote, color) values (${TR}, '1', '가', 'yellow')`, /check/);
  // 0022 답 첨삭: 색 3가지·종류 2가지·몇 번째 0 이상·ver 1 이상·질문 제목 1~1000자·메모 2000자
  for (const [col, v] of [['color', 'yellow'], ['kind', 'x'], ['occurrence', -1], ['ver', 0], ['question_title', ''], ['memo', '가'.repeat(2001)]] as [string, unknown][]) {
    const row = { workspace_id: 'weiz', track_id: TR, kind: 'ps', question_title: '가상 질문', quote: '가', color: 'red', [col]: v };
    await rejects(sql`insert into admission.interview_annotations ${sql(row)}`, /check/, `답 첨삭 ${col}`);
  }
  await sql`insert into admission.interview_annotations (workspace_id, track_id, kind, question_title, quote, color) values ('weiz', ${TR}, 'record', ${'📝 '.padEnd(900, '가')}, '가', 'blue')`;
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

Deno.test({ name: "등록 줄 단위: 한 학생이 두 학년도에 등록돼도 자소서·피드백·예상질문·답이 해마다 따로, 유일 키는 등록 줄 기준", ...opts, fn: async () => {
  const [tr2] = await sql`insert into people.student_tracks (student_id, track, school_year) values (${S.a}, 'sci', 2027) returning id`;
  TR2 = tr2.id;
  await sql`insert into admission.profiles (track_id) values (${TR2})`;
  await sql`insert into admission.essays (track_id, school_name, question_label, content, writer) values (${TR2}, '가상과학고', '1', '가상 지난해 글', '학생')`;
  // 피드백 = 등록 줄·학교·문항: 같은 학교·문항이라도 학년도가 다르면 따로, 같은 등록 줄에서는 한 줄
  await sql`insert into admission.essay_feedback (track_id, school_name, question_label, feedback) values (${TR}, '가상과학고', '1', '가상 의견'), (${TR2}, '가상과학고', '1', '가상 지난 의견')`;
  await rejects(sql`insert into admission.essay_feedback (track_id, school_name, question_label) values (${TR}, '가상과학고', '1')`, /duplicate|unique/);
  // 예상질문 = 등록 줄·종류, 답 = 등록 줄·종류·질문 제목
  await sql`insert into admission.interviews (track_id, kind) values (${TR}, 'ps'), (${TR2}, 'ps'), (${TR}, 'record')`;
  await rejects(sql`insert into admission.interviews (track_id, kind) values (${TR}, 'ps')`, /duplicate|unique/);
  await sql`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${TR}, 'ps', '가상 질문', '가'), (${TR2}, 'ps', '가상 질문', '나')`;
  await rejects(sql`insert into admission.interview_answers (track_id, kind, question_title) values (${TR}, 'ps', '가상 질문')`, /duplicate|unique/);
  // 0025(항목 116 (나)): 생기부 기반은 기준마다 한 묶음(영재학교용 'gifted' 와 과학고용 '' 이 같이 있음) · 같은 기준 둘은 막힘 · 모르는 기준은 막힘
  //   0026(PR #151): 두 학교 학생의 자소서 기반도 영재학교용 'gifted' 묶음을 따로 가짐(전에는 막힘)
  await sql`insert into admission.interviews (track_id, kind, basis) values (${TR}, 'record', 'gifted')`;
  await rejects(sql`insert into admission.interviews (track_id, kind, basis) values (${TR}, 'record', 'gifted')`, /duplicate|unique/);
  await sql`insert into admission.interviews (track_id, kind, basis) values (${TR2}, 'ps', 'gifted')`;
  await rejects(sql`insert into admission.interviews (track_id, kind, basis) values (${TR2}, 'ps', 'gifted')`, /duplicate|unique/);
  await rejects(sql`insert into admission.interviews (track_id, kind, basis) values (${TR2}, 'record', 'sci')`, /check/);
  await sql`insert into admission.interview_answers (track_id, kind, basis, question_title, answer) values (${TR}, 'record', 'gifted', '가상 질문', '가'), (${TR}, 'record', '', '가상 질문', '나')`;
  await rejects(sql`insert into admission.interview_answers (track_id, kind, basis, question_title) values (${TR}, 'record', 'gifted', '가상 질문')`, /duplicate|unique/);
  await rejects(sql`insert into admission.interview_annotations (workspace_id, track_id, kind, basis, question_title, quote, color) values ('weiz', ${TR}, 'ps', 'sci', '가상 질문', '가', 'red')`, /check/);
  await sql`insert into admission.ai_results (track_id, kind, question_label, body) values (${TR}, 'help', '1', '가상 도움'), (${TR2}, 'help', '1', '가상 도움')`;
  await sql`insert into admission.annotations (track_id, question_label, quote, color) values (${TR2}, '1', '가상', 'red')`;
  // 자소서 상태 계산 재료(그 해 것만): 등록 줄로 고르면 다른 학년도 글이 섞이지 않는다
  const mine = await sql`select content from admission.essays where track_id = ${TR} order by saved_at, id`;
  eq(mine.map((r) => r.content), ["가상 글"]);
  await rejects(sql`insert into admission.essays (track_id, question_label) values (${-1}, '1')`, /foreign key/, "없는 등록 줄");
}});

Deno.test({ name: "생기부 파일: 파일 위치 없이 변환 글자만 있어도 됨, 파일도 글자도 없으면 막음 · 진단은 학생에 붙음", ...opts, fn: async () => {
  await sql`insert into admission.record_files (student_id, stage, storage_path) values (${S.a}, 'C', 'gasang/a.pdf')`;
  await sql`insert into admission.record_files (student_id, stage, parsed_text) values (${S.a}, 'ALL', '가상 변환 글'), (${S.a}, 'B', '가상 변환 글 2')`;
  await rejects(sql`insert into admission.record_files (student_id, stage) values (${S.a}, 'A')`, /record_files_file_or_text/, "파일도 글자도 없음");
  await rejects(sql`insert into admission.record_files (student_id, stage, storage_path, parsed_text) values (${S.a}, 'A', '', '가')`, /check/, "빈 글자 위치는 안 됨(없으면 null)");
  await rejects(sql`insert into admission.record_files (student_id, stage, storage_path) values (${S.a}, 'A', 'gasang/a.pdf')`, /duplicate|unique/, "같은 파일 위치 두 번");
  const [rf] = await sql`select id from admission.record_files where student_id = ${S.a} and storage_path is null order by id limit 1`;
  await sql`insert into admission.diagnoses (student_id, record_file_id, stage) values (${S.a}, ${rf.id}, 'ALL')`;
}});

Deno.test({ name: "0016 진단 숨김 칸(품질 고치기 1차): 칸 추가 한 문장뿐 · 기본 active · active/archived 만 · 다시 실행해도 그대로", ...opts, fn: async () => {
  const body = (await Deno.readTextFile(MIG16)).split(/\r?\n/).filter((l) => l.trim() && !l.trimStart().startsWith("--"));
  eq(body.length, 1, "문장 하나");
  ok(/^alter table admission\.diagnoses add column if not exists status text not null default 'active'/.test(body[0]), "칸 추가만");
  const [d] = await sql`insert into admission.diagnoses (student_id, stage) values (${S.a}, 'B') returning id, status`;
  eq(d.status, "active", "새 줄은 active");
  eq((await sql`select count(*)::int as n from admission.diagnoses where status <> 'active'`)[0].n, 0, "지금 있는 줄도 active");
  await rejects(sql`update admission.diagnoses set status = 'deleted' where id = ${d.id}`, /check/);
  await sql`update admission.diagnoses set status = 'archived' where id = ${d.id}`;
  await sql.unsafe(await Deno.readTextFile(MIG16)).simple();
  eq((await sql`select status from admission.diagnoses where id = ${d.id}`)[0].status, "archived", "다시 실행해도 그대로");
  await sql`delete from admission.diagnoses where id = ${d.id}`;
}});

Deno.test({ name: "0017 영재학교 지원 칸 4개: 칸 추가 한 문장뿐 · 기본 빈 값 · 과학고 칸과 같은 값 묶음 · 다시 실행해도 그대로", ...opts, fn: async () => {
  const body = (await Deno.readTextFile(MIG17)).split(/\r?\n/).filter((l) => l.trim() && !l.trimStart().startsWith("--")).join(" ").replace(/\s+/g, " ").trim();
  eq(body.split(";").filter((s) => s.trim()).length, 1, "문장 하나");
  ok(/^alter table admission\.profiles add column if not exists gifted_school /.test(body), "등록 줄 입시 칸에 추가");
  eq([...body.matchAll(/add column if not exists (\w+) text not null default ''/g)].map((m) => m[1]), ["gifted_school", "gifted_1st", "gifted_2nd", "gifted_final"], "칸 추가만 4개");
  ok(!/\b(drop|delete|update|insert|rename)\b/i.test(body), "지우기·바꾸기 없음");
  const cons = async (c: string) => (await sql`select pg_get_constraintdef(o.oid) as d from pg_constraint o where o.conrelid = 'admission.profiles'::regclass
    and o.contype = 'c' and pg_get_constraintdef(o.oid) like ${"%(" + c + " %"}`)[0].d.replace(c, "X");
  for (const [g, r] of [["gifted_1st", "result_1st"], ["gifted_2nd", "result_2nd"], ["gifted_final", "result_final"]]) eq(await cons(g), await cons(r), `${g} 값 묶음이 ${r} 와 같음`);
  const g0 = (await sql`select gifted_school, gifted_1st, gifted_2nd, gifted_final from admission.profiles where track_id = ${TR}`)[0];
  eq([g0.gifted_school, g0.gifted_1st, g0.gifted_2nd, g0.gifted_final], ["", "", "", ""], "지금 있는 줄은 빈 값");
  await rejects(sql`update admission.profiles set gifted_final = '합격' where track_id = ${TR}`, /check/);
  await rejects(sql`update admission.profiles set gifted_school = ${"가".repeat(61)} where track_id = ${TR}`, /check/);
  await sql`update admission.profiles set gifted_final = '합', gifted_school = '가상영재학교' where track_id = ${TR}`;
  await sql.unsafe(await Deno.readTextFile(MIG17)).simple();
  const g1 = (await sql`select gifted_school, gifted_final from admission.profiles where track_id = ${TR}`)[0];
  eq([g1.gifted_school, g1.gifted_final], ["가상영재학교", "합"], "다시 실행해도 그대로");
  await sql`update admission.profiles set gifted_final = '', gifted_school = '' where track_id = ${TR}`;
}});

Deno.test({ name: "0026 영재학교 자소서 상태 칸: 더하기만 · 처음 값 = 글을 쓴 학교에 지금 상태 · 과학고 칸은 그대로 · 다시 실행해도 그대로(채우기는 한 번만)", ...opts, fn: async () => {
  const src = await Deno.readTextFile(MIG26), body = src.split(/\r?\n/).filter((l) => !l.trimStart().startsWith("--")).join(" ");
  ok(!/\b(delete|insert|rename|truncate)\b/i.test(body) && !/\bdrop\s+(table|column|schema|index)\b/i.test(body), "지우기·이름 바꾸기 없음");
  eq([...body.matchAll(/\bdrop\s+(\w+)/gi)].map((m) => m[1]), ["constraint"], "지우는 것은 넓혀 다시 넣는 예상질문 기준 검사 하나뿐");
  eq([...body.matchAll(/\bupdate\s+([\w.]+)/gi)].map((m) => m[1]), ["admission.profiles"], "채우는 곳은 입시 칸 하나");
  ok(/set gifted_essay_status = p\.essay_status\s/.test(body), "영재학교 칸만 채움(과학고 칸은 바꾸지 않음)");
  const ROLLBACK = new Error("시험 되돌림");
  // 칸이 없던 때를 시험 안에서만 만든다(트랜잭션을 되돌리므로 시험 DB 도 그대로)
  await sql.begin(async (tx) => {
    const mk = async (name: string, target: string | null, gifted: string, st: string, essays: [string, string][]) => {
      const [s] = await tx`insert into people.students (workspace_id, name, school_name) values ('weiz', ${name}, '가상중') returning id`;
      const [t] = await tx`insert into people.student_tracks (student_id, track, school_year) values (${s.id}, 'sci', 2029) returning id`;
      await tx`insert into admission.profiles (track_id, gifted_school, essay_status) values (${t.id}, ${gifted}, ${st})`;
      if (target) await tx`insert into admission.targets (track_id, school_name) values (${t.id}, ${target})`;
      for (const [sch, c] of essays) await tx`insert into admission.essays (track_id, school_name, question_label, content, writer) values (${t.id}, ${sch}, '1', ${c}, '학생')`;
      return t.id as number;
    };
    const sciOnly = await mk("가상26갑", "가상26과고", "가상26영재", "최종제출", [["가상26과고", "가상 과학고 글"]]);
    const giftOnly = await mk("가상26을", null, "가상26영재", "작성중", [["가상26영재", "가상 영재 글"]]);
    const both = await mk("가상26병", "가상26과고", " 가상26영재 ", "최종제출", [["가상26과고", "가상 과학고 글"], ["가상26영재", "가상 영재 글"]]);
    const blankGift = await mk("가상26정", "가상26과고", "가상26영재", "작성중", [["가상26영재", " [상세분할]\n "]]);
    const sameName = await mk("가상26무", "가상26같은", "가상26같은", "최종제출", [["가상26같은", "가상 글"]]);
    const before = await mk("가상26기", null, "가상26영재", "작성전", []);
    await tx`alter table admission.profiles drop column gifted_essay_status`;
    await tx.unsafe(src);
    const st = async (id: number) => ({ ...(await tx`select essay_status as sci, gifted_essay_status as gift from admission.profiles where track_id = ${id}`)[0] });
    eq(await st(sciOnly), { sci: "최종제출", gift: "작성전" }, "영재학교 글이 없으면 작성전(과학고 칸은 그대로)");
    eq(await st(giftOnly), { sci: "작성중", gift: "작성중" }, "영재학교만 지원: 지금 상태를 영재학교 칸에");
    eq(await st(both), { sci: "최종제출", gift: "최종제출" }, "둘 다 쓴 학생은 둘 다 그대로(지금까지 함께 잠겼음)");
    eq(await st(blankGift), { sci: "작성중", gift: "작성전" }, "빈 글(표지·띄어쓰기만)은 쓴 것으로 치지 않음");
    eq(await st(sameName), { sci: "최종제출", gift: "작성전" }, "두 칸 이름이 같으면 한 학교(과학고 칸만)");
    eq(await st(before), { sci: "작성전", gift: "작성전" });
    await rejects(tx.savepoint((sp) => sp`update admission.profiles set gifted_essay_status = '제출' where track_id = ${giftOnly}`), /check/);
    // 다시 실행: 칸이 이미 있으면 아무것도 하지 않음(쓰다가 바뀐 값을 처음 값으로 되돌리지 않음)
    await tx`update admission.profiles set gifted_essay_status = '작성전' where track_id = ${giftOnly}`;
    await tx.unsafe(src);
    eq((await st(giftOnly)).gift, "작성전", "다시 실행해도 그대로");
    // 예상질문 기준 검사 넓히기: 0025 모양(영재학교용은 생기부 기반만)으로 되돌린 뒤 실행 → 자소서 기반 영재학교용도 받음 · 모르는 기준은 그대로 거절 · 두 번 실행해도 같음
    const TABS = ["interviews", "interview_answers", "interview_annotations"];
    // 0025 모양 검사를 다시 걸 수 있게 이 트랜잭션 안에서만 자소서 기반 영재학교용 줄을 비운다(되돌림)
    for (const t of TABS) await tx.unsafe(`delete from admission.${t} where kind = 'ps' and basis = 'gifted'`);
    for (const t of TABS) {
      await tx.unsafe(`alter table admission.${t} drop constraint ${t}_basis_check`);
      await tx.unsafe(`alter table admission.${t} add constraint ${t}_basis_check check (basis in ('', 'gifted') and (basis = '' or kind = 'record'))`);
    }
    await rejects(tx.savepoint((sp) => sp`insert into admission.interviews (track_id, kind, basis, questions_json) values (${both}, 'ps', 'gifted', '[]'::jsonb)`), /check/, "0025 모양: 자소서 기반 영재학교용 거절");
    await tx.unsafe(src);
    const defs = async () => (await tx`select conname, pg_get_constraintdef(oid) as d from pg_constraint where conname = any(${TABS.map((t) => `${t}_basis_check`)}::text[]) order by 1`).map((r) => `${r.conname}:${r.d}`);
    const d1 = await defs();
    eq(d1.length, 3);
    ok(d1.every((x) => !x.includes("kind")), d1.join(" | "));
    await tx`insert into admission.interviews (track_id, kind, basis, questions_json) values (${both}, 'ps', 'gifted', '[]'::jsonb)`;
    await rejects(tx.savepoint((sp) => sp`insert into admission.interviews (track_id, kind, basis, questions_json) values (${sciOnly}, 'ps', 'sci', '[]'::jsonb)`), /check/, "모르는 기준은 거절");
    await tx.unsafe(src);
    eq(await defs(), d1, "두 번 실행해도 같음");
    throw ROLLBACK;
  }).catch((e) => { if (e !== ROLLBACK) throw e; });
  eq((await sql`select count(*)::int as n from people.students where name like '가상26%'`)[0].n, 0, "시험 줄은 되돌림");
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

/** 학생·등록 줄에 붙는 입시 표마다 '자식 한 줄만 있는' 경우를 만들 SQL(가상 자료) */
const TRACK_CHILD: Record<string, string> = {
  profiles: "(track_id) values ($1)",
  targets: "(track_id, school_name) values ($1, '가상과학고')",
  essays: "(track_id, question_label, content) values ($1, '1', '가상 글')",
  essay_feedback: "(track_id, question_label, feedback) values ($1, '1', '가상 의견')",
  ai_results: "(track_id, kind, question_label, body) values ($1, 'help', '1', '가상 도움')",
  annotations: "(track_id, question_label, quote, color) values ($1, '1', '가상', 'red')",
  interviews: "(track_id, kind) values ($1, 'ps')",
  interview_answers: "(track_id, kind, question_title, answer) values ($1, 'ps', '가상 질문', '가')",
  interview_annotations: "(workspace_id, track_id, kind, question_title, quote, color) values ('weiz', $1, 'ps', '가상 질문', '가', 'red')", // 0022
  assignment_answers: "(track_id, label, answer) values ($1, '과제1', '가상 답')", // 0023
  interview_history: "(track_id, kind, created_at, why) values ($1, 'ps', now(), 'redo')", // 0043
};
const STUDENT_CHILD: Record<string, string> = {
  record_files: "(student_id, stage, parsed_text) values ($1, 'ALL', '가상 변환 글')",
  diagnoses: "(student_id, stage) values ($1, 'ALL')",
};

Deno.test({ name: "지우기 막음: 입시 자료가 있는 등록 줄·학생은 지울 수 없고(on delete restrict) 자료는 그대로 남음, 자료를 먼저 옮기거나 지운 뒤에만 지워짐", ...opts, fn: async () => {
  const [st] = await sql`insert into people.students (workspace_id, name, school_name) values ('weiz', '가상지우기', '가상중') returning id`;
  const sid = st.id as string;
  // 등록 줄에 붙는 표 9개(0022 답 첨삭 포함): 그 표에만 한 줄 있어도 등록 줄·학생을 지울 수 없다
  for (const [t, values] of Object.entries(TRACK_CHILD)) {
    const [tr] = await sql`insert into people.student_tracks (student_id, track, school_year) values (${sid}, 'sci', 2030) returning id`;
    await sql.unsafe(`insert into admission.${t} ${values}`, [tr.id]);
    await rejects(sql`delete from people.student_tracks where id = ${tr.id}`, /foreign key/, `${t} 자료가 있는 등록 줄을 지움`);
    await rejects(sql`delete from people.students where id = ${sid}`, /foreign key/, `${t} 자료가 있는 학생을 지움`);
    eq((await sql.unsafe(`select count(*)::int as n from admission.${t} where track_id = $1`, [tr.id]))[0].n, 1, `${t} 자료가 남아 있어야 함`);
    // 학년도를 고칠 때는 지우지 않고 바꾼다(자료는 그 줄에 그대로 붙어 있음)
    await sql`update people.student_tracks set school_year = 2031 where id = ${tr.id}`;
    eq((await sql.unsafe(`select count(*)::int as n from admission.${t} where track_id = $1`, [tr.id]))[0].n, 1);
    await sql.unsafe(`delete from admission.${t} where track_id = $1`, [tr.id]);
    await sql`delete from people.student_tracks where id = ${tr.id}`;
  }
  // 학생에 붙는 표 2개(생기부 파일·진단)
  for (const [t, values] of Object.entries(STUDENT_CHILD)) {
    await sql.unsafe(`insert into admission.${t} ${values}`, [sid]);
    await rejects(sql`delete from people.students where id = ${sid}`, /foreign key/, `${t} 자료가 있는 학생을 지움`);
    eq((await sql.unsafe(`select count(*)::int as n from admission.${t} where student_id = $1`, [sid]))[0].n, 1, `${t} 자료가 남아 있어야 함`);
    await sql.unsafe(`delete from admission.${t} where student_id = $1`, [sid]);
  }
  await sql`delete from people.students where id = ${sid}`; // 입시 자료가 없으면 지워진다
  // 외래 키 규칙도 직접 확인: 학생·등록 줄을 가리키는 것은 모두 RESTRICT
  const rules = await sql`select tc.table_name as t, rc.delete_rule as del from information_schema.table_constraints tc
                          join information_schema.referential_constraints rc on rc.constraint_name = tc.constraint_name and rc.constraint_schema = tc.table_schema
                          join information_schema.constraint_column_usage ccu on ccu.constraint_name = tc.constraint_name
                          where tc.table_schema = 'admission' and tc.constraint_type = 'FOREIGN KEY' and ccu.table_schema = 'people' order by 1`;
  // 0023 모의면접 칸(학생에 붙음)은 날짜 줄이 먼저 있어야 해서 위 반복에 넣지 않고 admission_foreign_calc_test.ts 가 지우기 막음을 본다
  //   0039 자동 합격 사례(exemplar_files.track_id, 항목 169)도 같은 규칙 — 손으로 올린 사례는 트랙이 없어 위 반복에 넣지 않고 admission_exauto_test.ts 가 본다
  eq(rules.map((r) => r.t), [...Object.keys(TRACK_CHILD), ...Object.keys(STUDENT_CHILD), "mock_interview_slots", "exemplar_files"].sort());
  for (const r of rules) eq([r.t, r.del], [r.t, "RESTRICT"]);
}});

Deno.test({ name: "다시 실행: 0015 를 한 번 더 돌려도 자료·칸·제약이 그대로, 등록 줄은 자료가 있으면 지워지지 않음", ...opts, fn: async () => {
  const count = async () => (await sql`select (select count(*) from admission.profiles)::int as p, (select count(*) from admission.essays)::int as e,
                                              (select count(*) from admission.essay_feedback)::int as f, (select count(*) from admission.interviews)::int as i,
                                              (select count(*) from admission.record_files)::int as r, (select count(*) from admission.diagnoses)::int as d,
                                              (select count(*) from admission.essay_schools)::int as s, (select count(*) from ai.prompts)::int as ai`)[0];
  const before = await count();
  ok(before.e > 0 && before.f > 0 && before.i > 0 && before.r > 0 && before.d > 0, "앞 시험이 넣은 자료가 있어야 다시 실행을 확인할 수 있음");
  const shape = async () => (await sql`select array_agg(x order by x) as a from (
      select conrelid::regclass::text || ' ' || conname || ' ' || pg_get_constraintdef(oid) as x from pg_constraint where connamespace in ('admission'::regnamespace, 'ai'::regnamespace)
      union all select indexdef from pg_indexes where schemaname in ('admission', 'ai')
      union all select tgrelid::regclass::text || ' ' || tgname from pg_trigger where not tgisinternal and tgrelid::regclass::text like 'admission.%') s`)[0].a;
  const shapeBefore = await shape();
  await sql.unsafe(await Deno.readTextFile(MIG)).simple();
  eq(await count(), before);
  eq(await shape(), shapeBefore, "제약·색인·트리거도 그대로");
  await rejects(sql`delete from people.student_tracks where id = ${TR}`, /foreign key/, "자료가 있는 등록 줄은 지워지지 않음");
  eq(await count(), before, "지우기가 막힌 뒤에도 자료 그대로");
  // 시험 자료 정리: 자식 자료를 먼저 지운 뒤 등록 줄·학생(restrict 라 순서가 필요)
  for (const t of ["interview_annotations", "interview_answers", "interviews", "annotations", "ai_results", "essay_feedback", "essays", "targets", "profiles"]) {
    await sql.unsafe(`delete from admission.${t} where track_id in ($1, $2)`, [TR, TR2]);
  }
  await sql`delete from admission.diagnoses where student_id = ${S.a}`;
  await sql`delete from admission.record_files where student_id = ${S.a}`;
  await sql`delete from people.student_tracks where id in (${TR}, ${TR2})`;
  await sql`delete from people.students where id = ${S.a}`;
  await sql`delete from admission.essay_schools`;
  await sql`delete from ai.prompts`;
  await sql.end();
}});
