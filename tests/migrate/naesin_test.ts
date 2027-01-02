// 옮겨 오기 시험: 옛 내신(문항 분석·학생 성적) → W-HUB(5-E). 로컬 Postgres(db_reset 후, 기본 :5433 — SUPABASE_DB_URL 로 바꿈).
// 옛 자료 모양(naesin 스키마 표 그대로)을 가짜 자료로 흉내 낸다(실제 학생 없음).
//   개인정보(4-D 검수 H-1): DB 로 보내는 SQL 글자에 이름이 없고(자료는 임시 표 넣기 매개변수로만), 미리 보기·확인 목록·오류에 이름 없음
//   문항 분석: 센터 잇기(달빛 → 달빛(지역)·별빛 → 작업공간 B)·표시 이름(빈 것만)·학교 합치기·과목·선택 목록(작업공간 하나)·시험·문항(번호 겹침)·직전 저장본
//   학생 성적: 명부 잇기 · A-1(학교 둘)·A-2(한 시험 두 줄)·A-3(중→고 3 차이만 잇기, 나머지 확인 목록) · A-4(고등 입학연도 거꾸로) · A-6(담당자 글자·명부 맞음 셈) ·
//     A-7·A-8(--new-students=weiz,yonsei, 기본은 보존용 줄) · 변경 기록 · 삭제 표시 줄
//   미리 보기는 쓰지 않음 · 시험 실행은 되돌림 · 넣기 · 원본 함수와 전수 대조 차이 0 · 다시 돌려 같은 결과 · 옵션 바꿔 다시(새로 채움) ·
//   다시 옮기기(전환일): 새 사이트에서 성적을 고침 · 확인 목록에 답함(서버 함수 그대로) · 학생·학교 이름을 바꿈 · 번호 칸이 긴 문항 — 멈추지 않고, 미리 보기가 먼저 알림
//   W-HUB 에서 고친 시험은 덮지 않음 · 같은 단위의 W-HUB 시험이 있으면 막음 · 되돌리기(처음 상태)
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok, rejects } from "node:assert";
import postgres from "postgres";
import { extract, load, newStudentsOpt, type OnQuery, preview, undo } from "../../tools/migrate/run.ts";
import { IN_INSERT, undoScript } from "../../tools/migrate/lib.ts";
import papers from "../../tools/migrate/jobs/naesin_papers.ts";
import results from "../../tools/migrate/jobs/naesin_results.ts";
import { compareAll } from "../../tools/migrate/naesin_compare.ts";
import { conflictsOf } from "../../tools/migrate/conflict.ts";
import { LOGS } from "../../tools/migrate/removed.ts";
import schoolActs from "../../supabase/functions/api/areas/admin/schools.ts";
import { decide, undo as undoDecision } from "../../supabase/functions/api/lib/merge_apply.ts";

const URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
const sql = postgres(URL, { prepare: false, max: 1, onnotice: () => {} });
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
// deno-lint-ignore no-explicit-any
type J = any;

const NAMES = ["가온", "나린", "다올", "라희", "마루", "바다", "사랑", "아라", "자람", "차오", "카이", "타니", "하람", "파랑"];
const hasName = (t: string) => NAMES.find((n) => t.includes(n));

async function setSource() {
  await sql.unsafe(`drop schema if exists naesin cascade; create schema naesin;
    create table naesin.regions (name text primary key, sort int not null default 0, center_name text not null default '');
    create table naesin.schools (id bigint primary key, name text not null, level text not null, sort int not null default 0, active boolean not null default true, region text not null);
    create table naesin.subjects (region text not null, name text not null, layout text not null default 'basic', sort int not null default 0, active boolean not null default true);
    create table naesin.codes (id bigint primary key, kind text not null, subject text not null, level text not null, name text not null, sort int not null default 0, region text not null);
    create table naesin.exams (id bigint primary key, year int not null, subject text not null, school_id bigint not null, grade int not null, semester int not null, term text not null,
      author text not null default '', comment text not null default '', memo text not null default '', updated_at timestamptz not null default now(), updated_by text not null default '');
    create table naesin.questions (id bigint generated always as identity primary key, exam_id bigint not null, seq int not null, no text not null default '', form text not null default '',
      source text not null default '', qtype text not null default '', unit text not null default '', difficulty text not null default '', variant text not null default '',
      content text not null default '', note text not null default '');
    create table naesin.exam_backups (year int not null, subject text not null, school_id bigint not null, grade int not null, semester int not null, term text not null,
      author text not null default '', comment text not null default '', memo text not null default '', questions jsonb not null default '[]', saved_at timestamptz not null,
      saved_by text not null default '', backup_at timestamptz not null default now());
    create table naesin.results (id uuid primary key default gen_random_uuid(), region text not null, year int not null, semester int not null, term text not null, subject text not null,
      detail_subject text not null default '', school_name text not null, school_id bigint, level text not null, grade int not null, entry_year int generated always as (year - grade) stored,
      student_name text not null, name_no int not null default 0, teacher text not null default '', score numeric(5,1), achievement text not null default '', rank_grade text not null default '',
      status text not null default '정상', memo text not null default '', ver int not null default 1, deleted boolean not null default false, source text not null default '입력',
      created_at timestamptz not null default now(), created_by text not null default '', updated_at timestamptz not null default now(), updated_by text not null default '');
    create table naesin.results_log (id bigint generated always as identity primary key, result_id uuid not null, region text not null, exam_key text not null, action text not null,
      field text not null default '', before text, after text, by_name text not null default '', at timestamptz not null default now());`);
  await sql.unsafe(`insert into naesin.regions values ('송도', 10, '가상학원 송도'), ('달빛', 20, ''), ('청라', 30, '가상학원 청라'), ('산본', 40, '가상학원 산본'),
    ('세종', 50, ''), ('물빛', 60, '');
    insert into naesin.schools values (1, '다래중', '중', 10, true, '청라'), (2, '해솔중', '중', 20, true, '청라'), (3, '다래고', '고', 30, true, '청라'), (4, '옛중', '중', 40, false, '청라'),
      (5, '별빛중', '중', 10, true, '세종'), (6, '별빛고', '고', 20, true, '세종'), (7, '솔빛중', '중', 10, true, '산본'), (8, '물빛중', '중', 10, false, '물빛'),
      (9, '소라중', '중', 10, true, '송도'), (10, '달빛중', '중', 10, true, '달빛');
    insert into naesin.subjects select r.name, s.n, s.l, s.o, s.a from naesin.regions r, (values ('수학', 'basic', 10, true), ('과학', 'basic', 20, true), ('영어', 'english', 30, false)) s(n, l, o, a);
    insert into naesin.codes select row_number() over (), c.k, c.s, c.l, c.n, c.o, r.name from naesin.regions r,
      (values ('form', '수학', '중', '객관식', 10), ('form', '수학', '중', '서술형', 20), ('difficulty', '수학', '중', '상', 10), ('unit', '수학', '중', '[중2] 함수 (22개정)', 10),
              ('variant', '영어', '고', '유', 10), ('qtype', '영어', '중', '빈칸', 10)) c(k, s, l, n, o);
    insert into naesin.exams values (101, 2025, '수학', 1, 2, 1, '중간', '가쌤', '전체적으로 무난한 시험이었습니다.', '', '2026-11-01 10:00+09', '가져오기'),
      (102, 2025, '수학', 3, 1, 1, '기말', '', '', '메모 한 줄', '2026-11-02 10:00+09', '나'),
      (103, 2026, '영어', 5, 2, 2, '중간', 'T', '', '', '2026-11-03 10:00+09', ''),
      (104, 2024, '과학', 7, 3, 2, '기말', '', '', '', '2026-11-04 10:00+09', '');
    insert into naesin.questions (exam_id, seq, no, form, qtype, unit, difficulty, content, note) values
      (101, 1, '1', '객관식', '계산', '[중2] 함수 (22개정)', '상', '일차함수 그래프', ''), (101, 2, '2', '객관식', '이해', '[중2] 함수 (22개정)', '특상', '', '비고 <b>'),
      (101, 3, '서술형1', '서술형', '추론', '', '중', '긴 내용 "따옴표" & 기호', ''),
      (102, 1, '1', '객관식', '', '', '하', '', ''), (102, 2, '1', '객관식', '', '', '하', '', '번호 겹침');
    insert into naesin.questions (exam_id, seq, no, form, source, qtype, difficulty, variant, content) values
      (103, 1, '1', '객관식', '교과서', '빈칸', '상', '', '빈칸 추론'), (103, 2, '2', '서술형', '외부', '어법', '중', '', '');
    insert into naesin.exam_backups values (2025, '수학', 1, 2, 1, '중간', '가쌤', '예전 총평', '', '[{"no":"1","form":"객관식","source":"","qtype":"계산","unit":"","difficulty":"상","variant":"","content":"","note":""}]',
      '2026-10-30 09:00+09', '가져오기', '2026-11-01 10:00+09');`);
  // 학생 성적: [이름, 번호, 센터, 학교 id·이름, 급, 학년, 학년도, 학기, 시험, 과목, 점수, 상태, 담당자, 상세 과목, 삭제]
  const R: [string, number, string, number, string, string, number, number, number, string, string, number | null, string, string, string, boolean][] = [
    ["가온", 0, "청라", 1, "다래중", "중", 2, 2025, 1, "중간", "수학", 95, "정상", "김T", "", false], // 명부와 맞음(입학 2024)
    ["가온", 0, "청라", 1, "다래중", "중", 2, 2025, 1, "기말", "수학", 100, "정상", "김T", "", false],
    ["나린", 0, "청라", 1, "다래중", "중", 3, 2025, 1, "중간", "수학", 88.5, "정상", "이T", "", false], // 중3 → 고1(입학기준연도 3 차이) = 한 사람
    ["나린", 0, "청라", 3, "다래고", "고", 1, 2026, 1, "중간", "과학", 92, "정상", "이T", "물리", false],
    ["다올", 0, "청라", 1, "다래중", "중", 2, 2025, 1, "중간", "수학", 77, "정상", "", "", false], // A-1 같은 해 학교 둘
    ["다올", 0, "청라", 2, "해솔중", "중", 2, 2025, 1, "기말", "수학", 81, "정상", "", "", false],
    ["라희", 0, "청라", 1, "다래중", "중", 1, 2025, 1, "중간", "수학", 90, "정상", "", "", false], // A-2 한 시험에 두 줄(학교만 다름)
    ["라희", 0, "청라", 2, "해솔중", "중", 1, 2025, 1, "중간", "수학", 60, "정상", "", "", false],
    ["마루", 0, "청라", 1, "다래중", "중", 3, 2025, 1, "기말", "수학", 99.9, "정상", "", "", false], // A-3 3 차이 아님
    ["마루", 0, "청라", 3, "다래고", "고", 2, 2026, 1, "중간", "과학", 85, "정상", "", "", false],
    ["바다", 2, "청라", 1, "다래중", "중", 1, 2025, 1, "기말", "수학", null, "정상", "박", "", false], // 번호 2·점수 빈칸
    ["사랑", 0, "청라", 2, "해솔중", "중", 1, 2025, 1, "기말", "수학", 70, "정상", "", "", false], // 명부에 같은 이름(입학연도 다름)
    ["아라", 0, "세종", 5, "별빛중", "중", 2, 2025, 2, "중간", "영어", 100, "정상", "Kim", "", false], // 작업공간 B(A-8)
    ["자람", 0, "세종", 6, "별빛고", "고", 1, 2025, 2, "중간", "영어", 93.3, "정상", "Kim", "영어Ⅰ", false],
    ["차오", 0, "청라", 2, "해솔중", "중", 2, 2025, 1, "기말", "수학", 50, "정상", "", "", true], // 옛 삭제 표시
    ["카이", 0, "청라", 2, "해솔중", "중", 3, 2025, 1, "기말", "수학", 95, "특강신청", "김T", "", false], // 상태 특강신청(통계 제외)
    ["타니", 0, "청라", 1, "다래중", "중", 2, 2025, 1, "기말", "수학", 90, "정상", "", "", false], // 같은 이름이 다른 센터 명부에
  ];
  for (const [i, x] of R.entries()) {
    const id = `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`;
    await sql`insert into naesin.results (id, student_name, name_no, region, school_id, school_name, level, grade, year, semester, term, subject, score, status, teacher, detail_subject,
                deleted, source, created_by, updated_by, created_at, updated_at)
              values (${id}, ${x[0]}, ${x[1]}, ${x[2]}, ${x[3]}, ${x[4]}, ${x[5]}, ${x[6]}, ${x[7]}, ${x[8]}, ${x[9]}, ${x[10]}, ${x[11]}, ${x[12]}, ${x[13]}, ${x[14]}, ${x[15]},
                      '시트이관', '가', ${i === 0 ? "나" : "가"}, '2026-11-10 10:00+09', '2026-11-11 10:00+09')`;
  }
  await sql`insert into naesin.results_log (result_id, region, exam_key, action, field, before, after, by_name, at) values
    ('00000000-0000-4000-8000-000000000001', '청라', '2025|1|중간|수학', '수정', 'score', '90', '95', '나', '2026-11-16 10:00+09'),
    ('00000000-0000-4000-8000-000000000001', '청라', '2025|1|중간|수학', '되돌리기', 'score', '95', '90', '나', '2026-11-16 10:01+09'),
    ('00000000-0000-4000-8000-000000000001', '청라', '2025|1|중간|수학', '수정', 'score', '90', '95', '다', '2026-11-16 10:02+09')`;
}
const C = async () => (await sql`select (select count(*) from org.schools)::int as schools, (select count(*) from exam_analysis.subjects)::int as subjects,
  (select count(*) from exam_analysis.codes)::int as codes, (select count(*) from exam_analysis.papers)::int as papers, (select count(*) from exam_analysis.paper_questions)::int as q,
  (select count(*) from exam_analysis.paper_backups)::int as bk, (select count(*) from people.students)::int as students,
  (select count(*) from people.student_aliases where source = 'naesin')::int as aliases, (select count(*) from people.merge_queue where source = 'naesin')::int as mq,
  (select count(*) from assess.assessments where kind = 'naesin')::int as units, (select count(*) from assess.attempts where kind = 'naesin')::int as attempts,
  (select count(*) from assess.attempt_log)::int as logs, (select string_agg(display_name, ',' order by id) from org.centers where kind = 'current') as dn`)[0];

