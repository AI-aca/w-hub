#!/usr/bin/env node
// 시험 DB 에 SQL 을 보내는 한 길(psql 대신 — Windows 에는 psql 이 없고, Linux·CI 도 이 길로 같게). 쓰는 법:
//   node tests/local/sql.mjs -c "SQL"                     한 문장(묶음)
//   node tests/local/sql.mjs -f a.sql [-f b.sql …]        파일 여러 개를 한 접속으로(파일 하나가 실패해도 다음 파일로 — 오류는 알리고 끝 코드 1)
//   node tests/local/sql.mjs --test-db -c "drop …"        지우기 전에 같은 접속에서 붙은 DB 가 시험 DB 인지 표지로 확인(db_local.mjs TEST_MARK)
//   node tests/local/sql.mjs --check                      확인만(slot.sh · db_reset.sh · db_up.sh)
// 시험 DB 는 이 PC 안만(항목 117 안전, 규칙은 db_local.mjs 한 곳). 확인에 걸리면 아무 데도 접속하지 않고 3 으로 끝낸다.
//   접속은 환경 변수가 아니라 확인을 거친 값(resolve — 호스트·포트·DB 이름)만으로 하고, 클라이언트를 만든 뒤 첫 접속 전에 그 클라이언트가 쓸 값(sql.options)을 한 번 더 본다.
import { readFileSync } from "node:fs";
import { envBad, optionsBad, outsideMsg, resolve, TEST_MARK } from "./db_local.mjs";

const args = process.argv.slice(2);
const stop = (bad) => { console.error(outsideMsg("sql.mjs", bad)); process.exit(3); };
const bad = envBad(process.env);
if (bad.length) stop(bad);
if (args[0] === "--check") process.exit(0);
const testDb = args[0] === "--test-db";
const rest = testDb ? args.slice(1) : args;
const jobs = [];
for (let i = 0; i < rest.length; i += 2) {
  if (!["-c", "-f"].includes(rest[i]) || rest[i + 1] == null) { jobs.length = 0; break; }
  jobs.push([rest[i], rest[i + 1]]);
}
if (!jobs.length || (jobs.some(([k]) => k === "-c") && jobs.length > 1)) {
  console.error("쓰는 법: node tests/local/sql.mjs [--test-db] -c \"SQL\" | -f 파일.sql [-f 파일.sql …] | --check");
  process.exit(2);
}
const to = resolve(process.env);
if (!to) stop(envBad(process.env));
const { default: postgres } = await import("postgres");
const sql = postgres({ host: to.host, port: to.port, database: to.database, user: "postgres", max: 1, onnotice: () => {} });
const late = optionsBad(sql.options);
if (late.length) { await sql.end({ timeout: 0 }); stop(late); }
let code = 0;
try {
  if (testDb) {
    // 지우기 직전 표지 확인(Rv169 지적 5): 표지가 있으면 그대로, 없으면 사용자 표가 하나도 없는 새 DB 일 때만 표지를 단다
    const [m] = await sql`select current_setting(${TEST_MARK}, true) as v`;
    if (m.v !== "yes") {
      const [t] = await sql`select count(*)::int as n from pg_class c join pg_namespace s on s.oid = c.relnamespace
        where c.relkind in ('r', 'p') and s.nspname not in ('pg_catalog', 'information_schema') and s.nspname not like 'pg_toast%'`;
      if (t.n > 0) {
        console.error(`sql.mjs: 붙은 DB(${to.host}:${to.port}/${to.database})에 시험 DB 표지(${TEST_MARK})가 없고 표가 ${t.n}개 있습니다. 지우지 않고 멈춥니다. ` +
          "이 PC 의 시험 DB 라면 새로 만드세요(Windows: npm run setup:win · Linux: tests/local/db_up.sh).");
        process.exitCode = 3;
        await sql.end();
        process.exit(3);
      }
      await sql.unsafe(`alter database "${to.database.replace(/"/g, '""')}" set ${TEST_MARK} = 'yes'`);
    }
  }
  for (const [k, v] of jobs) {
    try { await sql.unsafe(k === "-c" ? v : readFileSync(v, "utf8")).simple(); }
    catch (e) { console.error(`sql.mjs: ${k === "-f" ? v + ": " : ""}${e instanceof Error ? e.message : String(e)}`); code = 1; }
  }
} finally {
  await sql.end();
}
process.exitCode = code;
