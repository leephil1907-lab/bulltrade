'use strict';
/**
 * Academy curriculum — the single source of truth for lesson order, titles and
 * length. The lesson bodies live in public/community.html (that page renders
 * them); this list is what the server hands to the dashboard, the library page
 * and progress tracking, so a lesson can never be "number 7" in one place and
 * "number 6" in another.
 *
 * Keep this in sync with the LESSONS array in public/community.html — the test
 * suite checks the titles match.
 */
const LESSONS = [
  { i: 0, t: 'How This Trading System Works',                     m: 6 },
  { i: 1, t: 'How to Read a Candlestick Chart',                   m: 8 },
  { i: 2, t: 'Market Structure: Trends, Support & Resistance',    m: 7 },
  { i: 3, t: 'Order Types: Market & Limit',                       m: 5 },
  { i: 4, t: 'Leverage & Margin — Respect the Tool',              m: 7 },
  { i: 5, t: 'Risk Management — The Real Edge',                   m: 8 },
  { i: 6, t: 'Trading Psychology & Discipline',                   m: 6 },
  { i: 7, t: 'Asset Classes: Crypto, Stocks, RWA & Indices',      m: 6 },
  { i: 8, t: 'Spotting Scams & Staying Safe',                     m: 5 }
];

const TOTAL_MINUTES = LESSONS.reduce((n, l) => n + l.m, 0);

/** Lesson outline plus the viewer's progress, in one shape the UI can render. */
function outline(doneIndexes) {
  const done = Array.isArray(doneIndexes)
    ? [...new Set(doneIndexes.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n < LESSONS.length))].sort((a, b) => a - b)
    : [];
  const set = new Set(done);
  return {
    lessons: LESSONS.map(l => ({ i: l.i, title: l.t, minutes: l.m, done: set.has(l.i) })),
    done,
    total: LESSONS.length,
    totalMinutes: TOTAL_MINUTES,
    minutesDone: LESSONS.filter(l => set.has(l.i)).reduce((n, l) => n + l.m, 0),
    percent: Math.round(done.length / LESSONS.length * 100),
    next: (LESSONS.find(l => !set.has(l.i)) || {}).i
  };
}

module.exports = { LESSONS, TOTAL_MINUTES, outline };
