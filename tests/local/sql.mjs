#!/usr/bin/env node
// psql 이 없는 PC(Windows)용 최소 대체: db_reset.sh 가 쓰는 두 가지(-c "SQL", -f 파일)만 한다.
// 접속: PGHOST(기본 localhost) · PGPORT(기본 5433) · 사용자 postgres. 오류면 메시지를 내고 1 로 끝낸다.
// 시험 DB 는 이 PC 안만(항목 117 안전, 규칙은 db_local.mjs 한 곳): 바깥 주소면 아무 데도 접속하지 않고 3 으로 끝낸다.
//   `node tests/local/sql.mjs --check` = 확인만(slot.sh 가 source 될 때 · db_reset.sh 가 지우기 전에 부름).
import { readFileSync } from "node:fs";
import { outside, outsideMsg } from "./db_local.mjs";

const [flag, arg] = process.argv.slice(2);
const bad = outside(process.env);
if (bad.length) {
  console.error(outsideMsg("sql.mjs", bad));
  process.exit(3);
}
if (flag === "--check") process.exit(0);
if (!["-c", "-f"].includes(flag) || !arg) {
  console.error("쓰는 법: node tests/local/sql.mjs -c \"SQL\" | -f 파일.sql | --check");
  process.exit(2);
}
const { default: postgres } = await import("postgres");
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
