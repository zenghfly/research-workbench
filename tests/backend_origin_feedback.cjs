const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '../src/legacy/scripts/0236-wb-data-validation-backend-client.js'), 'utf8');
const cases = [
  ['file:///example.html', '当前为离线模式', false, false],
  ['http://lab.example.test/', '当前为离线模式', false, false],
  ['http://127.0.0.1:8765/', '尚未连接本机服务', true, false],
  ['https://workbench.example.test/', '尚未连接服务器', false, true],
];

for (const [url, expected, localAuth, serverAuth] of cases) {
  test('connection status and controls agree at ' + url, () => {
    const fields = new Map();
    const panel = {querySelector(selector) {
      if (!fields.has(selector)) fields.set(selector, {dataset:{}, addEventListener() {}});
      return fields.get(selector);
    }};
    const document = {getElementById:() => panel, querySelectorAll:() => []};
    vm.runInNewContext(source, {window:{WorkbenchDataFiles:{}}, document, location:new URL(url)});
    const field = name => fields.get('#be-' + name);
    assert(field('status').textContent.startsWith(expected));
    assert.equal(field('local-auth').hidden, !localAuth);
    assert.equal(field('server-auth').hidden, !serverAuth);
    assert.equal(field('connect').disabled, !localAuth && !serverAuth);
    assert.equal(field('service-controls').hidden, true);
  });
}
