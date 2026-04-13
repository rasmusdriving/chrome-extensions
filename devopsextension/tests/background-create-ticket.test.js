import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(import.meta.dirname, '..');

function loadCreateModule(overrides = {}) {
  const context = vm.createContext({
    globalThis: {},
    self: {},
    fetch: overrides.fetch,
    Blob,
    console,
  });
  context.globalThis = context;
  context.self = context;
  context.CreateTicketState = overrides.CreateTicketState;
  context.CreateTicketHelpers = overrides.CreateTicketHelpers;
  context.HubSpotApi = overrides.HubSpotApi;
  context.OpenAiClient = overrides.OpenAiClient;
  context.DevOpsCreateApi = overrides.DevOpsCreateApi;
  context.Prompting = overrides.Prompting;
  const source = fs.readFileSync(path.join(root, 'background-create-ticket.js'), 'utf8');
  vm.runInContext(source, context, { filename: 'background-create-ticket.js' });
  return context.BackgroundCreateTicket;
}

test('createHubSpotKanbanTicket orchestrates happy path and opens created work item', async () => {
  const calls = [];
  const module = loadCreateModule({
    fetch: async () => ({ blob: async () => new Blob(['abc']) }),
    CreateTicketState: {
      createStore: () => ({
        beginJob: () => ({ started: true, jobId: 'job-1' }),
        finishJob: () => {},
        failJob: () => {},
      }),
    },
    CreateTicketHelpers: {
      resolveCustomerValue: () => 'Acme AB',
      replaceImagePlaceholders: (html) => html.replace('{image-1.png}', 'https://attachment/1'),
    },
    HubSpotApi: {
      fetchHubSpotTicketContext: async () => ({
        subject: 'Export fails',
        pageUrl: 'https://hubspot.test/ticket/1',
        customer: { company: 'Acme AB', name: 'Ada', email: 'ada@example.com' },
        transcript: [{ sender: 'Ada', createdAt: '2026-04-13', text: 'Broken export' }],
        images: [{ fileName: 'image-1.png', dataUrl: 'data:image/png;base64,abc' }],
      }),
    },
    OpenAiClient: {
      createTicketDraft: async () => ({
        title: 'Bug title',
        descriptionHtml: '<p>{image-1.png}</p>',
        reproSteps: '1. Click',
        troubleshooting: 'Checked logs',
        customerSummary: 'Acme',
      }),
    },
    DevOpsCreateApi: {
      getWorkItemTypeFields: async () => [{ name: 'Customer', referenceName: 'Custom.Customer', allowedValues: [] }],
      resolveCustomerFieldReference: (fields) => fields[0],
      resolveAllowedCustomerValue: (value) => value,
      createBugWorkItem: async (payload) => {
        calls.push(['createBugWorkItem', payload]);
        return { id: 42, _links: { html: { href: 'https://devops/item/42' } } };
      },
      uploadAttachment: async (blob, fileName) => {
        calls.push(['uploadAttachment', fileName, blob.size]);
        return { url: 'https://attachment/1' };
      },
      patchWorkItemDescription: async (workItemId, html, attachments) => {
        calls.push(['patchWorkItemDescription', workItemId, html, attachments.length]);
        return { ok: true };
      },
      getCreatedWorkItemUrl: (workItem) => workItem._links.html.href,
    },
    Prompting: {
      composeDescriptionHtml: (draft) => draft.descriptionHtml,
    },
  });

  let openedUrl = null;
  const result = await module.createHubSpotKanbanTicket(
    { context: { portalId: '1', ticketId: '2', threadId: '3', pageUrl: 'https://hubspot.test/ticket/1' } },
    { openWorkItem: async (url) => { openedUrl = url; } }
  );

  assert.equal(result.ok, true);
  assert.equal(result.workItemId, 42);
  assert.equal(openedUrl, 'https://devops/item/42');
  assert.equal(calls[0][0], 'createBugWorkItem');
  assert.equal(calls[1][0], 'uploadAttachment');
  assert.equal(calls[2][0], 'patchWorkItemDescription');
});

test('createHubSpotKanbanTicket fails clearly when customer cannot be resolved', async () => {
  const module = loadCreateModule({
    fetch: async () => ({ blob: async () => new Blob(['abc']) }),
    CreateTicketState: {
      createStore: () => ({
        beginJob: () => ({ started: true, jobId: 'job-1' }),
        finishJob: () => {},
        failJob: () => {},
      }),
    },
    CreateTicketHelpers: {
      resolveCustomerValue: () => null,
      replaceImagePlaceholders: (html) => html,
    },
    HubSpotApi: {
      fetchHubSpotTicketContext: async () => ({
        subject: 'Export fails',
        pageUrl: 'https://hubspot.test/ticket/1',
        customer: {},
        transcript: [],
        images: [],
      }),
    },
    OpenAiClient: { createTicketDraft: async () => ({}) },
    DevOpsCreateApi: {},
    Prompting: { composeDescriptionHtml: () => '' },
  });

  const result = await module.createHubSpotKanbanTicket(
    { context: { portalId: '1', ticketId: '2', threadId: '3', pageUrl: 'https://hubspot.test/ticket/1' } },
    {}
  );

  assert.equal(result.ok, false);
  assert.match(result.error, /customer/i);
});
