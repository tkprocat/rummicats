// Room chat: a panel on the right that collapses to a tab, for the lobby and the game alike.
// Messages come from other people, so they only ever go into the page as text, never as HTML.
import { $, store } from './dom.js';
import { api, session } from './api.js';
import { avatarSvg } from './art.js';

const EMOJI = {
  '🐱': ['😺', '😸', '😹', '😻', '😼', '😽', '🙀', '😿', '😾', '🐱', '🐈', '🐈‍⬛', '🐾', '🐟', '🧶', '🥛'],
  '😀': ['😀', '😂', '🤣', '😅', '😊', '😍', '🥰', '😘', '🤔', '🤨', '😏', '🙃', '😬', '😱', '😭', '😤',
    '😡', '😎', '🥳', '🤯', '😴', '🥺', '😇', '🤭', '🫣', '🤐', '🙄', '😵‍💫', '🤓', '😈'],
  '👍': ['👍', '👎', '👏', '🙌', '🙏', '💪', '👋', '🤞', '✌️', '🫶', '🤝', '👀', '🫡', '🤷'],
  '🎉': ['🎉', '🔥', '💯', '⭐', '✨', '🏆', '🥇', '🎲', '🃏', '⏰', '💤', '❤️', '💔', '🍀', '🎯', '💩',
    '🎃', '👻', '🎄', '🎁', '❄️', '☕', '🍕', '🍪'],
};
const RECENT_MAX = 16;
const MAX_CHARS = 200; // the server's limit, counting an emoji like 👩‍👩‍👧 as one character

let seenId = 0; // newest message read with the panel open (remembered per room)
let messages = [];
let code = null;
let roomPublic = false; // in a public room other people's images start blurred
const revealed = new Set(); // images shown with "Show image", per room, for as long as the page stays open

const isOpen = () => document.body.classList.contains('chatOpen');
const isPhone = () => matchMedia('(max-width: 900px)').matches; // where the open panel covers the game

// A message of only emoji is shown big with no bubble, like in most chat apps. A long one wraps onto more lines.
const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[\u{1F3FB}-\u{1F3FF}\u{E0020}-\u{E007F}\u200D\uFE0F\u20E3\s])+$/u;
const segmenter = new Intl.Segmenter();
const bigEmoji = (text) => EMOJI_ONLY.test(text) && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(text);

const timeOf = (at) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

// One message as a list row, keyed by its id. Its body (the text, and a video card for a YouTube link) is built
// once and never redrawn, so a video someone is watching keeps playing while new messages come in.
function messageRow(m) {
  const li = document.createElement('li');
  li.dataset.id = m.id;
  li.title = timeOf(m.at);
  if (m.text) {
    const body = document.createElement('div');
    body.className = 'text';
    body.textContent = m.text;
    li.appendChild(body);
  }
  if (m.image) li.appendChild(imageCard(m));
  const video = window.ChatLinks.youtubeIn(m.text);
  if (video) li.appendChild(videoCard(video));
  return li;
}

// The name line over a message, and the message's look. The name shows only when the sender changes (or after a
// pause), so a burst of messages reads as one block; that needs only the message before it. Redrawn on a reset,
// since an avatar or who's watching may have changed, without touching the body.
function dressRow(li, m, prev) {
  li.className = 'msg' + (m.mine ? ' mine' : '') + (bigEmoji(m.text) ? ' big' : '') + (li.querySelector('.yt, .ytFrame') ? ' video' : '') + (m.image ? ' image' : '');
  li.querySelector('.who')?.remove();
  if (!prev || prev.name !== m.name || prev.mine !== m.mine || m.at - prev.at > 5 * 60e3) {
    const who = document.createElement('div');
    who.className = 'who';
    who.innerHTML = m.avatar ? avatarSvg(m.avatar, 18) : '';
    who.append(`${m.watching ? '👀 ' : ''}${m.mine ? 'You' : m.name} · ${timeOf(m.at)}`);
    li.prepend(who);
  }
}

// ---- Images ----

const IMAGE_H = 240; // px, the tallest an image shows in the chat

