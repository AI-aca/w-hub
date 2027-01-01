// 평가에 드는 모의고사(0064 class.term_mock_plan · term_rounds, lib/class_year.ts yearMocks)의 빠른 꼴 서버 시험. 모두 가상 자료.
//   ① 점수 표를 join 하던 앞 꼴과 결과가 줄마다 같다(과정 학생이 본 시험 · 과정 밖 학생만 본 시험 · 빈 점수만 있는 시험 · 아무도 안 본 시험)
//   ② 점수 6만 7천 줄에서 학기 하나를 읽는 시간: 새 꼴이 앞 꼴의 절반보다 빠름(검수가 잰 자료에서는 앞 꼴 1초 · 새 꼴 0.03초). GitHub 의 다른 시험은 자료가 적어 이것을 못 잡는다
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { yearMocks } from "../../supabase/functions/api/lib/class_year.ts";

const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const sql = postgres(Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres", { prepare: false, max: 1, onnotice: () => {} });
const opts = { sanitizeOps: false, sanitizeResources: false };
const EXAMS = 30, KIDS = 80, ITEMS = 28; // 30 × 80 × 28 = 67,200 줄
const FAST = "(select true from assess.item_scores s where s.attempt_id = x.id and s.score is not null limit 1)";
/** 앞 꼴로 되돌림: 응시 줄에 점수 표를 이어(join) 점수가 있는지 봄 */
const slowOf = (q: string) => q.replace(/\s+where x\.assessment_id = /g, " join assess.item_scores s on s.attempt_id = x.id where x.assessment_id = ").replaceAll(FAST, "s.score is not null");
const median = (xs: number[]) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];
async function took(run: () => Promise<unknown>): Promise<number> {
  const ms: number[] = [];
  for (let i = 0; i < 3; i++) { const t = performance.now(); await run(); ms.push(performance.now() - t); }
  return Math.round(median(ms));
}
let c1 = 0, c2 = 0, t1 = 0, t2 = 0, ids: number[] = [];

Deno.test({ name: "준비: 과정 둘 · 시험 34개 · 점수 6만 7천 줄", ...opts, fn: async () => {
  const [ct] = await sql`select id from org.centers where workspace_id = 'weiz' order by id limit 1`;
  const kids = (await sql`insert into people.students (workspace_id, center_id, name) select 'weiz', ${ct.id}, '가상' || g from generate_series(1, ${KIDS}) g returning id`).map((x) => x.id as string);
  [c1, c2] = (await sql`insert into class.courses (workspace_id, name, school_year) values ('weiz', '가상 과정 하나', 2026), ('weiz', '가상 과정 둘', 2026) returning id::int as id`).map((x) => x.id as number);
  [t1, t2] = (await sql`insert into class.terms (course_id, name, starts_on, ends_on) values (${c1}, '1학기', '2026-03-01', '2026-08-31'), (${c2}, '1학기', '2026-03-01', '2026-08-31') returning id::int as id`).map((x) => x.id as number);
  await sql`insert into class.enrollments (course_id, student_id) select ${c1}, unnest(${kids.slice(0, 40)}::uuid[])`;
  await sql`insert into class.enrollments (course_id, student_id) select ${c2}, unnest(${kids.slice(70)}::uuid[])`;
  ids = (await sql`insert into assess.assessments (workspace_id, kind, title, school_year, round, date, in_mock_total)
    select 'weiz', 'mock', '가상 모의 ' || g, 2026, g, date '2026-03-02' + g * 4, true from generate_series(1, ${EXAMS + 4}) g returning id::int as id`).map((x) => x.id as number);
  // 맨 끝 넷: 과정 하나 밖의 학생만 본 시험 · 빈 점수만 있는 시험 · 응시 줄이 없는 시험 · 종합 반영을 끈 시험
  const [out, blank, none, off] = ids.slice(EXAMS);
  await sql`update assess.assessments set in_mock_total = false where id = ${off}`;
  await sql`insert into assess.sections (assessment_id, key, name) select unnest(${ids}::bigint[]), 'math', '수학'`;
  await sql`insert into assess.items (assessment_id, section_id, no, max) select s.assessment_id, s.id, g::text, 4 from assess.sections s, generate_series(1, ${ITEMS}) g where s.assessment_id = any(${ids}::bigint[])`;
  await sql`insert into assess.attempts (assessment_id, kind, student_id) select a, 'mock', k from unnest(${ids.filter((x) => x !== none && x !== out)}::bigint[]) a, unnest(${kids}::uuid[]) k`;
  await sql`insert into assess.attempts (assessment_id, kind, student_id) select ${out}, 'mock', unnest(${kids.slice(50, 60)}::uuid[])`;
  await sql`insert into assess.item_scores (attempt_id, item_id, score) select x.id, i.id, case when x.assessment_id = ${blank} then null else (x.id + i.id) % 5 end
    from assess.attempts x join assess.items i on i.assessment_id = x.assessment_id where x.assessment_id = any(${ids}::bigint[])`;
  await sql`analyze assess.item_scores`; await sql`analyze assess.attempts`; await sql`analyze assess.items`; await sql`analyze class.enrollments`;
  ok((await sql`select count(*)::int as n from assess.item_scores`)[0].n >= EXAMS * KIDS * ITEMS);
} });

