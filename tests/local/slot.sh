#!/usr/bin/env bash
# 시험 포트 묶음(슬롯). tools/verify.sh · tests/local/win_up.sh 가 source 한다(tests/local/ports.mjs 와 같은 규칙).
#   WHUB_TEST_SLOT=0(CI 는 값이 없어도 0) → 지금과 똑같은 포트(DB 5433 · 시험 서버 8000/8099/8098 · 화면 5199 · 가짜 서버 8090~8104).
#   WHUB_TEST_SLOT=1~7       → 모든 포트를 슬롯×200 만큼 옮긴다(예: 슬롯 1 = DB 5633 · 8200/8299/8298 · 5399 · 8290~8304).
#   4~7 은 화면 시험·점검 도구(npm run audit:click 등)용이다. 서버 시험의 가짜 서버 포트(tests/local/ports.mjs)는 아직 0~3 만 받는다.
# 이미 환경 변수로 준 포트(PGPORT 등)는 그대로 둔다.
# 이 PC(CI 표시가 없음)에서는 WHUB_TEST_SLOT 이 비어 있으면 자리 0 으로 떨어지지 않고 멈춘다 — 자리 0 은 남이 쓰는 기본 자리라
#   값을 빠뜨린 실행이 남의 시험 DB 를 지울 수 있다(항목 117 사고). 자리 0 을 쓰려면 WHUB_TEST_SLOT=0 을 적는다. CI(CI 표시 있음)는 값 없이 0.
#   Playwright 쪽 같은 규칙: tests/e2e/urls.ts
if [ -z "${WHUB_TEST_SLOT:-}" ] && [ -z "${CI:-}" ]; then
  echo "자리 값이 없습니다: WHUB_TEST_SLOT(0~7)을 주세요(예: WHUB_TEST_SLOT=1). 기본 자리 0 을 쓰려면 WHUB_TEST_SLOT=0 을 적습니다." >&2
  case $- in *i*) return 1 ;; *) exit 1 ;; esac
fi
WHUB_TEST_SLOT="${WHUB_TEST_SLOT:-0}"
case "$WHUB_TEST_SLOT" in 0|1|2|3|4|5|6|7) ;; *) echo "WHUB_TEST_SLOT 은 0~7 중 하나여야 합니다(지금: $WHUB_TEST_SLOT)." >&2; exit 1 ;; esac
export WHUB_TEST_SLOT
SLOT_OFFSET=$((WHUB_TEST_SLOT * 200))
export PGPORT="${PGPORT:-$((5433 + SLOT_OFFSET))}"
export SUPABASE_DB_URL="${SUPABASE_DB_URL:-postgres://postgres@127.0.0.1:$PGPORT/postgres}"
# 시험 DB 주소가 이 PC 밖(PGHOST·PGPORT·SUPABASE_DB_URL·PGSERVICE 등)이면 source 한 스크립트째 멈춘다(규칙은 sql.mjs --check 한 곳).
#   DB 에 접속하지 않는 일(시험 DB 끄기 npm run stop:win)은 WHUB_SLOT_NO_DB=1 로 건너뛴다. 대화형 셸에서 source 했으면 셸을 닫지 않고 돌아간다(return).
if [ "${WHUB_SLOT_NO_DB:-}" != 1 ] && ! node "$(dirname "${BASH_SOURCE[0]}")/sql.mjs" --check; then
  case $- in *i*) return 3 ;; *) exit 3 ;; esac
fi
export E2E_API_PORT="${E2E_API_PORT:-$((8000 + SLOT_OFFSET))}"
export E2E_SIGN_PORT="${E2E_SIGN_PORT:-$((8099 + SLOT_OFFSET))}"
export E2E_JWKS_PORT="${E2E_JWKS_PORT:-$((8098 + SLOT_OFFSET))}"
export E2E_WEB_PORT="${E2E_WEB_PORT:-$((5199 + SLOT_OFFSET))}"
# 서버 시험 가짜 서버 포트(시험 파일마다 기본값이 다름 → tests/local/ports.mjs 가 같은 몫만큼 옮긴다)
SLOT_FAKE_PORTS="$(seq $((8090 + SLOT_OFFSET)) $((8104 + SLOT_OFFSET)) | tr '\n' ' ')"

