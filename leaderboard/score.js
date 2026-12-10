// Leaderboard arithmetic, with no storage: what a finished game is worth to each player, and the standings
// those results add up to. Players are told apart by name only (ignoring case and surrounding spaces).

const MIN_HUMANS = 2; // games against bots alone don't count, so wins can't be farmed

const nameKey = (name) => String(name).trim().toLowerCase();

// A finished game as leaderboard rows, or null if it doesn't count.
// players: everyone who had a seat, as { name, bot, anonymous, penalty, won } where penalty is the points left in
// their paws (Rules.handPenalty) and exactly one player won.
// Scoring is standard Rummikub: each loser scores minus their own points; the winner scores the difference
// between each other player's points and their own (just everyone else's points when their paws are empty).
// Bots count towards the winner's score but get no row. Neither do people who never typed a name: they're
// called "Cat 2" and the like, and every room has one.
function gameResult(players, at = Date.now()) {
  const humans = players.filter((p) => !p.bot);
  if (humans.length < MIN_HUMANS) return null;
  const winner = players.find((p) => p.won);
  if (!winner) return null;
  const score = (p) => (p === winner
    ? players.reduce((sum, q) => (q === winner ? sum : sum + q.penalty - winner.penalty), 0)
    : -p.penalty);
  const ranked = humans.filter((p) => !p.anonymous);
  if (!ranked.length) return null;
  // Two people with the same name in one game can't be told apart, so neither result could be put right.
  if (new Set(ranked.map((p) => nameKey(p.name))).size < ranked.length) return null;
  return { at, players: ranked.map((p) => ({ name: String(p.name).trim(), score: score(p), won: p === winner })) };
}

// Standings from every result, oldest first: one row per name with games played, wins, total score and
// average score per game (to one decimal). Shown with the spelling the player used last. Best total first.
function standings(results, limit = 10) {
  const byName = new Map();
  for (const result of results)
    for (const p of result.players) {
      const key = nameKey(p.name);
      const row = byName.get(key) || { name: p.name, games: 0, wins: 0, total: 0 };
      row.name = p.name;
      row.games++;
      if (p.won) row.wins++;
      row.total += p.score;
      byName.set(key, row);
    }
  return [...byName.values()]
    .map((row) => ({ ...row, average: Math.round((row.total / row.games) * 10) / 10 }))
    .sort((a, b) => b.total - a.total || b.average - a.average || b.games - a.games || a.name.localeCompare(b.name))
    .slice(0, limit);
}

// ---- Periods: this week, this month, or all time ----

const PERIODS = ['week', 'month', 'all'];

// How far a time zone is ahead of UTC at a moment, in ms (negative when behind). Making a formatter is slow, and
// every game update asks who wears a crown, so there's one per time zone.
const formatters = new Map();
function zoneOffset(at, timeZone) {
  if (!formatters.has(timeZone)) formatters.set(timeZone, new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  }));
  const parts = Object.fromEntries(formatters.get(timeZone).formatToParts(at).map((p) => [p.type, Number(p.value)]));
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - Math.floor(at / 1000) * 1000;
}

// When the current period started, as a time in ms: midnight on Monday this week, or on the 1st this month, in
// the given time zone (so the board turns over at local midnight, daylight saving included). 0 for all time.
function periodStart(period, now = Date.now(), timeZone = 'UTC') {
  if (period !== 'week' && period !== 'month') return 0;
  const local = new Date(now + zoneOffset(now, timeZone)); // the zone's wall clock, read with the UTC getters
  let y = local.getUTCFullYear();
  let m = local.getUTCMonth();
  let d = period === 'month' ? 1 : local.getUTCDate() - ((local.getUTCDay() + 6) % 7); // back to Monday
  const wall = Date.UTC(y, m, d); // that midnight on the wall clock (Date.UTC handles days before the 1st)
  // Turn the wall clock time back into a moment: the zone's offset at midnight may differ from now's.
  let at = wall - zoneOffset(wall, timeZone);
  at = wall - zoneOffset(at, timeZone);
  return at;
}

module.exports = { gameResult, standings, nameKey, periodStart, PERIODS, MIN_HUMANS };
