// 2028 영재학교반 전수 대조 시험(tools/migrate/weiz2028_compare.ts, 로컬 시험 DB · db_reset 후). 학생·강사·학교는 모두 지어낸 이름.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok, rejects } from "node:assert";
import postgres from "postgres";
import { extract, load } from "../../tools/migrate/run.ts";
import { OLD_REFS, WHUB_REFS } from "../../tools/migrate/cli.ts";
import job from "../../tools/migrate/jobs/weiz2028.ts";
import { centerOf, compareWeiz2028, readBySql } from "../../tools/migrate/weiz2028_compare.ts";

const URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
const sql = postgres(URL, { prepare: false, max: 1, onnotice: () => {} });
const read = readBySql(sql);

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
insert into weiz2028.ui_settings values ('u1', 'managed_classes', '["가반","나반"]'), ('u3', 'tt_week_g-a', '<font color="#fbbf24">1</font>'),
  ('u2', 'managed_subjects', '[{"name":"대수","category":"수학","emoji":"🧮"},{"name":"물리","category":"과학","emoji":"🍎"}]');
insert into weiz2028.instructors values ('i1', '가상강사하나', '수학', '대수|조합', '010-1', '', ''), ('i2', '가상강사둘', '수학', '기하|', '', '', '메모');
insert into weiz2028.students values
  ('s1', '가상학생하나', '소라센터', '가상중', '2', '010-9', '010-8', '', '나반', '43.5', '42', '<b>128.5</b>', '43'),
  ('s2', '가상학생둘', '달빛센터', '가상중', '3', '', '', '메모', '가반,나반', '', '', '', '');
insert into weiz2028.timetables values
  ('t1', '토요일', '요약|g-s', '18:30', '21:30', '가반', '대수', '가상강사하나', null, null, 1),
  ('t2', '토요일', '요약|g-s', '18:30', '21:30', '나반', '기하', '가상강사둘', null, null, 1),
  ('t3', '26-08-22 (토)', '상세|g-a', '18:30', '21:30', '가반', '대수', '가상강사하나', null, null, 1),
  ('t4', '26-08-22 (토)', '상세|g-a', '18:30', '21:30', '나반', '기하', '가상강사둘', '교실 <b>2</b>', null, 1),
  ('t5', '26-08-22 (토)', '상세|g-b', '18:30', '21:30', '가반', '물리', '명부에없는강사', null, null, 1),
  ('t6', '26-08-29 (토)', '상세|g-c', '18:30', '21:30', '가반', '대수', '가상강사하나', null, null, 1),
  ('t7', '26-09-26 (토)', '휴일|g-h', '00:00', '00:00', '전체', '휴일', '', '<b>가상 휴강</b>', null, 1);
