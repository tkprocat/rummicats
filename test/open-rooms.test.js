// Public and private rooms: the lobby's list of public rooms, and watching a public game that has started.
// Run with: node --test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { actions, rooms, viewFor, server, restoreRooms, useStore } = require('../src/server.js');
const { listOpenRooms, LIMIT } = require('../src/openRooms');
const Persist = require('../src/persist.js');

// Pretend a browser has the room open for this member; only rooms someone has open are listed.
const watch = (member) => member.clients.add({ write() {} });
const stopTimers = (room) => { clearTimeout(room.clock); clearTimeout(room.idleClock); clearTimeout(room.botTimer); };
test.beforeEach(() => { for (const room of rooms.values()) stopTimers(room); rooms.clear(); });

function newRoom({ listed = true, open = true } = {}) {
  const { code } = actions.create({ name: 'Host', public: listed });
  const room = rooms.get(code);
  if (open) watch(room.host);
  return room;
}
function started(opts) {
  const room = newRoom(opts);
  actions.join({ code: room.code, name: 'Guest' });
  actions.start({}, room, room.host);
  return room;
}

test('rooms are private unless created public', () => {
  assert.strictEqual(rooms.get(actions.create({ name: 'A' }).code).public, false);
  assert.strictEqual(rooms.get(actions.create({ name: 'A', public: 'yes' }).code).public, false, 'only true counts');
  const room = rooms.get(actions.create({ name: 'A', public: true }).code);
  assert.strictEqual(room.public, true);
  assert.strictEqual(viewFor(room, room.host).public, true, 'everyone in the room is told which it is');
});

test('only the host can make a room public or private, in the lobby or during the game', () => {
  const room = newRoom({ listed: false });
  actions.join({ code: room.code, name: 'Guest' });
  const guest = room.players[1];
  assert.throws(() => actions.visibility({ public: true }, room, guest), /Only the host/);
  assert.strictEqual(room.public, false);
  actions.visibility({ public: true }, room, room.host);
  assert.strictEqual(room.public, true);
  actions.start({}, room, room.host);
  actions.visibility({ public: false }, room, room.host);
  assert.strictEqual(room.public, false, 'still allowed once the game has started');
  actions.visibility({ public: true }, room, room.host);
  room.over = { winner: 'Host' };
  actions.again({}, room, room.host);
  assert.strictEqual(room.public, true, 'a new game in the same room keeps it');
});

test('anyone can join a started public game to watch it, never to play', () => {
  const room = started();
  const handsBefore = room.players.map((p) => p.hand.length);
  const { token } = actions.join({ code: room.code, name: 'Late' });
  const late = room.spectators.find((m) => m.token === token);
  assert.ok(late, 'joins as a spectator');
  assert.strictEqual(room.players.length, 2, 'no seat taken');
  assert.notStrictEqual(room.host, late);
  assert.ok(room.log.includes('Late is watching'));
  const view = viewFor(room, late);
  assert.strictEqual(view.you, -1);
  assert.deepStrictEqual(view.hand, [], 'no hand for a spectator');
  assert.ok(!JSON.stringify(view.players).includes('"hand"'), 'nobody else\'s hand either');
  assert.deepStrictEqual(view.players.map((p) => p.count), handsBefore);
});

test('a started private game can be watched with its code, but stays off the list', () => {
  const secret = started({ listed: false });
  const handsBefore = secret.players.map((p) => p.hand.length);
  const { token } = actions.join({ code: secret.code.toLowerCase(), name: 'Friend' });
  const friend = secret.spectators.find((m) => m.token === token);
  assert.ok(friend, 'joins as a spectator');
  assert.strictEqual(secret.players.length, 2, 'no seat taken');
  assert.ok(secret.log.includes('Friend is watching'));
  const view = viewFor(secret, friend);
  assert.strictEqual(view.you, -1);
  assert.deepStrictEqual(view.hand, []);
  assert.ok(!JSON.stringify(view.players).includes('"hand"'), 'nobody else\'s hand either');
  assert.deepStrictEqual(view.players.map((p) => p.count), handsBefore);
  assert.throws(() => actions.spectate({}, secret, friend), /already started/, 'and can\'t take a seat mid-game');
  watch(friend);
  assert.ok(!listOpenRooms(rooms).some((r) => r.code === secret.code), 'still not listed');
});

