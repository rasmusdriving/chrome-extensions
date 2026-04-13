(function attachDevOpsApi(global) {
  const config = {
    baseUrl: 'https://netsurvey.visualstudio.com',
    project: 'Netsurvey',
    apiVersion: '7.1',
    commentsApiVersion: '7.1-preview.4',
  };

  async function apiFetch(path, options = {}) {
    const url = path.startsWith('http') ? path : `${config.baseUrl}${path}`;
    const resp = await fetch(url, {
      credentials: 'include',
      redirect: 'manual',
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });

    if (
      resp.type === 'opaqueredirect' ||
      resp.status === 0 ||
      resp.status === 401 ||
      resp.status === 302 ||
      resp.status === 403
    ) {
      throw new AuthError('Session expired — please log in to Azure DevOps');
    }

    if (resp.status === 429) {
      throw new RateLimitError('Rate limited by Azure DevOps');
    }

    if (!resp.ok) {
      throw new Error(`Azure DevOps API error: ${resp.status} ${resp.statusText}`);
    }

    if (resp.status === 204) return null;
    return resp.json();
  }

  class AuthError extends Error {
    constructor(message) {
      super(message);
      this.name = 'AuthError';
    }
  }

  class RateLimitError extends Error {
    constructor(message) {
      super(message);
      this.name = 'RateLimitError';
    }
  }

  async function fetchCurrentUser() {
    const data = await apiFetch('/_apis/connectionData');
    return {
      displayName: data.authenticatedUser.providerDisplayName,
      id: data.authenticatedUser.id,
    };
  }

  async function fetchMyWorkItems() {
    const query = `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = '${config.project}' AND [System.CreatedBy] = @me ORDER BY [System.ChangedDate] DESC`;

    try {
      const data = await apiFetch(`/${config.project}/_apis/wit/wiql?api-version=${config.apiVersion}`, {
        method: 'POST',
        body: JSON.stringify({ query }),
      });
      return data.workItems.map((wi) => wi.id);
    } catch (err) {
      if (err instanceof AuthError) throw err;

      const user = await fetchCurrentUser();
      const fallbackQuery = `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = '${config.project}' AND [System.CreatedBy] = '${user.displayName}' ORDER BY [System.ChangedDate] DESC`;

      const data = await apiFetch(`/${config.project}/_apis/wit/wiql?api-version=${config.apiVersion}`, {
        method: 'POST',
        body: JSON.stringify({ query: fallbackQuery }),
      });
      return data.workItems.map((wi) => wi.id);
    }
  }

  async function fetchWorkItemDetails(ids) {
    if (ids.length === 0) return [];

    const batches = [];
    for (let i = 0; i < ids.length; i += 200) {
      batches.push(ids.slice(i, i + 200));
    }

    const results = [];
    for (const batch of batches) {
      const idStr = batch.join(',');
      const fields = 'System.Id,System.Title,System.CommentCount,System.State';
      const data = await apiFetch(
        `/${config.project}/_apis/wit/workitems?ids=${idStr}&fields=${fields}&api-version=${config.apiVersion}`
      );
      results.push(...data.value);
    }

    return results.map((wi) => ({
      id: wi.id,
      title: wi.fields['System.Title'],
      commentCount: wi.fields['System.CommentCount'] || 0,
      state: wi.fields['System.State'],
    }));
  }

  function mapCommentsResponse(workItemId, data) {
    return {
      comments: (data.comments || []).map((c) => ({
        id: c.id,
        workItemId,
        text: c.text,
        createdDate: c.createdDate,
        createdBy: {
          displayName: c.createdBy.displayName,
          id: c.createdBy.id,
        },
      })),
      continuationToken: data.continuationToken || null,
    };
  }

  async function fetchCommentsPage(workItemId, continuationToken = null, top = 50) {
    const params = new URLSearchParams({
      order: 'desc',
      '$top': String(top),
      'api-version': config.commentsApiVersion,
    });

    if (continuationToken) {
      params.set('continuationToken', continuationToken);
    }

    const data = await apiFetch(
      `/${config.project}/_apis/wit/workItems/${workItemId}/comments?${params.toString()}`
    );

    return mapCommentsResponse(workItemId, data);
  }

  async function fetchComments(workItemId) {
    const { comments } = await fetchCommentsPage(workItemId, null, 10);
    return comments;
  }

  function getWorkItemUrl(workItemId) {
    return `${config.baseUrl}/${config.project}/_workitems/edit/${workItemId}`;
  }

  function isAzureDevOpsUrl(url) {
    return /visualstudio\.com|dev\.azure\.com/i.test(String(url || ''));
  }

  global.DevOpsApi = {
    config,
    apiFetch,
    AuthError,
    RateLimitError,
    fetchCurrentUser,
    fetchMyWorkItems,
    fetchWorkItemDetails,
    fetchCommentsPage,
    fetchComments,
    getWorkItemUrl,
    isAzureDevOpsUrl,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
