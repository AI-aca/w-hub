// 시험 DB 주소 막기(항목 117 안전, #169 검수 Rv169 고침): 확인한 값과 접속에 쓰는 값이 같은지 — 시험이 쓰는 DB 주소가 이 PC 밖이거나 확인할 수 없는 값이면
// DB 를 지우거나 고치는 길 — sql.mjs · db_reset.sh · slot.sh 를 source 하는 도구(verify.sh·click-audit.sh·win_up.sh) · 시험 서버 serve.ts ·
// deno test 를 바로 돌린 서버·옮겨 오기 시험(deno.json 이 "postgres" 를 pg_guard.ts 로 돌림) — 이 아무 데도 붙지 않고 멈추는지 본다.
// 규칙은 tests/local/db_local.mjs 한 곳.
// 바깥 주소는 닿지 않는 10.255.255.1 이라 붙으려 했다면 몇 초 넘게 기다린다(빨리 끝나야 함). PGPORT=1 이라 막기가 고장 나도 이 PC 의 시험 DB 에는 닿지 않는다.
// 마지막 시험(표지)만 이 PC 의 시험 DB 에 붙는다(그 안에 시험용 DB 하나를 만들고 지움).
import { spawnSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { testDb } from "./test_db";

const ROOT = `${import.meta.dirname}/../..`;
const DENO = process.platform === "win32" ? `${ROOT}/node_modules/deno/deno.exe` : `${ROOT}/node_modules/.bin/deno`;
const FAR = "10.255.255.1";
const MSG = "시험 DB 주소가 이 PC 밖";

/** env 값이 UNSET 이면 그 변수를 지운 채로 돌린다(비운 것("")과 없는 것은 다르게 읽힌다 — Deno.env.get 은 "" 를 돌려줌) */
const UNSET = "\u0000unset";
function run(cmd: string, args: string[], env: Record<string, string>, cwd = ROOT, limit = 20_000) {
  const t = Date.now();
  const all: Record<string, string | undefined> = { ...process.env, PGPORT: "1", ...env };
  for (const k of Object.keys(all)) if (all[k] === UNSET) delete all[k];
  const r = spawnSync(cmd, args, { cwd, env: all as NodeJS.ProcessEnv, encoding: "utf8", timeout: limit });
  return { code: r.status, out: `${r.stderr ?? ""}${r.stdout ?? ""}`, ms: Date.now() - t };
}

// 지적 1~3 의 입력(공백으로 인자를 끼워 넣기 · postgres.js 와 WHATWG URL 이 다르게 읽는 주소 · libpq 서비스 파일)과 앞의 기본 꼴
const CASES: { what: string; env: Record<string, string> }[] = [
  { what: "PGHOST", env: { PGHOST: FAR } },
  { what: "PGHOSTADDR", env: { PGHOSTADDR: FAR } },
  { what: "SUPABASE_DB_URL", env: { SUPABASE_DB_URL: `postgres://postgres@${FAR}:5432/postgres` } },
  { what: "SUPABASE_DB_URL 의 ?host=", env: { SUPABASE_DB_URL: `postgres://postgres@localhost:1/postgres?host=${FAR}` } },
  { what: "PGPORT 에 -h 끼움(지적 1)", env: { PGPORT: `5433 -h ${FAR}` } },
  { what: "PGHOST 소켓 꼴에 -h 끼움(지적 1)", env: { PGHOST: `/tmp -h ${FAR}` } },
  { what: "@ 둘 + 쉼표(지적 2)", env: { SUPABASE_DB_URL: `postgres://postgres:pw@${FAR}:5432,x@localhost:5433/postgres` } },
  { what: "@ 둘(지적 6 꼴)", env: { SUPABASE_DB_URL: `postgres://u@localhost:1@${FAR}:5432/postgres` } },
  { what: "PGSERVICE(지적 3)", env: { PGSERVICE: "whub_far" } },
  { what: "PGSERVICEFILE(지적 3)", env: { PGSERVICEFILE: "/nonexistent/pg_service.conf" } },
  // 확인 검수 N2: '@' 뒤 글은 localhost 인데 postgres.js 가 실제로 붙는 호스트(URL 의 hostname)는 바깥
  { what: "# 로 '@' 뒤만 이 PC 처럼(N2)", env: { SUPABASE_DB_URL: `postgres://${FAR}#@localhost:5433/postgres` } },
  // 확인 검수 N5: IPv6 는 확인과 접속이 같게 둘 다 막음(postgres.js 가 '::1'·'[::1]' 을 바르게 읽지 못함)
  { what: "[::1] 주소(N5)", env: { SUPABASE_DB_URL: "postgres://postgres@[::1]:5433/postgres" } },
  { what: "PGHOST=::1(N5)", env: { PGHOST: "::1" } },
  // 두 번째 확인 검수 새 4: DB 이름(경로)이 없으면 postgres.js 는 PGDATABASE 로 고르므로 확인과 다른 DB 가 될 수 있어 막음
  { what: "DB 이름 없는 주소 + PGDATABASE(새 4)", env: { SUPABASE_DB_URL: "postgres://postgres@localhost:5433", PGDATABASE: "other" } },
];

for (const c of CASES) {
  test(`바깥·확인 못 하는 주소(${c.what}) → sql.mjs · db_reset.sh · slot.sh · serve.ts 모두 붙지 않고 3 으로 멈춤`, () => {
    const paths: [string, () => ReturnType<typeof run>][] = [
      ["sql.mjs -c", () => run("node", ["tests/local/sql.mjs", "-c", "select 1"], c.env)],
      ["db_reset.sh", () => run("bash", ["tests/local/db_reset.sh"], c.env)],
      ["slot.sh", () => run("bash", ["-c", "source tests/local/slot.sh; echo 지나감"], c.env)],
      // 막기가 고장 나면 서버가 떠서 끝나지 않는다(시간 넘김 → code null). 포트 0 = 빈 포트 아무거나
      ["serve.ts", () => run(DENO, ["run", "-A", "serve.ts"], { ...c.env, E2E_API_PORT: "0", E2E_SIGN_PORT: "0", E2E_JWKS_PORT: "0" }, `${ROOT}/tests/local`)],
    ];
    for (const [name, go] of paths) {
      const r = go();
      expect(r.code, `${name}: ${r.out}`).toBe(3);
      expect(r.out, name).toContain(MSG);
      expect(r.out, name).not.toContain("지나감");
      // 붙으려 했다면 닿지 않는 주소에서 20초 제한까지 멈춰 있다(code null). 막힌 길은 몇 초 — 다른 일꾼의 시험으로 PC 가 바쁠 때 10초를 넘은 적이 있어 15초
      expect(r.ms, `${name} 가 ${r.ms}ms — 붙으려 한 것일 수 있음`).toBeLessThan(15_000);
    }
  });
}

// 글자로 준 주소(환경 변수는 이 PC 의 시험 DB): pg_guard.ts 가 postgres.js 가 실제로 쓸 값(sql.options)을 첫 접속 전에 본다(지적 2).
//   pg_guard 는 가져올 때 환경 변수의 DB 에서 표지를 보므로 이 시험의 DB 포트를 그대로 넘긴다(바깥으로 가는 것은 글자로 준 주소뿐)
for (const [what, args] of [
  ["@ 둘 + 쉼표 주소", ["url", `postgres://postgres:pw@${FAR}:5432,x@localhost:5433/postgres`]],
  ["바깥 호스트 설정", ["host", FAR, "5432"]],
  ["# 로 '@' 뒤만 이 PC 처럼(N2)", ["url", `postgres://${FAR}#@localhost:5433/postgres`]],
  ["접속 함수 socket 이 바깥으로(N3)", ["socket", FAR, "5432"]],
] as const) {
  test(`글자로 준 ${what} → pg_guard 가 첫 접속 전에 3 으로 멈춤`, () => {
    test.setTimeout(120_000);
    const r = run(DENO, ["run", "-A", "pg_guard_probe.ts", ...args], { PGPORT: process.env.PGPORT ?? "5433" }, `${ROOT}/tests/local`, 100_000);
    expect(r.code, r.out).toBe(3);
    expect(r.out).toContain(MSG);
    expect(r.out, "클라이언트가 질의까지 가지 않음").not.toContain("PROBE_");
  });
}

// deno test 를 db_reset.sh·slot.sh 없이 바로 돌린 길: 시험 파일을 불러오는 순간 pg_guard.ts 가 막는다(deno test 는 끝 코드를 1 로 바꿈 — 0 이 아니고, 시험이 하나도 돌지 않으면 됨).
//   config_test.ts 는 postgres 를 직접 가져오지 않고 서버 함수(handler.ts → lib/db.ts)로만 붙는다 — lib/db.ts 의 "postgres" 도 tests/server 의 deno.json 으로 풀리는지 본다(Rv169 확인 못 함).
//   처음 돌 때 형 검사가 있어 시간이 걸리므로 '빨리 끝남'은 재지 않는다(안내 글로 막힌 것을 가린다)
for (const [dir, file] of [["tests/server", "names_test.ts"], ["tests/server", "config_test.ts"], ["tests/migrate", "center_match_test.ts"]]) {
  test(`바깥 주소(PGHOST) → deno test 를 바로 돌린 ${dir}/${file} 도 연결 전에 멈춤`, () => {
    test.setTimeout(200_000);
    const r = run(DENO, ["test", "-A", file], { PGHOST: FAR }, `${ROOT}/${dir}`, 180_000);
    expect(r.code, r.out).not.toBe(0);
    expect(r.code, r.out).not.toBeNull();
    expect(r.out).toContain(MSG);
    expect(r.out).toMatch(/\b0 passed\b/);
  });
}

// 확인 검수 N1: deno 는 돌리는 폴더의 deno.json 으로 "postgres" 를 푼다 — 저장소 맨 위(package.json → node_modules)·tools/migrate(진짜 npm:postgres)에서 돌리면
//   pg_guard 를 비켜 갔다. 시험 파일·serve.ts 맨 앞의 guard_first.ts 가 폴더와 상관없이 pg_guard 를 돌리고, 이 폴더의 "postgres" 가 그것이 아니면 멈춘다.
//   ① 바깥 주소: 어느 폴더에서도 붙지 않고 끝남(시간 넘김 없음, 시험 0개). ② 이 PC 주소지만 지킴이를 비켜 가는 폴더(tools/migrate): guard_first 가 3 으로 멈춤.
//   맨 위 폴더는 deno 가 node_modules 에서 npm:postgres@3.4.7 을 찾지 못해 먼저 끝날 수도 있다(그래도 붙지 않음 — 시험 0개·끝 코드 0 아님만 본다)
for (const cwd of [".", "tools/migrate"]) {
  test(`N1 다른 폴더(${cwd === "." ? "저장소 맨 위" : cwd})에서 서버 시험·시험 서버를 돌려도 지킴이를 비켜 가지 못함`, () => {
    test.setTimeout(400_000);
    const names = `${ROOT}/tests/server/names_test.ts`, serve = `${ROOT}/tests/local/serve.ts`;
    const far = run(DENO, ["test", "-A", names], { PGHOST: FAR }, `${ROOT}/${cwd}`, 180_000);
    expect(far.code, far.out).not.toBeNull();
    expect(far.code, far.out).not.toBe(0);
    expect(far.out).not.toMatch(/\b[1-9]\d* passed\b/);
    // 멈춘 까닭까지: 지킴이의 멈춤 글, 또는 (맨 위 폴더) deno 가 지킴이 파일의 npm:postgres@3.4.7 을 node_modules(다른 판)에서 찾지 못해 아무 코드도 돌리기 전에 끝남
    expect(far.out).toMatch(cwd === "." ? /pg_guard\.ts: |guard_first\.ts: |Could not find a matching package for 'npm:(?:postgres@3\.4\.7|@types\/node)'/ : /pg_guard\.ts: 시험 DB 주소가 이 PC 밖/);
    const ports = { E2E_API_PORT: "0", E2E_SIGN_PORT: "0", E2E_JWKS_PORT: "0" };
    // 시험 서버: 바깥 주소면 그 폴더에서도 3(guard_first → pg_guard). 이 PC 주소로는 뜬다 — deno run 은 이 폴더에서도 "postgres" 를 지킴이로 풀었다(guard_first 의 같은지 확인을 지남)
    const s = run(DENO, ["run", "-A", serve], { PGHOST: FAR, ...ports }, `${ROOT}/${cwd}`, 180_000);
    expect(s.code, s.out).toBe(3);
    expect(s.out).toContain(MSG);
    // 서버 시험: 이 PC 주소라도 이 폴더의 "postgres" 가 지킴이가 아니면 guard_first 가 멈춤(tools/migrate = 진짜 npm:postgres)
    const t = run(DENO, ["test", "-A", names], { PGPORT: process.env.PGPORT ?? "5433" }, `${ROOT}/${cwd}`, 180_000);
    expect(t.code, t.out).not.toBeNull();
    expect(t.code, t.out).not.toBe(0);
    expect(t.out).not.toMatch(/\b[1-9]\d* passed\b/);
    expect(t.out).toMatch(cwd === "." ? /guard_first\.ts: |pg_guard\.ts: |Could not find a matching package for 'npm:(?:postgres@3\.4\.7|@types\/node)'/ : /guard_first\.ts: 이 폴더의 deno\.json/);
  });
}

// 두 번째 확인 검수 새 1: 시험 파일 59개는 `Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres"` 로 붙는다.
//   SUPABASE_DB_URL 이 없고 PGPORT 가 다른 값이면 pg_guard 는 PGPORT 의 표지를 보고 시험은 글자로 적힌 5433 으로 붙었다(원장님 PC 에서 되살림:
//   표지 있는 자리 1 DB 의 표지를 보고, 표지 없는 둘째 DB 서버에 표를 만들고 한 줄 씀). 고침: pg_guard 가 가져올 때 비어 있으면 표지 본 값으로 채우고,
//   감싼 postgres() 는 표지 본 DB 서버와 다른 포트면 3. 여기서는 글자 기본 포트를 닫힌 포트(1)로 둔 같은 꼴(pg_guard_probe default)로 본다
test("새 1 SUPABASE_DB_URL 이 없으면 표지를 본 DB 로 채워 붙음 · 표지 본 DB 서버와 다른 포트의 글자 주소는 3", () => {
  test.setTimeout(200_000);
  const port = process.env.PGPORT ?? "5433";
  const env = { SUPABASE_DB_URL: UNSET, PGHOST: "localhost", PGPORT: port };
  const a = run(DENO, ["run", "-A", "pg_guard_probe.ts", "default", "1"], env, `${ROOT}/tests/local`, 120_000);
  expect(a.out, "글자 기본 포트(1)가 아니라 표지를 본 시험 DB 포트로 붙음").toContain(`PROBE_PORT=${port}`);
  const b = run(DENO, ["run", "-A", "pg_guard_probe.ts", "host", "localhost", "1"], env, `${ROOT}/tests/local`, 120_000);
  expect(b.code, b.out).toBe(3);
  expect(b.out).toContain("표지를 본 시험 DB 와 다른 DB 서버");
  expect(b.out).not.toContain("PROBE_");
});

// 시험 DB 파이프(WHUB_TEST_DB_PIPE=1, Windows 만 — tests/local/db_pipe.mjs): 그 자리의 포트가 든 이 PC 의 이름만. 스위치가 꺼져 있거나 Windows 가 아니면 파이프는 모두 막힌다
const PIPE = (tail: string, pc = ".") => `\\\\${pc}\\pipe\\whub-test-db${tail}`;
test("파이프 규칙: 자리 포트가 든 이름만 · 다른 포트 · 포트 없는 이름 · 다른 PC · 원격 호스트 · 스위치 꺼짐은 막힘 · 소켓 경로도 포트를 봄", () => {
  const ask = (o: object, pipe?: number) => JSON.parse(run("node", ["-e",
    `import('./tests/local/db_local.mjs').then((m) => { const [o, p] = JSON.parse(process.argv[1]); console.log(JSON.stringify([m.optionsBad(o, p ?? undefined), m.targetBad(o, { host: 'localhost', port: 5433 })])); })`, JSON.stringify([o, pipe ?? null])], {}).out) as [string[], string[]];
  const base = { host: ["localhost"], port: [5433] };
  expect(ask({ ...base, path: PIPE("-5433") }, 5433), "그 자리의 이름").toEqual([[], []]);
  expect(ask(base), "파이프를 쓰지 않는 보통 접속").toEqual([[], []]);
  for (const [what, o] of [["다른 포트", { ...base, path: PIPE("-5633") }], ["포트 없는 이름", { ...base, path: PIPE("") }], ["뒤에 글이 더 붙음", { ...base, path: PIPE("-5433-stop") }],
    ["다른 PC 의 파이프", { ...base, path: PIPE("-5433", FAR) }], ["빗금으로 적은 다른 PC", { ...base, path: `//${FAR}/pipe/x/.s.PGSQL.5433` }]] as [string, object][]) {
    const [a, b] = ask(o, 5433);
    expect(a.join(), what).toContain("소켓 경로=");
    if (!what.startsWith("빗금")) expect(b.join(), what).toContain("표지를 본 DB(localhost:5433)와 다른 소켓 경로");
  }
  expect(ask({ ...base, host: [FAR], path: PIPE("-5433") }, 5433)[0].join(), "이름은 맞아도 호스트가 바깥").toContain(`접속 호스트=${FAR}`);
  expect(ask({ ...base, port: [5633], path: PIPE("-5433") }, 5433)[1].join(), "이름은 맞아도 포트가 다른 자리").toContain("다른 포트(5633)");
  expect(ask({ ...base, path: PIPE("-5433") })[0].join(), "스위치가 꺼짐(파이프를 받는 자리를 주지 않음)").toContain("소켓 경로=");
  // 전에는 path 가 있으면 포트를 보지 않았다
  expect(ask({ ...base, path: "/tmp/.s.PGSQL.5433" })).toEqual([[], []]);
  expect(ask({ ...base, path: "/tmp/.s.PGSQL.5432" })[1].join()).toContain("다른 소켓 경로");
  const on = (env: object, win: boolean) => run("node", ["-e", `import('./tests/local/db_local.mjs').then((m) => console.log(String(m.pipeOn(${JSON.stringify(env)}, ${win}))))`], {}).out.trim();
  expect([on({ WHUB_TEST_DB_PIPE: "1" }, true), on({}, true), on({ WHUB_TEST_DB_PIPE: "0" }, true), on({ WHUB_TEST_DB_PIPE: "1" }, false)], "기본 꺼짐 · Windows 만").toEqual(["true", "false", "false", "false"]);
});

for (const [what, args] of [["다른 포트 이름의 파이프", ["path", PIPE("-1")]], ["포트 없는 이름", ["path", PIPE("")]], ["원격 호스트를 함께 준 설정", ["path", PIPE(`-${process.env.PGPORT ?? "5433"}`), FAR]]] as const) {
  test(`글자로 준 ${what} → 스위치를 켜도 pg_guard 가 첫 접속 전에 3 으로 멈춤`, () => {
    test.setTimeout(120_000);
    const r = run(DENO, ["run", "-A", "pg_guard_probe.ts", ...args], { PGPORT: process.env.PGPORT ?? "5433", WHUB_TEST_DB_PIPE: "1" }, `${ROOT}/tests/local`, 100_000);
    expect(r.code, r.out).toBe(3);
    expect(r.out).toContain(MSG);
    expect(r.out, "클라이언트가 질의까지 가지 않음").not.toContain("PROBE_");
  });
}

test("파이프로 이어도 표지 확인을 거쳐 그 자리 DB 에 붙고, 이음 프로그램이 없으면 한 줄 알리고 소켓으로(Windows 만)", () => {
  test.skip(process.platform !== "win32", "파이프는 Windows 에서만 쓴다");
  test.setTimeout(300_000);
  const port = process.env.PGPORT ?? "5433", env = { SUPABASE_DB_URL: UNSET, PGHOST: "localhost", PGPORT: port, WHUB_TEST_DB_PIPE: "1" };
  const pipe = (c: string) => run("node", ["tests/local/db_pipe.mjs", c, port], {});
  const probe = (e: Record<string, string> = env) => run(DENO, ["run", "-A", "pg_guard_probe.ts", "default", "1"], e, `${ROOT}/tests/local`, 60_000);
  const had = pipe("stop").out.includes("껐습니다");
  try {
    const off = probe();
    expect(off.out).toContain(`PROBE_PORT=${port} `);
    expect(off.out.match(/소켓으로 잇습니다/g)?.length, "한 줄만").toBe(1);
    expect(probe({ ...env, WHUB_TEST_DB_PIPE: UNSET }).out, "스위치가 꺼지면 아무 글도 없음").not.toContain("파이프");
    expect(pipe("start").out).toContain("켰습니다");
    const on = probe();
    expect(on.out).toContain(`PROBE_PORT=${port} `);
    expect(on.out).not.toContain("소켓으로");
    expect(pipe("stop").out).toContain("껐습니다");
    expect(pipe("stop").out, "없으면 말없이").toBe("");
  } finally { if (had) pipe("start"); }
});

// 확인 검수 N8: 서버 함수 lib/storage.ts 는 SUPABASE_URL · SUPABASE_SERVICE_ROLE_KEY 로 파일 저장소에 요청한다. 시험 서버·서버 시험은 이 PC 의 가짜 저장소만
test("N8 파일 저장소 주소(SUPABASE_URL)가 바깥이면 시험 서버·서버 시험이 3 으로 멈춤", () => {
  test.setTimeout(200_000);
  const env = { PGPORT: process.env.PGPORT ?? "5433", SUPABASE_URL: `https://${FAR}`, SUPABASE_SERVICE_ROLE_KEY: "fake-test-key" };
  const s = run(DENO, ["run", "-A", "serve.ts"], { ...env, E2E_API_PORT: "0", E2E_SIGN_PORT: "0", E2E_JWKS_PORT: "0" }, `${ROOT}/tests/local`);
  expect(s.code, s.out).toBe(3);
  expect(s.out).toContain("SUPABASE_URL(파일 저장소)");
  const t = run(DENO, ["test", "-A", "names_test.ts"], env, `${ROOT}/tests/server`, 180_000);
  expect(t.code, t.out).not.toBe(0);
  expect(t.out).toContain("SUPABASE_URL(파일 저장소)");
  expect(t.out).toMatch(/\b0 passed\b/);
  // 이 PC 의 가짜 저장소는 지나감(serve.ts 를 띄우지 않고 규칙만)
  expect(run("node", ["-e", "import('./tests/local/db_local.mjs').then((m) => console.log(JSON.stringify(m.storageBad({ SUPABASE_URL: 'http://localhost:8301/' }))))"], {}).out.trim()).toBe("[]");
});

// 두 번째 확인 검수(총괄 결정): 홈페이지 보내기 주소(WHUB_HOMEPAGE_INGEST_URL — lib/homepage_push.ts 가 성적을 보냄)도 같은 원칙. 시험 서버가 덮지 않으므로 바깥이면 3
test("홈페이지 보내기 주소(WHUB_HOMEPAGE_INGEST_URL)가 바깥이면 시험 서버·서버 시험이 3 으로 멈춤 · 이 PC(가짜 홈페이지)는 지나감", () => {
  test.setTimeout(200_000);
  const env = { PGPORT: process.env.PGPORT ?? "5433", WHUB_HOMEPAGE_INGEST_URL: `https://${FAR}/ingest`, WHUB_HOMEPAGE_INGEST_SECRET: "fake-test-secret" };
  const s = run(DENO, ["run", "-A", "serve.ts"], { ...env, E2E_API_PORT: "0", E2E_SIGN_PORT: "0", E2E_JWKS_PORT: "0" }, `${ROOT}/tests/local`);
  expect(s.code, s.out).toBe(3);
  expect(s.out).toContain("WHUB_HOMEPAGE_INGEST_URL(홈페이지 보내기)");
  const t = run(DENO, ["test", "-A", "names_test.ts"], env, `${ROOT}/tests/server`, 180_000);
  expect(t.code, t.out).not.toBe(0);
  expect(t.out).toContain("WHUB_HOMEPAGE_INGEST_URL(홈페이지 보내기)");
  expect(t.out).toMatch(/\b0 passed\b/);
  expect(run("node", ["-e", "import('./tests/local/db_local.mjs').then((m) => console.log(JSON.stringify(m.homepageBad({ WHUB_HOMEPAGE_INGEST_URL: 'http://127.0.0.1:8402/ingest' }))))"], {}).out.trim()).toBe("[]");
});

test("이 PC 안 주소는 지나감 · 막지 않아도 될 것(다른 프로젝트 DATABASE_URL · Git Bash 가 바꾼 소켓 폴더 · 시험 DB 끄기 · 대화형 셸)", () => {
  for (const env of [
    { PGHOST: "localhost", SUPABASE_DB_URL: "postgres://postgres@localhost:5433/postgres" },
    { PGHOST: "127.0.0.1", PGHOSTADDR: "127.0.0.1" },
    { DATABASE_URL: `postgres://someone@${FAR}:5432/other` }, // 이 저장소는 DATABASE_URL 을 읽지 않는다
    { PGHOST: "C:/Users/someone/AppData/Local/Temp" }, // Git Bash 의 PGHOST=/tmp
    { PGHOST: "/tmp" },
  ]) {
    const r = run("node", ["tests/local/sql.mjs", "--check"], { ...env, PGPORT: "5433" });
    expect(r.code, JSON.stringify(env) + r.out).toBe(0);
  }
  // 시험 DB 끄기(npm run stop:win)는 DB 에 붙지 않아 확인을 건너뜀
  expect(run("bash", ["-c", "WHUB_SLOT_NO_DB=1; export WHUB_SLOT_NO_DB; source tests/local/slot.sh; echo 지나감"], { PGHOST: FAR }).out).toContain("지나감");
  // 대화형 셸에서 source 하면 막되 셸은 닫지 않음(return)
  const i = run("bash", ["-i", "-c", "source tests/local/slot.sh; echo \"셸 살아 있음 $?\""], { PGHOST: FAR });
  expect(i.out).toContain(MSG);
  expect(i.out).toContain("셸 살아 있음 3");
});

// 지적 5: 지우기(--test-db) 직전에 붙은 DB 가 시험 DB 인지 표지로 본다 — 표지 없이 표가 있는 DB 는 지우지 않음, 빈 새 DB 는 표지를 달고 지남.
//   이 PC 의 시험 DB 서버(PGPORT) 안에 시험용 DB 두 개를 만들었다가 지운다(이 시험 DB 에만 붙음)
test("지우기 전 표지: 표가 있고 표지가 없는 DB 는 지우지 않음 · 서버 시험·옮겨 오기 시험·시험 서버·화면 시험의 직접 접속도 쓰기 전에 멈춤 · 빈 새 DB 는 표지를 달고 지남", () => {
  test.setTimeout(600_000);
  const port = process.env.PGPORT ?? "5433";
  const base = { PGPORT: port, PGHOST: "localhost", SUPABASE_DB_URL: "" };
  const sql = (q: string, db = "postgres", flag: string[] = []) =>
    run("node", ["tests/local/sql.mjs", ...flag, "-c", q], { ...base, SUPABASE_DB_URL: `postgres://postgres@localhost:${port}/${db}` });
  for (const d of ["whub_guard_full", "whub_guard_new"]) sql(`drop database if exists ${d}`);
  try {
    expect(sql("create database whub_guard_full").code).toBe(0);
    expect(sql("create database whub_guard_new").code).toBe(0);
    expect(sql("create table keep_me(id int); insert into keep_me values (1)", "whub_guard_full").code).toBe(0);
    const refuse = sql("drop table keep_me", "whub_guard_full", ["--test-db"]);
    expect(refuse.code, refuse.out).toBe(3);
    expect(refuse.out).toContain("시험 DB 표지");
    expect(sql("select 1 from keep_me", "whub_guard_full").code, "표가 그대로 남음").toBe(0);
    // 확인 검수 지적 5 남은 것: 지우기만이 아니라 쓰기를 하는 시험 길도 첫 접속 전에 표지를 본다 — localhost 로 포트를 전달한 다른 DB(표지 없음 + 표 있음) 꼴
    const full = { ...base, SUPABASE_DB_URL: `postgres://postgres@localhost:${port}/whub_guard_full`, E2E_API_PORT: "0", E2E_SIGN_PORT: "0", E2E_JWKS_PORT: "0" };
    const tables = () => run("node", ["tests/local/sql.mjs", "-c", "do $$ begin if (select count(*) from pg_tables where schemaname not in ('pg_catalog','information_schema')) <> 1 then raise exception 'tables changed'; end if; end $$"], full).code;
    const srv = run(DENO, ["test", "-A", "names_test.ts"], full, `${ROOT}/tests/server`, 180_000); // 서버 시험(pg_guard)
    expect(srv.code, srv.out).not.toBe(0);
    expect(srv.out).toContain("시험 DB 표지");
    expect(srv.out).toMatch(/\b0 passed\b/);
    const mig = run(DENO, ["test", "-A", "center_match_test.ts"], full, `${ROOT}/tests/migrate`, 180_000); // 옮겨 오기 시험(pg_guard)
    expect(mig.out).toContain("시험 DB 표지");
    const srvUp = run(DENO, ["run", "-A", "serve.ts"], full, `${ROOT}/tests/local`); // 시험 서버(화면 시험의 서버 함수)
    expect(srvUp.code, srvUp.out).toBe(3);
    expect(srvUp.out).toContain("시험 DB 표지");
    expect(() => testDb({}, { ...process.env, ...full }), "화면 시험의 직접 접속(test_db.ts)").toThrow(/시험 DB 표지/);
    expect(tables(), "그 DB 의 표가 하나도 늘거나 줄지 않음").toBe(0);
    expect(sql("select 1 from keep_me", "whub_guard_full").code, "표가 그대로 남음").toBe(0);
    const fresh = sql("create table t(id int)", "whub_guard_new", ["--test-db"]);
    expect(fresh.code, fresh.out).toBe(0);
    // 표지가 달렸으니 이제 표가 있어도 지남
    expect(sql("drop table t", "whub_guard_new", ["--test-db"]).code).toBe(0);
  } finally {
    for (const d of ["whub_guard_full", "whub_guard_new"]) sql(`drop database if exists ${d}`);
  }
});
