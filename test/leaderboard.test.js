// The leaderboard: what a game is worth, which games count, standings, saving, and the server wiring.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { gameResult, standings } = require('../leaderboard/score.js');
const { createLeaderboard } = require('../leaderboard');
const { actions, rooms, server, useLeaderboard } = require('../server.js');
const Persist = require('../persist.js');
const { TILES, COLORS } = require('../public/rules.js');

const dirs = [];
test.after(() => { for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true }); });
const tempDir = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rummicats-lb-')); dirs.push(dir); return dir; };

const person = (name, penalty, won = false) => ({ name, bot: false, anonymous: false, penalty, won });
const bot = (name, penalty, won = false) => ({ name, bot: true, anonymous: false, penalty, won });

test('the winner scores everyone else\'s points and each loser loses their own', () => {
  const r = gameResult([person('Ann', 0, true), person('Bob', 20), bot('Mochi', 35)], 5);
  assert.deepEqual(r, { at: 5, players: [{ name: 'Ann', score: 55, won: true }, { name: 'Bob', score: -20, won: false }] });
});

test('when nobody can play, the lowest hand wins the difference to each other hand', () => {
  const r = gameResult([person('Ann', 4, true), person('Bob', 10), person('Cy', 7)]);
  assert.deepEqual(r.players.map((p) => p.score), [(10 - 4) + (7 - 4), -10, -7]);
});

test('only games with at least two people count, and bots never get a row', () => {
  assert.equal(gameResult([person('Ann', 0, true), bot('Mochi', 30)]), null);
  assert.equal(gameResult([bot('Mochi', 0, true), bot('Pepper', 30), person('Ann', 12)]), null);
  const r = gameResult([bot('Mochi', 0, true), person('Ann', 12), person('Bob', 8)]);
  assert.deepEqual(r.players.map((p) => [p.name, p.score, p.won]), [['Ann', -12, false], ['Bob', -8, false]]);
});

test('people who never typed a name count towards the two but get no row', () => {
  const anon = { ...person('Cat 2', 9), anonymous: true };
  const r = gameResult([person('Ann', 0, true), anon]);
  assert.deepEqual(r.players, [{ name: 'Ann', score: 9, won: true }]);
  assert.equal(gameResult([{ ...person('Cat 1', 0, true), anonymous: true }, anon]), null);
});

test('a game where two people share a name is left out', () => {
  assert.equal(gameResult([person('Ann', 0, true), person(' ann ', 5)]), null);
});

test('standings add up games, wins, total and average per name, best total first', () => {
  const results = [
    { at: 1, players: [{ name: 'ann', score: 30, won: true }, { name: 'Bob', score: -30, won: false }] },
    { at: 2, players: [{ name: 'Bob', score: 45, won: true }, { name: 'Ann', score: -5, won: false }] },
    { at: 3, players: [{ name: 'Ann', score: 12, won: true }, { name: 'Cy', score: -12, won: false }] },
  ];
  assert.deepEqual(standings(results), [
    { name: 'Ann', games: 3, wins: 2, total: 37, average: 12.3 },
    { name: 'Bob', games: 2, wins: 1, total: 15, average: 7.5 },
    { name: 'Cy', games: 1, wins: 0, total: -12, average: -12 },
  ]);
  assert.deepEqual(standings(results, 1).map((p) => p.name), ['Ann']);
  assert.deepEqual(standings([]), []);
});

test('results are saved one per line, survive a restart, and unreadable lines are skipped', () => {
  const dir = tempDir();
  const lb = createLeaderboard(dir);
  lb.record([person('Ann', 0, true), person('Bob', 20)], 1);
  lb.record([person('Ann', 0, true), bot('Mochi', 50)], 2); // doesn't count
  lb.record([person('Bob', 0, true), person('Ann', 8)], 3);
  assert.equal(fs.readFileSync(lb.file, 'utf8').trim().split('\n').length, 2);
  fs.appendFileSync(lb.file, '{"at":4,"players":[{"name":"Ev"\n{"at":5,"players":"nope"}\n');
  const warn = console.warn;
  const warnings = [];
  console.warn = (msg) => warnings.push(msg);
  try {
    const again = createLeaderboard(dir);
    assert.deepEqual(again.top(), lb.top());
    assert.deepEqual(again.top().map((p) => [p.name, p.games, p.total]), [['Ann', 2, 12], ['Bob', 2, -12]]);
  } finally { console.warn = warn; }
  assert.match(warnings.join(), /Skipped 2 unreadable lines/);
  assert.deepEqual(createLeaderboard(null).top(), []);
});

// ---- Through the server ----

const stopTimers = (room) => { clearTimeout(room.clock); clearTimeout(room.idleClock); clearTimeout(room.botTimer); rooms.delete(room.code); };

// Start a game and have the first player go out at once with a rigged hand.
function playToTheEnd(addPlayers) {
  const { code } = actions.create({ name: 'Ann' });
  const room = rooms.get(code);
  addPlayers(room, code);
  actions.start({}, room, room.players[0]);
  const meld = [11, 12, 13].map((rank) => TILES.find((t) => !t.joker && t.color === COLORS[0] && t.rank === rank).id);
  for (const p of room.players) p.hand = p.hand.filter((id) => !meld.includes(id));
  const mover = room.players[room.turn];
  mover.hand = [...meld];
  actions.commit({ table: [meld] }, room, mover);
  assert.ok(room.over);
  stopTimers(room);
  return { room, mover };
}

test('a finished game between people is recorded; one against bots alone is not', (t) => {
  const lb = createLeaderboard(null);
  useLeaderboard(lb);
  t.after(() => useLeaderboard(createLeaderboard(null)));

  playToTheEnd((room) => actions.addBot({}, room, room.players[0]));
  assert.deepEqual(lb.top(), []);

  const { room, mover } = playToTheEnd((room, code) => actions.join({ code, name: 'Bob' }));
  const loser = room.players.find((p) => p !== mover);
  const leftover = room.over.scores.find((s) => s.name === loser.name).penalty;
  assert.ok(leftover > 0);
  assert.deepEqual(lb.top(), [
    { name: mover.name, games: 1, wins: 1, total: leftover, average: leftover },
    { name: loser.name, games: 1, wins: 0, total: -leftover, average: -leftover },
  ]);
});

test('a player who never typed a name is marked, and stays marked after a restart', () => {
  const { code } = actions.create({ name: 'Ann' });
  actions.join({ code, name: '   ' });
  const room = rooms.get(code);
  assert.equal(room.players[1].name, 'Cat 2');
  assert.equal(room.players[1].anonymous, true);
  assert.equal(room.players[0].anonymous, undefined);
  const back = Persist.fromSaved(JSON.parse(JSON.stringify(Persist.toSaved(room))), { code });
  assert.equal(back.players[1].anonymous, true);
  assert.equal(back.players[0].anonymous, undefined);
  rooms.delete(code);
});

test('GET /api/leaderboard returns the standings', async (t) => {
  const lb = createLeaderboard(null);
  lb.record([person('Ann', 0, true), person('Bob', 20)]);
  useLeaderboard(lb);
  t.after(() => useLeaderboard(createLeaderboard(null)));
  await new Promise((resolve) => server.listen(0, resolve));
  t.after(() => server.close());
  const res = await fetch(`http://localhost:${server.address().port}/api/leaderboard`);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.deepEqual(data, { ok: true, players: lb.top() });
});
