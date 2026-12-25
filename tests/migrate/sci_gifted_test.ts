// 과학고 옮기기(6-12) 검수 낮음 고치기(12-08): ① --fill-school 이 학생 줄 ver 를 올리고 고친 사람을 옮기기로 남김(되돌리기도) ② 사람이 먼저 만든 입시 칸에도
// 영재학교 최종(gifted_final, 0017)이 빈 값이면 그 칸만 채움 · 사람이 이미 넣은 값은 덮지 않고 확인 목록(gifted_kept) · 되돌리기는 넣은 값 그대로일 때만 빈 값 · 사람이 비운 칸은 다시 채우지 않음.
// 로컬 Postgres(db_reset 후, 기본 :5433 — SUPABASE_DB_URL 로 바꿈). 지어낸 가상 자료만. 옛 표 흉내(science 스키마)와 만든 줄은 끝에 지운다.
// CI 는 sci_test.ts 가 이 파일을 가져와 함께 돈다(워크플로 줄을 늘리지 않음). sci_test 보다 먼저 돌고 자기 것을 지운다.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { extract, load, preview, undo } from "../../tools/migrate/run.ts";
import { loadOver } from "./conflict_kit.ts";
import job, { BY } from "../../tools/migrate/jobs/sci.ts";
import { compareSci } from "../../tools/migrate/sci_compare.ts";

const URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
// deno-lint-ignore no-explicit-any
type J = any;
const MK = "zz-gifted-test", OWNER = "owner@test.kr";
const FUT = new Date().getFullYear() + 1;
const U = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
/** 옛 학생: 가 = 사람이 만든 빈 영재 칸(채움) · 나 = 사람이 다른 값(덮지 않음·목록) · 다 = 사람이 같은 값 · 라 = 학교 빈칸 이름·센터 잇기(학교 채움) · 마 = 새 학생 */
const O = { ga: U(1), na: U(2), da: U(3), ra: U(4), ma: U(5) };

