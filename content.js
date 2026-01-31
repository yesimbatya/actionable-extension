// Actionable Knowledge - Content Script
// Handles highlight capture, popup UI, and chain creation flow

(function() {
  'use strict';
  
  // State management
  let savedHighlights = [];
  let currentPopup = null;
  let currentModal = null;
  let savedBadge = null;
  let currentStep = 1;
  let selectedActionType = null;
  let generatedMilestones = [];
  let currentTimeframe = 4;
  
  const MAX_HIGHLIGHTS_PER_ARTICLE = 3;
  const MIN_SELECTION_LENGTH = 10;
  const MAX_SELECTION_LENGTH = 1000;
  
  // Initialize
  init();

  function init() {
    document.addEventListener('mouseup', handleSelection);
    document.addEventListener('touchend', handleSelection);
    document.addEventListener('click', handleClickOutside);
    document.addEventListener('keydown', handleKeydown);

    // Listen for messages from background script (context menu)
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (message.type === 'openModalWithText') {
        const text = message.text;
        if (text && text.length >= MIN_SELECTION_LENGTH && text.length <= MAX_SELECTION_LENGTH) {
          showModal(text);
        } else if (text && text.length < MIN_SELECTION_LENGTH) {
          showToast('Selection too short (minimum 10 characters)');
        } else if (text && text.length > MAX_SELECTION_LENGTH) {
          showToast('Selection too long (maximum 1000 characters)');
        }
        sendResponse({ success: true });
      }
      return true;
    });
  }

  // Show toast notification
  function showToast(message, duration = 3000) {
    const existing = document.querySelector('.ak-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.className = 'ak-toast';
    toast.textContent = message;
    document.body.appendChild(toast);

    // Trigger animation
    requestAnimationFrame(() => {
      toast.classList.add('show');
    });

    setTimeout(() => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 300);
    }, duration);
  }
  
  // Handle text selection
  function handleSelection(e) {
    // Ignore if clicking inside our UI
    if (e.target.closest('.ak-highlight-popup') || 
        e.target.closest('.ak-modal-overlay') ||
        e.target.closest('.ak-saved-badge')) {
      return;
    }
    
    // Small delay to let selection finalize
    setTimeout(() => {
      const selection = window.getSelection();
      const selectedText = selection.toString().trim();
      
      // Validate selection length
      if (selectedText.length < MIN_SELECTION_LENGTH || 
          selectedText.length > MAX_SELECTION_LENGTH) {
        return;
      }
      
      // Check if we've hit the highlight limit
      if (savedHighlights.length >= MAX_HIGHLIGHTS_PER_ARTICLE) {
        showPopupLimitReached(e);
        return;
      }
      
      // Get selection position
      const range = selection.getRangeAt(0);
      const rect = range.getBoundingClientRect();
      
      showHighlightPopup(selectedText, rect);
    }, 10);
  }
  
  // Show popup near selection
  function showHighlightPopup(text, rect) {
    removePopup();
    
    const popup = document.createElement('div');
    popup.className = 'ak-highlight-popup';
    popup.innerHTML = `
      <button class="ak-btn-primary" data-action="create">Create Action Chain</button>
      <button class="ak-btn-secondary" data-action="save">Save for Combine</button>
    `;
    
    // Position popup above selection
    const top = window.scrollY + rect.top - 50;
    const left = window.scrollX + rect.left + (rect.width / 2) - 120;
    
    popup.style.top = `${Math.max(10, top)}px`;
    popup.style.left = `${Math.max(10, left)}px`;
    
    // Handle button clicks
    popup.addEventListener('click', (e) => {
      const action = e.target.dataset.action;
      if (action === 'create') {
        if (savedHighlights.length > 0) {
          // Combine with saved highlights
          savedHighlights.push(text);
          showModal(savedHighlights.join('\n\n---\n\n'));
          savedHighlights = [];
          updateSavedBadge();
        } else {
          showModal(text);
        }
        removePopup();
      } else if (action === 'save') {
        savedHighlights.push(text);
        updateSavedBadge();
        removePopup();
        window.getSelection().removeAllRanges();
      }
    });
    
    document.body.appendChild(popup);
    currentPopup = popup;
  }
  
  // Show limit reached popup
  function showPopupLimitReached(e) {
    removePopup();
    
    const popup = document.createElement('div');
    popup.className = 'ak-highlight-popup';
    popup.innerHTML = `
      <span style="color: var(--ak-gray); font-size: 13px;">
        Highlight limit reached (${MAX_HIGHLIGHTS_PER_ARTICLE} per article)
      </span>
    `;
    
    popup.style.top = `${e.pageY - 40}px`;
    popup.style.left = `${e.pageX - 100}px`;
    
    document.body.appendChild(popup);
    currentPopup = popup;
    
    setTimeout(removePopup, 2000);
  }
  
  // Update saved highlights badge
  function updateSavedBadge() {
    if (savedBadge) {
      savedBadge.remove();
      savedBadge = null;
    }
    
    if (savedHighlights.length === 0) return;
    
    const badge = document.createElement('div');
    badge.className = 'ak-saved-badge';
    badge.innerHTML = `
      <span>Saved highlights</span>
      <span class="ak-saved-badge-count">${savedHighlights.length}</span>
      <button data-action="combine">Combine & Create</button>
      <button data-action="clear">Clear</button>
    `;
    
    badge.addEventListener('click', (e) => {
      const action = e.target.dataset.action;
      if (action === 'combine') {
        showModal(savedHighlights.join('\n\n---\n\n'));
        savedHighlights = [];
        updateSavedBadge();
      } else if (action === 'clear') {
        savedHighlights = [];
        updateSavedBadge();
      }
    });
    
    document.body.appendChild(badge);
    savedBadge = badge;
  }
  
  // Remove popup
  function removePopup() {
    if (currentPopup) {
      currentPopup.remove();
      currentPopup = null;
    }
  }
  
  // Handle clicks outside popup
  function handleClickOutside(e) {
    if (currentPopup && !currentPopup.contains(e.target)) {
      removePopup();
    }
  }
  
  // Handle keyboard events
  function handleKeydown(e) {
    if (e.key === 'Escape') {
      removePopup();
      closeModal();
    }
  }
  
  // Show modal
  function showModal(highlightedText) {
    removePopup();
    
    // Reset state
    currentStep = 1;
    selectedActionType = null;
    generatedMilestones = [];
    currentTimeframe = 4;
    
    const overlay = document.createElement('div');
    overlay.className = 'ak-modal-overlay';
    
    const modal = document.createElement('div');
    modal.className = 'ak-modal';
    modal.dataset.highlightedText = highlightedText;
    
    modal.innerHTML = getModalContent(highlightedText);
    
    overlay.appendChild(modal);
    document.body.appendChild(overlay);
    currentModal = overlay;
    
    // Prevent body scroll
    document.body.style.overflow = 'hidden';
    
    // Setup event listeners
    setupModalListeners(modal, highlightedText);
  }
  
  // Get modal content based on current step
  function getModalContent(highlightedText) {
    const steps = [
      { label: 'Review', active: currentStep === 1, completed: currentStep > 1 },
      { label: 'Type', active: currentStep === 2, completed: currentStep > 2 },
      { label: 'Customize', active: currentStep === 3, completed: currentStep > 3 },
      { label: 'Done', active: currentStep === 4, completed: false }
    ];
    
    const stepsHtml = steps.map((s, i) => 
      `<div class="ak-step ${s.active ? 'active' : ''} ${s.completed ? 'completed' : ''}"></div>`
    ).join('');
    
    let bodyContent = '';
    let footerContent = '';
    
    switch (currentStep) {
      case 1:
        bodyContent = `
          <div class="ak-steps">${stepsHtml}</div>
          <div class="ak-highlight-display">${escapeHtml(highlightedText)}</div>
          <p style="color: var(--ak-gray); font-size: 13px; margin: 0;">
            This text will be transformed into an actionable chain. You can edit milestones in the next steps.
          </p>
        `;
        footerContent = `
          <button class="ak-btn ak-btn-ghost" data-action="cancel">Cancel</button>
          <button class="ak-btn ak-btn-primary" data-action="next">Continue</button>
        `;
        break;
        
      case 2:
        bodyContent = `
          <div class="ak-steps">${stepsHtml}</div>
          <h3 style="margin: 0 0 16px; font-size: 16px; font-weight: 500; color: var(--ak-primary);">
            What type of action is this?
          </h3>
          <div class="ak-action-types">
            <div class="ak-action-type ${selectedActionType === 'specific' ? 'selected' : ''}" data-type="specific">
              <div class="ak-action-type-icon">🎯</div>
              <div class="ak-action-type-title">Specific Task</div>
              <div class="ak-action-type-desc">One-time actionable goal</div>
            </div>
            <div class="ak-action-type ${selectedActionType === 'habit' ? 'selected' : ''}" data-type="habit">
              <div class="ak-action-type-icon">🔄</div>
              <div class="ak-action-type-title">Habit Formation</div>
              <div class="ak-action-type-desc">Repeated practice over time</div>
            </div>
          </div>
        `;
        footerContent = `
          <button class="ak-btn ak-btn-ghost" data-action="back">Back</button>
          <button class="ak-btn ak-btn-primary" data-action="generate" ${!selectedActionType ? 'disabled' : ''}>
            Generate Milestones
          </button>
        `;
        break;
        
      case 2.5: // Loading state
        bodyContent = `
          <div class="ak-steps">${stepsHtml}</div>
          <div class="ak-loading">
            <div class="ak-spinner"></div>
            <div class="ak-loading-text">Generating action chain...</div>
          </div>
        `;
        footerContent = '';
        break;
        
      case 3:
        const chainPreview = generatedMilestones.map((m, i) => `
          <div class="ak-chain-node ${m.type}"></div>
          ${i < generatedMilestones.length - 1 ? '<div class="ak-chain-connector"></div>' : ''}
        `).join('');
        
        const milestonesHtml = generatedMilestones.map((m, i) => `
          <div class="ak-milestone" data-index="${i}">
            <div class="ak-milestone-header">
              <span class="ak-milestone-type ${m.type}">${m.type}</span>
              <input type="text" class="ak-milestone-name" value="${escapeHtml(m.name)}" data-field="name">
            </div>
            <textarea class="ak-milestone-desc" rows="2" data-field="description">${escapeHtml(m.description)}</textarea>
            <div class="ak-milestone-date">
              <label>Due:</label>
              <input type="date" value="${m.dueDate.split('T')[0]}" data-field="dueDate">
            </div>
          </div>
        `).join('');
        
        bodyContent = `
          <div class="ak-steps">${stepsHtml}</div>
          <div class="ak-chain-preview">${chainPreview}</div>
          <div class="ak-timeframe">
            <div class="ak-timeframe-header">
              <span class="ak-timeframe-label">Timeframe</span>
              <span class="ak-timeframe-value">${currentTimeframe} weeks</span>
            </div>
            <input type="range" class="ak-timeframe-slider" min="1" max="12" value="${currentTimeframe}">
          </div>
          <div class="ak-milestones">${milestonesHtml}</div>
        `;
        footerContent = `
          <button class="ak-btn ak-btn-ghost" data-action="back-to-type">Back</button>
          <button class="ak-btn ak-btn-primary" data-action="create">Create Chain</button>
        `;
        break;
        
      case 4:
        bodyContent = `
          <div class="ak-success">
            <div class="ak-success-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3">
                <polyline points="20 6 9 17 4 12"></polyline>
              </svg>
            </div>
            <div class="ak-success-title">Action Chain Created!</div>
            <div class="ak-success-text">
              Track your progress in the extension popup or dashboard.
            </div>
          </div>
        `;
        footerContent = `
          <button class="ak-btn ak-btn-primary" data-action="close">Done</button>
        `;
        break;
    }
    
    return `
      <div class="ak-modal-header">
        <h2>Create Action Chain</h2>
        <button class="ak-modal-close" data-action="close">&times;</button>
      </div>
      <div class="ak-modal-body">${bodyContent}</div>
      ${footerContent ? `<div class="ak-modal-footer">${footerContent}</div>` : ''}
    `;
  }
  
  // Setup modal event listeners
  function setupModalListeners(modal, highlightedText) {
    modal.addEventListener('click', async (e) => {
      const action = e.target.dataset.action;
      const type = e.target.dataset.type || e.target.closest('[data-type]')?.dataset.type;
      
      if (type) {
        selectedActionType = type;
        updateModal(modal, highlightedText);
      }
      
      switch (action) {
        case 'cancel':
        case 'close':
          closeModal();
          break;
          
        case 'next':
          currentStep = 2;
          updateModal(modal, highlightedText);
          break;
          
        case 'back':
          currentStep = 1;
          updateModal(modal, highlightedText);
          break;
          
        case 'back-to-type':
          currentStep = 2;
          updateModal(modal, highlightedText);
          break;
          
        case 'generate':
          if (selectedActionType) {
            currentStep = 2.5;
            updateModal(modal, highlightedText);
            
            // Simulate AI generation delay
            await new Promise(resolve => setTimeout(resolve, 1200));
            
            generatedMilestones = generateMockAIResponse(highlightedText, selectedActionType);
            currentTimeframe = selectedActionType === 'habit' ? 6 : 4;
            currentStep = 3;
            updateModal(modal, highlightedText);
          }
          break;
          
        case 'create':
          await createChain(highlightedText);
          currentStep = 4;
          updateModal(modal, highlightedText);
          break;
      }
    });
    
    // Handle input changes
    modal.addEventListener('input', (e) => {
      const field = e.target.dataset.field;
      const index = e.target.closest('.ak-milestone')?.dataset.index;
      
      if (field && index !== undefined) {
        if (field === 'dueDate') {
          generatedMilestones[index][field] = new Date(e.target.value).toISOString();
        } else {
          generatedMilestones[index][field] = e.target.value;
        }
      }
      
      // Handle timeframe slider
      if (e.target.classList.contains('ak-timeframe-slider')) {
        const newTimeframe = parseInt(e.target.value);
        currentTimeframe = newTimeframe;
        redistributeDates();
        updateModal(modal, highlightedText);
      }
    });
  }
  
  // Update modal content
  function updateModal(modal, highlightedText) {
    modal.innerHTML = getModalContent(highlightedText);
    setupModalListeners(modal, highlightedText);
  }
  
  // Close modal
  function closeModal() {
    if (currentModal) {
      currentModal.remove();
      currentModal = null;
      document.body.style.overflow = '';
    }
  }
  
  // Generate mock AI response
  function generateMockAIResponse(text, actionType) {
    const today = new Date();
    
    if (actionType === 'specific') {
      currentTimeframe = 4;
      const templates = [
        {
          type: 'hypothesis',
          name: 'Research & Define Goal',
          description: 'Understand why this matters and what success looks like based on your insight'
        },
        {
          type: 'action',
          name: 'Execute Core Task',
          description: 'Complete the primary action based on your highlighted knowledge'
        },
        {
          type: 'reflection',
          name: 'Review & Document',
          description: 'Reflect on what you learned and define next steps'
        }
      ];
      
      return templates.map((t, i) => {
        const weekNum = Math.floor(i * (4 / templates.length)) + 1;
        const dueDate = new Date(today);
        dueDate.setDate(dueDate.getDate() + (weekNum * 7));
        return {
          ...t,
          dueDate: dueDate.toISOString()
        };
      });
    } else {
      currentTimeframe = 6;
      const templates = [
        {
          type: 'hypothesis',
          name: 'Set Baseline & Expectations',
          description: 'Document current state and what you aim to change'
        },
        {
          type: 'action',
          name: 'Daily Practice (Weeks 1-4)',
          description: 'Commit to consistent small actions based on your insight'
        },
        {
          type: 'action',
          name: 'Refine & Scale (Weeks 5-6)',
          description: 'Adjust based on what works and increase difficulty'
        },
        {
          type: 'reflection',
          name: 'Evaluate & Plan Next Cycle',
          description: 'Assess progress and decide to continue or pivot'
        }
      ];
      
      return templates.map((t, i) => {
        const weekNum = Math.floor(i * (6 / templates.length)) + 1;
        const dueDate = new Date(today);
        dueDate.setDate(dueDate.getDate() + (weekNum * 7));
        return {
          ...t,
          dueDate: dueDate.toISOString()
        };
      });
    }
  }
  
  // Redistribute milestone dates based on new timeframe
  function redistributeDates() {
    const today = new Date();
    const milestonesCount = generatedMilestones.length;
    
    generatedMilestones = generatedMilestones.map((m, i) => {
      const weekNum = Math.floor(i * (currentTimeframe / milestonesCount)) + 1;
      const dueDate = new Date(today);
      dueDate.setDate(dueDate.getDate() + (weekNum * 7));
      return {
        ...m,
        dueDate: dueDate.toISOString()
      };
    });
  }
  
  // Create chain and send to background
  async function createChain(highlightedText) {
    const chainData = {
      highlightedText,
      sourceUrl: window.location.href,
      sourceTitle: document.title,
      actionType: selectedActionType,
      timeframe: currentTimeframe,
      milestones: generatedMilestones
    };
    
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'createChain',
        data: chainData
      });
      
      if (!response.success) {
        console.error('Failed to create chain:', response.error);
      }
    } catch (error) {
      console.error('Error creating chain:', error);
    }
  }
  
  // Utility: Escape HTML
  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }
})();
