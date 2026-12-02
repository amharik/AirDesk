/* AirDesk window manager and input surface. */
(function () {
  'use strict';

  var apps = window.AirDeskApps || {};
  var icons = window.AirDeskIcons || {};
  var appIcon = window.AirDeskAppIcon || function () { return ''; };
  var AD = window.AD;
  if (!AD) return;

  var $ = function (selector, root) { return (root || document).querySelector(selector); };
  var $$ = function (selector, root) { return Array.prototype.slice.call((root || document).querySelectorAll(selector)); };
  var clamp = function (value, min, max) { return Math.min(Math.max(value, min), max); };

  var state = {
    windows: [],
    focused: null,
    z: 100,
    pointer: { x: window.innerWidth / 2, y: window.innerHeight / 2 },
    pointerVisible: false,
    hostCursorSuppressed: false,
    drag: null,
    downTarget: null,
    hoverElement: null,
    typingHintShown: false
  };

  var nativeInputCaptured = false;
  var previewKeyboardRouting = true;
  var appearance = 'dark';
  var wallpaper = 'aurora';
  var toastTimer = 0;
  var clockTimer = 0;
  var menuButton = null;
  var bootHidden = false;

  var desktop = $('#desktop');
  var windowLayer = $('#window-layer');
  var cursor = $('#cursor');
  var clock = $('#clock');
  var activeAppLabel = $('#active-app');
  var dock = $('#dock');
  var spotlight = $('#spotlight');
  var spotlightInput = $('#spotlight-input');
  var spotlightResults = $('#spotlight-results');
  var contextMenu = $('#context-menu');
  var toast = $('#toast');
  var boot = $('#boot');

  var winboxManager = null;
  var lastRootRefreshWidth = 0;
  var useWinBox = false;
  var gesturesRequested = false;
  try {
    var params = new URLSearchParams(window.location.search);
    var requestedManager = params.get('windowManager');
    var savedManager = loadPreference('window-manager', 'winbox');
    useWinBox = requestedManager ? requestedManager !== 'legacy' : savedManager !== 'legacy';
    gesturesRequested = params.get('gestures') === '1';
  } catch (error) { /* URLSearchParams can be unavailable in older webviews */ }
  if (useWinBox && window.AirDeskWinBox && windowLayer) {
    winboxManager = window.AirDeskWinBox.createManager({
      root: windowLayer,
      insets: { top: 39, right: 0, bottom: 96, left: 0 }
    });
  }
  useWinBox = !!winboxManager;
  document.body.setAttribute('data-window-manager', useWinBox ? 'winbox' : 'legacy');

  function winboxInsets() {
    var menubar = $('#menubar');
    var dockShell = $('#dock-shell');
    var top = menubar ? menubar.getBoundingClientRect().bottom + 4 : 39;
    var bottom = dockShell ? Math.max(8, window.innerHeight - dockShell.getBoundingClientRect().top + 6) : 96;
    return { top: Math.round(top), right: 0, bottom: Math.round(bottom), left: 0 };
  }

  function loadPreference(key, fallback) {
    try {
      var value = localStorage.getItem('airdesk.' + key);
      return value === null ? fallback : value;
    } catch (error) {
      return fallback;
    }
  }

  function savePreference(key, value) {
    try { localStorage.setItem('airdesk.' + key, value); } catch (error) { /* local file storage can be unavailable */ }
  }

  function setAppearance(value, announce) {
    appearance = value === 'light' ? 'light' : 'dark';
    document.body.setAttribute('data-appearance', appearance);
    document.documentElement.setAttribute('data-appearance', appearance);
    savePreference('appearance', appearance);
    if (announce) notify(appearance === 'light' ? 'Light appearance' : 'Dark appearance');
  }

  function setWallpaper(value) {
    var allowed = ['aurora', 'dune', 'graphite'];
    wallpaper = allowed.indexOf(value) >= 0 ? value : 'aurora';
    document.body.setAttribute('data-wallpaper', wallpaper);
    savePreference('wallpaper', wallpaper);
    notify('Wallpaper · ' + wallpaper.charAt(0).toUpperCase() + wallpaper.slice(1));
  }

  function notify(text) {
    if (!toast || !text) return;
    toast.textContent = text;
    toast.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.classList.remove('visible'); }, 2200);
  }

  function showGestureTutorial(force) {
    var existing = document.getElementById('gesture-tutorial');
    if (existing) existing.remove();
    if (!force && loadPreference('gesture-tutorial', '') === 'done') return;
    var overlay = document.createElement('div');
    overlay.id = 'gesture-tutorial';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'AirDesk gestures');
    overlay.innerHTML =
      '<div class="gesture-card">' +
        '<h2>Air Cursor gestures</h2>' +
        '<dl class="gesture-list">' +
          '<div><dt>One finger move</dt><dd>Move pointer</dd></div>' +
          '<div><dt>Tap</dt><dd>Click</dd></div>' +
          '<div><dt>Double tap</dt><dd>Double click</dd></div>' +
          '<div><dt>Long press + move</dt><dd>Drag</dd></div>' +
          '<div><dt>Two-finger move</dt><dd>Scroll</dd></div>' +
          '<div><dt>Two-finger tap</dt><dd>Right click</dd></div>' +
        '</dl>' +
        '<p class="gesture-foot">Find this anytime in Help \u2192 Show Gestures.</p>' +
        '<button type="button" class="gesture-dismiss" aria-label="Got it">Got it</button>' +
      '</div>';
    document.body.appendChild(overlay);
    if (!force) savePreference('gesture-tutorial', 'seen');
    function dismissTutorial() {
      if (!overlay.isConnected) return;
      overlay.remove();
      savePreference('gesture-tutorial', 'done');
      debugLog('desktop.gestureTutorial=dismissed');
      if (state.focused) focusWindow(state.focused);
    }
    var dismissButton = overlay.querySelector('.gesture-dismiss');
    dismissButton.addEventListener('click', dismissTutorial);
    overlay.addEventListener('click', function (event) {
      if (event.target === overlay) dismissTutorial();
    });
    setTimeout(function () {
      if (overlay.isConnected && typeof dismissButton.focus === 'function') dismissButton.focus();
    }, 20);
    debugLog('desktop.gestureTutorial=shown');
  }

  function updateClock() {
    var now = new Date();
    var days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    var hours = now.getHours();
    var minutes = String(now.getMinutes()).padStart(2, '0');
    var suffix = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12 || 12;
    clock.textContent = days[now.getDay()] + ' ' + now.getDate() + ' ' + months[now.getMonth()] + '  ' + hours + ':' + minutes + ' ' + suffix;
  }

  function applyFocusState(win) {
    if (!win) return;
    state.windows.forEach(function (entry) {
      entry.el.classList.remove('focused', 'inactive');
      if (!entry.managerHandle) entry.el.style.zIndex = entry.el.style.zIndex || '';
    });
    state.windows.forEach(function (entry) {
      if (entry !== win) entry.el.classList.add('inactive');
    });
    win.el.classList.add('focused');
    win.el.classList.remove('inactive');
    state.focused = win;
    setActiveApp(win.app.menu || win.app.name || 'Finder');

    var active = document.activeElement;
    if (active && active !== document.body && active.closest && active.closest('.window') !== win.el) {
      if (typeof active.blur === 'function') active.blur();
    }
    if (win.id === 'terminal') {
      var term = $('wanix-term, .wterm-term', win.body);
      if (term && document.activeElement !== term && (!active || !active.closest || active.closest('.window') !== win.el)) {
        try { term.focus(); } catch (error) { /* terminal may still be connecting */ }
      }
    } else if (win.id === 'notes') {
      var field = $('.note-body', win.body);
      if (field && document.activeElement !== field && (!active || !active.closest || active.closest('.window') !== win.el)) {
        field.focus();
      }
    }
  }

  function focusWindow(win) {
    if (!win) return;
    if (win.managerHandle) {
      win.managerHandle.focus();
      applyFocusState(win);
      return;
    }
    applyFocusState(win);
    win.el.style.zIndex = String(++state.z);
  }

  function setActiveApp(name) {
    if (activeAppLabel) activeAppLabel.textContent = name || 'Finder';
  }

  function setWanixStatus(text, offline) {
    var status = $('#wanix-status');
    if (!status) return;
    var label = status.querySelector('span:last-child');
    if (label) label.textContent = text;
    status.classList.toggle('offline', !!offline);
  }

  function topWindow(excluding) {
    var candidates = state.windows.filter(function (entry) { return entry !== excluding && !entry.minimized; });
    candidates.sort(function (a, b) { return (parseInt(a.el.style.zIndex, 10) || 0) - (parseInt(b.el.style.zIndex, 10) || 0); });
    return candidates[candidates.length - 1] || null;
  }

  function updateDock() {
    $$('.dock-item[data-app]', dock).forEach(function (item) {
      var id = item.getAttribute('data-app');
      var entry = state.windows.find(function (w) { return w.id === id; });
      item.classList.toggle('running', !!entry && !entry.minimized);
      item.classList.toggle('minimized-app', !!entry && entry.minimized);
      item.classList.toggle('active-app', !!entry && state.focused === entry && !entry.minimized);
    });
  }

  function tileWindows(mode) {
    var visible = state.windows.filter(function (entry) { return !entry.minimized; });
    if (!visible.length) {
      notify('No open windows to tile');
      return;
    }
    if (winboxManager && typeof winboxManager.tile === 'function') {
      visible.forEach(function (entry) {
        if (entry.maximized && entry.managerHandle) entry.managerHandle.restore();
      });
      winboxManager.setViewportInsets(winboxInsets());
      winboxManager.tile(mode === 'ribbon' ? 'ribbon' : 'bsp', { gap: 10 });
      notify(mode === 'ribbon' ? 'Windows arranged in Ribbon layout' : 'Windows tiled in Grid layout');
      AD.state('window.tile.' + (mode || 'bsp'));
      requestAnimationFrame(function () { window.dispatchEvent(new Event('resize')); });
      return;
    }
    var insets = winboxInsets();
    var areaW = Math.max(360, window.innerWidth - 24);
    var areaH = Math.max(260, window.innerHeight - insets.top - insets.bottom - 8);
    var gap = 10;
    var cols = Math.ceil(Math.sqrt(visible.length));
    var rows = Math.ceil(visible.length / cols);
    var cellW = Math.floor((areaW - gap * (cols - 1)) / cols);
    var cellH = Math.floor((areaH - gap * (rows - 1)) / rows);
    visible.forEach(function (entry, index) {
      entry.maximized = false;
      entry.el.classList.remove('maximized');
      var col = index % cols;
      var row = Math.floor(index / cols);
      entry.el.style.left = (12 + col * (cellW + gap)) + 'px';
      entry.el.style.top = (insets.top + row * (cellH + gap)) + 'px';
      entry.el.style.width = cellW + 'px';
      entry.el.style.height = cellH + 'px';
    });
    notify('Windows tiled');
  }

  function cascadeWindows() {
    var visible = state.windows.filter(function (entry) { return !entry.minimized; });
    if (!visible.length) {
      notify('No open windows to arrange');
      return;
    }
    var insets = winboxInsets();
    var step = 28;
    visible.forEach(function (entry, index) {
      var rect = rectFor(entry.id);
      var x = clamp(32 + index * step, 12, Math.max(12, window.innerWidth - rect.width - 12));
      var y = clamp(insets.top + 12 + index * step, insets.top, Math.max(insets.top, window.innerHeight - insets.bottom - rect.height));
      if (entry.managerHandle) {
        if (entry.maximized) entry.managerHandle.restore();
        entry.managerHandle.setBounds({ x: x, y: y, width: rect.width, height: rect.height });
      } else {
        entry.maximized = false;
        entry.el.classList.remove('maximized');
        entry.el.style.left = x + 'px';
        entry.el.style.top = y + 'px';
        entry.el.style.width = rect.width + 'px';
        entry.el.style.height = rect.height + 'px';
      }
      focusWindow(entry);
    });
    notify('Windows cascaded');
  }

  function cycleFocusedWindow(reverse) {
    var open = state.windows.filter(function (entry) { return !entry.minimized; });
    if (open.length < 2) return;
    var index = open.indexOf(state.focused);
    var nextIndex = reverse
      ? (index <= 0 ? open.length - 1 : index - 1)
      : (index + 1) % open.length;
    focusWindow(open[nextIndex]);
  }

  function dockMarkup() {
    var order = ['finder', 'terminal', 'workbench', 'notes', 'settings', 'welcome'];
    var html = order.map(function (id) {
      var app = apps[id];
      return '<button class="dock-item" id="dock-' + id + '" data-app="' + id + '" aria-label="' + app.name + '">' +
        appIcon(id) + '<span class="dock-tooltip">' + app.name + '</span></button>';
    }).join('');
    html += '<span class="dock-divider"></span>';
    html += '<button class="dock-item" id="dock-trash" data-app="trash" aria-label="Trash">' + appIcon('trash') + '<span class="dock-tooltip">Trash</span></button>';
    return html;
  }

  function desktopIconMarkup() {
    return '<button class="desktop-icon" data-desktop-app="finder" aria-label="Workspace">' +
        '<span class="desk-art folder"></span><span class="desktop-label">Workspace</span></button>' +
      '<button class="desktop-icon" data-desktop-app="notes" aria-label="README">' +
        '<span class="desk-art document">' + icons.document + '</span><span class="desktop-label">README</span></button>' +
      '<button class="desktop-icon" data-desktop-app="trash" aria-label="Trash">' +
        '<span class="desk-art trash">' + icons.trash + '</span><span class="desktop-label">Trash</span></button>';
  }

  function viewportSize() {
    var width = window.innerWidth;
    var height = window.innerHeight;
    if (width < 100) width = Math.max(100, window.screen && window.screen.width || 390);
    if (height < 100) height = Math.max(100, window.screen && window.screen.height || 844);
    return { width: width, height: height };
  }

  function rectFor(id) {
    var app = apps[id] || apps.welcome;
    var viewport = viewportSize();
    var vw = viewport.width;
    var vh = viewport.height;
    var top = 39;
    var bottom = 96;
    var availableH = vh - top - bottom;
    var width = Math.min(app.width || 640, Math.max(360, vw - 32));
    var height = Math.min(app.height || 420, Math.max(260, availableH - 8));
    if (vw < 760) {
      width = Math.min(width, vw - 20);
      height = Math.min(height, availableH - 4);
    }
    var x = (vw - width) / 2;
    var y = top + Math.max(12, (availableH - height) / 2 - 10);

    if (id === 'finder') {
      x = Math.max(20, vw * 0.045);
      y = top + 22;
      width = Math.min(app.width, vw * 0.64);
      height = Math.min(app.height, availableH - 30);
    } else if (id === 'terminal') {
      width = Math.min(app.width, vw * 0.56);
      height = Math.min(app.height, Math.max(320, availableH * 0.50));
      x = vw - width - Math.max(25, vw * 0.035);
      y = vh - bottom - height - 8;
    } else if (id === 'notes') {
      x = (vw - width) / 2 + vw * 0.035;
      y = top + 28;
    } else if (id === 'welcome') {
      y = top + Math.max(10, (availableH - height) / 2 - 14);
    } else if (id === 'settings') {
      y = top + Math.max(14, (availableH - height) / 2 - 12);
    }
    return {
      x: Math.round(clamp(x, 12, Math.max(12, vw - width - 12))),
      y: Math.round(clamp(y, top, Math.max(top, vh - bottom - height))),
      width: Math.round(width),
      height: Math.round(height)
    };
  }

  function setTerminalRendering(win, paused) {
    if (!win || !win.body) return;
    var targets = win.body.querySelectorAll('.wterm-term');
    for (var index = 0; index < targets.length; index += 1) {
      var term = targets[index]._term;
      if (term && typeof term.setRenderingPaused === 'function') term.setRenderingPaused(paused);
    }
  }

  function openApp(id, options) {
    var app = apps[id];
    if (!app) return null;
    var existing = state.windows.find(function (entry) { return entry.id === id; });
    if (existing) {
      var eventTarget = existing.body || existing.el;
      if (options && options.path) {
        eventTarget.dispatchEvent(new CustomEvent('airdesk-open-file', { detail: options.path }));
      } else if (options && options.create) {
        eventTarget.dispatchEvent(new CustomEvent('airdesk-new-note'));
      }
      if (existing.minimized) {
        existing.minimized = false;
        existing.el.classList.remove('minimized');
        if (existing.managerHandle) existing.managerHandle.restore();
      }
      focusWindow(existing);
      updateDock();
      return existing;
    }

    var rect = rectFor(id);
    var win = {
      id: id,
      app: app,
      options: options || {},
      el: null,
      body: null,
      managerHandle: null,
      minimized: false,
      maximized: false,
      previous: null
    };
    if (winboxManager) {
      var handle = winboxManager.open({
        id: id,
        title: app.name,
        appName: app.name,
        bounds: rect,
        minWidth: app.minWidth || 340,
        minHeight: app.minHeight || 240,
        onFocus: function () {
          debugLog('window.focus.' + id);
          if (win.el) applyFocusState(win);
          setTerminalRendering(win, false);
        },
        onBlur: function () { setTerminalRendering(win, true); },
        onMinimize: function () {
          if (win.el) markMinimized(win);
          setTerminalRendering(win, true);
        },
        onMaximize: function () { if (win.el) markMaximized(win, true); },
        onRestore: function () { if (win.el) markMaximized(win, false); },
        onClosed: function () { finalizeCloseWindow(win); }
      });
      win.managerHandle = handle;
      win.el = handle.element;
      win.body = handle.body;
    } else {
      win.el = document.createElement('section');
      win.el.className = 'window';
      win.el.setAttribute('data-app', id);
      win.el.setAttribute('role', 'dialog');
      win.el.setAttribute('aria-label', app.name);
      win.el.style.left = rect.x + 'px';
      win.el.style.top = rect.y + 'px';
      win.el.style.width = rect.width + 'px';
      win.el.style.height = rect.height + 'px';
      win.el.innerHTML =
        '<header class="titlebar">' +
          '<div class="traffic">' +
            '<button class="close" data-window-action="close" aria-label="Close"><span>×</span></button>' +
            '<button class="min" data-window-action="minimize" aria-label="Minimize"><span>−</span></button>' +
            '<button class="max" data-window-action="zoom" aria-label="Zoom"><span>+</span></button>' +
          '</div>' +
          '<div class="titlebar-title">' + appIcon(id, 'tiny') + '<span>' + app.name + '</span></div>' +
          '<div class="titlebar-actions"></div>' +
        '</header>' +
        '<div class="window-body"></div>' +
        '<div class="resize-grip" data-resize="true" aria-hidden="true"></div>';
      windowLayer.appendChild(win.el);
      win.body = $('.window-body', win.el);
    }
    state.windows.push(win);

    var body = win.body || $('.window-body', win.el);
    body.innerHTML = app.render ? app.render() : '';
    win.body = body;

    var api = {
      openApp: function (appId, nextOptions) { return openApp(appId, nextOptions); },
      openSpotlight: function () { return openSpotlight(); },
      notify: notify,
      close: function () { closeWindow(win); },
      getAppearance: function () { return appearance; },
      setAppearance: function (value) { setAppearance(value, true); },
      setWallpaper: setWallpaper,
      minimize: function () { minimizeWindow(win); },
      toggleDock: toggleDock,
      isDockHidden: function () { return document.body.classList.contains('dock-hidden'); },
      tileWindows: tileWindows,
      cascadeWindows: cascadeWindows,
      showGestures: function () { showGestureTutorial(true); },
      loadPreference: loadPreference,
      savePreference: savePreference,
      resetPreferences: function () {
        ['appearance', 'wallpaper', 'reduce-transparency', 'no-motion', 'gesture-tutorial', 'terminal', 'window-manager'].forEach(function (k) {
          try { localStorage.removeItem('airdesk.' + k); } catch (error) { /* ignore */ }
        });
        document.body.classList.remove('reduce-transparency', 'no-motion', 'dock-hidden');
        setAppearance('dark', false);
        setWallpaper('aurora');
        notify('Desktop preferences reset to defaults');
      }
    };
    if (typeof app.mount === 'function') {
      try { app.mount(body, api, win.options); } catch (error) { console.error(error); notify('Could not mount ' + app.name); }
    }

    focusWindow(win);
    updateDock();
    AD.state('window.open.' + id);
    return win;
  }

  function finalizeCloseWindow(win) {
    state.windows = state.windows.filter(function (entry) { return entry !== win; });
    if (state.focused === win) {
      var next = topWindow();
      state.focused = null;
      if (next) focusWindow(next);
      else { setActiveApp('Finder'); }
    }
    updateDock();
  }

  function closeWindow(win) {
    if (!win) return;
    AD.state('window.close.' + win.id);
    if (win.managerHandle) {
      win.managerHandle.close();
      return;
    }
    win.el.classList.add('closing');
    win.el.style.transition = 'opacity .14s ease, transform .14s ease';
    win.el.style.opacity = '0';
    win.el.style.transform = 'scale(.97)';
    setTimeout(function () {
      win.el.remove();
      finalizeCloseWindow(win);
    }, 140);
  }

  function reopenApp(id) {
    var existing = state.windows.find(function (entry) { return entry.id === id; });
    if (!existing) return false;
    closeWindow(existing);
    var attempts = 0;
    (function tryOpen() {
      var stillClosing = state.windows.some(function (entry) { return entry.id === id; });
      if (stillClosing && attempts < 20) {
        attempts += 1;
        setTimeout(tryOpen, 50);
        return;
      }
      if (!stillClosing) openApp(id);
    })();
    return true;
  }

  function markMinimized(win) {
    if (!win || win.minimized) return;
    win.minimized = true;
    win.el.classList.add('minimized');
    if (state.focused === win) {
      var next = topWindow(win);
      state.focused = null;
      if (next) focusWindow(next);
    }
    updateDock();
    notify(win.app.name + ' minimized');
    AD.state('window.minimize.' + win.id);
  }

  function minimizeWindow(win) {
    if (!win) return;
    if (win.managerHandle) {
      win.managerHandle.minimize();
      return;
    }
    markMinimized(win);
  }

  function markMaximized(win, maximized) {
    if (!win) return;
    if (win.maximized === maximized) {
      win.el.classList.toggle('maximized', maximized);
      return;
    }
    win.maximized = maximized;
    win.el.classList.toggle('maximized', maximized);
    applyFocusState(win);
    AD.state('window.zoom.' + win.id);
  }

  function toggleMaximize(win) {
    if (!win) return;
    if (win.managerHandle) {
      if (win.maximized) win.managerHandle.restore();
      else win.managerHandle.maximize();
      return;
    }
    if (win.maximized) {
      win.maximized = false;
      win.el.classList.remove('maximized');
      if (win.previous) {
        win.el.style.left = win.previous.left;
        win.el.style.top = win.previous.top;
        win.el.style.width = win.previous.width;
        win.el.style.height = win.previous.height;
      }
    } else {
      win.previous = {
        left: win.el.style.left, top: win.el.style.top,
        width: win.el.style.width, height: win.el.style.height
      };
      win.maximized = true;
      win.el.classList.add('maximized');
      win.el.style.left = '12px';
      win.el.style.top = '39px';
      win.el.style.width = (window.innerWidth - 24) + 'px';
      win.el.style.height = (window.innerHeight - 39 - 94) + 'px';
    }
    focusWindow(win);
    AD.state('window.zoom.' + win.id);
  }

  function closeMenus() {
    $$('.dropdown-menu').forEach(function (menu) { menu.remove(); });
    $$('.menubar-item.open, .menubar-status.open, .menubar-clock.open').forEach(function (button) { button.classList.remove('open'); });
    if (menuButton) menuButton.classList.remove('open');
    menuButton = null;
    if (contextMenu) contextMenu.hidden = true;
  }

  function performAction(action) {
    switch (action) {
      case 'about': openApp('welcome'); break;
      case 'settings': openApp('settings'); break;
      case 'terminal': openApp('terminal'); break;
      case 'notes': openApp('notes'); break;
      case 'finder': openApp('finder'); break;
      case 'trash': openApp('trash'); break;
      case 'spotlight': openSpotlight(); break;
      case 'close-window': closeWindow(state.focused); break;
      case 'minimize-window': minimizeWindow(state.focused); break;
      case 'zoom-window': toggleMaximize(state.focused); break;
      case 'toggle-dock': toggleDock(); break;
      case 'toggle-appearance': setAppearance(appearance === 'dark' ? 'light' : 'dark', true); break;
      case 'restart': location.reload(); break;
      case 'shut-down': notify('The demo desktop remains online'); break;
      case 'help': openApp('welcome'); break;
      case 'shortcuts': openApp('notes'); setTimeout(function () { notify('Open Notes → Remote shortcuts'); }, 350); break;
      case 'show-gestures': showGestureTutorial(true); break;
      case 'diagnostics':
        AD.post({ version: 1, type: 'action', sessionId: AD.sessionId, action: 'diagnostics', timestamp: Date.now() });
        notify('Opened session diagnostics on ' + (AD.device || 'this device'));
        break;
      case 'preview':
        AD.post({ version: 1, type: 'action', sessionId: AD.sessionId, action: 'preview', timestamp: Date.now() });
        break;
      case 'copy':
        try { document.execCommand('copy'); notify('Copied selection'); } catch (error) { notify('Nothing selected'); }
        break;
      case 'cut':
        try { document.execCommand('cut'); } catch (error) { notify('Nothing selected'); }
        break;
      case 'paste': notify('Paste uses the ' + (AD.device || 'device') + ' keyboard field'); break;
      case 'select-all':
        if (document.activeElement && document.activeElement.select) document.activeElement.select();
        else { var selection = window.getSelection(); if (selection) { selection.removeAllRanges(); var range = document.createRange(); range.selectNodeContents(state.focused ? state.focused.body : document.body); selection.addRange(range); } }
        break;
      case 'undo': try { document.execCommand('undo'); } catch (error) { /* no-op */ } break;
      case 'redo': try { document.execCommand('redo'); } catch (error) { /* no-op */ } break;
      case 'cycle-wallpaper': {
        var order = ['aurora', 'dune', 'graphite'];
        setWallpaper(order[(order.indexOf(wallpaper) + 1) % order.length]);
        break;
      }
      case 'workbench': openApp('workbench'); break;
      case 'tile-bsp': tileWindows('bsp'); break;
      case 'tile-ribbon': tileWindows('ribbon'); break;
      case 'cascade-windows': cascadeWindows(); break;
      case 'cycle-window': cycleFocusedWindow(false); break;
      case 'wifi': notify('Wanix local bridge · connected'); break;
      case 'battery': notify('Display status · Direct session'); break;
      case 'calendar': notify(clock.textContent); break;
      case 'control': openApp('settings'); break;
      case 'bring-front': {
        state.windows.forEach(function (entry) {
          if (entry.minimized) {
            entry.minimized = false;
            entry.el.classList.remove('minimized');
            if (entry.managerHandle) entry.managerHandle.restore();
          }
        });
        updateDock();
        if (state.focused) focusWindow(state.focused);
        else if (state.windows.length) focusWindow(state.windows[state.windows.length - 1]);
        break;
      }
      case 'hide-window': minimizeWindow(state.focused); break;
      case 'quit':
        if (state.focused) { var id = state.focused.id; state.windows.filter(function (e) { return e.id === id; }).forEach(closeWindow); }
        break;
      default:
        if (action && action.indexOf('focus-window:') === 0) {
          var targetId = action.slice('focus-window:'.length);
          openApp(targetId);
        }
        break;
    }
  }

  function menuItems(name) {
    switch (name) {
      case 'apple':
        return [
          { label: 'About AirDesk', action: 'about' },
          { label: 'System Settings…', action: 'settings', shortcut: '⌘,' },
          { separator: true },
          { label: 'Spotlight…', action: 'spotlight', shortcut: '⌘K' },
          { label: 'Show / Hide Dock', action: 'toggle-dock' },
          { separator: true },
          { label: 'Restart Desktop', action: 'restart' }
        ];
      case 'app': {
        var nameValue = activeAppLabel.textContent || 'Finder';
        return [
          { label: 'About ' + nameValue, action: 'about' },
          { separator: true },
          { label: 'Settings…', action: 'settings', shortcut: '⌘,' },
          { separator: true },
          { label: 'Hide ' + nameValue, action: 'hide-window', shortcut: '⌘H' },
          { label: 'Quit ' + nameValue, action: 'quit', shortcut: '⌘Q' }
        ];
      }
      case 'file':
        return [
          { label: 'New Terminal Window', action: 'terminal', shortcut: '⌘T' },
          { label: 'New Note', action: 'notes', shortcut: '⌘N' },
          { label: 'Open Finder', action: 'finder' },
          { label: 'Open Workbench', action: 'workbench' },
          { separator: true },
          { label: 'Close Window', action: 'close-window', shortcut: '⌘W', disabled: !state.focused }
        ];
      case 'edit':
        return [
          { label: 'Undo', action: 'undo', shortcut: '⌘Z' },
          { label: 'Redo', action: 'redo', shortcut: '⇧⌘Z' },
          { separator: true },
          { label: 'Cut', action: 'cut', shortcut: '⌘X' },
          { label: 'Copy', action: 'copy', shortcut: '⌘C' },
          { label: 'Paste', action: 'paste', shortcut: '⌘V' },
          { label: 'Select All', action: 'select-all', shortcut: '⌘A' }
        ];
      case 'view':
        return [
          { label: 'Show / Hide Dock', action: 'toggle-dock' },
          { label: appearance === 'dark' ? 'Use Light Appearance' : 'Use Dark Appearance', action: 'toggle-appearance' },
          { label: 'Next Wallpaper', action: 'cycle-wallpaper' },
          { separator: true },
          { label: 'Enter Full Screen', action: 'zoom-window', shortcut: '⌃⌘F', disabled: !state.focused }
        ];
      case 'window': {
        var items = [
          { label: 'Minimize', action: 'minimize-window', shortcut: '⌘M', disabled: !state.focused },
          { label: 'Zoom', action: 'zoom-window', disabled: !state.focused },
          { separator: true },
          { label: 'Tile Windows (Grid)', action: 'tile-bsp', disabled: !state.windows.length },
          { label: 'Tile Windows (Ribbon)', action: 'tile-ribbon', disabled: !state.windows.length },
          { label: 'Cascade Windows', action: 'cascade-windows', disabled: !state.windows.length },
          { separator: true },
          { label: 'Bring All to Front', action: 'bring-front', disabled: !state.windows.length }
        ];
        if (state.windows.length) {
          items.push({ separator: true });
          state.windows.forEach(function (entry) {
            var prefix = entry.minimized ? '◇ ' : (state.focused === entry ? '✓ ' : '   ');
            items.push({
              label: prefix + entry.app.name + (entry.minimized ? ' (Minimized)' : ''),
              action: 'focus-window:' + entry.id
            });
          });
        }
        return items;
      }
      case 'help':
        return [
          { label: 'AirDesk Help', action: 'help' },
          { label: 'Keyboard Shortcuts', action: 'shortcuts' },
          { label: 'Show Gestures', action: 'show-gestures' },
          { separator: true },
          { label: 'Session Diagnostics', action: 'diagnostics' }
        ];
      case 'wanix': {
        var isOffline = $('#wanix-status') && $('#wanix-status').classList.contains('offline');
        var persistMode = window.AirDeskKernel && window.AirDeskKernel.persistence ? window.AirDeskKernel.persistence() : 'local';
        return [
          { label: 'Runtime · ' + (isOffline ? 'offline' : 'Wanix (' + persistMode + ')'), action: 'workbench', disabled: true },
          { label: 'Bridge · protocol v1', action: 'workbench', disabled: true },
          { separator: true },
          { label: 'Open Workbench', action: 'workbench' },
          { label: 'Open Terminal', action: 'terminal' },
          { label: isOffline ? 'Retry Kernel' : 'Session Diagnostics', action: isOffline ? 'restart' : 'diagnostics' }
        ];
      }
      case 'control':
        return [
          { label: 'Appearance · ' + (appearance === 'dark' ? 'Dark' : 'Light'), action: 'toggle-appearance' },
          { label: 'Wallpaper · ' + wallpaper.charAt(0).toUpperCase() + wallpaper.slice(1), action: 'cycle-wallpaper' },
          { label: 'Tile Windows (Grid)', action: 'tile-bsp' },
          { separator: true },
          { label: 'Open System Settings', action: 'settings' }
        ];
      case 'battery':
        return [
          { label: 'Display · Local session', action: 'battery', disabled: true },
          { label: 'Open System Settings', action: 'settings' }
        ];
      case 'clock':
        return [
          { label: clock.textContent, action: 'calendar', disabled: true },
          { separator: true },
          { label: 'Show Welcome', action: 'about' },
          { label: 'Open Workbench', action: 'workbench' }
        ];
      default:
        return [];
    }
  }

  function openMenu(button) {
    var name = button.getAttribute('data-menu');
    var wasOpen = button.classList.contains('open');
    closeMenus();
    if (wasOpen) return;
    var items = menuItems(name);
    if (!items.length) return;

    var menu = document.createElement('div');
    menu.className = 'dropdown-menu';
    menu.innerHTML = items.map(function (item) {
      if (item.separator) return '<div class="menu-separator"></div>';
      return '<button class="menu-entry' + (item.disabled ? ' disabled' : '') + '" data-action="' + (item.disabled ? '' : item.action) + '">' +
        '<span>' + item.label + '</span>' +
        (item.shortcut ? '<span class="shortcut">' + item.shortcut + '</span>' : '') +
      '</button>';
    }).join('');
    desktop.appendChild(menu);

    var rect = button.getBoundingClientRect();
    var left = name === 'apple' ? rect.left : rect.left;
    var top = rect.bottom + 4;
    var width = menu.offsetWidth;
    var height = menu.offsetHeight;
    if (left + width > window.innerWidth - 8) left = window.innerWidth - width - 8;
    if (top + height > window.innerHeight - 8) top = Math.max(32, rect.top - height - 4);
    menu.style.left = Math.max(8, left) + 'px';
    menu.style.top = top + 'px';
    button.classList.add('open');
    menuButton = button;
  }

  function toggleDock() {
    var hidden = document.body.classList.toggle('dock-hidden');
    notify(hidden ? 'Dock hidden · restore from View menu' : 'Dock shown');
  }

  function showContextMenu(x, y, target) {
    var items;
    contextMenu.removeAttribute('data-target-app');
    contextMenu.removeAttribute('data-target-path');
    if (target.closest('.desktop-icon')) {
      var deskIcon = target.closest('.desktop-icon');
      items = [
        { label: 'Open', action: 'open-icon' },
        { label: 'Get Info', action: 'info' }
      ];
      contextMenu.setAttribute('data-target-app', deskIcon.getAttribute('data-desktop-app') || '');
    } else if (target.closest('.file-tile')) {
      var tile = target.closest('.file-tile');
      var filePath = tile.getAttribute('data-path') || '';
      var isFolder = tile.getAttribute('data-kind') === 'folder';
      items = [
        { label: isFolder ? 'Open Folder' : 'Open', action: 'open-file' },
        { label: 'Get Info', action: 'info' }
      ];
      contextMenu.setAttribute('data-target-app', tile.getAttribute('data-open-app') || (isFolder ? 'finder' : 'notes'));
      if (filePath) contextMenu.setAttribute('data-target-path', filePath);
    } else if (target.closest('.window')) {
      items = [
        { label: 'Close Window', action: 'close-window' },
        { label: 'Minimize', action: 'minimize-window' },
        { label: 'Zoom', action: 'zoom-window' },
        { separator: true },
        { label: 'Tile Windows (Grid)', action: 'tile-bsp' },
        { label: 'Bring All to Front', action: 'bring-front' }
      ];
    } else {
      items = [
        { label: 'New Terminal Window', action: 'terminal' },
        { label: 'New Note', action: 'notes' },
        { label: 'Spotlight Search…', action: 'spotlight' },
        { separator: true },
        { label: 'Tile Windows (Grid)', action: 'tile-bsp' },
        { label: 'Show / Hide Dock', action: 'toggle-dock' },
        { label: 'Change Wallpaper', action: 'cycle-wallpaper' },
        { separator: true },
        { label: 'About AirDesk', action: 'about' }
      ];
    }
    contextMenu.innerHTML = items.map(function (item) {
      if (item.separator) return '<div class="menu-separator"></div>';
      return '<button class="menu-entry" data-action="' + item.action + '"><span>' + item.label + '</span></button>';
    }).join('');
    contextMenu.hidden = false;
    var width = contextMenu.offsetWidth;
    var height = contextMenu.offsetHeight;
    contextMenu.style.left = clamp(x, 8, window.innerWidth - width - 8) + 'px';
    contextMenu.style.top = clamp(y, 34, window.innerHeight - height - 8) + 'px';
  }

  function handleContextTarget(action) {
    var id = contextMenu.getAttribute('data-target-app');
    var path = contextMenu.getAttribute('data-target-path');
    if (action === 'open-icon' && id) {
      openApp(id);
    } else if (action === 'open-file') {
      if (path && id === 'notes') openApp('notes', { path: path });
      else if (id) openApp(id);
    } else if (action === 'info') {
      if (path && window.AirDeskKernel && typeof window.AirDeskKernel.stat === 'function') {
        window.AirDeskKernel.stat(path).then(function (info) {
          var size = info && typeof info.Size === 'number' ? info.Size + ' bytes' : 'folder';
          notify(path + ' · ' + size);
        }).catch(function () {
          notify(path + ' · Wanix item');
        });
      } else {
        var persistence = window.AirDeskKernel && window.AirDeskKernel.persistence ? window.AirDeskKernel.persistence() : 'local';
        notify('Wanix workspace · ' + persistence);
      }
    } else {
      performAction(action);
    }
  }

  /* Pointer */
  function point(event) {
    var width = Math.max(window.innerWidth, 1);
    var height = Math.max(window.innerHeight, 1);
    var x = event && event.x != null ? Number(event.x) : NaN;
    var y = event && event.y != null ? Number(event.y) : NaN;
    return {
      x: Number.isFinite(x) ? clamp(x, 0, 1) * width : state.pointer.x,
      y: Number.isFinite(y) ? clamp(y, 0, 1) * height : state.pointer.y
    };
  }

  function moveCursor(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    x = clamp(x, 0, window.innerWidth);
    y = clamp(y, 0, window.innerHeight);
    state.pointer.x = x;
    state.pointer.y = y;
    if (cursor) {
      cursor.style.left = '0px';
      cursor.style.top = '0px';
      cursor.style.margin = '0';
      cursor.style.transform = 'translate3d(' + (x - 3) + 'px,' + (y - 2) + 'px,0)';
      state.pointerVisible = true;
      if (state.hostCursorSuppressed) {
        cursor.classList.remove('visible');
      } else if (!cursor.classList.contains('visible')) {
        cursor.classList.add('visible');
      }
    }
    updateHover(x, y);
  }

  function updateHover(x, y) {
    var target = document.elementFromPoint(x, y);
    var hovered = target && target.closest ? (target.closest('.dock-item') || target.closest('.desktop-icon') || null) : null;
    if (state.hoverElement && state.hoverElement !== hovered) state.hoverElement.classList.remove('hovered');
    if (hovered) hovered.classList.add('hovered');
    state.hoverElement = hovered;
  }

  function focusTerminal(term) {
    if (!term) return;
    try {
      if (term._term && typeof term._term.focus === 'function') {
        term._term.focus();
        return;
      }
      if (typeof term.focus === 'function') {
        term.focus();
        return;
      }
    } catch (error) { /* terminal may still be connecting */ }
    var textarea = term.querySelector && term.querySelector('textarea');
    if (textarea && typeof textarea.focus === 'function') textarea.focus();
  }

  function dispatchMouse(type, target, x, y, button, count) {
    if (!target) return;
    var event = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: x,
      clientY: y,
      screenX: x,
      screenY: y,
      button: button || 0,
      buttons: type === 'mousedown' ? 1 : 0,
      detail: count || 1
    });
    target.dispatchEvent(event);
  }

  function clickAt(x, y, count, button) {
    moveCursor(x, y);
    var target = document.elementFromPoint(x, y);
    debugLog('click x=' + Math.round(x) + ' y=' + Math.round(y) + ' target=' + (target && (target.getAttribute('aria-label') || target.className || target.tagName)));
    if (!target) return;

    if (cursor) {
      cursor.classList.add('clicking');
      setTimeout(function () { cursor.classList.remove('clicking'); }, 160);
    }

    if (button === 1) {
      closeMenus();
      showContextMenu(x, y, target);
      return;
    }

    var menuEntry = target.closest('.menu-entry');
    if (menuEntry) {
      menuEntry.click();
      return;
    }

    var spotlightResult = target.closest('.spotlight-result');
    if (spotlightResult) {
      spotlightResult.click();
      return;
    }

    closeMenus();

    var dockItem = target.closest('.dock-item');
    if (dockItem) {
      var dockApp = dockItem.getAttribute('data-app');
      if (dockApp) openApp(dockApp);
      return;
    }

    var desktopIcon = target.closest('.desktop-icon');
    if (desktopIcon) {
      $$('.desktop-icon').forEach(function (item) { item.classList.remove('selected'); });
      desktopIcon.classList.add('selected');
      if (count >= 2) {
        var desktopApp = desktopIcon.getAttribute('data-desktop-app');
        if (desktopApp) openApp(desktopApp);
      }
      return;
    }

    if (target.closest('.file-tile')) {
      dispatchMouse('click', target, x, y, 0, count);
      if (count >= 2) dispatchMouse('dblclick', target, x, y, 0, 2);
      return;
    }

    var winEl = target.closest('.window');
    if (winEl) {
      var win = state.windows.find(function (entry) { return entry.el === winEl; });
      if (win) focusWindow(win);
    }

    var liveTerminal = target.closest('wanix-term, .wterm-term');
    if (liveTerminal) {
      focusTerminal(liveTerminal);
      return;
    }

    var editable = target.closest('input, textarea, [contenteditable="true"]');
    if (editable) {
      if (typeof editable.focus === 'function') editable.focus();
      if (typeof editable.setSelectionRange === 'function') {
        try {
          var position = editable.value ? editable.value.length : 0;
          editable.setSelectionRange(position, position);
        } catch (error) { /* some input types do not support selection */ }
      }
      return;
    }

    var traffic = target.closest('[data-window-action]');
    if (traffic) {
      traffic.click();
      return;
    }

    dispatchMouse('mousedown', target, x, y, 0, count);
    dispatchMouse('mouseup', target, x, y, 0, count);
    dispatchMouse('click', target, x, y, 0, count);
    if (count >= 2) dispatchMouse('dblclick', target, x, y, 0, 2);
  }

  var winboxPointerActive = false;

  function forwardWinBoxPointer(phase, event) {
    if (!useWinBox) return false;
    var p = point(event);
    if (phase === 'down') {
      var downTarget = document.elementFromPoint(p.x, p.y);
      if (!downTarget || !downTarget.closest || !downTarget.closest('.winbox')) return false;
      winboxPointerActive = true;
    } else if (!winboxPointerActive) {
      return false;
    }
    var target = document.elementFromPoint(p.x, p.y) || document.body;
    var type = phase === 'down' ? 'pointerdown' : phase === 'move' ? 'pointermove' : phase === 'up' ? 'pointerup' : 'pointercancel';
    var buttons = phase === 'up' || phase === 'cancel' ? 0 : 1;
    target.dispatchEvent(new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      composed: true,
      pointerId: 41,
      pointerType: 'touch',
      isPrimary: true,
      clientX: p.x,
      clientY: p.y,
      button: 0,
      buttons: buttons
    }));
    var mouseType = phase === 'down' ? 'mousedown' : phase === 'move' ? 'mousemove' : 'mouseup';
    target.dispatchEvent(new MouseEvent(mouseType, {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      clientX: p.x,
      clientY: p.y,
      button: 0,
      buttons: buttons
    }));
    if (phase === 'up' || phase === 'cancel') winboxPointerActive = false;
    return true;
  }

  function pointerDown(event) {
    var p = point(event);
    moveCursor(p.x, p.y);
    if (forwardWinBoxPointer('down', event)) return;
    var target = document.elementFromPoint(p.x, p.y);
    state.downTarget = target;
    if (!target) return;

    var traffic = target.closest('.traffic, .titlebar-actions');
    if (traffic) return;

    var winEl = target.closest('.window');
    if (!winEl) return;
    var win = state.windows.find(function (entry) { return entry.el === winEl; });
    if (!win) return;
    focusWindow(win);

    if (target.closest('.resize-grip')) {
      state.drag = {
        type: 'resize',
        win: win,
        startX: p.x,
        startY: p.y,
        startW: winEl.offsetWidth,
        startH: winEl.offsetHeight
      };
      return;
    }

    if (target.closest('.titlebar')) {
      state.drag = {
        type: 'move',
        win: win,
        offX: p.x - winEl.offsetLeft,
        offY: p.y - winEl.offsetTop
      };
      winEl.classList.add('dragging');
      debugLog('drag start ' + win.app.id + ' x=' + Math.round(p.x) + ' y=' + Math.round(p.y));
      return;
    }

    dispatchMouse('mousedown', target, p.x, p.y, 0, 1);
    var liveTerminal = target.closest('wanix-term, .wterm-term');
    if (liveTerminal) {
      focusTerminal(liveTerminal);
    } else if (target.closest('input, textarea, [contenteditable="true"]')) {
      target.focus();
    }
  }

  var directPointerId = null;
  var directPointerMoved = false;
  var suppressClickUntil = 0;

  function directCoordinates(event) {
    var width = Math.max(window.innerWidth, 1);
    var height = Math.max(window.innerHeight, 1);
    var clientX = Number(event.clientX);
    var clientY = Number(event.clientY);
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) {
      return { x: state.pointer.x / width, y: state.pointer.y / height };
    }
    return {
      x: clamp(clientX / width, 0, 1),
      y: clamp(clientY / height, 0, 1)
    };
  }

  function closestComposed(node, selector) {
    var found = node && node.closest ? node.closest(selector) : null;
    if (found) return found;
    var root = node && node.getRootNode ? node.getRootNode() : null;
    while (root && root.host) {
      found = root.host.closest ? root.host.closest(selector) : null;
      if (found) return found;
      root = root.host.getRootNode ? root.host.getRootNode() : null;
    }
    return null;
  }

  function focusDirectTarget(target) {
    if (!target) return;
    var term = closestComposed(target, 'wanix-term, .wterm-term');
    if (term) {
      focusTerminal(term);
      return;
    }
    var editable = closestComposed(target, 'input, textarea, [contenteditable="true"]');
    if (editable && typeof editable.focus === 'function') {
      try { editable.focus(); } catch (error) { /* no-op */ }
    }
  }

  function debugLog(message) {
    try {
      if (window.AD && typeof window.AD.post === 'function') {
        window.AD.post({
          version: 1,
          type: 'log',
          sessionId: window.AD.sessionId,
          message: String(message),
          timestamp: Date.now()
        });
      }
    } catch (error) { /* no-op */ }
  }

  function requestPreviewKeyboard(target) {
    if (!previewKeyboardRouting || nativeInputCaptured) return;
    var api = window.AD;
    var terminal = closestComposed(target, 'wanix-term, .wterm-term');
    debugLog('pointerdown term=' + !!terminal + ' target=' + (target && target.tagName) + ' host=' + (api && api.host));
    if (!api || typeof api.post !== 'function' || api.host === 'cast') return;
    var actionName = terminal ? 'keyboard' : 'keyboardDismiss';
    debugLog('posting ' + actionName);
    api.post({
      version: 1,
      type: 'action',
      sessionId: api.sessionId,
      action: actionName,
      timestamp: Date.now()
    });
  }

  function directPointerDown(event) {
    if (!event.isTrusted || nativeInputCaptured) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    var target = event.target;
    var p = directCoordinates(event);
    moveCursor(p.x * window.innerWidth, p.y * window.innerHeight);
    focusDirectTarget(target);
    if (closestComposed(target, 'wanix-term, .wterm-term')) {
      var terminalEl = closestComposed(target, '.window');
      var terminalWindow = terminalEl ? state.windows.find(function (entry) { return entry.el === terminalEl; }) : null;
      if (terminalWindow) focusWindow(terminalWindow);
    }
    requestPreviewKeyboard(target);
    if (!target) return;
    if (useWinBox && closestComposed(target, '.winbox')) return;
    var winEl = closestComposed(target, '.window');
    if (!winEl) return;
    var win = state.windows.find(function (entry) { return entry.el === winEl; });
    if (!win) return;
    var isResize = !!closestComposed(target, '.resize-grip');
    var isTitlebar = !!closestComposed(target, '.titlebar') && !closestComposed(target, '.traffic, .titlebar-actions');
    if (!isResize && !isTitlebar) return;
    pointerDown({ x: p.x, y: p.y });
    if (!state.drag) return;
    directPointerId = event.pointerId;
    directPointerMoved = false;
    try { target.setPointerCapture(event.pointerId); } catch (error) { /* no-op */ }
  }

  function directPointerMove(event) {
    if (directPointerId === null || event.pointerId !== directPointerId) return;
    if (!state.drag) {
      directPointerId = null;
      return;
    }
    var p = directCoordinates(event);
    pointerMove({ x: p.x, y: p.y });
    directPointerMoved = true;
    suppressClickUntil = Date.now() + 300;
    if (event.cancelable) event.preventDefault();
  }

  function directPointerUp(event) {
    if (directPointerId === null || event.pointerId !== directPointerId) return;
    var p = directCoordinates(event);
    pointerUp({ x: p.x, y: p.y });
    directPointerId = null;
    if (directPointerMoved) {
      suppressClickUntil = Date.now() + 250;
      if (event.cancelable) event.preventDefault();
    }
    directPointerMoved = false;
  }

  function directPointerCancel(event) {
    if (directPointerId === null || event.pointerId !== directPointerId) return;
    if (state.drag) {
      state.drag.win.el.classList.remove('dragging');
      state.drag = null;
    }
    state.downTarget = null;
    directPointerId = null;
  }

  function pointerMove(event) {
    var p = point(event);
    moveCursor(p.x, p.y);
    if (forwardWinBoxPointer('move', event)) return;
    if (!state.drag) return;
    var drag = state.drag;
    var winEl = drag.win.el;

    if (drag.type === 'move') {
      var left = clamp(p.x - drag.offX, 6, window.innerWidth - winEl.offsetWidth - 6);
      var top = clamp(p.y - drag.offY, 32, window.innerHeight - 40);
      winEl.style.left = left + 'px';
      winEl.style.top = top + 'px';
    } else if (drag.type === 'resize') {
      var minWidth = Math.max(320, drag.win.app.minWidth || 340);
      var minHeight = Math.max(220, drag.win.app.minHeight || 240);
      var width = clamp(drag.startW + (p.x - drag.startX), minWidth, window.innerWidth - winEl.offsetLeft - 8);
      var height = clamp(drag.startH + (p.y - drag.startY), minHeight, window.innerHeight - winEl.offsetTop - 76);
      winEl.style.width = width + 'px';
      winEl.style.height = height + 'px';
    }
  }

  function pointerUp(event) {
    var p = point(event);
    moveCursor(p.x, p.y);
    if (forwardWinBoxPointer('up', event)) return;
    if (state.drag) {
      var dragged = state.drag;
      dragged.win.el.classList.remove('dragging');
      state.drag = null;
      debugLog('drag end ' + dragged.win.app.id + ' left=' + Math.round(dragged.win.el.offsetLeft) + ' top=' + Math.round(dragged.win.el.offsetTop));
      return;
    }
    if (state.downTarget) {
      var target = document.elementFromPoint(p.x, p.y) || state.downTarget;
      dispatchMouse('mouseup', target, p.x, p.y, 0, 1);
      state.downTarget = null;
    }
  }

  function scrollAt(event) {
    var x = state.pointer.x;
    var y = state.pointer.y;
    var target = document.elementFromPoint(x, y);
    var liveTerminal = target && target.closest ? target.closest('wanix-term, .wterm-term') : null;
    if (liveTerminal && liveTerminal._term && typeof liveTerminal._term.scrollLines === 'function') {
      var lines = Math.round(Number(event.dy || 0) / 24);
      if (lines) liveTerminal._term.scrollLines(-clamp(lines, -8, 8));
      return;
    }
    var scroller = target;
    while (scroller && scroller !== document.body && scroller !== document.documentElement) {
      var style = window.getComputedStyle(scroller);
      var scrollableY = /(auto|scroll)/.test(style.overflowY) && scroller.scrollHeight > scroller.clientHeight + 2;
      var scrollableX = /(auto|scroll)/.test(style.overflowX) && scroller.scrollWidth > scroller.clientWidth + 2;
      if (scrollableY || scrollableX) break;
      scroller = scroller.parentElement;
    }
    if (!scroller || scroller === document.body) {
      scroller = state.focused ? state.focused.body : null;
    }
    if (scroller) {
      var dx = Number(event.dx) || 0;
      var dy = Number(event.dy) || 0;
      if (scroller.scrollHeight > scroller.clientHeight + 2) scroller.scrollTop += dy * 0.72;
      if (scroller.scrollWidth > scroller.clientWidth + 2) scroller.scrollLeft += dx * 0.72;
    }
  }

  /* Text and keyboard */
  function focusedTerminal() {
    if (state.focused) {
      var focused = $('wanix-term, .wterm-term', state.focused.body);
      if (focused && focused._term) return focused;
    }

    var active = document.activeElement;
    if (active && active.closest) {
      var activeTerm = active.closest('wanix-term, .wterm-term');
      if (activeTerm && activeTerm._term) return activeTerm;
      if (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable) return null;
    }

    var terminals = $$('wanix-term, .wterm-term');
    return terminals.length === 1 && terminals[0]._term ? terminals[0] : null;
  }

  function terminalKeyData(event) {
    var key = event.key || '';
    var modifiers = Array.isArray(event.modifiers) ? event.modifiers : [];
    var control = modifiers.indexOf('Control') >= 0;
    var alt = modifiers.indexOf('Alt') >= 0 || modifiers.indexOf('Meta') >= 0;
    var named = {
      Enter: '\r', Return: '\r', Backspace: '\x7f', Delete: '\x1b[3~', Tab: '\t', Escape: '\x1b',
      ArrowUp: '\x1b[A', ArrowDown: '\x1b[B', ArrowRight: '\x1b[C', ArrowLeft: '\x1b[D',
      Home: '\x1b[H', End: '\x1b[F', PageUp: '\x1b[5~', PageDown: '\x1b[6~', Insert: '\x1b[2~', Space: ' '
    };
    var data = '';
    if (Object.prototype.hasOwnProperty.call(named, key)) {
      data = named[key];
    } else if (key.length === 1) {
      if (control) {
        var code = key.toUpperCase().charCodeAt(0);
        data = code >= 64 && code <= 95 ? String.fromCharCode(code & 31) : key;
      } else {
        data = key;
      }
    } else {
      return '';
    }
    if (alt && data !== '\x1b') data = '\x1b' + data;
    return data;
  }

  function sendTerminalData(data) {
    var term = focusedTerminal();
    debugLog('sendTerminalData ' + JSON.stringify(data) + ' term=' + !!term + ' input=' + !!(term && term._term && term._term.input));
    if (!term || !data) return false;
    if (!term._debugHooked && term._term && typeof term._term.onData === 'function') {
      term._debugHooked = true;
      try {
        term._term.onData(function (emitted) { debugLog('term.onData ' + JSON.stringify(emitted)); });
      } catch (error) { /* no-op */ }
    }
    try {
      if (typeof term._term.input === 'function') term._term.input(data, true);
      else if (typeof term._term.paste === 'function') term._term.paste(data);
      else if (typeof term.write === 'function') term.write(data);
      debugLog('sendTerminalData ok');
      return true;
    } catch (error) {
      debugLog('sendTerminalData error ' + error);
      return false;
    }
  }

  function activeEditable() {
    var element = document.activeElement;
    if (element && (element.tagName === 'INPUT' || element.tagName === 'TEXTAREA' || element.isContentEditable)) {
      return element;
    }
    if (spotlight && !spotlight.hidden) return spotlightInput;
    if (state.focused && state.focused.id !== 'terminal') {
      var selector = state.focused.id === 'notes' ? '.note-body' : 'input, textarea';
      var candidate = $(selector, state.focused.body);
      if (candidate) return candidate;
    }
    return null;
  }

  function insertText(text) {
    if (!text) return false;
    var targetTerm = focusedTerminal();
    debugLog('insertText ' + JSON.stringify(text) + ' term=' + !!targetTerm + ' focused=' + (state.focused && state.focused.id) + ' active=' + (document.activeElement && document.activeElement.tagName));
    if (targetTerm) return sendTerminalData(text);
    var element = activeEditable();
    if (!element) {
      if (!state.typingHintShown) {
        state.typingHintShown = true;
        notify('Open Notes or Terminal to type');
      }
      return false;
    }
    element.focus();
    if (element.isContentEditable) {
      try { document.execCommand('insertText', false, text); } catch (error) { element.textContent += text; }
    } else {
      var start = typeof element.selectionStart === 'number' ? element.selectionStart : element.value.length;
      var end = typeof element.selectionEnd === 'number' ? element.selectionEnd : start;
      element.value = element.value.slice(0, start) + text + element.value.slice(end);
      var position = start + text.length;
      try { element.setSelectionRange(position, position); } catch (error) { /* no-op */ }
    }
    element.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }

  function deleteBackward() {
    if (focusedTerminal()) { sendTerminalData('\x7f'); return; }
    var element = activeEditable();
    if (!element) return;
    element.focus();
    if (element.isContentEditable) {
      try { document.execCommand('delete'); } catch (error) { /* no-op */ }
      element.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    var start = typeof element.selectionStart === 'number' ? element.selectionStart : element.value.length;
    var end = typeof element.selectionEnd === 'number' ? element.selectionEnd : start;
    if (start !== end) {
      element.value = element.value.slice(0, start) + element.value.slice(end);
    } else if (start > 0) {
      element.value = element.value.slice(0, start - 1) + element.value.slice(start);
      start -= 1;
    }
    try { element.setSelectionRange(start, start); } catch (error) { /* no-op */ }
    element.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function submitFocused() {
    if (focusedTerminal()) { sendTerminalData('\r'); return; }
    var element = activeEditable();
    if (!element) return;
    if (element.tagName === 'TEXTAREA') {
      insertText('\n');
    } else if (element.tagName === 'INPUT') {
      element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
    }
  }

  function moveCaret(direction) {
    var element = activeEditable();
    if (!element || element.isContentEditable) return false;
    var position = typeof element.selectionStart === 'number' ? element.selectionStart : 0;
    var length = element.value ? element.value.length : 0;
    var next = direction === 'left' ? Math.max(0, position - 1) : Math.min(length, position + 1);
    try { element.setSelectionRange(next, next); } catch (error) { return false; }
    return true;
  }

  function handleKey(event, isDown) {
    if (!event || !event.key) return;
    var modifiers = Array.isArray(event.modifiers) ? event.modifiers : [];
    var meta = modifiers.indexOf('Meta') >= 0;
    var control = modifiers.indexOf('Control') >= 0;
    var shift = modifiers.indexOf('Shift') >= 0;
    var key = event.key;
    var lower = key.length === 1 ? key.toLowerCase() : key;
    if (!isDown) return;

    if (key === 'Escape') {
      var tutorial = document.getElementById('gesture-tutorial');
      if (tutorial) {
        var dismissBtn = tutorial.querySelector('.gesture-dismiss');
        if (dismissBtn) dismissBtn.click();
        return;
      }
      if (spotlight && !spotlight.hidden) { closeSpotlight(); return; }
      if (menuButton || (contextMenu && !contextMenu.hidden)) { closeMenus(); return; }
    }

    if (meta) {
      if (key === ' ' || lower === ' ') { openSpotlight(); return; }
      switch (lower) {
        case 'w': closeWindow(state.focused); return;
        case 'm': minimizeWindow(state.focused); return;
        case 'q': performAction('quit'); return;
        case 't': openApp('terminal'); return;
        case 'n': openApp('notes'); return;
        case 'f': openApp('finder'); return;
        case ',': openApp('settings'); return;
        case '`': cycleFocusedWindow(shift); return;
        case 'k': openSpotlight(); return;
        case 'a': performAction('select-all'); return;
        case 'c': performAction('copy'); return;
        case 'x': performAction('cut'); return;
        case 'v': performAction('paste'); return;
        case 'z': performAction(shift ? 'redo' : 'undo'); return;
        case 'h': minimizeWindow(state.focused); return;
        default: break;
      }
    }

    if (focusedTerminal() && !meta) {
      var terminalData = terminalKeyData(event);
      if (terminalData) { sendTerminalData(terminalData); return; }
    }

    if (key === 'Backspace' || key === 'Delete') { deleteBackward(); return; }
    if (key === 'Return' || key === 'Enter') {
      if (spotlight && !spotlight.hidden) { activateSelectedSpotlightResult(); return; }
      submitFocused();
      return;
    }
    if (key === 'Tab') { insertText('\t'); return; }
    if (key === 'ArrowLeft') { moveCaret('left'); return; }
    if (key === 'ArrowRight') { moveCaret('right'); return; }
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      if (state.focused && state.focused.id === 'notes') {
        moveCaret(key === 'ArrowUp' ? 'left' : 'right');
      }
      return;
    }

    if (key.length === 1 && !meta && !control) {
      insertText(shift ? key.toUpperCase() : key);
    }
  }

  /* Spotlight */
  function openSpotlight() {
    closeMenus();
    spotlight.hidden = false;
    spotlightInput.value = '';
    renderSpotlight('');
    setTimeout(function () { spotlightInput.focus(); }, 30);
    AD.state('spotlight.open');
  }

  function closeSpotlight() {
    spotlight.hidden = true;
    spotlightInput.value = '';
    if (state.focused) focusWindow(state.focused);
  }

  function spotlightEntries() {
    var appItems = ['finder', 'terminal', 'workbench', 'notes', 'settings', 'welcome', 'trash'].map(function (id) {
      var running = state.windows.find(function (entry) { return entry.id === id; });
      var detail = running
        ? (running.minimized ? 'Minimized · Restore window' : 'Running · Focus window')
        : (id === 'trash' ? 'Utility · Wanix workspace' : 'Application · Wanix workspace');
      return {
        type: 'app',
        id: id,
        name: apps[id].name,
        kind: id === 'trash' ? 'Utility' : 'Application',
        detail: detail,
        keywords: id + ' ' + apps[id].name.toLowerCase()
      };
    });
    var actionItems = [
      { type: 'action', action: 'tile-bsp', iconId: 'workbench', name: 'Tile Windows (Grid)', kind: 'Window Action', detail: 'Arrange visible windows in a balanced grid', keywords: 'tile grid bsp arrange layout split' },
      { type: 'action', action: 'tile-ribbon', iconId: 'workbench', name: 'Tile Windows (Ribbon)', kind: 'Window Action', detail: 'Primary window with side ribbon', keywords: 'tile ribbon split sidebar layout' },
      { type: 'action', action: 'cascade-windows', iconId: 'workbench', name: 'Cascade Windows', kind: 'Window Action', detail: 'Reset and stagger open windows', keywords: 'cascade reset windows arrange' },
      { type: 'action', action: 'toggle-appearance', iconId: 'settings', name: appearance === 'dark' ? 'Switch to Light Appearance' : 'Switch to Dark Appearance', kind: 'Appearance', detail: 'Toggle desktop color theme', keywords: 'theme light dark appearance mode' },
      { type: 'action', action: 'cycle-wallpaper', iconId: 'settings', name: 'Next Wallpaper', kind: 'Appearance', detail: 'Cycle Aurora, Dune, and Graphite backdrops', keywords: 'wallpaper background aurora dune graphite' },
      { type: 'action', action: 'show-gestures', iconId: 'welcome', name: 'Show Air Cursor Gestures', kind: 'Help', detail: 'View touch and pointer gesture guide', keywords: 'gestures help tutorial guide touch' }
    ];
    return appItems.concat(actionItems);
  }

  function renderSpotlight(query) {
    var term = String(query || '').trim().toLowerCase();
    var allEntries = spotlightEntries();
    var results = allEntries.filter(function (entry) {
      if (!term) return entry.type === 'app';
      return entry.name.toLowerCase().indexOf(term) >= 0 ||
        entry.kind.toLowerCase().indexOf(term) >= 0 ||
        entry.keywords.indexOf(term) >= 0;
    });
    if (!results.length) {
      spotlightResults.innerHTML = '<div class="spotlight-empty">No applications or actions match “' + escapeHTML(term) + '”</div>';
      return;
    }
    spotlightResults.setAttribute('role', 'listbox');
    spotlightResults.innerHTML = results.map(function (entry, index) {
      var iconKey = entry.type === 'app' ? entry.id : entry.iconId;
      var attr = entry.type === 'app'
        ? 'data-spotlight-app="' + entry.id + '"'
        : 'data-spotlight-action="' + entry.action + '"';
      return '<button type="button" role="option" aria-selected="' + (index === 0 ? 'true' : 'false') + '" class="spotlight-result' + (index === 0 ? ' selected' : '') + '" ' + attr + '>' +
        appIcon(iconKey) +
        '<span><strong>' + escapeHTML(entry.name) + '</strong><small>' + escapeHTML(entry.detail) + '</small></span>' +
      '</button>';
    }).join('');
    $$('.spotlight-result', spotlightResults).forEach(function (button) {
      button.addEventListener('click', function () {
        var targetApp = button.getAttribute('data-spotlight-app');
        var targetAction = button.getAttribute('data-spotlight-action');
        closeSpotlight();
        if (targetApp) openApp(targetApp);
        else if (targetAction) performAction(targetAction);
      });
    });
  }

  function activateSelectedSpotlightResult() {
    var selected = $('.spotlight-result.selected', spotlightResults) || $('.spotlight-result', spotlightResults);
    if (selected) selected.click();
  }

  function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, function (character) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character];
    });
  }

  function activateSession() {
    moveCursor(window.innerWidth / 2, window.innerHeight / 2);
    if (state.hostCursorSuppressed) {
      cursor.classList.remove('visible');
    } else {
      cursor.classList.add('visible');
    }
  }

  function endSession() {
    state.drag = null;
    state.downTarget = null;
    closeMenus();
    closeSpotlight();
    cursor.classList.remove('visible');
  }

  function cancelPointer() {
    state.drag = null;
    state.downTarget = null;
    if (cursor) cursor.classList.remove('visible');
  }

  function handleInput(event) {
    switch (event.type) {
      case 'pointerMove': pointerMove(event); break;
      case 'pointerClick': {
        var pc = point(event);
        clickAt(pc.x, pc.y, Number(event.clickCount) || 1, Number(event.button) || 0);
        break;
      }
      case 'pointerDown': {
        var pd = point(event);
        pointerDown(event);
        break;
      }
      case 'pointerUp': pointerUp(event); break;
      case 'pointerCancel':
        forwardWinBoxPointer('cancel', event);
        cancelPointer();
        break;
      case 'scroll': scrollAt(event); break;
      case 'keyDown': handleKey(event, true); break;
      case 'keyUp': handleKey(event, false); break;
      case 'textInput': insertText(event.text); break;
      case 'focusChanged': break;
      case 'sessionStart': activateSession(); break;
      case 'sessionEnd': endSession(); break;
      default: break;
    }
  }

  function handleControl(message) {
    if (!message) return;
    if (message.type && message.type.indexOf('terminal') === 0) {
      window.dispatchEvent(new CustomEvent('airdesk-terminal-control', { detail: message }));
      return;
    }
    if (message.type === 'inputMode') {
      nativeInputCaptured = !!message.captured;
      if (nativeInputCaptured) {
        state.drag = null;
        state.downTarget = null;
      }
      debugLog('inputMode captured=' + nativeInputCaptured);
      return;
    }
    if (message.type === 'previewInput') {
      previewKeyboardRouting = message.enabled !== false;
      debugLog('previewInput enabled=' + previewKeyboardRouting);
      return;
    }
    if (message.type === 'cursor') {
      state.hostCursorSuppressed = message.hostVisible === false;
      if (cursor) {
        if (message.shape) cursor.setAttribute('data-shape', String(message.shape));
        if (state.hostCursorSuppressed) {
          cursor.classList.remove('visible');
        } else if (state.pointerVisible) {
          cursor.classList.add('visible');
        }
      }
      debugLog('cursor hostVisible=' + !state.hostCursorSuppressed);
      return;
    }
    if (message.type === 'appearance' && message.appearance) {
      setAppearance(message.appearance, false);
      notify('Appearance synced from ' + (AD.device || 'device'));
      return;
    }
    if (message.type === 'action') {
      if (message.action === 'dock') toggleDock();
      else if (message.action === 'spotlight') openSpotlight();
      else if (message.action === 'appearance') setAppearance(appearance === 'dark' ? 'light' : 'dark', true);
      else if (message.action === 'cycle-wallpaper') performAction('cycle-wallpaper');
    }
  }

  /* Global events */
  function bindEvents() {
    document.addEventListener('pointerdown', directPointerDown, { passive: true, capture: true });
    document.addEventListener('pointermove', directPointerMove, { passive: false });
    document.addEventListener('pointerup', directPointerUp, { passive: false });
    document.addEventListener('pointercancel', directPointerCancel, { passive: true });

    document.addEventListener('click', function (event) {
      if (!event.isTrusted) return;
      if (Date.now() < suppressClickUntil) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      focusDirectTarget(event.target);
    }, true);

    $$('#menubar [data-menu]').forEach(function (button) {
      button.addEventListener('click', function (event) {
        event.stopPropagation();
        openMenu(button);
      });
    });

    document.addEventListener('click', function (event) {
      var entry = event.target.closest('.menu-entry');
      if (entry) {
        var action = entry.getAttribute('data-action');
        var inContext = !!entry.closest('.context-menu');
        closeMenus();
        if (inContext && (action === 'open-icon' || action === 'open-file' || action === 'info' || action === 'trash-icon')) {
          handleContextTarget(action);
        } else if (action) {
          showContextMenuTarget = null;
          performAction(action);
        }
        return;
      }

      var windowAction = event.target.closest('[data-window-action]');
      if (windowAction) {
        var container = windowAction.closest('.window');
        var targetWin = state.windows.find(function (entryWin) { return entryWin.el === container; });
        if (targetWin) {
          var actionName = windowAction.getAttribute('data-window-action');
          if (actionName === 'close') closeWindow(targetWin);
          else if (actionName === 'minimize') minimizeWindow(targetWin);
          else if (actionName === 'zoom') toggleMaximize(targetWin);
        }
        return;
      }

      if (!event.target.closest('.dropdown-menu') && !event.target.closest('.context-menu') && !event.target.closest('[data-menu]')) {
        closeMenus();
      }

      var clickedWindow = event.target.closest('.window');
      if (clickedWindow) {
        var clicked = state.windows.find(function (entryWin) { return entryWin.el === clickedWindow; });
        if (clicked) focusWindow(clicked);
      }

      if (event.target.closest('.dock-item')) {
        var dockApp = event.target.closest('.dock-item').getAttribute('data-app');
        if (dockApp) openApp(dockApp);
      }
    });

    document.addEventListener('dblclick', function (event) {
      var titlebar = event.target.closest('.window .titlebar');
      if (!titlebar) return;
      if (event.target.closest('[data-window-action]') || event.target.closest('.titlebar-actions')) return;
      var titleWin = state.windows.find(function (entryWin) { return entryWin.el === titlebar.closest('.window'); });
      if (titleWin && !titleWin.managerHandle) toggleMaximize(titleWin);
    });

    document.addEventListener('contextmenu', function (event) {
      if (event.target.closest('input, textarea, [contenteditable="true"], wanix-term, .wterm-term')) return;
      event.preventDefault();
      closeMenus();
      showContextMenu(event.clientX, event.clientY, event.target);
    });

    document.addEventListener('keydown', function (event) {
      if (event.defaultPrevented) return;
      var tutorial = document.getElementById('gesture-tutorial');
      if (event.key === 'Escape') {
        if (tutorial) {
          event.preventDefault();
          var dismissBtn = tutorial.querySelector('.gesture-dismiss');
          if (dismissBtn) dismissBtn.click();
          return;
        }
        if (spotlight && !spotlight.hidden) {
          event.preventDefault();
          closeSpotlight();
          return;
        }
        if (menuButton || (contextMenu && !contextMenu.hidden)) {
          event.preventDefault();
          closeMenus();
          return;
        }
      }
      var mod = event.metaKey || event.ctrlKey;
      var inTerminal = !!(document.activeElement && document.activeElement.closest && document.activeElement.closest('wanix-term, .wterm-term'));
      if (mod && !event.altKey) {
        var keyLower = (event.key || '').toLowerCase();
        if (keyLower === 'k') {
          event.preventDefault();
          if (spotlight && !spotlight.hidden) closeSpotlight();
          else openSpotlight();
          return;
        }
        if (keyLower === ',' && !inTerminal) {
          event.preventDefault();
          openApp('settings');
          return;
        }
        if (keyLower === '`' && !inTerminal) {
          event.preventDefault();
          cycleFocusedWindow(event.shiftKey);
          return;
        }
        if (event.metaKey && !inTerminal) {
          if (keyLower === 'w' && state.focused) { event.preventDefault(); closeWindow(state.focused); return; }
          if (keyLower === 'm' && state.focused) { event.preventDefault(); minimizeWindow(state.focused); return; }
        }
      }
    });

    spotlight.addEventListener('click', function (event) {
      if (event.target === spotlight) closeSpotlight();
    });
    spotlightInput.addEventListener('input', function () { renderSpotlight(spotlightInput.value); });
    spotlightInput.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') { event.preventDefault(); closeSpotlight(); }
      else if (event.key === 'Enter') { event.preventDefault(); activateSelectedSpotlightResult(); }
      else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        var results = $$('.spotlight-result', spotlightResults);
        if (!results.length) return;
        var index = results.findIndex(function (item) { return item.classList.contains('selected'); });
        if (index < 0) index = 0;
        index = event.key === 'ArrowDown' ? (index + 1) % results.length : (index - 1 + results.length) % results.length;
        results.forEach(function (item) {
          item.classList.remove('selected');
          item.setAttribute('aria-selected', 'false');
        });
        results[index].classList.add('selected');
        results[index].setAttribute('aria-selected', 'true');
        if (typeof results[index].scrollIntoView === 'function') {
          results[index].scrollIntoView({ block: 'nearest' });
        }
      }
    });

    window.addEventListener('resize', function () {
      clearTimeout(window.__airdeskResize);
      window.__airdeskResize = setTimeout(function () {
        if (winboxManager) {
          if (window.innerWidth >= 100) winboxManager.setViewportInsets(winboxInsets());
          if (window.innerWidth !== lastRootRefreshWidth) {
            lastRootRefreshWidth = window.innerWidth;
            requestAnimationFrame(function () { window.dispatchEvent(new Event('resize')); });
          }
        } else {
          state.windows.forEach(function (entry) {
            if (entry.maximized) {
              entry.el.style.width = (window.innerWidth - 24) + 'px';
              entry.el.style.height = (window.innerHeight - 39 - 94) + 'px';
            } else {
              var maxLeft = Math.max(6, window.innerWidth - 140);
              var maxTop = Math.max(32, window.innerHeight - 90);
              entry.el.style.left = Math.min(parseInt(entry.el.style.left, 10) || 20, maxLeft) + 'px';
              entry.el.style.top = Math.min(parseInt(entry.el.style.top, 10) || 40, maxTop) + 'px';
            }
          });
        }
        AD.viewport();
      }, 140);
    });
  }

  var showContextMenuTarget = null;

  function init() {
    debugLog('desktop.init host=' + (window.AD && window.AD.host) + ' runtime=' + (window.AD && window.AD.runtime));
    if (AD.native) {
      document.body.classList.add('native');
    } else {
      document.body.classList.remove('native');
    }
    setAppearance(window.AIRDESK_APPEARANCE || loadPreference('appearance', 'dark'), false);
    setWallpaper(loadPreference('wallpaper', 'aurora'));
    if (loadPreference('reduce-transparency', 'false') === 'true') document.body.classList.add('reduce-transparency');
    var prefersReducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var savedMotion = loadPreference('no-motion', '');
    if (savedMotion === 'true' || (savedMotion === '' && prefersReducedMotion)) {
      document.body.classList.add('no-motion');
    }

    $('.apple').innerHTML = icons.apple || '';
    $('[data-menu="control"]').innerHTML = icons.settings || '';
    var batteryButton = $('[data-menu="battery"]');
    if (batteryButton) {
      batteryButton.innerHTML = icons.wifi || '';
      batteryButton.setAttribute('aria-label', 'Session status');
      if (navigator.getBattery) {
        navigator.getBattery().then(function (bat) {
          var pct = Math.round((bat.level || 0) * 100);
          if (pct > 0) batteryButton.innerHTML = (icons.battery || '') + '<span>' + pct + '%</span>';
        }).catch(function () { /* keep direct status icon */ });
      }
    }

    clock.textContent = '';
    updateClock();
    clearInterval(clockTimer);
    clockTimer = setInterval(updateClock, 15000);

    dock.innerHTML = dockMarkup();
    $('#desktop-icons').innerHTML = desktopIconMarkup();
    if (winboxManager) {
      if (window.innerWidth >= 100) winboxManager.setViewportInsets(winboxInsets());
      debugLog('desktop.windowManager=winbox');
    }

    bindEvents();
    AD.onInput(handleInput);
    AD.onControl(handleControl);

    $$('.desktop-icon').forEach(function (icon) {
      icon.addEventListener('click', function () {
        $$('.desktop-icon').forEach(function (item) { item.classList.remove('selected'); });
        icon.classList.add('selected');
      });
      icon.addEventListener('dblclick', function () {
        var id = icon.getAttribute('data-desktop-app');
        if (id) openApp(id);
      });
    });

    function openInitialWindows() {
      var started = Date.now();
      function attempt() {
        if (window.innerWidth < 600 && Date.now() - started < 1500) {
          setTimeout(attempt, 100);
          return;
        }
        openApp('finder');
        openApp('terminal');
        openApp('welcome');
        if (state.focused) focusWindow(state.focused);
        requestAnimationFrame(function () { window.dispatchEvent(new Event('resize')); });
      }
      requestAnimationFrame(attempt);
    }

    setTimeout(openInitialWindows, 90);

    function revealDesktop() {
      if (bootHidden) return;
      bootHidden = true;
      if (boot) boot.classList.add('hidden');
      var persistence = window.AirDeskKernel && window.AirDeskKernel.persistence ? window.AirDeskKernel.persistence() : 'opfs';
      setWanixStatus(persistence === 'opfs' ? 'KERNEL' : 'KERNEL · LOCAL', false);
      var status = $('#wanix-status');
      if (status) {
        status.title = persistence === 'opfs'
          ? 'Workspace persists in OPFS'
          : persistence === 'ram'
            ? 'Workspace is memory-only'
            : 'Workspace snapshots to local storage';
      }
      AD.ready();
      AD.viewport(window.innerWidth, window.innerHeight);
      AD.state('shell.ready');
      var tutorialState = loadPreference('gesture-tutorial', '');
      if (
        (gesturesRequested && tutorialState !== 'done') ||
        (!window.AIRDESK_UITEST_PROBE && tutorialState === '')
      ) {
        showGestureTutorial(false);
      }
    }

    if (window.AirDeskKernel) {
      window.AirDeskKernel.ready.then(function () {
        var persistence = window.AirDeskKernel.persistence ? window.AirDeskKernel.persistence() : 'opfs';
        notify(persistence === 'opfs' ? 'Wanix kernel ready' : 'Wanix kernel ready · local snapshot');
        revealDesktop();
      }).catch(function (error) {
        bootHidden = true;
        if (boot) boot.classList.add('hidden');
        setWanixStatus('OFFLINE', true);
        notify('Wanix kernel unavailable');
        AD.error(String(error && error.message || error));
      });
    } else {
      setTimeout(revealDesktop, 480);
    }
  }

  window.AirDeskDesktop = {
    openApp: openApp,
    reopenApp: reopenApp,
    tileWindows: tileWindows,
    cascadeWindows: cascadeWindows
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
