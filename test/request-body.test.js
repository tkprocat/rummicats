// Reading request bodies: characters split between network chunks, and bodies that are too big. Run with: node --test
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { rooms, server } = require('../src/server.js');

let port;
test.before(() => new Promise((r) => server.listen(0, () => { port = server.address().port; r(); })));
test.after(() => new Promise((r) => { server.close(r); server.closeAllConnections(); }));

// POST these chunks one at a time, so each arrives on its own.
const post = (path, chunks) => new Promise((resolve, reject) => {
  const req = http.request({ port, path, method: 'POST', agent: false }, (res) => {
    let text = '';
    res.on('data', (c) => { text += c; });
    res.on('end', () => resolve({ status: res.statusCode, ...JSON.parse(text) }));
  });
  req.setTimeout(5000, () => req.destroy(new Error('no answer')));
  req.on('error', reject);
  req.setNoDelay(true);
  (async () => {
    for (const c of chunks) { req.write(c); await new Promise((r) => setTimeout(r, 30)); }
    req.end();
  })();
});

test('a character split between two chunks arrives whole', async () => {
  const name = 'Zoë 😺';
  const body = Buffer.from(JSON.stringify({ name }));
  for (const char of ['ë', '😺']) {
    const at = body.indexOf(char) + 1; // in the middle of its bytes
    const r = await post('/api/create', [body.subarray(0, at), body.subarray(at)]);
    assert.strictEqual(r.status, 200);
    assert.strictEqual(rooms.get(r.code).players[0].name, name);
    rooms.delete(r.code);
  }
});

test('a JSON body that is too big gets an answer, and so does bad JSON', async () => {
  const before = rooms.size;
  assert.deepStrictEqual(await post('/api/create', [Buffer.alloc(60000, 32), Buffer.alloc(60000, 32), '{}']),
    { status: 413, ok: false, error: 'Request too large' });
  assert.deepStrictEqual(await post('/api/create', ['{']), { status: 400, ok: false, error: 'Bad JSON' });
  assert.strictEqual(rooms.size, before);
});