Deno.test({ name: "과학고 옮기기: 사람이 만든 입시 칸의 영재학교 최종 · 학교 채우기 ver", sanitizeOps: false, sanitizeResources: false, fn: async (t) => {
  const sql = postgres(URL, { prepare: false, max: 1, onnotice: () => {} });
  const hadKey = (await sql`select 1 from core.settings where key = 'admission_link_key'`).length > 0;
  const W: Record<string, { sid: string; tid: number }> = {};
  try {
    const cen = (await sql`select id from org.centers where workspace_id = 'weiz' and name = '송도'`)[0].id;
    const mk = async (k: string, name: string, school: string, gifted: string | null) => {
      const [s] = await sql`insert into people.students (workspace_id, name, center_id, school_name, created_by, updated_by)
        values ('weiz', ${name}, ${cen}, ${school}, ${MK}, ${MK}) returning id::text`;
      let tid = 0;
      if (gifted !== null) {
        const [tr] = await sql`insert into people.student_tracks (student_id, track, school_year, created_by, updated_by) values (${s.id}, 'sci', ${FUT}, ${OWNER}, ${OWNER}) returning id::int`;
        await sql`insert into admission.profiles (track_id, math_teacher, gifted_final, created_by, updated_by) values (${tr.id}, '가상수쌤', ${gifted}, ${OWNER}, ${OWNER})`;
        tid = tr.id;
      }
      W[k] = { sid: s.id, tid };
    };
    await mk("ga", "가상영재가", "가상중", "");
    await mk("na", "가상영재나", "가상중", "불");
    await mk("da", "가상영재다", "가상중", "합");
    await mk("ra", "가상영재라", "", null);
    const prof = async (k: string) => (await sql`select gifted_final, ver, updated_by from admission.profiles where track_id = ${W[k].tid}`)[0];
    const stu = async (k: string) => (await sql`select school_name, ver, updated_by from people.students where id = ${W[k].sid}`)[0];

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
      create table science.interview_practice (id uuid primary key, student_link text, record_questions_json text, statement_questions_json text, created_at timestamptz, answers_json text,
        base_version_ps text, base_version_record text, student_name text);
      create table science.parsed_records (id uuid primary key, student_link text, student_name text, parsed_content text, created_at timestamptz);
      create table science.record_basis (id uuid primary key, student_link text, target_school text, total_score text, analysis_report text, score_details_json text, created_at timestamptz);
      create table science.settings (id uuid primary key, setting_key text, setting_value text, updated_at timestamptz);
      create schema if not exists storage;
      create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, metadata jsonb, created_at timestamptz default now());`);
    for (const [k, name, school, g] of [["ga", "가상영재가", "가상중", "합"], ["na", "가상영재나", "가상중", "합"], ["da", "가상영재다", "가상중", "합"], ["ra", "가상영재라", "가상중", "대기"],
      ["ma", "가상영재마", "가상중", "대기"]]) {
      await sql`insert into science.students (id, student_link, student_name, school, center_name, admission_year, result_1st, result_2nd, result_final, result_gifted, cover_letter_status,
        target_school, math_teacher, science_teacher, student_memo, parent_contact, student_contact, ps_teacher_lock_note, record_score_ai)
        values (${O[k as keyof typeof O]}, '', ${name}, ${school}, '송도', ${String(FUT)}, '', '', '', ${g}, '작성전', '', '', '', '', '', '', '', '')`;
    }
    const data = await extract(job, URL);
    const opts = { school_years: [FUT], gifted: "column", same_center: "link", fill_school: true };
    const before = { ga: await prof("ga"), na: await prof("na"), da: await prof("da"), ra: await stu("ra") };

    await t.step("미리 보기: 사람이 만든 칸에 채울 수 · 덮지 않을 수(목록 gifted_kept, 옛 번호만) · 학교 채울 수", async () => {
      const p = await preview(job, URL, data, opts) as J;
      eq(p.students, { link: 4, new: 1 });
      eq([p.gifted_people_profile, p.match.school_fill], [{ fill: 1, kept: 1 }, 1]);
      eq(p.review.filter((r: J) => r.reason === "gifted_kept").map((r: J) => r.old_id), [O.na]);
      ok(!JSON.stringify(p).includes("가상영재"), "이름 없음");
      eq(await prof("ga"), before.ga, "미리 보기는 쓰지 않음");
    });

    await t.step("넣기: 빈 영재 칸만 채움(ver +1, 고친 사람 그대로) · 사람이 넣은 값은 그대로 · 학교 채우기는 ver +1·고친 사람 = 옮기기 · 대조 차이 0", async () => {
      const r = await loadOver(4, job, URL, data, { apply: true, runBy: "test", opts }) as J;
      eq([r.report.gifted_filled_existing, r.report.gifted_kept_people], [{ [String(W.ga.tid)]: "합" }, 1]);
      eq(await prof("ga"), { gifted_final: "합", ver: before.ga.ver + 1, updated_by: OWNER });
      eq([await prof("na"), await prof("da")], [before.na, before.da], "사람이 넣은 값(다른 값·같은 값)은 손대지 않음");
      eq(await stu("ra"), { school_name: "가상중", ver: before.ra.ver + 1, updated_by: BY }, "학교 채우기: 열어 둔 화면의 옛 ver 저장을 막음");
      eq((await compareSci(sql, data)).diffs, {});
      const r2 = await loadOver(4, job, URL, data, { apply: true, runBy: "test", opts }) as J;
      eq([r2.report.gifted_filled_existing, (await prof("ga")).ver, (await stu("ra")).ver], [{}, before.ga.ver + 1, before.ra.ver + 1], "다시 넣어도 같음(ver 그대로)");
    });

    await t.step("되돌리기: 채운 영재 결과·학교만 처음 값으로(ver 다시 +1) · 사람 값은 그대로 · 다시 넣으면 처음과 같음 · 사람이 비운 칸은 다시 채우지 않음", async () => {
      const u = await undo(job, URL, true) as J;
      eq(u.gifted_reset_people_profile, 1);
      eq(await prof("ga"), { gifted_final: "", ver: before.ga.ver + 2, updated_by: OWNER });
      eq([await prof("na"), await prof("da")], [before.na, before.da]);
      eq(await stu("ra"), { school_name: "", ver: before.ra.ver + 2, updated_by: BY });
      // 넣기 → 되돌리기 → 다시 넣기: 되돌리기가 비운 칸은 다시 채워 처음 넣었을 때와 같음(값·사람 칸·학교·결과 기록)
      const again = await loadOver(4, job, URL, data, { apply: true, runBy: "test", opts }) as J;
      eq([(await prof("ga")).gifted_final, await prof("na"), await prof("da"), (await stu("ra")).school_name], ["합", before.na, before.da, "가상중"], "다시 넣으면 처음 넣었을 때와 같음");
      eq([again.report.gifted_filled_existing, again.report.gifted_kept_people], [{ [String(W.ga.tid)]: "합" }, 1]);
      eq((await compareSci(sql, data)).diffs, {}, "다시 넣은 뒤 대조 차이 0");
      eq((await preview(job, URL, data, opts) as J).gifted_people_profile, { fill: 0, kept: 1 }, "이미 채운 칸은 미리 보기에서 다시 세지 않음");
      // 되돌리기를 두 번 해도 같음 · 그 뒤 다시 넣어도 채움
      await undo(job, URL, true);
      eq((await undo(job, URL, true) as J).gifted_reset_people_profile, 0);
      eq((await preview(job, URL, data, opts) as J).gifted_people_profile, { fill: 1, kept: 1 }, "되돌린 칸은 미리 보기에서 다시 채울 수로");
      await loadOver(4, job, URL, data, { apply: true, runBy: "test", opts });
      eq((await prof("ga")).gifted_final, "합");
      // 다시 넣은 뒤 사람이 비운 칸은 또 넣어도 다시 채우지 않음 · 되돌리기도 손대지 않음
      await sql`update admission.profiles set gifted_final = '', ver = ver + 1 where track_id = ${W.ga.tid}`;
      await loadOver(5, job, URL, data, { apply: true, runBy: "test", opts });
      eq((await prof("ga")).gifted_final, "", "사람이 비운 칸은 다시 채우지 않음");
      await undo(job, URL, true);
      eq((await prof("ga")).gifted_final, "");
    });
  } finally {
    await undo(job, URL, true).catch(() => {});
    const sids = Object.values(W).map((w) => w.sid);
    if (sids.length) {
      await sql`delete from people.student_aliases where student_id = any(${sids}::uuid[])`;
      await sql`delete from admission.targets where track_id in (select id from people.student_tracks where student_id = any(${sids}::uuid[]))`;
      await sql`delete from admission.profiles where track_id in (select id from people.student_tracks where student_id = any(${sids}::uuid[]))`;
      await sql`delete from people.student_tracks where student_id = any(${sids}::uuid[])`;
      await sql`delete from people.students where id = any(${sids}::uuid[])`;
    }
    await sql`delete from core.migration_runs where detail->>'job' = 'sci' and (run_by = 'test' or detail->>'undo' = 'true')`;
    if (!hadKey) await sql`delete from core.settings where key = 'admission_link_key'`;
    await sql.unsafe(`drop schema if exists science cascade`);
    await sql.end();
  }
}});
