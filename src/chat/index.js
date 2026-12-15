const ChatImages = require('./images');
const { members } = require('../rooms/room');
const { shownAvatar } = require('../rooms/views');

// Chat: lobby and in-game, players and spectators alike. Messages are plain text (shown as text, never HTML).
const CHAT_KEEP = 60; // messages kept per room
const CHAT_MAX = 200; // characters per message, counting an emoji like 👩‍👩‍👧 as one
const CHAT_BURST = 5; // at most this many messages...
const CHAT_WINDOW = 5000; // ...per this many ms, per person

const graphemes = new Intl.Segmenter();

// Tidy a message: one line, no control or text-direction characters, cut at whole characters so an emoji is
// never split in half. Emoji joiners (U+200D) and variation selectors are kept, so combined emoji survive.
function cleanChat(text) {
  text = String(text ?? '').normalize('NFC')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g, '')
    .trim();
  let out = '';
  let n = 0;
  for (const { segment } of graphemes.segment(text)) {
    if (++n > CHAT_MAX || out.length + segment.length > CHAT_MAX * 8) break; // the second cap stops piles of accents
    out += segment;
  }
  return out.trim();
}

// Chat travels on the same event stream as the game, but as its own `chat` events and only when it changes, so the
// game updates (sent on every move, even while someone drags cats around) never carry it. A `reset` is the whole
// history, sent when a page connects and whenever old messages look different (an avatar change, someone switching
// between playing and watching); otherwise it's just the new message.
// Each member sees which messages are theirs and who was watching. No tokens.
function chatFor(room, member, list = room.chat) {
  return list.map((c) => ({
    id: c.id, name: c.name, avatar: shownAvatar(c.from), text: c.text, at: c.at, mine: c.from === member, watching: room.spectators.includes(c.from),
    // An image is fetched on its own (GET /chat-image); the message only says how big it is, or that it's gone.
    ...(c.image ? { image: room.images.has(c.id) ? { w: c.image.w, h: c.image.h } : { gone: true } } : {}),
  }));
}

const chatEvent = (room, member, list = null) =>
  `event: chat\ndata: ${JSON.stringify({ code: room.code, public: room.public, reset: !list, messages: chatFor(room, member, list || room.chat) })}\n\n`;

// To everyone in the room: these new messages, or (with none given) the whole history.
function sendChat(room, list = null) {
  for (const m of members(room)) {
    if (!m.clients.size) continue;
    const event = chatEvent(room, m, list);
    for (const res of m.clients) res.write(event);
  }
}

// Add a message to the room's chat and send it to everyone. People can send at most CHAT_BURST messages (text or
// images) per CHAT_WINDOW; only the last CHAT_KEEP are kept, and an image goes with its message.
function slowDown(member) {
  const now = Date.now();
  member.chatTimes = (member.chatTimes || []).filter((t) => now - t < CHAT_WINDOW);
  if (member.chatTimes.length >= CHAT_BURST) throw new Error('Slow down a little 🐾');
}
function postMessage(room, member, fields) {
  slowDown(member);
  const now = Date.now();
  member.chatTimes.push(now);
  const message = { id: ++room.chatId, from: member, name: member.name, text: '', at: now, ...fields };
  room.chat.push(message);
  if (room.chat.length > CHAT_KEEP) ChatImages.drop(room, room.chat.shift().id);
  return message;
}

// An image someone pasted or picked: checked (see chat/images), kept with the room, and announced as a chat message.
function postImage(room, member, bytes) {
  slowDown(member); // before the work of checking it
  const image = ChatImages.inspect(bytes);
  const message = postMessage(room, member, { image: { w: image.w, h: image.h } });
  ChatImages.keep(room, message.id, image, bytes);
  sendChat(room, [message]);
  return message;
}

module.exports = { cleanChat, chatFor, chatEvent, sendChat, postMessage, postImage };