/** H-1: DB 로 보낸 글자를 모아, 이름은 '임시 표 넣기' 매개변수에만 있는지 본다 */
function recorder() {
  const seen: { q: string; p: unknown[] }[] = [];
  const on: OnQuery = (q, p) => seen.push({ q, p: p ?? [] });
  const check = (what: string, data = true) => {
    ok(seen.length > 0, `${what}: 보낸 문장이 기록되지 않음`);
    for (const x of seen) {
      ok(!hasName(x.q), `${what}: SQL 글자에 이름이 들어감 — ${x.q.slice(0, 80)}`);
      if (x.q !== IN_INSERT) ok(!x.p.some((v) => hasName(JSON.stringify(v) ?? "")), `${what}: 임시 표 넣기 밖의 매개변수에 이름 — ${x.q.slice(0, 80)}`);
    }
    if (data) ok(seen.some((x) => x.q === IN_INSERT && hasName(JSON.stringify(x.p))), `${what}: 자료가 매개변수로 가지 않음`);
    seen.length = 0;
  };
  return { on, check };
}
/** 보존용 줄(새 학생을 만들지 않음) */
const KEEP = { new_students: ["none"] };
const centerId = async (name: string, ws = "weiz") => (await sql`select id from org.centers where workspace_id = ${ws} and name = ${name}`)[0].id;

