// 시험의 모든 DB 연결이 거치는 곳(항목 117 안전): tests/server · tests/migrate · tests/local 의 deno.json 이 "postgres" 를 이 파일로 돌린다.
//   그래서 서버 함수(handler.ts → lib/db.ts)·시험 파일·옮겨 오기 도구가 postgres 를 가져오는 순간, 연결하기 전에 주소를 본다.
//   deno test 를 db_reset.sh·slot.sh 없이 바로 돌려도 막힌다. 규칙은 db_local.mjs 한 곳.
// 이 파일은 postgres 를 그대로 다시 내보낸다(이름·형 모두) — 막지 않을 때는 아무것도 바뀌지 않는다.
import { outside, outsideMsg } from "./db_local.mjs";

const bad: string[] = outside(Deno.env.toObject());
if (bad.length) {
  console.error(outsideMsg("pg_guard.ts", bad));
  Deno.exit(3);
}

export { default } from "npm:postgres@3.4.7";
