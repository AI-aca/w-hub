// 시험의 모든 DB 연결이 거치는 곳(항목 117 안전): tests/server · tests/migrate · tests/local 의 deno.json 이 "postgres" 를 이 파일로 돌린다.
//   그래서 서버 함수(handler.ts → lib/db.ts)·시험 파일이 postgres 를 가져오면 이 파일의 postgres 를 받는다. 규칙은 db_local.mjs 한 곳.
//   ① 가져오는 순간: 환경 변수(PGHOST·PGPORT·SUPABASE_DB_URL·PGSERVICE …) 확인 — deno test 를 db_reset.sh·slot.sh 없이 바로 돌려도 막힌다.
//   ② 클라이언트를 만들 때마다: postgres.js 가 실제로 접속에 쓸 값(sql.options — 호스트 목록·포트 목록·소켓 경로)을 첫 접속 전에 본다.
//      시험 파일이 환경 변수 대신 글자로 준 주소, postgres.js 가 주소를 읽는 방식(첫 @ · 여러 호스트)도 확인한 값과 같은 값으로 판정된다(#169 검수 Rv169 지적 2).
// 막지 않을 때는 진짜 postgres 를 그대로 부른다(형도 그대로 — postgres.Sql 등은 아래 이름 공간이 진짜 형을 가리킴).
import real from "npm:postgres@3.4.7";
import { envBad, optionsBad, outsideMsg } from "./db_local.mjs";

const early: string[] = envBad(Deno.env.toObject());
if (early.length) {
  console.error(outsideMsg("pg_guard.ts", early));
  Deno.exit(3);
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
