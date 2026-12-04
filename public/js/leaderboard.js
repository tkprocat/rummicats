// The lobby's leaderboard: all-time standings from GET /api/leaderboard. Your own row (by the name you
// typed) is shown in bold. Names are put in as text, never HTML.
import { $, store } from './dom.js';

const nameKey = (name) => String(name || '').trim().toLowerCase();

function render(players) {
  const body = $('leaderboard').tBodies[0];
  const me = nameKey(store.get('name'));
  body.replaceChildren(...players.map((p, i) => {
    const tr = document.createElement('tr');
    if (me && nameKey(p.name) === me) tr.className = 'me';
    for (const [text, cls] of [[i + 1, 'num'], [p.name, 'who'], [p.games, 'num'], [p.wins, 'num'], [p.total, 'num'], [p.average.toFixed(1), 'num']]) {
      const td = document.createElement('td');
      td.className = cls;
      td.textContent = text;
      if (cls === 'who') td.title = p.name;
      tr.append(td);
    }
    return tr;
  }));
  $('leaderboardMsg').textContent = players.length ? '' : 'No games yet. Finish one with a friend to get on the board!';
}

// Fetch and show the standings. Called when the lobby appears; a failure leaves a short note instead.
export async function loadLeaderboard() {
  try {
    const res = await fetch('/api/leaderboard', { cache: 'no-store' });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error);
    render(data.players);
  } catch (e) {
    $('leaderboardMsg').textContent = "Couldn't load the leaderboard.";
  }
}
