import { describe, expect, it } from 'vitest';
import {
  createBrowserIdentity,
  createIndexedDbIdentityStorage,
  IdentityExistsError,
  loadBrowserIdentity,
  loadOrCreateBrowserIdentity,
  PersistentKeyStore
} from '../src/identity';
import type { BrowserIdentityStorage } from '../src/identity';
import type { PersistedBrowserIdentity } from '../src/identity';

class FakeIdentityStorage implements BrowserIdentityStorage {
  private record: PersistedBrowserIdentity | null = null;
  private failing = false;

  async get(): Promise<PersistedBrowserIdentity | null> {
    if (this.failing) throw new Error('storage unreadable');
    return this.record;
  }

  async set(record: PersistedBrowserIdentity): Promise<void> {
    if (this.failing) throw new Error('storage unwritable');
    this.record = record;
  }

  async delete(): Promise<void> {
    this.record = null;
  }

  failWrites(): void {
    this.failing = true;
  }
}

describe('persistent browser identity store', () => {
  it('keeps the same device identity across store instances', async () => {
    const storage = new FakeIdentityStorage();
    const first = await createBrowserIdentity({ store: new PersistentKeyStore(storage) });
    const reloaded = await loadOrCreateBrowserIdentity({
      store: new PersistentKeyStore(storage),
      allowCreate: true
    });
    expect(reloaded.deviceId).toBe(first.deviceId);
    expect(reloaded.publicKeySpki).toEqual(first.publicKeySpki);
    await expect(
      createBrowserIdentity({ store: new PersistentKeyStore(storage) })
    ).rejects.toBeInstanceOf(IdentityExistsError);
  });

  it('clear removes the persisted identity', async () => {
    const store = new PersistentKeyStore(new FakeIdentityStorage());
    await createBrowserIdentity({ store });
    await store.clear();
    const loaded = await loadBrowserIdentity({ store });
    expect(loaded.state).toBe('absent');
  });

  it('surfaces storage failures as a lost identity', async () => {
    const storage = new FakeIdentityStorage();
    const store = new PersistentKeyStore(storage);
    await createBrowserIdentity({ store });
    storage.failWrites();
    const loaded = await loadBrowserIdentity({ store });
    expect(loaded.state).toBe('lost');
    await expect(loadOrCreateBrowserIdentity({ store })).rejects.toThrow('storage unreadable');
  });

  it('rejects identity persistence when indexeddb is unavailable', async () => {
    const storage = createIndexedDbIdentityStorage({ factory: null });
    await expect(storage.get()).rejects.toThrow('indexeddb is unavailable');
    const store = new PersistentKeyStore(storage);
    const loaded = await loadBrowserIdentity({ store });
    expect(loaded.state).toBe('lost');
  });
});
