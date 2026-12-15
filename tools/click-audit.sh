#!/usr/bin/env bash
# 누름 점검(항목 117) 한 번 돌리기: npm run audit:click
#   시험 DB 를 먼저 띄워 둔다(Windows: WHUB_TEST_SLOT=1 npm run setup:win · Linux: tests/local/db_up.sh). 이 명령은 그 DB 만 쓴다(실서버에 아무것도 보내지 않음).
#   하는 일: 시험 DB 에 느린 질의 기록 켜기(200ms 넘는 것) → 시험 서버 켜기 → tests/e2e/click_audit.spec.ts 만 돌리기 → 표(md) 만들기 → 시험 서버 끄기·기록 설정 되돌리기.
#   결과: test-results/click-audit/ (results.json · report.md · shots/). 바꿀 수 있는 것: CLICK_AUDIT_SETS(empty,normal,many) · CLICK_AUDIT_DEEP(normal) ·
#   CLICK_AUDIT_SERVER(many) · CLICK_AUDIT_ROLES(관리,입력,열람,원장 중 일부) · CLICK_AUDIT_OUT(결과 폴더).
#   같은 PC 의 다른 시험과 겹치지 않게 WHUB_TEST_SLOT=1·2·3 을 쓴다(tests/local/slot.sh).
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
WIN=""; case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) WIN=1; export PGHOST="${PGHOST:-localhost}" ;; esac
if [ -n "$WIN" ]; then DENO=("$ROOT/node_modules/deno/deno.exe"); else DENO=(npx deno); fi
# shellcheck source=../tests/local/slot.sh
source "$ROOT/tests/local/slot.sh"
export CLICK_AUDIT=1
export CLICK_AUDIT_OUT="${CLICK_AUDIT_OUT:-$ROOT/test-results/click-audit}"
export CLICK_AUDIT_HEAD="${CLICK_AUDIT_HEAD:-$(git rev-parse --short HEAD 2>/dev/null || echo nogit)}"
# 시험 DB 기록 파일(win_up.sh 와 같은 자리). 다른 PC 는 CLICK_AUDIT_PGLOG 로 준다
if [ -z "${CLICK_AUDIT_PGLOG:-}" ] && [ -n "$WIN" ]; then
  CACHE="$(cygpath -u "${WHUB_CACHE:-$LOCALAPPDATA/whub-test}")"
  if [ "$WHUB_TEST_SLOT" = 0 ]; then LOG="$CACHE/pg.log"; else LOG="$CACHE/data-slot$WHUB_TEST_SLOT.log"; fi
  [ -n "${WHUB_PG_DATA:-}" ] && LOG="$(cygpath -u "$WHUB_PG_DATA").log"
  export CLICK_AUDIT_PGLOG="$(cygpath -m "$LOG")"
fi
echo "== 포트 묶음 $WHUB_TEST_SLOT: DB $PGPORT · 시험 서버 $E2E_API_PORT/$E2E_SIGN_PORT/$E2E_JWKS_PORT · 화면 $E2E_WEB_PORT"
slot_busy "$E2E_API_PORT" "$E2E_SIGN_PORT" "$E2E_JWKS_PORT" "$E2E_WEB_PORT"
node tests/local/sql.mjs -c "select 1" || { echo "시험 DB($PGPORT)에 붙지 못했습니다. 먼저 시험 DB 를 띄우세요(WHUB_TEST_SLOT=$WHUB_TEST_SLOT npm run setup:win)." >&2; exit 1; }
SERVE_PID=""
cleanup() {
  if [ -n "$SERVE_PID" ]; then
    if [ -n "$WIN" ]; then MSYS_NO_PATHCONV=1 taskkill /F /T /PID "$(cat "/proc/$SERVE_PID/winpid" 2>/dev/null || echo 0)" >/dev/null 2>&1 || true
    else kill "$SERVE_PID" 2>/dev/null || true; fi
  fi
  node tests/local/sql.mjs -c "alter system reset log_min_duration_statement" >/dev/null 2>&1 || true
  node tests/local/sql.mjs -c "select pg_reload_conf()" >/dev/null 2>&1 || true
}
trap cleanup EXIT
node tests/local/sql.mjs -c "alter system set log_min_duration_statement = 200"
node tests/local/sql.mjs -c "select pg_reload_conf()"
bash tests/local/db_reset.sh
mkdir -p "$CLICK_AUDIT_OUT"
(cd tests/local && exec "${DENO[@]}" run -A serve.ts) > "$CLICK_AUDIT_OUT/serve.log" 2>&1 &
SERVE_PID=$!
for _ in $(seq 1 30); do curl -sf -X POST "localhost:$E2E_API_PORT/api" -d '{"action":"config"}' >/dev/null && break; sleep 1; done
rc=0
# 화면 콘솔 글이 많아 기록 파일로 보내고 끝만 보여 준다. 시험 도구의 산출 폴더는 따로(기본 test-results 를 통째로 비우면 이 결과·기록도 지워진다)
npx playwright test -c tests/e2e/playwright.config.ts click_audit.spec.ts --reporter=list --output "$CLICK_AUDIT_OUT/pw" > "$CLICK_AUDIT_OUT/playwright.log" 2>&1 || rc=$?
grep -E "✓|✘|ok [0-9]|x [0-9]|passed|failed|Error" "$CLICK_AUDIT_OUT/playwright.log" | tail -20 || true
node tools/click-audit-report.mjs "$CLICK_AUDIT_OUT/results.json" "$CLICK_AUDIT_OUT/report.md" || rc=$?
echo "== 결과: $CLICK_AUDIT_OUT (report.md · results.json · shots/)"
exit "$rc"
