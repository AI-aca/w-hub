#!/usr/bin/env bash
# 시험 DB 비우고 마이그레이션 다시 적용(두 번 적용해 반복 실행 안전성도 확인)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
export PGOPTIONS="-c client_min_messages=warning"
P="psql -q -v ON_ERROR_STOP=1 -h ${PGHOST:-/tmp} -p ${PGPORT:-5433} -U postgres"
# psql 이 없는 PC(Windows, tests/local/win_up.sh)는 같은 두 가지(-c·-f)만 하는 node 대체를 쓴다
command -v psql >/dev/null || P="node $ROOT/tests/local/sql.mjs"
# 지우기 전에: 시험 DB 주소가 이 PC 밖이면 아무것도 하지 않고 멈춘다(psql 길도 막는다. 규칙은 sql.mjs --check 한 곳)
node "$ROOT/tests/local/sql.mjs" --check || exit 3
$P -c "drop schema if exists daily, ai, admission, exam_analysis, assess, calendar, class, people, org, core cascade;" >/dev/null
for i in 1 2; do for f in "$ROOT"/supabase/migrations/*.sql; do $P -f "$f" 2>&1 | grep -v NOTICE || true; done; done
# 시험 전용 센터 가명(tests/local/test_centers.sql)
$P -f "$ROOT/tests/local/test_centers.sql" >/dev/null
