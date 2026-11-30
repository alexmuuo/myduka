#!/usr/bin/env python3
"""Compare the API calls made by the frontend with the routes the backend serves.

Run from the repository root:

    python3 scripts/check_api_contract.py            # report only
    python3 scripts/check_api_contract.py --strict   # exit 1 if any call has no route

It reads `backend/routes/*.py` (Flask blueprints) and every `src/**/*.{js,jsx}` call
of the form `api.get(...)`, `storefrontApi...`, or `fetch(`${API_BASE}/...`)`.
Path expressions built from strings, template literals and `+` are supported; any
variable becomes a wildcard segment, and a path that starts with a variable
(for example `${base}/role`) is matched against the end of a route.

No dependencies beyond the Python standard library.
"""

import glob
import os
import re
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
METHODS = ("get", "post", "put", "patch", "delete")


def backend_routes():
    routes = []
    sources = sorted(glob.glob(os.path.join(ROOT, "backend/routes/*.py")))
    sources.append(os.path.join(ROOT, "backend/app.py"))  # app-level routes such as /api/health
    for path in sources:
        source = open(path, encoding="utf-8").read()
        prefix_match = re.search(
            r'Blueprint\(\s*"[^"]+"\s*,\s*__name__\s*,\s*url_prefix\s*=\s*"([^"]*)"',
            source,
            re.S,
        )
        prefix = prefix_match.group(1) if prefix_match else ""
        for match in re.finditer(
            r'@\w+\.route\(\s*"([^"]*)"(?:\s*,\s*methods=\[([^\]]*)\])?', source
        ):
            full = (prefix + match.group(1)).replace("/api", "", 1)
            methods = (match.group(2) or '"GET"').replace('"', "").replace("'", "")
            routes.append(
                (os.path.relpath(path, ROOT), full, [m.strip().upper() for m in methods.split(",")])
            )
    return routes


def route_regex(route_path):
    pattern = re.sub(r"<[^>]+>", "\0", route_path)
    pattern = re.escape(pattern).replace("\0", "[^/]+")
    return pattern


def read_expression(source, start):
    """Return the first call argument starting at `start` (top-level comma/paren ends it)."""
    depth, i, quote = 0, start, None
    while i < len(source):
        ch = source[i]
        if quote:
            if ch == "\\":
                i += 2
                continue
            if quote == "`" and source.startswith("${", i):
                depth += 1
                i += 2
                continue
            if quote == "`" and ch == "}" and depth > 0:
                depth -= 1
            elif ch == quote and depth == 0:
                quote = None
        else:
            if ch in "\"'`":
                quote = ch
            elif ch in "([{":
                depth += 1
            elif ch in ")]}":
                if depth == 0:
                    break
                depth -= 1
            elif ch == "," and depth == 0:
                break
        i += 1
    return source[start:i].strip()


def normalise(expression):
    """Turn a JS path expression into a path with `X` for every dynamic part."""
    parts = []
    for token in re.finditer(
        r'"((?:[^"\\]|\\.)*)"|\'((?:[^\'\\]|\\.)*)\'|`((?:[^`\\]|\\.)*)`|([A-Za-z_$][\w$.?\[\]]*)',
        expression,
    ):
        double, single, template, name = token.groups()
        if double is not None:
            parts.append(double)
        elif single is not None:
            parts.append(single)
        elif template is not None:
            parts.append(re.sub(r"\$\{[^}]*\}", "X", template))
        elif name is not None and name not in ("API_BASE",):
            parts.append("X")
    path = "".join(parts)
    path = re.sub(r"\?.*$", "", path)
    return re.sub(r"X+", "X", path)


def frontend_calls():
    calls = []
    files = glob.glob(os.path.join(ROOT, "src/**/*.js*"), recursive=True)
    for path in sorted(files):
        source = open(path, encoding="utf-8").read()
        rel = os.path.relpath(path, ROOT)
        line_of = lambda pos: source.count("\n", 0, pos) + 1

        for match in re.finditer(r"\b(api|axios)\s*\.\s*(%s)\s*\(" % "|".join(METHODS), source):
            expr = read_expression(source, match.end())
            calls.append((rel, line_of(match.start()), match.group(2).upper(), normalise(expr)))

        # Chained form: api\n.get(...)
        for match in re.finditer(r"\bapi\s*\n\s*\.\s*(%s)\s*\(" % "|".join(METHODS), source):
            expr = read_expression(source, match.end())
            calls.append((rel, line_of(match.start()), match.group(1).upper(), normalise(expr)))

        for match in re.finditer(r"fetch\(\s*`\$\{API_BASE\}", source):
            expr = read_expression(source, match.start() + len("fetch("))
            window = source[match.start(): match.start() + 400]
            method_match = re.search(r'method:\s*"([A-Z]+)"', window)
            method = method_match.group(1) if method_match else "GET"
            calls.append((rel, line_of(match.start()), method, normalise(expr)))
    return calls


def matches(method, path, routes):
    if not path:
        return True
    leading_wildcard = path.startswith("X")
    for _, route_path, route_methods in routes:
        if method not in route_methods:
            continue
        regex = route_regex(route_path)
        if leading_wildcard:
            tail = re.escape(path[1:]).replace("X", "[^/]+")
            if re.search(tail + "$", route_path.replace("<", "").replace(">", "")) or re.search(
                "(?:^|/)" + re.sub(r"\\X", "[^/]+", re.escape(path[1:])) + "$",
                re.sub(r"<[^>]+>", "X", route_path),
            ):
                return True
            continue
        candidate = re.escape(path).replace("X", "[^/]+")
        if re.fullmatch(regex, path.replace("X", "x")) or re.fullmatch(candidate, re.sub(r"<[^>]+>", "X", route_path)):
            return True
    return False


def main():
    strict = "--strict" in sys.argv
    routes = backend_routes()
    calls = frontend_calls()

    missing = [c for c in calls if not matches(c[2], c[3], routes)]

    print(f"Backend routes: {len(routes)}")
    print(f"Frontend API calls: {len(calls)}")
    print(f"Calls with no backend route: {len(missing)}\n")

    by_file = {}
    for rel, line, method, path in missing:
        by_file.setdefault(rel, []).append((line, method, path))
    for rel in sorted(by_file):
        print(rel)
        for line, method, path in by_file[rel]:
            print(f"  line {line:<5} {method:<6} {path}")

    if strict and missing:
        sys.exit(1)


if __name__ == "__main__":
    main()
