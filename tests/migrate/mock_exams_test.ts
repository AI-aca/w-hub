// 옮겨 오기 시험: 옛 모의고사 시험·응시·점수 → W-HUB 모의고사(4-D). 로컬 Postgres(db_reset 후, 기본 :5433 — SUPABASE_DB_URL 로 바꿈).
// 옛 자료 모양(mock.exams 한 줄 = 시험, students jsonb 배열, m/s 점수 배열에 빈칸 null)을 가짜 자료로 흉내 낸다(실제 학생 없음).
//   미리 보기는 쓰지 않음 · 시험 실행은 되돌림 · 넣기(센터 39곳 규칙: 우리 센터 잇기·'한강'→'한강(김포)'·과거 자료용 새로·옛 '세종'은 와이즈만 과거 자료용) ·
//   명부 학생 잇기(이름·센터·학년, 학교명 비교 안 함)·새 학생·보존용 기록·확인 목록 · 원본 계산과 전수 대조 차이 0 · 다시 돌려 같은 결과 ·
//   옛 자료가 바뀌면 W-HUB 에서 안 고친 시험만 새로 채움 · 막는 경우(같은 이름 여럿·같은 차수 다른 시험)는 아무것도 안 넣음 · 되돌리기.
import { deepStrictEqual, ok, rejects } from "node:assert";
import postgres from "postgres";
import { extract, load, preview } from "../../tools/migrate/run.ts";
import { undoScript } from "../../tools/migrate/lib.ts";
import job from "../../tools/migrate/jobs/mock_exams.ts";
import { compareAll } from "../../tools/migrate/mock_exams_compare.ts";

const URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
const sql = postgres(URL, { prepare: false, max: 1, onnotice: () => {} });
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
// deno-lint-ignore no-explicit-any
type J = any;

function rng(seed: number) { // mulberry32 — 같은 씨앗 = 같은 가짜 자료
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const r = rng(20261201);
const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)];
const items = (areas: string[], n: number) => Array.from({ length: n }, (_, i) => ({ no: i % 3 ? `${Math.floor(i / 3) + 1}-${i % 3}` : String(i / 3 + 1), area: pick(areas), max: pick([2, 3, 4, 5, 2.5]) }));
const score = (max: number) => { const x = r(); return x < 0.12 ? null : x < 0.2 ? 0 : Math.round(r() * max * 2) / 2; };
/** 응시자: [이름, 센터 글자, 학년] — 같은 (이름,센터)는 시험이 달라도 같은 학생(원본 L1507) */
const PEOPLE: [string, string, string][] = [
  ["가람", "송도", "중2"], ["나래", "한강", "중1"], ["다솜", "청라", "중2"], ["라온", "송도", "초6"], ["마루", "송도", "중2"], // 우리 센터
  ["가람", "대치", ""], ["바다", "대치", ""], ["사랑1", "부평", ""], ["사랑", "부평", ""], ["아라", "세종", ""], ["자람", "평촌영재", ""], // 과거 자료용
];
function exam(id: number, year: number, round: number, title: string, who: number[]) {
  const math = items(["기하", "조합", "대수"], 12), sci = items(["물리", "화학", "생명과학", "지구과학"], 15);
  const students = who.map((k, i) => {
    const [name, center, grade] = PEOPLE[k];
    const only = r();
    return { id: `00000000-0000-4000-8000-${String(id * 1000 + i).padStart(12, "0")}`, name, center, ...(year >= 2028 ? { grade } : {}),
      m: math.map((it) => (only < 0.1 ? null : score(it.max))), s: sci.map((it) => (only > 0.9 ? null : score(it.max))) };
  });
  const config = { title, date: "", memo: "", conv: { math: "1.2", sci: "2/3" }, math: { areas: ["기하", "조합", "대수"], items: math },
    sci: { areas: ["물리", "화학", "생명과학", "지구과학"], items: sci },
    cutoffs: [{ name: "서울, 경기, KSA", math: 58.5, sci: 60.5 }, { name: "광주, 세종", math: 34.8, sci: null }, { name: "", math: 1, sci: 1 }] };
  return { id, year, round, config, students };
}
const EXAMS = [
  exam(1, 2027, 1, "와이즈만 전국 모의고사", [0, 1, 2, 5, 6, 7, 8, 9, 10]),
  exam(2, 2027, 2, "와이즈만 전국 모의고사", [0, 1, 3, 5, 6, 8, 9, 10]),
  exam(3, 2028, 1, "와이즈만 11.07 모의고사", [0, 1, 2, 3, 4]),
  exam(4, 2028, 3, "1학년 11.21 형성평가", [1, 4]),
];

