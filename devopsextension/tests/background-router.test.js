import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(import.meta.dirname, '..');

function loadScript(relativePath, globalName) {
  const context = vm.createContext({ globalThis: {}, self: {} });
  context.globalThis = context;
  context.self = context;
  const source = fs.readFileSync(path.join(root, relativePath), 'utf8');
  vm.runInContext(source, context, { filename: relativePath });
  return context[globalName];
}

const { createMessageRouter } = loadScript('background-router.js', 'BackgroundRouter');

test('createMessageRouter routes known messages and returns async true', async () => {
  const route = createMessageRouter({
    ping: async () => ({ ok: true, pong: true }),
  });

  const response = await new Promise((resolve) => {
    const result = route({ type: 'ping' }, {}, resolve);
    assert.equal(result, true);
  });

  assert.equal(JSON.stringify(response), JSON.stringify({ ok: true, pong: true }));
});

test('createMessageRouter ignores unknown messages', () => {
  const route = createMessageRouter({});
  const result = route({ type: 'missing' }, {}, () => {});
  assert.equal(result, false);
});

test('createMessageRouter converts sync handler errors into error responses', async () => {
  const route = createMessageRouter({
    boom: () => {
      throw new Error('bad');
    },
  });

  const response = await new Promise((resolve) => {
    const result = route({ type: 'boom' }, {}, resolve);
    assert.equal(result, true);
  });

  assert.equal(JSON.stringify(response), JSON.stringify({ ok: false, error: 'bad' }));
});
