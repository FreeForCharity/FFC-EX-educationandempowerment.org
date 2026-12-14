#!/usr/bin/env node
/**
 * Re-wrap the policy pages of a 702 static clone in the CLONED site's own
 * header, footer, colours and fonts.
 *
 * Why: a clone keeps the template's Next.js policy routes (privacy, cookies,
 * terms, ...). Built as-is they render inside the TEMPLATE layout, with its own
 * header, footer ("Website hosted by ..."), colours and a second cookie banner,
 * so they look like another website (Clarke, nj4israel.org copy, 2026-12-06:
 * "the info in the new page footer does not seem to match that of the main
 * home footer" / "the colors are totally off brand for the site").
 *
 * What: after `next build`, for each policy page in out/, take the page's
 * <main> content, drop the template's class attributes (its colours and type
 * scale), and put it inside the clone's home page in place of that page's own
 * content region. The home page already carries the FFC footer strip and the
 * one cookie notice (integrate-clone-into-nextjs.mjs adds them), so the result
 * has exactly one of each, in the site's own design.
 *
 * Self-contained on purpose: integrate copies this file into the FFC-EX repo
 * and appends it to the repo's build script, so the repo's own Pages deploy
 * produces the same output as the 702 run.
 *
 *   node scripts/ffc-wrap-policy-pages.mjs [outDir]       (default: out)
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const POLICY_ROUTES = [
  'privacy-policy',
  'cookie-policy',
  'terms-of-service',
  'donation-policy',
  'vulnerability-disclosure-policy',
  'security-acknowledgements',
  'accessibility-statement',
];

export const WRAP_MARKER = 'ffc-policy-content';

/**
 * Find the element that opens at `start` (index of its `<`) and return the
 * index just past its matching close tag, counting nested tags of the same
 * name. -1 when unbalanced.
 */
function matchingClose(html, start, tag) {
  const re = new RegExp(`<(/?)${tag}(?=[\\s>/])[^>]*>`, 'gi');
  re.lastIndex = start;
  let depth = 0;
  let m;
  while ((m = re.exec(html))) {
    if (m[1]) {
      depth--;
      if (depth === 0) return re.lastIndex;
    } else if (!m[0].endsWith('/>')) {
      depth++;
    }
  }
  return -1;
}

