import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { JSDOM } from 'jsdom';
import { describe, expect, it, vi } from 'vitest';

const SHELL_DIR = resolve(process.cwd(), '../AirDesk/Resources/DesktopShell');
const INDEX_HTML = readFileSync(resolve(SHELL_DIR, 'index.html'), 'utf8');
const APPS_JS = readFileSync(resolve(SHELL_DIR, 'apps.js'), 'utf8');
const DESKTOP_JS = readFileSync(resolve(SHELL_DIR, 'desktop.js'), 'utf8');

interface DesktopAppModule {
  render(): string;
  mount(root: Element, api: unknown): void;
}

interface DesktopAppRegistry {
  finder: DesktopAppModule;
  notes: DesktopAppModule;
  settings: DesktopAppModule;
}

function createAppsSandbox(): {
  dom: JSDOM;
  opened: Array<{ id: string; options?: unknown }>;
  notifications: string[];
  preferences: Record<string, string>;
  files: Record<string, string>;
  api: Record<string, unknown>;
} {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: 'http://127.0.0.1:3000/',
    runScripts: 'outside-only'
  });
  const win = dom.window as unknown as Record<string, unknown>;
  const opened: Array<{ id: string; options?: unknown }> = [];
  const notifications: string[] = [];
  const preferences: Record<string, string> = {};
  const files: Record<string, string> = {
    'opfs/hello.txt': 'hello from wanix'
  };
  let appearance = 'dark';

  win.AD = { device: 'iPhone', native: false, sessionId: 'test', post() {} };
  win.AirDeskKernel = {
    ready: Promise.resolve(),
    persistence: () => 'opfs',
    list: async (path: string) => {
      if (path === '.') return ['opfs/', 'README.md'];
      if (path === 'opfs') return ['hello.txt', 'Documents/'];
      if (path === 'opfs/Documents') return [];
      return [];
    },
    readText: async (path: string) => files[path] ?? '',
    writeText: async (path: string, text: string) => {
      files[path] = text;
    },
    stat: async () => ({ Size: 12 }),
    snapshot: async () => true
  };

  dom.window.eval(APPS_JS);

  const api = {
    openApp: (id: string, options?: unknown) => opened.push({ id, options }),
    openSpotlight: vi.fn(),
    notify: (msg: string) => notifications.push(msg),
    close: vi.fn(),
    getAppearance: () => appearance,
    setAppearance: (val: string) => {
      appearance = val;
      dom.window.document.body.setAttribute('data-appearance', val);
    },
    setWallpaper: (val: string) => {
      dom.window.document.body.setAttribute('data-wallpaper', val);
    },
    toggleDock: () => dom.window.document.body.classList.toggle('dock-hidden'),
    isDockHidden: () => dom.window.document.body.classList.contains('dock-hidden'),
    tileWindows: vi.fn(),
    cascadeWindows: vi.fn(),
    showGestures: vi.fn(),
    loadPreference: (k: string, fallback: string) => preferences[k] ?? fallback,
    savePreference: (k: string, v: string) => {
      preferences[k] = v;
    },
    resetPreferences: () => {
      dom.window.document.body.classList.remove('reduce-transparency', 'no-motion', 'dock-hidden');
      appearance = 'dark';
    }
  };

  return { dom, opened, notifications, preferences, files, api };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('desktop shell UX flows', () => {
  it('supports Finder history navigation, sidebar toggle, live filter, and Applications launch', async () => {
    const { dom, opened, api } = createAppsSandbox();
    const doc = dom.window.document;
    const root = doc.getElementById('root')!;
    const apps = (dom.window as unknown as { AirDeskApps: DesktopAppRegistry }).AirDeskApps;

    root.innerHTML = apps.finder.render();
    apps.finder.mount(root, api);
    await flushMicrotasks();

    const backBtn = root.querySelector('[data-nav-back]') as HTMLButtonElement;
    const forwardBtn = root.querySelector('[data-nav-forward]') as HTMLButtonElement;
    const sidebarBtn = root.querySelector('[data-toggle-sidebar]') as HTMLButtonElement;
    const searchInput = root.querySelector('[data-finder-search]') as HTMLInputElement;
    const finderEl = root.querySelector('.finder') as HTMLElement;

    expect(backBtn.disabled).toBe(true);
    expect(root.querySelectorAll('.file-tile')).toHaveLength(2);

    // Filter live results
    searchInput.value = 'read';
    searchInput.dispatchEvent(new dom.window.Event('input'));
    expect(root.querySelectorAll('.file-tile')).toHaveLength(1);
    expect(root.querySelector('.file-name')?.textContent).toBe('README.md');

    // Navigate to Applications and open Terminal via double-click
    const appsSide = root.querySelector('.side-item[data-filter="Applications"]') as HTMLButtonElement;
    appsSide.click();
    await flushMicrotasks();

    expect(backBtn.disabled).toBe(false);
    const termTile = root.querySelector('.file-tile[data-open-app="terminal"]') as HTMLButtonElement;
    expect(termTile).not.toBeNull();
    termTile.dispatchEvent(new dom.window.MouseEvent('dblclick', { bubbles: true }));
    expect(opened[0]).toEqual({ id: 'terminal', options: undefined });

    // Back / forward history works
    backBtn.click();
    await flushMicrotasks();
    expect(root.querySelector('.loc-title')?.textContent).toBe('AirDesk');
    expect(forwardBtn.disabled).toBe(false);

    forwardBtn.click();
    await flushMicrotasks();
    expect(root.querySelector('.loc-title')?.textContent).toBe('Applications');

    // Sidebar toggle collapses sidebar
    sidebarBtn.click();
    expect(finderEl.classList.contains('sidebar-collapsed')).toBe(true);
  });

  it('persists new Notes in the sidebar, flushes pending edits before switching, and deletes custom notes', async () => {
    const { dom, files, api } = createAppsSandbox();
    const doc = dom.window.document;
    const root = doc.getElementById('root')!;
    const apps = (dom.window as unknown as { AirDeskApps: DesktopAppRegistry }).AirDeskApps;

    root.innerHTML = apps.notes.render();
    apps.notes.mount(root, api);
    await flushMicrotasks();

    const newBtn = root.querySelector('[data-new-note]') as HTMLButtonElement;
    const titleInput = root.querySelector('[data-note-title]') as HTMLInputElement;
    const bodyInput = root.querySelector('[data-note-body]') as HTMLTextAreaElement;
    const deleteBtn = root.querySelector('[data-note-delete]') as HTMLButtonElement;

    expect(deleteBtn.hidden).toBe(true);
    newBtn.click();
    expect(deleteBtn.hidden).toBe(false);

    titleInput.value = 'Trip checklist';
    titleInput.dispatchEvent(new dom.window.Event('input'));
    bodyInput.value = 'Pack HDMI cable';
    bodyInput.dispatchEvent(new dom.window.Event('input'));

    // Switching immediately flushes pending edits to opfs/notes.json
    const shortcutsRow = root.querySelector('.note-row[data-note="shortcuts"]') as HTMLButtonElement;
    shortcutsRow.click();
    await flushMicrotasks();

    expect(files['opfs/notes.json']).toContain('Trip checklist');
    expect(files['opfs/notes.json']).toContain('Pack HDMI cable');

    // Custom note remains listed in sidebar and can be reopened & deleted
    const customRow = Array.from(root.querySelectorAll('.note-row')).find(
      (el) => el.getAttribute('data-note')?.startsWith('new-')
    ) as HTMLButtonElement | undefined;
    expect(customRow).toBeDefined();
    customRow!.click();
    expect(titleInput.value).toBe('Trip checklist');
    expect(deleteBtn.hidden).toBe(false);

    deleteBtn.click();
    await flushMicrotasks();
    const afterDelete = Array.from(root.querySelectorAll('.note-row')).find(
      (el) => el.getAttribute('data-note')?.startsWith('new-')
    );
    expect(afterDelete).toBeUndefined();
  });

  it('syncs Settings switches independently and wires all four Settings tabs', () => {
    const { dom, preferences, api } = createAppsSandbox();
    const doc = dom.window.document;
    const root = doc.getElementById('root')!;
    const apps = (dom.window as unknown as { AirDeskApps: DesktopAppRegistry }).AirDeskApps;

    root.innerHTML = apps.settings.render();
    apps.settings.mount(root, api);

    const transparencySwitch = root.querySelector('.switch[data-toggle="transparency"]') as HTMLButtonElement;
    const animationSwitch = root.querySelector('.switch[data-toggle="animation"]') as HTMLButtonElement;

    expect(transparencySwitch.classList.contains('is-on')).toBe(false);
    expect(animationSwitch.classList.contains('is-on')).toBe(true);

    // Turning transparency on must NOT turn animation off
    transparencySwitch.click();
    expect(transparencySwitch.classList.contains('is-on')).toBe(true);
    expect(animationSwitch.classList.contains('is-on')).toBe(true);
    expect(preferences['reduce-transparency']).toBe('true');

    // Switch to Desktop & Dock tab and invoke window layout + gestures
    const dockTab = root.querySelector('[data-settings-tab="dock"]') as HTMLButtonElement;
    dockTab.click();
    const dockPanel = root.querySelector('[data-settings-panel="dock"]') as HTMLElement;
    expect(dockPanel.hidden).toBe(false);

    (root.querySelector('[data-layout-action="bsp"]') as HTMLButtonElement).click();
    expect(api.tileWindows).toHaveBeenCalledWith('bsp');
    (root.querySelector('[data-show-gestures]') as HTMLButtonElement).click();
    expect(api.showGestures).toHaveBeenCalled();

    // Privacy tab shows persistence and resets preferences
    const privacyTab = root.querySelector('[data-settings-tab="privacy"]') as HTMLButtonElement;
    privacyTab.click();
    expect(root.querySelector('[data-settings-persistence]')?.textContent).toContain('OPFS');
    (root.querySelector('[data-reset-prefs]') as HTMLButtonElement).click();
    expect(doc.body.classList.contains('reduce-transparency')).toBe(false);
  });

  it('keeps browser cursor visible in non-native mode, activates selected Spotlight item, and dismisses Gesture Guide with Escape', async () => {
    const dom = new JSDOM(INDEX_HTML, {
      url: 'http://127.0.0.1:3000/',
      runScripts: 'outside-only'
    });
    const win = dom.window as unknown as Record<string, unknown>;
    const doc = dom.window.document;

    win.requestAnimationFrame = (cb: () => void) => {
      cb();
      return 1;
    };
    win.AD = {
      native: false,
      host: 'browser',
      runtime: 'wanix',
      device: 'Browser',
      sessionId: 'test',
      post() {},
      ready() {},
      viewport() {},
      state() {},
      error() {},
      onInput() {},
      onControl() {}
    };
    win.AirDeskKernel = {
      ready: Promise.resolve(),
      persistence: () => 'opfs',
      list: async () => [],
      readText: async () => '',
      writeText: async () => {},
      stat: async () => ({ Size: 0 })
    };

    dom.window.eval(APPS_JS);
    dom.window.eval(DESKTOP_JS);
    await flushMicrotasks();

    // Non-native browser mode does NOT apply cursor-hiding .native class
    expect(doc.body.classList.contains('native')).toBe(false);

    // Gesture guide opens on first boot and dismisses cleanly on Escape
    expect(doc.getElementById('gesture-tutorial')).not.toBeNull();
    doc.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(doc.getElementById('gesture-tutorial')).toBeNull();

    // Cmd+K opens Spotlight, ArrowDown selects the 2nd result, Enter activates that selected item (not the 1st)
    doc.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }));
    const spotlight = doc.getElementById('spotlight') as HTMLElement;
    const spotlightInput = doc.getElementById('spotlight-input') as HTMLInputElement;
    expect(spotlight.hidden).toBe(false);

    spotlightInput.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    const selectedResult = doc.querySelector('.spotlight-result.selected') as HTMLButtonElement;
    const expectedApp = selectedResult.getAttribute('data-spotlight-app');
    expect(expectedApp).toBeTruthy();

    spotlightInput.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(spotlight.hidden).toBe(true);
    expect(doc.querySelector('.window[data-app="' + expectedApp + '"]')).not.toBeNull();
  });
});
