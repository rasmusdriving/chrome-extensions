const BASE_URL = 'https://netsurvey.visualstudio.com';
const PROJECT = 'Netsurvey';

const STATE_COLORS = {
  New: '#0078d4',
  Active: '#107c10',
  Resolved: '#d83b01',
  Closed: '#8764b8',
};

const commentCache = {};

const THEME_KEY = 'popupTheme';

function resolveTheme(stored) {
  if (stored === 'dark' || stored === 'light') return stored;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyTheme(theme) {
  const t = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = t;
  const btn = document.getElementById('themeToggle');
  if (!btn) return;
  btn.setAttribute('aria-pressed', t === 'dark' ? 'true' : 'false');
  btn.setAttribute(
    'aria-label',
    t === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
  );
  btn.title = t === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
  const moon = btn.querySelector('.theme-icon-moon');
  const sun = btn.querySelector('.theme-icon-sun');
  if (moon && sun) {
    moon.hidden = t !== 'light';
    sun.hidden = t !== 'dark';
  }
}

async function toggleTheme() {
  const current = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  const next = current === 'dark' ? 'light' : 'dark';
  await chrome.storage.local.set({ [THEME_KEY]: next });
  applyTheme(next);
}

document.addEventListener('DOMContentLoaded', async () => {
  const ticketList = document.getElementById('ticketList');
  const loginMessage = document.getElementById('loginMessage');
  const emptyMessage = document.getElementById('emptyMessage');
  const lastPollEl = document.getElementById('lastPoll');

  const data = await chrome.storage.local.get([
    'workItems',
    'unreadComments',
    'lastPollTime',
    'loginRequired',
    THEME_KEY,
  ]);

  applyTheme(resolveTheme(data[THEME_KEY]));
  document.getElementById('themeToggle')?.addEventListener('click', toggleTheme);

  const workItems = data.workItems || [];
  const unread = data.unreadComments || [];
  const lastPoll = data.lastPollTime;
  const loginRequired = data.loginRequired;

  if (lastPoll) {
    lastPollEl.textContent = `Last checked: ${timeAgo(lastPoll)}`;
  }

  if (loginRequired) {
    loginMessage.hidden = false;
    const retryBtn = document.getElementById('retryBtn');
    retryBtn.addEventListener('click', () => {
      retryBtn.textContent = 'Checking login...';
      retryBtn.disabled = true;
      chrome.runtime.sendMessage({ type: 'checkLoginNow' }, () => {
        window.location.reload();
      });
    });
    return;
  }

  if (workItems.length === 0) {
    emptyMessage.hidden = false;
    return;
  }

  // Index unread items by workItemId
  const unreadByTicket = {};
  for (const item of unread) {
    if (!unreadByTicket[item.workItemId]) {
      unreadByTicket[item.workItemId] = [];
    }
    unreadByTicket[item.workItemId].push(item);
  }

  // Sort: tickets with unread first, then by id desc
  const sorted = [...workItems].sort((a, b) => {
    const aUnread = unreadByTicket[a.id] ? 1 : 0;
    const bUnread = unreadByTicket[b.id] ? 1 : 0;
    if (bUnread !== aUnread) return bUnread - aUnread;
    return b.id - a.id;
  });

  for (const wi of sorted) {
    const ticketUnread = unreadByTicket[wi.id] || [];
    ticketList.appendChild(createTicketRow(wi, ticketUnread));
  }
});

function createTicketRow(wi, ticketUnread) {
  const wrapper = document.createElement('div');
  wrapper.className = 'ticket-wrapper';

  // Header row
  const row = document.createElement('div');
  row.className = 'ticket-row';
  if (ticketUnread.length > 0) row.classList.add('has-unread');

  // State badge
  const stateBadge = document.createElement('span');
  stateBadge.className = 'state-badge';
  stateBadge.textContent = wi.state;
  stateBadge.style.background = STATE_COLORS[wi.state] || '#666';

  // Title
  const idChip = document.createElement('span');
  idChip.className = 'ticket-id';
  idChip.textContent = `#${wi.id}`;

  const title = document.createElement('span');
  title.className = 'ticket-title';
  title.textContent = wi.title;
  title.title = wi.title;

  // Right side: notification dot + external link
  const right = document.createElement('div');
  right.className = 'ticket-right';

  if (ticketUnread.length > 0) {
    const dot = document.createElement('span');
    dot.className = 'notif-dot';
    dot.textContent = ticketUnread.length;
    right.appendChild(dot);
  }

  const extLink = document.createElement('a');
  extLink.className = 'ext-link';
  extLink.textContent = '↗';
  extLink.title = 'Open in Azure DevOps';
  extLink.href = '#';
  extLink.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    chrome.runtime.sendMessage({
      type: 'openWorkItem',
      url: `${BASE_URL}/${PROJECT}/_workitems/edit/${wi.id}`,
    });
  });
  right.appendChild(extLink);

  row.appendChild(stateBadge);
  row.appendChild(idChip);
  row.appendChild(title);
  row.appendChild(right);

  // Expandable detail area
  const detail = document.createElement('div');
  detail.className = 'ticket-detail';

  row.addEventListener('click', () => {
    const isOpen = wrapper.classList.toggle('expanded');
    if (isOpen && !detail.dataset.loaded) {
      loadTicketDetail(detail, wi, ticketUnread);
    }
  });

  wrapper.appendChild(row);
  wrapper.appendChild(detail);
  return wrapper;
}

