// Popup script for Zoho CRM Filter Manager

const STORAGE_KEY = 'hiddenFilters';

let currentFilters = null;
let currentModule = null;
let hiddenData = {};

// DOM elements
const elements = {
  loading: document.getElementById('loading'),
  notZoho: document.getElementById('notZoho'),
  filterContainer: document.getElementById('filterContainer'),
  filterList: document.getElementById('filterList'),
  searchInput: document.getElementById('searchInput'),
  showAll: document.getElementById('showAll'),
  hideAll: document.getElementById('hideAll'),
  resetBtn: document.getElementById('resetBtn'),
  saveBtn: document.getElementById('saveBtn'),
  status: document.getElementById('status'),
  moduleName: document.getElementById('moduleName')
};

// Initialize popup
async function init() {
  try {
    // Get current active tab
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    if (!tab || !tab.id) {
      showError('Unable to access current tab');
      return;
    }

    // Check if it's a Zoho CRM page
    let response;
    try {
      response = await chrome.tabs.sendMessage(tab.id, { action: 'checkZohoCRM' });
    } catch (messageError) {
      // If we can't communicate with the content script, it's likely not a Zoho CRM page
      console.log('Content script not responding:', messageError);
      showNotZoho();
      return;
    }

    if (!response || !response.isZohoCRM) {
      showNotZoho();
      return;
    }

    // Get filters from the page
    const filtersResponse = await chrome.tabs.sendMessage(tab.id, { action: 'getFilters' });

    if (!filtersResponse || !filtersResponse.filters) {
      showError('Unable to load filters from page');
      return;
    }

    currentFilters = filtersResponse.filters;
    currentModule = currentFilters.module;

    // Display current module name
    elements.moduleName.textContent = currentModule;

    // Load saved hidden filters
    await loadHiddenFilters();

    // Render filters
    renderFilters();

    // Show the filter container
    elements.loading.classList.add('hidden');
    elements.filterContainer.classList.remove('hidden');

  } catch (error) {
    console.error('Initialization error:', error);
    showError('Error loading filters. Please refresh the page and try again.');
  }
}

// Load hidden filters from storage
async function loadHiddenFilters() {
  try {
    const result = await chrome.storage.sync.get([STORAGE_KEY]);
    hiddenData = result[STORAGE_KEY] || {};
  } catch (error) {
    console.error('Error loading hidden filters:', error);
    hiddenData = {};
  }
}

// Get hidden data for current module
function getModuleData() {
  // First check for module-specific data, then fall back to 'all'
  return hiddenData[currentModule] || hiddenData['all'] || { hiddenSections: [], hiddenFilters: [] };
}

// Save hidden data for current module
function setModuleData(data) {
  // Save under current module name for module-specific settings
  hiddenData[currentModule] = data;
}

// Render filter list
function renderFilters() {
  elements.filterList.innerHTML = '';

  const moduleData = getModuleData();
  const hiddenSections = new Set(moduleData.hiddenSections || []);
  const hiddenFilters = new Set(moduleData.hiddenFilters || []);

  currentFilters.sections.forEach(section => {
    const sectionEl = createSectionElement(section, hiddenSections, hiddenFilters);
    elements.filterList.appendChild(sectionEl);
  });
}

// Update section checkbox based on filter states
function updateSectionCheckbox(sectionEl) {
  const sectionCheckbox = sectionEl.querySelector('.section-checkbox');
  const filterCheckboxes = sectionEl.querySelectorAll('.filter-checkbox');

  // If any filter is checked, the section should be checked
  const anyFilterChecked = Array.from(filterCheckboxes).some(cb => cb.checked);
  sectionCheckbox.checked = anyFilterChecked;
}

// Create section element
function createSectionElement(section, hiddenSections, hiddenFilters) {
  const sectionEl = document.createElement('div');
  sectionEl.className = 'section';

  const isSectionHidden = hiddenSections.has(section.id);

  // Section header
  const headerEl = document.createElement('div');
  headerEl.className = 'section-header';

  // Accordion arrow
  const arrow = document.createElement('span');
  arrow.className = 'accordion-arrow';
  arrow.innerHTML = '▼';

  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.className = 'section-checkbox';
  checkbox.checked = !isSectionHidden;
  checkbox.dataset.sectionId = section.id;

  const title = document.createElement('span');
  title.className = 'section-title';
  title.textContent = section.name;

  const count = document.createElement('span');
  count.className = 'section-count';
  count.textContent = `${section.filters.length} filter${section.filters.length !== 1 ? 's' : ''}`;

  headerEl.appendChild(arrow);
  headerEl.appendChild(checkbox);
  headerEl.appendChild(title);
  headerEl.appendChild(count);

  // Section filters
  const itemsEl = document.createElement('div');
  itemsEl.className = 'filter-items';

  section.filters.forEach(filter => {
    const filterEl = createFilterElement(filter, hiddenFilters, sectionEl);
    itemsEl.appendChild(filterEl);
  });

  sectionEl.appendChild(headerEl);
  sectionEl.appendChild(itemsEl);

  // Section starts expanded by default
  sectionEl.classList.add('expanded');

  // Update section checkbox based on initial filter states
  updateSectionCheckbox(sectionEl);

  // Event listeners
  checkbox.addEventListener('change', (e) => {
    e.stopPropagation(); // Prevent accordion toggle
    const isChecked = e.target.checked;
    // Toggle all filters in section
    const filterCheckboxes = itemsEl.querySelectorAll('.filter-checkbox');
    filterCheckboxes.forEach(cb => {
      cb.checked = isChecked;
    });
  });

  // Accordion toggle
  headerEl.addEventListener('click', (e) => {
    // Don't toggle accordion if clicking checkbox
    if (e.target === checkbox) {
      return;
    }

    // Toggle expanded state
    sectionEl.classList.toggle('expanded');

    // Update arrow direction
    if (sectionEl.classList.contains('expanded')) {
      arrow.innerHTML = '▼';
    } else {
      arrow.innerHTML = '▶';
    }
  });

  return sectionEl;
}

