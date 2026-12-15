// 시험의 모든 DB 연결이 거치는 곳(항목 117 안전): tests/server · tests/migrate · tests/local 의 deno.json 이 "postgres" 를 이 파일로 돌린다.
//   그래서 서버 함수(handler.ts → lib/db.ts)·시험 파일이 postgres 를 가져오면 이 파일의 postgres 를 받는다. 규칙은 db_local.mjs 한 곳.
//   ① 가져오는 순간: 환경 변수(PGHOST·PGPORT·SUPABASE_DB_URL·PGSERVICE …) 확인 — deno test 를 db_reset.sh·slot.sh 없이 바로 돌려도 막힌다.
//   ①-2 같은 때 한 번: 환경 변수가 가리키는 DB(resolve — sql.mjs·db_reset 과 같은 값)에 붙어 시험 DB 표지를 본다(#169 확인 검수 지적 5 남은 것, db_local.mjs markBad).
//      localhost 로 포트를 전달한 다른 DB(표지 없음 + 표 있음)면 시험 파일·서버 함수가 한 줄도 쓰기 전에 멈춘다. 파일 49개를 하나하나 고치지 않고 여기 한 곳에서.
//   ② 클라이언트를 만들 때마다: postgres.js 가 실제로 접속에 쓸 값(sql.options — 호스트 목록·포트 목록·소켓 경로)을 첫 접속 전에 본다.
//      시험 파일이 환경 변수 대신 글자로 준 주소, postgres.js 가 주소를 읽는 방식(첫 @ · 여러 호스트)도 확인한 값과 같은 값으로 판정된다(#169 검수 Rv169 지적 2).
// 어느 폴더에서 돌려도 이 파일을 거치게: DB 에 닿는 시험 파일·serve.ts 는 맨 앞에서 guard_first.ts 를 가져온다(그 폴더의 deno.json 이 "postgres" 를 이 파일로 돌리지 않으면 멈춤, N1).
// 막지 않을 때는 진짜 postgres 를 그대로 부른다(형도 그대로 — postgres.Sql 등은 아래 이름 공간이 진짜 형을 가리킴).
import real from "npm:postgres@3.4.7";
import { envBad, markBad, optionsBad, outsideMsg, resolve, storageBad } from "./db_local.mjs";

const ENV = Deno.env.toObject();
const early: string[] = [...envBad(ENV), ...storageBad(ENV)]; // 파일 저장소 주소도(N8 — 서버 함수가 SUPABASE_URL 로 요청)
if (early.length) {
  console.error(outsideMsg("pg_guard.ts", early));
  Deno.exit(3);
}
{
  const to = resolve(ENV)!;
  // deno-lint-ignore no-explicit-any
  const s = (real as any)({ host: to.host, port: to.port, database: to.database, user: "postgres", max: 1, onnotice: () => {} }) as real.Sql<any>;
  const bad: string[] = optionsBad((s as unknown as { options: unknown }).options);
  let why = "";
  try { why = bad.length ? outsideMsg("pg_guard.ts", bad) : await markBad(s, to.database); }
  catch (e) { why = `pg_guard.ts: 시험 DB(${to.host}:${to.port}/${to.database})에 붙지 못해 표지를 보지 못했습니다(${e instanceof Error ? e.message : String(e)}).`; }
  await s.end({ timeout: 5 });
  if (why) {
    console.error(why.startsWith("pg_guard.ts") ? why : `pg_guard.ts: ${to.host}:${to.port} — ${why}`);
    Deno.exit(3);
  }
}

// deno-lint-ignore no-explicit-any
function postgres(a?: any, b?: any): real.Sql<any> {
  // deno-lint-ignore no-explicit-any
  const sql = (real as any)(a, b) as real.Sql<any>;
  const bad: string[] = optionsBad((sql as unknown as { options: unknown }).options);
  if (bad.length) {
    console.error(outsideMsg("pg_guard.ts", bad));
    Deno.exit(3);
  }
  return sql;
}
Object.assign(postgres, real);
declare namespace postgres {
  // deno-lint-ignore ban-types
  export type Sql<T extends Record<string, unknown> = {}> = real.Sql<T>;
  // deno-lint-ignore ban-types
  export type TransactionSql<T extends Record<string, unknown> = {}> = real.TransactionSql<T>;
  export type Options<T extends Record<string, real.PostgresType>> = real.Options<T>;
  // deno-lint-ignore no-explicit-any
  export type PostgresType<T = any> = real.PostgresType<T>;
}
export default postgres;
