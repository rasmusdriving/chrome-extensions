(function attachDevOpsCreateApi(global) {
  const WORK_ITEM_API_VERSION = '7.0';
  const FIELD_API_VERSION = '7.0';
  const ATTACHMENT_API_VERSION = '6.0';

  function getBaseUrl() {
    return global.DevOpsApi?.config?.baseUrl || 'https://netsurvey.visualstudio.com';
  }

  function getProject() {
    return global.DevOpsApi?.config?.project || 'Netsurvey';
  }

  function resolveCustomerFieldReference(fields) {
    return (fields || []).find((field) => String(field.name || '').trim().toLowerCase() === 'customer') || null;
  }

  function resolveAllowedCustomerValue(candidate, allowedValues) {
    const normalizedCandidate = String(candidate || '').trim();
    if (!normalizedCandidate) return normalizedCandidate;
    const match = (allowedValues || []).find(
      (value) => String(value).trim().toLowerCase() === normalizedCandidate.toLowerCase()
    );
    return match || normalizedCandidate;
  }

  function buildCreateBugPatch({ title, customerFieldReferenceName, customerValue }) {
    return [
      { op: 'add', path: '/fields/System.Title', value: title },
      { op: 'add', path: `/fields/${customerFieldReferenceName}`, value: customerValue },
    ];
  }

  function buildDescriptionPatch({ descriptionHtml, attachments }) {
    return [
      { op: 'add', path: '/fields/System.Description', value: descriptionHtml },
      ...((attachments || []).map((attachment) => ({
        op: 'add',
        path: '/relations/-',
        value: {
          rel: 'AttachedFile',
          url: attachment.url,
          attributes: {
            comment: attachment.fileName,
          },
        },
      }))),
    ];
  }

  async function getWorkItemTypeFields(workItemType = 'Bug') {
    const data = await global.DevOpsApi.apiFetch(
      `/${getProject()}/_apis/wit/workitemtypes/${encodeURIComponent(workItemType)}/fields?api-version=${FIELD_API_VERSION}`
    );
    return (data.value || []).map((field) => ({
      name: field.name,
      referenceName: field.referenceName,
      allowedValues: field.allowedValues || [],
      alwaysRequired: !!field.alwaysRequired,
    }));
  }

  async function createBugWorkItem({ title, customerFieldReferenceName, customerValue }) {
    const response = await fetch(
      `${getBaseUrl()}/${getProject()}/_apis/wit/workitems/$Bug?api-version=${WORK_ITEM_API_VERSION}`,
      {
        method: 'POST',
        credentials: 'include',
        redirect: 'manual',
        headers: {
          'Content-Type': 'application/json-patch+json',
        },
        body: JSON.stringify(
          buildCreateBugPatch({ title, customerFieldReferenceName, customerValue })
        ),
      }
    );

    const json = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(json.message || `Azure DevOps create failed: ${response.status}`);
    }
    return json;
  }

  async function uploadAttachment(blob, fileName) {
    const response = await fetch(
      `${getBaseUrl()}/${getProject()}/_apis/wit/attachments?fileName=${encodeURIComponent(fileName)}&api-version=${ATTACHMENT_API_VERSION}`,
      {
        method: 'POST',
        credentials: 'include',
        redirect: 'manual',
        headers: {
          'Content-Type': 'application/octet-stream',
        },
        body: blob,
      }
    );

    const json = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(json.message || `Azure DevOps attachment upload failed: ${response.status}`);
    }
    return json;
  }

  async function patchWorkItemDescription(workItemId, descriptionHtml, attachments = []) {
    const response = await fetch(
      `${getBaseUrl()}/${getProject()}/_apis/wit/workitems/${workItemId}?api-version=${WORK_ITEM_API_VERSION}`,
      {
        method: 'PATCH',
        credentials: 'include',
        redirect: 'manual',
        headers: {
          'Content-Type': 'application/json-patch+json',
        },
        body: JSON.stringify(buildDescriptionPatch({ descriptionHtml, attachments })),
      }
    );

    const json = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(json.message || `Azure DevOps patch failed: ${response.status}`);
    }
    return json;
  }

  function getCreatedWorkItemUrl(workItem) {
    return workItem?._links?.html?.href || global.DevOpsApi?.getWorkItemUrl?.(workItem?.id) || null;
  }

  global.DevOpsCreateApi = {
    resolveCustomerFieldReference,
    resolveAllowedCustomerValue,
    buildCreateBugPatch,
    buildDescriptionPatch,
    getWorkItemTypeFields,
    createBugWorkItem,
    uploadAttachment,
    patchWorkItemDescription,
    getCreatedWorkItemUrl,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
