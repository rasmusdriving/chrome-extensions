importScripts(
  'storage.js',
  'create-ticket-helpers.js',
  'create-ticket-state.js',
  'devops-api.js',
  'devops-create-api.js',
  'hubspot-api.js',
  'prompting.js',
  'openai-client.js',
  'background-router.js',
  'background-create-ticket.js',
  'background-notifier.js'
);

BackgroundNotifier.setup();

const router = BackgroundRouter.createMessageRouter({
  markAsRead: async (message) => {
    const remaining = await markAsRead(message.workItemId, message.commentId, message.stateChangeTimestamp);
    BackgroundNotifier.updateBadge(remaining);
    return { ok: true };
  },
  markAllAsRead: async () => {
    await markAllAsRead();
    BackgroundNotifier.updateBadge(0);
    return { ok: true };
  },
  pollNow: async () => {
    await BackgroundNotifier.pollForComments();
    return { ok: true };
  },
  checkLoginNow: async () => ({ ok: await BackgroundNotifier.probeForManualLoginRestore(true) }),
  openWorkItem: async (message) => {
    await BackgroundNotifier.openOrFocusAzureDevOpsTab(message.url);
    return { ok: true };
  },
  fetchTicketComments: async (message) => ({ comments: await DevOpsApi.fetchComments(message.workItemId) }),
  createKanbanFromHubSpot: async (message) =>
    BackgroundCreateTicket.createHubSpotKanbanTicket(message, {
      openWorkItem: BackgroundNotifier.openOrFocusAzureDevOpsTab,
    }),
});

chrome.runtime.onMessage.addListener(router);
