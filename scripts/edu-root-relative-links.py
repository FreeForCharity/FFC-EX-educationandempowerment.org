#!/usr/bin/env python3
"""Education and Empowerment copy: make in-page links shell-safe. Idempotent.

Usage: edu-root-relative-links.py <public-dir>

1. httrack wrote some links relative to the page's own folder
   (`2016/index.html` links to `11/index.html`). Pages built from another
   page's shell (the recovered /183-2/ and /187-2/, and the policy pages that
   borrow 2016/index.html at build time) then point at folders that do not
   exist. Every such link is rewritten to climb to the site root first
   (`../2016/11/index.html`), which resolves the same on the original page and
   from any other page at the same depth.
2. The WordPress archive dropdown navigated to `dropdown.value`, which CodeQL
   flags as DOM text reinterpreted as a URL. The script now navigates to a
   literal list of this page's own option URLs, picked by index, so nothing
   read from the DOM becomes a URL.
"""
import json
import pathlib
import posixpath
import re
import sys

root = pathlib.Path(sys.argv[1]).resolve()
SKIP = re.compile(r'^(?:\.\./|[a-z][a-z0-9+.-]*:|/|#|\?|\{)', re.I)
ATTR = re.compile(r'(\s(?:href|src|value)=)(["\'])([^"\']*)\2', re.I)
OLD_NAV = 'document.location.href = dropdown.value;'
changed = 0

for f in sorted(root.rglob('index.html')):
    rel = f.relative_to(root)
    if rel.parts[0] in ('wp-content', 'wp-includes', '_next') or 'fonts.g' in rel.parts[0]:
        continue
    depth = len(rel.parts) - 1
    folder = posixpath.dirname(rel.as_posix())
    s = f.read_text(encoding='utf-8')
    orig = s

    if depth:
        def fix(m):
            u = m.group(3)
            if not u or SKIP.match(u) or not re.match(r'[\w.-]+/', u):
                return m.group(0)
            new = '../' * depth + posixpath.normpath(posixpath.join(folder, u))
            if u.endswith('/') and not new.endswith('/'):
                new += '/'
            return f'{m.group(1)}{m.group(2)}{new}{m.group(2)}'
        s = ATTR.sub(fix, s)

    if OLD_NAV in s:
        sel = re.search(r'<select\b[^>]*name=["\']archive-dropdown["\'][^>]*>(.*?)</select>', s, re.S)
        if sel:
            urls = re.findall(r'<option\b[^>]*value=["\']([^"\']*)["\']', sel.group(1))
            nav = (f'const ffcArchiveUrls = {json.dumps(urls)};'
                   ' const ffcUrl = ffcArchiveUrls[ dropdown.selectedIndex ];'
                   ' if ( ffcUrl ) { document.location.href = ffcUrl; }')
            s = s.replace(OLD_NAV, nav)

    if s != orig:
        f.write_text(s, encoding='utf-8')
        changed += 1

print(f'[edu-root-relative-links] {changed} pages updated')
