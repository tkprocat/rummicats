// Your-turn notifications, remembered in this browser. Only sent while you're tabbed away.
import { $, store } from './dom.js';

const TAG = 'rummicats-turn';
const canNotify = 'Notification' in window && window.isSecureContext;
let notifyOn = false;
let notifiedTurn = null; // "<room code>:<turnId>" we last sent a notification for
let alertUp = false; // a notification for the current turn may still be on screen
let shown = null; // that notification, when the page made it itself
let worker = null; // service worker registration, for browsers that can't make notifications from the page

function setNotify(on, why) {
  notifyOn = on;
  store.set('notify', on ? 'on' : 'off');
  const btn = $('notifyBtn');
  btn.textContent = on ? '🔔 Your-turn alerts: on' : '🔕 Your-turn alerts: off';
  if (!canNotify) { btn.disabled = true; btn.title = 'Notifications need https or localhost'; }
  else if (why) btn.title = why;
  else if (Notification.permission === 'denied') btn.title = 'Notifications are blocked for this site in your browser settings';
}

export function initNotify() {
  if (canNotify && 'serviceWorker' in navigator) {
    worker = navigator.serviceWorker.register('/sw.js').catch((e) => { console.warn('Rummicats: no service worker', e); return null; });
  }
  setNotify(canNotify && Notification.permission === 'granted' && store.get('notify') === 'on');
  $('notifyBtn').onclick = async () => {
    if (notifyOn) return setNotify(false);
    if (Notification.permission !== 'granted') await Notification.requestPermission();
    setNotify(Notification.permission === 'granted');
  };
}

// Take down a your-turn notification once the turn is over, so it never says "your turn" when it isn't.
function closeAlert() {
  if (!alertUp) return;
  alertUp = false;
  if (shown) { shown.close(); shown = null; }
  worker?.then((reg) => reg?.getNotifications({ tag: TAG }))
    .then((list) => list?.forEach((n) => n.close()))
    .catch(() => {});
}

async function showAlert(state) {
  const title = 'Rummicats: your turn! 🐾';
  // renotify: a new turn replaces the last notification with the same tag, and should pop up again rather
  // than silently swap in (Windows keeps old ones in the Notification Center).
  const options = { body: `Room ${state.code}. The cats are waiting for you.`, tag: TAG, renotify: true,
    data: { url: `${location.pathname}?room=${state.code}` } };
  alertUp = true;
  try {
    shown = new Notification(title, options);
    shown.onclick = () => { window.focus(); closeAlert(); };
  } catch (e) {
    // Chrome on Android (and some others) only allow notifications from a service worker.
    const reg = await worker;
    if (!reg) throw e;
    await reg.showNotification(title, options);
  }
}

// Call on every state update; notifies once per turn of mine.
export function notifyTurn(state, mine) {
  if (!mine) return closeAlert();
  const key = `${state.code}:${state.turnId}`; // turn IDs restart in every room
  if (notifiedTurn === key) return;
  notifiedTurn = key;
  if (!notifyOn || (document.hasFocus() && !document.hidden)) return; // you're already looking
  if (Notification.permission !== 'granted') return setNotify(false); // permission was taken back since
  showAlert(state).catch((e) => {
    console.warn('Rummicats: could not show a notification', e);
    setNotify(false, "This browser couldn't show a notification");
  });
}
