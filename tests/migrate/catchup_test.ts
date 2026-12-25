// 다시 옮기기 '따라잡기' 시험(원장님 결정 12-09: 옛 사이트를 닫지 않으므로 여러 번 다시 옮긴다). 규칙 = W-HUB 에서 사람이 고친 것이 이긴다.
// 옛 과학고(sci)·옛 생기부분석(record) 둘 다, 지어낸 가상 자료로만(실제 학생·글 없음). 옛 표는 시험 DB 에 잠깐 만들고 끝에 지운다.
//   1차 넣기 → W-HUB 에서 사람이 고침(서버와 같은 칸을 바꿈) → 옛 쪽이 바뀜 → 미리 보기(쓰지 않음·개수만) → 2차 넣기 →
//     넣음·고침·부딪힘·그대로·W-HUB 에서 지움·옛 쪽에서 지워짐 개수 · 고친 줄 값 · 사람이 고친 것 그대로(덮음 0) · 다른 줄 고침 0(표마다 바뀐 줄 수) ·
//     전수 대조 차이 0 · 다시 넣어도 그대로 · 되돌리기(따라잡기로 고친 줄도 옮기기 값이면 지움, 사람이 고친 것은 남김, 지문 지움) · 되돌린 뒤 다시 넣기
//   생기부: 이미 이어진 학생은 --years 없이도 W-HUB 등록 줄 학년도
// sci_test.ts 가 이 파일을 불러 먼저 돌고, 끝에 자기 것을 모두 지운다.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { extract, load, preview, schoolYearsOpt, undo } from "../../tools/migrate/run.ts";
import { loadOver } from "./conflict_kit.ts";
import sciJob, { BY as SCI_BY, REF as SCI_REF } from "../../tools/migrate/jobs/sci.ts";
import recJob, { REF as REC_REF } from "../../tools/migrate/jobs/record.ts";
import { compareSci } from "../../tools/migrate/sci_compare.ts";
import { compareRecord } from "../../tools/migrate/record_compare.ts";
import { questionTitle } from "../../supabase/functions/api/lib/admission_iqparse.ts";

const URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
const sql = postgres(URL, { prepare: false, max: 1, onnotice: () => {} });
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
// deno-lint-ignore no-explicit-any
type J = any;
const FUT = new Date().getFullYear() + 1;
const U = (n: number) => `00000000-0000-4000-8000-${String(900 + n).padStart(12, "0")}`;
const T = (min: number) => new Date(Date.UTC(2026, 10, 25, 1, min, 0, 0)).toISOString();
const NAMES = ["가상따라과A", "가상따라과B", "가상따라생A", "가상따라생B", "가상따라손"];
const hasName = (t: string) => NAMES.find((n) => t.includes(n));
const one = async (q: string) => (await sql.unsafe(q))[0];
const HUMAN = "owner@test.kr";
const LINK = { a: "CatchUpAaa01", b: "CatchUpBbb02" };
const Q = [{ qNum: "1", mainCategory: "가상 대분류", subCategory: "", subTitle: "가상 소제목", mainQuestion: "가상 질문", intention: "", tailQuestions: [] },
  { qNum: "2", mainCategory: "가상 둘", subCategory: "", subTitle: "가상 소제목 둘", mainQuestion: "가상 질문 둘", intention: "", tailQuestions: [] }];
const T1 = questionTitle(Q[0] as { qNum: string }), T2 = questionTitle(Q[1] as { qNum: string });
const S = { a: U(1), b: U(2) };
/** 이 시험의 옛 번호 앞머리(U(1)~U(99)) */
const PFX = U(0).slice(0, 34);
const R = { a: U(11), b: U(12), c: U(13) };

/** 표마다 줄 지문(바뀐 줄 세기). 열쇠 = 번호(입시 칸은 등록 줄 번호) */
const TABLES: [string, string][] = [["admission.essays", "id"], ["admission.essay_feedback", "id"], ["admission.annotations", "id"], ["admission.ai_results", "id"],
  ["admission.interviews", "id"], ["admission.interview_answers", "id"], ["admission.record_files", "id"], ["admission.diagnoses", "id"], ["admission.profiles", "track_id"],
  ["admission.targets", "id"], ["admission.exemplar_files", "id"], ["admission.exemplars", "id"], ["people.students", "id"], ["people.student_tracks", "id"]];
async function snap(): Promise<Map<string, string>> {
  const m = new Map<string, string>();
  for (const [t, k] of TABLES) for (const r of await sql.unsafe(`select ${k}::text as k, to_jsonb(x)::text as j from ${t} x`)) m.set(`${t}#${r.k}`, r.j);
  return m;
}
/** 두 지문 사이 표마다 고침·더함·빠짐 수(0 인 표는 뺌) */
function delta(a: Map<string, string>, b: Map<string, string>) {
  const out: Record<string, { changed?: number; added?: number; removed?: number }> = {};
  const add = (k: string, f: "changed" | "added" | "removed") => { const t = k.split("#")[0]; out[t] = { ...out[t], [f]: (out[t]?.[f] ?? 0) + 1 }; };
  for (const [k, v] of b) if (!a.has(k)) add(k, "added"); else if (a.get(k) !== v) add(k, "changed");
  for (const k of a.keys()) if (!b.has(k)) add(k, "removed");
  return out;
}