insert into weiz2028.curriculums values ('c1', '1', '대수', '첫 진도<br>(1 &amp; 2)', 'g-1', 1, '가반'), ('c3', '10', '기하', '<b>열째 진도</b>', 'g-2', 1, '나반');
insert into weiz2028.curriculums_science values ('c4', '1', '물리', '과학 진도', 'g-3', 1, '가반');
insert into weiz2028.preschedules values ('p1', '26-07-21 (화)', '- 가상 회의', '완료', '', 1), ('p2', '26-08-22 (토)', '<b>- 첫 수업</b>', '진행 중', '점심', 1);`;

Deno.test("2028 영재학교반 전수 대조", async (t) => {
  await sql.unsafe(SETUP);
  const data = await extract(job, URL);

  await t.step("옮긴 기록이 없으면 멈춤(모두 '없음'으로 세지 않음)", async () => {
    await rejects(() => compareWeiz2028(read, data), /옮긴 기록이 없습니다/);
  });
  await load(job, URL, data, { apply: true, runBy: "test" });

  await t.step("옮긴 그대로면 차이 0(같은 날·같은 시각 회차 둘도 내용으로 짝지음)", async () => {
    const r = await compareWeiz2028(read, data);
    deepStrictEqual(r.diffs, {}, JSON.stringify(r));
    deepStrictEqual([r.students, r.staff, r.slots, r.sessions, r.cells, r.curriculum, r.events], [2, 2, 1, 4, 6, 3, 2]);
    deepStrictEqual(r.notes, { "회차 칸: 반·과목·강사 이름이 W-HUB 명부에 없음(빈 값이거나 넣지 않음)": 1 });
    ok(!JSON.stringify(r).includes("가상"), "이름·학교·글이 결과에 없음");
  });

  await t.step("센터 맞추기는 옮기기의 DB 함수(org.center_match)와 같은 답", async () => {
    const cs = await read(`select id, name, kind, aliases from org.centers where workspace_id = 'weiz' order by id`);
    for (const text of ["", "없는센터", ...cs.flatMap((c) => [c.name, ...(c.aliases ?? [])])]) {
      const hit = (await sql`select id::int as id from org.center_match('weiz', ${text})`).map((x) => x.id);
      if (hit.length) deepStrictEqual(centerOf(cs, text), hit.length > 1 ? undefined : hit[0], text);
      else ok(centerOf(cs, text) == null, text);
    }
  });

  /** 한 가지를 바꾸고 대조한 뒤 되돌린다(트랜잭션) */
  const withChange = async (q: string, src: unknown = data) => {
    let r: Awaited<ReturnType<typeof compareWeiz2028>> | null = null;
    await sql.begin(async (tx) => { await tx.unsafe(q); r = await compareWeiz2028(readBySql(tx), src); throw new Error("되돌림"); }).catch((e) => { if (e.message !== "되돌림") throw e; });
    return r!;
  };
  const S = (d: string, no = 0) => `(select id from class.sessions where on_date = '${d}' order by id offset ${no} limit 1)`;

  await t.step("값이 틀어지면 갈래마다 차이로 잡음(고친 사람 표시 없음 = 옮기기가 틀린 것)", async () => {
    const CASES: [string, string][] = [
      [`update class.session_cells set note = 'x' where session_id = ${S("2026-08-29")}`, "회차 칸 내용(과목·강사·메모)"],
      [`delete from class.session_cells where session_id = ${S("2026-08-29")}`, "회차 칸 없음"],
      [`delete from class.sessions where id = ${S("2026-08-29")}`, "회차 없음"],
      [`update class.sessions set week_label = '9주차' where id = ${S("2026-08-29")}`, "회차 주차 이름"],
      [`update class.sessions set important = false where kind = 'holiday'`, "휴강 메모·중요"],
      [`update class.slot_cells set staff_id = null where class_id = (select id from class.classes where name = '가반')`, "시간표 칸 내용(과목·강사·메모)"],
      [`update class.curriculum set content = 'x' where content = '과학 진도'`, "진도 글"],
      [`delete from class.curriculum where content = '과학 진도'`, "진도 칸 없음"],
      [`update calendar.events set status = 'todo'`, "일정 상태·메모·중요"],
      [`update class.enrollments set scores = scores || '{"geo": 41}' where scores->>'geo' = '42'`, "반편성 점수"],
      [`update people.students set entry_year = 2020 where name = '가상학생둘'`, "학생 입학 연도"],
      [`update people.students set center_id = null where name = '가상학생둘'`, "학생 센터"],
      [`delete from people.student_aliases where source_key = 's1'`, "학생 없음(옮긴 뒤 옛 사이트에 새로 생겼을 수 있음)"],
      [`update class.subjects set category = '기타' where name = '물리'`, "과목 구분·그림·차례(고친 표시 없는 칸)"],
    ];
    for (const [q, want] of CASES) deepStrictEqual((await withChange(q)).diffs, { [want]: 1 }, q);
  });

  await t.step("사람이 고친 줄은 차이가 아니라 notes 로 셈", async () => {
    const CASES: [string, string][] = [
      [`update class.sessions set week_label = '9주차', updated_by = 'a@test.kr' where id = ${S("2026-08-29")}`, "사람이 고친 값: 회차 주차 이름"],
      [`update class.sessions set start_t = '19:00', updated_by = 'a@test.kr' where id = ${S("2026-08-29")}`, "사람이 고친 값: 회차 자리(날짜·시각·제목)"],
      [`update class.slots set start_t = '19:00', ver = 2`, "사람이 고친 값: 시간표 줄 자리(날짜·시각·제목)"],
      [`update class.curriculum set content = 'x', updated_by = 'a@test.kr' where content = '과학 진도'`, "사람이 고친 값: 진도 글"],
      [`update class.enrollments set class_id = null, updated_by = 'a@test.kr' where note = ''`, "사람이 고친 값: 반"],
      [`insert into class.sessions (term_id, on_date, updated_by) select id, '2026-10-10', 'a@test.kr' from class.terms where sort = 1`, "W-HUB 에서 새로 만든 회차·휴강"],
      [`update people.students set memo = 'x', updated_by = 'a@test.kr' where name = '가상학생둘'`, "사람이 고친 값: 학생 메모"],
    ];
    for (const [q, want] of CASES) { const r = await withChange(q); deepStrictEqual([r.diffs, r.notes[want]], [{}, 1], q); }
    // 새 사이트에서 반 이름을 바꿈: 학생 구성으로 이어 차이가 아님. 다만 두 반이 뒤바뀐 것은 칸·진도에서 드러남
    const NAME = (a: string, b: string) => `update class.classes set name = case name when '가반' then '${a}' else '${b}' end`;
    const rn = await withChange(NAME("하나반", "두반"));
    deepStrictEqual([rn.diffs, rn.notes["새 사이트에서 이름을 바꾼 반(학생 구성으로 이음)"]], [{}, 2]);
    const sw = await withChange(`${NAME("하나반", "두반")}; update class.enrollments set class_id = (select id from class.classes k where k.course_id = enrollments.course_id and k.id <> enrollments.class_id)`);
    ok(sw.diffs["회차 칸 내용(과목·강사·메모)"] > 0 && sw.diffs["진도 칸 없음"] === 3, JSON.stringify(sw.diffs));
    // 앞에 주차를 끼워 번호가 밀려도(이름은 그대로) 같은 주차로 봄
    deepStrictEqual((await withChange(`update class.weeks set no = no + 1`)).diffs, {});
  });

  await t.step("옮긴 뒤 옛 사이트에서 바뀐 것도 갈래로 나옴", async () => {
    await sql.unsafe(`insert into weiz2028.students values ('s3', '가상학생셋', '소라센터', '가상중', '1', '', '', '', '가반', '', '', '', '');
      delete from weiz2028.preschedules where id = 'p1'; update weiz2028.curriculums set content = '고친 진도' where id = 'c1'`);
    const r = await compareWeiz2028(read, await extract(job, URL));
    deepStrictEqual(r.diffs, { "학생 없음(옮긴 뒤 옛 사이트에 새로 생겼을 수 있음)": 1, "진도 글": 1, "옛 자료에 없는 일정(옮긴 뒤 옛 사이트에서 지웠거나 바꿨을 수 있음)": 1 });
  });

  await t.step("명령 줄: 'cli:' 대상도 읽기 전용 질의로만 읽음(임시 로그인 역할을 만들지 않음), 차이가 있으면 종료 코드 1", async () => {
    const dir = await Deno.makeTempDir({ prefix: "whub-w28cmp-" }), log = `${dir}/cli.log`;
    const here = (p: string) => new globalThis.URL(p, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
    try {
      const run = await new Deno.Command(Deno.execPath(), {
        args: ["run", "-A", "--config", here("../../tools/migrate/deno.json"), here("../../tools/migrate/weiz2028_compare.ts"), `--source=cli:${OLD_REFS[0]}`, `--target=cli:${WHUB_REFS[0]}`],
        env: { WHUB_SUPABASE_CLI: here("fake_supabase_cli.mjs"), FAKE_SRC_URL: URL, FAKE_CLI_LOG: log }, stdout: "piped", stderr: "piped",
      }).output();
      const out = new TextDecoder().decode(run.stdout), err = new TextDecoder().decode(run.stderr);
      deepStrictEqual([run.code, Object.keys(JSON.parse(out).diffs).length], [1, 3], err);
      const calls = (await Deno.readTextFile(log)).trim().split("\n");
      ok(calls.length > 5 && calls.every((c) => c.startsWith("db query --read-only ")), calls.join("\n"));
    } finally { await Deno.remove(dir, { recursive: true }); }
  });

  await sql.unsafe("drop schema weiz2028 cascade;");
  await sql.end();
});
