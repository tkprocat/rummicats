const Rules = require('../../public/rules.js');
const Bot = require('../bot.js');
const storage = require('../storage');
const { log, members } = require('./room');
const { shownAvatar, broadcast } = require('./views');
const { AWAY_DELAY, awayWillSkip } = require('./away');

const BOT_DELAY = Number(process.env.BOT_DELAY_MS ?? 1500); // pause before a bot plays, so people can follow along

// Every turn end records what that turn put on the table (nothing for a draw, pass or skip),
// so the next player can see what changed.
function nextTurn(room, played = []) {
  room.lastPlayed = played;
  room.turn = (room.turn + 1) % room.players.length;
  room.turnId++;
  room.draft = null;
  startClock(room);
  startIdle(room);
  scheduleBot(room);
  storage.save(room); // the start of the next turn is where a restart picks up
}

// Is a person (not a bot) looking at this room right now?
const humanWatching = (room) => members(room).some((m) => !m.bot && m.clients.size > 0);

// Turns that play themselves. On a bot's turn, the bot plays after a short pause. On the turn of a person who has
// no page open (closed the tab, lost the connection), they draw a cat once AWAY_DELAY passes without them coming
// back. Neither happens while nobody has the room open, so an abandoned game goes quiet (and expires); it picks up
// again when someone reconnects.
// Called whenever the turn or anyone's connection changes. A countdown already running for this turn is kept, so
// people coming and going (a spectator refreshing, a second tab closing) never push it back.
function scheduleBot(room) {
  const player = room.players[room.turn];
  const kind = !room.started || room.over || !player || !humanWatching(room) ? null
    : player.bot ? 'bot' : player.clients.size === 0 ? 'away' : null;
  const key = kind && `${room.turnId}:${kind}`;
  if (key && room.autoTurn === key) return; // already counting down
  clearTimeout(room.botTimer);
  room.botTimer = null;
  room.autoTurn = key;
  room.awayEnds = null;
  if (!kind) return;
  const turnId = room.turnId;
  const delay = kind === 'bot' ? BOT_DELAY : AWAY_DELAY;
  if (kind === 'away') room.awayEnds = Date.now() + delay;
  room.botTimer = setTimeout(() => {
    room.botTimer = null;
    room.autoTurn = null;
    room.awayEnds = null;
    // An exception in a timer would take the whole server down, so contain it to this room.
    try {
      if (room.turnId !== turnId || room.over || room.players[room.turn] !== player) return;
      if (kind === 'bot') botTurn(room, player);
      else if (player.clients.size === 0) awayTurn(room, player);
    } catch (e) {
      console.error(`Automatic turn failed in room ${room.code}:`, e);
    }
    broadcast(room);
  }, delay);
}

function awayTurn(room, player) {
  if (awayWillSkip(player)) {
    log(room, `📴 ${player.name} is away, turn skipped`);
    return skipTurn(room, player);
  }
  player.awayTurns = (player.awayTurns || 0) + 1;
  log(room, `📴 ${player.name} is away`);
  actions.draw(null, room, player);
}

// End a turn without drawing, undoing unfinished moves (a reorder alone is kept). With an empty pile it counts as a
// pass, so a game where nobody can play still ends.
function skipTurn(room, player) {
  if (room.draft && sameGroups(room.table, room.draft)) room.table = room.draft;
  room.draft = null;
  if (room.pool.length) nextTurn(room);
  else drawCats(room, player, 1); // nothing to draw: counts as a pass
}

// A bot's move goes through the same checks as a person's. If it's ever refused, the bot draws instead.
function botTurn(room, bot) {
  try {
    const move = Bot.chooseMove(room.table, bot.hand, bot.melded);
    if (move) return actions.commit({ table: move }, room, bot);
  } catch (e) {
    console.error(`Bot ${bot.name} in room ${room.code} made a move that was refused (${e.message}); drawing instead`);
  }
  try {
    actions.draw(null, room, bot);
  } catch (e) {
    console.error(`Bot ${bot.name} in room ${room.code} could not draw:`, e);
  }
}

