"""Runs every statement in inventory_queries.py against a SCRATCH PostgreSQL
(after 0001, 0002 and tests/batch_inventory_test.sql have been loaded) and
checks the results. Needs only the psql CLI.

    python3 check_inventory_queries.py <psql args, e.g. -h /tmp/pgtest -p 54329 -d t2>
"""
import os
import re
import subprocess
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", ".."))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))
import inventory_queries as q  # noqa: E402

PSQL = ["psql", "-X", "-At", "-F", "|", "-v", "ON_ERROR_STOP=1"] + sys.argv[1:]
BIZ = "11111111-1111-1111-1111-111111111111"
OTHER_BIZ = "22222222-2222-2222-2222-222222222222"
MAIN = "aaaaaaaa-0000-0000-0000-000000000001"
SECOND = "aaaaaaaa-0000-0000-0000-000000000002"
BOTTLE = "dddddddd-0000-0000-0000-000000000001"
USER = "00000000-0000-0000-0000-0000000000a1"
failures = 0


def run(sql, params):
    def sub(match):
        value = params[match.group(1)]
        if value is None:
            return "NULL"
        return "'" + str(value).replace("'", "''") + "'"

    rendered = re.sub(r"(?<![:\w]):([a-z_]+)\b", sub, sql)
    result = subprocess.run(PSQL, input=rendered, capture_output=True, text=True)
    if result.returncode != 0:
        return None, result.stderr.strip()
    return [line for line in result.stdout.splitlines() if line], None


def check(name, sql, params, expect=None):
    global failures
    rows, err = run(sql, params)
    if err:
        failures += 1
        print(f"FAIL {name}: {err}")
        return rows
    ok = expect(rows) if expect else True
    if not ok:
        failures += 1
    print(("ok   " if ok else "FAIL ") + f"{name}: {len(rows)} row(s)"
          + ("" if ok else f" -> {rows[:3]}"))
    return rows


base = {"business_id": BIZ}
page = {"limit": 50, "offset": 0}

check("stock_levels (all)", q.stock_levels(), base, lambda r: len(r) >= 2)
check("stock_levels (branch)", q.stock_levels(branch=True), {**base, "branch_id": SECOND},
      lambda r: len(r) == 1 and r[0].split("|")[-3] == "20.000")
check("stock_levels (other business sees nothing of A)", q.stock_levels(), {"business_id": OTHER_BIZ},
      lambda r: len(r) == 0)

rows_sql, count_sql = q.receipt_list()
check("receipt_list", rows_sql, {**base, **page}, lambda r: len(r) >= 3)
check("receipt_list count", count_sql, base, lambda r: int(r[0]) >= 3)
rows_sql, count_sql = q.receipt_list(branch=True, date_from=True, date_to=True)
check("receipt_list filters", rows_sql,
      {**base, **page, "branch_id": MAIN, "date_from": "2000-01-01", "date_to": "2100-01-01"},
      lambda r: len(r) >= 1)
rid = check("pick a receipt", "SELECT id FROM public.stock_receipts WHERE business_id = :business_id LIMIT 1", base)[0]
check("receipt_detail", q.RECEIPT_DETAIL, {**base, "receipt_id": rid}, lambda r: len(r) == 1)
check("receipt_batches", q.RECEIPT_BATCHES, {**base, "receipt_id": rid}, lambda r: len(r) >= 1)
check("receipt_detail wrong business", q.RECEIPT_DETAIL, {"business_id": OTHER_BIZ, "receipt_id": rid},
      lambda r: len(r) == 0)

rows_sql, count_sql = q.batch_list()
check("batch_list (open only)", rows_sql, {**base, **page}, lambda r: len(r) >= 3)
rows_sql, count_sql = q.batch_list(branch=True, product=True, include_empty=True, expiring_before=True)
check("batch_list (all filters)", rows_sql,
      {**base, **page, "branch_id": MAIN, "product_id": BOTTLE, "expiring_before": "2100-01-01"},
      lambda r: len(r) >= 1)
check("batch_list count", count_sql,
      {**base, "branch_id": MAIN, "product_id": BOTTLE, "expiring_before": "2100-01-01"},
      lambda r: int(r[0]) >= 1)

