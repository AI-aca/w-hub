// 옮겨 오기 시험: 옛 외고·국제고(옛 DB(과학고·외고) public) → W-HUB 입시 작업공간 B(7-C). 로컬 Postgres(db_reset 후, 기본 :5433 — SUPABASE_DB_URL 로 바꿈).
// 옛 표 17개 모양(문서 p7c 2절)을 지어낸 가상 자료로 흉내 낸다(실제 학생·학교·글 없음). 옛 표는 시험 DB 의 public 스키마에 잠깐 만들고 끝에 지운다.
// 센터 이름은 적지 않고 시험 DB 의 작업공간 B 센터를 읽어 쓴다(공개 저장소).
//   17개 표 전체 옮기기 · 9자 옛 링크 · 채점 160점 다시 계산(total·tb_string·alert) · 고아 줄 건너뛰기 · 문자 문구 작업공간 A 키 그대로 · 두 번 넣기(줄 수 그대로) ·
//   따라잡기(새 줄만 넣고 사람이 고친 줄은 덮지 않음) · 전수 대조 차이 0 · 되돌리기 뒤 다른 학생·작업공간 A 자료 그대로 ·
//   입학요강 파일 줄(7-C-2, 옛 입학요강 목록에 보이던 것만) · 저장소 파일 복사(record_files_copy --job=ysie, 가짜 저장소 — 미리 보기·복사·크기·sha256·두 번째 건너뜀·다른 파일 감지·작업공간 A 파일 그대로)
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok, rejects } from "node:assert";
import { essaySchoolStep, purgeStep } from "./purge_kit.ts";
import postgres from "postgres";
import { centerAliasOpt, decideOpt, extract, load, preview, schoolYearsOpt, undo } from "../../tools/migrate/run.ts";
import { loadOver } from "./conflict_kit.ts";
import job, { BY, REF, SMS_KEY_B } from "../../tools/migrate/jobs/ysie.ts";
import { assignmentsOf, asgAnswersOf, basisOf, matOf, YSIE_LINK_RE } from "../../tools/migrate/jobs/ysie_derive.ts";
import { compareYsie } from "../../tools/migrate/ysie_compare.ts";
import { copyFiles, FILE_JOBS, oldIdOf, pairsOf, sha256Bytes, undoFiles, unlinkedOf } from "../../tools/migrate/record_files_copy.ts";
import { FAKE_KEY, serveStorage } from "../server/fake_storage.ts";

const URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
const sql = postgres(URL, { prepare: false, max: 1, onnotice: () => {} });
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
// deno-lint-ignore no-explicit-any
type J = any;
const NY = new Date().getFullYear(), FUT = NY + 1, OUT = NY - 2;
const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const S = { a: U(101), b: U(102), dupA: U(103), dupB: U(104), short: U(105), out: U(106), keep: U(107) };
const LINK = { a: "AbcDefGhi", b: "k3m9q2w8x7", short: "abc12", out: "outoutout12", keep: "keepkeep123" };
const NAMES = ["가상외고가", "가상외고나", "가상외고동명", "가상외고짧은", "가상외고범위밖", "가상외고기존", "가상 자소서", "가상 답"];
const T = (min: number) => new Date(Date.UTC(2026, 10, 20, 1, min, 0, 123)).toISOString().replace("Z", "456+00:00");
const DET_A = { englishGrades: { "2-1": "A", "2-2": "B", "3-1": "A", "3-2": "A" }, koreanGrades: { "3-2": "A", "3-1": "B" }, socialGrades: { "3-2": "A" },
  attendance: { unexcusedAbsences: 1, unexcusedLates: 2, unexcusedEarlyLeaves: 1, unexcusedResults: 0 } };