// Create filter element
function createFilterElement(filter, hiddenFilters, sectionEl) {
  const filterEl = document.createElement('div');
  filterEl.className = 'filter-item';
  filterEl.dataset.filterName = filter.name.toLowerCase();

  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.className = 'filter-checkbox';
  checkbox.checked = !hiddenFilters.has(filter.id);
  checkbox.dataset.filterId = filter.id;

  const label = document.createElement('label');
  label.className = 'filter-label';
  label.textContent = filter.name;

  filterEl.appendChild(checkbox);
  filterEl.appendChild(label);

  // Event listeners
  label.addEventListener('click', () => {
    checkbox.checked = !checkbox.checked;
    updateSectionCheckbox(sectionEl);
  });

  checkbox.addEventListener('change', () => {
    updateSectionCheckbox(sectionEl);
  });

  return filterEl;
}

// Save and apply changes
async function saveAndApply() {
  try {
    const hiddenSections = [];
    const hiddenFilters = [];

    // Collect hidden sections
    document.querySelectorAll('.section-checkbox').forEach(cb => {
      if (!cb.checked) {
        hiddenSections.push(cb.dataset.sectionId);
      }
    });

    // Collect hidden filters
    document.querySelectorAll('.filter-checkbox').forEach(cb => {
      if (!cb.checked) {
        hiddenFilters.push(cb.dataset.filterId);
      }
    });

    // Update module data
    setModuleData({ hiddenSections, hiddenFilters });

    // Save to storage
    await chrome.storage.sync.set({ [STORAGE_KEY]: hiddenData });

    // Get current tab
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    // Send message to content script to apply
    await chrome.tabs.sendMessage(tab.id, {
      action: 'applyHiddenFilters',
      hiddenData: hiddenData
    });

    // Refresh the page to ensure filters show/hide properly
    await chrome.tabs.reload(tab.id);

    // Close popup (it will close automatically after reload anyway)
    window.close();
  } catch (error) {
    console.error('Error saving filters:', error);
    showStatus('Error saving changes. Please try again.', 'error');
  }
}

// Show all filters
function showAllFilters() {
  document.querySelectorAll('.section-checkbox, .filter-checkbox').forEach(cb => {
    cb.checked = true;
  });
}

// Hide all filters
function hideAllFilters() {
  document.querySelectorAll('.section-checkbox, .filter-checkbox').forEach(cb => {
    cb.checked = false;
  });
}

// Reset to default (show all)
async function resetToDefault() {
  if (!confirm(`Reset filter visibility for ${currentModule} to default (show all)?`)) {
    return;
  }

  try {
    // Clear settings for current module only
    delete hiddenData[currentModule];
    await chrome.storage.sync.set({ [STORAGE_KEY]: hiddenData });

    // Get current tab
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    // Apply changes
    await chrome.tabs.sendMessage(tab.id, {
      action: 'applyHiddenFilters',
      hiddenData: hiddenData
    });

    // Refresh the page to show all filters
    await chrome.tabs.reload(tab.id);

    // Close popup
    window.close();
  } catch (error) {
    console.error('Error resetting:', error);
    showStatus('Error resetting. Please try again.', 'error');
  }
}

// Search filters
function searchFilters(query) {
  const lowerQuery = query.toLowerCase().trim();

  document.querySelectorAll('.filter-item').forEach(item => {
    const filterName = item.dataset.filterName;

    if (!lowerQuery || filterName.includes(lowerQuery)) {
      item.classList.remove('hidden-by-search');
    } else {
      item.classList.add('hidden-by-search');
    }
  });
}

// Show status message
function showStatus(message, type) {
  elements.status.textContent = message;
  elements.status.className = `status ${type}`;
  elements.status.classList.remove('hidden');

  setTimeout(() => {
    elements.status.classList.add('hidden');
  }, 3000);
}

// Show error
function showError(message) {
  elements.loading.classList.add('hidden');
  elements.notZoho.classList.remove('hidden');
  elements.notZoho.innerHTML = `<p>${message}</p>`;
}

// Show not Zoho page message
function showNotZoho() {
  elements.loading.classList.add('hidden');
  elements.notZoho.classList.remove('hidden');
}

// Event listeners
elements.searchInput.addEventListener('input', (e) => {
  searchFilters(e.target.value);
});

elements.showAll.addEventListener('click', showAllFilters);
elements.hideAll.addEventListener('click', hideAllFilters);
elements.resetBtn.addEventListener('click', resetToDefault);
elements.saveBtn.addEventListener('click', saveAndApply);

// Initialize on load
init();
