#!/usr/bin/env python3
"""Fail when hard-coded colours grow outside src/styles/theme.css.

Counts hex colours and rgb()/rgba() literals per file and compares with
scripts/theme_allowlist.json. The numbers may only go down. After removing
colours, refresh the baseline with:  python3 scripts/check_theme.py --update
`rgba(var(--primary-rgb), x)` is allowed because it follows the theme.
"""
import json, pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "src"
ALLOW = ROOT / "scripts" / "theme_allowlist.json"
PATTERN = re.compile(r"#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\((?!\s*var\()(?!\s*255\s*,\s*255\s*,\s*255)")


def count():
    result = {}
    for path in sorted(SRC.rglob("*")):
        if path.suffix not in (".jsx", ".js", ".css") or path.name in ("theme.css", "brandColors.js"):
            continue
        n = len(PATTERN.findall(path.read_text(errors="ignore")))
        if n:
            result[str(path.relative_to(ROOT))] = n
    return result


def main():
    current = count()

    if "--update" in sys.argv:
        ALLOW.write_text(json.dumps(current, indent=2, sort_keys=True) + "\n")
        print(f"baseline written: {sum(current.values())} colours in {len(current)} files")
        return 0

    baseline = json.loads(ALLOW.read_text()) if ALLOW.exists() else {}
    worse = {f: (baseline.get(f, 0), n) for f, n in current.items() if n > baseline.get(f, 0)}

    if worse:
        print("Hard-coded colours added (use tokens from src/styles/theme.css):")
        for f, (was, now) in worse.items():
            print(f"  {f}: {was} -> {now}")
        return 1

    better = sum(baseline.get(f, 0) - current.get(f, 0) for f in baseline)
    print(f"theme check ok: {sum(current.values())} colours left in {len(current)} files"
          + (f" ({better} fewer than baseline; run --update)" if better else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())
