(function attachBackgroundRouter(global) {
  function createMessageRouter(handlers) {
    return function routeMessage(message, sender, sendResponse) {
      const handler = handlers?.[message?.type];
      if (!handler) return false;

      Promise.resolve()
        .then(() => handler(message, sender))
        .then((result) => sendResponse(result ?? { ok: true }))
        .catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));

      return true;
    };
  }

  global.BackgroundRouter = {
    createMessageRouter,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
