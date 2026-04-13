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
    URL,
  });
  context.globalThis = context;
  context.self = context;
  const source = fs.readFileSync(path.join(root, relativePath), 'utf8');
  vm.runInContext(source, context, { filename: relativePath });
  return context[globalName];
}

const { extractHelpDeskContextFromUrl } = loadScript('hubspot-dom.js', 'HubSpotDom');
const { replaceImagePlaceholders, resolveCustomerValue, stripHtmlToText } = loadScript(
  'create-ticket-helpers.js',
  'CreateTicketHelpers'
);

test('extractHelpDeskContextFromUrl parses HubSpot ticket and thread ids from help desk URL', () => {
  const context = extractHelpDeskContextFromUrl(
    'https://app-eu1.hubspot.com/help-desk/8416921/view/103219979/board-view/ticket/123456/thread/7890'
  );

  assert.equal(JSON.stringify(context), JSON.stringify({
    portalId: '8416921',
    viewId: '103219979',
    ticketId: '123456',
    threadId: '7890',
    pageUrl:
      'https://app-eu1.hubspot.com/help-desk/8416921/view/103219979/board-view/ticket/123456/thread/7890',
  }));
});

test('extractHelpDeskContextFromUrl returns null for non-ticket URLs', () => {
  assert.equal(
    extractHelpDeskContextFromUrl('https://app-eu1.hubspot.com/help-desk/8416921/view/103219979'),
    null
  );
});

test('stripHtmlToText keeps readable content and removes tags', () => {
  const text = stripHtmlToText(
    '<div>Hello&nbsp;<strong>world</strong><br>Second line<img src="x.png" alt="ignored"></div>'
  );

  assert.equal(text, 'Hello world\nSecond line');
});

test('replaceImagePlaceholders swaps placeholders for uploaded image urls', () => {
  const html = '<p>First</p><p>{image-1.png}</p><p>{image-2.png}</p>';
  const result = replaceImagePlaceholders(html, {
    'image-1.png': 'https://example.com/1.png',
    'image-2.png': 'https://example.com/2.png',
  });

  assert.equal(
    result,
    '<p>First</p><p><img src="https://example.com/1.png" alt="image-1.png"></p><p><img src="https://example.com/2.png" alt="image-2.png"></p>'
  );
});

test('resolveCustomerValue falls back from company to name to email', () => {
  assert.equal(
    resolveCustomerValue({ company: 'Acme AB', name: 'Ada Lovelace', email: 'ada@example.com' }),
    'Acme AB'
  );
  assert.equal(
    resolveCustomerValue({ company: '', name: 'Ada Lovelace', email: 'ada@example.com' }),
    'Ada Lovelace'
  );
  assert.equal(
    resolveCustomerValue({ company: null, name: ' ', email: 'ada@example.com' }),
    'ada@example.com'
  );
  assert.equal(resolveCustomerValue({ company: '', name: '', email: '' }), null);
});
