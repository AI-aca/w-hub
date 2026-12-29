// 옮겨 오기 시험: 옛 생기부분석(School Record public) → W-HUB 입시(6-7). 로컬 Postgres(db_reset 후, 기본 :5433 — SUPABASE_DB_URL 로 바꿈).
// 옛 표 모양(52번 8-2·9-2 의 칸)을 지어낸 가상 자료로 흉내 낸다(실제 학생·글 없음). 옛 표는 시험 DB 의 public 에 잠깐 만들고 끝에 지운다.
//   미리 보기(쓰지 않음·확인 목록에 이름 없음) · 시험 실행(되돌림) · 넣기 · 전수 대조 차이 0 · 새 계산과 다른 진단 목록 · 두 번 넣어도 같음 ·
//   애매한 학생(동명이인·학교 다름)·학년도 없는 학생·센터 모름은 넣지 않음 · 사람이 고친 것은 덮지 않음 · 되돌리기(넣은 것만, 고친 것은 남김) ·
//   중간 실패면 전부 안 들어감 · 실서버로 보이면 확인 글자 없이는 넣지 않음 · 저장소 파일 옮기기(목록·크기·지문 대조) · 올린 파일 되돌리기(쓰는 것·다시 올릴 수 없는 것은 남김)
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok, rejects, throws } from "node:assert";
import { dropPrints, dropPurgeLogs, loadAsIs, purgeLike, rowsOf } from "./purge_kit.ts";
import postgres from "postgres";
import { assertLiveOk, extract, load, looksLive, preview, undo, yearsOpt } from "../../tools/migrate/run.ts";
import { loadOver } from "./conflict_kit.ts";
import job, { BY, LIVE_OK, REF } from "../../tools/migrate/jobs/record.ts";
import { compareRecord } from "../../tools/migrate/record_compare.ts";
import { copyFiles, FILE_JOBS, filesInUse, lockedFiles, oldIdOf, pairsOf, undoFiles, unlinkedOf } from "../../tools/migrate/record_files_copy.ts";
import { FAKE_KEY, serveStorage } from "../server/fake_storage.ts";
import { leftTemp, PROD_OK, REF as REF_T, SRC, storeKit } from "./store_kit.ts";
import { gateByStage, scoreByStage } from "../../supabase/functions/api/lib/admission_score.ts";
import "./admission_match_test.ts"; // 6-13 뒤: 학생 맞추기 vs 화면 같은 학생(CI 가 이 파일을 부르므로 함께 돈다. 먼저 돌고 자기 학생을 지운다)
import "./admission_link_test.ts"; // 6단계 잇기 옵션(--same-center=link · --fill-school) — 위와 같이 먼저 돌고 자기 것을 지운다

const URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
const sql = postgres(URL, { prepare: false, max: 1, onnotice: () => {} });
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
// deno-lint-ignore no-explicit-any
type J = any;
/** 파일 옮기기 시험이 남긴 옛·새 저장소 내용(자료를 되돌린 뒤 올린 파일 되돌리기 시험이 이어 씀) */
let stored: { old: Map<string, Uint8Array>; now: Map<string, Uint8Array> } = { old: new Map(), now: new Map() };
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const O = { new1: id(1), link: id(2), dup: id(3), diff: id(4), noyear: id(5), nocenter: id(6), hidden: id(7), odA: id(8), odB: id(9), olA: id(41), olB: id(42) };
const E = [id(51), id(52), id(53), id(54)], E_BAD = id(55);
const F = { a: id(11), b: id(12), skip: id(13), textOnly: id(14) }, D = { a: id(21), b: id(22), skip: id(23) }, X = { a: id(31), b: id(32) };
const NAMES = ["가상새학생", "가상잇기", "가상동명", "가상다름", "가상학년없음", "가상센터모름", "가상숨김", "가상합격자", "가상 옛메모", "가상 생기부 글", "가상옛동명", "가상잇기쌍"];
const hasName = (t: string) => NAMES.find((n) => t.includes(n));
const YEARS = { [O.new1]: 2028, [O.link]: 2029, [O.dup]: 2028, [O.diff]: 2028, [O.nocenter]: 2028, [O.hidden]: 2027, [O.odA]: 2028, [O.odB]: 2028, [O.olA]: 2028, [O.olB]: 2028 };
const SC_A = { ...scoreByStage({}, "B"), gate: gateByStage({}, "B") };
const SC_B = (() => { const s = { ...scoreByStage({ 가상: 1 }, "ALL"), gate: gateByStage({ 가상: 1 }, "ALL") }; return { ...s, currentTotal: s.currentTotal + 1 }; })();
const one = async (q: string) => (await sql.unsafe(q))[0];
const legacyCounts = () => one(`select (select count(*) from admission.record_files where legacy_key like 'record.%')::int f,
  (select count(*) from admission.diagnoses where legacy_key like 'record.%')::int d, (select count(*) from admission.exemplar_files where legacy_key like 'record.%')::int x,
  (select count(*) from admission.exemplars where legacy_key like 'record.%')::int e, (select count(*) from people.students where created_by = '${BY}')::int s,
  (select count(*) from people.student_aliases where source = 'record')::int a, (select count(*) from people.student_tracks where created_by = '${BY}')::int t,
  (select count(*) from ai.prompts where created_by = '${BY}')::int p, (select count(*) from core.settings where key = 'admission_scoring')::int sc`);

