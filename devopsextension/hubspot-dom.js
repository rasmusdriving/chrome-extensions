(function attachHubSpotDom(global) {
  function extractHelpDeskContextFromUrl(input) {
    if (!input) return null;

    let url;
    try {
      url = new URL(input);
    } catch {
      return null;
    }

    const match = url.pathname.match(/^\/help-desk\/([^/]+)\/view\/([^/]+)\/board-view\/ticket\/([^/]+)\/thread\/([^/?#]+)/i);
    if (!match) return null;

    return {
      portalId: match[1],
      viewId: match[2],
      ticketId: match[3],
      threadId: match[4],
      pageUrl: url.toString(),
    };
  }

  global.HubSpotDom = {
    extractHelpDeskContextFromUrl,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
