// 옮겨 오기 시험: 접속 주소 없이 supabase CLI 를 빌리는 길(tools/migrate/conn.ts). 가짜 CLI(fake_supabase_cli.mjs)로 로컬 DB 에서 처음부터 끝까지.
//   원본 = CLI 읽기 전용 질의(파일에는 자료 없는 SQL 만, 끝나면 지움) · 대상 = 임시 로그인 역할(cli_login_postgres)로 접속 → set local role postgres ·
//   명령 줄(run.ts plan·run·run --apply·undo, mock_exams_compare.ts)이 비밀번호·이름을 출력하지 않음 · 대조 차이 0 · 되돌리면 처음 상태.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { assertLiveOk, extract, load, resolveTarget } from "../../tools/migrate/run.ts";
import { mask } from "../../tools/migrate/conn.ts";
import job from "../../tools/migrate/jobs/mock_exams.ts";
import classImportJob from "../../tools/migrate/jobs/class_import.ts";
import dailyJob from "../../tools/migrate/jobs/daily.ts";
import { JOBS } from "../../tools/migrate/jobs/index.ts";
import promptsJob from "../../tools/migrate/jobs/ysie_prompts.ts";

const URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
const u = new globalThis.URL(URL);
const sql = postgres(URL, { prepare: false, max: 1, onnotice: () => {} });
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
// deno-lint-ignore no-explicit-any
type J = any;
const REF = "abcdefghijklmnopqrst"; // 시험용 W-HUB(가짜 CLI 에서만 허용)
const SRC = "srcsrcsrcsrcsrcsrcsr"; // 시험용 옛 DB
const PASS = "pw-" + crypto.randomUUID();
const ROOT = new globalThis.URL("../../", import.meta.url);
const LOG = await Deno.makeTempFile({ prefix: "whub-fake-cli-" });
const env = {
  WHUB_SUPABASE_CLI: new globalThis.URL("fake_supabase_cli.mjs", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"),
  FAKE_SRC_URL: URL, FAKE_PG_HOST: u.hostname, FAKE_PG_PORT: u.port || "5432", FAKE_PG_DB: u.pathname.slice(1), FAKE_PG_USER: "cli_login_postgres", FAKE_PG_PASSWORD: PASS, FAKE_CLI_LOG: LOG, WHUB_TEST_TARGET_REF: REF,
};
for (const [k, v] of Object.entries(env)) Deno.env.set(k, v);
const NAMES = ["가온", "나린", "다올", "보람", "새봄"];
const exam = (id: number, year: number, round: number, who: [string, string, string][]) => ({
  id, year, round, students: who.map(([name, center, grade], i) => ({ id: `00000000-0000-4000-8000-${String(id * 100 + i).padStart(12, "0")}`, name, center, grade,
    m: [i % 3, null, 2], s: [1.5, i % 2] })),
  config: { title: "가상 전국 모의고사", date: "", memo: "", conv: { math: "1.2", sci: "2/3" },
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
/** 실서버로 보이는 곳(cli:)에 넣기·되돌리기를 할 때 꼭 있어야 하는 두 가지(배포 도구와 같은 이름) */
const OK = [`--confirm-prod=${REF}`, "--approval=시험-승인"];
const jsonAfter = (out: string, mark: string) => JSON.parse(out.slice(out.indexOf("{", out.indexOf(mark))));

Deno.test("접속 주소 없이 supabase CLI 로: 미리 보기 → 시험 실행 → 넣기 → 대조 → 되돌리기", async (t) => {
  await sql.unsafe(`drop role if exists cli_login_postgres`).catch(() => {});
  await sql.unsafe(`create role cli_login_postgres login password '${PASS}' valid until '${new Date(Date.now() + 10 * 60_000).toISOString()}'; grant postgres to cli_login_postgres;`);
  await sql.unsafe(`drop schema if exists mock cascade; create schema mock;
    create table mock.exams (id bigint primary key, year int not null, round int not null, config jsonb not null, students jsonb not null)`);
  for (const e of [exam(1, 2027, 1, [["가온", "송도", ""], ["나린", "대치", ""], ["다올", "청라", ""]]), exam(2, 2028, 1, [["가온", "송도", "중2"], ["보람", "달빛", "중1"], ["새봄", "송도", "초6"]])]) {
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
    const common = [`--source=cli:${SRC}`, `--target=cli:${REF}`, "--new-students=2028,2027"];
    const p = await cmd("tools/migrate/run.ts", ["plan", "mock_exams", ...common]);
    eq(p.code, 0, p.out);
    const plan = jsonAfter(p.out, "미리 보기");
    eq([plan.exam_actions, plan.takers.new_students, plan.takers.roster_linked], [{ new: 2 }, 3, 1]);
    eq(await C(), base);
    const d = await cmd("tools/migrate/run.ts", ["run", "mock_exams", ...common]);
    eq(d.code, 0, d.out);
    ok(d.out.includes("시험 실행(되돌림) 완료"));
    eq(await C(), base);
    // --apply 만으로는 안 들어감: 확인 글자·승인 글이 하나라도 없거나 틀리면 CLI 를 부르기 전에 멈춤(항목: 모의고사 실서버 막기)
    const calls = () => Deno.readTextFileSync(LOG).split("\n").filter(Boolean).length, c0 = calls();
    for (const [more, why] of [
      [[], /--confirm-prod 가 없습니다/], [[OK[1]], /--confirm-prod 가 없습니다/], [["--live-ok=아무거나"], /--confirm-prod 가 없습니다/],
      [["--confirm-prod=bwohwhsrwasaykydjhkh", OK[1]], /값이 넣는 곳과 다릅니다/], [["--confirm-prod=", OK[1]], /값이 넣는 곳과 다릅니다/],
      [[OK[0]], /승인 근거\)이 비었습니다/], [[OK[0], "--approval=  "], /승인 근거\)이 비었습니다/], [[OK[0], "--approval=<승인 근거>"], /승인 근거\)이 비었습니다/],
      [[OK[0], `--approval=${"가".repeat(201)}`], /200자까지/],
    ] as [string[], RegExp][]) {
      for (const args of [["run", "mock_exams", "--apply", ...common, ...more], ["undo", "mock_exams", "--apply", `--target=cli:${REF}`, ...more], ["undo-sql", "mock_exams", "--apply", ...more.map((x) => x.replace(REF, "bwohwhsrwasaykydjhkh"))]]) {
        if (args[0] === "undo-sql" && /다릅니다/.test(why.source) && more[0] !== "--confirm-prod=") continue; // 찍기만 하는 명령은 W-HUB ref 와 견줌
        const no = await cmd("tools/migrate/run.ts", args);
        ok(no.code !== 0 && why.test(no.out) && /아무것도 하지 않았습니다/.test(no.out), `${args.join(" ")}: ${no.out}`);
      }
    }
    eq(calls(), c0, "멈춘 동안 CLI 를 한 번도 부르지 않음");
    eq(await C(), base);
    const a = await cmd("tools/migrate/run.ts", ["run", "mock_exams", "--apply", ...common, ...OK]);
    eq(a.code, 0, a.out);
    const n = await C();
    eq([n.exams, n.attempts, n.students - base.students], [2, 6, 3]);
    const c = await cmd("tools/migrate/mock_exams_compare.ts", [`--source=cli:${SRC}`, `--target=cli:${REF}`]);
    eq(c.code, 0, c.out);
    eq(jsonAfter(c.out, "").diffs, {});
    const [log] = await sql`select run_by, detail->>'approval' as approval from core.migration_runs order by id desc limit 1`;
    eq([log.run_by, log.approval], ["run.ts", "시험-승인"], "승인 근거가 실행 기록에 남음");
  });

  await t.step("명령 줄: 되돌리기 시험 실행 → 실제 되돌리기 → 처음 상태", async () => {
    const d = await cmd("tools/migrate/run.ts", ["undo", "mock_exams", `--target=cli:${REF}`]);
    eq(d.code, 0, d.out);
    ok((await C()).exams === 2);
    const a = await cmd("tools/migrate/run.ts", ["undo", "mock_exams", "--apply", `--target=cli:${REF}`, ...OK]);
    eq(a.code, 0, a.out);
    eq(await C(), base);
  });

  await t.step("M-2: 옛 DB·같은 곳·모르는 ref 를 넣는 곳(target)으로 주면 CLI 를 부르기 전에 거절(임시 역할을 만들지 않음)", async () => {
    const lines = () => Deno.readTextFileSync(LOG).split("\n").filter(Boolean).length;
    const n0 = lines(), b0 = await C();
    for (const [args, why] of [
      [["plan", "mock_exams", `--source=cli:${SRC}`, "--target=cli:xphtctpbysbbdyjaxidh"], /기존 운영 사이트 DB/],
      [["run", "mock_exams", "--apply", `--source=cli:${SRC}`, "--target=cli:seuovjrvfcwvzphvvfga"], /기존 운영 사이트 DB/],
      [["undo", "mock_exams", "--apply", "--target=cli:xphtctpbysbbdyjaxidh"], /기존 운영 사이트 DB/],
      [["plan", "mock_exams", `--source=cli:${REF}`, `--target=cli:${REF}`], /원본\(source\)과 넣는 곳\(target\)이 같습니다/],
      [["plan", "mock_exams", "--source=cli:xphtctpbysbbdyjaxidh", "--target=cli:zzzzzzzzzzzzzzzzzzzz"], /W-HUB\(bwohwhsrwasaykydjhkh\)만/],
    ] as [string[], RegExp][]) {
      const r = await cmd("tools/migrate/run.ts", args);
      ok(r.code !== 0 && why.test(r.out), r.out);
    }
    eq(lines(), n0, "가짜 CLI 를 한 번도 부르지 않음(임시 역할·원본 읽기 없음)");
    const c = await cmd("tools/migrate/mock_exams_compare.ts", ["--source=cli:xphtctpbysbbdyjaxidh", "--target=cli:xphtctpbysbbdyjaxidh"]);
    ok(c.code !== 0 && /같습니다|기존 운영 사이트 DB/.test(c.out), c.out);
    eq(lines(), n0);
    eq(await C(), b0);
  });

  await t.step("M-2: 접속한 DB 가 W-HUB 가 아니면(주소 방식) 넣기 전에 멈춤", async () => {
    await sql.unsafe("drop database if exists whub_not_whub").catch(() => {});
    await sql.unsafe("create database whub_not_whub");
    try {
      const other = new globalThis.URL(URL); other.pathname = "/whub_not_whub";
      const r = await new Deno.Command(Deno.execPath(), { args: ["run", "-A", "--config", "tools/migrate/deno.json", "tools/migrate/run.ts", "run", "mock_exams", "--apply", `--source=${URL}`],
        cwd: ROOT, stdout: "piped", stderr: "piped", env: { TARGET_DB_URL: other.toString() } }).output();
      const out = new TextDecoder().decode(r.stdout) + new TextDecoder().decode(r.stderr);
      ok(r.code !== 0 && /W-HUB 가 아닙니다/.test(out), out);
      const o = postgres(other.toString(), { prepare: false, max: 1, onnotice: () => {} });
      eq((await o`select count(*)::int as n from pg_tables where schemaname not in ('pg_catalog', 'information_schema')`)[0].n, 0, "다른 DB 에 아무것도 안 만듦");
      await o.end();
    } finally {
      await sql.unsafe("drop database if exists whub_not_whub");
    }
  });

  await t.step("M-1: CLI 가 실패하며 접속 주소·비밀번호를 표준 오류에 내도 메시지·화면에 비밀번호가 없음", async () => {
    Deno.env.set("FAKE_FAIL_LEAK", "1");
    try {
      const e = await resolveTarget(`cli:${REF}`).then(() => null, (x: Error) => x);
      ok(e && /임시 로그인 역할을 받지 못했습니다/.test(e.message), String(e));
      ok(!e!.message.includes(PASS) && !String(e!.stack).includes(PASS), "오류·스택에 비밀번호");
      ok(/postgresql:\/\/\*\*\*@/.test(e!.message), "주소 속 사용자:비밀번호는 가림");
      const r = await cmd("tools/migrate/run.ts", ["plan", "mock_exams", `--source=cli:${SRC}`.replace(REF, "xphtctpbysbbdyjaxidh"), `--target=cli:${REF}`]); // cmd() 가 출력에 비밀번호 0 을 확인
      ok(r.code !== 0, r.out);
    } finally {
      Deno.env.delete("FAKE_FAIL_LEAK");
    }
    const t1 = mask("x postgres://u:s3cret-1@h:5432/db y password=abc12 PGPASSWORD=\"q w e\" password zz99 password authentication failed");
    ok(!/s3cret-1|abc12|q w e|zz99/.test(t1) && t1.includes("password authentication failed"), t1);
  });

  await t.step("낮음: 넣는 도중 DB 연결이 끊기면 알아볼 수 있는 말로 멈추고 아무것도 안 넣음", async () => {
    const b0 = await C();
    const lock = postgres(URL, { prepare: false, max: 1, onnotice: () => {} });
    let killed = 0;
    await lock.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtext('mock-round|weiz|2027|1'))`; // 옮기기가 여기서 기다리게
      const run = cmd("tools/migrate/run.ts", ["run", "mock_exams", "--apply", `--source=cli:${SRC}`, `--target=cli:${REF}`, "--new-students=2028,2027", ...OK]);
      for (let i = 0; i < 200 && !killed; i++) {
        await new Promise((r) => setTimeout(r, 100));
        killed = (await sql`select count(*)::int as n from (select pg_terminate_backend(pid) from pg_stat_activity where application_name = 'whub-migrate' and wait_event_type = 'Lock') q`)[0].n;
      }
      const r = await run;
      ok(killed > 0, "옮기기 연결을 끊지 못함");
      ok(r.code !== 0 && /연결이 끊겨 끝나지 못했습니다/.test(r.out) && !/Top-level await/.test(r.out), r.out);
    });
    await lock.end();
    eq(await C(), b0, "아무것도 안 들어감");
  });

  await t.step("CLI 가 실패하면 비밀번호 없이 알림", async () => {
    Deno.env.set("FAKE_PG_PASSWORD", "");
    await resolveTarget(`cli:${REF}`).then(() => ok(false), (e: Error) => ok(/임시 로그인 역할을 받지 못했습니다/.test(e.message)));
    Deno.env.set("FAKE_PG_PASSWORD", PASS);
  });

  await t.step("전수: --apply 만으로 실서버에 들어가는 옮기기가 하나도 없음(도구·작업을 모두 셈)", () => {
    // 실서버에 쓸 수 있는 명령 줄 도구는 이 일곱뿐이고, 저마다 접속 전에 막는다. 새 도구가 생기면 여기서 실패 → 막기를 달고 목록에 더한다
    const GUARD: Record<string, RegExp> = {
      "class_import.ts": /if \(apply\) assertLiveOk\(/, "daily.ts": /if \(apply\) assertLiveOk\(/, "diag.ts": /assertDiagLiveOk\(/, "diag_media_cli.ts": /storeFrom\(args, /,
      "record_files_copy.ts": /\(cmd === "copy" \|\| apply\) && \(looksLive\(/, "run.ts": /cmd === "run" && apply\) assertLiveOk\(/, "ysie_prompts.ts": /cmd === "run" && apply\) assertLiveOk\(/,
    };
    const dir = new globalThis.URL("tools/migrate/", ROOT), text = (f: string) => Deno.readTextFileSync(new globalThis.URL(f, dir));
    const tools = [...Deno.readDirSync(dir)].filter((x) => x.isFile && x.name.endsWith(".ts") && text(x.name).includes('"--apply"')).map((x) => x.name).sort();
    eq(tools, Object.keys(GUARD).sort());
    for (const f of tools) ok(GUARD[f].test(text(f)), `${f}: 실서버 막기가 보이지 않음`);
    const all = [...JOBS, classImportJob, dailyJob, promptsJob];
    eq(all.length, 11);
    for (const j of all) {
      ok(j.prodConfirm || j.liveConfirm, `${j.id}: 실서버 막기 없음`);
      for (const to of ["cli:bwohwhsrwasaykydjhkh", "cli:unknown", "postgres://u@db.example.com:5432/postgres"]) {
        let e = ""; try { assertLiveOk(j, to, ["--apply"]); } catch (x) { e = (x as Error).message; }
        ok(/아무것도 하지 않았습니다/.test(e), `${j.id} → ${to}: --apply 만으로 통과함`);
      }
      assertLiveOk(j, URL, ["--apply"]); // 시험 DB 는 막지 않음
    }
    eq(all.filter((j) => j.prodConfirm).map((j) => j.id).sort(), ["class_import", "mock_exams", "mock_users", "naesin_papers", "naesin_results", "weiz2028"]);
  });

  await t.step("명령 줄: mock_users·weiz2028·naesin_papers·naesin_results 도 두 가지가 다 있어야 하고, 없으면 CLI 를 부르기 전에 멈춤", async () => {
    const calls = () => Deno.readTextFileSync(LOG).split("\n").filter(Boolean).length, c0 = calls(), b0 = await C();
    await Promise.all(["mock_users", "weiz2028", "naesin_papers", "naesin_results"].map(async (id) => {
      for (const [more, why] of [[[], /--confirm-prod 가 없습니다/], [[OK[0]], /승인 근거\)이 비었습니다/], [[OK[1]], /--confirm-prod 가 없습니다/]] as [string[], RegExp][]) {
        for (const args of [["run", id, "--apply", `--source=cli:${SRC}`, `--target=cli:${REF}`, ...more], ["undo", id, "--apply", `--target=cli:${REF}`, ...more]]) {
          const r = await cmd("tools/migrate/run.ts", args);
          ok(r.code !== 0 && why.test(r.out) && /아무것도 하지 않았습니다/.test(r.out), `${args.join(" ")}: ${r.out}`);
        }
      }
    }));
    eq(calls(), c0, "멈춘 동안 CLI 를 한 번도 부르지 않음");
    eq(await C(), b0);
  });

  await t.step("명령 줄: 두 가지가 다 있으면 들어가고 승인 근거가 남음(가상 계정, mock_users)", async () => {
    await sql.unsafe(`create table mock.users (email text primary key, name text not null default '', role text not null, status text not null);
      insert into mock.users values ('virtual-one@test.kr', '가온', 'member', 'approved')`);
    const r = await cmd("tools/migrate/run.ts", ["run", "mock_users", "--apply", `--source=cli:${SRC}`, `--target=cli:${REF}`, ...OK]);
    eq(r.code, 0, r.out);
    eq((await sql`select role from core.memberships where email = 'virtual-one@test.kr' and area = 'scores_mock'`).length, 1);
    eq((await sql`select detail->>'approval' as a from core.migration_runs order by id desc limit 1`)[0].a, "시험-승인");
    await sql`delete from core.memberships where email = 'virtual-one@test.kr'`;
    await sql`delete from core.users where email = 'virtual-one@test.kr'`;
  });

  await sql.unsafe("drop schema if exists mock cascade; drop role if exists cli_login_postgres;");
  await Deno.remove(LOG).catch(() => {});
  await sql.end();
});
