#!/usr/bin/env bash
# 누름 점검(항목 117) 한 번 돌리기: npm run audit:click
#   시험 DB 를 먼저 띄워 둔다(Windows: WHUB_TEST_SLOT=1 npm run setup:win · Linux: tests/local/db_up.sh). 이 명령은 그 DB 만 쓴다(실서버에 아무것도 보내지 않음).
#   하는 일: 시험 DB 에 느린 질의 기록 켜기(200ms 넘는 것) → 시험 서버 켜기 → tests/e2e/click_audit.spec.ts 만 돌리기 → 표(md) 만들기 → 시험 서버 끄기·기록 설정 되돌리기.
#   결과: test-results/click-audit/ (results.json · report.md · shots/ · 앞 실행은 results.prev.json — 보고서가 역할·자료마다 누른 곳 수를 맞댐). 끝 코드: 3 목록에 없는 서버 동작 · 4 닿지 못함(있어야 할 메뉴·왼쪽 줄이 다시 열어도 안 보임, 사진 shots/miss_*). 바꿀 수 있는 것: CLICK_AUDIT_SETS(empty,normal,many) · CLICK_AUDIT_DEEP(normal) ·
#   CLICK_AUDIT_SERVER(many) · CLICK_AUDIT_ROLES(관리,입력,열람,원장 중 일부) · CLICK_AUDIT_WS(A 또는 B — 작업공간 하나만) · CLICK_AUDIT_OUT(결과 폴더) ·
#   CLICK_AUDIT_MENUS(위 띠 메뉴 열쇠 일부만, 예: scores,daily) · CLICK_AUDIT_W(화면 폭, 기본 1440 — 1707 · 390 도 받음) · CLICK_AUDIT_MAX_MENUS(앞에서 n개 메뉴만) ·
#   CLICK_AUDIT_ONLY_RACE=1(빠른 두 번 '늦은 응답이 덮음' 시험만 — 늦춤·실패·새로 고침·저장 두 번은 건너뜀) · CLICK_AUDIT_LIMIT_MIN(시험 시간 한도, 기본 110분).
#   CLICK_AUDIT_PART=이름: 나눠 돌리기 — 이 실행의 결과를 CLICK_AUDIT_OUT/parts/이름/ 에 두고, 끝나면 parts/ 아래 모든 결과를 합쳐
#     CLICK_AUDIT_OUT/report.md 를 다시 만든다(사진은 CLICK_AUDIT_OUT/shots/ 로 모음). 한 번에 역할 하나씩 돌려 한 명령이 2시간을 넘지 않게 한다. 예:
#     WHUB_TEST_SLOT=1 CLICK_AUDIT_SETS=normal CLICK_AUDIT_WS=A CLICK_AUDIT_ROLES=관리 CLICK_AUDIT_PART=normal-A-관리 npm run audit:click
#     역할 하나가 2시간을 넘으면 메뉴로 더 나눈다(PART 이름만 다르게 — 합치면 한 표). 메뉴 열쇠: web/src/shared/core/menu.ts 의 key. 예:
#     … CLICK_AUDIT_MENUS=home,students,mock,naesin CLICK_AUDIT_PART=normal-A-관리-1 · … CLICK_AUDIT_MENUS=daily,class,record,essay,interview,apply,admin CLICK_AUDIT_PART=normal-A-관리-2
#   범위: 위 띠 메뉴 · 왼쪽 목록 · 화면 안 탭(8개까지) · 목록 첫 줄 · 첫 줄 단추(6개까지) · 옆 건 명단 한 줄. 지우기·보내기 같은 단추(DENY)와
#   첫 줄 밖의 줄은 누르지 않는다 — 건너뛴 수는 보고서 '닿지 못한 것'에 적는다. 사이트의 모든 단추를 누르는 것은 아니다.
# 자리(WHUB_TEST_SLOT, 1~7)를 꼭 준다. 없거나 0 이면 멈춘다(자리 0 = DB 5433 은 다른 일꾼·전체 시험이 쓰는 기본 자리).
#   DB 는 그 자리의 자료 폴더에서 켠 것(WHUB_TEST_SLOT=n npm run setup:win)만 쓴다. 그 포트에 다른 DB 가 떠 있거나, 그 DB 에 다른 접속이 있으면 붙지 않고 멈춘다.
#   그 DB 는 통째로 지우고 새로 만든다(db_reset). 끝난 뒤 시험 DB 안의 가상 자료는 지우지 않는다(다음 db_reset 이나 npm run stop:win 뒤 setup:win 이 지운다).
# 사진(결과 폴더 shots/)은 이름을 가리지 않는다(위 띠의 작업공간 이름 등 서버가 준 가상 이름이 그대로 보임). 보고서에 붙여 공유할 때는 사진을 확인한다.
#   주의(가리지 못하는 것): '이 자리 것'은 '이 자리 번호의 자료 폴더(%LOCALAPPDATA%\whub-test\data-slotN)에서 켠 DB'라는 뜻이다. 그 폴더는 작업 폴더가 달라도
#   PC 안에서 같이 쓴다. 다른 일꾼이 같은 자리 번호로 띄운 DB 가 접속 없이 쉬고 있으면 그 DB 를 지운다(다른 접속 확인과 db_reset 사이의 짧은 틈도 있다).
#   그러니 자리 번호는 총괄에게서 나눠 받은 것만 쓴다.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
case "${WHUB_TEST_SLOT:-}" in 1|2|3|4|5|6|7) ;; *) echo "WHUB_TEST_SLOT(1~7)을 주세요(지금: '${WHUB_TEST_SLOT:-}'). 자리 0(DB 5433)은 쓰지 않습니다. 예: WHUB_TEST_SLOT=1 npm run audit:click" >&2; exit 1 ;; esac
WIN=""; case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) WIN=1; export PGHOST="${PGHOST:-localhost}" ;; esac
[ -n "$WIN" ] || { echo "지금은 Windows(Git Bash) 시험 DB(setup:win)만 받습니다 — 그 DB 가 이 자리 것인지 확인할 수 있어야 해서." >&2; exit 1; }
# 임시 파일(브라우저 프로필·시험 서버의 임시 파일)은 사용자 임시 폴더 아래 whub-click-audit-… 에만(항목 117 — tests/local/tmp.sh)
# shellcheck source=../tests/local/tmp.sh
source "$ROOT/tests/local/tmp.sh"; whub_tmp_use click-audit
if [ -n "$WIN" ]; then DENO=("$ROOT/node_modules/deno/deno.exe"); else DENO=(npx deno); fi
# shellcheck source=../tests/local/slot.sh
source "$ROOT/tests/local/slot.sh"
export CLICK_AUDIT=1
export CLICK_AUDIT_OUT="${CLICK_AUDIT_OUT:-$ROOT/test-results/click-audit}"
BASE_OUT="$CLICK_AUDIT_OUT"
if [ -n "${CLICK_AUDIT_PART:-}" ]; then
  case "$CLICK_AUDIT_PART" in *[/\\]*|.*) echo "CLICK_AUDIT_PART 에는 폴더 구분자·앞 점을 쓰지 않습니다: '$CLICK_AUDIT_PART'" >&2; exit 1 ;; esac
  export CLICK_AUDIT_OUT="$BASE_OUT/parts/$CLICK_AUDIT_PART"
  # 앞 실행들의 누른 곳 수 기록은 나눈 실행 모두가 하나를 같이 쓴다
  export CLICK_AUDIT_HISTORY="${CLICK_AUDIT_HISTORY:-$BASE_OUT/counts-history.json}"
