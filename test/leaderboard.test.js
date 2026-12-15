// The leaderboard: what a game is worth, which games count, standings, saving, and the server wiring.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { gameResult, standings, periodStart } = require('../src/leaderboard/score.js');
const { createLeaderboard } = require('../src/leaderboard');
const { actions, rooms, server, useLeaderboard, viewFor, chatFor } = require('../src/server.js');
const Persist = require('../src/persist.js');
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
  const base = `http://localhost:${server.address().port}/api/leaderboard`;
  const res = await fetch(base);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.deepEqual(data, { ok: true, period: 'all', since: 0, players: lb.top() });
  const week = await (await fetch(`${base}?period=week`)).json();
  assert.equal(week.period, 'week');
  assert.ok(week.since > 0 && week.since <= Date.now());
  assert.deepEqual(week.players, lb.top(), 'a game just played counts this week');
  assert.equal((await (await fetch(`${base}?period=month`)).json()).period, 'month');
  assert.equal((await (await fetch(`${base}?period=year`)).json()).period, 'all', 'anything else means all time');
});

// ---- This week, this month ----

const utc = (iso) => Date.parse(iso);
const iso = (ms) => new Date(ms).toISOString();

test('weeks start on Monday and months on the 1st, at midnight in the chosen time zone', () => {
  const cph = (period, at) => iso(periodStart(period, utc(at), 'Europe/Copenhagen'));
  assert.equal(cph('week', '2026-12-02T12:00:00Z'), '2026-11-29T23:00:00.000Z', 'a Wednesday: back to Monday 00:00 CET');
  assert.equal(cph('week', '2026-12-06T22:59:59Z'), '2026-11-29T23:00:00.000Z', 'Sunday, one second before midnight');
  assert.equal(cph('week', '2026-12-06T23:00:00Z'), '2026-12-06T23:00:00.000Z', 'Monday midnight starts a new week');
  assert.equal(cph('week', '2026-11-30T22:30:00Z'), '2026-11-29T23:00:00.000Z', 'late on Monday, still that Monday');
  assert.equal(cph('month', '2026-12-04T10:00:00Z'), '2026-11-30T23:00:00.000Z');
  assert.equal(cph('month', '2026-11-30T23:30:00Z'), '2026-11-30T23:00:00.000Z', 'just past midnight on the 1st');
  assert.equal(cph('month', '2026-01-15T10:00:00Z'), '2025-12-31T23:00:00.000Z', 'into the year before');
  // Summer time starts on Sunday 29 March 2026 and ends on Sunday 25 October 2026.
  assert.equal(cph('week', '2026-03-29T12:00:00Z'), '2026-03-22T23:00:00.000Z', 'the Sunday clocks go forward');
  assert.equal(cph('week', '2026-03-30T10:00:00Z'), '2026-03-29T22:00:00.000Z', 'the Monday after, in summer time');
  assert.equal(cph('month', '2026-04-01T10:00:00Z'), '2026-03-31T22:00:00.000Z');
  assert.equal(cph('week', '2026-10-26T10:00:00Z'), '2026-10-25T23:00:00.000Z', 'the Monday after clocks go back');
  assert.equal(iso(periodStart('week', utc('2026-01-01T10:00:00Z'), 'UTC')), '2025-12-29T00:00:00.000Z');
  assert.equal(periodStart('all', Date.now(), 'UTC'), 0);
  assert.equal(periodStart('nonsense', Date.now(), 'UTC'), 0);
});

test('each period counts only the games played in it, and a new week starts a fresh board', () => {
  const lb = createLeaderboard(null, 'UTC');
  lb.record([person('Ann', 0, true), person('Bob', 10)], utc('2026-11-10T12:00:00Z')); // last month
  lb.record([person('Bob', 0, true), person('Cy', 5)], utc('2026-12-01T12:00:00Z')); // this month, last week
  lb.record([person('Cy', 0, true), person('Ann', 3)], utc('2026-12-08T12:00:00Z')); // this week
  const now = utc('2026-12-09T12:00:00Z');
  const names = (period, at = now) => lb.top(10, period, at).map((p) => [p.name, p.games, p.total]);
  assert.deepEqual(names('week'), [['Cy', 1, 3], ['Ann', 1, -3]]);
  assert.deepEqual(names('month'), [['Bob', 1, 5], ['Cy', 2, -2], ['Ann', 1, -3]]);
  assert.deepEqual(names('all'), [['Bob', 2, -5], ['Ann', 2, 7], ['Cy', 2, -2]].sort((a, b) => b[2] - a[2]));
  assert.equal(lb.period('week', 10, now).since, utc('2026-12-07T00:00:00Z'));
  assert.deepEqual(names('week', utc('2026-12-14T00:00:00Z')), [], 'Monday: a fresh week, without restarting');
  assert.deepEqual(names('week'), [['Cy', 1, 3], ['Ann', 1, -3]], 'asking about an earlier time works again');
});

