// 옮겨 오기 시험: 옛 모의고사 시험·응시·점수 → W-HUB 모의고사(4-D). 로컬 Postgres(db_reset 후, 기본 :5433 — SUPABASE_DB_URL 로 바꿈).
// 옛 자료 모양(mock.exams 한 줄 = 시험, students jsonb 배열, m/s 점수 배열에 빈칸 null)을 가짜 자료로 흉내 낸다(실제 학생 없음).
//   H-1 개인정보: DB 로 보내는 SQL 글자에 이름이 없고(자료는 임시 표 넣기 매개변수로만), 오류에도 값이 없음. WHUB_PG_LOG(서버 로그 파일)를 주면 로그에 이름 0 도 확인
//   미리 보기는 쓰지 않음 · 시험 실행은 되돌림 · 넣기(기본: 명부에 없는 우리 센터 응시자 = 보존용 기록) · 원본 계산과 전수 대조 차이 0 · 다시 돌려 같은 결과 ·
//   옵션(새 학생 학년도별)·확인 결과(번호만)로 나중에 잇기 · M-1 선생님 저장과 겹침 · M-2 같은 이름 다른 센터 막음 · L-3 응시 줄 줄면 막음 · L-5 한 시험 두 줄 막음 ·
//   확인 목록(번호만) · 되돌리기(M-3: 연결 있는 학생은 남김, 지운 시험의 확인 목록만)
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok, rejects } from "node:assert";
import postgres from "postgres";
import { extract, load, type OnQuery, preview, undo } from "../../tools/migrate/run.ts";
import { IN_INSERT } from "../../tools/migrate/lib.ts";
import job from "../../tools/migrate/jobs/mock_exams.ts";
import { compareAll } from "../../tools/migrate/mock_exams_compare.ts";
import { conflictsOf } from "../../tools/migrate/conflict.ts";

const URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
const LOG = Deno.env.get("WHUB_PG_LOG");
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
  ["가람", "송도", "중2"], ["나래", "달빛", "중1"], ["다솜", "청라", "중2"], ["라온", "송도", "초6"], ["마루", "송도", "중2"], // 0~4 우리 센터
  ["가람", "대치", ""], ["바다", "대치", ""], ["사랑1", "부평", ""], ["사랑", "부평", ""], ["아라", "세종", ""], ["자람", "평촌영재", ""], // 5~10 과거 자료용
  ["하람", "청라", ""], ["바름", "송도", "중2"], ["누리", "송도", "중1"], // 11 = 2027학년도만 본 우리 센터 응시자, 12·13 = 뒤 시험용
];
const ROSTER = ["다숨", "바름"]; // 명부에만 있는 이름(한 글자 차이·다른 센터 같은 이름)
const NAMES = [...new Set([...PEOPLE.map((p) => p[0]), ...ROSTER])];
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
  exam(1, 2027, 1, "가상 전국 모의고사", [0, 1, 2, 5, 6, 7, 8, 9, 10, 11]),
  exam(2, 2027, 2, "가상 전국 모의고사", [0, 1, 3, 5, 6, 8, 9, 10]),
  exam(3, 2028, 1, "가상 11.07 모의고사", [0, 1, 2, 3, 4]),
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
  (select count(*) from assess.assessments)::int as exams, (select count(*) from assess.attempts)::int as attempts, (select count(*) from assess.item_scores)::int as scores,
  (select count(*) from assess.attempts where student_id is null)::int as keep`)[0];
const centerId = async (name: string, ws = "weiz") => (await sql`select id from org.centers where workspace_id = ${ws} and name = ${name}`)[0]?.id;
const noOf = (examId: number, k: number) => EXAMS.find((e) => e.id === examId)!.students.findIndex((s) => s.name === PEOPLE[k][0] && s.center === PEOPLE[k][1]) + 1;
const hasName = (t: string) => NAMES.find((n) => t.includes(n));

/** H-1: DB 로 보낸 글자를 모아, 이름은 '임시 표 넣기' 매개변수에만 있는지 본다 */
function recorder() {
  const seen: { q: string; p: unknown[] }[] = [];
  const on: OnQuery = (q, p) => seen.push({ q, p: p ?? [] });
  const check = (what: string) => {
    ok(seen.length > 0, `${what}: 보낸 문장이 기록되지 않음`);
    for (const x of seen) {
      const n = hasName(x.q);
      ok(!n, `${what}: SQL 글자에 이름이 들어감 — ${x.q.slice(0, 80)}`);
      if (x.q !== IN_INSERT) ok(!x.p.some((v) => hasName(JSON.stringify(v) ?? "")), `${what}: 임시 표 넣기 밖의 매개변수에 이름 — ${x.q.slice(0, 80)}`);
    }
    ok(seen.some((x) => x.q === IN_INSERT && hasName(JSON.stringify(x.p))), `${what}: 자료가 매개변수로 가지 않음`);
    seen.length = 0;
  };
  return { on, check };
}

Deno.test("옛 모의고사 시험·응시·점수 옮겨 오기(4-D)", async (t) => {
  await setSource(EXAMS);
  // 지금 명부(실서버와 같은 모양): 가람(소라·중2 → 입학 2025)·나래(달빛(지역), 학교명 있음, 입학 연도 없음) + 명부에만 있는 다숨(다래)·바름(다래)
  for (const [name, center, school, entry] of [["가람", "송도", "소라중", 2025], ["나래", "달빛(지역)", "물결중", null], ["다숨", "청라", "", 2025], ["바름", "청라", "", 2025]] as const) {
    await sql`insert into people.students (workspace_id, name, center_id, school_name, entry_year, created_by) values ('weiz', ${name}, ${await centerId(center)}, ${school}, ${entry}, 'test')`;
  }
  const base = await C();
  const rec = recorder();
  const data = await extract(job, URL);

  await t.step("원본: 시험 4·응시 줄·점수 칸·이름 없는 커트라인 줄 뺌", () => {
    eq([data.check.rows, data.check.takers, data.check.cutoffs, data.check.centers], [4, 25, 8, 7]);
    eq(data.check.scores, EXAMS.flatMap((e) => e.students.flatMap((s) => [...s.m, ...s.s])).filter((v) => v != null).length);
  });

  let plan0: J;
  await t.step("미리 보기(기본 옵션): 쓰지 않음 · 이름이 SQL·결과에 없음 · 명부에 없는 우리 센터 응시자는 보존용 기록", async () => {
    plan0 = await preview(job, URL, data, {}, rec.on) as J;
    rec.check("미리 보기");
    eq(await C(), base, "아무것도 안 바뀜");
    ok(!hasName(JSON.stringify(plan0)), "미리 보기 결과에 이름 없음");
    eq(plan0.exam_actions, { new: 4 });
    eq([plan0.centers.texts, plan0.centers.current, plan0.centers.past_new], [7, 3, 4]);
    eq(plan0.centers.map.find((m: J) => m.text === "달빛").to, "달빛(지역)");
    eq(plan0.centers.map.find((m: J) => m.text === "세종").kind, "past", "옛 '별빛'은 작업공간 A 과거 자료용(작업공간 B 별빛 아님)");
    eq(plan0.takers.by_action, { link: 2, keep_our: 4, keep: 6 });
    eq(plan0.takers.unmatched_our_by_last_year, { 2027: 1, 2028: 3 });
    eq([plan0.takers.new_students, plan0.takers.roster_linked, plan0.takers.roster_same_name_any_center], [0, 2, 2]);
    eq(plan0.warnings, []);
    eq(Object.values(plan0.blockers).every((v) => (Array.isArray(v) ? v.length === 0 : v === 0)), true, JSON.stringify(plan0.blockers));
    const kinds = plan0.review.map((x: J) => x.kind).sort();
    eq(kinds, ["cross_center", "name_digit", "one_char", "two_years", "two_years"], JSON.stringify(plan0.review));
    const oc = plan0.review.find((x: J) => x.kind === "one_char");
    eq(oc.takes[0], { year: 2027, round: 1, no: noOf(1, 2), center: "청라" }, "다솜(옛 NO) ~ 명부 다숨");
    eq(oc.students.length, 1);
  });

  await t.step("시험 실행(되돌림): 대조가 맞고 아무것도 안 바뀜, SQL 글자에 이름 없음", async () => {
    const res = await load(job, URL, data, { apply: false, runBy: "test", onQuery: rec.on });
    rec.check("시험 실행");
    eq(res.target_check, data.check);
    eq(await C(), base);
  });

  let ids: string[] = [];
  await t.step("넣기(기본): 센터·잇기 2·보존용 기록, 원본 계산과 전수 대조 차이 0", async () => {
    const res = await load(job, URL, data, { apply: true, runBy: "test", onQuery: rec.on });
    rec.check("넣기");
    eq((res.report as J).exam_actions, { new: 4 });
    const n = await C();
    eq([n.centers - base.centers, n.students - base.students, n.aliases, n.exams, n.attempts], [4, 0, 2, 4, 25]);
    eq(n.keep, 25 - 7, "잇는 2명(가람 3줄·나래 4줄) 밖은 보존용 기록");
    eq((await sql`select count(*)::int as n from org.centers where workspace_id = 'yonsei'`)[0].n, 1, "작업공간 B 센터는 그대로");
    eq((await sql`select count(*)::int as n from assess.attempts a join org.centers c on c.id = a.center_id where c.kind = 'current' and a.student_id is null`)[0].n, 7, "우리 센터 보존용(기본 옵션): 다솜 2·라온 2·마루 2·하람 1");
    eq((await sql`select title, in_mock_total from assess.assessments where round = 3`)[0], { title: "1학년 11.21 형성평가", in_mock_total: false });
    eq((await sql`select count(*)::int as n from people.student_tracks`)[0].n, 0, "어떤 학생 구분에도 넣지 않음");
    const cmp = await compareAll(sql, data);
    eq([cmp.exams, cmp.takers, cmp.diffs], [4, 25, {}]);
    ids = (await sql`select id, legacy_ref from assess.attempts order by id`).map((x) => `${x.id}:${x.legacy_ref}`);
  });

  await t.step("다시 돌려도 같은 결과(중복 없음, 줄 번호 그대로)", async () => {
    const res = await load(job, URL, data, { apply: true, runBy: "test" });
    eq((res.report as J).exam_actions, { same: 4 });
    eq((await sql`select id, legacy_ref from assess.attempts order by id`).map((x) => `${x.id}:${x.legacy_ref}`), ids);
  });

  await t.step("센터 표기 바꿈(0021): 센터 이름을 새 꼴(괄호 없음)로 바꿔도 같은 센터로 잇고, 다시 돌려도 같은 결과(센터·학생·응시 줄 그대로, 원본 대조 차이 0)", async () => {
    const before = await C();
    await sql`update org.centers set name = '지역달빛' where workspace_id = 'weiz' and name = '달빛(지역)'`;
    eq((await sql`select aliases from org.centers where workspace_id = 'weiz' and name = '지역달빛'`)[0].aliases, ["달빛", "달빛(지역)"], "옛 이름이 목록에 더해짐");
    const p = await preview(job, URL, data, {}) as J;
    eq([p.centers.map.find((m: J) => m.text === "달빛").to, p.centers.map.find((m: J) => m.text === "달빛").kind, p.centers.current, p.centers.past_new], ["지역달빛", "current", 3, 0]);
    eq(p.centers.map.find((m: J) => m.text === "세종").kind, "past", "과거 자료용은 그대로");
    const res = await load(job, URL, data, { apply: true, runBy: "test" });
    eq((res.report as J).exam_actions, { same: 4 });
    eq(await C(), before, "센터·학생·응시 줄이 늘지 않음");
    eq((await sql`select id, legacy_ref from assess.attempts order by id`).map((x) => `${x.id}:${x.legacy_ref}`), ids);
    eq((await compareAll(sql, data)).diffs, {});
    await sql`update org.centers set name = '달빛(지역)' where workspace_id = 'weiz' and name = '지역달빛'`; // 이름 먼저(트리거가 목록에 더함), 목록은 처음대로
    await sql`update org.centers set aliases = '{달빛}' where workspace_id = 'weiz' and name = '달빛(지역)'`;
  });

  await t.step("점수가 하나도 없는 응시 줄이 있어도 전수 대조 차이 0(성적표 평균 인원은 일부러 다름 — 51번 16-4)", async () => {
    const d = structuredClone(data) as J, st = d.rows[0].students[0];
    const [t0] = await sql`select t.id::int as id from assess.attempts t join assess.assessments a on a.id = t.assessment_id where a.legacy_ref = ${d.rows[0].ref} and t.legacy_ref = ${st.key}`;
    const kept = await sql`delete from assess.item_scores where attempt_id = ${t0.id} returning *`;
    ok(kept.length > 0);
    st.m = st.m.map(() => null); st.s = st.s.map(() => null);
    const before = (await compareAll(sql, d)).diffs;
    await sql`insert into assess.item_scores ${sql(kept)}`;
    eq([before, (await compareAll(sql, data)).diffs], [{}, {}]);
  });

  await t.step("옵션: 2028학년도 응시자만 새 학생 → 이미 넣은 보존용 줄을 그 학생에 잇기(칸 기록 link), 2027학년도만 본 사람은 그대로", async () => {
    const p = await preview(job, URL, data, { new_students: [2028] }) as J;
    eq([p.takers.by_action.new, p.takers.by_action.keep_our, p.takers.relink], [3, 1, 6]);
    const res = await load(job, URL, data, { apply: true, runBy: "test", opts: { new_students: [2028] } });
    eq([(res.report as J).students_new, (res.report as J).relinked], [3, 6]);
    eq((await sql`select count(*)::int as n from assess.attempt_log where field = 'link'`)[0].n, 6);
    const st = (await sql`select name, entry_year, (select c.name from org.centers c where c.id = center_id) as center from people.students where created_by = 'migrate:mock'`)
      .map((s) => `${s.name}/${s.center}/${s.entry_year}`).sort();
    eq(st, ["다솜/청라/2025", "라온/송도/2027", "마루/송도/2025"]);
    eq((await compareAll(sql, data)).diffs, {});
    eq(((await load(job, URL, data, { apply: true, runBy: "test", opts: { new_students: [2028] } })).report as J).exam_actions, { same: 4 }, "옮긴 시험은 그대로(이은 것은 W-HUB 수정으로 치지 않음)");
  });

  await t.step("확인 결과(번호만): 2027학년도만 본 응시자를 명부의 다른 학생으로 잇기 · 잘못된 번호는 막음", async () => {
    const [d] = await sql`select id::text from people.students where name = '다숨'`;
    await rejects(load(job, URL, data, { apply: true, runBy: "test", opts: { decide: [{ year: 2027, round: 1, no: 99, to: d.id }] } }), /확인 결과/);
    const res = await load(job, URL, data, { apply: true, runBy: "test", opts: { new_students: [2028], decide: [{ year: 2027, round: 1, no: noOf(1, 11), to: d.id }] } });
    eq((res.report as J).relinked, 1);
    eq((await sql`select count(*)::int as n from assess.attempts where student_id = ${d.id}`)[0].n, 1);
    eq((await compareAll(sql, data)).diffs, {});
  });

  await t.step("H-2: 전환일처럼 같은 옵션·같은 확인 결과로 다시 돌려도 같은 결과(새 학생 하나만), 결정을 바꾸면 응시 줄도 따라 옮김", async () => {
    const no = noOf(1, 11); // 2027학년도만 본 우리 센터 응시자(지금은 명부의 다른 학생에 이어져 있음)
    const opts = (to: string) => ({ new_students: [2028], decide: [{ year: 2027, round: 1, no, to }] });
    const att = async () => (await sql`select t.id, t.student_id::text as sid, t.taker_name from assess.attempts t join assess.assessments a on a.id = t.assessment_id
                                       where a.legacy_ref = 'mock.exams:1' and t.legacy_ref = ${EXAMS[0].students[no - 1].id}`)[0];
    const ids0 = (await sql`select id from assess.attempts order by id`).map((x) => x.id).join();
    // 1) 다른 학생 → 새 학생으로 결정을 바꿈: 새 학생 하나, 응시 줄이 따라감
    const r1 = (await load(job, URL, data, { apply: true, runBy: "test", opts: opts("new") })).report as J;
    eq([r1.students_new, r1.moved], [1, { link: 0, unlink: 0, relink: 1 }]);
    const a1 = await att();
    eq((await sql`select created_by from people.students where id = ${a1.sid}`)[0].created_by, "migrate:mock");
    const n1 = await C();
    // 2) 같은 옵션·같은 결정으로 두 번 더(전환일 다시 복사): 학생·별칭·응시 줄 그대로
    for (let k = 0; k < 2; k++) {
      const p = await preview(job, URL, data, opts("new")) as J;
      eq([p.takers.new_students, p.takers.relink], [0, 0], "다시 돌리면 옮길 것 없음");
      const r = (await load(job, URL, data, { apply: true, runBy: "test", opts: opts("new") })).report as J;
      eq([r.students_new, r.relinked, r.exam_actions], [0, 0, { same: 4 }]);
      eq(await C(), n1);
      eq((await att()).sid, a1.sid);
    }
    eq((await sql`select id from assess.attempts order by id`).map((x) => x.id).join(), ids0, "응시 줄 번호 그대로");
    eq((await compareAll(sql, data)).diffs, {});
    // 3) 결정을 '보존용'으로 바꿈: 응시 줄을 보존용으로 되돌리고 별칭을 지움
    const p3 = await preview(job, URL, data, opts("keep")) as J;
    eq(p3.takers.moves, { link: 0, unlink: 1, change: 0 });
    const r3 = (await load(job, URL, data, { apply: true, runBy: "test", opts: opts("keep") })).report as J;
    eq([r3.moved, r3.migration_students_unused], [{ link: 0, unlink: 1, relink: 0 }, 1]);
    eq([(await att()).sid, (await att()).taker_name !== ""], [null, true]);
    eq(((await load(job, URL, data, { apply: true, runBy: "test", opts: opts("keep") })).report as J).relinked, 0, "다시 돌려도 그대로");
    eq((await compareAll(sql, data)).diffs, {});
    // 4) 결정을 명부 학생으로 바꿈: 보존용 줄을 그 학생에 이음
    const [d] = await sql`select id::text from people.students where name = '다숨'`;
    const r4 = (await load(job, URL, data, { apply: true, runBy: "test", opts: opts(d.id) })).report as J;
    eq(r4.moved, { link: 1, unlink: 0, relink: 0 });
    eq((await att()).sid, d.id);
    eq(((await load(job, URL, data, { apply: true, runBy: "test", opts: opts(d.id) })).report as J).relinked, 0);
    eq((await compareAll(sql, data)).diffs, {});
    eq((await sql`select field, count(*)::int as n from assess.attempt_log where email = 'migrate:mock' group by 1 order by 1`).map((x) => `${x.field}:${x.n}`),
      ["link:8", "relink:1", "unlink:1"], "칸 기록에 잇기·바꾸기·되돌리기가 남음");
  });

  await t.step("L-B: 자료 넣기 한 문장에 시간 상한(기본 9초) — 넘으면 멈추고 아무것도 안 넣음(auto_explain 이 매개변수를 남기지 않게)", async () => {
    const before = await C();
    const seen: string[] = [];
    await rejects(load(job, URL, data, { apply: true, runBy: "test", opts: { pad: "가".repeat(3_000_000) }, insertTimeoutMs: 1, onQuery: (q) => seen.push(q) }), /넘어 멈췄습니다/);
    eq(await C(), before);
    const i = seen.indexOf(IN_INSERT);
    ok(i > 0 && /statement_timeout = 1$/.test(seen[i - 1]), seen.slice(0, i + 1).join(" | "));
    ok(seen.some((q) => q.includes("auto_explain.log_min_duration")), "auto_explain 끄기 시도");
  });

  await t.step("새 사이트에서 채운 시행일(0056): 옛 시행일이 빈칸이면 다시 채워도 남고, 옛 시행일이 있으면 그 날짜로 바뀜", async () => {
    const date = async () => (await sql`select date::text as d from assess.assessments where legacy_ref = 'mock.exams:4'`)[0].d;
    const again = async (list: J[]) => {
      await setSource(list);
      return ((await load(job, URL, await extract(job, URL), { apply: true, runBy: "test", opts: { new_students: [2028] } })).report as J).exam_actions;
    };
    await sql`update assess.assessments set date = '2026-11-21' where legacy_ref = 'mock.exams:4' and date is null`; // 0056 과 같음: ver · 고친 사람은 그대로
    const changed = structuredClone(EXAMS);
    changed[3].config.memo = "옛 사이트에서 바뀜";
    eq(await again(changed), { refresh: 1, same: 3 });
    eq(await date(), "2026-11-21", "빈칸으로 덮지 않음");
    changed[3].config.date = "2026-11-22";
    eq(await again(changed), { refresh: 1, same: 3 });
    eq(await date(), "2026-11-22");
    eq(await again(EXAMS), { refresh: 1, same: 3 });
    await sql`update assess.assessments set date = null where legacy_ref = 'mock.exams:4'`;
  });

  await t.step("M-1: 다시 돌리기와 선생님 저장이 겹쳐도 선생님 점수가 사라지지 않음(시험 줄을 먼저 잠그고 분류)", async () => {
    const changed = structuredClone(EXAMS);
    changed[2].students[1].m[0] = changed[2].students[1].m[0] === 1 ? 2 : 1; // 2028학년도 1차: 옛 사이트에서 한 칸 바뀜 → refresh 대상
    await setSource(changed);
    const d2 = await extract(job, URL);
    eq(((await preview(job, URL, d2, { new_students: [2028] })) as J).exam_actions, { refresh: 1, same: 3 });
    const sql2 = postgres(URL, { prepare: false, max: 1, onnotice: () => {} });
    const [x] = await sql`select a.id as eid, s.attempt_id, s.item_id from assess.assessments a join assess.attempts t on t.assessment_id = a.id
                          join assess.item_scores s on s.attempt_id = t.id where a.legacy_ref = 'mock.exams:3' order by s.attempt_id, s.item_id limit 1`;
    let teacherDone = false;
    const teacher = sql2.begin(async (tx) => { // 서버 mockCell 과 같은 순서: 시험 줄 잠금 → 칸 저장 → 칸 기록 → 변경 표시
      await tx`select id from assess.assessments where id = ${x.eid} for no key update`;
      await tx`update assess.item_scores set score = 0.5, updated_by = 'teacher@test.kr' where attempt_id = ${x.attempt_id} and item_id = ${x.item_id}`;
      await tx`insert into assess.attempt_log (assessment_id, attempt_id, item_id, field, after, email) values (${x.eid}, ${x.attempt_id}, ${x.item_id}, 'score', '0.5', 'teacher@test.kr')`;
      await tx`update assess.assessments set updated_by = 'teacher@test.kr', updated_at = now() where id = ${x.eid}`;
      await new Promise((ok) => setTimeout(ok, 1500));
      teacherDone = true;
    });
    await new Promise((ok) => setTimeout(ok, 300));
    const mig = load(job, URL, d2, { apply: true, runBy: "test", opts: { new_students: [2028] } });
    await teacher;
    const res = await mig;
    ok(teacherDone);
    eq((res.report as J).exam_actions, { kept: 1, same: 3 }, "선생님이 먼저 고친 시험은 덮지 않음");
    eq((await sql`select score::float as s from assess.item_scores where attempt_id = ${x.attempt_id} and item_id = ${x.item_id}`)[0]?.s, 0.5, "선생님 점수 그대로");
    await sql2.end();
    await setSource(EXAMS);
  });

  await t.step("M-2: 같은 이름 명부 학생이 다른 우리 센터에 있으면 새 학생을 만들지 않고 막음 → 확인 결과로 그 학생에 잇기", async () => {
    const extra = [...structuredClone(EXAMS), exam(5, 2028, 2, "가상 11.21 모의고사", [12, 13])];
    await setSource(extra);
    const d3 = await extract(job, URL);
    const p = await preview(job, URL, d3, { new_students: [2028] }) as J;
    eq(p.blockers.ambiguous_takers, 1, "바름(옛 소라) — 명부 바름은 다래");
    eq(p.review.filter((x: J) => x.kind === "ambiguous").map((x: J) => x.takes[0]), [{ year: 2028, round: 2, no: 1, center: "송도" }]);
    ok(p.warnings.length === 1 && p.warnings[0].includes("잇지 못한 우리 센터 응시자 1명"), JSON.stringify(p.warnings));
    const before = await C();
    await rejects(load(job, URL, d3, { apply: true, runBy: "test", opts: { new_students: [2028] } }), (e: Error) => /자동으로 맞출 수 없는/.test(e.message) && !hasName(e.message));
    eq(await C(), before, "아무것도 안 넣음");
    const [b] = await sql`select id::text from people.students where name = '바름'`;
    const res = await load(job, URL, d3, { apply: true, runBy: "test", opts: { new_students: [2028], decide: [{ year: 2028, round: 2, no: 1, to: b.id }] } });
    eq((res.report as J).exam_actions, { new: 1, same: 3, kept: 1 });
    eq((await sql`select count(*)::int as n from assess.attempts where student_id = ${b.id}`)[0].n, 1);
    eq((await sql`select count(*)::int as n from people.students where name = '바름'`)[0].n, 1, "새 학생을 만들지 않음");
  });

  await t.step("L-3: 옛 시험 응시 줄이 줄면(또는 비면) 미리 보기 경고 · 넣기 막음(--allow-shrink 면 됨)", async () => {
    const shrunk = structuredClone(EXAMS);
    shrunk[3].students = shrunk[3].students.slice(0, 1); // 형성평가(W-HUB 에서 안 고친 시험) 2줄 → 1줄
    await setSource(shrunk);
    const d = await extract(job, URL);
    const p = await preview(job, URL, d) as J;
    eq(p.blockers.shrink_exams, [{ year: 2028, round: 3, takers: 1, have: 2 }]);
    ok(p.warnings.some((w: string) => w.includes("2028학년도 3차")));
    await rejects(load(job, URL, d, { apply: true, runBy: "test" }), /줄거나 빈/);
    const res = await load(job, URL, d, { apply: false, runBy: "test", opts: { allow_shrink: true } });
    eq((res.report as J).exam_actions.refresh, 1);
  });

  await t.step("L-5: 한 시험에 같은 학생 두 줄이면 미리 보기에서 세고 넣기를 막음(오류에 이름 없음)", async () => {
    const dup = [...structuredClone(EXAMS), exam(6, 2029, 1, "같은 줄 둘", [6, 6])];
    dup[4].students[1].id = "00000000-0000-4000-8000-000000009991";
    await setSource(dup);
    const d = await extract(job, URL);
    eq(((await preview(job, URL, d)) as J).blockers.same_student_twice, 1);
    await rejects(load(job, URL, d, { apply: true, runBy: "test" }), (e: Error) => /두 줄/.test(e.message) && !hasName(e.message + JSON.stringify(e)));
  });

  await t.step("새 사이트에 따로 만든 같은 시험이 있으면 미리 보기에서 부딪힘으로 세고 넣기는 멈춤(예로 학년도·차수)", async () => {
    const d = await extract(job, URL);
    await sql`update assess.assessments set legacy_ref = null where legacy_ref = 'mock.exams:3'`;
    const c = conflictsOf(await preview(job, URL, d, {}));
    eq([c.n, c.blocked, c.examples], [1, 1, ['{"year":2028,"round":1}']]);
    await rejects(load(job, URL, d, { apply: true, runBy: "test" }), /이미 있어.*1건\(예: 2028학년도 1차\)/);
    await sql`update assess.assessments set legacy_ref = 'mock.exams:3' where workspace_id = 'weiz' and kind = 'mock' and school_year = 2028 and round = 1`;
  });

  await t.step("H-1: DB 오류(제약 위반)가 나도 오류 글자·DETAIL 에 이름이 없음", async () => {
    const extra = [...structuredClone(EXAMS), exam(7, 2029, 2, "제약 시험", [10])];
    await setSource(extra);
    const d = await extract(job, URL);
    const h = (await sql`select md5('자람') as h`)[0].h; // 시험용 제약(DDL)에도 이름을 쓰지 않음
    await sql.unsafe(`alter table assess.attempts add constraint t_h1 check (md5(taker_name) <> '${h}') not valid`);
    try {
      await rejects(load(job, URL, d, { apply: true, runBy: "test", onQuery: rec.on }), (e: J) => {
        const all = `${e.message} ${e.detail ?? ""} ${e.where ?? ""} ${e.hint ?? ""}`;
        return /옮기기 실패\(23514\)/.test(e.message) && !hasName(all) && !/Failing row/.test(all);
      });
    } finally {
      await sql.unsafe("alter table assess.attempts drop constraint t_h1");
    }
    rec.check("오류로 끝난 넣기");
    await setSource(EXAMS);
  });

  await t.step("칸 정리 SQL(supabase/pending/mock_link_drop.sql) 뒤에도 전수 대조와 다시 넣기가 그대로 됨", async () => {
    const before = await compareAll(sql, data);
    await sql.file(new globalThis.URL("../../supabase/pending/mock_link_drop.sql", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
    eq((await sql`select count(*)::int as n from information_schema.columns where table_schema = 'assess' and column_name in ('class_session_id', 'grp')`)[0].n, 0);
    eq(await compareAll(sql, data), before);
    const c0 = await C();
    await load(job, URL, data, { apply: true, runBy: "test", opts: { new_students: [2028], allow_shrink: true } });
    eq(await C(), c0, "다시 넣어도 줄 수 그대로");
  });

  await t.step("되돌리기(M-3): 학생용 링크 등 연결이 있는 학생은 남기고, 지운 시험의 확인 목록만 지움", async () => {
    const [m] = await sql`select id from people.students where name = '마루' and created_by = 'migrate:mock'`;
    await sql`insert into people.student_access (student_id, purpose, token_hash, expires_at) values (${m.id}, 'essay', 'h-test', now() + interval '1 day')`;
    const dry = await undo(job, URL, false) as J;
    eq(dry.exams_removed, 4, "고친 2028학년도 1차만 남김(옮긴 시험 5개 중)");
    const res = await undo(job, URL, true, rec.on) as J;
    eq([res.exams_removed, res.exams_kept_edited], [4, 1]);
    eq((await sql`select count(*)::int as n from people.students where id = ${m.id}`)[0].n, 1, "학생용 링크가 있는 학생은 남음");
    eq((await sql`select count(*)::int as n from people.students where created_by = 'test'`)[0].n, 4, "기존 명부 학생은 그대로");
    const mq = await sql`select payload->'refs' as refs from people.merge_queue where source = 'mock'`;
    ok(mq.length > 0 && mq.every((q) => (q.refs as string[]).includes("mock.exams:3")), "남긴 시험(2028학년도 1차)에 걸린 확인 목록만 남음");
    eq((await sql`select count(*)::int as n from org.centers where workspace_id = 'weiz' and kind = 'past'`)[0].n,
      (await sql`select count(distinct c.id)::int as n from assess.attempts a join org.centers c on c.id = a.center_id where c.kind = 'past'`)[0].n, "쓰는 곳 없는 과거 자료용 센터는 지움");
  });

  if (LOG) {
    await t.step("서버 로그 파일(WHUB_PG_LOG)에 이름이 없음(log_statement=ddl · log_min_error_statement=error)", async () => {
      const text = await Deno.readTextFile(LOG);
      eq(NAMES.filter((n) => text.includes(n)), [], "로그에 이름");
    });
  }

  await sql`drop schema if exists mock cascade`;
  await sql.end();
});
