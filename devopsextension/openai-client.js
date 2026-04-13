(function attachOpenAiClient(global) {
  const DEFAULT_BASE_URL = 'https://papers-witness-licensed-sue.trycloudflare.com/v1';
  const DEFAULT_MODEL = 'gpt-5.3-high';
  const DEFAULT_API_KEY = 'sk-dummy';

  async function createTicketDraft(payload, options = {}) {
    const prompt = global.Prompting.buildTicketPrompt(payload);
    const baseUrl = (options.baseUrl || DEFAULT_BASE_URL).replace(/\/$/, '');
    const response = await fetch(`${baseUrl}/responses`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${options.apiKey || DEFAULT_API_KEY}`,
      },
      body: JSON.stringify({
        model: options.model || DEFAULT_MODEL,
        store: false,
        instructions: prompt.instructions,
        input: [
          {
            role: 'user',
            content: [
              { type: 'input_text', text: prompt.userText },
              ...((payload.images || []).map((image) => ({ type: 'input_image', image_url: image.dataUrl }))),
            ],
          },
        ],
      }),
    });

    const json = await response.json();
    if (!response.ok) {
      throw new Error(json?.error?.message || json?.error || 'OpenAI request failed');
    }

    const outputText = json.output_text || collectOutputText(json);
    return global.Prompting.parseTicketDraft(outputText);
  }

  function collectOutputText(response) {
    return (response.output || [])
      .flatMap((item) => item.content || [])
      .filter((item) => item.type === 'output_text')
      .map((item) => item.text)
      .join('\n');
  }

  global.OpenAiClient = {
    createTicketDraft,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