const DET_B = { englishGrades: { "2-1": "A", "2-2": "A", "3-1": "A", "3-2": "A" } };
const ALL3 = { "2-1": "A", "2-2": "A", "3-1": "A" };
const DET_FULL = { englishGrades: ALL3, koreanGrades: ALL3, socialGrades: ALL3 };
/** 원본 backend_logic.js 651줄 경고 글이 든 옛 보고서(가상) */
const OLD_WARN_REPORT = "# 가상 보고서 셋\n\n> 🚨 **[주의] 생기부에 성적이 누락된 학기가 감지되어 대체 알고리즘(<표2> 기준)에 따라 점수를 산출하였습니다.**\n";
const Q = [{ qNum: "1", mainCategory: "가상 대분류", subCategory: "가상 중분류", subTitle: "가상 소제목", mainQuestion: "가상 질문", intention: "", tailQuestions: [] }];
const one = async (q: string) => (await sql.unsafe(q))[0];
/** 옛 입학요강 파일 이름: 한글이 남으면 ENC_(base64url), 아니면 영문 줄임(가상 학교 줄임 haneul_fl 은 W-HUB 가 모름 → 영문이 남음) */
const ENC_B = "ENC_" + btoa(String.fromCharCode(...new TextEncoder().encode(`별빛국제고 입학요강 ${FUT}.pdf`))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") + ".pdf";
const LATIN = `haneul_fl_admission_${FUT}.pdf`;
const MAT_BUCKETS = "bucket_id in ('student_records', 'school_materials')";
/** 이 작업이 넣은 줄 수(표마다) */
const counts = () => one(`select (select count(*) from admission.essays where legacy_key like 'ysie.%')::int e, (select count(*) from people.students where created_by = '${BY}')::int s,
  (select count(*) from people.student_aliases where source = 'ysie')::int a, (select count(*) from people.student_tracks where created_by = '${BY}')::int t,
  (select count(*) from admission.profiles where created_by = '${BY}')::int p, (select count(*) from admission.targets where created_by = '${BY}')::int tg,
  (select count(*) from admission.essay_feedback where updated_by = '${BY}')::int fb, (select count(*) from admission.ai_results where legacy_key like 'ysie.%')::int ai,
  (select count(*) from admission.annotations where legacy_key like 'ysie.%')::int ann, (select count(*) from admission.interview_annotations where legacy_key like 'ysie.%')::int iv,
  (select count(*) from admission.interviews where created_by = '${BY}')::int iq, (select count(*) from admission.record_files where legacy_key like 'ysie.%')::int f,
  (select count(*) from admission.diagnoses where legacy_key like 'ysie.%')::int d, (select count(*) from admission.essay_schools where updated_by = '${BY}')::int sc,
  (select count(*) from ai.prompts where created_by = '${BY}')::int pr, (select count(*) from people.student_access where created_by = '${BY}')::int ac,
  (select count(*) from admission.assignments where legacy_key like 'ysie.%')::int asg, (select count(*) from admission.assignment_answers where legacy_key like 'ysie.%')::int asga,
  (select count(*) from admission.common_interview_questions where legacy_key like 'ysie.%')::int ciq, (select count(*) from admission.common_interview_flags where updated_by = '${BY}')::int cif,
  (select count(*) from admission.mock_interview_days where legacy_key like 'ysie.%')::int mid, (select count(*) from admission.mock_interview_slots where legacy_key like 'ysie.%')::int mis,
  (select count(*) from admission.mock_interview_schools where updated_by = '${BY}')::int mss, (select count(*) from core.settings where key = '${SMS_KEY_B}')::int sms,
  (select count(*) from admission.materials where legacy_key like 'ysie.%')::int m`);

const DROP = `drop table if exists public.students, public.personal_statements, public.teacher_feedbacks, public.ai_feedback_history, public.ps_annotations, public.interview_practice,
  public.iv_annotations, public.parsed_records, public.record_basis, public.settings, public.common_assignments_answers, public.interview_common_questions,
  public.interview_common_question_schools, public.mock_interview_days, public.mock_interview_slots, public.mock_interview_schools, public.school_questions, public.app_secrets cascade`;
async function setSource(cen: string) {
  // 옛 표 칸·형은 문서 p7c 2절(읽기 전용 조회) 그대로 — 모든 표 id uuid, 자식 표는 student_link 글자로 학생을 가리킴(고아 줄을 만들 수 있게 FK 는 두지 않음)
  await sql.unsafe(`${DROP};
    create table public.students (id uuid primary key, center_name text, student_name text, school text, target_school text, parent_contact text, student_contact text,
      teacher text, math_teacher text, science_teacher text, class_group text, record_link text, record_score_ai text, student_link text unique, cover_letter_status text,
      result_1st text, result_2nd text, result_final text, created_at timestamptz default now(), student_memo text, is_reference boolean default false, is_hidden boolean default false,
      admission_year text, ps_teacher_lock boolean default false, ps_teacher_lock_note text, ps_teacher_locked_at timestamptz, cover_letter_link text, expected_questions_ai text);
    create table public.personal_statements (id uuid primary key, student_link text, question_no text, content text, version_label text, updated_at timestamptz, student_name text,
      writer text, statement_content text, teacher_feedback text);
    create table public.teacher_feedbacks (id uuid primary key, student_link text, question_no text, feedback text, created_at timestamptz, updated_at timestamptz, version_label text,
      student_name text, unique (student_link, question_no, version_label));
    create table public.ai_feedback_history (id uuid primary key, student_link text, created_at timestamptz, feedback text, type text, student_name text, ai_feedback text,
      question_no text, version_label text);
    create table public.ps_annotations (id uuid primary key, student_link text, version_label text, question_no text, quote text, occurrence integer default 0, color text, memo text,
      created_by text, created_at timestamptz, updated_at timestamptz);
    create table public.interview_practice (id uuid primary key, student_link text, record_questions_json text, statement_questions_json text, created_at timestamptz, answers_json text,
      base_version text, student_name text);
    create table public.iv_annotations (id uuid primary key default gen_random_uuid(), student_link text not null, mode text not null, question_key text not null, quote text not null,
      occurrence integer not null default 0 check (occurrence >= 0), color text not null default 'red', memo text not null default '', created_by text,
      created_at timestamptz not null default now(), updated_at timestamptz not null default now());
    create table public.parsed_records (id uuid primary key, student_link text, student_name text, parsed_content text, created_at timestamptz, pdf_id text);
    create table public.record_basis (id uuid primary key, student_link text, target_school text, total_score text, analysis_report text, score_details_json text, created_at timestamptz);
    create table public.settings (id uuid primary key, setting_key text unique, setting_value text, updated_at timestamptz);
    create table public.common_assignments_answers (id uuid primary key, student_id text not null unique, admission_year text not null, answer_text text,
      created_at timestamptz, updated_at timestamptz);
    create table public.interview_common_questions (id uuid primary key, admission_year text, school text, sort_order int default 0, question text, created_at timestamptz, updated_at timestamptz);
    create table public.interview_common_question_schools (admission_year text, school text, exclude_common boolean default false, updated_at timestamptz, primary key (admission_year, school));
    create table public.mock_interview_days (id uuid primary key, admission_year text, day_date date, category text, start_time text, end_time text, slot_minutes int, breaks text[],
      interviewers text[], created_at timestamptz, updated_at timestamptz);
    create table public.mock_interview_slots (id uuid primary key, day_id uuid, slot_time text, interviewer text, student_link text, round int, created_at timestamptz, updated_at timestamptz);
    create table public.mock_interview_schools (admission_year text, school text, actual_date text, updated_at timestamptz, primary key (admission_year, school));
    create table public.school_questions (id uuid primary key, school_name text, item_no int, content text, limit_chars int, created_at timestamptz);
    create table public.app_secrets (key text primary key, value text);
    create schema if not exists storage;
    create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, metadata jsonb, created_at timestamptz default now());
    delete from storage.objects where ${MAT_BUCKETS};`);
  await sql`insert into public.app_secrets values ('gasang_key', '가상 비밀값')`;
  const rl = (p: string) => `https://old.example/storage/v1/object/public/student_records/${p}`;
  await sql`insert into public.students (id, student_link, student_name, school, center_name, parent_contact, student_contact, admission_year, target_school, teacher, class_group,
      is_hidden, result_1st, cover_letter_status, ps_teacher_lock, ps_teacher_lock_note, ps_teacher_locked_at, student_memo, record_link, record_score_ai) values
    (${S.a}, ${LINK.a}, '가상외고가', '가상중', ${cen}, '010-0000-0001', '010-0000-0002', ${String(FUT)}, '별빛국제고', '가상담당', 'A반', false, '합', '작성중', true, '가상 잠금',
      '2026-11-21 10:00+09', '가상 메모', ${rl("gasang/a.pdf")}, '155.2 점 (A-A-B-미정) 🚨'),
    (${S.b}, ${LINK.b}, '가상외고나', '가상중', '', '', '', ${FUT + "학년도"}, '하늘외고', '', '', true, '', '최종제출', false, '', null, '', null, '150 점 (A-A-A-A) 🚨'),
    (${S.dupA}, 'dupdupdup01', '가상외고동명', '가상중', ${cen}, '', '', ${String(FUT)}, '', '', 'B반', false, '', '작성전', false, '', null, '', null, ''),
    (${S.dupB}, 'dupdupdup02', '가상외고동명', '가상다른중', ${cen}, '', '', ${String(FUT)}, '', '', '', false, '', '작성전', false, '', null, '', null, ''),
    (${S.short}, ${LINK.short}, '가상외고짧은', '가상중', ${cen}, '', '', ${String(FUT)}, '', '', '', false, '', '작성전', false, '', null, '', null, ''),
    (${S.out}, ${LINK.out}, '가상외고범위밖', '가상중', ${cen}, '', '', ${String(OUT)}, '', '', '', false, '', '작성전', false, '', null, '', null, ''),
    (${S.keep}, ${LINK.keep}, '가상외고기존', '가상기존중', ${cen}, '', '', ${String(FUT)}, '구름외고', '', 'C반', false, '', '작성전', false, '', null, '', null, '')`;
  await sql`insert into public.personal_statements (id, student_link, question_no, version_label, content, updated_at, writer) values
    (${U(1)}, ${LINK.a}, '통합문항', '별빛국제고', '가상 자소서 1판', ${T(0)}, '학생'), (${U(2)}, ${LINK.a}, '통합문항', '별빛국제고', '가상 자소서 2판', ${T(20)}, '선생님'),
    (${U(3)}, ${LINK.a}, '통합문항', '지원학교 미정', '가상 자소서 미정', ${T(10)}, ''), (${U(5)}, 'nobodylink1', '1', '하늘외고', '가상 자소서 주인 없음', ${T(2)}, '학생'),
    (${U(6)}, ${LINK.out}, '1', '하늘외고', '가상 자소서 범위 밖', ${T(3)}, '학생'), (${U(7)}, 'dupdupdup01', '1', '하늘외고', '가상 자소서 동명', ${T(4)}, '학생')`;
  await sql`insert into public.teacher_feedbacks (id, student_link, question_no, version_label, feedback, created_at, updated_at) values
    (${U(1)}, ${LINK.a}, '통합문항', '별빛국제고', '가상 피드백', ${T(7)}, ${T(7)}), (${U(2)}, 'ghostlink01', '1', '하늘외고', '가상 고아', ${T(8)}, ${T(8)}),
    (${U(3)}, 'ghostlink02', '1', '하늘외고', '가상 고아', ${T(8)}, ${T(8)}), (${U(4)}, 'ghostlink03', '1', '하늘외고', '가상 고아', ${T(8)}, ${T(8)})`;
  const CK = JSON.stringify({ exclusions: { items: [{ level: "0점 위험", sentence: "가상 문장", reason: "가상 까닭" }] }, categories: [] });
  await sql`insert into public.ai_feedback_history (id, student_link, type, feedback, created_at) values (${U(1)}, ${LINK.a}, '문항[별빛국제고|통합문항]_체크리스트', ${CK}, ${T(9)}),
    (${U(2)}, ${LINK.a}, '문항[별빛국제고|통합문항]_도움받기', '가상 AI 도움', ${T(11)})`;
  await sql`insert into public.ps_annotations values (${U(1)}, ${LINK.a}, '별빛국제고', '통합문항', '가상 자소서', 0, 'red', '가상 첨삭', '선생님', ${T(13)}, ${T(13)}),
    (${U(2)}, 'ghostlink09', '별빛국제고', '통합문항', '가상 자소서', 0, 'green', '', '선생님', ${T(14)}, ${T(14)})`;
  await sql`insert into public.iv_annotations values (${U(1)}, ${LINK.a}, '자소서', '가상 질문 제목', '가상 답', 0, 'green', '가상 답 첨삭', '교사', ${T(19)}, ${T(19)}),
    (${U(2)}, ${LINK.a}, '생기부', '가상 생기부 질문', '가상 답', 2, 'blue', '', '관리자', ${T(20)}, ${T(21)})`;
  await sql`insert into public.interview_practice (id, student_link, statement_questions_json, record_questions_json, base_version, answers_json, created_at) values
    (${U(1)}, ${LINK.a}, ${JSON.stringify(Q)}, null, null, null, ${T(15)})`;
  await sql`insert into public.parsed_records (id, student_link, parsed_content, created_at) values (${U(1)}, ${LINK.a}, '가상 생기부 글', ${T(5)})`;
  await sql`insert into public.record_basis values (${U(1)}, ${LINK.a}, '별빛국제고', '155.2 점 (A-A-B-미정) 🚨', '가상 보고서', ${JSON.stringify(DET_A)}, ${T(17)}),
    (${U(2)}, ${LINK.b}, '하늘외고', '150 점 (A-A-A-A) 🚨', '가상 보고서 둘', ${JSON.stringify(DET_B)}, ${T(18)}),
    (${U(3)}, ${LINK.b}, '하늘외고', '', ${OLD_WARN_REPORT}, '', ${T(19)})`; // 근거 없음 + 옛 경고 글 → 성적 누락(옛 보고서로 정함)
  const schools = [{ name: "별빛국제고", admissionYear: String(FUT), includeSpaces: false, questions: [{ label: "통합문항", content: "가상 문항", limit: 1500 }] },
    { name: "하늘외고", admissionYear: String(FUT), includeSpaces: false, questions: [{ label: "문항1", content: "가상", limit: 700 }, { label: "문항2", content: "가상", limit: 400 }] }];
  const asg = [{ year: String(FUT), questions: [{ label: "과제1", content: "가상 과제 하나" }, { label: "과제2", content: "가상 과제 둘" }] }];
  await sql`insert into public.settings values (${U(51)}, 'schools', ${JSON.stringify(schools)}, ${T(1)}), (${U(52)}, 'common_assignments', ${JSON.stringify(asg)}, ${T(1)}),
    (${U(53)}, 'sms_notice', '가상 외고 문구', ${T(1)}), (${U(54)}, 'prompt_checklist', '가상 체크 지시문', ${T(1)}), (${U(55)}, 'prompt_evaluate_area1', '가상 평가 지시문', ${T(1)}),
    (${U(56)}, 'centers', '["가상"]', ${T(1)})`;
  await sql`insert into public.common_assignments_answers values (${U(1)}, ${LINK.a}, ${String(FUT)}, ${JSON.stringify({ 과제1: "가상 답 하나", 과제2: "" })}, ${T(30)}, ${T(31)}),
    (${U(2)}, ${LINK.b}, ${String(FUT)}, '가상 옛 단일 답', ${T(32)}, ${T(32)}), (${U(3)}, 'ghostlink05', ${String(FUT)}, '{"과제1": "가상"}', ${T(33)}, ${T(33)})`;
  await sql`insert into public.interview_common_questions values (${U(1)}, ${String(FUT)}, '전체', 1, '가상 공통 질문', ${T(40)}, ${T(40)}),
    (${U(2)}, ${String(FUT)}, '바람외고', 1, '가상 학교 질문', ${T(41)}, ${T(41)})`;
  await sql`insert into public.interview_common_question_schools values (${String(FUT)}, '구름외고', true, ${T(42)})`;
  await sql`insert into public.mock_interview_days values (${U(1)}, ${String(FUT)}, '2026-11-20', '가상구분', '09:00', '10:00', 20, '{09:40}', '{면접관A,면접관B}', ${T(43)}, ${T(43)}),
    (${U(2)}, ${String(FUT)}, '2026-11-21', '가상구분', '09:00', '10:00', 25, '{}', '{면접관A}', ${T(44)}, ${T(44)})`;
  await sql`insert into public.mock_interview_slots values (${U(1)}, ${U(1)}, '09:00', '면접관A', ${LINK.a}, 1, ${T(45)}, ${T(45)}),
    (${U(2)}, ${U(1)}, '09:20', '면접관B', ${LINK.b}, 2, ${T(46)}, ${T(46)}), (${U(3)}, ${U(2)}, '09:00', '면접관A', ${LINK.a}, 1, ${T(47)}, ${T(47)}),
    (${U(4)}, ${U(1)}, '09:00', '면접관B', 'ghostlink07', 1, ${T(48)}, ${T(48)})`;
  await sql`insert into public.mock_interview_schools values (${String(FUT)}, '별빛국제고', '가상 11월 30일', ${T(49)})`;
  await sql`insert into storage.objects (bucket_id, name, metadata) values ('student_records', 'gasang/a.pdf', '{"size": 7}'), ('school_materials', ${ENC_B}, '{"size": 9}'),
    ('school_materials', ${LATIN}, '{"size": 8}'), ('school_materials', ${`gasang_exam_${FUT}.pdf`}, '{"size": 6}'), ('school_materials', 'readme.txt', '{"size": 1}'),
    ('school_materials', 'old/x_admission.pdf', '{"size": 3}')`;
}

Deno.test("외고·국제고 → W-HUB 입시 옮기기(7-C)", async (t) => {
  const [c] = await sql`select name from org.centers where workspace_id = 'yonsei' and kind = 'current' order by id limit 1`;
  ok(c, "시험 DB 에 작업공간 B 센터가 있어야 함");
  await setSource(c.name);
  // 이 시험이 지켜야 할 남의 자료: 작업공간 A 학생·문자 문구, 작업공간 B 의 다른 학생, 이을 학생(사람이 먼저 만듦)
  const smsA = await sql`select value from core.settings where key = 'admission_sms_notice'`;
  await sql`insert into core.settings (key, value) values ('admission_sms_notice', '"가상 A 문구"') on conflict (key) do update set value = excluded.value`;
  const [wa] = await sql`insert into people.students (workspace_id, name, created_by, updated_by) values ('weiz', '가상과학남', 'test-human', 'test-human') returning id`;
  const [wb] = await sql`insert into people.students (workspace_id, name, center_id, created_by, updated_by)
    values ('yonsei', '가상외고남', (select id from org.centers where workspace_id = 'yonsei' and kind = 'current' order by id limit 1), 'test-human', 'test-human') returning id`;
  const [wk] = await sql`insert into people.students (workspace_id, name, center_id, school_name, created_by, updated_by)
    values ('yonsei', '가상외고기존', (select id from org.centers where workspace_id = 'yonsei' and kind = 'current' order by id limit 1), '가상기존중', 'test-human', 'test-human') returning id`;
  const others = () => one(`select (select count(*) from people.students where id in ('${wa.id}', '${wb.id}', '${wk.id}'))::int n,
    (select value from core.settings where key = 'admission_sms_notice') a`);
  const opts = { school_years: schoolYearsOpt(`${FUT}`) };
  try {
    const data = await extract(job, URL);
    await t.step("원본 17개 표 읽기(비밀 표는 읽지 않음) · 대조값", () => {
      const n = Object.fromEntries(Object.entries(data.check).filter(([k]) => !k.startsWith("fp_")));
      eq(n, { rows: 53, student: 7, ps: 6, fb: 4, ai: 2, ann: 2, ivn: 2, iq: 1, parsed: 1, basis: 3, set: 6, obj: 6, asga: 3, ciq: 2, cif: 1, mid: 2, mis: 4, mss: 1, sq: 0 });
      ok(!JSON.stringify(data.rows).includes("가상 비밀값"), "app_secrets 를 읽지 않음");
    });
    await t.step("derive: 9자 링크 · 160점 다시 계산 · 공통과제 두 형식", () => {
      ok(YSIE_LINK_RE.test(LINK.a) && !YSIE_LINK_RE.test(LINK.short));
      eq(basisOf(JSON.stringify(DET_A), "155.2 점 (A-A-B-미정) 🚨"), { details: DET_A, details_bad: false, scored: true, total: 155.2, tb_string: "A-A-B-미정-미정-미정-미정-미정",
        alert: true, score_differs: false, missing: true, missing_by: "details" }, "영어 B 하나(-4) · 출결 결석 1 + 지각·조퇴 3회(1) = 0.8 감점 · 국어 3-1 B 로 🚨 · 국어 2-1 칸 없음 → 누락");
      // 성적 누락(검수 L-A): 근거가 있으면 새 AI 채점과 같은 함수로(옛 경고 글은 보지 않음), 근거가 없거나 깨졌을 때만 옛 경고 글로
      eq([basisOf(JSON.stringify(DET_FULL), "", OLD_WARN_REPORT), basisOf("", "", OLD_WARN_REPORT), basisOf("가상 깨진{", "", OLD_WARN_REPORT), basisOf("", "", "가상 보고서"), basisOf("{}", "")]
        .map((b) => [b.missing, b.missing_by]), [[false, "details"], [true, "report"], [true, "report"], [false, "report"], [false, "report"]]);
      eq([basisOf(JSON.stringify(DET_B), "150 점 (A-A-A-A) 🚨").total, basisOf(JSON.stringify(DET_B), "150 점 (A-A-A-A) 🚨").score_differs], [160, true]);
      eq([basisOf("가상 깨진{", "").scored, basisOf("", "").total], [false, null]);
      eq(assignmentsOf(JSON.stringify([{ year: "2027", content: "가상 옛 단일" }])).asg, [{ year: 2027, label: "공통과제", content: "가상 옛 단일", sort: 1 }]);
      eq(asgAnswersOf("가상 옛 글", "과제1").answers, [{ label: "과제1", answer: "가상 옛 글" }]);
      eq(asgAnswersOf(JSON.stringify({ 과제1: "가", 과제2: "" }), "과제1").answers, [{ label: "과제1", answer: "가" }], "빈 답은 옮기지 않음");
      eq(matOf(ENC_B, ["하늘외고", "별빛국제고"]), { pdf: true, folder: false, dname: `별빛국제고 입학요강 ${FUT}.pdf`, kind: "guide", school: "별빛국제고", name_latin: false });
      eq(matOf(LATIN, ["별빛국제고"]), { pdf: true, folder: false, dname: `haneul fl 입학전형 ${FUT}.pdf`, kind: "guide", school: "", name_latin: true });
      eq([matOf(`gasang_exam_${FUT}.pdf`, []).kind, matOf("old/x_admission.pdf", []).folder], ["exam", true]);
    });
    const before = await counts();
    await t.step("미리 보기: 쓰지 않음 · 9자 링크 · 고아 줄 · 동명이인 · 범위 밖(옛 번호·까닭만)", async () => {
      const p = await preview(job, URL, data, opts) as J;
      eq(await counts(), before, "아무것도 쓰지 않음");
      eq(p.students, { new: 3, link: 1, review_dup: 2, skip_range: 1 });
      eq(p.links, { ok: 3, nine: 1, bad_shape: 1, empty: 0 });
      eq([p.rows.fb, p.rows.ann, p.rows.ps], [{ in: 1, orphan: 3 }, { in: 1, orphan: 1 }, { in: 3, orphan: 1, skip_range: 1, review_dup: 1 }]);
      eq([p.rows.mis, p.rows.mid, p.rows.asga], [{ in: 2, no_day: 1, orphan: 1 }, { in: 1, bad_value: 1 }, { in: 2, orphan: 1 }]);
      eq(p.rows.set, { in: 4, not_moved: 2 });
      eq(p.rows.obj, { ref: 1, in: 2, not_guide: 1, not_pdf: 1, in_folder: 1 }, "입학요강: 옛 목록에 보이던 것만(기출·PDF 아님·폴더 안은 옮기지 않음)");
      eq(p.materials, { in: 2, bytes: 17, no_school: 1, name_latin: 1 });
      ok(p.review.some((v: J) => v.kind === "obj" && v.reason === "name_latin"));
      eq(p.score, { scored: 2, alert: 1, differs: 1, missing: { by_details: 2, by_details_missing: 2, by_report: 1, by_report_missing: 1 } }, "성적 누락을 어느 방법으로 정했는지 수");
      ok(!NAMES.some((n) => JSON.stringify(p).includes(n)), "미리 보기에 이름·글 없음");
    });
    await t.step("넣기는 옮길 학년도가 꼭 있어야 함", async () => {
      await rejects(load(job, URL, data, { apply: true, runBy: "test", opts: {} }), /school-years/);
      eq(await counts(), before);
    });
    await t.step("넣기: 17개 표 → W-HUB · 대조 차이 0", async () => {
      await load(job, URL, data, { apply: true, runBy: "test", opts });
      eq(await counts(), { e: 3, s: 3, a: 7, t: 4, p: 4, tg: 3, fb: 1, ai: 2, ann: 1, iv: 2, iq: 1, f: 1, d: 3, sc: 2, pr: 1, ac: 2, asg: 2, asga: 2, ciq: 2, cif: 1, mid: 1, mis: 2, mss: 1, sms: 1, m: 2 });
      eq((await sql`select workspace_id, kind, school_name, file_name, storage_bucket from admission.materials where legacy_key like 'ysie.%'`)
        .map((r) => [r.workspace_id, r.kind, r.school_name, r.file_name, r.storage_bucket]).sort((a, b) => (a[3] < b[3] ? -1 : 1)),
        [["yonsei", "guide", "", `haneul fl 입학전형 ${FUT}.pdf`, "materials"], ["yonsei", "guide", "별빛국제고", `별빛국제고 입학요강 ${FUT}.pdf`, "materials"]]);
      const [al] = await sql`select student_id::text from people.student_aliases where source = 'ysie' and source_key = ${LINK.a}`;
      ok(al, "9자 옛 링크를 별칭으로");
      const [p] = await sql`select p.teacher_name, p.class_group, p.essay_teacher_lock, p.result_1st, t.track, s.workspace_id from admission.profiles p
        join people.student_tracks t on t.id = p.track_id join people.students s on s.id = t.student_id where s.id = ${al.student_id}`;
      eq(p, { teacher_name: "가상담당", class_group: "A반", essay_teacher_lock: true, result_1st: "합", track: "foreign", workspace_id: "yonsei" });
      const ds = await sql`select legacy_key, engine, total::float8 as total, tb_string, alert, missing_terms from admission.diagnoses where legacy_key like 'ysie.%' order by legacy_key`;
      eq([...ds], [{ legacy_key: REF.basis + U(1), engine: "foreign", total: 155.2, tb_string: "A-A-B-미정-미정-미정-미정-미정", alert: true, missing_terms: true },
        { legacy_key: REF.basis + U(2), engine: "foreign", total: 160, tb_string: "미정-미정-미정-미정-미정-미정-미정-미정", alert: false, missing_terms: true },
        { legacy_key: REF.basis + U(3), engine: "foreign", total: null, tb_string: "", alert: false, missing_terms: true }], "성적 누락: 근거로 다시 계산 2 · 근거 없음 → 옛 경고 글 1");
      eq((await sql`select occurrence from admission.interview_annotations where legacy_key like 'ysie.ivn:%' order by legacy_key`).map((r) => r.occurrence), [0, 2], "0-based 위치 그대로");
      const [ai] = await sql`select body from admission.ai_results where legacy_key = ${REF.ai + U(1)}`;
      ok(ai.body.includes('"exclusions"'), "체크리스트 JSON 글 그대로");
      eq((await sql`select label, answer from admission.assignment_answers where legacy_key like 'ysie.%' order by legacy_key`).map((r) => [r.label, r.answer]),
        [["과제1", "가상 답 하나"], ["과제1", "가상 옛 단일 답"]], "JSON 답·옛 단일 글 답(첫 과제로)");
      eq((await sql`select slot_time, interviewer, round from admission.mock_interview_slots where legacy_key like 'ysie.%' order by slot_time`).map((r) => [r.slot_time, r.interviewer, r.round]),
        [["09:00", "면접관A", 1], ["09:20", "면접관B", 2]]);
      eq((await sql`select value from core.settings where key = ${SMS_KEY_B}`)[0].value, "가상 외고 문구");
      eq((await others()).a, "가상 A 문구", "작업공간 A 문자 문구 키를 덮지 않음");
      const cmp = await compareYsie(sql, data);
      eq([cmp.diffs, cmp.students, cmp.essays, cmp.diags, cmp.mock_slots, cmp.assignment_answers, cmp.materials], [{}, 4, 3, 3, 2, 2, 2]);
      eq([cmp.notes["성적 누락 있음 — 근거 JSON 으로 다시 계산"], cmp.notes["성적 누락 있음 — 근거 없음 → 옛 보고서 경고 글"]], [2, 1], "대조 보고에 성적 누락을 정한 방법별 수(검수 L-A)");
    });
    await t.step("두 번 넣기: 줄 수 그대로 · 따라잡기 '그대로'만", async () => {
      const c0 = await counts();
      const r = await load(job, URL, data, { apply: true, runBy: "test", opts }) as J;
      eq(await counts(), c0);
      eq(Object.keys(r.report.catchup.total), ["same"]);
      eq([r.report.materials, r.report.old_gone.mat], [2, 0]);
    });
    await t.step("저장소 파일(--job=ysie): 미리 보기 무쓰기 · 생기부 1·입학요강 2 복사(크기·sha256) · 두 번째는 건너뜀 · 다른 파일은 덮지 않고 감지 · 작업공간 A 파일 그대로", async () => {
      const port = () => { const l = Deno.listen({ port: 0 }); const p = (l.addr as Deno.NetAddr).port; l.close(); return p; };
      const enc = (s: string) => new TextEncoder().encode(s), rules = FILE_JOBS.ysie.rules;
      const [wm] = await sql`insert into admission.materials (workspace_id, kind, school_name, file_name, storage_bucket, storage_path, file_size, legacy_key, created_by)
        values ('weiz', 'guide', '', '가상 A 요강.pdf', 'materials', 'legacy-sci-gasang.pdf', 6, 'sci.mat:gasang', 'test-human') returning id`;
      const oldS = serveStorage(port()), newS = serveStorage(port()), newD = serveStorage(port());
      try {
        for (const [k, v] of [["student_records/gasang/a.pdf", "%PDF-1x"], ["student_records/gasang/orphan.pdf", "%PDF-1"], [`school_materials/${ENC_B}`, "%PDF-1.7x"],
          [`school_materials/${LATIN}`, "%PDF-1.7 가상"], [`school_materials/gasang_exam_${FUT}.pdf`, "%PDF-1"], ["school_materials/readme.txt", "x"], ["school_materials/extra.pdf", "%PDF-1"]]) {
          oldS.files.set(k, enc(v));
        }
        const weiz: [string, string][] = [[`records/${U(900)}/legacy-sci-a.pdf`, "%PDF-A 가상"], ["materials/legacy-sci-gasang.pdf", "%PDF-A"]];
        for (const s of [newS, newD]) for (const [k, v] of weiz) s.files.set(k, enc(v));
        const src = { url: oldS.url, key: FAKE_KEY }, dst = { url: newS.url, key: FAKE_KEY }, pairs = await pairsOf(sql, data, rules);
        eq(pairs.map((p) => p.kind).sort(), ["생기부", "입학요강", "입학요강"]);
        ok(pairs.every((p) => p.to[1].includes("legacy-ysie-")), "작업공간 A 줄은 짝이 아님");
        eq(await unlinkedOf(data, src, rules), { student_records: 1, school_materials: 1 });
        const k = await copyFiles(pairs, src, dst, false);
        eq([k.missing, k.copied, newS.files.size], [3, 0, 2], "미리 보기는 아무것도 올리지 않음");
        const c = await copyFiles(pairs, src, dst, true);
        eq([c.copied, c.verified, c.size_note, c.failed, c.differs, c.old_missing], [3, 3, 1, 0, 0, 0], JSON.stringify(c));
        for (const p of pairs) {
          const a = oldS.files.get(`${p.from[0]}/${p.from[1]}`)!, b = newS.files.get(`${p.to[0]}/${p.to[1]}`)!;
          eq([b.length, await sha256Bytes(b)], [a.length, await sha256Bytes(a)], "크기·sha256 같음");
        }
        eq([...newS.files.keys()].filter((x) => x.startsWith("materials/legacy-ysie-")).length, 2);
        const again = await copyFiles(pairs, src, dst, true);
        eq([again.same, again.copied], [3, 0], "두 번째는 같은 파일이라 건너뜀");
        // 올린 파일 되돌리기: 자리 = 옮기기가 정한 자리 · 가리키는 줄이 없다고 치면 이 작업이 올린 3개만 지우고 작업공간 A 파일은 그대로
        for (const p of pairs) eq(rules.filter((u) => u.newBucket === p.to[0]).map((u) => oldIdOf(u, p.to[1])), [p.old_id]);
        const kept = new Map(newS.files), un = await undoFiles(data, src, dst, { rules, inUse: new Set(), apply: true, locked: (fn) => fn(new Set()) });
        eq([un.listed, un.removed, un.failed, [...newS.files.keys()].sort()], [3, 3, 0, weiz.map(([p]) => p).sort()], JSON.stringify(un));
        for (const [p, v] of kept) newS.files.set(p, v);
        const mt = pairs.find((p) => p.kind === "입학요강")!.to;
        newD.files.set(`${mt[0]}/${mt[1]}`, enc("%PDF-1 가상 다른 파일"));
        const d = await copyFiles(pairs, src, { url: newD.url, key: FAKE_KEY }, true);
        eq([d.differs, d.copied, d.failed], [1, 2, 0], JSON.stringify(d));
        eq(new TextDecoder().decode(newD.files.get(`${mt[0]}/${mt[1]}`)), "%PDF-1 가상 다른 파일", "다른 파일은 덮지 않음");
        for (const s of [newS, newD]) for (const [k2, v] of weiz) eq(new TextDecoder().decode(s.files.get(k2)), v, "작업공간 A 파일 그대로");
        ok(![...newS.files.keys()].some((x) => x.includes("gasang_exam") || x.includes("readme") || x.includes("extra")), "옮기지 않는 파일은 올리지 않음");
      } finally {
        await oldS.close(); await newS.close(); await newD.close();
        await sql`delete from admission.materials where id = ${wm.id}`;
      }
    });
    await t.step("따라잡기: 새 옛 줄만 넣고 사람이 고친 줄은 덮지 않음", async () => {
      await sql`insert into public.personal_statements (id, student_link, question_no, version_label, content, updated_at, writer) values
        (${U(8)}, ${LINK.a}, '통합문항', '별빛국제고', '가상 자소서 3판', ${T(50)}, '학생')`;
      await sql`insert into public.mock_interview_slots values (${U(5)}, ${U(1)}, '09:20', '면접관A', ${LINK.a}, 2, ${T(51)}, ${T(51)})`;
      await sql`update public.ps_annotations set memo = '가상 옛 쪽 고침' where id = ${U(1)}`;
      await sql`update public.mock_interview_days set category = '가상구분둘' where id = ${U(1)}`;
      await sql`insert into storage.objects (bucket_id, name, metadata) values ('school_materials', ${`gasang_admission_${FUT}_new.pdf`}, '{"size": 4}')`;
      await sql`update admission.materials set school_name = '하늘외고' where legacy_key like 'ysie.mat:%' and school_name = ''`;
      await sql`update admission.annotations set memo = '가상 사람 고침', updated_at = now() + interval '1 second' where legacy_key = ${REF.ann + U(1)}`;
      const c0 = await counts(), d2 = await extract(job, URL);
      const r = await loadOver(1, job, URL, d2, { apply: true, runBy: "test", opts }) as J;
      eq(await counts(), { ...c0, e: c0.e + 1, mis: c0.mis + 1, m: c0.m + 1 }, "새 줄 2개 + 새 입학요강 1개만");
      eq((await sql`select count(*)::int as n from admission.materials where legacy_key like 'ysie.mat:%' and school_name = '하늘외고'`)[0].n, 1, "사람이 고친 학교는 덮지 않음");
      await sql`update admission.materials set school_name = '' where legacy_key like 'ysie.mat:%' and school_name = '하늘외고'`;
      eq([r.report.catchup.by_type.ps.add, r.report.catchup.by_type.mis.add, r.report.catchup.by_type.ann.conflict, r.report.catchup.by_type.mid.fix], [1, 1, 1, 1]);
      eq((await sql`select category, ver from admission.mock_interview_days where legacy_key = ${REF.mid + U(1)}`).map((x) => [x.category, x.ver]), [["가상구분둘", 2]],
        "손대지 않은 날짜는 옛 새 값으로 고침(ver 올림)");
      eq((await sql`select memo from admission.annotations where legacy_key = ${REF.ann + U(1)}`)[0].memo, "가상 사람 고침");
      eq((await compareYsie(sql, d2)).diffs, {});
    });
    await t.step("따라잡기 경계: 칸 날짜 옮김 · 두 칸 시각 맞교환(롤백 없이 부딪힘) · 빈 쉬는 시간 · 학생 번호로 단 공통과제 답 · 모양 틀린 피드백", async () => {
      await sql`insert into public.mock_interview_days values (${U(3)}, ${String(FUT)}, '2026-11-22', '가상구분', '09:00', '10:00', 20, '{}', '{면접관B}', ${T(52)}, ${T(52)}),
        (${U(4)}, ${String(FUT)}, '2026-11-23', '가상구분', '13:00', '14:00', 30, null, null, ${T(53)}, ${T(53)})`;
      await sql`update public.mock_interview_slots set day_id = ${U(3)} where id = ${U(2)}`;
      await sql`update public.mock_interview_slots set slot_time = case id when ${U(1)} then '09:20' else '09:00' end where id in (${U(1)}, ${U(5)})`;
      await sql`insert into public.common_assignments_answers values (${U(4)}, ${S.keep}, ${String(FUT)}, ${JSON.stringify({ 과제1: "가상 번호로 단 답" })}, ${T(54)}, ${T(54)})`;
      await sql`insert into public.teacher_feedbacks (id, student_link, question_no, version_label, feedback, created_at, updated_at) values
        (${U(9)}, ${LINK.a}, '', '별빛국제고', '가상 문항 없는 피드백', ${T(55)}, ${T(55)})`;
      const c0 = await counts(), d3 = await extract(job, URL);
      const r = await loadOver(3, job, URL, d3, { apply: true, runBy: "test", opts }) as J;
      eq(await counts(), { ...c0, mid: c0.mid + 2, asga: c0.asga + 1 }, "날짜 2개(쉬는 시간·면접관 빈 날짜 포함)·번호로 단 답 1개");
      const cu = r.report.catchup;
      eq([cu.by_type.mid.add, cu.by_type.mis.fix, cu.by_type.mis.conflict, cu.by_type.asga.add], [2, 1, 2, 1]);
      eq([...cu.conflicts].filter((k: string) => k.startsWith("mis:")).sort(), [`mis:${U(1)}`, `mis:${U(5)}`], "맞교환한 두 칸은 부딪힘");
      eq((await sql`select d.legacy_key from admission.mock_interview_slots s join admission.mock_interview_days d on d.id = s.day_id where s.legacy_key = ${REF.mis + U(2)}`)[0].legacy_key,
        REF.mid + U(3), "칸이 옮긴 날짜로");
      eq((await sql`select legacy_key, slot_time from admission.mock_interview_slots where legacy_key in (${REF.mis + U(1)}, ${REF.mis + U(5)}) order by legacy_key`).map((x) => x.slot_time),
        ["09:00", "09:20"], "맞교환은 덮지 않음");
      eq((await sql`select breaks, interviewers from admission.mock_interview_days where legacy_key = ${REF.mid + U(4)}`).map((x) => [x.breaks, x.interviewers]), [[[], []]]);
      const cmp = await compareYsie(sql, d3);
      eq([cmp.diffs, cmp.assignment_answers, cmp.notes["넣지 않은 피드백(모양·길이)"]], [{}, 3, 1], "번호로 단 답도 대조 · 모양 틀린 피드백은 차이 아님");
      await sql`update admission.mock_interview_days set day_date = '2026-12-31' where legacy_key = ${REF.mid + U(1)}`;
      eq((await compareYsie(sql, d3)).diffs, { "모의면접 날짜": 1 }, "날짜 바뀜을 찾음");
      await sql`update admission.mock_interview_days set day_date = '2026-11-20' where legacy_key = ${REF.mid + U(1)}`;
      await sql`delete from admission.mock_interview_days where legacy_key = ${REF.mid + U(4)}`;
      eq((await compareYsie(sql, d3)).diffs, { "모의면접 날짜 없음": 1 }, "빠진 날짜를 찾음");
    });
    await t.step("되돌리기: 이 작업이 넣은 줄만 — 사람이 고친 첨삭과 그 학생은 남고, 다른 학생·작업공간 A 자료는 그대로", async () => {
      await sql`update admission.diagnoses set status = 'archived' where legacy_key = ${REF.basis + U(1)}`;
      await undo(job, URL, true);
      const c1 = await counts();
      eq([c1.e, c1.ann, c1.mis, c1.mid, c1.ciq, c1.asg, c1.asga, c1.sms, c1.d, c1.sc, c1.pr], [0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0], "사람이 숨긴 채점은 남김");
      eq([c1.s, c1.t], [1, 1], "사람이 고친 첨삭이 남은 학생은 학생·등록 줄을 남김");
      eq(await others(), { n: 3, a: "가상 A 문구" });
      eq((await sql`select count(*)::int as n from people.student_tracks where student_id = ${wk.id}`)[0].n, 0, "이은 학생의 등록 줄은 지움, 학생은 남김");
      await sql`delete from admission.annotations where legacy_key = ${REF.ann + U(1)}`;
      await sql`delete from admission.diagnoses where legacy_key = ${REF.basis + U(1)}`;
      await undo(job, URL, true);
      eq(Object.values(await counts()).every((v) => v === 0), true, "남은 것 없음");
      eq(await others(), { n: 3, a: "가상 A 문구" });
    });
    await t.step("W-HUB 에서 지운 학교별 자소서 문항: 다시 들어오지 않음 · 기록이 없으면 들어옴 · 미리 보기가 알림 · 대조", async () => {
      await essaySchoolStep(sql, eq, { job, url: URL, opts, ws: "yonsei", by: BY, compare: (d) => compareYsie(sql, d) });
    });
    await t.step("W-HUB 에서 완전히 삭제한 생기부 · 입학요강: 다시 들어오지 않음 · 기록이 없으면 들어옴(재현) · 미리 보기 건수 · PDF 짝에서 빠짐 · 대조", async () => {
      await purgeStep(sql, eq, { job, url: URL, opts, ref: REF, fileRules: FILE_JOBS.ysie.rules, compare: (d) => compareYsie(sql, d) });
      await undo(job, URL, true);
      await sql`delete from admission.diagnoses where legacy_key like ${REF.basis + "%"}`;
      await undo(job, URL, true);
      eq(Object.values(await counts()).every((v) => v === 0), true, "남은 것 없음");
    });
    await t.step("같은 이름 두 명(--decide): 번호만 받음 · 맞지 않는 답은 막음 · 다른 사람 / 넣지 않음 / 명부 학생에 잇기 · 같은 파일로 다시 돌려도 그대로 · 대조 차이 0 · 되돌리기", async () => {
      for (const bad of [{}, { decide: [] }, { decide: [{ old_id: "가상", to: "new" }] }, { decide: [{ old_id: S.dupA, to: "가상외고동명" }] }, { decide: [{ old_id: S.dupA, to: "new" }, { old_id: S.dupA, to: "skip" }] }]) {
        await rejects(async () => { await Promise.resolve(); decideOpt(bad); }, /--decide 파일/);
      }
      await sql`delete from core.migration_rows where job = 'ysie'`; // 앞 단계에서 사람이 지운 날짜의 지문(다시 넣지 않는 표시)을 비우고 처음부터
      const d = await extract(job, URL);
      const go = (...a: [string, string][]) => ({ ...opts, decide: decideOpt({ decide: a.map(([old_id, to]) => ({ old_id, to })) }) });
      const dup = () => sql`select a.source_key as k, s.id::text as id, s.school_name, s.name_no::int as no from people.students s join people.student_aliases a on a.student_id = s.id
        where s.workspace_id = 'yonsei' and a.source = 'ysie' and a.source_key in (${"id:" + S.dupA}, ${"id:" + S.dupB}) order by a.source_key`;
      const stops: [string, ReturnType<typeof go>][] = [["unknown", go([U(999), "new"])], ["bad_student", go([S.dupA, wa.id])], ["same_student", go([S.dupA, wb.id], [S.dupB, wb.id])]];
      for (const [why, o] of stops) { // 옛 자료에 없는 번호 · 다른 작업공간 학생 · 둘을 한 학생으로
        eq((await preview(job, URL, d, o) as J).decide_bad[why], 1, why);
        await rejects(load(job, URL, d, { apply: true, runBy: "test", opts: o }), /사람이 정한 답/);
      }
      eq(Object.values(await counts()).every((v) => v === 0), true, "막힌 넣기는 아무것도 남기지 않음");
      // 한 명만 정하면 다른 한 명은 그대로 확인 필요
      eq((await preview(job, URL, d, go([S.dupA, "new"])) as J).students, { new: 4, link: 1, review_dup: 1, skip_range: 1 });
      // 둘 다 다른 사람: 각각 새 학생
      const both = go([S.dupA, "new"], [S.dupB, "new"]), p = await preview(job, URL, d, both) as J;
      eq([p.students, p.decide_bad, p.rows.ps.review_dup], [{ new: 5, link: 1, skip_range: 1 }, { unknown: 0, bad_student: 0, same_student: 0, moved_already: 0 }, undefined]);
      await load(job, URL, d, { apply: true, runBy: "test", opts: both });
      const two = [...await dup()];
      eq(two.map((x) => [x.school_name, x.no]), [["가상중", 0], ["가상다른중", 0]]);
      ok(two[0].id !== two[1].id, "서로 다른 학생");
      eq((await compareYsie(sql, d)).diffs, {});
      const c0 = await counts(), r = await load(job, URL, d, { apply: true, runBy: "test", opts: both }) as J;
      eq([await counts(), Object.keys(r.report.catchup.total)], [c0, ["same"]], "같은 파일로 다시 돌려도 그대로");
      await load(job, URL, d, { apply: true, runBy: "test", opts });
      eq(await counts(), c0, "답 파일 없이 다시 돌려도 이미 옮긴 학생은 이어짐");
      await rejects(load(job, URL, d, { apply: true, runBy: "test", opts: go([S.dupA, "skip"]) }), /사람이 정한 답/, "이미 옮긴 학생의 답을 바꾸면 막음");
      await undo(job, URL, true);
      eq((await counts()).s, 0);
      // 학교까지 같으면 동명 번호로 나눔 · 하나는 넣지 않음 · 명부 학생에 잇기(되돌려도 그 학생은 남음)
      await sql`update public.students set school = '가상중' where id = ${S.dupB}`;
      const d2 = await extract(job, URL);
      await load(job, URL, d2, { apply: true, runBy: "test", opts: both });
      eq([(await dup()).map((x) => x.no), (await compareYsie(sql, d2)).diffs], [[0, 1], {}]);
      await undo(job, URL, true);
      const mix = go([S.dupA, wb.id], [S.dupB, "skip"]), r2 = await load(job, URL, d2, { apply: true, runBy: "test", opts: mix }) as J;
      eq(r2.report.students, { new: 3, link: 2, skip_decided: 1, skip_range: 1 });
      eq((await dup()).map((x) => x.id), [wb.id]);
      eq((await compareYsie(sql, d2)).diffs, {});
      await undo(job, URL, true);
      eq([Object.values(await counts()).every((v) => v === 0), await others()], [true, { n: 3, a: "가상 A 문구" }]);
    });
    await t.step("센터 옛 이름(--center-alias): 미리 보기는 쓰지 않고 1 더함 · 넣기와 한 거래 · 두 번째는 0 · 되돌리기는 이 작업이 더한 이름만 · 맞지 않으면 멈춤", async () => {
      for (const bad of ["", " 가상", "가".repeat(41), "가상\n옛이름"]) {
        await rejects(async () => { await Promise.resolve(); centerAliasOpt(bad); }, /--center-alias/);
      }
      const OLD = "가상옛이름", MINE = "가상사람이더한이름";
      const [cen] = await sql`select id::int as id, aliases from org.centers where workspace_id = 'yonsei' and kind = 'current' order by id limit 1`;
      const al = async () => (await sql`select aliases from org.centers where id = ${cen.id}`)[0].aliases;
      const mark = async () => (await sql`select count(*)::int as n from core.migration_rows where job = 'ysie' and key like 'cen:%'`)[0].n;
      const go = (a: string) => ({ ...opts, center_alias: centerAliasOpt(a) });
      try {
        await sql`update org.centers set aliases = aliases || ${[MINE]}::text[] where id = ${cen.id}`;
        const base = await al();
        await sql`update public.students set center_name = ${OLD} where center_name <> ''`;
        const d = await extract(job, URL), zero = await counts();
        const p0 = await preview(job, URL, d, opts) as J;
        eq([p0.center_alias, p0.students.review_center], [null, 5], "옵션이 없으면 지금처럼 센터 확인 필요");
        const p1 = await preview(job, URL, d, go(OLD)) as J;
        eq(p1.center_alias, { act: "add", added: 1, words: "센터 옛 이름 1 더함" });
        eq(p1.students, { new: 3, link: 1, review_dup: 2, skip_range: 1 }, "더한 것처럼 셈");
        eq([await al(), await mark(), await counts()], [base, 0, zero], "미리 보기는 쓰지 않음");
        await load(job, URL, d, { apply: false, runBy: "test", opts: go(OLD) });
        eq([await al(), await mark(), await counts()], [base, 0, zero], "시험 실행은 되돌림");
        // 넣기가 뒤에서 멈추면 센터 이름도 남지 않음(한 거래)
        await rejects(load(job, URL, { ...d, check: { ...d.check, ps: 999 } }, { apply: true, runBy: "test", opts: go(OLD) }), /대조 불일치/);
        eq([await al(), await mark(), await counts()], [base, 0, zero]);
        const r = await load(job, URL, d, { apply: true, runBy: "test", opts: go(OLD) }) as J;
        eq([r.report.center_alias.added, r.report.students], [1, p1.students], "넣기 = 미리 보기");
        eq([await al(), await mark(), (await compareYsie(sql, d)).diffs], [[...base, OLD], 1, {}]);
        const [run] = await sql`select detail->'report'->'center_alias'->>'added' as n, detail->'opts'->>'center_alias' as v from core.migration_runs where detail->>'job' = 'ysie' order by id desc limit 1`;
        eq([run.n, run.v], ["1", OLD], "옮기기 기록에 남음");
        const c0 = await counts(), r2 = await load(job, URL, d, { apply: true, runBy: "test", opts: go(OLD) }) as J;
        eq([r2.report.center_alias.act, r2.report.center_alias.added, await al(), await mark(), await counts()], ["have", 0, [...base, OLD], 1, c0], "두 번째는 더하지 않음");
        eq((await undo(job, URL, false) as J).center_alias_removed, 1);
        eq(await al(), [...base, OLD], "되돌리기 시험 실행은 그대로");
        eq((await undo(job, URL, true) as J).center_alias_removed, 1);
        eq([await al(), await mark(), (await counts()).s], [base, 0, 0], "이 작업이 더한 이름만 빠지고 사람이 더한 이름은 남음");
        // 이미 있던 이름: 더하지 않고, 되돌려도 빼지 않음(앞서 이 작업이 더했다 뺀 이름을 사람이 다시 더한 경우)
        await sql`update org.centers set aliases = aliases || ${[OLD]}::text[] where id = ${cen.id}`;
        eq(((await load(job, URL, d, { apply: true, runBy: "test", opts: go(OLD) }) as J).report.center_alias).added, 0);
        eq([(await undo(job, URL, true) as J).center_alias_removed, await al()], [0, [...base, OLD]]);
        await sql`update org.centers set aliases = ${base}::text[] where id = ${cen.id}`;
        // 멈추는 경우: 옛 자료에 없는 글자 · 과거 자료용 센터의 이름 · 사용 중 센터가 둘
        const stop = async (a: string, why: string) => {
          eq((await preview(job, URL, d, go(a)) as J).center_alias.act, why);
          await rejects(load(job, URL, d, { apply: true, runBy: "test", opts: go(a) }), new RegExp(why));
          eq([await al(), await mark(), (await counts()).s], [base, 0, 0], why);
        };
        await stop("가상없는센터", "not_in_old_data");
        const [x] = await sql`insert into org.centers (workspace_id, name, sort, kind) values ('yonsei', ${OLD}, 99, 'past') returning id::int as id`;
        try {
          await stop(OLD, "past_center");
          await sql`update org.centers set name = '가상둘째센터', kind = 'current', aliases = '{}' where id = ${x.id}`;
          await sql`update org.centers set aliases = '{}' where id = ${x.id}`;
          await stop(OLD, "not_one_center");
        } finally {
          await sql`delete from org.centers where id = ${x.id}`;
        }
      } finally {
        await sql`update org.centers set aliases = ${cen.aliases}::text[] where id = ${cen.id}`;
      }
    });
  } finally {
    await sql.unsafe(DROP);
    await sql.unsafe(`delete from storage.objects where ${MAT_BUCKETS}`);
    await sql`delete from people.students where id in (${wa.id}, ${wb.id}, ${wk.id})`;
    await sql`delete from core.migration_rows where job = 'ysie'`;
    await sql`delete from core.migration_runs where detail->>'job' = 'ysie'`;
    if (smsA.length) await sql`update core.settings set value = ${smsA[0].value} where key = 'admission_sms_notice'`;
    else await sql`delete from core.settings where key = 'admission_sms_notice'`;
    await sql.end();
  }
});
