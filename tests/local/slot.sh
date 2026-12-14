#!/usr/bin/env bash
# 시험 포트 묶음(슬롯). tools/verify.sh · tests/local/win_up.sh 가 source 한다(tests/local/ports.mjs 와 같은 규칙).
#   WHUB_TEST_SLOT 이 없거나 0 → 지금과 똑같은 포트(DB 5433 · 시험 서버 8000/8099/8098 · 화면 5199 · 가짜 서버 8090~8104).
#   WHUB_TEST_SLOT=1·2·3     → 모든 포트를 슬롯×200 만큼 옮긴다(예: 슬롯 1 = DB 5633 · 8200/8299/8298 · 5399 · 8290~8304).
# 이미 환경 변수로 준 포트(PGPORT 등)는 그대로 둔다.
WHUB_TEST_SLOT="${WHUB_TEST_SLOT:-0}"
case "$WHUB_TEST_SLOT" in 0|1|2|3) ;; *) echo "WHUB_TEST_SLOT 은 0·1·2·3 중 하나여야 합니다(지금: $WHUB_TEST_SLOT)." >&2; exit 1 ;; esac
export WHUB_TEST_SLOT
SLOT_OFFSET=$((WHUB_TEST_SLOT * 200))
export PGPORT="${PGPORT:-$((5433 + SLOT_OFFSET))}"
export SUPABASE_DB_URL="${SUPABASE_DB_URL:-postgres://postgres@localhost:$PGPORT/postgres}"
export E2E_API_PORT="${E2E_API_PORT:-$((8000 + SLOT_OFFSET))}"
export E2E_SIGN_PORT="${E2E_SIGN_PORT:-$((8099 + SLOT_OFFSET))}"
export E2E_JWKS_PORT="${E2E_JWKS_PORT:-$((8098 + SLOT_OFFSET))}"
export E2E_WEB_PORT="${E2E_WEB_PORT:-$((5199 + SLOT_OFFSET))}"
# 서버 시험 가짜 서버 포트(시험 파일마다 기본값이 다름 → tests/local/ports.mjs 가 같은 몫만큼 옮긴다)
SLOT_FAKE_PORTS="$(seq $((8090 + SLOT_OFFSET)) $((8104 + SLOT_OFFSET)) | tr '\n' ' ')"

# slot_busy <포트...> → 쓰는 중인 포트를 알리고 1(멈춤). 모두 비면 0.
slot_busy() {
  local busy
  busy="$(node "$(dirname "${BASH_SOURCE[0]}")/ports_free.mjs" "$@")" || {
    echo "시험 포트가 이미 쓰이고 있습니다: $busy" >&2
    echo "같은 PC 에서 다른 전체 시험이 이 묶음(WHUB_TEST_SLOT=$WHUB_TEST_SLOT)을 쓰는 중일 수 있습니다. 끝나기를 기다리거나 다른 묶음(WHUB_TEST_SLOT=1·2·3)으로 돌리세요." >&2
    return 1
  }
}
