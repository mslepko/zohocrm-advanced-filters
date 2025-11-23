// Content script for Zoho CRM Filter Manager
// Runs on all Zoho CRM pages to detect and hide filters

const STYLE_ID = 'zoho-filter-manager-styles';
const STORAGE_KEY = 'hiddenFilters';

// Detect if we're on a Zoho CRM page with filters
function isZohoCRMPage() {
  // Check URL pattern first (works before DOM is ready)
  const urlPattern = /\/crm\/[^/]+\/tab\//;
  const isZohoURL = urlPattern.test(window.location.pathname);

  // Also check for filter elements (for additional confirmation)
  const hasFilterElements = !!document.querySelector('crux-smart-filter') ||
                           !!document.querySelector('.cxSmartFilterList');

  console.log('[Zoho Filter Manager] URL check:', isZohoURL, 'DOM check:', hasFilterElements);

  return isZohoURL || hasFilterElements;
}

// Extract all filters from the page
function extractFilters() {
  const filters = {
    sections: [],
    module: detectModule()
  };

  // Find all accordion sections
  const accordionItems = document.querySelectorAll('lyte-accordion-item');

  accordionItems.forEach((section, sectionIndex) => {
    const header = section.querySelector('lyte-accordion-header lyte-text');
    const sectionId = section.id || `section_${sectionIndex}`;
    const sectionName = header ? header.textContent.trim() : `Section ${sectionIndex + 1}`;

    const sectionData = {
      id: sectionId,
      name: sectionName,
      filters: []
    };

    // Find all filters within this section
    const filterItems = section.querySelectorAll('.cvFilterList, .cxSmartFilterList');

    filterItems.forEach((filterEl) => {
      const checkbox = filterEl.querySelector('lyte-checkbox');
      if (checkbox) {
        const filterId = checkbox.id || checkbox.getAttribute('field-ind');
        const filterName = checkbox.getAttribute('data-zcqa') ||
                          checkbox.getAttribute('title') ||
                          checkbox.getAttribute('lt-prop-label') ||
                          'Unknown Filter';

        if (filterId && filterName) {
          sectionData.filters.push({
            id: filterId,
            name: filterName,
            element: filterEl
          });
        }
      }
    });

    if (sectionData.filters.length > 0) {
      filters.sections.push(sectionData);
    }
  });

  return filters;
}

// Detect which CRM module we're on (Leads, Contacts, etc.)
function detectModule() {
  // Try to get module from the smart filter element
  const smartFilter = document.querySelector('crux-smart-filter');
  if (smartFilter) {
    const module = smartFilter.getAttribute('cx-prop-module');
    if (module) return module;
  }

  // Fallback: try to get from URL
  const urlMatch = window.location.pathname.match(/\/crm\/[^/]+\/tab\/([^/]+)/);
  if (urlMatch) return urlMatch[1];

  // Fallback: try to get from page title
  const titleMatch = document.title.match(/^([^-]+)/);
  if (titleMatch) return titleMatch[1].trim();

  return 'Unknown';
}

// Apply CSS to hide selected filters
function applyHiddenFilters(hiddenData) {
  // Remove existing style element
  const existingStyle = document.getElementById(STYLE_ID);
  if (existingStyle) {
    existingStyle.remove();
  }

  if (!hiddenData || Object.keys(hiddenData).length === 0) {
    console.log('[Zoho Filter Manager] No hidden data to apply');
    return;
  }

  // Create CSS rules
  const cssRules = [];
  const currentModule = detectModule();

  // Check if there's module-specific data (even if empty arrays)
  // If user has configured this module, we should NOT use 'all' fallback
  const hasModuleData = hiddenData.hasOwnProperty(currentModule);

  console.log('[Zoho Filter Manager] Has module-specific data for', currentModule, ':', hasModuleData);

  Object.entries(hiddenData).forEach(([module, data]) => {
    console.log('[Zoho Filter Manager] Checking module:', module, 'against current:', currentModule);

    // Skip 'all' if module-specific data exists
    if (module === 'all' && hasModuleData) {
      console.log('[Zoho Filter Manager] Skipping "all" because module-specific data exists');
      return;
    }

    // Skip if not current module (unless it's 'all')
    if (module !== 'all' && module !== currentModule) {
      console.log('[Zoho Filter Manager] Skipping module:', module);
      return;
    }

    console.log('[Zoho Filter Manager] Applying filters for module:', module, data);

    // Hide entire sections
    if (data.hiddenSections) {
      data.hiddenSections.forEach(sectionId => {
        cssRules.push(`lyte-accordion-item#${sectionId} { display: none !important; }`);
      });
    }

    // Hide individual filters
    if (data.hiddenFilters) {
      data.hiddenFilters.forEach(filterId => {
        // Escape special characters in ID for CSS selector
        const escapedId = CSS.escape(filterId);
        cssRules.push(`.cvFilterList:has(#${escapedId}), .cxSmartFilterList:has(#${escapedId}) { display: none !important; }`);
      });
    }
  });

  if (cssRules.length > 0) {
    console.log('[Zoho Filter Manager] Applying', cssRules.length, 'CSS rules');
    const styleEl = document.createElement('style');
    styleEl.id = STYLE_ID;
    styleEl.textContent = cssRules.join('\n');
    document.head.appendChild(styleEl);
    console.log('[Zoho Filter Manager] CSS applied successfully');
  } else {
    console.log('[Zoho Filter Manager] No CSS rules to apply');
  }
}