// ---- Crowns: gold, silver and bronze ----

test('the all-time, monthly and weekly leaders wear gold, silver and bronze; only the highest each', () => {
  const lb = createLeaderboard(null, 'UTC');
  const now = utc('2026-12-09T12:00:00Z'); // a Wednesday
  lb.record([person('Gold', 0, true), person('Bob', 100)], utc('2026-10-01T12:00:00Z')); // all time only
  lb.record([person('Silver', 0, true), person('Bob', 50)], utc('2026-12-01T12:00:00Z')); // this month
  lb.record([person('Bronze', 0, true), person('Bob', 20)], utc('2026-12-08T12:00:00Z')); // this week
  assert.deepEqual(['Gold', ' silver ', 'BRONZE', 'Bob', 'Nobody'].map((n) => lb.crownFor(n, now)), ['gold', 'silver', 'bronze', null, null]);
  const monday = utc('2026-12-14T00:00:00Z');
  assert.deepEqual(['Gold', 'Silver', 'Bronze'].map((n) => lb.crownFor(n, monday)), ['gold', 'silver', null], 'a new week: nobody wears bronze yet');
});

test('someone leading every board wears gold, and the crowns below are not passed down', () => {
  const lb = createLeaderboard(null, 'UTC');
  const now = utc('2026-12-09T12:00:00Z');
  lb.record([person('Ann', 0, true), person('Bob', 40)], utc('2026-12-08T12:00:00Z'));
  assert.deepEqual(['Ann', 'Bob'].map((n) => lb.crownFor(n, now)), ['gold', null]);
  assert.equal(lb.crownFor('Ann', utc('2027-01-04T12:00:00Z')), 'gold', 'a new month and week: still gold');
  assert.equal(createLeaderboard(null).crownFor('Ann'), null, 'nobody before any game');
});

test('a leader wears their crown on top of their own extra, everywhere their cat is shown', async (t) => {
  const lb = createLeaderboard(null);
  lb.record([person('ann', 0, true), person('Bob', 20)]);
  useLeaderboard(lb);
  t.after(() => useLeaderboard(createLeaderboard(null)));

  const { code } = actions.create({ name: 'Ann', avatar: { extra: 'glasses' }, public: true });
  actions.join({ code, name: 'Bob', avatar: { extra: 'bow' } });
  const room = rooms.get(code);
  actions.addBot({}, room, room.players[0]);
  const [ann, bob, mochi] = room.players;
  mochi.name = 'Ann'; // a bot never wears it, even with a leader's name
  actions.join({ code, name: '  ' }); // and nor does someone with no name
  actions.chat({ text: 'hi' }, room, ann);

  const view = viewFor(room, bob);
  assert.deepEqual([view.players[0].avatar.extra, view.players[0].avatar.crown, view.players[0].crown], ['glasses', 'gold', 'gold']);
  for (const p of view.players.slice(1)) {
    assert.equal(p.crown, undefined, p.name);
    assert.equal(p.avatar.crown, undefined, p.name);
  }
  assert.equal(view.players[1].avatar.extra, 'bow');
  assert.equal(ann.avatar.crown, undefined, 'never stored on their cat');
  assert.equal(chatFor(room, bob, room.chat)[0].avatar.crown, 'gold');
  ann.clients.add({ write() {} }); // someone has the public room open, so it's listed
  await new Promise((resolve) => server.listen(0, resolve));
  t.after(() => server.close());
  const listed = (await (await fetch(`http://localhost:${server.address().port}/api/rooms`)).json()).rooms;
  assert.deepEqual(listed.find((r) => r.code === code).players.map((p) => p.avatar.crown), ['gold', undefined, undefined, undefined]);
  ann.clients.clear();
  actions.spectate({}, room, ann);
  assert.equal(viewFor(room, bob).spectators[0].avatar.crown, 'gold', 'watching too');
  stopTimers(room);
});

test('winning the top spot shows the crown in the win dialog straight away', (t) => {
  const lb = createLeaderboard(null);
  useLeaderboard(lb);
  t.after(() => useLeaderboard(createLeaderboard(null)));
  const { room, mover } = playToTheEnd((room, code) => actions.join({ code, name: 'Bob' }));
  const crowns = Object.fromEntries(room.over.scores.map((s) => [s.name, s.avatar.crown]));
  assert.equal(crowns[mover.name], 'gold');
  assert.equal(crowns[room.players.find((p) => p !== mover).name], undefined);
});
