// Public rooms, as listed in the lobby by GET /api/rooms: rooms waiting for players (join or watch) and games in
// progress (watch). Only rooms a person has open right now are listed, so abandoned rooms drop off straight away
// instead of waiting to expire. Each entry carries only what anyone joining could see anyway: names, avatars,
// how many cats each player holds and the room's settings. Never tokens, hands, the table or chat.
const LIMIT = 20; // rooms listed at most, waiting rooms first, then the most recently active

const online = (m) => !m.bot && m.clients.size > 0;

// avatarOf: how each player's cat is shown (the server crowns the leaderboard's champion).
function listOpenRooms(rooms, avatarOf = (p) => p.avatar) {
  const open = [...rooms.values()].filter((room) =>
    room.public && !room.over && [...room.players, ...room.spectators].some(online));
  open.sort((a, b) => Number(a.started) - Number(b.started) || b.lastActive - a.lastActive);
  return open.slice(0, LIMIT).map((room) => ({
    code: room.code,
    started: room.started,
    host: room.host ? room.host.name : null,
    players: room.players.map((p) => ({
      name: p.name, avatar: avatarOf(p), bot: !!p.bot, ...(room.started ? { count: p.hand.length } : {}),
    })),
    watching: room.spectators.length,
    turnLimit: room.turnLimit,
    idleLimit: room.idleLimit,
  }));
}

module.exports = { listOpenRooms, LIMIT };
