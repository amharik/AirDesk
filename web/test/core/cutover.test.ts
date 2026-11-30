import { describe, expect, it } from 'vitest';
import {
  CORE_FEATURES,
  CoreCutoverStore,
  DEFAULT_CORE_AVAILABILITY,
  resolveCoreSelection
} from '../../src/core/cutover';

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    }
  };
}

describe('core cutover control plane', () => {
  it('defaults gated features to core and movement to native', () => {
    const store = new CoreCutoverStore();
    for (const selection of store.snapshot()) {
      if (selection.feature === 'movement') {
        expect(selection.requested).toBe('native');
        expect(selection.active).toBe('native');
        expect(selection.reason).toBe('none');
        expect(selection.isFallback).toBe(false);
      } else {
        expect(selection.requested).toBe('core');
        expect(selection.active).toBe('native');
        expect(selection.reason).toBe('binding-unavailable');
        expect(selection.isFallback).toBe(true);
      }
    }
  });

  it('enables gated features when the binding probes pass', () => {
    const available = { envelope: true, pairing: true, sync: true } as const;
    expect(
      resolveCoreSelection('envelope', 'core', { ...DEFAULT_CORE_AVAILABILITY, ...available })
    ).toMatchObject({ active: 'core', reason: 'none', isFallback: false });
    expect(
      resolveCoreSelection('pairing', 'core', { ...DEFAULT_CORE_AVAILABILITY, ...available })
    ).toMatchObject({ active: 'core', reason: 'none', isFallback: false });

    const store = new CoreCutoverStore({
      availability: { ...DEFAULT_CORE_AVAILABILITY, ...available }
    });
    expect(store.get('envelope')).toMatchObject({ requested: 'core', active: 'core', reason: 'none' });
    expect(store.get('pairing')).toMatchObject({ requested: 'core', active: 'core', reason: 'none' });
  });

  it('honors query requests and reports gated fallbacks', () => {
    const store = new CoreCutoverStore({
      search: '?coreMovement=core&corePairing=core&coreEnvelope=core&coreSync=core',
      availability: { ...DEFAULT_CORE_AVAILABILITY, movement: true, sync: true }
    });

    expect(store.get('movement')).toMatchObject({ active: 'core', reason: 'none' });
    expect(store.get('pairing')).toMatchObject({
      active: 'native',
      reason: 'binding-unavailable',
      isFallback: true
    });
    expect(store.get('envelope')).toMatchObject({
      active: 'native',
      reason: 'binding-unavailable'
    });
    expect(store.get('sync')).toMatchObject({ active: 'core', reason: 'none' });
  });

  it('falls sync back when the browser binding is unavailable', () => {
    expect(resolveCoreSelection('sync', 'core')).toMatchObject({
      active: 'native',
      reason: 'binding-unavailable'
    });
  });

  it('falls movement back when the browser binding is unavailable', () => {
    expect(resolveCoreSelection('movement', 'core')).toMatchObject({
      active: 'native',
      reason: 'binding-unavailable'
    });
  });

  it('persists requested paths without persisting the resolved path', () => {
    const storage = memoryStorage();
    const store = new CoreCutoverStore({ storage, availability: { ...DEFAULT_CORE_AVAILABILITY, movement: true } });

    store.set('movement', 'core');
    store.set('pairing', 'core');
    expect(storage.getItem('airdesk.core.movement')).toBe('core');
    expect(storage.getItem('airdesk.core.pairing')).toBe('core');

    const reloaded = new CoreCutoverStore({
      storage,
      availability: { ...DEFAULT_CORE_AVAILABILITY, movement: true }
    });
    expect(reloaded.get('movement').active).toBe('core');
    expect(reloaded.get('pairing').active).toBe('native');
    expect(reloaded.telemetry()).toContain('pairing=native requested=core reason=binding-unavailable');
  });

  it('treats invalid stored values as the feature default', () => {
    const storage = memoryStorage(
      Object.fromEntries(CORE_FEATURES.map((feature) => [`airdesk.core.${feature}`, 'bogus']))
    );
    const store = new CoreCutoverStore({ storage });
    for (const feature of CORE_FEATURES) {
      expect(store.get(feature).requested).toBe(feature === 'movement' ? 'native' : 'core');
    }
  });
});
