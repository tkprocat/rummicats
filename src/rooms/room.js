function log(room, text) {
  room.log.push(text);
  if (room.log.length > 30) room.log.shift();
}

// Everyone in a room: players have a seat (room.players, bots included), spectators only watch.
// The host is whoever created the room, seated or watching; they add bots and start the game.
const members = (room) => [...room.players, ...room.spectators];

// A room with every field at its starting value. New rooms start here, and so do saved ones being restored,
// so a save from before a field existed still gets a sensible value for it.
function newRoom(code) {
  return {
    code, players: [], spectators: [], host: null, started: false, over: null, turn: 0, turnId: 0,
    pool: [], table: [], draft: null, log: [], chat: [], chatId: 0, images: new Map(), imageBytes: 0, passes: 0, turnLimit: 0, turnEnds: null, turnLeft: null, clock: null, botTimer: null,
    idleLimit: 0, idleEnds: null, idleLeft: null, idleClock: null, awayEnds: null, autoTurn: null, lastActive: Date.now(), glow: true, lastPlayed: [],
    // turnEnds and idleEnds are when a running timer goes off; turnLeft and idleLeft are the ms left on a paused one.
    public: false, // listed in the lobby (see openRooms) for anyone to join, or watch once it has started
  };
}

module.exports = { log, members, newRoom };
