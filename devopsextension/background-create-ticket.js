(function attachBackgroundCreateTicket(global) {
  const jobStore = global.CreateTicketState.createStore();

  async function createHubSpotKanbanTicket(message, options = {}) {
    const context = message?.context;
    if (!context?.ticketId || !context?.threadId || !context?.portalId) {
      return { ok: false, error: 'Missing HubSpot ticket context' };
    }

    const jobKey = `hubspot:${context.ticketId}:${context.threadId}`;
    const started = jobStore.beginJob(jobKey);
    if (!started.started) {
      return { ok: false, error: 'A ticket is already being created for this HubSpot thread' };
    }

    try {
      const hubspotContext = await global.HubSpotApi.fetchHubSpotTicketContext(context);
      const customerValue = global.CreateTicketHelpers.resolveCustomerValue(hubspotContext.customer);
      if (!customerValue) {
        throw new Error('Could not resolve customer value from HubSpot ticket');
      }

      const draft = await global.OpenAiClient.createTicketDraft({
        subject: hubspotContext.subject,
        pageUrl: hubspotContext.pageUrl,
        customer: hubspotContext.customer,
        transcript: hubspotContext.transcript,
        images: hubspotContext.images,
      });

      const fields = await global.DevOpsCreateApi.getWorkItemTypeFields('Bug');
      const customerField = global.DevOpsCreateApi.resolveCustomerFieldReference(fields);
      if (!customerField?.referenceName) {
        throw new Error('Could not resolve Azure DevOps Customer field');
      }

      const workItem = await global.DevOpsCreateApi.createBugWorkItem({
        title: draft.title,
        customerFieldReferenceName: customerField.referenceName,
        customerValue: global.DevOpsCreateApi.resolveAllowedCustomerValue(customerValue, customerField.allowedValues),
      });

      const uploadedAttachments = [];
      for (const image of hubspotContext.images) {
        const upload = await global.DevOpsCreateApi.uploadAttachment(await dataUrlToBlob(image.dataUrl), image.fileName);
        uploadedAttachments.push({ fileName: image.fileName, url: upload.url });
      }

      const finalDescriptionHtml = global.CreateTicketHelpers.replaceImagePlaceholders(
        global.Prompting.composeDescriptionHtml(draft),
        Object.fromEntries(uploadedAttachments.map((item) => [item.fileName, item.url]))
      );

      await global.DevOpsCreateApi.patchWorkItemDescription(workItem.id, finalDescriptionHtml, uploadedAttachments);

      const workItemUrl = global.DevOpsCreateApi.getCreatedWorkItemUrl(workItem);
      if (workItemUrl && options.openWorkItem) {
        await options.openWorkItem(workItemUrl);
      }

      jobStore.finishJob(jobKey, { status: 'success', workItemId: workItem.id, url: workItemUrl });
      return { ok: true, workItemId: workItem.id, url: workItemUrl };
    } catch (error) {
      jobStore.failJob(jobKey, error?.message || String(error));
      return { ok: false, error: error?.message || String(error) };
    }
  }

  async function dataUrlToBlob(dataUrl) {
    const response = await fetch(dataUrl);
    return response.blob();
  }

  global.BackgroundCreateTicket = {
    createHubSpotKanbanTicket,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
