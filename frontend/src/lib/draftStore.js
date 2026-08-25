import { openDB } from 'idb';

const DB_NAME = 'jaagruk_offline_db';
const STORE_NAME = 'drafts';

const dbPromise = openDB(DB_NAME, 1, {
  upgrade(db) {
    if (!db.objectStoreNames.contains(STORE_NAME)) {
      db.createObjectStore(STORE_NAME, { keyPath: 'id' });
    }
  },
});

export async function saveDraft(draftData) {
  const draft = {
    id: draftData.id || `draft_${Date.now()}`,
    photos: Array.isArray(draftData.photos) ? draftData.photos.slice(0, 4) : [],
    latitude: Number(draftData.latitude),
    longitude: Number(draftData.longitude),
    accuracy: Number(draftData.accuracy || 0),
    address: draftData.address || '',
    createdAt: draftData.createdAt || new Date().toISOString(),
  };

  const db = await dbPromise;
  await db.put(STORE_NAME, draft);
  window.dispatchEvent(new Event('jaagruk:drafts-changed'));
  return draft;
}

export async function getAllDrafts() {
  const db = await dbPromise;
  const drafts = await db.getAll(STORE_NAME);

  return drafts.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

export async function getDraftById(id) {
  const db = await dbPromise;
  return db.get(STORE_NAME, id);
}

export async function deleteDraft(id) {
  const db = await dbPromise;
  await db.delete(STORE_NAME, id);
  window.dispatchEvent(new Event('jaagruk:drafts-changed'));
}

export async function getDraftsCount() {
  const db = await dbPromise;
  return db.count(STORE_NAME);
}