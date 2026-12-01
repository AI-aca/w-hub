#!/usr/bin/env node
// 시험용 가짜 supabase CLI(실서버에 닿지 않음). tools/migrate/conn.ts 가 WHUB_SUPABASE_CLI 로 이것을 부른다.
//   db dump --dry-run --remote=<ref>               → 진짜 CLI 처럼 PG* 변수가 든 스크립트를 표준 출력에(FAKE_PG_HOST·FAKE_PG_PORT·FAKE_PG_PASSWORD)
//   db query --read-only --remote=<ref> -o json -f <파일> → 로컬 DB(FAKE_SRC_URL)에서 읽기 전용으로 돌려 진짜 CLI 와 같은 JSON 모양으로
// 받은 인자를 FAKE_CLI_LOG 파일에 한 줄씩 남긴다(시험이 '어떤 명령을 불렀는지' 확인).
import { appendFileSync, readFileSync } from "node:fs";
import postgres from "postgres";

const args = process.argv.slice(2);
if (process.env.FAKE_CLI_LOG) appendFileSync(process.env.FAKE_CLI_LOG, args.join(" ") + "\n");
const ref = (args.find((a) => a.startsWith("--remote=")) ?? "").slice(9);
if (args[0] === "db" && args[1] === "dump" && args.includes("--dry-run") && process.env.FAKE_FAIL_LEAK) {
  // 실패하면서 표준 오류에 접속 주소·비밀번호를 내는 CLI 흉내(검수 M-1)
  const pw = process.env.FAKE_PG_PASSWORD ?? "";
  process.stderr.write(`Target: project ${ref}
Initialising login role...
failed to connect to postgresql://cli_login_postgres.${ref}:${pw}@aws-0.pooler.example.com:5432/postgres
hint: password ${pw} PGPASSWORD=${pw} password=${pw}
`);
  process.exitCode = 1;
} else if (args[0] === "db" && args[1] === "dump" && args.includes("--dry-run")) {
  process.stderr.write(`Target: project ${ref}\nInitialising login role...\nDRY RUN: *only* printing the pg_dump script to console.\n`);
  process.stdout.write(`#!/usr/bin/env bash\nset -euo pipefail\n\nexport PGHOST="${process.env.FAKE_PG_HOST ?? "localhost"}"\nexport PGPORT="${process.env.FAKE_PG_PORT ?? "5433"}"\n` +
    `export PGUSER="${process.env.FAKE_PG_USER ?? `cli_login_postgres.${ref}`}"\nexport PGPASSWORD="${process.env.FAKE_PG_PASSWORD ?? ""}"\nexport PGDATABASE="postgres"\n\npg_dump --schema-only\n`);
} else if (args[0] === "db" && args[1] === "query" && args.includes("--read-only")) {
  const file = args[args.indexOf("-f") + 1];
  const sql = postgres(process.env.FAKE_SRC_URL, { prepare: false, max: 1, onnotice: () => {} });
  try {
    const rows = await sql.begin(async (tx) => { await tx`set transaction read only`; return await tx.unsafe(readFileSync(file, "utf8")); });
    process.stderr.write(`Target: project ${ref}\n`);
    process.stdout.write(JSON.stringify({ boundary: "b", rows: [...rows], warning: "시험용" }, null, 2));
  } catch (e) {
    process.stderr.write(`ERROR: ${e.message}\n`);
    process.exitCode = 1;
  } finally {
    await sql.end();
  }
} else {
  process.stderr.write(`가짜 CLI 가 모르는 명령: ${args.join(" ")}\n`);
  process.exitCode = 2;
}
