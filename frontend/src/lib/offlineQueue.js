import { openDB } from 'idb';

const DB_NAME = 'jaagruk-offline-storage';
const STORE_NAME = 'offline_drafts_queue';

/**
 * Initializes the IndexedDB for offline queuing.
 */
async function initDB() {
  return openDB(DB_NAME, 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
      }
    },
  });
}

/**
 * Queues a report capture locally when offline.
 * @param {Object} reportData - { imageBlob, lat, lng, capturedAt }
 */
export async function queueReport(reportData) {
  const db = await initDB();
  await db.add(STORE_NAME, {
    ...reportData,
    queuedAt: new Date().toISOString(),
    status: 'pending',
  });
  return { success: true };
}

/**
 * Returns all pending reports in the queue.
 */
export async function getQueuedReports() {
  const db = await initDB();
  return await db.getAll(STORE_NAME);
}

/**
 * Removes a specific report from the queue after successful upload.
 * @param {number} id - The ID of the report to remove.
 */
export async function removeQueuedReport(id) {
  const db = await initDB();
  await db.delete(STORE_NAME, id);
}

/**
 * Clears the entire offline queue.
 */
export async function clearQueue() {
  const db = await initDB();
  await db.clear(STORE_NAME);
}