async function setSource() {
  await sql.unsafe(`drop table if exists public.students, public.record_files, public.analyses, public.exemplar_files, public.exemplars, public.prompt_templates, public.app_settings;
    create table public.students (id uuid primary key, name text not null, school text, center_name text, teacher_name text, memo text, is_archived boolean not null default false,
      created_at timestamptz not null default now());
    create table public.record_files (id uuid primary key, student_id uuid not null, stage text not null, storage_path text, file_name text, file_size bigint, parsed_text text,
      uploaded_at timestamptz not null default now(), via_bulk boolean not null default false);
    create table public.analyses (id uuid primary key, student_id uuid not null, record_file_id uuid, stage text not null, extracted_json jsonb, scores_json jsonb, advice_json jsonb,
      model text, created_by_role text, created_at timestamptz not null default now());
    create table public.exemplar_files (id uuid primary key, name text, outcome text not null, path text, size bigint, created_at timestamptz not null default now(), parsed_text text,
      parse_status text, parse_error text, parse_started timestamptz, extract_status text, extract_json jsonb, extract_error text, extract_started timestamptz, named boolean);
    create table public.exemplars (id uuid primary key, kind text, category text not null, content text not null, outcome text, created_at timestamptz not null default now(), file_id uuid);
    create table public.prompt_templates (key text primary key, content text not null, version int not null default 1, updated_at timestamptz not null default now());
    create table public.app_settings (key text primary key, value jsonb, updated_at timestamptz not null default now());`);
  await sql`insert into public.students (id, name, school, center_name, teacher_name, memo, is_archived) values
    (${O.new1}, '가상새학생', '가상새중', '송도센터', '가상쌤', '가상 선생님 메모', false), (${O.link}, '가상잇기', '가상중', '송도', '가상쌤둘', '가상 옛메모', false),
    (${O.dup}, '가상동명', '가상중', '송도', '', '', false), (${O.diff}, '가상다름', '가상중', '송도', '', '', false),
    (${O.noyear}, '가상학년없음', '가상중', '청라', '', '', false), (${O.nocenter}, '가상센터모름', '가상중', '부산', '', '', false),
    (${O.hidden}, '가상숨김', '가상달빛중', '달빛센터', '가상쌤셋', '', true),
    (${O.odA}, '가상옛동명', '가상중', '송도', '', '', false), (${O.odB}, '가상옛동명', '가상다른중', '청라', '', '', false),
    (${O.olA}, '가상잇기쌍', '가상중', '송도', '', '', false), (${O.olB}, '가상잇기쌍', '가상중', '송도', '', '', false)`;
  await sql`insert into public.record_files (id, student_id, stage, storage_path, file_name, file_size, parsed_text, via_bulk, uploaded_at) values
    (${F.a}, ${O.new1}, 'B', 'gasang/new1.pdf', '가상새학생_생기부.pdf', 5, '가상 생기부 글 하나', false, '2026-10-20 10:00+09'),
    (${F.b}, ${O.link}, 'ALL', 'gasang/link.pdf', '가상잇기_생기부.pdf', 7, null, true, '2026-10-21 10:00+09'),
    (${F.skip}, ${O.noyear}, 'B', 'gasang/skip.pdf', '가상학년없음_생기부.pdf', 3, '가상 생기부 글 셋', false, '2026-10-22 10:00+09'),
    (${F.textOnly}, ${O.new1}, 'A', null, '', 0, '가상 생기부 글 넷(글자만)', false, '2026-10-23 10:00+09')`;
  await sql`insert into public.analyses values
    (${D.a}, ${O.new1}, ${F.a}, 'B', '{}'::jsonb, ${sql.json(SC_A)}, ${sql.json({ summary: "가상 처방 요약", roadmap: [] })}, 'gasang-model', 'admin', '2026-10-25 10:00+09'),
    (${D.b}, ${O.link}, ${F.b}, 'ALL', '{"가상": 1}'::jsonb, ${sql.json(SC_B)}, null, 'gasang-model', 'admin', '2026-10-26 10:00+09'),
    (${D.skip}, ${O.noyear}, ${F.skip}, 'B', '{}'::jsonb, ${sql.json(SC_A)}, null, 'gasang-model', 'admin', '2026-10-27 10:00+09')`;
  await sql`insert into public.exemplar_files (id, outcome, name, path, size, parsed_text, created_at, parse_status, named) values
    (${X.a}, 'sci_final', '가상합격자 · 가상과고 · 과학고 최종 합격', 'gasang/x1.pdf', 9, '가상 합격 생기부 글', '2026-10-28 10:00+09', 'done', true),
    (${X.b}, 'gifted_doc', '가상합격자둘', 'gasang/x2.pdf', 4, null, '2026-10-29 10:00+09', null, false)`;
  // kind: 옛 칸이 name/text 면 그대로, 비었으면 분류로(이름형 6종 → name, 나머지 → text)
  await sql`insert into public.exemplars (id, file_id, kind, category, outcome, content, created_at) values
    (${E[0]}, ${X.a}, 'name', 'clubs', 'sci_final', '가상 동아리', '2026-10-28 11:00+09'),
    (${E[1]}, ${X.a}, 'text', 'seteuk_math', 'sci_final', '가상 수학 세특 문장', '2026-10-28 11:00+09'),
    (${E[2]}, null, null, 'arts_sports', null, '가상 예체능 문장', '2026-10-01 11:00+09'),
    (${E[3]}, ${X.b}, 'text', 'debate', 'gifted_doc', '가상 토론 문장', '2026-10-29 11:00+09')`;
  await sql`insert into public.prompt_templates select k, '가상 지시문 ' || k, case when k = 'advice' then 4 else 1 end
    from unnest(array['pdf', 'common', 'area1', 'area2', 'area3', 'gate', 'advice']) k`;
  await sql`insert into public.app_settings values ('scoring', ${sql.json({ target: 300, cutoffs: [{ min: 290, label: "가상 상" }, { min: -1000, label: "가상 하" }] })}),
    ('centers', '["송도", "달빛", "청라"]'::jsonb), ('prompt_backup_advice', '"가상 직전 조언 지시문"'::jsonb)`;
}
async function setWhub() {
  await sql`delete from core.settings where key = 'admission_scoring'`;
  await sql`insert into people.students (workspace_id, name, center_id, school_name, memo, created_by) values
    ('weiz', '가상잇기', (select id from org.centers where workspace_id = 'weiz' and name = '송도'), '가상중', '가상 W-HUB 메모', 'owner@test.kr'),
    ('weiz', '가상동명', (select id from org.centers where workspace_id = 'weiz' and name = '송도'), '가상중', '', 'owner@test.kr'),
    ('weiz', '가상동명', (select id from org.centers where workspace_id = 'weiz' and name = '청라'), '가상중', '', 'owner@test.kr'),
    ('weiz', '가상다름', (select id from org.centers where workspace_id = 'weiz' and name = '송도'), '가상다른중', '', 'owner@test.kr'),
    ('weiz', '가상잇기쌍', (select id from org.centers where workspace_id = 'weiz' and name = '송도'), '가상중', '', 'owner@test.kr')`;
  await sql`insert into ai.prompts (workspace_id, area, key, version, content, note, created_by) values ('weiz', 'admission', 'gate', 1, '가상 W-HUB 관문 지시문', '', 'owner@test.kr')`;
}

