const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Load the browser module with its real DOM helper, without changing the server's CommonJS setup.
const dataModule = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const helper = dataModule(fs.readFileSync(path.join(__dirname, '../public/js/dom.js'), 'utf8'));
const moduleUrl = dataModule(fs.readFileSync(path.join(__dirname, '../public/js/notify.js'), 'utf8')
  .replace("'./dom.js'", JSON.stringify(helper)));

// Replace a global for the test (Node 21+ defines navigator as a getter, so assign by defineProperty).
function stub(t, name, value) {
  const had = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  t.after(() => (had ? Object.defineProperty(globalThis, name, had) : delete globalThis[name]));
}

test('your-turn notifications: once per turn per room, re-alerting, closed when the turn ends', async (t) => {
  const page = []; // notifications made by the page
  const fromWorker = []; // notifications shown through the service worker
  let pageThrows = false;
  let workerFails = false;
  class FakeNotification {
    static permission = 'granted';
    static async requestPermission() { return FakeNotification.permission; }
    constructor(title, options) {
      if (pageThrows) throw new TypeError('Illegal constructor');
      Object.assign(this, { title, options, closed: false });
      page.push(this);
    }
    close() { this.closed = true; }
  }
  const reg = {
    async showNotification(title, options) {
      if (workerFails) throw new TypeError('No permission');
      fromWorker.push({ title, options, closed: false, close() { this.closed = true; } });
    },
    async getNotifications({ tag }) { return fromWorker.filter((n) => !n.closed && n.options.tag === tag); },
  };
  const btn = { textContent: '', title: '', disabled: false, onclick: null };
  const view = { focused: false };

  stub(t, 'Notification', FakeNotification);
  stub(t, 'window', { Notification: FakeNotification, isSecureContext: true, focus() {} });
  stub(t, 'navigator', { serviceWorker: { register: async () => reg } });
  stub(t, 'location', { pathname: '/' });
  stub(t, 'document', { getElementById: () => btn, hasFocus: () => view.focused, hidden: false });

  const { initNotify, notifyTurn } = await import(moduleUrl);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  initNotify();
  assert.match(btn.textContent, /off/);
  await btn.onclick();
  assert.match(btn.textContent, /on/);

  // Looking at the game: no notification, and that turn counts as handled.
  view.focused = true;
  notifyTurn({ code: 'AAAA', turnId: 1 }, true);
  view.focused = false;
  notifyTurn({ code: 'AAAA', turnId: 1 }, true);
  assert.equal(page.length, 0);

  // Tabbed away on a new turn: one notification, set to pop up again rather than silently replace the last.
  notifyTurn({ code: 'AAAA', turnId: 2 }, true);
  notifyTurn({ code: 'AAAA', turnId: 2 }, true);
  assert.equal(page.length, 1);
  assert.equal(page[0].options.renotify, true);
  assert.equal(page[0].options.tag, 'rummicats-turn');

  // The turn passes: the notification goes away.
  notifyTurn({ code: 'AAAA', turnId: 3 }, false);
  assert.equal(page[0].closed, true);

  // A different room whose turn has the same number still notifies.
  notifyTurn({ code: 'BBBB', turnId: 2 }, true);
  assert.equal(page.length, 2);
  notifyTurn({ code: 'BBBB', turnId: 3 }, false);

  // Browsers that refuse page notifications (Chrome on Android) go through the service worker instead.
  pageThrows = true;
  notifyTurn({ code: 'BBBB', turnId: 4 }, true);
  await settle();
  assert.equal(fromWorker.length, 1);
  assert.equal(fromWorker[0].options.data.url, '/?room=BBBB');
  notifyTurn({ code: 'BBBB', turnId: 5 }, false);
  await settle();
  assert.equal(fromWorker[0].closed, true);

  // If no notification can be shown at all, the toggle says off instead of failing silently.
  workerFails = true;
  const warn = console.warn;
  console.warn = () => {};
  t.after(() => (console.warn = warn));
  notifyTurn({ code: 'BBBB', turnId: 6 }, true);
  await settle();
  assert.match(btn.textContent, /off/);
  assert.match(btn.title, /couldn't show/);

  // Permission taken back in the browser settings: the toggle turns off on the next turn.
  workerFails = false;
  pageThrows = false;
  await btn.onclick();
  FakeNotification.permission = 'default';
  notifyTurn({ code: 'BBBB', turnId: 7 }, true);
  assert.match(btn.textContent, /off/);
  assert.equal(page.length, 2);
});
