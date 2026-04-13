(function attachHubSpotContent(global) {
  const CTA_ID = 'devops-create-kanban-ticket';
  const DEFAULT_LABEL = 'Skapa kanban ticket';
  let boundButton = null;
  let currentContextKey = null;

  function ensureButton() {
    let button = document.getElementById(CTA_ID);
    if (button) return button;

    button = document.createElement('button');
    button.id = CTA_ID;
    button.type = 'button';
    button.textContent = DEFAULT_LABEL;
    Object.assign(button.style, {
      position: 'fixed',
      right: '20px',
      bottom: '20px',
      zIndex: '999999',
      padding: '10px 14px',
      border: 'none',
      borderRadius: '999px',
      background: '#0078d4',
      color: '#fff',
      fontSize: '14px',
      fontWeight: '600',
      boxShadow: '0 8px 24px rgba(0,0,0,.18)',
      cursor: 'pointer',
    });
    document.body.appendChild(button);
    return button;
  }

  function removeButton() {
    document.getElementById(CTA_ID)?.remove();
    boundButton = null;
    currentContextKey = null;
  }

  function setTemporaryState(button, label, background, timeoutMs = 1800) {
    button.textContent = label;
    button.style.background = background;
    window.setTimeout(() => {
      button.disabled = false;
      button.textContent = DEFAULT_LABEL;
      button.style.background = '#0078d4';
    }, timeoutMs);
  }

  function contextKey(context) {
    return context ? `${context.portalId}:${context.ticketId}:${context.threadId}` : null;
  }

  function bindButton(button, context) {
    const key = contextKey(context);
    if (boundButton === button && currentContextKey === key) return;

    const cloned = button.cloneNode(true);
    button.replaceWith(cloned);
    boundButton = cloned;
    currentContextKey = key;

    cloned.addEventListener('click', async () => {
      if (cloned.disabled) return;
      cloned.disabled = true;
      cloned.textContent = 'Skapar...';
      try {
        const response = await chrome.runtime.sendMessage({
          type: 'createKanbanFromHubSpot',
          context,
        });
        if (!response?.ok) {
          throw new Error(response?.error || 'Kunde inte skapa ticket');
        }
        setTemporaryState(cloned, 'Skapad', '#107c10');
      } catch (error) {
        console.error('[DevOps Notifier] HubSpot create failed:', error);
        setTemporaryState(cloned, 'Fel vid skapande', '#d83b01', 2400);
      }
    });
  }

  function refresh() {
    const parser = global.HubSpotDom?.extractHelpDeskContextFromUrl;
    if (!parser) return;
    const context = parser(global.location?.href);
    if (!context) {
      removeButton();
      return;
    }

    const button = ensureButton();
    bindButton(button, context);
  }

  function init() {
    refresh();
    let lastHref = global.location?.href;
    global.setInterval(() => {
      if (global.location?.href !== lastHref) {
        lastHref = global.location.href;
        refresh();
      }
    }, 1000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
