// Images in chat: what counts as an image, uploading one, fetching it, and how long it's kept.
// Run with: node --test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { actions, rooms, server, postImage, restoreRooms, useStore } = require('../src/server.js');
const ChatImages = require('../src/chat/images');
const Persist = require('../src/persist.js');

// The start of each kind of file, as much as the server reads, then padded out to a given size.
const ascii = (s) => [...Buffer.from(s, 'latin1')];
const pad = (bytes, size) => Buffer.concat([Buffer.from(bytes), Buffer.alloc(Math.max(0, size - bytes.length))]);
const u32be = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u16be = (n) => [n >> 8, n & 255];
const u16le = (n) => [n & 255, n >> 8];
const u24le = (n) => [n & 255, (n >> 8) & 255, n >> 16];
const png = (w, h, size = 64) => pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, ...ascii('IHDR'), ...u32be(w), ...u32be(h), 8, 6, 0, 0, 0], size);
const gif = (w, h) => pad([...ascii('GIF89a'), ...u16le(w), ...u16le(h)], 32);
const jpeg = (w, h) => pad([0xff, 0xd8, 0xff, 0xe0, 0, 16, ...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0,
  0xff, 0xc2, 0, 17, 8, ...u16be(h), ...u16be(w), 3], 64);
const riff = (chunk, body) => pad([...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP'), ...ascii(chunk), 0, 0, 0, 0, ...body], 64);
const webpX = (w, h) => riff('VP8X', [0, 0, 0, 0, ...u24le(w - 1), ...u24le(h - 1)]);
const webpL = (w, h) => { const bits = (w - 1) | ((h - 1) << 14); return riff('VP8L', [0x2f, bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, bits >>> 24]); };
const webp = (w, h) => riff('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, ...u16le(w), ...u16le(h)]);

test('PNG, JPEG, GIF and WebP are recognised by their bytes, with their size read from the file', () => {
  for (const [buf, type] of [[png(640, 480), 'image/png'], [jpeg(640, 480), 'image/jpeg'], [gif(640, 480), 'image/gif'],
    [webpX(640, 480), 'image/webp'], [webpL(640, 480), 'image/webp'], [webp(640, 480), 'image/webp']]) {
    assert.deepStrictEqual(ChatImages.inspect(buf), { type, w: 640, h: 480 }, type);
  }
});

test('anything else is refused: SVG, HTML, junk, cut-off headers, no size or a huge one, too many bytes', () => {
  const notImage = /Only PNG, JPEG, GIF or WebP/;
  assert.throws(() => ChatImages.inspect(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')), notImage);
  assert.throws(() => ChatImages.inspect(Buffer.from('<!doctype html><script>alert(1)</script>')), notImage);
  assert.throws(() => ChatImages.inspect(Buffer.from('hello there')), notImage);
  assert.throws(() => ChatImages.inspect(Buffer.alloc(0)), notImage);
  const unreadable = /couldn't be read/;
  assert.throws(() => ChatImages.inspect(png(640, 480).subarray(0, 18)), unreadable);
  assert.throws(() => ChatImages.inspect(png(0, 480)), unreadable);
  assert.throws(() => ChatImages.inspect(gif(20000, 10)), unreadable);
  assert.throws(() => ChatImages.inspect(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 1, 2])), unreadable);
  assert.throws(() => ChatImages.inspect(riff('XXXX', [])), unreadable);
  assert.throws(() => ChatImages.inspect(png(10, 10, ChatImages.MAX_BYTES + 1)), /up to 4 MB/);
});

// ---- Over HTTP ----

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (cond, ms = 5000) => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error('timed out');
    await sleep(5);
  }
};
const stopTimers = (room) => { clearTimeout(room.clock); clearTimeout(room.idleClock); clearTimeout(room.botTimer); };

let base;
const streams = [];
test.before(() => new Promise((r) => server.listen(0, () => { base = `http://localhost:${server.address().port}`; r(); })));
test.after(() => new Promise((r) => server.close(r)));
test.afterEach(async () => {
  for (const s of streams) s.abort();
  streams.length = 0;
  for (const room of rooms.values()) {
    stopTimers(room);
    await waitFor(() => [...room.players, ...room.spectators].every((m) => m.clients.size === 0));
  }
  rooms.clear();
});

function newRoom(opts = {}) {
  const { code } = actions.create({ name: 'Ann', ...opts });
  actions.join({ code, name: 'Bob' });
  const room = rooms.get(code);
  return { room, ann: room.players[0], bob: room.players[1] };
}

// Chat events arriving on a member's event stream.
async function listen(room, member) {
  const stop = new AbortController();
  streams.push(stop);
  const res = await fetch(`${base}/events?code=${room.code}&token=${member.token}`, { signal: stop.signal });
  const chats = [];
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
          const data = (block.match(/^data: (.*)$/m) || [])[1];
          if (/^event: chat$/m.test(block) && data) chats.push(JSON.parse(data));
        }
      }
    } catch (e) { /* aborted */ }
  })();
  await waitFor(() => chats.length);
  return chats;
}

const upload = (room, member, body, type = 'image/png') => fetch(`${base}/api/image?code=${room.code}&token=${member.token}`, {
  method: 'POST', headers: { 'Content-Type': type }, body,
}).then(async (r) => ({ status: r.status, ...(await r.json()) }));
const fetchImage = (room, member, id) => fetch(`${base}/chat-image?code=${room.code}&token=${member ? member.token : 'nope'}&id=${id}`);

