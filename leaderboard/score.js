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

module.exports = { gameResult, standings, nameKey, MIN_HUMANS };