// Turn timer (optional). When it runs out the moves are undone and the player draws:
// 3 cats if they left the table invalid, otherwise 1, like the official 2-minute rule.
// Like the idle timer below, it only runs while someone has the room open (see connectionsChanged).
function startClock(room, ms = room.turnLimit * 1000) {
  clearTimeout(room.clock);
  room.turnEnds = null;
  room.turnLeft = null;
  if (!room.turnLimit || !room.started || room.over) return;
  if (!humanWatching(room)) { room.turnLeft = ms; return; }
  room.turnEnds = Date.now() + ms;
  room.clock = setTimeout(() => {
    // An exception in a timer would take the whole server down, so contain it to this room.
    try {
      const player = room.players[room.turn];
      const messy = room.draft && !sameGroups(room.table, room.draft) &&
        !Rules.checkTurn(room.table, room.draft.filter((s) => s.length), player.hand, player.melded).ok;
      if (room.draft && sameGroups(room.table, room.draft)) room.table = room.draft;
      log(room, `⏰ ${player.name} ran out of time`);
      room.draft = null;
      drawCats(room, player, messy ? 3 : 1);
      broadcast(room);
    } catch (e) {
      console.error(`Turn timer failed in room ${room.code}:`, e);
    }
  }, ms);
}

// Idle timer (optional). It starts again every time the player moves a cat; if they don't move one for that long,
// their moves are undone and they draw a cat, like running out of time on the turn timer, so sitting a turn out
// never beats playing. With an empty pile it counts as a pass, so a game where nobody can play still ends. Bots
// never sit idle, so their turns don't get one.
function startIdle(room, ms = room.idleLimit * 1000) {
  clearTimeout(room.idleClock);
  room.idleEnds = null;
  room.idleLeft = null;
  const player = room.players[room.turn];
  if (!room.idleLimit || !room.started || room.over || !player || player.bot) return;
  if (!humanWatching(room)) { room.idleLeft = ms; return; }
  room.idleEnds = Date.now() + ms;
  const turnId = room.turnId;
  room.idleClock = setTimeout(() => {
    try {
      if (room.turnId !== turnId || room.over) return;
      log(room, `💤 ${player.name} was idle`);
      if (room.draft && sameGroups(room.table, room.draft)) room.table = room.draft; // a reorder alone is kept
      room.draft = null;
      drawCats(room, player, 1);
      broadcast(room);
    } catch (e) {
      console.error(`Idle timer failed in room ${room.code}:`, e);
    }
  }, ms);
}

// Call whenever someone opens or closes the room. When the last person leaves, the turn and idle timers pause, so an
// abandoned game doesn't play itself out and end up on the leaderboard. They carry on with the time that was left
// when someone comes back, so a refresh never buys extra time.
function connectionsChanged(room) {
  if (humanWatching(room)) {
    if (room.turnLeft !== null) startClock(room, room.turnLeft);
    if (room.idleLeft !== null) startIdle(room, room.idleLeft);
  } else {
    if (room.turnEnds) startClock(room, Math.max(0, room.turnEnds - Date.now()));
    if (room.idleEnds) startIdle(room, Math.max(0, room.idleEnds - Date.now()));
  }
  scheduleBot(room);
}

// Draw n cats and end the turn. With an empty pile the turn counts as a pass.
function drawCats(room, player, n) {
  if (room.pool.length) {
    const got = room.pool.splice(-n, n);
    player.hand.push(...got);
    room.passes = 0;
    log(room, `${player.name} drew ${got.length > 1 ? got.length + ' cats' : 'a cat'}`);
  } else {
    room.passes++;
    log(room, `${player.name} passed (no cats left to draw)`);
    if (room.passes >= room.players.length) {
      const best = [...room.players].sort((a, b) => Rules.handPenalty(a.hand) - Rules.handPenalty(b.hand))[0];
      return finish(room, best, 'Nobody could play, lowest hand wins.');
    }
  }
  nextTurn(room);
}

