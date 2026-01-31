// Actionable Knowledge - Background Service Worker
// Handles chain storage, alarms, message passing, context menus, and notifications

// Initialize extension on install
chrome.runtime.onInstalled.addListener(async () => {
  console.log('Actionable Knowledge extension installed');

  // Initialize storage with defaults
  const { chains, settings } = await chrome.storage.local.get(['chains', 'settings']);

  if (!chains) {
    await chrome.storage.local.set({ chains: [] });
  }

  if (!settings) {
    await chrome.storage.local.set({
      settings: {
        maxHighlightsPerArticle: 3,
        defaultTemplate: 'hypothesis-action-reflection',
        notificationsEnabled: true,
        learningData: {
          reasonsForSkipping: {
            'too-busy': 0,
            'lost-interest': 0,
            'too-hard': 0,
            'unclear': 0,
            'other': 0
          },
          streakData: {
            currentStreak: 0,
            longestStreak: 0,
            lastCompletionDate: null
          }
        }
      }
    });
  }

  // Create context menu for text selection
  chrome.contextMenus.create({
    id: 'createActionChain',
    title: 'Create Action Chain',
    contexts: ['selection']
  });

  // Create daily alarm for overdue checks (runs every 6 hours for better coverage)
  chrome.alarms.create('checkOverdue', {
    periodInMinutes: 360 // Every 6 hours
  });

  // Create alarm for daily notifications
  chrome.alarms.create('dailyReminder', {
    periodInMinutes: 1440 // Once per day
  });

  // Also run immediately on install
  checkOverdueMilestones();
});

// Handle context menu clicks
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'createActionChain' && info.selectionText) {
    // Send message to content script to open modal with selected text
    chrome.tabs.sendMessage(tab.id, {
      type: 'openModalWithText',
      text: info.selectionText.trim()
    });
  }
});

// Handle alarms
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'checkOverdue') {
    checkOverdueMilestones();
  } else if (alarm.name === 'dailyReminder') {
    sendDailyReminder();
  }
});

// Send daily reminder notification
async function sendDailyReminder() {
  const { settings, chains } = await chrome.storage.local.get(['settings', 'chains']);

  if (!settings?.notificationsEnabled || !chains || chains.length === 0) return;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);

  let overdueCount = 0;
  let dueTodayCount = 0;

  chains.forEach(chain => {
    if (chain.status !== 'active') return;
    chain.milestones.forEach(m => {
      if (m.status === 'overdue') overdueCount++;
      else if (m.status === 'pending') {
        const dueDate = new Date(m.dueDate);
        dueDate.setHours(0, 0, 0, 0);
        if (dueDate.getTime() === today.getTime()) dueTodayCount++;
      }
    });
  });

  if (overdueCount > 0 || dueTodayCount > 0) {
    let message = '';
    if (overdueCount > 0 && dueTodayCount > 0) {
      message = `You have ${overdueCount} overdue and ${dueTodayCount} due today!`;
    } else if (overdueCount > 0) {
      message = `You have ${overdueCount} overdue milestone${overdueCount > 1 ? 's' : ''}!`;
    } else {
      message = `You have ${dueTodayCount} milestone${dueTodayCount > 1 ? 's' : ''} due today!`;
    }

    chrome.notifications.create('dailyReminder', {
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      title: 'Actionable Knowledge',
      message: message,
      priority: 1
    });
  }
}

// Handle notification clicks
chrome.notifications.onClicked.addListener((notificationId) => {
  chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html') });
  chrome.notifications.clear(notificationId);
});

// Handle keyboard shortcuts
chrome.commands.onCommand.addListener((command) => {
  if (command === 'open-dashboard') {
    chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html') });
  }
});

// Check for overdue milestones
async function checkOverdueMilestones() {
  const { chains } = await chrome.storage.local.get('chains');
  if (!chains || chains.length === 0) return;
  
  const now = new Date();
  let updated = false;
  
  const updatedChains = chains.map(chain => {
    if (chain.status !== 'active') return chain;
    
    const updatedMilestones = chain.milestones.map(milestone => {
      if (milestone.status === 'pending') {
        const dueDate = new Date(milestone.dueDate);
        if (dueDate < now) {
          updated = true;
          return { ...milestone, status: 'overdue' };
        }
      }
      return milestone;
    });
    
    return { ...chain, milestones: updatedMilestones, lastUpdated: now.toISOString() };
  });
  
  if (updated) {
    await chrome.storage.local.set({ chains: updatedChains });
    console.log('Updated overdue milestones');
  }
}

// Generate UUID
function generateUUID() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

// Handle messages from content script and popup
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender, sendResponse);
  return true; // Keep channel open for async response
});

