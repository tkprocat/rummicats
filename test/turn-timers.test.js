// What happens to a player who doesn't finish their turn in time, with the turn timer, the idle timer, or both.
// Run with: node --test
const test = require('node:test');
const assert = require('node:assert');

// Timers run 1000 times faster (a 60 second turn lasts 60ms), keeping the real ratio between the turn and idle
// timers, so whichever would fire first in a real game fires first here too. Set up before loading the server,
// which reads setTimeout then.
const realSetTimeout = setTimeout;
global.setTimeout = (fn, ms, ...args) => realSetTimeout(fn, ms / 1000, ...args);
const { actions, rooms } = require('../src/server.js');

const wait = (ms) => new Promise((resolve) => realSetTimeout(resolve, ms));
const current = (room) => room.players[room.turn];

const games = [];
test.afterEach(() => {
  for (const room of games) { clearTimeout(room.clock); clearTimeout(room.idleClock); clearTimeout(room.botTimer); }
  games.length = 0;
  rooms.clear();
});

function game({ timer = 0, idle = 0 } = {}) {
  const { code } = actions.create({ name: 'A' });
  actions.join({ code, name: 'B' });
  const room = rooms.get(code);
  for (const p of room.players) p.clients.add({ write() {} }); // both have the room open: timers pause when nobody does
  actions.start({ timer, idle }, room, room.host);
  games.push(room);
  return room;
}

test('turn timer: a player who does nothing draws a cat when time runs out', async () => {
  const room = game({ timer: 60 });
  const player = current(room);
  const hand = player.hand.length;
  const pile = room.pool.length;
  await wait(90);
  assert.notStrictEqual(current(room), player, 'the turn moved on');
  assert.strictEqual(player.hand.length, hand + 1, 'drew one cat');
  assert.strictEqual(room.pool.length, pile - 1);
  assert.ok(room.log.includes(`⏰ ${player.name} ran out of time`));
  assert.ok(room.log.includes(`${player.name} drew a cat`));
});

test('turn timer: a player who leaves the table invalid draws 3 cats, and their moves are undone', async () => {
  const room = game({ timer: 60 });
  const player = current(room);
  const hand = player.hand.length;
  actions.draft({ table: [[player.hand[0]]] }, room, player); // one cat alone is not a valid set
  await wait(90);
  assert.strictEqual(player.hand.length, hand + 3);
  assert.deepStrictEqual(room.table, []);
});

test('turn timer: the next player draws too if they also run out of time', async () => {
  const room = game({ timer: 60 });
  const [first, second] = [current(room), room.players[(room.turn + 1) % 2]];
  const hands = [first.hand.length, second.hand.length];
  await wait(150);
  assert.strictEqual(first.hand.length, hands[0] + 1);
  assert.strictEqual(second.hand.length, hands[1] + 1);
});

test('turn timer: with an empty pile running out of time is a pass, with nothing to draw', async () => {
  const room = game({ timer: 60 });
  const player = current(room);
  room.pool = [];
  const hand = player.hand.length;
  await wait(90);
  assert.strictEqual(player.hand.length, hand);
  assert.strictEqual(room.passes, 1);
});

test('both timers: a player who does nothing is caught by the shorter idle timer, and draws a cat', async () => {
  const room = game({ timer: 120, idle: 30 });
  const player = current(room);
  const hand = player.hand.length;
  await wait(50); // past the idle limit (30), well before the turn limit (120)
  assert.notStrictEqual(current(room), player, 'the turn moved on');
  assert.strictEqual(player.hand.length, hand + 1, 'drew one cat');
  assert.ok(room.log.includes(`💤 ${player.name} was idle`));
  assert.ok(room.log.includes(`${player.name} drew a cat`));
  assert.ok(!room.log.some((l) => l.includes('ran out of time')));
});

test('idle timer alone: an idle player draws a cat, or passes with an empty pile', async () => {
  const room = game({ idle: 30 });
  const player = current(room);
  const hand = player.hand.length;
  await wait(50);
  assert.strictEqual(player.hand.length, hand + 1);
  const next = current(room);
  room.pool = [];
  const nextHand = next.hand.length;
  while (current(room) === next) await wait(2); // only this one turn: the one after it would pass too
  assert.strictEqual(next.hand.length, nextHand, 'nothing to draw');
  assert.strictEqual(room.passes, 1);
});

test('both timers: a player who keeps moving cats until the turn timer runs out does draw', async () => {
  const room = game({ timer: 60, idle: 30 });
  const player = current(room);
  const hand = player.hand.length;
  const end = Date.now() + 90;
  while (Date.now() < end && current(room) === player) { // a move every 10ms keeps the 30ms idle timer from firing
    actions.draft({ table: [] }, room, player);
    await wait(10);
  }
  assert.notStrictEqual(current(room), player);
  assert.strictEqual(player.hand.length, hand + 1, 'drew one cat');
  assert.ok(room.log.includes(`⏰ ${player.name} ran out of time`));
});
