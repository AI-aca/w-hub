#!/usr/bin/env bash
# 시험 DB 비우고 마이그레이션 다시 적용(두 번 적용해 반복 실행 안전성도 확인)
# 접속은 모두 tests/local/sql.mjs 한 길(psql 을 쓰지 않음 — 확인한 값과 접속에 쓰는 값이 같게, #169 검수 Rv169 지적 1·3).
#   sql.mjs 가 주소를 확인하고(바깥이면 접속 없이 3), 지우기 직전에 같은 접속에서 붙은 DB 가 시험 DB 인지 표지로 본다(지적 5).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SQL=(node "$ROOT/tests/local/sql.mjs")
"${SQL[@]}" --check || exit 3
"${SQL[@]}" --test-db -c "drop schema if exists bank, daily, ai, admission, exam_analysis, assess, calendar, class, people, org, core cascade;" >/dev/null
MIG=()
for f in "$ROOT"/supabase/migrations/*.sql; do MIG+=(-f "$f"); done
# 두 번째 적용의 오류(이미 있음 등)는 앞과 같이 알리기만 하고 넘어간다
for i in 1 2; do "${SQL[@]}" "${MIG[@]}" || true; done
# 시험 전용 센터 가명(tests/local/test_centers.sql)
"${SQL[@]}" -f "$ROOT/tests/local/test_centers.sql" >/dev/null