async function sciSource() {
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
  await sql`insert into science.students (id, student_link, student_name, school, center_name, admission_year, target_school, math_teacher, science_teacher, result_1st,
      result_2nd, result_final, cover_letter_status, student_memo, result_gifted, record_score_ai) values
    (${S.a}, ${LINK.a}, '가상따라과A', '가상과중', '송도', ${String(FUT)}, '인천과학고', '가상수쌤', '', '', '', '', '작성중', '가상 옛 메모', '대기', ''),
    (${S.b}, ${LINK.b}, '가상따라과B', '가상과중', '송도', ${String(FUT)}, '인천과학고', '', '', '', '', '', '작성중', '', '대기', '')`;
  await sql`insert into science.personal_statements (id, student_link, question_no, version_label, content, updated_at, writer) values
    (${U(21)}, ${LINK.a}, '1', '인천과학고', '가상 자소서 A1', ${T(0)}, '학생'), (${U(22)}, ${LINK.a}, '2', '인천과학고', '가상 자소서 A2', ${T(1)}, '학생'),
    (${U(23)}, ${LINK.b}, '1', '인천과학고', '가상 자소서 B1', ${T(2)}, '학생')`;
  await sql`insert into science.teacher_feedbacks (id, student_link, question_no, version_label, feedback, updated_at) values
    (${U(31)}, ${LINK.a}, '1', '인천과학고', '가상 피드백 A', ${T(3)}), (${U(32)}, ${LINK.b}, '1', '인천과학고', '가상 피드백 B', ${T(4)})`;
  await sql`insert into science.ai_feedback_history (id, student_link, type, feedback, created_at) values
    (${U(41)}, ${LINK.a}, '문항[인천과학고|1]_도움받기', '가상 AI 하나', ${T(5)}), (${U(42)}, ${LINK.a}, '문항[인천과학고|2]_체크리스트', '가상 AI 둘', ${T(6)}),
    (${U(43)}, ${LINK.a}, '문항[인천과학고|1]_체크리스트', '가상 AI 셋', ${T(7)})`;
  await sql`insert into science.ps_annotations values (${U(51)}, ${LINK.a}, '인천과학고', '1', '가상 자소서', 0, 'red', '가상 첨삭 하나', '선생님', ${T(8)}, ${T(8)}),
    (${U(52)}, ${LINK.a}, '인천과학고', '2', '가상 자소서', 0, 'blue', '가상 첨삭 둘', '선생님', ${T(9)}, ${T(9)})`;
  await sql`insert into science.interview_practice (id, student_link, statement_questions_json, record_questions_json, base_version_ps, base_version_record, answers_json, created_at) values
    (${U(61)}, ${LINK.a}, ${JSON.stringify(Q)}, '', '자소서 최신버전', null, ${JSON.stringify({ [T1]: "가상 답 하나", [T2]: "가상 답 둘" })}, ${T(10)})`;
  await sql`insert into science.parsed_records (id, student_link, parsed_content, created_at) values (${U(71)}, ${LINK.a}, '가상 생기부 A', ${T(11)}),
    (${U(72)}, ${LINK.b}, '가상 생기부 B', ${T(12)})`;
  await sql`insert into science.record_basis values (${U(81)}, ${LINK.a}, '인천과학고', '300', '가상 보고서', '{"가상": 1}', ${T(13)})`;
}

async function recSource() {
  await sql.unsafe(`drop table if exists public.students, public.record_files, public.analyses, public.exemplar_files, public.exemplars, public.prompt_templates, public.app_settings;
    create table public.students (id uuid primary key, name text not null, school text, center_name text, teacher_name text, memo text, is_archived boolean not null default false);
    create table public.record_files (id uuid primary key, student_id uuid not null, stage text not null, storage_path text, file_name text, file_size bigint, parsed_text text,
      uploaded_at timestamptz not null default now(), via_bulk boolean not null default false);
    create table public.analyses (id uuid primary key, student_id uuid not null, record_file_id uuid, stage text not null, extracted_json jsonb, scores_json jsonb, advice_json jsonb,
      model text, created_by_role text, created_at timestamptz not null default now());
    create table public.exemplar_files (id uuid primary key, name text, outcome text not null, path text, size bigint, created_at timestamptz not null default now(), parsed_text text);
    create table public.exemplars (id uuid primary key, kind text, category text not null, content text not null, outcome text, created_at timestamptz not null default now(), file_id uuid);
    create table public.prompt_templates (key text primary key, content text not null, version int not null default 1);
    create table public.app_settings (key text primary key, value jsonb);`);
  await sql`insert into public.students (id, name, school, center_name, teacher_name, memo) values (${R.a}, '가상따라생A', '가상생중', '송도센터', '가상담당A', ''),
    (${R.b}, '가상따라생B', '가상생중', '송도', '가상담당B', '')`;
  await sql`insert into public.record_files (id, student_id, stage, storage_path, file_name, file_size, parsed_text, uploaded_at) values
    (${U(86)}, ${R.a}, 'B', 'gasang/ca.pdf', 'a.pdf', 5, '가상 생기부 글 A', ${T(20)}), (${U(87)}, ${R.b}, 'B', 'gasang/cb.pdf', 'b.pdf', 6, '가상 생기부 글 B', ${T(21)})`;
  await sql`insert into public.analyses values (${U(88)}, ${R.a}, ${U(86)}, 'B', '{}'::jsonb, '{"currentTotal": 100}'::jsonb, null, 'gasang-model', 'admin', ${T(22)}),
    (${U(89)}, ${R.b}, ${U(87)}, 'B', '{}'::jsonb, '{"currentTotal": 110}'::jsonb, '{"summary": "가상 처방"}'::jsonb, 'gasang-model', 'admin', ${T(23)})`;
  await sql`insert into public.exemplar_files (id, outcome, name, path, size, parsed_text, created_at) values (${U(90)}, 'sci_final', '가상 사례 원본', 'gasang/cx.pdf', 9, '가상 사례 글', ${T(24)})`;
  await sql`insert into public.exemplars (id, file_id, kind, category, outcome, content, created_at) values
    (${U(91)}, ${U(90)}, 'text', 'debate', 'sci_final', '가상 사례 하나', ${T(25)}), (${U(92)}, ${U(90)}, 'text', 'debate', 'sci_final', '가상 사례 둘', ${T(25)}),
    (${U(93)}, null, 'text', 'debate', '', '가상 사례 셋', ${T(25)})`;
}

