import { api } from './api';

/**
 * Server-side Draft Store
 * Replaces IndexedDB with calls to /api/drafts.
 */

export async function saveDraft({ photos, latitude, longitude, accuracy, address, createdAt }) {
  if (!photos || photos.length === 0) {
    throw new Error('At least one photo is required to save a draft.');
  }

  // The backend expects multipart/form-data (multers).
  // We take the first photo (dataURL), convert it to a Blob, and upload.
  const dataUrl = photos[0];
  const blob = await (await fetch(dataUrl)).blob();

  const formData = new FormData();
  formData.append('image', blob, 'capture.jpg');
  formData.append('lat', latitude);
  formData.append('lng', longitude);
  formData.append('address', address || 'Delhi');

  const result = await api.postForm('/drafts', formData);

  // Map server response to the shape expected by the frontend UI
  return {
    id: result.id,
    photos: [result.imageUrl], // For now, we only store one server-side
    latitude: latitude,
    longitude: longitude,
    accuracy: accuracy,
    address: address || 'Delhi',
    createdAt: new Date().toISOString(),
    isStale: result.isStale,
    isPossibleDuplicate: result.isPossibleDuplicate,
  };
}

export async function getAllDrafts() {
  const drafts = await api.get('/drafts/me');

  // Map server shape to frontend shape
  return drafts.map(d => ({
    id: d.id,
    photos: [d.imageUrl],
    latitude: d.location.lat,
    longitude: d.location.lng,
    accuracy: 0, // Backend doesn't store accuracy yet
    address: 'Delhi', // Backend doesn't store address in Draft model yet
    createdAt: d.createdAt,
  }));
}

export async function getDraftById(id) {
  // The current backend doesn't have a GET /api/drafts/:id endpoint.
  // For now, we fetch all and find it, or we can add the endpoint.
  const all = await getAllDrafts();
  return all.find(d => d.id === id);
}

export async function deleteDraft(id) {
  await api.del(`/drafts/${id}`);
  window.dispatchEvent(new Event('jaagruk:drafts-changed'));
}

export async function getDraftsCount() {
  const drafts = await getAllDrafts();
  return drafts.length;
}