Deno.test({ name: "0064 의 두 보기: 앞 꼴과 줄마다 같고, 학기 하나를 읽는 시간이 짧음", ...opts, fn: async () => {
  const def = (await sql`select pg_get_viewdef('class.term_mock_plan'::regclass) as d`)[0].d as string;
  ok(!/JOIN assess\.item_scores/i.test(def), "점수 표를 join 하지 않음");
  const file = [...Deno.readDirSync(new URL("../../supabase/migrations/", import.meta.url))].find((x) => x.name.startsWith("0064"))!.name;
  const text = Deno.readTextFileSync(new URL(`../../supabase/migrations/${file}`, import.meta.url));
  const from = text.indexOf("with cand as"), body = text.slice(from, text.indexOf("create or replace view class.term_rounds", from)); // 머리말(되돌리기)에도 같은 글이 있어 from 뒤에서 찾는다
  eq(body.split(FAST).length, 3, "빠른 꼴이 두 군데");
  const slow = slowOf(body.trim().replace(/;$/, ""));
  eq(slow.split("join assess.item_scores s on").length, 3, "앞 꼴로 되돌림");
  const now = await sql`select * from class.term_mock_plan order by term_id, assessment_id`;
  eq([...now], [...await sql.unsafe(`select * from (${slow}) z order by term_id, assessment_id`)], "앞 꼴과 같은 결과");
  const [out, blank, none, off] = ids.slice(EXAMS), got = (t: number, id: number) => now.find((x) => Number(x.term_id) === t && Number(x.assessment_id) === id)?.taken;
  eq([got(t1, ids[0]), got(t1, out), got(t1, blank), got(t1, none), got(t1, off)], [true, undefined, false, false, undefined], "본 시험 · 과정 밖만 본 시험(없음) · 빈 점수 · 아무도 안 봄 · 반영 끔(없음)");
  eq((await sql`select count(*)::int as n from class.term_rounds where term_id = any(${[t1, t2]}::bigint[])`)[0].n, 2 * EXAMS);
  const ms = await took(() => sql`select * from class.term_rounds where term_id = ${t1}`);
  const old = await took(() => sql.unsafe(`select * from (${slow}) z where term_id = ${t1} and taken`));
  console.log(`  학기 하나의 term_rounds: 앞 꼴 ${old}ms · 새 꼴 ${ms}ms`);
  ok(ms * 2 < old, `앞 꼴 ${old}ms · 새 꼴 ${ms}ms`);
} });

Deno.test({ name: "yearMocks(모의고사 설정 · 시간표): 점수가 있음 · 아직 없음이 직접 센 값과 같고, 읽는 시간이 짧음", ...opts, fn: async () => {
  // deno-lint-ignore no-explicit-any
  const run = (c: number) => yearMocks(sql as any, "weiz", { course_id: c }, 2026, []);
  for (const c of [c1, c2]) {
    const by = new Map((await sql`select x.assessment_id::int as id, count(*)::int as n, count(e.student_id)::int as mine from assess.attempts x join assess.item_scores s on s.attempt_id = x.id and s.score is not null
      left join class.enrollments e on e.course_id = ${c} and e.student_id = x.student_id where x.kind = 'mock' group by 1`).map((x) => [x.id as number, x]));
    eq((await run(c)).filter((x) => ids.includes(x.assessment_id)).map((x) => [x.assessment_id, x.has, x.none]), ids.map((id) => [id, (by.get(id)?.mine ?? 0) > 0, !by.has(id)]));
  }
  const ms = await took(() => run(c1));
  console.log(`  yearMocks ${ms}ms`);
  ok(ms < 300, `${ms}ms`);
} });

Deno.test({ name: "끝: 연결 닫기", ...opts, fn: () => sql.end() });
