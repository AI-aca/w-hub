#!/usr/bin/env bash
# 찾기 시험(항목 117) 한 번 돌리기: npm run audit:find
#   "처음 보는 사람이 하려는 일을 바로 찾는가"를 잰다. 일 목록 = tools/find-audit/tasks.json, 도구 = tests/e2e/find_audit.spec.ts, 표 = tools/find-audit-report.mjs.
#   시험 DB 를 먼저 띄워 둔다(Windows: WHUB_TEST_SLOT=1 npm run setup:win · Linux: tests/local/db_up.sh). 이 명령은 그 DB 만 쓴다(실서버에 아무것도 보내지 않음).
#   실행 뼈대는 누름 점검(tools/click-audit.sh)과 같다: 포트 확인 → DB 비우기 → 시험 서버 켜기 → 시험 하나만 → 표 → 서버 끄기.
#   결과: test-results/find-audit/ (results.json · report.md · shots/ 닿지 못한 일의 가장 가까운 화면 사진). 끝 코드 = 흠이 있는 일 수(250 에서 멈춤, 기준선 없음).
#   바꿀 수 있는 것: FIND_AUDIT_WIDTHS(1440,390) · FIND_AUDIT_DEPTH(4, 이 수까지 눌러 닿는 화면을 모음) · FIND_AUDIT_ONLY(일 id 몇 개) · FIND_AUDIT_OUT.
#   FIND_AUDIT_HEAD(표에 적을 기준 커밋) · FIND_AUDIT_PREV(앞 회차 results.json — 주면 표에 나란히 적고, 모은 화면이 그 70% 아래인 묶음은 '재지 않음').
# 자리(WHUB_TEST_SLOT, 1~7)를 꼭 준다. 없거나 0 이면 멈춘다(자리 0 = DB 5433 은 다른 일꾼·전체 시험이 쓰는 기본 자리).
#   DB 는 그 자리의 자료 폴더에서 켠 것(WHUB_TEST_SLOT=n npm run setup:win)만 쓴다. 그 포트에 다른 DB 가 떠 있거나, 그 DB 에 다른 접속이 있으면 붙지 않고 멈춘다.
#   그 DB 는 통째로 지우고 새로 만든다(db_reset). 끝난 뒤 시험 DB 안의 가상 자료는 지우지 않는다(다음 db_reset 이나 setup:win 이 지운다).
# 이 도구는 읽기만 하는 화면 이동(메뉴·왼쪽 목록·탭·첫 줄)만 누르고 저장 단추는 누르지 않는다. 사진은 닿지 못한 일만 찍는다(가상 작업공간 이름이 보이므로 공유하지 않음).
#   주의(가리지 못하는 것): '이 자리 것'은 '이 자리 번호의 자료 폴더(%LOCALAPPDATA%\whub-test\data-slotN)에서 켠 DB'라는 뜻이다. 그 폴더는 작업 폴더가 달라도
#   PC 안에서 같이 쓴다. 다른 일꾼이 같은 자리 번호로 띄운 DB 가 접속 없이 쉬고 있으면 그 DB 를 지운다(다른 접속 확인과 db_reset 사이의 짧은 틈도 있다).
#   그러니 자리 번호는 총괄에게서 나눠 받은 것만 쓴다.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
case "${WHUB_TEST_SLOT:-}" in 1|2|3|4|5|6|7) ;; *) echo "WHUB_TEST_SLOT(1~7)을 주세요(지금: '${WHUB_TEST_SLOT:-}'). 자리 0(DB 5433)은 쓰지 않습니다. 예: WHUB_TEST_SLOT=1 npm run audit:find" >&2; exit 254 ;; esac
WIN=""; case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) WIN=1; export PGHOST="${PGHOST:-localhost}" ;; esac
[ -n "$WIN" ] || { echo "지금은 Windows(Git Bash) 시험 DB(setup:win)만 받습니다 — 그 DB 가 이 자리 것인지 확인할 수 있어야 해서." >&2; exit 254; }
if [ -n "$WIN" ]; then DENO=("$ROOT/node_modules/deno/deno.exe"); else DENO=(npx deno); fi
# shellcheck source=../tests/local/slot.sh
source "$ROOT/tests/local/slot.sh"
export FIND_AUDIT=1
export FIND_AUDIT_OUT="${FIND_AUDIT_OUT:-$ROOT/test-results/find-audit}"
export FIND_AUDIT_HEAD="${FIND_AUDIT_HEAD:-$(git rev-parse --short HEAD 2>/dev/null || echo nogit)}"
echo "== 포트 묶음 $WHUB_TEST_SLOT: DB $PGPORT · 시험 서버 $E2E_API_PORT/$E2E_SIGN_PORT/$E2E_JWKS_PORT · 화면 $E2E_WEB_PORT"
slot_busy "$E2E_API_PORT" "$E2E_SIGN_PORT" "$E2E_JWKS_PORT" "$E2E_WEB_PORT" || exit 254
slot_db_own || { echo "DB $PGPORT 가 이 자리(WHUB_TEST_SLOT=$WHUB_TEST_SLOT)의 자료 폴더에서 켠 DB 가 아닙니다(꺼져 있거나 남의 것). 붙지 않고 멈춥니다. 먼저: WHUB_TEST_SLOT=$WHUB_TEST_SLOT npm run setup:win" >&2; exit 254; }
OTHERS="$(node -e 'import("postgres").then(async ({ default: pg }) => { const s = pg({ host: "localhost", port: Number(process.env.PGPORT), user: "postgres", database: "postgres", max: 1, onnotice() {} }); const r = await s.unsafe("select count(*)::int as n from pg_stat_activity where backend_type = \x27client backend\x27 and pid <> pg_backend_pid()"); console.log(r[0].n); await s.end(); })' 2>/dev/null)" || OTHERS=x
[ "$OTHERS" = 0 ] || { echo "DB $PGPORT 에 다른 접속이 있습니다($OTHERS). 누가 쓰는 중일 수 있어 멈춥니다." >&2; exit 254; }
echo "== 자리 $WHUB_TEST_SLOT 의 시험 DB 를 지우고 새로 채웁니다 — 자리 번호는 나눠 받은 것만 쓰세요(같은 번호의 남의 쉬는 DB 는 가리지 못함)"
# spec 은 이 값이 있어야 돈다(스크립트 없이 spec 만 돌려 남의 DB 를 지우지 않게)
export FIND_AUDIT_DB_OK="$PGPORT"
SERVE_PID=""
cleanup() {
  if [ -n "$SERVE_PID" ]; then
    if [ -n "$WIN" ]; then MSYS_NO_PATHCONV=1 taskkill /F /T /PID "$(cat "/proc/$SERVE_PID/winpid" 2>/dev/null || echo 0)" >/dev/null 2>&1 || true
    else kill "$SERVE_PID" 2>/dev/null || true; fi
  fi
  # 끊긴 실행이 남긴 화면 서버·브라우저(이 자리 포트만 — tests/local/slot.sh slot_kill_left)
  slot_kill_left
}
trap cleanup EXIT
trap 'exit 130' INT TERM
bash tests/local/db_reset.sh
mkdir -p "$FIND_AUDIT_OUT"
rm -f "$FIND_AUDIT_OUT/results.json" # 앞 번 결과로 표를 만들지 않게(시험이 중간에 멈추면 표가 없어야 함)
rm -rf "$FIND_AUDIT_OUT/shots"
(cd tests/local && exec "${DENO[@]}" run -A serve.ts) > "$FIND_AUDIT_OUT/serve.log" 2>&1 &
SERVE_PID=$!
up=""
for _ in $(seq 1 30); do curl -sf -X POST "localhost:$E2E_API_PORT/api" -d '{"action":"config"}' >/dev/null && { up=1; break; }; sleep 1; done
[ -n "$up" ] || { echo "시험 서버가 30초 안에 뜨지 않았습니다. 기록: $FIND_AUDIT_OUT/serve.log" >&2; tail -20 "$FIND_AUDIT_OUT/serve.log" >&2 || true; exit 254; }
rc=0
npx playwright test -c tests/e2e/playwright.config.ts find_audit.spec.ts --reporter=list --output "$FIND_AUDIT_OUT/pw" > "$FIND_AUDIT_OUT/playwright.log" 2>&1 || rc=$?
grep -E "✓|✘|ok [0-9]|x [0-9]|passed|failed|Error" "$FIND_AUDIT_OUT/playwright.log" | tail -20 || true
[ "$rc" = 0 ] || { echo "찾기 시험이 끝까지 돌지 못했습니다(기록: $FIND_AUDIT_OUT/playwright.log)." >&2; exit 254; }
node tools/find-audit-report.mjs "$FIND_AUDIT_OUT/results.json${FIND_AUDIT_PREV:+,$FIND_AUDIT_PREV}" "$FIND_AUDIT_OUT/report.md" ${FIND_AUDIT_PREV:+"앞 회차"} || rc=$?
echo "== 결과: $FIND_AUDIT_OUT/report.md (흠 $rc)"
exit "$rc"
