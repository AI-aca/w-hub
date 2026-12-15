// 센터 잇기(0021) 잘못 이어지는 경우 고정 시험 — PR #95 검수가 쓴 9가지 경우를 도구마다 본다. 로컬 Postgres(db_reset 후, 기본 :5433 — SUPABASE_DB_URL 로 바꿈).
//   도구: DB 함수 org.center_match · 모의고사 옮기기(mock_exams 미리 보기) · 내신 옮기기(naesin_papers CENTER_MAP) · 입시 옮기기(admission_common matchSql) ·
//         2028 영재학교반 옮기기(weiz2028). 서버 모의고사 가져오기는 tests/server/mock_import_test.ts 의 같은 이름 시험이 본다.
//   (가) 0021 이 겹치는 상태(같은 옛 이름 두 센터 · 옛 이름 = 다른 센터 이름)를 넣기·고치기 때 막는지.
//   (나) 그래도 겹친 자료가 있을 때(0021 앞에 생긴 자료 등 — 시험에서는 트리거를 잠시 끄고 만든다) 어느 도구도 조용히 하나를 고르지 않고,
//        지금 운영 센터가 먼저(과거 자료용은 지금 운영 센터에 없을 때만)라는 같은 규칙을 쓰는지.
// 시험 DB 의 센터: 작업공간 A 청라·송도·달빛(지역){달빛}·산본·물빛(지역){물빛}, 작업공간 B 세종(씨앗 0002 + tests/local/test_centers.sql). 자료는 모두 가상.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok, rejects } from "node:assert";
import postgres from "postgres";
import { extract, load, preview } from "../../tools/migrate/run.ts";
import { IN_ROWS } from "../../tools/migrate/lib.ts";
import mockJob from "../../tools/migrate/jobs/mock_exams.ts";
import weizJob from "../../tools/migrate/jobs/weiz2028.ts";
import { CENTER_MAP } from "../../tools/migrate/jobs/naesin_papers.ts";
import { matchSql } from "../../tools/migrate/jobs/admission_common.ts";

const DB = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
const sql = postgres(DB, { prepare: false, max: 1, onnotice: () => {} });
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
// deno-lint-ignore no-explicit-any
type J = any;

const idOf = async (name: string, ws = "weiz") => Number((await sql`select id from org.centers where workspace_id = ${ws} and name = ${name}`)[0]?.id);
/** 트리거를 잠시 끄고 겹친 자료를 만든다(0021 앞에 생긴 자료 흉내 — 시험 DB 에서만) */
const force = (q: string) => sql.unsafe(`set session_replication_role = replica; ${q}; set session_replication_role = origin`).simple();
/** 시험마다 처음 센터로: 시험이 만든 센터를 지우고 옛 이름 목록을 처음대로(트리거 없이) */
const MADE = ["달빛", "소라", "세종", "노을(가)", "노을(나)", "다래(지역)"];
async function restore() {
  await force(`delete from org.centers where workspace_id = 'weiz' and name in (${MADE.map((x) => `'${x}'`).join(", ")});
    update org.centers set aliases = case name when '달빛(지역)' then '{달빛}'::text[] when '물빛(지역)' then '{물빛}'::text[] else '{}'::text[] end`);
}
/** 겹침 오류(0021 5번)인지 */
const clash = (e: unknown) => (e as { code?: string; constraint_name?: string }).code === "23505" && (e as { constraint_name?: string }).constraint_name === "centers_alias_clash";

// ── 도구별로 한 글자를 넣어 본다 ─────────────────────────────────────────────
const matchDb = async (ws: string, t: string) => (await sql`select id::int as id, kind from org.center_match(${ws}, ${t})`).map((x) => [x.id, x.kind]);