/** Locate the content region of a page: [innerStart, innerEnd] or null. */
export function contentRegion(html) {
  const candidates = [
    /<main(?=[\s>])[^>]*>/i,
    /<(div|section)\b[^>]*(?<![\w-])id=["']?main-content(?=["'\s>])[^>]*>/i,
    /<(div|section)\b[^>]*(?<![\w-])id=["']?content(?=["'\s>])[^>]*>/i,
    /<(div|section)\b[^>]*(?<![\w-])class=["'](?:[^"']*\s)?site-content(?=["'\s])[^>]*>/i,
    /<(div|section)\b[^>]*(?<![\w-])id=["']?primary(?=["'\s>])[^>]*>/i,
    // Elementor theme-builder sites (Hello / ElementsKit) have no <main>: the page body is the wp-page block.
    /<div\b[^>]*\sdata-elementor-type=["']wp-page["'][^>]*>/i,
    /<article(?=[\s>])[^>]*>/i,
  ];
  for (const re of candidates) {
    const m = re.exec(html);
    if (!m) continue;
    const tag = /^<([a-z0-9]+)/i.exec(m[0])[1].toLowerCase();
    const end = matchingClose(html, m.index, tag);
    if (end === -1) continue;
    const innerStart = m.index + m[0].length;
    const innerEnd = html.lastIndexOf('</', end - 1);
    if (innerEnd >= innerStart) return [innerStart, innerEnd];
  }
  return null;
}

/** The template page's <main> inner HTML with its styling classes removed. */
export function policyBody(policyHtml) {
  const s = String(policyHtml);
  // Older FFC-EX repos wrap the policy text in <article> with no <main>.
  const r = /<main(?=[\s>])[^>]*>/i.exec(s) || /<article(?=[\s>])[^>]*>/i.exec(s);
  if (!r) return null;
  const end = matchingClose(s, r.index, /^<([a-z]+)/i.exec(r[0])[1].toLowerCase());
  if (end === -1) return null;
  let inner = s.slice(r.index + r[0].length, s.lastIndexOf('</', end - 1));
  // Next's RSC payload and any template scripts stay behind.
  inner = stripUntilStable(inner, /<script\b[\s\S]*?<\/script\b[^>]*>/gi);
  // Template colours, sizes and fonts live in class/style; the site's own CSS
  // styles bare h1/h2/p/ul/a, which is the point.
  inner = inner.replace(/\s(class|style)=("[^"]*"|'[^']*')/gi, '');
  return inner.trim();
}

/**
 * Remove every match, again until nothing changes, so a removal cannot splice
 * a new match together (`<scr<script></script>ipt>`). The input is this
 * site's own build output, not user content, but the copy should not depend
 * on that.
 */
function stripUntilStable(html, re) {
  let prev;
  let cur = html;
  do {
    prev = cur;
    cur = cur.replace(re, '');
  } while (cur !== prev);
  return cur;
}

const URL_ATTRS =
  /(\s(?:src|href|poster|action|data-src|data-bg|data-background|data-lazy-src)=)(["'])([^"']*)\2/gi;
const SRCSET_ATTRS = /(\s(?:srcset|data-srcset|data-lazy-srcset)=)(["'])([^"']*)\2/gi;

/** Prefix a document-relative URL with `up`; leave absolute, root, fragment and scheme URLs. */
function lift(url, up) {
  const u = url.trim();
  if (!u || /^(?:[a-z][a-z0-9+.-]*:|\/|#|\?|\{)/i.test(u)) return url;
  return up + u;
}

/**
 * httrack writes document-relative links (`wp-content/...`, `about/index.html`).
 * The shell is the home page, but the wrapped page lives `depth` folders down,
 * so every relative reference has to climb back up or it 404s. Rewriting
 * (rather than a <base> tag) keeps in-page `#anchors` working and stays
 * correct under a Pages basePath.
 */
export function liftRelativeUrls(html, depth) {
  const up = '../'.repeat(depth);
  if (!up) return html;
  return String(html)
    .replace(URL_ATTRS, (m, a, q, v) => `${a}${q}${lift(v, up)}${q}`)
    .replace(
      SRCSET_ATTRS,
      (m, a, q, v) =>
        `${a}${q}${v
          .split(',')
          .map((c) => c.replace(/^(\s*)(\S+)/, (x, sp, url) => sp + lift(url, up)))
          .join(',')}${q}`,
    )
    .replace(
      /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi,
      (m, a, css, z) => a + liftCssUrls(css, up) + z,
    )
    .replace(/(\sstyle=)(?:"([^"]*)"|'([^']*)')/gi, (m, a, dq, sq) =>
      dq !== undefined ? `${a}"${liftCssUrls(dq, up)}"` : `${a}'${liftCssUrls(sq, up)}'`,
    );
}

/**
 * CSS `url()` only: inside <style> and style="" — never inline JS, where
 * `new URL(x)` would be rewritten into a syntax error. `&quot;`/`&#39;` count
 * as quotes because style attributes carry them entity-encoded.
 */
function liftCssUrls(css, up) {
  return css.replace(
    /(?<![\w$.-])(url\(\s*)("|'|&quot;|&#39;|&#x27;)?((?:(?!&quot;|&#39;|&#x27;)[^"')])+?)\2?(\s*\))/gi,
    (m, a, q = '', v, z) => `${a}${q}${lift(v, up)}${q}${z}`,
  );
}

function titleOf(html) {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(String(html));
  return m ? m[1].trim() : null;
}

/**
 * Put `policyHtml`'s content into `shellHtml` (the clone's home page).
 * Returns null when either page lacks a usable region, so the caller keeps
 * the original page rather than shipping a broken one.
 */
export function wrapPolicyPage(shellHtml, policyHtml, route, depthOverride, opts = {}) {
  const shell = String(shellHtml);
  const body = opts.body ?? policyBody(policyHtml);
  const region = contentRegion(shell);
  // A shell that is not the home page already sits `shellDepth` folders down,
  // so only the difference has to be climbed.
  const shellDepth = opts.shellDepth || 0;
  const routeDepth =
    depthOverride ?? (route ? String(route).split('/').filter(Boolean).length : 0);
  const depth = Math.max(0, routeDepth - shellDepth);
  if (!body || !region) return null;
  // With an inner-page shell (Genesis themes), use the theme's own entry box
  // so the page gets the same white card, title and type as every other page.
  const block = opts.shellDepth
    ? `<article id="${WRAP_MARKER}" class="page entry"><div class="entry-content">${body}</div></article>`
    : `<div id="${WRAP_MARKER}" style="max-width:860px;margin:40px auto;padding:0 20px;` +
      `line-height:1.7">${body}</div>`;
  // Lift only the shell's own URLs; the policy body's links are root-relative.
  let out =
    liftRelativeUrls(shell.slice(0, region[0]), depth) +
    block +
    liftRelativeUrls(shell.slice(region[1]), depth);
  if (opts.shellDepth) {
    // An archive shell can carry WordPress's noindex for date archives; a
    // policy page must stay indexable.
    out = out.replace(/<meta\b[^>]*name=["']robots["'][^>]*content=["'][^"']*noindex[^>]*>/gi, '');
    // An archive shell's body classes would style the page as a listing.
    out = out.replace(/(<body\b[^>]*\bclass=")([^"]*)"/i, (m, a, cls) => {
      const kept = cls
        .split(/\s+/)
        .filter((c) => c && !/^(?:archive|date|category(?:-.*)?|blog|home|paged(?:-.*)?)$/.test(c));
      return `${a}${['page', ...kept].join(' ')}"`;
    });
  }
  const title = titleOf(policyHtml);
  if (title) out = out.replace(/<title[^>]*>[\s\S]*?<\/title>/i, () => `<title>${title}</title>`);
  // The shell is the home page: its canonical and description describe `/`.
  out = out.replace(/<link\b[^>]*rel=["']canonical["'][^>]*>/gi, '');
  out = out.replace(/<meta\b[^>]*name=["']description["'][^>]*>/gi, '');
  out = out.replace(
    /<meta\b[^>]*(?:property|name)=["'](?:og|twitter):(?:url|title|description)["'][^>]*>/gi,
    '',
  );
  out = stripUntilStable(
    out,
    /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script\b[^>]*>/gi,
  );
  if (route) {
    out = out.replace(
      /<\/title>/i,
      () =>
        `</title><link rel="canonical" href="${(process.env.FFC_CANONICAL_ORIGIN || '').replace(/\/+$/, '')}/${route}${depthOverride === 0 ? '' : '/'}">`,
    );
  }
  return out;
}

/** A page Next.js rendered (it loads /_next/ chunks), not a cloned WordPress page. */
export function isNextBuilt(html) {
  return /<script\b[^>]*\ssrc=["'][^"']*\/_next\/static\//i.test(String(html));
}

/** Re-wrap every policy page present in outDir. Returns the routes changed. */
/**
 * The page whose design the policy and 404 pages borrow. Default: the home
 * page. A site whose home page carries a hero or landing widgets (Genesis
 * Agency Pro: the "Providing Services..." banner) sets FFC_POLICY_SHELL to an
 * ordinary inner page instead, e.g. `2016/index.html`.
 */
export function shellFor(outDir) {
  const rel = (process.env.FFC_POLICY_SHELL || 'index.html').replace(/^\/+/, '');
  const path = join(outDir, rel);
  if (!existsSync(path)) return null;
  return { html: readFileSync(path, 'utf8'), depth: rel.split('/').length - 1, rel };
}

export function wrapPolicyPages(outDir) {
  const sh = shellFor(outDir);
  if (!sh) return [];
  const shell = sh.html;
  const done = [];
  for (const route of POLICY_ROUTES) {
    // trailingSlash: true exports route/index.html; the default exports
    // route.html beside index.html (falloutshelterecovillage.org), one level up.
    const found = [
      [join(outDir, route, 'index.html'), undefined],
      [join(outDir, `${route}.html`), 0],
    ].filter(([p]) => existsSync(p));
    for (const [p, depth] of found) {
      const page = readFileSync(p, 'utf8');
      if (page.includes(`id="${WRAP_MARKER}"`)) continue;
      // Only the template's own (Next-built) policy pages. A policy page the
      // cloned site had itself is already in its design (instituteofforgiveness.org).
      if (!isNextBuilt(page)) continue;
      const wrapped = wrapPolicyPage(shell, page, route, depth, { shellDepth: sh.depth });
      if (!wrapped) continue;
      writeFileSync(p, wrapped);
      if (!done.includes(route)) done.push(route);
    }
  }
  return done;
}

/**
 * The template's 404 page in the site's own design. GitHub Pages serves
 * 404.html at whatever depth the bad URL had, so the page gets a <base> at the
 * shell's own folder and every relative URL in it resolves as it does there.
 */
export function wrapNotFoundPages(outDir, basePath = process.env.NEXT_PUBLIC_BASE_PATH || '') {
  const sh = shellFor(outDir);
  if (!sh) return [];
  const done = [];
  const up = '../'.repeat(sh.depth);
  const body =
    '<header class="entry-header"><h1 class="entry-title">Not found, error 404</h1></header>' +
    '<p>The page you are looking for no longer exists. Perhaps you can return back to the ' +
    `<a href="${up || './'}">homepage</a> and see if you can find what you are looking for.</p>`;
  for (const p of [join(outDir, '404.html'), join(outDir, '404', 'index.html')]) {
    if (!existsSync(p)) continue;
    const page = readFileSync(p, 'utf8');
    if (page.includes(`id="${WRAP_MARKER}"`) || !isNextBuilt(page)) continue;
    let wrapped = wrapPolicyPage(sh.html, page, null, sh.depth, {
      shellDepth: sh.depth || 1,
      body,
    });
    if (!wrapped) continue;
    const dir = sh.rel.split('/').slice(0, -1).join('/');
    const base = `${String(basePath).replace(/\/+$/, '')}/${dir ? `${dir}/` : ''}`;
    wrapped = wrapped.replace(/<base\b[^>]*>/gi, '');
    wrapped = wrapped.replace(/<meta\b[^>]*name=["']robots["'][^>]*>/gi, '');
    wrapped = wrapped.replace(
      /<head\b[^>]*>/i,
      (h) => `${h}<base href="${base}"><meta name="robots" content="noindex">`,
    );
    wrapped = wrapped.replace(/<title[^>]*>[\s\S]*?<\/title>/i, (t) =>
      t.replace(/>[\s\S]*?</, (x) => `>Page not found | ${x.slice(1, -1).split(' | ').pop()}<`),
    );
    writeFileSync(p, wrapped);
    done.push(p);
  }
  return done;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outDir = resolve(process.argv[2] || 'out');
  const done = wrapPolicyPages(outDir);
  console.log(
    `[ffc-wrap-policy-pages] ${done.length ? done.join(', ') : 'no policy pages'} wrapped in the site's own design`,
  );
  const nf = wrapNotFoundPages(outDir);
  console.log(`[ffc-wrap-policy-pages] 404 page ${nf.length ? 'wrapped' : 'not wrapped'}`);
}
