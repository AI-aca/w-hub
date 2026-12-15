#!/usr/bin/env bash
# 로컬 시험용 Postgres(:5433) — 새로 만들고 마이그레이션 적용
set -euo pipefail
PG=/usr/lib/postgresql/16/bin
DIR=/var/tmp/whub-pg
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
# 확인 먼저(#169 검수 Rv169 지적 4): 시험 주소가 이 PC 밖이거나 확인할 수 없는 값(PGSERVICE 등)이면 아무것도 하지 않고 멈춘다.
#   psql 은 이 스크립트가 켠 소켓(/tmp, 5433)에만, libpq 가 읽는 주소 변수는 지운 채로, ~/.psqlrc 없이(-X) 부른다.
node "$ROOT/tests/local/sql.mjs" --check || exit 3
unset PGHOST PGHOSTADDR PGPORT PGSERVICE PGSERVICEFILE PGDATABASE PGUSER PGOPTIONS
PSQL=(psql -X -h /tmp -p 5433 -U postgres -d postgres -q -v ON_ERROR_STOP=1)
su postgres -c "$PG/pg_ctl -D $DIR stop -m fast" >/dev/null 2>&1 || true
rm -rf "$DIR"; mkdir -p "$DIR"; chown postgres "$DIR"
su postgres -c "$PG/initdb -D $DIR -U postgres --auth=trust -E UTF8 --locale=C.UTF-8" >/dev/null
su postgres -c "$PG/pg_ctl -D $DIR -o '-p 5433 -k /tmp' -l $DIR/log start -w" >/dev/null
"${PSQL[@]}" -c "create role anon nologin; create role authenticated nologin;"
# 새로 만든 DB 라 시험 DB 표지를 단다(db_reset.sh 가 지우기 전에 본다)
"${PSQL[@]}" -c "alter database postgres set whub.test_db = 'yes';"
for f in "$ROOT"/supabase/migrations/*.sql; do "${PSQL[@]}" -f "$f"; done
"${PSQL[@]}" -f "$ROOT/tests/local/test_centers.sql"
echo "db ready :5433"
