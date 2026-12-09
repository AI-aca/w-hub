// 과학고 넣기 크기 시험(12-09): 실제 넣기가 '시간 한도'로 멈춘 일(자소서 이력 2000줄·긴 글). 지어낸 가상 자료로만(실제 학생·글 없음).
//   원인: 입시 작업 SQL 이 줄을 고를 때마다 큰 자료(_in 한 칸, 수십 MB)를 다시 풀었고, 줄마다 도는 하위 조회에서는 줄 수만큼 다시 풀어 크기의 제곱으로 느려졌다.
//   고침: 자료를 한 번만 푼 임시 표 _rows(색인·통계) · 임시 표 통계 · 자료 넣기 뒤 문장 시간 한도(기본 60분, --statement-timeout) · 멈춘 단계 이름.
//   ① 실제의 약 1/3 크기를 30초 한도로 넣기·미리 보기(고치기 전에는 이 크기에서 수십 초 — 한도에 걸림) ② 아주 짧은 한도면 단계 이름과 함께 멈추고 아무것도 넣지 않음
//   ③ --statement-timeout 값 검사. 시험 실행(되돌림)만 하므로 W-HUB 에 남는 것 없음, 옛 표(science)는 끝에 지운다.
// sci_test.ts 가 이 파일을 불러 먼저 돈다.
import { deepStrictEqual, ok, rejects, throws } from "node:assert";
import postgres from "postgres";
import { extract, load, preview, schoolYearsOpt, STATEMENT_TIMEOUT_MIN, timeoutOpt } from "../../tools/migrate/run.ts";
import sciJob from "../../tools/migrate/jobs/sci.ts";
import { questionTitle } from "../../supabase/functions/api/lib/admission_iqparse.ts";

const URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
const sql = postgres(URL, { prepare: false, max: 1, onnotice: () => {} });
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const FUT = new Date().getFullYear() + 1;
const uid = (k: number, n: number) => `00000000-0000-4000-9${String(k).padStart(3, "0")}-${String(n).padStart(12, "0")}`;
const link = (i: number) => "SizeLk" + String(i).padStart(6, "0");
const txt = (n: number, s = "가상 글 ") => s.repeat(Math.ceil(n / s.length)).slice(0, n);
const T = (m: number) => new Date(Date.UTC(2026, 5, 1, 0, m)).toISOString();
const N = 100; // 학생(실제 크기의 약 1/3: 자소서 이력 700줄 3000자 · AI 150줄 4000자 · 예상질문 8줄 × 답 38 · 생기부 15줄 30000자)

