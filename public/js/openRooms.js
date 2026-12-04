// The lobby's public rooms, from GET /api/rooms: rooms waiting for players (join, or watch if every seat is taken)
// and games in progress (watch). Refreshed every few seconds while the lobby is on screen. Names come from other
// people, so they only ever go in as text.
import { $ } from './dom.js';
import { artReady, avatarSvg } from './art.js';
import { joinRoom } from './lobby.js';
import { duration } from './roomRules.js';

const REFRESH = 5000;
let drawn = null; // what's on screen, so an unchanged list isn't rebuilt (and a button isn't swapped mid-click)

const lobbyShown = () => !$('lobby').classList.contains('hidden') && document.visibilityState === 'visible';

function row(room) {
  const li = document.createElement('li');
  li.className = 'openRoom';
  const avs = document.createElement('span');
  avs.className = 'avs';
  avs.innerHTML = room.players.slice(0, 4).map((p) => avatarSvg(p.avatar, 26)).join('');

  const what = document.createElement('span');
  what.className = 'what';
  const title = document.createElement('b');
  title.textContent = room.host ? `${room.host}'s room` : `Room ${room.code}`;
  const details = document.createElement('small');
  const parts = room.started
    ? [room.players.map((p) => `${p.name} ${p.count}`).join(' · ')]
    : [`${room.players.length}/4 seated`];
  if (room.watching) parts.push(`👀 ${room.watching}`);
  if (room.turnLimit) parts.push(`⏰ ${duration(room.turnLimit)}`);
  details.textContent = parts.join(' · ');
  if (room.started) details.title = 'Cats left in each player\'s paws';
  what.append(title, details);

  const full = room.players.length >= 4;
  const btn = document.createElement('button');
  btn.className = 'small' + (room.started || full ? '' : ' primary');
  btn.textContent = room.started || full ? '👀 Watch' : 'Join';
  btn.onclick = () => {
    btn.disabled = true;
    joinRoom(room.code).catch(() => { btn.disabled = false; load(); });
  };
  li.append(avs, what, btn);
  return li;
}

function render(rooms) {
  const key = JSON.stringify(rooms);
  if (key === drawn) return;
  drawn = key;
  const waiting = rooms.filter((r) => !r.started);
  const playing = rooms.filter((r) => r.started);
  $('waitingRooms').replaceChildren(...waiting.map(row));
  $('playingRooms').replaceChildren(...playing.map(row));
  $('waitingHead').hidden = !waiting.length;
  $('playingHead').hidden = !playing.length;
  $('openRoomsMsg').textContent = rooms.length ? '' : 'No public rooms right now. Create one and switch it to public!';
}

// Fetch and show the list. A failure leaves a short note instead.
export async function loadOpenRooms() {
  try {
    const res = await fetch('/api/rooms', { cache: 'no-store' });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error);
    await artReady; // the avatars are drawn from the artwork
    render(data.rooms);
  } catch (e) {
    drawn = null;
    $('openRoomsMsg').textContent = "Couldn't load the public rooms.";
  }
}

export function initOpenRooms() {
  loadOpenRooms();
  setInterval(() => { if (lobbyShown()) loadOpenRooms(); }, REFRESH);
  document.addEventListener('visibilitychange', () => { if (lobbyShown()) loadOpenRooms(); });
}