// An image under the message, in a box sized from the width and height the server read from the file, so nothing
// moves while it loads. In a public room someone else's image starts blurred until you choose to see it; the blur is
// a courtesy only, since everyone in the room can fetch the image anyway.
function imageCard(m) {
  if (m.image.gone) {
    const gone = document.createElement('div');
    gone.className = 'chatImgGone';
    gone.textContent = '🖼️ Image no longer available';
    return gone;
  }
  const { w, h } = m.image;
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'chatImg';
  card.style.aspectRatio = `${w} / ${h}`;
  card.style.width = `min(100%, ${w}px, ${Math.round((IMAGE_H * w) / h)}px)`;
  const img = document.createElement('img');
  img.alt = `Image from ${m.mine ? 'you' : m.name}`;
  img.loading = 'lazy';
  img.decoding = 'async';
  img.src = `/chat-image?${new URLSearchParams({ code: session.code, token: session.token, id: m.id })}`;
  card.appendChild(img);
  const veiled = roomPublic && !m.mine && !revealed.has(`${code}:${m.id}`);
  if (veiled) {
    card.classList.add('veiled');
    const show = document.createElement('span');
    show.className = 'chatImgShow';
    show.textContent = '👀 Show image';
    card.appendChild(show);
  }
  card.title = veiled ? 'Shared in a public room: click to show it' : 'Click to see it full size';
  card.onclick = () => {
    if (card.classList.contains('veiled')) {
      revealed.add(`${code}:${m.id}`);
      card.classList.remove('veiled');
      card.querySelector('.chatImgShow')?.remove();
      card.title = 'Click to see it full size';
      return;
    }
    $('imageViewImg').src = img.src;
    $('imageViewImg').alt = img.alt;
    $('imageView').showModal();
  };
  return card;
}

// Anything picked, pasted or dropped. GIFs go as they are, so they keep moving; other images that are big get
// scaled down here first, which keeps uploads small on a phone. The server checks everything again.
const TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_SIDE = 1280;

const toBlob = (canvas, type) => new Promise((resolve) => canvas.toBlob(resolve, type, 0.85));

async function prepareImage(file) {
  if (!TYPES.includes(file.type)) throw new Error('Only PNG, JPEG, GIF or WebP images');
  if (file.type === 'image/gif') {
    if (file.size > MAX_BYTES) throw new Error('GIFs up to 4 MB, please');
    return file;
  }
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error("That image couldn't be read"); });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size <= 1024 * 1024) { bitmap.close(); return file; }
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  let blob = await toBlob(canvas, 'image/webp');
  if (!blob || blob.type !== 'image/webp') blob = await toBlob(canvas, 'image/jpeg'); // a browser without WebP
  if (!blob) throw new Error("That image couldn't be read");
  if (blob.size > MAX_BYTES) throw new Error('Images up to 4 MB, please');
  return blob;
}

let sending = false;
async function sendImage(file) {
  if (sending) return;
  sending = true;
  $('chatErr').textContent = 'Sending image…';
  try {
    const blob = await prepareImage(file);
    const res = await fetch(`/api/image?${new URLSearchParams({ code: session.code, token: session.token })}`, {
      method: 'POST', headers: { 'Content-Type': blob.type }, body: blob,
    });
    const r = await res.json().catch(() => ({ ok: false, error: 'Sending the image failed' }));
    if (!r.ok) throw new Error(r.error);
    $('chatErr').textContent = '';
  } catch (e) {
    $('chatErr').textContent = e.message;
  } finally {
    sending = false;
  }
}

const firstImage = (files) => [...(files || [])].find((f) => f.type.startsWith('image/'));

function initImages() {
  $('imageBtn').onclick = () => $('imageFile').click();
  $('imageFile').onchange = () => {
    const file = $('imageFile').files[0];
    $('imageFile').value = '';
    if (file) sendImage(file);
  };
  $('chatInput').addEventListener('paste', (e) => {
    const file = firstImage(e.clipboardData?.files);
    if (!file) return; // plain text pastes as usual
    e.preventDefault();
    sendImage(file);
  });
  const panel = $('chat');
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  panel.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    panel.classList.add('dropping');
  });
  panel.addEventListener('dragleave', (e) => { if (!panel.contains(e.relatedTarget)) panel.classList.remove('dropping'); });
  panel.addEventListener('drop', (e) => {
    panel.classList.remove('dropping');
    if (!hasFiles(e)) return;
    e.preventDefault();
    const file = firstImage(e.dataTransfer.files);
    if (file) sendImage(file);
    else $('chatErr').textContent = 'Only PNG, JPEG, GIF or WebP images';
  });
  // The full-size view closes on Escape (the browser does that) or a click anywhere.
  $('imageView').onclick = () => $('imageView').close();
  $('imageView').onclose = () => $('imageViewImg').removeAttribute('src');
}

const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

// A YouTube link shows as a small card under the message. Nothing is loaded from YouTube until someone presses it;
// then the player takes the card's place, in this browser only.
function videoCard(video) {
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'yt';
  card.title = 'Play the video here (loads it from YouTube)';
  card.innerHTML = '<span class="ytPlay" aria-hidden="true">▶</span><span class="ytLabel">YouTube video</span>';
  if (video.start) card.querySelector('.ytLabel').append(` · from ${clock(video.start)}`);
  card.onclick = () => {
    const frame = document.createElement('div');
    frame.className = 'ytFrame';
    const iframe = document.createElement('iframe');
    iframe.src = window.ChatLinks.youtubeEmbedUrl(video);
    iframe.title = 'YouTube video';
    iframe.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    iframe.allowFullscreen = true;
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.appendChild(iframe);
    card.replaceWith(frame);
    frame.scrollIntoView({ block: 'nearest' });
  };
  return card;
}

