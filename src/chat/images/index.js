// Images in room chat: checking what was uploaded, and keeping it with the room. Images live in memory only, so
// they're gone after a restart; the chat then says so where each one was.
//
// Only real PNG, JPEG, GIF and WebP files are accepted, judged by their bytes rather than by what the browser says
// (never SVG, which can carry script). Their size on screen is read from the file itself, so a sender can't make an
// image take up more room than it has.
const MAX_BYTES = 4 * 1024 * 1024; // per image; still images are scaled down by the page first, GIFs come as they are
const ROOM_BYTES = 30 * 1024 * 1024; // per room; past it the oldest images go first
const MAX_SIDE = 10000; // px, either side

const startsWith = (buf, bytes, at = 0) => buf.length >= at + bytes.length && bytes.every((b, i) => buf[at + i] === b);
const ascii = (s) => [...s].map((c) => c.charCodeAt(0));

function sniff(buf) {
  if (startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(buf, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(buf, ascii('GIF87a')) || startsWith(buf, ascii('GIF89a'))) return 'image/gif';
  if (startsWith(buf, ascii('RIFF')) && startsWith(buf, ascii('WEBP'), 8)) return 'image/webp';
  return null;
}

// Width and height from the file's header, or null if they can't be found.
function dimensions(buf, type) {
  try {
    if (type === 'image/png') {
      if (!startsWith(buf, ascii('IHDR'), 12)) return null;
      return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
    }
    if (type === 'image/gif') return { w: buf.readUInt16LE(6), h: buf.readUInt16LE(8) };
    if (type === 'image/webp') {
      if (startsWith(buf, ascii('VP8X'), 12)) return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
      if (startsWith(buf, ascii('VP8L'), 12)) {
        const bits = buf.readUInt32LE(21);
        return { w: (bits & 0x3fff) + 1, h: ((bits >>> 14) & 0x3fff) + 1 };
      }
      if (startsWith(buf, ascii('VP8 '), 12)) return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
      return null;
    }
    if (type === 'image/jpeg') {
      // Walk the segments to the frame header (SOF0 to SOF15, except the ones that aren't frames).
      let i = 2;
      while (i + 9 < buf.length) {
        if (buf[i] !== 0xff) return null;
        const marker = buf[i + 1];
        if (marker === 0xff) { i++; continue; } // padding
        if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; } // no length
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          return { w: buf.readUInt16BE(i + 7), h: buf.readUInt16BE(i + 5) };
        }
        i += 2 + buf.readUInt16BE(i + 2);
      }
    }
  } catch (e) { /* cut short */ }
  return null;
}

// What an uploaded file is: { type, w, h }. Anything else throws a message fit to show the sender.
function inspect(buf) {
  if (buf.length > MAX_BYTES) throw new Error('Images up to 4 MB, please');
  const type = sniff(buf);
  if (!type) throw new Error('Only PNG, JPEG, GIF or WebP images');
  const size = dimensions(buf, type);
  if (!size || !size.w || !size.h || size.w > MAX_SIDE || size.h > MAX_SIDE) throw new Error("That image couldn't be read");
  return { type, ...size };
}

// Keep an image with its chat message, dropping the room's oldest images if it's over its share.
function keep(room, messageId, image, bytes) {
  room.images.set(messageId, { ...image, bytes });
  room.imageBytes += bytes.length;
  for (const [id, old] of room.images) {
    if (room.imageBytes <= ROOM_BYTES || id === messageId) break;
    room.images.delete(id);
    room.imageBytes -= old.bytes.length;
  }
}

function drop(room, messageId) {
  const old = room.images.get(messageId);
  if (!old) return;
  room.images.delete(messageId);
  room.imageBytes -= old.bytes.length;
}

module.exports = { sniff, dimensions, inspect, keep, drop, MAX_BYTES, ROOM_BYTES };
