// Artwork the page animates by class name (see public/art/README.md). Run with: node --test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', 'public', file), 'utf8');

test("Santa's sleigh is loaded with the other artwork and keeps the classes its animation uses", () => {
  const svg = read('art/sleigh.svg');
  assert.match(svg, /^<svg[^>]*viewBox="0 0 240 90"/, 'the size sleigh.js draws it at');
  assert.strictEqual((svg.match(/class="leg front"/g) || []).length, 6, 'two front legs on each of three reindeer');
  assert.strictEqual((svg.match(/class="leg back"/g) || []).length, 6, 'and two back legs');
  assert.strictEqual((svg.match(/class="nose-glow"/g) || []).length, 1, 'one red nose');
  assert.ok(!/<script|on\w+=|href=/i.test(svg), 'nothing but drawing');
  assert.match(read('js/art.js'), /'sleigh'/, 'loaded by art.js');
});
