import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(import.meta.dirname, '..');

function loadScript(relativePath, globalName) {
  const context = vm.createContext({
    globalThis: {},
    self: {},
  });
  context.globalThis = context;
  context.self = context;
  const source = fs.readFileSync(path.join(root, relativePath), 'utf8');
  vm.runInContext(source, context, { filename: relativePath });
  return context[globalName];
}

const CreateTicketState = loadScript('create-ticket-state.js', 'CreateTicketState');

test('beginJob starts a new in-flight job and blocks duplicates for same key', () => {
  const state = CreateTicketState.createStore();

  const first = state.beginJob('ticket:123');
  const second = state.beginJob('ticket:123');

  assert.equal(first.started, true);
  assert.equal(typeof first.jobId, 'string');
  assert.equal(second.started, false);
  assert.equal(second.jobId, first.jobId);
  assert.equal(state.getJob('ticket:123').status, 'running');
});

test('finishJob clears active job and records last result', () => {
  const state = CreateTicketState.createStore();
  const first = state.beginJob('ticket:123');

  state.finishJob('ticket:123', { status: 'success', workItemId: 99 });

  assert.equal(state.getActiveJob('ticket:123'), null);
  assert.equal(
    JSON.stringify(state.getLastResult('ticket:123')),
    JSON.stringify({ status: 'success', workItemId: 99, jobId: first.jobId })
  );
});
