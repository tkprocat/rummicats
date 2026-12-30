// Rummicats: a tiny multiplayer Rummikub with cats. No dependencies, just `node src/server.js`.
const http = require('http');
const fs = require('fs');
const path = require('path');
const OpenRooms = require('./openRooms');
const ChatImages = require('./chat/images');
const storage = require('./storage');
const { useStore, useLeaderboard } = storage;
const { actions, rooms, config, restoreRooms, findMember } = require('./rooms');
const { connectionsChanged } = require('./rooms/turns');
const { shownAvatar, broadcast, viewFor } = require('./rooms/views');
const { chatEvent, postImage, cleanChat, chatFor } = require('./chat');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, '../public');

const JSON_BYTES = 1e5;
const DISCARD_BYTES = 16 * 1024 * 1024; // how much of a too big upload to read past, so its sender gets the answer

// A request body as raw bytes, up to limit. The rest of a bigger one is thrown away as it arrives and then refused:
// answering and closing while it's still being sent would show up as a lost connection instead of the message. One
// too big even for that is refused straight away.
function readBytes(req, limit, message) {
  return new Promise((resolve, reject) => {
    const tooBig = () => Object.assign(new Error(message), { status: 413 });
    if (Number(req.headers['content-length']) > limit + DISCARD_BYTES) return reject(tooBig());
    let chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size <= limit) return chunks.push(c);
      chunks = [];
      if (size > limit + DISCARD_BYTES) reject(tooBig());
    });
    req.on('end', () => (size > limit ? reject(tooBig()) : resolve(Buffer.concat(chunks))));
    req.on('error', reject);
  });
}

// A JSON body. Decoded in one go, since a character can be split between two chunks.
async function readBody(req) {
  const text = (await readBytes(req, JSON_BYTES, 'Request too large')).toString('utf8');
  try { return text ? JSON.parse(text) : {}; } catch (e) { throw new Error('Bad JSON'); }
}

// Refuse an API request. After a body that was too big the connection closes, as some of it may be unread.
function sendError(res, e) {
  res.writeHead(e.status || 400, { 'Content-Type': 'application/json', ...(e.status === 413 ? { Connection: 'close' } : {}) });
  res.end(JSON.stringify({ ok: false, error: e.message }));
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

const server = http.createServer(async (req, res) => {
  // Some request targets aren't valid URLs ("//", say). Uncaught, that error would take the whole server down.
  let url;
  try { url = new URL(req.url, 'http://x'); }
  catch (e) { res.writeHead(400); return res.end('Bad request'); }

  if (url.pathname === '/events') {
    let found;
    try { found = findMember(url.searchParams.get('code'), url.searchParams.get('token')); }
    catch (e) { res.writeHead(404); return res.end(); }
    const { room, member } = found;
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    member.clients.add(res);
    member.awayTurns = 0; // back: a later absence draws again before it skips
    room.lastActive = Date.now();
    res.write(chatEvent(room, member)); // the chat so far, to this page only
    connectionsChanged(room); // timers, bots and away draws pause while nobody is watching; pick up again. A returning player cancels their own away draw.
    broadcast(room);
    const ping = setInterval(() => res.write(': ping\n\n'), 25000);
    req.on('close', () => {
      clearInterval(ping);
      member.clients.delete(res);
      connectionsChanged(room); // the player whose turn it is may have just gone away, or nobody is left watching
      broadcast(room);
    });
    return;
  }

  if (url.pathname === '/api/leaderboard' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
    return res.end(JSON.stringify({ ok: true, ...storage.leaderboard.period(url.searchParams.get('period') || 'all') }));
  }

  // Chat images: uploaded as raw bytes (not JSON, so the 100 KB JSON limit doesn't apply), and fetched by members
  // only. Served with the type found in the bytes, and headers that stop a browser from treating one as a page.
  if (url.pathname === '/api/image' && req.method === 'POST') {
    try {
      const { room, member } = findMember(url.searchParams.get('code'), url.searchParams.get('token'));
      const bytes = await readBytes(req, ChatImages.MAX_BYTES, 'Images up to 4 MB, please');
      room.lastActive = Date.now();
      const message = postImage(room, member, bytes);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, id: message.id }));
    } catch (e) {
      sendError(res, e);
    }
    return;
  }
  if (url.pathname === '/chat-image' && req.method === 'GET') {
    let image;
    try {
      const { room } = findMember(url.searchParams.get('code'), url.searchParams.get('token'));
      image = room.images.get(Number(url.searchParams.get('id')));
    } catch (e) { /* not a member */ }
    if (!image) { res.writeHead(404); return res.end(); }
    res.writeHead(200, {
      'Content-Type': image.type, 'Content-Length': image.bytes.length, 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox", 'Content-Disposition': 'inline',
      'Cache-Control': 'private, max-age=86400', 'Referrer-Policy': 'no-referrer',
    });
    return res.end(image.bytes);
  }

  if (url.pathname === '/api/rooms' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
    return res.end(JSON.stringify({ ok: true, rooms: OpenRooms.listOpenRooms(rooms, shownAvatar) }));
  }

  const m = url.pathname.match(/^\/api\/(\w+)$/);
  if (m && req.method === 'POST' && Object.hasOwn(actions, m[1])) {
    try {
      const body = await readBody(req);
      let result = {};
      if (m[1] === 'create' || m[1] === 'join') result = actions[m[1]](body);
      else {
        const { room, member } = findMember(body.code, body.token);
        room.lastActive = Date.now(); // only people keep a room alive, not bots playing on their own
        actions[m[1]](body, room, member);
        if (m[1] !== 'chat') broadcast(room); // a message goes out as a chat event of its own; the game didn't change
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, ...result }));
    } catch (e) {
      sendError(res, e);
    }
    return;
  }

  const file = path.join(PUBLIC, url.pathname === '/' ? 'index.html' : path.normalize(url.pathname));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});

// Start listening only when run directly (`node src/server.js`); tests require this file instead.
if (require.main === module) {
  const { store } = storage;
  const restored = restoreRooms();
  if (store) console.log(`💾 Saving games in progress to ${store.dir}${restored ? ` (restored ${restored})` : ''}`);
  server.listen(PORT, () => console.log(`🐱 Rummicats running on http://localhost:${PORT}`));
}

module.exports = { actions, rooms, findMember, server, postImage, cleanChat, viewFor, chatFor, config, restoreRooms, useStore, useLeaderboard };
