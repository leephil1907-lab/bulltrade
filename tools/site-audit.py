#!/usr/bin/env python3
"""
Static site audit for the public front end.

    python3 tools/site-audit.py           # human-readable report
    python3 tools/site-audit.py --json    # machine-readable

Checks the things a link checker cannot see: pages that are shipped but never
linked, translation keys that are used but missing, images that do not exist,
metadata gaps, accessibility smells, oversized assets and placeholder text.
No server needed and nothing is written.
"""
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUB = os.path.join(ROOT, "public")

PAGE_RE = re.compile(r"<title>(.*?)</title>", re.S | re.I)
I18N_ATTR = re.compile(r'data-i18n(?:-html)?="([^"]+)"')
IMG_SRC = re.compile(r'<img[^>]+src="([^"]+)"[^>]*>', re.I)
A_HREF = re.compile(r'<a[^>]+href="([^"]+)"[^>]*>', re.I)
PLACEHOLDERS = re.compile(r"\b(TODO|FIXME|XXX|lorem ipsum|coming soon|placeholder text)\b", re.I)


def pages():
    return sorted(f for f in os.listdir(PUB) if f.endswith(".html"))


def read(name):
    with open(os.path.join(PUB, name), encoding="utf-8") as fh:
        return fh.read()


def routes():
    with open(os.path.join(ROOT, "server.js"), encoding="utf-8") as fh:
        src = fh.read()
    block = src[src.index("const ROUTES = {"):]
    block = block[:block.index("};")]
    out = {}
    for m in re.finditer(r"'([^']+)':\s*'([^']+)'", block):
        out[m.group(1)] = m.group(2)
    return out


def nav_links():
    """Primary and overflow nav, straight from common.js."""
    with open(os.path.join(PUB, "assets", "js", "common.js"), encoding="utf-8") as fh:
        src = fh.read()
    out = set()
    for m in re.finditer(r"\[\s*'([^']+)',\s*'[a-z]+'", src):
        if m.group(1).startswith("/"):
            out.add(m.group(1))
    return sorted(out)


def i18n():
    with open(os.path.join(PUB, "assets", "js", "i18n-pages.js"), encoding="utf-8") as fh:
        raw = fh.read()
    start = raw.index("window.PAGE_I18N = ")
    payload = raw[start + len("window.PAGE_I18N = "):].rstrip().rstrip(";")
    return json.loads(payload)


def asset_size(path):
    full = os.path.join(PUB, path.lstrip("/"))
    return os.path.getsize(full) if os.path.exists(full) else None


