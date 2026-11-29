#!/usr/bin/env node
// psql 이 없는 PC(Windows)용 최소 대체: db_reset.sh 가 쓰는 두 가지(-c "SQL", -f 파일)만 한다.
// 접속: PGHOST(기본 localhost) · PGPORT(기본 5433) · 사용자 postgres. 오류면 메시지를 내고 1 로 끝낸다.
import { readFileSync } from "node:fs";
import postgres from "postgres";

const [flag, arg] = process.argv.slice(2);
if (!["-c", "-f"].includes(flag) || !arg) {
  console.error("쓰는 법: node tests/local/sql.mjs -c \"SQL\" | -f 파일.sql");
  process.exit(2);
}
const host = !process.env.PGHOST || process.env.PGHOST.startsWith("/") ? "localhost" : process.env.PGHOST;
const sql = postgres({ host, port: Number(process.env.PGPORT ?? 5433), user: "postgres", database: "postgres", max: 1, onnotice: () => {} });
try {
  await sql.unsafe(flag === "-c" ? arg : readFileSync(arg, "utf8")).simple();
} catch (e) {
  console.error(`sql.mjs: ${flag === "-f" ? arg + ": " : ""}${e instanceof Error ? e.message : String(e)}`);
  process.exitCode = 1;
} finally {
  await sql.end();
}