function emptyRow() {
  const li = document.createElement('li');
  li.className = 'chatEmpty';
  li.textContent = 'No messages yet. Say hi! 😺';
  return li;
}

function updateBadge() {
  const unread = isOpen() ? 0 : messages.filter((m) => m.id > seenId && !m.mine).length;
  const badge = $('chatBadge');
  badge.textContent = unread > 9 ? '9+' : unread;
  badge.classList.toggle('hidden', !unread);
  $('chatTab').classList.toggle('unread', unread > 0);
}

function markSeen() {
  if (!isOpen() || !messages.length) return;
  seenId = Math.max(seenId, messages.at(-1).id);
  store.set('chatSeen:' + code, seenId);
}

// A chat event from the server (see sendChat in server.js): the whole history (reset), drawn afresh, or new
// messages, added at the end without touching the rows already there. A message we already have is skipped, so an
// event that overlaps the history does no harm. Kept for as long as the page stays in the room.
export function receiveChat({ code: room, public: isPublic, reset, messages: incoming }) {
  roomPublic = !!isPublic;
  if (room !== code) { // a different room: its message ids start again from 1
    code = room;
    messages = [];
    $('chatList').replaceChildren();
    seenId = Number(store.get('chatSeen:' + code) || 0);
    reset = true;
  }
  const list = $('chatList');
  const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  if (reset) {
    // Keep the rows we already have (and any video playing in them), drop the ones no longer in the history, add
    // the new ones, and redraw every name line, since avatars or who's watching may have changed.
    const rows = new Map([...list.querySelectorAll('li.msg')].map((li) => [Number(li.dataset.id), li]));
    const ids = new Set(incoming.map((m) => m.id));
    for (const [id, li] of rows) if (!ids.has(id)) li.remove();
    list.querySelector('.chatEmpty')?.remove();
    incoming.forEach((m, i) => {
      let li = rows.get(m.id);
      if (!li) list.appendChild(li = messageRow(m));
      dressRow(li, m, incoming[i - 1]);
    });
    messages = incoming;
    if (!messages.length) list.replaceChildren(emptyRow());
  } else {
    const fresh = incoming.filter((m) => m.id > (messages.at(-1)?.id || 0));
    if (!fresh.length) return;
    list.querySelector('.chatEmpty')?.remove();
    for (const m of fresh) {
      const li = messageRow(m);
      dressRow(li, m, messages.at(-1));
      list.appendChild(li);
      messages.push(m);
    }
  }
  // Stay at the bottom for new messages, unless you scrolled up to read older ones.
  if (nearBottom || messages.at(-1)?.mine) list.scrollTop = list.scrollHeight;
  markSeen();
  updateBadge();
}

function setOpen(open) {
  document.body.classList.toggle('chatOpen', open);
  if (!isPhone()) store.set('chatOpen', open ? '1' : '0');
  $('chatTab').setAttribute('aria-expanded', open);
  if (open) {
    markSeen();
    const list = $('chatList');
    list.scrollTop = list.scrollHeight;
    // On a phone the panel covers the game, so don't pop the keyboard up uninvited.
    if (!isPhone()) $('chatInput').focus({ preventScroll: true });
  } else {
    showPicker(false);
  }
  updateBadge();
  window.dispatchEvent(new Event('resize')); // the game area changed width: refit the rack
}

// ---- Sending ----

async function send() {
  const input = $('chatInput');
  const text = input.value.trim();
  if (!text) return;
  const n = [...segmenter.segment(text)].length;
  if (n > MAX_CHARS) return ($('chatErr').textContent = `That's ${n} characters, the limit is ${MAX_CHARS}`);
  $('chatErr').textContent = '';
  try {
    await api('chat', { text });
    input.value = '';
    showPicker(false);
  } catch (e) {
    $('chatErr').textContent = e.message;
  }
  input.focus();
}

// ---- Emoji picker ----

const recent = () => (store.get('recentEmoji') || '').split(' ').filter(Boolean);

function addRecent(emoji) {
  store.set('recentEmoji', [emoji, ...recent().filter((e) => e !== emoji)].slice(0, RECENT_MAX).join(' '));
}

// Put the emoji where the cursor is (or over the selected text), and keep typing from after it.
function insertEmoji(emoji) {
  const input = $('chatInput');
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? input.value.length;
  const next = input.value.slice(0, start) + emoji + input.value.slice(end);
  if (next.length > input.maxLength) return;
  input.value = next;
  const at = start + emoji.length;
  input.setSelectionRange(at, at);
  input.focus();
  addRecent(emoji);
}

