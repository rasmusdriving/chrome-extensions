(function attachBackgroundNotifier(global) {
  const ALARM_NAME = 'poll-comments';
  const POLL_INTERVAL_MINUTES = 5;
  const KEEPALIVE_ALARM = 'session-keepalive';
  const KEEPALIVE_INTERVAL_MINUTES = 15;

  let refreshInFlight = null;
  let authProbeInFlight = null;
  let pollInFlight = null;

  function setup() {
    chrome.runtime.onInstalled.addListener(() => {
      chrome.alarms.create(ALARM_NAME, { periodInMinutes: POLL_INTERVAL_MINUTES });
      chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: KEEPALIVE_INTERVAL_MINUTES });
      pollForComments();
    });

    chrome.alarms.get(ALARM_NAME, (alarm) => {
      if (!alarm) chrome.alarms.create(ALARM_NAME, { periodInMinutes: POLL_INTERVAL_MINUTES });
    });
    chrome.alarms.get(KEEPALIVE_ALARM, (alarm) => {
      if (!alarm) chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: KEEPALIVE_INTERVAL_MINUTES });
    });

    chrome.alarms.onAlarm.addListener((alarm) => {
      if (alarm.name === ALARM_NAME) {
        pollForComments();
      } else if (alarm.name === KEEPALIVE_ALARM) {
        keepAliveCheck();
      }
    });

    chrome.notifications.onClicked.addListener((notificationId) => {
      const parts = notificationId.split('-');
      if ((parts[0] === 'comment' || parts[0] === 'state') && parts[1]) {
        const workItemId = parseInt(parts[1], 10);
        openOrFocusAzureDevOpsTab(global.DevOpsApi.getWorkItemUrl(workItemId));
      }
    });

    chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
      if (changeInfo.status !== 'complete' || !global.DevOpsApi.isAzureDevOpsUrl(tab?.url)) {
        return;
      }
      probeForManualLoginRestore();
    });
  }

  async function openOrFocusAzureDevOpsTab(url) {
    const tabs = await chrome.tabs.query({ url });
    const existingTab = tabs[0];

    if (existingTab?.id) {
      await chrome.tabs.update(existingTab.id, { active: true });
      if (typeof existingTab.windowId === 'number') {
        await chrome.windows.update(existingTab.windowId, { focused: true });
      }
      return existingTab;
    }

    return chrome.tabs.create({ url });
  }

  async function keepAliveCheck() {
    try {
      await global.DevOpsApi.apiFetch('/_apis/connectionData');
      await setLoginRequired(false);
    } catch (err) {
      if (!(err instanceof global.DevOpsApi.AuthError)) return;

      const loginRequired = await getLoginRequired();
      if (loginRequired) return;

      const restored = await refreshSession();
      if (restored) {
        pollForComments();
      } else {
        await setLoginRequired(true);
      }
    }
  }

  async function refreshSession() {
    if (refreshInFlight) return refreshInFlight;
    if (await getLoginRequired()) return false;

    refreshInFlight = new Promise((resolve) => {
      const TIMEOUT_MS = 15000;
      chrome.tabs.create({ url: global.DevOpsApi.config.baseUrl, active: false }, (tab) => {
        if (chrome.runtime.lastError || !tab || typeof tab.id !== 'number') {
          resolve(false);
          return;
        }

        const tabId = tab.id;
        let settled = false;
        const settle = (result) => {
          if (settled) return;
          settled = true;
          chrome.tabs.onUpdated.removeListener(onUpdated);
          clearTimeout(timeout);
          chrome.tabs.remove(tabId).catch(() => {});
          resolve(result);
        };

        const onUpdated = (updatedTabId, changeInfo) => {
          if (updatedTabId !== tabId || changeInfo.status !== 'complete') return;
          global.DevOpsApi.apiFetch('/_apis/connectionData')
            .then(async () => {
              await setLoginRequired(false);
              settle(true);
            })
            .catch(() => settle(false));
        };

        const timeout = setTimeout(() => settle(false), TIMEOUT_MS);
        chrome.tabs.onUpdated.addListener(onUpdated);
      });
    }).finally(() => {
      refreshInFlight = null;
    });

    return refreshInFlight;
  }

  async function probeForManualLoginRestore() {
    const loginRequired = await getLoginRequired();
    if (!loginRequired) return true;
    if (authProbeInFlight) return authProbeInFlight;

    authProbeInFlight = global.DevOpsApi.apiFetch('/_apis/connectionData')
      .then(async () => {
        await setLoginRequired(false);
        await pollForComments();
        return true;
      })
      .catch((err) => {
        if (err instanceof global.DevOpsApi.AuthError) return false;
        return false;
      })
      .finally(() => {
        authProbeInFlight = null;
      });

    return authProbeInFlight;
  }

  function pollForComments() {
    if (pollInFlight) return pollInFlight;
    pollInFlight = runPollForComments().finally(() => {
      pollInFlight = null;
    });
    return pollInFlight;
  }

  async function runPollForComments(isRetry = false) {
    const loginRequired = await getLoginRequired();
    if (loginRequired && !isRetry) return;

    try {
      const workItemIds = await global.DevOpsApi.fetchMyWorkItems();
      if (workItemIds.length === 0) {
        await setLastPollTime(Date.now());
        await setLoginRequired(false);
        return;
      }

      const workItems = await global.DevOpsApi.fetchWorkItemDetails(workItemIds);
      await setWorkItems(workItems.filter((wi) => wi.state !== 'Done'));

      const storedCounts = await getCommentCounts();
      const firstRun = !(await isInitialized());
      const watermarks = await getWatermarks();
      const nextCounts = {};
      const workItemsWithNewComments = workItems.filter((wi) => wi.commentCount > (storedCounts[wi.id] || 0));

      let currentUserId = await getCurrentUserId();
      if (!currentUserId && workItemsWithNewComments.length > 0) {
        try {
          currentUserId = (await global.DevOpsApi.fetchCurrentUser()).id;
          await setCurrentUserId(currentUserId);
        } catch {
          currentUserId = null;
        }
      }

      const newUnreadComments = [];
      for (const wi of workItemsWithNewComments) {
        try {
          const lastSeenId = watermarks[wi.id] || 0;
          let continuationToken = null;
          let newestCommentId = null;
          let reachedLastSeenComment = false;
          const workItemUnreadComments = [];

          do {
            const page = await global.DevOpsApi.fetchCommentsPage(wi.id, continuationToken);
            const comments = page.comments;
            if (newestCommentId === null && comments.length > 0) {
              newestCommentId = comments[0].id;
            }

            for (const comment of comments) {
              if (comment.id <= lastSeenId) {
                reachedLastSeenComment = true;
                break;
              }
              if (currentUserId && comment.createdBy.id === currentUserId) continue;
              if (!firstRun) {
                workItemUnreadComments.push({ workItemId: wi.id, workItemTitle: wi.title, comment });
              }
            }

            if (reachedLastSeenComment || !page.continuationToken || comments.length === 0) break;
            continuationToken = page.continuationToken;
          } while (true);

          if (newestCommentId !== null) {
            await setWatermark(wi.id, newestCommentId);
          }

          nextCounts[wi.id] = wi.commentCount;
          newUnreadComments.push(...workItemUnreadComments);
        } catch (error) {
          console.warn(`[DevOps Notifier] Error fetching comments for #${wi.id}:`, error);
        }
      }

      const storedStates = await getWorkItemStates();
      const stateChangeItems = workItems
        .filter((wi) => storedStates[wi.id] && storedStates[wi.id] !== wi.state && !firstRun)
        .map((wi) => ({
          workItemId: wi.id,
          workItemTitle: wi.title,
          stateChange: { from: storedStates[wi.id], to: wi.state, timestamp: Date.now() },
        }));

      await setWorkItemStates(Object.fromEntries(workItems.map((wi) => [wi.id, wi.state])));

      if (stateChangeItems.length > 0) {
        await addUnreadComments(stateChangeItems);
        for (const item of stateChangeItems) {
          chrome.notifications.create(`state-${item.workItemId}-${item.stateChange.timestamp}`, {
            type: 'basic',
            iconUrl: 'icons/icon128.png',
            title: item.workItemTitle,
            message: `Moved: ${item.stateChange.from} → ${item.stateChange.to}`,
          });
        }
      }

      await setActiveTicketCount(workItems.filter((wi) => wi.state !== 'Done').length);
      for (const wi of workItems) {
        if (wi.commentCount <= (storedCounts[wi.id] || 0)) {
          nextCounts[wi.id] = wi.commentCount;
        } else if (!(wi.id in nextCounts) && wi.id in storedCounts) {
          nextCounts[wi.id] = storedCounts[wi.id];
        }
      }
      await setCommentCounts(nextCounts);

      if (newUnreadComments.length > 0) {
        await addUnreadComments(newUnreadComments);
        for (const item of newUnreadComments) {
          const plainText = global.CreateTicketHelpers.stripHtmlToText(item.comment.text || '');
          const preview = plainText.length > 100 ? `${plainText.slice(0, 100)}...` : plainText;
          chrome.notifications.create(`comment-${item.workItemId}-${item.comment.id}`, {
            type: 'basic',
            iconUrl: 'icons/icon128.png',
            title: item.workItemTitle,
            message: `${item.comment.createdBy.displayName}: ${preview}`,
          });
        }
      }

      const allUnread = await getUnreadComments();
      updateBadge(allUnread.length);
      if (firstRun) await setInitialized();
      await setLastPollTime(Date.now());
      await setLoginRequired(false);
    } catch (err) {
      if (err instanceof global.DevOpsApi.AuthError) {
        const loginRequired = await getLoginRequired();
        if (!isRetry && !loginRequired) {
          const restored = await refreshSession();
          if (restored) return runPollForComments(true);
        }
        await setLoginRequired(true);
      } else if (!(err instanceof global.DevOpsApi.RateLimitError)) {
        console.error('[DevOps Notifier] Poll error:', err);
      }
    }
  }

  function updateBadge(count) {
    chrome.action.setBadgeText({ text: count > 0 ? String(count) : '' });
    chrome.action.setBadgeBackgroundColor({ color: '#0078d4' });
  }

  global.BackgroundNotifier = {
    setup,
    pollForComments,
    probeForManualLoginRestore,
    openOrFocusAzureDevOpsTab,
    updateBadge,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
