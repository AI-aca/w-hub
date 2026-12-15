// DB 에 닿는 시험 파일·시험 서버(serve.ts)가 맨 앞에서 가져온다(#169 확인 검수 N1 — 어느 폴더에서 돌려도 막히게).
// deno 는 돌리는 폴더(cwd)의 deno.json 으로 "postgres" 를 푼다. tests/server · tests/migrate · tests/local 의 deno.json 은 pg_guard.ts 로 돌리지만,
// 저장소 맨 위(package.json → node_modules 의 진짜 postgres)나 tools/migrate · supabase/functions/api(진짜 npm:postgres)에서 돌리면 pg_guard 를 비켜 간다.
//   ① pg_guard.ts 는 상대 경로로 가져오므로 폴더와 상관없이 늘 돈다 — 가져오는 순간 환경 변수 확인 + 시험 DB 표지 확인(db_local.mjs).
//   ② 이 폴더의 "postgres" 가 그 pg_guard 와 같은 것인지 본다. 다르면(진짜 postgres 로 풀림) 시험 파일·서버 함수(lib/db.ts)가 만들 클라이언트가
//      접속 값 확인(optionsBad)을 거치지 않으므로, 아무것도 하기 전에 3 으로 멈춘다.
// 시험 파일 안의 다른 가져오기보다 먼저 두어야 한다(가져오기는 적힌 차례로 실행된다).
import guarded from "./pg_guard.ts";
import here from "postgres";

if ((here as unknown) !== (guarded as unknown)) {
  console.error(
    "guard_first.ts: 이 폴더의 deno.json 이 \"postgres\" 를 시험 DB 지킴이(tests/local/pg_guard.ts)로 돌리지 않습니다. 아무것도 하지 않고 멈춥니다 — " +
      "서버 시험은 tests/server, 옮겨 오기 시험은 tests/migrate, 시험 서버는 tests/local 폴더에서 돌리세요.",
  );
  Deno.exit(3);
}