function finish(room, winner, why) {
  clearTimeout(room.clock);
  clearTimeout(room.botTimer);
  clearTimeout(room.idleClock);
  room.turnEnds = room.turnLeft = null;
  room.idleEnds = room.idleLeft = null;
  room.awayEnds = null;
  room.autoTurn = null;
  log(room, `🏆 ${winner.name} wins! ${why}`);
  storage.leaderboard.record(room.players.map((p) => ({
    name: p.name, bot: !!p.bot, anonymous: !!p.anonymous, penalty: Rules.handPenalty(p.hand), won: p === winner,
  })));
  // After recording, so a win that makes someone a leader shows them crowned straight away.
  room.over = { winner: winner.name, why, scores: room.players.map((p) => ({ name: p.name, avatar: shownAvatar(p), penalty: Rules.handPenalty(p.hand) })) };
  storage.forget(room.code); // finished games aren't kept across a restart
}

// A table from a client: a list of sets, each a list of real tile ids.
function isTable(table) {
  const isId = (id) => Number.isInteger(id) && id >= 0 && id < Rules.TILES.length;
  return Array.isArray(table) && table.every((s) => Array.isArray(s) && s.every(isId));
}

// Could this player have laid out this table? Only cats from the table and their own paws, each at most once. It
// doesn't have to be valid, or complete: a wild cat they swapped out is in their paws until they play it.
function isTheirs(room, player, table) {
  const ids = table.flat();
  const allowed = new Set([...room.table.flat(), ...player.hand]);
  return new Set(ids).size === ids.length && ids.every((id) => allowed.has(id));
}

// Group order alone does not change any tile or set, including their order within a set.
function sameGroups(a, b) {
  return a.length === b.length && JSON.stringify(a.map((s) => JSON.stringify(s)).sort()) ===
    JSON.stringify(b.map((s) => JSON.stringify(s)).sort());
}

function mustBeTurn(room, member) {
  if (!room.started || room.over) throw new Error('Game is not running');
  if (room.players[room.turn] !== member) throw new Error('Not your turn');
}

const actions = {
  // Live preview of the current player's moves, so others can watch.
  // It's sent to every player, so only well-formed tables of cats this player can move get through.
  draft({ table }, room, player) {
    mustBeTurn(room, player);
    room.draft = isTable(table) && isTheirs(room, player, table) ? table.filter((s) => s.length) : null;
    // The previous turn's glow goes out once this player starts changing the table.
    if (room.draft && !sameGroups(room.table, room.draft)) room.lastPlayed = [];
    startIdle(room); // moving a cat counts as not idle
  },

  draw(body, room, player) {
    mustBeTurn(room, player);
    const table = body && body.table;
    if (isTable(table) && sameGroups(room.table, table)) room.table = table;
    else if (!table && room.draft && sameGroups(room.table, room.draft)) room.table = room.draft;
    room.draft = null; // nothing left half-done on the table, even if this draw is the pass that ends the game
    drawCats(room, player, 1);
  },

  commit({ table }, room, player) {
    mustBeTurn(room, player);
    if (!isTable(table)) throw new Error('Bad table');
    table = table.filter((s) => s.length);
    const r = Rules.checkTurn(room.table, table, player.hand, player.melded);
    if (!r.ok) throw new Error(r.reason);
    const played = new Set(r.played);
    player.hand = player.hand.filter((id) => !played.has(id));
    room.table = table;
    room.passes = 0;
    if (!player.melded) log(room, `${player.name} made their first meld!`);
    player.melded = true;
    log(room, `${player.name} played ${r.played.length} cat${r.played.length > 1 ? 's' : ''}`);
    if (player.hand.length === 0) return finish(room, player, 'Their paws are empty.');
    nextTurn(room, r.played);
  },
};

module.exports = { actions, scheduleBot, connectionsChanged, startClock, startIdle };
