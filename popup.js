// Actionable Knowledge - Popup Script

document.addEventListener('DOMContentLoaded', init);

async function init() {
  await loadData();
  setupEventListeners();
}

function setupEventListeners() {
  // Refresh button
  document.getElementById('refreshBtn').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.classList.add('spinning');
    await loadData();
    setTimeout(() => btn.classList.remove('spinning'), 600);
  });
  
  // Dashboard link - open in new tab
  document.getElementById('dashboardLink').addEventListener('click', (e) => {
    e.preventDefault();
    chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html') });
  });
}

async function loadData() {
  try {
    const response = await chrome.runtime.sendMessage({ type: 'getChains' });
    if (response.success) {
      renderData(response.chains);
    }
  } catch (error) {
    console.error('Error loading data:', error);
  }
}

function renderData(chains) {
  const activeChains = chains.filter(c => c.status === 'active');
  const completedChains = chains.filter(c => c.status === 'completed');
  
  // Calculate stats
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  
  let todayItems = [];
  let overdueCount = 0;
  let completedTodayCount = 0;
  
  activeChains.forEach(chain => {
    chain.milestones.forEach(milestone => {
      const dueDate = new Date(milestone.dueDate);
      dueDate.setHours(0, 0, 0, 0);
      
      if (milestone.status === 'overdue') {
        overdueCount++;
        todayItems.push({ ...milestone, chainTitle: getChainTitle(chain), chainId: chain.id });
      } else if (milestone.status === 'pending' && dueDate.getTime() === today.getTime()) {
        todayItems.push({ ...milestone, chainTitle: getChainTitle(chain), chainId: chain.id, isDueToday: true });
      }
      
      if (milestone.status === 'completed' && milestone.completedAt) {
        const completedDate = new Date(milestone.completedAt);
        completedDate.setHours(0, 0, 0, 0);
        if (completedDate.getTime() === today.getTime()) {
          completedTodayCount++;
        }
      }
    });
  });
  
  // Update stats
  document.getElementById('activeCount').textContent = activeChains.length;
  document.getElementById('todayCount').textContent = todayItems.length;
  document.getElementById('completedCount').textContent = completedTodayCount;
  
  // Show/hide sections based on data
  const todaySection = document.getElementById('todaySection');
  const emptyState = document.getElementById('emptyState');
  const todayList = document.getElementById('todayList');
  
  if (activeChains.length === 0) {
    todaySection.style.display = 'none';
    emptyState.style.display = 'flex';
  } else {
    todaySection.style.display = 'block';
    emptyState.style.display = 'none';
    
    if (todayItems.length === 0) {
      todayList.innerHTML = '<div class="ak-no-today">No actions due today! 🎉</div>';
    } else {
      // Sort: overdue first, then by due date
      todayItems.sort((a, b) => {
        if (a.status === 'overdue' && b.status !== 'overdue') return -1;
        if (a.status !== 'overdue' && b.status === 'overdue') return 1;
        return new Date(a.dueDate) - new Date(b.dueDate);
      });
      
      todayList.innerHTML = todayItems.map(item => `
        <div class="ak-today-item" data-chain-id="${item.chainId}" data-milestone-id="${item.id}">
          <div class="ak-today-node ${item.status} ${item.type}"></div>
          <div class="ak-today-content">
            <div class="ak-today-name">${escapeHtml(item.name)}</div>
            <div class="ak-today-chain">${escapeHtml(item.chainTitle)}</div>
          </div>
          ${item.status === 'overdue' 
            ? '<span class="ak-today-status overdue">Overdue</span>' 
            : item.isDueToday 
              ? '<span class="ak-today-status due-today">Today</span>'
              : ''}
        </div>
      `).join('');
      
      // Add click handlers to open dashboard with specific chain
      todayList.querySelectorAll('.ak-today-item').forEach(item => {
        item.addEventListener('click', () => {
          const chainId = item.dataset.chainId;
          chrome.tabs.create({ 
            url: chrome.runtime.getURL(`dashboard.html?chain=${chainId}`) 
          });
        });
      });
    }
  }
}

function getChainTitle(chain) {
  // Use first 50 chars of highlighted text as title
  const text = chain.highlightedText;
  if (text.length <= 50) return text;
  return text.substring(0, 50) + '...';
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}
