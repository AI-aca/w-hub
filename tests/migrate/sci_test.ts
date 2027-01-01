// 옮겨 오기 시험: 옛 과학고(옛 과학고 저장소 · 옛 DB(과학고·외고) science) → W-HUB 입시(6-12). 로컬 Postgres(db_reset 후, 기본 :5433 — SUPABASE_DB_URL 로 바꿈).
// 옛 표 모양(52번 8-1·9-1, 원본 eb11e38 의 칸)을 지어낸 가상 자료로 흉내 낸다(실제 학생·글 없음). 옛 표는 시험 DB 의 science 스키마에 잠깐 만들고 끝에 지운다.
//   미리 보기(쓰지 않음·이름 없음) · 범위 없이 넣기 거부 · 시험 실행 되돌림 · 중간 실패면 전부 안 들어감 · 넣기 · 전수 대조 차이 0 · 자소서 저장 순서 ·
//   옛 링크(모양 맞음·끝낸 학생·모양 다름) · 6-7 로 먼저 들어온 같은 학생 · 범위 밖 학년도 · 애매한 학생 · 깨진 줄 목록 · 두 번 넣기 · 저장소 파일 · 되돌리기 · 확인 글자
//   · 예상질문 답 첨삭(iv_annotations → interview_annotations, 6-14 후속: 옛 표가 없을 때 0줄 · 두 번 넣어도 같음 · 따라잡기 · 되돌리기)
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok, rejects, throws } from "node:assert";
import { essaySchoolStep, purgeStep } from "./purge_kit.ts";
import postgres from "postgres";
import { assertLiveOk, extract, load, preview, schoolYearsOpt, undo } from "../../tools/migrate/run.ts";
import { loadOver } from "./conflict_kit.ts";
import job, { BY, LIVE_OK, REF } from "../../tools/migrate/jobs/sci.ts";
import { BY as RECORD_BY } from "../../tools/migrate/jobs/record.ts";
import { compareSci } from "../../tools/migrate/sci_compare.ts";
import { copyFiles, FILE_JOBS, isPdf, oldIdOf, pairsOf, redact, unlinkedOf } from "../../tools/migrate/record_files_copy.ts";
import { matKindOf, matNameOf, totalOf } from "../../tools/migrate/jobs/sci_derive.ts";
import { FAKE_KEY, serveStorage } from "../server/fake_storage.ts";
import { questionTitle } from "../../supabase/functions/api/lib/admission_iqparse.ts";
import { studentAccess } from "../../supabase/functions/api/lib/admission_studentlink.ts";
import { essayToken, linkToken } from "../../supabase/functions/api/lib/admission_link.ts";
import { sha256 } from "../../supabase/functions/api/lib/util.ts";
import "./sci_gifted_test.ts"; // 검수 낮음 고치기(12-08): 사람이 만든 입시 칸의 영재학교 결과 · 학교 채우기 ver — 먼저 돌고 자기 것을 지운다
import "./catchup_test.ts"; // 다시 옮기기 따라잡기(12-09): 과학고·생기부분석 — 먼저 돌고 자기 것을 모두 지운다
import "./conflict_test.ts"; // 부딪힘 멈춤 장치의 셈·옵션(DB 없음)
import "./sci_size_test.ts"; // 넣기 크기(12-09): 큰 자료도 시간 한도 안에 · 멈추면 단계 이름 — 시험 실행만(남는 것 없음)

const URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
const sql = postgres(URL, { prepare: false, max: 1, onnotice: () => {} });
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
// deno-lint-ignore no-explicit-any
type J = any;
const NY = new Date().getFullYear(), FUT = NY + 1, PAST = NY - 1, OUT = NY - 2; // 날짜가 바뀌어도 같은 결과(FUT 는 늘 진행 중, PAST 는 늘 끝남)
/** 옛 표 id(uuid) — 번호 n 을 uuid 모양으로(문자 순서 = 번호 순서) */
const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const S = { neu: U(101), done: U(102), short: U(103), out: U(104), rec: U(105), dupA: U(106), dupB: U(107), noy: U(108), lng: U(109) };
// 옛 링크 두 방식: 소문자·숫자(Math.random) · 대소문자·숫자 섞인 12~15자(조회 11개 — neu 가 이 모양). short 는 모양 밖
const LINK = { neu: "AbcDefGhij12XyZ", done: "k3m9q2w8x7", short: "abc123", out: "outoutout123", rec: "recrecrec123" };
const NAMES = ["가상과학새", "가상과학끝", "가상과학짧은", "가상과학범위밖", "가상생기부겹침", "가상과학동명", "가상과학학년없음", "가상과학긴칸", "가상 자소서", "가상 답", "가상 보고서", "가상 피드백"];
const hasName = (t: string) => NAMES.find((n) => t.includes(n));
const T = (min: number) => new Date(Date.UTC(2026, 10, 20, 1, min, 0, 123)).toISOString().replace("Z", "456+00:00");
const Q = [{ qNum: "1", mainCategory: "가상 대분류", subCategory: "가상 중분류", subTitle: "가상 소제목", mainQuestion: "가상 질문", intention: "가상 의도", tailQuestions: ["가상 꼬리"] },
  { qNum: 2, mainCategory: "가상 둘", subCategory: "", subTitle: "가상 소제목 둘", mainQuestion: "가상 질문 둘", intention: "", tailQuestions: [] }];
