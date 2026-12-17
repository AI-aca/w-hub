// 옮겨 오기 시험: 2028win → 수업 (로컬 Postgres :5433, db_reset 후). 옛 자료 모양(HTML·문자열 날짜·그룹 id)을 그대로 흉내 낸다.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { extract, load } from "../../tools/migrate/run.ts";
import job from "../../tools/migrate/jobs/weiz2028.ts";

const URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
const sql = postgres(URL, { prepare: false, max: 1, onnotice: () => {} });

const SETUP = `
drop schema if exists weiz2028 cascade; create schema weiz2028;
create table weiz2028.students (id text, name text, center text, school text, grade text, parentphone text, studentphone text, note text, class_name text,
  pre_score_alg text, pre_score_geo text, pre_score_total text, pre_score_com text);
create table weiz2028.instructors (id text, instructorname text, subject text, subsubject text, phone text, email text, note text);
create table weiz2028.timetables (id text, date text, type text, start text, "end" text, classname text, subject text, instructor text, note text, regtime text, term smallint);
create table weiz2028.curriculums (id text, week text, subject text, content text, note text, term smallint, class_name text);
create table weiz2028.curriculums_science (like weiz2028.curriculums);
create table weiz2028.preschedules (id text, date text, content text, status text, note text, term smallint);
create table weiz2028.ui_settings (id text, key text, value text);
insert into weiz2028.ui_settings values
  ('u1', 'managed_classes', '["P반(Photon)","Q반(Quantum)"]'),
  ('u2', 'managed_subjects', '[{"name":"대수","category":"수학","emoji":"🧮"},{"name":"물리","category":"과학","emoji":"🍎"}]'),
  ('u3', 'tt_week_g-a', '<font color="#fbbf24">1</font>');
insert into weiz2028.instructors values ('i1', '정찬일', '수학', '대수|조합', '010-1', 'ed@test.kr', ''), ('i2', '문요섭', '수학', '기하|', '', '', '');
insert into weiz2028.students values
  ('s1', '김학생', '송도센터', '소라중', '2', '010-9', '010-8', '', 'Q반(Quantum)', '43.5', '42', '<b><font color="#10b981">128.5</font></b>', '43'),
  ('s2', '이학생', '달빛센터', '물결중', '2', '', '', '메모', 'P반(Photon),Q반(Quantum)', '', '', '', '');
insert into weiz2028.timetables values
  ('t1', '토요일', '요약|g-s', '18:30', '21:30', 'P반(Photon)', '대수', '정찬일', null, null, 1),
  ('t2', '토요일', '요약|g-s', '18:30', '21:30', 'Q반(Quantum)', '기하', '문요섭', null, null, 1),
  ('t3', '26-08-22 (토)', '상세|g-a', '18:30', '21:30', 'P반(Photon)', '대수', '정찬일', null, null, 1),
  ('t4', '26-08-22 (토)', '상세|g-a', '18:30', '21:30', 'Q반(Quantum)', '기하', '문요섭', null, null, 1),
  ('t5', '26-09-26 (토)', '휴일|g-h', '00:00', '00:00', '전체', '휴일', '', '<b><font color="#ff6b6b">추석연휴 휴강</font></b>', null, 1),
  ('t6', '', '상세|g-x', '', '', 'P반(Photon)', '대수', '', null, 'tmp', 1);
insert into weiz2028.curriculums values
  ('c1', '1', '대수', 'S-Core<br>(Sec.1 &amp; Challenge)', 'g-1', 1, 'P반(Photon)'),
  ('c2', '1', '대수', '', 'g-1', 1, null),
  ('c3', '10', '기하', '<b>Olympiad</b>', 'g-2', 1, 'Q반(Quantum)');
insert into weiz2028.preschedules values
  ('p1', '26-07-21 (화)', '- 수학팀 대면회의', '완료', '', 1),
  ('p2', '26-08-22 (토)', '<b><font color="#fbbf24">- 첫 수업</font></b>', '진행 중', '점심', 1);
insert into core.users (email, name, status) values ('ed@test.kr', '정찬일', 'approved') on conflict do nothing;`;

const one = async (q: string) => (await sql.unsafe(q))[0];

