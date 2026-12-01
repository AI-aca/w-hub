// 옮겨 오기 시험: 접속 주소 없이 supabase CLI 를 빌리는 길(tools/migrate/conn.ts). 가짜 CLI(fake_supabase_cli.mjs)로 로컬 DB 에서 처음부터 끝까지.
//   원본 = CLI 읽기 전용 질의(파일에는 자료 없는 SQL 만, 끝나면 지움) · 대상 = 임시 로그인 역할(cli_login_postgres)로 접속 → set local role postgres ·
//   명령 줄(run.ts plan·run·run --apply·undo, mock_exams_compare.ts)이 비밀번호·이름을 출력하지 않음 · 대조 차이 0 · 되돌리면 처음 상태.
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { extract, load, resolveTarget } from "../../tools/migrate/run.ts";
import job from "../../tools/migrate/jobs/mock_exams.ts";

const URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
const u = new globalThis.URL(URL);
const sql = postgres(URL, { prepare: false, max: 1, onnotice: () => {} });
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
// deno-lint-ignore no-explicit-any
type J = any;
const REF = "abcdefghijklmnopqrst";
const PASS = "pw-" + crypto.randomUUID();
const ROOT = new globalThis.URL("../../", import.meta.url);
const LOG = await Deno.makeTempFile({ prefix: "fake-cli-" });
const env = {
  WHUB_SUPABASE_CLI: new globalThis.URL("fake_supabase_cli.mjs", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"),
  FAKE_SRC_URL: URL, FAKE_PG_HOST: u.hostname, FAKE_PG_PORT: u.port || "5432", FAKE_PG_USER: "cli_login_postgres", FAKE_PG_PASSWORD: PASS, FAKE_CLI_LOG: LOG,
};
for (const [k, v] of Object.entries(env)) Deno.env.set(k, v);
const NAMES = ["가온", "나린", "다올", "보람", "새봄"];
const exam = (id: number, year: number, round: number, who: [string, string, string][]) => ({
  id, year, round, students: who.map(([name, center, grade], i) => ({ id: `00000000-0000-4000-8000-${String(id * 100 + i).padStart(12, "0")}`, name, center, grade,
    m: [i % 3, null, 2], s: [1.5, i % 2] })),
  config: { title: "와이즈만 전국 모의고사", date: "", memo: "", conv: { math: "1.2", sci: "2/3" },
    math: { areas: ["기하", "조합", "대수"], items: [{ no: "1", area: "기하", max: 3 }, { no: "2", area: "조합", max: 3 }, { no: "3", area: "대수", max: 3 }] },
    sci: { areas: ["물리", "화학"], items: [{ no: "1", area: "물리", max: 2 }, { no: "2", area: "화학", max: 2 }] }, cutoffs: [{ name: "서울", math: 3, sci: 2 }] },
});
const C = async () => (await sql`select (select count(*) from org.centers)::int as centers, (select count(*) from people.students)::int as students,
  (select count(*) from assess.assessments)::int as exams, (select count(*) from assess.attempts)::int as attempts`)[0];
/** run.ts·대조 도구를 명령 줄로(총괄이 칠 명령과 같게). 출력 전체를 돌려준다. */
async function cmd(file: string, args: string[]) {
  const r = await new Deno.Command(Deno.execPath(), { args: ["run", "-A", "--config", "tools/migrate/deno.json", file, ...args], cwd: ROOT, stdout: "piped", stderr: "piped" }).output();
  const out = new TextDecoder().decode(r.stdout) + new TextDecoder().decode(r.stderr);
  ok(!out.includes(PASS), "출력에 비밀번호");
  ok(!NAMES.some((n) => out.includes(n)), "출력에 이름");
  return { code: r.code, out };
}
const jsonAfter = (out: string, mark: string) => JSON.parse(out.slice(out.indexOf("{", out.indexOf(mark))));

Deno.test("접속 주소 없이 supabase CLI 로: 미리 보기 → 시험 실행 → 넣기 → 대조 → 되돌리기", async (t) => {
  await sql.unsafe(`drop role if exists cli_login_postgres`).catch(() => {});
  await sql.unsafe(`create role cli_login_postgres login password '${PASS}' valid until '${new Date(Date.now() + 10 * 60_000).toISOString()}'; grant postgres to cli_login_postgres;`);
  await sql.unsafe(`drop schema if exists mock cascade; create schema mock;
    create table mock.exams (id bigint primary key, year int not null, round int not null, config jsonb not null, students jsonb not null)`);
  for (const e of [exam(1, 2027, 1, [["가온", "송도", ""], ["나린", "대치", ""], ["다올", "청라", ""]]), exam(2, 2028, 1, [["가온", "송도", "중2"], ["보람", "한강", "중1"], ["새봄", "송도", "초6"]])]) {
    await sql`insert into mock.exams values (${e.id}, ${e.year}, ${e.round}, ${sql.json(e.config)}, ${sql.json(e.students)})`;
  }
  await sql`insert into people.students (workspace_id, name, center_id, entry_year, created_by) values ('weiz', '가온', (select id from org.centers where name = '송도'), 2025, 'test')`;
  const base = await C();
  const tmp0 = [...Deno.readDirSync(Deno.env.get("TEMP") ?? Deno.env.get("TMPDIR") ?? "/tmp")].filter((x) => x.name.startsWith("whub-sql-")).length;

  await t.step("원본: CLI 읽기 전용 질의 = 직접 읽기와 같음, SQL 파일은 지움", async () => {
    eq(await extract(job, `cli:${REF}`), await extract(job, URL));
    eq([...Deno.readDirSync(Deno.env.get("TEMP") ?? Deno.env.get("TMPDIR") ?? "/tmp")].filter((x) => x.name.startsWith("whub-sql-")).length, tmp0);
    ok(Deno.readTextFileSync(LOG).includes(`db query --read-only --remote=${REF} -o json -f `));
  });

  await t.step("대상: 임시 로그인 역할로 접속, 트랜잭션마다 postgres 역할로", async () => {
    const tg = await resolveTarget(`cli:${REF}`);
    ok(typeof tg !== "string" && tg.user === "cli_login_postgres" && tg.password === PASS);
    const seen: string[] = [];
    await load(job, tg, await extract(job, URL), { apply: false, runBy: "test", opts: { new_students: [2028, 2027] }, onQuery: (q) => seen.push(q) });
    const r0 = seen.indexOf("set local role postgres"), d0 = seen.findIndex((q) => q.startsWith("create temp table _in"));
    ok(r0 >= 0 && r0 < d0, "자료를 넣기 전에 postgres 역할로");
    ok(!seen.some((q) => q.includes(PASS)));
    eq(await C(), base);
  });

  await t.step("명령 줄: 미리 보기(쓰지 않음) → 시험 실행(되돌림) → 넣기 → 대조 차이 0", async () => {
    const common = [`--source=cli:${REF}`, `--target=cli:${REF}`, "--new-students=2028,2027"];
    const p = await cmd("tools/migrate/run.ts", ["plan", "mock_exams", ...common]);
    eq(p.code, 0, p.out);
    const plan = jsonAfter(p.out, "미리 보기");
    eq([plan.exam_actions, plan.takers.new_students, plan.takers.roster_linked], [{ new: 2 }, 3, 1]);
    eq(await C(), base);
    const d = await cmd("tools/migrate/run.ts", ["run", "mock_exams", ...common]);
    eq(d.code, 0, d.out);
    ok(d.out.includes("시험 실행(되돌림) 완료"));
    eq(await C(), base);
    const a = await cmd("tools/migrate/run.ts", ["run", "mock_exams", "--apply", ...common]);
    eq(a.code, 0, a.out);
    const n = await C();
    eq([n.exams, n.attempts, n.students - base.students], [2, 6, 3]);
    const c = await cmd("tools/migrate/mock_exams_compare.ts", [`--source=cli:${REF}`, `--target=cli:${REF}`]);
    eq(c.code, 0, c.out);
    eq(jsonAfter(c.out, "").diffs, {});
    eq((await sql`select run_by from core.migration_runs order by id desc limit 1`)[0].run_by, "run.ts");
  });

  await t.step("명령 줄: 되돌리기 시험 실행 → 실제 되돌리기 → 처음 상태", async () => {
    const d = await cmd("tools/migrate/run.ts", ["undo", "mock_exams", `--target=cli:${REF}`]);
    eq(d.code, 0, d.out);
    ok((await C()).exams === 2);
    const a = await cmd("tools/migrate/run.ts", ["undo", "mock_exams", "--apply", `--target=cli:${REF}`]);
    eq(a.code, 0, a.out);
    eq(await C(), base);
  });

  await t.step("CLI 가 실패하면 비밀번호 없이 알림", async () => {
    Deno.env.set("FAKE_PG_PASSWORD", "");
    await resolveTarget(`cli:${REF}`).then(() => ok(false), (e: Error) => ok(/임시 로그인 역할을 받지 못했습니다/.test(e.message)));
    Deno.env.set("FAKE_PG_PASSWORD", PASS);
  });

  await sql.unsafe("drop schema if exists mock cascade; drop role if exists cli_login_postgres;");
  await Deno.remove(LOG).catch(() => {});
  await sql.end();
});