Deno.test("생기부분석 → W-HUB 입시 옮기기(6-7)", async (t) => {
  await setSource();
  await setWhub();
  const queries: string[] = [];
  const onQuery = (q: string) => { queries.push(q); };
  const data = await extract(job, URL);
  const opts = { years: YEARS };
  const before = await legacyCounts();

  await t.step("원본 대조값: 학생 11 · 생기부 파일 4 · 진단 3 · 사례 원본 2 · 사례 4 · 지시문 7+직전 판 1 · 점수 설정 1", () => {
    const { fp_file: _a, fp_diag: _b, fp_xfile: _c, fp_ex: _d, fp_prompt: _e, ...n } = data.check;
    eq(n, { rows: 33, students: 11, files: 4, diags: 3, xfiles: 2, exemplars: 4, prompts: 8, scoring: 1 });
  });

  await t.step("미리 보기: 쓰지 않음 · 학생 맞추기(D-18) · 확인 목록은 옛 번호·까닭만(이름 없음)", async () => {
    const p = await preview(job, URL, data, opts, onQuery) as J;
    eq(await legacyCounts(), before, "아무것도 쓰지 않음");
    eq(p.students, { new: 2, link: 1, review_match: 2, review_year: 1, review_center: 1, review_dup: 4 });
    eq(p.files, { add: 3, already: 0, skip_student: 1, no_text: 1, no_path: 1, bytes: 12 });
    eq([p.diags.add, p.diags.skip_student, p.exemplar_files.add, p.exemplars.add, p.exemplars.by_kind], [2, 1, 2, 4, { name: 1, text: 3 }]);
    eq(p.prompts, { pdf: "new", common: "new", area1: "new", area2: "new", area3: "new", gate: "exists", advice: "new" });
    eq([p.scoring, p.memo_differs, p.years_given], ["new", 1, 10]);
    // 옛 자료 안 같은 이름(W-HUB 에 없는 이름 둘 · W-HUB 한 명과 맞는 이름 둘)은 모두 확인 필요(PR #60 검수 중간 1)
    eq(p.review.map((r: J) => [r.old_id, r.reason]), [[O.nocenter, "review_center"], [O.odA, "review_dup"], [O.odB, "review_dup"], [O.olA, "review_dup"], [O.olB, "review_dup"],
      [O.dup, "review_match"], [O.diff, "review_match"], [O.noyear, "review_year"]]);
    eq(p.review.find((r: J) => r.old_id === O.dup).same_name, 2);
    const olA = p.review.find((r: J) => r.old_id === O.olA);
    eq([olA.same_name, olA.same_name_old], [1, 2]);
    ok(!hasName(JSON.stringify(p)), "미리 보기에 이름·글 없음");
  });

  await t.step("시험 실행(apply 아님)은 되돌림", async () => {
    const r = await load(job, URL, data, { apply: false, runBy: "test", opts, onQuery });
    ok(r.run_id);
    eq(await legacyCounts(), before);
  });

  await t.step("넣기: 새 학생·잇기·등록 줄·입시 칸·파일·진단(점수 그대로)·사례·지시문(이미 있는 것은 건너뜀)·점수 설정", async () => {
    const r = await load(job, URL, data, { apply: true, runBy: "test", opts, onQuery }) as J;
    eq([r.report.students_new, r.report.tracks_new, r.report.files, r.report.diags, r.report.exemplar_files, r.report.exemplars, r.report.review, r.report.scoring], [2, 3, 3, 2, 2, 4, 8, "new"]);
    ok(!hasName(JSON.stringify(r)), "결과에 이름 없음");
    const n = await one(`select s.name, c.name as center, s.school_name, s.memo, s.status from people.students s join org.centers c on c.id = s.center_id
      join people.student_aliases a on a.student_id = s.id where a.source = 'record' and a.source_key = '${O.hidden}'`);
    eq(n, { name: "가상숨김", center: "달빛(지역)", school_name: "가상달빛중", memo: "", status: "active" }, "옛 숨김은 학생 보관이 아님(0030 · 항목 116 71번), 센터 '달빛' → 달빛(지역)");
    eq((await sql`select a.source_key, p.diag_hidden_at is not null as hidden from people.student_aliases a join people.student_tracks t on t.student_id = a.student_id and t.track = 'sci'
      join admission.profiles p on p.track_id = t.id where a.source = 'record' and a.source_key in (${O.hidden}, ${O.new1}) order by a.source_key = ${O.hidden}`)
      .map((x) => x.hidden), [false, true], "옛 숨김 → 생기부 목록에서만 숨김(입시 칸 diag_hidden_at) · 숨기지 않은 학생은 그대로 보임");
    eq(await one(`select s.memo, (select count(*) from people.students where name = '가상잇기')::int as n from people.students s join people.student_aliases a on a.student_id = s.id
      where a.source_key = '${O.link}'`), { memo: "가상 W-HUB 메모", n: 1 }, "목록의 학생에 잇기 — 새로 만들지 않고 메모도 덮지 않음");
    eq((await sql`select t.school_year, p.teacher_name from people.student_tracks t join admission.profiles p on p.track_id = t.id where t.created_by = ${BY} order by t.school_year`)
      .map((x) => [x.school_year, x.teacher_name]), [[2027, "가상쌤셋"], [2028, "가상쌤"], [2029, "가상쌤둘"]]);
    eq((await sql`select count(*)::int as n from people.students where name in ('가상동명', '가상다름', '가상학년없음', '가상센터모름', '가상옛동명', '가상잇기쌍')`)[0].n, 4,
      "애매한 학생은 만들지 않음(W-HUB 에 있던 동명 2명·학교 다른 1명·잇기쌍 1명만)");
    eq((await one(`select count(*)::int as n from people.student_aliases a join people.students s on s.id = a.student_id where a.source = 'record' and s.name = '가상잇기쌍'`)).n, 0,
      "옛 학생 둘이 W-HUB 학생 한 명에 이어지지 않음");
    const f = await one(`select r.storage_bucket, r.storage_path, r.stage, r.via_bulk, r.uploaded_by from admission.record_files r where r.legacy_key = '${REF.file}${F.b}'`);
    const sid = (await one(`select student_id::text as s from people.student_aliases where source_key = '${O.link}'`)).s;
    eq(f, { storage_bucket: "records", storage_path: `${sid}/legacy-${F.b}.pdf`, stage: "ALL", via_bulk: true, uploaded_by: BY });
    eq((await one(`select storage_path, parsed_text from admission.record_files where legacy_key = '${REF.file}${F.textOnly}'`)), { storage_path: null, parsed_text: "가상 생기부 글 넷(글자만)" });
    const d = await one(`select d.total::float8 as total, d.gate_status, d.scores_json = '${JSON.stringify(SC_B)}'::jsonb as same, r.legacy_key as fk from admission.diagnoses d
      join admission.record_files r on r.id = d.record_file_id where d.legacy_key = '${REF.diag}${D.b}'`);
    eq(d, { total: SC_B.currentTotal, gate_status: SC_B.gate.status, same: true, fk: REF.file + F.b }, "점수는 다시 계산하지 않고 그대로");
    eq((await sql`select category, kind, outcome from admission.exemplars where legacy_key like 'record.%' order by legacy_key`).map((x) => [x.category, x.kind, x.outcome]),
      [["clubs", "name", "sci_final"], ["seteuk_math", "text", "sci_final"], ["arts_sports", "text", ""], ["debate", "text", "gifted_doc"]]);
    eq((await sql`select key, version, content from ai.prompts where key in ('advice', 'gate') order by key, version`).map((x) => [x.key, x.version, x.content]),
      [["advice", 1, "가상 직전 조언 지시문"], ["advice", 2, "가상 지시문 advice"], ["gate", 1, "가상 W-HUB 관문 지시문"]], "직전 판 → 버전 1, 지금 판 → 2, 이미 있던 지시문은 그대로");
    eq((await one(`select value from core.settings where key = 'admission_scoring'`)).value.target, 300);
    ok(!queries.some((q) => hasName(q)), "DB 로 보낸 SQL 글자에 이름·글 없음(자료는 매개변수로만)");
  });

  await t.step("전수 대조: 차이 0 · 새 계산과 다른 진단은 목록으로만(고치지 않음)", async () => {
    const r = await compareRecord(sql, data, YEARS);
    eq(r.diffs, {}, JSON.stringify(r.examples));
    eq([r.students, r.files, r.diags, r.xfiles, r.exemplars, r.prompts], [11, 3, 2, 2, 4, 8]);
    eq(r.recalc, [{ old_id: D.b, fields: ["총점"] }], "옛 점수와 새 계산이 다른 진단 1건(일부러 바꾼 가상 자료)");
    ok(r.notes["이미 있던 학생이라 옛 메모를 넣지 않음"] === 1 && r.notes["W-HUB 에 이미 있던 지시문(넣지 않음)"] === 1);
    ok(!hasName(JSON.stringify(r)), "대조 결과에 이름 없음");
    // 하나라도 다르면 잡는다
    await sql`update admission.diagnoses set advice_json = '{"summary": "바뀜"}' where legacy_key = ${REF.diag + D.a}`;
    eq((await compareRecord(sql, data, YEARS)).diffs, { "처방(advice)": 1 });
    await sql`update admission.diagnoses set advice_json = ${sql.json({ summary: "가상 처방 요약", roadmap: [] })} where legacy_key = ${REF.diag + D.a}`;
  });

  await t.step("두 번 넣어도 같은 결과(중복 없음)", async () => {
    const c1 = await legacyCounts();
    await load(job, URL, data, { apply: true, runBy: "test", opts });
    eq(await legacyCounts(), c1);
  });

  await t.step("센터 표기 바꿈(0021): 센터 이름을 새 꼴(괄호 없음)로 바꿔도 미리 보기·넣기·대조가 같음(학생 맞추기 그대로, 중복 없음)", async () => {
    const c1 = await legacyCounts();
    await sql`update org.centers set name = '지역달빛' where workspace_id = 'weiz' and name = '달빛(지역)'`;
    const p = await preview(job, URL, data, opts) as J;
    eq([p.students.review_center, p.review.filter((r: J) => r.reason === "review_center").map((r: J) => r.old_id)], [1, [O.nocenter]], "센터 확인 필요는 그대로 하나(센터 없는 학생)");
    await load(job, URL, data, { apply: true, runBy: "test", opts });
    eq(await legacyCounts(), c1);
    eq((await one(`select c.name from people.students s join org.centers c on c.id = s.center_id join people.student_aliases a on a.student_id = s.id
      where a.source = 'record' and a.source_key = '${O.hidden}'`)).name, "지역달빛", "같은 학생, 같은 센터(이름만 바뀜)");
    eq((await compareRecord(sql, data, YEARS)).diffs, {});
    await sql`update org.centers set name = '달빛(지역)' where workspace_id = 'weiz' and name = '지역달빛'`;
    await sql`update org.centers set aliases = '{달빛}' where workspace_id = 'weiz' and name = '달빛(지역)'`;
  });

  await t.step("사람이 고친 것은 덮지 않음(다시 넣어도) · 대조는 '사람이 고침'으로", async () => {
    await sql`update admission.exemplars set content = '사람이 고친 사례', ver = 2 where legacy_key = ${REF.ex + E[1]}`;
    await sql`update admission.profiles p set teacher_name = '사람이 고친 담당', ver = 2, updated_by = 'owner@test.kr' from people.student_tracks t
      where t.id = p.track_id and t.created_by = ${BY} and t.school_year = 2029`;
    await sql`insert into ai.prompts (workspace_id, area, key, version, content, note, created_by) values ('weiz', 'admission', 'advice', 3, '사람이 넣은 새 판', '', 'owner@test.kr')`;
    await loadOver(2, job, URL, data, { apply: true, runBy: "test", opts });
    eq((await one(`select content from admission.exemplars where legacy_key = '${REF.ex}${E[1]}'`)).content, "사람이 고친 사례");
    const r = await compareRecord(sql, data, YEARS);
    eq(r.diffs, {});
    // 따라잡기(12-09): 사람이 고친 사례·담당 교사 칸은 넣을 때 '부딪힘'(덮지 않음) — 대조는 notes 로
    eq([r.notes["부딪힘(사람이 고친 줄 — 덮지 않음)"], r.notes["사람이 그 뒤 새 판을 넣은 지시문"]], [2, 1], JSON.stringify(r.notes));
  });

  await t.step("저장소 파일 옮기기: 짝 4(글자만 줄 빼고) · 확인은 쓰지 않음 · 옮기기 · 다시 해도 같음 · 다른 파일은 덮지 않음", async () => {
    const port = () => { const l = Deno.listen({ port: 0 }); const p = (l.addr as Deno.NetAddr).port; l.close(); return p; };
    const oldS = serveStorage(port()), newS = serveStorage(port());
    try {
      const enc = (s: string) => new TextEncoder().encode(s);
      oldS.files.set("records/gasang/new1.pdf", enc("%PDF-")); oldS.files.set("records/gasang/link.pdf", enc("%PDF-22"));
      oldS.files.set("records/gasang/skip.pdf", enc("%PD")); oldS.files.set("exemplar-pdfs/gasang/x1.pdf", enc("%PDF-x1-9"));
      // 줄에 이어지지 않은 옛 파일(옮기지 않고 건수만): records 2개(폴더 안 1개 포함)
      oldS.files.set("records/gasang/old/re-upload.pdf", enc("%PDF-old")); oldS.files.set("records/loose.pdf", enc("%PDF-loose"));
      eq(await unlinkedOf(data, { url: oldS.url, key: FAKE_KEY }), { records: 2, "exemplar-pdfs": 0 });
      const pairs = await pairsOf(sql, data);
      eq(pairs.map((p) => [p.kind, p.old_id]).sort(), [["사례 원본", X.a], ["사례 원본", X.b], ["생기부", F.a], ["생기부", F.b]]);
      const src = { url: oldS.url, key: FAKE_KEY }, dst = { url: newS.url, key: FAKE_KEY };
      const c = await copyFiles(pairs, src, dst, false);
      eq([c.missing, c.old_missing, c.copied, newS.files.size], [3, 1, 0, 0], "확인만 — 옛 저장소에 없는 사례 원본 1");
      const r = await copyFiles(pairs, src, dst, true);
      eq([r.copied, r.verified, r.same, r.old_missing, r.size_note], [3, 3, 0, 1, 0]);
      eq(newS.buckets.get("records")?.public, false, "W-HUB 저장소는 비공개");
      eq([...newS.files.keys()].filter((k) => k.includes("legacy-")).length, 3);
      const again = await copyFiles(pairs, src, dst, true);
      eq([again.same, again.copied], [3, 0], "다시 해도 같은 결과");
      const key = [...newS.files.keys()].find((k) => k.endsWith(`legacy-${F.a}.pdf`))!;
      newS.files.set(key, enc("%PDF-other"));
      const d = await copyFiles(pairs, src, dst, true);
      eq([d.differs, d.copied, new TextDecoder().decode(newS.files.get(key))], [1, 0, "%PDF-other"], "다른 파일은 덮지 않고 알림");
      ok(!hasName(JSON.stringify(d)));
      newS.files.set(key, enc("%PDF-"));
      // 되돌리기 자리 규칙 = 옮기기가 정한 새 자리(짝의 to) — 넣기 SQL 이 바뀌면 여기서 드러남
      for (const p of pairs) eq(FILE_JOBS.record.rules.filter((u) => u.newBucket === p.to[0]).map((u) => oldIdOf(u, p.to[1])), [p.old_id]);
      // 자료를 되돌리기 전에는 줄이 모두 가리키므로 하나도 지우지 않음
      const u0 = await undoFiles(data, src, dst, { rules: FILE_JOBS.record.rules, inUse: await filesInUse(sql), apply: true, locked: (fn) => sql.begin((tx) => lockedFiles(tx, fn)) as Promise<never> });
      eq([u0.listed, u0.kept_in_use, u0.removed, newS.files.size], [3, 3, 0, 3]);
      stored = { old: new Map(oldS.files), now: new Map(newS.files) };
    } finally { await oldS.close(); await newS.close(); }
  });

  await t.step("되돌리기: 넣은 것만 지우고 사람이 고친 것은 남김(처방을 다시 만든 진단 포함) · 원래 있던 자료는 그대로", async () => {
    // 옮긴 뒤 사람이 처방을 다시 만든 진단(PR #60 검수 낮음 1) → 지우지 않음. 그 진단이 가리키는 파일·학생도 남음
    // 남은 것이 있는 학생은 학생·등록 줄·입시 칸·별칭을 모두 남김(PR #60 재검수 중간 — 입시 학생 목록에서 그대로 열림)
    await sql`update admission.diagnoses set advice_json = '{"summary": "사람이 다시 만든 처방"}' where legacy_key = ${REF.diag + D.a}`;
    const before2 = await legacyCounts();
    const dry = await undo(job, URL, false) as J;
    ok(dry.students_removed === 1);
    eq(await legacyCounts(), before2, "시험 실행은 바꾸지 않음");
    const r = await undo(job, URL, true) as J;
    eq([r.diags_removed, r.diags_kept_by_people, r.files_removed, r.files_kept_by_people], [1, 1, 2, 1]);
    eq([r.exemplars_removed, r.exemplars_kept_by_people, r.exemplar_files_removed, r.exemplar_files_kept], [3, 1, 1, 1]);
    eq((await one(`select advice_json->>'summary' as s from admission.diagnoses where legacy_key = '${REF.diag}${D.a}'`)).s, "사람이 다시 만든 처방");
    eq([r.prompts_removed, r.prompts_kept_by_people, r.scoring_removed, r.profiles_removed, r.profiles_kept_by_people], [5, 2, 1, 1, 2]);
    eq([r.tracks_removed, r.tracks_kept, r.students_removed, r.students_kept, r.students_kept_whole], [1, 2, 1, 1, 2]);
    eq(await one(`select count(*)::int as tracks, count(p.track_id)::int as profiles from people.students s join people.student_tracks t on t.student_id = s.id and t.track = 'sci'
      left join admission.profiles p on p.track_id = t.id where s.name = '가상새학생'`), { tracks: 1, profiles: 1 }, "남은 진단의 학생은 등록 줄·입시 칸이 그대로(입시 목록에 보임)");
    eq((await sql`select name from people.students where name like '가상%' order by name collate "C", school_name`).map((x) => x.name),
      ["가상다름", "가상동명", "가상동명", "가상새학생", "가상잇기", "가상잇기쌍"], "원래 있던 학생은 그대로 · 사람이 고친 진단이 딸린 학생은 남음");
    eq((await one(`select content from ai.prompts where key = 'gate'`)).content, "가상 W-HUB 관문 지시문");
    eq((await one(`select count(*)::int as n from people.student_aliases where source = 'record'`)).n, 2, "사람이 고친 입시 칸·진단이 남은 학생의 별칭만 남음");
  });

  await t.step("올린 파일 되돌리기: 가리키는 줄이 없는 것만 · 다시 올릴 수 없는 것·내용이 다른 것·화면에서 올린 것은 남김 · 시험은 지우지 않음 · 실서버는 확인 글자", async () => {
    const port = () => { const l = Deno.listen({ port: 0 }); const p = (l.addr as Deno.NetAddr).port; l.close(); return p; };
    const oldS = serveStorage(port()), newS = serveStorage(port()), enc = (s: string) => new TextEncoder().encode(s);
    const fill = () => { newS.files.clear(); for (const [k, v] of stored.now) newS.files.set(k, v); oldS.files.clear(); for (const [k, v] of stored.old) oldS.files.set(k, v); };
    try {
      fill();
      const src = { url: oldS.url, key: FAKE_KEY }, dst = { url: newS.url, key: FAKE_KEY }, rules = FILE_JOBS.record.rules;
      const inUse = await filesInUse(sql), mine = [...stored.now.keys()].sort(), used = mine.filter((k) => inUse.has(k)), free = mine.filter((k) => !inUse.has(k));
      ok(used.length > 0 && free.length > 0, "되돌린 뒤 남은 줄이 가리키는 파일과 아무도 안 가리키는 파일이 다 있음");
      const own = ["records/77/2026-가상.pdf", "records/77/legacy-sci-1.pdf", `records/${free[0].split("/").at(-1)}`, `records/77/deep/legacy-${F.a}.pdf`, "exemplars/legacy-모르는번호.pdf"];
      for (const k of own) newS.files.set(k, enc("%PDF-own")); // 화면에서 올린 것·다른 작업 것·모양이 다른 것
      const all = () => [...newS.files.keys()].sort();
      const lock = <T>(fn: (now: Set<string>) => Promise<T>) => sql.begin((tx) => lockedFiles(tx, fn)) as Promise<T>;
      const go = (apply: boolean, locked = lock) => undoFiles(data, src, dst, { rules, inUse, apply, locked });
      const dry = await go(false);
      eq([dry.listed, dry.kept_in_use, dry.would_remove, dry.removed], [mine.length, used.length, free.length, undefined]);
      eq(all(), [...mine, ...own].sort(), "시험은 지우지 않음");
      // 옛 저장소에 없으면(다시 올릴 수 없음) · 내용이 다르면 남김
      const f0 = free[0], id0 = f0.replace(/^.*legacy-|\.pdf$/g, ""), row0 = (data.rows as J[]).find((r) => r.id === id0 && r.path), oldKey = `${row0.t === "file" ? "records" : "exemplar-pdfs"}/${row0.path}`;
      oldS.files.delete(oldKey);
      const a = await go(true);
      eq([a.kept_no_old, a.removed, a.failed], [1, free.length - 1, 0]);
      ok(newS.files.has(f0));
      fill();
      newS.files.set(f0, enc("%PDF-바뀜"));
      const b = await go(true);
      eq([b.kept_differs, b.removed], [1, free.length - 1]);
      fill();
      // 보고 난 뒤 그 사이 가리키는 줄이 생기면 잠근 채 다시 보고 남김
      const late = await go(true, (fn) => lock((now) => fn(new Set([...now, f0]))));
      eq([late.kept_now_in_use, late.removed, newS.files.has(f0)], [1, free.length - 1, true]);
      ok(!hasName(JSON.stringify([dry, a, b, late])) && !JSON.stringify([a, b]).includes("gasang"), "출력에 이름·위치 없음");
      // 잠근 동안 W-HUB 파일 표에 새 줄이 못 들어옴
      const other = postgres(URL, { prepare: false, max: 1, onnotice: () => {} });
      await lock(async () => { await rejects(other.begin(async (tx) => { await tx`set local lock_timeout = '200ms'`; await tx`update admission.materials set file_name = file_name`; }), /lock timeout/); });
      await other.end();
      // 명령 줄로 끝까지(시험 DB 한 곳을 주소만 달리 불러 원본·대상으로)
      fill();
      for (const k of own) newS.files.set(k, enc("%PDF-own"));
      const two = (h: string) => { const u = new globalThis.URL(URL); u.hostname = h; return u.toString(); };
      const cmd = async (args: string[], more: Record<string, string> = {}, tgt = two("127.0.0.1")) => {
        const r = await new Deno.Command(Deno.execPath(), { args: ["run", "-A", "--config", "tools/migrate/deno.json", "tools/migrate/record_files_copy.ts", ...args, `--source=${two("localhost")}`, `--target=${tgt}`],
          cwd: new globalThis.URL("../../", import.meta.url), stdout: "piped", stderr: "piped",
          env: { SOURCE_STORAGE_URL: oldS.url, SOURCE_STORAGE_KEY: FAKE_KEY, TARGET_STORAGE_URL: newS.url, TARGET_STORAGE_KEY: FAKE_KEY, ...more } }).output();
        const out = new TextDecoder().decode(r.stdout) + new TextDecoder().decode(r.stderr);
        ok(!out.includes(FAKE_KEY) && !hasName(out), out);
        return { code: r.code, out };
      };
      const full = [...mine, ...own].sort();
      for (const [args, more, tgt, why] of [
        [["undo", "--apply"], {}, "cli:bwohwhsrwasaykydjhkh", /실서버로 보입니다.*지우지 않았습니다/],
        [["undo", "--apply", "--live-ok=틀림"], { TARGET_STORAGE_URL: "https://example.invalid" }, undefined, /실서버로 보입니다/],
        [["copy", "--apply"], {}, undefined, /--apply 는 undo 에만/],
        [["undo"], { TARGET_STORAGE_URL: oldS.url }, undefined, /주소가 같습니다/],
      ] as [string[], Record<string, string>, string | undefined, RegExp][]) {
        const r = await cmd(args, more, tgt);
        ok(r.code !== 0 && why.test(r.out), r.out);
      }
      const dir = await Deno.makeTempDir({ prefix: "whub-undo-list-" }), c0 = await cmd(["undo", `--list=${dir}/지울것.txt`]);
      eq((await Deno.readTextFile(`${dir}/지울것.txt`)).trim().split("\n").map((x) => x.replace(/^.* /, "")).sort(), free, "목록 = 지울 파일");
      const c2 = await cmd(["undo", "--apply", `--list=${dir}/지울것.txt`]);
      ok(c2.code !== 0, "이미 있는 목록 파일은 덮지 않고, 지우기 전에 멈춤");
      await Deno.remove(dir, { recursive: true });
      ok(c0.code === 0 && c0.out.includes("되돌리기 시험(지우지 않음)") && c0.out.includes(`"would_remove": ${free.length}`), c0.out);
      eq(all(), full, "막힌 것·시험 모두 지운 것 없음");
      const c1 = await cmd(["undo", "--apply"]);
      ok(c1.code === 0 && c1.out.includes(`"removed": ${free.length}`) && c1.out.includes("줄이 아직 가리켜 남깁니다"), c1.out);
      eq(all(), [...used, ...own].sort(), "가리키는 줄이 없는 것만 지워짐");
      ok((await cmd(["undo", "--apply"])).out.includes('"removed": 0'), "다시 돌려도 더 지우지 않음");
    } finally { await oldS.close(); await newS.close(); }
  });

  await t.step("키 없이 supabase CLI 로(--storage=cli): 승인 표시가 모두 있어야 · 옮기기 · 다시 해도 같음 · 다른 파일은 덮지 않음 · 되돌리기 · 옛 저장소는 그대로", async () => {
    const K = await storeKit(sql, URL), t0 = leftTemp();
    try {
      for (const [k, v] of stored.old) { const [b, ...p] = k.split("/"); await K.put(SRC, b, p.join("/"), v); }
      const old0 = [...await K.files(SRC)];
      const cmd = async (args: string[], more = [`--source=cli:${SRC}`, `--target=cli:${REF_T}`, "--storage=cli"]) => {
        const r = await new Deno.Command(Deno.execPath(), { args: ["run", "-A", "--config", "tools/migrate/deno.json", "tools/migrate/record_files_copy.ts", ...args, ...more],
          cwd: new globalThis.URL("../../", import.meta.url), env: K.env }).output();
        const out = new TextDecoder().decode(r.stdout) + new TextDecoder().decode(r.stderr);
        ok(!out.includes(K.pass) && !hasName(out) && !out.includes("gasang"), out);
        return { code: r.code, out };
      };
      const LIVE = `--live-ok=${FILE_JOBS.record.liveOk}`, ALL = [LIVE, ...PROD_OK];
      await Promise.all([["copy"], ["undo", "--apply"]].flatMap((c) => [[], [LIVE], PROD_OK, [LIVE, PROD_OK[0]], [LIVE, PROD_OK[1]]].map(async (more) => {
        const r = await cmd([...c, ...more]);
        ok(r.code === 1 && /실서버로 보입니다/.test(r.out), `${c} ${more}: ${r.out}`);
      })));
      const swap = await cmd(["copy", ...ALL], [`--source=cli:${REF_T}`, "--target=cli:xphtctpbysbbdyjaxidh", "--storage=cli"]);
      ok(swap.code === 1 && /기존 운영 사이트/.test(swap.out), swap.out);
      for (const c of ["check", "undo"]) {
        const w = await cmd([c, "--widen-bucket"]);
        ok(w.code === 1 && /--widen-bucket 은 copy/.test(w.out), w.out);
      }
      eq(K.calls(), [], "막힌 것은 CLI 를 한 번도 부르지 않음");
      // 되돌린 뒤 남은 줄이 가리키는 파일만 짝이 된다
      const pairs = (await pairsOf(sql, data)).filter((p) => stored.old.has(p.from.join("/"))), n = pairs.length;
      ok(n > 0);
      const c0 = await cmd(["check"]);
      ok(c0.out.includes(`"missing": ${n}`) && c0.out.includes('"copied": 0'), c0.out);
      eq((await K.files(REF_T)).size, 0, "확인은 쓰지 않음");
      const w0 = await cmd(["copy", "--widen-bucket", ...ALL]);
      ok(w0.code === 1 && /없거나 공개/.test(w0.out), w0.out);
      eq((await K.files(REF_T)).size, 0, "한도를 넓히지 못하면 올리지 않음");
      const c1 = await cmd(["copy", ...ALL]);
      ok(c1.out.includes(`"copied": ${n}`) && c1.out.includes(`"verified": ${n}`) && c1.out.includes('"failed": 0'), c1.out);
      const now = await K.files(REF_T);
      for (const p of pairs) eq(now.get(p.to.join("/")), stored.old.get(p.from.join("/")), "내용이 옛 파일과 같음");
      for (const b of new Set(pairs.map((p) => p.to[0]))) eq((await K.bucket(REF_T, b)).public, false, "비공개");
      // 하나는 내용을 바꾸고, 아무도 가리키지 않는 옮긴 파일을 하나 둔다
      const [b0, ...p0] = pairs[0].to, free = [...stored.now].find(([k]) => !now.has(k))!, [bf, ...pf] = free[0].split("/");
      await K.put(REF_T, b0, p0.join("/"), new TextEncoder().encode("%PDF-other"));
      await K.put(REF_T, bf, pf.join("/"), free[1]);
      const c2 = await cmd(["copy", "--widen-bucket", ...ALL]);
      ok(c2.out.includes("한도는 그대로"), c2.out);
      ok(c2.code === 1 && c2.out.includes('"differs": 1') && c2.out.includes(`"same": ${n - 1}`) && c2.out.includes('"copied": 0'), c2.out);
      eq(new TextDecoder().decode((await K.files(REF_T)).get(pairs[0].to.join("/"))), "%PDF-other", "덮지 않음");
      const u = await cmd(["undo", "--apply", ...ALL]);
      ok(u.code === 0 && u.out.includes('"removed": 1') && u.out.includes('"failed": 0'), u.out);
      eq([...(await K.files(REF_T)).keys()].sort(), pairs.map((p) => p.to.join("/")).sort(), "줄이 가리키는 파일은 남음");
      eq([[...await K.files(SRC)], leftTemp()], [old0, t0], "옛 저장소는 그대로 · 임시 폴더 0");
    } finally { await K.close(); }
  });

  await t.step("되돌리기: 이어 붙인 학생에 다른 영역 자료(성적)만 있으면 옮기기가 만든 등록 줄·입시 칸·별칭은 지우고 학생·성적은 그대로", async () => {
    // PR #60 재검수 2: 수업·성적 같은 다른 영역 자료는 '남길 입시 자료'로 세지 않는다. 사람이 고친 입시 칸을 처음 값으로 돌려 남는 입시 자료가 없게 한 뒤 다시 되돌린다
    const sid = (await one(`select student_id::text as s from people.student_aliases where source = 'record' and source_key = '${O.link}'`)).s;
    await sql`update admission.profiles p set teacher_name = '가상쌤둘', ver = 1, updated_by = ${BY} from people.student_tracks t
      where t.id = p.track_id and t.created_by = ${BY} and t.student_id = ${sid}`;
    const [a] = await sql`insert into assess.assessments (workspace_id, kind, school_year, round, title) values ('weiz', 'mock', 2029, 1, '가상 모의') returning id`;
    await sql`insert into assess.attempts (assessment_id, kind, student_id, taker_name) values (${a.id}, 'mock', ${sid}, '가상잇기')`;
    const r = await undo(job, URL, true) as J;
    eq([r.profiles_removed, r.tracks_removed, r.students_removed, r.students_kept_whole], [1, 1, 0, 1], "가상새학생(남은 진단)만 통째로 남음");
    eq(await one(`select (select count(*) from people.student_tracks where student_id = '${sid}')::int as tracks,
      (select count(*) from people.student_aliases where student_id = '${sid}' and source = 'record')::int as aliases,
      (select count(*) from assess.attempts where student_id = '${sid}')::int as attempts,
      (select memo from people.students where id = '${sid}') as memo`), { tracks: 0, aliases: 0, attempts: 1, memo: "가상 W-HUB 메모" },
      "이어 붙인 학생: 옮기기가 만든 등록 줄·입시 칸·별칭은 지움 · 학생과 성적은 그대로");
    eq(await one(`select count(*)::int as tracks, count(p.track_id)::int as profiles from people.students s join people.student_tracks t on t.student_id = s.id and t.track = 'sci'
      left join admission.profiles p on p.track_id = t.id where s.name = '가상새학생'`), { tracks: 1, profiles: 1 }, "입시 자료(진단)가 남은 학생은 그대로");
    await sql`delete from assess.attempts where assessment_id = ${a.id}`;
    await sql`delete from assess.assessments where id = ${a.id}`;
  });

  await t.step("중간 실패면 전부 안 들어감(한 트랜잭션)", async () => {
    const c0 = await legacyCounts();
    await sql`insert into public.exemplars (id, category, outcome, content) values (${E_BAD}, 'debate', 'zzz', '가상 틀린 구분')`;
    const bad = await extract(job, URL);
    await rejects(load(job, URL, bad, { apply: true, runBy: "test", opts }), (e: Error) => !hasName(e.message) && /옮기기 실패|대조 불일치/.test(e.message));
    eq(await legacyCounts(), c0, "앞에서 넣던 학생·파일도 하나도 남지 않음");
    await sql`delete from public.exemplars where id = ${E_BAD}`;
  });

  await t.step("실서버로 보이면 확인 글자 없이는 넣기·되돌리기 안 함 · --years 모양 확인", () => {
    throws(() => assertLiveOk(job, "cli:abcdefghijklmnopqrst", ["--apply"]), /실서버로 보입니다/);
    throws(() => assertLiveOk(job, "postgres://u:p@db.example.supabase.co:5432/postgres", ["--live-ok=아무거나"]), /실서버로 보입니다/);
    assertLiveOk(job, "postgres://u:p@db.example.supabase.co:5432/postgres", [`--live-ok=${LIVE_OK}`]);
    assertLiveOk(job, URL, []);
    eq([looksLive("cli:x"), looksLive(URL), looksLive("postgres://a@127.0.0.1:5491/p"), looksLive("postgres://a@pooler.supabase.com/p")], [true, false, false, true]);
    eq(yearsOpt({ years: { [O.new1]: 2028 } }), { [O.new1]: 2028 });
    throws(() => yearsOpt({ years: { [O.new1]: "2028" } }), /정수/);
    throws(() => yearsOpt({ years: { "가상 이름": 2028 } }), /옛 학생 번호/);
    throws(() => yearsOpt([2028]), /모양/);
  });

  await t.step("W-HUB 에서 완전히 삭제한 것: 지문 없는 줄도 다시 들어오지 않음 · 기록이 없으면 들어옴(재현) · 미리 보기 건수 · PDF 짝에서 빠짐 · 대조 차이 0", async () => {
    const d = await extract(job, URL), go = () => loadAsIs(job, URL, d, { apply: true, runBy: "test", opts });
    await go();
    const keys = [REF.file + F.textOnly, REF.file + F.b, REF.xfile + X.a], prints = ["file:" + F.textOnly, "file:" + F.b, "xfile:" + X.a];
    eq(Object.keys(await rowsOf(sql, keys)).sort(), keys.slice().sort(), "시작: 세 줄 모두 있음");
    const diffs0 = (await compareRecord(sql, d, YEARS)).diffs;
    // 재현: 지문도 삭제 기록도 없으면 없앤 줄이 '넣음'으로 되살아남
    await purgeLike(sql, [keys[0]], false); await dropPrints(sql, "record", prints);
    eq((await preview(job, URL, d, opts) as J).catchup.by_type.file.add, 1);
    await go();
    eq(Object.keys(await rowsOf(sql, [keys[0]])).length, 1, "기록이 없으면 다시 들어옴");
    // 삭제 기록이 있으면: 줄이 없는 것 · '원본 삭제됨'으로 남은 것 모두 그대로
    await purgeLike(sql, keys, true); await dropPrints(sql, "record", prints);
    const was = await rowsOf(sql, keys);
    eq([was[keys[0]], was[keys[1]], was[keys[2]][0], was[keys[2]][1]?.startsWith("purged/")], [undefined, ["archived", null], "archived", true]);
    const p = await preview(job, URL, d, opts) as J;
    eq([p.purged, p.files.add, p.exemplar_files.add, p.catchup.by_type.file.gone_whub, p.catchup.by_type.xfile.gone_whub], [{ files: 2, exemplar_files: 1 }, 0, 0, 2, 1]);
    await go();
    eq(await rowsOf(sql, keys), was, "넣기를 다시 돌려도 그대로");
    ok(!(await pairsOf(sql, d)).some((x) => [F.textOnly, F.b, X.a].includes(x.old_id)), "PDF 를 다시 올리지 않음");
    eq((await compareRecord(sql, d, YEARS)).diffs, diffs0, "전수 대조가 '없음'으로 세지 않음");
    await dropPurgeLogs(sql);
  });

  await sql.unsafe(`drop table if exists public.students, public.record_files, public.analyses, public.exemplar_files, public.exemplars, public.prompt_templates, public.app_settings`);
  await sql.end();
});