Deno.test("2028win → 수업 옮겨 오기", async (t) => {
  await sql.unsafe(SETUP);
  const data = await extract(job, URL);

  await t.step("원본 정리: 빈 진도·날짜 없는 회차 빼고, 대조값", () => {
    deepStrictEqual(data.check, { rows: 18, term: 2, subject: 3, class: 2, staff: 2, student: 2, slot: 1, session: 1, holiday: 1, curr: 2, event: 2 });
  });

  await t.step("반영", async () => {
    const r = await load(job, URL, data, { apply: true, runBy: "test" });
    ok(r.run_id);
    deepStrictEqual(r.report, { staff_email_taken: 0, staff_no_account: 0 }, "계정 있는 강사는 모두 이어짐");
    const s = await one(`select s.on_date::text d, s.week_label w, (select string_agg(k.name || ':' || sb.name || ':' || coalesce(f.name, ''), ',' order by k.name)
      from class.session_cells c join class.classes k on k.id = c.class_id left join class.subjects sb on sb.id = c.subject_id left join org.staff f on f.id = c.staff_id
      where c.session_id = s.id) cells from class.sessions s where kind = 'class'`);
    deepStrictEqual(s, { d: "2026-08-22", w: "1주차", cells: "P반(Photon):대수:정찬일,Q반(Quantum):기하:문요섭" });
    deepStrictEqual(await one(`select note, important from class.sessions where kind = 'holiday'`), { note: "추석연휴 휴강", important: true });
    deepStrictEqual(await one(`select weekday, start_t from class.slots`), { weekday: 6, start_t: "18:30" });
    deepStrictEqual((await sql.unsafe(`select content, important from class.curriculum order by content`)).map((x) => [x.content, x.important]),
      [["Olympiad", true], ["S-Core\n(Sec.1 & Challenge)", false]]);
    deepStrictEqual(await one(`select name, category from class.subjects where name = '기하'`), { name: "기하", category: "수학" }, "목록에 없던 과목도 진도 구분으로");
    const st = await one(`select s.name, c.name center, s.entry_year, e.scores, k.name klass from people.students s join org.centers c on c.id = s.center_id
      join class.enrollments e on e.student_id = s.id left join class.classes k on k.id = e.class_id where s.name = '김학생'`);
    deepStrictEqual(st, { name: "김학생", center: "송도", entry_year: 2025, scores: { alg: 43.5, geo: 42, com: 43, total: 128.5 }, klass: "Q반(Quantum)" });
    deepStrictEqual(await one(`select c.name center, e.note from people.students s join org.centers c on c.id = s.center_id join class.enrollments e on e.student_id = s.id where s.name = '이학생'`),
      { center: "달빛(지역)", note: "옛 반: P반(Photon), Q반(Quantum)" });
    deepStrictEqual(await one(`select email, subjects from org.staff where name = '정찬일'`), { email: "ed@test.kr", subjects: ["대수", "조합"] });
    deepStrictEqual((await sql.unsafe(`select title, status, important from calendar.events order by on_date`)).map((x) => [x.title, x.status, x.important]),
      [["- 수학팀 대면회의", "done", false], ["- 첫 수업", "todo", true]]);
  });

  await t.step("다시 돌려도 같은 결과(중복 없음, W-HUB 에서 고친 반은 그대로)", async () => {
    await sql.unsafe(`update class.enrollments set class_id = (select id from class.classes where name = 'P반(Photon)') where student_id = (select id from people.students where name = '김학생')`);
    await load(job, URL, data, { apply: true, runBy: "test" });
    deepStrictEqual(await one(`select (select count(*) from people.students)::int s, (select count(*) from class.sessions)::int n, (select count(*) from org.staff)::int f`), { s: 2, n: 2, f: 2 });
    deepStrictEqual(await one(`select k.name from class.enrollments e join class.classes k on k.id = e.class_id join people.students s on s.id = e.student_id where s.name = '김학생'`), { name: "P반(Photon)" });
  });

  await t.step("센터 표기 바꿈(0021): 센터 이름을 새 꼴(괄호 없음)로 바꾸고 옛 id 연결 없이 다시 돌려도 같은 센터의 같은 학생을 찾음(새로 만들지 않음)", async () => {
    const id0 = await one(`select s.id::text id, s.center_id::int c from people.students s where s.name = '이학생'`);
    await sql.unsafe(`update org.centers set name = '지역달빛' where workspace_id = 'weiz' and name = '달빛(지역)'`);
    await sql.unsafe(`delete from people.student_aliases where source = 'weiz2028'`); // 센터 글자로 다시 찾게(시험 DB 의 가상 자료)
    await load(job, URL, data, { apply: true, runBy: "test" });
    deepStrictEqual(await one(`select s.id::text id, s.center_id::int c from people.students s where s.name = '이학생'`), id0, "같은 학생·같은 센터");
    deepStrictEqual(await one(`select (select count(*) from people.students)::int s, (select count(*) from people.student_aliases where source = 'weiz2028')::int a`), { s: 2, a: 2 });
    await sql.unsafe(`update org.centers set name = '달빛(지역)' where workspace_id = 'weiz' and name = '지역달빛'`);
    await sql.unsafe(`update org.centers set aliases = '{달빛}' where workspace_id = 'weiz' and name = '달빛(지역)'`);
  });

  await t.step("한 계정이 이름 다른 두 강사로 있으면(0028 유일 인덱스): 멈추지 않고 둘째 강사는 계정 연결 없이 넣음(검수 지적 4)", async () => {
    await sql.unsafe(`insert into weiz2028.instructors values ('i3', '정가상둘', '수학', '대수|', '', 'ed@test.kr', ''), ('i4', '정가상셋', '수학', '대수|', '', 'none@test.kr', '')`);
    const d2 = await extract(job, URL);
    const r2 = await load(job, URL, d2, { apply: true, runBy: "test" });
    // 연결 없이 넣은 강사를 결과(요약)와 실행 기록에 수로 남김(#168 확인 검수 N3)
    deepStrictEqual(r2.report, { staff_email_taken: 1, staff_no_account: 1 });
    deepStrictEqual(await one(`select detail->'report' as r from core.migration_runs where id = ${r2.run_id}`), { r: { staff_email_taken: 1, staff_no_account: 1 } });
    deepStrictEqual((await sql.unsafe(`select name, email from org.staff where workspace_id = 'weiz' and name in ('정찬일', '정가상둘')`)).map((x) => [x.name, x.email]).sort((x, y) => (x[0] < y[0] ? -1 : 1)), // 정렬은 코드 순서(DB 정렬 규칙은 OS 마다 다름)
      [["정가상둘", null], ["정찬일", "ed@test.kr"]]);
  });

  await sql.unsafe("drop schema weiz2028 cascade;");
  await sql.end();
});