Deno.test("옛 내신 문항 분석·학생 성적 옮겨 오기(5-E)", async (t) => {
  await setSource();
  // 지금 W-HUB(실서버와 같은 모양): 다래 센터에 같은 이름 학교 하나(합쳐짐), 소라 표시 이름은 W-HUB 에서 이미 고침, 명부 학생 셋, 강사 하나
  await sql`insert into org.schools (workspace_id, center_id, name, level, active, sort) values ('weiz', ${await centerId("청라")}, '다래중', '중', true, 5)`;
  await sql`update org.centers set display_name = 'W-HUB 송도' where workspace_id = 'weiz' and name = '송도'`;
  for (const [name, center, entry] of [["가온", "청라", 2024], ["사랑", "청라", 2020], ["타니", "송도", 2024]] as const) {
    await sql`insert into people.students (workspace_id, name, center_id, entry_year, created_by) values ('weiz', ${name}, ${await centerId(center)}, ${entry}, 'test')`;
  }
  await sql`insert into org.staff (workspace_id, name) values ('weiz', '김T')`;
  const base = await C();
  const rec = recorder();
  const pd = await extract(papers, URL), rd = await extract(results, URL);

  await t.step("원본: 센터 6·학교 10·과목 18·선택 목록 36·시험 4·문항 7·저장본 1 / 성적 17·변경 기록 3", () => {
    eq([pd.check.regions, pd.check.schools, pd.check.subjects, pd.check.codes, pd.check.exams, pd.check.questions, pd.check.backups], [6, 10, 18, 36, 4, 7, 1]);
    eq([rd.check.results, rd.check.logs, rd.check.scores, rd.check.units, rd.check.special, rd.check.deleted], [17, 3, 16, 4, 1, 1]);
    eq(rd.check.score_sum10, 13667);
  });

  await t.step("성적을 먼저 넣으려 하면 막음(학교·과목 없음) — 아무것도 안 바뀜", async () => {
    const p = await preview(results, URL, rd, {}) as J;
    ok(p.blockers.schools_missing > 0 && p.blockers.subjects_missing > 0, JSON.stringify(p.blockers));
    await rejects(load(results, URL, rd, { apply: true, runBy: "test" }), /naesin_papers 를 먼저/);
    eq(await C(), base);
  });

  let pp: J;
  await t.step("문항 분석 미리 보기: 쓰지 않음 · 센터 잇기 · 학교 합치기 · 표시 이름은 빈 것만", async () => {
    pp = await preview(papers, URL, pd, {}, rec.on) as J;
    rec.check("문항 미리 보기", false);
    eq(await C(), base);
    const cen = Object.fromEntries(pp.centers.map((c: J) => [c.old, c]));
    eq([cen["달빛"].to, cen["물빛"].to, cen["세종"].workspace, cen["세종"].to], ["달빛(지역)", "물빛(지역)", "yonsei", "세종"]);
    eq([cen["송도"].display_name, cen["청라"].display_name, cen["세종"].display_name], ["kept_whub", "set", "none"]);
    eq(cen["청라"].schools, { old: 4, inactive: 1, existing: 1, new: 3 });
    eq(pp.exam_actions, { new: 4 });
    eq(pp.workspaces.weiz.codes, { old_rows: 30, distinct: 6, new: 6 });
    eq(pp.workspaces.yonsei.codes, { old_rows: 6, distinct: 6, new: 6 });
    eq(pp.question_no_repeats, 1);
    eq(Object.values(pp.blockers).every((v) => (Array.isArray(v) ? v.length === 0 : typeof v === "object" ? Object.keys(v as object).length === 0 : v === 0)), true, JSON.stringify(pp.blockers));
  });

  await t.step("문항 분석 넣기 → 대조 통과 · 다시 돌리면 모두 same · 바뀐 시험만 refresh · W-HUB 에서 고친 시험은 kept", async () => {
    const r0 = await load(papers, URL, pd, { apply: false, runBy: "test" });
    ok(r0.run_id);
    eq(await C(), base, "시험 실행은 되돌림");
    const r1 = await load(papers, URL, pd, { apply: true, runBy: "test", onQuery: rec.on }) as J;
    rec.check("문항 넣기", false);
    eq(r1.report.exam_actions, { new: 4 });
    eq([r1.report.new_school_ids.length, r1.report.new_subject_ids.length, r1.report.new_code_ids.length, r1.report.display_names.length], [9, 18, 12, 2]);
    const c1 = await C();
    eq([c1.schools, c1.subjects, c1.codes, c1.papers, c1.q, c1.bk], [10, 18, 12, 4, 7, 1]);
    ok(String(c1.dn).includes("W-HUB 송도") && String(c1.dn).includes("가상학원 청라"));
    eq((await sql`select active from org.schools where name = '옛중'`)[0].active, false, "비활성 그대로");
    const r2 = await load(papers, URL, pd, { apply: true, runBy: "test" }) as J;
    eq([r2.report.exam_actions, r2.report.new_school_ids, r2.report.backup_actions], [{ same: 4 }, [], { same: 1 }]);
    eq(await C(), c1);
    // 옛 사이트에서 시험 하나 고침 → refresh, W-HUB 에서 다른 시험을 고침 → kept(덮지 않음)
    await sql`update naesin.questions set content = '고친 내용' where exam_id = 102 and seq = 2`;
    await sql`update exam_analysis.papers set comment = 'W-HUB 에서 고침', ver = 2, updated_by = 'teacher@test.kr' where legacy_ref = 'naesin.exams:103'`;
    const pd2 = await extract(papers, URL);
    const r3 = await load(papers, URL, pd2, { apply: true, runBy: "test" }) as J;
    eq(r3.report.exam_actions, { same: 2, refresh: 1, kept: 1 });
    eq((await sql`select content from exam_analysis.paper_questions q join exam_analysis.papers p on p.id = q.paper_id where p.legacy_ref = 'naesin.exams:102' and q.seq = 2`)[0].content, "고친 내용");
    eq((await sql`select comment from exam_analysis.papers where legacy_ref = 'naesin.exams:103'`)[0].comment, "W-HUB 에서 고침");
    await sql`update naesin.questions set content = '' where exam_id = 102 and seq = 2`;
    await sql`update exam_analysis.papers set comment = '', ver = 1, updated_by = 'migrate:naesin' where legacy_ref = 'naesin.exams:103'`;
    await load(papers, URL, pd, { apply: true, runBy: "test" });
  });

  await t.step("0054 가 비고를 세부 내용 아래에 붙인 시험(ver 만 오름)도 사람이 고친 것이 아님: 같으면 same · 옛에서 바뀌면 refresh · 대조 차이 없음", async () => {
    // 0054(비고 옮기기)와 같은 갱신: 붙지 않은 비고만 붙이고 그 시험의 ver 를 올림(고친 사람은 그대로)
    const memo = () => sql`with q as (update exam_analysis.paper_questions q set content = case when btrim(q.content) = '' then '[메모] ' || q.note else q.content || chr(10) || '[메모] ' || q.note end
        where btrim(q.note) <> '' and q.content not like '%[메모] ' || q.note returning q.paper_id)
      update exam_analysis.papers p set ver = ver + 1 where p.id in (select paper_id from q)`;
    const content = async () => (await sql`select q.content from exam_analysis.paper_questions q join exam_analysis.papers p on p.id = q.paper_id where p.legacy_ref = 'naesin.exams:102' and q.seq = 2`)[0].content;
    const same = async (d: J, what: string) => {
      eq((await load(papers, URL, d, { apply: true, runBy: "test" }) as J).report.exam_actions, { same: 4 }, what);
      const cmp = await compareAll(sql, d, rd);
      eq([cmp.exams, cmp.diffs["문항 칸"], cmp.diffs["문항 지문"]], [4, undefined, undefined], what);
    };
    await memo();
    eq(await content(), "[메모] 번호 겹침");
    await same(pd, "세부 내용이 비었던 문항");
    eq(await content(), "[메모] 번호 겹침", "same 은 붙은 메모를 그대로 둠");
    await sql`update naesin.questions set content = '고친 내용' where exam_id = 102 and seq = 2`;
    const px = await extract(papers, URL);
    eq((await load(papers, URL, px, { apply: true, runBy: "test" }) as J).report.exam_actions, { same: 3, refresh: 1 });
    eq(await content(), "고친 내용", "새로 채운 뒤에는 0054 를 한 번 더 돌린다");
    await memo();
    eq(await content(), "고친 내용\n[메모] 번호 겹침");
    await same(px, "세부 내용 아래에 붙은 문항");
    // 메모가 붙은 뒤 세부 내용이 정말 달라졌으면 대조가 잡는다
    await sql`update exam_analysis.paper_questions set content = '다른 ' || content where content like '고친 내용%'`;
    eq((await compareAll(sql, px, rd)).diffs["문항 칸"], 1);
    await sql`update naesin.questions set content = '' where exam_id = 102 and seq = 2`;
    eq((await load(papers, URL, pd, { apply: true, runBy: "test" }) as J).report.exam_actions, { same: 3, refresh: 1 });
    // 101 의 메모는 붙은 채로 둔다 → 아래 단계의 전수 대조 · 되돌리기(시험 4개 모두 지움)가 그대로 맞아야 함
    eq((await sql`select count(*)::int as n from exam_analysis.paper_questions where content like '[메모]%'`)[0].n, 1);
  });

  let rp: J;
  await t.step("성적 미리 보기(--new-students=none: 새 학생 만들지 않음): 쓰지 않음 · 이름 없음 · A-1·A-2·A-3·명부 잇기·보존용", async () => {
    const before = await C();
    rp = await preview(results, URL, rd, KEEP, rec.on) as J;
    rec.check("성적 미리 보기");
    eq(await C(), before);
    ok(!hasName(JSON.stringify(rp)), "미리 보기 결과에 이름 없음");
    eq(rp.unit_actions, { new: 4 });
    eq(rp.people.by_action, { link: 1, keep: 7, q_a1: 2, q_a3: 2, q_roster: 1 });
    eq([rp.people.old_keys, rp.people.groups, rp.people.a1_keys, rp.people.a2_cases], [16, 13, 2, 1]);
    eq(rp.people.a3_pairs, { middle_high_key_pairs: 2, entry_diff_3: 1 });
    eq(rp.people.groups_with_middle_and_high, 1, "나린: 중3 → 고1 한 묶음");
    eq(rp.teachers.rows_match_one_staff, 3);
    eq(rp.teachers.names_no_match, 3);
    eq(rp.logs.actions, { "수정→edit": 2, "되돌리기→undo": 1 });
    const kinds = rp.review.map((x: J) => x.kind).sort();
    eq(kinds, ["q_a1", "q_a1", "q_a3", "q_a3", "q_roster"]);
    eq(rp.workspaces.yonsei.students.keep, 2);
    eq(Object.values(rp.blockers).every((v) => (Array.isArray(v) ? v.length === 0 : typeof v === "object" ? Object.keys(v as object).length === 0 : v === 0)), true, JSON.stringify(rp.blockers));
  });

  await t.step("성적 넣기(none) → 대조 통과 · 원본 함수와 전수 대조 차이 0 · 확인 목록 5 · 다시 돌리면 same", async () => {
    const before = await C();
    await load(results, URL, rd, { apply: false, runBy: "test", opts: KEEP });
    eq(await C(), before, "시험 실행은 되돌림");
    const r = await load(results, URL, rd, { apply: true, runBy: "test", onQuery: rec.on, opts: KEEP }) as J;
    rec.check("성적 넣기");
    eq(r.report.unit_actions, { new: 4 });
    eq(r.report.students_new, 0);
    const c = await C();
    eq([c.units, c.attempts, c.logs, c.mq, c.aliases, c.students], [4, 17, 3, 5, 1, base.students]);
    eq((await sql`select count(*)::int as n from assess.attempts where kind = 'naesin' and student_id is null`)[0].n, 15);
    eq((await sql`select count(*)::int as n from assess.attempts where kind = 'naesin' and deleted_at is not null`)[0].n, 1);
    eq((await sql`select array_agg(action order by at) as a from assess.attempt_log`)[0].a, ["edit", "undo", "edit"]);
    ok(!(await sql`select reason, payload::text as p from people.merge_queue`).some((q) => hasName(q.reason + q.p)), "확인 목록 사유·내용에 이름 없음");
    const cmp = await compareAll(sql, pd, rd);
    eq(cmp.diffs, {}, JSON.stringify(cmp.examples));
    eq([cmp.exams, cmp.questions, cmp.backups, cmp.results, cmp.logs], [4, 7, 1, 17, 3]);
    ok(cmp.values > 300, String(cmp.values));
    const r2 = await load(results, URL, rd, { apply: true, runBy: "test", opts: KEEP }) as J;
    eq(r2.report.unit_actions, { same: 4 });
    eq(await C(), c);
  });

  await t.step("센터 표기 바꿈(0021): 두 센터 이름을 새 꼴(괄호 없음)로 바꿔도 같은 센터로 잇고, 문항 분석·성적을 다시 넣어도 모두 same · 늘지 않음 · 대조 차이 0", async () => {
    const before = await C();
    const ren = async (a: string, b: string) => { await sql`update org.centers set name = ${b} where workspace_id = 'weiz' and name = ${a}`; };
    await ren("달빛(지역)", "지역달빛"); await ren("물빛(지역)", "지역물빛");
    eq((await sql`select name, aliases from org.centers where workspace_id = 'weiz' and name like '지역%' order by sort`).map((x) => [x.name, x.aliases]),
      [["지역달빛", ["달빛", "달빛(지역)"]], ["지역물빛", ["물빛", "물빛(지역)"]]], "옛 이름이 목록에 더해짐");
    const p = await preview(papers, URL, pd, {}) as J;
    const cen = Object.fromEntries(p.centers.map((c: J) => [c.old, c]));
    eq([cen["달빛"].to, cen["물빛"].to, cen["세종"].workspace, cen["세종"].to], ["지역달빛", "지역물빛", "yonsei", "세종"]);
    eq(((await load(papers, URL, pd, { apply: true, runBy: "test" })) as J).report.exam_actions, { same: 4 });
    eq(((await load(results, URL, rd, { apply: true, runBy: "test", opts: KEEP })) as J).report.unit_actions, { same: 4 });
    eq(await C(), before, "학교·과목·시험·성적·학생이 늘지 않음");
    eq((await compareAll(sql, pd, rd)).diffs, {});
    // 처음대로(이름 먼저 — 트리거가 목록에 더함, 목록은 그 뒤에)
    await ren("지역달빛", "달빛(지역)"); await ren("지역물빛", "물빛(지역)");
    await sql`update org.centers set aliases = array[split_part(name, '(', 1)] where workspace_id = 'weiz' and name in ('달빛(지역)', '물빛(지역)')`;
  });

  await t.step("기본(= --new-students=weiz,yonsei, A-7·A-8): 보존용 줄이 새 학생에 이어짐 · 고등 입학연도 거꾸로(A-4) · 같은 이름 다른 센터는 확인 목록", async () => {
    const opts = { new_students: ["weiz", "yonsei"] };
    const p = await preview(results, URL, rd, opts) as J;
    eq((await preview(results, URL, rd, {}) as J).people, p.people, "기본 = 두 작업공간 모두 새 학생");
    eq(p.centers.map((c: J) => [c.to, c.students.new_by_last_year]), [["청라", { 2025: 3, 2026: 1 }], ["세종", { 2025: 2 }]]);
    eq(p.people.by_action, { alias: 1, new: 6, q_a1: 2, q_a3: 2, q_roster: 1, q_elsewhere: 1 });
    eq(p.people.new_students_entry, { set: 6, blank: 0 });
    const r = await load(results, URL, rd, { apply: true, runBy: "test", opts }) as J;
    eq(r.report.students_new, 6);
    eq(r.report.unit_actions, { refresh: 4 });
    // 나린: 중3(2025) → 고1(2026) 한 사람, 명부 입학연도 = 2023(중1 입학). 자람: 고1(2025) → 2022
    const st = await sql`select s.entry_year, count(t.id)::int as n, s.workspace_id from people.students s join assess.attempts t on t.student_id = s.id
                         where s.created_by = 'migrate:naesin' group by s.id order by 2 desc, 1, 3`;
    eq(st.map((x) => [x.n, x.entry_year, x.workspace_id]), [[2, 2023, "weiz"], [1, 2022, "yonsei"], [1, 2023, "weiz"], [1, 2024, "weiz"], [1, 2024, "yonsei"], [1, 2025, "weiz"]]);
    const cmp = await compareAll(sql, pd, rd);
    eq(cmp.diffs, {}, JSON.stringify(cmp.examples));
    const r2 = await load(results, URL, rd, { apply: true, runBy: "test", opts }) as J;
    eq([r2.report.unit_actions, r2.report.students_new], [{ same: 4 }, 0]);
  });

  await t.step("W-HUB 에서 고친 단위는 덮지 않음(kept) · 대조는 옛 자료로 셈 · 같은 단위의 W-HUB 시험이 있으면 막음", async () => {
    const [a] = await sql`select t.id, t.assessment_id from assess.attempts t where t.legacy_ref = 'naesin.results:00000000-0000-4000-8000-000000000013'`;
    await sql`update assess.attempts set memo = '선생님이 고침', updated_by = 'teacher@test.kr' where id = ${a.id}`;
    const r = await load(results, URL, rd, { apply: true, runBy: "test", opts: { new_students: ["weiz", "yonsei"] } }) as J;
    eq(r.report.unit_actions, { same: 3, kept: 1 });
    eq((await sql`select memo from assess.attempts where id = ${a.id}`)[0].memo, "선생님이 고침");
    await sql`update assess.attempts set memo = '', updated_by = 'migrate:naesin' where id = ${a.id}`;
    // 옮긴 것이 아닌 같은 단위 시험
    const [u] = await sql`select id, legacy_ref from assess.assessments where legacy_ref like 'naesin.results:세종%'`;
    await sql`update assess.assessments set legacy_ref = null where id = ${u.id}`;
    await rejects(load(results, URL, rd, { apply: true, runBy: "test" }), /이미 있어.*1개\(예: .*영어/);
    const rc = conflictsOf(await preview(results, URL, rd, {}));
    eq([rc.n, rc.blocked, rc.examples.length], [1, 1, 1], "미리 보기도 막는 부딪힘으로 셈");
    // 문항 분석도 같다: 옮긴 것이 아닌 같은 시험
    await sql`update exam_analysis.papers set legacy_ref = null where legacy_ref = 'naesin.exams:101'`;
    await rejects(load(papers, URL, pd, { apply: true, runBy: "test" }), /이미 있어.*1개\(예: naesin\.exams:101\)/);
    eq(conflictsOf(await preview(papers, URL, pd, {})).examples, ["naesin.exams:101"]);
    await sql`update exam_analysis.papers set legacy_ref = 'naesin.exams:101' where workspace_id = 'weiz' and legacy_ref is null`;
    await sql`update assess.assessments set legacy_ref = ${u.legacy_ref} where id = ${u.id}`;
  });

  await t.step("되돌리기: 성적 → 문항 분석 차례로, 처음 상태 · 되돌리기 SQL 에 자료 없음", async () => {
    ok(!hasName(undoScript(results, { apply: true })) && !hasName(undoScript(papers, { apply: true })));
    const dry = await undo(results, URL, false) as J;
    eq(dry.units_removed, 4);
    const u1 = await undo(results, URL, true) as J;
    eq([u1.units_removed, u1.students_removed, u1.units_kept_edited], [4, 6, 0]);
    const u2 = await undo(papers, URL, true) as J;
    eq([u2.exams_removed, u2.schools_removed, u2.subjects_removed, u2.codes_removed, u2.backups_removed], [4, 9, 18, 12, 1]);
    const c = await C();
    eq({ ...c, mq: 0 }, { ...base, mq: 0 });
    eq(c.mq, 0);
  });

  await t.step("검수 PR #30: 목록에 같은 센터·이름 학생이 번호만 다르면 새로 만들지 않고 확인 목록 · 옛 자료에 그 번호 사람이 따로 있으면 그 사람으로 잇기", async () => {
    // 목록: 하람(번호 1, 입학 2024) · 파랑(번호 1, 입학 2024). 옛 성적: 하람 번호 0(중2 2025 → 입학 2024) · 파랑 번호 1(같은 사람) · 파랑 번호 0(중1, 다른 사람)
    const cid = await centerId("청라");
    for (const n of ["하람", "파랑"]) await sql`insert into people.students (workspace_id, name, name_no, center_id, entry_year, created_by) values ('weiz', ${n}, 1, ${cid}, 2024, 'test')`;
    const X: [string, number, number, number][] = [["하람", 0, 2, 80], ["파랑", 1, 2, 81], ["파랑", 0, 1, 82]];
    for (const [i, [n, no, grade, score]] of X.entries()) {
      await sql`insert into naesin.results (id, student_name, name_no, region, school_id, school_name, level, grade, year, semester, term, subject, score, status, deleted, source, created_by, updated_by)
                values (${"00000000-0000-4000-8000-0000000001" + String(i).padStart(2, "0")}, ${n}, ${no}, '청라', 1, '다래중', '중', ${grade}, 2025, 1, '중간', '수학', ${score}, '정상', false, '시트이관', '가', '가')`;
    }
    const rd2 = await extract(results, URL);
    await load(papers, URL, pd, { apply: true, runBy: "test" });
    const p = await preview(results, URL, rd2, {}) as J;
    eq([p.people.roster_same_name_other_no, p.people.by_action.q_name_no], [1, 1]);
    eq(p.centers.find((c: J) => c.to === "청라").students.same_name_other_no, 1);
    ok(!hasName(JSON.stringify(p.review ?? [])), "확인 목록에 이름 없음");
    const k = await preview(results, URL, rd2, KEEP) as J;
    eq(k.people.by_action.q_name_no, 1, "새 학생을 만들지 않을 때도 확인 목록");
    const r = await load(results, URL, rd2, { apply: true, runBy: "test" }) as J;
    eq(r.report.groups_by_action.q_name_no, 1);
    const who = async () => (await sql`select name, name_no, created_by from people.students where name in ('하람', '파랑') and status = 'active' order by name, name_no`).map((x) => [x.name, x.name_no, x.created_by]);
    eq(await who(), [["파랑", 0, "migrate:naesin"], ["파랑", 1, "test"], ["하람", 1, "test"]]);
    eq((await sql`select count(*)::int as n from people.merge_queue where source = 'naesin' and status = 'open' and reason like '%번호가 다름%'`)[0].n, 1);
    const cmp = await compareAll(sql, pd, rd2);
    eq(cmp.diffs, {}, JSON.stringify(cmp.examples));
    const r2 = await load(results, URL, rd2, { apply: true, runBy: "test" }) as J;
    eq([r2.report.unit_actions.same, r2.report.students_new, r2.report.groups_by_action.q_name_no], [4, 0, 1]);
    eq(await who(), [["파랑", 0, "migrate:naesin"], ["파랑", 1, "test"], ["하람", 1, "test"]]);
    // 대조 도구가 잡는지: 새 학생의 입학연도를 바꾸면 차이, 기존 학생과 같은 센터·이름·번호를 만들면 차이
    await sql`update people.students set entry_year = 2019 where name = '파랑' and created_by = 'migrate:naesin'`;
    ok((await compareAll(sql, pd, rd2)).diffs["새 학생 입학연도"] === 1);
    await sql`update people.students set entry_year = 2025 where name = '파랑' and created_by = 'migrate:naesin'`;
    await sql`insert into people.students (workspace_id, name, name_no, center_id, entry_year, created_by) values ('weiz', '하람', 2, ${cid}, 2024, 'migrate:naesin')`;
    ok((await compareAll(sql, pd, rd2)).diffs["기존 학생과 같은 센터·이름인 새 학생"] >= 1);
    await sql`delete from people.students where name = '하람' and created_by = 'migrate:naesin'`;
    // 정리: 되돌리기 → 처음 상태
    await undo(results, URL, true);
    await undo(papers, URL, true);
    await sql`delete from people.students where name in ('하람', '파랑')`;
    await sql`delete from naesin.results where student_name in ('하람', '파랑')`;
    const c = await C();
    eq({ ...c, mq: 0 }, { ...base, mq: 0 });
  });

  // ── 다시 옮기기(전환일): 새 사이트를 쓰는 동안 사람이 바꾼 것이 있어도 멈추지 않는다 ──
  const A = "teacher@test.kr";
  const rid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const row = async (n: number) => (await sql`select t.id::int as id, t.assessment_id::int as aid, t.student_id::text as sid, t.score::float8 as score, t.taker_name as tn, t.school_id::int as school
    from assess.attempts t where t.legacy_ref = ${"naesin.results:" + rid(n)}`)[0] as unknown as { id: number; aid: number; sid: string | null; score: number | null; tn: string; school: number };
  const queue = async (name: string) => (await sql`select id::int as id, status from people.merge_queue where source = 'naesin' and source_key like ${"grp:%|" + name + "|%"}`)[0] as unknown as { id: number; status: string };
  const ids = async () => (await sql`select legacy_ref, id::int as id from assess.attempts where kind = 'naesin' order by legacy_ref`).map((x) => [x.legacy_ref, x.id]);
  // deno-lint-ignore no-explicit-any
  const tx = <T>(fn: (x: any) => Promise<T>) => sql.begin((x) => fn(x)) as Promise<T>;
  const LONG = "※ 이 줄은 번호 칸에 잘못 적은 긴 메모입니다(배점 확인 필요)";
  const addOld = async (n: number, name: string, school: number, sname: string, lv: string, grade: number, year: number, term: string, subject: string, score: number) => {
    await sql`insert into naesin.results (id, student_name, name_no, region, school_id, school_name, level, grade, year, semester, term, subject, score, created_by, updated_by, created_at, updated_at)
              values (${rid(n)}, ${name}, 0, (select region from naesin.schools where id = ${school}), ${school}, ${sname}, ${lv}, ${grade}, ${year}, 1, ${term}, ${subject}, ${score}, '가', '가', '2026-12-20 10:00+09', '2026-12-20 10:00+09')`;
  };

  await t.step("번호 칸이 한도(20자)를 넘는 문항: 막지 않고 차례를 번호로, 원래 글은 비고 앞으로 · 미리 보기와 결과에 몇 줄인지", async () => {
    ok(LONG.length > 20);
    await sql`update naesin.questions set no = ${LONG}, note = '원래 비고' where exam_id = 101 and seq = 3`;
    await sql`update naesin.questions set no = ${LONG} where exam_id = 103 and seq = 2`;
    const px = await extract(papers, URL);
    const p = await preview(papers, URL, px, {}) as J;
    eq([p.stops, p.blockers.bad_values], [[], {}]);
    eq(p.long_no, [{ ref: "naesin.exams:101", seq: [3] }, { ref: "naesin.exams:103", seq: [2] }]);
    ok(p.warnings.some((w: string) => w.startsWith("번호 칸이 길어 이렇게 옮긴 줄 2개")), JSON.stringify(p.warnings));
    const r = await load(papers, URL, px, { apply: true, runBy: "test" }) as J;
    eq(r.report.long_no, { rows: 2, text: "번호 칸이 길어 이렇게 옮긴 줄 2개" });
    eq((await sql`select p.legacy_ref as ref, q.no, q.note from exam_analysis.paper_questions q join exam_analysis.papers p on p.id = q.paper_id where q.note like '※%' order by 1`).map((x) => [x.ref, x.no, x.note]),
      [["naesin.exams:101", "3", `${LONG} / 원래 비고`], ["naesin.exams:103", "2", LONG]]);
    eq(((await load(papers, URL, px, { apply: true, runBy: "test" })) as J).report.exam_actions, { same: 4 });
    await load(results, URL, rd, { apply: true, runBy: "test" });
    eq((await compareAll(sql, px, rd)).diffs, {});
  });

  // 새 사이트에서 사람이 바꾼 것과, 그 뒤 옛 사이트에서 바뀐 것을 함께 둔다
  let first: [string, number][] = [], px: J, rx: J;
  await t.step("다시 옮기기 미리 보기: 답한 확인 목록·고친 성적·바꾼 학생/학교 이름을 먼저 알리고, 멈출 까닭은 없음", async () => {
    first = await ids() as [string, number][];
    // 2026-12-05 실행처럼 학교 표가 없는 상태에서 시작(옮긴 줄이 가리키는 학교로 찾는 길)
    await sql`update core.migration_runs set detail = detail #- '{report,school_map}'`;
    await sql`update org.schools set name = '다래중학교' where name = '다래중'`;
    const kai = await row(16);
    await sql`update people.students set name = '새이름', ver = ver + 1, updated_by = ${A} where id = ${kai.sid}::uuid`;
    // 확인 목록 답하기: 마루 = 다른 사람(두 묶음 중 고등 기록) · 다올 = 학교마다 두 사람
    const maru = await row(10);
    const mq = (await sql`select id::int as id from people.merge_queue where source = 'naesin' and source_key like '%|마루|%' and (payload->>'high')::boolean`)[0].id as number;
    eq([maru.sid, maru.tn], [null, "마루"]);
    await tx((x) => decide(x, "weiz", mq, "separate", null, A));
    const dq = (await queue("다올")).id; // 연결이 하나라 트랜잭션 밖에서 먼저 읽는다
    await tx((x) => decide(x, "weiz", dq, "split", null, A));
    ok((await row(10)).sid && (await row(5)).sid && (await row(6)).sid && (await row(5)).sid !== (await row(6)).sid);
    // 작업공간 B 단위의 점수 한 칸을 고침(서버와 같은 기록)
    const ara = await row(13);
    await sql`update assess.attempts set score = 55, ver = ver + 1, updated_by = ${A}, updated_at = now() where id = ${ara.id}`;
    await sql`insert into assess.attempt_log (assessment_id, attempt_id, field, before, after, email, action) values (${ara.aid}, ${ara.id}, 'score', '100', '55', ${A}, 'edit')`;
    await sql`update assess.assessments set rev = rev + 1, updated_by = ${A} where id = ${ara.aid}`;
    // 옛 사이트: 답한 사람들의 새 성적(마루 고3 · 다올은 해솔중에서), 고친 점수(가온 · 건너뛸 단위의 자람), 빈 값이 있는 변경 기록
    await addOld(101, "마루", 3, "다래고", "고", 2, 2026, "기말", "과학", 71);
    await addOld(102, "다올", 2, "해솔중", "중", 3, 2026, "기말", "과학", 72);
    await sql`update naesin.results set score = 40, updated_at = '2026-12-21 10:00+09' where id in (${rid(1)}, ${rid(14)})`;
    await sql`insert into naesin.results_log (result_id, region, exam_key, action, field, before, after, by_name, at) values
      (${rid(101)}, '', '2026|1|기말|과학', '추가', '', '', '마루', '나', '2026-12-20 10:00+09'), (${rid(1)}, '', '2025|1|중간|수학', '수정', 'memo', '', '글', '나', '2026-12-21 10:00+09'),
      (${rid(1)}, '', '2025|1|중간|수학', '수정', 'teacher', '김T', '', '나', '2026-12-21 10:01+09')`;
    px = await extract(papers, URL); rx = await extract(results, URL);
    const before = await C();
    const a = await preview(papers, URL, px, {}) as J;
    eq([a.stops, a.exam_actions, a.workspaces.weiz.schools_new, a.whub_changes.renamed_schools.length], [[], { same: 4 }, 0, 1]);
    const b = await preview(results, URL, rx, {}) as J;
    eq(await C(), before);
    ok(!hasName(JSON.stringify(b)), "미리 보기 결과에 이름 없음");
    eq(b.stops, []);
    eq(b.unit_actions, { new: 1, refresh: 3, kept: 1 });
    eq(b.kept_units.map((k: J) => [k.year, k.subject, k.why, k.old_new_rows, k.old_changed_rows]), [[2025, "영어", "새 사이트에서 고친 줄 1", 0, 1]]);
    eq({ ...b.whub_changes, renamed_schools: b.whub_changes.renamed_schools.length },
      { kept_units: 1, linked_rows: 3, linked_units: 3, answered_groups: 2, relinked_groups: 0, new_rows_following: 2, new_rows_not_linked: 0, renamed_students: 1, renamed_schools: 1 });
    ok(b.warnings.some((w: string) => /건너뛸 시험 단위 1개/.test(w)), JSON.stringify(b.warnings));
    eq(b.logs.actions, { "수정→edit": 4, "되돌리기→undo": 1, "추가→": 1 });
  });

  await t.step("건너뛸 단위에서 사람이 고친 바로 그 줄이 옛 사이트에서도 바뀌면 센다(old_changed_rows) · 값이 그대로면 세지 않음", async () => {
    const ara = { ...(await row(13)), status: (await sql`select status from assess.attempts where legacy_ref = ${"naesin.results:" + rid(13)}`)[0].status as string }, n = async () => ((await preview(results, URL, await extract(results, URL), {})) as J).kept_units.map((k: J) => k.old_changed_rows);
    const [was] = await sql`select to_jsonb(r) as j from naesin.results r where id = ${rid(13)}`;
    const back = () => sql`update naesin.results set score = ${was.j.score}, memo = ${was.j.memo}, teacher = ${was.j.teacher}, status = ${was.j.status}, deleted = ${was.j.deleted}, updated_at = ${was.j.updated_at} where id = ${rid(13)}`;
    eq(await n(), [1], "자람 줄 하나");
    for (const [set, want, what] of [["score = 70", 2, "고친 그 칸을 옛 쪽도 다르게"], ["score = 55", 2, "옛 쪽도 같은 값으로(옮길 때와는 다름)"], ["score = null", 2, "옛 쪽이 점수를 비움"],
      ["memo = '옛 글'", 2, "고치지 않은 다른 칸을 옛 쪽이"], ["deleted = true", 2, "옛 쪽이 삭제"], ["memo = memo", 1, "옛 쪽이 저장만 다시 하고 값은 그대로"]] as [string, number, string][]) {
      await sql.unsafe(`update naesin.results set ${set}, updated_at = '2026-12-23 10:00+09' where id = '${rid(13)}'`);
      eq(await n(), [want], what);
      await back();
    }
    // 두 번 고쳐도 옮길 때의 값(첫 기록의 앞 값)과 견준다 · 점수를 비운 줄 · 삭제한 줄도
    const edit = async (set: string, field: string, before: unknown, after: unknown, action = "edit") => {
      await sql.unsafe(`update assess.attempts set ${set}, ver = ver + 1, updated_by = '${A}', updated_at = now() where id = ${ara.id}`);
      await sql`insert into assess.attempt_log (assessment_id, attempt_id, field, before, after, email, action) values (${ara.aid}, ${ara.id}, ${field}, ${sql.json(before as never)}, ${sql.json(after as never)}, ${A}, ${action})`;
    };
    await edit("score = null", "score", 55, null);
    await edit("status = '미응시'", "status", "정상", "미응시");
    await edit("deleted_at = now()", "", { deleted: false }, { deleted: true }, "delete");
    eq(await n(), [1], "여러 번 고쳐도 옛 쪽이 그대로면 세지 않음");
    await sql`update naesin.results set score = 70, updated_at = '2026-12-23 10:00+09' where id = ${rid(13)}`;
    eq(await n(), [2], "삭제한 줄도 옛 쪽이 바뀌면 셈");
    await back();
    // 이름만 바뀐 것은 값으로 알 수 없어 옛 변경 기록 수로 안다
    await sql`insert into naesin.results_log (result_id, region, exam_key, action, field, before, after, by_name, at) values (${rid(13)}, '', '2025|1|중간|영어', '수정', 'student_name', '옛', '새', '나', '2026-12-23 10:00+09')`;
    eq(await n(), [2], "옛 변경 기록이 늘어남");
    await sql`delete from naesin.results_log where result_id = ${rid(13)} and field = 'student_name' and at = '2026-12-23 10:00+09'`;
    await edit("deleted_at = null", "", { deleted: true }, { deleted: false }, "undo");
    await sql`update assess.attempts set score = 55, status = ${ara.status} where id = ${ara.id}`;
  });

  await t.step("다시 옮기기: 멈추지 않음 · 이은 학생과 응시 줄 번호 그대로 · 새 줄은 답한 학생에게 · 고친 단위만 건너뜀 · 전수 대조 차이 0 · 한 번 더 돌리면 same", async () => {
    const was = await Promise.all([5, 6, 10].map(row)), st = (await C()).students;
    const a = await load(papers, URL, px, { apply: true, runBy: "test" }) as J;
    eq([a.report.new_school_ids, a.report.exam_actions], [[], { same: 4 }]);
    const r = await load(results, URL, rx, { apply: true, runBy: "test", onQuery: rec.on }) as J;
    rec.check("다시 옮기기");
    eq([r.report.unit_actions, r.report.attempts_added, r.report.students_new], [{ new: 1, refresh: 3, kept: 1 }, 2, 0]);
    eq((await C()).students, st, "새 학생이 늘지 않음");
    const now = new Map(await ids() as [string, number][]);
    for (const [ref, id] of first) eq(now.get(ref), id, "응시 줄 번호 그대로");
    eq((await Promise.all([5, 6, 10].map(row))).map((x) => x.sid), was.map((x) => x.sid), "이은 학생 그대로");
    eq([(await row(101)).sid, (await row(102)).sid], [was[2].sid, was[1].sid], "새 줄은 답한 학생에게(나눈 묶음은 학교가 같은 쪽)");
    eq([(await row(1)).score, (await row(13)).score, (await row(14)).score], [40, 55, 93.3], "고친 단위는 옛 값으로 덮지도, 옛 고침을 받지도 않음");
    eq((await sql`select count(*)::int as n from org.schools where name = '다래중'`)[0].n, 0, "옛 이름 학교가 다시 생기지 않음");
    eq((await sql`select count(*)::int as n from assess.attempt_log where email = ${A} and field = 'student_id'`)[0].n, 3, "사람이 남긴 기록 그대로");
    const cmp = await compareAll(sql, px, rx);
    eq(cmp.diffs, {}, JSON.stringify(cmp.examples));
    eq([cmp.notes["새 사이트에서 고쳐 건너뛴 성적 단위"], cmp.notes["새 사이트에서 사람이 학생을 이은 줄"], cmp.notes["새 사이트에서 이름·번호를 고친 학생의 줄"], cmp.notes["학교 이름이 옛 사이트와 다름(같은 학교로 이어짐)"]], [1, 5, 1, 1]);
    const r2 = await load(results, URL, rx, { apply: true, runBy: "test" }) as J;
    eq([r2.report.unit_actions, r2.report.attempts_written], [{ same: 4, kept: 1 }, 0]);
    // 대조 도구가 잡는지: 도구가 이은 줄의 학생을 기록 없이 바꾸면 차이
    const g = await row(2), other = await row(3);
    await sql`update assess.attempts set student_id = ${other.sid}::uuid where id = ${g.id}`;
    ok((await compareAll(sql, px, rx)).diffs["학생(이름·번호)"] === 1);
    await sql`update assess.attempts set student_id = ${g.sid}::uuid where id = ${g.id}`;
  });

  await t.step("다시 옮긴 뒤에도 확인 목록 되돌리기가 됨(따라온 새 줄이 없는 건) · 되돌린 뒤 또 옮겨도 됨 · 학교 표로 찾기", async () => {
    // 나눈 묶음(다올)은 새 줄이 둘째 학생에 따라왔으므로 되돌리기가 까닭과 함께 막힌다
    const dq = (await queue("다올")).id;
    await rejects(tx((x) => undoDecision(x, "weiz", dq, A)), /다른 자료가 이어져/);
    const [q] = await sql`select id::int as id from people.merge_queue where source = 'naesin' and status = 'open' and source_key like '%|라희|%'`;
    ok(q, "아직 열린 건");
    await tx((x) => decide(x, "weiz", q.id as number, "split", null, A));
    await load(results, URL, rx, { apply: true, runBy: "test" });
    await tx((x) => undoDecision(x, "weiz", q.id as number, A));
    eq([(await row(7)).sid, (await row(7)).tn, (await queue("라희")).status], [null, "라희", "open"]);
    const r = await load(results, URL, rx, { apply: true, runBy: "test" }) as J;
    eq([(await row(7)).sid, r.report.unit_actions.kept, r.report.students_new], [null, 1, 0]);
    // 이제 실행 기록에 학교 표가 있다: 옮긴 줄이 하나도 없는 학교의 이름을 바꿔도 새로 만들지 않음
    await sql`update org.schools set name = '옛중학교' where name = '옛중'`;
    const a = await load(papers, URL, px, { apply: true, runBy: "test" }) as J;
    eq([a.report.new_school_ids, (await sql`select count(*)::int as n from org.schools where name = '옛중'`)[0].n], [[], 0]);
    eq((await compareAll(sql, px, rx)).diffs, {});
  });

  await t.step("새 사이트에서 고친 시험(문항 분석)은 미리 보기에 까닭과 함께 나옴", async () => {
    await sql`update exam_analysis.papers set comment = '고침', ver = 2, updated_by = ${A} where legacy_ref = 'naesin.exams:102'`;
    await sql`update naesin.exams set comment = '옛 고침', updated_at = '2026-12-22 10:00+09' where id = 102`;
    const p = await preview(papers, URL, await extract(papers, URL), {}) as J;
    eq(p.kept_exams.map((k: J) => [k.ref, k.why, k.old_changed]), [["naesin.exams:102", "새 사이트에서 고침", true]]);
    ok(p.warnings.some((w: string) => /건너뛸 시험 1개/.test(w)));
  });

  // ── 저절로 이은 학생을 선생님이 바꾼 뒤 · 선생님이 지운 뒤 다시 옮기기 ──
  const RG = (await sql`select name from naesin.regions order by sort`).map((x) => x.name as string);
  const put = async (opt = {}) => { const d = await extract(results, URL); return [await load(results, URL, d, { apply: true, runBy: "test", ...opt }) as J, d] as const; };
  const sidOf = async (...n: number[]) => (await Promise.all(n.map(row))).map((x) => x.sid);
  const person = async (name: string) => (await sql`insert into people.students (workspace_id, name, center_id, entry_year, created_by) values ('weiz', ${name}, ${await centerId(RG[2])}, 2026, 'test') returning id::text as id`)[0].id as string;
  /** 성적 화면에서 학생을 바꾼 모습(서버와 같은 기록) */
  const relink = async (n: number, to: string) => {
    const t = await row(n);
    await sql`update assess.attempts set student_id = ${to}::uuid, ver = ver + 1, updated_by = ${A}, updated_at = now() where id = ${t.id}`;
    await sql`insert into assess.attempt_log (assessment_id, attempt_id, field, before, after, email, action) values (${t.aid}, ${t.id}, 'student_id', ${sql.json({ id: t.sid })}, ${sql.json({ id: to })}, ${A}, 'edit')`;
    await sql`update assess.assessments set rev = rev + 1, updated_by = ${A} where id = ${t.aid}`;
  };
  await t.step("도구가 저절로 이은 학생을 선생님이 모두 다른 학생으로 바꾸면: 옛 사이트의 새 성적도 바꾼 학생에게 · 처음 학생에게 가지 않음 · 대조 차이 0 · 한 번 더 돌리면 same", async () => {
    await addOld(201, "하람", 1, "다래중", "중", 1, 2026, "중간", "과학", 80);
    await addOld(202, "하람", 1, "다래중", "중", 1, 2026, "기말", "과학", 81);
    await put();
    const [h1, h2] = await sidOf(201, 202), to = await person("가상옮김");
    ok(h1 && h1 === h2, "도구가 한 학생에 저절로 이음");
    await relink(201, to);
    await relink(202, to);
    await put();
    eq([await sidOf(201, 202), (await put())[0].report.attempts_written], [[to, to], 0], "바꾼 줄은 그대로");
    await addOld(203, "하람", 1, "다래중", "중", 1, 2026, "중간", "수학", 82);
    const p = await preview(results, URL, await extract(results, URL), {}) as J, was = p.whub_changes;
    const [r, d] = await put();
    eq(await sidOf(201, 202, 203), [to, to, to], "새 성적도 바꾼 학생에게");
    eq([was.relinked_groups, r.report.students_new, r.report.attempts_added], [1, 0, 1]);
    const cmp = await compareAll(sql, px, d);
    eq(cmp.diffs, {}, JSON.stringify(cmp.examples));
    eq((await put())[0].report.attempts_written, 0);
  });
  await t.step("저절로 이은 학생의 일부 줄만 바꾸면: 남은 줄은 처음 학생 그대로 · 새 성적은 같은 학교 줄의 학생에게 · 같은 학교에 둘이면 잇지 않고 보존용 줄 · 대조 차이 0", async () => {
    await addOld(211, "파랑", 1, "다래중", "중", 3, 2025, "기말", "과학", 70); // 중3 → 고1 = 한 사람
    await addOld(212, "파랑", 3, "다래고", "고", 1, 2026, "기말", "과학", 71);
    await put();
    const [a1, a2] = await sidOf(211, 212), to = await person("가상나눔");
    ok(a1 && a1 === a2);
    await relink(212, to);
    await addOld(213, "파랑", 3, "다래고", "고", 1, 2026, "중간", "수학", 72);
    await addOld(214, "파랑", 1, "다래중", "중", 3, 2025, "중간", "과학", 73);
    let [, d] = await put();
    eq(await sidOf(211, 212, 213, 214), [a1, to, to, a1], "학교가 같은 줄의 학생에게");
    eq((await compareAll(sql, px, d)).diffs, {});
    await relink(214, to); // 이제 다래중에 처음 학생과 바꾼 학생이 섞임
    await addOld(215, "파랑", 1, "다래중", "중", 3, 2025, "기말", "수학", 74);
    const p = await preview(results, URL, await extract(results, URL), {}) as J;
    let r: J;
    [r, d] = await put();
    eq([await sidOf(211, 212, 213, 214, 215), (await row(215)).tn, r.report.students_new], [[a1, to, to, to, null], "파랑", 0], "정할 수 없으면 아무에게도 잇지 않음");
    eq([p.whub_changes.relinked_groups, p.whub_changes.new_rows_not_linked], [2, 1]);
    ok(p.warnings.some((w: string) => /정할 수 없어/.test(w)), JSON.stringify(p.warnings));
    const cmp = await compareAll(sql, px, d);
    eq(cmp.diffs, {}, JSON.stringify(cmp.examples));
    eq((await put())[0].report.attempts_written, 0);
  });

  await t.step("선생님이 지운 시험 · 과목 · 선택 목록 줄은 다시 옮겨도 되살아나지 않음 · 미리 보기가 알림 · 옛 시험이 새로 쓰는 과목은 만듦 · 대조 차이 0", async () => {
    // 도구가 읽는 기록 이름이 서버 코드와 같은지(서버에서 이름을 바꾸면 여기서 진다)
    for (const [file, action] of [["naesin/exams.ts", LOGS.subject], ["analysis/settings.ts", LOGS.codes], ["admission/sciset.ts", LOGS.essay], ["admin/schools.ts", LOGS.school]]) {
      ok((await Deno.readTextFile(new globalThis.URL(`../../supabase/functions/api/areas/${file}`, import.meta.url))).includes(`"${action}", {`), file);
    }
    const log = (action: string, detail: J, ws = "weiz") => sql`insert into core.audit_log (email, action, detail, workspace_id, area) values (${A}, ${action}, ${sql.json(detail)}, ${ws}, 'test')`;
    await sql`insert into naesin.exams values (106, 2026, '과학', 9, 1, 1, '중간', '', '', '', '2026-12-01 10:00+09', '')`;
    const d0 = await extract(papers, URL);
    await load(papers, URL, d0, { apply: true, runBy: "test" });
    const n0 = await C(), one = await centerId(RG[0]), three = await centerId(RG[2]);
    // 시험 지우기 = 직전 저장본을 남기고 지움(서버 areas/analysis/papers.ts anaDelete). 101 은 옮긴 저장본이 이미 있어 덮인다
    for (const ref of ["naesin.exams:101", "naesin.exams:106"]) {
      const [p] = await sql`delete from exam_analysis.papers where legacy_ref = ${ref} returning school_id, school_year, subject, grade, semester, period`;
      await sql`delete from exam_analysis.paper_backups where school_id = ${p.school_id} and school_year = ${p.school_year} and subject = ${p.subject} and grade = ${p.grade} and semester = ${p.semester} and period = ${p.period}`;
      await sql`insert into exam_analysis.paper_backups (workspace_id, school_id, school_year, subject, grade, semester, period, data, backup_by) values ('weiz', ${p.school_id}, ${p.school_year}, ${p.subject}, ${p.grade}, ${p.semester}, ${p.period}, '{"questions":[]}', ${A})`;
    }
    // 과목: 두 센터의 영어를 지움. 셋째 센터에는 옛 사이트에 영어 시험이 새로 생김
    for (const c of [one, three]) {
      const [s] = await sql`delete from exam_analysis.subjects where center_id = ${c} and name = '영어' returning id::int as id`;
      await log("내신 과목 저장", { center_id: Number(c), id: s.id, delete: true });
    }
    await sql`insert into naesin.exams values (107, 2026, '영어', 2, 1, 1, '중간', '', '', '', '2026-12-28 10:00+09', '')`;
    // 선택 목록: 한 종류를 통째로 다시 저장하며 '서술형'을 뺌(서버는 지우고 다시 넣는다)
    await sql`delete from exam_analysis.codes where workspace_id = 'weiz' and kind = 'form' and subject = '수학' and level = '중'`;
    await sql`insert into exam_analysis.codes (workspace_id, kind, subject, level, name, sort) values ('weiz', 'form', '수학', '중', '객관식', 10)`;
    await log("문항 분석 선택 목록 저장", { kind: "form", subject: "수학", level: "중", n: 1 });
    const d = await extract(papers, URL), before = await C(), p = await preview(papers, URL, d, {}) as J;
    const r = await load(papers, URL, d, { apply: true, runBy: "test" }) as J, n = await C();
    eq([n.papers, n.subjects, n.codes], [n0.papers - 2 + 1, n0.subjects - 2 + 1, n0.codes - 1], "지운 것은 그대로 · 새 시험과 그 과목만 더함");
    eq((await sql`select legacy_ref from exam_analysis.papers where legacy_ref in ('naesin.exams:101', 'naesin.exams:106', 'naesin.exams:107')`).map((x) => x.legacy_ref), ["naesin.exams:107"]);
    eq((await sql`select center_id from exam_analysis.subjects where name = '영어' and center_id in (${one}, ${three})`).map((x) => x.center_id), [three]);
    eq((await sql`select name from exam_analysis.codes where workspace_id = 'weiz' and kind = 'form' and subject = '수학' and level = '중'`).map((x) => x.name), ["객관식"]);
    eq((await sql`select backup_by from exam_analysis.paper_backups where backup_by = ${A}`).length, 2, "선생님이 지울 때의 저장본은 그대로(되돌릴 수 있음)");
    eq([p.exam_actions, r.report.exam_actions, before.papers], [{ new: 1, same: 2, kept: 1, removed: 2 }, { new: 1, same: 2, kept: 1, removed: 2 }, n0.papers - 2]);
    eq(p.removed, { exams: ["naesin.exams:101", "naesin.exams:106"], schools: [], subjects: [{ center: RG[0], name: "영어" }], codes: [{ workspace: "weiz", kind: "form", subject: "수학", level: "중", name: "서술형" }] });
    ok(p.warnings.some((w: string) => /지운 .*다시 넣지 않음/.test(w)), JSON.stringify(p.warnings));
    eq(p.stops, []);
    const cmp = await compareAll(sql, d, await extract(results, URL));
    eq(cmp.diffs, {}, JSON.stringify(cmp.examples));
    // 되돌리기로 살리면(선생님이 다시 만든 시험) 옛 시험이 겹쳐 들어가지 않고 전처럼 막는다. 지운 기록이 없는 목록 · 센터는 전처럼 채운다
    await sql`delete from exam_analysis.codes where workspace_id = 'weiz' and kind = 'qtype'`;
    await sql`delete from exam_analysis.subjects where center_id = ${await centerId(RG[3])} and name = '영어'`;
    eq(((await load(papers, URL, d, { apply: true, runBy: "test" })) as J).report.exam_actions, { same: 3, kept: 1, removed: 2 });
    const m = await C();
    eq([m.codes, m.subjects, m.papers], [n.codes, n.subjects, n.papers], "기록이 없으면 전처럼 다시 채움");
  });

  await t.step("선생님이 삭제한 학교는 다시 옮겨도 생기지 않음(이름을 바꾼 뒤 삭제해도) · 미리 보기가 알림 · 옛 시험이나 성적이 새로 쓰는 학교와 새 학교는 만듦 · 대조 차이 0", async () => {
    const NM: Record<number, string> = { 31: "가상지움중", 32: "가상바꿈중", 33: "가상성적중", 34: "가상시험중", 35: "가상나중중" };
    const add = (id: number) => sql`insert into naesin.schools values (${id}, ${NM[id]}, '중', ${id}, true, ${RG[2]})`;
    const again = async () => { const d = await extract(papers, URL), p = await preview(papers, URL, d, {}) as J; return { d, p, r: (await load(papers, URL, d, { apply: true, runBy: "test" }) as J).report as J }; };
    const have = async () => (await sql`select name from org.schools where name like '가상%중' order by name`).map((x) => x.name);
    const newOf = (p: J) => p.centers.find((c: J) => c.old === RG[2]).schools.new;
    for (const id of [31, 32, 33, 34]) await add(id);
    eq([newOf((await again()).p), await have()], [4, [NM[32], NM[33], NM[34], NM[31]].sort()]);
    // 화면의 학교 삭제(관리 › 학교) 그대로. 32 는 이름을 바꾼 뒤 삭제한다 — 기록에는 바꾼 이름만 남는다
    await sql`update org.schools set name = '가상새이름중' where name = ${NM[32]}`;
    const del = (schoolActs as J[]).find((a) => a.name === "schoolDelete");
    for (const name of [NM[31], "가상새이름중", NM[33], NM[34]]) {
      const [s] = await sql`select id::int as id from org.schools where name = ${name}`;
      eq(await sql.begin((tx) => del.run({ tx, me: { email: A }, body: { ws: "weiz", id: s.id } })), { ok: true }, name);
    }
    eq(await have(), []);
    // 그 뒤 옛 사이트: 33 에 성적, 34 에 시험이 생기고 35 는 새 학교
    await addOld(221, "하람", 33, NM[33], "중", 1, 2026, "기말", "수학", 90);
    await sql`insert into naesin.exams values (108, 2026, '수학', 34, 1, 1, '중간', '', '', '', '2026-12-29 10:00+09', '')`;
    await add(35);
    for (const turn of [1, 2]) { // 두 번째에도 그대로(이름을 바꾼 학교의 번호가 표에 남아 있어야 함)
      const { d, p, r } = await again();
      eq(p.removed.schools, [31, 32].map((id) => ({ center: RG[2], name: NM[id] })), `${turn}번째 미리 보기`);
      ok(p.warnings.some((w: string) => w.startsWith("새 사이트에서 삭제한 학교라 만들지 않음 2곳")), JSON.stringify(p.warnings));
      eq([newOf(p), p.warnings.some((w: string) => /새로 만드는 학교 3곳/.test(w)), r.new_school_ids.length, r.removed.schools], turn === 1 ? [3, true, 3, 2] : [0, false, 0, 2]);
      eq(await have(), [NM[33], NM[34], NM[35]].sort());
      eq(p.stops, []);
      const cmp = await compareAll(sql, d, (await put())[1]);
      eq(cmp.diffs, {}, JSON.stringify(cmp.examples));
      eq(cmp.notes["새 사이트에서 삭제한 학교(다시 만들지 않음)"], 2);
    }
    // 삭제한 기록이 없으면 전처럼 만든다(되돌리기 뒤 다시 넣을 때)
    await sql`delete from core.audit_log where action = ${LOGS.school}`;
    eq([newOf((await again()).p), (await have()).length], [2, 5]);
  });

  await t.step("--new-students 값 검사(검수 PR #30 낮음): 내신은 weiz·yonsei·none 만, 모의고사는 학년도 숫자만", () => {
    eq(newStudentsOpt("naesin_results", "weiz,yonsei"), ["weiz", "yonsei"]);
    eq(newStudentsOpt("naesin_results", "none"), ["none"]);
    for (const bad of ["wiez", "2028", "weiz,none", ""]) {
      let m = "";
      try { newStudentsOpt("naesin_results", bad); } catch (e) { m = (e as Error).message; }
      ok(m !== "", bad);
    }
    eq(newStudentsOpt("mock_exams", "2028,2027"), [2028, 2027]);
    let m = "";
    try { newStudentsOpt("mock_exams", "weiz"); } catch (e) { m = (e as Error).message; }
    ok(/학년도 숫자만/.test(m) && /weiz/.test(m), m);
  });
  await sql.end();
});