// Load hidden filters from storage and apply them
async function loadAndApplyFilters() {
  try {
    const result = await chrome.storage.sync.get([STORAGE_KEY]);
    const hiddenData = result[STORAGE_KEY] || {};
    console.log('[Zoho Filter Manager] Loading filters from storage:', hiddenData);
    console.log('[Zoho Filter Manager] Current module:', detectModule());
    applyHiddenFilters(hiddenData);
  } catch (error) {
    console.error('[Zoho Filter Manager] Error loading hidden filters:', error);
  }
}

// Listen for messages from popup
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'checkZohoCRM') {
    sendResponse({ isZohoCRM: isZohoCRMPage() });
  }

  if (request.action === 'getFilters') {
    const filters = extractFilters();
    sendResponse({ filters });
  }

  if (request.action === 'applyHiddenFilters') {
    applyHiddenFilters(request.hiddenData);
    sendResponse({ success: true });
  }

  return true; // Keep channel open for async response
});

// Initialize: Apply hidden filters when page loads
console.log('[Zoho Filter Manager] Content script loaded');
console.log('[Zoho Filter Manager] Document readyState:', document.readyState);
console.log('[Zoho Filter Manager] Is Zoho CRM page?', isZohoCRMPage());

function initializeExtension() {
  console.log('[Zoho Filter Manager] Initializing on Zoho CRM page');
  let appliedOnce = false;

  // Wait for filters to be rendered (Zoho uses dynamic loading)
  const observer = new MutationObserver((mutations, obs) => {
    const smartFilter = document.querySelector('crux-smart-filter');
    const filterList = document.querySelector('.cxSmartFilterScrollElem');

    if (smartFilter && smartFilter.hasAttribute('lyte-rendered') && filterList) {
      if (!appliedOnce) {
        console.log('[Zoho Filter Manager] Smart filter detected, applying filters');
        appliedOnce = true;
        loadAndApplyFilters();
      }
    }
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true
  });

  // Multiple retry attempts with increasing delays to ensure filters are applied
  console.log('[Zoho Filter Manager] Scheduling retry attempts');
  setTimeout(() => {
    console.log('[Zoho Filter Manager] Retry attempt 1 (1s)');
    loadAndApplyFilters();
  }, 1000);
  setTimeout(() => {
    console.log('[Zoho Filter Manager] Retry attempt 2 (2s)');
    loadAndApplyFilters();
  }, 2000);
  setTimeout(() => {
    console.log('[Zoho Filter Manager] Retry attempt 3 (3s)');
    loadAndApplyFilters();
  }, 3000);

  // Watch for changes to filter list specifically and re-apply
  const filterObserver = new MutationObserver(() => {
    const filterList = document.querySelector('.cxSmartFilterScrollElem');
    if (filterList && filterList.children.length > 0) {
      loadAndApplyFilters();
    }
  });

  // Start observing once the filter container exists
  const checkForFilters = setInterval(() => {
    const filterList = document.querySelector('.cxSmartFilterScrollElem');
    if (filterList) {
      filterObserver.observe(filterList, {
        childList: true,
        subtree: true
      });
      clearInterval(checkForFilters);
    }
  }, 500);

  // Stop checking after 10 seconds
  setTimeout(() => clearInterval(checkForFilters), 10000);
}

// Run initialization when appropriate
if (isZohoCRMPage()) {
  if (document.readyState === 'loading') {
    console.log('[Zoho Filter Manager] Waiting for DOMContentLoaded');
    document.addEventListener('DOMContentLoaded', initializeExtension);
  } else {
    console.log('[Zoho Filter Manager] Document already loaded, initializing immediately');
    initializeExtension();
  }
} else {
  console.log('[Zoho Filter Manager] Not a Zoho CRM page, skipping initialization');
}

// Re-apply filters when navigating within Zoho (SPA behavior)
let lastUrl = location.href;
new MutationObserver(() => {
  const url = location.href;
  if (url !== lastUrl) {
    lastUrl = url;
    if (isZohoCRMPage()) {
      setTimeout(loadAndApplyFilters, 1000);
    }
  }
}).observe(document, { subtree: true, childList: true });