const T1 = questionTitle(Q[0] as { qNum: string }), T2 = questionTitle({ ...Q[1], qNum: "2" });
const ENC = "ENC_" + btoa(String.fromCharCode(...new TextEncoder().encode(`${FUT} 인천과학고 입학요강.pdf`))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") + ".pdf";
const one = async (q: string) => (await sql.unsafe(q))[0];
const counts = () => one(`select (select count(*) from admission.essays where legacy_key like 'sci.%')::int e, (select count(*) from people.students where created_by = '${BY}')::int s,
  (select count(*) from people.student_aliases where source = 'sci')::int a, (select count(*) from people.student_tracks where created_by = '${BY}')::int t,
  (select count(*) from admission.record_files where legacy_key like 'sci.%')::int f, (select count(*) from admission.diagnoses where legacy_key like 'sci.%')::int d,
  (select count(*) from people.student_access where created_by = '${BY}')::int ac, (select count(*) from admission.materials where legacy_key like 'sci.%')::int m,
  (select count(*) from admission.essay_schools where updated_by = '${BY}')::int sc, (select count(*) from ai.prompts where created_by = '${BY}')::int p,
  (select count(*) from admission.interview_annotations where legacy_key like 'sci.%')::int iv`);
const ivRows = () => sql`select legacy_key, id::int as id, kind, question_title, quote, occurrence, color, memo, ver, created_by, updated_by from admission.interview_annotations
  where legacy_key like ${REF.ivn + "%"} order by legacy_key`;

async function setSource() {
  // 옛 표 칸·형은 총괄 12-08 읽기 전용 조회 결과 그대로(모든 표 id uuid · 자식 표는 student_link 글자로 학생을 가리킴 · json 이름 칸 4개는 text · settings 는 id·키·값·고친 시각)
  await sql.unsafe(`drop schema if exists science cascade; create schema science;
    create table science.students (id uuid primary key, center_name text, student_name text, school text, target_school text, parent_contact text, student_contact text,
      math_teacher text, science_teacher text, record_link text, record_score_ai text, student_link text, cover_letter_status text, cover_letter_feedback_ai text,
      result_1st text, result_2nd text, result_final text, created_at timestamptz default now(), student_memo text, result_gifted text, expected_questions_ai_ps text,
      expected_questions_ai_record text, is_reference boolean default false, is_hidden boolean default false, admission_year text, ps_teacher_lock boolean default false,
      ps_teacher_lock_note text, ps_teacher_locked_at timestamptz);
    create table science.personal_statements (id uuid primary key, student_link text, question_no text, content text, version_label text, updated_at timestamptz, student_name text, writer text);
    create table science.teacher_feedbacks (id uuid primary key, student_link text, question_no text, feedback text, created_at timestamptz, updated_at timestamptz, version_label text, student_name text);
    create table science.ai_feedback_history (id uuid primary key, student_link text, created_at timestamptz, feedback text, type text, student_name text);
    create table science.ps_annotations (id uuid primary key, student_link text, version_label text, question_no text, quote text, occurrence integer, color text, memo text,
      created_by text, created_at timestamptz, updated_at timestamptz);
    create table science.iv_annotations (id uuid primary key, student_link text, mode text, question_key text, quote text, occurrence integer, color text, memo text,
      created_by text, created_at timestamptz, updated_at timestamptz);
    create table science.interview_practice (id uuid primary key, student_link text, record_questions_json text, statement_questions_json text, created_at timestamptz, answers_json text,
      base_version_ps text, base_version_record text, student_name text);
    create table science.parsed_records (id uuid primary key, student_link text, student_name text, parsed_content text, created_at timestamptz);
    create table science.record_basis (id uuid primary key, student_link text, target_school text, total_score text, analysis_report text, score_details_json text, created_at timestamptz);
    create table science.settings (id uuid primary key, setting_key text, setting_value text, updated_at timestamptz);
    create table science.app_secrets (key text primary key, value text, updated_at timestamptz);
    create schema if not exists storage;
    create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, metadata jsonb, created_at timestamptz default now());
    delete from storage.objects where bucket_id in ('sci_student_records', 'sci_school_materials');`);
  await sql`insert into science.app_secrets values ('gasang_key', '가상 비밀값', now())`;
  const rl = (p: string) => `https://old.example/storage/v1/object/public/sci_student_records/${p}`;
  // 점수 글(record_score_ai): 원본은 🚨 를 여기에만 적음(record_basis 총점 글에는 없음). 옛 영재 결과(result_gifted): 합·불 → 영재학교 최종, 대기·'-' → 빈 값, 그 밖(가상 '보류')은 넣지 않고 목록
  await sql`insert into science.students (id, student_link, student_name, school, center_name, parent_contact, student_contact, admission_year, target_school, math_teacher,
      science_teacher, is_hidden, result_1st, result_2nd, result_final, cover_letter_status, ps_teacher_lock, ps_teacher_lock_note, ps_teacher_locked_at, student_memo, record_link,
      record_score_ai, result_gifted, cover_letter_feedback_ai, expected_questions_ai_ps, expected_questions_ai_record) values
    (${S.neu}, ${LINK.neu}, '가상과학새', '가상과중', '송도센터', '010-0000-0001', '010-0000-0002', ${FUT + "학년도"}, '인천과학고', '가상수쌤', '가상과쌤', false, '합', '이상값', '', '작성중',
      true, '가상 잠금', '2026-11-21 10:00+09', '가상 학생 메모', ${rl("gasang/s1.pdf")}, '312.5 🚨', '합', '2026. 11. 20. 오전 10:00:00', '자소서2026. 11. 20.', ''),
    (${S.done}, ${LINK.done}, '가상과학끝', '가상과중', '청라', '', '', ${String(PAST)}, '', '', '', false, '불', '', '', '최종제출', false, '', null, '', null, '100', '보류', '', '', ''),
    (${S.short}, ${LINK.short}, '가상과학짧은', '가상과중', '송도', '', '', ${String(FUT)}, '', '', '', true, '', '', '', '작성전', false, '', null, '', null, '', '-', '', '', ''),
    (${S.out}, ${LINK.out}, '가상과학범위밖', '가상과중', '송도', '', '', ${String(OUT)}, '', '', '', false, '', '', '', '작성전', false, '', null, '', null, '', '대기', '', '', ''),
    (${S.rec}, ${LINK.rec}, '가상생기부겹침', '가상중', '송도', '', '', ${String(FUT)}, '인천과학고', '', '', false, '', '', '', '작성중', false, '', null, '', null, '250', '불', '', '', ''),
    (${S.dupA}, 'dupdupdup001', '가상과학동명', '가상과중', '송도', '', '', ${String(FUT)}, '', '', '', false, '', '', '', '작성전', false, '', null, '', null, '', '대기', '', '', ''),
    (${S.dupB}, 'dupdupdup002', '가상과학동명', '가상다른중', '청라', '', '', ${String(FUT)}, '', '', '', false, '', '', '', '작성전', false, '', null, '', null, '', '대기', '', '', ''),
    (${S.noy}, 'noyearnoyr1', '가상과학학년없음', '가상과중', '송도', '', '', '', '', '', '', false, '', '', '', '작성전', false, '', null, '', null, '', '대기', '', '', ''),
    (${S.lng}, 'longlong0001', '가상과학긴칸', '가상과중', '송도', '', '', ${String(FUT)}, '', ${"y".repeat(41)}, '', false, '', '', '', '작성전', false, '', null, ${"x".repeat(5001)}, null, '', '대기', '', '', '')`;
  await sql`insert into science.personal_statements (id, student_link, question_no, version_label, content, updated_at, writer) values
    (${U(1)}, ${LINK.neu}, '1', '인천과학고', '가상 자소서 1판', ${T(0)}, '학생'), (${U(2)}, ${LINK.neu}, '1', '인천과학고', '가상 자소서 2판', ${T(20)}, '학생'),
    (${U(3)}, ${LINK.neu}, '1', ' 인천과학고 ', '가상 자소서 3판', ${T(10)}, '선생님'), (${U(9)}, ${LINK.neu}, '2', '인천과학고', null, ${T(30)}, ''),
    (${U(10)}, ${LINK.neu}, '2', '인천과학고', '가상 자소서 같은 시각', ${T(30)}, '학생'), (${U(11)}, ${S.neu}, '2', '', '가상 자소서 꼬리표 없음', ${T(40)}, '학생'),
    (${U(12)}, ${LINK.neu}, '', '인천과학고', '가상 자소서 라벨 없음', ${T(1)}, '학생'), (${U(13)}, 'nobodylink1', '1', '인천과학고', '가상 자소서 주인 없음', ${T(2)}, '학생'),
    (${U(14)}, ${LINK.out}, '1', '인천과학고', '가상 자소서 범위 밖', ${T(3)}, '학생'), (${U(15)}, 'dupdupdup001', '1', '인천과학고', '가상 자소서 동명', ${T(4)}, '학생'),
    (${U(16)}, ${LINK.neu}, '1', '인천과학고', '가상 자소서 시각 없음', null, '학생'), (${U(17)}, ${LINK.rec}, '1', '인천과학고', '가상 자소서 겹침', ${T(5)}, '학생'),
    (${U(18)}, ${LINK.done}, '1', '인천과학고', '가상 자소서 끝', ${T(6)}, '학생')`;
  await sql`insert into science.teacher_feedbacks (id, student_link, question_no, version_label, feedback, created_at, updated_at) values
    (${U(1)}, ${LINK.neu}, '1', '인천과학고', '가상 피드백', ${T(7)}, ${T(7)}), (${U(2)}, ${LINK.rec}, '1', '인천과학고', '가상 피드백 옛것', ${T(8)}, ${T(8)})`;
  await sql`insert into science.ai_feedback_history (id, student_link, type, feedback, created_at) values (${U(1)}, ${LINK.neu}, '문항[인천과학고|1]_도움받기', '가상 AI 도움', ${T(9)}),
    (${U(2)}, ${LINK.neu}, '문항[2]_체크리스트', '가상 AI 체크', ${T(11)}), (${U(3)}, ${LINK.neu}, '가상 모양 다름', '가상 AI', ${T(12)})`;
  await sql`insert into science.ps_annotations values (${U(1)}, ${LINK.neu}, '인천과학고', '1', '가상 자소서', 0, 'red', '가상 첨삭 메모', '선생님', ${T(13)}, ${T(13)}),
    (${U(2)}, ${LINK.neu}, '인천과학고', '1', '가상 자소서', 0, 'pink', '', '선생님', ${T(14)}, ${T(14)})`;
  // 예상질문 답 첨삭(12-11 새 표): 자소서 기반 1 · 생기부 기반 1(질문 제목 글 그대로) · 종류 글자가 다름(목록) · 범위 밖 학생
  await sql`insert into science.iv_annotations values (${U(1)}, ${LINK.neu}, '자소서', ${T1}, '가상 답', 0, 'green', '가상 답 첨삭', '교사', ${T(19)}, ${T(19)}),
    (${U(2)}, ${LINK.neu}, '생기부', '📝 Q1. [가상 생기부 - 가상 중분류] 가상 생기부 소제목', '가상 답', 1, 'blue', '', '관리자', ${T(20)}, ${T(21)}),
    (${U(3)}, ${LINK.neu}, '가상종류', ${T1}, '가상 답', 0, 'red', '', '교사', ${T(22)}, ${T(22)}),
    (${U(4)}, ${LINK.out}, '자소서', ${T1}, '가상 답', 0, 'red', '', '교사', ${T(23)}, ${T(23)})`;
  await sql`insert into science.interview_practice (id, student_link, statement_questions_json, record_questions_json, base_version_ps, base_version_record, answers_json, created_at) values
    (${U(1)}, ${LINK.neu}, ${"```json\n" + JSON.stringify(Q) + "\n```"}, '', '자소서 최신버전', null, ${JSON.stringify({ [T1]: "가상 답 하나", "가상 없는 제목": "가상 답 고아", [T2]: "z".repeat(20001) })}, ${T(15)}),
    (${U(2)}, ${LINK.done}, '가상 JSON 아님', null, '', '', null, ${T(16)})`;
  // 한 학생에 생기부 글 둘: 만든 시각이 늦은 것(번호는 더 작음)을 옮김
  await sql`insert into science.parsed_records (id, student_link, parsed_content, created_at) values (${U(2)}, ${LINK.neu}, '가상 생기부 글 옛판', ${T(5)}),
    (${U(1)}, ${LINK.neu}, '가상 생기부 글 새판', ${T(6)}), (${U(3)}, ${LINK.rec}, '가상 생기부 글 겹침', ${T(7)})`;
  // 총점 글에는 🚨 없음(원본 그대로) · 끝낸 학생 채점의 지원학교는 학생 지원학교와 다름(목록) · 점수 글과 총점이 다름(목록)
  await sql`insert into science.record_basis values (${U(1)}, ${LINK.neu}, '인천과학고', '312.5', '가상 보고서', '{"가상": 1}', ${T(17)}),
    (${U(2)}, ${LINK.done}, '가상옛학교', '', '가상 보고서 둘', '가상 깨진{', ${T(18)})`;
  const schools = [{ name: "인천과학고", admissionYear: String(FUT), includeSpaces: false, questions: [{ label: "1", content: "가상 문항 1", limit: 1000, details: [{ title: "가상 세부", limit: 500 }] },
    { label: "2", content: "가상 문항 2", limit: "" }] }, { name: "경기북과학고", admissionYear: "", questions: [{ label: "1", content: "가상", limit: 800 }] }];
  // 같은 키 두 줄: sms_notice 는 늦은 줄만 옮기고 오래된 줄은 목록 · prompt_q_jasoso 는 가장 늦은 시각이 같아 옮기지 않고 둘 다 목록
  await sql`insert into science.settings values (${U(51)}, 'schools', ${JSON.stringify(schools)}, ${T(1)}), (${U(52)}, 'prompt_evaluate_common', '가상 채점 지시문', ${T(1)}),
    (${U(53)}, 'sms_notice', '가상 옛 안내 문구', ${T(1)}), (${U(54)}, 'sms_notice', '가상 안내 문구', ${T(2)}),
    (${U(55)}, 'prompt_checklist', '가상 체크 지시문', ${T(1)}), (${U(56)}, 'prompt_feedback', '가상 도움 지시문', ${T(1)}),
    (${U(57)}, 'prompt_q_jasoso', '가상 질문 지시문 가', ${T(3)}), (${U(58)}, 'prompt_q_jasoso', '가상 질문 지시문 나', ${T(3)}),
    (${U(59)}, 'prompt_pdf', '가상 PDF 지시문', ${T(1)}), (${U(60)}, 'centers', '["송도"]', ${T(1)})`;
  await sql`insert into storage.objects (bucket_id, name, metadata) values ('sci_student_records', 'gasang/s1.pdf', '{"size": 6}'), ('sci_student_records', 'gasang/orphan.pdf', '{"size": 3}'),
    ('sci_school_materials', ${ENC}, '{"size": 6}'), ('sci_school_materials', 'incheon_jinsan_exam_2026.pdf', '{"size": 5}'),
    ('sci_school_materials', 'readme.txt', '{"size": 1}'), ('sci_school_materials', 'misc_file.pdf', '{"size": 2}')`;
}
/** W-HUB: 6-7 이 먼저 넣은 같은 학생(등록 줄·빈 입시 칸·별칭) · 사람이 쓴 피드백 · 사람이 만든 학교 설정 */
async function setWhub() {
  await sql`delete from core.settings where key in ('admission_sms_notice')`;
  const [p] = await sql`insert into people.students (workspace_id, name, center_id, school_name, created_by, updated_by)
    values ('weiz', '가상생기부겹침', (select id from org.centers where workspace_id = 'weiz' and name = '송도'), '가상중', ${RECORD_BY}, ${RECORD_BY}) returning id`;
  await sql`insert into people.student_aliases (student_id, source, source_key) values (${p.id}, 'record', 'gasang-record-1')`;
  const [t] = await sql`insert into people.student_tracks (student_id, track, school_year, created_by, updated_by) values (${p.id}, 'sci', ${FUT}, ${RECORD_BY}, ${RECORD_BY}) returning id`;
  await sql`insert into admission.profiles (track_id, teacher_name, created_by, updated_by) values (${t.id}, '가상쌤', ${RECORD_BY}, ${RECORD_BY})`;
  await sql`insert into admission.essay_feedback (track_id, school_name, question_label, feedback, updated_by) values (${t.id}, '인천과학고', '1', '가상 W-HUB 피드백', 'owner@test.kr')`;
  await sql`insert into admission.essay_schools (workspace_id, school_name, include_spaces, updated_by) values ('weiz', '경기북과학고', true, 'owner@test.kr')`;
  return t.id as number;
}
/** 학생 링크 화면의 링크 확인(W-HUB 서버 함수 그대로)으로 열리는지 — 시험 뒤 되돌림 */
async function opens(link: string): Promise<boolean> {
  let r = false;
  await sql.begin(async (tx) => {
    await tx`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`;
    try { await studentAccess(tx as never, { link } as never); r = true; } catch { r = false; }
    throw new Error("rollback");
  }).catch(() => {});
  return r;
}

Deno.test("과학고 → W-HUB 입시 옮기기(6-12)", async (t) => {
  await setSource();
  const hadKey = (await sql`select 1 from core.settings where key = 'admission_link_key'`).length > 0;
  const recTrack = await setWhub();
  const data = await extract(job, URL);
  const opts = { school_years: schoolYearsOpt(`${PAST}-${FUT}`), gifted: "column" };
  const before = await counts();

  await t.step("원본 대조값: 학생 9 · 자소서 13 · 피드백 2 · AI 3 · 첨삭 2 · 답 첨삭 4 · 예상질문 2 · 생기부 글 3 · 채점 2 · 설정 10(같은 키 두 줄 2쌍) · 저장소 파일 6", () => {
    const n = Object.fromEntries(Object.entries(data.check).filter(([k]) => !k.startsWith("fp_")));
    eq(n, { rows: 56, student: 9, ps: 13, fb: 2, ai: 3, ann: 2, ivn: 4, iq: 2, parsed: 3, basis: 2, set: 10, obj: 6 });
    const iv = (data.rows as J[]).filter((r) => r.t === "ivn").map((r) => [r.kind, r.title === T1, r.occ, r.color]);
    eq(iv, [["ps", true, "0", "green"], ["record", false, "1", "blue"], [null, true, "0", "red"], ["ps", true, "0", "red"]], "종류 '자소서'→ps·'생기부'→record, 모르는 종류는 빈 값(넣지 않음)");
  });

  await t.step("옛 답 첨삭 표가 없는 DB(12-11 전)에서도 읽기가 멈추지 않고 0줄", async () => {
    await sql`alter table science.iv_annotations rename to iv_annotations_gasang`;
    try {
      const d0 = await extract(job, URL);
      eq([d0.check.ivn, d0.check.rows], [0, 52]);
    } finally {
      await sql`alter table science.iv_annotations_gasang rename to iv_annotations`;
    }
  });

  await t.step("명령 줄 run.ts 는 서버 연결(db.ts)을 불러오지 않음 — SUPABASE_DB_URL 없이 돌려도 표준 오류가 비어 있음(다른 시험이 출력을 JSON 으로 읽음)", async () => {
    const env = Deno.env.toObject();
    delete env.SUPABASE_DB_URL;
    const r = await new Deno.Command(Deno.execPath(), { args: ["run", "-A", "--config", "tools/migrate/deno.json", "tools/migrate/run.ts", "list"],
      cwd: new globalThis.URL("../../", import.meta.url), env, clearEnv: true, stdout: "piped", stderr: "piped" }).output();
    eq([r.code, new TextDecoder().decode(r.stderr)], [0, ""]);
    ok(new TextDecoder().decode(r.stdout).includes("sci"));
  });

  await t.step("파일 이름·총점 풀기(derive)", () => {
    eq([matNameOf(ENC), matKindOf(matNameOf(ENC))], [`${FUT} 인천과학고 입학요강.pdf`, "guide"]);
    eq([matNameOf("incheon_jinsan_exam_2026.pdf"), matKindOf("인천진산과학고 기출문항 2026.pdf"), matKindOf("misc file.pdf")], ["인천진산과학고 기출문항 2026.pdf", "exam", null]);
    eq([totalOf("312.5 🚨"), totalOf("가상"), totalOf("")], [{ total: 312.5, missing: true, bad: false }, { total: null, missing: false, bad: true }, { total: null, missing: false, bad: false }]);
  });

  await t.step("미리 보기: 쓰지 않음 · 범위 밖·애매한 학생·학년도 없음 · 링크 모양 · 깨진 줄 목록(옛 번호·까닭만)", async () => {
    const p = await preview(job, URL, data, opts) as J;
    eq(await counts(), before, "아무것도 쓰지 않음");
    eq(p.students, { new: 3, link: 1, review_dup: 2, review_year: 1, review_long: 1, skip_range: 1 });
    // 자르지 않음: W-HUB 칸 길이를 넘는 학생은 넣지 않고 칸 이름과 함께 목록 · 합불 값 바꾸기는 칸별 건수·옛 번호 · 20000자 넘는 답은 넣지 않고 목록
    eq([p.long_fields, p.value_changed, p.broken.iq_answer_too_long], [{ math_teacher: 1, student_memo: 1 }, { result_2nd: 1 }, 1]);
    ok(!p.review.some((r: J) => r.old_id === S.short && r.reason === "value_changed"), "옛 영재학교 결과 '-' 는 정한 규칙대로 빈 값(목록 아님)");
    ok(p.review.some((r: J) => r.old_id === S.done && r.reason === "gifted_bad"), "정한 값 밖('보류')은 넣지 않고 목록");
    const sk = await preview(job, URL, data, { ...opts, gifted: "skip" }) as J;
    eq([sk.value_changed, sk.review.some((r: J) => r.reason === "gifted_bad")], [{ result_2nd: 1 }, false], "skip 이면 영재학교 결과는 목록에서 뺌(옮기지 않음)");
    eq([p.match.same_center, p.match.linked_by, p.match.review_match_by], ["stop", { school: 1 }, {}], "잇기 옵션 기본 = 멈춤 · 까닭별 개수");
    eq(p.review.find((r: J) => r.old_id === S.lng).fields, ["math_teacher", "student_memo"]);
    eq(p.review.find((r: J) => r.old_id === S.neu && r.reason === "value_changed").fields, ["result_2nd"]);
    eq(p.hidden_in_student_list, 1, "옛 숨김 새 학생은 [학생] 목록에 사용 중으로 들어감(입시 등록 줄만 끝냄) — 수를 냄");
    eq(p.links, { ok: 3, bad_shape: 1, empty: 0 });
    eq([p.record_pdf.linked, p.record_pdf.not_in_old_store, p.record_pdf.bytes, p.tracks_done], [1, 0, 6, 2]);
    eq(p.rows.ps, { in: 8, bad_label: 1, orphan: 1, skip_range: 1, review_dup: 1, no_time: 1 });
    eq([p.rows.ai, p.rows.ann, p.rows.iq, p.rows.parsed], [{ in: 2, bad_type: 1 }, { in: 1, bad_color: 1 }, { in: 1, broken: 1 }, { in: 2, dup: 1 }]);
    eq(p.rows.ivn, { in: 2, bad_kind: 1, skip_range: 1 }, "답 첨삭: 넣을 2 · 종류 글자가 다름 1 · 범위 밖 학생 1");
    eq([p.rows.set, p.rows.obj], [{ in: 4, not_moved: 3, dup_older: 1, dup_tie: 2 }, { in: 2, ref: 2, not_pdf: 1, kind_unknown: 1 }]);
    eq([p.gifted.by_value, p.gifted.to_final, p.gifted.to_empty, p.gifted.bad, p.gifted.mode], [{ "합": 1, "불": 1, "보류": 1, "대기": 5, "-": 1 }, { "합": 1, "불": 1 }, 6, 1, "column"],
      "옛 영재학교 결과: 값별 학생 수 · 영재학교 최종으로 넣을 값별 수 · 빈 값으로 둘 수 · 넣지 않을 수");
    eq([p.score_ai, p.basis_target_differs], [{ missing_mark: 1, differs: 1, without_basis: 1 }, 1], "🚨 는 학생 점수 글에서 · 점수 글과 총점이 다른 채점 · 채점 없는 점수 글 · 지원학교가 다른 채점");
    eq([p.broken.iq_questions, p.broken.iq_answer_no_question, p.broken.basis_details, p.broken.lock_column_missing], [1, 1, 1, 0]);
    const rv = p.review.map((r: J) => `${r.kind}:${r.old_id}:${r.reason}`);
    for (const x of [`student:${S.dupA}:review_dup`, `student:${S.noy}:review_year`, `link:${S.short}:link_bad_shape`, `ps:${U(12)}:bad_label`, `ps:${U(13)}:orphan`, `ps:${U(16)}:no_time`, `ai:${U(3)}:bad_type`, `iq:${U(2)}:broken`,
      `set:sms_notice#${U(53)}:dup_older`, "set:prompt_q_jasoso:dup_tie", `set:prompt_q_jasoso#${U(57)}:dup_tie`, `basis:${U(2)}:score_ai_differs`, `basis:${U(2)}:target_differs`,
      `student:${S.rec}:score_without_basis`, `student:${S.lng}:review_long`, `student:${S.neu}:value_changed`, `iq:${U(1)}:answer_too_long`, `ivn:${U(3)}:bad_kind`]) {
      ok(rv.includes(x), x);
    }
    ok(!hasName(JSON.stringify(p)), "미리 보기에 이름·글 없음");
    const all = await preview(job, URL, data, {}) as J;
    eq([all.students.new, all.students.skip_range, typeof all.school_years], [4, undefined, "string"], "범위를 안 주면 모두 미리 보기만");
  });

  await t.step("넣기는 옮길 학년도(--school-years)와 영재 결과 처리(--gifted)가 꼭 있어야 함 · 시험 실행은 되돌림", async () => {
    await rejects(load(job, URL, data, { apply: true, runBy: "test", opts: {} }), /school-years/);
    await rejects(load(job, URL, data, { apply: true, runBy: "test", opts: { school_years: opts.school_years } }), /--gifted=skip/);
    await rejects(load(job, URL, data, { apply: true, runBy: "test", opts: { ...opts, gifted: "가상" } }), /--gifted=column/);
    eq(await counts(), before);
    const sk = await loadOver(1, job, URL, data, { apply: false, runBy: "test", opts: { ...opts, gifted: "skip" } }) as J;
    eq([sk.report.gifted, sk.report.gifted_moved, sk.report.gifted_not_moved, sk.report.gifted_bad], ["skip", 0, 2, 0], "skip 이면 옮기지 않은 학생 수(합·불)를 결과에");
    eq(await counts(), before);
    await loadOver(1, job, URL, data, { apply: false, runBy: "test", opts });
    eq(await counts(), before);
  });

  await t.step("중간 실패면 전부 안 들어감(대조가 어긋나면 한 트랜잭션 되돌림)", async () => {
    // 넣는 도중 값이 바뀌는 잘못을 흉내(시험 표 트리거) — 사람이 고친 줄은 이제 '부딪힘'으로 원본 값으로 세므로 대조를 어긋나게 하지 않는다(따라잡기 시험 catchup_test.ts)
    await sql.unsafe(`create or replace function pg_temp.gasang_bug() returns trigger language plpgsql as $f$ begin new.content := new.content || '!'; return new; end $f$;
      create trigger gasang_bug before insert on admission.essays for each row when (new.legacy_key = '${REF.ps + U(1)}') execute function pg_temp.gasang_bug();`);
    try {
      await rejects(load(job, URL, data, { apply: true, runBy: "test", opts }), (e: Error) => !hasName(e.message) && /대조 불일치/.test(e.message) && /"fp_ps"/.test(e.message));
    } finally {
      await sql`drop trigger gasang_bug on admission.essays`;
    }
    eq(await counts(), before, "학생·이력·링크 줄 하나도 남지 않음");
  });

  const u = new globalThis.URL(URL), other = new globalThis.URL(URL); // 옛 자료와 W-HUB 가 같은 시험 DB 라, 같은 곳 막기에 걸리지 않게 호스트 이름만 다르게
  other.hostname = u.hostname === "localhost" ? "127.0.0.1" : "localhost";
  const go = async (cmd: string[], ...more: string[]) => {
    const r = await new Deno.Command(Deno.execPath(), { args: ["run", "-A", "--config", "tools/migrate/deno.json", "tools/migrate/run.ts", ...cmd, "sci", `--school-years=${PAST}-${FUT}`, "--gifted=column", ...more],
      cwd: new globalThis.URL("../../", import.meta.url), env: { SOURCE_DB_URL: other.toString(), TARGET_DB_URL: URL }, stdout: "piped", stderr: "piped" }).output();
    const out = new TextDecoder().decode(r.stdout) + new TextDecoder().decode(r.stderr);
    ok(!hasName(out), "출력에 이름 없음");
    return { code: r.code, out };
  };
  const why = "--conflict-reason=가상 원장님 확인", APPLY = ["run", "--apply"];
  const over = ["--allow-conflicts=1", why];
  await t.step("명령 줄: 부딪힘이 있으면 미리 보기·시험 실행·넣기 모두 멈춤(수와 예) · 줄 수와 까닭을 함께 줘야 넘어감", async () => {
    const runs = async () => (await one("select count(*)::int as n from core.migration_runs")).n, c0 = await counts(), n0 = await runs();
    for (const r of await Promise.all([go(["plan"]), go(["run"]), go(APPLY)])) {
      ok(r.code === 1 && new RegExp(`부딪힘\\(conflict\\) 1줄 — fb 1\\. 예: fb:${U(2)}`).test(r.out) && !/완료:/.test(r.out), r.out);
    }
    const bad = await Promise.all([go(APPLY, "--allow-conflicts=1"), go(APPLY, why), go(APPLY, "--allow-conflicts=2", why)]);
    ok(bad.every((r) => r.code === 1 && /아무것도 (하지|넣지) 않았습니다/.test(r.out)) && /수가 다릅니다/.test(bad[2].out), bad.map((r) => r.out).join("\n"));
    eq([await counts(), await runs()], [c0, n0], "멈춘 동안 아무것도 바뀌지 않음");
    const [p, d] = await Promise.all([go(["plan"], ...over), go(["run"], ...over)]);
    ok(p.code === 0 && /부딪힘 1줄을 넘깁니다/.test(p.out) && d.code === 0 && /시험 실행\(되돌림\) 완료/.test(d.out), p.out + d.out);
    eq(await runs(), n0);
  });

  await t.step("넣기: 새 학생 3 · 6-7 학생에 잇기 · 끝냄 2 · 깨진 줄은 넣지 않음 · 사람이 쓴 피드백·학교 설정은 덮지 않음", async () => {
    const r = await loadOver(1, job, URL, data, { apply: true, runBy: "test", opts }) as J;
    eq([r.report.students_new, r.report.tracks_new, r.report.tracks_done, r.report.profiles_filled, r.report.essays, r.report.record_files, r.report.diags],
      [3, 3, 2, 1, 8, 2, 2]);
    eq([r.report.interviews, r.report.answers, r.report.schools, r.report.materials, r.report.access_rows], [1, 1, 1, 2, 2]);
    eq([r.report.iv_annotations, r.report.rows.ivn], [2, { in: 2, bad_kind: 1, skip_range: 1 }]);
    const neuTrack = (await one(`select t.id::int as id from people.student_tracks t join people.student_aliases a on a.student_id = t.student_id and a.source_key = '${LINK.neu}' where t.track = 'sci'`)).id;
    eq((await one(`select count(distinct track_id)::int n, min(track_id)::int t, bool_and(workspace_id = 'weiz') w from admission.interview_annotations where legacy_key like '${REF.ivn}%'`)),
      { n: 1, t: neuTrack, w: true }, "답 첨삭은 그 학생의 과학고 등록 줄에");
    eq((await ivRows()).map((x) => [x.legacy_key, x.kind, x.question_title === T1, x.quote, x.occurrence, x.color, x.memo, x.ver, x.created_by, x.updated_by]),
      [[REF.ivn + U(1), "ps", true, "가상 답", 0, "green", "가상 답 첨삭", 1, BY, BY], [REF.ivn + U(2), "record", false, "가상 답", 1, "blue", "", 1, BY, BY]],
      "종류·질문 제목·문장·몇 번째·색·메모 그대로(쓴 사람 = 옮기기)");
    eq([r.report.rows.fb, r.report.rows.set], [{ in: 1, conflict: 1 }, { in: 4, not_moved: 3, dup_older: 1, dup_tie: 2 }]);
    eq([r.report.gifted, r.report.gifted_moved, r.report.gifted_not_moved, r.report.gifted_bad], ["column", 2, 0, 1], "옛 영재학교 결과를 영재학교 최종으로(대기·'-' 는 빈 값, '보류'는 넣지 않음)");
    eq((await sql`select a.source_key, p.gifted_school, p.gifted_1st, p.gifted_2nd, p.gifted_final, p.result_1st from people.student_aliases a
      join people.student_tracks t on t.student_id = a.student_id and t.track = 'sci'
      join admission.profiles p on p.track_id = t.id where a.source = 'sci' and a.source_key like 'id:%' order by a.source_key`).map((x) => [x.gifted_school, x.gifted_1st, x.gifted_2nd, x.gifted_final, x.result_1st]),
      [["", "", "", "합", "합"], ["", "", "", "", "불"], ["", "", "", "", ""], ["", "", "", "불", ""]],
      "새(합)·끝(보류 → 넣지 않음)·짧은('-')·6-7(불) 학생 순서: 영재학교 최종만 채우고 지원학교·1차·2차는 빈 값, 과학고 칸은 지금 규칙 그대로");
    eq((await one(`select value from core.settings where key = 'admission_sms_notice'`)).value, "가상 안내 문구", "같은 키 두 줄이면 고친 시각이 늦은 줄");
    eq((await one(`select count(*)::int n from ai.prompts where created_by = '${BY}' and key = 'iq_ps'`)).n, 0, "가장 늦은 시각이 같은 키는 옮기지 않음");
    eq((await one(`select missing_terms, total::float8 as total from admission.diagnoses where legacy_key = '${REF.basis}${U(1)}'`)), { missing_terms: true, total: 312.5 },
      "🚨 는 총점 글이 아니라 학생 점수 글(record_score_ai)에서 — 원본이 거기에만 적음");
    eq((await one(`select parsed_text from admission.record_files f join people.student_aliases a on a.student_id = f.student_id and a.source_key = '${LINK.neu}'`)).parsed_text,
      "가상 생기부 글 새판", "생기부 글은 만든 시각이 가장 늦은 것(번호 순서가 아님)");
    ok(!hasName(JSON.stringify(r)), "결과에 이름 없음");
    eq((await one(`select count(*)::int n from people.student_aliases where source = 'sci' and source_key = 'id:${S.lng}'`)).n, 0, "칸 길이를 넘는 학생은 넣지 않음(잘라 넣지 않음)");
    eq((await one(`select count(*)::int n from admission.interview_answers where length(answer) >= 20000`)).n, 0, "20000자 넘는 답은 잘라 넣지 않음");
    eq((await one(`select feedback from admission.essay_feedback where track_id = ${recTrack}`)).feedback, "가상 W-HUB 피드백");
    const p = await one(`select p.teacher_name, p.essay_status, p.updated_by, (select count(*) from people.student_tracks x where x.student_id = t.student_id)::int as n
      from admission.profiles p join people.student_tracks t on t.id = p.track_id where p.track_id = ${recTrack}`);
    eq([p.teacher_name, p.essay_status, p.updated_by, p.n], ["가상쌤", "작성중", BY, 1], "6-7 학생은 같은 학생·같은 등록 줄, 빈 과학고 칸만 채움");
    eq((await sql`select school_name, question_label, writer from admission.essays e join people.student_tracks t on t.id = e.track_id
      join people.student_aliases a on a.student_id = t.student_id and a.source_key = ${LINK.neu} order by e.saved_at, e.id`).map((x) => x.question_label + (x.school_name ? "@" : "") + x.writer),
      ["1@학생", "1@선생님", "1@학생", "2@", "2@학생", "2학생"], "저장 이력은 시각·옛 번호 순서 그대로(꼬리표 없는 옛 글은 학교 빈 값)");
    const [nt] = await sql`select t.status, p.essay_teacher_lock, p.result_2nd from people.student_tracks t join admission.profiles p on p.track_id = t.id
      join people.student_aliases a on a.student_id = t.student_id and a.source_key = ${LINK.neu}`;
    eq([nt.status, nt.essay_teacher_lock, nt.result_2nd], ["active", true, ""]);
  });

  await t.step("전수 대조 차이 0 · W-HUB 계산과 다른 옛 총점은 목록만", async () => {
    const r = await compareSci(sql, data);
    eq(r.diffs, {}, JSON.stringify(r.examples));
    eq([r.students, r.essays, r.feedback, r.ai, r.annotations, r.interviews, r.answers, r.record_files, r.diags, r.schools, r.materials], [4, 8, 1, 2, 1, 1, 1, 2, 2, 1, 2]);
    eq(r.iv_annotations, 2, "답 첨삭 2줄 전수 대조");
    eq(r.recalc, [U(1).slice(0, 8)]);
    ok(!hasName(JSON.stringify(r)));
  });

  await t.step("옛 링크: 모양이 맞고 진행 중이면 열림 · 끝낸 학생·모양 다른 값은 닫힘 · 새 링크도 W-HUB 와 같은 값", async () => {
    eq([await opens(LINK.neu), await opens(LINK.rec), await opens(LINK.done), await opens(LINK.short), await opens(LINK.out)], [true, true, false, false, false]);
    eq([await opens(LINK.neu.toLowerCase()), await opens(LINK.neu.toUpperCase())], [false, false], "대소문자 섞인 옛 링크는 글자 그대로만(대소문자만 다른 값은 닫힘)");
    for (const a of await sql`select id::int as id, token_hash from people.student_access where created_by = ${BY}`) {
      eq(await sha256(await linkToken(sql as never, a.id)), a.token_hash, "옮기기가 만든 줄의 지문 = W-HUB 링크 값의 지문");
    }
  });

  await t.step("명령 줄: 줄 수와 까닭을 주면 부딪힌 줄만 빼고 넣고, 까닭이 실행 기록에 남음", async () => {
    const a = await go(APPLY, ...over);
    ok(a.code === 0 && /반영 완료/.test(a.out), a.out);
    eq((await one("select detail->'allow_conflicts' as a from core.migration_runs order by id desc limit 1")).a, { n: 1, reason: "가상 원장님 확인" });
    eq((await one("select feedback from admission.essay_feedback where updated_by = 'owner@test.kr'")).feedback, "가상 W-HUB 피드백", "사람이 쓴 피드백은 덮지 않음");
  });

  await t.step("두 번 넣어도 같음", async () => {
    const c = await counts(), iv = await ivRows();
    const r = await loadOver(1, job, URL, data, { apply: true, runBy: "test", opts }) as J;
    eq(await counts(), c);
    eq(await ivRows(), iv, "답 첨삭: 같은 줄 번호·ver 그대로(legacy_key 로 다시 넣지 않음)");
    eq(r.report.catchup.by_type.ivn, { same: 2 });
    eq((await compareSci(sql, data)).diffs, {});
  });

  await t.step("답 첨삭 따라잡기: 옮기기만 손댄 줄은 옛 새 값으로(ver 올림) · 선생님이 고친 줄은 덮지 않음(부딪힘) · 대조 차이 0", async () => {
    await sql`update admission.interview_annotations set memo = '가상 선생님 고침', ver = ver + 1, updated_by = '가상선생님@test.kr', updated_at = now() where legacy_key = ${REF.ivn + U(2)}`;
    await sql`update science.iv_annotations set memo = memo || ' 고침', color = 'red' where id in (${U(1)}, ${U(2)})`;
    try {
      const d2 = await extract(job, URL);
      const p = await preview(job, URL, d2, opts) as J;
      eq(p.catchup.by_type.ivn, { fix: 1, conflict: 1 });
      ok(p.catchup.conflicts.includes(`ivn:${U(2)}`));
      const r = await loadOver(2, job, URL, d2, { apply: true, runBy: "test", opts }) as J;
      eq(r.report.catchup.by_type.ivn, { fix: 1, conflict: 1 });
      eq((await ivRows()).map((x) => [x.color, x.memo, x.ver, x.updated_by]), [["red", "가상 답 첨삭 고침", 2, BY], ["blue", "가상 선생님 고침", 2, "가상선생님@test.kr"]]);
      eq((await compareSci(sql, d2)).diffs, {});
      eq((await loadOver(2, job, URL, d2, { apply: true, runBy: "test", opts }) as J).report.catchup.by_type.ivn, { same: 1, conflict: 1 }, "다시 넣으면 그대로");
    } finally {
      await sql`update science.iv_annotations set memo = left(memo, length(memo) - 3) where memo like '% 고침'`;
      await sql`update science.iv_annotations set color = case id when ${U(1)} then 'green' else 'blue' end where id in (${U(1)}, ${U(2)})`;
    }
  });

  await t.step("저장소 파일(--job=sci): 생기부 1 · 입학요강·기출 2 · 줄에 이어지지 않은 옛 파일은 건수만", async () => {
    const port = () => { const l = Deno.listen({ port: 0 }); const p = (l.addr as Deno.NetAddr).port; l.close(); return p; };
    const oldS = serveStorage(port()), newS = serveStorage(port());
    try {
      const enc = (s: string) => new TextEncoder().encode(s);
      oldS.files.set("sci_student_records/gasang/s1.pdf", enc("%PDF-1")); oldS.files.set("sci_student_records/gasang/orphan.pdf", enc("%PD"));
      oldS.files.set(`sci_school_materials/${ENC}`, enc("%PDF-5")); oldS.files.set("sci_school_materials/incheon_jinsan_exam_2026.pdf", enc("%PDF-"));
      oldS.files.set("sci_school_materials/readme.txt", enc("x")); oldS.files.set("sci_school_materials/misc_file.pdf", enc("%P"));
      const rules = FILE_JOBS.sci.rules, src = { url: oldS.url, key: FAKE_KEY }, dst = { url: newS.url, key: FAKE_KEY };
      eq(await unlinkedOf(data, src, rules), { sci_student_records: 1, sci_school_materials: 0 });
      const pairs = await pairsOf(sql, data, rules);
      eq(pairs.map((p) => p.kind).sort(), ["생기부", "입학요강·기출", "입학요강·기출"]);
      eq((await copyFiles(pairs, src, dst, false)).missing, 3);
      const c = await copyFiles(pairs, src, dst, true);
      eq([c.copied, c.verified, c.old_missing, c.size_note], [3, 3, 0, 0]);
      eq((await copyFiles(pairs, src, dst, true)).same, 3);
      for (const p of pairs) eq(rules.filter((u) => u.newBucket === p.to[0]).map((u) => oldIdOf(u, p.to[1])), [p.old_id], "올린 파일 되돌리기 자리 = 옮기기가 정한 자리");
      ok([...newS.files.keys()].every((k) => k.startsWith("records/") || k.startsWith("materials/")));
    } finally {
      await oldS.close(); await newS.close();
    }
  });

  await t.step("저장소 파일: 못 올리는 파일(한도 넘음·PDF 아님)은 건너뛰어 따로 세고, 한 파일이 실패해도 나머지를 끝까지 올림(실서버 400 멈춤)", async () => {
    const port = () => { const l = Deno.listen({ port: 0 }); const p = (l.addr as Deno.NetAddr).port; l.close(); return p; };
    const enc = (s: string) => new TextEncoder().encode(s), rules = FILE_JOBS.sci.rules, pairs = await pairsOf(sql, data, rules);
    const fill = (s: ReturnType<typeof serveStorage>, recPdf: string, matA: string) => {
      s.files.set("sci_student_records/gasang/s1.pdf", enc(recPdf)); s.files.set(`sci_school_materials/${ENC}`, enc(matA));
      s.files.set("sci_school_materials/incheon_jinsan_exam_2026.pdf", enc("%PDF-1.7 가상 기출"));
    };
    // ① 생기부 올리기를 보관함이 400 으로 거절(오류 글에 경로가 섞여 옴) · 입학요강 하나는 PDF 아님 → 나머지 하나는 끝까지 올라감
    const oldA = serveStorage(port()), newA = serveStorage(port());
    const ac = new AbortController(), pport = port();
    Deno.serve({ port: pport, signal: ac.signal, onListen: () => {} }, async (req) => {
      const u = new globalThis.URL(req.url), p = decodeURIComponent(u.pathname); // URL 은 이 파일에서 DB 주소
      if (req.method === "PUT" && p.includes("/object/upload/sign/records/")) {
        await req.body?.cancel();
        return new Response(JSON.stringify({ statusCode: "400", error: "Payload too large", message: `The object exceeded the maximum allowed size: ${p.split("/sign/")[1]}` }), { status: 400 });
      }
      return fetch(newA.url + u.pathname + u.search, { method: req.method, headers: req.headers, body: req.body });
    });
    try {
      fill(oldA, "%PDF-1 가상 생기부", "가상 PDF 아님");
      const src = { url: oldA.url, key: FAKE_KEY }, dst = { url: `http://localhost:${pport}`, key: FAKE_KEY };
      const c = await copyFiles(pairs, src, dst, true);
      eq([c.failed, c.not_pdf, c.too_big, c.copied, c.verified], [1, 1, 0, 1, 1], JSON.stringify(c));
      eq(c.errors.length, 1);
      ok(c.errors[0].includes("400") && c.errors[0].includes("Payload too large"), c.errors[0]);
      const recTo = pairs.find((p) => p.kind === "생기부")!.to[1];
      ok(!c.errors[0].includes(recTo) && !c.errors[0].includes(FAKE_KEY), "오류 글에 경로·키 없음 " + c.errors[0]);
      ok(c.examples.some((x) => /PDF 가 아님 · 크기 \d+바이트/.test(x)) && c.examples.every((x) => !x.includes("gasang") && !x.includes("incheon")), "예시는 옛 번호·크기만 " + JSON.stringify(c.examples));
      eq([...newA.files.keys()].filter((k) => k.startsWith("materials/")).length, 1, "실패 뒤에도 다음 파일을 올림");
    } finally {
      ac.abort(); await oldA.close(); await newA.close();
    }
    // ② W-HUB 저장소 한도보다 큰 생기부: 올려 보지 않고 too_big · check 와 copy 가 같은 수
    const oldB = serveStorage(port()), newB = serveStorage(port());
    try {
      fill(oldB, "%PDF-1 가상 생기부(한도 넘음)", "%PDF-1 가상 요강");
      newB.buckets.set("records", { public: false, limit: 10, mime: ["application/pdf"] });
      const src = { url: oldB.url, key: FAKE_KEY }, dst = { url: newB.url, key: FAKE_KEY };
      const k = await copyFiles(pairs, src, dst, false);
      eq([k.too_big, k.missing, k.failed], [1, 2, 0]);
      const c = await copyFiles(pairs, src, dst, true);
      eq([c.too_big, c.not_pdf, c.failed, c.copied, c.verified], [1, 0, 0, 2, 2], JSON.stringify(c));
      ok(c.examples.some((x) => /크기 \d+바이트 > 한도 10바이트/.test(x)), JSON.stringify(c.examples));
      ok(![...newB.files.keys()].some((k) => k.startsWith("records/")), "한도 넘는 파일은 올리지 않음");
    } finally {
      await oldB.close(); await newB.close();
    }
  });

  await t.step("저장소 파일(검수 K7 PR #78 중간 1·2): 결과 칸이 겹치지 않음(합 = 짝 수) · 오류 글에 경로(인코딩 포함)·주소·키가 남지 않음", async () => {
    const port = () => { const l = Deno.listen({ port: 0 }); const p = (l.addr as Deno.NetAddr).port; l.close(); return p; };
    const enc = (s: string) => new TextEncoder().encode(s), rules = FILE_JOBS.sci.rules, pairs = await pairsOf(sql, data, rules);
    const kinds = (c: Record<string, unknown>, apply: boolean) => ["same", "differs", "old_missing", "too_big", "not_pdf", "failed", apply ? "copied" : "missing"]
      .reduce((n, k) => n + Number(c[k] ?? 0), 0);
    const oldC = serveStorage(port()), newC = serveStorage(port());
    oldC.files.set("sci_student_records/gasang/s1.pdf", enc("%PDF-1 가상 생기부")); oldC.files.set(`sci_school_materials/${ENC}`, enc("%PDF-1 가상 요강"));
    oldC.files.set("sci_school_materials/incheon_jinsan_exam_2026.pdf", enc("%PDF-1.7 가상 기출"));
    // 대리 서버: 생기부 올리기 = 400(오류 글에 경로를 날것·인코딩 둘 다 섞음) · 기출은 올린 뒤 다시 받기(확인)에서 500
    const ac = new AbortController(), pport = port(), gets = new Map<string, number>();
    let failGet: string | undefined;
    Deno.serve({ port: pport, signal: ac.signal, onListen: () => {} }, async (req) => {
      const u = new globalThis.URL(req.url), p = decodeURIComponent(u.pathname);
      if (req.method === "PUT" && p.includes("/object/upload/sign/records/")) {
        await req.body?.cancel();
        const path = p.split("/sign/records/")[1];
        return new Response(JSON.stringify({ statusCode: "400", error: "Bad", message: `rejected ${encodeURIComponent(path)} at ${req.url}` }), { status: 400 });
      }
      if (req.method === "GET" && p.includes("/object/materials/")) { // 처음 올린 기출 하나만: 올린 뒤 다시 받기에서 500
        const n = (gets.get(p) ?? 0) + 1; gets.set(p, n);
        if (n >= 2 && (failGet ??= p) === p) return new Response(JSON.stringify({ error: "boom" }), { status: 500 });
      }
      return fetch(newC.url + u.pathname + u.search, { method: req.method, headers: req.headers, body: req.body });
    });
    try {
      const src = { url: oldC.url, key: FAKE_KEY }, dst = { url: `http://localhost:${pport}`, key: FAKE_KEY };
      const c = await copyFiles(pairs, src, dst, true) as unknown as Record<string, unknown> & { errors: string[] };
      eq(kinds(c, true), pairs.length, "copy: 칸 합 = 짝 수(실패가 missing 에 겹쳐 세지지 않음) " + JSON.stringify(c));
      eq([c.failed, c.copied], [2, 1], JSON.stringify(c));
      const recTo = pairs.find((p) => p.kind === "생기부")!.to[1];
      for (const e of c.errors) {
        ok(!e.includes(recTo) && !e.includes(encodeURIComponent(recTo)) && !e.includes(String(pport)) && !e.includes(FAKE_KEY), "오류 글에 경로·인코딩 경로·주소·키 없음 " + e);
      }
      // 옛 저장소에 닿지 못함(주소가 오류 글에 섞이는 길): 파일마다 실패로 세고 멈추지 않음, 주소는 지움
      const deadPort = port(), dead = { url: `http://localhost:${deadPort}`, key: FAKE_KEY };
      const d = await copyFiles(pairs, dead, { url: newC.url, key: FAKE_KEY }, false) as unknown as Record<string, unknown> & { errors: string[] };
      eq([d.failed, kinds(d, false)], [pairs.length, pairs.length], JSON.stringify(d));
      ok(d.errors.length > 0 && d.errors.every((e) => !e.includes(String(deadPort))), "닿지 못한 주소가 오류 글에 없음 " + JSON.stringify(d.errors));
      // 저장소 한도 읽기가 500 이면 조용히 18MB 로 넘기지 않고 멈춤 · 저장소 한도가 서버 규칙보다 넓어도 서버 규칙(30MB)으로 거름(검수 K7 낮음 2)
      const bad = port(), ac2 = new AbortController();
      Deno.serve({ port: bad, signal: ac2.signal, onListen: () => {} }, () => new Response("{}", { status: 500 }));
      await rejects(() => copyFiles(pairs, src, { url: `http://localhost:${bad}`, key: FAKE_KEY }, false), /한도를 읽지 못했습니다\(500\)/);
      ac2.abort();
      newC.buckets.set("records", { public: false, limit: 50 * 1024 * 1024, mime: ["application/pdf"] });
      oldC.files.set("sci_student_records/gasang/s1.pdf", new Uint8Array(31 * 1024 * 1024).fill(32).map((x, i) => (i < 5 ? "%PDF-".charCodeAt(i) : x)));
      eq((await copyFiles(pairs, src, { url: newC.url, key: FAKE_KEY }, false)).too_big, 1, "50MB 저장소여도 31MB 생기부는 서버 규칙(30MB)으로 too_big");
    } finally {
      ac.abort(); await oldC.close(); await newC.close();
    }
    // 가림 함수: 2~3글자 조각(학생 이름)·인코딩·주소·token 을 모두 지움
    const path = "가상/김철수/ab/가상 파일.pdf", msg = `no 김철수 ${encodeURIComponent("김철수")} ${encodeURIComponent(path)} ${path} ab https://x.example/a?token=zz key1`;
    const r = redact(msg, ["key1"], [path]);
    for (const bad of ["김철수", encodeURIComponent("김철수"), encodeURIComponent(path), "x.example", "zz", "key1", " ab "]) ok(!r.includes(bad), `${bad} 가 남음: ${r}`);
    // PDF 판정 = 서버(앞 1024바이트 안에 '%PDF-' 통째로): 하이픈 없는 '%PDF' 는 아님 · 1019 번째에서 시작하면 PDF · 1020 에서 시작하면 서버처럼 아님
    const at = (n: number) => { const b = new Uint8Array(n + 8).fill(32); b.set(new TextEncoder().encode("%PDF-1.4"), n); return b; };
    eq([isPdf(new TextEncoder().encode("<html>%PDF</html>")), isPdf(at(0)), isPdf(at(1019)), isPdf(at(1020))], [false, true, true, false]);
  });

  await t.step("되돌리기: 넣은 것만 · 학생이 고친 답이 남은 학생은 통째로 남김 · 6-7 입시 칸은 처음 값으로 · 원래 있던 것은 그대로", async () => {
    await sql`update admission.interview_answers set answer = '가상 학생이 고친 답', updated_at = now() where question_title = ${T1}`;
    // 선생님이 진행 중 학생(neu)에게 [새 링크 만들기] → 옮기기가 만든 줄은 만료(막힌 표시)되고 선생님 줄이 생김 → 옛 링크 닫힘
    const neuSid = (await one(`select student_id::text as s from people.student_aliases where source = 'sci' and source_key = '${LINK.neu}'`)).s;
    const fresh = (await essayToken(sql as never, neuSid, "가상선생님@test.kr", true))!.token;
    const links = [LINK.neu, LINK.rec, LINK.done, LINK.short, LINK.out, fresh];
    const was: boolean[] = [];
    for (const l of links) was.push(await opens(l));
    eq(was, [false, true, false, false, false, true], "새 링크를 만들면 옛 링크는 닫힘");
    const r = await undo(job, URL, true) as J;
    const now: boolean[] = [];
    for (const l of links) now.push(await opens(l));
    ok(links.every((_, i) => was[i] || !now[i]), `되돌리기 뒤에 닫혀 있던 링크가 열리면 안 됨: ${JSON.stringify([was, now])}`);
    eq([now[0], now[5]], [false, true], "선생님이 막은 옛 링크는 닫힌 채 · 선생님이 만든 새 링크는 그대로");
    eq([r.access_rows_removed, r.access_rows_kept], [1, 1], "남기는 학생의 링크 줄(막힌 표시)은 남기고, 남기지 않는 학생의 살아 있는 줄만 지움");
    eq([r.answers_kept_by_people, r.interviews_kept, r.essays_removed, r.feedback_removed, r.ai_removed, r.annotations_removed], [1, 1, 8, 1, 2, 1]);
    eq([r.iv_annotations_removed, r.iv_annotations_kept_by_people], [1, 1], "답 첨삭: 옮기기 줄은 지우고 선생님이 고친 줄은 남김");
    eq((await ivRows()).map((x) => x.legacy_key), [REF.ivn + U(2)]);
    eq([r.record_files_removed, r.diags_removed, r.materials_removed, r.schools_removed, r.sms_removed, r.prompts_removed], [2, 2, 2, 1, 1, 2]);
    eq([r.profiles_removed, r.profiles_reset, r.profiles_kept, r.tracks_removed, r.tracks_kept, r.students_removed, r.students_kept, r.students_kept_whole], [2, 1, 1, 2, 1, 2, 1, 1]);
    eq(await one(`select count(*)::int as tracks, count(p.track_id)::int as profiles, count(distinct a.id)::int as aliases from people.student_aliases a
      join people.student_tracks t on t.student_id = a.student_id and t.track = 'sci' left join admission.profiles p on p.track_id = t.id where a.source_key = '${LINK.neu}'`),
      { tracks: 1, profiles: 1, aliases: 1 }, "학생이 고친 답이 남은 학생은 등록 줄·입시 칸·옛 링크 별칭까지 그대로(입시 목록에서 열림)");
    const p = await one(`select teacher_name, essay_status, updated_by from admission.profiles where track_id = ${recTrack}`);
    eq([p.teacher_name, p.essay_status, p.updated_by], ["가상쌤", "작성전", RECORD_BY]);
    eq((await one(`select gifted_final from admission.profiles where track_id = ${recTrack}`)).gifted_final, "", "채운 영재학교 최종도 처음 값(빈 값)으로");
    eq((await one(`select count(*)::int n from admission.essay_schools where school_name = '경기북과학고'`)).n, 1, "사람이 만든 학교 설정은 그대로");
    eq((await one(`select count(*)::int n from people.student_aliases where source = 'record'`)).n, 1, "6-7 별칭은 그대로");
    // PR #60 재검수 2: 6-7 로 먼저 들어온 학생에 남은 것은 6-7 자료뿐(과학고 입시 자료 없음) → 과학고 별칭은 지우고, 6-7 등록 줄·학생은 그대로
    eq(await one(`select (select count(*) from people.student_aliases a where a.source = 'sci' and a.student_id = r.student_id)::int as sci_aliases,
      (select count(*) from people.student_tracks t where t.id = ${recTrack})::int as rec_tracks from people.student_aliases r where r.source = 'record'`),
      { sci_aliases: 0, rec_tracks: 1 }, "6-7 학생: 과학고 별칭만 지움");
  });

  await t.step("다시 넣고 6-7 학생에게 선생님이 새 링크를 만든 뒤 되돌리기: 남는 학생의 6-7 입시 칸은 처음 값으로 되돌리지 않음 · 막힌 줄 남김 · 옛 링크 닫힌 채", async () => {
    await loadOver(3, job, URL, data, { apply: true, runBy: "test", opts });
    const p0 = await one(`select essay_status, updated_by from admission.profiles where track_id = ${recTrack}`);
    eq([p0.essay_status, p0.updated_by, await opens(LINK.rec)], ["작성중", BY, true], "다시 넣으면 6-7 빈 입시 칸을 다시 채우고 옛 링크가 열림");
    const recSid = (await one(`select student_id::text as s from people.student_tracks where id = ${recTrack}`)).s;
    const fresh = (await essayToken(sql as never, recSid, "가상선생님@test.kr", true))!.token;
    eq([await opens(LINK.rec), await opens(fresh)], [false, true]);
    const r = await undo(job, URL, true) as J;
    eq([await opens(LINK.rec), await opens(fresh)], [false, true], "되돌리기 뒤에도 선생님이 막은 옛 링크는 닫힌 채");
    eq([r.profiles_reset, r.access_rows_removed], [0, 0]);
    const p1 = await one(`select essay_status, updated_by from admission.profiles where track_id = ${recTrack}`);
    eq([p1.essay_status, p1.updated_by], ["작성중", BY], "남는 학생(선생님 링크가 있음)의 6-7 입시 칸은 처음 값으로 되돌리지 않음");
    eq((await one(`select count(*)::int n from people.student_access where student_id = '${recSid}' and created_by = '${BY}' and expires_at <= now()`)).n, 1, "막힌 표시 줄 남김");
  });

  await t.step("실서버로 보이면 확인 글자 없이는 넣기·되돌리기 안 함 · --school-years 모양", () => {
    throws(() => assertLiveOk(job, "cli:abcdefghijklmnopqrst", ["--apply"]), /실서버로 보입니다/);
    assertLiveOk(job, "postgres://u:p@db.example.supabase.co:5432/postgres", [`--live-ok=${LIVE_OK}`]);
    eq([schoolYearsOpt("2027,2026"), schoolYearsOpt("2026-2028")], [[2026, 2027], [2026, 2027, 2028]]);
    throws(() => schoolYearsOpt("26"), /school-years/);
    throws(() => schoolYearsOpt("2026-가상"), /school-years/);
  });

  // 지운 것: 이 시험이 만든 W-HUB 줄(학생·별칭·등록 줄 등)과 옛 표 흉내(science 스키마·storage.objects 의 두 저장소 줄)
  await sql`delete from admission.interview_annotations where legacy_key like ${REF.ivn + "%"}`; // 선생님이 고친 줄(되돌리기가 남김)까지
  await sql`delete from people.student_access where created_by = ${BY}`;
  await sql`delete from people.student_access where created_by = '가상선생님@test.kr'`;
  await undo(job, URL, true);
  await sql`delete from admission.interview_answers where track_id in (select id from people.student_tracks where created_by = ${BY})`;
  await sql`delete from admission.interviews where created_by = ${BY}`;
  await undo(job, URL, true);
  await sql`delete from admission.essay_feedback where track_id = ${recTrack}`;
  await sql`delete from admission.profiles where track_id = ${recTrack}`;
  await sql`delete from people.students where id = (select student_id from people.student_tracks where id = ${recTrack})`;
  await sql`delete from admission.essay_schools where school_name = '경기북과학고' and updated_by = 'owner@test.kr'`;
  await t.step("W-HUB 에서 지운 학교별 자소서 문항: 다시 들어오지 않음 · 기록이 없으면 들어옴 · 미리 보기가 알림 · 대조", async () => {
    await essaySchoolStep(sql, eq, { job, url: URL, opts, ws: "weiz", by: BY, compare: (d) => compareSci(sql, d) });
  });
  await t.step("W-HUB 에서 완전히 삭제한 생기부 · 입학요강: 다시 들어오지 않음 · 기록이 없으면 들어옴(재현) · 미리 보기 건수 · PDF 짝에서 빠짐 · 대조", async () => {
    await purgeStep(sql, eq, { job, url: URL, opts, ref: REF, fileRules: FILE_JOBS.sci.rules, compare: (d) => compareSci(sql, d) });
    await sql`delete from people.student_access where created_by = ${BY}`;
    await undo(job, URL, true);
  });
  if (!hadKey) await sql`delete from core.settings where key = 'admission_link_key'`;
  await sql.unsafe(`drop schema if exists science cascade; delete from storage.objects where bucket_id in ('sci_student_records', 'sci_school_materials')`);
  await sql.end();
});
