'use strict';
/**
 * Academy / library consistency tests — no server required.
 *
 *   node tests/academy.js
 *
 * The lesson bodies render from public/community.html while the server owns the
 * canonical outline in lib/curriculum.js (progress, library page, dashboard).
 * If those two drift, a member is told "lesson 7 of 9" on one page and shown a
 * different lesson on another — the exact kind of quiet bug these checks catch.
 */
const fs = require('fs');
const path = require('path');
const curriculum = require('../lib/curriculum');

const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('  ✔ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? ' — ' + extra : '')); }
};

const community = fs.readFileSync(path.join(ROOT, 'public', 'community.html'), 'utf8');
const LESSON_RE = /\{ t: '([^']+)', m: '([^']+)'/g;
const pageLessons = [];
let m;
while ((m = LESSON_RE.exec(community))) pageLessons.push({ t: m[1], m: parseInt(m[2], 10) });

console.log('\n=== ACADEMY CURRICULUM ===\n');
ok('community.html exposes 9 lessons', pageLessons.length === 9, 'found ' + pageLessons.length);
ok('curriculum.js exposes the same number', curriculum.LESSONS.length === pageLessons.length,
  curriculum.LESSONS.length + ' vs ' + pageLessons.length);

let titlesMatch = true, minutesMatch = true;
pageLessons.forEach((p, i) => {
  const l = curriculum.LESSONS[i];
  if (!l || l.t !== p.t) { titlesMatch = false; console.log('    title ' + i + ': page "' + p.t + '" vs curriculum "' + (l && l.t) + '"'); }
  if (!l || l.m !== p.m) { minutesMatch = false; console.log('    minutes ' + i + ': page ' + p.m + ' vs curriculum ' + (l && l.m)); }
});
ok('lesson titles match the curriculum', titlesMatch);
ok('lesson lengths match the curriculum', minutesMatch);
ok('lesson indexes are 0..n-1 in order', curriculum.LESSONS.every((l, i) => l.i === i));

// ---- progress maths ----
const empty = curriculum.outline([]);
ok('empty progress is 0%', empty.percent === 0 && empty.done.length === 0);
ok('empty progress points at lesson 0', empty.next === 0);
ok('total minutes is the sum of the lessons', empty.totalMinutes === curriculum.LESSONS.reduce((n, l) => n + l.m, 0));

const some = curriculum.outline([0, 2, 2, '3', 99, -1, null]);
ok('duplicates, strings and out-of-range indexes are ignored', JSON.stringify(some.done) === '[0,2,3]', JSON.stringify(some.done));
ok('percent rounds to the nearest whole number', some.percent === Math.round(3 / 9 * 100));
ok('minutesDone only counts completed lessons',
  some.minutesDone === [0, 2, 3].reduce((n, i) => n + curriculum.LESSONS[i].m, 0));
ok('next lesson skips completed ones', some.next === 1);

const all = curriculum.outline(curriculum.LESSONS.map(l => l.i));
ok('finishing everything is 100% with no next lesson', all.percent === 100 && all.next === undefined);
ok('outline carries a per-lesson done flag', all.lessons.every(l => l.done === true));

// ---- wiring: the pages that read the outline ----
const library = fs.readFileSync(path.join(ROOT, 'public', 'library.html'), 'utf8');
const server = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
ok('/library page exists and calls the member endpoint', /BB\.api\('\/api\/library'/.test(library));
ok('/library serves the free checklist download', /downloads\/5-step-crypto-quickstart-checklist\.pdf/.test(server) && library.includes('href="${esc(f.href)}"'));
ok('/library page keeps its reset flow honest (per-lesson POST)',
  library.includes("'/api/academy/lesson'") && library.includes('done: false'));
ok('library page is noindex (member-only)', /name="robots" content="noindex/.test(library));

ok('server routes /library', /'\/library': 'library\.html'/.test(server));
ok('server exposes GET /api/academy', server.includes("api['GET /api/academy']"));
ok('server exposes POST /api/academy/lesson', server.includes("api['POST /api/academy/lesson']"));
ok('server exposes GET /api/library', server.includes("api['GET /api/library']"));
ok('academy endpoints require a session to write', /api\['POST \/api\/academy\/lesson'\][\s\S]{0,200}requireUser\(req, res, cookies\)/.test(server));

ok('community page syncs progress to the account', community.includes("fetch('/api/academy/lesson'"));
ok('community page pulls saved progress on load', community.includes("fetch('/api/academy'"));
ok('community page keeps a guest fallback', /stored on this device/.test(community));

// ---- public curriculum preview (what a guest sees at /community#academy) ----
ok('guests get a real curriculum, not just a wall', community.includes('id="acadPreviewList"'));
ok('the preview is built from the same LESSONS array', /renderAcademyPreview[\s\S]*LESSONS\.map\(/.test(community));
ok('lesson one is the free preview', /const locked = i > 0/.test(community));
ok('locked rows explain themselves instead of promising a future feature',
  /aca\.lockNote/.test(community) && !/coming soon/i.test(community));

// ---- the new copy is translated everywhere --------------------------------
const i18nPages = fs.readFileSync(path.join(ROOT, 'public', 'assets', 'js', 'i18n-pages.js'), 'utf8');
const acaKeys = ['aca.s1', 'aca.s2', 'aca.s3', 'aca.s4', 'aca.s5', 'aca.s6',
  'aca.free', 'aca.locked', 'aca.lockNote', 'aca.lockToast'];
let acaMissing = [];
for (const lang of ['en', 'es', 'fr', 'pt', 'de', 'zh', 'hi']) {
  const start = i18nPages.indexOf('  "' + lang + '": {');
  const end = i18nPages.indexOf('\n  },', start);
  const block = i18nPages.slice(start, end);
  for (const k of acaKeys) if (!block.includes('"' + k + '"')) acaMissing.push(lang + ':' + k);
}
ok('all 7 languages carry the academy preview copy', acaMissing.length === 0, acaMissing);


const dash = fs.readFileSync(path.join(ROOT, 'public', 'dashboard.html'), 'utf8');
ok('dashboard links to the library', dash.includes('href="/library"'));

// ---- i18n coverage ----
const raw = fs.readFileSync(path.join(ROOT, 'public', 'assets', 'js', 'i18n-pages.js'), 'utf8');
const i18n = JSON.parse(raw.slice(raw.indexOf('window.PAGE_I18N = ') + 19).trim().replace(/;$/, ''));
const langs = Object.keys(i18n);
const used = [...library.matchAll(/data-i18n="(lib\.[a-zA-Z0-9]+)"/g)].map(x => x[1])
  .concat([...dash.matchAll(/data-i18n="(dash\.lib)"/g)].map(x => x[1]));
ok('library strings are translated in every language',
  used.every(k => langs.every(l => typeof i18n[l][k] === 'string' && i18n[l][k].length > 0)),
  used.filter(k => langs.some(l => !i18n[l][k])).join(', '));
ok('the trading notice and deposit pause are translated everywhere',
  ['trd.simExec', 'fund.paused'].every(k => langs.every(l => i18n[l][k] && i18n[l][k].length > 10)));

console.log('\n========== ACADEMY: ' + pass + ' passed, ' + fail + ' failed ==========\n');
process.exit(fail ? 1 : 0);