def main():
    r = routes()
    routed = set(r.values())
    i18n_data = i18n()
    langs = list(i18n_data.keys())
    site_pages = pages()

    report = {
        "pages": [],
        "routing": {},
        "i18n": {},
        "images": {"missing": []},
        "links": {"dead": []},
        "meta": [],
        "a11y": [],
        "placeholders": [],
        "assets": [],
        "orphans": [],
    }

    html = {name: read(name) for name in site_pages}

    # ---- routing ----
    report["routing"]["pages_not_routed"] = sorted(set(site_pages) - routed - {"404.html"})
    report["routing"]["routes_missing_file"] = sorted(
        path for path in routed if not os.path.exists(os.path.join(PUB, path)))
    report["routing"]["route_count"] = len(r)
    report["routing"]["nav_links"] = nav_links()
    report["routing"]["nav_dead"] = [l for l in nav_links()
                                     if l.split("?")[0] not in r and not l.startswith(("http", "#", "mailto"))]

    # ---- per page ----
    linked = set()
    for name, src in html.items():
        title = (PAGE_RE.search(src).group(1).strip() if PAGE_RE.search(src) else "")
        keys = sorted(set(I18N_ATTR.findall(src)))
        missing = {lang: [k for k in keys if k not in i18n_data[lang]] for lang in langs}

        # internal links
        for href in A_HREF.findall(src):
            _bare = href.split("#")[0].split("?")[0]
            if _bare in r and r[_bare] in html:
                linked.add(r[_bare])
            if href.startswith(("http", "mailto:", "tel:", "#", "javascript:")):
                continue
            if "${" in href or "' +" in href or '"+' in href:
                continue  # built at runtime from data, not a static href
            target = href.split("#")[0].split("?")[0]
            if not target.endswith(".html") and target not in r:
                # allow static files
                if not os.path.exists(os.path.join(PUB, target.lstrip("/"))):
                    report["links"]["dead"].append({"page": name, "href": href})
                continue
            if target.endswith(".html"):
                linked.add(target.lstrip("/"))
            if target.endswith(".html") and not os.path.exists(os.path.join(PUB, target.lstrip("/"))):
                report["links"]["dead"].append({"page": name, "href": href})

        # images
        for src_attr in IMG_SRC.findall(src):
            if src_attr.startswith(("http", "data:")) or "${" in src_attr or "' +" in src_attr or '"+' in src_attr:
                continue
            if not os.path.exists(os.path.join(PUB, src_attr.lstrip("/"))):
                report["images"]["missing"].append({"page": name, "src": src_attr})

        # metadata
        desc_ok = False
        for tag in re.findall(r"<meta[^>]*>", src, re.I):
            if 'name="description"' in tag:
                cm = re.search(r'content="([^"]*)"', tag)
                if cm and len(cm.group(1)) >= 20:
                    desc_ok = True
        has_desc = desc_ok
        has_canon = 'rel="canonical"' in src
        noindex = 'name="robots" content="noindex' in src
        if not (has_desc and has_canon) and not noindex:
            report["meta"].append({"page": name, "description": has_desc,
                                   "canonical": has_canon, "noindex": noindex})

        # accessibility smells
        imgs_no_alt = [m for m in re.finditer(r"<img[^>]*>", src)
                       if "alt=" not in m.group(0)]
        inputs_no_label = re.findall(r'<input[^>]+id="([^"]+)"[^>]*>', src)
        labeled = set(re.findall(r'<label[^>]+for="([^"]+)"', src))
        unlabeled = [i for i in inputs_no_label
                     if i not in labeled and 'type="hidden"' not in src.split(i)[0][-200:]]
        empty_buttons = re.findall(r"<button[^>]*>\s*</button>", src)
        if imgs_no_alt or unlabeled or empty_buttons:
            report["a11y"].append({"page": name, "img_no_alt": len(imgs_no_alt),
                                   "inputs_unlabeled": len(unlabeled),
                                   "empty_buttons": len(empty_buttons)})

        # placeholders
        for m in PLACEHOLDERS.finditer(src):
            report["placeholders"].append({"page": name, "match": m.group(0)})

        report["pages"].append({
            "page": name,
            "title": title,
            "title_len": len(title),
            "i18n_keys": len(keys),
            "i18n_missing": {k: v for k, v in missing.items() if v},
            "kb": round(len(src.encode()) / 1024, 1),
        })

    # ---- orphan pages: shipped and routed, but linked from nowhere ----
    # chrome links (nav, footer, menus) live in common.js as '"/route"' literals
    with open(os.path.join(PUB, "assets", "js", "common.js"), encoding="utf-8") as fh:
        chrome = fh.read()
    for m in re.finditer(r"'(/[a-z0-9\-]*)'", chrome):
        route = m.group(1)
        if route in r and r[route] in html:
            linked.add(r[route])
    for name in site_pages:
        if name in ("404.html", "offline.html"):
            continue
        if name not in linked:
            report["orphans"].append(name)
    report["orphans"] = sorted(report["orphans"])
    report["routing"]["route_targets"] = len(set(r.values()))

    # ---- big assets ----
    for root, _dirs, files in os.walk(PUB):
        for f in files:
            p = os.path.join(root, f)
            size = os.path.getsize(p)
            if size > 400 * 1024:
                report["assets"].append({
                    "path": "/" + os.path.relpath(p, PUB),
                    "kb": round(size / 1024),
                })
    report["assets"].sort(key=lambda a: -a["kb"])

    if "--json" in sys.argv:
        print(json.dumps(report, indent=2))
        return

    print("PAGES: %d   ROUTES: %d   LANGUAGES: %d" % (len(site_pages), len(r), len(langs)))
    print("\n-- routing --")
    print("  pages not routed:", ", ".join(report["routing"]["pages_not_routed"]) or "none")
    print("  routes with no file:", ", ".join(report["routing"]["routes_missing_file"]) or "none")
    print("  nav links:", len(report["routing"]["nav_links"]),
          "| dead:", len(report["routing"]["nav_dead"]))
    for d in report["routing"]["nav_dead"]:
        print("    ✗", d)

    print("\n-- dead internal links --")
    print("  none" if not report["links"]["dead"] else "")
    for d in report["links"]["dead"]:
        print("  ✗ %s -> %s" % (d["page"], d["href"]))

    print("\n-- missing images --")
    print("  none" if not report["images"]["missing"] else "")
    for d in report["images"]["missing"]:
        print("  ✗ %s -> %s" % (d["page"], d["src"]))

    print("\n-- i18n gaps --")
    gaps = [(p["page"], m) for p in report["pages"] for m in [p["i18n_missing"]] if m]
    if not gaps:
        print("  none")
    for page, miss in gaps:
        for lang, keys in miss.items():
            print("  ✗ %s [%s] missing %d: %s" % (page, lang, len(keys), ", ".join(keys[:6]) + ("…" if len(keys) > 6 else "")))

    print("\n-- metadata gaps (no description/canonical, not noindex) --")
    for m in report["meta"]:
        print("  · %s  description=%s canonical=%s" % (m["page"], m["description"], m["canonical"]))

    print("\n-- accessibility --")
    for a in report["a11y"]:
        print("  · %s  img-no-alt=%d unlabeled-inputs=%d empty-buttons=%d"
              % (a["page"], a["img_no_alt"], a["inputs_unlabeled"], a["empty_buttons"]))

    print("\n-- placeholder text --")
    print("  none" if not report["placeholders"] else "")
    for p in report["placeholders"][:20]:
        print("  · %s: %s" % (p["page"], p["match"]))

    print("\n-- pages not linked from anywhere --")
    print("  " + (", ".join(report["orphans"]) or "none"))

    print("\n-- assets over 400 kB --")
    for a in report["assets"][:12]:
        print("  %6d kB  %s" % (a["kb"], a["path"]))


if __name__ == "__main__":
    main()