async function handleMessage(message, sender, sendResponse) {
  try {
    switch (message.type) {
      case 'createChain':
        const newChain = await createChain(message.data);
        sendResponse({ success: true, chain: newChain });
        break;
        
      case 'updateChain':
        const updatedChain = await updateChain(message.chainId, message.updates);
        sendResponse({ success: true, chain: updatedChain });
        break;
        
      case 'updateMilestone':
        const result = await updateMilestone(message.chainId, message.milestoneId, message.updates);
        sendResponse({ success: true, chain: result });
        break;
        
      case 'getChains':
        const { chains } = await chrome.storage.local.get('chains');
        sendResponse({ success: true, chains: chains || [] });
        break;
        
      case 'getSettings':
        const { settings } = await chrome.storage.local.get('settings');
        sendResponse({ success: true, settings });
        break;
        
      case 'updateSettings':
        await updateSettings(message.updates);
        sendResponse({ success: true });
        break;
        
      case 'recordSkipReason':
        await recordSkipReason(message.reason);
        sendResponse({ success: true });
        break;
        
      case 'deleteChain':
        await deleteChain(message.chainId);
        sendResponse({ success: true });
        break;

      case 'archiveChain':
        const archivedChain = await archiveChain(message.chainId);
        sendResponse({ success: true, chain: archivedChain });
        break;

      case 'unarchiveChain':
        const unarchivedChain = await unarchiveChain(message.chainId);
        sendResponse({ success: true, chain: unarchivedChain });
        break;

      case 'duplicateChain':
        const duplicatedChain = await duplicateChain(message.chainId);
        sendResponse({ success: true, chain: duplicatedChain });
        break;

      case 'exportData':
        const exportData = await getExportData();
        sendResponse({ success: true, data: exportData });
        break;

      case 'importData':
        await importData(message.data);
        sendResponse({ success: true });
        break;

      case 'updateStreak':
        await updateStreak();
        sendResponse({ success: true });
        break;

      default:
        sendResponse({ success: false, error: 'Unknown message type' });
    }
  } catch (error) {
    console.error('Error handling message:', error);
    sendResponse({ success: false, error: error.message });
  }
}

// Create a new chain
async function createChain(data) {
  const { chains } = await chrome.storage.local.get('chains');
  const now = new Date().toISOString();
  
  const newChain = {
    id: generateUUID(),
    highlightedText: data.highlightedText,
    sourceUrl: data.sourceUrl,
    sourceTitle: data.sourceTitle,
    actionType: data.actionType,
    timeframe: data.timeframe,
    milestones: data.milestones.map(m => ({
      id: generateUUID(),
      name: m.name,
      type: m.type,
      description: m.description,
      dueDate: m.dueDate,
      status: 'pending',
      completedAt: null,
      reflectionNote: null
    })),
    createdAt: now,
    lastUpdated: now,
    status: 'active'
  };
  
  const updatedChains = [...(chains || []), newChain];
  await chrome.storage.local.set({ chains: updatedChains });
  
  return newChain;
}

// Update an existing chain
async function updateChain(chainId, updates) {
  const { chains } = await chrome.storage.local.get('chains');
  
  const updatedChains = chains.map(chain => {
    if (chain.id === chainId) {
      return {
        ...chain,
        ...updates,
        lastUpdated: new Date().toISOString()
      };
    }
    return chain;
  });
  
  await chrome.storage.local.set({ chains: updatedChains });
  return updatedChains.find(c => c.id === chainId);
}

// Update a specific milestone
async function updateMilestone(chainId, milestoneId, updates) {
  const { chains } = await chrome.storage.local.get('chains');
  
  const updatedChains = chains.map(chain => {
    if (chain.id === chainId) {
      const updatedMilestones = chain.milestones.map(m => {
        if (m.id === milestoneId) {
          return { ...m, ...updates };
        }
        return m;
      });
      
      // Check if all milestones are completed or dismissed
      const allDone = updatedMilestones.every(
        m => m.status === 'completed' || m.status === 'dismissed'
      );
      
      return {
        ...chain,
        milestones: updatedMilestones,
        status: allDone ? 'completed' : chain.status,
        lastUpdated: new Date().toISOString()
      };
    }
    return chain;
  });
  
  await chrome.storage.local.set({ chains: updatedChains });
  return updatedChains.find(c => c.id === chainId);
}

// Record skip reason for analytics
async function recordSkipReason(reason) {
  const { settings } = await chrome.storage.local.get('settings');
  
  if (settings.learningData.reasonsForSkipping[reason] !== undefined) {
    settings.learningData.reasonsForSkipping[reason]++;
  } else {
    settings.learningData.reasonsForSkipping['other']++;
  }
  
  await chrome.storage.local.set({ settings });
}

// Update settings
async function updateSettings(updates) {
  const { settings } = await chrome.storage.local.get('settings');
  const updatedSettings = { ...settings, ...updates };
  await chrome.storage.local.set({ settings: updatedSettings });
}