/** 이 시험이 만든 W-HUB 줄을 모두 지운다(되돌리기가 남긴 사람 줄까지) */
async function cleanup(runFrom: number) {
  const sids = (await sql`select distinct student_id from people.student_aliases where source in ('sci', 'record') and (source_key like 'id:' || ${PFX} || '%'
    or source_key like ${PFX + "%"} or source_key in (${LINK.a}, ${LINK.b}))
    union select id from people.students where name like '가상따라%'`).map((r) => r.student_id as string);
  if (sids.length) {
    await sql.begin(async (tx) => {
      await tx.unsafe(`create temp table _cs on commit drop as select unnest($1::uuid[]) as sid`, [sids]);
      await tx.unsafe(`create temp table _ct on commit drop as select id from people.student_tracks where student_id in (select sid from _cs)`);
      for (const t of ["interview_answers", "interviews", "annotations", "ai_results", "essay_feedback", "essays", "targets", "profiles"]) {
        await tx.unsafe(`delete from admission.${t} where track_id in (select id from _ct)`);
      }
      await tx.unsafe(`delete from admission.diagnoses where student_id in (select sid from _cs); delete from admission.record_files where student_id in (select sid from _cs);
        delete from people.student_access where student_id in (select sid from _cs); delete from people.student_tracks where id in (select id from _ct);
        delete from people.student_aliases where student_id in (select sid from _cs); delete from people.students where id in (select sid from _cs);`);
    });
  }
  await sql`delete from admission.exemplars where legacy_key like ${REC_REF.ex + PFX + "%"}`;
  await sql`delete from admission.exemplar_files where legacy_key like ${REC_REF.xfile + PFX + "%"}`;
  await sql`delete from core.migration_rows where job in ('sci', 'record')`;
  await sql`delete from core.migration_runs where id > ${runFrom}`;
  await sql.unsafe(`drop schema if exists science cascade; drop table if exists public.students, public.record_files, public.analyses, public.exemplar_files, public.exemplars,
    public.prompt_templates, public.app_settings`);
}

