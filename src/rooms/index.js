const crypto = require('crypto');
const Rules = require('../../public/rules.js');
const Bot = require('../bot.js');
const Avatar = require('../../public/avatar.js');
const { nameKey } = require('../leaderboard/score');
const storage = require('../storage');
const { newRoom, members, log } = require('./room');
const { broadcast } = require('./views');
const { cleanChat, sendChat, postMessage } = require('../chat');
const { actions: turnActions, startClock, startIdle, scheduleBot } = require('./turns');

const config = { katJoke: /^(1|true|on|yes)$/i.test(process.env.KAT_JOKE || '') };
const rooms = new Map();
const TURN_LIMITS = [60, 120, 180]; // seconds the host can pick for the turn timer
const IDLE_LIMITS = [30, 60, 120, 180, 300]; // ...and for the idle timer

// A member's avatar as everyone sees it: cleaned (so a client can never pick a photo itself), plus any joke photo.
function setAvatar(member, avatar) {
  member.avatar = Avatar.clean(avatar);
  if (config.katJoke && member.name.trim().toLowerCase() === 'kat') member.avatar.photo = 'kat';
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function newCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code;
  do code = Array.from({ length: 4 }, () => letters[crypto.randomInt(letters.length)]).join('');
  while (rooms.has(code));
  return code;
}

const takenNames = (room) => new Set(members(room).map((m) => nameKey(m.name)));

function numberedName(taken, prefix, number) {
  while (taken.has(nameKey(`${prefix} ${number}`))) number++;
  return `${prefix} ${number}`;
}

// Bring back the games saved before a restart, each at the start of the turn it was on, with fresh timers.
// The timers and bots wait as usual until someone has the room open.
function restoreRooms() {
  const { store } = storage;
  if (!store) return 0;
  const restored = store.loadAll(newRoom).filter((room) => room.started && room.players.length >= 2);
  for (const room of restored) {
    rooms.set(room.code, room);
    startClock(room);
    startIdle(room);
  }
  return restored.length;
}