// Delete a chain
async function deleteChain(chainId) {
  const { chains } = await chrome.storage.local.get('chains');
  const updatedChains = chains.filter(c => c.id !== chainId);
  await chrome.storage.local.set({ chains: updatedChains });
}

// Archive a chain (soft delete)
async function archiveChain(chainId) {
  const { chains } = await chrome.storage.local.get('chains');

  const updatedChains = chains.map(chain => {
    if (chain.id === chainId) {
      return {
        ...chain,
        status: 'archived',
        archivedAt: new Date().toISOString(),
        lastUpdated: new Date().toISOString()
      };
    }
    return chain;
  });

  await chrome.storage.local.set({ chains: updatedChains });
  return updatedChains.find(c => c.id === chainId);
}

// Unarchive a chain
async function unarchiveChain(chainId) {
  const { chains } = await chrome.storage.local.get('chains');

  const updatedChains = chains.map(chain => {
    if (chain.id === chainId) {
      const { archivedAt, ...rest } = chain;
      return {
        ...rest,
        status: 'active',
        lastUpdated: new Date().toISOString()
      };
    }
    return chain;
  });

  await chrome.storage.local.set({ chains: updatedChains });
  return updatedChains.find(c => c.id === chainId);
}

// Duplicate a chain
async function duplicateChain(chainId) {
  const { chains } = await chrome.storage.local.get('chains');
  const original = chains.find(c => c.id === chainId);

  if (!original) throw new Error('Chain not found');

  const now = new Date();
  const today = new Date();

  // Calculate new due dates based on original intervals
  const originalDueDates = original.milestones.map(m => new Date(m.dueDate));
  const firstDueDate = new Date(Math.min(...originalDueDates));

  const newChain = {
    ...original,
    id: generateUUID(),
    highlightedText: original.highlightedText + ' (Copy)',
    createdAt: now.toISOString(),
    lastUpdated: now.toISOString(),
    status: 'active',
    milestones: original.milestones.map(m => {
      const originalDue = new Date(m.dueDate);
      const daysDiff = Math.ceil((originalDue - firstDueDate) / (1000 * 60 * 60 * 24));
      const newDueDate = new Date(today);
      newDueDate.setDate(newDueDate.getDate() + daysDiff + 7); // Start next week

      return {
        ...m,
        id: generateUUID(),
        status: 'pending',
        completedAt: null,
        reflectionNote: null,
        dueDate: newDueDate.toISOString()
      };
    })
  };

  const updatedChains = [...chains, newChain];
  await chrome.storage.local.set({ chains: updatedChains });
  return newChain;
}

// Export all data
async function getExportData() {
  const { chains, settings } = await chrome.storage.local.get(['chains', 'settings']);
  return {
    version: '1.0',
    exportedAt: new Date().toISOString(),
    chains: chains || [],
    settings: settings || {}
  };
}

// Import data
async function importData(data) {
  if (!data || !data.chains) throw new Error('Invalid import data');

  const { chains: existingChains } = await chrome.storage.local.get('chains');

  // Merge chains, avoiding duplicates by ID
  const existingIds = new Set((existingChains || []).map(c => c.id));
  const newChains = data.chains.filter(c => !existingIds.has(c.id));

  const mergedChains = [...(existingChains || []), ...newChains];
  await chrome.storage.local.set({ chains: mergedChains });

  // Optionally merge settings (only learning data)
  if (data.settings?.learningData) {
    const { settings } = await chrome.storage.local.get('settings');
    if (settings && data.settings.learningData.reasonsForSkipping) {
      Object.keys(data.settings.learningData.reasonsForSkipping).forEach(key => {
        if (settings.learningData.reasonsForSkipping[key] !== undefined) {
          settings.learningData.reasonsForSkipping[key] += data.settings.learningData.reasonsForSkipping[key];
        }
      });
      await chrome.storage.local.set({ settings });
    }
  }
}

// Update streak data when a milestone is completed
async function updateStreak() {
  const { settings } = await chrome.storage.local.get('settings');

  if (!settings.learningData.streakData) {
    settings.learningData.streakData = {
      currentStreak: 0,
      longestStreak: 0,
      lastCompletionDate: null
    };
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayStr = today.toISOString().split('T')[0];

  const lastDate = settings.learningData.streakData.lastCompletionDate;

  if (lastDate === todayStr) {
    // Already updated today
    return;
  }

  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStr = yesterday.toISOString().split('T')[0];

  if (lastDate === yesterdayStr) {
    // Continuing streak
    settings.learningData.streakData.currentStreak++;
  } else {
    // Streak broken or first completion
    settings.learningData.streakData.currentStreak = 1;
  }

  settings.learningData.streakData.lastCompletionDate = todayStr;
  settings.learningData.streakData.longestStreak = Math.max(
    settings.learningData.streakData.longestStreak,
    settings.learningData.streakData.currentStreak
  );

  await chrome.storage.local.set({ settings });
}
