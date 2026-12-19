import type { BaseSyncEntity } from '../types';

export const STORES = [
  'customers',
  'visits',
  'queue',
  'tracks',
  'plans',
  'streets',
  'street_visits',
  'receivables',
  'products',
  'snapshots',
] as const;

export type StoreName = (typeof STORES)[number];

export const SYNC_TABLES = new Set<StoreName>([
  'customers',
  'visits',
  'tracks',
  'plans',
  'streets',
  'street_visits',
  'receivables',
  'products',
]);

export const getDeviceId = (): string => {
  if (!localStorage.dev) localStorage.dev = crypto.randomUUID();
  return localStorage.dev;
};

let dbPromise: Promise<IDBDatabase> | null = null;

export function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((res, rej) => {
    const req = indexedDB.open('vansales', 3);
    req.onupgradeneeded = () => {
      STORES.forEach((n) => {
        if (!req.result.objectStoreNames.contains(n)) {
          req.result.createObjectStore(n, { keyPath: 'id' });
        }
      });
    };
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
  return dbPromise;
}

function txReq<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((res, rej) => {
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

export async function getAll<T = unknown>(store: StoreName): Promise<T[]> {
  const db = await openDB();
  return txReq(db.transaction(store, 'readonly').objectStore(store).getAll());
}

export async function getById<T = unknown>(store: StoreName, id: string): Promise<T | undefined> {
  const db = await openDB();
  return txReq(db.transaction(store, 'readonly').objectStore(store).get(id));
}

export async function putRaw<T>(store: StoreName, obj: T): Promise<void> {
  const db = await openDB();
  await txReq(db.transaction(store, 'readwrite').objectStore(store).put(obj));
}

export async function deleteRaw(store: StoreName, id: string): Promise<void> {
  const db = await openDB();
  await txReq(db.transaction(store, 'readwrite').objectStore(store).delete(id));
}

export async function saveEntity<T extends Record<string, any>>(
  store: StoreName,
  obj: T
): Promise<T & BaseSyncEntity> {
  const now = new Date().toISOString();
  const entity = {
    ...obj,
    id: obj.id ?? crypto.randomUUID(),
    created_at: obj.created_at ?? now,
    updated_at: now,
    version: (obj.version || 0) + 1,
    device_id: getDeviceId(),
  } as T & BaseSyncEntity;

  await putRaw(store, entity);
  if (SYNC_TABLES.has(store)) {
    await putRaw('queue', {
      id: crypto.randomUUID(),
      table: store,
      record_id: entity.id,
      queued_at: now,
    });
  }
  return entity;
}

export async function softDeleteEntity<T extends BaseSyncEntity>(
  store: StoreName,
  obj: T
): Promise<T> {
  return saveEntity(store, { ...obj, deleted_at: new Date().toISOString() });
}
