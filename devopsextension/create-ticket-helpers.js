(function attachCreateTicketHelpers(global) {
  function decodeHtmlEntities(text) {
    return String(text || '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'");
  }

  function stripHtmlToText(html) {
    return decodeHtmlEntities(String(html || ''))
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/div>/gi, '\n')
      .replace(/<\/p>/gi, '\n')
      .replace(/<img[^>]*>/gi, '')
      .replace(/<[^>]+>/g, '')
      .split('\n')
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .join('\n')
      .trim();
  }

  function replaceImagePlaceholders(html, imageUrlsByName) {
    return String(html || '').replace(/\{([^}]+)\}/g, (match, imageName) => {
      const imageUrl = imageUrlsByName?.[imageName];
      if (!imageUrl) return match;
      return `<img src="${imageUrl}" alt="${imageName}">`;
    });
  }

  function cleanValue(value) {
    if (value == null) return null;
    const cleaned = String(value).trim();
    return cleaned || null;
  }

  function resolveCustomerValue(customer) {
    return cleanValue(customer?.company) || cleanValue(customer?.name) || cleanValue(customer?.email) || null;
  }

  global.CreateTicketHelpers = {
    stripHtmlToText,
    replaceImagePlaceholders,
    resolveCustomerValue,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