Deno.test({ name: "다시 옮기기 따라잡기(12-09): 사람이 고친 것이 이긴다 — 과학고·생기부분석", sanitizeResources: false, sanitizeOps: false, fn: async (t) => {
  const runFrom = Number((await one(`select coalesce(max(id), 0)::int as n from core.migration_runs`)).n);
  const outside = await snap();
  try {
    // ── 과학고 ──
    await sciSource();
    // 다른 학생(사람이 W-HUB 에서 만든 학생과 자소서·입시 칸) — 옮기기가 건드리면 안 됨
    const [c] = await sql`insert into people.students (workspace_id, name, center_id, school_name, created_by, updated_by)
      values ('weiz', '가상따라손', (select id from org.centers where workspace_id = 'weiz' and name = '송도'), '가상중', ${HUMAN}, ${HUMAN}) returning id`;
    const [ct] = await sql`insert into people.student_tracks (student_id, track, school_year, created_by, updated_by) values (${c.id}, 'sci', ${FUT}, ${HUMAN}, ${HUMAN}) returning id`;
    await sql`insert into admission.profiles (track_id, result_final, created_by, updated_by) values (${ct.id}, '합', ${HUMAN}, ${HUMAN})`;
    await sql`insert into admission.essays (track_id, school_name, question_label, content, writer, saved_by) values (${ct.id}, '인천과학고', '1', '가상 다른 학생 글', '학생', ${HUMAN})`;
    const opts = { school_years: schoolYearsOpt(String(FUT)), gifted: "column" };
    let data = await extract(sciJob, URL);
    const tidOf = async (link: string) => Number((await one(`select t.id from people.student_tracks t join people.student_aliases a on a.student_id = t.student_id
      where a.source = 'sci' and a.source_key = '${link}' and t.track = 'sci'`)).id);

    await t.step("과학고 1차 넣기: 모두 '넣음' · 지문을 적음 · 대조 차이 0", async () => {
      const r = await load(sciJob, URL, data, { apply: true, runBy: "test", opts }) as J;
      eq(r.report.catchup.total.conflict ?? 0, 0);
      eq([r.report.catchup.total.fix ?? 0, r.report.catchup.total.gone_whub ?? 0], [0, 0]);
      ok((r.report.catchup.total.add ?? 0) > 10, JSON.stringify(r.report.catchup.total));
      ok(Number((await one(`select count(*)::int n from core.migration_rows where job = 'sci'`)).n) > 10);
      eq((await compareSci(sql, data)).diffs, {});
      ok(!hasName(JSON.stringify(r)));
    });

    const ta = await tidOf(LINK.a), tb = await tidOf(LINK.b);
    await t.step("W-HUB 에서 사람이 고침(서버와 같은 칸) → 옛 쪽이 바뀜 → 미리 보기는 쓰지 않고 개수·번호만", async () => {
      // 사람: B 자소서 1번에 이어 씀 · B 피드백 고침 · 첨삭 둘째 고침 · AI 둘째 지움 · B 생기부 다시 글자로 · A 입시 칸 학생 메모 고침 · A 학생 답 둘째 고침
      await sql`insert into admission.essays (track_id, school_name, question_label, content, writer, saved_by) values (${tb}, '인천과학고', '1', '가상 사람이 이어 쓴 글', '학생', ${HUMAN})`;
      await sql`update admission.essay_feedback set feedback = '가상 사람 피드백', ver = ver + 1, updated_at = now(), updated_by = ${HUMAN} where track_id = ${tb}`;
      await sql`update admission.annotations set color = 'green', memo = '가상 사람 첨삭', updated_at = now() where legacy_key = ${SCI_REF.ann + U(52)}`;
      await sql`delete from admission.ai_results where legacy_key = ${SCI_REF.ai + U(42)}`;
      await sql`update admission.record_files set parsed_text = '가상 사람 다시 바꿈', parsed_at = now(), sha256 = ${"a".repeat(64)} where legacy_key = ${SCI_REF.rec + S.b}`;
      await sql`update admission.profiles set student_memo = '가상 사람 메모', ver = ver + 1, updated_at = now(), updated_by = ${HUMAN} where track_id = ${ta}`;
      await sql`update admission.interview_answers set answer = '가상 학생이 고친 답', updated_at = now() where track_id = ${ta} and question_title = ${T2}`;
      // 옛 쪽: 모두 바뀜(사람이 고친 줄도) · 새 자소서 · AI 셋째는 지워짐
      await sql`update science.personal_statements set content = content || ' 고침', updated_at = updated_at + interval '1 day' where id in (${U(21)}, ${U(23)})`;
      await sql`insert into science.personal_statements values (${U(24)}, ${LINK.a}, '3', '가상 자소서 A3', '인천과학고', ${T(30)}, '학생')`;
      await sql`update science.teacher_feedbacks set feedback = feedback || ' 고침', updated_at = updated_at + interval '1 day'`;
      await sql`update science.ai_feedback_history set feedback = feedback || ' 고침' where id in (${U(41)}, ${U(42)})`;
      await sql`delete from science.ai_feedback_history where id = ${U(43)}`;
      await sql`update science.ps_annotations set memo = memo || ' 고침'`;
      await sql`update science.parsed_records set parsed_content = parsed_content || ' 고침'`;
      await sql`update science.record_basis set analysis_report = '가상 보고서 고침', total_score = '301'`;
      await sql`update science.students set result_final = '합', student_memo = '가상 옛 메모 고침', target_school = '경기북과학고' where id = ${S.a}`;
      await sql`update science.interview_practice set answers_json = ${JSON.stringify({ [T1]: "가상 답 하나 고침", [T2]: "가상 답 둘 고침" })}`;
      data = await extract(sciJob, URL);
      const before = await snap();
      const p = await preview(sciJob, URL, data, opts) as J;
      eq(await snap(), before, "미리 보기는 쓰지 않음");
      ok(!hasName(JSON.stringify(p)), "미리 보기에 이름 없음");
      eq(p.catchup.by_type.ps, { add: 1, fix: 1, conflict: 1, same: 1 });
      eq([p.catchup.by_type.fb, p.catchup.by_type.ai, p.catchup.by_type.ann], [{ fix: 1, conflict: 1 }, { fix: 1, gone_whub: 1 }, { fix: 1, conflict: 1 }]);
      eq([p.catchup.by_type.parsed, p.catchup.by_type.basis, p.catchup.by_type.iq, p.catchup.by_type.ia], [{ fix: 1, conflict: 1 }, { fix: 1 }, { same: 1 }, { fix: 1, conflict: 1 }]);
      eq(p.catchup.by_type.pf.fix, 2, "A 최종 합불·지원학교(사람이 메모를 고쳤어도 다른 칸은 따라감)");
      eq(p.catchup.conflicts, ["ann:" + U(52), "fb:" + U(32), `ia:${S.a}:ps:${(await sql`select md5(${T2}) as m`)[0].m}`, "parsed:" + S.b, `pf:${S.a}:student_memo`, "ps:" + U(23)].sort());
      eq(p.catchup.gone_whub, ["ai:" + U(42)]);
      eq(p.old_gone.ai, 1, "옛 쪽에서 지워진 AI 결과 — W-HUB 에서 지우지 않음");
    });

    await t.step("과학고 2차 넣기: 고친 줄만 바뀜(다른 줄 고침 0) · 사람이 고친 것 덮음 0 · 자소서는 새 이력 줄 · 대조 차이 0 · 되돌려지지 않음", async () => {
      const before = await snap();
      const human = await sql`select to_jsonb(x)::text as j from (select * from admission.essays where legacy_key is null and track_id in (${tb}, ${ct.id})
        union all select * from admission.essays where track_id = ${ct.id}) x order by 1`;
      const r = await loadOver(6, sciJob, URL, data, { apply: true, runBy: "test", opts }) as J;
      eq(r.report.catchup.by_type.ps, { add: 1, fix: 1, conflict: 1, same: 1 });
      eq(r.report.old_gone.ai, 1);
      eq(delta(before, await snap()), {
        "admission.essays": { added: 2 }, "admission.essay_feedback": { changed: 1 }, "admission.annotations": { changed: 1 }, "admission.ai_results": { changed: 1 },
        "admission.record_files": { changed: 1 }, "admission.diagnoses": { changed: 1 }, "admission.profiles": { changed: 1 }, "admission.targets": { added: 1, removed: 1 },
        "admission.interview_answers": { changed: 1 },
      }, "고친 줄만(사람 줄·다른 학생 줄은 그대로)");
      eq((await sql`select to_jsonb(x)::text as j from (select * from admission.essays where legacy_key is null and track_id in (${tb}, ${ct.id})
        union all select * from admission.essays where track_id = ${ct.id}) x order by 1`), human, "사람이 쓴 자소서·다른 학생 자소서 그대로");
      // 고친 줄의 값
      eq((await sql`select legacy_key, content from admission.essays where legacy_key like ${SCI_REF.ps + U(21) + "%"} order by id`).map((x) => [x.legacy_key, x.content]),
        [[SCI_REF.ps + U(21), "가상 자소서 A1"], [SCI_REF.ps + U(21) + "@2", "가상 자소서 A1 고침"]], "고칠 수 없는 이력이라 새 줄(옛 판도 그대로)");
      eq((await one(`select count(*)::int n from admission.essays where legacy_key like '${SCI_REF.ps + U(23)}%'`)).n, 1, "사람이 이어 쓴 문항은 새 이력 줄을 넣지 않음(부딪힘)");
      eq((await sql`select feedback, updated_by from admission.essay_feedback where track_id in (${ta}, ${tb}) order by track_id = ${tb}`).map((x) => [x.feedback, x.updated_by]),
        [["가상 피드백 A 고침", SCI_BY], ["가상 사람 피드백", HUMAN]]);
      eq((await sql`select legacy_key, color, memo from admission.annotations where legacy_key like ${SCI_REF.ann + "%"} order by legacy_key`).map((x) => [x.color, x.memo]),
        [["red", "가상 첨삭 하나 고침"], ["green", "가상 사람 첨삭"]]);
      eq((await sql`select legacy_key, body from admission.ai_results where track_id = ${ta} order by legacy_key`).map((x) => [x.legacy_key, x.body]),
        [[SCI_REF.ai + U(41), "가상 AI 하나 고침"], [SCI_REF.ai + U(43), "가상 AI 셋"]], "사람이 지운 AI 는 다시 넣지 않음 · 옛 쪽에서 지워진 것은 남김");
      eq((await sql`select legacy_key, parsed_text from admission.record_files where legacy_key in (${SCI_REF.rec + S.a}, ${SCI_REF.rec + S.b}) order by legacy_key`).map((x) => x.parsed_text),
        ["가상 생기부 A 고침", "가상 사람 다시 바꿈"]);
      eq((await one(`select report_md, total::float8 as total from admission.diagnoses where legacy_key = '${SCI_REF.basis + U(81)}'`)), { report_md: "가상 보고서 고침", total: 301 });
      const pa = await one(`select result_final, student_memo, updated_by, ver from admission.profiles where track_id = ${ta}`);
      eq([pa.result_final, pa.student_memo, pa.updated_by, pa.ver], ["합", "가상 사람 메모", HUMAN, 3], "칸마다: 사람이 고친 메모는 그대로, 최종 합불은 따라감(ver +1, 고친 사람 그대로)");
      eq((await sql`select school_name from admission.targets where track_id = ${ta}`).map((x) => x.school_name), ["경기북과학고"]);
      eq((await sql`select question_title, answer from admission.interview_answers where track_id = ${ta} order by question_title = ${T2}`).map((x) => x.answer),
        ["가상 답 하나 고침", "가상 학생이 고친 답"]);
      eq((await one(`select result_final from admission.profiles where track_id = ${ct.id}`)).result_final, "합", "다른 학생 입시 칸 그대로");
      const cmp = await compareSci(sql, data);
      eq(cmp.diffs, {}, JSON.stringify(cmp.examples));
      eq(cmp.notes["부딪힘(사람이 고친 줄·칸 — 덮지 않음)"], 7, "부딪힘 6 + W-HUB 에서 지운 AI 1 " + JSON.stringify(cmp.notes));
      ok(!hasName(JSON.stringify(r)));
    });

    await t.step("과학고 다시 넣어도 그대로(고침 0 · 바뀐 줄 0)", async () => {
      const before = await snap();
      const r = await loadOver(6, sciJob, URL, data, { apply: true, runBy: "test", opts }) as J;
      eq([r.report.catchup.total.fix ?? 0, r.report.catchup.total.add ?? 0], [0, 0]);
      eq(delta(before, await snap()), {});
    });

    await t.step("사람이 지원학교를 비움(서버와 같이 입시 칸 고친 사람도 바뀜) → 다시 넣기: 부딪힘(채우지 않음)", async () => {
      await sql`delete from admission.targets where track_id = ${ta}`;
      await sql`update admission.profiles set ver = ver + 1, updated_at = now(), updated_by = ${HUMAN} where track_id = ${ta}`;
      const r = await loadOver(7, sciJob, URL, data, { apply: true, runBy: "test", opts }) as J;
      ok(r.report.catchup.conflicts.includes(`pf:${S.a}:target`), JSON.stringify(r.report.catchup.conflicts));
      eq((await one(`select count(*)::int n from admission.targets where track_id = ${ta}`)).n, 0);
    });

    await t.step("과학고 되돌리기: 옮기기 값이면 지움(따라잡기로 고친 줄 포함) · 사람이 고친 것은 남김 · 지운 줄의 지문만 지움 · 다시 넣어도 사람이 지운·비운 것은 되살아나지 않음(검수 #73 1번)", async () => {
      const u = await undo(sciJob, URL, true) as J;
      ok(u.row_state_removed > 0);
      const keys = new Set((await sql`select key from core.migration_rows where job = 'sci'`).map((x) => x.key as string));
      ok(keys.has("ai:" + U(42)) && keys.has(`pf:${S.a}:target`) && keys.has("fb:" + U(32)), "사람이 지운 AI·비운 지원학교·사람이 고친 피드백의 지문은 남김");
      ok(!keys.has("ai:" + U(41)) && !keys.has("ps:" + U(21)) && !keys.has("fb:" + U(31)), "되돌리기가 지운 줄의 지문은 지움");
      eq((await one(`select count(*)::int n from admission.essays where legacy_key like '${SCI_REF.ps + U(21)}%'`)).n, 0, "A 자소서(고친 새 이력 줄 포함) 지움");
      eq((await sql`select feedback from admission.essay_feedback where track_id in (${ta}, ${tb})`).map((x) => x.feedback), ["가상 사람 피드백"]);
      eq((await sql`select memo from admission.annotations where legacy_key like ${SCI_REF.ann + "%"}`).map((x) => x.memo), ["가상 사람 첨삭"]);
      eq((await one(`select student_memo from admission.profiles where track_id = ${ta}`)).student_memo, "가상 사람 메모");
      eq((await one(`select parsed_text from admission.record_files where legacy_key = '${SCI_REF.rec + S.b}'`)).parsed_text, "가상 사람 다시 바꿈");
      eq((await one(`select count(*)::int n from admission.essays where track_id = ${ct.id}`)).n, 1, "다른 학생 자소서 그대로");
      const r = await loadOver(7, sciJob, URL, data, { apply: true, runBy: "test", opts }) as J;
      ok(r.run_id, "되돌린 뒤 다시 넣기(대조 통과)");
      eq((await one(`select count(*)::int n from admission.targets where track_id = ${ta}`)).n, 0, "사람이 비운 지원학교 그대로");
      eq((await one(`select count(*)::int n from admission.ai_results where legacy_key = '${SCI_REF.ai + U(42)}'`)).n, 0, "사람이 지운 AI 결과 그대로");
      eq([r.report.catchup.by_type.ai.gone_whub, r.report.catchup.conflicts.includes(`pf:${S.a}:target`)], [1, true]);
      eq((await sql`select legacy_key from admission.ai_results where track_id = ${ta} order by 1`).map((x) => x.legacy_key), [SCI_REF.ai + U(41)],
        "되돌리기가 지운 AI 결과는 다시 들어옴(옛 쪽에서 지워진 셋째는 들어오지 않음)");
      eq((await compareSci(sql, data)).diffs, {});
    });

    await t.step("같은 W-HUB 줄로 모이는 옛 줄(검수 #73 2·3번): 가장 늦은 한 줄만 넣고 나머지는 겹침(번호만) · 넣기가 멈추지 않음 · 다시 넣어도 값이 오가지 않음", async () => {
      await sql`insert into science.teacher_feedbacks (id, student_link, question_no, version_label, feedback, updated_at) values
        (${U(33)}, ${LINK.a}, '1', '인천과학고', '가상 피드백 A 새 줄', ${T(60 * 24 * 3)})`; // 옛 A 피드백(하루 뒤로 고침)보다 늦음
      await sql`insert into science.interview_practice (id, student_link, statement_questions_json, record_questions_json, base_version_ps, base_version_record, answers_json, created_at)
        values (${U(62)}, ${LINK.a}, ${JSON.stringify(Q.slice(0, 1))}, '', '자소서 새 판', null, '{}', ${T(41)})`;
      // 재검수 낮음 1: 더 늦지만 길이를 넘어 옮기기가 넣지 않는 줄(피드백 글 20000자 넘음·기준판 이름 200자 넘음) — 대조도 이 줄을 이긴 줄로 고르지 않아야 함
      await sql`insert into science.teacher_feedbacks (id, student_link, question_no, version_label, feedback, updated_at) values
        (${U(34)}, ${LINK.a}, '1', '인천과학고', ${"가".repeat(20001)}, ${T(60 * 24 * 4)})`;
      await sql`insert into science.interview_practice (id, student_link, statement_questions_json, record_questions_json, base_version_ps, base_version_record, answers_json, created_at)
        values (${U(63)}, ${LINK.a}, ${JSON.stringify(Q)}, '', ${"판".repeat(201)}, null, '{}', ${T(42)})`;
      // 재검수 낮음 2: 어느 옛 줄에도 없는 W-HUB 학생 답(사람이 더함) — 겹침에서 진 답과 따로 셈
      await sql`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${ta}, 'ps', '가상 사람이 더한 질문', '가상 사람 답')`;
      data = await extract(sciJob, URL);
      const p = await preview(sciJob, URL, data, opts) as J;
      eq([p.rows.fb.dup, p.rows.iq.dup], [1, 1]);
      eq([p.rows.fb.too_long, p.rows.iq.too_long], [1, 1], "길이를 넘는 늦은 줄은 겹침이 아니라 넣지 않음");
      eq(p.iq_dup_answers, 2, "겹침에서 진 옛 예상질문의 답 제목(이긴 줄에 없음) = T1·T2");
      eq(p.review.filter((x: J) => x.reason === "dup").map((x: J) => [x.kind, x.old_id]).sort(), [["fb", U(31)], ["iq", U(61)]], "겹침은 옛 번호만 " + JSON.stringify(p.review.filter((x: J) => x.reason === "dup")));
      const fps: string[] = [];
      for (let i = 0; i < 3; i++) {
        const r = await loadOver(6, sciJob, URL, data, { apply: true, runBy: "test", opts }) as J;
        ok(r.run_id);
        fps.push((await sql`select string_agg(key || '=' || fp, ',' order by key) as s from core.migration_rows where job = 'sci'`)[0].s);
        if (i > 0) eq([r.report.catchup.total.fix ?? 0, r.report.catchup.total.add ?? 0], [0, 0], "두 번째부터 고침·넣음 0");
      }
      eq([fps[1], fps[2]], [fps[0], fps[0]], "지문이 오가지 않음");
      eq((await one(`select feedback from admission.essay_feedback where track_id = ${ta}`)).feedback, "가상 피드백 A 새 줄");
      eq((await one(`select base_version from admission.interviews where track_id = ${ta} and kind = 'ps'`)).base_version, "자소서 새 판");
      const cmp = await compareSci(sql, data);
      eq(cmp.diffs, {}, JSON.stringify(cmp.examples));
      eq(cmp.notes["같은 칸으로 모이는 옛 줄 가운데 늦은 줄만 넣음(겹침 — 목록)"], p.rows.fb.dup + p.rows.iq.dup, "대조의 겹침 = 미리 보기의 겹침(길이 넘는 늦은 줄을 이긴 줄로 고르지 않음)");
      eq(cmp.notes["겹침에서 진 옛 줄의 학생 답(지우지 않음)"], p.iq_dup_answers, "남은 옛 답 수 = 미리 보기 iq_dup_answers " + JSON.stringify(cmp.notes));
      eq(cmp.notes["어느 옛 줄에도 없는 학생 답(지우지 않음 — 확인)"], 1, "사람이 더한 답은 따로 셈");
    });

    await t.step("이모지가 든 긴 글(DB 글자 수로는 한도 안 · JS length 로는 넘음): 옮기기가 넣은 줄을 대조도 이긴 줄로 고름(PR #76 검수 1번)", async () => {
      // 한도 바로 그 값(검수 K7 낮음 3): DB length 20000·200(옮기기 넣음), JS length 40000·400 · 자소서 50001(DB 한도 100000 안, JS 100002)
      const fbText = "😀".repeat(20000), base = "🧪".repeat(200), psText = "✍️".repeat(1) + "📝".repeat(50000);
      await sql`insert into science.teacher_feedbacks (id, student_link, question_no, version_label, feedback, updated_at) values
        (${U(35)}, ${LINK.a}, '1', '인천과학고', ${fbText}, ${T(60 * 24 * 5)})`;
      await sql`insert into science.interview_practice (id, student_link, statement_questions_json, record_questions_json, base_version_ps, base_version_record, answers_json, created_at)
        values (${U(64)}, ${LINK.a}, ${JSON.stringify(Q.slice(0, 1))}, '', ${base}, null, '{}', ${T(43)})`;
      await sql`insert into science.personal_statements (id, student_link, question_no, version_label, content, updated_at, writer) values
        (${U(29)}, ${LINK.a}, '7', '인천과학고', ${psText}, ${T(44)}, '학생')`;
      data = await extract(sciJob, URL);
      const r = await loadOver(6, sciJob, URL, data, { apply: true, runBy: "test", opts }) as J;
      ok(r.run_id);
      eq((await one(`select feedback = '${fbText}' as same from admission.essay_feedback where track_id = ${ta}`)).same, true, "옮기기는 이모지 피드백(늦은 줄)을 넣음");
      eq((await one(`select base_version = '${base}' as same from admission.interviews where track_id = ${ta} and kind = 'ps'`)).same, true, "옮기기는 이모지 기준판(늦은 줄)을 넣음");
      const cmp = await compareSci(sql, data);
      eq(cmp.diffs, {}, "대조 차이 0 " + JSON.stringify(cmp.examples));
      eq((await one(`select length(content) as n from admission.essays where legacy_key = '${SCI_REF.ps + U(29)}'`)).n, 2 + 50000, "옮기기는 이모지 자소서를 넣음(DB 글자 수 50002)");
      // 그 자소서 줄이 W-HUB 에서 빠졌다면 대조가 잡아야 함(자소서 valid 도 DB 글자 수로) — 되돌리는 트랜잭션 안에서만 지워 봄
      const lost = await sql.begin(async (tx) => {
        await tx`delete from admission.essays where legacy_key = ${SCI_REF.ps + U(29)}`;
        const c = await compareSci(tx, data);
        throw Object.assign(new Error("되돌림"), { c });
      }).catch((e) => (e as { c?: { diffs: Record<string, number> } }).c);
      eq(lost?.diffs["넣을 수 있는 자소서 줄이 없음"], 1, "빠진 이모지 자소서를 대조가 잡음 " + JSON.stringify(lost?.diffs));
      eq((await one(`select count(*)::int as n from admission.essays where legacy_key = '${SCI_REF.ps + U(29)}'`)).n, 1, "트랜잭션 밖은 그대로");
    });

    // ── 생기부분석 ──
    await recSource();
    let rdata = await extract(recJob, URL);
    const ropts = { years: { [R.a]: FUT, [R.b]: FUT } };
    await t.step("생기부 1차 넣기 · 사람이 고침 · 옛 쪽 바뀜 · 2차는 --years 없이(이어진 학생은 W-HUB 학년도)", async () => {
      const r1 = await load(recJob, URL, rdata, { apply: true, runBy: "test", opts: ropts }) as J;
      eq(r1.report.catchup.total.conflict ?? 0, 0);
      const tbR = Number((await one(`select t.id from people.student_tracks t join people.student_aliases a on a.student_id = t.student_id
        where a.source = 'record' and a.source_key = '${R.b}' and t.track = 'sci'`)).id);
      // 사람: B 생기부 다시 글자로 · B 진단 처방 다시 만듦 · 사례 둘째 고침 · B 담당 교사 고침
      await sql`update admission.record_files set parsed_text = '가상 사람 다시 바꿈', sha256 = ${"b".repeat(64)}, file_size = 1 where legacy_key = ${REC_REF.file + U(87)}`;
      await sql`update admission.diagnoses set advice_json = '{"summary": "가상 사람 처방"}'::jsonb where legacy_key = ${REC_REF.diag + U(89)}`;
      await sql`update admission.exemplars set content = '가상 사람 사례', ver = ver + 1, updated_at = now() where legacy_key = ${REC_REF.ex + U(92)}`;
      await sql`update admission.profiles set teacher_name = '가상 사람 담당', ver = ver + 1, updated_by = ${HUMAN} where track_id = ${tbR}`;
      // 옛 쪽
      await sql`update public.record_files set parsed_text = parsed_text || ' 고침'`;
      await sql`update public.record_files set file_size = 7 where id = ${U(86)}`; // 옛 쪽에서 PDF 가 바뀜(크기)
      await sql`update public.analyses set model = 'gasang-model-2', scores_json = '{"currentTotal": 120}'::jsonb`;
      await sql`update public.exemplar_files set name = '가상 사례 원본 고침'`;
      await sql`update public.exemplars set content = content || ' 고침' where id in (${U(91)}, ${U(92)})`;
      await sql`delete from public.exemplars where id = ${U(93)}`;
      await sql`insert into public.exemplars (id, file_id, kind, category, outcome, content) values (${U(94)}, ${U(90)}, 'text', 'debate', 'sci_final', '가상 사례 넷')`;
      await sql`update public.students set teacher_name = teacher_name || '고침'`;
      await sql`insert into public.students (id, name, school, center_name) values (${R.c}, '가상따라생C', '가상생중', '송도')`;
      rdata = await extract(recJob, URL);
      const before = await snap();
      const p = await preview(recJob, URL, rdata, {}) as J;
      eq(await snap(), before, "미리 보기는 쓰지 않음");
      eq([p.students, p.years_from_whub], [{ link_alias: 2, review_year: 1 }, 2], "이어진 두 학생은 W-HUB 학년도, 새 학생은 학년도 확인 필요");
      eq(p.catchup.by_type, { file: { fix: 1, conflict: 1 }, diag: { fix: 1, conflict: 1 }, xfile: { fix: 1 }, ex: { fix: 1, conflict: 1, add: 1 }, pf: { fix: 1, conflict: 1 } });
      eq(p.catchup.conflicts, ["diag:" + U(89), "ex:" + U(92), "file:" + U(87), `pf:${R.b}:teacher_name`].sort());
      eq(p.old_gone.exemplars, 1);
      eq(p.pdf_changed, 1, "옛 쪽에서 PDF 크기가 바뀐 파일(보관함 PDF 는 복사 도구가 덮지 않음 — 검수 #73 6번)");
      ok(!hasName(JSON.stringify(p)));
      const r2 = await loadOver(4, recJob, URL, rdata, { apply: true, runBy: "test", opts: {} }) as J;
      eq(r2.report.catchup.by_type, p.catchup.by_type, "넣기 결과 = 미리 보기");
      eq(r2.report.pdf_changed, 1);
      eq(delta(before, await snap()), {
        "admission.record_files": { changed: 1 }, "admission.diagnoses": { changed: 1 }, "admission.exemplar_files": { changed: 1 }, "admission.exemplars": { changed: 1, added: 1 },
        "admission.profiles": { changed: 1 },
      }, "고친 줄만");
      eq((await sql`select legacy_key, parsed_text from admission.record_files where legacy_key like ${REC_REF.file + PFX + "%"} order by legacy_key`)
        .map((x) => x.parsed_text), ["가상 생기부 글 A 고침", "가상 사람 다시 바꿈"]);
      eq((await sql`select model, advice_json from admission.diagnoses where legacy_key in (${REC_REF.diag + U(88)}, ${REC_REF.diag + U(89)}) order by legacy_key`)
        .map((x) => [x.model, x.advice_json?.summary ?? null]), [["gasang-model-2", null], ["gasang-model", "가상 사람 처방"]]);
      eq((await sql`select content from admission.exemplars where legacy_key in (${REC_REF.ex + U(91)}, ${REC_REF.ex + U(92)}, ${REC_REF.ex + U(93)}) order by legacy_key`)
        .map((x) => x.content), ["가상 사례 하나 고침", "가상 사람 사례", "가상 사례 셋"], "사람이 고친 사례 그대로 · 옛 쪽에서 지워진 사례 남김");
      eq((await one(`select display_name from admission.exemplar_files where legacy_key = '${REC_REF.xfile + U(90)}'`)).display_name, "가상 사례 원본 고침");
      eq((await sql`select p.teacher_name from admission.profiles p join people.student_tracks t on t.id = p.track_id join people.student_aliases a on a.student_id = t.student_id
        and a.source = 'record' where a.source_key in (${R.a}, ${R.b}) order by a.source_key`).map((x) => x.teacher_name), ["가상담당A고침", "가상 사람 담당"]);
      const cmp = await compareRecord(sql, rdata, {});
      eq(cmp.diffs, {}, JSON.stringify(cmp.examples));
      eq(cmp.notes["부딪힘(사람이 고친 줄 — 덮지 않음)"], 4, JSON.stringify(cmp.notes));
      ok(!hasName(JSON.stringify(r2)));
    });

    await t.step("생기부 되돌리기: 고친 줄도 옮기기 값이면 지움 · 사람이 고친 것은 남김 · 지문 지움 · 다시 넣기 됨", async () => {
      const u = await undo(recJob, URL, true) as J;
      ok(u.row_state_removed > 0);
      eq((await sql`select key from core.migration_rows where job = 'record' order by key`).map((x) => x.key),
        ["diag:" + U(89), "ex:" + U(92), "file:" + U(87), `pf:${R.b}:teacher_name`, "xfile:" + U(90)].sort(), "남긴 줄(사람이 고친 줄·그 줄이 가리키는 원본)의 지문만 남음");
      eq((await sql`select legacy_key from admission.exemplars where legacy_key like ${REC_REF.ex + PFX + "%"} order by 1`).map((x) => x.legacy_key),
        [REC_REF.ex + U(92)], "사람이 고친 사례만 남음(따라잡기로 고친 사례·새 사례·옛 쪽에서 지워진 사례는 옮기기 값이라 지움)");
      eq((await sql`select parsed_text from admission.record_files where legacy_key like ${REC_REF.file + PFX + "%"}`).map((x) => x.parsed_text), ["가상 사람 다시 바꿈"]);
      const r = await loadOver(4, recJob, URL, rdata, { apply: true, runBy: "test", opts: ropts }) as J;
      ok(r.run_id, "되돌린 뒤 다시 넣기(대조 통과)");
      eq(r.report.catchup.conflicts, ["diag:" + U(89), "ex:" + U(92), "file:" + U(87), `pf:${R.b}:teacher_name`].sort(), "사람이 고친 줄은 되돌린 뒤에도 부딪힘");
    });

    await t.step("숨긴 진단은 사람이 고친 것으로 봄(검수 #73 8번): 옛 쪽이 바뀌어도 부딪힘", async () => {
      await sql`update admission.diagnoses set status = 'archived' where legacy_key = ${REC_REF.diag + U(88)}`;
      await sql`update public.analyses set model = 'gasang-model-3' where id = ${U(88)}`;
      rdata = await extract(recJob, URL);
      const r = await loadOver(5, recJob, URL, rdata, { apply: true, runBy: "test", opts: {} }) as J;
      ok(r.report.catchup.conflicts.includes("diag:" + U(88)), JSON.stringify(r.report.catchup.conflicts));
      eq((await one(`select model from admission.diagnoses where legacy_key = '${REC_REF.diag + U(88)}'`)).model, "gasang-model-2");
    });

    await t.step("생기부분석 따라잡기가 담당 교사를 고친(ver 2) 6-7 입시 칸도 과학고 첫 넣기가 채움(검수 #73 4번)", async () => {
      await sql`update public.students set teacher_name = '가상담당A새' where id = ${R.a}`;
      rdata = await extract(recJob, URL);
      await loadOver(5, recJob, URL, rdata, { apply: true, runBy: "test", opts: {} });
      const tr = Number((await one(`select t.id from people.student_tracks t join people.student_aliases a on a.student_id = t.student_id
        where a.source = 'record' and a.source_key = '${R.a}' and t.track = 'sci'`)).id);
      const p0 = await one(`select ver, updated_by, math_teacher from admission.profiles where track_id = ${tr}`);
      eq([p0.ver > 1, p0.updated_by, p0.math_teacher], [true, "migrate:record", ""]);
      await sql`insert into science.students (id, student_link, student_name, school, center_name, admission_year, target_school, math_teacher, science_teacher, result_1st,
          result_2nd, result_final, cover_letter_status, student_memo, result_gifted, record_score_ai)
        values (${U(3)}, 'CatchUpCcc03', '가상따라생A', '가상생중', '송도', ${String(FUT)}, '', '가상수쌤C', '', '', '', '', '작성전', '', '대기', '')`;
      data = await extract(sciJob, URL);
      const r = await loadOver(6, sciJob, URL, data, { apply: true, runBy: "test", opts }) as J;
      eq(r.report.students.link, 1, JSON.stringify(r.report.students));
      ok(r.report.profiles_filled >= 1);
      const p1 = await one(`select math_teacher, updated_by from admission.profiles where track_id = ${tr}`);
      eq([p1.math_teacher, p1.updated_by], ["가상수쌤C", SCI_BY]);
    });

    await t.step("생기부분석 되돌리기가 과학고가 채운 영재학교 최종(고친 사람은 그대로)을 지우지 않음(재검수 낮음 3)", async () => {
      const D = U(14);
      await sql`insert into public.students (id, name, school, center_name, teacher_name, memo) values (${D}, '가상따라생D', '가상생중', '송도', '가상담당D', '')`;
      rdata = await extract(recJob, URL);
      await loadOver(5, recJob, URL, rdata, { apply: true, runBy: "test", opts: { years: { [D]: FUT } } });
      const sidOf = async () => (await sql`select student_id from people.student_aliases where source = 'record' and source_key = ${D}`)[0]?.student_id;
      const sid = await sidOf();
      const td = Number((await one(`select id from people.student_tracks where student_id = '${sid}' and track = 'sci'`)).id);
      const p0 = await one(`select created_by, updated_by, gifted_final from admission.profiles where track_id = ${td}`);
      eq([p0.created_by, p0.updated_by, p0.gifted_final], ["migrate:record", "migrate:record", ""]);
      // 과학고 _gfill 과 같은 문장: 영재학교 최종만 채우고 고친 사람(updated_by)은 그대로·ver +1
      await sql`update admission.profiles set gifted_final = '합', ver = ver + 1, updated_at = now() where track_id = ${td} and gifted_final = ''`;
      await undo(recJob, URL, true);
      const p1 = await one(`select gifted_final, updated_by from admission.profiles where track_id = ${td}`);
      eq([p1?.gifted_final, p1?.updated_by], ["합", "migrate:record"], "영재학교 최종이 남음");
      eq(await sidOf(), sid, "그 학생·별칭도 남음(입시 학생 목록에서 그대로 열림)");
      eq((await one(`select count(*)::int n from people.student_tracks where id = ${td}`)).n, 1, "등록 줄도 남음");
    });
  } finally {
    await undo(recJob, URL, true).catch(() => {});
    await undo(sciJob, URL, true).catch(() => {});
    await cleanup(runFrom);
  }
  await t.step("끝: 이 시험이 만든 것을 모두 지움(W-HUB 표가 시작 전과 같음)", async () => {
    eq(delta(outside, await snap()), {});
    eq((await one(`select count(*)::int n from core.migration_rows`)).n, 0);
  });
} });
