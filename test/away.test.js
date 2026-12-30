// Away players: someone with no page open when their turn comes draws a cat automatically after a grace period.
// Over real HTTP, since opening and closing the event stream is what tells the server who is connected.
// Run with: node --test
const test = require('node:test');
const assert = require('node:assert');

process.env.BOT_DELAY_MS = '0';
process.env.AWAY_DELAY_MS = '150'; // set before loading the server
const { actions, rooms, viewFor, server } = require('../src/server.js');

const GRACE = 150;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (cond, ms = 5000) => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error('timed out');
    await sleep(5);
  }
};

let base;
test.before(() => new Promise((r) => server.listen(0, () => { base = `http://localhost:${server.address().port}`; r(); })));
// Open pages: each one's abort switch, and its response. The response must stay referenced while the page is open:
// fetch cancels a response body that nothing refers to once it's garbage collected, which closes the connection and
// looks to the server exactly like the player leaving, at a random moment.
const streams = new Map();
test.afterEach(async () => {
  for (const stop of streams.keys()) stop.abort();
  streams.clear();
  for (const room of rooms.values()) {
    await waitFor(() => [...room.players, ...room.spectators].every((m) => m.clients.size === 0));
    for (const t of [room.clock, room.idleClock, room.botTimer]) clearTimeout(t);
  }
  rooms.clear();
});
test.after(() => new Promise((r) => server.close(r)));

// Open a page for this member, and wait until the server has seen it. Returns a function that closes it again.
async function connect(room, member) {
  const before = member.clients.size;
  const stop = new AbortController();
  streams.set(stop, await fetch(`${base}/events?code=${room.code}&token=${member.token}`, { signal: stop.signal }));
  await waitFor(() => member.clients.size === before + 1);
  return async () => {
    const now = member.clients.size;
    stop.abort();
    streams.delete(stop);
    await waitFor(() => member.clients.size === now - 1);
  };
}

// Two people, both with the room open, and the game started. Returns whose turn it is and who's waiting.
async function twoPlayers() {
  const { code } = actions.create({ name: 'Ann' });
  actions.join({ code, name: 'Bob' });
  const room = rooms.get(code);
  actions.start({}, room, room.host);
  const mover = room.players[room.turn];
  const other = room.players.find((p) => p !== mover);
  return { room, mover, other, closeMover: await connect(room, mover), closeOther: await connect(room, other) };
}

test('a player who goes away on their turn draws a cat once the grace period passes', async () => {
  const { room, mover, other, closeMover } = await twoPlayers();
  const [turnId, hand, pool] = [room.turnId, mover.hand.length, room.pool.length];
  await closeMover();
  const view = viewFor(room, other);
  assert.ok(view.awayEnds > Date.now(), 'everyone sees the countdown');
  assert.strictEqual(view.awayAfter, GRACE / 1000);
  assert.strictEqual(view.players[room.players.indexOf(mover)].online, false);
  await waitFor(() => room.turnId !== turnId);
  assert.strictEqual(mover.hand.length, hand + 1);
  assert.strictEqual(room.pool.length, pool - 1);
  assert.strictEqual(room.players[room.turn], other);
  assert.ok(room.log.includes(`📴 ${mover.name} is away`));
  assert.strictEqual(room.awayEnds, null);
});

test('a connected player is never drawn for, however long they take', async () => {
  const { room } = await twoPlayers();
  const turnId = room.turnId;
  await sleep(GRACE * 3);
  assert.strictEqual(room.turnId, turnId);
  assert.strictEqual(room.awayEnds, null);
});

test('coming back within the grace period keeps the turn', async () => {
  const { room, mover, closeMover } = await twoPlayers();
  const turnId = room.turnId;
  await closeMover(); // a refresh: the page closes and opens again
  await connect(room, mover);
  assert.strictEqual(room.awayEnds, null, 'countdown cancelled');
  await sleep(GRACE * 3);
  assert.strictEqual(room.turnId, turnId);
});

test('closing one of two tabs is not going away', async () => {
  const { room, mover } = await twoPlayers();
  const closeSecond = await connect(room, mover);
  const turnId = room.turnId;
  await closeSecond();
  await sleep(GRACE * 3);
  assert.strictEqual(room.turnId, turnId);
});

test('spectators coming and going do not push the countdown back', async () => {
  const { room, mover, closeMover } = await twoPlayers();
  room.public = true; // so a fan can join the started game to watch
  const { token } = actions.join({ code: room.code, name: 'Fan' });
  const fan = room.spectators.find((m) => m.token === token);
  const turnId = room.turnId;
  await closeMover();
  const ends = room.awayEnds;
  for (let i = 0; i < 3; i++) await (await connect(room, fan))();
  assert.strictEqual(room.awayEnds, ends, 'same countdown');
  await waitFor(() => room.turnId !== turnId);
  // Timers and Date.now() round to whole milliseconds separately, so the draw can look a moment early.
  const early = ends - Date.now();
  assert.ok(early <= 5, `the turn ended ${early} ms before the countdown did`);
});

test('nothing is drawn while nobody has the room open; it waits for someone to come back', async () => {
  const { room, closeMover, closeOther, other } = await twoPlayers();
  const turnId = room.turnId;
  await closeMover();
  await closeOther();
  assert.strictEqual(room.awayEnds, null, 'paused');
  await sleep(GRACE * 3);
  assert.strictEqual(room.turnId, turnId);
  await connect(room, other);
  await waitFor(() => room.turnId !== turnId);
});

