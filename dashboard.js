// Actionable Knowledge - Dashboard Script

let chains = [];
let settings = {};
let currentFilter = 'all';
let searchQuery = '';
let currentChain = null;
let currentMilestone = null;
let selectedSkipReason = null;

document.addEventListener('DOMContentLoaded', init);

async function init() {
  await loadData();
  setupEventListeners();
  renderCurrentView();
  
  // Check for deep link to specific chain
  const urlParams = new URLSearchParams(window.location.search);
  const chainId = urlParams.get('chain');
  if (chainId) {
    const chain = chains.find(c => c.id === chainId);
    if (chain) {
      openChainDetail(chain);
    }
  }
}

async function loadData() {
  try {
    const [chainsResponse, settingsResponse] = await Promise.all([
      chrome.runtime.sendMessage({ type: 'getChains' }),
      chrome.runtime.sendMessage({ type: 'getSettings' })
    ]);
    
    if (chainsResponse.success) {
      chains = chainsResponse.chains;
    }
    if (settingsResponse.success) {
      settings = settingsResponse.settings;
    }
  } catch (error) {
    console.error('Error loading data:', error);
  }
}

function setupEventListeners() {
  // Navigation
  document.querySelectorAll('.ak-nav-item').forEach(item => {
    item.addEventListener('click', () => {
      const view = item.dataset.view;
      switchView(view);
    });
  });

  // Filters
  document.querySelectorAll('.ak-filter').forEach(filter => {
    filter.addEventListener('click', () => {
      currentFilter = filter.dataset.filter;
      document.querySelectorAll('.ak-filter').forEach(f => f.classList.remove('active'));
      filter.classList.add('active');
      renderChainsList();
    });
  });

  // Search
  const searchInput = document.getElementById('searchInput');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      searchQuery = e.target.value.toLowerCase().trim();
      renderChainsList();
    });
  }

  // Modal close
  document.getElementById('closeModal').addEventListener('click', closeChainModal);
  document.getElementById('chainModal').addEventListener('click', (e) => {
    if (e.target.id === 'chainModal') closeChainModal();
  });

  // Reflection modal
  document.querySelectorAll('.ak-reflection-option').forEach(option => {
    option.addEventListener('click', () => {
      document.querySelectorAll('.ak-reflection-option').forEach(o => o.classList.remove('selected'));
      option.classList.add('selected');
      selectedSkipReason = option.dataset.reason;
      document.getElementById('reflectionFollowup').style.display = 'block';
    });
  });

  document.getElementById('rescheduleBtn').addEventListener('click', () => {
    document.getElementById('reflectionFollowup').style.display = 'none';
    document.getElementById('rescheduleForm').style.display = 'block';
  });

  document.getElementById('dismissBtn').addEventListener('click', async () => {
    await handleDismiss();
  });

  document.getElementById('confirmReschedule').addEventListener('click', async () => {
    await handleReschedule();
  });

  document.getElementById('reflectionModal').addEventListener('click', (e) => {
    if (e.target.id === 'reflectionModal') closeReflectionModal();
  });

  // Settings - Notifications toggle
  const notificationsToggle = document.getElementById('notificationsToggle');
  if (notificationsToggle) {
    notificationsToggle.addEventListener('change', async (e) => {
      await chrome.runtime.sendMessage({
        type: 'updateSettings',
        updates: { notificationsEnabled: e.target.checked }
      });
      showToast(e.target.checked ? 'Notifications enabled' : 'Notifications disabled');
    });
  }

  // Settings - Export
  const exportBtn = document.getElementById('exportBtn');
  if (exportBtn) {
    exportBtn.addEventListener('click', handleExport);
  }

  // Settings - Import
  const importInput = document.getElementById('importInput');
  if (importInput) {
    importInput.addEventListener('change', handleImport);
  }

  // Keyboard
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeChainModal();
      closeReflectionModal();
    }
  });
}

