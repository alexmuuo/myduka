"""Fail when an ORM model declares a column the migrated database does not have.

A missing column only shows up at runtime as "column X does not exist" on the
first request that touches that model (this is how categories.color slipped
through). Reads the model files as text, so it needs no Flask or SQLAlchemy.
Run after the migrations, with the usual PG* environment variables set.
"""
import glob
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]

rows = subprocess.run(
    ["psql", "-tA", "-F", "|", "-c",
     "select table_name, column_name from information_schema.columns where table_schema = 'public'"],
    check=True, capture_output=True, text=True,
).stdout.split("\n")

live = {}
for row in rows:
    if "|" in row:
        table, column = row.split("|", 1)
        live.setdefault(table, set()).add(column)

problems = []
for path in sorted(glob.glob(str(ROOT / "models" / "*.py"))):
    source = pathlib.Path(path).read_text()
    for match in re.finditer(r"class (\w+)\(.*?\):(.*?)(?=\nclass |\Z)", source, re.S):
        body = match.group(2)
        table = re.search(r'__tablename__\s*=\s*"(\w+)"', body)
        if not table:
            continue
        name = table.group(1)
        if name not in live:
            problems.append(f"{pathlib.Path(path).name}: table {name} is not in the database")
            continue
        for column in re.finditer(
            r'^\s+(\w+)\s*=\s*(?:db\.)?Column\(\s*(?:"(\w+)")?', body, re.M
        ):
            wanted = column.group(2) or column.group(1)
            if wanted not in live[name]:
                problems.append(f"{pathlib.Path(path).name}: {name}.{wanted} is not in the database")

if problems:
    print("Model and database disagree:")
    print("\n".join("  " + p for p in problems))
    sys.exit(1)
print("models match the database")