let tab = '🐱';
function drawPicker() {
  const tabs = $('emojiTabs');
  tabs.innerHTML = '';
  const groups = recent().length ? { '🕘': recent(), ...EMOJI } : EMOJI;
  if (!groups[tab]) tab = '🐱';
  for (const key of Object.keys(groups)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = key;
    b.title = { '🕘': 'Recently used', '🐱': 'Cats', '😀': 'Faces', '👍': 'Hands', '🎉': 'Fun' }[key];
    b.className = key === tab ? 'on' : '';
    b.onclick = () => { tab = key; drawPicker(); };
    tabs.appendChild(b);
  }
  const grid = $('emojiGrid');
  grid.innerHTML = '';
  for (const e of groups[tab]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = e;
    b.onclick = () => insertEmoji(e);
    grid.appendChild(b);
  }
}

function showPicker(show) {
  if (show) drawPicker();
  $('emojiPicker').classList.toggle('hidden', !show);
  $('emojiBtn').setAttribute('aria-expanded', show);
}

// ---- Resizing: drag the panel's left edge, or focus it and use the arrow keys. Double-click resets. ----

const DEFAULT_W = 320;
const MIN_W = 240;
// Side by side (wide screens) it always leaves room for the game; sliding over the game (narrow screens) it may
// fill most of the screen.
const maxW = () => Math.max(MIN_W, window.innerWidth > 900 ? Math.min(720, window.innerWidth - 560) : window.innerWidth - 32);

let refit = 0;
function setWidth(w, save = true) {
  w = Math.round(Math.min(maxW(), Math.max(MIN_W, w)));
  document.documentElement.style.setProperty('--chat-w', `${w}px`);
  $('chatResize').setAttribute('aria-valuenow', w);
  if (save) store.set('chatWidth', w);
  // The game area changed width: refit the rack, at most once per frame while dragging.
  cancelAnimationFrame(refit);
  refit = requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
}

function initResize() {
  const handle = $('chatResize');
  handle.setAttribute('aria-valuemin', MIN_W);
  handle.onpointerdown = (e) => {
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    document.body.classList.add('chatResizing');
    handle.onpointermove = (m) => setWidth(window.innerWidth - m.clientX, false);
    const stop = () => {
      handle.onpointermove = handle.onpointerup = handle.onpointercancel = null;
      document.body.classList.remove('chatResizing');
      store.set('chatWidth', parseInt(getComputedStyle(document.documentElement).getPropertyValue('--chat-w')));
    };
    handle.onpointerup = handle.onpointercancel = stop;
  };
  handle.ondblclick = () => setWidth(DEFAULT_W);
  handle.onkeydown = (e) => {
    const now = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--chat-w'));
    const step = e.shiftKey ? 80 : 20;
    const next = { ArrowLeft: now + step, ArrowRight: now - step, Home: maxW(), End: MIN_W }[e.key];
    if (next == null) return;
    e.preventDefault();
    setWidth(next);
  };
  // A saved width may not fit after the window shrinks; squeeze it, but keep the saved choice for later.
  // Only for real window size changes: setWidth itself sends a 'resize' (for the rack), which must not undo a drag.
  let windowW = window.innerWidth;
  window.addEventListener('resize', () => {
    if (window.innerWidth === windowW) return;
    windowW = window.innerWidth;
    handle.setAttribute('aria-valuemax', maxW());
    const saved = Number(store.get('chatWidth')) || DEFAULT_W;
    const now = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--chat-w'));
    const fit = Math.min(maxW(), Math.max(MIN_W, saved));
    if (fit !== now) setWidth(fit, false);
  });
  handle.setAttribute('aria-valuemax', maxW());
  setWidth(Number(store.get('chatWidth')) || DEFAULT_W, false);
}

export function initChat() {
  initResize();
  initImages();
  $('chatTab').onclick = () => setOpen(true);
  $('chatClose').onclick = () => setOpen(false);
  $('chatForm').onsubmit = (e) => { e.preventDefault(); send(); };
  $('emojiBtn').onclick = () => showPicker($('emojiPicker').classList.contains('hidden'));
  $('chatInput').onkeydown = (e) => {
    if (e.key === 'Escape') { // Escape closes the picker first, then leaves the box
      e.stopPropagation();
      if (!$('emojiPicker').classList.contains('hidden')) showPicker(false);
      else $('chatInput').blur();
    }
  };
  // Clicking anywhere else closes the picker.
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('#emojiPicker, #emojiBtn')) showPicker(false);
  });
  // Open on wide screens unless you closed it last time; always closed on phones, where it would cover the game.
  setOpen(!isPhone() && store.get('chatOpen') !== '0');
}
