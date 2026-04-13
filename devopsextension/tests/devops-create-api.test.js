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

const api = loadScript('devops-create-api.js', 'DevOpsCreateApi');

test('resolveCustomerFieldReference finds customer by display name', () => {
  const field = api.resolveCustomerFieldReference([
    { name: 'Title', referenceName: 'System.Title' },
    { name: 'Customer', referenceName: 'Custom.Customer', allowedValues: ['Acme AB'] },
  ]);

  assert.equal(field.referenceName, 'Custom.Customer');
});

test('resolveAllowedCustomerValue uses case-insensitive exact allowed-value match', () => {
  const value = api.resolveAllowedCustomerValue('acme ab', ['Acme AB', 'Other']);
  assert.equal(value, 'Acme AB');
  assert.equal(api.resolveAllowedCustomerValue('Unknown', ['Acme AB', 'Other']), 'Unknown');
});

test('buildCreateBugPatch creates minimal JSON patch for title and customer', () => {
  const patch = api.buildCreateBugPatch({
    title: 'Export crashes',
    customerFieldReferenceName: 'Custom.Customer',
    customerValue: 'Acme AB',
  });

  assert.equal(JSON.stringify(patch), JSON.stringify([
    { op: 'add', path: '/fields/System.Title', value: 'Export crashes' },
    { op: 'add', path: '/fields/Custom.Customer', value: 'Acme AB' },
  ]));
});

test('buildDescriptionPatch adds description and attachment relations', () => {
  const patch = api.buildDescriptionPatch({
    descriptionHtml: '<p>Hello</p>',
    attachments: [
      { url: 'https://example.com/1', fileName: 'image-1.png' },
      { url: 'https://example.com/2', fileName: 'image-2.png' },
    ],
  });

  assert.equal(patch[0].path, '/fields/System.Description');
  assert.equal(patch[1].path, '/relations/-');
  assert.equal(patch[1].value.rel, 'AttachedFile');
  assert.equal(patch[2].value.attributes.comment, 'image-2.png');
});