async function loadTicketDetail(detail, wi, ticketUnread) {
  detail.dataset.loaded = 'true';

  const loadingEl = document.createElement('div');
  loadingEl.className = 'loading';
  loadingEl.textContent = 'Loading comments...';
  detail.appendChild(loadingEl);

  let fetchedComments = [];
  if (commentCache[wi.id]) {
    fetchedComments = commentCache[wi.id];
  } else {
    const resp = await chrome.runtime.sendMessage({
      type: 'fetchTicketComments',
      workItemId: wi.id,
    });
    fetchedComments = resp.comments || [];
    commentCache[wi.id] = fetchedComments;
  }

  loadingEl.remove();

  const unreadCommentIds = new Set(
    ticketUnread.filter((item) => item.comment).map((item) => item.comment.id)
  );

  const commentById = new Map();
  for (const c of fetchedComments) {
    commentById.set(c.id, c);
  }
  for (const item of ticketUnread) {
    if (item.comment) {
      commentById.set(item.comment.id, item.comment);
    }
  }

  const activities = [];

  for (const comment of commentById.values()) {
    const t = new Date(comment.createdDate).getTime();
    activities.push({
      kind: 'comment',
      time: t,
      comment,
      isUnread: unreadCommentIds.has(comment.id),
    });
  }

  for (const item of ticketUnread) {
    if (item.stateChange) {
      activities.push({
        kind: 'state',
        time: item.stateChange.timestamp,
        stateItem: item,
      });
    }
  }

  activities.sort((a, b) => b.time - a.time);

  if (activities.length === 0) {
    const noComments = document.createElement('div');
    noComments.className = 'no-comments';
    noComments.textContent = 'No comments yet';
    detail.appendChild(noComments);
    return;
  }

  const section = document.createElement('div');
  section.className = 'activity-section';

  const sectionLabel = document.createElement('div');
  sectionLabel.className = 'section-label';
  sectionLabel.textContent = 'Activity';
  section.appendChild(sectionLabel);

  for (const act of activities) {
    if (act.kind === 'comment') {
      section.appendChild(createCommentItem(act.comment, wi.id, detail, act.isUnread));
    } else {
      section.appendChild(createStateChangeItem(act.stateItem, wi.id, detail));
    }
  }

  detail.appendChild(section);
}

function createCommentItem(comment, workItemId, detailEl, isUnread) {
  const item = document.createElement('div');
  item.className = 'detail-item';

  const content = document.createElement('div');
  content.className = 'detail-content';

  const meta = document.createElement('div');
  meta.className = 'detail-meta';

  const author = document.createElement('span');
  author.className = 'comment-author';
  author.textContent = comment.createdBy.displayName;
  meta.appendChild(author);
  meta.appendChild(document.createTextNode(` — ${timeAgo(new Date(comment.createdDate).getTime())}`));

  const text = document.createElement('div');
  text.className = 'comment-text';
  text.textContent = stripHtml(comment.text);

  content.appendChild(meta);
  content.appendChild(text);
  item.appendChild(content);

  if (isUnread) {
    const markBtn = document.createElement('button');
    markBtn.className = 'btn-mark-read';
    markBtn.textContent = '✓';
    markBtn.title = 'Mark as read';
    markBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      chrome.runtime.sendMessage(
        { type: 'markAsRead', workItemId, commentId: comment.id },
        () => {
          item.remove();
          updateUnreadIndicator(detailEl);
        }
      );
    });
    item.appendChild(markBtn);
  }

  return item;
}

function createStateChangeItem(unreadItem, workItemId, detailEl) {
  const item = document.createElement('div');
  item.className = 'detail-item';

  const content = document.createElement('div');
  content.className = 'detail-content';

  const meta = document.createElement('div');
  meta.className = 'detail-meta';
  meta.textContent = timeAgo(unreadItem.stateChange.timestamp);

  const text = document.createElement('div');
  text.className = 'state-change-text';
  text.textContent = `${unreadItem.stateChange.from} → ${unreadItem.stateChange.to}`;

  content.appendChild(meta);
  content.appendChild(text);

  const markBtn = document.createElement('button');
  markBtn.className = 'btn-mark-read';
  markBtn.textContent = '✓';
  markBtn.title = 'Mark as read';
  markBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    chrome.runtime.sendMessage(
      { type: 'markAsRead', workItemId, stateChangeTimestamp: unreadItem.stateChange.timestamp },
      () => {
        item.remove();
        updateUnreadIndicator(detailEl);
      }
    );
  });

  item.appendChild(content);
  item.appendChild(markBtn);
  return item;
}

function updateUnreadIndicator(detailEl) {
  const wrapper = detailEl.closest('.ticket-wrapper');
  const remaining = detailEl.querySelectorAll('.btn-mark-read').length;

  const row = wrapper.querySelector('.ticket-row');
  const dot = row.querySelector('.notif-dot');

  if (remaining === 0) {
    row.classList.remove('has-unread');
    if (dot) dot.remove();
  } else if (dot) {
    dot.textContent = remaining;
  }
}

function timeAgo(timestamp) {
  const seconds = Math.floor((Date.now() - timestamp) / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function stripHtml(html) {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .trim();
}