test('a finished game, public or private, cannot be joined', () => {
  for (const listed of [true, false]) {
    const done = started({ listed });
    done.over = { winner: 'Host' };
    assert.throws(() => actions.join({ code: done.code, name: 'Late' }), /finished/);
    assert.strictEqual(done.spectators.length, 0);
  }
});

test('the list shows public rooms someone has open, waiting rooms first, without anything private', () => {
  const waiting = newRoom();
  actions.addBot({}, waiting, waiting.host);
  const playing = started();
  playing.lastActive += 1000; // more recent than the waiting room, still listed after it
  actions.join({ code: playing.code, name: 'Fan' });
  newRoom({ listed: false }); // private
  newRoom({ open: false }); // public, but nobody has it open
  const bots = newRoom(); // bots alone don't count as someone having the room open
  actions.addBot({}, bots, bots.host);
  bots.host.clients.clear();
  const finished = started();
  finished.over = { winner: 'Host' };

  const list = listOpenRooms(rooms);
  assert.deepStrictEqual(list.map((r) => r.code), [waiting.code, playing.code]);
  const [w, p] = list;
  assert.deepStrictEqual(w, {
    code: waiting.code, started: false, host: 'Host',
    players: [
      { name: 'Host', avatar: waiting.host.avatar, bot: false },
      { name: waiting.players[1].name, avatar: waiting.players[1].avatar, bot: true },
    ],
    watching: 0, turnLimit: 0, idleLimit: 0,
  });
  assert.strictEqual(p.started, true);
  assert.strictEqual(p.watching, 1);
  assert.deepStrictEqual(p.players.map((x) => x.count), playing.players.map((x) => x.hand.length));
  const text = JSON.stringify(list);
  for (const m of [...playing.players, ...playing.spectators]) assert.ok(!text.includes(m.token), 'no tokens');
  assert.ok(!/"hand"|"table"|"pool"|"chat"/.test(text), 'no hands, table, pile or chat');
});

test('the list is capped, and a private room drops off once the host switches it', () => {
  for (let i = 0; i < LIMIT + 5; i++) newRoom();
  assert.strictEqual(listOpenRooms(rooms).length, LIMIT);
  rooms.clear();
  const room = newRoom();
  assert.strictEqual(listOpenRooms(rooms).length, 1);
  actions.visibility({ public: false }, room, room.host);
  assert.strictEqual(listOpenRooms(rooms).length, 0);
});

test('GET /api/rooms returns the list', async (t) => {
  const room = newRoom();
  await new Promise((resolve) => server.listen(0, resolve));
  t.after(() => server.close());
  const res = await fetch(`http://localhost:${server.address().port}/api/rooms`);
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual(await res.json(), { ok: true, rooms: JSON.parse(JSON.stringify(listOpenRooms(rooms))) });
  assert.strictEqual((await (await fetch(`http://localhost:${server.address().port}/api/rooms`)).json()).rooms[0].code, room.code);
});

test('a public game stays public after a restart; older saves come back private', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rummicats-'));
  t.after(() => { useStore(null); fs.rmSync(dir, { recursive: true, force: true }); });
  useStore(Persist.createStore(dir));
  const listed = started();
  const secret = started({ listed: false });
  const file = path.join(dir, `${secret.code}.json`);
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  delete data.public; // as if saved before rooms could be public
  fs.writeFileSync(file, JSON.stringify(data));
  for (const room of rooms.values()) stopTimers(room);
  rooms.clear();
  assert.strictEqual(restoreRooms(), 2);
  assert.strictEqual(rooms.get(listed.code).public, true);
  assert.strictEqual(rooms.get(secret.code).public, false);
});