test('an upload goes out once as a chat message with its size, and members fetch it safely', async () => {
  const { room, ann, bob } = newRoom({ public: true });
  const bobSees = await listen(room, bob);
  const image = png(800, 600);
  assert.deepStrictEqual(await upload(room, ann, image, 'text/html'), { status: 200, ok: true, id: 1 }, 'the type sent is ignored');
  await waitFor(() => bobSees.length === 2);
  assert.deepStrictEqual(bobSees[1], {
    code: room.code, public: true, reset: false,
    messages: [{ id: 1, name: 'Ann', avatar: ann.avatar, text: '', at: room.chat[0].at, mine: false, watching: false, image: { w: 800, h: 600 } }],
  });

  const res = await fetchImage(room, bob, 1);
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.headers.get('content-type'), 'image/png');
  assert.strictEqual(res.headers.get('x-content-type-options'), 'nosniff');
  assert.strictEqual(res.headers.get('content-security-policy'), "default-src 'none'; sandbox");
  assert.match(res.headers.get('cache-control'), /^private/);
  assert.ok(Buffer.from(await res.arrayBuffer()).equals(image));

  assert.strictEqual((await fetchImage(room, null, 1)).status, 404, 'not for people outside the room');
  const other = newRoom();
  assert.strictEqual((await fetchImage({ code: room.code }, other.ann, 1)).status, 404, 'nor for someone from another room');
  assert.strictEqual((await fetchImage(room, bob, 2)).status, 404);
  assert.strictEqual((await fetchImage(room, bob, 'x')).status, 404);
});

test('uploads that are too big, not images, from a stranger, or too many at once are refused', async () => {
  const { room, ann } = newRoom();
  const big = await upload(room, ann, png(10, 10, ChatImages.MAX_BYTES + 1));
  assert.deepStrictEqual(big, { status: 413, ok: false, error: 'Images up to 4 MB, please' });
  assert.deepStrictEqual(await upload(room, ann, Buffer.from('<svg/>'), 'image/svg+xml'), { status: 400, ok: false, error: 'Only PNG, JPEG, GIF or WebP images' });
  assert.strictEqual((await upload(room, { token: 'nope' }, png(10, 10))).status, 400);
  assert.strictEqual(room.chat.length, 0, 'nothing posted');
  for (let i = 0; i < 5; i++) assert.strictEqual((await upload(room, ann, png(10, 10))).ok, true);
  assert.match((await upload(room, ann, png(10, 10))).error, /Slow down/);
  assert.strictEqual(room.chat.length, 5);
});

test('text messages still go out on their own', async () => {
  const { room, ann, bob } = newRoom();
  const bobSees = await listen(room, bob);
  const r = await fetch(`${base}/api/chat`, { method: 'POST', body: JSON.stringify({ code: room.code, token: ann.token, text: 'hi' }) });
  assert.strictEqual((await r.json()).ok, true);
  await waitFor(() => bobSees.length === 2);
  assert.deepStrictEqual(bobSees[1].messages.map((m) => [m.text, 'image' in m]), [['hi', false]]);
});

// ---- How long images are kept ----

test('a room keeps up to its share of image bytes, dropping the oldest images first', () => {
  const { room, ann } = newRoom();
  const each = 3 * 1024 * 1024;
  const count = Math.floor(ChatImages.ROOM_BYTES / each) + 2;
  for (let i = 0; i < count; i++) {
    ann.chatTimes = []; // not testing the rate limit here
    postImage(room, ann, png(10, 10, each));
  }
  assert.ok(room.imageBytes <= ChatImages.ROOM_BYTES);
  assert.strictEqual(room.imageBytes, room.images.size * each);
  assert.deepStrictEqual([...room.images.keys()], room.chat.slice(-room.images.size).map((c) => c.id), 'the newest are kept');
  assert.ok(!room.images.has(1));
  assert.strictEqual(room.chat.length, count, 'the messages stay, saying the image is gone');
});

test('an image goes when its message is trimmed from the chat', () => {
  const { room, ann } = newRoom();
  postImage(room, ann, png(10, 10));
  for (let i = 0; i < 60; i++) {
    ann.chatTimes = [];
    actions.chat({ text: `msg ${i}` }, room, ann);
  }
  assert.strictEqual(room.images.size, 0);
  assert.strictEqual(room.imageBytes, 0);
});

test('after a restart images are gone, but where they were is still shown', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rummicats-'));
  t.after(() => { useStore(null); fs.rmSync(dir, { recursive: true, force: true }); });
  useStore(Persist.createStore(dir));
  const { room, ann, bob } = newRoom();
  postImage(room, ann, png(320, 200));
  actions.chat({ text: 'nice' }, room, bob);
  actions.start({}, room, ann); // saves the room
  const saved = fs.readFileSync(path.join(dir, `${room.code}.json`), 'utf8');
  assert.ok(!saved.includes('bytes'), 'no image bytes in the save');
  stopTimers(room);
  rooms.clear();
  assert.strictEqual(restoreRooms(), 1);
  const back = rooms.get(room.code);
  assert.strictEqual(back.images.size, 0);
  const { chatFor } = require('../src/server.js');
  assert.deepStrictEqual(chatFor(back, back.players[1], back.chat).map((m) => m.image), [{ gone: true }, undefined]);
});
