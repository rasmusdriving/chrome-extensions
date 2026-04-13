(function attachPrompting(global) {
  function escapeHtml(value) {
    return String(value || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function buildTicketPrompt(payload) {
    const customer = payload?.customer || {};
    const transcript = (payload?.transcript || [])
      .map((item) => `- ${item.sender} @ ${item.createdAt}: ${item.text}`)
      .join('\n');
    const imageGuidance = (payload?.images || [])
      .map((image) => `Use placeholder {${image.fileName}} exactly where that image should appear.`)
      .join('\n');

    return {
      instructions: [
        'Create a developer-ready kanban bug ticket from the provided HubSpot support context.',
        'Return raw JSON only.',
        'Include reproduction steps only when supported by evidence.',
        'Preserve image placement with literal placeholders such as {image-1.png}.',
      ].join(' '),
      userText: [
        `Subject: ${payload?.subject || ''}`,
        `HubSpot URL: ${payload?.pageUrl || ''}`,
        `Customer company: ${customer.company || ''}`,
        `Customer name: ${customer.name || ''}`,
        `Customer email: ${customer.email || ''}`,
        'Transcript:',
        transcript,
        'Images:',
        imageGuidance,
      ].join('\n'),
    };
  }

  function parseTicketDraft(jsonText) {
    let parsed;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      throw new Error('Invalid JSON response from model');
    }

    const required = ['title', 'descriptionHtml', 'reproSteps', 'troubleshooting', 'customerSummary'];
    for (const key of required) {
      if (typeof parsed[key] !== 'string') {
        throw new Error(`Model response missing required string field: ${key}`);
      }
    }

    return parsed;
  }

  function section(title, body) {
    if (!body || !String(body).trim()) return '';
    return `<h3>${escapeHtml(title)}</h3><p>${escapeHtml(String(body)).replace(/\n/g, '<br>')}</p>`;
  }

  function composeDescriptionHtml(draft) {
    return [
      draft?.descriptionHtml || '',
      section('How to reproduce', draft?.reproSteps),
      section('Troubleshooting so far', draft?.troubleshooting),
      section('Customer context', draft?.customerSummary),
    ]
      .filter(Boolean)
      .join('');
  }

  global.Prompting = {
    buildTicketPrompt,
    parseTicketDraft,
    composeDescriptionHtml,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
