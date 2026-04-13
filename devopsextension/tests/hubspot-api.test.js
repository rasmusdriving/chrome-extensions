import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(import.meta.dirname, '..');

function loadScript(relativePath, globalName) {
  const context = vm.createContext({ globalThis: {}, self: {}, URL, console });
  context.globalThis = context;
  context.self = context;
  const source = fs.readFileSync(path.join(root, relativePath), 'utf8');
  vm.runInContext(source, context, { filename: relativePath });
  return context[globalName];
}

loadScript('create-ticket-helpers.js', 'CreateTicketHelpers');
const api = loadScript('hubspot-api.js', 'HubSpotApi');

test('normalizeTranscript prefers plain text and falls back to cleaned richText', () => {
  const transcript = api.normalizeTranscript([
    {
      direction: 'INCOMING',
      senderName: 'Ada',
      createdAt: '2026-04-13T10:00:00Z',
      text: '',
      richText: '<div>Hello<br>world</div>',
    },
    {
      direction: 'OUTGOING',
      senderName: 'Agent',
      createdAt: '2026-04-13T10:01:00Z',
      text: 'We are checking this now',
      richText: '',
    },
  ]);

  assert.equal(JSON.stringify(transcript), JSON.stringify([
    { sender: 'Ada', createdAt: '2026-04-13T10:00:00Z', text: 'Hello\nworld' },
    { sender: 'Agent', createdAt: '2026-04-13T10:01:00Z', text: 'We are checking this now' },
  ]));
});

test('collectImageCandidates returns stable file names for image attachments and inline images', () => {
  const images = api.collectImageCandidates([
    {
      attachments: [
        { fileName: 'screen.png', url: 'https://files.example.com/screen.png', type: 'image/png' },
      ],
      richText: '<div><img src="https://cdn.example.com/inline.png"></div>',
    },
  ]);

  assert.equal(images.length, 2);
  assert.equal(images[0].fileName, 'image-1.png');
  assert.equal(images[1].fileName, 'image-2.png');
});

test('resolveHubSpotBaseUrl derives host from page url instead of hardcoding eu host', () => {
  assert.equal(
    api.resolveHubSpotBaseUrl('https://app.hubspot.com/help-desk/1/view/2/board-view/ticket/3/thread/4'),
    'https://app.hubspot.com'
  );
  assert.equal(
    api.resolveHubSpotBaseUrl('https://app-eu1.hubspot.com/help-desk/1/view/2/board-view/ticket/3/thread/4'),
    'https://app-eu1.hubspot.com'
  );
});

test('prepareImagePayloads fails fast when an image cannot be fetched', async () => {
  await assert.rejects(
    () =>
      api.prepareImagePayloads(
        [{ fileName: 'image-1.png', sourceUrl: 'https://files.example.com/1.png', mimeType: 'image/png' }],
        async () => {
          throw new Error('download failed');
        }
      ),
    /download failed/
  );
});