check("valuation", q.valuation(), base, lambda r: len(r) >= 2)
check("valuation (branch)", q.valuation(branch=True), {**base, "branch_id": MAIN}, lambda r: len(r) >= 1)
# A live (not reversed) sale: 3 units at 150 from the oldest batch (cost 100, FIFO in the seed).
setup = """
INSERT INTO public.pos_sales (id, business_id, branch_id, cashier_id, sale_number, status)
VALUES ('55555555-0000-0000-0000-0000000000f1', :business_id, 'aaaaaaaa-0000-0000-0000-000000000001',
        '00000000-0000-0000-0000-0000000000c1', 'P-1', 'completed');
INSERT INTO public.pos_sale_items (id, business_id, sale_id, product_id, product_name, quantity, unit_price, line_total)
VALUES ('66666666-0000-0000-0000-0000000000f1', :business_id, '55555555-0000-0000-0000-0000000000f1',
        'dddddddd-0000-0000-0000-000000000001', 'Bottle', 3, 150, 450);
SELECT public.allocate_sale_stock(:business_id, '66666666-0000-0000-0000-0000000000f1');
"""
check("setup live sale", setup, base, lambda r: float(r[-1]) == 100.0)
check("profitability", q.profitability(), base,
      lambda r: len(r) == 1 and float(r[0].split("|")[-1]) == 150.0 and float(r[0].split("|")[-2]) == 300.0)
check("profitability (filters)", q.profitability(branch=True, date_from=True, date_to=True),
      {**base, "branch_id": MAIN, "date_from": "2000-01-01", "date_to": "2100-01-01"},
      lambda r: len(r) == 1)
check("profitability (future range is empty)", q.profitability(date_from=True),
      {**base, "date_from": "2100-01-01"}, lambda r: len(r) == 0)
check("next_price", q.NEXT_PRICE, {**base, "branch_id": MAIN, "product_id": BOTTLE},
      lambda r: len(r) == 1 and r[0].split("|")[0] != "")

rows_sql, count_sql = q.transfer_list()
check("transfer_list", rows_sql, {**base, **page}, lambda r: len(r) >= 1)
rows_sql, count_sql = q.transfer_list(branch=True)
check("transfer_list (branch)", rows_sql, {**base, **page, "branch_id": SECOND}, lambda r: len(r) >= 1)
check("transfer_list count", count_sql, {**base, "branch_id": SECOND}, lambda r: int(r[0]) >= 1)
tid = check("pick a transfer", "SELECT id FROM public.stock_transfers WHERE business_id = :business_id LIMIT 1", base)[0]
check("transfer_detail", q.TRANSFER_DETAIL, {**base, "transfer_id": tid}, lambda r: len(r) == 1)
check("transfer_items", q.TRANSFER_ITEMS, {**base, "transfer_id": tid}, lambda r: len(r) >= 1)

check("product_default_prices", q.PRODUCT_DEFAULT_PRICES,
      {**base, "product_ids": "{" + BOTTLE + "}"}, lambda r: len(r) == 1)
check("product_default_prices (other business)", q.PRODUCT_DEFAULT_PRICES,
      {"business_id": OTHER_BIZ, "product_ids": "{" + BOTTLE + "}"}, lambda r: len(r) == 0)

items = '[{"product_id":"%s","quantity":"7.500","batch_number":null,"expiry_date":"2027-06-30","buying_price":"95.00","selling_price":"140.00"}]' % BOTTLE
check("receive_stock via route SQL", q.RECEIVE_STOCK,
      {**base, "branch_id": SECOND, "user_id": USER, "items": items,
       "supplier_id": None, "reference": "ROUTE-TEST-1", "notes": None},
      lambda r: len(r) == 1)
rows, err = run(q.RECEIVE_STOCK, {**base, "branch_id": SECOND, "user_id": USER, "items": items,
                                  "supplier_id": None, "reference": "ROUTE-TEST-1", "notes": None})
print(("ok   " if err and "stock_receipts_reference_key" in err else "FAIL ")
      + "duplicate receipt reference rejected")
failures += 0 if err and "stock_receipts_reference_key" in err else 1
rows, err = run(q.RECEIVE_STOCK, {**base, "branch_id": "bbbbbbbb-0000-0000-0000-000000000001", "user_id": USER,
                                  "items": items, "supplier_id": None, "reference": None, "notes": None})
print(("ok   " if err and "foreign key" in err else "FAIL ") + "branch of another business rejected")
failures += 0 if err and "foreign key" in err else 1
check("execute_transfer via route SQL", q.EXECUTE_TRANSFER,
      {**base, "from_branch_id": MAIN, "to_branch_id": SECOND, "user_id": USER,
       "items": '[{"product_id":"%s","quantity":"1.000"}]' % BOTTLE,
       "reference": "ROUTE-TRF-1", "notes": None}, lambda r: len(r) == 1)
check("reconciliation still clean", "SELECT * FROM public.report_batch_reconciliation", base,
      lambda r: len(r) == 0)

print("\nFAILURES:", failures)
sys.exit(1 if failures else 0)
