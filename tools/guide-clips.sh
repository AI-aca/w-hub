#!/usr/bin/env bash
# 사용 안내 그림 만들기(명령 하나): npm run guide:clips
#   시험 DB(가상 자료)·시험 서버를 띄우고, tests/e2e/guide.spec.ts 를 GUIDE_CLIPS=1 로 돌려 단계마다 실제 화면을 눌러 영상(WebM)을 새로 찍는다
#   (web/src/shell/guide/clips/<단계>.webm, 보이는 마우스 포함). 이어서 같은 시험을 보통으로 한 번 더 돌려 그림 파일·크기(700KB 이하)·창을 확인한다.
#   몇 가지 일만 다시 찍기: GUIDE_ONLY=c-dash,c-focus npm run guide:clips (앞 일은 눌러만 보고 그림은 그대로)
#     고른 일이 쓰지 않는 앞 일은 GUIDE_SKIP=g-menu,… 로 건너뛴다. 도중에 멈추면 끝낸 일은 남고, 못 찍은 일을 'GUIDE_ONLY=…' 로 알려 준다
#   찍는 크기는 원래 화면(1707x897, 1초 30장): 장면을 모두 받아 둔 뒤 따로 천천히 줄인다(tests/e2e/guide_film.ts). 줄이는 도구 = Playwright 의 ffmpeg-1013 이상(VP9) — 없으면 찍기 전에 멈춘다(GUIDE_FFMPEG=<경로> 로 줄 수 있음)
#   어떤 일을 다시 찍을지는 늘 도는 시험(CI)이 알려 준다: 뼈대 · 글이 달라지면 실패와 함께 'GUIDE_ONLY=… npm run guide:clips' 한 줄, 자리 · 색만 달라지면 목록만(tests/e2e/guide_look.ts)
#   단계의 단추가 화면에서 없어졌으면 그 자리에서 실패한다(그림이 화면과 어긋난 채 남지 않게).
#   시험 DB 는 먼저 띄워 둔다(Windows: npm run setup:win). 포트 묶음(WHUB_TEST_SLOT)을 그대로 따른다. 실서버에는 아무것도 보내지 않는다.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
WIN=""; case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) WIN=1; export PGHOST="${PGHOST:-127.0.0.1}" ;; esac
if [ -n "$WIN" ]; then DENO=("$ROOT/node_modules/deno/deno.exe"); else DENO=(npx deno); fi
# shellcheck source=../tests/local/slot.sh
source "$ROOT/tests/local/slot.sh"
# shellcheck disable=SC2086
slot_busy "$E2E_API_PORT" "$E2E_SIGN_PORT" "$E2E_JWKS_PORT" "$E2E_WEB_PORT"
SERVE_PID=""
stop() {
  [ -n "$SERVE_PID" ] || return 0
  if [ -n "$WIN" ]; then MSYS_NO_PATHCONV=1 taskkill /F /T /PID "$(cat "/proc/$SERVE_PID/winpid" 2>/dev/null || echo 0)" >/dev/null 2>&1 || true
  else kill "$SERVE_PID" 2>/dev/null || true; fi
}
trap stop EXIT
mkdir -p test-results web/src/shell/guide/clips
bash tests/local/db_reset.sh
(cd tests/local && exec "${DENO[@]}" run -A serve.ts) > "$ROOT/test-results/guide-serve.log" 2>&1 &
SERVE_PID=$!
for _ in $(seq 1 60); do curl -sf -X POST "127.0.0.1:$E2E_API_PORT/api" -d '{"action":"config"}' >/dev/null && break; sleep 1; done
echo "== 그림 찍기"
GUIDE_CLIPS=1 node tools/e2e.mjs guide.spec.ts
echo "== 확인(그림 파일·크기·창)"
node tools/e2e.mjs guide.spec.ts
ls -l web/src/shell/guide/clips/*.webm