async function setSource(list: J[]) {
  await sql.unsafe(`drop schema if exists mock cascade; create schema mock;
    create table mock.exams (id bigint primary key, year int not null, round int not null, config jsonb not null, students jsonb not null,
      updated_at timestamptz default now(), updated_by text default '', revs jsonb default '{}')`);
  for (const e of list) await sql`insert into mock.exams (id, year, round, config, students) values (${e.id}, ${e.year}, ${e.round}, ${sql.json(e.config)}, ${sql.json(e.students)})`;
}
const C = async () => (await sql`select (select count(*) from org.centers)::int as centers, (select count(*) from people.students)::int as students,
  (select count(*) from people.student_aliases where source = 'mock')::int as aliases, (select count(*) from people.merge_queue)::int as mq,
  (select count(*) from assess.assessments)::int as exams, (select count(*) from assess.attempts)::int as attempts, (select count(*) from assess.item_scores)::int as scores`)[0];
const centerId = async (name: string, ws = "weiz") => (await sql`select id from org.centers where workspace_id = ${ws} and name = ${name}`)[0]?.id;

Deno.test("옛 모의고사 시험·응시·점수 옮겨 오기(4-D)", async (t) => {
  await setSource(EXAMS);
  // 지금 명부(실서버와 같은 모양: 2028win 에서 옮긴 학생, 학교명 있음): 가람(송도·중2 → 입학 2025)·나래(한강(김포), 학교명 있음, 입학 연도 없음)
  await sql`insert into people.students (workspace_id, name, center_id, school_name, entry_year, created_by) values
    ('weiz', '가람', ${await centerId("송도")}, '송도중', 2025, 'test'), ('weiz', '나래', ${await centerId("한강(김포)")}, '김포중', null, 'test')`;
  const base = await C();
  const data = await extract(job, URL);

  await t.step("원본: 시험 4·응시 줄·점수 칸·이름 없는 커트라인 줄 뺌", () => {
    eq(data.check.rows, 4);
    eq(data.check.takers, 24);
    eq(data.check.cutoffs, 8, "이름 없는 커트라인 줄은 버림(원본 서버 L78)");
    eq(data.check.centers, 7);
    eq(data.check.scores, EXAMS.flatMap((e) => e.students.flatMap((s) => [...s.m, ...s.s])).filter((v) => v != null).length);
  });

  await t.step("미리 보기: 쓰지 않고 개수·센터 잇기·잇기 방법을 냄", async () => {
    const p = await preview(job, URL, data) as J;
    eq(await C(), base, "아무것도 안 바뀜");
    eq(p.exam_actions, { new: 4 });
    eq([p.centers.texts, p.centers.current, p.centers.past_new], [7, 3, 4]);
    eq(p.centers.map.find((m: J) => m.text === "한강").to, "한강(김포)");
    eq(p.centers.map.find((m: J) => m.text === "세종").kind, "past", "옛 '세종'은 와이즈만 과거 자료용(연세국제 세종 아님)");
    eq(p.takers.by_action, { link: 2, new: 3, keep: 6 });
    eq([p.takers.our_keys, p.takers.keep_keys, p.takers.new_students, p.takers.roster_linked], [5, 6, 3, 2]);
    eq(p.takers.digit_keys, { our: 0, keep: 1 });
    eq(p.takers.same_name_other_center, { our: 1, keep: 1 });
    eq(p.blockers, { conflict_exams: [], ambiguous_takers: 0, ambiguous_centers: 0 });
    ok(!JSON.stringify(p).includes("가람"), "미리 보기에 이름이 나오지 않음");
  });

  await t.step("시험 실행(되돌림): 대조가 맞고 아무것도 안 바뀜", async () => {
    const res = await load(job, URL, data, { apply: false, runBy: "test" });
    eq(res.target_check, data.check);
    eq(await C(), base);
  });

  let ids: J[] = [];
  await t.step("넣기: 센터·명부 학생·보존용 기록·점수, 원본 계산과 전수 대조 차이 0", async () => {
    const res = await load(job, URL, data, { apply: true, runBy: "test" });
    eq((res.report as J).exam_actions, { new: 4 });
    const n = await C();
    eq([n.centers - base.centers, n.students - base.students, n.aliases, n.exams, n.attempts], [4, 3, 5, 4, 24]);
    eq(n.scores, data.check.scores);
    eq((await sql`select count(*)::int as n from org.centers where workspace_id = 'yonsei'`)[0].n, 1, "연세국제 센터는 그대로");
    eq((await sql`select kind from org.centers where workspace_id = 'weiz' and name = '세종'`)[0].kind, "past");
    const st = await sql`select name, entry_year, school_name, created_by, (select c.name from org.centers c where c.id = center_id) as center from people.students where workspace_id = 'weiz'`;
    eq(st.map((s) => `${s.name}/${s.center}/${s.entry_year}/${s.created_by}`).sort(),
      ["가람/송도/2025/test", "나래/한강(김포)/null/test", "다솜/청라/2025/migrate:mock", "라온/송도/2027/migrate:mock", "마루/송도/2025/migrate:mock"]);
    const keep = await sql`select count(*)::int as n from assess.attempts where student_id is null`;
    eq(keep[0].n, 11, "과거 자료용 센터 줄 = 보존용 기록");
    eq((await sql`select count(*)::int as n from assess.attempts a join org.centers c on c.id = a.center_id where c.kind = 'current' and a.student_id is null`)[0].n, 0);
    eq((await sql`select title, in_mock_total from assess.assessments where round = 3`)[0], { title: "1학년 11.21 형성평가", in_mock_total: false });
    eq((await sql`select count(*)::int as n from assess.assessments where in_mock_total`)[0].n, 3);
    eq((await sql`select reason from people.merge_queue`).map((x) => (x.reason.startsWith("같은 이름") ? "같은 이름" : x.reason.startsWith("이름 끝 숫자") ? "끝 숫자" : "?")).sort(), ["같은 이름", "같은 이름", "끝 숫자"]); // DB 정렬 규칙(collation)에 기대지 않게 JS 에서 정렬
    eq((await sql`select count(*)::int as n from people.student_tracks`)[0].n, 0, "어떤 학생 구분에도 넣지 않음");
    const cmp = await compareAll(sql, data);
    eq([cmp.exams, cmp.takers, cmp.diffs], [4, 24, {}]);
    ok(cmp.values > 1000, `대조 값 ${cmp.values}개`);
    ids = (await sql`select id, legacy_ref from assess.attempts order by id`).map((x) => `${x.id}:${x.legacy_ref}`);
  });

  await t.step("대조가 차이를 잡는지: 점수 한 칸을 바꾸면 차이가 나옴(되돌림)", async () => {
    const [x] = await sql`select attempt_id, item_id, score from assess.item_scores where score > 0 order by attempt_id, item_id limit 1`;
    await sql`update assess.item_scores set score = score - 0.5 where attempt_id = ${x.attempt_id} and item_id = ${x.item_id}`;
    const cmp = await compareAll(sql, data);
    ok(cmp.diffs["점수 배열 지문"] === 1 && cmp.diffs["총점"] === 1, JSON.stringify(cmp.diffs));
    ok(!PEOPLE.some(([name]) => JSON.stringify(cmp).includes(name)), "차이 예에 이름이 없음");
    await sql`update assess.item_scores set score = ${x.score} where attempt_id = ${x.attempt_id} and item_id = ${x.item_id}`;
  });

  await t.step("다시 돌려도 같은 결과(중복 없음, 줄 번호 그대로)", async () => {
    const res = await load(job, URL, data, { apply: true, runBy: "test" });
    eq((res.report as J).exam_actions, { same: 4 });
    eq((res.report as J).takers_by_action, { alias: 5, keep: 6 });
    eq((await sql`select id, legacy_ref from assess.attempts order by id`).map((x) => `${x.id}:${x.legacy_ref}`), ids);
  });

  await t.step("옛 자료가 바뀌면: W-HUB 에서 안 고친 시험은 새로 채우고, 고친 시험은 덮지 않음", async () => {
    const changed = structuredClone(EXAMS);
    changed[0].students[0].m[0] = changed[0].students[0].m[0] === 1 ? 2 : 1; // 1차 시험 점수 한 칸
    changed[1].students[0].m[0] = changed[1].students[0].m[0] === 1 ? 2 : 1; // 2차 시험도 바뀌었지만
    await sql`update assess.assessments set updated_by = 'teacher@test.kr', updated_at = now() where legacy_ref = 'mock.exams:2'`; // 2차는 W-HUB 에서 누가 입력함
    await setSource(changed);
    const d2 = await extract(job, URL);
    const p = await preview(job, URL, d2) as J;
    eq(p.exam_actions, { refresh: 1, kept: 1, same: 2 });
    const res = await load(job, URL, d2, { apply: true, runBy: "test" });
    eq((res.report as J).exam_actions, { refresh: 1, kept: 1, same: 2 });
    const cmp = await compareAll(sql, d2);
    ok(cmp.examples.length > 0 && cmp.examples.every((e) => e.startsWith("2027학년도 2차")), "1차는 새 자료와 같고, 2차는 W-HUB 것 그대로(옛 자료와 다름)");
    await setSource(EXAMS);
    eq(((await load(job, URL, await extract(job, URL), { apply: true, runBy: "test" })).report as J).exam_actions, { refresh: 1, kept: 1, same: 2 }, "되돌린 옛 자료로 1차를 다시 채움");
  });

  await t.step("막는 경우: 같은 이름·같은 센터 명부 학생이 둘이면(새 응시자) 아무것도 안 넣음", async () => {
    const before = await C();
    const extra = structuredClone(EXAMS);
    extra.push(exam(5, 2028, 2, "와이즈만 11.21 모의고사", [0]));
    extra[4].students.push({ ...extra[4].students[0], id: "00000000-0000-4000-8000-000000009999", name: "하늘" });
    await setSource(extra);
    await sql`insert into people.students (workspace_id, name, center_id, school_name, created_by) values
      ('weiz', '하늘', ${await centerId("송도")}, '가중', 'test'), ('weiz', '하늘', ${await centerId("송도")}, '나중', 'test')`;
    const d3 = await extract(job, URL);
    const p = await preview(job, URL, d3) as J;
    eq(p.blockers.ambiguous_takers, 1);
    eq(p.takers.ambiguous_no.length, 1, "번호만(이름 없음)");
    await rejects(load(job, URL, d3, { apply: true, runBy: "test" }), /자동으로 맞출 수 없는 응시자/);
    eq(await C(), { ...before, students: before.students + 2 });
    // 원장님 확인 뒤: 별칭으로 정하면 그 학생으로 들어감
    const [h] = await sql`select id from people.students where name = '하늘' and school_name = '가중'`;
    await sql`insert into people.student_aliases (student_id, source, source_key) values (${h.id}, 'mock', '하늘⏐송도')`;
    const res = await load(job, URL, d3, { apply: true, runBy: "test" });
    eq((res.report as J).exam_actions, { new: 1, same: 3, kept: 1 });
    eq((await sql`select count(*)::int as n from assess.attempts where student_id = ${h.id}`)[0].n, 1);
  });

  await t.step("막는 경우: 같은 학년도·차수 시험이 W-HUB 에 따로 있으면(옛 자료가 아닌 시험) 아무것도 안 넣음", async () => {
    await sql`insert into assess.assessments (workspace_id, kind, school_year, round, title) values ('weiz', 'mock', 2029, 1, 'W-HUB 에서 만든 시험')`;
    const extra = structuredClone(EXAMS);
    extra.push(exam(6, 2029, 1, "같은 차수", [0]));
    await setSource(extra);
    const before = await C();
    const d4 = await extract(job, URL);
    eq(((await preview(job, URL, d4)) as J).blockers.conflict_exams, [{ year: 2029, round: 1 }]);
    await rejects(load(job, URL, d4, { apply: true, runBy: "test" }), /이미 있어/);
    eq(await C(), before);
    await sql`delete from assess.assessments where legacy_ref is null and school_year = 2029`;
  });

  await t.step("되돌리기: 시험 실행은 안 바꿈, 실제 되돌리기는 옮기기가 넣은 것만 지움(W-HUB 에서 고친 시험·기존 명부 학생은 남김)", async () => {
    const before = await C();
    const dry = (await sql.unsafe(undoScript(job, { apply: false })).simple()) as unknown as J[];
    eq(await C(), before);
    ok(dry.some((x) => Array.isArray(x) && x[0]?.undo));
    const res = ((await sql.unsafe(undoScript(job, { apply: true })).simple()) as unknown as J[]).filter((x) => Array.isArray(x) && x[0]?.undo).pop()[0].undo;
    eq([res.exams_removed, res.exams_kept_edited], [4, 1], "고친 2차 시험만 남음");
    const n = await C();
    eq(n.exams, 1);
    eq((await sql`select count(*)::int as n from people.students where created_by = 'test'`)[0].n, 4, "기존 명부 학생은 그대로");
    ok(n.aliases <= 3, "남은 별칭은 남긴 시험의 학생 것뿐");
    eq((await sql`select count(*)::int as n from org.centers where workspace_id = 'weiz' and kind = 'past'`)[0].n,
      (await sql`select count(distinct c.id)::int as n from assess.attempts a join org.centers c on c.id = a.center_id where c.kind = 'past'`)[0].n, "쓰는 곳 없는 과거 자료용 센터는 지움");
  });

  await sql`drop schema if exists mock cascade`;
  await sql.end();
});
