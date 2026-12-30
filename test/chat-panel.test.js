const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Load the browser module with its real DOM helper, without changing the server's CommonJS setup.
const dataModule = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const read = (name) => fs.readFileSync(path.join(__dirname, '../public/js', name), 'utf8');
const moduleUrl = dataModule(read('chat.js')
  .replace("'./dom.js'", JSON.stringify(dataModule(read('dom.js'))))
  .replace("'./api.js'", JSON.stringify(dataModule('export const api = () => {}; export const session = {};')))
  .replace("'./art.js'", JSON.stringify(dataModule("export const avatarSvg = () => '';"))));

function fakeElement() {
  const classes = new Set();
  return {
    style: { setProperty() {} }, dataset: {},
    classList: {
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name),
      contains: (name) => classes.has(name),
      toggle: (name, on = !classes.has(name)) => { classes[on ? 'add' : 'delete'](name); return on; },
    },
    addEventListener() {}, setAttribute() {}, focus() {}, querySelector: () => fakeElement(),
  };
}

test('chat always starts closed on phones, and remembers your choice on wide screens', async (t) => {
  const { initChat } = await import(moduleUrl);
  const names = ['document', 'window', 'localStorage', 'matchMedia', 'getComputedStyle', 'innerWidth', 'cancelAnimationFrame', 'requestAnimationFrame'];
  const originals = names.map((name) => [name, Object.getOwnPropertyDescriptor(global, name)]);
  t.after(() => originals.forEach(([name, was]) => (was ? Object.defineProperty(global, name, was) : delete global[name])));
  const set = (name, value) => Object.defineProperty(global, name, { value, configurable: true, writable: true });

  const saved = new Map();
  set('localStorage', { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v) });
  set('getComputedStyle', () => ({ getPropertyValue: () => '320' }));
  set('cancelAnimationFrame', () => {});
  set('requestAnimationFrame', () => 0);

  // Loads the page at this width and returns its chat panel.
  const load = (width) => {
    const elements = {};
    const body = fakeElement();
    set('innerWidth', width);
    set('matchMedia', () => ({ matches: width <= 900, addEventListener() {} }));
    set('window', { innerWidth: width, addEventListener() {}, dispatchEvent() {} });
    set('document', { body, documentElement: fakeElement(), addEventListener() {}, createElement: fakeElement,
      getElementById: (id) => (elements[id] ||= fakeElement()) });
    initChat();
    return { isOpen: () => body.classList.contains('chatOpen'),
      open: () => elements.chatTab.onclick(), close: () => elements.chatClose.onclick() };
  };

  assert.equal(load(390).isOpen(), false, 'first visit on a phone');
  assert.equal(load(1440).isOpen(), true, 'first visit on a wide screen');
  assert.equal(load(390).isOpen(), false, 'left open on a wide screen, then a phone width');

  const phone = load(390);
  phone.open();
  assert.equal(phone.isOpen(), true, 'it can still be opened on a phone');
  assert.equal(load(390).isOpen(), false, 'left open on a phone, then reloaded');

  load(1440).close();
  assert.equal(load(1440).isOpen(), false, 'closed on a wide screen, then reloaded');
  load(390).open();
  assert.equal(load(1440).isOpen(), false, 'a phone width leaves the wide-screen choice alone');
  load(1440).open();
  assert.equal(load(1440).isOpen(), true, 'opened on a wide screen, then reloaded');
});
