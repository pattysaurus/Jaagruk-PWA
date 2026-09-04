import sharp from 'sharp';
import exifr from 'exifr';
import blockhash from 'blockhash-core';
import { log } from '../utils/logger.js';

/**
 * Image Validation Service (Feature A)
 * Handles perceptual hashing for duplicate detection and EXIF analysis for recency.
 */

/**
 * Extract the capture date from an image buffer.
 * @param {Buffer} buffer
 * @returns {Promise<{ date: Date | null, isStale: boolean }>}
 */
export async function checkRecency(buffer) {
  try {
    const metadata = await exifr.parse(buffer);
    const date = metadata?.DateTimeOriginal || metadata?.CreateDate;

    if (!date) {
      return { date: null, isStale: false }; // No EXIF data, assume not stale
    }

    const captureDate = new Date(date);
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    return {
      date: captureDate,
      isStale: captureDate < thirtyDaysAgo,
    };
  } catch (err) {
    log('EXIF parse failed', err.message);
    return { date: null, isStale: false };
  }
}

/**
 * Generate a perceptual hash (pHash) for an image.
 * Normalizes the image to 8x8 grayscale before hashing.
 * @param {Buffer} buffer
 * @returns {Promise<string>} Hex string hash
 */
export async function generatepHash(buffer) {
  try {
    // 1. Normalize: 8x8, grayscale, raw pixels
    const { data } = await sharp(buffer)
      .grayscale()
      .resize(8, 8, { fit: 'fill' })
      .raw()
      .toBuffer({ resolveWithObject: true });

    // 2. Compute blockhash
    // blockhash-core expects pixels and size
    const hash = blockhash(data, 8);
    return hash;
  } catch (err) {
    log('pHash generation failed', err.message);
    throw err;
  }
}

/**
 * Compare two hashes using Hamming Distance.
 * @param {string} hash1
 * @param {string} hash2
 * @returns {number} distance (0 = identical, higher = more different)
 */
export function computeHammingDistance(hash1, hash2) {
  if (!hash1 || !hash2) return 999;

  let distance = 0;
  for (let i = 0; i < hash1.length; i++) {
    if (hash1[i] !== hash2[i]) distance++;
  }
  return distance;
}
