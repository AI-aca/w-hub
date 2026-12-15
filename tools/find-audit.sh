#!/usr/bin/env bash
# 찾기 시험(항목 117) 한 번 돌리기: npm run audit:find
#   "처음 보는 사람이 하려는 일을 바로 찾는가"를 잰다. 일 목록 = tools/find-audit/tasks.json, 도구 = tests/e2e/find_audit.spec.ts, 표 = tools/find-audit-report.mjs.
#   시험 DB 를 먼저 띄워 둔다(Windows: WHUB_TEST_SLOT=1 npm run setup:win · Linux: tests/local/db_up.sh). 이 명령은 그 DB 만 쓴다(실서버에 아무것도 보내지 않음).
#   실행 뼈대는 누름 점검(tools/click-audit.sh)과 같다: 포트 확인 → DB 비우기 → 시험 서버 켜기 → 시험 하나만 → 표 → 서버 끄기.
#   결과: test-results/find-audit/ (results.json · report.md). 끝 코드 = 흠 개수(250 에서 멈춤, 기준선 없음).
#   바꿀 수 있는 것: FIND_AUDIT_WIDTHS(1440,390) · FIND_AUDIT_DEPTH(4, 이 수까지 눌러 닿는 화면을 모음) · FIND_AUDIT_ONLY(일 id 몇 개) · FIND_AUDIT_OUT.
#   같은 PC 의 다른 시험과 겹치지 않게 WHUB_TEST_SLOT=1·2·3 을 쓴다(tests/local/slot.sh).
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
WIN=""; case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) WIN=1; export PGHOST="${PGHOST:-localhost}" ;; esac
if [ -n "$WIN" ]; then DENO=("$ROOT/node_modules/deno/deno.exe"); else DENO=(npx deno); fi
# shellcheck source=../tests/local/slot.sh
source "$ROOT/tests/local/slot.sh"
export FIND_AUDIT=1
export FIND_AUDIT_OUT="${FIND_AUDIT_OUT:-$ROOT/test-results/find-audit}"
export FIND_AUDIT_HEAD="${FIND_AUDIT_HEAD:-$(git rev-parse --short HEAD 2>/dev/null || echo nogit)}"
echo "== 포트 묶음 $WHUB_TEST_SLOT: DB $PGPORT · 시험 서버 $E2E_API_PORT/$E2E_SIGN_PORT/$E2E_JWKS_PORT · 화면 $E2E_WEB_PORT"
slot_busy "$E2E_API_PORT" "$E2E_SIGN_PORT" "$E2E_JWKS_PORT" "$E2E_WEB_PORT"
node tests/local/sql.mjs -c "select 1" || { echo "시험 DB($PGPORT)에 붙지 못했습니다. 먼저 시험 DB 를 띄우세요(WHUB_TEST_SLOT=$WHUB_TEST_SLOT npm run setup:win)." >&2; exit 1; }
SERVE_PID=""
cleanup() {
  [ -z "$SERVE_PID" ] && return
  if [ -n "$WIN" ]; then MSYS_NO_PATHCONV=1 taskkill /F /T /PID "$(cat "/proc/$SERVE_PID/winpid" 2>/dev/null || echo 0)" >/dev/null 2>&1 || true
  else kill "$SERVE_PID" 2>/dev/null || true; fi
}
trap cleanup EXIT
bash tests/local/db_reset.sh
mkdir -p "$FIND_AUDIT_OUT"
(cd tests/local && exec "${DENO[@]}" run -A serve.ts) > "$FIND_AUDIT_OUT/serve.log" 2>&1 &
SERVE_PID=$!
for _ in $(seq 1 30); do curl -sf -X POST "localhost:$E2E_API_PORT/api" -d '{"action":"config"}' >/dev/null && break; sleep 1; done
rc=0
npx playwright test -c tests/e2e/playwright.config.ts find_audit.spec.ts --reporter=list --output "$FIND_AUDIT_OUT/pw" > "$FIND_AUDIT_OUT/playwright.log" 2>&1 || rc=$?
grep -E "✓|✘|ok [0-9]|x [0-9]|passed|failed|Error" "$FIND_AUDIT_OUT/playwright.log" | tail -20 || true
[ "$rc" = 0 ] || { echo "찾기 시험이 끝까지 돌지 못했습니다(기록: $FIND_AUDIT_OUT/playwright.log)." >&2; exit 254; }
node tools/find-audit-report.mjs "$FIND_AUDIT_OUT/results.json" "$FIND_AUDIT_OUT/report.md" || rc=$?
echo "== 결과: $FIND_AUDIT_OUT/report.md (흠 $rc)"
exit "$rc"
