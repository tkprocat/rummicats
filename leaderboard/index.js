// The leaderboard: all-time standings of everyone who finished a game with at least one other person.
// Every game that counts is kept in memory and, given a folder (the server passes DATA_DIR), also appended to
// results.jsonl there, one game per line, so the standings survive restarts and updates. Each line has the
// time it was played, so weekly or monthly standings can be worked out later from the same file.
const fs = require('fs');
const path = require('path');
const { gameResult, standings } = require('./score.js');

const FILE = 'results.jsonl';
const LIMIT = 10; // rows shown in the lobby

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
function createLeaderboard(dir) {
  const file = dir ? path.join(dir, FILE) : null;
  const results = file ? load(file) : [];
  let cached = null; // standings, worked out again only after a new result
  return {
    file,
    // A finished game (see gameResult for the players' shape). Returns the result if it counted, else null.
    record(players, at = Date.now()) {
      const result = gameResult(players, at);
      if (!result) return null;
      results.push(result);
      cached = null;
      // A failed write is logged rather than thrown: the game still ends normally and the result still counts
      // until the next restart.
      if (file) {
        try { fs.appendFileSync(file, JSON.stringify(result) + '\n'); } catch (e) { console.error(`Could not save a result to ${file}:`, e.message); }
      }
      return result;
    },
    top(limit = LIMIT) {
      if (!cached) cached = standings(results, Infinity);
      return cached.slice(0, limit);
    },
  };
}

module.exports = { createLeaderboard, LIMIT };
