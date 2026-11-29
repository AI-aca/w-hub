#!/usr/bin/env bash
# Windows PC 시험 준비(npm run setup:win). 관리자 권한 없이, 저장소와 사용자 캐시(%LOCALAPPDATA%) 밖은 건드리지 않는다.
#   1) Postgres 16 실행 파일을 npm 저장소에서 받아 %LOCALAPPDATA%\whub-test 에 풀고(처음 한 번)
#   2) 시험 DB 를 새로 만들어 localhost:5433 으로 켠다(다시 돌리면 지우고 새로)
#   3) 화면 시험용 chromium 을 받는다(%LOCALAPPDATA%\ms-playwright)
# Linux(CI·서버)는 이 파일을 쓰지 않는다: CI 는 Postgres 서비스 + psql, Linux PC 는 tests/local/db_up.sh.
set -euo pipefail
case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) ;; *) echo "Windows(Git Bash) 전용입니다. Linux 는 tests/local/db_up.sh 를 쓰세요." >&2; exit 1 ;; esac
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
VER=16.14.0-beta.17
CACHE="$(cygpath -u "${WHUB_CACHE:-$LOCALAPPDATA/whub-test}")"
PGBIN="$CACHE/pg-$VER/package/native/bin"
DATA="$CACHE/data"

# npm run stop:win → 시험 DB 끄기(자료 폴더는 남김. 다음 setup:win 이 새로 만든다)
if [ "${1:-}" = stop ]; then
  if [ -x "$PGBIN/pg_ctl.exe" ] && "$PGBIN/pg_ctl.exe" -D "$DATA" status >/dev/null 2>&1; then "$PGBIN/pg_ctl.exe" -D "$DATA" stop -m fast >/dev/null && echo "시험 DB(5433)를 껐습니다."; else echo "켜진 시험 DB 가 없습니다."; fi
  exit 0
fi

if [ ! -x "$PGBIN/pg_ctl.exe" ]; then
  echo "== Postgres $VER 받기 → $CACHE"
  mkdir -p "$CACHE/pg-$VER"
  (cd "$CACHE/pg-$VER" && npm pack -q "@embedded-postgres/windows-x64@$VER" >/dev/null && tar xzf ./*.tgz && rm -f ./*.tgz)
fi

echo "== 시험 DB 새로 만들기(localhost:5433)"
"$PGBIN/pg_ctl.exe" -D "$DATA" stop -m fast >/dev/null 2>&1 || true
rm -rf "$DATA"
"$PGBIN/initdb.exe" -D "$DATA" -U postgres --auth=trust -E UTF8 --locale=C >/dev/null
# 출력·입력을 모두 떼어 둔다: 켜진 Postgres 가 이 명령의 출력 통로를 붙잡으면 '| tail' 같은 파이프가 끝나지 않는다.
if ! "$PGBIN/pg_ctl.exe" -D "$DATA" -o "-p 5433 -c listen_addresses=localhost" -l "$CACHE/pg.log" start -w >/dev/null 2>&1 </dev/null; then
  echo "Postgres 를 켜지 못했습니다(5433 포트를 다른 프로그램이 쓰는지 확인). 기록:" >&2; tail -20 "$CACHE/pg.log" >&2; exit 1
fi
node "$ROOT/tests/local/sql.mjs" -c "create role anon nologin; create role authenticated nologin;"

echo "== 화면 시험용 chromium"
(cd "$ROOT" && npx playwright install chromium)
echo "준비 끝. 다음: npm run verify   (다 쓰면 시험 DB 끄기: npm run stop:win)"