async function source() {
  await sql.unsafe(`drop schema if exists science cascade; create schema science;
    create table science.students (id uuid primary key, center_name text, student_name text, school text, target_school text, parent_contact text, student_contact text,
      math_teacher text, science_teacher text, record_link text, record_score_ai text, student_link text, cover_letter_status text, result_1st text, result_2nd text,
      result_final text, student_memo text, result_gifted text, is_reference boolean default false, is_hidden boolean default false, admission_year text,
      ps_teacher_lock boolean default false, ps_teacher_lock_note text, ps_teacher_locked_at timestamptz);
    create table science.personal_statements (id uuid primary key, student_link text, question_no text, content text, version_label text, updated_at timestamptz, writer text);
    create table science.teacher_feedbacks (id uuid primary key, student_link text, question_no text, feedback text, updated_at timestamptz, version_label text);
    create table science.ai_feedback_history (id uuid primary key, student_link text, created_at timestamptz, feedback text, type text);
    create table science.ps_annotations (id uuid primary key, student_link text, version_label text, question_no text, quote text, occurrence integer, color text, memo text,
      created_by text, created_at timestamptz, updated_at timestamptz);
    create table science.interview_practice (id uuid primary key, student_link text, record_questions_json text, statement_questions_json text, created_at timestamptz,
      answers_json text, base_version_ps text, base_version_record text);
    create table science.parsed_records (id uuid primary key, student_link text, parsed_content text, created_at timestamptz);
    create table science.record_basis (id uuid primary key, student_link text, target_school text, total_score text, analysis_report text, score_details_json text, created_at timestamptz);
    create table science.settings (id uuid primary key, setting_key text, setting_value text, updated_at timestamptz);
    create schema if not exists storage;
    create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, metadata jsonb, created_at timestamptz default now());`);
  const ins = async (t: string, rows: Record<string, unknown>[]) => { for (let i = 0; i < rows.length; i += 100) await sql`insert into ${sql(t)} ${sql(rows.slice(i, i + 100))}`; };
  const many = <R>(n: number, f: (i: number) => R) => Array.from({ length: n }, (_, i) => f(i));
  await ins("science.students", many(N, (i) => ({ id: uid(1, i), student_link: link(i), student_name: "가상크기" + i, school: "가상중", center_name: "송도",
    admission_year: String(FUT), target_school: "인천과학고", math_teacher: i % 3 ? "가상수쌤" : "", science_teacher: "", result_1st: i % 5 ? "합" : "", result_2nd: "",
    result_final: "", cover_letter_status: "작성중", student_memo: i % 2 ? "가상 메모" : "", result_gifted: i % 7 ? "대기" : "합", record_score_ai: "" })));
  await ins("science.personal_statements", many(700, (i) => ({ id: uid(2, i), student_link: link(i % N), question_no: String(1 + (i % 3)), version_label: "인천과학고",
    content: txt(3000), updated_at: T(i), writer: "학생" })));
  await ins("science.teacher_feedbacks", many(50, (i) => ({ id: uid(3, i), student_link: link(i % N), question_no: "1", version_label: "인천과학고", feedback: txt(2000), updated_at: T(i) })));
  await ins("science.ai_feedback_history", many(150, (i) => ({ id: uid(4, i), student_link: link(i % N), type: `문항[인천과학고|${1 + (i % 3)}]_도움받기`, feedback: txt(4000), created_at: T(i) })));
  await ins("science.ps_annotations", many(60, (i) => ({ id: uid(5, i), student_link: link(i % N), version_label: "인천과학고", question_no: "1", quote: "가상 글", occurrence: i,
    color: "red", memo: "가상 첨삭", created_by: "선생님", created_at: T(i), updated_at: T(i) })));
  const Q = many(38, (k) => ({ qNum: String(k + 1), mainCategory: "가상 대분류", subCategory: "", subTitle: "가상 소제목 " + k, mainQuestion: "가상 질문", intention: "", tailQuestions: [] }));
  await ins("science.interview_practice", many(8, (i) => ({ id: uid(6, i), student_link: link(i), statement_questions_json: JSON.stringify(Q), record_questions_json: "",
    base_version_ps: "자소서 최신버전", base_version_record: null, answers_json: JSON.stringify(Object.fromEntries(Q.map((q) => [questionTitle(q), txt(800, "가상 답 ")]))), created_at: T(i) })));
  await ins("science.parsed_records", many(15, (i) => ({ id: uid(7, i), student_link: link(i), parsed_content: txt(30000), created_at: T(i) })));
  await ins("science.record_basis", many(15, (i) => ({ id: uid(8, i), student_link: link(i), target_school: "인천과학고", total_score: "300", analysis_report: txt(5000),
    score_details_json: '{"가상": 1}', created_at: T(i) })));
}

Deno.test({ name: "과학고 넣기 크기(12-09): 큰 자료도 시간 한도 안에 · 멈추면 단계 이름 · 아무것도 넣지 않음", sanitizeResources: false, sanitizeOps: false, fn: async (t) => {
  const runs0 = (await sql`select count(*)::int n from core.migration_runs`)[0].n;
  const opts = { school_years: schoolYearsOpt(String(FUT)), gifted: "column", same_center: "link", fill_school: true };
  try {
    await source();
    const data = await extract(sciJob, URL);
    eq([data.check.student, data.check.ps, data.check.iq], [N, 700, 8]);

    await t.step("약 1/3 크기를 문장마다 30초 한도로: 미리 보기·시험 실행(넣고 대조한 뒤 되돌림) 통과", async () => {
      const p = await preview(sciJob, URL, data, opts, undefined, 0.5) as Record<string, unknown>;
      ok(p);
      const t0 = performance.now();
      const r = await load(sciJob, URL, data, { apply: false, runBy: "test", opts, timeoutMin: 0.5 }) as { report: { catchup: { total: Record<string, number> } } };
      console.log(`  시험 실행 ${Math.round(performance.now() - t0)}ms`);
      ok((r.report.catchup.total.add ?? 0) > 2000, JSON.stringify(r.report.catchup.total));
    });

    await t.step("아주 짧은 한도면 단계 이름과 함께 멈추고 아무것도 넣지 않음", async () => {
      await rejects(load(sciJob, URL, data, { apply: true, runBy: "test", opts, timeoutMin: 0.02 / 60 }),
        (e: Error) => /^\[단계: [^\]]+\] 시간 한도\(/.test(e.message) && (e as Error & { code?: string }).code === "57014");
      eq((await sql`select count(*)::int n from people.students where name like '가상크기%'`)[0].n, 0);
      eq((await sql`select count(*)::int n from core.migration_runs`)[0].n, runs0);
    });

    await t.step("--statement-timeout 값: 기본 60분 · 1~240 정수만", () => {
      eq([timeoutOpt([]), timeoutOpt(["--statement-timeout=90"]), STATEMENT_TIMEOUT_MIN], [60, 90, 60]);
      for (const v of ["0", "241", "1.5", "abc", ""]) throws(() => timeoutOpt([`--statement-timeout=${v}`]), /1~240/);
    });
  } finally {
    await sql.unsafe(`drop schema if exists science cascade`);
    await sql.end();
  }
} });