async function mockPlan(t: string): Promise<J> {
  await sql.unsafe(`drop schema if exists mock cascade; create schema mock;
    create table mock.exams (id bigint primary key, year int not null, round int not null, config jsonb not null, students jsonb not null,
      updated_at timestamptz default now(), updated_by text default '', revs jsonb default '{}')`);
  const config = { title: "가상 센터 시험", date: "", memo: "", conv: { math: "1", sci: "1" },
    math: { areas: ["대수"], items: [{ no: "1", area: "대수", max: 5 }] }, sci: { areas: ["물리"], items: [{ no: "1", area: "물리", max: 5 }] }, cutoffs: [] };
  const students = [{ id: "00000000-0000-4000-8000-000000000001", name: "가상센터", center: t, m: [1], s: [2] }];
  await sql`insert into mock.exams (id, year, round, config, students) values (1, 2027, 1, ${sql.json(config)}, ${sql.json(students)})`;
  const plan = await preview(mockJob, DB, await extract(mockJob, DB), {}) as J;
  const m = plan.centers.map.find((x: J) => x.text === t);
  return { to: m.to, kind: m.kind, fresh: m.new, ambiguous: plan.blockers.ambiguous_centers };
}

async function naesinMap(t: string): Promise<J> {
  const rows = await sql.unsafe(`with rg0 as (select $1::text as region) ${CENTER_MAP("rg0")}`, [t]);
  return { ws: rows[0].ws, ids: rows.map((r) => r.center_id == null ? null : Number(r.center_id)), hits: Number(rows[0].hits) };
}

const ADM = matchSql({ source: "record", aliasKey: "x->>'id'", year: "2027" });
async function admissionMatch(t: string): Promise<J> {
  return await sql.begin(async (tx) => {
    await tx.unsafe("create temp table _in(d jsonb) on commit drop");
    await tx.unsafe("insert into _in values ($1::jsonb)", [{ rows: [{ t: "student", id: "center-test-1", name: "가상센터입시", school: "", center: t }], opts: {} }]);
    await tx.unsafe(IN_ROWS);
    const [r] = await tx.unsafe(ADM);
    return { act: r.act, cen: r.cen == null ? null : Number(r.cen) };
  });
}

let wn = 0;
/** 2028 영재학교반 옮기기: 학생 한 명(새 옛 id)을 넣고 그 학생의 센터 id. 멈추면 오류를 그대로 던진다 */
async function weizLoad(t: string): Promise<number | null> {
  wn++;
  const name = `가상센터${wn}`;
  await sql.unsafe(`drop schema if exists weiz2028 cascade; create schema weiz2028;
    create table weiz2028.students (id text, name text, center text, school text, grade text, parentphone text, studentphone text, note text, class_name text,
      pre_score_alg text, pre_score_geo text, pre_score_total text, pre_score_com text);
    create table weiz2028.instructors (id text, instructorname text, subject text, subsubject text, phone text, email text, note text);
    create table weiz2028.timetables (id text, date text, type text, start text, "end" text, classname text, subject text, instructor text, note text, regtime text, term smallint);
    create table weiz2028.curriculums (id text, week text, subject text, content text, note text, term smallint, class_name text);
    create table weiz2028.curriculums_science (like weiz2028.curriculums);
    create table weiz2028.preschedules (id text, date text, content text, status text, note text, term smallint);
    create table weiz2028.ui_settings (id text, key text, value text);
    insert into weiz2028.ui_settings values ('u1', 'managed_classes', '["P반(Photon)"]'), ('u2', 'managed_subjects', '[{"name":"대수","category":"수학","emoji":"🧮"}]');`);
  await sql`insert into weiz2028.students values (${`cs${wn}`}, ${name}, ${t + "센터"}, '가상중', '2', '', '', '', 'P반(Photon)', '', '', '', '')`;
  await load(weizJob, DB, await extract(weizJob, DB), { apply: true, runBy: "test" });
  const r = await sql`select center_id::int as c from people.students where name = ${name}`;
  eq(r.length, 1, "학생 하나");
  return r[0].c;
}
const weizNone = async (t: string, msg: RegExp) => {
  const before = (await sql`select count(*)::int as n from people.students`)[0].n;
  await rejects(() => weizLoad(t), msg);
  eq((await sql`select count(*)::int as n from people.students`)[0].n, before, "아무것도 넣지 않음");
};

