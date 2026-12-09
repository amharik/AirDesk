/* AirDesk bundled desktop applications. */
(function () {
  'use strict';

  var terminalAssets = null;

  function debugLog(message) {
    try {
      var api = window.AD;
      if (!api || typeof api.post !== 'function') return;
      api.post({
        version: 1,
        type: 'log',
        sessionId: api.sessionId,
        message: String(message),
        timestamp: Date.now()
      });
    } catch (error) { /* logging must never break the shell */ }
  }

  var probePending = '';
  var probeTimer = 0;

  function flushProbeTerminalData() {
    probeTimer = 0;
    if (!probePending) return;
    var text = probePending;
    probePending = '';
    debugLog('wterm.data ' + text.slice(-480));
  }

  function probeTerminalData(bytes) {
    if (!window.AIRDESK_UITEST_PROBE) return;
    try {
      var text = new TextDecoder().decode(bytes)
        .replace(/\u001b\][^\u0007]*(?:\u0007|\u001b\\)/g, '')
        .replace(/\u001b\[[0-?]*[ -\/]*[@-~]/g, '')
        .replace(/[^\x20-\x7e\n]/g, '');
      if (!text) return;
      probePending = (probePending + text).slice(-960);
      if (!probeTimer) probeTimer = setTimeout(flushProbeTerminalData, 100);
    } catch (error) { /* probe logging must never break the shell */ }
  }

  function useWTermTerminal() {
    try {
      var requested = new URLSearchParams(window.location.search).get('terminal');
      if (requested) return requested !== 'legacy';
      return localStorage.getItem('airdesk.terminal') !== 'legacy';
    } catch (error) {
      return true;
    }
  }

  var remoteTerminalConfig = window.AIRDESK_REMOTE_TERMINAL || null;
  var macTerminalBridgeEnabled = window.AIRDESK_MAC_TERMINAL_BACKEND === true;

  function postMacTerminalMessage(type, payload) {
    if (!macTerminalBridgeEnabled) return false;
    var handler = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.airdesk;
    var api = window.AD;
    if (!handler || typeof handler.postMessage !== 'function' || !api) return false;
    var message = {
      version: 1,
      type: type,
      sessionId: String(api.sessionId || ''),
      generation: Number(api.generation || 0)
    };
    if (payload) Object.keys(payload).forEach(function (key) { message[key] = payload[key]; });
    try {
      handler.postMessage(message);
      return true;
    } catch (error) {
      return false;
    }
  }

  function bytesToBase64(bytes) {
    var binary = '';
    var chunk = 0x8000;
    for (var index = 0; index < bytes.length; index += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(index, index + chunk));
    }
    return btoa(binary);
  }

  function base64ToBytes(value) {
    var binary = atob(value);
    var bytes = new Uint8Array(binary.length);
    for (var index = 0; index < binary.length; index++) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  }

  window.addEventListener('airdesk-terminal-control', function (event) {
    var message = event && event.detail;
    if (!message || message.type !== 'terminalConfig') return;
    remoteTerminalConfig = message;
    if (message.restart && window.AirDeskDesktop && typeof window.AirDeskDesktop.reopenApp === 'function') {
      window.AirDeskDesktop.reopenApp('terminal');
    }
  });

  function loadTerminalAssets() {
    if (window.AirDeskWTerm) return Promise.resolve();
    if (terminalAssets) return terminalAssets;
    terminalAssets = new Promise(function (resolve, reject) {
      var stylesheet = document.createElement('link');
      stylesheet.rel = 'stylesheet';
      stylesheet.href = 'terminal.css';
      document.head.appendChild(stylesheet);

      var script = document.createElement('script');
      script.src = 'terminal.js';
      script.onload = function () {
        if (window.AirDeskWTerm) resolve();
        else reject(new Error('The wterm runtime did not initialize.'));
      };
      script.onerror = function () {
        terminalAssets = null;
        stylesheet.remove();
        reject(new Error('The wterm runtime could not be loaded.'));
      };
      document.body.appendChild(script);
    });
    return terminalAssets;
  }

  var icons = {
    finder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M8.2 8.6v3.1M15.8 8.6v3.1"/><path d="M7.7 15.4c1.2 1.3 2.7 1.9 4.3 1.9s3.1-.6 4.3-1.9"/><path d="M12 3.2c4.9 0 8.8 3.6 8.8 8.8S16.9 20.8 12 20.8 3.2 17.2 3.2 12 7.1 3.2 12 3.2Z"/><path d="M12 3.2v1.4"/></svg>',
    terminal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m6.5 8 3.7 3.6-3.7 3.7"/><path d="M12.5 16.2h5"/></svg>',
    workbench: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3.4" y="4.2" width="17.2" height="15.6" rx="2.2"/><path d="M3.4 9h17.2M9 9v10.8M9 14.2h11.6"/></svg>',
    notes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4.5h12a1.5 1.5 0 0 1 1.5 1.5v12A1.5 1.5 0 0 1 18 19.5H6A1.5 1.5 0 0 1 4.5 18V6A1.5 1.5 0 0 1 6 4.5Z"/><path d="M8 9h8M8 12.5h8M8 16h5"/></svg>',
    settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2.2"/><circle cx="15" cy="17" r="2.2"/></svg>',
    welcome: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5 14.1 9l5.9.4-4.5 3.8 1.4 5.7-4.9-3.1L7.1 19l1.4-5.7L4 9.4 9.9 9 12 3.5Z"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4.8 7h14.4M9.3 7V4.8h5.4V7M6.7 7l.8 12.2h9l.8-12.2"/><path d="M10 10.5v5.4M14 10.5v5.4"/></svg>',
    folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M3.2 7.4A1.6 1.6 0 0 1 4.8 5.8h4l1.7 2h8.7a1.6 1.6 0 0 1 1.6 1.6v8.2a1.6 1.6 0 0 1-1.6 1.6H4.8a1.6 1.6 0 0 1-1.6-1.6V7.4Z"/></svg>',
    document: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M6 3.8h8l4 4v12.4H6V3.8Z"/><path d="M14 3.8v4h4M9 12h6M9 15.2h6"/></svg>',
    code: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m9 7-4 5 4 5M15 7l4 5-4 5"/></svg>',
    disk: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M4.5 4.8h12l3 3V19h-15V4.8Z"/><path d="M8 4.8v5h7v-5M8 19v-5h8v5"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="6.2"/><path d="m15.6 15.6 4 4"/></svg>',
    wifi: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 9.5a12 12 0 0 1 16 0M7 12.8a7.6 7.6 0 0 1 10 0M10 16a3.4 3.4 0 0 1 4 0"/><circle cx="12" cy="19" r=".9" fill="currentColor" stroke="none"/></svg>',
    battery: '<svg viewBox="0 0 28 24" fill="none"><rect x="2" y="8" width="21" height="10" rx="2.4" stroke="currentColor" stroke-width="1.5"/><rect x="4.2" y="10.2" width="15.5" height="5.6" rx="1" fill="currentColor"/><path d="M24.5 11.2v3.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    chevron: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    sidebar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M9 4.5v15"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m14 6-6 6 6 6"/></svg>',
    forward: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m10 6 6 6-6 6"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0 2 5.3"/><path d="M20 4v7h-7"/></svg>',
    apple: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M16.4 12.6c0-2.3 1.9-3.4 2-3.5-1.1-1.6-2.8-1.8-3.4-1.8-1.4-.1-2.7.8-3.4.8-.7 0-1.8-.8-3-.8-1.5 0-3 .9-3.8 2.3-1.6 2.8-.4 7 1.2 9.3.8 1.1 1.7 2.3 2.9 2.2 1.2 0 1.6-.7 3.1-.7 1.4 0 1.8.7 3 .7 1.2 0 2.1-1.1 2.9-2.3.9-1.3 1.3-2.6 1.3-2.7-.1 0-2.8-1.1-2.8-3.5ZM14.2 5.8c.6-.8 1.1-1.9 1-3-.9 0-2 .6-2.7 1.4-.6.7-1.1 1.8-1 2.9 1 .1 2.1-.5 2.7-1.3Z"/></svg>'
  };

  function appIcon(id, extra) {
    return '<span class="app-icon app-icon-' + id + ' ' + (extra || '') + '" aria-hidden="true">' +
      '<span class="app-icon-inner">' + (icons[id] || icons.folder) + '</span></span>';
  }

  function fileTile(kind, name, meta, open) {
    var glyph = kind === 'folder' ? icons.folder : kind === 'app' ? icons.welcome : kind === 'code' ? icons.code : icons.document;
    return '<button class="file-tile" data-file="' + name + '"' + (open ? ' data-open-app="' + open + '"' : '') + '>' +
      '<span class="file-art file-' + kind + '">' + glyph + '</span>' +
      '<span class="file-name">' + name + '</span>' +
      (meta ? '<span class="file-meta">' + meta + '</span>' : '') +
      '</button>';
  }

  function iconTile(id, label) {
    return '<button class="file-tile" data-open-app="' + id + '">' +
      '<span class="file-art file-app">' + appIcon(id) + '</span>' +
      '<span class="file-name">' + label + '</span>' +
      '<span class="file-meta">Application</span></button>';
  }

  window.AirDeskApps = {
    finder: {
      name: 'Finder',
      menu: 'Finder',
      width: 760,
      height: 476,
      minWidth: 520,
      minHeight: 320,
      render: function () {
        var favorites = ['AirDesk', 'Workspace', 'Documents', 'Applications', 'Trash'];
        var side = favorites.map(function (item, index) {
          return '<button type="button" class="side-item' + (index === 0 ? ' selected' : '') + '" data-filter="' + item + '">' +
            '<span class="side-glyph">' + (item === 'AirDesk' ? icons.welcome : item === 'Trash' ? icons.trash : icons.folder) + '</span>' +
            '<span>' + item + '</span>' +
            '</button>';
        }).join('');

        return '<div class="finder">' +
          '<aside class="finder-side">' +
            '<div class="side-section-label">Favorites</div>' + side +
            '<div class="side-section-label">Locations</div>' +
            '<button type="button" class="side-item" data-filter="iCloud"><span class="side-glyph">' + icons.disk + '</span><span>AirDesk Disk</span></button>' +
            '<button type="button" class="side-item" data-filter="Network"><span class="side-glyph">' + icons.wifi + '</span><span>Network</span></button>' +
          '</aside>' +
          '<section class="finder-main">' +
            '<header class="finder-toolbar">' +
              '<div class="finder-nav">' +
                '<button type="button" class="icon-button is-disabled" data-nav-back disabled aria-label="Back">' + icons.back + '</button>' +
                '<button type="button" class="icon-button is-disabled" data-nav-forward disabled aria-label="Forward">' + icons.forward + '</button>' +
              '</div>' +
              '<div class="finder-location"><span class="loc-icon">' + icons.folder + '</span><span class="loc-title">AirDesk</span></div>' +
              '<div class="finder-tools">' +
                '<button type="button" class="icon-button" data-finder-new-note aria-label="New note" title="New note">' + icons.plus + '</button>' +
                '<button type="button" class="icon-button" data-finder-refresh aria-label="Refresh" title="Refresh">' + icons.refresh + '</button>' +
                '<button type="button" class="icon-button" data-toggle-sidebar aria-label="Toggle sidebar" aria-pressed="true" title="Toggle sidebar">' + icons.sidebar + '</button>' +
                '<label class="finder-search-wrap">' + icons.search + '<input type="search" class="finder-search" data-finder-search placeholder="Filter…" aria-label="Filter items"></label>' +
              '</div>' +
            '</header>' +
            '<div class="finder-grid" data-grid>' +
              '<div class="empty-state"><span class="empty-glyph">' + icons.folder + '</span><strong>Connecting to Wanix</strong><span>Reading the live workspace.</span></div>' +
            '</div>' +
            '<footer class="finder-status"><span data-status>Connecting…</span><span>Live Wanix namespace</span></footer>' +
          '</section>' +
        '</div>';
      },
      mount: function (root, api) {
        var container = root.querySelector('.finder');
        var grid = root.querySelector('[data-grid]');
        var status = root.querySelector('[data-status]');
        var title = root.querySelector('.loc-title');
        var backBtn = root.querySelector('[data-nav-back]');
        var forwardBtn = root.querySelector('[data-nav-forward]');
        var sidebarBtn = root.querySelector('[data-toggle-sidebar]');
        var refreshBtn = root.querySelector('[data-finder-refresh]');
        var newNoteBtn = root.querySelector('[data-finder-new-note]');
        var searchInput = root.querySelector('[data-finder-search]');
        var currentPath = '.';
        var loadToken = 0;
        var history = [];
        var historyIndex = -1;
        var currentView = { kind: 'path', path: '.', label: 'AirDesk', filter: 'AirDesk' };
        var currentEntries = [];
        var appList = [
          { id: 'terminal', label: 'Terminal' },
          { id: 'workbench', label: 'Workbench' },
          { id: 'notes', label: 'Notes' },
          { id: 'settings', label: 'Settings' },
          { id: 'welcome', label: 'AirDesk' }
        ];
        var locations = {
          AirDesk: '.',
          Workspace: 'opfs',
          Documents: 'opfs/Documents',
          iCloud: 'opfs'
        };

        function basename(path) {
          var parts = String(path || '').split('/');
          return parts[parts.length - 1] || 'AirDesk';
        }

        function joinPath(path, name) {
          return path === '.' || !path ? name : path + '/' + name;
        }

        function updateNavButtons() {
          var canBack = historyIndex > 0;
          var canForward = historyIndex >= 0 && historyIndex < history.length - 1;
          backBtn.disabled = !canBack;
          backBtn.classList.toggle('is-disabled', !canBack);
          forwardBtn.disabled = !canForward;
          forwardBtn.classList.toggle('is-disabled', !canForward);
        }

        function pushHistory(entry) {
          var current = history[historyIndex];
          if (current && current.kind === entry.kind && current.path === entry.path && current.filter === entry.filter) {
            updateNavButtons();
            return;
          }
          history = history.slice(0, historyIndex + 1);
          history.push(entry);
          historyIndex = history.length - 1;
          updateNavButtons();
        }

        function showEmpty(heading, detail, action) {
          var actionHTML = action
            ? '<button type="button" class="empty-action-btn" data-empty-action="' + escapeHTML(action.id) + '">' + escapeHTML(action.label) + '</button>'
            : '';
          grid.innerHTML = '<div class="empty-state"><span class="empty-glyph">' + icons.folder + '</span><strong>' + escapeHTML(heading) + '</strong><span>' + escapeHTML(detail) + '</span>' + actionHTML + '</div>';
        }

        function liveTile(entry, path) {
          var isDir = entry.charAt(entry.length - 1) === '/';
          var name = isDir ? entry.slice(0, -1) : entry;
          var child = joinPath(path, name);
          var kind = isDir ? 'folder' : /\.(js|json|html|css|go|sh|wasm)$/i.test(name) ? 'code' : 'doc';
          var glyph = isDir ? icons.folder : kind === 'code' ? icons.code : icons.document;
          var meta = isDir ? 'Folder' : kind === 'code' ? 'Wanix file' : 'Text file';
          return '<button type="button" class="file-tile" data-path="' + escapeHTML(child) + '" data-kind="' + (isDir ? 'folder' : 'file') + '">' +
            '<span class="file-art file-' + kind + '">' + glyph + '</span>' +
            '<span class="file-name">' + escapeHTML(name) + '</span>' +
            '<span class="file-meta">' + meta + '</span></button>';
        }

        function renderCurrentItems() {
          var query = (searchInput.value || '').trim().toLowerCase();
          if (currentView.kind === 'applications') {
            var filteredApps = appList.filter(function (app) {
              return !query || app.label.toLowerCase().indexOf(query) !== -1 || app.id.indexOf(query) !== -1;
            });
            if (!filteredApps.length) {
              showEmpty('No matching applications', 'Clear the filter to see all bundled apps.', { id: 'clear-filter', label: 'Clear filter' });
              status.textContent = '0 of ' + appList.length + ' applications';
              return;
            }
            grid.innerHTML = filteredApps.map(function (app) { return iconTile(app.id, app.label); }).join('');
            status.textContent = query
              ? filteredApps.length + ' of ' + appList.length + ' applications'
              : appList.length + ' applications';
            return;
          }
          if (currentView.kind !== 'path') return;
          var path = currentView.path;
          var filtered = currentEntries.filter(function (entry) {
            if (!query) return true;
            var cleanName = entry.charAt(entry.length - 1) === '/' ? entry.slice(0, -1) : entry;
            return cleanName.toLowerCase().indexOf(query) !== -1;
          });
          if (!currentEntries.length) {
            showEmpty('This folder is empty', 'Create a note or open Terminal to add files.', { id: 'open-terminal', label: 'Open Terminal' });
            status.textContent = '0 items · ' + (path === '.' ? '/' : path);
            return;
          }
          if (!filtered.length) {
            showEmpty('No matching items', 'No files in ' + (path === '.' ? '/' : path) + ' match "' + searchInput.value.trim() + '".', { id: 'clear-filter', label: 'Clear filter' });
            status.textContent = '0 of ' + currentEntries.length + ' items · ' + (path === '.' ? '/' : path);
            return;
          }
          grid.innerHTML = filtered.map(function (entry) { return liveTile(entry, path); }).join('');
          status.textContent = query
            ? filtered.length + ' of ' + currentEntries.length + ' items · ' + (path === '.' ? '/' : path)
            : currentEntries.length + (currentEntries.length === 1 ? ' item · ' : ' items · ') + (path === '.' ? '/' : path);
        }

        function selectSideByFilter(filterName) {
          root.querySelectorAll('.side-item').forEach(function (item) {
            item.classList.toggle('selected', !!filterName && item.getAttribute('data-filter') === filterName);
          });
        }

        function loadPath(path, label, options) {
          options = options || {};
          currentPath = path;
          currentView = { kind: 'path', path: path, label: label || basename(path), filter: options.filter || null };
          if (!options.keepSearch) searchInput.value = '';
          if (!options.fromHistory) pushHistory(currentView);
          selectSideByFilter(currentView.filter);
          title.textContent = currentView.label;
          status.textContent = 'Reading ' + (path === '.' ? '/' : path) + '…';
          showEmpty('Reading Wanix workspace', path === '.' ? '/' : path);
          var token = ++loadToken;
          window.AirDeskKernel.list(path).then(function (entries) {
            if (token !== loadToken) return;
            currentEntries = entries || [];
            renderCurrentItems();
          }).catch(function (error) {
            if (token !== loadToken) return;
            currentEntries = [];
            showEmpty('Could not read ' + (path === '.' ? '/' : path), String(error && error.message || error), { id: 'retry-load', label: 'Retry' });
            status.textContent = 'Unavailable';
          });
        }

        function openSpecialView(filter, fromHistory) {
          loadToken++;
          currentEntries = [];
          searchInput.value = '';
          if (filter === 'Trash') {
            currentView = { kind: 'trash', path: null, label: 'Trash', filter: 'Trash' };
            if (!fromHistory) pushHistory(currentView);
            selectSideByFilter('Trash');
            title.textContent = 'Trash';
            grid.innerHTML = '<div class="empty-state"><span class="empty-glyph">' + icons.trash + '</span><strong>Trash is empty</strong><span>Items you delete from the workspace appear here.</span></div>';
            status.textContent = '0 items';
          } else if (filter === 'Applications') {
            currentView = { kind: 'applications', path: null, label: 'Applications', filter: 'Applications' };
            if (!fromHistory) pushHistory(currentView);
            selectSideByFilter('Applications');
            title.textContent = 'Applications';
            renderCurrentItems();
          } else if (filter === 'Network') {
            currentView = { kind: 'network', path: null, label: 'Network', filter: 'Network' };
            if (!fromHistory) pushHistory(currentView);
            selectSideByFilter('Network');
            title.textContent = 'Network';
            showEmpty('Network is unavailable', 'The live Wanix namespace runs locally.');
            status.textContent = 'Offline';
          }
        }

        function restoreHistoryEntry(entry) {
          if (!entry) return;
          if (entry.kind === 'path') {
            loadPath(entry.path, entry.label, { fromHistory: true, filter: entry.filter });
          } else {
            openSpecialView(entry.filter, true);
          }
          updateNavButtons();
        }

        function chooseTile(tile, openNow) {
          if (!tile) return;
          grid.querySelectorAll('.file-tile').forEach(function (item) { item.classList.remove('selected'); });
          tile.classList.add('selected');
          if (!openNow) return;
          var openApp = tile.getAttribute('data-open-app');
          if (openApp) {
            api.openApp(openApp);
            return;
          }
          var path = tile.getAttribute('data-path');
          if (!path) return;
          if (tile.getAttribute('data-kind') === 'folder') {
            loadPath(path, basename(path));
          } else {
            api.openApp('notes', { path: path });
          }
        }

        backBtn.addEventListener('click', function () {
          if (historyIndex <= 0) return;
          historyIndex -= 1;
          restoreHistoryEntry(history[historyIndex]);
        });
        forwardBtn.addEventListener('click', function () {
          if (historyIndex >= history.length - 1) return;
          historyIndex += 1;
          restoreHistoryEntry(history[historyIndex]);
        });
        sidebarBtn.addEventListener('click', function () {
          var collapsed = container.classList.toggle('sidebar-collapsed');
          sidebarBtn.setAttribute('aria-pressed', String(!collapsed));
        });
        refreshBtn.addEventListener('click', function () {
          if (currentView.kind === 'path') {
            loadPath(currentView.path, currentView.label, { fromHistory: true, keepSearch: true, filter: currentView.filter });
          } else {
            renderCurrentItems();
          }
        });
        newNoteBtn.addEventListener('click', function () {
          api.openApp('notes', { create: true });
        });
        searchInput.addEventListener('input', function () {
          renderCurrentItems();
        });

        root.querySelectorAll('.side-item').forEach(function (button) {
          button.addEventListener('click', function () {
            var filter = button.getAttribute('data-filter');
            if (filter === 'Trash' || filter === 'Applications' || filter === 'Network') {
              openSpecialView(filter, false);
            } else {
              loadPath(locations[filter] || '.', filter === 'iCloud' ? 'AirDesk Disk' : filter, { filter: filter });
            }
            api.notify('Finder · ' + filter);
          });
        });

        grid.addEventListener('click', function (event) {
          var emptyAction = event.target.closest('[data-empty-action]');
          if (emptyAction) {
            var actionId = emptyAction.getAttribute('data-empty-action');
            if (actionId === 'clear-filter') {
              searchInput.value = '';
              renderCurrentItems();
              searchInput.focus();
            } else if (actionId === 'open-terminal') {
              api.openApp('terminal');
            } else if (actionId === 'retry-load') {
              loadPath(currentPath, title.textContent, { fromHistory: true, filter: currentView.filter });
            }
            return;
          }
          var tile = event.target.closest('.file-tile');
          if (!tile) return;
          chooseTile(tile, event.detail >= 2);
        });
        grid.addEventListener('dblclick', function (event) {
          chooseTile(event.target.closest('.file-tile'), true);
        });
        grid.addEventListener('keydown', function (event) {
          if (event.key !== 'Enter') return;
          var tile = event.target.closest('.file-tile');
          if (!tile) return;
          event.preventDefault();
          chooseTile(tile, true);
        });

        window.AirDeskKernel.ready.then(function () {
          loadPath('.', 'AirDesk', { filter: 'AirDesk' });
        }).catch(function (error) {
          showEmpty('Wanix kernel unavailable', String(error && error.message || error), { id: 'retry-load', label: 'Retry' });
          status.textContent = 'Offline';
        });
      }
    },

    terminal: {
      name: 'Terminal',
      menu: 'Terminal',
      width: 680,
      height: 420,
      minWidth: 420,
      minHeight: 260,
      render: function () {
        return '<div class="terminal live-terminal">' +
          '<div class="term-status" data-term-status>Connecting to the live Wanix shell…</div>' +
          '<div class="term-host" data-term-host></div>' +
        '</div>';
      },
      mount: function (root, api) {
        var host = root.querySelector('[data-term-host]');
        var status = root.querySelector('[data-term-status]');
        var wantsWTerm = window.AIRDESK_MAC_TERMINAL_BACKEND === true || useWTermTerminal();
        var transcriptReplayed = false;

        function showStatus(text) {
          status.hidden = false;
          status.textContent = text;
        }

        function showStatusAction(text, actionLabel, action) {
          showStatus(text);
          if (!actionLabel) return;
          var button = document.createElement('button');
          button.type = 'button';
          button.className = 'term-retry-btn';
          button.textContent = actionLabel;
          button.addEventListener('click', action);
          status.appendChild(button);
        }

        function showRemoteStatus(text, actionLabel, action) {
          showStatusAction(text, actionLabel, action);
          debugLog('terminal.status ' + text);
        }

        function mountRemoteTerminal(config) {
          host.innerHTML = '';
          var target = document.createElement('div');
          target.className = 'wterm-term';
          target.setAttribute('data-wterm', '');
          host.appendChild(target);

          var engine = null;
          var renderingPaused = false;
          var disconnected = false;
          var restartAttempts = 0;
          var receivedOutput = false;
          var currentConfig = config;
          var pendingInput = '';
          var removalObserver = null;

          function printableInput(text) {
            return text
              .replace(/\x1b\][^\x07]*(?:\x07|\x1b\\)/g, '')
              .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
              .replace(/\x1b[()][A-Za-z0-9]/g, '')
              .replace(/\x1b[@-_]/g, '')
              .replace(/[\x00-\x1f\x7f]/g, ' ')
              .replace(/[^\x20-\x7e]/g, '')
              .replace(/\s+/g, ' ')
              .trim();
          }

          function bridge() {
            return window.webkit && window.webkit.messageHandlers
              ? window.webkit.messageHandlers.airdeskTerminal
              : null;
          }

          function post(message) {
            var handler = bridge();
            if (!handler) return false;
            message.version = 1;
            message.sessionId = window.AD && window.AD.sessionId ? window.AD.sessionId : '';
            try {
              handler.postMessage(message);
              return true;
            } catch (error) {
              debugLog('terminal.ssh.post.error ' + String(error && error.message || error));
              return false;
            }
          }

          function disconnect(sendStop) {
            if (disconnected) return;
            disconnected = true;
            if (sendStop !== false) post({ action: 'stop' });
            window.removeEventListener('airdesk-terminal-control', handleControl);
            if (removalObserver) {
              removalObserver.disconnect();
              removalObserver = null;
            }
            if (engine) {
              try { engine.destroy(); } catch (error) { /* already destroyed */ }
              engine = null;
            }
          }

          function handleControl(event) {
            var message = event && event.detail;
            if (!message || disconnected || !target.isConnected) return;

            if (message.type === 'terminalConfig') return;

            if (message.type === 'terminalStatus') {
              showRemoteStatus(message.message || 'Remote terminal status changed.');
              return;
            }

            if (message.type === 'terminalReady') {
              debugLog('terminal.ssh.ready');
              showRemoteStatus(
                (receivedOutput ? 'Reconnected to ' : 'Connected to ')
                  + (currentConfig.host || 'SSH') + '. Waiting for shell output…'
              );
              return;
            }

            if (message.type === 'terminalExit') {
              var detail = message.message || 'The SSH session ended.';
              disconnect(false);
              showRemoteStatus('Remote terminal disconnected: ' + detail, 'Retry', function () {
                mountRemoteTerminal(currentConfig);
              });
              return;
            }

            if (message.type === 'terminalData' && message.data && engine) {
              try {
                var bytes = base64ToBytes(message.data);
                debugLog('terminal.ssh.data ' + new TextDecoder().decode(bytes).replace(/\s+/g, ' ').slice(0, 120));
                engine.write(bytes);
                if (!receivedOutput) {
                  receivedOutput = true;
                  api.notify('Terminal attached to ' + (currentConfig.host || 'SSH') + ' over SSH');
                }
                status.hidden = true;
              } catch (error) {
                debugLog('terminal.ssh.write.error ' + String(error && error.message || error));
              }
            }
          }

          function fail(error) {
            if (disconnected) return;
            var message = String(error && error.message || error);
            if (restartAttempts < 2) {
              restartAttempts += 1;
              disconnect(false);
              showRemoteStatus('Reconnecting to ' + (currentConfig.host || 'SSH') + '…');
              setTimeout(function () {
                if (root.isConnected) mountRemoteTerminal(currentConfig);
              }, 300);
            } else {
              disconnect(false);
              showRemoteStatus('Could not start the remote terminal: ' + message, 'Retry', function () {
                mountRemoteTerminal(currentConfig);
              });
            }
          }

          function startEngine() {
            if (disconnected) return;
            showRemoteStatus('Starting the SSH terminal…');
            debugLog('terminal.engine=ssh');
            loadTerminalAssets().then(function () {
              if (!window.AirDeskWTerm) throw new Error('The wterm runtime is unavailable.');
              return window.AirDeskWTerm.create(target, {
                cols: 80,
                rows: 24,
                autoResize: true,
                cursorBlink: true,
                announceOutput: true,
                semanticBlocks: true,
                agentBadge: true,
                transport: {
                  send: function (text) {
                    pendingInput += text;
                    if (/[\r\n]/.test(text)) {
                      var input = printableInput(pendingInput);
                      if (input) debugLog('terminal.ssh.input ' + input.slice(0, 120));
                      pendingInput = '';
                    }
                    post({ action: 'write', data: bytesToBase64(new TextEncoder().encode(text)) });
                  },
                  sendBinary: function (bytes) {
                    post({ action: 'write', data: bytesToBase64(bytes) });
                  },
                  resize: function (cols, rows) {
                    debugLog('terminal.ssh.resize ' + cols + 'x' + rows);
                    post({ action: 'resize', columns: cols, rows: rows });
                  }
                }
              });
            }).then(function (created) {
              if (disconnected) {
                try { created.destroy(); } catch (error) { /* already destroyed */ }
                return false;
              }
              engine = created;
              target.setAttribute('data-wterm-core', 'ghostty');
              if (typeof engine.setRenderingPaused === 'function') engine.setRenderingPaused(renderingPaused);
              return engine.connect();
            }).then(function (connected) {
              if (connected === false || disconnected) return false;
              engine.fit();
              engine.focus();
              if (!post({ action: 'start' })) throw new Error('The native terminal bridge is unavailable.');
              return true;
            }).catch(fail);
          }

          window.addEventListener('airdesk-terminal-control', handleControl);
          removalObserver = new MutationObserver(function () {
            if (!target.isConnected) disconnect();
          });
          removalObserver.observe(document.body, { childList: true, subtree: true });
          startEngine();
        }

        function waitForTaskTerm() {
          return new Promise(function (resolve, reject) {
            var task = document.querySelector('#wanix wanix-task');
            var attempts = 0;
            var timer = setInterval(function () {
              if (task && task.term) {
                clearInterval(timer);
                setTimeout(resolve, 80);
              } else if (++attempts > 200) {
                clearInterval(timer);
                reject(new Error('The shell task did not allocate a terminal.'));
              }
            }, 50);
          });
        }

        function mountWTerm(attempt) {
          host.innerHTML = '';
          var target = document.createElement('div');
          target.className = 'wterm-term';
          target.setAttribute('data-wterm', '');
          host.appendChild(target);

          target._term = {
            focus: function () { if (engine) engine.focus(); },
            input: function (data) { if (engine) engine.input(data); },
            paste: function (data) { if (engine) engine.paste(data); },
            setRenderingPaused: function (paused) {
              renderingPaused = !!paused;
              if (engine && typeof engine.setRenderingPaused === 'function') engine.setRenderingPaused(renderingPaused);
            },
            onData: function () { /* WTerm owns input callbacks */ }
          };

          var engine = null;
          var renderingPaused = false;
          var reader = null;
          var writer = null;
          var readerTask = null;
          var disconnected = false;
          var queued = [];
          var queuedInput = [];
          var lineBuffer = '';
          var encoder = new TextEncoder();
          var nativeTerminalAPI = null;
          var removalObserver = null;
          var resizeObserver = null;
          var fitFrame = 0;
          var transcriptTimer = 0;
          var transcriptInFlight = false;

          var transcriptStore = null;

          function transcriptSessionId() {
            var api = window.AD;
            return String(api && api.sessionId || 'local');
          }

          function transcriptApi() {
            var runtime = window.AirDeskWTerm;
            return runtime && runtime.transcript ? runtime.transcript : null;
          }

          function transcriptStoreHandle() {
            if (transcriptStore) return transcriptStore;
            var api = transcriptApi();
            if (!api || typeof api.createStore !== 'function') return null;
            try {
              transcriptStore = api.createStore();
            } catch (error) {
              transcriptStore = null;
            }
            return transcriptStore;
          }

          function captureTranscript() {
            if (disconnected || transcriptInFlight || !engine) return;
            var api = transcriptApi();
            var store = transcriptStoreHandle();
            if (!api || !store) return;
            var current = engine;
            transcriptInFlight = true;
            current.readText().then(function (text) {
              return api.save(store, text, transcriptSessionId());
            }).then(function (saved) {
              if (disconnected || engine !== current) return;
              debugLog(saved
                ? 'terminal.transcript.saved=' + saved.length + ' session=' + transcriptSessionId()
                : 'terminal.transcript.blank session=' + transcriptSessionId());
            }).catch(function (error) {
              debugLog('terminal.transcript.capture.error ' + String(error && error.message || error));
              if (!disconnected) scheduleTranscriptCapture();
            }).then(function () {
              transcriptInFlight = false;
            });
          }

          function scheduleTranscriptCapture() {
            if (disconnected || transcriptTimer) return;
            transcriptTimer = setTimeout(function () {
              transcriptTimer = 0;
              captureTranscript();
            }, 1500);
          }

          function replayTranscript() {
            if (transcriptReplayed || !engine) return Promise.resolve(false);
            transcriptReplayed = true;
            var api = transcriptApi();
            var store = transcriptStoreHandle();
            if (!api || !store) {
              debugLog('terminal.transcript.unavailable');
              return Promise.resolve(false);
            }
            return api.read(store, transcriptSessionId()).then(function (saved) {
              debugLog('terminal.transcript.source=' + saved.length + ' session=' + transcriptSessionId());
              var replay = api.replay(saved);
              if (!replay) {
                debugLog('terminal.transcript.empty');
                return false;
              }
              engine.write(replay);
              debugLog('terminal.transcript.replayed=' + saved.length);
              return true;
            }).catch(function (error) {
              debugLog('terminal.transcript.read.error ' + String(error && error.message || error));
              return false;
            });
          }

          function captureWhenHidden() {
            if (document.hidden) captureTranscript();
          }

          document.addEventListener('visibilitychange', captureWhenHidden);
          window.addEventListener('pagehide', captureTranscript);

          function dispatchInput(method, data) {
            if (engine) {
              engine[method](data);
            } else {
              queuedInput.push({ method: method, data: data });
            }
          }

          target._term = {
            focus: function () { if (engine) engine.focus(); },
            input: function (data) { dispatchInput('input', data); },
            paste: function (data) { dispatchInput('paste', data); },
            setRenderingPaused: function (paused) {
              renderingPaused = !!paused;
              if (engine && typeof engine.setRenderingPaused === 'function') engine.setRenderingPaused(renderingPaused);
            },
            onData: function () { /* WTerm owns input callbacks */ }
          };

          function sendBytes(bytes) {
            if (disconnected) return;
            if (!writer) {
              queued.push(bytes);
              return;
            }
            writer.write(bytes).catch(function (error) {
              debugLog('wterm.write.error ' + String(error && error.message || error));
            });
          }

          if (macTerminalBridgeEnabled) {
            nativeTerminalAPI = {
              writeBase64: function (value) {
                if (disconnected || typeof value !== 'string' || value.length > 44_000) return false;
                try {
                  var bytes = base64ToBytes(value);
                  if (!bytes.length || bytes.length > 32 * 1_024) return false;
                  sendBytes(bytes);
                  return true;
                } catch (error) {
                  return false;
                }
              }
            };
            window.AirDeskMacTerminal = nativeTerminalAPI;
          }

          function publishNativeTerminalOutput(bytes) {
            if (!macTerminalBridgeEnabled || !bytes || !bytes.length) return;
            var view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
            var maximumChunkBytes = 32 * 1_024;
            for (var offset = 0; offset < view.length; offset += maximumChunkBytes) {
              if (!postMacTerminalMessage('terminalOutput', {
                data: bytesToBase64(view.subarray(offset, Math.min(view.length, offset + maximumChunkBytes)))
              })) break;
            }
          }

          function sendText(text) {
            if (disconnected) return;
            if (text.charAt(0) === '\x1b') {
              sendBytes(encoder.encode(text));
              return;
            }
            for (var index = 0; index < text.length; index++) {
              var character = text.charAt(index);
              if (character === '\x03') {
                lineBuffer = '';
                sendBytes(encoder.encode('\x03\n'));
                if (engine) engine.write('^C\r\n');
              } else if (character === '\r' || character === '\n') {
                var line = lineBuffer;
                lineBuffer = '';
                sendBytes(encoder.encode(line + '\n'));
                if (engine) engine.write('\r\n');
              } else if (character === '\x7f' || character === '\b') {
                if (lineBuffer) {
                  lineBuffer = lineBuffer.slice(0, -1);
                  if (engine) engine.write('\b \b');
                }
              } else if (character >= ' ') {
                lineBuffer += character;
                if (engine) engine.write(character);
              }
            }
          }

          function disconnect() {
            if (disconnected) return;
            disconnected = true;
            clearTimeout(transcriptTimer);
            transcriptTimer = 0;
            if (probeTimer) {
              clearTimeout(probeTimer);
              flushProbeTerminalData();
            }
            document.removeEventListener('visibilitychange', captureWhenHidden);
            window.removeEventListener('pagehide', captureTranscript);
            if (removalObserver) {
              removalObserver.disconnect();
              removalObserver = null;
            }
            if (resizeObserver) {
              resizeObserver.disconnect();
              resizeObserver = null;
            }
            if (fitFrame) {
              cancelAnimationFrame(fitFrame);
              fitFrame = 0;
            }
            if (reader) {
              try { reader.cancel(); } catch (error) { /* already closed */ }
              reader = null;
            }
            readerTask = null;
            if (writer) {
              try { writer.close(); } catch (error) { /* already closed */ }
              writer = null;
            }
            if (nativeTerminalAPI && window.AirDeskMacTerminal === nativeTerminalAPI) {
              window.AirDeskMacTerminal = null;
              postMacTerminalMessage('terminalStopped');
            }
            nativeTerminalAPI = null;
            if (engine) {
              try { engine.destroy(); } catch (error) { /* already destroyed */ }
              engine = null;
            }
          }

          function pump() {
            if (!reader || disconnected) return;
            readerTask = reader.read().then(function (result) {
              if (disconnected || result.done) return;
              if (!result.value || result.value.length === 0) {
                setTimeout(pump, 0);
                return;
              }
              probeTerminalData(result.value);
              engine.write(result.value);
              publishNativeTerminalOutput(result.value);
              scheduleTranscriptCapture();
              pump();
            }).catch(function (error) {
              if (!disconnected) debugLog('wterm.read.error ' + String(error && error.message || error));
            });
          }

          function fail(error) {
            disconnect();
            var message = String(error && error.message || error);
            if (attempt < 3) {
              showStatus('Reconnecting to the live Wanix shell…');
              setTimeout(function () { mountWTerm(attempt + 1); }, 250);
            } else {
              showStatusAction('Could not start the Wanix shell: ' + message, 'Retry', function () {
                mountWTerm(1);
              });
            }
          }

          showStatus('Starting the wterm terminal…');
          debugLog('terminal.engine=wterm');

          loadTerminalAssets().then(function () {
            if (!window.AirDeskWTerm) throw new Error('The wterm runtime is unavailable.');
            return window.AirDeskWTerm.create(target, {
              cols: 80,
              rows: 24,
              autoResize: true,
              cursorBlink: true,
              announceOutput: true,
              semanticBlocks: true,
              agentBadge: true,
              transport: {
                send: sendText,
                sendBinary: sendBytes,
                resize: function (cols, rows) {
                  if (window.AIRDESK_UITEST_PROBE) debugLog('wterm.resize ' + cols + 'x' + rows);
                  var kernel = window.AirDeskKernel;
                  if (kernel && typeof kernel.resizeTerminal === 'function') {
                    var result = kernel.resizeTerminal(cols, rows);
                    if (window.AIRDESK_UITEST_PROBE && result && typeof result.then === 'function') {
                      result.then(function (ok) {
                        var detail = '';
                        if (!ok && kernel && typeof kernel.lastResizeError === 'function') {
                          detail = ' err=' + kernel.lastResizeError();
                          if (typeof kernel.currentTerminalPath === 'function') {
                            detail += ' path=' + kernel.currentTerminalPath();
                          }
                        }
                        debugLog('kernel.resize.ok=' + ok + detail);
                      });
                    }
                  }
                }
              }
            });
          }).then(function (created) {
            if (disconnected) {
              try { created.destroy(); } catch (error) { /* already destroyed */ }
              return false;
            }
            engine = created;
            target.setAttribute('data-wterm-core', 'ghostty');
            if (typeof engine.setRenderingPaused === 'function') engine.setRenderingPaused(renderingPaused);
            debugLog('wterm.core=ghostty');
            queuedInput.splice(0).forEach(function (entry) {
              engine[entry.method](entry.data);
            });
            return engine.connect();
          }).then(function (connected) {
            if (connected === false || disconnected) return false;
            return replayTranscript().then(function () {
              debugLog('wterm.ready');
              return waitForTaskTerm();
            });
          }).then(function () {
            if (disconnected) return false;
            var kernel = window.AirDeskKernel.root();
            var task = document.querySelector('#wanix wanix-task');
            var path = task && task.term;
            if (!kernel || !path) throw new Error('The shell task did not allocate a terminal.');
            if (window.AIRDESK_UITEST_PROBE) debugLog('wterm.term=' + path);
            var pathReady = typeof window.AirDeskKernel.setTerminalPath === 'function'
              ? window.AirDeskKernel.setTerminalPath(path)
              : Promise.resolve(true);
            var dataPath = String(path) + '/data';
            return pathReady.then(function () {
              return kernel.waitFor(dataPath, 30000);
            }).then(function () {
              return Promise.all([
                kernel.openReadable(dataPath),
                kernel.openWritable(dataPath)
              ]);
            });
          }).then(function (streams) {
            if (disconnected) return false;
            reader = streams[0].getReader();
            writer = streams[1].getWriter();
            queued.splice(0).forEach(function (bytes) { sendBytes(bytes); });
            pump();
            return window.AirDeskKernel.startShell();
          }).then(function (started) {
            if (!started || disconnected) return;
            status.hidden = true;
            engine.fit();
            engine.focus();
            scheduleTranscriptCapture();
            debugLog('wterm.connected');
            api.notify('Terminal attached to live Wanix shell');
            postMacTerminalMessage('terminalReady');
            removalObserver = new MutationObserver(function () {
              if (!target.isConnected) disconnect();
            });
            removalObserver.observe(document.body, { childList: true, subtree: true });
            if (typeof ResizeObserver === 'function') {
              resizeObserver = new ResizeObserver(function () {
                if (disconnected || !engine || fitFrame) return;
                fitFrame = requestAnimationFrame(function () {
                  fitFrame = 0;
                  if (!disconnected && engine && target.offsetWidth > 0 && target.offsetHeight > 0) {
                    try { engine.fit(); } catch (error) { /* ignore transient fit races */ }
                  }
                });
              });
              resizeObserver.observe(host);
            }
          }).catch(fail);
        }

        function mountTerminal(attempt) {
          if (wantsWTerm) {
            mountWTerm(attempt);
            return;
          }
          host.innerHTML = '';
          debugLog('terminal.engine=wanix-term');
          var term = document.createElement('wanix-term');
          term.setAttribute('for', 'wanix');
          term.setAttribute('path', window.AirDeskKernel.terminalPath);
          term.setAttribute('raw', '');
          term.setAttribute('cursor-blink', 'true');
          term.setAttribute('scrollback', '5000');
          term.className = 'wanix-term';
          host.appendChild(term);
          setTimeout(function () {
            try { term.fit(); term.focus(); } catch (error) { /* terminal may still be connecting */ }
          }, 120);

          var settled = false;
          var watchdogTimer = 0;
          var connectTimer = 0;

          function settle(error) {
            if (settled) return;
            settled = true;
            clearTimeout(connectTimer);
            clearTimeout(watchdogTimer);
            if (!error) {
              status.hidden = true;
              api.notify('Terminal attached to live Wanix shell');
              return;
            }
            if (attempt < 3) {
              showStatus('Reconnecting to the live Wanix shell…');
              setTimeout(function () { mountTerminal(attempt + 1); }, 250);
            } else {
              showStatusAction('Could not start the Wanix shell: ' + String(error && error.message || error), 'Retry', function () {
                mountTerminal(1);
              });
            }
          }

          connectTimer = setTimeout(function () {
            var connected = term && typeof term.connect === 'function' ? term.connect() : Promise.resolve();
            connected.then(function () {
              return window.AirDeskKernel.startShell();
            }).then(function () {
              settle(null);
            }).catch(function (error) {
              settle(error);
            });
          }, 300);

          watchdogTimer = setTimeout(function () {
            settle(new Error('The Wanix shell did not attach in time.'));
          }, 1800);
        }

        if (remoteTerminalConfig && remoteTerminalConfig.enabled) {
          mountRemoteTerminal(remoteTerminalConfig);
          return;
        }

        function bootLocalTerminal() {
          showStatus('Connecting to the live Wanix shell…');
          window.AirDeskKernel.ready.then(waitForTaskTerm).then(function () {
            mountTerminal(1);
          }).catch(function (error) {
            showStatusAction('Wanix shell unavailable: ' + String(error && error.message || error), 'Retry', function () {
              if (window.AirDeskKernel && typeof window.AirDeskKernel.retry === 'function') {
                window.AirDeskKernel.retry();
              }
              bootLocalTerminal();
            });
          });
        }
        bootLocalTerminal();
      }
    },

    notes: {
      name: 'Notes',
      menu: 'Notes',
      width: 720,
      height: 440,
      minWidth: 460,
      minHeight: 280,
      render: function () {
        return '<div class="notes">' +
          '<aside class="notes-list">' +
            '<div class="notes-head"><span>Notes</span><button type="button" class="icon-button" data-new-note aria-label="New note" title="New note">' + icons.plus + '</button></div>' +
            '<div class="notes-items" data-notes-items></div>' +
          '</aside>' +
          '<section class="note-main">' +
            '<div class="note-meta">' +
              '<span data-note-date>Just now</span>' +
              '<div class="note-meta-actions">' +
                '<button type="button" class="note-delete-btn" data-note-delete hidden>Delete</button>' +
                '<span class="note-saved" data-saved>Saved</span>' +
              '</div>' +
            '</div>' +
            '<input class="note-title" data-note-title value="Welcome to AirDesk" aria-label="Note title">' +
            '<textarea class="note-body" data-note-body aria-label="Note body"></textarea>' +
          '</section>' +
        '</div>';
      },
      mount: function (root, api, options) {
        var builtinOrder = ['welcome', 'shortcuts', 'wanix'];
        var content = {
          welcome: 'AirDesk turns your ' + ((window.AD && window.AD.device) || 'device') + ' into a precise remote for a Wanix desktop.\n\nThis desktop is the same shell used on the external display and the Cast receiver. Pointer, scroll, keyboard, and text input all arrive through one normalized protocol.\n\nTry it:\n  · Swipe the touchpad to move the Air Cursor.\n  · Tap to click, double-tap to open a window.\n  · Long press and move to drag a title bar.\n  · Two-finger drag to scroll.\n  · Two-finger tap to right-click.\n  · Open the keyboard bar to type here.\n\nNothing on this desktop is a screenshot. Every window is live.',
          shortcuts: 'Air Cursor gestures\n\nOne finger move     Move pointer\nTap                 Click\nDouble tap          Double click\nLong press + move   Drag\nTwo-finger move     Scroll\nTwo-finger tap      Right click\n\nKeyboard bar\n\nEsc, Tab, Return, Backspace, arrows, and modifier keys map to native events. The keyboard field inserts text into the focused field.\n\nHardware keyboard\n\nWhen a hardware keyboard is connected, its text is forwarded over the same input channel.',
          wanix: 'Wanix is a WebAssembly-native workspace. The kernel and userland run inside the browser sandbox, so the desktop state lives with the page.\n\nAirDesk ships a live Wanix kernel inside this desktop shell. Finder and Notes read and write the same namespace. The runtime announces readiness only after its bridge is live; AirDesk never treats a page load as success.\n\nInput is normalized to 0…1 coordinates, so the same events work on a device preview, a TV, or a Cast receiver at any resolution.'
        };
        var itemsHost = root.querySelector('[data-notes-items]');
        var title = root.querySelector('[data-note-title]');
        var body = root.querySelector('[data-note-body]');
        var saved = root.querySelector('[data-saved]');
        var date = root.querySelector('[data-note-date]');
        var deleteBtn = root.querySelector('[data-note-delete]');
        var active = 'welcome';
        var storageKey = 'airdesk.notes.v1';
        var store = {};
        var filePath = null;
        var saveTimer = 0;
        var fileLoadToken = 0;
        var dirty = false;
        options = options || {};

        try { store = JSON.parse(localStorage.getItem(storageKey) || '{}'); } catch (error) { store = {}; }

        function isBuiltin(key) {
          return builtinOrder.indexOf(key) !== -1;
        }

        function defaultTitle(key) {
          return key === 'welcome' ? 'Welcome to AirDesk' : key === 'shortcuts' ? 'Remote shortcuts' : key === 'wanix' ? 'About Wanix' : 'Untitled note';
        }

        function basename(path) {
          var parts = String(path || '').split('/');
          return parts[parts.length - 1] || 'Note';
        }

        function formatTimestamp(ts) {
          if (!ts) return 'Bundled guide';
          try {
            var now = new Date();
            var value = new Date(ts);
            if (now.getTime() - value.getTime() < 60000) return 'Just now';
            var sameDay = now.toDateString() === value.toDateString();
            if (sameDay) {
              return 'Today at ' + value.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
            }
            return value.toLocaleDateString([], { month: 'short', day: 'numeric' });
          } catch (error) {
            return 'Saved';
          }
        }

        function formatShortDate(ts, key) {
          if (!ts) return key === 'welcome' ? 'Guide' : 'Reference';
          try {
            var now = new Date();
            var value = new Date(ts);
            if (now.toDateString() === value.toDateString()) {
              return value.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
            }
            return value.toLocaleDateString([], { month: 'short', day: 'numeric' });
          } catch (error) {
            return 'Saved';
          }
        }

        function snippetFor(text) {
          var line = String(text || '').split('\n').map(function (s) { return s.trim(); }).filter(Boolean)[0] || 'Empty note';
          return line.slice(0, 72);
        }

        function allNoteKeys() {
          var custom = Object.keys(store).filter(function (key) {
            return !isBuiltin(key) && store[key] && typeof store[key] === 'object';
          }).sort(function (a, b) {
            return (store[b].updatedAt || 0) - (store[a].updatedAt || 0);
          });
          return custom.concat(builtinOrder);
        }

        function renderList() {
          var keys = allNoteKeys();
          itemsHost.innerHTML = keys.map(function (key) {
            var entry = store[key];
            var noteTitle = (entry && entry.title) || defaultTitle(key);
            var noteBody = entry ? entry.body : (content[key] || '');
            var selected = !filePath && active === key;
            return '<button type="button" class="note-row' + (selected ? ' selected' : '') + '" data-note="' + escapeHTML(key) + '">' +
              '<strong>' + escapeHTML(noteTitle || 'Untitled note') + '</strong>' +
              '<span>' + escapeHTML(snippetFor(noteBody)) + '</span>' +
              '<small>' + escapeHTML(formatShortDate(entry && entry.updatedAt, key)) + '</small>' +
            '</button>';
          }).join('');
        }

        function persistLocal() {
          try { localStorage.setItem(storageKey, JSON.stringify(store)); } catch (error) { /* local file storage can be unavailable */ }
        }

        function persistFileNow(targetPath, text) {
          if (!targetPath) return;
          window.AirDeskKernel.writeText(targetPath, text).then(function () {
            if (filePath === targetPath) saved.textContent = 'Saved';
          }).catch(function () {
            if (filePath === targetPath) saved.textContent = 'Not saved';
          });
        }

        function persistStoreNow() {
          persistLocal();
          window.AirDeskKernel.writeText('opfs/notes.json', JSON.stringify(store)).then(function () {
            if (!filePath) saved.textContent = 'Saved';
          }).catch(function () {
            if (!filePath) saved.textContent = 'Local only';
          });
        }

        function flushPendingSave() {
          if (!saveTimer && !dirty) return;
          clearTimeout(saveTimer);
          saveTimer = 0;
          dirty = false;
          if (filePath) {
            persistFileNow(filePath, body.value);
          } else if (active) {
            store[active] = {
              title: title.value,
              body: body.value,
              updatedAt: Date.now()
            };
            persistStoreNow();
          }
        }

        function load(key) {
          flushPendingSave();
          fileLoadToken++;
          filePath = null;
          active = key;
          title.readOnly = false;
          var stored = store[key];
          title.value = stored ? stored.title : defaultTitle(key);
          body.value = stored ? stored.body : (content[key] || '');
          date.textContent = stored && stored.updatedAt ? formatTimestamp(stored.updatedAt) : (isBuiltin(key) ? 'Bundled guide' : 'Just now');
          saved.textContent = stored ? 'Saved' : 'Local';
          deleteBtn.hidden = isBuiltin(key);
          renderList();
        }

        function createNote() {
          flushPendingSave();
          fileLoadToken++;
          filePath = null;
          active = 'new-' + Date.now();
          title.readOnly = false;
          store[active] = {
            title: 'New note',
            body: '',
            updatedAt: Date.now()
          };
          title.value = 'New note';
          body.value = '';
          date.textContent = 'Just now';
          saved.textContent = 'Draft';
          deleteBtn.hidden = false;
          persistLocal();
          renderList();
          title.focus();
          title.select();
        }

        function loadFile(path) {
          flushPendingSave();
          var token = ++fileLoadToken;
          filePath = path;
          active = 'file:' + path;
          title.readOnly = true;
          title.value = basename(path);
          body.value = 'Loading from Wanix…';
          date.textContent = 'Wanix · ' + path;
          saved.textContent = 'Loading…';
          deleteBtn.hidden = true;
          renderList();
          window.AirDeskKernel.readText(path).then(function (text) {
            if (token !== fileLoadToken) return;
            body.value = text;
            saved.textContent = 'Loaded';
          }).catch(function (error) {
            if (token !== fileLoadToken) return;
            body.value = '';
            saved.textContent = 'Unavailable';
            api.notify('Could not open ' + basename(path) + ': ' + String(error && error.message || error));
          });
        }

        function save() {
          dirty = true;
          saved.textContent = 'Saving…';
          clearTimeout(saveTimer);
          if (filePath) {
            var targetPath = filePath;
            var targetText = body.value;
            saveTimer = setTimeout(function () {
              saveTimer = 0;
              dirty = false;
              persistFileNow(targetPath, targetText);
            }, 280);
            return;
          }
          var nowTs = Date.now();
          store[active] = { title: title.value, body: body.value, updatedAt: nowTs };
          date.textContent = formatTimestamp(nowTs);
          persistLocal();
          renderList();
          saveTimer = setTimeout(function () {
            saveTimer = 0;
            dirty = false;
            persistStoreNow();
          }, 280);
        }

        function hydrate() {
          window.AirDeskKernel.ready.then(function () {
            return window.AirDeskKernel.readText('opfs/notes.json');
          }).then(function (text) {
            if (!text) return;
            try {
              var remote = JSON.parse(text);
              Object.keys(remote).forEach(function (key) {
                if (!store[key]) store[key] = remote[key];
              });
            } catch (error) { /* ignore malformed workspace notes */ }
            renderList();
            if (!filePath && !dirty) load(active);
          }).catch(function () { /* notes stay local until OPFS is available */ });
        }

        itemsHost.addEventListener('click', function (event) {
          var row = event.target.closest('.note-row');
          if (!row) return;
          load(row.getAttribute('data-note'));
        });
        root.querySelector('[data-new-note]').addEventListener('click', createNote);
        deleteBtn.addEventListener('click', function () {
          if (filePath || isBuiltin(active)) return;
          var removed = active;
          clearTimeout(saveTimer);
          saveTimer = 0;
          dirty = false;
          delete store[removed];
          persistStoreNow();
          var remaining = allNoteKeys();
          load(remaining[0] || 'welcome');
          api.notify('Note deleted');
        });
        root.addEventListener('airdesk-open-file', function (event) {
          if (event.detail) loadFile(event.detail);
        });
        root.addEventListener('airdesk-new-note', function () {
          createNote();
        });
        title.addEventListener('input', function () {
          if (title.readOnly) return;
          save();
        });
        body.addEventListener('input', save);

        if (options.path) {
          loadFile(options.path);
        } else if (options.create) {
          createNote();
          hydrate();
        } else {
          load('welcome');
          hydrate();
        }
        setTimeout(function () { (options.create ? title : body).focus(); }, 300);
      }
    },

    workbench: {
      name: 'Workbench',
      menu: 'Workbench',
      width: 780,
      height: 500,
      minWidth: 520,
      minHeight: 340,
      render: function () {
        return '<div class="workbench">' +
          '<header class="workbench-head">' +
            '<div><span class="workbench-kicker">LIVE WORKSPACE</span><h1>Workbench</h1><p>Runtime, files, and session health.</p></div>' +
            '<button class="workbench-refresh" data-workbench-refresh>Refresh</button>' +
          '</header>' +
          '<div class="workbench-grid">' +
            '<section class="workbench-card workbench-runtime">' +
              '<div class="workbench-card-head"><span>Runtime</span><span class="workbench-live" data-workbench-live><span></span>CHECKING</span></div>' +
              '<div class="workbench-metrics">' +
                '<div><span>Kernel</span><strong data-workbench-kernel>Wanix 0.4</strong></div>' +
                '<div><span>Persistence</span><strong data-workbench-persistence>Checking…</strong></div>' +
                '<div><span>Bridge</span><strong>Input v1</strong></div>' +
                '<div><span>Session</span><strong data-workbench-session>local</strong></div>' +
              '</div>' +
              '<div class="workbench-error" data-workbench-error hidden></div>' +
            '</section>' +
            '<section class="workbench-card workbench-actions-card">' +
              '<div class="workbench-card-head"><span>Quick actions</span></div>' +
              '<div class="workbench-actions">' +
                '<button class="workbench-action" data-workbench-open="terminal"><span class="workbench-action-icon">' + icons.terminal + '</span><strong>Terminal</strong><small>Run a command</small></button>' +
                '<button class="workbench-action" data-workbench-open="finder"><span class="workbench-action-icon">' + icons.folder + '</span><strong>Finder</strong><small>Browse workspace</small></button>' +
                '<button class="workbench-action" data-workbench-open="notes"><span class="workbench-action-icon">' + icons.notes + '</span><strong>Notes</strong><small>Write a note</small></button>' +
                '<button class="workbench-action" data-workbench-spotlight><span class="workbench-action-icon">' + icons.search + '</span><strong>Spotlight</strong><small>Find anything</small></button>' +
              '</div>' +
            '</section>' +
            '<section class="workbench-card workbench-files-card">' +
              '<div class="workbench-card-head"><span>Workspace</span><span data-workbench-count>—</span></div>' +
              '<div class="workbench-files" data-workbench-files><div class="workbench-empty">Reading opfs/…</div></div>' +
            '</section>' +
            '<section class="workbench-card workbench-session-card">' +
              '<div class="workbench-card-head"><span>Session</span></div>' +
              '<p class="workbench-copy">Finder, Notes, Terminal, and the Air Cursor share one live Wanix namespace. Workspace snapshots restore after a reload.</p>' +
              '<div class="workbench-foot"><span data-workbench-footprint>—</span><button data-workbench-open="finder">Open Finder</button></div>' +
            '</section>' +
          '</div>' +
        '</div>';
      },
      mount: function (root, api) {
        var kernel = window.AirDeskKernel;
        var labels = {
          opfs: 'OPFS',
          indexeddb: 'IndexedDB snapshot',
          localstorage: 'localStorage snapshot',
          ram: 'Memory only'
        };
        var error = root.querySelector('[data-workbench-error]');
        var count = root.querySelector('[data-workbench-count]');
        var files = root.querySelector('[data-workbench-files]');
        var footprint = root.querySelector('[data-workbench-footprint]');
        var session = new URLSearchParams(location.search).get('session') || 'local-preview';
        var refreshToken = 0;

        root.querySelector('[data-workbench-session]').textContent = session;
        root.querySelector('[data-workbench-persistence]').textContent =
          labels[kernel.persistence ? kernel.persistence() : 'opfs'] || 'Unknown';

        var persistError = kernel.lastPersistError ? kernel.lastPersistError() : null;
        if (persistError) {
          error.hidden = false;
          error.textContent = persistError;
        }

        function formatBytes(bytes) {
          if (!bytes) return '0 B';
          if (bytes < 1024) return bytes + ' B';
          if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
          return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
        }

        function renderEntries(totalCount, stats) {
          count.textContent = totalCount + (totalCount === 1 ? ' item' : ' items');
          var total = stats.reduce(function (sum, item) { return sum + (item.isDir ? 0 : item.size); }, 0);
          footprint.textContent = formatBytes(total) + ' in opfs';
          if (!stats.length) {
            files.innerHTML = '<div class="workbench-empty">The workspace is empty. Create files in Notes or the Terminal.</div>';
            return;
          }
          files.innerHTML = stats.map(function (item) {
            return '<button class="workbench-file" data-workbench-file="' + escapeHTML(item.path) + '" data-kind="' + (item.isDir ? 'folder' : 'file') + '">' +
              '<span class="workbench-file-icon">' + (item.isDir ? icons.folder : icons.document) + '</span>' +
              '<span class="workbench-file-name">' + escapeHTML(item.name) + '</span>' +
              '<span class="workbench-file-meta">' + (item.isDir ? 'Folder' : formatBytes(item.size)) + '</span>' +
            '</button>';
          }).join('');
        }

        function refresh() {
          var token = ++refreshToken;
          count.textContent = 'Reading…';
          footprint.textContent = '—';
          kernel.list('opfs').then(function (allEntries) {
            if (token !== refreshToken) return;
            var entries = (allEntries || []).slice(0, 8);
            var stats = entries.map(function (entry) {
              var isDir = entry.charAt(entry.length - 1) === '/';
              var name = isDir ? entry.slice(0, -1) : entry;
              var path = 'opfs/' + name;
              return kernel.stat(path).then(function (info) {
                return { name: name, path: path, isDir: isDir, size: info && info.Size || 0 };
              }).catch(function () {
                return { name: name, path: path, isDir: isDir, size: 0 };
              });
            });
            Promise.all(stats).then(function (items) {
              if (token !== refreshToken) return;
              renderEntries((allEntries || []).length, items);
            });
          }).catch(function (cause) {
            if (token !== refreshToken) return;
            count.textContent = 'Unavailable';
            files.innerHTML = '<div class="workbench-empty">' + escapeHTML(String(cause && cause.message || cause)) + '</div>';
          });
        }

        root.querySelector('[data-workbench-refresh]').addEventListener('click', refresh);
        root.querySelectorAll('[data-workbench-open]').forEach(function (button) {
          button.addEventListener('click', function () {
            api.openApp(button.getAttribute('data-workbench-open'));
          });
        });
        root.querySelector('[data-workbench-spotlight]').addEventListener('click', function () {
          if (api.openSpotlight) api.openSpotlight();
          else api.notify('Spotlight is available from the menu bar.');
        });
        files.addEventListener('click', function (event) {
          var file = event.target.closest('[data-workbench-file]');
          if (!file) return;
          if (file.getAttribute('data-kind') === 'folder') {
            api.openApp('finder');
          } else {
            api.openApp('notes', { path: file.getAttribute('data-workbench-file') });
          }
        });

        var liveBadge = root.querySelector('[data-workbench-live]');
        kernel.ready.then(function () {
          if (liveBadge) {
            liveBadge.classList.remove('offline');
            liveBadge.innerHTML = '<span></span>LIVE';
          }
          refresh();
        }).catch(function (cause) {
          if (liveBadge) {
            liveBadge.classList.add('offline');
            liveBadge.innerHTML = '<span></span>OFFLINE';
          }
          count.textContent = 'Offline';
          files.innerHTML = '<div class="workbench-empty">Wanix kernel unavailable: ' + escapeHTML(String(cause && cause.message || cause)) + '</div>';
        });
      }
    },

    settings: {
      name: 'Settings',
      menu: 'System Settings',
      width: 640,
      height: 468,
      minWidth: 480,
      minHeight: 340,
      render: function () {
        return '<div class="settings-app">' +
          '<aside class="settings-side" role="tablist" aria-label="Settings sections">' +
            '<div class="settings-user"><span class="avatar">A</span><span><strong>AirDesk</strong><small>Wanix workspace</small></span></div>' +
            '<button type="button" class="settings-tab selected" role="tab" aria-selected="true" data-settings-tab="appearance">Appearance</button>' +
            '<button type="button" class="settings-tab" role="tab" aria-selected="false" data-settings-tab="dock">Desktop &amp; Dock</button>' +
            '<button type="button" class="settings-tab" role="tab" aria-selected="false" data-settings-tab="keyboard">Keyboard</button>' +
            '<button type="button" class="settings-tab" role="tab" aria-selected="false" data-settings-tab="privacy">Privacy &amp; Storage</button>' +
          '</aside>' +
          '<section class="settings-main">' +
            '<div class="settings-panel" data-settings-panel="appearance">' +
              '<h2>Appearance</h2>' +
              '<div class="setting-card">' +
                '<div class="setting-row"><div><strong>Theme</strong><span>Applies to the shell and running apps.</span></div>' +
                  '<div class="segmented" data-theme-group><button type="button" data-theme="dark">Dark</button><button type="button" data-theme="light">Light</button></div></div>' +
                '<div class="setting-row"><div><strong>Wallpaper</strong><span>Choose a desktop backdrop.</span></div>' +
                  '<div class="wallpaper-options" data-wallpaper-group>' +
                    '<button type="button" data-wallpaper="aurora" class="wall-option aurora" aria-label="Aurora"></button>' +
                    '<button type="button" data-wallpaper="dune" class="wall-option dune" aria-label="Dune"></button>' +
                    '<button type="button" data-wallpaper="graphite" class="wall-option graphite" aria-label="Graphite"></button>' +
                  '</div></div>' +
                '<div class="setting-row"><div><strong>Reduce transparency</strong><span>Use solid menu bar and Dock surfaces.</span></div>' +
                  '<button type="button" class="switch" data-toggle="transparency" aria-label="Reduce transparency" aria-pressed="false"><span></span></button></div>' +
                '<div class="setting-row"><div><strong>Window animations</strong><span>Gentle scale and fade when opening apps.</span></div>' +
                  '<button type="button" class="switch is-on" data-toggle="animation" aria-label="Window animations" aria-pressed="true"><span></span></button></div>' +
              '</div>' +
              '<div class="settings-note">' + appIcon('welcome', 'tiny') + '<div><strong>AirDesk 1.0</strong><span>Bundled Wanix desktop shell · bridge v1<br>Preferences are saved to this runtime.</span></div></div>' +
            '</div>' +
            '<div class="settings-panel" data-settings-panel="dock" hidden>' +
              '<h2>Desktop &amp; Dock</h2>' +
              '<div class="setting-card">' +
                '<div class="setting-row"><div><strong>Show Dock</strong><span>Keep the application launcher pinned at the bottom edge.</span></div>' +
                  '<button type="button" class="switch is-on" data-toggle="dock" aria-label="Show Dock" aria-pressed="true"><span></span></button></div>' +
                '<div class="setting-row"><div><strong>Window arrangement</strong><span>Arrange all open windows immediately.</span></div>' +
                  '<div class="segmented">' +
                    '<button type="button" data-layout-action="bsp">Grid</button>' +
                    '<button type="button" data-layout-action="ribbon">Ribbon</button>' +
                    '<button type="button" data-layout-action="cascade">Cascade</button>' +
                  '</div></div>' +
                '<div class="setting-row"><div><strong>Air Cursor gestures</strong><span>Review touchpad move, drag, scroll, and right-click gestures.</span></div>' +
                  '<button type="button" class="setting-btn" data-show-gestures>Show Guide</button></div>' +
              '</div>' +
            '</div>' +
            '<div class="settings-panel" data-settings-panel="keyboard" hidden>' +
              '<h2>Keyboard &amp; Terminal</h2>' +
              '<div class="setting-card">' +
                '<div class="setting-row"><div><strong>Terminal renderer</strong><span>Switch between Ghostty-based WTerm and the legacy terminal.</span></div>' +
                  '<div class="segmented" data-terminal-group><button type="button" data-terminal-engine="wterm">WTerm</button><button type="button" data-terminal-engine="legacy">Legacy</button></div></div>' +
              '</div>' +
              '<div class="setting-card settings-shortcuts">' +
                '<div class="setting-row"><div><strong>Spotlight Search</strong><span>Open apps, files, and layout commands.</span></div><kbd>⌘K</kbd></div>' +
                '<div class="setting-row"><div><strong>Cycle Open Windows</strong><span>Switch focus across open windows.</span></div><kbd>⌘`</kbd></div>' +
                '<div class="setting-row"><div><strong>System Settings</strong><span>Open appearance and shell controls.</span></div><kbd>⌘,</kbd></div>' +
                '<div class="setting-row"><div><strong>Close / Minimize Window</strong><span>Applies to the active window outside Terminal.</span></div><span><kbd>⌘W</kbd> <kbd>⌘M</kbd></span></div>' +
                '<div class="setting-row"><div><strong>Dismiss Overlay</strong><span>Close Spotlight, menus, or the Gesture Guide.</span></div><kbd>Esc</kbd></div>' +
              '</div>' +
            '</div>' +
            '<div class="settings-panel" data-settings-panel="privacy" hidden>' +
              '<h2>Privacy &amp; Storage</h2>' +
              '<div class="setting-card">' +
                '<div class="setting-row"><div><strong>Workspace persistence</strong><span data-settings-persistence>Checking local storage…</span></div>' +
                  '<button type="button" class="setting-btn" data-snapshot-now>Save Snapshot</button></div>' +
                '<div class="setting-row"><div><strong>Shell preferences</strong><span>Restore default dark theme, Aurora wallpaper, and motion settings.</span></div>' +
                  '<button type="button" class="setting-btn" data-reset-prefs>Reset Defaults</button></div>' +
              '</div>' +
              '<div class="settings-note">' + appIcon('finder', 'tiny') + '<div><strong>Local-first sandbox</strong><span>Files and notes stay inside this browser origin&apos;s Wanix workspace. No external network calls are made by the desktop shell.</span></div></div>' +
            '</div>' +
          '</section>' +
        '</div>';
      },
      mount: function (root, api) {
        var themeButtons = root.querySelectorAll('[data-theme]');
        var wallpaperButtons = root.querySelectorAll('[data-wallpaper]');
        var terminalButtons = root.querySelectorAll('[data-terminal-engine]');
        var persistenceLabel = root.querySelector('[data-settings-persistence]');
        var persistenceNames = {
          opfs: 'Origin Private File System (OPFS)',
          indexeddb: 'IndexedDB workspace snapshot',
          localstorage: 'localStorage workspace snapshot',
          ram: 'In-memory session (not persisted across reload)'
        };

        function currentTerminalEngine() {
          try { return localStorage.getItem('airdesk.terminal') === 'legacy' ? 'legacy' : 'wterm'; } catch (error) { return 'wterm'; }
        }

        function sync() {
          themeButtons.forEach(function (button) {
            button.classList.toggle('selected', button.getAttribute('data-theme') === api.getAppearance());
          });
          var wallpaper = document.body.getAttribute('data-wallpaper') || 'aurora';
          wallpaperButtons.forEach(function (button) {
            button.classList.toggle('selected', button.getAttribute('data-wallpaper') === wallpaper);
          });
          var termEngine = currentTerminalEngine();
          terminalButtons.forEach(function (button) {
            button.classList.toggle('selected', button.getAttribute('data-terminal-engine') === termEngine);
          });
          root.querySelectorAll('.switch').forEach(function (button) {
            var key = button.getAttribute('data-toggle');
            var on = false;
            if (key === 'transparency') on = document.body.classList.contains('reduce-transparency');
            else if (key === 'animation') on = !document.body.classList.contains('no-motion');
            else if (key === 'dock') on = api.isDockHidden ? !api.isDockHidden() : !document.body.classList.contains('dock-hidden');
            button.classList.toggle('is-on', on);
            button.setAttribute('aria-pressed', String(on));
          });
          if (persistenceLabel && window.AirDeskKernel && typeof window.AirDeskKernel.persistence === 'function') {
            var mode = window.AirDeskKernel.persistence();
            persistenceLabel.textContent = persistenceNames[mode] || 'Local workspace';
          }
        }

        themeButtons.forEach(function (button) {
          button.addEventListener('click', function () {
            api.setAppearance(button.getAttribute('data-theme'));
            sync();
          });
        });
        wallpaperButtons.forEach(function (button) {
          button.addEventListener('click', function () {
            api.setWallpaper(button.getAttribute('data-wallpaper'));
            sync();
          });
        });
        terminalButtons.forEach(function (button) {
          button.addEventListener('click', function () {
            var mode = button.getAttribute('data-terminal-engine');
            try { localStorage.setItem('airdesk.terminal', mode); } catch (error) { /* storage unavailable */ }
            sync();
            if (window.AirDeskDesktop && typeof window.AirDeskDesktop.reopenApp === 'function') {
              window.AirDeskDesktop.reopenApp('terminal');
            }
            api.notify('Terminal renderer: ' + (mode === 'legacy' ? 'Legacy' : 'WTerm'));
          });
        });
        root.querySelectorAll('.switch').forEach(function (button) {
          button.addEventListener('click', function () {
            var key = button.getAttribute('data-toggle');
            if (key === 'transparency') {
              var reduced = !document.body.classList.contains('reduce-transparency');
              document.body.classList.toggle('reduce-transparency', reduced);
              if (api.savePreference) api.savePreference('reduce-transparency', String(reduced));
              api.notify(reduced ? 'Transparency reduced' : 'Transparency restored');
            } else if (key === 'animation') {
              var noMotion = !document.body.classList.contains('no-motion');
              document.body.classList.toggle('no-motion', noMotion);
              if (api.savePreference) api.savePreference('no-motion', String(noMotion));
              api.notify(noMotion ? 'Window animations off' : 'Window animations on');
            } else if (key === 'dock') {
              if (api.toggleDock) api.toggleDock();
              else document.body.classList.toggle('dock-hidden');
            }
            sync();
          });
        });
        root.querySelectorAll('[data-layout-action]').forEach(function (button) {
          button.addEventListener('click', function () {
            var action = button.getAttribute('data-layout-action');
            if (action === 'cascade' && api.cascadeWindows) api.cascadeWindows();
            else if (api.tileWindows) api.tileWindows(action);
          });
        });
        var gesturesBtn = root.querySelector('[data-show-gestures]');
        if (gesturesBtn) {
          gesturesBtn.addEventListener('click', function () {
            if (api.showGestures) api.showGestures();
          });
        }
        var snapshotBtn = root.querySelector('[data-snapshot-now]');
        if (snapshotBtn) {
          snapshotBtn.addEventListener('click', function () {
            if (window.AirDeskKernel && typeof window.AirDeskKernel.snapshot === 'function') {
              snapshotBtn.disabled = true;
              Promise.resolve(window.AirDeskKernel.snapshot()).then(function () {
                api.notify('Workspace snapshot saved');
                sync();
              }).catch(function () {
                api.notify('Could not save workspace snapshot');
              }).then(function () {
                snapshotBtn.disabled = false;
              });
            } else {
              api.notify('Workspace snapshot is managed automatically');
            }
          });
        }
        var resetBtn = root.querySelector('[data-reset-prefs]');
        if (resetBtn) {
          resetBtn.addEventListener('click', function () {
            if (api.resetPreferences) api.resetPreferences();
            sync();
          });
        }
        root.querySelectorAll('[data-settings-tab]').forEach(function (tab) {
          tab.addEventListener('click', function () {
            var target = tab.getAttribute('data-settings-tab');
            root.querySelectorAll('[data-settings-tab]').forEach(function (item) {
              var active = item === tab;
              item.classList.toggle('selected', active);
              item.setAttribute('aria-selected', String(active));
            });
            root.querySelectorAll('[data-settings-panel]').forEach(function (panel) {
              panel.hidden = panel.getAttribute('data-settings-panel') !== target;
            });
            sync();
          });
        });
        sync();
      }
    },

    welcome: {
      name: 'AirDesk',
      menu: 'AirDesk',
      width: 620,
      height: 430,
      minWidth: 440,
      minHeight: 330,
      render: function () {
        return '<div class="welcome-app">' +
          '<div class="welcome-glow"></div>' +
          '<div class="welcome-mark">' + appIcon('welcome', 'hero') + '</div>' +
          '<h1>AirDesk</h1>' +
          '<p class="welcome-sub">A Wanix desktop, controlled from the couch.</p>' +
          '<p class="welcome-meta"><span>Desktop ready</span><span aria-hidden="true">·</span><span>Input bridge v1</span><span aria-hidden="true">·</span><span>Wanix 0.4</span></p>' +
          '<div class="welcome-cards">' +
            '<button type="button" class="welcome-card" data-open-app="terminal"><span class="card-icon">' + appIcon('terminal', 'tiny') + '</span><strong>Terminal</strong><span>Run a command in the live shell.</span><span class="card-link">Open Terminal ' + icons.chevron + '</span></button>' +
            '<button type="button" class="welcome-card" data-open-app="notes"><span class="card-icon">' + appIcon('notes', 'tiny') + '</span><strong>Notes</strong><span>Type from your ' + ((window.AD && window.AD.device) || 'device') + ' keyboard.</span><span class="card-link">Open Notes ' + icons.chevron + '</span></button>' +
            '<button type="button" class="welcome-card" data-open-app="finder"><span class="card-icon">' + appIcon('finder', 'tiny') + '</span><strong>Finder</strong><span>Browse the bundled workspace.</span><span class="card-link">Open Finder ' + icons.chevron + '</span></button>' +
          '</div>' +
          '<div class="welcome-foot"><span>Swipe to move · Tap to click · Long press to drag</span><div class="welcome-foot-actions"><button type="button" data-show-gestures>Gesture Guide</button><button type="button" data-open-app="settings">Settings</button></div></div>' +
        '</div>';
      },
      mount: function (root, api) {
        root.querySelectorAll('[data-open-app]').forEach(function (button) {
          button.addEventListener('click', function () { api.openApp(button.getAttribute('data-open-app')); });
        });
        var guideBtn = root.querySelector('[data-show-gestures]');
        if (guideBtn) {
          guideBtn.addEventListener('click', function () {
            if (api.showGestures) api.showGestures();
          });
        }
      }
    },

    trash: {
      name: 'Trash',
      menu: 'Finder',
      width: 540,
      height: 360,
      render: function () {
        return '<div class="empty-state large"><span class="empty-glyph">' + icons.trash + '</span><strong>Trash is empty</strong><span>Deleted files from the Wanix workspace would appear here.</span></div>';
      }
    }
  };

  window.AirDeskIcons = icons;
  window.AirDeskAppIcon = appIcon;

  function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, function (character) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character];
    });
  }
})();
