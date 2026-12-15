// How long a disconnected player gets to come back before their turn draws a cat for them. Shorter than the shortest
// idle timer, so a player who is away when their turn starts draws rather than being skipped.
// An away player draws for this many missed turns in a row, then their turns are just skipped until they come back,
// so a long absence can't drain the pile into paws nobody plays from.
const AWAY_DRAWS = 3;
const AWAY_DELAY = Math.min(Math.max(Number(process.env.AWAY_DELAY_MS) || 20000, 1), 2 ** 31 - 1); // ms, 1 ms to the timer limit

// A person who isn't connected draws a cat, which ends their turn (a pass if the pile is empty). After AWAY_DRAWS
// of those in a row, their turns are skipped instead. Either way any moves they left unfinished are undone.
const awayWillSkip = (player) => (player.awayTurns || 0) >= AWAY_DRAWS;

module.exports = { AWAY_DELAY, AWAY_DRAWS, awayWillSkip };