// Show toast notification
function showToast(message, type = 'success') {
  const existing = document.querySelector('.ak-toast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.className = `ak-toast ak-toast-${type}`;
  toast.textContent = message;
  document.body.appendChild(toast);

  requestAnimationFrame(() => {
    toast.classList.add('show');
  });

  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

// Export data handler
async function handleExport() {
  try {
    const response = await chrome.runtime.sendMessage({ type: 'exportData' });
    if (response.success) {
      const dataStr = JSON.stringify(response.data, null, 2);
      const blob = new Blob([dataStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);

      const a = document.createElement('a');
      a.href = url;
      a.download = `actionable-knowledge-backup-${new Date().toISOString().split('T')[0]}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      showToast('Data exported successfully!');
    }
  } catch (error) {
    console.error('Export error:', error);
    showToast('Failed to export data', 'error');
  }
}

// Import data handler
async function handleImport(e) {
  const file = e.target.files[0];
  if (!file) return;

  try {
    const text = await file.text();
    const data = JSON.parse(text);

    if (!data.chains || !Array.isArray(data.chains)) {
      throw new Error('Invalid backup file format');
    }

    await chrome.runtime.sendMessage({ type: 'importData', data });
    await loadData();
    renderCurrentView();
    showToast(`Imported ${data.chains.length} chains successfully!`);
  } catch (error) {
    console.error('Import error:', error);
    showToast('Failed to import: ' + error.message, 'error');
  }

  e.target.value = ''; // Reset file input
}

function switchView(view) {
  // Update nav
  document.querySelectorAll('.ak-nav-item').forEach(item => {
    item.classList.toggle('active', item.dataset.view === view);
  });
  
  // Update views
  document.querySelectorAll('.ak-view').forEach(v => {
    v.style.display = 'none';
  });
  document.getElementById(`${view}View`).style.display = 'block';
  
  // Render
  renderCurrentView(view);
}

function renderCurrentView(view) {
  const activeView = view || document.querySelector('.ak-nav-item.active')?.dataset.view || 'overview';

  switch (activeView) {
    case 'overview':
      renderOverview();
      break;
    case 'chains':
      renderChainsList();
      break;
    case 'analytics':
      renderAnalytics();
      break;
    case 'settings':
      renderSettings();
      break;
  }
}

function renderSettings() {
  // Update notifications toggle
  const notificationsToggle = document.getElementById('notificationsToggle');
  if (notificationsToggle && settings) {
    notificationsToggle.checked = settings.notificationsEnabled !== false;
  }
}

function renderOverview() {
  // Update date
  const now = new Date();
  document.getElementById('currentDate').textContent = now.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
  
  // Calculate stats
  const activeChains = chains.filter(c => c.status === 'active');
  const completedChains = chains.filter(c => c.status === 'completed');
  
  let pendingCount = 0;
  let overdueCount = 0;
  
  activeChains.forEach(chain => {
    chain.milestones.forEach(m => {
      if (m.status === 'pending') pendingCount++;
      if (m.status === 'overdue') overdueCount++;
    });
  });
  
  document.getElementById('statActive').textContent = activeChains.length;
  document.getElementById('statCompleted').textContent = completedChains.length;
  document.getElementById('statPending').textContent = pendingCount;
  document.getElementById('statOverdue').textContent = overdueCount;
  
  // Render this week's chains
  const weekChains = document.getElementById('weekChains');
  const thisWeekChains = getThisWeekChains();
  
  if (thisWeekChains.length === 0) {
    weekChains.innerHTML = `
      <div class="ak-empty-state">
        <svg class="ak-empty-state-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <circle cx="6" cy="12" r="3"/>
          <circle cx="18" cy="12" r="3"/>
          <line x1="9" y1="12" x2="15" y2="12"/>
        </svg>
        <p class="ak-empty-state-text">No chains with actions this week</p>
        <p class="ak-empty-state-hint">Highlight text on any page to create action chains</p>
      </div>
    `;
  } else {
    weekChains.innerHTML = thisWeekChains.map(chain => renderChainCard(chain)).join('');
    attachChainCardListeners();
  }
}

function getThisWeekChains() {
  const now = new Date();
  const startOfWeek = new Date(now);
  startOfWeek.setDate(now.getDate() - now.getDay());
  startOfWeek.setHours(0, 0, 0, 0);
  
  const endOfWeek = new Date(startOfWeek);
  endOfWeek.setDate(startOfWeek.getDate() + 7);
  
  return chains.filter(chain => {
    if (chain.status !== 'active') return false;
    
    return chain.milestones.some(m => {
      const dueDate = new Date(m.dueDate);
      return dueDate >= startOfWeek && dueDate < endOfWeek;
    });
  });
}

function renderChainsList() {
  const chainsList = document.getElementById('chainsList');

  let filteredChains = chains;

  // Apply status filter
  if (currentFilter !== 'all') {
    filteredChains = chains.filter(c => c.status === currentFilter);
  }

  // Apply search filter
  if (searchQuery) {
    filteredChains = filteredChains.filter(chain => {
      const textMatch = chain.highlightedText.toLowerCase().includes(searchQuery);
      const titleMatch = chain.sourceTitle?.toLowerCase().includes(searchQuery);
      const urlMatch = chain.sourceUrl?.toLowerCase().includes(searchQuery);
      const milestoneMatch = chain.milestones.some(m =>
        m.name.toLowerCase().includes(searchQuery) ||
        m.description.toLowerCase().includes(searchQuery)
      );
      return textMatch || titleMatch || urlMatch || milestoneMatch;
    });
  }

  if (filteredChains.length === 0) {
    const emptyMessage = searchQuery
      ? `No chains matching "${searchQuery}"`
      : `No ${currentFilter === 'all' ? '' : currentFilter} chains`;

    chainsList.innerHTML = `
      <div class="ak-empty-state">
        <svg class="ak-empty-state-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <circle cx="6" cy="12" r="3"/>
          <circle cx="18" cy="12" r="3"/>
          <line x1="9" y1="12" x2="15" y2="12"/>
        </svg>
        <p class="ak-empty-state-text">${emptyMessage}</p>
      </div>
    `;
  } else {
    // Sort by last updated
    filteredChains.sort((a, b) => new Date(b.lastUpdated) - new Date(a.lastUpdated));
    chainsList.innerHTML = filteredChains.map(chain => renderChainCard(chain)).join('');
    attachChainCardListeners();
  }
}

function renderChainCard(chain) {
  const completedCount = chain.milestones.filter(m => m.status === 'completed').length;
  const totalCount = chain.milestones.length;
  const progress = Math.round((completedCount / totalCount) * 100);
  
  const nextDue = getNextDueMilestone(chain);
  const isOverdue = nextDue && nextDue.status === 'overdue';
  
  const progressNodes = chain.milestones.map((m, i) => {
    const nodeClass = `ak-progress-node ${m.status} ${m.type}`;
    const connectorClass = i > 0 ? `ak-progress-connector ${chain.milestones[i-1].status === 'completed' ? 'completed' : ''}` : '';
    
    return `
      ${i > 0 ? `<div class="${connectorClass}"></div>` : ''}
      <div class="${nodeClass}">
        ${m.status === 'completed' ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
      </div>
    `;
  }).join('');
  
  const title = getChainTitle(chain);
  const sourceHost = new URL(chain.sourceUrl).hostname;
  
  return `
    <div class="ak-chain-card" data-chain-id="${chain.id}">
      <div class="ak-chain-card-header">
        <div class="ak-chain-card-title">${escapeHtml(title)}</div>
        <div class="ak-chain-card-meta">
          <span class="ak-chain-card-source">${sourceHost}</span>
        </div>
      </div>
      <div class="ak-chain-progress">${progressNodes}</div>
      <div class="ak-progress-bar">
        <div class="ak-progress-bar-fill" style="width: ${progress}%"></div>
      </div>
      <div class="ak-chain-card-footer">
        <span class="ak-chain-card-status ${chain.status}">${capitalize(chain.status)}</span>
        ${nextDue ? `
          <span class="ak-chain-card-due ${isOverdue ? 'overdue' : ''}">
            ${isOverdue ? 'Overdue: ' : 'Next: '}${formatDate(nextDue.dueDate)}
          </span>
        ` : ''}
      </div>
    </div>
  `;
}

function attachChainCardListeners() {
  document.querySelectorAll('.ak-chain-card').forEach(card => {
    card.addEventListener('click', () => {
      const chainId = card.dataset.chainId;
      const chain = chains.find(c => c.id === chainId);
      if (chain) {
        openChainDetail(chain);
      }
    });
  });
}

function renderAnalytics() {
  // Completion rate
  let totalMilestones = 0;
  let completedMilestones = 0;

  chains.forEach(chain => {
    chain.milestones.forEach(m => {
      totalMilestones++;
      if (m.status === 'completed') completedMilestones++;
    });
  });

  const completionRate = totalMilestones > 0
    ? Math.round((completedMilestones / totalMilestones) * 100)
    : 0;
  document.getElementById('completionRate').textContent = `${completionRate}%`;

  // Average duration
  const completedChains = chains.filter(c => c.status === 'completed');
  let avgDays = 0;

  if (completedChains.length > 0) {
    const totalDays = completedChains.reduce((sum, chain) => {
      const created = new Date(chain.createdAt);
      const updated = new Date(chain.lastUpdated);
      return sum + Math.ceil((updated - created) / (1000 * 60 * 60 * 24));
    }, 0);
    avgDays = Math.round(totalDays / completedChains.length);
  }

  document.getElementById('avgDuration').textContent = `${avgDays} days`;

  // Streak data
  const streakData = settings.learningData?.streakData || { currentStreak: 0, longestStreak: 0 };
  const currentStreakEl = document.getElementById('currentStreak');
  const longestStreakEl = document.getElementById('longestStreak');
  const streakFireEl = document.getElementById('streakFire');

  if (currentStreakEl) currentStreakEl.textContent = streakData.currentStreak || 0;
  if (longestStreakEl) longestStreakEl.textContent = streakData.longestStreak || 0;
  if (streakFireEl) {
    streakFireEl.style.display = streakData.currentStreak > 0 ? 'inline' : 'none';
  }

  // Skip reasons
  const skipReasons = settings.learningData?.reasonsForSkipping || {};
  const totalSkips = Object.values(skipReasons).reduce((a, b) => a + b, 0);

  const reasonLabels = {
    'too-busy': 'Too busy',
    'lost-interest': 'Lost interest',
    'too-hard': 'Too difficult',
    'unclear': 'Unclear',
    'other': 'Other'
  };

  const sortedReasons = Object.entries(skipReasons)
    .sort((a, b) => b[1] - a[1]);

  const skipReasonsEl = document.getElementById('skipReasons');

  if (totalSkips === 0) {
    skipReasonsEl.innerHTML = '<p style="color: var(--ak-gray); font-size: 13px;">No skip data yet</p>';
  } else {
    skipReasonsEl.innerHTML = sortedReasons.map(([reason, count]) => {
      const percentage = (count / totalSkips) * 100;
      return `
        <div class="ak-skip-reason">
          <span class="ak-skip-reason-label">${reasonLabels[reason] || reason}</span>
          <div class="ak-skip-reason-bar">
            <div class="ak-skip-reason-fill" style="width: ${percentage}%"></div>
          </div>
          <span class="ak-skip-reason-count">${count}</span>
        </div>
      `;
    }).join('');
  }
}

function openChainDetail(chain) {
  currentChain = chain;
  
  document.getElementById('modalTitle').textContent = 'Chain Details';
  
  const body = document.getElementById('modalBody');
  const footer = document.getElementById('modalFooter');
  
  const sourceHost = new URL(chain.sourceUrl).hostname;
  
  body.innerHTML = `
    <div class="ak-detail-highlight">${escapeHtml(chain.highlightedText)}</div>
    <div class="ak-detail-info">
      <span>Source: <a href="${chain.sourceUrl}" target="_blank">${sourceHost}</a></span>
      <span>Created: ${formatDate(chain.createdAt)}</span>
      <span>Type: ${capitalize(chain.actionType)}</span>
    </div>
    <div class="ak-detail-milestones">
      ${chain.milestones.map(m => renderDetailMilestone(m, chain)).join('')}
    </div>
  `;
  
  const isArchived = chain.status === 'archived';
  footer.innerHTML = `
    <div class="ak-modal-footer-left">
      <button class="ak-btn ak-btn-ghost ak-btn-small" id="duplicateChain" title="Duplicate chain">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
        </svg>
        Duplicate
      </button>
      ${isArchived ? `
        <button class="ak-btn ak-btn-ghost ak-btn-small" id="unarchiveChain">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="1 4 1 10 7 10"/>
            <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>
          </svg>
          Restore
        </button>
      ` : `
        <button class="ak-btn ak-btn-ghost ak-btn-small" id="archiveChain">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="21 8 21 21 3 21 3 8"/>
            <rect x="1" y="3" width="22" height="5"/>
            <line x1="10" y1="12" x2="14" y2="12"/>
          </svg>
          Archive
        </button>
      `}
      <button class="ak-btn ak-btn-danger ak-btn-small" id="deleteChain">Delete</button>
    </div>
    <button class="ak-btn ak-btn-secondary" id="closeDetailBtn">Close</button>
  `;
  
  // Attach milestone node click handlers
  body.querySelectorAll('.ak-detail-milestone-node').forEach(node => {
    node.addEventListener('click', async (e) => {
      e.stopPropagation();
      const milestoneId = node.dataset.milestoneId;
      const milestone = chain.milestones.find(m => m.id === milestoneId);
      
      if (milestone.status === 'pending' || milestone.status === 'overdue') {
        if (milestone.status === 'overdue') {
          currentMilestone = milestone;
          openReflectionModal();
        } else {
          await completeMilestone(chain.id, milestoneId);
        }
      }
    });
  });
  
  // Complete button handlers
  body.querySelectorAll('.ak-complete-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const milestoneId = btn.dataset.milestoneId;
      await completeMilestone(chain.id, milestoneId);
    });
  });
  
  // Skip button handlers
  body.querySelectorAll('.ak-skip-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const milestoneId = btn.dataset.milestoneId;
      currentMilestone = chain.milestones.find(m => m.id === milestoneId);
      openReflectionModal();
    });
  });
  
  footer.querySelector('#deleteChain').addEventListener('click', async () => {
    if (confirm('Are you sure you want to permanently delete this chain?')) {
      await deleteChain(chain.id);
    }
  });

  footer.querySelector('#duplicateChain')?.addEventListener('click', async () => {
    await handleDuplicate(chain.id);
  });

  footer.querySelector('#archiveChain')?.addEventListener('click', async () => {
    await handleArchive(chain.id);
  });

  footer.querySelector('#unarchiveChain')?.addEventListener('click', async () => {
    await handleUnarchive(chain.id);
  });

  footer.querySelector('#closeDetailBtn').addEventListener('click', closeChainModal);

  document.getElementById('chainModal').style.display = 'flex';
}

// Handle chain duplication
async function handleDuplicate(chainId) {
  try {
    const response = await chrome.runtime.sendMessage({
      type: 'duplicateChain',
      chainId
    });

    if (response.success) {
      closeChainModal();
      await loadData();
      renderCurrentView();
      showToast('Chain duplicated successfully!');

      // Open the new chain
      const newChain = chains.find(c => c.id === response.chain.id);
      if (newChain) {
        openChainDetail(newChain);
      }
    }
  } catch (error) {
    console.error('Error duplicating chain:', error);
    showToast('Failed to duplicate chain', 'error');
  }
}

// Handle chain archiving
async function handleArchive(chainId) {
  try {
    await chrome.runtime.sendMessage({
      type: 'archiveChain',
      chainId
    });

    closeChainModal();
    await loadData();
    renderCurrentView();
    showToast('Chain archived');
  } catch (error) {
    console.error('Error archiving chain:', error);
    showToast('Failed to archive chain', 'error');
  }
}

// Handle chain unarchiving
async function handleUnarchive(chainId) {
  try {
    await chrome.runtime.sendMessage({
      type: 'unarchiveChain',
      chainId
    });

    closeChainModal();
    await loadData();
    renderCurrentView();
    showToast('Chain restored');
  } catch (error) {
    console.error('Error restoring chain:', error);
    showToast('Failed to restore chain', 'error');
  }
}

function renderDetailMilestone(milestone, chain) {
  const isOverdue = milestone.status === 'overdue';
  const isPending = milestone.status === 'pending';
  const isCompleted = milestone.status === 'completed';
  const isDismissed = milestone.status === 'dismissed';
  
  return `
    <div class="ak-detail-milestone">
      <div class="ak-detail-milestone-node ${milestone.status} ${milestone.type}" 
           data-milestone-id="${milestone.id}"
           title="${isPending || isOverdue ? 'Click to complete' : ''}">
        ${isCompleted ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
      </div>
      <div class="ak-detail-milestone-content">
        <div class="ak-detail-milestone-header">
          <span class="ak-detail-milestone-type ${milestone.type}">${milestone.type}</span>
          <span class="ak-detail-milestone-name">${escapeHtml(milestone.name)}</span>
        </div>
        <div class="ak-detail-milestone-desc">${escapeHtml(milestone.description)}</div>
        <div class="ak-detail-milestone-date ${isOverdue ? 'overdue' : ''}">
          ${isOverdue ? 'Overdue: ' : 'Due: '}${formatDate(milestone.dueDate)}
          ${isCompleted && milestone.completedAt ? ` • Completed: ${formatDate(milestone.completedAt)}` : ''}
          ${isDismissed ? ' • Dismissed' : ''}
        </div>
        ${milestone.reflectionNote ? `<div class="ak-detail-milestone-note" style="margin-top: 8px; font-size: 12px; color: var(--ak-gray); font-style: italic;">Note: ${escapeHtml(milestone.reflectionNote)}</div>` : ''}
      </div>
      ${(isPending || isOverdue) && !isDismissed ? `
        <div class="ak-detail-milestone-actions">
          <button class="ak-btn ak-btn-primary ak-btn-small ak-complete-btn" data-milestone-id="${milestone.id}">Complete</button>
          <button class="ak-btn ak-btn-ghost ak-btn-small ak-skip-btn" data-milestone-id="${milestone.id}">Skip</button>
        </div>
      ` : ''}
    </div>
  `;
}

function closeChainModal() {
  document.getElementById('chainModal').style.display = 'none';
  currentChain = null;
}

function openReflectionModal() {
  selectedSkipReason = null;
  document.querySelectorAll('.ak-reflection-option').forEach(o => o.classList.remove('selected'));
  document.getElementById('reflectionFollowup').style.display = 'none';
  document.getElementById('rescheduleForm').style.display = 'none';
  document.getElementById('rescheduleWeeks').value = '2';
  document.getElementById('reflectionModal').style.display = 'flex';
}

function closeReflectionModal() {
  document.getElementById('reflectionModal').style.display = 'none';
  currentMilestone = null;
  selectedSkipReason = null;
}

async function completeMilestone(chainId, milestoneId) {
  try {
    await chrome.runtime.sendMessage({
      type: 'updateMilestone',
      chainId,
      milestoneId,
      updates: {
        status: 'completed',
        completedAt: new Date().toISOString()
      }
    });

    // Update streak
    await chrome.runtime.sendMessage({ type: 'updateStreak' });

    await loadData();

    if (currentChain) {
      currentChain = chains.find(c => c.id === currentChain.id);
      if (currentChain) {
        openChainDetail(currentChain);
      }
    }

    renderCurrentView();
    showToast('Milestone completed! 🎉');
  } catch (error) {
    console.error('Error completing milestone:', error);
    showToast('Failed to complete milestone', 'error');
  }
}

async function handleDismiss() {
  if (!currentChain || !currentMilestone || !selectedSkipReason) return;

  try {
    // Record skip reason
    await chrome.runtime.sendMessage({
      type: 'recordSkipReason',
      reason: selectedSkipReason
    });

    // Update milestone
    await chrome.runtime.sendMessage({
      type: 'updateMilestone',
      chainId: currentChain.id,
      milestoneId: currentMilestone.id,
      updates: {
        status: 'dismissed',
        reflectionNote: `Skipped: ${selectedSkipReason}`
      }
    });

    closeReflectionModal();
    await loadData();

    currentChain = chains.find(c => c.id === currentChain.id);
    if (currentChain) {
      openChainDetail(currentChain);
    }

    renderCurrentView();
    showToast('Milestone dismissed');
  } catch (error) {
    console.error('Error dismissing milestone:', error);
    showToast('Failed to dismiss milestone', 'error');
  }
}

async function handleReschedule() {
  if (!currentChain || !currentMilestone || !selectedSkipReason) return;

  const weeks = parseInt(document.getElementById('rescheduleWeeks').value) || 2;
  const newDueDate = new Date();
  newDueDate.setDate(newDueDate.getDate() + (weeks * 7));

  try {
    // Record skip reason
    await chrome.runtime.sendMessage({
      type: 'recordSkipReason',
      reason: selectedSkipReason
    });

    // Update milestone
    await chrome.runtime.sendMessage({
      type: 'updateMilestone',
      chainId: currentChain.id,
      milestoneId: currentMilestone.id,
      updates: {
        status: 'pending',
        dueDate: newDueDate.toISOString(),
        reflectionNote: `Rescheduled: ${selectedSkipReason}`
      }
    });

    closeReflectionModal();
    await loadData();

    currentChain = chains.find(c => c.id === currentChain.id);
    if (currentChain) {
      openChainDetail(currentChain);
    }

    renderCurrentView();
    showToast(`Rescheduled to ${weeks} week${weeks > 1 ? 's' : ''} from now`);
  } catch (error) {
    console.error('Error rescheduling milestone:', error);
    showToast('Failed to reschedule milestone', 'error');
  }
}

async function deleteChain(chainId) {
  try {
    await chrome.runtime.sendMessage({
      type: 'deleteChain',
      chainId
    });

    closeChainModal();
    await loadData();
    renderCurrentView();
    showToast('Chain deleted');
  } catch (error) {
    console.error('Error deleting chain:', error);
    showToast('Failed to delete chain', 'error');
  }
}

// Utility functions
function getChainTitle(chain) {
  const text = chain.highlightedText;
  if (text.length <= 80) return text;
  return text.substring(0, 80) + '...';
}

function getNextDueMilestone(chain) {
  const pending = chain.milestones.filter(m => 
    m.status === 'pending' || m.status === 'overdue'
  );
  
  if (pending.length === 0) return null;
  
  pending.sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));
  return pending[0];
}

function formatDate(dateStr) {
  const date = new Date(dateStr);
  const now = new Date();
  const diff = date - now;
  const days = Math.ceil(diff / (1000 * 60 * 60 * 24));
  
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  if (days > 0 && days < 7) return `In ${days} days`;
  if (days < 0 && days > -7) return `${Math.abs(days)} days ago`;
  
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric'
  });
}

function capitalize(str) {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}
