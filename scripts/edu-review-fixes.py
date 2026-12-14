#!/usr/bin/env python3
"""Education and Empowerment copy fixes (review 2026-12-14). Idempotent. Usage: edufix.py <public-dir>"""
import pathlib, re, sys
root = pathlib.Path(sys.argv[1]).resolve()
counts = {}
def bump(k): counts[k] = counts.get(k, 0) + 1
def remove_balanced(s, open_re, tag):
    m = re.search(open_re, s)
    if not m: return s, False
    depth, pos = 1, m.end()
    t = re.compile(r'<(/?)%s\b[^>]*>' % tag, re.I)
    while depth:
        x = t.search(s, pos)
        if not x: return s, False
        depth += -1 if x.group(1) else 1
        pos = x.end()
    return s[:m.start()] + s[pos:], True
CONTACT = ('<div class="ffc-contact-static"><p><strong>Email:</strong> <a href="mailto:connecting@educationandempowerment.org">connecting@educationandempowerment.org</a><br>'
           '<strong>Phone:</strong> <a href="tel:+18632295485">(863) 229-5485</a></p></div>')
for p in root.rglob('*.html'):
    rel = p.relative_to(root)
    if rel.parts[0] in ('_next', '_ffc-assets'): continue
    s = p.read_text(encoding='utf-8', errors='surrogateescape'); o = s
    depth = len(rel.parts) - 1
    pre = '../' * depth or './'
    # wpDiscuz comment area + "Leave a Comment" links
    s, ok = remove_balanced(s, r"<div id=['\"]comments['\"][^>]*>", 'div')
    if ok: bump('comments')
    s2 = re.sub(r'\s*<span class="entry-comments-link">.*?</span>', '', s)
    if s2 != s: bump('leave-comment'); s = s2
    # search widget (no search on a static site)
    s, ok = remove_balanced(s, r'<section id="search-\d+" class="widget widget_search">', 'section')
    if ok: bump('search')
    # archives dropdown root paths
    s2 = re.sub(r"<option value='/(\d{4}/\d{2}/)'", lambda m: "<option value='%s%s'" % (pre, m.group(1)), s)
    if s2 != s: bump('archives'); s = s2
    # theme credit: drop the WordPress / Log in tail
    s2 = s.replace(' · <a href="https://wordpress.org/">WordPress</a> · Log in</p>', '</p>')
    if s2 != s: bump('credit'); s = s2
    # contact page: AJAX form -> static contact details
    if rel.parts[0] == 'connect-with-us':
        s2 = re.sub(r'<form id="forminator-module-\d+".*?</form>', CONTACT, s, flags=re.S)
        if s2 != s: bump('contact'); s = s2
    if s != o:
        p.write_text(s, encoding='utf-8', errors='surrogateescape'); bump('files')
print(counts)
