const KEYS = {
  WATERMARKS: 'watermarks',
  COMMENT_COUNTS: 'commentCounts',
  UNREAD_COMMENTS: 'unreadComments',
  LAST_POLL_TIME: 'lastPollTime',
  LOGIN_REQUIRED: 'loginRequired',
  CURRENT_USER_ID: 'currentUserId',
  INITIALIZED: 'initialized',
  ACTIVE_TICKET_COUNT: 'activeTicketCount',
  WORK_ITEM_STATES: 'workItemStates',
  WORK_ITEMS: 'workItems',
};

async function storageGet(key, fallback) {
  const result = await chrome.storage.local.get(key);
  return result[key] ?? fallback;
}

async function storageSet(key, value) {
  await chrome.storage.local.set({ [key]: value });
}

// Watermarks: { [workItemId]: lastSeenCommentId }
async function getWatermarks() {
  return storageGet(KEYS.WATERMARKS, {});
}

async function setWatermark(workItemId, commentId) {
  const watermarks = await getWatermarks();
  watermarks[workItemId] = commentId;
  await storageSet(KEYS.WATERMARKS, watermarks);
}

async function setWatermarks(watermarks) {
  await storageSet(KEYS.WATERMARKS, watermarks);
}

// Comment counts: { [workItemId]: count } for quick-check optimization
async function getCommentCounts() {
  return storageGet(KEYS.COMMENT_COUNTS, {});
}

async function setCommentCounts(counts) {
  await storageSet(KEYS.COMMENT_COUNTS, counts);
}

// Unread comments: [{ workItemId, workItemTitle, comment: { id, text, createdDate, createdBy } }]
async function getUnreadComments() {
  return storageGet(KEYS.UNREAD_COMMENTS, []);
}

function getUnreadItemKey(item) {
  if (item.comment) {
    return `comment:${item.workItemId}:${item.comment.id}`;
  }

  if (item.stateChange) {
    return `state:${item.workItemId}:${item.stateChange.timestamp}`;
  }

  return `unknown:${item.workItemId}`;
}

async function addUnreadComments(newComments) {
  const existing = await getUnreadComments();
  const seen = new Set();
  const combined = [];

  for (const item of [...newComments, ...existing]) {
    const key = getUnreadItemKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    combined.push(item);
  }

  await storageSet(KEYS.UNREAD_COMMENTS, combined);
}

async function markAsRead(workItemId, commentId, stateChangeTimestamp) {
  const items = await getUnreadComments();
  let filtered;
  if (stateChangeTimestamp) {
    filtered = items.filter(
      (c) => !(c.workItemId === workItemId && c.stateChange && c.stateChange.timestamp === stateChangeTimestamp)
    );
  } else if (commentId) {
    filtered = items.filter(
      (c) => !(c.workItemId === workItemId && c.comment && c.comment.id === commentId)
    );
  } else {
    filtered = items.filter((c) => c.workItemId !== workItemId);
  }
  await storageSet(KEYS.UNREAD_COMMENTS, filtered);
  return filtered.length;
}

async function markAllAsRead() {
  await storageSet(KEYS.UNREAD_COMMENTS, []);
}

// Poll time
async function getLastPollTime() {
  return storageGet(KEYS.LAST_POLL_TIME, null);
}

async function setLastPollTime(time) {
  await storageSet(KEYS.LAST_POLL_TIME, time);
}

// Login state
async function getLoginRequired() {
  return storageGet(KEYS.LOGIN_REQUIRED, false);
}

async function setLoginRequired(flag) {
  await storageSet(KEYS.LOGIN_REQUIRED, flag);
}

// Current user ID (to filter out own comments)
async function getCurrentUserId() {
  return storageGet(KEYS.CURRENT_USER_ID, null);
}

async function setCurrentUserId(id) {
  await storageSet(KEYS.CURRENT_USER_ID, id);
}

// First-run flag
async function isInitialized() {
  return storageGet(KEYS.INITIALIZED, false);
}

async function setInitialized() {
  await storageSet(KEYS.INITIALIZED, true);
}

// Active ticket count (not in Done state)
async function getActiveTicketCount() {
  return storageGet(KEYS.ACTIVE_TICKET_COUNT, 0);
}

async function setActiveTicketCount(count) {
  await storageSet(KEYS.ACTIVE_TICKET_COUNT, count);
}

// Work item states: { [workItemId]: state }
async function getWorkItemStates() {
  return storageGet(KEYS.WORK_ITEM_STATES, {});
}

async function setWorkItemStates(states) {
  await storageSet(KEYS.WORK_ITEM_STATES, states);
}

// Work items list: [{ id, title, state, commentCount }]
async function getWorkItems() {
  return storageGet(KEYS.WORK_ITEMS, []);
}

async function setWorkItems(items) {
  await storageSet(KEYS.WORK_ITEMS, items);
}
