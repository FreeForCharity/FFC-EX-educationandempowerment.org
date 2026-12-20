"""Turn the copied theme's <footer class="site-footer"> into a <div>, so the FFC
standard footer is the page's first <footer> (the post-deploy smoke test reads the first one)."""
import pathlib, sys
OPEN = b'<footer class="site-footer'
root = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else 'public')
n = 0
for f in root.rglob('*.html'):
    b = f.read_bytes(); i = b.find(OPEN)
    if i < 0: continue
    j = b.find(b'</footer>', i)
    if j < 0: continue
    b = b[:i] + b'<div class="site-footer' + b[i+len(OPEN):j] + b'</div>' + b[j+len(b'</footer>'):]
    f.write_bytes(b); n += 1
print('demoted', n)
