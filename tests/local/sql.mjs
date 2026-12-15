#!/usr/bin/env node
// psql 이 없는 PC(Windows)용 최소 대체: db_reset.sh 가 쓰는 두 가지(-c "SQL", -f 파일)만 한다.
// 접속: PGHOST(기본 localhost) · PGPORT(기본 5433) · 사용자 postgres. 오류면 메시지를 내고 1 로 끝낸다.
// 시험 DB 는 이 PC 안만(항목 117 안전): 시험이 쓰는 DB 주소(PGHOST·PGHOSTADDR·SUPABASE_DB_URL·DATABASE_URL)가 하나라도
//   localhost · 127.0.0.1 · ::1 · 유닉스 소켓 폴더(/…)가 아니면 아무 데도 접속하지 않고 3 으로 끝낸다.
//   이 규칙은 여기 한 곳에만 둔다 — slot.sh(source 될 때) · db_reset.sh(지우기 전) · serve.ts(켜질 때) · tools/*.sh 가 `node tests/local/sql.mjs --check` 로 부른다.
import { readFileSync } from "node:fs";

const LOCAL = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const localHost = (h) => h.split(",").every((x) => { const v = x.trim().toLowerCase(); return v === "" || v.startsWith("/") || LOCAL.has(v); });
/** 바깥 주소로 잡힌 변수 이름과 그 호스트(주소 전체는 비밀번호가 들 수 있어 내지 않는다) */
export function outside(env) {
  const bad = [];
  for (const k of ["PGHOST", "PGHOSTADDR"]) if (env[k] && !localHost(env[k])) bad.push(`${k}=${env[k]}`);
  for (const k of ["SUPABASE_DB_URL", "DATABASE_URL"]) {
    if (!env[k]) continue;
    let u;
    try { u = new URL(env[k]); } catch { bad.push(`${k}=(주소로 읽히지 않음)`); continue; }
    const hosts = [decodeURIComponent(u.hostname), ...u.searchParams.getAll("host"), ...u.searchParams.getAll("hostaddr")];
    if (!hosts.every(localHost)) bad.push(`${k} 의 호스트=${hosts.filter((h) => !localHost(h)).join(",")}`);
  }
  return bad;
}

const [flag, arg] = process.argv.slice(2);
const bad = outside(process.env);
if (bad.length) {
  console.error(`sql.mjs: 시험 DB 주소가 이 PC 밖입니다(${bad.join(" · ")}). 아무것도 하지 않고 멈춥니다 — 시험은 localhost 의 시험 DB 에만 합니다.`);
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