fi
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
slot_db_own || { echo "DB $PGPORT 가 이 자리(WHUB_TEST_SLOT=$WHUB_TEST_SLOT)의 자료 폴더에서 켠 DB 가 아닙니다(꺼져 있거나 남의 것). 붙지 않고 멈춥니다. 먼저: WHUB_TEST_SLOT=$WHUB_TEST_SLOT npm run setup:win" >&2; exit 1; }
OTHERS="$(node -e 'import("postgres").then(async ({ default: pg }) => { const s = pg({ host: "localhost", port: Number(process.env.PGPORT), user: "postgres", database: "postgres", max: 1, onnotice() {} }); const r = await s.unsafe("select count(*)::int as n from pg_stat_activity where backend_type = \x27client backend\x27 and pid <> pg_backend_pid()"); console.log(r[0].n); await s.end(); })' 2>/dev/null)" || OTHERS=x
[ "$OTHERS" = 0 ] || { echo "DB $PGPORT 에 다른 접속이 있습니다($OTHERS). 누가 쓰는 중일 수 있어 멈춥니다." >&2; exit 1; }
echo "== 자리 $WHUB_TEST_SLOT 의 시험 DB 를 지우고 새로 채웁니다 — 자리 번호는 나눠 받은 것만 쓰세요(같은 번호의 남의 쉬는 DB 는 가리지 못함)"
# spec 은 이 값이 있어야 돈다(스크립트 없이 spec 만 돌려 남의 DB 를 지우지 않게)
export CLICK_AUDIT_DB_OK="$PGPORT"
SERVE_PID=""
cleanup() {
  if [ -n "$SERVE_PID" ]; then
    if [ -n "$WIN" ]; then MSYS_NO_PATHCONV=1 taskkill /F /T /PID "$(cat "/proc/$SERVE_PID/winpid" 2>/dev/null || echo 0)" >/dev/null 2>&1 || true
    else kill "$SERVE_PID" 2>/dev/null || true; fi
  fi
  # 끊긴 실행이 남긴 화면 서버·브라우저(이 자리 포트만 — tests/local/slot.sh slot_kill_left)
  slot_kill_left
  node tests/local/sql.mjs -c "alter system reset log_min_duration_statement" >/dev/null 2>&1 || true
  node tests/local/sql.mjs -c "select pg_reload_conf()" >/dev/null 2>&1 || true
}
trap cleanup EXIT
trap 'exit 130' INT TERM
node tests/local/sql.mjs -c "alter system set log_min_duration_statement = 200"
node tests/local/sql.mjs -c "select pg_reload_conf()"
bash tests/local/db_reset.sh
mkdir -p "$CLICK_AUDIT_OUT"
(cd tests/local && exec "${DENO[@]}" run -A serve.ts) > "$CLICK_AUDIT_OUT/serve.log" 2>&1 &
SERVE_PID=$!
up=""
for _ in $(seq 1 30); do curl -sf -X POST "localhost:$E2E_API_PORT/api" -d '{"action":"config"}' >/dev/null && { up=1; break; }; sleep 1; done
[ -n "$up" ] || { echo "시험 서버가 30초 안에 뜨지 않았습니다. 기록: $CLICK_AUDIT_OUT/serve.log" >&2; tail -20 "$CLICK_AUDIT_OUT/serve.log" >&2 || true; exit 1; }
rc=0
# 앞 실행 결과는 results.prev.json 으로 남긴다 — 보고서가 역할·자료마다 누른 곳 수를 맞대어 20% 넘게 줄면 머리 줄에 알린다
[ -f "$CLICK_AUDIT_OUT/results.json" ] && mv -f "$CLICK_AUDIT_OUT/results.json" "$CLICK_AUDIT_OUT/results.prev.json"
# 화면 콘솔 글이 많아 기록 파일로 보내고 끝만 보여 준다. 시험 도구의 산출 폴더는 따로(기본 test-results 를 통째로 비우면 이 결과·기록도 지워진다)
# 시간 한도: 시험 하나가 CLICK_AUDIT_LIMIT_MIN 분(기본 110)을 넘으면 Playwright 가 스스로 멈추고 화면 서버·브라우저를 닫는다(바깥에서 2시간에 죽이면 남는다).
#   멈춰도 results.json 은 그때까지 적힌 것이 남는다 — 메뉴로 나눠(CLICK_AUDIT_MENUS) 한 실행이 한도 안에 끝나게 한다.
npx playwright test -c tests/e2e/playwright.config.ts click_audit.spec.ts --reporter=list --global-timeout "$(( ${CLICK_AUDIT_LIMIT_MIN:-110} * 60000 ))" --output "$CLICK_AUDIT_OUT/pw" > "$CLICK_AUDIT_OUT/playwright.log" 2>&1 || rc=$?
grep -E "✓|✘|ok [0-9]|x [0-9]|passed|failed|Error" "$CLICK_AUDIT_OUT/playwright.log" | tail -20 || true
node tools/click-audit-report.mjs "$CLICK_AUDIT_OUT/results.json" "$CLICK_AUDIT_OUT/report.md" || rc=$?
if [ -n "${CLICK_AUDIT_PART:-}" ]; then
  # 나눈 실행들을 합친 표: parts/*/results.json 을 쉼표로 이어 보고서에 주고, 사진은 한 곳에 모은다(이름이 내용 해시라 겹쳐도 같은 화면)
  mkdir -p "$BASE_OUT/shots"
  ALL=""
  for p in "$BASE_OUT"/parts/*/results.json; do
    [ -f "$p" ] || continue
    # 쉼표로 이은 둘째 경로부터는 Git Bash 가 Windows 경로로 바꿔 주지 않는다(/c/… → C:\\c\\…) — 경로마다 직접 바꾼다
    q="$p"; [ -n "$WIN" ] && q="$(cygpath -m "$p")"
    ALL="${ALL:+$ALL,}$q"
    [ -d "$(dirname "$p")/shots" ] && cp -n "$(dirname "$p")"/shots/*.png "$BASE_OUT/shots/" 2>/dev/null || true
  done
  [ -n "$ALL" ] && { CLICK_AUDIT_PREV="$BASE_OUT/results.prev.json" node tools/click-audit-report.mjs "$ALL" "$BASE_OUT/report.md" || rc=$?; }
  echo "== 합친 표: $BASE_OUT/report.md (parts/ $(echo "$ALL" | tr ',' '\n' | grep -c .)개)"
fi
echo "== 결과: $CLICK_AUDIT_OUT (report.md · results.json · shots/)"
exit "$rc"
