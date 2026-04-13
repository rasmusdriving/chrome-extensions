(function attachHubSpotApi(global) {
  async function getCsrfToken(baseUrl) {
    const cookie = await chrome.cookies.get({
      url: baseUrl,
      name: 'hubspotapi-csrf',
    });
    if (!cookie?.value) {
      throw new Error('HubSpot CSRF cookie not found');
    }
    return cookie.value;
  }

  function resolveHubSpotBaseUrl(pageUrl) {
    try {
      const url = new URL(pageUrl);
      return url.origin;
    } catch {
      return 'https://app-eu1.hubspot.com';
    }
  }

  async function apiFetch(path, { method = 'GET', body, headers = {}, baseUrl } = {}) {
    const resolvedBaseUrl = baseUrl || resolveHubSpotBaseUrl(global.location?.href);
    const csrf = await getCsrfToken(resolvedBaseUrl);
    const url = path.startsWith('http') ? path : `${resolvedBaseUrl}${path}`;
    const response = await fetch(url, {
      method,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-HubSpot-CSRF-hubspotapi': csrf,
        ...headers,
      },
      body,
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new Error(`HubSpot API error ${response.status}: ${text.slice(0, 200)}`);
    }

    if (response.status === 204) return null;
    return response.json();
  }

  async function fetchTicketDetails(ticketId, portalId, baseUrl) {
    const data = await apiFetch(
      `/api/inbounddb-objects/v1/crm-objects/0-5/${ticketId}?includeAllValues=true&portalId=${portalId}&clienttimeout=14000`,
      { baseUrl }
    );
    return flattenPropertyValues(data.properties || data);
  }

  async function fetchTicketAssociations(ticketId, portalId, baseUrl) {
    const data = await apiFetch(
      `/api/crm/v4/objects/0-5/${ticketId}/associations/0-1?portalId=${portalId}&clienttimeout=14000`,
      { baseUrl }
    );
    return { contactIds: (data.results || []).map((item) => String(item.toObjectId)) };
  }

  async function fetchContactPreview(contactId, portalId, baseUrl) {
    const data = await apiFetch(
      `/api/inbounddb-objects/v1/crm-objects/0-1/${contactId}?includeAllValues=true&portalId=${portalId}&clienttimeout=14000`,
      { baseUrl }
    );
    const values = flattenPropertyValues(data.properties || data);
    return {
      name: [values.firstname, values.lastname].filter(Boolean).join(' ') || null,
      email: values.email || null,
      company: values.company || values.associatedcompanyname || null,
    };
  }

  async function fetchMessages(threadId, portalId, baseUrl) {
    const data = await apiFetch(
      `/api/conversations/v3/conversations/threads/${threadId}/messages?portalId=${portalId}&clienttimeout=14000`,
      { baseUrl }
    );
    return (data.results || []).map((message) => ({
      id: message.id,
      createdAt: message.createdAt,
      direction: message.direction,
      senderName: message.senders?.[0]?.name || null,
      senderEmail: message.senders?.[0]?.deliveryIdentifier?.value || null,
      text: message.text || '',
      richText: message.richText || '',
      attachments: message.attachments || [],
      subject: message.subject || '',
    }));
  }

  function normalizeTranscript(messages) {
    const stripHtmlToText = global.CreateTicketHelpers?.stripHtmlToText || fallbackStripHtmlToText;
    return (messages || [])
      .map((message) => {
        const text = cleanMessageText(message.text) || stripHtmlToText(message.richText || '');
        if (!text) return null;
        return {
          sender: message.senderName || message.senderEmail || inferSender(message.direction),
          createdAt: message.createdAt,
          text,
        };
      })
      .filter(Boolean);
  }

  function collectImageCandidates(messages) {
    const candidates = [];
    let counter = 0;

    for (const message of messages || []) {
      for (const attachment of message.attachments || []) {
        if (!isImageAttachment(attachment)) continue;
        counter += 1;
        candidates.push({
          fileName: `image-${counter}${resolveExtension(attachment.fileName || attachment.url || '', attachment.type)}`,
          sourceUrl: attachment.url || attachment.linkUrl || attachment.downloadUrl || null,
          mimeType: attachment.type || inferMimeType(attachment.fileName || attachment.url || ''),
        });
      }

      for (const src of extractInlineImageUrls(message.richText || '')) {
        counter += 1;
        candidates.push({
          fileName: `image-${counter}${resolveExtension(src, inferMimeType(src))}`,
          sourceUrl: src,
          mimeType: inferMimeType(src),
        });
      }
    }

    return candidates;
  }

  async function fetchImageAsDataUrl(sourceUrl, mimeType) {
    if (!sourceUrl) {
      throw new Error('Image source URL missing');
    }
    if (sourceUrl.startsWith('data:')) return sourceUrl;

    const response = await fetch(sourceUrl, { credentials: 'include' });
    if (!response.ok) {
      throw new Error(`Failed to fetch image: ${response.status}`);
    }
    const contentType = mimeType || response.headers.get('content-type') || 'application/octet-stream';
    const buffer = await response.arrayBuffer();
    return `data:${contentType};base64,${arrayBufferToBase64(buffer)}`;
  }

  async function prepareImagePayloads(candidates, fetcher = fetchImageAsDataUrl) {
    const results = [];
    for (const candidate of candidates || []) {
      results.push({
        fileName: candidate.fileName,
        mimeType: candidate.mimeType,
        dataUrl: await fetcher(candidate.sourceUrl, candidate.mimeType),
        sourceUrl: candidate.sourceUrl,
      });
    }
    return results;
  }

  async function fetchHubSpotTicketContext(context) {
    const baseUrl = resolveHubSpotBaseUrl(context.pageUrl);
    const details = await fetchTicketDetails(context.ticketId, context.portalId, baseUrl);
    const associations = await fetchTicketAssociations(context.ticketId, context.portalId, baseUrl);
    const contact = associations.contactIds?.[0]
      ? await fetchContactPreview(associations.contactIds[0], context.portalId, baseUrl)
      : { name: null, email: null, company: null };
    const messages = await fetchMessages(context.threadId, context.portalId, baseUrl);
    const transcript = normalizeTranscript(messages);
    const imageCandidates = collectImageCandidates(messages);
    const images = await prepareImagePayloads(imageCandidates);

    return {
      subject: details.subject || messages.find((message) => message.subject)?.subject || `HubSpot ticket ${context.ticketId}`,
      pageUrl: context.pageUrl,
      ticketId: context.ticketId,
      threadId: context.threadId,
      customer: contact,
      ticketDetails: details,
      transcript,
      images,
      rawMessages: messages,
    };
  }

  function flattenPropertyValues(input) {
    if (Array.isArray(input)) {
      return Object.fromEntries(input.map((item) => [item.name, item.value]));
    }
    return Object.fromEntries(
      Object.entries(input || {}).map(([key, value]) => [key, typeof value === 'object' ? value.value : value])
    );
  }

  function inferSender(direction) {
    return direction === 'OUTGOING' ? 'Agent' : 'Customer';
  }

  function cleanMessageText(text) {
    return String(text || '')
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .join('\n')
      .trim();
  }

  function fallbackStripHtmlToText(html) {
    return String(html || '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/div>/gi, '\n')
      .replace(/<\/p>/gi, '\n')
      .replace(/<img[^>]*>/gi, '')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'")
      .split('\n')
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .join('\n')
      .trim();
  }

  function isImageAttachment(attachment) {
    const type = String(attachment?.type || '').toLowerCase();
    const name = String(attachment?.fileName || attachment?.url || '');
    return type.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(name);
  }

  function extractInlineImageUrls(richText) {
    return [...String(richText || '').matchAll(/<img[^>]+src=["']([^"']+)["']/gi)].map((match) => match[1]);
  }

  function inferMimeType(value) {
    const lower = String(value || '').toLowerCase();
    if (lower.includes('.png')) return 'image/png';
    if (lower.includes('.jpg') || lower.includes('.jpeg')) return 'image/jpeg';
    if (lower.includes('.gif')) return 'image/gif';
    if (lower.includes('.webp')) return 'image/webp';
    if (lower.includes('.svg')) return 'image/svg+xml';
    return 'application/octet-stream';
  }

  function resolveExtension(value, mimeType) {
    const lower = String(value || '').toLowerCase();
    const extMatch = lower.match(/\.(png|jpe?g|gif|webp|bmp|svg)(?:$|\?)/i);
    if (extMatch) return `.${extMatch[1] === 'jpg' ? 'jpg' : extMatch[1]}`;
    if (mimeType === 'image/jpeg') return '.jpg';
    if (mimeType === 'image/gif') return '.gif';
    if (mimeType === 'image/webp') return '.webp';
    if (mimeType === 'image/svg+xml') return '.svg';
    return '.png';
  }

  function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (const byte of bytes) {
      binary += String.fromCharCode(byte);
    }
    return btoa(binary);
  }

  global.HubSpotApi = {
    resolveHubSpotBaseUrl,
    apiFetch,
    fetchTicketDetails,
    fetchTicketAssociations,
    fetchContactPreview,
    fetchMessages,
    normalizeTranscript,
    collectImageCandidates,
    fetchImageAsDataUrl,
    prepareImagePayloads,
    fetchHubSpotTicketContext,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
