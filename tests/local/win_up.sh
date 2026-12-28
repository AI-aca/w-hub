#!/usr/bin/env bash
# Windows PC 시험 준비(npm run setup:win). 관리자 권한 없이, 저장소와 사용자 캐시(%LOCALAPPDATA%) 밖은 건드리지 않는다.
#   1) Postgres 16 실행 파일을 npm 저장소에서 받아 %LOCALAPPDATA%\whub-test 에 풀고(처음 한 번)
#   2) 시험 DB 를 새로 만들어 localhost:5433 으로 켠다(다시 돌리면 지우고 새로)
#   3) 화면 시험용 chromium 을 받는다(%LOCALAPPDATA%\ms-playwright)
#   WHUB_TEST_DB_PIPE=1 이면 시험 DB 를 이름 있는 파이프로도 잇는다(tests/local/db_pipe.mjs — deno 의 소켓이 느린 PC 용, 기본은 꺼짐).
#   이미 켜 둔 시험 DB 에 파이프만 더하기(자료는 그대로): WHUB_TEST_SLOT=<자리> bash tests/local/win_up.sh pipe
# Linux(CI·서버)는 이 파일을 쓰지 않는다: CI 는 Postgres 서비스 + psql, Linux PC 는 tests/local/db_up.sh.
set -euo pipefail
case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) ;; *) echo "Windows(Git Bash) 전용입니다. Linux 는 tests/local/db_up.sh 를 쓰세요." >&2; exit 1 ;; esac
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
VER=16.14.0-beta.17
CACHE="$(cygpath -u "${WHUB_CACHE:-$LOCALAPPDATA/whub-test}")"
PGBIN="$CACHE/pg-$VER/package/native/bin"
# 포트 묶음(WHUB_TEST_SLOT, tests/local/slot.sh — 이 PC 에서는 값이 꼭 있어야 함): 0(기본)은 5433 · data 폴더 그대로, 1·2·3 은 다른 포트·자료 폴더(data-slot1 등)라 같은 PC 에서 시험 DB 를 여러 개 띄울 수 있다.
# 끄기(stop)는 DB 에 접속하지 않으므로 주소 확인을 건너뛴다(#169 검수 Rv169 '막지 않아도 될 것')
[ "${1:-}" = stop ] && export WHUB_SLOT_NO_DB=1
# shellcheck source=slot.sh
source "$ROOT/tests/local/slot.sh"
[ "$WHUB_TEST_SLOT" = 0 ] || WHUB_PG_DATA="${WHUB_PG_DATA:-$CACHE/data-slot$WHUB_TEST_SLOT}"
# 같은 PC 의 다른 시험 DB 와 겹치지 않게 포트·자료 폴더를 바꿀 수 있다(PGPORT, WHUB_PG_DATA). 기본은 5433 · %LOCALAPPDATA%\whub-test\data.
PORT="${PGPORT:-5433}"
DATA="$(cygpath -u "${WHUB_PG_DATA:-$CACHE/data}")"
PGLOG="$CACHE/pg.log"; [ -n "${WHUB_PG_DATA:-}" ] && PGLOG="$DATA.log"

# npm run stop:win → 시험 DB 끄기(자료 폴더는 남김. 다음 setup:win 이 새로 만든다)
if [ "${1:-}" = stop ]; then
  if [ -x "$PGBIN/pg_ctl.exe" ] && "$PGBIN/pg_ctl.exe" -D "$DATA" status >/dev/null 2>&1; then "$PGBIN/pg_ctl.exe" -D "$DATA" stop -m fast >/dev/null && echo "시험 DB($PORT)를 껐습니다."; else echo "켜진 시험 DB 가 없습니다."; fi
  node "$ROOT/tests/local/db_pipe.mjs" stop "$PORT" # 이 자리(포트)의 파이프가 켜져 있을 때만 끄고 알린다
  exit 0
fi
if [ "${1:-}" = pipe ]; then
  slot_db_own || { echo "DB $PORT 가 이 자리(WHUB_TEST_SLOT=$WHUB_TEST_SLOT)의 자료 폴더에서 켠 DB 가 아닙니다(꺼져 있거나 남의 것). 파이프를 켜지 않습니다." >&2; exit 1; }
  exec node "$ROOT/tests/local/db_pipe.mjs" start "$PORT"
fi

if [ ! -x "$PGBIN/pg_ctl.exe" ]; then
  echo "== Postgres $VER 받기 → $CACHE"
  mkdir -p "$CACHE/pg-$VER"
  (cd "$CACHE/pg-$VER" && npm pack -q "@embedded-postgres/windows-x64@$VER" >/dev/null && tar xzf ./*.tgz && rm -f ./*.tgz)
fi

echo "== 시험 DB 새로 만들기(localhost:$PORT)"
"$PGBIN/pg_ctl.exe" -D "$DATA" status >/dev/null 2>&1 || slot_busy "$PORT" || exit 1
"$PGBIN/pg_ctl.exe" -D "$DATA" stop -m fast >/dev/null 2>&1 || true
rm -rf "$DATA"
"$PGBIN/initdb.exe" -D "$DATA" -U postgres --auth=trust -E UTF8 --locale=C >/dev/null
# 출력·입력을 모두 떼어 둔다: 켜진 Postgres 가 이 명령의 출력 통로를 붙잡으면 '| tail' 같은 파이프가 끝나지 않는다.
if ! "$PGBIN/pg_ctl.exe" -D "$DATA" -o "-p $PORT -c listen_addresses=localhost" -l "$PGLOG" start -w >/dev/null 2>&1 </dev/null; then
  echo "Postgres 를 켜지 못했습니다($PORT 포트를 다른 프로그램이 쓰는지 확인). 기록:" >&2; tail -20 "$PGLOG" >&2; exit 1
fi
node "$ROOT/tests/local/sql.mjs" -c "create role anon nologin; create role authenticated nologin;"
if [ "${WHUB_TEST_DB_PIPE:-}" = 1 ]; then node "$ROOT/tests/local/db_pipe.mjs" start "$PORT" || true; fi

echo "== 화면 시험용 chromium"
(cd "$ROOT" && npx playwright install chromium)
echo "준비 끝(포트 묶음 $WHUB_TEST_SLOT, DB $PORT). 다음: npm run verify   (다 쓰면 시험 DB 끄기: npm run stop:win · 묶음을 바꿨으면 같은 WHUB_TEST_SLOT 으로)"
