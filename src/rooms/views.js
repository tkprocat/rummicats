const storage = require('../storage');
const { members } = require('./room');
const { AWAY_DELAY, AWAY_DRAWS, awayWillSkip } = require('./away');

// A member's cat as everyone sees it: a leaderboard leader wears a crown (gold, silver or bronze, see crownFor in
// leaderboard/index.js) on top of their own extra, for as long as they lead. Nobody can pick a crown themselves:
// Avatar.clean drops it from anything a client sends. Bots, people who never typed a name, and the joke photo never
// wear one, even with a leader's name.
const crownOf = (member) =>
  (member.bot || member.anonymous || !member.avatar || member.avatar.photo ? null : storage.leaderboard.crownFor(member.name));
function shownAvatar(member) {
  const crown = crownOf(member);
  return crown ? { ...member.avatar, crown } : member.avatar;
}

// What one member is allowed to see. Spectators get the same view as a player, minus a hand.
function viewFor(room, member) {
  const seat = room.players.indexOf(member); // -1 for a spectator
  const player = seat >= 0 ? member : null;
  return {
    code: room.code,
    public: room.public,
    started: room.started,
    over: room.over,
    turn: room.turn,
    turnId: room.turnId,
    turnLimit: room.turnLimit,
    turnEnds: room.turnEnds,
    idleLimit: room.idleLimit,
    idleEnds: room.idleEnds,
    awayEnds: room.awayEnds,
    awaySkip: !!room.awayEnds && awayWillSkip(room.players[room.turn]), // the countdown ends in a skip, not a draw
    awayAfter: AWAY_DELAY / 1000,
    awayDraws: AWAY_DRAWS,
    glow: room.glow,
    lastPlayed: room.glow ? room.lastPlayed : [],
    now: Date.now(),
    pool: room.pool.length,
    table: room.table,
    draft: room.draft,
    log: room.log,
    you: seat,
    isHost: room.host === member,
    hand: player ? player.hand : [],
    hasMelded: player ? player.melded : false,
    players: room.players.map((p, i, all, crown = crownOf(p)) => ({
      name: p.name, avatar: crown ? { ...p.avatar, crown } : p.avatar, count: p.hand.length, melded: p.melded, bot: !!p.bot, host: room.host === p, online: !!p.bot || p.clients.size > 0,
      ...(crown ? { crown } : {}),
    })),
    spectators: room.spectators.map((s) => ({ name: s.name, avatar: shownAvatar(s), host: room.host === s, online: s.clients.size > 0 })),
  };
}

function broadcast(room) {
  for (const m of members(room))
    for (const res of m.clients) res.write(`data: ${JSON.stringify(viewFor(room, m))}\n\n`);
}

module.exports = { shownAvatar, viewFor, broadcast };
