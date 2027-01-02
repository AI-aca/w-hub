#!/usr/bin/env bash
# 검증 명령 하나: 타입 → 구조 검사 → 서버 시험 → 화면 시험(캡처 저장)
# 로컬 Postgres(:5433)가 없으면 먼저: Linux 는 tests/local/db_up.sh, Windows 는 npm run setup:win
# 화면 시험 결과(캡처·결과 JSON)는 끝날 때 verify-archive/<날짜>_<브랜치>/ 에도 복사해 다음 실행에 덮어써지지 않게 한다.
# 같은 PC 에서 전체 시험을 동시에 여럿: 저장소 사본(작업 폴더)마다 WHUB_TEST_SLOT=1·2·3 을 주고 setup:win → verify (포트 묶음은 tests/local/slot.sh). 이 PC 에서는 값이 꼭 있어야 한다(기본 자리도 WHUB_TEST_SLOT=0 — 없으면 slot.sh 가 멈춤). CI 는 값 없이 0.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
SHOTS="${SHOTS_DIR:-$ROOT/test-results/shots}"
WIN=""; case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) WIN=1; export PGHOST="${PGHOST:-127.0.0.1}" ;; esac
SERVE_PID=""; STAGE=""
# Windows 에서는 npx deno(node_modules/.bin/deno.cmd)가 하위 폴더에서 "지정된 경로를 찾을 수 없습니다"로 실패한다(%~dp0 문제) → deno.exe 를 바로 부른다.
if [ -n "$WIN" ]; then DENO=("$ROOT/node_modules/deno/deno.exe"); else DENO=(npx deno); fi
# 포트 묶음(WHUB_TEST_SLOT, tests/local/slot.sh): 0 이면 지금과 같은 포트(이 PC 에서 값이 없으면 멈춤, CI 는 없으면 0). 1·2·3 이면 모든 포트를 옮겨 같은 PC 에서 전체 시험을 동시에 돌린다.
# shellcheck source=../tests/local/slot.sh
source "$ROOT/tests/local/slot.sh"
# 포트는 환경 변수로 바꿀 수 있다(같은 PC 의 다른 시험과 겹치지 않게): 화면 시험 서버 E2E_API_PORT(기본 8000), DB 는 PGPORT·SUPABASE_DB_URL.
API_PORT="${E2E_API_PORT:-8000}"
# 슬롯 1·2·3 은 임시 폴더도 따로 쓴다(임시 폴더 안 파일 수를 세는 시험이 있어 동시 실행과 섞이지 않게 — PR #140 검수 L-1). 통과하면 지우고, 실패하면 시험 서버 기록을 보도록 남긴다.
# Windows 는 슬롯 0 도 따로 쓴다: 임시 파일을 사용자 임시 폴더 아래 whub- 폴더에만 두려고(항목 117 — 공용 규칙 tests/local/tmp.sh).
# shellcheck source=../tests/local/tmp.sh
source "$ROOT/tests/local/tmp.sh"
SLOT_TMP=""
if [ -n "$WIN" ] || [ "$WHUB_TEST_SLOT" != 0 ]; then
  whub_tmp_use "slot$WHUB_TEST_SLOT"; SLOT_TMP="$WHUB_TMP"
fi

archive() {
  local rc=$? branch sha dir
  if [ -n "$SERVE_PID" ]; then
    if [ -n "$WIN" ]; then MSYS_NO_PATHCONV=1 taskkill /F /T /PID "$(cat "/proc/$SERVE_PID/winpid" 2>/dev/null || echo 0)" >/dev/null 2>&1 || true
    else pkill -f "deno run -A serve.ts" || true; fi
  fi
  if [ -n "$SLOT_TMP" ]; then if [ "$rc" = 0 ]; then rm -rf "$SLOT_TMP"; else echo "== 임시 폴더(시험 서버 기록 포함) 남김: $SLOT_TMP"; fi; fi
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
(cd supabase/functions/api && "${DENO[@]}" check index.ts && "${DENO[@]}" lint -q)
echo "== 2. 구조 검사"
# 한 줄에 && 로 이으면 앞 명령이 실패해도 set -e 가 멈추지 않는다 — 한 줄에 하나씩 둔다
node tools/arch-check.mjs --self
node tools/arch-check.mjs
node tools/ui-check.mjs --self
node tools/ui-check.mjs
# 진행 상황판은 묶음을 main 에 넣을 때만 막는다(CI 의 main 대상 검사). 여기서는 알림만. 도구 결과: 1 = 낡음, 2 = 커밋을 못 읽는 등 검사 자체를 못 함
sb=0; node tools/status-board.mjs --check || sb=$?
case "$sb" in
  0) ;;
  1) echo "알림: 진행 상황판이 낡았습니다(실패로 치지 않음). 묶음을 main 에 넣기 전에 총괄이 node tools/status-board.mjs 로 다시 만듭니다." ;;
  *) echo "알림: 진행 상황판을 검사하지 못했습니다(도구 끝 코드 $sb, 실패로 치지 않음). 위 메시지를 보세요 — 얕게 받은 저장소면 git fetch --unshallow 뒤 다시." ;;