Deno.test("센터 잇기(0021): 겹침 막기와 9가지 경우", async (t) => {
  await restore();
  /** 시험 한 단계: 끝나면(실패해도) 처음 센터로 */
  const step = (name: string, fn: () => Promise<void>) => t.step(name, async () => { try { await fn(); } finally { await restore(); } });
  const D = await idOf("달빛(지역)"), SAN = await idOf("산본"), SE = await idOf("세종", "yonsei");

  await step("시작: 겹침 없는 상태에서 다섯 도구가 같은 센터(달빛 → 달빛(지역))", async () => {
    eq(await matchDb("weiz", "달빛"), [[D, "current"]]);
    eq(await mockPlan("달빛"), { to: "달빛(지역)", kind: "current", fresh: false, ambiguous: 0 });
    eq(await naesinMap("달빛"), { ws: "weiz", ids: [D], hits: 1 });
    eq(await admissionMatch("달빛"), { act: "new", cen: D });
    eq(await weizLoad("달빛"), D);
  });

  await step("1) 같은 옛 이름이 지금 운영 센터 둘에: DB 가 막고, 이미 있으면 다섯 도구 모두 고르지 않고 멈춤", async () => {
    await rejects(() => sql`update org.centers set aliases = '{달빛}' where id = ${SAN}`, clash, "고치기 막음");
    await rejects(() => sql`insert into org.centers (workspace_id, name, aliases) values ('weiz', '다래(지역)', '{달빛}')`, clash, "넣기 막음");
    await force(`update org.centers set aliases = '{달빛}' where id = ${SAN}`);
    eq(await matchDb("weiz", "달빛"), [[D, "current"], [SAN, "current"]], "함수는 둘 다 내고 부르는 쪽이 막는다");
    eq((await mockPlan("달빛")).ambiguous, 2, "모의고사 옮기기: 정할 수 없음(맞은 센터 줄 수)");
    eq((await naesinMap("달빛")).hits, 2, "내신 옮기기: 정할 수 없음");
    eq(await admissionMatch("달빛"), { act: "review_center", cen: null }, "입시 옮기기: 센터 확인 필요");
    await weizNone("달빛", /센터 2곳/); // 고치기 전: limit 1 로 조용히 하나
  });

  await step("2-a) 과거 자료용 센터 이름 = 지금 운영 센터의 옛 이름: DB 가 막고, 이미 있으면 지금 운영 센터가 먼저", async () => {
    await rejects(() => sql`insert into org.centers (workspace_id, name, kind) values ('weiz', '달빛', 'past')`, clash, "넣기 막음");
    await force(`insert into org.centers (workspace_id, name, kind, sort) values ('weiz', '달빛', 'past', 0)`);
    eq(await matchDb("weiz", "달빛"), [[D, "current"]], "과거 자료용(이름 같음)보다 지금 운영 센터(옛 이름)");
    eq(await mockPlan("달빛"), { to: "달빛(지역)", kind: "current", fresh: false, ambiguous: 0 }, "모의고사 옮기기"); // 고치기 전: 과거 자료용에 붙음
    eq(await naesinMap("달빛"), { ws: "weiz", ids: [D], hits: 1 }, "내신 옮기기"); // 고치기 전: 못 찾음
    eq(await admissionMatch("달빛"), { act: "new", cen: D }, "입시 옮기기");
    eq(await weizLoad("달빛"), D, "2028 옮기기"); // 고치기 전: 과거 자료용을 골라 넣다가 실패
  });

  await step("2-b) 과거 자료용 센터의 옛 이름 = 지금 운영 센터의 옛 이름: DB 가 막고, 이미 있으면 지금 운영 센터가 먼저", async () => {
    await rejects(() => sql`insert into org.centers (workspace_id, name, kind, aliases) values ('weiz', '소라', 'past', '{달빛}')`, clash, "넣기 막음");
    await force(`insert into org.centers (workspace_id, name, kind, sort, aliases) values ('weiz', '소라', 'past', 0, '{달빛}')`);
    eq(await matchDb("weiz", "달빛"), [[D, "current"]]);
    eq(await mockPlan("달빛"), { to: "달빛(지역)", kind: "current", fresh: false, ambiguous: 0 });
    eq(await naesinMap("달빛"), { ws: "weiz", ids: [D], hits: 1 });
    eq(await admissionMatch("달빛"), { act: "new", cen: D });
    eq(await weizLoad("달빛"), D); // 고치기 전: sort 가 작은 과거 자료용을 고름
  });

  await step("3-a) 다른 작업공간에 같은 이름(작업공간 A 과거 자료용 세종): 작업공간을 넘지 않고, 학생을 두는 도구는 과거 자료용에 붙이지 않음", async () => {
    await sql`insert into org.centers (workspace_id, name, kind, sort) values ('weiz', '세종', 'past', 0)`; // 다른 작업공간이면 겹침 아님(막지 않음)
    const P = await idOf("세종");
    eq(await matchDb("weiz", "세종"), [[P, "past"]]);
    eq(await matchDb("yonsei", "세종"), [[SE, "current"]]);
    eq(await mockPlan("세종"), { to: "세종", kind: "past", fresh: false, ambiguous: 0 }, "모의고사: 작업공간 A 과거 자료용(보존용 기록)");
    eq(await naesinMap("세종"), { ws: "yonsei", ids: [SE], hits: 1 }, "내신: 작업공간 B");
    eq(await admissionMatch("세종"), { act: "review_center", cen: null }, "입시: 과거 자료용엔 학생을 둘 수 없으니 확인 필요"); // 고치기 전: new 로 통과 → 넣기에서 실패
    await weizNone("세종", /과거 자료용 센터/);
  });

  await step("3-b) 다른 작업공간에 같은 옛 이름: 막지 않고, 도구마다 자기 작업공간 센터", async () => {
    await sql`update org.centers set aliases = '{달빛}' where id = ${SE}`;
    eq(await matchDb("weiz", "달빛"), [[D, "current"]]);
    eq(await matchDb("yonsei", "달빛"), [[SE, "current"]]);
    eq(await mockPlan("달빛"), { to: "달빛(지역)", kind: "current", fresh: false, ambiguous: 0 });
    eq(await naesinMap("달빛"), { ws: "weiz", ids: [D], hits: 1 });
    eq(await admissionMatch("달빛"), { act: "new", cen: D });
    eq(await weizLoad("달빛"), D);
  });

  await step("4) 빈칸·대소문자·전각 괄호: 함수는 글자 그대로만 맞춤(조용히 비슷한 센터에 붙지 않음), 옛 이름 목록은 앞뒤 빈칸·빈 글자·같은 글자 두 번을 받지 않음", async () => {
    for (const x of [" 달빛 ", "달 빛", "달빛（지역）", "", "DALBIT"]) eq(await matchDb("weiz", x), [], JSON.stringify(x));
    await sql`update org.centers set aliases = '{dalbit}' where id = ${SAN}`;
    eq(await matchDb("weiz", "Dalbit"), [], "대소문자 다르면 없음");
    eq(await naesinMap(" 달빛 "), { ws: "weiz", ids: [null], hits: 0 }, "내신: 앞뒤 빈칸은 못 찾음(막음)");
    for (const bad of [[" 달빛"], [""], ["달빛", "달빛"], Array.from({ length: 31 }, (_, i) => `가상${i}`)]) {
      await rejects(() => sql`update org.centers set aliases = ${bad} where id = ${SAN}`, (e: J) => e.code === "23514", JSON.stringify(bad).slice(0, 40));
    }
  });

  await step("0021 채우기·새 센터: 괄호 든 새 센터는 괄호 앞 글자를 옛 이름으로(이미 다른 센터 것이면 넣지 않음), 겹치는 괄호 앞 글자는 채우지 않고 멈춤", async () => {
    await sql`insert into org.centers (workspace_id, name) values ('weiz', '노을(가)')`;
    eq((await sql`select aliases from org.centers where workspace_id = 'weiz' and name = '노을(가)'`)[0].aliases, ["노을"]);
    await sql`insert into org.centers (workspace_id, name) values ('weiz', '노을(나)')`;
    eq((await sql`select aliases from org.centers where workspace_id = 'weiz' and name = '노을(나)'`)[0].aliases, [], "이미 다른 센터의 옛 이름");
    await sql`insert into org.centers (workspace_id, name) values ('weiz', '다래(지역)')`;
    eq((await sql`select aliases from org.centers where workspace_id = 'weiz' and name = '다래(지역)'`)[0].aliases, ["다래"]);
    // 0021 앞에 이미 있던 두 센터가 같은 괄호 앞 글자를 내면: 0021 이 어느 쪽에도 넣지 않고 멈춘다(사람이 먼저 정함)
    await force(`update org.centers set aliases = '{}' where workspace_id = 'weiz' and name in ('노을(가)', '노을(나)')`);
    const file = new URL("../../supabase/migrations/0021_center_aliases.sql", import.meta.url);
    await rejects(() => sql.unsafe(Deno.readTextFileSync(file)).simple(), /괄호 앞 글자가 같은 센터가 둘 이상/);
    eq((await sql`select array_agg(cardinality(aliases)) as a from org.centers where workspace_id = 'weiz' and name like '노을%'`)[0].a, [0, 0], "아무 쪽에도 넣지 않음");
    await restore();
    await sql.unsafe(Deno.readTextFileSync(file)).simple(); // 겹침을 치우면 다시 돌려도 됨(두 번 돌려도 같음)
    eq((await sql`select name, aliases from org.centers where workspace_id = 'weiz' and aliases <> '{}' order by id`).map((x) => [x.name, x.aliases]),
      [["달빛(지역)", ["달빛"]], ["물빛(지역)", ["물빛"]]]);
  });

  await step("이름 바꾸기 → 옛 이름 더하기: 바꾼 뒤에도 다섯 도구가 같은 센터, 다른 센터의 옛 이름으로는 바꾸지 못함", async () => {
    await rejects(() => sql`update org.centers set name = '달빛' where id = ${SAN}`, clash, "다른 센터의 옛 이름으로 바꾸기 막음");
    await sql`update org.centers set name = '지역달빛' where id = ${D}`;
    eq((await sql`select aliases from org.centers where id = ${D}`)[0].aliases, ["달빛", "달빛(지역)"]);
    for (const x of ["달빛", "달빛(지역)", "지역달빛"]) {
      eq(await matchDb("weiz", x), [[D, "current"]], x);
      eq((await naesinMap(x)).ids, [D], x);
      eq((await admissionMatch(x)).cen, D, x);
    }
    eq((await mockPlan("달빛(지역)")).to, "지역달빛");
    eq(await weizLoad("달빛"), D);
    await sql`update org.centers set name = '달빛(지역)' where id = ${D}`;
  });

  await t.step("권한: 0021 함수 넷 모두 공개 역할(anon·authenticated)은 실행 못 함", async () => {
    const r = await sql`select p.proname, has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as auth
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'org' and p.proname in ('center_aliases_ok', 'center_keep_old_name', 'center_match', 'center_names_free') order by 1`;
    eq(r.length, 4);
    ok(r.every((x) => !x.anon && !x.auth), JSON.stringify(r));
  });

  await sql.end();
});
