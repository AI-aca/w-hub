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
# 같은 PC 의 다른 시험 DB 와 겹치지 않게 포트·자료 폴더를 바꿀 수 있다(PGPORT, WHUB_PG_DATA). 기본은 5433 · %LOCALAPPDATA%\whub-test\data.
PORT="${PGPORT:-5433}"
DATA="$(cygpath -u "${WHUB_PG_DATA:-$CACHE/data}")"
PGLOG="$CACHE/pg.log"; [ -n "${WHUB_PG_DATA:-}" ] && PGLOG="$DATA.log"
# WHUB_NO_DOWNLOAD=1(CI·PC 실행기): 아무것도 내려받지 않는다. Postgres 실행 파일이 없으면 멈추고, chromium 받기는 건너뛴다.
NODL="${WHUB_NO_DOWNLOAD:-}"

# npm run stop:win → 시험 DB 끄기(자료 폴더는 남김. 다음 setup:win 이 새로 만든다)
if [ "${1:-}" = stop ]; then
  if [ -x "$PGBIN/pg_ctl.exe" ] && "$PGBIN/pg_ctl.exe" -D "$DATA" status >/dev/null 2>&1; then "$PGBIN/pg_ctl.exe" -D "$DATA" stop -m fast >/dev/null && echo "시험 DB($PORT)를 껐습니다."; else echo "켜진 시험 DB 가 없습니다."; fi
  exit 0
fi

if [ ! -x "$PGBIN/pg_ctl.exe" ]; then
  if [ -n "$NODL" ]; then echo "Postgres 실행 파일이 없습니다($PGBIN). 먼저 이 PC 에서 npm run setup:win 을 한 번 하세요(WHUB_NO_DOWNLOAD=1 이라 받지 않음)." >&2; exit 1; fi
  echo "== Postgres $VER 받기 → $CACHE"
  mkdir -p "$CACHE/pg-$VER"
  (cd "$CACHE/pg-$VER" && npm pack -q "@embedded-postgres/windows-x64@$VER" >/dev/null && tar xzf ./*.tgz && rm -f ./*.tgz)
fi

echo "== 시험 DB 새로 만들기(localhost:$PORT)"
"$PGBIN/pg_ctl.exe" -D "$DATA" stop -m fast >/dev/null 2>&1 || true
rm -rf "$DATA"
"$PGBIN/initdb.exe" -D "$DATA" -U postgres --auth=trust -E UTF8 --locale=C >/dev/null
# 출력·입력을 모두 떼어 둔다: 켜진 Postgres 가 이 명령의 출력 통로를 붙잡으면 '| tail' 같은 파이프가 끝나지 않는다.
if ! "$PGBIN/pg_ctl.exe" -D "$DATA" -o "-p $PORT -c listen_addresses=localhost" -l "$PGLOG" start -w >/dev/null 2>&1 </dev/null; then
  echo "Postgres 를 켜지 못했습니다($PORT 포트를 다른 프로그램이 쓰는지 확인). 기록:" >&2; tail -20 "$PGLOG" >&2; exit 1
fi
node "$ROOT/tests/local/sql.mjs" -c "create role anon nologin; create role authenticated nologin;"

if [ -z "$NODL" ]; then
  echo "== 화면 시험용 chromium"
  (cd "$ROOT" && npx playwright install chromium)
fi
echo "준비 끝. 다음: npm run verify   (다 쓰면 시험 DB 끄기: npm run stop:win)"
