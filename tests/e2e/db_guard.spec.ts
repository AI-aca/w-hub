// 시험 DB 주소 막기(항목 117 안전, #169 검수 Rv169 고침): 확인한 값과 접속에 쓰는 값이 같은지 — 시험이 쓰는 DB 주소가 이 PC 밖이거나 확인할 수 없는 값이면
// DB 를 지우거나 고치는 길 — sql.mjs · db_reset.sh · slot.sh 를 source 하는 도구(verify.sh·click-audit.sh·win_up.sh) · 시험 서버 serve.ts ·
// deno test 를 바로 돌린 서버·옮겨 오기 시험(deno.json 이 "postgres" 를 pg_guard.ts 로 돌림) — 이 아무 데도 붙지 않고 멈추는지 본다.
// 규칙은 tests/local/db_local.mjs 한 곳.
// 바깥 주소는 닿지 않는 10.255.255.1 이라 붙으려 했다면 몇 초 넘게 기다린다(빨리 끝나야 함). PGPORT=1 이라 막기가 고장 나도 이 PC 의 시험 DB 에는 닿지 않는다.
// 마지막 시험(표지)만 이 PC 의 시험 DB 에 붙는다(그 안에 시험용 DB 하나를 만들고 지움).
import { spawnSync } from "node:child_process";
import { expect, test } from "@playwright/test";

const ROOT = `${import.meta.dirname}/../..`;
const DENO = process.platform === "win32" ? `${ROOT}/node_modules/deno/deno.exe` : `${ROOT}/node_modules/.bin/deno`;
const FAR = "10.255.255.1";
const MSG = "시험 DB 주소가 이 PC 밖";

function run(cmd: string, args: string[], env: Record<string, string>, cwd = ROOT, limit = 20_000) {
  const t = Date.now();
  const r = spawnSync(cmd, args, { cwd, env: { ...process.env, PGPORT: "1", ...env }, encoding: "utf8", timeout: limit });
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
      expect(r.ms, `${name} 가 ${r.ms}ms — 붙으려 한 것일 수 있음`).toBeLessThan(10_000);
    }
  });
}

// 글자로 준 주소(환경 변수는 깨끗함): pg_guard.ts 가 postgres.js 가 실제로 쓸 값(sql.options)을 첫 접속 전에 본다(지적 2)
for (const [what, args] of [
  ["@ 둘 + 쉼표 주소", ["url", `postgres://postgres:pw@${FAR}:5432,x@localhost:5433/postgres`]],
  ["바깥 호스트 설정", ["host", FAR, "5432"]],
] as const) {
  test(`글자로 준 ${what} → pg_guard 가 첫 접속 전에 3 으로 멈춤`, () => {
    test.setTimeout(120_000);
    const r = run(DENO, ["run", "-A", "pg_guard_probe.ts", ...args], { PGPORT: "" }, `${ROOT}/tests/local`, 100_000);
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

test("이 PC 안 주소는 지나감 · 막지 않아도 될 것(다른 프로젝트 DATABASE_URL · Git Bash 가 바꾼 소켓 폴더 · 시험 DB 끄기 · 대화형 셸)", () => {
  for (const env of [
    { PGHOST: "localhost", SUPABASE_DB_URL: "postgres://postgres@localhost:5433/postgres" },
    { PGHOST: "127.0.0.1", PGHOSTADDR: "127.0.0.1" },
    { SUPABASE_DB_URL: "postgres://postgres@[::1]:5433/postgres", PGHOST: "::1" },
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
test("지우기 전 표지: 표가 있고 표지가 없는 DB 는 지우지 않음 · 빈 새 DB 는 표지를 달고 지남", () => {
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
    const fresh = sql("create table t(id int)", "whub_guard_new", ["--test-db"]);
    expect(fresh.code, fresh.out).toBe(0);
    // 표지가 달렸으니 이제 표가 있어도 지남
    expect(sql("drop table t", "whub_guard_new", ["--test-db"]).code).toBe(0);
  } finally {
    for (const d of ["whub_guard_full", "whub_guard_new"]) sql(`drop database if exists ${d}`);
  }
});
