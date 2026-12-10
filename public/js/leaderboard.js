// The lobby's leaderboard: this week's, this month's or all-time standings from GET /api/leaderboard?period=…,
// picked with the Week · Month · All time switch and remembered in this browser. Your own row (by the name you
// typed) is shown in bold. Each board's #1 gets a small crown in that board's metal (bronze for the week, silver for
// the month, gold for all time): the crown their cat wears in games.
// Names are put in as text, never HTML.
import { $, store } from './dom.js';

const nameKey = (name) => String(name || '').trim().toLowerCase();
const PERIODS = ['week', 'month', 'all'];
const EMPTY = {
  week: 'No games yet this week. Finish one with a friend to get on the board!',
  month: 'No games yet this month. Finish one with a friend to get on the board!',
  all: 'No games yet. Finish one with a friend to get on the board!',
};

const CROWN_OF = { week: 'bronze', month: 'silver', all: 'gold' };

// The crown from the avatar artwork as a small icon, in a metal from Avatar.CROWNS (fixed values, never user input).
function crownIcon(metal) {
  const { hex, edge, label, why } = window.Avatar.CROWNS[metal];
  const span = document.createElement('span');
  span.className = 'crown';
  span.title = `Wears the ${label.toLowerCase()} while ${why.replace(' on the leaderboard', '')}`;
  span.innerHTML = `<svg viewBox="23 7 18 13" width="16" height="12" aria-hidden="true"><polygon points="24,19 25,10 28.5,14 32,8 35.5,14 39,10 40,19" fill="${hex}" stroke="${edge}" stroke-width=".9" stroke-linejoin="round"/><circle cx="32" cy="15" r="1.2" fill="#ffffffcc"/></svg>`;
  return span;
}

let period = PERIODS.includes(store.get('lbPeriod')) ? store.get('lbPeriod') : 'week';
let asked = 0; // only the latest request is shown, if the switch is flipped quickly

function render({ players, since }) {
  const body = $('leaderboard').tBodies[0];
  const me = nameKey(store.get('name'));
  body.replaceChildren(...players.map((p, i) => {
    const tr = document.createElement('tr');
    if (me && nameKey(p.name) === me) tr.className = 'me';
    for (const [text, cls] of [[i + 1, 'num'], [p.name, 'who'], [p.games, 'num'], [p.wins, 'num'], [p.total, 'num'], [p.average.toFixed(1), 'num']]) {
      const td = document.createElement('td');
      td.className = cls;
      td.textContent = text;
      if (cls === 'who') {
        td.title = p.name;
        if (i === 0) td.prepend(crownIcon(CROWN_OF[period]));
      }
      tr.append(td);
    }
    return tr;
  }));
  $('leaderboardSince').textContent = since
    ? `Since ${new Date(since).toLocaleDateString([], { weekday: period === 'week' ? 'long' : undefined, day: 'numeric', month: 'long' })}`
    : 'All games ever played';
  $('leaderboardMsg').textContent = players.length ? '' : EMPTY[period];
}

// Fetch and show the standings for the chosen period. Called when the lobby appears and when the period changes;
// the table already shown stays until the new one arrives, so the card doesn't jump. A failure leaves a short note.
export async function loadLeaderboard() {
  const mine = ++asked;
  const want = period;
  try {
    const res = await fetch(`/api/leaderboard?period=${want}`, { cache: 'no-store' });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error);
    if (mine === asked) render(data);
  } catch (e) {
    if (mine === asked) $('leaderboardMsg').textContent = "Couldn't load the leaderboard.";
  }
}

for (const input of document.querySelectorAll('input[name="lbPeriod"]')) {
  input.checked = input.value === period;
  input.onchange = () => {
    period = input.value;
    store.set('lbPeriod', period);
    loadLeaderboard();
  };
}
