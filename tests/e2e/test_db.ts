// 화면 시험이 시험 DB 에 직접 붙는 한 곳(#169 확인 검수 N4·지적 5): 명세마다 PGHOST·PGPORT 로 따로 만들던 접속을 이것으로.
// 확인한 값과 접속에 쓰는 값이 같다 — db_reset.sh(sql.mjs)와 같은 resolve(환경 변수) 값으로만 붙고, 클라이언트를 만든 직후 postgres 가 쓸 값(sql.options)을 다시 본다.
// 처음 부를 때 한 번 같은 값의 DB 에서 시험 DB 표지를 본다(sql.mjs --test-db — 지우기 직전 확인과 같은 규칙, db_local.mjs markBad).
// 표지가 없고 표가 있는 DB(예: localhost 로 포트를 전달한 다른 DB)면 한 줄도 쓰기 전에 오류로 멈춘다. 규칙은 tests/local/db_local.mjs 한 곳.
import { execFileSync } from "node:child_process";
import postgres from "postgres";
import { envBad, optionsBad, outsideMsg, resolve } from "../local/db_local.mjs";

const SQL_MJS = `${import.meta.dirname}/../local/sql.mjs`;
const marked = new Set<string>();

/** env 는 시험(db_guard.spec)이 바꿔 넣을 때만. opts = postgres 설정(max 등 — 주소 칸은 받지 않음) */
export function testDb(opts: { max?: number } = {}, env: NodeJS.ProcessEnv = process.env): postgres.Sql {
  const to = resolve(env);
  if (!to) throw new Error(outsideMsg("test_db.ts", envBad(env)));
  const key = `${to.host}:${to.port}/${to.database}`;
  if (!marked.has(key)) {
    try { execFileSync("node", [SQL_MJS, "--test-db", "-c", "select 1"], { env, encoding: "utf8", stdio: "pipe" }); }
    catch (e) { throw new Error(`test_db.ts: 시험 DB 확인에 걸려 붙지 않습니다 — ${String((e as { stderr?: string }).stderr ?? e).trim()}`); }
    marked.add(key);
  }
  const sql = postgres({ host: to.host, port: to.port, database: to.database, user: "postgres", max: opts.max ?? 1, onnotice: () => {} });
  const bad = optionsBad(sql.options);
  if (bad.length) { void sql.end({ timeout: 0 }); throw new Error(outsideMsg("test_db.ts", bad)); }
  return sql;
}
