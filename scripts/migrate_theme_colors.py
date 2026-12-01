#!/usr/bin/env python3
"""One-off codemod: replace hard-coded colours with theme tokens (see docs/WORK_PLAN.md 2.3).

Property-aware: white is --text-inverse for `color`, --surface elsewhere.
Run from the repo root: python3 scripts/migrate_theme_colors.py [files...]
"""
import re, sys, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "src"
theme = (SRC / "styles" / "theme.css").read_text()
KNOWN = set(re.findall(r"(--[a-z0-9-]+)\s*:", theme))

def group(token, *hexes):
    return {h: token for h in hexes}

MAP = {}
for token, hexes in {
    "--text-secondary": "64748b",
    "--text-muted": "94a3b8 7b8798 7b8495 8490a0",
    "--text-primary": "172033 344054 334155",
    "--border": "e2e8f0 e7eaf0 e5e7eb e7ebf2 e9edf3 e8edf3 edf0f5 dce2eb",
    "--border-strong": "cbd5e1 d8dee9",
    "--surface-secondary": "f8fafc f8f9fc f5f7fb",
    "--surface-hover": "f1f5f9",
    "--background": "f6f7fb",
    "--primary": "635bff 7c3aed 7e22ce",
    "--primary-hover": "635bdb 5148e5",
    "--primary-light": "eeedff f0efff f0f1ff f5f3ff f3e8ff",
    "--success": "15803d 166534 059669 16a34a 047857 16a36a 0f7a4d",
    "--success-bg": "dcfce7 ecfdf5 ecfdf3 e7f6ef e7f8ef",
    "--danger": "dc2626 b91c1c 991b1b b42318 e11d48",
    "--danger-bg": "fee2e2 fecaca fecdca fef3f2 fef2f2 fff1f2",
    "--info": "1d4ed8 1e40af 2563eb",
    "--info-bg": "dbeafe eff6ff bfdbfe",
    "--warning-bg": "fef3c7 ffedd5 fff7ed",
    "--warning": "a16207 ea580c",
}.items():
    for h in hexes.split():
        MAP[h] = token

HEX = re.compile(r"#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b")
FALLBACK = re.compile(r"var\((--[a-z0-9-]+)\s*,\s*#[0-9a-fA-F]{3,8}\s*\)")

def prop_before(text, pos):
    line_start = text.rfind("\n", 0, pos) + 1
    chunk = text[line_start:pos]
    m = re.search(r"([A-Za-z-]+)\s*[:=]\s*[^:;=]*$", chunk)
    return (m.group(1).lower() if m else "")

def norm(h):
    h = h.lower()
    return "".join(c * 2 for c in h) if len(h) == 3 else h

def convert(text):
    text = FALLBACK.sub(lambda m: f"var({m.group(1)})" if m.group(1) in KNOWN else m.group(0), text)

    def rep(m):
        h = norm(m.group(1))
        prop = prop_before(text, m.start())
        if h == "ffffff":
            return "var(--text-inverse)" if prop in ("color", "fill", "stroke") else "var(--surface)"
        if h == "0f172a":
            return "var(--text-primary)" if prop in ("color", "fill", "stroke") else "var(--secondary)"
        token = MAP.get(h)
        return f"var({token})" if token else m.group(0)

    # Recompute positions lazily: re.sub passes original-string matches only for this text.
    out = HEX.sub(rep, text)
    out = re.sub(r"rgba\(\s*15\s*,\s*23\s*,\s*42\s*,\s*0?\.(?:4|5)\d*\s*\)", "var(--overlay)", out)
    return out

def main():
    files = [pathlib.Path(a) for a in sys.argv[1:]] or [
        p for p in SRC.rglob("*") if p.suffix in (".jsx", ".css", ".js") and p.name != "theme.css"
    ]
    changed = 0
    for p in files:
        before = p.read_text()
        after = convert(before)
        if after != before:
            p.write_text(after)
            changed += 1
    print(f"updated {changed} files")

if __name__ == "__main__":
    main()
