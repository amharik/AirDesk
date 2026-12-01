import type { KeyStore, PersistedBrowserIdentity } from './identity';

export interface BrowserIdentityStorage {
  get(): Promise<PersistedBrowserIdentity | null>;
  set(record: PersistedBrowserIdentity): Promise<void>;
  delete(): Promise<void>;
}

export class PersistentKeyStore implements KeyStore {
  private readonly storage: BrowserIdentityStorage;

  constructor(storage: BrowserIdentityStorage) {
    this.storage = storage;
  }

  async load(): Promise<PersistedBrowserIdentity | null> {
    return this.storage.get();
  }

  async save(identity: PersistedBrowserIdentity): Promise<void> {
    await this.storage.set(identity);
  }

  async clear(): Promise<void> {
    await this.storage.delete();
  }
}

const DEFAULT_IDENTITY_DB_NAME = 'airdesk-identity';
const DEFAULT_IDENTITY_STORE_NAME = 'identity';
const IDENTITY_RECORD_KEY = 'browser-identity';

function openIdentityDatabase(
  factory: IDBFactory,
  dbName: string,
  storeName: string
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(dbName);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(storeName)) {
        database.createObjectStore(storeName);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('identity database failed to open'));
    request.onblocked = () => reject(new Error('identity database is blocked'));
  });
}

function withIdentityStore<T>(
  database: IDBDatabase,
  storeName: string,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const transaction = database.transaction(storeName, mode);
    const request = run(transaction.objectStore(storeName));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () =>
      reject(transaction.error ?? new Error('identity transaction aborted'));
    transaction.onerror = () =>
      reject(transaction.error ?? new Error('identity transaction failed'));
  });
}

export function createIndexedDbIdentityStorage(
  options: {
    factory?: IDBFactory | null;
    databaseName?: string;
    storeName?: string;
  } = {}
): BrowserIdentityStorage {
  const factory = options.factory ?? (typeof indexedDB === 'undefined' ? null : indexedDB);
  const databaseName = options.databaseName ?? DEFAULT_IDENTITY_DB_NAME;
  const storeName = options.storeName ?? DEFAULT_IDENTITY_STORE_NAME;
  const unavailable = Promise.reject(
    new Error('indexeddb is unavailable for identity persistence')
  );
  void unavailable.catch(() => {});

  const withDatabase = async <T>(
    run: (database: IDBDatabase) => Promise<T>
  ): Promise<T> => {
    if (!factory) throw new Error('indexeddb is unavailable for identity persistence');
    const database = await openIdentityDatabase(factory, databaseName, storeName);
    try {
      return await run(database);
    } finally {
      database.close();
    }
  };

  return {
    async get(): Promise<PersistedBrowserIdentity | null> {
      return withDatabase(async (database) => {
        const record = await withIdentityStore<PersistedBrowserIdentity | undefined>(
          database,
          storeName,
          'readonly',
          (store) => store.get(IDENTITY_RECORD_KEY)
        );
        return record ?? null;
      });
    },
    async set(record: PersistedBrowserIdentity): Promise<void> {
      await withDatabase(async (database) => {
        await withIdentityStore(
          database,
          storeName,
          'readwrite',
          (store) => store.put(record, IDENTITY_RECORD_KEY)
        );
      });
    },
    async delete(): Promise<void> {
      await withDatabase(async (database) => {
        await withIdentityStore(
          database,
          storeName,
          'readwrite',
          (store) => store.delete(IDENTITY_RECORD_KEY)
        );
      });
    }
  };
}