const actions = {
  create(body) {
    const room = newRoom(newCode());
    room.public = body.public === true;
    rooms.set(room.code, room);
    try {
      const result = actions.join({ ...body, code: room.code });
      room.host = room.players[0];
      return result;
    } catch (e) {
      rooms.delete(room.code); // nobody got in, so don't leave an empty room behind
      throw e;
    }
  },

  // Take a seat, or watch if all 4 seats are taken (by people or bots). A game that has started, public or private,
  // can still be joined to watch it: the code or invite link is the invitation, and public only adds the room to the
  // lobby's list. Watchers see the table and chat, never anyone's paws. A finished game has nothing left to watch.
  join({ code, name, avatar }) {
    const room = rooms.get(String(code || '').toUpperCase());
    if (!room) throw new Error('No room with that code');
    if (room.over) throw new Error('That game has finished');
    name = String(name || '').trim().slice(0, 16).trimEnd();
    const taken = takenNames(room);
    if (taken.has(nameKey(name))) throw new Error('That name is taken in this room. Choose another name.');
    // No name typed: a placeholder like "Cat 2", left off the leaderboard since every room has one.
    const anonymous = !name;
    if (anonymous) name = numberedName(taken, 'Cat', members(room).length + 1);
    // No avatar sent (e.g. an older page): a random cat, so nobody looks the same by default.
    const member = { name, token: crypto.randomUUID(), hand: [], melded: false, clients: new Set() };
    if (anonymous) member.anonymous = true;
    setAvatar(member, avatar && typeof avatar === 'object' ? avatar : Avatar.random());
    const full = room.players.length >= 4;
    const seated = !room.started && !full;
    (seated ? room.players : room.spectators).push(member);
    log(room, seated ? `${name} joined` : room.started ? `${name} is watching` : `${name} is watching (all seats taken)`);
    room.lastActive = Date.now();
    broadcast(room);
    return { code: room.code, token: member.token };
  },

  // Coming back with a token this browser saved earlier: nothing to do, since finding the member by their token
  // (before any action runs) is the check. Lets the lobby's Join button put someone back in their own seat.
  rejoin() {},

  // Say something to the room, in the lobby or during the game.
  chat({ text }, room, member) {
    text = cleanChat(text);
    if (!text) throw new Error('Empty message');
    sendChat(room, [postMessage(room, member, { text })]);
  },

  // Change your avatar, any time. Only values from the curated lists are kept (see public/avatar.js).
  avatar({ avatar }, room, member) {
    setAvatar(member, avatar);
    sendChat(room); // their old messages show the new cat
  },

  // Lobby only: switch between a seat and watching.
  spectate(_, room, member) {
    mustBeLobby(room);
    const seat = room.players.indexOf(member);
    if (seat >= 0) {
      room.players.splice(seat, 1);
      room.spectators.push(member);
      log(room, `${member.name} is watching`);
    } else {
      if (room.players.length >= 4) throw new Error('No free seat');
      room.spectators.splice(room.spectators.indexOf(member), 1);
      room.players.push(member);
      log(room, `${member.name} took a seat`);
    }
    sendChat(room); // their messages are marked as watching (or not) for everyone
  },

  addBot(_, room, member) {
    mustBeHostInLobby(room, member);
    if (room.players.length >= 4) throw new Error('All 4 seats are taken');
    const taken = takenNames(room);
    const name = Bot.BOT_NAMES.find((n) => !taken.has(nameKey(n))) ||
      numberedName(taken, 'Bot', room.players.length + 1);
    // A bot has a token like everyone else, but it's never sent anywhere, so nobody can act as a bot.
    room.players.push({ name, avatar: Avatar.random(), token: crypto.randomUUID(), hand: [], melded: false, clients: new Set(), bot: true });
    log(room, `🤖 ${name} joined`);
  },

  removeBot({ seat }, room, member) {
    mustBeHostInLobby(room, member);
    const bot = room.players[Number(seat)];
    if (!bot || !bot.bot) throw new Error('That seat is not a bot');
    room.players.splice(Number(seat), 1);
    log(room, `🤖 ${bot.name} left`);
  },

  // Lobby only: the host picks the timers and the glow, and everyone sees the choice in the room rules straight away.
  // Anything not on the list means off.
  settings({ timer, idle, glow }, room, member) {
    mustBeHostInLobby(room, member);
    if (timer !== undefined) room.turnLimit = TURN_LIMITS.includes(Number(timer)) ? Number(timer) : 0;
    if (idle !== undefined) room.idleLimit = IDLE_LIMITS.includes(Number(idle)) ? Number(idle) : 0;
    if (glow !== undefined) room.glow = glow === true;
  },

  // The host lists the room in the lobby or takes it off, at any time: it only changes who can join from now on.
  visibility({ public: listed }, room, member) {
    if (room.host !== member) throw new Error('Only the host can do that');
    room.public = listed === true;
  },

  start({ timer, idle, glow }, room, member) {
    if (room.started) throw new Error('Already started');
    if (room.host !== member) throw new Error('Only the host can start');
    if (room.players.length < 2) throw new Error('Need at least 2 players');
    actions.settings({ timer, idle, glow }, room, member); // settings sent with start win over earlier ones
    room.pool = shuffle(Rules.TILES.map((t) => t.id));
    for (const p of room.players) p.hand = room.pool.splice(0, 14);
    room.started = true;
    room.turn = crypto.randomInt(room.players.length);
    room.turnId++;
    log(room, `Game started. ${room.players[room.turn].name} goes first`);
    if (room.turnLimit) log(room, `⏰ Each turn has ${room.turnLimit / 60} min`);
    if (room.idleLimit) log(room, `💤 Idle for ${room.idleLimit < 60 ? room.idleLimit + " sec" : room.idleLimit / 60 + " min"} and your turn is skipped`);
    startClock(room);
    startIdle(room);
    scheduleBot(room); // a bot may go first
    storage.save(room);
  },

  // After a game ends, the host takes the room back to the lobby for another one. Seats, bots and settings stay,
  // so they can start straight away, or let people join, swap seats and change the settings first.
  again(_, room, member) {
    if (!room.over) throw new Error('The game is not over yet');
    if (room.host !== member) throw new Error('Only the host can start a new game');
    Object.assign(room, { started: false, over: null, pool: [], table: [], draft: null, lastPlayed: [], passes: 0, turnEnds: null, idleEnds: null });
    for (const p of room.players) Object.assign(p, { hand: [], melded: false });
    log(room, `🔁 ${member.name} set up a new game`);
  },

  ...turnActions,
};

function mustBeLobby(room) {
  if (room.started) throw new Error('The game has already started');
}

function mustBeHostInLobby(room, member) {
  mustBeLobby(room);
  if (room.host !== member) throw new Error('Only the host can do that');
}

// A player or spectator, by their secret token.
function findMember(code, token) {
  const room = rooms.get(String(code || '').toUpperCase());
  const member = room && typeof token === 'string' && members(room).find((m) => m.token === token);
  if (!member) throw new Error('Unknown room or player');
  return { room, member };
}

// Forget rooms nobody has touched for 6 hours.
setInterval(() => {
  for (const [code, room] of rooms)
    if (Date.now() - room.lastActive > 6 * 3600e3) {
      clearTimeout(room.clock);
      clearTimeout(room.botTimer);
      clearTimeout(room.idleClock);
      rooms.delete(code);
      storage.forget(code);
    }
}, 600e3).unref();

module.exports = { actions, rooms, config, restoreRooms, findMember };
