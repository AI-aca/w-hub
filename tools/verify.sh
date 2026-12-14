#!/usr/bin/env bash
# 검증 명령 하나: 타입 → 구조 검사 → 서버 시험 → 화면 시험(캡처 저장)
# 로컬 Postgres(:5433)가 없으면 먼저: Linux 는 tests/local/db_up.sh, Windows 는 npm run setup:win
# 화면 시험 결과(캡처·결과 JSON)는 끝날 때 verify-archive/<날짜>_<브랜치>/ 에도 복사해 다음 실행에 덮어써지지 않게 한다.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
SHOTS="${SHOTS_DIR:-$ROOT/test-results/shots}"
WIN=""; case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) WIN=1; export PGHOST="${PGHOST:-localhost}" ;; esac
SERVE_PID=""; STAGE=""

archive() {
  local rc=$? branch sha dir
  if [ -n "$SERVE_PID" ]; then
    if [ -n "$WIN" ]; then MSYS_NO_PATHCONV=1 taskkill /F /T /PID "$(cat "/proc/$SERVE_PID/winpid" 2>/dev/null || echo 0)" >/dev/null 2>&1 || true
    else pkill -f "deno run -A serve.ts" || true; fi
  fi
  [ "$STAGE" = e2e ] || return 0
  branch="$(git rev-parse --abbrev-ref HEAD 2>/dev/null | tr '/' '-' || echo unknown)"
  sha="$(git rev-parse --short HEAD 2>/dev/null || echo nogit)"
  dir="$ROOT/verify-archive/$(date +%F)_${branch}/$(date +%H%M%S)_${sha}_$([ "$rc" = 0 ] && echo pass || echo fail)"
  mkdir -p "$dir"
  [ -d "$SHOTS" ] && cp -r "$SHOTS" "$dir/shots"
  for f in e2e-results.json flaky.json flaky.md; do [ -f "$ROOT/test-results/$f" ] && cp "$ROOT/test-results/$f" "$dir/"; done
  { echo "branch: $(git rev-parse --abbrev-ref HEAD 2>/dev/null)"; echo "commit: $(git rev-parse HEAD 2>/dev/null)"; echo "result: exit $rc"
    echo "uncommitted:"; git status --short 2>/dev/null; } > "$dir/summary.txt"
  echo "== 증거 보관: $dir"
}
trap archive EXIT

echo "== 1. 타입 검사"; npm run -s typecheck
(cd supabase/functions/api && npx deno check index.ts && npx deno lint -q)
echo "== 2. 구조 검사"
# 한 줄에 && 로 이으면 앞 명령이 실패해도 set -e 가 멈추지 않는다 — 한 줄에 하나씩 둔다
node tools/arch-check.mjs --self
node tools/arch-check.mjs
node tools/ui-check.mjs --self
node tools/ui-check.mjs
# 진행 상황판은 묶음을 main 에 넣을 때만 막는다(CI 의 main 대상 검사). 여기서는 알림만
node tools/status-board.mjs --check || echo "알림: 진행 상황판이 낡았습니다(실패로 치지 않음). 묶음을 main 에 넣기 전에 총괄이 node tools/status-board.mjs 로 다시 만듭니다."
echo "== 3. 서버 시험"
bash tests/local/db_reset.sh
(cd tests/server && npx deno test -A -q api_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && npx deno test -A -q admin_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && npx deno test -A -q config_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && npx deno test -A -q class_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && npx deno test -A -q class_golden_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && npx deno test -A -q class_screen_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && npx deno test -A -q weekly_test.ts weekly_eval_test.ts weekly_alerts_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && npx deno test -A -q weekly_report_test.ts weekly_admit_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && npx deno test -A -q student_tracks_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && npx deno test -A -q student_records_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && npx deno test -A -q area_multi_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && npx deno test -A -q home_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && npx deno test -A -q names_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && npx deno test -A -q mock_calc_test.ts mock_test.ts mock_import_test.ts mock_screen_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && npx deno test -A -q naesin_calc_test.ts naesin_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && npx deno test -A -q naesin_order_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && npx deno test -A -q naesin_input_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && npx deno test -A -q naesin_result_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && npx deno test -A -q analysis_test.ts paper_server_compare_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && npx deno test -A -q naesin_screen_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && npx deno test -A -q naesin_access_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && npx deno test -A -q homepage_push_lib_test.ts homepage_push_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && npx deno test -A -q admission_schema_test.ts admission_calc_test.ts admission_essay_test.ts admission_api_test.ts admission_report_test.ts admission_bulk_test.ts admission_exemplar_test.ts admission_sci_test.ts admission_psedit_test.ts admission_scibasis_test.ts admission_iq_test.ts admission_student_test.ts admission_foreign_calc_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && npx deno test -A -q admission_yonsei_test.ts admission_yonsei_ops_test.ts admission_yonsei_ai_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && npx deno test -A -q daily_schema_test.ts daily_calc_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && npx deno test -A -q daily_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && npx deno test -A -q daily_access_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && npx deno test -A -q daily_race_test.ts)
echo "== 3-2. 옮겨 오기 시험"
(cd tools/migrate && npx deno check run.ts record_compare.ts record_files_copy.ts sci_compare.ts ysie_compare.ts && npx deno lint -q)
bash tests/local/db_reset.sh
(cd tests/migrate && npx deno test -A -q mock_users_test.ts)
bash tests/local/db_reset.sh
(cd tests/migrate && npx deno test -A -q weiz2028_test.ts)
bash tests/local/db_reset.sh
(cd tests/migrate && npx deno test -A -q center_match_test.ts)
bash tests/local/db_reset.sh
(cd tests/migrate && npx deno test -A -q mock_exams_test.ts)
bash tests/local/db_reset.sh
(cd tests/migrate && npx deno test -A -q mock_exams_cli_test.ts)
bash tests/local/db_reset.sh
(cd tests/migrate && npx deno test -A -q naesin_test.ts)
bash tests/local/db_reset.sh
(cd tests/migrate && npx deno test -A -q record_test.ts)
bash tests/local/db_reset.sh
(cd tests/migrate && npx deno test -A -q sci_test.ts)
bash tests/local/db_reset.sh
(cd tests/migrate && npx deno test -A -q ysie_test.ts)
echo "== 4. 화면 시험"
# 지난 실행이 남긴 서버가 있으면 옛 코드로 시험하게 되므로 멈춘다.
if curl -s -o /dev/null -m 2 localhost:8000/api; then echo "8000 포트에 이미 서버가 켜져 있습니다(지난 시험이 남긴 것일 수 있음). 끄고 다시 실행하세요." >&2; exit 1; fi
bash tests/local/db_reset.sh
(cd tests/local && exec npx deno run -A serve.ts) > "${TMPDIR:-/tmp}/whub-serve.log" 2>&1 &
SERVE_PID=$!
for i in $(seq 1 30); do curl -sf -X POST localhost:8000/api -d '{"action":"config"}' >/dev/null && break; sleep 1; done
STAGE=e2e
mkdir -p "$SHOTS"; find "$SHOTS" -maxdepth 1 -name "*.png" -delete
SHOTS_DIR="$SHOTS" npx playwright test -c tests/e2e/playwright.config.ts
echo "== 통과. 캡처: $SHOTS"
