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

const Prompting = loadScript('prompting.js', 'Prompting');

test('buildTicketPrompt includes customer, transcript, and placeholder guidance', () => {
  const payload = {
    subject: 'Search export fails',
    pageUrl: 'https://app-eu1.hubspot.com/help-desk/1/view/2/board-view/ticket/3/thread/4',
    customer: { company: 'Acme AB', name: 'Ada', email: 'ada@example.com' },
    transcript: [
      { sender: 'Customer', createdAt: '2026-04-13T10:00:00Z', text: 'Export crashes after clicking run.' },
    ],
    images: [{ fileName: 'image-1.png', dataUrl: 'data:image/png;base64,abc' }],
  };

  const result = Prompting.buildTicketPrompt(payload);

  assert.equal(typeof result.instructions, 'string');
  assert.match(result.instructions, /developer-ready kanban bug ticket/i);
  assert.match(result.instructions, /\{image-1\.png\}/i);
  assert.match(result.userText, /Acme AB/);
  assert.match(result.userText, /Export crashes after clicking run/);
});

test('parseTicketDraft parses strict JSON content and rejects invalid shapes', () => {
  const parsed = Prompting.parseTicketDraft('{"title":"Bug title","descriptionHtml":"<p>Hello</p>","reproSteps":"1. Click export","troubleshooting":"Checked logs","customerSummary":"Acme"}');

  assert.equal(parsed.title, 'Bug title');
  assert.equal(parsed.descriptionHtml, '<p>Hello</p>');
  assert.throws(() => {
    Prompting.parseTicketDraft('{"title":"Missing html"}');
  }, /missing required/i);
});

test('composeDescriptionHtml combines sections into final html', () => {
  const html = Prompting.composeDescriptionHtml({
    descriptionHtml: '<p>Main issue</p>',
    reproSteps: '1. Do this',
    troubleshooting: 'Looked at console',
    customerSummary: 'Acme AB',
  });

  assert.match(html, /Main issue/);
  assert.match(html, /How to reproduce/);
  assert.match(html, /Troubleshooting so far/);
  assert.match(html, /Customer context/);
});