# slot_db_own → 이 묶음의 DB 포트(PGPORT)에 떠 있는 DB 가 이 묶음의 자료 폴더(win_up.sh 와 같은 규칙: WHUB_PG_DATA 또는
#   %LOCALAPPDATA%\whub-test\data · data-slotN)에서 켜진 것이면 0. 그 폴더의 postmaster.pid 가 같은 포트를 적고, 그 번호의 postgres 가 살아 있어야 한다.
#   DB 에 접속하지 않고 판단한다(남의 DB 에는 붙지 않는다). Windows(Git Bash) 전용 — 그 밖에서는 늘 1.
slot_db_own() {
  case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) ;; *) return 1 ;; esac
  local cache data pid port
  cache="$(cygpath -u "${WHUB_CACHE:-$LOCALAPPDATA/whub-test}")"
  if [ -n "${WHUB_PG_DATA:-}" ]; then data="$(cygpath -u "$WHUB_PG_DATA")"; elif [ "$WHUB_TEST_SLOT" = 0 ]; then data="$cache/data"; else data="$cache/data-slot$WHUB_TEST_SLOT"; fi
  [ -f "$data/postmaster.pid" ] || return 1
  pid="$(sed -n 1p "$data/postmaster.pid" | tr -d '\r ')"; port="$(sed -n 4p "$data/postmaster.pid" | tr -d '\r ')"
  [ "$port" = "$PGPORT" ] && [ -n "$pid" ] || return 1
  MSYS_NO_PATHCONV=1 tasklist /FI "PID eq $pid" /NH 2>/dev/null | grep -qi postgres
}

# slot_busy <포트...> → 쓰는 중인 포트를 알리고 1(멈춤). 모두 비면 0.
#   Windows 에서는 DB 포트(PGPORT)도 본다: 이 묶음의 자료 폴더에서 켠 DB(slot_db_own)가 아닌데 그 포트가 쓰이고 있으면 남의 DB 로 보고 멈춘다.
slot_busy() {
  local busy ports=("$@")
  case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) slot_db_own || ports+=("$PGPORT") ;; esac
  busy="$(node "$(dirname "${BASH_SOURCE[0]}")/ports_free.mjs" "${ports[@]}")" || {
    echo "시험 포트가 이미 쓰이고 있습니다: $busy" >&2
    echo "같은 PC 에서 다른 전체 시험이 이 묶음(WHUB_TEST_SLOT=$WHUB_TEST_SLOT)을 쓰는 중일 수 있습니다. 끝나기를 기다리거나 다른 묶음(WHUB_TEST_SLOT=1~7)으로 돌리세요." >&2
    return 1
  }
}

# slot_kill_left → 이 묶음의 화면·시험 서버 포트(E2E_WEB_PORT · E2E_API_PORT · E2E_SIGN_PORT · E2E_JWKS_PORT)를 듣고 있는 것과
#   이 묶음의 화면 포트에 붙어 있는 브라우저를 끈다(점검 도구가 시간 한도 등으로 끊겨 화면 서버·브라우저가 남는 것을 정리 — 1번째 묶음 958e511 에서 남음).
#   다른 묶음의 포트·DB 는 건드리지 않는다. Windows(Git Bash) 전용 — 그 밖에서는 아무것도 하지 않는다.
#   브라우저는 상대 주소가 이 PC(127.0.0.1 · [::1])일 때만 고른다 — 바깥 서버의 같은 번호 포트에 붙은 다른 프로그램은 끄지 않는다.
slot_kill_left() {
  case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) ;; *) return 0 ;; esac
  local pids p
  pids="$(MSYS_NO_PATHCONV=1 netstat -ano 2>/dev/null | slot_left_pids)" || true
  for p in $pids; do MSYS_NO_PATHCONV=1 taskkill /F /T /PID "$p" >/dev/null 2>&1 || true; done
}
# slot_left_pids < netstat -ano 출력 → 끌 PID(한 줄에 하나). 자기 시험(audit_tool_self.spec.ts)이 netstat 견본으로 부른다
slot_left_pids() {
  awk -v ports=" $E2E_WEB_PORT $E2E_API_PORT $E2E_SIGN_PORT $E2E_JWKS_PORT " -v web="$E2E_WEB_PORT" '
    $1 == "TCP" { n = split($2, a, ":"); lp = a[n]; m = split($3, b, ":"); rp = b[m]; rh = substr($3, 1, length($3) - length(rp) - 1)
      if ($4 == "LISTENING" && index(ports, " " lp " ")) print $5
      else if ($4 == "ESTABLISHED" && rp == web && (rh == "127.0.0.1" || rh == "[::1]")) print $5 }' | tr -d '\r' | sort -u | grep -v '^0$'
}
