// Chat on the event stream: sent on its own as `chat` events, only when it changes, never inside game updates.
// Over real HTTP, reading the event stream the way a browser does. Run with: node --test
const test = require('node:test');
const assert = require('node:assert');
const { actions, rooms, server } = require('../src/server.js');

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
test.after(() => new Promise((r) => server.close(r)));
const streams = [];
test.afterEach(async () => {
  for (const s of streams) s.abort();
  streams.length = 0;
  for (const room of rooms.values()) await waitFor(() => [...room.players, ...room.spectators].every((m) => m.clients.size === 0));
  rooms.clear();
});

// Open the event stream for a member and collect what arrives: game states, and chat events.
async function listen(room, member) {
  const stop = new AbortController();
  streams.push(stop);
  const res = await fetch(`${base}/events?code=${room.code}&token=${member.token}`, { signal: stop.signal });
  const got = { states: [], chats: [] };
  (async () => {
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      for await (const chunk of res.body) {
        buffer += decoder.decode(chunk, { stream: true });
        let end;
        while ((end = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const type = (block.match(/^event: (.*)$/m) || [])[1] || 'message';
          const data = (block.match(/^data: (.*)$/m) || [])[1];
          if (data) (type === 'chat' ? got.chats : got.states).push(JSON.parse(data));
        }
      }
    } catch (e) { /* aborted */ }
  })();
  await waitFor(() => got.states.length && got.chats.length);
  return got;
}

function newRoom() {
  const { code } = actions.create({ name: 'Ann' });
  actions.join({ code, name: 'Bob' });
  const room = rooms.get(code);
  return { room, ann: room.players[0], bob: room.players[1] };
}
const post = (action, room, member, body = {}) => fetch(`${base}/api/${action}`, {
  method: 'POST', body: JSON.stringify({ code: room.code, token: member.token, ...body }),
}).then((r) => r.json());

test('a page gets the chat so far when it connects, and game updates never carry it', async () => {
  const { room, ann, bob } = newRoom();
  actions.chat({ text: 'hello' }, room, ann);
  const seen = await listen(room, bob);
  assert.deepStrictEqual(seen.chats[0].reset, true);
  assert.strictEqual(seen.chats[0].code, room.code);
  assert.deepStrictEqual(seen.chats[0].messages.map((m) => [m.name, m.text, m.mine]), [['Ann', 'hello', false]]);
  assert.ok(seen.states.every((s) => !('chat' in s)));
  await post('addBot', room, ann);
  await waitFor(() => seen.states.some((s) => s.players.length === 3));
  assert.ok(seen.states.every((s) => !('chat' in s)));
  assert.strictEqual(seen.chats.length, 1, 'no chat sent for a game change');
});

test('a new message goes out once, as just that message, without a game update', async () => {
  const { room, ann, bob } = newRoom();
  const annSees = await listen(room, ann);
  const bobSees = await listen(room, bob);
  const states = bobSees.states.length;
  assert.deepStrictEqual(await post('chat', room, ann, { text: 'gl hf 😼' }), { ok: true });
  await waitFor(() => bobSees.chats.length === 2 && annSees.chats.length === 2);
  assert.deepStrictEqual(bobSees.chats[1], {
    code: room.code, public: false, reset: false,
    messages: [{ id: 1, name: 'Ann', avatar: ann.avatar, text: 'gl hf 😼', at: room.chat[0].at, mine: false, watching: false }],
  });
  assert.strictEqual(annSees.chats[1].messages[0].mine, true, 'the sender sees it as theirs');
  await sleep(50);
  assert.strictEqual(bobSees.states.length, states, 'no game update for a chat message');
  assert.ok(!JSON.stringify(bobSees.chats).includes(ann.token), 'no tokens');
});

test('old messages are sent again when they look different: a new avatar, or switching to watching', async () => {
  const { room, ann, bob } = newRoom();
  actions.chat({ text: 'hi' }, room, ann);
  const bobSees = await listen(room, bob);
  await post('avatar', room, ann, { avatar: { pattern: 'tuxedo' } });
  await waitFor(() => bobSees.chats.length === 2);
  assert.strictEqual(bobSees.chats[1].reset, true);
  assert.deepStrictEqual(bobSees.chats[1].messages[0].avatar, ann.avatar);
  await post('spectate', room, ann);
  await waitFor(() => bobSees.chats.length === 3);
  assert.strictEqual(bobSees.chats[2].messages[0].watching, true);
});
