// The leaderboard: all-time standings of everyone who finished a game with at least one other person.
// Every game that counts is kept in memory and, given a folder (the server passes DATA_DIR), also appended to
// results.jsonl there, one game per line, so the standings survive restarts and updates. Each line has the
// time it was played, which gives the standings for this week and this month as well as for all time.
const fs = require('fs');
const path = require('path');
const { gameResult, standings, nameKey, periodStart, PERIODS } = require('./score.js');

const FILE = 'results.jsonl';
const LIMIT = 10; // rows shown in the lobby
// Weeks start on Monday and months on the 1st, at midnight in this time zone.
const TIME_ZONE = process.env.LEADERBOARD_TZ || 'Europe/Copenhagen';

// A saved line that's still usable: anything else (a half-written line after a crash, a hand edit) is skipped.
const isResult = (r) => r && Number.isFinite(r.at) && Array.isArray(r.players) && r.players.every(
  (p) => p && typeof p.name === 'string' && p.name && Number.isFinite(p.score) && typeof p.won === 'boolean');

function load(file) {
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e.code !== 'ENOENT') console.warn(`Could not read the leaderboard in ${file}:`, e.message);
    return [];
  }
  const results = [];
  let skipped = 0;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let r = null;
    try { r = JSON.parse(line); } catch (e) {}
    if (isResult(r)) results.push(r);
    else skipped++;
  }
  if (skipped) console.warn(`Skipped ${skipped} unreadable line${skipped > 1 ? 's' : ''} in ${file}`);
  return results.sort((a, b) => a.at - b.at);
}

// dir: where to keep results.jsonl, or null to keep them in memory only (lost on restart).
function createLeaderboard(dir, timeZone = TIME_ZONE) {
  const file = dir ? path.join(dir, FILE) : null;
  const results = file ? load(file) : [];
  const cached = new Map(); // period -> { since, rows }, worked out again after a new result or when a period turns over
  return {
    file,
    // A finished game (see gameResult for the players' shape). Returns the result if it counted, else null.
    record(players, at = Date.now()) {
      const result = gameResult(players, at);
      if (!result) return null;
      results.push(result);
      cached.clear();
      // A failed write is logged rather than thrown: the game still ends normally and the result still counts
      // until the next restart.
      if (file) {
        try { fs.appendFileSync(file, JSON.stringify(result) + '\n'); } catch (e) { console.error(`Could not save a result to ${file}:`, e.message); }
      }
      return result;
    },
    // When the period's standings start (0 for all time), and its rows, best first. An unknown period means all time.
    period(period = 'all', limit = LIMIT, now = Date.now()) {
      if (!PERIODS.includes(period)) period = 'all';
      const since = periodStart(period, now, timeZone);
      let entry = cached.get(period);
      if (!entry || entry.since !== since) {
        entry = { since, rows: standings(results.filter((r) => r.at >= since), Infinity) };
        cached.set(period, entry);
      }
      return { period, since, players: entry.rows.slice(0, limit) };
    },
    top(limit = LIMIT, period = 'all', now = Date.now()) {
      return this.period(period, limit, now).players;
    },
    // The crown this name wears: gold for the all-time #1, silver for this month's #1, bronze for this week's #1;
    // only the highest if they lead more than one board, and null for everyone else. A board with no games yet has
    // no leader. Lower crowns aren't passed down to the #2.
    crownFor(name, now = Date.now()) {
      if (!results.length) return null;
      const key = nameKey(name);
      for (const [period, crown] of [['all', 'gold'], ['month', 'silver'], ['week', 'bronze']]) {
        const best = this.period(period, 1, now).players[0];
        if (best && nameKey(best.name) === key) return crown;
      }
      return null;
    },
  };
}

module.exports = { createLeaderboard, LIMIT, TIME_ZONE };
