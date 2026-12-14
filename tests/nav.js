'use strict';
/* ============================================================
   Navigation wiring check — every menu destination must exist.
   Usage: node tests/nav.js            (server must be running)

   The header menu is built from NAV_PRIMARY / NAV_GROUPS in
   public/assets/js/common.js, so a typo there produces a menu
   item that 404s on click and nothing else in the suite notices
   (tests/links.js only reads static HTML, and the menu is
   rendered by JavaScript).

   This suite reads the two arrays straight out of common.js,
   fetches every destination the server would serve, and checks
   that any #section target really exists on its page. It also
   proves the menu is fully translated: every label and group
   heading must resolve in all seven languages.
   ============================================================ */
const fs = require('fs');
const path = require('path');

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const ROOT = path.join(__dirname, '..');

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  if (cond) { pass++; console.log('  \u2714 ' + name); }
  else { fail++; console.log('  \u2718 ' + name + (extra !== undefined ? ' \u2014 ' + JSON.stringify(extra).slice(0, 200) : '')); }
};

const common = fs.readFileSync(path.join(ROOT, 'public', 'assets', 'js', 'common.js'), 'utf8');

// Pull the arrays out of common.js and evaluate them as data. They are plain
// literals on purpose, which is what makes this check possible without a DOM.
function readArray(name) {
  const m = common.match(new RegExp('const ' + name + ' = (\\[[\\s\\S]*?\\n\\]);'));
  if (!m) return null;
  return new Function('return ' + m[1])();
}

const PRIMARY = readArray('NAV_PRIMARY');
const GROUPS = readArray('NAV_GROUPS');

console.log('\n=== NAVIGATION ===\n');

ok('NAV_PRIMARY parses out of common.js', Array.isArray(PRIMARY) && PRIMARY.length >= 3, PRIMARY && PRIMARY.length);
ok('NAV_GROUPS parses out of common.js', Array.isArray(GROUPS) && GROUPS.length >= 3, GROUPS && GROUPS.length);

if (!PRIMARY || !GROUPS) {
  console.log(`\n========== NAV: ${pass} passed, ${fail} failed ==========`);
  process.exit(1);
}

// ---- 1. shape -------------------------------------------------------------
const items = [];
for (const g of GROUPS) {
  ok(`group "${g.key}" has a heading and items`, typeof g.key === 'string' && Array.isArray(g.items) && g.items.length > 0);
  for (const it of g.items) {
    ok(`item in "${g.key}" is [href, label, icon]`, Array.isArray(it) && it.length >= 3 && typeof it[0] === 'string', it);
    items.push({ group: g.key, href: it[0], key: it[1], icon: it[2], kind: it[3] });
  }
}
for (const it of PRIMARY) ok(`primary link ${it[0]} is [href, label, icon]`, Array.isArray(it) && it.length === 3, it);

// ---- 2. no dead ends ------------------------------------------------------
const tourItems = items.filter(i => i.kind === 'tour');
ok('the guide entry is the only non-page row', tourItems.length === 1, tourItems.map(i => i.key));
ok('guide renders as a button, not a dead "#" link', /data-tour-start/.test(common));

const pageItems = items.filter(i => i.kind !== 'tour');
ok('no menu row uses a bare "#" href', pageItems.every(i => !/^#/.test(i.href)), pageItems.filter(i => /^#/.test(i.href)));

const dupes = pageItems.filter((i, n) => pageItems.findIndex(x => x.href === i.href) !== n);
ok('no duplicate destinations inside the panel', dupes.length === 0, dupes.map(d => d.href));

(async () => {
  const htmlCache = new Map();
  const getHTML = async p => {
    if (htmlCache.has(p)) return htmlCache.get(p);
    let out;
    try {
      const r = await fetch(BASE + p);
      out = { status: r.status, html: await r.text() };
    } catch (e) { out = { status: 0, html: '' }; }
    htmlCache.set(p, out);
    return out;
  };

  console.log('\n--- destinations ---');
  for (const href of [...new Set(pageItems.map(i => i.href))]) {
    const [p, frag] = href.split('#');
    const r = await getHTML(p);
    ok(`${href} resolves (${r.status})`, r.status === 200, r.status);
    if (frag && r.status === 200) {
      ok(`${href} has an #${frag} target on the page`, new RegExp('id="' + frag + '"').test(r.html));
    }
  }

  console.log('\n--- primary bar ---');
  for (const [href] of PRIMARY) {
    const r = await getHTML(href);
    ok(`${href} resolves (${r.status})`, r.status === 200, r.status);
  }

  // ---- 3. every label exists in every language ----------------------------
  // The table is read straight from source rather than evaluated: it lives in a
  // DOM-dependent file, and a block-level text check catches exactly the failure
  // we care about — a label added to English and forgotten everywhere else.
  console.log('\n--- translations ---');
  const blocks = {};
  for (const lang of ['en', 'es', 'fr', 'pt', 'de', 'zh', 'hi']) {
    const start = common.indexOf('\n  ' + lang + ': {');
    if (start < 0) continue;
    const end = common.indexOf('\n  },', start);
    blocks[lang] = end > start ? common.slice(start, end) : '';
  }
  const langs = Object.keys(blocks);
  ok('seven languages are shipped', langs.length === 7, langs);

  const has = (block, key) => new RegExp("'" + key.replace(/\./g, '\\.') + "'\\s*:").test(block);
  const needed = [...new Set([
    ...PRIMARY.map(([, key]) => 'nav.' + key),
    ...items.map(i => 'nav.' + i.key),
    ...GROUPS.map(g => 'navg.' + g.key),
    'nav.more', 'nav.footNote', 'nav.footCta'
  ])];

  for (const lang of langs) {
    const missing = needed.filter(k => !has(blocks[lang], k));
    ok(`${lang}: all ${needed.length} menu labels translated`, missing.length === 0, missing);
  }

  console.log(`\n========== NAV: ${pass} passed, ${fail} failed ==========`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('NAV crashed:', e); process.exit(1); });