test('an away pass that ends the game leaves the table tidy', async () => {
  const { room, mover, closeMover } = await twoPlayers();
  room.pool = [];
  room.passes = room.players.length - 1; // everyone else has passed already
  room.table = [[0, 1, 2], [3, 4, 5]];
  room.draft = [[3, 4, 5], [0, 1, 2]]; // the away player had only reordered the table
  await closeMover();
  await waitFor(() => room.over);
  assert.strictEqual(room.draft, null);
  assert.deepStrictEqual(room.table, [[3, 4, 5], [0, 1, 2]], 'the reorder is kept');
  assert.ok(room.over.winner);
  assert.ok(room.log.includes(`${mover.name} passed (no cats left to draw)`));
});

test('a player who missed turns can come back to their own seat with the token their browser saved', async () => {
  const { room, mover, other, closeMover } = await twoPlayers();
  const seat = room.players.indexOf(mover);
  const turnId = room.turnId;
  await closeMover();
  await waitFor(() => room.turnId !== turnId); // missed a turn, drew a cat
  const hand = mover.hand.length;
  const post = (body) => fetch(`${base}/api/rejoin`, { method: 'POST', body: JSON.stringify(body) }).then((r) => r.json());
  assert.deepStrictEqual(await post({ code: room.code.toLowerCase(), token: mover.token }), { ok: true });
  assert.deepStrictEqual(await post({ code: room.code, token: 'not-a-token' }), { ok: false, error: 'Unknown room or player' });
  assert.deepStrictEqual(await post({ code: 'ZZZZ', token: mover.token }), { ok: false, error: 'Unknown room or player' });
  assert.strictEqual(room.players.length, 2, 'nobody new joined');
  assert.strictEqual(room.spectators.length, 0);
  await connect(room, mover);
  const view = viewFor(room, mover);
  assert.strictEqual(view.you, seat, 'same seat');
  assert.strictEqual(view.hand.length, hand, 'same paws, with the cat drawn while away');
  assert.strictEqual(room.players[room.turn], other);
});

test('an away player draws for 3 missed turns in a row, then is skipped without drawing until they come back', async () => {
  const { room, mover, other, closeMover } = await twoPlayers();
  const start = mover.hand.length;
  await closeMover();
  const skipped = `📴 ${mover.name} is away, turn skipped`;
  for (let i = 0; i < 5; i++) {
    const turnId = room.turnId;
    assert.strictEqual(viewFor(room, other).awaySkip, i >= 3, `turn ${i + 1}: everyone sees whether it will draw or skip`);
    await waitFor(() => room.turnId !== turnId);
    actions.draw(null, room, other); // the other player takes their turn
  }
  assert.strictEqual(mover.hand.length, start + 3, 'only 3 cats drawn');
  assert.strictEqual(room.log.filter((l) => l === skipped).length, 2);

  // Back, then away again: the count starts over, so the next missed turn draws again.
  const closeAgain = await connect(room, mover);
  assert.strictEqual(room.awayEnds, null);
  await closeAgain();
  assert.strictEqual(viewFor(room, other).awaySkip, false);
  const turnId = room.turnId;
  await waitFor(() => room.turnId !== turnId);
  assert.strictEqual(mover.hand.length, start + 4);
});

// ---- The turn and idle timers while nobody has the room open ----

// Two people with the room open and a timer in seconds, shorter than the host could pick.
async function timedGame(limits) {
  const { code } = actions.create({ name: 'Ann' });
  actions.join({ code, name: 'Bob' });
  const room = rooms.get(code);
  Object.assign(room, limits);
  const closers = [await connect(room, room.players[0]), await connect(room, room.players[1])];
  actions.start({}, room, room.host);
  return { room, leave: async () => { for (const close of closers) await close(); } };
}

for (const [name, limits, ends, left] of [
  ['turn', { turnLimit: 0.4 }, 'turnEnds', 'turnLeft'],
  ['idle', { idleLimit: 0.4 }, 'idleEnds', 'idleLeft'],
]) {
  test(`the ${name} timer pauses when the last person leaves, and carries on with the time left`, async () => {
    const { room, leave } = await timedGame(limits);
    const { turnId, pool } = { turnId: room.turnId, pool: room.pool.length };
    assert.ok(room[ends] > Date.now());
    await sleep(100);
    await leave();
    assert.strictEqual(room[ends], null, 'paused');
    const paused = room[left];
    assert.ok(paused > 0 && paused <= 310, `${paused} ms left`);
    await sleep(600); // well past the limit
    assert.strictEqual(room.turnId, turnId, 'no turn was taken');
    assert.strictEqual(room.pool.length, pool);

    await connect(room, room.players[room.turn]);
    assert.strictEqual(room[left], null);
    assert.ok(room[ends] <= Date.now() + paused, 'coming back does not buy extra time');
    await waitFor(() => room.turnId !== turnId);
  });
}

test('an abandoned game with a timer never finishes by itself', async () => {
  const { room, leave } = await timedGame({ turnLimit: 0.05, idleLimit: 0.05 });
  await leave();
  room.pool = [];
  room.passes = room.players.length - 1; // one more pass would end it
  await sleep(300);
  assert.strictEqual(room.over, null);
});
