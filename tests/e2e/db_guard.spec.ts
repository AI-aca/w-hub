// 시험 DB 주소 막기(항목 117 안전): 시험이 쓰는 DB 주소(PGHOST·SUPABASE_DB_URL·DATABASE_URL)가 이 PC 밖이면
// DB 를 지우거나 고치는 길 — sql.mjs · db_reset.sh · slot.sh 를 source 하는 도구(verify.sh·click-audit.sh·win_up.sh) · 시험 서버 serve.ts ·
// deno test 를 바로 돌린 서버·옮겨 오기 시험(deno.json 이 "postgres" 를 pg_guard.ts 로 돌림) — 이 아무 데도 붙지 않고 멈추는지 본다.
// 규칙은 tests/local/db_local.mjs 한 곳.
// 바깥 주소는 닿지 않는 10.255.255.1 이라 붙으려 했다면 몇 초 넘게 기다린다(빨리 끝나야 함). PGPORT=1 이라 막기가 고장 나도 이 PC 의 시험 DB 에는 닿지 않는다.
// 화면 없이 명령만 돌린다.
import { spawnSync } from "node:child_process";
import { expect, test } from "@playwright/test";

const ROOT = `${import.meta.dirname}/../..`;
const DENO = process.platform === "win32" ? `${ROOT}/node_modules/deno/deno.exe` : `${ROOT}/node_modules/.bin/deno`;
const FAR = "10.255.255.1";
const MSG = "시험 DB 주소가 이 PC 밖입니다";

function run(cmd: string, args: string[], env: Record<string, string>, cwd = ROOT, limit = 20_000) {
  const t = Date.now();
  const r = spawnSync(cmd, args, { cwd, env: { ...process.env, PGPORT: "1", ...env }, encoding: "utf8", timeout: limit });
  return { code: r.status, out: `${r.stderr ?? ""}${r.stdout ?? ""}`, ms: Date.now() - t };
}

const CASES: { what: string; env: Record<string, string> }[] = [
  { what: "PGHOST", env: { PGHOST: FAR } },
  { what: "SUPABASE_DB_URL", env: { SUPABASE_DB_URL: `postgres://postgres@${FAR}:5432/postgres` } },
  { what: "DATABASE_URL 의 host=", env: { DATABASE_URL: `postgres://postgres@localhost:1/postgres?host=${FAR}` } },
];

for (const c of CASES) {
  test(`바깥 주소(${c.what}) → sql.mjs · db_reset.sh · slot.sh · serve.ts 모두 붙지 않고 3 으로 멈춤`, () => {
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

// deno test 를 db_reset.sh·slot.sh 없이 바로 돌린 길: 시험 파일을 불러오는 순간 pg_guard.ts 가 막는다(deno test 는 끝 코드를 1 로 바꿈 — 0 이 아니고, 시험이 하나도 돌지 않으면 됨).
//   처음 돌 때 형 검사가 있어 시간이 걸리므로 '빨리 끝남'은 재지 않는다(붙으려 했다면 PGPORT=1·닿지 않는 주소라 어차피 실패하지만, 안내 글로 막힌 것을 가린다)
for (const [dir, file] of [["tests/server", "names_test.ts"], ["tests/migrate", "center_match_test.ts"]]) {
  test(`바깥 주소(PGHOST) → deno test 를 바로 돌린 ${dir}/${file} 도 연결 전에 멈춤`, () => {
    test.setTimeout(200_000);
    const r = run(DENO, ["test", "-A", file], { PGHOST: FAR }, `${ROOT}/${dir}`, 180_000);
    expect(r.code, r.out).not.toBe(0);
    expect(r.code, r.out).not.toBeNull();
    expect(r.out).toContain(MSG);
    expect(r.out).toMatch(/\b0 passed\b/);
  });
}

test("이 PC 안 주소(localhost · 127.0.0.1 · ::1 · 소켓 폴더)는 지나감", () => {
  for (const env of [
    { PGHOST: "localhost", SUPABASE_DB_URL: "postgres://postgres@localhost:5433/postgres" },
    { PGHOST: "127.0.0.1", DATABASE_URL: "postgres://postgres@127.0.0.1:5433/postgres" },
    { SUPABASE_DB_URL: "postgres://postgres@[::1]:5433/postgres", PGHOST: "::1" },
  ]) {
    const r = run("node", ["tests/local/sql.mjs", "--check"], env);
    expect(r.code, JSON.stringify(env) + r.out).toBe(0);
  }
  // 소켓 폴더(/…)는 리눅스 psql 길만 쓴다 — Git Bash 는 /tmp 를 C:/… 로 바꿔 넘기므로 리눅스에서만 본다
  if (process.platform !== "win32") expect(run("node", ["tests/local/sql.mjs", "--check"], { PGHOST: "/tmp" }).code).toBe(0);
});
