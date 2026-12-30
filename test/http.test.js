// Raw HTTP requests, including ones no browser would send. Run with: node --test
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { server } = require('../src/server.js');

let port;
test.before(() => new Promise((r) => server.listen(0, () => { port = server.address().port; r(); })));
test.after(() => new Promise((r) => { server.close(r); server.closeAllConnections(); }));

// The path goes out exactly as written, where fetch would tidy it up first. No answer within 2 seconds is a failure.
const status = (path, method = 'GET') => new Promise((resolve, reject) => {
  const req = http.request({ port, path, method, agent: false }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
  req.setTimeout(2000, () => req.destroy(new Error(`no answer to ${method} ${path}`)));
  req.on('error', reject);
  req.end();
});

test('a request target that is not a valid URL is refused, and the server keeps running', async () => {
  for (const path of ['//', '///', 'http://[', '//:80']) {
    assert.strictEqual(await status(path), 400, path);
    assert.strictEqual(await status(path, 'POST'), 400, `POST ${path}`);
  }
  assert.strictEqual(await status('/'), 200, 'still serving the page');
});
