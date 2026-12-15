const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Exercise theme selection without loading artwork or starting the snow animation.
const source = ['fireworks.js', 'theme.js']
  .map(file => fs.readFileSync(path.join(__dirname, '../public/js', file), 'utf8')).join('\n')
  .replace(/^import .*$/gm, '').replace(/^export /gm, '');

function openPage(theme) {
  const elements = { themePick: { addEventListener() {} }, logo: { before(button) { this.button = button; } } };
  elements.game = { querySelector: () => ({ append() {} }) };
  elements.logBox = { before(button) { this.button = button; } };
  const saved = { theme };
  const document = {
    documentElement: { dataset: {} },
    createElement: () => ({ children: [], append(child) { this.children.push(child); }, setAttribute() {} }),
    addEventListener() {},
  };
  vm.runInNewContext(source + '\ninitTheme();', {
    document, $: id => elements[id],
    artReady: { then() {} },
    store: { get: key => saved[key], set: (key, value) => { saved[key] = value; } },
  });
  return { saved, picker: elements.themePick, dataset: document.documentElement.dataset,
    gold: elements.logo.button, fireworks: elements.logBox.button };
}

test('the theme picker saves and restores seasonal choices without URL state', () => {
  const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  const { picker, saved, dataset } = openPage('dark');
  assert.equal(picker.value, 'dark');
  for (const theme of ['newyear', 'christmas', 'halloween']) {
    assert.ok(html.includes(`<option value="${theme}">`));
    picker.onchange({ target: { value: theme } });
    assert.equal(saved.theme, theme);
    assert.equal(dataset.theme, theme);
    assert.equal(openPage(saved.theme).picker.value, theme);
  }
  picker.onchange({ target: { value: 'normal' } });
  assert.equal(dataset.theme, undefined);
  assert.equal(openPage('unknown').picker.value, 'normal');
});

test('the three firework triggers are named buttons', () => {
  const { fireworks, gold } = openPage('newyear');
  assert.deepEqual(fireworks.children.map(b => b.className), ['spiral', 'willow']);
  assert.equal(gold.className, 'gold');
  assert.ok([gold, ...fireworks.children].every(b => b.type === 'button' && b.title));
});

test('the firework finale needs three activations in 1.6 seconds and resets after firing', () => {
  const trigger = vm.runInNewContext(source + '\nfinaleTrigger();');
  assert.deepEqual([0, 800, 1600, 1601].map(trigger), [false, false, true, false]);
  assert.deepEqual([3000, 3202, 3300, 3400].map(trigger), [false, false, false, true]);
});

test('each New Year trigger has its own spark pattern, including without motion', () => {
  const pattern = vm.runInNewContext(source + '\npoints;');
  const spiral = pattern('spiral');
  assert.equal(spiral.length, 48);
  assert.ok(Math.hypot(...spiral[0]) < Math.hypot(...spiral[11]));
  const willow = pattern('willow');
  assert.ok(willow[0][1] < willow[14][1]);
  assert.ok(willow[29][1] < willow[15][1]);
  assert.equal(pattern('gold').length, 32);
});

test('fireworks span 92% of the available sky even on short and wide screens', () => {
  const area = vm.runInNewContext(source + '\ndisplayArea;');
  for (const [width, height] of [[375, 780], [950, 800], [1920, 640]]) {
    for (const [shape, radius] of [['spiral', 89], ['willow', 90], ['gold', 100]]) {
      const { x, y, scale, vertical } = area({ width, height }, shape);
      assert.equal(x, width / 2);
      assert.ok(Math.abs(2 * radius * scale / width - .92) < .001);
      assert.ok(y >= vertical * (shape === 'willow' ? 70 : 100));
      assert.ok(y + vertical * (shape === 'willow' ? 45 : 100) <= height);
    }
  }
});