esac
echo "== 포트 묶음 $WHUB_TEST_SLOT: DB $PGPORT · 시험 서버 $E2E_API_PORT/$E2E_SIGN_PORT/$E2E_JWKS_PORT · 화면 $E2E_WEB_PORT · 가짜 서버 $((8090 + SLOT_OFFSET))~$((8104 + SLOT_OFFSET))"
# shellcheck disable=SC2086
slot_busy "$E2E_API_PORT" "$E2E_SIGN_PORT" "$E2E_JWKS_PORT" "$E2E_WEB_PORT" $SLOT_FAKE_PORTS
echo "== 3. 서버 시험"
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q api_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q admin_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q org_resend_edit_test.ts)
(cd tests/server && "${DENO[@]}" test -A -q school_delete_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q merge_review_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q merge_diag_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q merge_bulk_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q config_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q class_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q class_resend_edit_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q class_golden_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q term_records_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q class_screen_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q class_exam_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q report_set_test.ts)
bash tests/local/db_reset.sh >/dev/null
(cd tests/server && "${DENO[@]}" test -A -q term_rounds_speed_test.ts)
bash tests/local/db_reset.sh >/dev/null
(cd tests/server && "${DENO[@]}" test -A -q first_term_fix_test.ts)
bash tests/local/db_reset.sh >/dev/null
(cd tests/server && "${DENO[@]}" test -A -q review_dates_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q class_review_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q class_carried_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q class_term_rules_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q first_term_fix_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q next_term_put_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q review_dates_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q class_moves_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q class_add_cut_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q class_subject_ask_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q class_next_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q class_next_shape_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q class_sci_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q class_0044_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q class_scored_session_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q class_week_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q class_notes_resend_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q class_resend_rest_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q class_plan_tt_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q weekly_test.ts weekly_eval_test.ts class_sheet_compare_test.ts weekly_alerts_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q weekly_report_test.ts weekly_admit_test.ts eval_ratio_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q student_tracks_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q student_resend_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q student_records_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q new_student_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q area_multi_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q request_fixed_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q home_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q home_aifail_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q names_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q mock_calc_test.ts mock_test.ts mock_import_test.ts mock_same_name_test.ts name_find_test.ts mock_screen_test.ts mock_batch_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q naesin_calc_test.ts naesin_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q naesin_order_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q naesin_input_test.ts naesin_same_name_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q naesin_resend_edit_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q naesin_paste_was_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q naesin_first_year_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q naesin_result_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q analysis_test.ts paper_server_compare_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q naesin_screen_test.ts question_note_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q naesin_access_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q homepage_push_lib_test.ts homepage_push_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q exam_ai_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q exam_ai_more_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q admission_schema_test.ts admission_calc_test.ts admission_essay_test.ts admission_api_test.ts admission_report_test.ts admission_bulk_test.ts admission_exemplar_test.ts admission_exauto_test.ts admission_sci_test.ts admission_psedit_test.ts admission_scibasis_test.ts admission_iq_test.ts admission_student_test.ts admission_foreign_calc_test.ts admission_work_test.ts admission_iqbasis_test.ts admission_left_test.ts admission_purge_test.ts admission_reginfo_test.ts admission_wide_test.ts admission_access_test.ts admission_stagecalc_test.ts admission_badinput_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q admission_yonsei_test.ts admission_yonsei_ops_test.ts admission_yonsei_ai_test.ts admission_mock_gifted_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q admission_resend_edit_test.ts admission_sciset_all_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q ai_fallback_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q daily_schema_test.ts daily_calc_test.ts josa_test.ts)
(cd tests/server && "${DENO[@]}" test -A -q b64_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q daily_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q daily_menu_hand_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q daily_access_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q daily_newyear_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q daily_race_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q daily_resend_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q brand_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q diag_schema_test.ts diag_calc_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q bank_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q diag_exam_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q diag_exam_lost_test.ts)
(cd tests/server && "${DENO[@]}" test -A -q diag_taking_test.ts)
(cd tests/server && "${DENO[@]}" test -A -q diag_start_paper_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q diag_grade_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q diag_list_more_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q diag_manual_resend_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q diag_moved_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q diag_create_resend_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q diag_prompt_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q diag_papers_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q diag_locks_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q scope_sweep_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q scope_ids_test.ts)
bash tests/local/db_reset.sh
(cd tests/server && "${DENO[@]}" test -A -q live_check_test.ts)
(cd tests/server && "${DENO[@]}" test -A -q hwpx_engine_test.ts hwpx_ref_test.ts hwpx_source_test.ts hwpx_tidy_test.ts exam_ai_look_test.ts)
(cd tests/server && "${DENO[@]}" test -A -q diag_exam_rules_test.ts)
(cd tests/server && "${DENO[@]}" test -A -q rich_text_test.ts diag_parse_test.ts diag_dates_test.ts blank_last_test.ts class_week_days_test.ts open_at_test.ts rule_words_test.ts)
echo "== 3-2. 옮겨 오기 시험"
(cd tools/migrate && "${DENO[@]}" check run.ts record_compare.ts record_files_copy.ts sci_compare.ts ysie_compare.ts ysie_prompts.ts && "${DENO[@]}" lint -q)
bash tests/local/db_reset.sh
(cd tests/migrate && "${DENO[@]}" test -A -q mock_users_test.ts)
bash tests/local/db_reset.sh
(cd tests/migrate && "${DENO[@]}" test -A -q weiz2028_test.ts)
bash tests/local/db_reset.sh
(cd tests/migrate && "${DENO[@]}" test -A -q weiz2028_compare_test.ts)
bash tests/local/db_reset.sh
(cd tests/migrate && "${DENO[@]}" test -A -q center_match_test.ts)
bash tests/local/db_reset.sh
(cd tests/migrate && "${DENO[@]}" test -A -q mock_exams_test.ts)
bash tests/local/db_reset.sh
(cd tests/migrate && "${DENO[@]}" test -A -q mock_exams_cli_test.ts)
bash tests/local/db_reset.sh
(cd tests/migrate && "${DENO[@]}" test -A -q naesin_test.ts)
bash tests/local/db_reset.sh
(cd tests/migrate && "${DENO[@]}" test -A -q record_test.ts)
bash tests/local/db_reset.sh
(cd tests/migrate && "${DENO[@]}" test -A -q sci_test.ts)
bash tests/local/db_reset.sh
(cd tests/migrate && "${DENO[@]}" test -A -q ysie_test.ts)
bash tests/local/db_reset.sh
(cd tests/migrate && "${DENO[@]}" test -A -q ysie_prompts_test.ts)
(cd tools/migrate && "${DENO[@]}" check daily.ts daily_compare.ts)
bash tests/local/db_reset.sh
(cd tests/migrate && "${DENO[@]}" test -A -q daily_sheet_test.ts daily_test.ts)
(cd tools/migrate && "${DENO[@]}" check class_import.ts)
bash tests/local/db_reset.sh
(cd tests/migrate && "${DENO[@]}" test -A -q class_import_test.ts)
(cd tools/migrate && "${DENO[@]}" check diag.ts diag_media_cli.ts record_files_copy.ts)
bash tests/local/db_reset.sh
(cd tests/migrate && "${DENO[@]}" test -A -q diag_test.ts diag_db_test.ts)
# 옛 진단 미디어 올리기(가짜 저장소 · DB 없음)
(cd tests/migrate && "${DENO[@]}" test -A -q diag_media_test.ts)
# 옛 진단 미디어 올리기 끝까지(가짜 저장소 + 시험 DB: 짝 표시 · diag.ts 넣기 · 되돌리기)
bash tests/local/db_reset.sh
(cd tests/migrate && "${DENO[@]}" test -A -q diag_media_db_test.ts)
# 성적표 배너(core.brand_assets banner 자리 0036 — 화면에서 올린 배너는 덮지 않음)
bash tests/local/db_reset.sh
(cd tests/migrate && "${DENO[@]}" test -A -q diag_banner_db_test.ts)
# 저장소 키 없이 supabase CLI 로 파일 받고 올리기(--storage=cli, 가짜 CLI)
bash tests/local/db_reset.sh
(cd tests/migrate && "${DENO[@]}" test -A -q storage_cli_test.ts)
echo "== 4. 화면 시험"
# 지난 실행이 남긴 서버가 있으면 옛 코드로 시험하게 되므로 멈춘다.
if curl -s -o /dev/null -m 2 127.0.0.1:$API_PORT/api; then echo "$API_PORT 포트에 이미 서버가 켜져 있습니다(지난 시험이 남긴 것일 수 있음). 끄고 다시 실행하세요." >&2; exit 1; fi
bash tests/local/db_reset.sh
(cd tests/local && exec "${DENO[@]}" run -A serve.ts) > "${TMPDIR:-/tmp}/whub-serve${WHUB_TEST_SLOT/#0/}.log" 2>&1 &
SERVE_PID=$!
for i in $(seq 1 30); do curl -sf -X POST 127.0.0.1:$API_PORT/api -d '{"action":"config"}' >/dev/null && break; sleep 1; done
STAGE=e2e
mkdir -p "$SHOTS"; find "$SHOTS" -maxdepth 1 -name "*.png" -delete
SHOTS_DIR="$SHOTS" npm run -s test:e2e
echo "== 통과. 캡처: $SHOTS"
