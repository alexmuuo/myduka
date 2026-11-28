#!/usr/bin/env bash
# Runs every SQL migration and the database tests against a scratch PostgreSQL.
# Connection comes from the usual PG* variables (PGHOST, PGPORT, PGUSER,
# PGDATABASE). The database must be EMPTY: this script is never for Supabase.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
sql="$here/../../migrations/sql"
run() { psql -v ON_ERROR_STOP=1 -q "$@" 2>&1 | grep -v -E 'NOTICE|^$' || true; }
must() { psql -v ON_ERROR_STOP=1 -q "$@" >/dev/null 2> >(grep -v NOTICE >&2); }

echo "== stand-ins and migrations"
must -f "$here/standins.sql"
must -f "$sql/0001_baseline_schema.sql"
for f in 0002_batch_inventory 0003_business_foundation 0004_customer_profile_fields \
         0005_storefront_foundation 0006_place_online_order 0007_online_order_fulfilment; do
  must -f "$sql/$f.sql"
  must -f "$sql/$f.sql"   # idempotent: a second run must also succeed
  echo "applied twice: $f"
done

echo "== seed"
must -f "$here/seed.sql"

echo "== order placement tests"
psql -v ON_ERROR_STOP=1 -q -f "$here/test_orders.sql" 2>&1 | grep -v NOTICE

echo "== catalogue query (the real PRODUCT_SELECT from storefront_routes.py)"
python3 - "$here" <<'PY' > "$here/.catalogue.sql"
import re, sys
src = open(sys.argv[1] + "/../../routes/storefront_routes.py").read()
query = re.search(r'PRODUCT_SELECT = """(.*?)"""', src, re.S).group(1)
query = re.sub(r":(business_id|branch_id)", r":'\1'", query)
print("\\set business_id '00000000-0000-0000-0000-000000000b01'")
print("\\set branch_id '00000000-0000-0000-0000-00000000b0b1'")
print("select name, price, available_quantity from (" + query + ") q order by name;")
PY
rows="$(psql -At -F '|' -v ON_ERROR_STOP=1 -f "$here/.catalogue.sql")"
rm -f "$here/.catalogue.sql"
echo "$rows"
# Maize: FEFO price 120 and 15 - 5 reserved (3 + 1 + 1) = 10; Fertiliser fully reserved.
grep -qx 'Maize seed|120.00|10.000' <<<"$rows" || { echo "FAIL: maize row"; exit 1; }
grep -qx 'Fertiliser|2200.00|0.000'  <<<"$rows" || { echo "FAIL: fertiliser row"; exit 1; }
grep -qx 'No stock item||0'          <<<"$rows" || { echo "FAIL: no-stock row"; exit 1; }

echo "== race: 10 simultaneous orders for the last unit"
for i in $(seq 1 10); do
  ( psql -At -v ON_ERROR_STOP=1 -c "select public.place_online_order(
      '00000000-0000-0000-0000-000000000b01','00000000-0000-0000-0000-00000000b0b1',
      'Racer', '2547000010$(printf '%02d' "$i")', null, 'pickup', null, null, null, null,
      '[{\"product_id\":\"00000000-0000-0000-0000-000000000a04\",\"quantity\":1}]'::jsonb)" \
      >/dev/null 2>&1 && echo ok || echo rejected ) > "$here/.race.$i" &
done
wait
ok=$(cat "$here"/.race.* | grep -c '^ok$' || true)
rm -f "$here"/.race.*
reserved=$(psql -At -c "select coalesce(sum(quantity),0) from public.stock_reservations where product_id='00000000-0000-0000-0000-000000000a04' and status='active'")
echo "succeeded=$ok reserved=$reserved"
[ "$ok" = "1" ] && [ "$reserved" = "1.000" ] || { echo "FAIL: oversold the last unit"; exit 1; }

echo "== order fulfilment tests (confirm, advance, cancel, payment)"
psql -v ON_ERROR_STOP=1 -q -f "$here/test_fulfilment.sql" 2>&1 | grep -v NOTICE

echo "ALL DATABASE TESTS PASSED"
